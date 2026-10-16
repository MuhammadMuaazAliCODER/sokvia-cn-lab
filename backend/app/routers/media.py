from datetime import UTC, datetime
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, File, HTTPException, Query, UploadFile

from app.dependencies import CurrentUser, Db
from app.services.media import MediaConfigurationError, MediaValidationError, media_service

router = APIRouter(prefix="/media", tags=["media"])


def public_attachment(item: dict) -> dict:
    return {
        "id": item["_id"], "originalName": item["original_name"],
        "contentType": item["content_type"], "bytes": item["bytes"],
        "resourceType": item["resource_type"], "width": item.get("width"),
        "height": item.get("height"), "duration": item.get("duration"),
        "status": item.get("status", "ready"),
    }


@router.post("", status_code=201)
async def upload_media(user: CurrentUser, db: Db, file: Annotated[UploadFile, File()], category: str = "chat") -> dict:
    if category not in {"profile", "group"}:
        raise HTTPException(status_code=400, detail="Chat media must use the socket transfer protocol")
    try:
        metadata = await media_service.upload(file.file, file.filename or "upload", file.content_type or "application/octet-stream", user["_id"], category)
    except MediaValidationError as exc: raise HTTPException(status_code=400, detail=str(exc)) from exc
    except MediaConfigurationError as exc: raise HTTPException(status_code=503, detail="Media storage is unavailable") from exc
    attachment = {"_id": str(uuid4()), "owner_id": user["_id"], "category": category, "created_at": datetime.now(UTC), "status": "ready", **metadata}
    await db.attachments.insert_one(attachment)
    return {"id": attachment["_id"], "status": "ready", "bytes": attachment["bytes"], "contentType": attachment["content_type"], "originalName": attachment["original_name"]}


@router.get("/{attachment_id}/access")
async def access_media(attachment_id: str, user: CurrentUser, db: Db) -> dict:
    attachment = await db.attachments.find_one({"_id": attachment_id})
    if not attachment: raise HTTPException(status_code=404, detail="Attachment not found")
    authorized = attachment["owner_id"] == user["_id"]
    if not authorized and attachment.get("message_id"):
        message = await db.messages.find_one({"_id": attachment["message_id"]})
        authorized = bool(message and await db.conversation_members.find_one({"conversation_id": message["conversation_id"], "user_id": user["_id"]}))
    if not authorized: raise HTTPException(status_code=404, detail="Attachment not found")
    try: url = media_service.signed_url(attachment["public_id"], attachment["resource_type"], 300)
    except MediaConfigurationError as exc: raise HTTPException(status_code=503, detail="Media storage is unavailable") from exc
    return {"url": url, "expiresIn": 300}


@router.get("/conversation/{conversation_id}")
async def media_gallery(
    conversation_id: str, user: CurrentUser, db: Db,
    cursor: datetime | None = None, limit: int = Query(default=30, ge=1, le=60),
) -> dict:
    membership = await db.conversation_members.find_one(
        {"conversation_id": conversation_id, "user_id": user["_id"]}
    )
    if not membership:
        raise HTTPException(status_code=404, detail="Conversation not found")
    query: dict = {"conversation_id": conversation_id, "status": "ready"}
    if cursor:
        query["created_at"] = {"$lt": cursor}
    rows = await db.attachments.find(query).sort("created_at", -1).limit(limit + 1).to_list(limit + 1)
    next_cursor = rows[limit - 1]["created_at"].isoformat() if len(rows) > limit else None
    return {"items": [public_attachment(item) for item in rows[:limit]], "nextCursor": next_cursor}
