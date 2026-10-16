from fastapi import APIRouter

from app.core.config import settings
from app.dependencies import CurrentUser

router = APIRouter(prefix="/calls", tags=["calls"])


@router.get("/config")
async def call_config(_: CurrentUser) -> dict:
    """Return ICE configuration only to an authenticated Sokvia session."""
    return {
        "iceServers": settings.webrtc_ice_servers,
        "ringTimeoutSeconds": settings.call_ring_timeout_seconds,
    }
