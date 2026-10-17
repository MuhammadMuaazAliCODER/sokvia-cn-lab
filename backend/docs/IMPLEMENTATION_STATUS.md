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

## Phase 12 complete automated functionality

- Server-authorized one-to-one audio/video call lifecycle over the existing
  WebSocket-to-native-TCP signaling path.
- Real `RTCPeerConnection` media transport with SDP offer/answer, trickle ICE, early
  ICE buffering, configurable STUN/TURN, and connection-state monitoring.
- Incoming, outgoing, connecting, active audio, active video, declined, missed,
  disconnected, and failed call interfaces that remain mounted during navigation.
- Mute, camera toggle, camera switching, audio-output selection where supported,
  local preview, remote video, duration, accessible controls, and mobile safe areas.
- Permission/device/network errors and deterministic cleanup of streams, tracks,
  peer connections, timers, and signaling state.
- Busy detection, unanswered timeout, simultaneous-call resolution, multi-session
  answer selection, replay/duplicate protection, call rate limiting, and outsider
  signal rejection.
- Automated two-browser WebRTC audio/video track validation using Chromium fake
  media devices. Physical two-device media quality/NAT testing remains pending.

## Phase 13 complete automated functionality

- Persistent groups in the existing conversation/message collections.
- Idempotent creation, configurable size limit, active membership lifecycle, and
  owner/admin/member authorization.
- Real-time group text, typing, receipts, unread state, image/video/document/voice
  media, sender identity, and multi-session fan-out through the native TCP router.
- Group details, avatars, permissions, add/remove/leave, role changes, ownership
  transfer, and owner-only soft deletion.
- Join-time history/media policy and immediate access revocation after removal.
- One-use database-authorized management notifications that reject forged events.
- Cursor history loading with duplicate removal and scroll preservation.
- Four-user Playwright coverage for real-time delivery, persistence, add/remove,
  role restrictions, ownership transfer, leave, and authorization denial.

## Outside Phases 10–13

- Production TURN deployment and physical cross-network call validation.
- Remaining admin mutations, reports, audit-log workflows, and operational settings.

Physical four-device/LAN testing has not been performed; automated browser/native
client tests are not represented as physical-device testing. Phase 11 browser media
capture uses Chromium fake-media devices for repeatability; a real microphone/camera
smoke test remains an environment validation, not a code blocker.
