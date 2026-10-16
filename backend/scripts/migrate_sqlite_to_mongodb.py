import argparse
import shutil
import sqlite3
from datetime import UTC, datetime
from pathlib import Path

from pymongo import MongoClient
from pymongo.server_api import ServerApi

from app.core.config import settings

TABLES = ("users", "refresh_sessions", "conversations", "conversation_members", "messages")
TARGET = {"refresh_sessions": "sessions"}


def row_document(row: sqlite3.Row) -> dict:
    document = dict(row)
    for key, value in list(document.items()):
        if key == "id": document["_id"] = str(document.pop(key))
        elif key.endswith("_id") and value is not None: document[key] = str(value)
        elif (key.endswith("_at") or key in {"created_at", "expires_at"}) and isinstance(value, str):
            try: document[key] = datetime.fromisoformat(value).astimezone(UTC)
            except ValueError: pass
    if "email" in document:
        document["email_normalized"] = document["email"].lower()
        document.setdefault("email_verified", False)
    return document


def main() -> None:
    parser = argparse.ArgumentParser(description="One-time Sokvia SQLite to MongoDB migration")
    parser.add_argument("--sqlite", type=Path, required=True)
    parser.add_argument("--execute", action="store_true")
    args = parser.parse_args()
    source = args.sqlite.resolve()
    if not source.is_file(): raise SystemExit("SQLite source does not exist")
    if not settings.mongodb_uri: raise SystemExit("MONGODB_URI is required")
    backup_dir = Path("backups"); backup_dir.mkdir(exist_ok=True)
    backup = backup_dir / f"{source.stem}-{datetime.now(UTC).strftime('%Y%m%dT%H%M%SZ')}{source.suffix}"
    shutil.copy2(source, backup)
    print(f"Backup created: {backup}")
    connection = sqlite3.connect(f"file:{source}?mode=ro", uri=True); connection.row_factory = sqlite3.Row
    client = MongoClient(settings.mongodb_uri, server_api=ServerApi("1", strict=True, deprecation_errors=True), serverSelectionTimeoutMS=8_000)
    try:
        client.admin.command("ping"); database = client[settings.mongodb_database]
        for table in TABLES:
            exists = connection.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()
            if not exists: continue
            documents = [row_document(row) for row in connection.execute(f'SELECT * FROM "{table}"')]
            print(f"{table}: {len(documents)} records")
            if args.execute and documents: database[TARGET.get(table, table)].insert_many(documents, ordered=True)
        print("Migration executed" if args.execute else "Dry run complete; pass --execute to write")
    finally:
        connection.close(); client.close()


if __name__ == "__main__": main()
