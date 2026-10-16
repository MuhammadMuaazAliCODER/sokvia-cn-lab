import hashlib
import socket
import struct
import time
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from pymongo import MongoClient
from pymongo.server_api import ServerApi

from app.core.config import settings
from app.core.security import create_access_token
from app.tcp_server import SokviaTcpServer, encode_file_chunk, receive_frame, send_frame


def receive_until(client: socket.socket, event_type: str, attempts: int = 30) -> dict:
    for _ in range(attempts):
        event = receive_frame(client)
        if event.get("type") == event_type:
            return event
    raise AssertionError(f"Did not receive {event_type}")


def connect_user(address: tuple[str, int], user_id: str) -> socket.socket:
    client = socket.create_connection(address, timeout=5)
    client.settimeout(10)
    send_frame(client, {"type": "auth", "payload": {"accessToken": create_access_token(user_id, "user")}})
    assert receive_until(client, "auth.ready")["payload"]["userId"] == user_id
    return client


def send_binary(client: socket.socket, transfer_id: str, sequence: int, data: bytes) -> None:
    packet = encode_file_chunk(transfer_id, sequence, data)
    client.sendall(struct.pack("!I", len(packet)) + packet)


@pytest.mark.integration
def test_socket_media_transfer_persistence_notification_cancel_and_order(monkeypatch):
    if not settings.mongodb_uri:
        pytest.skip("MONGODB_URI is not configured")
    mongo = MongoClient(settings.mongodb_uri, server_api=ServerApi("1", strict=True), serverSelectionTimeoutMS=8_000, tz_aware=True)
    database = mongo[settings.mongodb_database]
    prefix = f"media-test-{uuid4()}"
    users = [f"{prefix}-a", f"{prefix}-b"]
    conversation_id = f"{prefix}-conversation"
    now = datetime.now(UTC)
    server = SokviaTcpServer(("127.0.0.1", 0), database=database)
    clients: list[socket.socket] = []
    uploaded: list[str] = []

    def fake_upload(path, filename, content_type, owner_id, category):
        uploaded.append(str(path))
        return {
            "public_id": f"sokvia/test/{uuid4()}", "resource_type": "image",
            "bytes": path.stat().st_size, "format": "png", "content_type": content_type,
            "original_name": filename, "width": 1, "height": 1, "duration": None,
        }

    monkeypatch.setattr("app.tcp_server.media_service.upload_path_sync", fake_upload)
    monkeypatch.setattr("app.tcp_server.media_service.delete_sync", lambda *_: None)
    try:
        database.users.insert_many([{
            "_id": user_id, "username": user_id, "email": f"{user_id}@example.com",
            "email_normalized": f"{user_id}@example.com", "display_name": user_id,
            "password_hash": "unused", "role": "user", "status": "active",
            "email_verified": True, "created_at": now,
        } for user_id in users])
        database.conversations.insert_one({"_id": conversation_id, "kind": "direct", "direct_key": prefix, "created_at": now})
        database.conversation_members.insert_many([{
            "_id": str(uuid4()), "conversation_id": conversation_id,
            "user_id": user_id, "role": "member", "joined_at": now,
        } for user_id in users])
        server.start()
        clients = [connect_user(server.address, user_id) for user_id in users]

        content = b"\x89PNG\r\n\x1a\n" + b"chunked-media-content"
        transfer_id = str(uuid4())
        client_id = str(uuid4())
        send_frame(clients[0], {
            "type": "file.start", "correlationId": "media-start",
            "payload": {"transferId": transfer_id, "conversationId": conversation_id,
                "clientId": client_id, "filename": "photo.png", "contentType": "image/png",
                "bytes": len(content), "sha256": hashlib.sha256(content).hexdigest()},
        })
        assert receive_until(clients[0], "file.ready")["payload"]["transferId"] == transfer_id
        send_binary(clients[0], transfer_id, 0, content[:10])
        assert receive_until(clients[0], "file.progress")["payload"]["receivedBytes"] == 10
        send_binary(clients[0], transfer_id, 1, content[10:])
        receive_until(clients[0], "file.progress")
        send_frame(clients[0], {"type": "file.complete", "payload": {"transferId": transfer_id}})
        completed = receive_until(clients[0], "file.complete")
        delivered = receive_until(clients[1], "message.created")
        message = completed["payload"]["message"]
        assert message["id"] == delivered["payload"]["id"]
        assert message["attachments"][0]["originalName"] == "photo.png"
        assert database.messages.count_documents({"client_id": client_id}) == 1
        attachment = database.attachments.find_one({"client_id": client_id})
        assert attachment and attachment["conversation_id"] == conversation_id
        assert attachment["message_id"] == message["id"]

        duplicate_id = str(uuid4())
        send_frame(clients[0], {"type": "file.start", "payload": {
            "transferId": duplicate_id, "conversationId": conversation_id,
            "clientId": client_id, "filename": "photo.png", "contentType": "image/png",
            "bytes": len(content), "sha256": hashlib.sha256(content).hexdigest(),
        }})
        duplicate = receive_until(clients[0], "file.complete")
        assert duplicate["payload"]["message"]["id"] == message["id"]
        assert database.messages.count_documents({"client_id": client_id}) == 1

        cancel_id = str(uuid4())
        send_frame(clients[0], {"type": "file.start", "payload": {
            "transferId": cancel_id, "conversationId": conversation_id,
            "clientId": str(uuid4()), "filename": "cancel.png", "contentType": "image/png",
            "bytes": len(content), "sha256": hashlib.sha256(content).hexdigest(),
        }})
        receive_until(clients[0], "file.ready")
        send_frame(clients[0], {"type": "file.cancel", "payload": {"transferId": cancel_id}})
        assert receive_until(clients[0], "file.cancelled")["payload"]["transferId"] == cancel_id
        assert cancel_id not in server.transfers

        order_id = str(uuid4())
        send_frame(clients[0], {"type": "file.start", "payload": {
            "transferId": order_id, "conversationId": conversation_id,
            "clientId": str(uuid4()), "filename": "order.png", "contentType": "image/png",
            "bytes": len(content), "sha256": hashlib.sha256(content).hexdigest(),
        }})
        receive_until(clients[0], "file.ready")
        send_binary(clients[0], order_id, 1, content)
        assert receive_until(clients[0], "file.error")["payload"]["code"] == "CHUNK_OUT_OF_ORDER"
        assert order_id not in server.transfers

        concurrent_ids = [str(uuid4()), str(uuid4())]
        for index, client in enumerate(clients):
            send_frame(client, {"type": "file.start", "payload": {
                "transferId": concurrent_ids[index], "conversationId": conversation_id,
                "clientId": str(uuid4()), "filename": f"concurrent-{index}.png",
                "contentType": "image/png", "bytes": len(content),
                "sha256": hashlib.sha256(content).hexdigest(),
            }})
            receive_until(client, "file.ready")
        assert all(transfer_id in server.transfers for transfer_id in concurrent_ids)
        for index, client in enumerate(clients):
            send_binary(client, concurrent_ids[index], 0, content)
            receive_until(client, "file.progress")
            send_frame(client, {"type": "file.cancel", "payload": {"transferId": concurrent_ids[index]}})
            receive_until(client, "file.cancelled")
        assert all(transfer_id not in server.transfers for transfer_id in concurrent_ids)
        deadline = time.monotonic() + 2
        while not uploaded and time.monotonic() < deadline:
            time.sleep(.02)
        assert uploaded
    finally:
        for client in clients:
            client.close()
        server.stop()
        database.message_receipts.delete_many({"conversation_id": conversation_id})
        database.attachments.delete_many({"conversation_id": conversation_id})
        database.messages.delete_many({"conversation_id": conversation_id})
        database.conversation_members.delete_many({"conversation_id": conversation_id})
        database.conversations.delete_one({"_id": conversation_id})
        database.users.delete_many({"_id": {"$in": users}})
        mongo.close()
