import asyncio
import re
import tempfile
from pathlib import Path
from typing import BinaryIO
from uuid import uuid4

import cloudinary
import cloudinary.uploader

from app.core.config import settings

ALLOWED_TYPES = {
    "image/jpeg", "image/png", "image/gif", "image/webp",
    "video/mp4", "video/webm", "video/quicktime",
    "audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav",
    "application/pdf", "text/plain", "application/zip",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


class MediaConfigurationError(RuntimeError): pass
class MediaValidationError(ValueError): pass


def safe_filename(value: str) -> str:
    name = Path(value).name[:160]
    name = re.sub(r"[^A-Za-z0-9._ ()-]", "_", name).strip(". ")
    return name or "attachment"


def resource_type_for(content_type: str) -> str:
    if content_type.startswith("image/"):
        return "image"
    if content_type.startswith(("video/", "audio/")):
        return "video"
    return "raw"


def validate_signature(path: Path, declared_type: str) -> None:
    if declared_type not in ALLOWED_TYPES:
        raise MediaValidationError("Unsupported file type")
    with path.open("rb") as source:
        head = source.read(32)
    valid = True
    if declared_type == "image/jpeg": valid = head.startswith(b"\xff\xd8\xff")
    elif declared_type == "image/png": valid = head.startswith(b"\x89PNG\r\n\x1a\n")
    elif declared_type == "image/gif": valid = head.startswith((b"GIF87a", b"GIF89a"))
    elif declared_type == "image/webp": valid = head.startswith(b"RIFF") and head[8:12] == b"WEBP"
    elif declared_type == "application/pdf": valid = head.startswith(b"%PDF-")
    elif declared_type in {"application/zip", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}: valid = head.startswith(b"PK")
    elif declared_type in {"video/webm", "audio/webm"}: valid = head.startswith(b"\x1aE\xdf\xa3")
    elif declared_type in {"video/mp4", "audio/mp4", "video/quicktime"}: valid = len(head) >= 12 and head[4:8] == b"ftyp"
    elif declared_type == "audio/ogg": valid = head.startswith(b"OggS")
    elif declared_type == "audio/mpeg": valid = head.startswith(b"ID3") or (len(head) > 1 and head[0] == 0xFF and head[1] & 0xE0 == 0xE0)
    elif declared_type == "audio/wav": valid = head.startswith(b"RIFF") and head[8:12] == b"WAVE"
    elif declared_type == "text/plain":
        try: head.decode("utf-8")
        except UnicodeDecodeError: valid = False
    if not valid:
        raise MediaValidationError("File content does not match its declared type")


class CloudinaryMediaService:
    def __init__(self) -> None:
        cloudinary.config(cloud_name=settings.cloudinary_cloud_name, api_key=settings.cloudinary_api_key, api_secret=settings.cloudinary_api_secret, secure=True)

    @property
    def configured(self) -> bool:
        return bool(settings.cloudinary_cloud_name and settings.cloudinary_api_key and settings.cloudinary_api_secret)

    async def upload(self, source: BinaryIO, filename: str, content_type: str, owner_id: str, category: str, max_bytes: int | None = None) -> dict:
        if not self.configured: raise MediaConfigurationError("Cloudinary is not configured")
        if content_type not in ALLOWED_TYPES: raise MediaValidationError("Unsupported file type")
        suffix = Path(filename).suffix[:12]
        with tempfile.NamedTemporaryFile(prefix="sokvia-", suffix=suffix, delete=True) as temporary:
            size = 0
            while chunk := source.read(1024 * 1024):
                size += len(chunk)
                if size > (max_bytes or settings.max_upload_bytes): raise MediaValidationError("File exceeds upload limit")
                temporary.write(chunk)
            temporary.flush()
            metadata = await asyncio.to_thread(
                self.upload_path_sync, Path(temporary.name), filename, content_type,
                owner_id, category, max_bytes,
            )
        return metadata

    def upload_path_sync(self, path: Path, filename: str, content_type: str, owner_id: str, category: str, max_bytes: int | None = None) -> dict:
        if not self.configured:
            raise MediaConfigurationError("Cloudinary is not configured")
        size = path.stat().st_size
        limit = max_bytes or settings.max_upload_bytes
        if size <= 0 or size > limit:
            raise MediaValidationError("File exceeds upload limit" if size > limit else "File is empty")
        validate_signature(path, content_type)
        resource_type = resource_type_for(content_type)
        public_id = f"sokvia/{category}/{owner_id}/{uuid4()}"
        result = cloudinary.uploader.upload(
            str(path), public_id=public_id, resource_type=resource_type,
            type="authenticated", overwrite=False,
            timeout=settings.cloudinary_upload_timeout_seconds,
        )
        if resource_type == "image" and (result.get("width", 0) > 8192 or result.get("height", 0) > 8192):
            self.delete_sync(result["public_id"], resource_type)
            raise MediaValidationError("Image dimensions exceed the 8192 pixel limit")
        return {
            "public_id": result["public_id"], "resource_type": resource_type,
            "bytes": result.get("bytes", size), "format": result.get("format"),
            "content_type": content_type, "original_name": safe_filename(filename),
            "width": result.get("width"), "height": result.get("height"),
            "duration": result.get("duration"),
        }

    async def delete(self, public_id: str, resource_type: str) -> None:
        if not self.configured: raise MediaConfigurationError("Cloudinary is not configured")
        await asyncio.to_thread(self.delete_sync, public_id, resource_type)

    def delete_sync(self, public_id: str, resource_type: str) -> None:
        if not self.configured:
            raise MediaConfigurationError("Cloudinary is not configured")
        cloudinary.uploader.destroy(
            public_id, resource_type=resource_type, type="authenticated",
            invalidate=True, timeout=settings.cloudinary_upload_timeout_seconds,
        )

    def signed_delivery_url(self, public_id: str, resource_type: str) -> str:
        if not self.configured: raise MediaConfigurationError("Cloudinary is not configured")
        return cloudinary.CloudinaryResource(
            public_id, type="authenticated", resource_type=resource_type,
        ).build_url(sign_url=True, secure=True)


media_service = CloudinaryMediaService()
