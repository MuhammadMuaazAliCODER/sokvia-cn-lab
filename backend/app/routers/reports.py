from datetime import UTC, datetime
from uuid import uuid4

from fastapi import APIRouter, HTTPException, status

from app.dependencies import CurrentUser, Db
from app.schemas import CreateReportIn
from app.tcp_server import tcp_server

router = APIRouter(prefix="/reports", tags=["reports"])


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_report(body: CreateReportIn, user: CurrentUser, db: Db) -> dict:
    target = None
    if body.target_type == "user":
        target = await db.users.find_one({"_id": body.target_id})
    elif body.target_type == "group":
        target = await db.conversations.find_one({"_id": body.target_id, "kind": "group", "deleted_at": None})
    else:
        message = await db.messages.find_one({"_id": body.target_id, "deleted_at": None})
        if message:
            membership = await db.conversation_members.find_one({"conversation_id": message["conversation_id"], "user_id": user["_id"], "active": {"$ne": False}})
            conversation = await db.conversations.find_one({"_id": message["conversation_id"], "deleted_at": None})
            if membership and conversation and (conversation.get("kind") != "group" or message["created_at"] >= membership["joined_at"]):
                target = membership
    if not target:
        raise HTTPException(status_code=404, detail="Report target not found")
    existing = await db.reports.find_one({"reporter_id": user["_id"], "target_type": body.target_type, "target_id": body.target_id, "status": {"$in": ["pending", "under_review"]}})
    if existing:
        raise HTTPException(status_code=409, detail="You already have an open report for this item")
    document = {"_id": str(uuid4()), "reporter_id": user["_id"], **body.model_dump(), "status": "pending", "created_at": datetime.now(UTC)}
    await db.reports.insert_one(document)
    staff = await db.users.find(
        {"role": {"$in": ["moderator", "admin"]}, "status": "active"}, {"_id": 1}
    ).to_list(None)
    for recipient in staff:
        notification_id = str(uuid4())
        notification = {
            "_id": notification_id, "recipient_id": recipient["_id"],
            "actor_id": user["_id"], "actor_name": user.get("display_name"),
            "actor_avatar_url": user.get("avatar_url"), "notification_type": "admin_report",
            "reference_type": "report", "reference_id": document["_id"],
            "title": "New moderation report", "preview": f"{body.category.title()} report awaiting review",
            "created_at": document["created_at"], "read_at": None, "dismissed_at": None,
            "dedup_key": f"report:{document['_id']}:{recipient['_id']}",
        }
        await db.notifications.insert_one(notification)
        tcp_server.publish_notification(recipient["_id"], "notification.created", {
            "id": notification_id, "notificationType": "admin_report",
            "actorId": user["_id"], "actorName": user.get("display_name"),
            "actorAvatarUrl": user.get("avatar_url"), "referenceType": "report",
            "referenceId": document["_id"], "title": notification["title"],
            "preview": notification["preview"], "createdAt": document["created_at"].isoformat(),
            "readAt": None,
        })
    return {"id": document["_id"], "status": "pending"}
