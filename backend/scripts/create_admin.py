import argparse
import getpass
from datetime import UTC, datetime
from uuid import uuid4

from pymongo import MongoClient
from pymongo.errors import DuplicateKeyError
from pymongo.server_api import ServerApi

from app.core.config import settings
from app.core.security import hash_password


def main() -> None:
    parser = argparse.ArgumentParser(description="Create the first verified Sokvia administrator")
    parser.add_argument("--username", required=True)
    parser.add_argument("--email", required=True)
    parser.add_argument("--display-name", required=True)
    args = parser.parse_args()
    if not settings.mongodb_uri: raise SystemExit("MONGODB_URI is required")
    password = getpass.getpass("Password: ")
    if len(password) < 8 or not any(c.isupper() for c in password) or not any(c.isdigit() for c in password): raise SystemExit("Password must have 8+ characters, an uppercase letter, and a number")
    client = MongoClient(settings.mongodb_uri, server_api=ServerApi("1", strict=True, deprecation_errors=True), serverSelectionTimeoutMS=8_000)
    try:
        client.admin.command("ping")
        document = {"_id": str(uuid4()), "username": args.username.lower(), "email": args.email, "email_normalized": args.email.lower(), "display_name": args.display_name, "password_hash": hash_password(password), "role": "admin", "status": "active", "email_verified": True, "email_verified_at": datetime.now(UTC), "created_at": datetime.now(UTC), "last_seen": None, "avatar_url": None}
        client[settings.mongodb_database].users.insert_one(document)
    except DuplicateKeyError as exc: raise SystemExit("Username or email already exists") from exc
    finally: client.close()
    print("Verified administrator created")


if __name__ == "__main__": main()
