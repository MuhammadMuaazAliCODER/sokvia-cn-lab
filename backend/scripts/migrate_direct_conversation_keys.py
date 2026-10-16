"""Safely backfill deterministic keys for legacy direct conversations.

Dry-run is the default. Conflicting conversations are reported and never
merged or deleted. Apply mode writes a BSON-aware rollback file first.
"""

import argparse
from datetime import UTC, datetime
from pathlib import Path

from bson.json_util import dumps, loads
from pymongo import MongoClient
from pymongo.server_api import ServerApi

from app.core.config import settings


def direct_key(member_ids: list[str]) -> str:
    return ":".join(sorted(member_ids))


def connect() -> tuple[MongoClient, object]:
    if not settings.mongodb_uri:
        raise SystemExit("MONGODB_URI is required")
    client = MongoClient(
        settings.mongodb_uri,
        server_api=ServerApi("1", strict=True, deprecation_errors=True),
        serverSelectionTimeoutMS=settings.mongodb_timeout_ms,
        timeoutMS=settings.mongodb_timeout_ms,
        tz_aware=True,
    )
    client.admin.command("ping")
    return client, client[settings.mongodb_database]


def inspect(database) -> tuple[list[dict], list[dict]]:
    legacy = list(database.conversations.find({"kind": "direct", "direct_key": {"$exists": False}}))
    keyed = {
        item["direct_key"]: item["_id"]
        for item in database.conversations.find(
            {"kind": "direct", "direct_key": {"$exists": True}}, {"direct_key": 1}
        )
    }
    proposed: dict[str, list[str]] = {}
    plans: list[dict] = []
    conflicts: list[dict] = []
    for conversation in legacy:
        members = [
            item["user_id"]
            for item in database.conversation_members.find(
                {"conversation_id": conversation["_id"]}, {"user_id": 1}
            )
        ]
        if len(set(members)) != 2:
            conflicts.append(
                {"conversationId": conversation["_id"], "reason": "direct conversation must have exactly two unique members", "memberIds": members}
            )
            continue
        calculated = direct_key(members)
        proposed.setdefault(calculated, []).append(conversation["_id"])
        plans.append({"conversationId": conversation["_id"], "directKey": calculated, "memberIds": sorted(members)})
    unsafe_keys = {
        key
        for key, conversation_ids in proposed.items()
        if len(conversation_ids) > 1 or key in keyed
    }
    for key in sorted(unsafe_keys):
        conflicts.append(
            {
                "directKey": key,
                "reason": "duplicate direct conversations require manual merge policy",
                "legacyConversationIds": proposed.get(key, []),
                "existingConversationId": keyed.get(key),
            }
        )
    return [plan for plan in plans if plan["directKey"] not in unsafe_keys], conflicts


def apply(database, plans: list[dict], backup_path: Path) -> None:
    backup_path.parent.mkdir(parents=True, exist_ok=True)
    backup = {
        "database": settings.mongodb_database,
        "createdAt": datetime.now(UTC),
        "operation": "direct_key_backfill",
        "changes": plans,
    }
    backup_path.write_text(dumps(backup, indent=2), encoding="utf-8")
    for plan in plans:
        result = database.conversations.update_one(
            {"_id": plan["conversationId"], "direct_key": {"$exists": False}},
            {"$set": {"direct_key": plan["directKey"], "direct_key_migrated_at": datetime.now(UTC)}},
        )
        if result.modified_count != 1:
            raise RuntimeError(f"Conversation changed during migration: {plan['conversationId']}")


def rollback(database, backup_path: Path) -> None:
    backup = loads(backup_path.read_text(encoding="utf-8"))
    if backup.get("database") != settings.mongodb_database or backup.get("operation") != "direct_key_backfill":
        raise SystemExit("Backup does not match this database or migration")
    for change in backup["changes"]:
        database.conversations.update_one(
            {"_id": change["conversationId"], "direct_key": change["directKey"]},
            {"$unset": {"direct_key": "", "direct_key_migrated_at": ""}},
        )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--rollback", type=Path)
    parser.add_argument("--backup", type=Path)
    args = parser.parse_args()
    client, database = connect()
    try:
        if args.rollback:
            rollback(database, args.rollback)
            print(f"Rollback complete from {args.rollback}")
            return
        plans, conflicts = inspect(database)
        index = database.conversations.index_information().get("uq_direct_conversation")
        print(f"Database: {settings.mongodb_database}")
        print(f"Safe backfills: {len(plans)}")
        print(f"Conflicts: {len(conflicts)}")
        print(f"Unique index ready: {bool(index and index.get('unique'))}")
        for conflict in conflicts:
            print(f"Conflict: {conflict}")
        if not args.apply:
            print("Dry run only; no data changed")
            return
        if conflicts:
            raise SystemExit("Conflicts detected; refusing automatic apply")
        timestamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
        backup_path = args.backup or Path("backups") / f"direct-key-{timestamp}.json"
        apply(database, plans, backup_path)
        print(f"Applied: {len(plans)}")
        print(f"Rollback file: {backup_path}")
    finally:
        client.close()


if __name__ == "__main__":
    main()
