from pathlib import Path

import cloudinary.uploader
import pytest
from cloudinary.exceptions import Error as CloudinaryError

from app.core.config import settings
from app.services.media import (
    MediaValidationError,
    media_service,
    safe_filename,
    validate_signature,
)


def test_safe_filename_removes_paths_and_control_characters():
    assert safe_filename("../../private/<report>.pdf") == "_report_.pdf"


def test_signature_validation_accepts_png_and_rejects_mismatch(tmp_path: Path):
    image = tmp_path / "image.png"
    image.write_bytes(b"\x89PNG\r\n\x1a\n" + b"safe-test-content")
    validate_signature(image, "image/png")
    with pytest.raises(MediaValidationError, match="does not match"):
        validate_signature(image, "application/pdf")


def test_signature_validation_rejects_unsupported_type(tmp_path: Path):
    executable = tmp_path / "file.exe"
    executable.write_bytes(b"MZ")
    with pytest.raises(MediaValidationError, match="Unsupported"):
        validate_signature(executable, "application/x-msdownload")


def test_cloudinary_upload_failure_is_propagated_without_fake_success(tmp_path: Path, monkeypatch):
    image = tmp_path / "image.png"
    image.write_bytes(b"\x89PNG\r\n\x1a\nvalid")
    monkeypatch.setattr(settings, "cloudinary_cloud_name", "test")
    monkeypatch.setattr(settings, "cloudinary_api_key", "test")
    monkeypatch.setattr(settings, "cloudinary_api_secret", "test")
    monkeypatch.setattr(cloudinary.uploader, "upload", lambda *_args, **_kwargs: (_ for _ in ()).throw(CloudinaryError("provider unavailable")))
    with pytest.raises(CloudinaryError, match="provider unavailable"):
        media_service.upload_path_sync(image, "image.png", "image/png", "user", "chat")


def test_cloudinary_delete_failure_is_propagated(monkeypatch):
    monkeypatch.setattr(settings, "cloudinary_cloud_name", "test")
    monkeypatch.setattr(settings, "cloudinary_api_key", "test")
    monkeypatch.setattr(settings, "cloudinary_api_secret", "test")
    monkeypatch.setattr(cloudinary.uploader, "destroy", lambda *_args, **_kwargs: (_ for _ in ()).throw(CloudinaryError("delete unavailable")))
    with pytest.raises(CloudinaryError, match="delete unavailable"):
        media_service.delete_sync("sokvia/test/id", "image")
