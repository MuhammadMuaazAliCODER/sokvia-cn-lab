from datetime import datetime

from fastapi import APIRouter, Query

from app.core.config import settings
from app.dependencies import CurrentUser, Db

router = APIRouter(prefix="/calls", tags=["calls"])


@router.get("/config")
async def call_config(_: CurrentUser) -> dict:
    """Return ICE configuration only to an authenticated Sokvia session."""
    return {
        "iceServers": settings.webrtc_ice_servers,
        "ringTimeoutSeconds": settings.call_ring_timeout_seconds,
    }


@router.get("")
async def call_history(
    user: CurrentUser,
    db: Db,
    cursor: datetime | None = None,
    limit: int = Query(default=30, ge=1, le=60),
) -> dict:
    query: dict = {"participants": user["_id"]}
    if cursor:
        query["started_at"] = {"$lt": cursor}
    rows = await db.calls.find(query).sort("started_at", -1).limit(limit + 1).to_list(limit + 1)
    peer_ids = {
        participant
        for row in rows[:limit]
        for participant in row.get("participants", [])
        if participant != user["_id"]
    }
    peers = {
        peer["_id"]: peer
        for peer in await db.users.find({"_id": {"$in": list(peer_ids)}}).to_list(len(peer_ids))
    } if peer_ids else {}
    items = []
    for row in rows[:limit]:
        peer_id = next((item for item in row.get("participants", []) if item != user["_id"]), "")
        peer = peers.get(peer_id, {})
        items.append({
            "id": row["_id"],
            "conversationId": row["conversation_id"],
            "peerId": peer_id,
            "peerName": peer.get("display_name", "Sokvia member"),
            "peerAvatarUrl": peer.get("avatar_url"),
            "kind": row.get("kind", "audio"),
            "direction": "outgoing" if row.get("caller_id") == user["_id"] else "incoming",
            "outcome": row.get("outcome") or row.get("state", "ended"),
            "startedAt": row["started_at"],
            "answeredAt": row.get("answered_at"),
            "endedAt": row.get("ended_at"),
        })
    return {
        "items": items,
        "nextCursor": rows[limit - 1]["started_at"].isoformat() if len(rows) > limit else None,
    }
