from pathlib import Path

import pytest

from app.services.media import MediaValidationError, safe_filename, validate_signature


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
