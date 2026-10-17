# Sokvia Backend

The Sokvia backend is a FastAPI service, browser WebSocket gateway, native
multi-client TCP messaging server, and persistence layer for authentication,
conversations, media, calls, and administration.

It is designed to make the networking architecture visible and demonstrable:
FastAPI handles HTTP concerns, while a real Python `socket` server owns real-time
routing over a bounded, length-prefixed protocol.

The current backend completes `/api/v1/admin` with MongoDB-backed metrics, paginated
member and group management, reports, reviews/issue triage, server-authored audit
logs, runtime-safe settings, and instance-labeled TCP/WebSocket telemetry. It also
provides persistent real-time notifications and user feedback workflows. Sensitive
account actions revoke refresh sessions and close live transports. The complete
authorization contract is in
[`docs/API_CONTRACT.md`](docs/API_CONTRACT.md).

## Contents

- [Responsibilities](#responsibilities)
- [Architecture](#architecture)
- [Technology](#technology)
- [Source layout](#source-layout)
- [Local setup](#local-setup)
- [Configuration reference](#configuration-reference)
- [Database model](#database-model)
- [REST API](#rest-api)
- [WebSocket and TCP protocol](#websocket-and-tcp-protocol)
- [Authentication and authorization](#authentication-and-authorization)
- [Media pipeline](#media-pipeline)
- [WebRTC signaling](#webrtc-signaling)
- [Administration](#administration)
- [Utilities](#utilities)
- [Testing](#testing)
- [Deployment](#deployment)
- [Operational troubleshooting](#operational-troubleshooting)
- [Current status](#current-status)

## Responsibilities

The backend provides:

- REST authentication, email verification, password recovery, and session rotation
- User discovery and editable user profiles
- Direct and group conversation creation, metadata, history, and unread counts
- Group roles, membership lifecycle, permissions, ownership transfer, and deletion
- Native WebSocket-to-TCP transport bridging
- Threaded TCP routing for messages, receipts, typing, presence, media, and calls
- MongoDB persistence and indexes
- SMTP email delivery
- Authenticated Cloudinary upload and backend-authorized delivery
- Call configuration and call history
- Persistent notifications, unread state, dismissal, and preferences
- User reviews, issue reports, suggestions, public consent, and staff responses
- Protected Sokvia Control data and mutation endpoints
- Health, readiness, diagnostics, migrations, and test-fixture tooling

## Architecture

```mermaid
flowchart TB
    Browser[React browser]
    API[FastAPI / Uvicorn]
    Ticket[(MongoDB ws_tickets)]
    TCP[Native threaded TCP server]
    DB[(MongoDB Atlas)]
    Mail[SMTP provider]
    Media[Cloudinary]

    Browser -->|REST /api/v1| API
    Browser <-->|WS /ws + one-use ticket| API
    API --> Ticket
    API <-->|one TCP connection per browser session| TCP
    TCP --> DB
    API --> DB
    API --> Mail
    TCP --> Media
    API -->|authorized proxy / range requests| Media
```

### Separation of responsibilities

- **FastAPI routers** own HTTP parsing, authentication dependencies, validation,
  REST resources, health responses, and media proxy responses.
- **The WebSocket gateway** consumes one-use tickets, creates an authenticated TCP
  session, and copies bounded frames between the browser and the socket server.
- **The TCP server** derives sender identity, validates membership, persists durable
  operations, routes to active sessions, tracks transient presence/calls/transfers,
  and never trusts client-provided sender identity.
- **MongoDB Atlas** is the source of truth. There is no silent SQLite or in-memory
  production fallback.

## Technology

| Component | Technology |
|---|---|
| Web framework | FastAPI |
| ASGI server | Uvicorn |
| Validation/configuration | Pydantic and Pydantic Settings |
| Database | MongoDB Atlas with asynchronous PyMongo |
| Native networking | Python `socket`, `threading`, `struct` |
| Access tokens | PyJWT |
| Password hashing | pwdlib with Argon2 |
| Email | SMTP with STARTTLS support |
| Media provider | Cloudinary Python SDK |
| Upload parsing | python-multipart |
| Tests | Pytest and HTTPX |
| Static analysis | Ruff |

Python **3.12 or newer** is required.

## Source layout

```text
backend/
├── app/
│   ├── core/
│   │   ├── config.py             Typed environment settings
│   │   └── security.py           JWT, opaque tokens, hashing
│   ├── realtime/
│   │   └── hub.py                MongoDB-backed WS tickets
│   ├── routers/
│   │   ├── auth.py               Auth, OTP, refresh, recovery, WS tickets
│   │   ├── users.py              Current user, profile update, discovery
│   │   ├── conversations.py      Conversations and message history
│   │   ├── groups.py             Group metadata, membership, roles, permissions
│   │   ├── media.py              Profile upload, grants, proxy, gallery, delete
│   │   ├── calls.py              ICE configuration and call history
│   │   ├── notifications.py      Inbox, unread state, and preferences
│   │   ├── feedback.py           Reviews, issues, suggestions, staff triage
│   │   └── admin.py              Sokvia Control data and mutations
│   ├── services/
│   │   ├── email.py              SMTP templates and delivery
│   │   ├── media.py              Validation and Cloudinary operations
│   │   └── otp.py                OTP generation and verification
│   ├── db.py                     Atlas client, indexes, health
│   ├── dependencies.py           Auth, database, and role dependencies
│   ├── main.py                   App lifecycle, health, WS↔TCP gateway
│   ├── models.py                 Domain enums/models
│   ├── repositories.py           Database access helpers
│   ├── schemas.py                Camel-case API models
│   └── tcp_server.py             Framing, routing, media, calls
├── docs/                         Contracts, architecture, reports, setup
├── scripts/                      Diagnostics, migrations, admin/E2E utilities
├── tests/
│   ├── integration/              Atlas, media, TCP, and call integration
│   └── test_*.py                 Unit tests
├── .env.example
├── pyproject.toml
├── vercel.json
└── README.md
```

## Local setup

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -e '.[dev]'
cp .env.example .env
```

Replace every placeholder in `.env`, then start the complete backend:

```bash
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Available services:

| URL | Meaning |
|---|---|
| `http://127.0.0.1:8000/docs` | Swagger UI |
| `http://127.0.0.1:8000/openapi.json` | OpenAPI document |
| `GET /health/live` | Process liveness |
| `GET /health` or `/health/ready` | Atlas and TCP readiness |
| `/api/v1/*` | Versioned REST API |
| `/ws?ticket=...` | Preferred browser WebSocket route |
| `/api/v1/ws?ticket=...` | Compatibility WebSocket route |

The FastAPI lifespan starts the TCP listener automatically on `TCP_HOST:TCP_PORT`.
Starting another instance on the same TCP port will fail with “address already in use.”

## Configuration reference

All values load from `backend/.env`. The checked-in `.env.example` contains no real
credentials.

### Application

| Variable | Example | Purpose |
|---|---|---|
| `ENVIRONMENT` | `development` | Environment validation and safety behavior |
| `CORS_ORIGINS` | `["http://127.0.0.1:5173"]` | Allowed credentialed browser origins |

### MongoDB

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | Atlas connection string; required |
| `MONGODB_DATABASE` | Database name, normally `sokvia` |
| `MONGODB_TIMEOUT_MS` | Selection/connect/socket timeout |

### Authentication and OTP

| Variable | Purpose |
|---|---|
| `JWT_SECRET` | JWT signing secret, at least 32 random characters |
| `OTP_HMAC_SECRET` | Separate OTP HMAC secret, at least 32 characters |
| `ACCESS_TOKEN_MINUTES` | Short-lived access-token lifetime |
| `REFRESH_TOKEN_DAYS` | Refresh-session lifetime |
| `SECURE_COOKIES` | Must be `true` behind production HTTPS |
| `OTP_EXPIRY_MINUTES` | Verification/recovery code lifetime |
| `OTP_RESEND_SECONDS` | Resend cooldown |
| `OTP_MAX_ATTEMPTS` | Failed attempts before challenge rejection |

### SMTP

| Variable | Purpose |
|---|---|
| `SMTP_HOST`, `SMTP_PORT` | Provider endpoint |
| `SMTP_STARTTLS` | Enable STARTTLS |
| `SMTP_USER`, `SMTP_PASSWORD` | Provider credentials/app password |
| `EMAIL_FROM` | Branded sender identity |

### Cloudinary and media

| Variable | Purpose |
|---|---|
| `CLOUDINARY_CLOUD_NAME` | Cloud identifier |
| `CLOUDINARY_API_KEY` | Server-side API key |
| `CLOUDINARY_API_SECRET` | Server-side signing secret |
| `MAX_UPLOAD_BYTES` | Maximum accepted media bytes |
| `CLOUDINARY_UPLOAD_TIMEOUT_SECONDS` | Upstream request timeout |
| `MEDIA_CHUNK_BYTES` | Binary TCP chunk limit |
| `MEDIA_TRANSFER_TIMEOUT_SECONDS` | Incomplete-transfer timeout |
| `MAX_GROUP_MEMBERS` | Maximum active members, including the owner |

### Native TCP and WebRTC

| Variable | Purpose |
|---|---|
| `TCP_HOST`, `TCP_PORT` | Internal listener interface and port |
| `WEBRTC_ICE_SERVERS` | JSON STUN/TURN configuration |
| `CALL_RING_TIMEOUT_SECONDS` | Unanswered ringing timeout |
| `CALL_MAX_PER_MINUTE` | Per-user initiation rate limit |

Generate secrets with a cryptographically secure password generator. `JWT_SECRET`
and `OTP_HMAC_SECRET` must be different. Never expose any backend value through a
frontend `VITE_` variable.

## Database model

Startup initializes indexes for these collections:

| Collection | Purpose |
|---|---|
| `users` | Identity, profile, role, status, password hash |
| `sessions` | Hashed rotating refresh sessions |
| `email_otps` | Expiring registration/recovery challenges |
| `conversations` | Direct/group conversation metadata |
| `conversation_members` | Membership and authorization |
| `messages` | Durable messages and client idempotency keys |
| `message_receipts` | Delivered/read acknowledgements |
| `attachments` | Media metadata and authorization linkage |
| `calls` | Call participants, state, timestamps, outcome |
| `ws_tickets` | One-use expiring gateway tickets |
| `reports` | Moderation reports |
| `admin_audit_logs` | Administrative action records |
| `system_events` | Operational events |
| `system_settings` | Supported operational settings |
| `notifications` | Persistent user notification inbox |
| `notification_preferences` | Per-user notification choices |
| `feedback` | Reviews, issues, suggestions, responses, and public consent |

Important indexes include unique usernames/emails, unique direct-conversation keys,
unique `(sender_id, client_id)` messages, unique receipts, media lookup indexes, call
participant history, and TTL indexes for sessions, OTPs, and WebSocket tickets.

## REST API

Base prefix: `/api/v1`. Schemas serialize as camelCase. The authoritative reference is
[docs/API_CONTRACT.md](docs/API_CONTRACT.md) and the live schema is `/openapi.json`.

### Authentication

| Method | Endpoint | Result |
|---|---|---|
| `POST` | `/auth/register` | Create unverified user and email OTP |
| `POST` | `/auth/verify-email` | Consume OTP and issue session |
| `POST` | `/auth/verify-email/resend` | Replace challenge after cooldown |
| `POST` | `/auth/login` | Issue access token and refresh cookie |
| `GET` | `/auth/session` | Restore and rotate session |
| `POST` | `/auth/refresh` | Rotate refresh session |
| `POST` | `/auth/logout` | Revoke and clear refresh cookie |
| `POST` | `/auth/ws-ticket` | Issue one-use WebSocket ticket |
| `POST` | `/auth/forgot-password` | Create uniform recovery challenge |
| `POST` | `/auth/password-reset/verify` | Issue reset authorization |
| `POST` | `/auth/password-reset` | Change password and revoke sessions |

### Users and profiles

| Method | Endpoint | Result |
|---|---|---|
| `GET` | `/users/me` | Current profile and status |
| `PATCH` | `/users/me` | Update normalized display name |
| `GET` | `/users/search` | Cursor-based verified-user discovery |

### Conversations and messages

| Method | Endpoint | Result |
|---|---|---|
| `POST` | `/conversations` | Create or return direct conversation |
| `GET` | `/conversations` | Authorized conversation list |
| `GET` | `/conversations/{id}/messages` | Cursor-based history |
| `POST` | `/conversations/{id}/messages` | REST send through TCP router |

### Media

| Method | Endpoint | Result |
|---|---|---|
| `POST` | `/media?category=profile` | Validated profile image upload |
| `GET` | `/media/{id}/avatar` | Public profile-avatar proxy; no provider secret |
| `GET` | `/media/{id}/access` | Authorized five-minute content grant |
| `GET` | `/media/{id}/content?token=...` | Private proxy with byte-range forwarding |
| `GET` | `/media/conversation/{id}` | Membership-protected gallery |
| `DELETE` | `/media/{id}` | Owner-only deletion |

Chat media is intentionally not accepted through ordinary REST; it uses the socket
transfer protocol. Profile avatars are explicitly public profile content but still
proxy through the backend, keeping Cloudinary credentials and upstream private URLs
out of browser code.

### Calls and administration

| Method | Endpoint | Result |
|---|---|---|
| `GET` | `/calls/config` | Authenticated ICE/ring configuration |
| `GET` | `/calls` | Current user's call history |
| `GET` | `/admin/overview` | Real backend metrics |
| `GET` | `/admin/users` | Member data for authorized roles |
| `GET` | `/admin/monitoring` | Network health/metrics |
| `GET/PATCH` | `/admin/groups[/{id}]` | Group moderation and detail |
| `GET/PATCH` | `/admin/reports[/{id}]` | Report queue and resolution |
| `GET` | `/admin/audit-logs` | Paginated administrative actions |
| `GET/PUT` | `/admin/settings` | Supported operational controls |

### Notifications and feedback

| Method | Endpoint | Result |
|---|---|---|
| `GET` | `/notifications` | Cursor-based current-user inbox |
| `GET` | `/notifications/unread-count` | Persistent unread count |
| `PATCH` | `/notifications/{id}/read` | Mark one owned notification read |
| `POST` | `/notifications/read-all` | Mark the current inbox read |
| `DELETE` | `/notifications/{id}` | Dismiss one owned notification |
| `GET/PUT` | `/notifications/preferences` | Read/update user preferences |
| `POST/GET` | `/feedback` | Submit/list the current user's feedback |
| `GET` | `/feedback/public/reviews` | Consent-approved featured reviews |
| `GET/PATCH` | `/admin/feedback[/{id}]` | Staff queue, status, response, featuring |

## WebSocket and TCP protocol

### Connection establishment

1. Authenticated client requests `/auth/ws-ticket`.
2. Backend stores a hashed/opaque, one-use ticket with a short TTL in MongoDB.
3. Browser opens `/ws?ticket=...`.
4. Gateway atomically consumes the ticket.
5. Gateway connects to the native TCP listener and authenticates with a short JWT.
6. TCP server returns readiness and the online-user snapshot; the gateway emits
   `connection.ready` to the browser.

### Frame format

```text
┌───────────────────────────────┬───────────────────────────────┐
│ 4-byte big-endian byte length │ JSON event or binary packet   │
└───────────────────────────────┴───────────────────────────────┘
```

Frames are bounded by `MAX_FRAME`. File chunks use a binary `SKFC` header, a
36-byte transfer ID, sequence number, and payload. Invalid sizes, malformed frames,
out-of-order chunks, mismatched checksums, and unauthorized operations are rejected.

### Event envelope

```json
{
  "id": "event-uuid",
  "type": "message.created",
  "timestamp": "2026-10-16T12:00:00Z",
  "correlationId": "request-uuid",
  "payload": {}
}
```

Message, typing, presence, receipt, file, and call event lists are documented in
[docs/EVENT_CONTRACT.md](docs/EVENT_CONTRACT.md).

## Authentication and authorization

- Passwords are hashed with Argon2.
- Registration sessions require successful email verification.
- Access JWTs are short-lived; refresh tokens are random opaque values.
- Only refresh-token hashes are stored in MongoDB.
- Refresh values are sent only through HttpOnly cookies and rotate on use.
- Password resets use a purpose-separated OTP and single-use reset authorization.
- Reset completion revokes existing sessions.
- Suspended or unverified users cannot receive normal sessions/tickets.
- Conversation and media membership is checked server-side.
- Admin dependencies validate role from current server-side identity.

## Media pipeline

```mermaid
sequenceDiagram
    participant B as Browser
    participant G as FastAPI WS gateway
    participant T as TCP server
    participant C as Cloudinary
    participant M as MongoDB
    B->>G: file.start + binary chunks
    G->>T: framed transfer
    T-->>B: server-acknowledged progress
    T->>T: validate order, bytes, MIME, signature, SHA-256
    T->>C: authenticated upload
    T->>M: attachment + message metadata
    T-->>B: file.complete with persisted message
```

Playback uses `/media/{id}/access` to issue a short-lived signed backend URL. The
content route revalidates authorization, creates a server-side Cloudinary delivery
URL, forwards `Range`, and returns `Content-Range`, `Content-Length`, caching, and
content disposition headers as appropriate.

## WebRTC signaling

The server authorizes the signaling lifecycle but does not relay media bytes:

- `call.offer` creates the authoritative call record after direct-membership checks.
- `call.answer` selects the answering recipient session.
- `call.ice` routes candidates only between recorded participants.
- `call.connected`, `call.reject`, `call.cancel`, `call.end`, and `call.failed`
  transition or finish the server call record.
- Busy users, stale IDs, outsiders, malformed SDP/ICE, excessive attempts, and
  invalid state transitions receive stable error events.

Production deployments should include TURN, particularly for peers behind restrictive
NAT/firewalls. Camera and microphone access requires HTTPS outside localhost.

## Administration

Sokvia roles are `user`, `moderator`, and `admin`. The API remains the source of
truth for every permission. Current administration coverage includes real overview,
member data, and monitoring foundations. It never returns private chat bodies simply
because the caller is an administrator.

Create the first administrator interactively:

```bash
python scripts/create_admin.py \
  --username admin \
  --email admin@example.com \
  --display-name "Sokvia Admin"
```

## Utilities

| Script | Purpose |
|---|---|
| `create_admin.py` | Create an initial administrator |
| `mongodb_diagnostic.py` | Safe Atlas connectivity/index diagnostic |
| `production_websocket_diagnostic.py` | Verify deployed ticket, WS readiness, ping/pong |
| `local_load_test.py` | Local-only concurrent REST and WebSocket load check |
| `manage_e2e_data.py` | Guarded E2E seed and cleanup |
| `migrate_sqlite_to_mongodb.py` | Legacy data migration |
| `migrate_direct_conversation_keys.py` | Safe direct-key migration |

E2E data utilities require `ENVIRONMENT=test` and a database whose name ends with
`_e2e`; this prevents accidental production cleanup.

## Testing

Install development dependencies with `pip install -e '.[dev]'`.

```bash
ruff check app tests
python -m compileall -q app
pytest -m 'not integration'
pytest -m integration
```

Test coverage includes:

- SMTP template safety and content
- Media name/signature/provider failure handling
- OTP hashing, purpose separation, expiry, and timestamp normalization
- TCP JSON/binary framing
- Atlas indexes/persistence
- Four-client messaging
- Concurrent socket media, cancellation, failure, and ordering
- TCP call authorization and lifecycle
- Group schemas, role/send policy, join-time history/media authorization, and
  internal-publisher fan-out exclusion
- Live authenticated Cloudinary upload/delete

External integration tests need real network access and configured credentials. If a
sandbox blocks DNS to Atlas or Cloudinary, report the suite as blocked. Do not convert
external failure into fake success or silently enable mocks.

Latest local verification for the current changes: Ruff passed and **32/32 Pytest
tests passed**. Playwright coverage completed call, group, notification, private
messaging, media, and public flows through FastAPI, WebSocket, native TCP, MongoDB,
and Cloudinary. External provider latency can still make a combined browser run
slower; isolated data is always cleaned through the guarded E2E scripts.

The latest bounded local load run authenticated two accounts and completed 300 REST
requests at concurrency 20 plus 30 WebSocket ticket/connect/ping cycles at concurrency
10 with zero errors. REST latency was 684.6 ms p50 and 7,062.1 ms p95; WebSocket
latency was 690.9 ms p50 and 1,202.7 ms p95. The elevated REST tail latency requires
capacity/Atlas investigation before production-scale claims.

Run the same bounded check against a locally running backend:

```bash
python scripts/local_load_test.py \
  --users first_test_user second_test_user \
  --requests 300 --concurrency 20 \
  --ws-connections 30 --ws-concurrency 10
```

The script prompts securely for the shared test password, does not store it, and
rejects non-local API hostnames. Use dedicated test accounts and never paste account
credentials into source files, shell history, or documentation.

## Deployment

The deployed backend URL is
[https://sokviabackend.vercel.app](https://sokviabackend.vercel.app).

Deployment configuration lives in `vercel.json`. Configure every secret in the
hosting platform, set exact CORS origins, enable secure cookies, and never commit the
local `.env`.

After deployment, verify all of the following:

1. `/health/live` and `/health/ready`
2. Registration email and verification
3. Login, refresh-cookie rotation, and logout
4. WebSocket ticket issuance and one-use behavior
5. `connection.ready` and `ping`/`pong`
6. Two-browser bidirectional messages and receipts
7. Media upload, ranged playback, refresh persistence, and unauthorized denial
8. WebRTC offer/answer/ICE and termination
9. Profile update and profile-avatar proxy
10. Call history
11. Four-user group creation, delivery, roles, ownership transfer, leave, and removal

REST health does not prove persistent WebSocket/TCP functionality. Serverless/edge
platform behavior must be verified explicitly after every real-time deployment.

## Operational troubleshooting

| Symptom | Check |
|---|---|
| API starts but readiness is `503` | Atlas reachability and TCP listener startup |
| `401` on WebSocket ticket | Access token/session state |
| WebSocket closes immediately | Ticket expiry/reuse, WS route, TCP availability |
| Messages persist but do not arrive live | Recipient TCP sessions and WS bridge |
| Media returns `503` | Cloudinary credentials, delivery signing, upstream network |
| Video/audio cannot seek | Browser `Range` request and proxy range headers |
| Calls work on LAN but not remotely | TURN configuration and NAT/firewall rules |
| Refresh cookie missing in production | HTTPS, `SECURE_COOKIES`, cookie path/CORS |
| Address already in use | Stop the stale Uvicorn/TCP process before restarting |

## Current status

Complete: authentication, direct and group messaging, TCP routing, WebSocket gateway,
presence, typing, receipts, reconnect recovery, media transfers, secure delivery,
voice notes, call signaling/history, notifications, feedback/reviews, profile updates,
health, and role-authorized admin resources/mutations.

Remaining: edit/delete message operations, further REST/Atlas performance tuning,
production TURN, physical cross-network call testing, and the final post-deployment
acceptance pass for the newest local changes.

For protocol-level detail, start with:

- [API contract](docs/API_CONTRACT.md)
- [Event contract](docs/EVENT_CONTRACT.md)
- [Network architecture](docs/NETWORK_ARCHITECTURE.md)
- [Socket protocol](docs/SOCKET_PROTOCOL.md)
- [Media transfer protocol](docs/MEDIA_TRANSFER_PROTOCOL.md)
- [WebRTC architecture](docs/WEBRTC_ARCHITECTURE.md)
