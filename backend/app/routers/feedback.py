import re
from datetime import UTC, datetime
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query, status
from pymongo.errors import DuplicateKeyError

from app.dependencies import CurrentUser, Db, StaffUser
from app.schemas import CreateFeedbackIn, ReviewFeedbackIn
from app.tcp_server import tcp_server

router = APIRouter(prefix="/feedback", tags=["feedback"])
admin_router = APIRouter(prefix="/admin/feedback", tags=["administration"])


def feedback_out(row: dict, *, include_private: bool = True) -> dict:
    output = {
        "id": row["_id"], "kind": row["kind"], "title": row["title"],
        "detail": row["detail"], "rating": row.get("rating"),
        "status": row["status"], "adminResponse": row.get("admin_response", ""),
        "featured": row.get("featured", False), "allowPublic": row.get("allow_public", False),
        "createdAt": row["created_at"], "updatedAt": row.get("updated_at"),
    }
    if include_private:
        output.update({
            "userId": row["user_id"], "userName": row.get("user_name", "Sokvia member"),
            "userAvatarUrl": row.get("user_avatar_url"), "pageUrl": row.get("page_url"),
            "assignedTo": row.get("assigned_to"),
        })
    return output


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_feedback(body: CreateFeedbackIn, user: CurrentUser, db: Db) -> dict:
    if body.kind == "review" and body.rating is None:
        raise HTTPException(status_code=422, detail="A star rating is required for reviews")
    open_count = await db.feedback.count_documents({
        "user_id": user["_id"], "status": {"$in": ["new", "reviewing", "planned"]},
    })
    if open_count >= 10:
        raise HTTPException(status_code=429, detail="Please wait for your open feedback to be reviewed")
    now = datetime.now(UTC)
    document = {
        "_id": str(uuid4()), "user_id": user["_id"],
        "user_name": user.get("display_name", user.get("username", "Sokvia member")),
        "user_avatar_url": user.get("avatar_url"), "kind": body.kind,
        "title": body.title.strip(), "detail": body.detail.strip(),
        "rating": body.rating if body.kind == "review" else None,
        "allow_public": body.allow_public if body.kind == "review" else False,
        "featured": False, "page_url": body.page_url, "status": "new",
        "admin_response": "", "created_at": now, "updated_at": now,
    }
    await db.feedback.insert_one(document)
    return feedback_out(document)


@router.get("")
async def my_feedback(user: CurrentUser, db: Db) -> dict:
    rows = await db.feedback.find({"user_id": user["_id"]}).sort("created_at", -1).limit(50).to_list(50)
    return {"items": [feedback_out(row) for row in rows]}


@router.get("/public/reviews")
async def public_reviews(db: Db, limit: int = Query(6, ge=1, le=12)) -> dict:
    rows = await db.feedback.find({
        "kind": "review", "featured": True, "allow_public": True,
        "status": {"$in": ["resolved", "closed"]},
    }).sort("created_at", -1).limit(limit).to_list(limit)
    return {"items": [{
        "id": row["_id"], "title": row["title"], "detail": row["detail"],
        "rating": row.get("rating"), "userName": row.get("user_name", "Sokvia member"),
        "userAvatarUrl": row.get("user_avatar_url"), "createdAt": row["created_at"],
    } for row in rows]}


@admin_router.get("")
async def list_feedback(
    _: StaffUser, db: Db, page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
    q: str = Query("", max_length=100), kind: str | None = Query(None, pattern=r"^(review|issue|suggestion|other)$"),
    status_filter: str | None = Query(None, alias="status", pattern=r"^(new|reviewing|planned|resolved|closed)$"),
) -> dict:
    query: dict = {}
    if kind: query["kind"] = kind
    if status_filter: query["status"] = status_filter
    if q.strip():
        pattern = {"$regex": re.escape(q.strip()), "$options": "i"}
        query["$or"] = [{"title": pattern}, {"detail": pattern}, {"user_name": pattern}]
    total = await db.feedback.count_documents(query)
    rows = await db.feedback.find(query).sort("created_at", -1).skip((page - 1) * limit).limit(limit).to_list(limit)
    return {"items": [feedback_out(row) for row in rows], "page": page, "limit": limit, "total": total}


@admin_router.patch("/{feedback_id}")
async def review_feedback(feedback_id: str, body: ReviewFeedbackIn, actor: StaffUser, db: Db) -> dict:
    item = await db.feedback.find_one({"_id": feedback_id})
    if not item:
        raise HTTPException(status_code=404, detail="Feedback not found")
    featured = item.get("featured", False) if body.featured is None else body.featured
    if featured and (item["kind"] != "review" or not item.get("allow_public")):
        raise HTTPException(status_code=409, detail="Only reviews with public-display consent can be featured")
    now = datetime.now(UTC)
    update = {
        "status": body.status, "admin_response": body.admin_response.strip(),
        "featured": featured, "assigned_to": actor["_id"], "updated_at": now,
    }
    await db.feedback.update_one({"_id": feedback_id}, {"$set": update})
    await db.admin_audit_logs.insert_one({
        "_id": str(uuid4()), "actor_id": actor["_id"], "actor_username": actor["username"],
        "action": f"feedback.{body.status}", "target_type": "feedback", "target_id": feedback_id,
        "outcome": "success", "metadata": {"kind": item["kind"], "featured": featured}, "created_at": now,
    })
    notification = {
        "_id": str(uuid4()), "recipient_id": item["user_id"], "actor_id": actor["_id"],
        "actor_name": actor.get("display_name"), "actor_avatar_url": actor.get("avatar_url"),
        "notification_type": "feedback_update", "reference_type": "feedback", "reference_id": feedback_id,
        "title": f"Your {item['kind']} is now {body.status}",
        "preview": body.admin_response.strip() or None, "created_at": now,
        "read_at": None, "dismissed_at": None,
        "dedup_key": f"feedback-status:{feedback_id}:{body.status}",
    }
    try:
        await db.notifications.insert_one(notification)
        tcp_server.publish_notification(item["user_id"], "notification.created", {
            "id": notification["_id"], "notificationType": "feedback_update",
            "actorId": actor["_id"], "actorName": actor.get("display_name"),
            "actorAvatarUrl": actor.get("avatar_url"), "referenceType": "feedback",
            "referenceId": feedback_id, "title": notification["title"],
            "preview": notification["preview"], "createdAt": now.isoformat(), "readAt": None,
        })
    except DuplicateKeyError:
        pass
    return feedback_out({**item, **update})
