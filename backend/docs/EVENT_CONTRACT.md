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
- `group.notify`: internal, one-use MongoDB-authorized REST-to-TCP notification;
  browser-forged notifications are rejected
- `call.offer`: `{ callId, conversationId, targetUserId, kind, sdp }`
- `call.answer`: `{ callId, sdp }`
- `call.ice`: `{ callId, candidate }`
- `call.reject`, `call.cancel`, `call.end`, `call.connected`, `call.failed`
- `file.start`: `{ transferId, conversationId, clientId, filename, contentType, bytes, sha256, category }`
- Binary `file.chunk` packets, followed by `file.complete` or `file.cancel`; see
  `MEDIA_TRANSFER_PROTOCOL.md`.

## Server events

- `connection.ready`: `{ userId, sessionId, onlineUserIds }`; the online-user snapshot is refreshed after every authenticated reconnect
- `pong`
- `conversation.created`
- `conversation.notified`
- `group.created`, `group.updated`, `group.member_added`, `group.member_removed`
- `group.member_left`, `group.member_role_changed`, `group.owner_transferred`,
  `group.deleted`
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

The server derives sender identity from TCP authentication and ignores client claims. Active membership and group send policy are checked before message, media, receipt, and typing operations. Group text/media uses the existing `message.created` event rather than a parallel message transport. Recipient sets are computed from active memberships at routing time. `(senderId, clientId)` makes message retries idempotent. Transient presence and typing events are not stored. Missed durable messages and group metadata are recovered through REST query invalidation after reconnection.

Group management events cannot be authored directly by browsers. A successful REST
mutation creates a short-lived, one-use `group_notifications` record containing the
authoritative actor, payload, and recipients. The internal TCP publisher consumes
that record atomically before routing the corresponding `group.*` event.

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
