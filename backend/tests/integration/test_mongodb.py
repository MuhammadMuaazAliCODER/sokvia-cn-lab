import pytest
from pymongo import AsyncMongoClient
from pymongo.server_api import ServerApi

from app.core.config import settings


@pytest.mark.integration
@pytest.mark.anyio
async def test_real_mongodb_ping():
    uri = settings.mongodb_uri
    if not uri:
        pytest.skip("MONGODB_URI is not configured")
    client = AsyncMongoClient(
        uri,
        server_api=ServerApi("1", strict=True, deprecation_errors=True),
        serverSelectionTimeoutMS=8_000,
    )
    try:
        result = await client.admin.command("ping")
        assert result["ok"] == 1
    finally:
        await client.close()
