import asyncio
import uuid

from app.realtime.hub import hub


class DummyWebSocket:
    def __init__(self) -> None:
        self.sent: list[dict] = []

    async def send_json(self, payload: dict) -> None:
        self.sent.append(payload)


def test_hub_tracks_connection_and_sends_events() -> None:
    async def run_test() -> None:
        ws = DummyWebSocket()
        hub._connections.clear()

        await hub.connect("user-123", ws)
        await hub.send_to_users({"user-123"}, "connection.ready", {"userId": "user-123"})

        assert ws.sent[0]["type"] == "connection.ready"
        assert "user-123" in hub._connections

        await hub.disconnect("user-123", ws)
        assert hub._connections.get("user-123", set()) == set()

        await hub.connect("user-123", ws)
        await hub.disconnect("user-123", ws)
        assert hub._connections.get("user-123", set()) == set()

        other_user = str(uuid.uuid4())
        await hub.connect(other_user, ws)
        await hub.disconnect(other_user, ws)
        assert hub._connections.get(other_user, set()) == set()

    asyncio.run(run_test())
