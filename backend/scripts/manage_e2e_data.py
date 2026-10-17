"""Create or remove deterministic Playwright users in an isolated E2E database."""

import argparse
from datetime import UTC, datetime

import cloudinary.api
from cloudinary.exceptions import Error as CloudinaryError
from pymongo import MongoClient
from pymongo.server_api import ServerApi

from app.core.config import settings
from app.core.security import hash_password
from app.services.media import MediaConfigurationError, media_service

USER_IDS = tuple(f"e2e-user-{letter}" for letter in "abcdefghi")
ADMIN_ID = "e2e-admin"
ALL_USER_IDS = (*USER_IDS, ADMIN_ID)
PASSWORD = "SokviaE2E1!"


def validate_safety() -> None:
    if settings.environment != "test" or not settings.mongodb_database.endswith("_e2e"):
        raise SystemExit("Refusing E2E data operation outside ENVIRONMENT=test and an *_e2e database")
    if not settings.mongodb_uri:
        raise SystemExit("MONGODB_URI is required")


def cleanup(database) -> None:
    conversation_ids = list(
        {
            item["conversation_id"]
            for item in database.conversation_members.find(
                {"user_id": {"$in": ALL_USER_IDS}}, {"conversation_id": 1}
            )
        }
    )
    message_ids = [
        item["_id"]
        for item in database.messages.find(
            {"conversation_id": {"$in": conversation_ids}}, {"_id": 1}
        )
    ]
    attachments = list(database.attachments.find({
        "$or": [
            {"conversation_id": {"$in": conversation_ids}},
            {"owner_id": {"$in": ALL_USER_IDS}},
        ],
        "status": "ready",
    }))
    for attachment in attachments:
        try:
            media_service.delete_sync(attachment["public_id"], attachment["resource_type"])
        except (CloudinaryError, MediaConfigurationError, KeyError) as exc:
            print(f"Warning: could not delete E2E Cloudinary asset {attachment.get('_id')}: {type(exc).__name__}")
    if media_service.configured:
        for category in ("chat", "voice"):
            prefix = f"sokvia/{category}/e2e-user-"
            for resource_type in ("image", "video", "raw"):
                try:
                    result = cloudinary.api.resources(
                        type="authenticated", resource_type=resource_type,
                        prefix=prefix, max_results=500,
                    )
                    for resource in result.get("resources", []):
                        media_service.delete_sync(resource["public_id"], resource_type)
                except (CloudinaryError, MediaConfigurationError, KeyError) as exc:
                    print(f"Warning: could not sweep E2E Cloudinary prefix {prefix}: {type(exc).__name__}")
    database.attachments.delete_many({
        "$or": [
            {"conversation_id": {"$in": conversation_ids}},
            {"owner_id": {"$in": USER_IDS}},
        ]
    })
    database.calls.delete_many({"participants": {"$in": ALL_USER_IDS}})
    database.message_receipts.delete_many({"message_id": {"$in": message_ids}})
    database.messages.delete_many({"conversation_id": {"$in": conversation_ids}})
    database.conversation_members.delete_many({"conversation_id": {"$in": conversation_ids}})
    database.conversations.delete_many({"_id": {"$in": conversation_ids}})
    database.sessions.delete_many({"user_id": {"$in": ALL_USER_IDS}})
    database.email_otps.delete_many({"user_id": {"$in": ALL_USER_IDS}})
    database.admin_audit_logs.delete_many({"actor_id": {"$in": ALL_USER_IDS}})
    database.reports.delete_many({"reporter_id": {"$in": ALL_USER_IDS}})
    database.notifications.delete_many({"recipient_id": {"$in": ALL_USER_IDS}})
    database.notification_preferences.delete_many({"user_id": {"$in": ALL_USER_IDS}})
    database.users.delete_many({"_id": {"$in": ALL_USER_IDS}})


def seed(database) -> None:
    cleanup(database)
    now = datetime.now(UTC)
    password_hash = hash_password(PASSWORD)
    database.users.insert_many(
        [
            {
                "_id": user_id,
                "username": f"e2e_user_{letter}",
                "email": f"e2e-user-{letter}@example.com",
                "email_normalized": f"e2e-user-{letter}@example.com",
                "display_name": f"E2E User {letter.upper()}",
                "password_hash": password_hash,
                "role": "user",
                "status": "active",
                "email_verified": True,
                "avatar_url": None,
                "last_seen": None,
                "created_at": now,
            }
            for user_id, letter in zip(USER_IDS, "abcdefghi", strict=True)
        ]
    )
    database.users.insert_one({
        "_id": ADMIN_ID, "username": "e2e_admin", "email": "e2e-admin@example.com",
        "email_normalized": "e2e-admin@example.com", "display_name": "E2E Administrator",
        "password_hash": password_hash, "role": "admin", "status": "active",
        "email_verified": True, "avatar_url": None, "last_seen": None, "created_at": now,
    })


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=("seed", "cleanup"))
    args = parser.parse_args()
    validate_safety()
    client = MongoClient(
        settings.mongodb_uri,
        server_api=ServerApi("1", strict=True, deprecation_errors=True),
        serverSelectionTimeoutMS=8_000,
        tz_aware=True,
    )
    try:
        database = client[settings.mongodb_database]
        seed(database) if args.action == "seed" else cleanup(database)
        print(f"E2E data {args.action} complete in {settings.mongodb_database}")
    finally:
        client.close()


if __name__ == "__main__":
    main()
