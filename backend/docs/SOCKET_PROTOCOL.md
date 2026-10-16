# Sokvia native TCP socket protocol

## Transport

The server uses an IPv4 `socket.socket(AF_INET, SOCK_STREAM)`, `SO_REUSEADDR`, `bind`, `listen(128)`, and an `accept` loop. Every accepted connection receives a daemon `threading.Thread`. The active-client map is guarded by a re-entrant lock and stores multiple connections per user.

Default address: `127.0.0.1:8766`. This port is internal to the backend host and should not be exposed to browsers or the public internet.

## Framing

Each frame is:

```text
4-byte unsigned big-endian payload length | UTF-8 JSON object
```

The receiver reads exactly four bytes, validates the length against `MAX_FRAME`, then reads exactly that many payload bytes. Zero, oversized, malformed, and non-object JSON frames are rejected.

## Authentication

The first frame must be:

```json
{"type":"auth","payload":{"accessToken":"short-lived JWT"}}
```

The TCP server validates token type/signature/expiry and loads an active, verified MongoDB user. It replies with `auth.ready`; unauthenticated sockets are closed. Sender IDs are always taken from the authenticated connection.

## Message lifecycle

1. Browser creates a client ID and renders a `sending` bubble.
2. Browser sends `message.send` through its WebSocket.
3. FastAPI frames and forwards the event on that browser's TCP connection.
4. The TCP worker checks membership and `(senderId, clientId)` idempotency.
5. MongoDB stores the message and assigns the authoritative message ID/time.
6. Sender receives `message.accepted`; this means durable server acceptance only.
7. All connected conversation-member TCP sessions receive `message.created`.
8. Recipient browser sends `message.delivered`; the receipt is stored and relayed.
9. Opening the conversation sends `message.read`; read implies delivered.

Offline recipients recover persisted messages through REST history. The protocol does not claim recipient delivery until an authenticated recipient session acknowledges it.

## Cleanup and presence

Closing a TCP connection removes only that session. The user becomes offline and `last_seen` is updated only when their final connection closes. Typing events are transient and browser/server timeouts prevent permanently stuck indicators.
