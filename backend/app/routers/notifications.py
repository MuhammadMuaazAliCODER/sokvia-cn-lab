from datetime import datetime

from fastapi import APIRouter, HTTPException, Query
from pymongo import ReturnDocument

from app.dependencies import CurrentUser, Db
from app.repositories import utcnow
from app.schemas import CursorPage, NotificationOut, NotificationPreferences
from app.tcp_server import tcp_server

router = APIRouter(prefix="/notifications", tags=["notifications"])


def public_notification(document: dict) -> NotificationOut:
    return NotificationOut(
        id=document["_id"], notification_type=document["notification_type"],
        actor_id=document.get("actor_id"), actor_name=document.get("actor_name"),
        actor_avatar_url=document.get("actor_avatar_url"),
        reference_type=document["reference_type"], reference_id=document["reference_id"],
        title=document["title"], preview=document.get("preview"),
        created_at=document["created_at"], read_at=document.get("read_at"),
    )


@router.get("", response_model=CursorPage)
async def list_notifications(
    user: CurrentUser, db: Db, cursor: datetime | None = None,
    unread: bool = False, limit: int = Query(default=30, ge=1, le=60),
) -> CursorPage:
    query: dict = {"recipient_id": user["_id"], "dismissed_at": None}
    if unread:
        query["read_at"] = None
    if cursor:
        query["created_at"] = {"$lt": cursor}
    rows = await db.notifications.find(query).sort("created_at", -1).limit(limit + 1).to_list(limit + 1)
    return CursorPage(
        items=[public_notification(item) for item in rows[:limit]],
        next_cursor=rows[limit - 1]["created_at"].isoformat() if len(rows) > limit else None,
    )


@router.get("/unread-count")
async def unread_count(user: CurrentUser, db: Db) -> dict:
    count = await db.notifications.count_documents({
        "recipient_id": user["_id"], "read_at": None, "dismissed_at": None,
    })
    return {"count": count}


@router.patch("/{notification_id}/read", response_model=NotificationOut)
async def mark_read(notification_id: str, user: CurrentUser, db: Db) -> NotificationOut:
    document = await db.notifications.find_one_and_update(
        {"_id": notification_id, "recipient_id": user["_id"], "dismissed_at": None},
        {"$set": {"read_at": utcnow()}}, return_document=ReturnDocument.AFTER,
    )
    if not document:
        raise HTTPException(status_code=404, detail="Notification not found")
    output = public_notification(document)
    tcp_server.publish_notification(user["_id"], "notification.updated", output.model_dump(by_alias=True, mode="json"))
    return output


@router.post("/read-all")
async def mark_all_read(user: CurrentUser, db: Db) -> dict:
    now = utcnow()
    result = await db.notifications.update_many(
        {"recipient_id": user["_id"], "read_at": None, "dismissed_at": None},
        {"$set": {"read_at": now}},
    )
    tcp_server.publish_notification(user["_id"], "notification.reconciled", {"unreadCount": 0})
    return {"updated": result.modified_count}


@router.delete("/{notification_id}")
async def dismiss(notification_id: str, user: CurrentUser, db: Db) -> dict:
    result = await db.notifications.update_one(
        {"_id": notification_id, "recipient_id": user["_id"], "dismissed_at": None},
        {"$set": {"dismissed_at": utcnow()}},
    )
    if result.matched_count != 1:
        raise HTTPException(status_code=404, detail="Notification not found")
    tcp_server.publish_notification(user["_id"], "notification.dismissed", {"id": notification_id})
    return {"dismissed": True}


@router.delete("")
async def clear_read(user: CurrentUser, db: Db) -> dict:
    result = await db.notifications.update_many(
        {"recipient_id": user["_id"], "read_at": {"$ne": None}, "dismissed_at": None},
        {"$set": {"dismissed_at": utcnow()}},
    )
    tcp_server.publish_notification(user["_id"], "notification.reconciled", {})
    return {"dismissed": result.modified_count}


@router.get("/preferences", response_model=NotificationPreferences)
async def get_preferences(user: CurrentUser, db: Db) -> NotificationPreferences:
    document = await db.notification_preferences.find_one({"user_id": user["_id"]})
    return NotificationPreferences.model_validate(document or {})


@router.put("/preferences", response_model=NotificationPreferences)
async def update_preferences(body: NotificationPreferences, user: CurrentUser, db: Db) -> NotificationPreferences:
    await db.notification_preferences.update_one(
        {"user_id": user["_id"]},
        {"$set": {**body.model_dump(), "updated_at": utcnow()}, "$setOnInsert": {"user_id": user["_id"]}},
        upsert=True,
    )
    return body
