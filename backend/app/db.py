from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from fastapi import Request
from pymongo import ASCENDING, DESCENDING, AsyncMongoClient, IndexModel
from pymongo.errors import OperationFailure, PyMongoError
from pymongo.server_api import ServerApi

from app.core.config import settings

COLLECTIONS = (
    "users", "sessions", "conversations", "conversation_members", "messages",
    "message_receipts", "attachments", "calls", "email_otps", "reports",
    "admin_audit_logs", "system_events", "system_settings", "ws_tickets",
    "group_notifications", "notifications", "notification_preferences",
    "feedback",
)


@dataclass
class MongoHealth:
    connected: bool
    database: str
    collections: list[str]
    indexes_initialized: bool
    error: str | None = None


class MongoManager:
    def __init__(self) -> None:
        self.client: AsyncMongoClient[dict[str, Any]] | None = None
        self.database: Any = None
        self.indexes_initialized = False

    async def connect(self) -> None:
        if not settings.mongodb_uri:
            raise RuntimeError("MONGODB_URI is not configured; Sokvia will not use a fallback database")
        self.client = AsyncMongoClient(
            settings.mongodb_uri,
            server_api=ServerApi("1", strict=True, deprecation_errors=True),
            serverSelectionTimeoutMS=settings.mongodb_timeout_ms,
            connectTimeoutMS=settings.mongodb_timeout_ms,
            socketTimeoutMS=settings.mongodb_timeout_ms,
            timeoutMS=settings.mongodb_timeout_ms,
            retryReads=True,
            retryWrites=True,
            appname="sokvia-api",
            tz_aware=True,
        )
        await self.client.admin.command("ping")
        self.database = self.client[settings.mongodb_database]
        await self.initialize_indexes()

    async def close(self) -> None:
        if self.client:
            await self.client.close()
        self.client = None
        self.database = None

    async def initialize_indexes(self) -> None:
        db = self.database
        await db.users.create_indexes([
            IndexModel([("username", ASCENDING)], unique=True, name="uq_users_username"),
            IndexModel([("email_normalized", ASCENDING)], unique=True, name="uq_users_email"),
            IndexModel([("status", ASCENDING), ("role", ASCENDING)], name="users_admin_filters"),
            IndexModel([("created_at", DESCENDING)], name="users_created"),
        ])
        await db.sessions.create_indexes([
            IndexModel([("token_hash", ASCENDING)], unique=True, name="uq_sessions_token"),
            IndexModel([("user_id", ASCENDING), ("revoked", ASCENDING)], name="sessions_user"),
            IndexModel([("expires_at", ASCENDING)], expireAfterSeconds=0, name="ttl_sessions"),
        ])
        await db.conversation_members.create_indexes([
            IndexModel([("conversation_id", ASCENDING), ("user_id", ASCENDING)], unique=True, name="uq_membership"),
            IndexModel([("user_id", ASCENDING), ("joined_at", DESCENDING)], name="memberships_user"),
            IndexModel([("conversation_id", ASCENDING), ("active", ASCENDING), ("role", ASCENDING)], name="group_active_roles"),
        ])
        await db.conversations.create_indexes([
            IndexModel([("direct_key", ASCENDING)], unique=True, sparse=True, name="uq_direct_conversation"),
            IndexModel([("creation_key", ASCENDING)], unique=True, sparse=True, name="uq_group_creation"),
            IndexModel([("kind", ASCENDING), ("deleted_at", ASCENDING), ("updated_at", DESCENDING)], name="groups_active"),
        ])
        await db.messages.create_indexes([
            IndexModel([("conversation_id", ASCENDING), ("created_at", DESCENDING)], name="message_history"),
            IndexModel([("sender_id", ASCENDING), ("client_id", ASCENDING)], unique=True, name="uq_message_client"),
        ])
        await db.message_receipts.create_index([("message_id", ASCENDING), ("user_id", ASCENDING)], unique=True, name="uq_receipt")
        try:
            await db.attachments.drop_index("uq_attachment_client")
        except OperationFailure:
            pass
        await db.attachments.create_indexes([
            IndexModel([("message_id", ASCENDING)]),
            IndexModel([("conversation_id", ASCENDING), ("created_at", DESCENDING)], name="attachments_gallery"),
            IndexModel([("owner_id", ASCENDING), ("created_at", DESCENDING)]),
            IndexModel([("owner_id", ASCENDING), ("client_id", ASCENDING)], unique=True,
                       partialFilterExpression={"client_id": {"$type": "string"}}, name="uq_attachment_client"),
        ])
        await db.calls.create_index([("participants", ASCENDING), ("started_at", DESCENDING)], name="calls_participants")
        await db.email_otps.create_indexes([
            IndexModel([("user_id", ASCENDING), ("purpose", ASCENDING), ("active", ASCENDING)], name="otp_lookup"),
            IndexModel([("expires_at", ASCENDING)], expireAfterSeconds=0, name="ttl_email_otps"),
        ])
        await db.ws_tickets.create_index(
            [("expires_at", ASCENDING)],
            expireAfterSeconds=0,
            name="ttl_ws_tickets",
        )
        await db.group_notifications.create_index(
            [("expires_at", ASCENDING)], expireAfterSeconds=0, name="ttl_group_notifications"
        )
        await db.notifications.create_indexes([
            IndexModel([("recipient_id", ASCENDING), ("created_at", DESCENDING)], name="notifications_inbox"),
            IndexModel([("recipient_id", ASCENDING), ("read_at", ASCENDING), ("dismissed_at", ASCENDING)], name="notifications_unread"),
            IndexModel([("dedup_key", ASCENDING)], unique=True, name="uq_notification_dedup"),
        ])
        await db.notification_preferences.create_index([("user_id", ASCENDING)], unique=True, name="uq_notification_preferences")
        await db.reports.create_indexes([
            IndexModel([("status", ASCENDING), ("created_at", DESCENDING)], name="reports_queue"),
            IndexModel([("reporter_id", ASCENDING), ("created_at", DESCENDING)], name="reports_reporter"),
            IndexModel([("target_type", ASCENDING), ("target_id", ASCENDING)], name="reports_target"),
        ])
        await db.feedback.create_indexes([
            IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="feedback_user"),
            IndexModel([("status", ASCENDING), ("kind", ASCENDING), ("created_at", DESCENDING)], name="feedback_admin_queue"),
            IndexModel([("featured", ASCENDING), ("allow_public", ASCENDING), ("created_at", DESCENDING)], name="feedback_public_reviews"),
        ])
        await db.admin_audit_logs.create_indexes([
            IndexModel([("created_at", DESCENDING), ("actor_id", ASCENDING)], name="audit_search"),
            IndexModel([("action", ASCENDING), ("outcome", ASCENDING), ("created_at", DESCENDING)], name="audit_filters"),
        ])
        await db.system_events.create_index([("created_at", DESCENDING), ("type", ASCENDING)], name="events_search")
        self.indexes_initialized = True

    async def health(self) -> MongoHealth:
        try:
            if not self.client or self.database is None:
                raise RuntimeError("MongoDB is not connected")
            await self.client.admin.command("ping")
            names = await self.database.list_collection_names()
            return MongoHealth(True, settings.mongodb_database, sorted(names), self.indexes_initialized)
        except (PyMongoError, RuntimeError) as exc:
            return MongoHealth(False, settings.mongodb_database, [], self.indexes_initialized, type(exc).__name__)


mongo = MongoManager()


async def get_db(request: Request) -> Any:
    database = getattr(request.app.state, "database", None)
    if database is None:
        raise RuntimeError("MongoDB is unavailable")
    return database
