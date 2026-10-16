"""Create or remove deterministic Playwright users in an isolated E2E database."""

import argparse
from datetime import UTC, datetime

from pymongo import MongoClient
from pymongo.server_api import ServerApi

from app.core.config import settings
from app.core.security import hash_password

USER_IDS = ("e2e-user-a", "e2e-user-b", "e2e-user-c")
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
                {"user_id": {"$in": USER_IDS}}, {"conversation_id": 1}
            )
        }
    )
    message_ids = [
        item["_id"]
        for item in database.messages.find(
            {"conversation_id": {"$in": conversation_ids}}, {"_id": 1}
        )
    ]
    database.message_receipts.delete_many({"message_id": {"$in": message_ids}})
    database.messages.delete_many({"conversation_id": {"$in": conversation_ids}})
    database.conversation_members.delete_many({"conversation_id": {"$in": conversation_ids}})
    database.conversations.delete_many({"_id": {"$in": conversation_ids}})
    database.sessions.delete_many({"user_id": {"$in": USER_IDS}})
    database.email_otps.delete_many({"user_id": {"$in": USER_IDS}})
    database.users.delete_many({"_id": {"$in": USER_IDS}})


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
            for user_id, letter in zip(USER_IDS, ("a", "b", "c"), strict=True)
        ]
    )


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
