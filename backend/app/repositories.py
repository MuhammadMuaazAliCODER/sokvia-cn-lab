from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from pymongo import ReturnDocument


def utcnow() -> datetime:
    return datetime.now(UTC)


def as_utc(value: datetime) -> datetime:
    """Normalize datetimes read from MongoDB before application comparisons."""
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


class UsersRepository:
    def __init__(self, db: Any): self.collection = db.users

    async def by_id(self, user_id: str) -> dict | None:
        return await self.collection.find_one({"_id": user_id})

    async def by_identifier(self, identifier: str) -> dict | None:
        normalized = identifier.strip().lower()
        return await self.collection.find_one({"$or": [{"username": normalized}, {"email_normalized": normalized}]})

    async def create(self, document: dict) -> dict:
        document = {"_id": str(uuid4()), "created_at": utcnow(), "last_seen": None, **document}
        await self.collection.insert_one(document)
        return document

    async def mark_verified(self, user_id: str) -> dict | None:
        return await self.collection.find_one_and_update(
            {"_id": user_id, "email_verified": False},
            {"$set": {"email_verified": True, "email_verified_at": utcnow()}},
            return_document=ReturnDocument.AFTER,
        )


class SessionsRepository:
    def __init__(self, db: Any): self.collection = db.sessions

    async def create(self, document: dict) -> None:
        await self.collection.insert_one({"_id": str(uuid4()), "created_at": utcnow(), **document})

    async def active_by_hash(self, token_hash: str) -> dict | None:
        return await self.collection.find_one({"token_hash": token_hash, "revoked": False, "expires_at": {"$gt": utcnow()}})

    async def revoke(self, session_id: str) -> None:
        await self.collection.update_one({"_id": session_id}, {"$set": {"revoked": True, "revoked_at": utcnow()}})

    async def revoke_user(self, user_id: str) -> int:
        result = await self.collection.update_many({"user_id": user_id, "revoked": False}, {"$set": {"revoked": True, "revoked_at": utcnow()}})
        return result.modified_count


class OtpRepository:
    def __init__(self, db: Any): self.collection = db.email_otps

    async def active(self, user_id: str, purpose: str) -> dict | None:
        return await self.collection.find_one({"user_id": user_id, "purpose": purpose, "active": True}, sort=[("created_at", -1)])

    async def replace(self, document: dict) -> dict:
        await self.collection.update_many(
            {"user_id": document["user_id"], "purpose": document["purpose"], "active": True},
            {"$set": {"active": False, "invalidated_at": utcnow()}},
        )
        document = {"_id": str(uuid4()), "created_at": utcnow(), "active": True, "attempts": 0, **document}
        await self.collection.insert_one(document)
        return document

    async def record_failure(self, otp_id: str, max_attempts: int) -> int:
        item = await self.collection.find_one_and_update(
            {"_id": otp_id, "active": True}, {"$inc": {"attempts": 1}}, return_document=ReturnDocument.AFTER
        )
        attempts = item["attempts"] if item else max_attempts
        if attempts >= max_attempts:
            await self.collection.update_one({"_id": otp_id}, {"$set": {"active": False, "blocked_at": utcnow()}})
        return attempts

    async def consume(self, otp_id: str) -> bool:
        result = await self.collection.update_one({"_id": otp_id, "active": True}, {"$set": {"active": False, "consumed_at": utcnow()}})
        return result.modified_count == 1


class ConversationsRepository:
    def __init__(self, db: Any): self.db = db

    async def is_member(self, conversation_id: str, user_id: str) -> bool:
        return await self.db.conversation_members.find_one({"conversation_id": conversation_id, "user_id": user_id, "active": {"$ne": False}}) is not None

    async def member_ids(self, conversation_id: str) -> set[str]:
        rows = await self.db.conversation_members.find({"conversation_id": conversation_id, "active": {"$ne": False}}, {"user_id": 1}).to_list(None)
        return {row["user_id"] for row in rows}

    async def list_for_user(self, user_id: str) -> list[dict]:
        memberships = await self.db.conversation_members.find({"user_id": user_id, "active": {"$ne": False}}).sort("joined_at", -1).to_list(100)
        ids = [item["conversation_id"] for item in memberships]
        if not ids: return []
        return await self.db.conversations.find({"_id": {"$in": ids}, "deleted_at": None}).to_list(100)


class MessagesRepository:
    def __init__(self, db: Any): self.collection = db.messages

    async def create(self, document: dict) -> dict:
        existing = await self.collection.find_one({"sender_id": document["sender_id"], "client_id": document["client_id"]})
        if existing: return existing
        document = {"_id": str(uuid4()), "created_at": utcnow(), "edited_at": None, "deleted_at": None, **document}
        await self.collection.insert_one(document)
        return document

    async def history(self, conversation_id: str, cursor: datetime | None, limit: int, joined_after: datetime | None = None) -> tuple[list[dict], str | None]:
        query: dict[str, Any] = {"conversation_id": conversation_id, "deleted_at": None}
        created_at: dict[str, datetime] = {}
        if cursor: created_at["$lt"] = cursor
        if joined_after: created_at["$gte"] = joined_after
        if created_at: query["created_at"] = created_at
        rows = await self.collection.find(query).sort("created_at", -1).limit(limit + 1).to_list(limit + 1)
        has_more = len(rows) > limit
        rows = rows[:limit]
        rows.reverse()
        return rows, rows[0]["created_at"].isoformat() if has_more and rows else None
