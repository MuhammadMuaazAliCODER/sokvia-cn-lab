# Sokvia native TCP socket protocol

## Transport

The server uses an IPv4 `socket.socket(AF_INET, SOCK_STREAM)`, `SO_REUSEADDR`, `bind`, `listen(128)`, and an `accept` loop. Every accepted connection receives a daemon `threading.Thread`. The active-client map is guarded by a re-entrant lock and stores multiple connections per user.

Default address: `127.0.0.1:8766`. This port is internal to the backend host and should not be exposed to browsers or the public internet.

## Framing

JSON frames are:

```text
4-byte unsigned big-endian payload length | UTF-8 JSON object
```

The receiver reads exactly four bytes, validates the length against `MAX_FRAME`, then reads exactly that many payload bytes. Zero, oversized, malformed, and non-object JSON frames are rejected.

Media chunks retain the same four-byte outer length prefix. Their payload is binary:

```text
SKFC | 36-byte ASCII transfer UUID | uint32 big-endian sequence | chunk bytes
```

Binary packets are accepted only after a validated `file.start`. Sequence, declared
size, transfer ownership, timeout, checksum, and per-user concurrency limits are
enforced. This preserves the original framing and keeps base64 expansion out of the
hot path.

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

## Media lifecycle

1. The browser sends `file.start` metadata after local type/size validation.
2. The server verifies conversation membership and reserves a bounded temporary file.
3. The browser sends one binary chunk at a time and waits for authoritative
   `file.progress` before sending the next chunk.
4. `file.complete` verifies byte count and SHA-256, uploads to authenticated
   Cloudinary storage, persists attachment/message records, then routes the message.
5. Cancellation, disconnect, timeout, invalid sequence, checksum failure, provider
   failure, and persistence failure clean up temporary/provider state.

At most three transfers per authenticated user are active simultaneously. The
configured maximum file size remains authoritative on the server.

## Cleanup and presence

Closing a TCP connection removes only that session. The user becomes offline and `last_seen` is updated only when their final connection closes. Typing events are transient and browser/server timeouts prevent permanently stuck indicators.

## WebRTC signaling

WebRTC SDP and trickle ICE use ordinary authenticated JSON frames. The TCP server
keeps a lock-protected in-memory call state machine and a MongoDB call outcome record.
It verifies direct-conversation membership, exact participant/session ownership,
payload bounds, busy state, call ID freshness, and initiation rate limits before
routing any signal. Media frames never enter TCP or WebSocket.

The caller's initiating session and the callee's first answering session become the
only sessions permitted to exchange ICE or end the active call. A selected session
disconnect immediately releases server call state and notifies the other participant.
Unanswered calls are released by the server timeout worker.
