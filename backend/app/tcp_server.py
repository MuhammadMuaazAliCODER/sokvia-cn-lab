"""Sokvia's native, threaded TCP messaging server.

Every frame is a four-byte unsigned big-endian length followed by UTF-8 JSON,
or an SKFC binary chunk packet for an active authenticated media transfer.
Browser clients never connect to this port directly. FastAPI's WebSocket
gateway creates one authenticated TCP connection for each browser WebSocket.
"""

from __future__ import annotations

import hashlib
import json
import os
import socket
import struct
import tempfile
import threading
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import jwt
from cloudinary.exceptions import Error as CloudinaryError
from pymongo import MongoClient, UpdateOne
from pymongo.errors import DuplicateKeyError, PyMongoError
from pymongo.server_api import ServerApi

from app.core.config import settings
from app.core.security import decode_access_token
from app.services.media import (
    ALLOWED_TYPES,
    MediaConfigurationError,
    MediaValidationError,
    media_service,
    safe_filename,
)

FILE_CHUNK_MAGIC = b"SKFC"
FILE_CHUNK_HEADER_BYTES = 44
MAX_FRAME = max(1024 * 1024, settings.media_chunk_bytes + FILE_CHUNK_HEADER_BYTES)


def receive_exact(sock: socket.socket, length: int) -> bytes:
    chunks = bytearray()
    while len(chunks) < length:
        chunk = sock.recv(length - len(chunks))
        if not chunk:
            raise ConnectionError("Connection closed")
        chunks.extend(chunk)
    return bytes(chunks)


def receive_packet(sock: socket.socket) -> dict[str, Any]:
    length = struct.unpack("!I", receive_exact(sock, 4))[0]
    if length <= 0 or length > MAX_FRAME:
        raise ValueError("Invalid frame length")
    raw = receive_exact(sock, length)
    if raw.startswith(FILE_CHUNK_MAGIC):
        if len(raw) <= FILE_CHUNK_HEADER_BYTES:
            raise ValueError("Invalid binary chunk")
        return {
            "type": "file.chunk", "transferId": raw[4:40].decode("ascii"),
            "sequence": struct.unpack("!I", raw[40:44])[0], "data": raw[44:],
        }
    value = json.loads(raw.decode("utf-8"))
    if not isinstance(value, dict):
        raise TypeError("Frame must contain a JSON object")
    return value


def receive_frame(sock: socket.socket) -> dict[str, Any]:
    value = receive_packet(sock)
    if value.get("type") == "file.chunk" and "data" in value:
        raise TypeError("Expected a JSON frame")
    return value


def encode_file_chunk(transfer_id: str, sequence: int, data: bytes) -> bytes:
    encoded_id = transfer_id.encode("ascii")
    if len(encoded_id) != 36 or not data or len(data) > settings.media_chunk_bytes:
        raise ValueError("Invalid file chunk")
    return FILE_CHUNK_MAGIC + encoded_id + struct.pack("!I", sequence) + data


def send_frame(sock: socket.socket, payload: dict[str, Any]) -> None:
    encoded = json.dumps(payload, default=str, separators=(",", ":")).encode()
    if not encoded or len(encoded) > MAX_FRAME:
        raise ValueError("Invalid frame length")
    sock.sendall(struct.pack("!I", len(encoded)) + encoded)


def envelope(event_type: str, payload: dict[str, Any], correlation_id: str | None = None) -> dict[str, Any]:
    event = {
        "id": str(uuid4()),
        "type": event_type,
        "timestamp": datetime.now(UTC).isoformat(),
        "payload": payload,
    }
    if correlation_id:
        event["correlationId"] = correlation_id
    return event


@dataclass(eq=False)
class ClientConnection:
    sock: socket.socket
    address: tuple[str, int]
    user_id: str
    session_id: str = field(default_factory=lambda: str(uuid4()))
    connected_monotonic: float = field(default_factory=time.monotonic)
    send_lock: threading.Lock = field(default_factory=threading.Lock)

    def send(self, event: dict[str, Any]) -> None:
        with self.send_lock:
            send_frame(self.sock, event)

    def close(self) -> None:
        try:
            self.sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        self.sock.close()


@dataclass
class FileTransfer:
    transfer_id: str
    session_id: str
    connection: ClientConnection
    user_id: str
    conversation_id: str
    client_id: str
    filename: str
    content_type: str
    expected_bytes: int
    expected_sha256: str
    category: str
    caption: str
    duration: float | None
    temp_path: str
    next_sequence: int = 0
    received_bytes: int = 0
    digest: Any = field(default_factory=hashlib.sha256)
    updated_monotonic: float = field(default_factory=time.monotonic)
    finalizing: bool = False


@dataclass
class CallSession:
    call_id: str
    conversation_id: str
    caller_id: str
    callee_id: str
    caller_session_id: str
    kind: str
    state: str = "ringing"
    callee_session_id: str | None = None
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_monotonic: float = field(default_factory=time.monotonic)


class SokviaTcpServer:
    """Explicit native socket server with one worker thread per TCP client."""

    def __init__(self, address: tuple[str, int], database: Any | None = None) -> None:
        self.address = address
        self.database = database
        self._provided_database = database is not None
        self.mongo_client: MongoClient[dict[str, Any]] | None = None
        self.listener: socket.socket | None = None
        self.accept_thread: threading.Thread | None = None
        self.client_threads: set[threading.Thread] = set()
        self.connections: dict[str, set[ClientConnection]] = {}
        self.registry_lock = threading.RLock()
        self.transfer_lock = threading.RLock()
        self.transfers: dict[str, FileTransfer] = {}
        self.transfer_cleanup_thread: threading.Thread | None = None
        self.call_cleanup_thread: threading.Thread | None = None
        self.call_lock = threading.RLock()
        self.calls: dict[str, CallSession] = {}
        self.active_call_by_user: dict[str, str] = {}
        self.recent_call_ids: dict[str, float] = {}
        self.call_attempts: dict[str, list[float]] = {}
        self.stop_event = threading.Event()
        self.started_at = datetime.now(UTC)
        self.messages_processed = 0
        self.connection_attempts = 0
        self.connection_failures = 0
        self.connections_accepted = 0
        self.disconnections = 0
        self.media_transfers = 0
        self.errors_processed = 0
        self.heartbeats_received = 0
        self.reconnections = 0
        self.completed_connection_seconds = 0.0
        self.completed_connections = 0
        self.seen_user_ids: set[str] = set()

    def start(self) -> None:
        if self.listener:
            return
        if self.database is None:
            if not settings.mongodb_uri:
                raise RuntimeError("MONGODB_URI is required")
            self.mongo_client = MongoClient(
                settings.mongodb_uri,
                server_api=ServerApi("1", strict=True, deprecation_errors=True),
                serverSelectionTimeoutMS=settings.mongodb_timeout_ms,
                connectTimeoutMS=settings.mongodb_timeout_ms,
                socketTimeoutMS=settings.mongodb_timeout_ms,
                timeoutMS=settings.mongodb_timeout_ms,
                retryReads=True,
                retryWrites=True,
                appname="sokvia-tcp",
                tz_aware=True,
            )
            self.mongo_client.admin.command("ping")
            self.database = self.mongo_client[settings.mongodb_database]

        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        listener.bind(self.address)
        listener.listen(128)
        listener.settimeout(0.5)
        self.listener = listener
        bound = listener.getsockname()
        self.address = (str(bound[0]), int(bound[1]))
        self.stop_event.clear()
        self.started_at = datetime.now(UTC)
        self.accept_thread = threading.Thread(
            target=self._accept_loop,
            name="sokvia-tcp-accept",
            daemon=True,
        )
        self.accept_thread.start()
        self.transfer_cleanup_thread = threading.Thread(
            target=self._transfer_cleanup_loop, name="sokvia-transfer-cleanup", daemon=True,
        )
        self.transfer_cleanup_thread.start()
        self.call_cleanup_thread = threading.Thread(
            target=self._call_cleanup_loop, name="sokvia-call-cleanup", daemon=True,
        )
        self.call_cleanup_thread.start()

    def serve_forever(self) -> None:
        self.start()
        if self.accept_thread:
            self.accept_thread.join()

    def _accept_loop(self) -> None:
        assert self.listener is not None
        while not self.stop_event.is_set():
            try:
                client, address = self.listener.accept()
            except TimeoutError:
                continue
            except OSError:
                break
            client.settimeout(None)
            self.connection_attempts += 1
            worker = threading.Thread(
                target=self._handle_client,
                args=(client, address),
                name=f"sokvia-tcp-client-{address[0]}:{address[1]}",
                daemon=True,
            )
            with self.registry_lock:
                self.client_threads.add(worker)
            worker.start()

    def _handle_client(self, sock: socket.socket, address: tuple[str, int]) -> None:
        connection: ClientConnection | None = None
        try:
            user = self._authenticate(sock)
            if not user:
                self.connection_failures += 1
                return
            connection = ClientConnection(sock=sock, address=address, user_id=user["_id"])
            became_online = self._register(connection)
            self.connections_accepted += 1
            connection.send(
                envelope(
                    "auth.ready",
                    {"userId": user["_id"], "sessionId": connection.session_id},
                )
            )
            connection.send(
                envelope(
                    "presence.snapshot",
                    {"onlineUserIds": sorted(self.online_user_ids)},
                )
            )
            if became_online:
                self._broadcast_presence(user["_id"], True, None)
            while not self.stop_event.is_set():
                event = receive_packet(sock)
                if event.get("type") == "file.chunk" and "data" in event:
                    self._file_chunk(connection, event)
                else:
                    self._process_event(connection, event)
        except (ConnectionError, OSError, ValueError, TypeError, json.JSONDecodeError, PyMongoError):
            self.errors_processed += 1
        finally:
            if connection:
                self.disconnections += 1
                became_offline = self._unregister(connection)
                if became_offline:
                    last_seen = datetime.now(UTC)
                    try:
                        self.database.users.update_one(
                            {"_id": connection.user_id},
                            {"$set": {"last_seen": last_seen}},
                        )
                    except PyMongoError:
                        pass
                    self._broadcast_presence(connection.user_id, False, last_seen)
            else:
                try:
                    sock.close()
                except OSError:
                    pass
            with self.registry_lock:
                self.client_threads.discard(threading.current_thread())

    def _authenticate(self, sock: socket.socket) -> dict[str, Any] | None:
        try:
            frame = receive_frame(sock)
            if frame.get("type") != "auth":
                return None
            token = str(frame.get("payload", {}).get("accessToken", ""))
            payload = decode_access_token(token)
            return self.database.users.find_one(
                {"_id": payload["sub"], "email_verified": True, "status": "active"}
            )
        except (jwt.InvalidTokenError, KeyError, ValueError, PyMongoError, OSError):
            return None

    def _register(self, connection: ClientConnection) -> bool:
        with self.registry_lock:
            sessions = self.connections.setdefault(connection.user_id, set())
            was_offline = not sessions
            if was_offline and connection.user_id in self.seen_user_ids:
                self.reconnections += 1
            self.seen_user_ids.add(connection.user_id)
            sessions.add(connection)
            return was_offline

    def _unregister(self, connection: ClientConnection) -> bool:
        self._cancel_session_transfers(connection.session_id)
        self._disconnect_session_calls(connection)
        connection.close()
        with self.registry_lock:
            self.completed_connection_seconds += max(0.0, time.monotonic() - connection.connected_monotonic)
            self.completed_connections += 1
            sessions = self.connections.get(connection.user_id)
            if not sessions:
                return False
            sessions.discard(connection)
            if sessions:
                return False
            self.connections.pop(connection.user_id, None)
            return True

    def _process_event(self, connection: ClientConnection, event: dict[str, Any]) -> None:
        event_type = event.get("type")
        correlation = event.get("correlationId") or event.get("id")
        if event_type == "ping":
            self.heartbeats_received += 1
            connection.send(envelope("pong", {}, correlation))
        elif event_type == "message.send":
            self._send_message(connection, event.get("payload") or {}, correlation)
        elif event_type in {"message.delivered", "message.read"}:
            self._record_receipt(connection, event_type, event.get("payload") or {}, correlation)
        elif event_type == "conversation.read":
            self._mark_conversation_read(connection, event.get("payload") or {}, correlation)
        elif event_type in {"typing.start", "typing.stop"}:
            self._typing(connection, event_type, event.get("payload") or {}, correlation)
        elif event_type == "conversation.notify":
            self._notify_conversation(connection, event.get("payload") or {}, correlation)
        elif event_type == "group.notify":
            self._notify_group(connection, event.get("payload") or {}, correlation)
        elif event_type == "file.start":
            self._file_start(connection, event.get("payload") or {}, correlation)
        elif event_type == "file.complete":
            self._file_complete(connection, event.get("payload") or {}, correlation)
        elif event_type == "file.cancel":
            self._file_cancel(connection, event.get("payload") or {}, correlation)
        elif event_type.startswith("call."):
            self._process_call(connection, event_type, event.get("payload") or {}, correlation)
        else:
            connection.send(
                envelope("error", {"code": "UNSUPPORTED_EVENT", "message": "Unsupported event"}, correlation)
            )

    def _max_upload_bytes(self) -> int:
        try:
            document = self.database.system_settings.find_one({"_id": "operations"})
            return int(document.get("max_upload_bytes", settings.max_upload_bytes)) if document else settings.max_upload_bytes
        except (AttributeError, TypeError, ValueError, PyMongoError):
            return settings.max_upload_bytes

    def _send_message(
        self,
        connection: ClientConnection,
        payload: dict[str, Any],
        correlation: str | None,
    ) -> None:
        conversation_id = str(payload.get("conversationId", ""))
        client_id = str(payload.get("clientId", ""))
        body = str(payload.get("body", "")).strip()
        if not conversation_id or not client_id or not body or len(body) > 10_000:
            connection.send(
                envelope("message.failed", {"clientId": client_id, "code": "INVALID_MESSAGE"}, correlation)
            )
            return
        if not self._is_member(conversation_id, connection.user_id):
            connection.send(
                envelope("message.failed", {"clientId": client_id, "code": "CONVERSATION_NOT_FOUND"}, correlation)
            )
            return
        if not self._can_send(conversation_id, connection.user_id):
            connection.send(
                envelope("message.failed", {"clientId": client_id, "code": "GROUP_SEND_RESTRICTED"}, correlation)
            )
            return

        message = self.database.messages.find_one(
            {"sender_id": connection.user_id, "client_id": client_id}
        )
        created = message is None
        if not message:
            message = {
                "_id": str(uuid4()),
                "conversation_id": conversation_id,
                "sender_id": connection.user_id,
                "client_id": client_id,
                "body": body,
                "reply_to_id": payload.get("replyToId"),
                "created_at": datetime.now(UTC),
                "edited_at": None,
                "deleted_at": None,
            }
            try:
                self.database.messages.insert_one(message)
            except DuplicateKeyError:
                message = self.database.messages.find_one(
                    {"sender_id": connection.user_id, "client_id": client_id}
                )
                if not message:
                    raise

        output = self._public_message(message, "sent")
        connection.send(envelope("message.accepted", output, correlation))
        recipients = self._member_ids(conversation_id)
        if created:
            self._persist_message_notifications(message)
        self._route_to_users(recipients, envelope("message.created", output, correlation))
        self.messages_processed += 1

    def _file_start(
        self, connection: ClientConnection, payload: dict[str, Any], correlation: str | None,
    ) -> None:
        transfer_id = str(payload.get("transferId", ""))
        conversation_id = str(payload.get("conversationId", ""))
        client_id = str(payload.get("clientId", ""))
        filename = safe_filename(str(payload.get("filename", "attachment")))
        content_type = str(payload.get("contentType", ""))
        expected_sha256 = str(payload.get("sha256", "")).lower()
        try:
            expected_bytes = int(payload.get("bytes", 0))
            UUID(transfer_id)
        except (ValueError, TypeError):
            self._file_error(connection, transfer_id, "INVALID_TRANSFER", correlation)
            return
        if (
            not conversation_id or not client_id or len(client_id) > 64
            or content_type not in ALLOWED_TYPES or expected_bytes <= 0
            or expected_bytes > self._max_upload_bytes()
            or len(expected_sha256) != 64
        ):
            self._file_error(connection, transfer_id, "INVALID_FILE", correlation)
            return
        if not self._is_member(conversation_id, connection.user_id):
            self._file_error(connection, transfer_id, "CONVERSATION_NOT_FOUND", correlation)
            return
        if not self._can_send(conversation_id, connection.user_id):
            self._file_error(connection, transfer_id, "GROUP_SEND_RESTRICTED", correlation)
            return
        existing = self.database.messages.find_one(
            {"sender_id": connection.user_id, "client_id": client_id}
        )
        if existing:
            connection.send(envelope(
                "file.complete", {"transferId": transfer_id, "message": self._public_message(existing, "sent")}, correlation,
            ))
            return
        with self.transfer_lock:
            active_for_user = sum(1 for item in self.transfers.values() if item.user_id == connection.user_id)
            if transfer_id in self.transfers or active_for_user >= 3:
                self._file_error(connection, transfer_id, "TRANSFER_LIMIT", correlation)
                return
            descriptor, temp_path = tempfile.mkstemp(prefix="sokvia-upload-", suffix=".part")
            os.close(descriptor)
            self.transfers[transfer_id] = FileTransfer(
                transfer_id=transfer_id, session_id=connection.session_id, connection=connection,
                user_id=connection.user_id, conversation_id=conversation_id, client_id=client_id,
                filename=filename, content_type=content_type, expected_bytes=expected_bytes,
                expected_sha256=expected_sha256, category="voice" if content_type.startswith("audio/") else "chat",
                caption=str(payload.get("caption", ""))[:2000].strip(),
                duration=float(payload["duration"]) if payload.get("duration") is not None else None,
                temp_path=temp_path,
            )
        connection.send(envelope("file.ready", {
            "transferId": transfer_id, "chunkBytes": settings.media_chunk_bytes,
        }, correlation))

    def _file_chunk(self, connection: ClientConnection, packet: dict[str, Any]) -> None:
        transfer_id = str(packet.get("transferId", ""))
        sequence = int(packet.get("sequence", -1))
        data = packet.get("data")
        with self.transfer_lock:
            transfer = self.transfers.get(transfer_id)
            if not transfer or transfer.session_id != connection.session_id:
                self._file_error(connection, transfer_id, "TRANSFER_NOT_FOUND")
                return
            if transfer.finalizing or sequence != transfer.next_sequence:
                self._abort_transfer_locked(transfer)
                self._file_error(connection, transfer_id, "CHUNK_OUT_OF_ORDER")
                return
            if not isinstance(data, bytes) or not data or len(data) > settings.media_chunk_bytes:
                self._abort_transfer_locked(transfer)
                self._file_error(connection, transfer_id, "INVALID_CHUNK")
                return
            if transfer.received_bytes + len(data) > transfer.expected_bytes:
                self._abort_transfer_locked(transfer)
                self._file_error(connection, transfer_id, "SIZE_MISMATCH")
                return
            with open(transfer.temp_path, "ab") as destination:
                destination.write(data)
            transfer.digest.update(data)
            transfer.received_bytes += len(data)
            transfer.next_sequence += 1
            transfer.updated_monotonic = time.monotonic()
            received = transfer.received_bytes
            total = transfer.expected_bytes
        connection.send(envelope("file.progress", {
            "transferId": transfer_id, "receivedBytes": received, "totalBytes": total,
            "progress": round(received / total * 100, 2),
        }))

    def _file_complete(
        self, connection: ClientConnection, payload: dict[str, Any], correlation: str | None,
    ) -> None:
        transfer_id = str(payload.get("transferId", ""))
        with self.transfer_lock:
            transfer = self.transfers.get(transfer_id)
            if not transfer or transfer.session_id != connection.session_id:
                self._file_error(connection, transfer_id, "TRANSFER_NOT_FOUND", correlation)
                return
            if not self._is_member(transfer.conversation_id, connection.user_id):
                self._abort_transfer_locked(transfer)
                self._file_error(connection, transfer_id, "CONVERSATION_NOT_FOUND", correlation)
                return
            if not self._can_send(transfer.conversation_id, connection.user_id):
                self._abort_transfer_locked(transfer)
                self._file_error(connection, transfer_id, "GROUP_SEND_RESTRICTED", correlation)
                return
            if transfer.received_bytes != transfer.expected_bytes or transfer.digest.hexdigest() != transfer.expected_sha256:
                self._abort_transfer_locked(transfer)
                self._file_error(connection, transfer_id, "INTEGRITY_CHECK_FAILED", correlation)
                return
            transfer.finalizing = True
            transfer.updated_monotonic = time.monotonic()
        connection.send(envelope("file.progress", {
            "transferId": transfer_id, "receivedBytes": transfer.received_bytes,
            "totalBytes": transfer.expected_bytes, "progress": 100, "phase": "storing",
        }, correlation))
        worker = threading.Thread(
            target=self._finalize_transfer, args=(transfer, correlation),
            name=f"sokvia-upload-{transfer_id}", daemon=True,
        )
        worker.start()

    def _finalize_transfer(self, transfer: FileTransfer, correlation: str | None) -> None:
        uploaded: dict[str, Any] | None = None
        attachment_id = str(uuid4())
        message_id = str(uuid4())
        try:
            uploaded = media_service.upload_path_sync(
                Path(transfer.temp_path), transfer.filename, transfer.content_type,
                transfer.user_id, transfer.category,
            )
            if not self._is_member(transfer.conversation_id, transfer.user_id):
                raise PermissionError("Membership ended during upload")
            if not self._can_send(transfer.conversation_id, transfer.user_id):
                raise PermissionError("Group sending permission changed during upload")
            now = datetime.now(UTC)
            attachment = {
                "_id": attachment_id, "message_id": message_id,
                "conversation_id": transfer.conversation_id, "owner_id": transfer.user_id,
                "uploader_id": transfer.user_id, "client_id": transfer.client_id,
                "status": "ready", "created_at": now,
                **uploaded,
            }
            if transfer.duration is not None and not attachment.get("duration"):
                attachment["duration"] = transfer.duration
            label = "Voice message" if transfer.content_type.startswith("audio/") else (
                "Image" if transfer.content_type.startswith("image/") else
                "Video" if transfer.content_type.startswith("video/") else "Document"
            )
            message = {
                "_id": message_id, "conversation_id": transfer.conversation_id,
                "sender_id": transfer.user_id, "client_id": transfer.client_id,
                "body": transfer.caption or label, "reply_to_id": None,
                "created_at": now, "edited_at": None, "deleted_at": None,
                "kind": "media", "attachment_ids": [attachment_id],
            }
            self.database.attachments.insert_one(attachment)
            try:
                self.database.messages.insert_one(message)
            except DuplicateKeyError:
                self.database.attachments.delete_one({"_id": attachment_id})
                media_service.delete_sync(uploaded["public_id"], uploaded["resource_type"])
                existing = self.database.messages.find_one(
                    {"sender_id": transfer.user_id, "client_id": transfer.client_id}
                )
                if not existing:
                    raise
                message = existing
            output = self._public_message(message, "sent")
            transfer.connection.send(envelope(
                "file.complete", {"transferId": transfer.transfer_id, "message": output}, correlation,
            ))
            self._persist_message_notifications(message)
            self._route_to_users(
                self._member_ids(transfer.conversation_id),
                envelope("message.created", output, correlation),
            )
            self.messages_processed += 1
        except (CloudinaryError, MediaConfigurationError, MediaValidationError, PyMongoError, OSError, KeyError, PermissionError):
            if uploaded:
                try:
                    media_service.delete_sync(uploaded["public_id"], uploaded["resource_type"])
                except (CloudinaryError, MediaConfigurationError, OSError):
                    pass
            self.database.attachments.delete_one({"_id": attachment_id})
            self.database.messages.delete_one({"_id": message_id})
            try:
                self._file_error(transfer.connection, transfer.transfer_id, "UPLOAD_FAILED", correlation)
            except OSError:
                pass
        finally:
            with self.transfer_lock:
                self.transfers.pop(transfer.transfer_id, None)
            self._unlink(transfer.temp_path)

    def _file_cancel(
        self, connection: ClientConnection, payload: dict[str, Any], correlation: str | None,
    ) -> None:
        transfer_id = str(payload.get("transferId", ""))
        with self.transfer_lock:
            transfer = self.transfers.get(transfer_id)
            if not transfer or transfer.session_id != connection.session_id or transfer.finalizing:
                self._file_error(connection, transfer_id, "TRANSFER_NOT_FOUND", correlation)
                return
            self._abort_transfer_locked(transfer)
        connection.send(envelope("file.cancelled", {"transferId": transfer_id}, correlation))

    def _file_error(
        self, connection: ClientConnection, transfer_id: str, code: str,
        correlation: str | None = None,
    ) -> None:
        connection.send(envelope("file.error", {"transferId": transfer_id, "code": code}, correlation))

    def _abort_transfer_locked(self, transfer: FileTransfer) -> None:
        self.transfers.pop(transfer.transfer_id, None)
        self._unlink(transfer.temp_path)

    def _cancel_session_transfers(self, session_id: str) -> None:
        with self.transfer_lock:
            for transfer in list(self.transfers.values()):
                if transfer.session_id == session_id and not transfer.finalizing:
                    self._abort_transfer_locked(transfer)

    def _transfer_cleanup_loop(self) -> None:
        while not self.stop_event.wait(5):
            cutoff = time.monotonic() - settings.media_transfer_timeout_seconds
            expired: list[FileTransfer] = []
            with self.transfer_lock:
                for transfer in list(self.transfers.values()):
                    if not transfer.finalizing and transfer.updated_monotonic < cutoff:
                        expired.append(transfer)
                        self._abort_transfer_locked(transfer)
            for transfer in expired:
                try:
                    self._file_error(transfer.connection, transfer.transfer_id, "TRANSFER_TIMEOUT")
                except OSError:
                    pass

    @staticmethod
    def _unlink(path: str) -> None:
        try:
            os.unlink(path)
        except FileNotFoundError:
            pass

    def _record_receipt(
        self,
        connection: ClientConnection,
        event_type: str,
        payload: dict[str, Any],
        correlation: str | None,
    ) -> None:
        message_id = str(payload.get("messageId", ""))
        message = self.database.messages.find_one({"_id": message_id})
        if (
            not message
            or message["sender_id"] == connection.user_id
            or not self._can_access_message(message, connection.user_id)
        ):
            connection.send(envelope("error", {"code": "RECEIPT_NOT_ALLOWED"}, correlation))
            return
        now = datetime.now(UTC)
        field_name = "read_at" if event_type == "message.read" else "delivered_at"
        update: dict[str, Any] = {
            "$setOnInsert": {
                "_id": str(uuid4()),
                "message_id": message_id,
                "conversation_id": message["conversation_id"],
                "user_id": connection.user_id,
                "created_at": now,
            },
            "$set": {field_name: now},
        }
        if event_type == "message.read":
            update["$set"]["delivered_at"] = now
        self.database.message_receipts.update_one(
            {"message_id": message_id, "user_id": connection.user_id},
            update,
            upsert=True,
        )
        receipt_payload = {
            "messageId": message_id,
            "conversationId": message["conversation_id"],
            "userId": connection.user_id,
            "status": "read" if event_type == "message.read" else "delivered",
            "timestamp": now.isoformat(),
        }
        self._route_to_users(
            {message["sender_id"], connection.user_id},
            envelope(event_type, receipt_payload, correlation),
        )

    def _mark_conversation_read(
        self,
        connection: ClientConnection,
        payload: dict[str, Any],
        correlation: str | None,
    ) -> None:
        conversation_id = str(payload.get("conversationId", ""))
        conversation = self.database.conversations.find_one(
            {"_id": conversation_id, "deleted_at": None}
        )
        membership = self.database.conversation_members.find_one({
            "conversation_id": conversation_id,
            "user_id": connection.user_id,
            "active": {"$ne": False},
        })
        if not conversation or not membership:
            connection.send(envelope("error", {"code": "CONVERSATION_NOT_FOUND"}, correlation))
            return

        already_read = [
            receipt["message_id"]
            for receipt in self.database.message_receipts.find(
                {"conversation_id": conversation_id, "user_id": connection.user_id, "read_at": {"$exists": True}},
                {"message_id": 1},
            )
        ]
        query: dict[str, Any] = {
            "conversation_id": conversation_id,
            "sender_id": {"$ne": connection.user_id},
            "deleted_at": None,
        }
        if conversation.get("kind") == "group":
            query["created_at"] = {"$gte": membership["joined_at"]}
        if already_read:
            query["_id"] = {"$nin": already_read}

        messages = list(self.database.messages.find(query, {"_id": 1, "sender_id": 1}))
        now = datetime.now(UTC)
        if messages:
            operations = [UpdateOne(
                {"message_id": message["_id"], "user_id": connection.user_id},
                {
                    "$setOnInsert": {
                        "_id": str(uuid4()),
                        "message_id": message["_id"],
                        "conversation_id": conversation_id,
                        "user_id": connection.user_id,
                        "created_at": now,
                    },
                    "$set": {"delivered_at": now, "read_at": now},
                },
                upsert=True,
            ) for message in messages]
            self.database.message_receipts.bulk_write(operations, ordered=False)
        for message in messages:
            receipt_payload = {
                "messageId": message["_id"],
                "conversationId": conversation_id,
                "userId": connection.user_id,
                "status": "read",
                "timestamp": now.isoformat(),
            }
            self._route_to_users(
                {message["sender_id"], connection.user_id},
                envelope("message.read", receipt_payload),
            )

        connection.send(envelope("conversation.read", {
            "conversationId": conversation_id,
            "readCount": len(messages),
            "readAt": now.isoformat(),
        }, correlation))

    def _typing(
        self,
        connection: ClientConnection,
        event_type: str,
        payload: dict[str, Any],
        correlation: str | None,
    ) -> None:
        conversation_id = str(payload.get("conversationId", ""))
        if not self._is_member(conversation_id, connection.user_id):
            connection.send(envelope("error", {"code": "CONVERSATION_NOT_FOUND"}, correlation))
            return
        if not self._can_send(conversation_id, connection.user_id):
            connection.send(envelope("error", {"code": "GROUP_SEND_RESTRICTED"}, correlation))
            return
        recipients = self._member_ids(conversation_id) - {connection.user_id}
        emitted = "typing.started" if event_type == "typing.start" else "typing.stopped"
        self._route_to_users(
            recipients,
            envelope(
                emitted,
                {"conversationId": conversation_id, "userId": connection.user_id},
                correlation,
            ),
        )

    def _notify_conversation(
        self,
        connection: ClientConnection,
        payload: dict[str, Any],
        correlation: str | None,
    ) -> None:
        conversation_id = str(payload.get("conversationId", ""))
        if not self._is_member(conversation_id, connection.user_id):
            connection.send(envelope("error", {"code": "CONVERSATION_NOT_FOUND"}, correlation))
            return
        self._route_to_users(
            self._member_ids(conversation_id),
            envelope("conversation.created", {"conversationId": conversation_id}, correlation),
            exclude_session_ids={connection.session_id},
        )
        connection.send(
            envelope("conversation.notified", {"conversationId": conversation_id}, correlation)
        )

    def _notify_group(
        self,
        connection: ClientConnection,
        payload: dict[str, Any],
        correlation: str | None,
    ) -> None:
        notification_id = str(payload.get("notificationId", ""))
        notification = self.database.group_notifications.find_one_and_delete({
            "_id": notification_id,
            "actor_id": connection.user_id,
            "expires_at": {"$gt": datetime.now(UTC)},
        })
        if not notification:
            connection.send(envelope("error", {"code": "GROUP_NOTIFICATION_NOT_ALLOWED"}, correlation))
            return
        event_type = notification.get("event_type")
        allowed = {
            "group.created", "group.updated", "group.member_added",
            "group.member_removed", "group.member_left", "group.member_role_changed",
            "group.owner_transferred", "group.deleted",
        }
        if event_type not in allowed:
            connection.send(envelope("error", {"code": "GROUP_NOTIFICATION_INVALID"}, correlation))
            return
        self._route_to_users(
            set(notification.get("recipient_ids", [])),
            envelope(event_type, notification.get("payload", {}), correlation),
            exclude_session_ids={connection.session_id},
        )
        for persistent_id in notification.get("persistent_notification_ids", []):
            document = self.database.notifications.find_one({"_id": persistent_id})
            if document:
                self.publish_notification(
                    document["recipient_id"], "notification.created",
                    self._public_notification(document),
                )
        connection.send(envelope("group.notified", {"notificationId": notification_id}, correlation))

    def _process_call(
        self,
        connection: ClientConnection,
        event_type: str,
        payload: dict[str, Any],
        correlation: str | None,
    ) -> None:
        handlers = {
            "call.offer": self._call_offer,
            "call.answer": self._call_answer,
            "call.ice": self._call_ice,
            "call.reject": self._call_reject,
            "call.cancel": self._call_cancel,
            "call.end": self._call_end,
            "call.connected": self._call_connected,
            "call.failed": self._call_failed,
        }
        handler = handlers.get(event_type)
        if not handler:
            self._call_error(connection, str(payload.get("callId", "")), "UNSUPPORTED_CALL_EVENT", correlation)
            return
        handler(connection, payload, correlation)

    @staticmethod
    def _valid_sdp(value: Any, expected_type: str) -> bool:
        return (
            isinstance(value, dict)
            and value.get("type") == expected_type
            and isinstance(value.get("sdp"), str)
            and 0 < len(value["sdp"]) <= 200_000
        )

    def _call_offer(
        self, connection: ClientConnection, payload: dict[str, Any], correlation: str | None,
    ) -> None:
        call_id = str(payload.get("callId", ""))
        conversation_id = str(payload.get("conversationId", ""))
        target = str(payload.get("targetUserId", ""))
        kind = str(payload.get("kind", ""))
        sdp = payload.get("sdp")
        try:
            UUID(call_id)
        except ValueError:
            self._call_error(connection, call_id, "INVALID_CALL", correlation)
            return
        conversation = self.database.conversations.find_one(
            {"_id": conversation_id, "kind": "direct"}
        )
        members = self._member_ids(conversation_id) if conversation else set()
        if (
            target == connection.user_id
            or members != {connection.user_id, target}
            or kind not in {"audio", "video"}
            or not self._valid_sdp(sdp, "offer")
        ):
            self._call_error(connection, call_id, "CALL_NOT_ALLOWED", correlation)
            return
        with self.registry_lock:
            target_online = bool(self.connections.get(target))
        if not target_online:
            self._call_error(connection, call_id, "USER_UNAVAILABLE", correlation)
            return
        now = time.monotonic()
        with self.call_lock:
            attempts = [stamp for stamp in self.call_attempts.get(connection.user_id, []) if now - stamp < 60]
            if len(attempts) >= settings.call_max_per_minute:
                self.call_attempts[connection.user_id] = attempts
                self._call_error(connection, call_id, "CALL_RATE_LIMITED", correlation)
                return
            attempts.append(now)
            self.call_attempts[connection.user_id] = attempts
            self.recent_call_ids = {
                item: stamp for item, stamp in self.recent_call_ids.items() if now - stamp < 300
            }
            if call_id in self.calls or call_id in self.recent_call_ids:
                self._call_error(connection, call_id, "STALE_CALL", correlation)
                return
            if connection.user_id in self.active_call_by_user or target in self.active_call_by_user:
                self._call_error(connection, call_id, "USER_BUSY", correlation)
                return
            call = CallSession(
                call_id=call_id,
                conversation_id=conversation_id,
                caller_id=connection.user_id,
                callee_id=target,
                caller_session_id=connection.session_id,
                kind=kind,
            )
            self.calls[call_id] = call
            self.active_call_by_user[connection.user_id] = call_id
            self.active_call_by_user[target] = call_id
        document = {
            "_id": call_id,
            "conversation_id": conversation_id,
            "participants": [connection.user_id, target],
            "caller_id": connection.user_id,
            "callee_id": target,
            "kind": kind,
            "state": "ringing",
            "started_at": call.created_at,
            "answered_at": None,
            "ended_at": None,
            "outcome": None,
        }
        try:
            self.database.calls.insert_one(document)
        except PyMongoError:
            with self.call_lock:
                self._remove_call_locked(call)
            self._call_error(connection, call_id, "CALL_SERVICE_UNAVAILABLE", correlation)
            return
        common = {
            "callId": call_id, "conversationId": conversation_id, "kind": kind,
            "callerId": connection.user_id, "calleeId": target,
        }
        connection.send(envelope("call.ringing", common, correlation))
        caller = self.database.users.find_one(
            {"_id": connection.user_id}, {"display_name": 1, "avatar_url": 1}
        ) or {}
        self._persist_notification(
            recipient_id=target,
            notification_type="incoming_call",
            actor_id=connection.user_id,
            actor_name=caller.get("display_name", "Sokvia user"),
            actor_avatar_url=caller.get("avatar_url"),
            reference_type="call",
            reference_id=call_id,
            title=f"Incoming {kind} call",
            preview=f"{caller.get('display_name', 'A Sokvia member')} is calling",
            dedup_key=f"call:{call_id}:{target}",
            preference_key="call_alerts",
        )
        self._route_to_users(
            {target}, envelope("call.incoming", {
                **common,
                "callerName": caller.get("display_name", "Sokvia user"),
                "callerAvatarUrl": caller.get("avatar_url"),
                "sdp": sdp,
            }, correlation)
        )

    def _call_answer(
        self, connection: ClientConnection, payload: dict[str, Any], correlation: str | None,
    ) -> None:
        call_id = str(payload.get("callId", ""))
        sdp = payload.get("sdp")
        with self.call_lock:
            call = self.calls.get(call_id)
            if (
                not call or call.state != "ringing" or connection.user_id != call.callee_id
                or not self._valid_sdp(sdp, "answer")
            ):
                self._call_error(connection, call_id, "CALL_NOT_ANSWERABLE", correlation)
                return
            call.state = "connecting"
            call.callee_session_id = connection.session_id
            call.updated_monotonic = time.monotonic()
        now = datetime.now(UTC)
        try:
            self.database.calls.update_one(
                {"_id": call_id, "ended_at": None},
                {"$set": {"state": "connecting", "answered_at": now}},
            )
        except PyMongoError:
            self._finish_call(call, "failed", "call.failed", correlation)
            return
        self._resolve_call_notification(call, "answered")
        response = {
            "callId": call_id, "sdp": sdp, "senderId": connection.user_id,
            "kind": call.kind,
        }
        self._route_to_session(call.caller_session_id, envelope("call.answer", response, correlation))
        self._route_to_user_except_session(
            call.callee_id, connection.session_id,
            envelope("call.taken", {"callId": call_id}, correlation),
        )

    def _call_ice(
        self, connection: ClientConnection, payload: dict[str, Any], correlation: str | None,
    ) -> None:
        call_id = str(payload.get("callId", ""))
        candidate = payload.get("candidate")
        if (
            not isinstance(candidate, dict)
            or not isinstance(candidate.get("candidate"), str)
            or len(candidate["candidate"]) > 8_192
        ):
            self._call_error(connection, call_id, "INVALID_ICE", correlation)
            return
        with self.call_lock:
            call = self.calls.get(call_id)
            if not call or not self._connection_owns_call(call, connection):
                self._call_error(connection, call_id, "CALL_NOT_ALLOWED", correlation)
                return
            outgoing = envelope(
                "call.ice", {"callId": call_id, "candidate": candidate, "senderId": connection.user_id},
                correlation,
            )
            if connection.user_id == call.caller_id:
                target_session = call.callee_session_id
                target_user = call.callee_id
            else:
                target_session = call.caller_session_id
                target_user = call.caller_id
        if target_session:
            self._route_to_session(target_session, outgoing)
        else:
            self._route_to_users({target_user}, outgoing)

    def _call_reject(
        self, connection: ClientConnection, payload: dict[str, Any], correlation: str | None,
    ) -> None:
        call_id = str(payload.get("callId", ""))
        with self.call_lock:
            call = self.calls.get(call_id)
            if not call or call.state != "ringing" or connection.user_id != call.callee_id:
                self._call_error(connection, call_id, "CALL_NOT_REJECTABLE", correlation)
                return
        self._finish_call(call, "declined", "call.declined", correlation)

    def _call_cancel(
        self, connection: ClientConnection, payload: dict[str, Any], correlation: str | None,
    ) -> None:
        call_id = str(payload.get("callId", ""))
        with self.call_lock:
            call = self.calls.get(call_id)
            if (
                not call or connection.user_id != call.caller_id
                or connection.session_id != call.caller_session_id
                or call.state not in {"ringing", "connecting"}
            ):
                self._call_error(connection, call_id, "CALL_NOT_CANCELLABLE", correlation)
                return
        self._finish_call(call, "cancelled", "call.ended", correlation)

    def _call_end(
        self, connection: ClientConnection, payload: dict[str, Any], correlation: str | None,
    ) -> None:
        call_id = str(payload.get("callId", ""))
        with self.call_lock:
            call = self.calls.get(call_id)
            if not call or not self._connection_owns_call(call, connection):
                self._call_error(connection, call_id, "CALL_NOT_ALLOWED", correlation)
                return
        self._finish_call(call, "ended", "call.ended", correlation)

    def _call_connected(
        self, connection: ClientConnection, payload: dict[str, Any], correlation: str | None,
    ) -> None:
        call_id = str(payload.get("callId", ""))
        with self.call_lock:
            call = self.calls.get(call_id)
            if not call or not self._connection_owns_call(call, connection):
                self._call_error(connection, call_id, "CALL_NOT_ALLOWED", correlation)
                return
            if call.state == "connected":
                return
            if call.state != "connecting":
                self._call_error(connection, call_id, "CALL_NOT_CONNECTING", correlation)
                return
            call.state = "connected"
            call.updated_monotonic = time.monotonic()
        try:
            self.database.calls.update_one(
                {"_id": call_id, "ended_at": None}, {"$set": {"state": "connected"}}
            )
        except PyMongoError:
            self._finish_call(call, "failed", "call.failed", correlation)
            return
        self._route_to_users(
            {call.caller_id, call.callee_id},
            envelope("call.connected", {"callId": call_id}, correlation),
        )

    def _call_failed(
        self, connection: ClientConnection, payload: dict[str, Any], correlation: str | None,
    ) -> None:
        call_id = str(payload.get("callId", ""))
        with self.call_lock:
            call = self.calls.get(call_id)
            if not call or not self._connection_owns_call(call, connection):
                self._call_error(connection, call_id, "CALL_NOT_ALLOWED", correlation)
                return
        self._finish_call(call, "failed", "call.failed", correlation)

    def _connection_owns_call(self, call: CallSession, connection: ClientConnection) -> bool:
        return (
            connection.user_id == call.caller_id
            and connection.session_id == call.caller_session_id
        ) or (
            connection.user_id == call.callee_id
            and connection.session_id == call.callee_session_id
        )

    def _finish_call(
        self, call: CallSession, outcome: str, event_type: str, correlation: str | None = None,
    ) -> None:
        with self.call_lock:
            if self.calls.get(call.call_id) is not call:
                return
            self._remove_call_locked(call)
        ended_at = datetime.now(UTC)
        try:
            self.database.calls.update_one(
                {"_id": call.call_id, "ended_at": None},
                {"$set": {"state": "ended", "outcome": outcome, "ended_at": ended_at}},
            )
        except PyMongoError:
            pass
        payload = {"callId": call.call_id, "reason": outcome}
        self._route_to_users(
            {call.caller_id, call.callee_id}, envelope(event_type, payload, correlation)
        )
        self._resolve_call_notification(call, outcome)

    def _remove_call_locked(self, call: CallSession) -> None:
        self.calls.pop(call.call_id, None)
        if self.active_call_by_user.get(call.caller_id) == call.call_id:
            self.active_call_by_user.pop(call.caller_id, None)
        if self.active_call_by_user.get(call.callee_id) == call.call_id:
            self.active_call_by_user.pop(call.callee_id, None)
        self.recent_call_ids[call.call_id] = time.monotonic()

    def _disconnect_session_calls(self, connection: ClientConnection) -> None:
        with self.call_lock:
            affected = [
                call for call in self.calls.values()
                if call.caller_session_id == connection.session_id
                or call.callee_session_id == connection.session_id
            ]
        for call in affected:
            self._finish_call(call, "disconnected", "call.ended")

    def _call_cleanup_loop(self) -> None:
        while not self.stop_event.wait(1):
            cutoff = time.monotonic() - settings.call_ring_timeout_seconds
            with self.call_lock:
                expired = [
                    call for call in self.calls.values()
                    if call.state == "ringing" and call.updated_monotonic < cutoff
                ]
            for call in expired:
                self._finish_call(call, "missed", "call.missed")

    def _call_error(
        self, connection: ClientConnection, call_id: str, code: str,
        correlation: str | None = None,
    ) -> None:
        connection.send(envelope("call.error", {"callId": call_id, "code": code}, correlation))

    def _route_to_session(self, session_id: str, event: dict[str, Any]) -> int:
        with self.registry_lock:
            targets = [
                connection for sessions in self.connections.values() for connection in sessions
                if connection.session_id == session_id
            ]
        return self._send_to_connections(targets, event)

    def _route_to_user_except_session(
        self, user_id: str, excluded_session_id: str, event: dict[str, Any],
    ) -> int:
        with self.registry_lock:
            targets = [
                connection for connection in self.connections.get(user_id, set())
                if connection.session_id != excluded_session_id
            ]
        return self._send_to_connections(targets, event)

    def _broadcast_presence(
        self,
        user_id: str,
        online: bool,
        last_seen: datetime | None,
    ) -> None:
        with self.registry_lock:
            recipients = set(self.connections)
        self._route_to_users(
            recipients,
            envelope(
                "presence.changed",
                {
                    "userId": user_id,
                    "online": online,
                    "lastSeen": last_seen.isoformat() if last_seen else None,
                },
            ),
        )

    def _route_to_users(
        self, user_ids: set[str], event: dict[str, Any],
        exclude_session_ids: set[str] | None = None,
    ) -> int:
        excluded = exclude_session_ids or set()
        with self.registry_lock:
            targets = [
                connection
                for user_id in user_ids
                for connection in self.connections.get(user_id, set())
                if connection.session_id not in excluded
            ]
        return self._send_to_connections(targets, event)

    def _send_to_connections(
        self, targets: list[ClientConnection], event: dict[str, Any],
    ) -> int:
        delivered = 0
        failed: list[ClientConnection] = []
        for connection in targets:
            try:
                connection.send(event)
                delivered += 1
            except (OSError, ValueError):
                failed.append(connection)
        for connection in failed:
            self._unregister(connection)
        return delivered

    def _is_member(self, conversation_id: str, user_id: str) -> bool:
        return self.database.conversation_members.find_one(
            {"conversation_id": conversation_id, "user_id": user_id, "active": {"$ne": False}}
        ) is not None

    def _can_send(self, conversation_id: str, user_id: str) -> bool:
        conversation = self.database.conversations.find_one(
            {"_id": conversation_id, "deleted_at": None}
        )
        if not conversation:
            return False
        if conversation.get("kind") != "group":
            return True
        membership = self.database.conversation_members.find_one(
            {"conversation_id": conversation_id, "user_id": user_id, "active": {"$ne": False}}
        )
        if not membership:
            return False
        permission = conversation.get("permissions", {}).get("send_messages", "everyone")
        return permission == "everyone" or membership.get("role") in {"owner", "admin"}

    def _can_access_message(self, message: dict[str, Any], user_id: str) -> bool:
        conversation = self.database.conversations.find_one(
            {"_id": message["conversation_id"], "deleted_at": None}
        )
        membership = self.database.conversation_members.find_one({
            "conversation_id": message["conversation_id"], "user_id": user_id,
            "active": {"$ne": False},
        })
        if not conversation or not membership:
            return False
        return (
            conversation.get("kind") != "group"
            or message["created_at"] >= membership["joined_at"]
        )

    def _member_ids(self, conversation_id: str) -> set[str]:
        return {
            item["user_id"]
            for item in self.database.conversation_members.find(
                {"conversation_id": conversation_id, "active": {"$ne": False}}, {"user_id": 1}
            )
        }

    @staticmethod
    def _public_attachment(attachment: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": attachment["_id"], "originalName": attachment["original_name"],
            "contentType": attachment["content_type"], "bytes": attachment["bytes"],
            "resourceType": attachment["resource_type"], "width": attachment.get("width"),
            "height": attachment.get("height"), "duration": attachment.get("duration"),
            "status": attachment.get("status", "ready"),
        }

    def _public_message(self, message: dict[str, Any], status: str) -> dict[str, Any]:
        attachments = list(self.database.attachments.find(
            {"message_id": message["_id"], "status": "ready"}
        ))
        conversation = self.database.conversations.find_one({"_id": message["conversation_id"]}) or {}
        sender = self.database.users.find_one({"_id": message["sender_id"]}, {"display_name": 1, "avatar_url": 1}) if conversation.get("kind") == "group" else None
        return {
            "id": message["_id"],
            "conversationId": message["conversation_id"],
            "senderId": message["sender_id"],
            "clientId": message["client_id"],
            "body": message["body"],
            "createdAt": message["created_at"].isoformat(),
            "editedAt": message.get("edited_at"),
            "replyToId": message.get("reply_to_id"),
            "status": status,
            "attachments": [self._public_attachment(item) for item in attachments],
            "senderName": sender.get("display_name") if sender else None,
            "senderAvatarUrl": sender.get("avatar_url") if sender else None,
        }

    @staticmethod
    def _public_notification(document: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": document["_id"], "notificationType": document["notification_type"],
            "actorId": document.get("actor_id"), "actorName": document.get("actor_name"),
            "actorAvatarUrl": document.get("actor_avatar_url"),
            "referenceType": document["reference_type"], "referenceId": document["reference_id"],
            "title": document["title"], "preview": document.get("preview"),
            "createdAt": document["created_at"].isoformat(),
            "readAt": document.get("read_at").isoformat() if document.get("read_at") else None,
        }

    def _persist_notification(
        self, *, recipient_id: str, notification_type: str, actor_id: str | None,
        actor_name: str | None, actor_avatar_url: str | None, reference_type: str,
        reference_id: str, title: str, preview: str | None, dedup_key: str,
        preference_key: str | None = None,
    ) -> dict[str, Any] | None:
        preferences = self.database.notification_preferences.find_one({"user_id": recipient_id}) or {}
        if preference_key and preferences.get(preference_key, True) is False:
            return None
        now = datetime.now(UTC)
        document = {
            "_id": str(uuid4()), "recipient_id": recipient_id,
            "notification_type": notification_type, "actor_id": actor_id,
            "actor_name": actor_name, "actor_avatar_url": actor_avatar_url,
            "reference_type": reference_type, "reference_id": reference_id,
            "title": title, "preview": preview if preferences.get("show_previews", True) else None,
            "created_at": now, "read_at": None, "dismissed_at": None,
            "dedup_key": dedup_key,
        }
        try:
            self.database.notifications.insert_one(document)
        except DuplicateKeyError:
            return None
        self.publish_notification(recipient_id, "notification.created", self._public_notification(document))
        return document

    def _persist_message_notifications(self, message: dict[str, Any]) -> None:
        conversation = self.database.conversations.find_one(
            {"_id": message["conversation_id"], "deleted_at": None}
        )
        actor = self.database.users.find_one(
            {"_id": message["sender_id"]}, {"display_name": 1, "avatar_url": 1}
        ) or {}
        if not conversation:
            return
        is_group = conversation.get("kind") == "group"
        for recipient_id in self._member_ids(message["conversation_id"]) - {message["sender_id"]}:
            self._persist_notification(
                recipient_id=recipient_id,
                notification_type="group_message" if is_group else "private_message",
                actor_id=message["sender_id"], actor_name=actor.get("display_name", "Sokvia member"),
                actor_avatar_url=actor.get("avatar_url"), reference_type="conversation",
                reference_id=message["conversation_id"],
                title=(conversation.get("title", "Group") if is_group else actor.get("display_name", "New message")),
                preview=str(message.get("body", "New message"))[:120],
                dedup_key=f"message:{message['_id']}:{recipient_id}",
                preference_key="group_messages" if is_group else "private_messages",
            )

    def _resolve_call_notification(self, call: CallSession, outcome: str) -> None:
        document = self.database.notifications.find_one({
            "recipient_id": call.callee_id, "reference_type": "call",
            "reference_id": call.call_id, "dismissed_at": None,
        })
        if not document:
            return
        now = datetime.now(UTC)
        if outcome == "missed":
            updates = {
                "notification_type": "missed_call", "title": f"Missed {call.kind} call",
                "read_at": None, "created_at": now,
            }
        else:
            updates = {"read_at": now, "dismissed_at": now}
        self.database.notifications.update_one({"_id": document["_id"]}, {"$set": updates})
        document.update(updates)
        event_type = "notification.updated" if outcome == "missed" else "notification.dismissed"
        payload = self._public_notification(document) if outcome == "missed" else {"id": document["_id"]}
        self.publish_notification(call.callee_id, event_type, payload)

    def publish_notification(self, user_id: str, event_type: str, payload: dict[str, Any]) -> int:
        return self._route_to_users({user_id}, envelope(event_type, payload))

    @property
    def active_connections(self) -> int:
        with self.registry_lock:
            return sum(len(items) for items in self.connections.values())

    def disconnect_user(self, user_id: str) -> int:
        """Close all live transports for a user after a security-sensitive admin action."""
        with self.registry_lock:
            connections = list(self.connections.get(user_id, set()))
        for connection in connections:
            connection.close()
        return len(connections)

    @property
    def active_calls(self) -> int:
        with self.call_lock:
            return len(self.calls)

    @property
    def online_user_ids(self) -> set[str]:
        with self.registry_lock:
            return set(self.connections)

    def stop(self) -> None:
        self.stop_event.set()
        listener, self.listener = self.listener, None
        if listener:
            listener.close()
        with self.registry_lock:
            clients = [connection for sessions in self.connections.values() for connection in sessions]
        for connection in clients:
            connection.close()
        if self.accept_thread and self.accept_thread is not threading.current_thread():
            self.accept_thread.join(timeout=2)
        self.accept_thread = None
        if self.transfer_cleanup_thread and self.transfer_cleanup_thread is not threading.current_thread():
            self.transfer_cleanup_thread.join(timeout=2)
        self.transfer_cleanup_thread = None
        if self.call_cleanup_thread and self.call_cleanup_thread is not threading.current_thread():
            self.call_cleanup_thread.join(timeout=2)
        self.call_cleanup_thread = None
        with self.transfer_lock:
            for transfer in list(self.transfers.values()):
                if not transfer.finalizing:
                    self._abort_transfer_locked(transfer)
        with self.call_lock:
            self.calls.clear()
            self.active_call_by_user.clear()
        if self.mongo_client:
            self.mongo_client.close()
            self.mongo_client = None
        if not self._provided_database:
            self.database = None


tcp_server = SokviaTcpServer((settings.tcp_host, settings.tcp_port))


def request_tcp_event(access_token: str, event: dict[str, Any], expected_type: str) -> dict[str, Any]:
    """Send a REST-originated operation through the authoritative TCP router."""
    with socket.create_connection(tcp_server.address, timeout=8) as client:
        client.settimeout(8)
        send_frame(client, {"type": "auth", "payload": {"accessToken": access_token}})
        ready = receive_frame(client)
        if ready.get("type") != "auth.ready":
            raise ConnectionError("TCP authentication failed")
        send_frame(client, event)
        for _ in range(10):
            response = receive_frame(client)
            if response.get("type") in {expected_type, "message.failed", "error"}:
                return response
    raise TimeoutError(f"TCP server did not return {expected_type}")


def main() -> None:
    tcp_server.start()
    print(f"Sokvia TCP server listening on {tcp_server.address[0]}:{tcp_server.address[1]}")
    try:
        assert tcp_server.accept_thread is not None
        tcp_server.accept_thread.join()
    except KeyboardInterrupt:
        pass
    finally:
        tcp_server.stop()


if __name__ == "__main__":
    main()
