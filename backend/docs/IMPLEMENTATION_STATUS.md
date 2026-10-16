# Sokvia implementation status

## Phase 10 complete functionality

- Explicit `socket.socket()` TCP listener using `bind`, `listen`, `accept`, and a `threading.Thread` worker per connection.
- Four-byte length-prefixed JSON protocol and bounded frame validation.
- Lock-protected multi-session user registry with correct online/offline transitions.
- Browser WebSocket gateway to authenticated native TCP connections; FastAPI no longer broadcasts private messages directly.
- MongoDB-backed direct conversations, idempotent messages, history, unread counts, delivery/read receipts, and last seen.
- Server-authoritative membership checks for discovery, history, send, typing, and receipts.
- Debounced discovery and accessible New Chat UI with duplicate-safe conversation creation.
- Optimistic message rendering, reconciliation, explicit failure/retry, drafts, typing, presence, receipt states, reconnect backoff, and history recovery.
- Isolated two-context Playwright integration test and real four-client TCP integration test.
- Safe dry-run/backup/rollback migration for legacy direct-conversation keys.
- MongoDB timeouts, safe `503` responses, and separate liveness/readiness checks.

## Verified external services

- MongoDB Atlas connection, indexes, persistence, isolated E2E data, and cleanup.
- Gmail SMTP authentication without sending a diagnostic message.
- Cloudinary authenticated upload, private delivery through the authorized backend
  proxy, HTTP range handling, and deletion.

## Phase 11 complete functionality

- Socket-mediated image, video, document, and voice-message uploads using bounded
  binary chunks and server-acknowledged progress.
- File signatures, MIME allowlist, size, ordering, byte count, and SHA-256 validation.
- Upload cancellation, retry, timeout cleanup, provider failure propagation, and a
  three-concurrent-transfer user limit.
- Authenticated Cloudinary assets; provider secrets and private upstream URLs never
  enter browser responses.
- Five-minute backend media grants with membership revalidation and byte-range
  streaming for audio/video playback.
- Persistent attachment metadata, authorized gallery, refresh recovery, owner-only
  deletion, and consistent message/gallery filtering after deletion.
- Responsive attachment picker/drop zone, previews, progress, retry/cancel, image
  viewer, audio/video players, document download, and MediaRecorder voice composer.
- Real two-context browser acceptance against Atlas, Cloudinary, WebSocket, and the
  native TCP server, including unauthorized third-user denial.

## Outside Phases 10 and 11

- Group-chat workflows.
- Complete incoming/active WebRTC call UI and TURN deployment.
- Remaining admin mutations, reports, audit-log workflows, and operational settings.

Physical four-device/LAN testing has not been performed; automated browser/native
client tests are not represented as physical-device testing. Phase 11 browser media
capture uses Chromium fake-media devices for repeatability; a real microphone/camera
smoke test remains an environment validation, not a code blocker.
