import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe


@dataclass
class Ticket:
    user_id: str
    role: str
    expires_at: datetime


class RealtimeHub:
    def __init__(self) -> None:
        self._tickets: dict[str, Ticket] = {}
        self._lock = asyncio.Lock()
        self.started_at = datetime.now(UTC)

    async def issue_ticket(self, user_id: str, role: str) -> str:
        ticket = token_urlsafe(32)
        async with self._lock:
            self._tickets[ticket] = Ticket(
                user_id,
                role,
                datetime.now(UTC) + timedelta(seconds=30),
            )
        return ticket

    async def consume_ticket(self, raw: str) -> Ticket | None:
        async with self._lock:
            ticket = self._tickets.pop(raw, None)
        if not ticket or ticket.expires_at < datetime.now(UTC):
            return None
        return ticket


hub = RealtimeHub()
