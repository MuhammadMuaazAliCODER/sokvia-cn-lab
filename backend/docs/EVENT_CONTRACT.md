# Sokvia real-time event contract

Obtain a one-use 30-second ticket from `POST /api/v1/auth/ws-ticket`, then connect to `/ws?ticket=<ticket>`. FastAPI authenticates the ticket and opens a framed native TCP connection for that browser. Browsers never receive the TCP port or database credentials.

Every event has an ID, type, timestamp, optional correlation ID, and payload:

```json
{"id":"uuid","type":"message.created","timestamp":"2026-10-16T12:00:00Z","correlationId":"request-uuid","payload":{}}
```

## Client events

- `ping`
- `message.send`: `{ conversationId, clientId, body, replyToId? }`
- `message.delivered`: `{ messageId }`
- `message.read`: `{ messageId }`
- `typing.start` / `typing.stop`: `{ conversationId }`
- `conversation.notify`: internal REST-to-TCP notification after creation
- `call.offer`: `{ callId, conversationId, targetUserId, kind, sdp }`
- `call.answer`: `{ callId, sdp }`
- `call.ice`: `{ callId, candidate }`
- `call.reject`, `call.cancel`, `call.end`, `call.connected`, `call.failed`
- `file.start`: `{ transferId, conversationId, clientId, filename, contentType, bytes, sha256, category }`
- Binary `file.chunk` packets, followed by `file.complete` or `file.cancel`; see
  `MEDIA_TRANSFER_PROTOCOL.md`.

## Server events

- `connection.ready`
- `pong`
- `conversation.created`
- `conversation.notified`
- `message.accepted`: durable server acceptance, not recipient delivery
- `message.created`: persisted message routed to conversation members
- `message.delivered`: emitted only after a recipient session acknowledges receipt
- `message.read`: emitted only after a recipient opens the conversation and acknowledges reading
- `message.failed`: includes the client ID and stable error code
- `typing.started` / `typing.stopped`
- `presence.changed`: `{ userId, online, lastSeen }`
- `call.ringing`, `call.incoming`, `call.answer`, `call.ice`, `call.connected`
- `call.declined`, `call.missed`, `call.taken`, `call.ended`, `call.failed`, `call.error`
- `file.ready`, `file.progress`, `file.complete`, `file.cancelled`, `file.error`
- `error`

The server derives sender identity from TCP authentication and ignores client claims. Membership is checked before message, receipt, and typing operations. `(senderId, clientId)` makes message retries idempotent. Transient presence and typing events are not stored. Missed durable messages are recovered through REST history after reconnection.

`file.progress` is server-acknowledged received-byte progress, not an estimated
browser timer. `file.complete` is emitted only after checksum validation,
authenticated Cloudinary storage, attachment/message persistence, and routing.

## Call lifecycle

The normal state sequence is `idle -> outgoing -> ringing -> connecting -> connected
-> ended`. Terminal outcomes also include `declined`, `busy`, `missed`, `cancelled`,
`disconnected`, and `failed`. The TCP server creates the authoritative call record,
derives the sender/session from authentication, and derives the signaling recipient
from that record after the initial offer. Client-provided target IDs are never trusted
for answer, ICE, or termination events.

An offer is allowed only for the other participant of an existing direct conversation.
The first recipient session to answer becomes the selected session; other sessions
receive `call.taken`. Calls time out after `CALL_RING_TIMEOUT_SECONDS`. Replayed call
IDs, duplicate answers, non-participant signaling, busy users, malformed SDP/ICE,
and excessive initiation attempts are rejected with stable `call.error` codes.
