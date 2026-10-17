# Sokvia network architecture

```text
React browser A
  ↕ HTTPS REST (history/auth) and secure WebSocket (events)
FastAPI gateway
  ↕ length-prefixed JSON over authenticated native TCP
Python threaded TCP message router
  ↕ authorized reads/writes
MongoDB Atlas
  ↕ routed TCP event
FastAPI gateway
  ↕ WebSocket
React browser B
```

Browsers cannot open arbitrary raw TCP sockets, so FastAPI provides the WebSocket gateway required by browser security models. The gateway is transport adaptation, not a second message router: each WebSocket owns one TCP connection and copies validated JSON objects in both directions. Direct and group message persistence and recipient selection occur in `app/tcp_server.py`.

REST remains responsible for authentication, discovery, conversation metadata, and history recovery. Conversation creation emits a notification through a short-lived authenticated TCP publisher connection so both sidebars update without refresh. REST message compatibility also forwards through TCP.

The TCP server supports multiple browser/device sessions per account. A lock protects registry snapshots, and each connection has its own send lock to prevent interleaved frames. MongoDB unique indexes enforce user, session, direct-conversation, and client-message idempotency constraints.

On WebSocket loss the frontend clears transient typing/presence state, marks unacknowledged sends failed, preserves drafts, and reconnects with bounded exponential backoff plus jitter. `connection.ready` invalidates conversation/history queries to recover durable state from MongoDB.

For groups, the TCP router validates active membership and `send_messages` policy,
persists once under the existing `(sender_id, client_id)` unique index, acknowledges
the sender, and fans out only to active members across all of their sessions. REST
membership/settings mutations enter real time through one-use database-backed
`group.notify` commands, preventing clients from forging administrative events.
