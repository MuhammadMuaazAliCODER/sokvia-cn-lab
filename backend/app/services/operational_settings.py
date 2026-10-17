from typing import Any

from app.core.config import settings

DEFAULTS = {
    "registration_enabled": True,
    "group_creation_enabled": True,
    "max_group_members": settings.max_group_members,
    "max_upload_bytes": settings.max_upload_bytes,
}


async def get_operational_settings(db: Any) -> dict:
    document = await db.system_settings.find_one({"_id": "operations"})
    stored = {key: document[key] for key in DEFAULTS if document and key in document}
    return {**DEFAULTS, **stored}
