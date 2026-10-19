import asyncio
import json
import logging
import struct
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from pymongo.errors import PyMongoError

from app.core.config import settings
from app.core.security import create_access_token
from app.db import mongo
from app.realtime import hub
from app.routers import (
    admin,
    auth,
    calls,
    conversations,
    feedback,
    groups,
    media,
    notifications,
    reports,
    users,
)
from app.tcp_server import FILE_CHUNK_MAGIC, MAX_FRAME, tcp_server

import utils.transport
import utils.session
logger = logging.getLogger("sokvia.dependencies")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await mongo.connect()
    app.state.database = mongo.database
    tcp_server.start()
    app.state.tcp_server = tcp_server
    try:
        yield
    finally:
        tcp_server.stop()
        await mongo.close()


app = FastAPI(
    title="Sokvia API",
    version="0.1.0",
    description="REST, native WebSocket, and WebRTC signaling backend for Sokvia.",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth.router, prefix=settings.api_prefix)
app.include_router(users.router, prefix=settings.api_prefix)
app.include_router(conversations.router, prefix=settings.api_prefix)
app.include_router(groups.router, prefix=settings.api_prefix)
app.include_router(media.router, prefix=settings.api_prefix)
app.include_router(calls.router, prefix=settings.api_prefix)
app.include_router(reports.router, prefix=settings.api_prefix)
app.include_router(feedback.router, prefix=settings.api_prefix)
app.include_router(notifications.router, prefix=settings.api_prefix)
app.include_router(admin.router, prefix=settings.api_prefix)
app.include_router(feedback.admin_router, prefix=settings.api_prefix)


@app.exception_handler(PyMongoError)
async def mongodb_unavailable(_: Request, exc: PyMongoError) -> JSONResponse:
    logger.warning("MongoDB operation unavailable error=%s", type(exc).__name__)
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={"detail": "The Sokvia data service is temporarily unavailable. Please retry."},
        headers={"Retry-After": "3"},
    )


@app.get("/", include_in_schema=False)
async def root() -> RedirectResponse:
    return RedirectResponse(url="/docs")


@app.get("/health")
@app.get("/health/ready")
async def health() -> JSONResponse:
    result = await mongo.health()
    tcp_connected = tcp_server.listener is not None and tcp_server.accept_thread is not None
    healthy = result.connected and tcp_connected
    content = {
        "status": "healthy" if result.connected and tcp_connected else "unavailable",
        "service": "sokvia-api",
        "database": result.database,
        "databaseConnected": result.connected,
        "indexesInitialized": result.indexes_initialized,
        "tcpServerConnected": tcp_connected,
        "tcpConnections": tcp_server.active_connections,
    }
    return JSONResponse(status_code=200 if healthy else 503, content=content)


@app.get("/health/live")
async def liveness() -> dict:
    return {"status": "alive", "service": "sokvia-api"}


async def write_tcp_frame(writer: asyncio.StreamWriter, payload: dict[str, Any]) -> None:
    encoded = json.dumps(payload, separators=(",", ":")).encode()
    if not encoded or len(encoded) > MAX_FRAME:
        raise ValueError("Invalid TCP frame length")
    writer.write(struct.pack("!I", len(encoded)) + encoded)
    await writer.drain()


async def write_tcp_packet(writer: asyncio.StreamWriter, payload: bytes) -> None:
    if not payload or len(payload) > MAX_FRAME or not payload.startswith(FILE_CHUNK_MAGIC):
        raise ValueError("Invalid TCP binary packet")
    writer.write(struct.pack("!I", len(payload)) + payload)
    await writer.drain()


async def read_tcp_frame(reader: asyncio.StreamReader) -> dict[str, Any]:
    size = struct.unpack("!I", await reader.readexactly(4))[0]
    if size <= 0 or size > MAX_FRAME:
        raise ValueError("Invalid TCP frame length")
    value = json.loads((await reader.readexactly(size)).decode())
    if not isinstance(value, dict):
        raise TypeError("TCP frame must contain an object")
    return value


@app.websocket("/api/v1/ws")
@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, ticket: str = "") -> None:
    ticket_data = await hub.consume_ticket(websocket.app.state.database, ticket)
    if not ticket_data:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Invalid or expired ticket")
        return
    try:
        reader, writer = await asyncio.open_connection(*tcp_server.address)
        await write_tcp_frame(
            writer,
            {
                "type": "auth",
                "payload": {
                    "accessToken": create_access_token(ticket_data.user_id, ticket_data.role),
                },
            },
        )
        ready = await asyncio.wait_for(read_tcp_frame(reader), timeout=5)
        if ready.get("type") != "auth.ready":
            raise ConnectionError("TCP authentication failed")
    except (OSError, ValueError, TypeError, ConnectionError, TimeoutError, asyncio.IncompleteReadError):
        await websocket.close(code=status.WS_1013_TRY_AGAIN_LATER, reason="Messaging service unavailable")
        return

    await websocket.accept()
    await websocket.send_json({**ready, "type": "connection.ready"})

    async def browser_to_tcp() -> None:
        while True:
            message = await websocket.receive()
            if message.get("bytes") is not None:
                await write_tcp_packet(writer, message["bytes"])
                continue
            raw = message.get("text")
            if raw is None:
                raise WebSocketDisconnect()
            event = json.loads(raw)
            if not isinstance(event, dict):
                raise TypeError("WebSocket event must be an object")
            await write_tcp_frame(writer, event)

    async def tcp_to_browser() -> None:
        while True:
            await websocket.send_json(await read_tcp_frame(reader))

    tasks = {
        asyncio.create_task(browser_to_tcp()),
        asyncio.create_task(tcp_to_browser()),
    }
    try:
        _, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
    except (WebSocketDisconnect, ValueError, TypeError, OSError, asyncio.IncompleteReadError):
        pass
    finally:
        for task in tasks:
            task.cancel()
        writer.close()
        await writer.wait_closed()
