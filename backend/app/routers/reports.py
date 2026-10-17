from datetime import UTC, datetime
from uuid import uuid4

from fastapi import APIRouter, HTTPException, status

from app.dependencies import CurrentUser, Db
from app.schemas import CreateReportIn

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
    return {"id": document["_id"], "status": "pending"}
