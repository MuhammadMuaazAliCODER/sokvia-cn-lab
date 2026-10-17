import socket
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from pymongo import MongoClient
from pymongo.server_api import ServerApi

from app.core.config import settings
from app.core.security import create_access_token
from app.tcp_server import SokviaTcpServer, receive_frame, send_frame


def receive_until(client: socket.socket, event_type: str, attempts: int = 30) -> dict:
    for _ in range(attempts):
        event = receive_frame(client)
        if event.get("type") == event_type:
            return event
    raise AssertionError(f"Did not receive {event_type}")


def connect_user(address: tuple[str, int], user_id: str) -> socket.socket:
    client = socket.create_connection(address, timeout=5)
    client.settimeout(5)
    send_frame(client, {
        "type": "auth",
        "payload": {"accessToken": create_access_token(user_id, "user")},
    })
    assert receive_until(client, "auth.ready")["payload"]["userId"] == user_id
    return client


def offer(call_id: str, conversation_id: str, target: str, kind: str = "audio") -> dict:
    return {
        "type": "call.offer",
        "payload": {
            "callId": call_id,
            "conversationId": conversation_id,
            "targetUserId": target,
            "kind": kind,
            "sdp": {"type": "offer", "sdp": "v=0\r\n"},
        },
    }


@pytest.mark.integration
def test_authorized_call_lifecycle_busy_replay_and_session_selection():
    if not settings.mongodb_uri:
        pytest.skip("MONGODB_URI is not configured")
    mongo = MongoClient(
        settings.mongodb_uri,
        server_api=ServerApi("1", strict=True, deprecation_errors=True),
        serverSelectionTimeoutMS=8_000,
        tz_aware=True,
    )
    database = mongo[settings.mongodb_database]
    prefix = f"call-test-{uuid4()}"
    users = [f"{prefix}-{letter}" for letter in "abc"]
    conversation_id = f"{prefix}-direct"
    now = datetime.now(UTC)
    server = SokviaTcpServer(("127.0.0.1", 0), database=database)
    clients: list[socket.socket] = []
    try:
        database.users.insert_many([{
            "_id": user_id,
            "username": user_id,
            "email": f"{user_id}@example.test",
            "email_normalized": f"{user_id}@example.test",
            "display_name": f"Caller {index}",
            "password_hash": "unused",
            "role": "user",
            "status": "active",
            "email_verified": True,
            "created_at": now,
        } for index, user_id in enumerate(users)])
        database.conversations.insert_one({
            "_id": conversation_id, "kind": "direct", "direct_key": prefix, "created_at": now,
        })
        database.conversation_members.insert_many([{
            "_id": str(uuid4()), "conversation_id": conversation_id,
            "user_id": user_id, "role": "member", "joined_at": now,
        } for user_id in users[:2]])
        server.start()
        caller = connect_user(server.address, users[0])
        callee = connect_user(server.address, users[1])
        callee_second = connect_user(server.address, users[1])
        outsider = connect_user(server.address, users[2])
        clients.extend([caller, callee, callee_second, outsider])

        call_id = str(uuid4())
        send_frame(caller, offer(call_id, conversation_id, users[1]))
        assert receive_until(caller, "call.ringing")["payload"]["callId"] == call_id
        assert receive_until(callee, "call.incoming")["payload"]["callerName"] == "Caller 0"
        receive_until(callee_second, "call.incoming")
        incoming_notice = database.notifications.find_one({
            "recipient_id": users[1], "reference_id": call_id,
            "notification_type": "incoming_call",
        })
        assert incoming_notice and incoming_notice["read_at"] is None

        send_frame(outsider, {
            "type": "call.answer",
            "payload": {"callId": call_id, "sdp": {"type": "answer", "sdp": "v=0\r\n"}},
        })
        assert receive_until(outsider, "call.error")["payload"]["code"] == "CALL_NOT_ANSWERABLE"

        send_frame(callee, {
            "type": "call.answer",
            "payload": {"callId": call_id, "sdp": {"type": "answer", "sdp": "v=0\r\n"}},
        })
        assert receive_until(caller, "call.answer")["payload"]["senderId"] == users[1]
        assert receive_until(callee_second, "call.taken")["payload"]["callId"] == call_id
        resolved_notice = database.notifications.find_one({"_id": incoming_notice["_id"]})
        assert resolved_notice and resolved_notice["read_at"] and resolved_notice["dismissed_at"]
        send_frame(callee_second, {
            "type": "call.answer",
            "payload": {"callId": call_id, "sdp": {"type": "answer", "sdp": "v=0\r\n"}},
        })
        assert receive_until(callee_second, "call.error")["payload"]["code"] == "CALL_NOT_ANSWERABLE"

        candidate = {"candidate": "candidate:1 1 UDP 1 127.0.0.1 5000 typ host"}
        send_frame(caller, {"type": "call.ice", "payload": {"callId": call_id, "candidate": candidate}})
        assert receive_until(callee, "call.ice")["payload"]["senderId"] == users[0]
        send_frame(outsider, {"type": "call.ice", "payload": {"callId": call_id, "candidate": candidate}})
        assert receive_until(outsider, "call.error")["payload"]["code"] == "CALL_NOT_ALLOWED"

        send_frame(caller, {"type": "call.connected", "payload": {"callId": call_id}})
        receive_until(caller, "call.connected")
        receive_until(callee, "call.connected")
        send_frame(callee, {"type": "call.end", "payload": {"callId": call_id}})
        assert receive_until(caller, "call.ended")["payload"]["reason"] == "ended"
        assert database.calls.find_one({"_id": call_id})["outcome"] == "ended"

        send_frame(caller, offer(call_id, conversation_id, users[1]))
        assert receive_until(caller, "call.error")["payload"]["code"] == "STALE_CALL"

        second_id = str(uuid4())
        send_frame(caller, offer(second_id, conversation_id, users[1], "video"))
        receive_until(caller, "call.ringing")
        receive_until(callee, "call.incoming")
        receive_until(callee_second, "call.incoming")
        send_frame(callee, offer(str(uuid4()), conversation_id, users[0]))
        assert receive_until(callee, "call.error")["payload"]["code"] == "USER_BUSY"
        send_frame(callee, {"type": "call.reject", "payload": {"callId": second_id}})
        assert receive_until(caller, "call.declined")["payload"]["reason"] == "declined"

        disconnect_id = str(uuid4())
        send_frame(caller, offer(disconnect_id, conversation_id, users[1]))
        receive_until(caller, "call.ringing")
        receive_until(callee, "call.incoming")
        receive_until(callee_second, "call.incoming")
        send_frame(callee, {
            "type": "call.answer",
            "payload": {"callId": disconnect_id, "sdp": {"type": "answer", "sdp": "v=0\r\n"}},
        })
        receive_until(caller, "call.answer")
        receive_until(callee_second, "call.taken")
        callee.close()
        assert receive_until(caller, "call.ended")["payload"]["reason"] == "disconnected"

        send_frame(outsider, offer(str(uuid4()), conversation_id, users[1]))
        assert receive_until(outsider, "call.error")["payload"]["code"] == "CALL_NOT_ALLOWED"
        assert server.active_calls == 0
    finally:
        for client in clients:
            client.close()
        server.stop()
        database.calls.delete_many({"participants": {"$in": users}})
        database.notifications.delete_many({"recipient_id": {"$in": users}})
        database.conversation_members.delete_many({"conversation_id": conversation_id})
        database.conversations.delete_one({"_id": conversation_id})
        database.users.delete_many({"_id": {"$in": users}})
        mongo.close()
