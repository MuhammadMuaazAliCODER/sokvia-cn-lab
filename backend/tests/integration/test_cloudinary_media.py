import base64

import pytest

from app.services.media import media_service


@pytest.mark.integration
def test_live_cloudinary_authenticated_upload_and_delete(tmp_path):
    if not media_service.configured:
        pytest.skip("Cloudinary credentials are not configured")
    image = tmp_path / "sokvia-live-test.png"
    image.write_bytes(base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    ))
    uploaded = media_service.upload_path_sync(
        image, image.name, "image/png", "integration-test", "test",
    )
    try:
        assert uploaded["public_id"].startswith("sokvia/test/integration-test/")
        assert uploaded["resource_type"] == "image"
        assert uploaded["bytes"] > 0
    finally:
        media_service.delete_sync(uploaded["public_id"], uploaded["resource_type"])
