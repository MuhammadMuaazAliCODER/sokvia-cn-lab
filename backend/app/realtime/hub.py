import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe
from typing import Any


@dataclass
class Ticket:
    user_id: str
    role: str
    expires_at: datetime


class RealtimeHub:
    def __init__(self) -> None:
        self.started_at = datetime.now(UTC)
        self._connections: dict[str, set[Any]] = {}

    async def connect(self, user_id: str, websocket: Any) -> None:
        key = str(user_id)
        self._connections.setdefault(key, set()).add(websocket)

    async def disconnect(self, user_id: str, websocket: Any) -> None:
        key = str(user_id)
        connections = self._connections.get(key)
        if not connections:
            return
        connections.discard(websocket)
        if not connections:
            self._connections.pop(key, None)

    async def send_to_users(
        self,
        user_ids: set[str],
        event_type: str,
        payload: dict[str, Any],
        *,
        correlation_id: str | None = None,
    ) -> int:
        sent = 0
        event = {
            "id": str(uuid.uuid4()),
            "type": event_type,
            "timestamp": datetime.now(UTC).isoformat(),
            "payload": payload,
        }
        if correlation_id is not None:
            event["correlationId"] = correlation_id

        for user_id in user_ids:
            for websocket in list(self._connections.get(str(user_id), set())):
                try:
                    await websocket.send_json(event)
                    sent += 1
                except Exception:
                    self._connections.get(str(user_id), set()).discard(websocket)
        for key in list(self._connections):
            if not self._connections[key]:
                self._connections.pop(key, None)
        return sent

    async def issue_ticket(self, database: Any, user_id: str, role: str) -> str:
        ticket = token_urlsafe(32)
        expires_at = datetime.now(UTC) + timedelta(seconds=30)
        await database.ws_tickets.insert_one({
            "_id": sha256(ticket.encode()).hexdigest(),
            "user_id": user_id,
            "role": role,
            "expires_at": expires_at,
        })
        return ticket

    async def consume_ticket(self, database: Any, raw: str) -> Ticket | None:
        if not raw:
            return None
        document = await database.ws_tickets.find_one_and_delete({
            "_id": sha256(raw.encode()).hexdigest(),
            "expires_at": {"$gte": datetime.now(UTC)},
        })
        if not document:
            return None
        return Ticket(document["user_id"], document["role"], document["expires_at"])


hub = RealtimeHub()
