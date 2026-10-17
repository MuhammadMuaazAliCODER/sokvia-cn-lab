import asyncio
from datetime import UTC, datetime, timedelta
from typing import Annotated
from urllib.error import HTTPError, URLError
from urllib.request import Request as UrlRequest
from urllib.request import urlopen
from uuid import uuid4

import jwt
from cloudinary.exceptions import Error as CloudinaryError
from fastapi import APIRouter, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import StreamingResponse
from pymongo.errors import PyMongoError

from app.core.config import settings
from app.dependencies import CurrentUser, Db
from app.services.media import MediaConfigurationError, MediaValidationError, media_service
from app.services.operational_settings import get_operational_settings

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
async def upload_media(request: Request, user: CurrentUser, db: Db, file: Annotated[UploadFile, File()], category: str = "chat") -> dict:
    if category not in {"profile", "group"}:
        raise HTTPException(status_code=400, detail="Chat media must use the socket transfer protocol")
    if category in {"profile", "group"} and not (file.content_type or "").startswith("image/"):
        raise HTTPException(status_code=400, detail="Profile and group avatars must be image files")
    try:
        maximum = (await get_operational_settings(db))["max_upload_bytes"]
        metadata = await media_service.upload(file.file, file.filename or "upload", file.content_type or "application/octet-stream", user["_id"], category, maximum)
    except MediaValidationError as exc: raise HTTPException(status_code=400, detail=str(exc)) from exc
    except MediaConfigurationError as exc: raise HTTPException(status_code=503, detail="Media storage is unavailable") from exc
    attachment = {"_id": str(uuid4()), "owner_id": user["_id"], "category": category, "created_at": datetime.now(UTC), "status": "ready", **metadata}
    try:
        await db.attachments.insert_one(attachment)
    except PyMongoError:
        try:
            await media_service.delete(metadata["public_id"], metadata["resource_type"])
        except (CloudinaryError, MediaConfigurationError):
            pass
        raise
    avatar_url = None
    if category in {"profile", "group"}:
        avatar_url = str(request.url_for("profile_avatar", attachment_id=attachment["_id"]))
        attachment["public_url"] = avatar_url
        await db.attachments.update_one({"_id": attachment["_id"]}, {"$set": {"public_url": avatar_url}})
    if category == "profile":
        await db.users.update_one(
            {"_id": user["_id"]},
            {"$set": {"avatar_url": avatar_url, "avatar_attachment_id": attachment["_id"]}},
        )
    return {"id": attachment["_id"], "status": "ready", "bytes": attachment["bytes"], "contentType": attachment["content_type"], "originalName": attachment["original_name"], "url": avatar_url}


@router.get("/{attachment_id}/avatar", name="profile_avatar")
async def profile_avatar(attachment_id: str, db: Db) -> StreamingResponse:
    """Stream an explicitly public profile avatar while keeping Cloudinary credentials private."""
    attachment = await db.attachments.find_one(
        {"_id": attachment_id, "category": {"$in": ["profile", "group"]}, "status": "ready"}
    )
    if not attachment:
        raise HTTPException(status_code=404, detail="Avatar not found")
    try:
        upstream_url = media_service.signed_delivery_url(attachment["public_id"], attachment["resource_type"])
        upstream = await asyncio.to_thread(
            urlopen,
            UrlRequest(upstream_url, headers={"User-Agent": "Sokvia-Avatar-Proxy/1.0"}),
            timeout=settings.cloudinary_upload_timeout_seconds,
        )
    except (MediaConfigurationError, HTTPError, URLError, TimeoutError) as exc:
        raise HTTPException(status_code=503, detail="Avatar is temporarily unavailable") from exc

    def content():
        try:
            while chunk := upstream.read(settings.media_chunk_bytes):
                yield chunk
        finally:
            upstream.close()

    return StreamingResponse(
        content(),
        media_type=attachment["content_type"],
        headers={"Cache-Control": "public, max-age=3600"},
    )


async def authorized_attachment(attachment_id: str, user_id: str, db: Db) -> dict:
    attachment = await db.attachments.find_one({"_id": attachment_id, "status": "ready"})
    if not attachment: raise HTTPException(status_code=404, detail="Attachment not found")
    authorized = attachment["owner_id"] == user_id and not attachment.get("message_id")
    if not authorized and attachment.get("message_id"):
        message = await db.messages.find_one({"_id": attachment["message_id"]})
        membership = await db.conversation_members.find_one({
            "conversation_id": message["conversation_id"] if message else "",
            "user_id": user_id, "active": {"$ne": False},
        })
        conversation = await db.conversations.find_one({"_id": message["conversation_id"], "deleted_at": None}) if message else None
        authorized = bool(
            message and membership and conversation
            and (conversation.get("kind") != "group" or message["created_at"] >= membership["joined_at"])
        )
    if not authorized: raise HTTPException(status_code=404, detail="Attachment not found")
    return attachment


@router.get("/{attachment_id}/access")
async def access_media(attachment_id: str, request: Request, user: CurrentUser, db: Db) -> dict:
    await authorized_attachment(attachment_id, user["_id"], db)
    expires_at = datetime.now(UTC) + timedelta(minutes=5)
    token = jwt.encode(
        {"sub": user["_id"], "attachment": attachment_id, "aud": "sokvia-media", "exp": expires_at},
        settings.jwt_secret, algorithm="HS256",
    )
    url = str(request.url_for("stream_media", attachment_id=attachment_id).include_query_params(token=token))
    return {"url": url, "expiresIn": 300}


@router.get("/{attachment_id}/content", name="stream_media")
async def stream_media(attachment_id: str, token: str, request: Request, db: Db) -> StreamingResponse:
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"], audience="sokvia-media")
        if payload.get("attachment") != attachment_id:
            raise jwt.InvalidTokenError("Attachment mismatch")
        user_id = str(payload["sub"])
    except (jwt.InvalidTokenError, KeyError) as exc:
        raise HTTPException(status_code=404, detail="Attachment not found") from exc
    attachment = await authorized_attachment(attachment_id, user_id, db)
    try:
        upstream_url = media_service.signed_delivery_url(attachment["public_id"], attachment["resource_type"])
        headers = {"User-Agent": "Sokvia-Media-Proxy/1.0"}
        if range_header := request.headers.get("range"):
            headers["Range"] = range_header
        upstream = await asyncio.to_thread(
            urlopen, UrlRequest(upstream_url, headers=headers),
            timeout=settings.cloudinary_upload_timeout_seconds,
        )
    except (MediaConfigurationError, HTTPError, URLError, TimeoutError) as exc:
        raise HTTPException(status_code=503, detail="Media is temporarily unavailable") from exc

    def content():
        try:
            while chunk := upstream.read(settings.media_chunk_bytes):
                yield chunk
        finally:
            upstream.close()

    response_headers = {
        "Accept-Ranges": upstream.headers.get("Accept-Ranges", "bytes"),
        "Cache-Control": "private, max-age=240",
        "Content-Disposition": f'inline; filename="{attachment["original_name"].replace(chr(34), "_")}"',
    }
    for name in ("Content-Range", "Content-Length", "ETag", "Last-Modified"):
        if value := upstream.headers.get(name):
            response_headers[name] = value
    return StreamingResponse(
        content(), status_code=getattr(upstream, "status", 200),
        media_type=attachment["content_type"], headers=response_headers,
    )


@router.get("/conversation/{conversation_id}")
async def media_gallery(
    conversation_id: str, user: CurrentUser, db: Db,
    cursor: datetime | None = None, limit: int = Query(default=30, ge=1, le=60),
) -> dict:
    membership = await db.conversation_members.find_one(
        {"conversation_id": conversation_id, "user_id": user["_id"], "active": {"$ne": False}}
    )
    if not membership:
        raise HTTPException(status_code=404, detail="Conversation not found")
    query: dict = {"conversation_id": conversation_id, "status": "ready"}
    conversation = await db.conversations.find_one({"_id": conversation_id, "deleted_at": None})
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if conversation.get("kind") == "group":
        query["created_at"] = {"$gte": membership["joined_at"]}
    if cursor:
        query.setdefault("created_at", {})["$lt"] = cursor
    rows = await db.attachments.find(query).sort("created_at", -1).limit(limit + 1).to_list(limit + 1)
    next_cursor = rows[limit - 1]["created_at"].isoformat() if len(rows) > limit else None
    return {"items": [public_attachment(item) for item in rows[:limit]], "nextCursor": next_cursor}


@router.delete("/{attachment_id}", status_code=204)
async def delete_attachment(attachment_id: str, user: CurrentUser, db: Db) -> None:
    attachment = await db.attachments.find_one(
        {"_id": attachment_id, "owner_id": user["_id"], "status": "ready"}
    )
    if not attachment:
        raise HTTPException(status_code=404, detail="Attachment not found")
    try:
        await media_service.delete(attachment["public_id"], attachment["resource_type"])
    except MediaConfigurationError as exc:
        raise HTTPException(status_code=503, detail="Media storage is unavailable") from exc
    now = datetime.now(UTC)
    await db.attachments.update_one(
        {"_id": attachment_id},
        {"$set": {"status": "deleted", "deleted_at": now}, "$unset": {"public_id": ""}},
    )
    if attachment.get("message_id"):
        remaining = await db.attachments.count_documents(
            {"message_id": attachment["message_id"], "status": "ready"}
        )
        if not remaining:
            await db.messages.update_one(
                {"_id": attachment["message_id"]},
                {"$set": {"body": "Attachment deleted", "deleted_at": now, "attachment_ids": []}},
            )
