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
