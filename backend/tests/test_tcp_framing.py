import socket
import struct
import threading

import pytest

from app.tcp_server import encode_file_chunk, receive_frame, receive_packet, send_frame


def test_length_prefixed_json_survives_fragmented_delivery():
    sender, receiver = socket.socketpair()
    payload = {"type": "message.send", "payload": {"body": "hello"}}
    try:
        worker = threading.Thread(target=send_frame, args=(sender, payload))
        worker.start()
        assert receive_frame(receiver) == payload
        worker.join(timeout=1)
        assert not worker.is_alive()
    finally:
        sender.close()
        receiver.close()


def test_invalid_frame_length_is_rejected():
    sender, receiver = socket.socketpair()
    try:
        sender.sendall(struct.pack("!I", 0))
        with pytest.raises(ValueError, match="Invalid frame length"):
            receive_frame(receiver)
    finally:
        sender.close()
        receiver.close()


def test_binary_chunk_survives_fragmented_delivery():
    sender, receiver = socket.socketpair()
    transfer_id = "12345678-1234-1234-1234-123456789abc"
    packet = encode_file_chunk(transfer_id, 7, b"fragmented-media")
    framed = struct.pack("!I", len(packet)) + packet
    try:
        for offset in range(0, len(framed), 3):
            sender.sendall(framed[offset:offset + 3])
        decoded = receive_packet(receiver)
        assert decoded["type"] == "file.chunk"
        assert decoded["transferId"] == transfer_id
        assert decoded["sequence"] == 7
        assert decoded["data"] == b"fragmented-media"
    finally:
        sender.close()
        receiver.close()


def test_binary_chunk_rejects_invalid_transfer_id_and_empty_data():
    with pytest.raises(ValueError, match="Invalid file chunk"):
        encode_file_chunk("short", 0, b"data")
    with pytest.raises(ValueError, match="Invalid file chunk"):
        encode_file_chunk("12345678-1234-1234-1234-123456789abc", 0, b"")
