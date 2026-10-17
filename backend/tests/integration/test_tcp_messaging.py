import socket
import time
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from pymongo import MongoClient
from pymongo.server_api import ServerApi

from app.core.config import settings
from app.core.security import create_access_token
from app.tcp_server import SokviaTcpServer, receive_frame, send_frame


def receive_until(client: socket.socket, event_type: str, attempts: int = 20) -> dict:
    for _ in range(attempts):
        event = receive_frame(client)
        if event.get("type") == event_type:
            return event
    raise AssertionError(f"Did not receive {event_type}")


def wait_until(predicate, timeout: float = 3) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(0.02)
    raise AssertionError("Condition did not become true")


def connect_user(address: tuple[str, int], user_id: str) -> socket.socket:
    client = socket.create_connection(address, timeout=5)
    client.settimeout(5)
    send_frame(
        client,
        {
            "type": "auth",
            "payload": {"accessToken": create_access_token(user_id, "user")},
        },
    )
    ready = receive_until(client, "auth.ready")
    assert ready["payload"]["userId"] == user_id
    return client


@pytest.mark.integration
def test_four_clients_private_routing_receipts_and_persistence():
    if not settings.mongodb_uri:
        pytest.skip("MONGODB_URI is not configured")
    mongo = MongoClient(
        settings.mongodb_uri,
        server_api=ServerApi("1", strict=True, deprecation_errors=True),
        serverSelectionTimeoutMS=8_000,
        tz_aware=True,
    )
    database = mongo[settings.mongodb_database]
    prefix = f"tcp-test-{uuid4()}"
    user_ids = [f"{prefix}-user-{index}" for index in range(4)]
    conversation_id = f"{prefix}-conversation"
    now = datetime.now(UTC)
    server = SokviaTcpServer(("127.0.0.1", 0), database=database)
    clients: list[socket.socket] = []
    try:
        database.users.insert_many(
            [
                {
                    "_id": user_id,
                    "username": user_id,
                    "email": f"{user_id}@example.test",
                    "email_normalized": f"{user_id}@example.test",
                    "display_name": f"TCP User {index}",
                    "password_hash": "not-used",
                    "role": "user",
                    "status": "active",
                    "email_verified": True,
                    "created_at": now,
                }
                for index, user_id in enumerate(user_ids)
            ]
        )
        database.conversations.insert_one(
            {"_id": conversation_id, "kind": "direct", "direct_key": prefix, "created_at": now}
        )
        database.conversation_members.insert_many(
            [
                {
                    "_id": str(uuid4()),
                    "conversation_id": conversation_id,
                    "user_id": user_id,
                    "role": "member",
                    "joined_at": now,
                }
                for user_id in user_ids[:2]
            ]
        )
        server.start()
        clients = [connect_user(server.address, user_id) for user_id in user_ids]
        assert server.active_connections == 4
        assert server.online_user_ids == set(user_ids)

        first_client_id = str(uuid4())
        send_frame(
            clients[0],
            {
                "id": "send-a",
                "correlationId": "send-a",
                "type": "message.send",
                "payload": {
                    "conversationId": conversation_id,
                    "clientId": first_client_id,
                    "body": "hello from A",
                },
            },
        )
        accepted = receive_until(clients[0], "message.accepted")
        received_by_b = receive_until(clients[1], "message.created")
        assert accepted["payload"]["id"] == received_by_b["payload"]["id"]
        assert received_by_b["payload"]["body"] == "hello from A"
        assert database.messages.count_documents({"client_id": first_client_id}) == 1
        message_id = received_by_b["payload"]["id"]
        notification = database.notifications.find_one({
            "recipient_id": user_ids[1], "reference_id": conversation_id,
            "notification_type": "private_message",
        })
        assert notification and notification["dedup_key"] == f"message:{message_id}:{user_ids[1]}"
        assert database.notifications.count_documents({
            "recipient_id": user_ids[0], "reference_id": conversation_id,
        }) == 0

        send_frame(
            clients[0],
            {
                "correlationId": "deduplicated-send",
                "type": "message.send",
                "payload": {
                    "conversationId": conversation_id,
                    "clientId": first_client_id,
                    "body": "hello from A",
                },
            },
        )
        deduplicated = receive_until(clients[0], "message.accepted")
        assert deduplicated["payload"]["id"] == message_id
        assert database.messages.count_documents({"client_id": first_client_id}) == 1
        assert database.notifications.count_documents({"dedup_key": f"message:{message_id}:{user_ids[1]}"}) == 1

        send_frame(
            clients[1],
            {"type": "message.delivered", "payload": {"messageId": message_id}},
        )
        delivered = receive_until(clients[0], "message.delivered")
        assert delivered["payload"]["messageId"] == message_id
        send_frame(clients[1], {"type": "message.read", "payload": {"messageId": message_id}})
        read = receive_until(clients[0], "message.read")
        assert read["payload"]["status"] == "read"
        own_read = receive_until(clients[1], "message.read")
        assert own_read["payload"]["messageId"] == message_id
        receipt = database.message_receipts.find_one(
            {"message_id": message_id, "user_id": user_ids[1]}
        )
        assert receipt and receipt.get("read_at") and receipt.get("delivered_at")

        reply_client_id = str(uuid4())
        send_frame(
            clients[1],
            {
                "type": "message.send",
                "payload": {
                    "conversationId": conversation_id,
                    "clientId": reply_client_id,
                    "body": "reply from B",
                },
            },
        )
        reply = receive_until(clients[0], "message.created")
        assert reply["payload"]["senderId"] == user_ids[1]
        assert reply["payload"]["body"] == "reply from B"

        send_frame(
            clients[0],
            {
                "correlationId": "read-conversation",
                "type": "conversation.read",
                "payload": {"conversationId": conversation_id},
            },
        )
        conversation_read = receive_until(clients[0], "conversation.read")
        assert conversation_read["payload"]["conversationId"] == conversation_id
        assert conversation_read["payload"]["readCount"] == 1
        reply_read = receive_until(clients[1], "message.read")
        assert reply_read["payload"]["messageId"] == reply["payload"]["id"]
        assert database.message_receipts.find_one({
            "message_id": reply["payload"]["id"], "user_id": user_ids[0],
            "read_at": {"$exists": True},
        })

        send_frame(
            clients[2],
            {
                "type": "message.send",
                "payload": {
                    "conversationId": conversation_id,
                    "clientId": str(uuid4()),
                    "body": "unauthorized",
                },
            },
        )
        rejected = receive_until(clients[2], "message.failed")
        assert rejected["payload"]["code"] == "CONVERSATION_NOT_FOUND"

        second_a = connect_user(server.address, user_ids[0])
        clients.append(second_a)
        assert server.active_connections == 5
        assert len(server.online_user_ids) == 4
        clients[0].close()
        wait_until(lambda: server.active_connections == 4)
        assert user_ids[0] in server.online_user_ids

        server.stop()
        with pytest.raises((ConnectionError, OSError)):
            receive_frame(second_a)
    finally:
        for client in clients:
            client.close()
        server.stop()
        database.message_receipts.delete_many({"conversation_id": conversation_id})
        database.notifications.delete_many({"recipient_id": {"$in": user_ids}})
        database.messages.delete_many({"conversation_id": conversation_id})
        database.conversation_members.delete_many({"conversation_id": conversation_id})
        database.conversations.delete_one({"_id": conversation_id})
        database.users.delete_many({"_id": {"$in": user_ids}})
        mongo.close()
