"""Perform a valid, non-destructive production WebSocket handshake and ping."""

from __future__ import annotations

import asyncio
import json
from datetime import UTC, datetime
from uuid import uuid4

import websockets

from app.db import mongo
from app.realtime import hub


PRODUCTION_WS_URL = "wss://sokviabackend.vercel.app/ws"
PRODUCTION_ORIGIN = "https://sokvia.vercel.app"


async def main() -> None:
    await mongo.connect()
    try:
        user = await mongo.database.users.find_one(
            {"status": "active", "email_verified": True},
            {"_id": 1, "role": 1},
        )
        if not user:
            raise RuntimeError("No active verified account is available for the diagnostic")

        ticket = await hub.issue_ticket(mongo.database, user["_id"], user["role"])
        correlation_id = str(uuid4())
        async with websockets.connect(
            f"{PRODUCTION_WS_URL}?ticket={ticket}",
            origin=PRODUCTION_ORIGIN,
            open_timeout=20,
            close_timeout=5,
        ) as socket:
            ready = json.loads(await asyncio.wait_for(socket.recv(), timeout=20))
            if ready.get("type") != "connection.ready":
                raise RuntimeError(f"Expected connection.ready, received {ready.get('type')!r}")

            await socket.send(json.dumps({
                "id": str(uuid4()),
                "type": "ping",
                "timestamp": datetime.now(UTC).isoformat(),
                "correlationId": correlation_id,
                "payload": {},
            }))
            deadline = asyncio.get_running_loop().time() + 10
            while True:
                remaining = deadline - asyncio.get_running_loop().time()
                if remaining <= 0:
                    raise TimeoutError("The socket opened, but no correlated pong arrived")
                event = json.loads(await asyncio.wait_for(socket.recv(), timeout=remaining))
                if event.get("type") == "pong" and event.get("correlationId") == correlation_id:
                    break
            print("production websocket: connection.ready + correlated pong received")
    finally:
        await mongo.close()


if __name__ == "__main__":
    asyncio.run(main())
