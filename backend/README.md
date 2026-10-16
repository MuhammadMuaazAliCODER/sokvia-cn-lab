# Sokvia — Backend

FastAPI service providing the REST API, the browser WebSocket gateway, and the
**native threaded TCP message router** for Sokvia. Persistence is MongoDB Atlas
(mandatory — there is no SQLite fallback). Email OTPs are delivered over SMTP and
media assets are stored on Cloudinary.

## Architecture

```
Browser ──REST /api/v1──► FastAPI routers ──► MongoDB Atlas
Browser ──WS /ws────────► FastAPI gateway ──► native TCP ──► threaded router ──► MongoDB
                                                              │
                                                              └─► recipient TCP connection ─► recipient WS ─► Browser
```

- **REST** owns authentication, discovery, conversation metadata, and history.
- **WebSocket gateway** validates a one-use ticket, opens one authenticated TCP
  connection per browser, and copies framed JSON in both directions.
- **TCP router** (`app/tcp_server.py`) performs persistence and recipient
  selection. Frames are length-prefixed (`!I` big-endian length + JSON payload).

See [`docs/NETWORK_ARCHITECTURE.md`](docs/NETWORK_ARCHITECTURE.md) and
[`docs/SOCKET_PROTOCOL.md`](docs/SOCKET_PROTOCOL.md) for the full model.

## Project structure

```
backend/
├── app/
│   ├── main.py            FastAPI app, lifespan, WebSocket gateway, health
│   ├── core/
│   │   ├── config.py      Pydantic Settings (env-driven)
│   │   └── security.py    Token creation/hashing helpers
│   ├── routers/           auth, users, conversations, media, admin
│   ├── services/          email, media, otp
│   ├── realtime/hub.py    WebSocket ticket issuance/consumption
│   ├── tcp_server.py      Native threaded TCP router + framing
│   ├── db.py              MongoDB client, indexes, health
│   ├── models.py          Domain models
│   ├── schemas.py         Request/response schemas
│   ├── repositories.py    Data access
│   └── dependencies.py    Auth/membership dependencies
├── scripts/               Admin seeding, migrations, diagnostics
├── tests/                 Unit tests + integration tests (Atlas)
├── docs/                  Contracts and setup guides
├── pyproject.toml
└── .env.example
```

## Setup

Requires **Python ≥ 3.12** and a reachable **MongoDB Atlas** cluster.

```bash
cd backend
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -e '.[dev]'
cp .env.example .env                 # then fill in every placeholder
uvicorn app.main:app --reload
```

| URL | Purpose |
|---|---|
| `http://localhost:8000/docs` | Swagger UI (OpenAPI) |
| `/openapi.json` | Machine-readable schema |
| `/health/live` | Liveness — process is alive |
| `/health` · `/health/ready` | Readiness — Atlas + TCP server (503 on failure) |
| `/api/v1/*` | REST API |
| `/ws?ticket=<ticket>` | Browser WebSocket gateway |

FastAPI starts the native TCP server during lifespan on `TCP_HOST:TCP_PORT`
(default `127.0.0.1:8766`); **do not start a second copy** while it is running.
Standalone TCP testing remains available with `python -m app.tcp_server`.

Run the safe Atlas connectivity diagnostic:

```bash
python scripts/mongodb_diagnostic.py
```

## Configuration

All settings load from `backend/.env`. Key groups (see `.env.example` for every key):

| Group | Keys |
|---|---|
| Application | `ENVIRONMENT`, `CORS_ORIGINS` |
| MongoDB | `MONGODB_URI`*, `MONGODB_DATABASE`, `MONGODB_TIMEOUT_MS` |
| Auth / OTP | `JWT_SECRET`* (≥32 chars), `OTP_HMAC_SECRET`* (≥32 chars), `ACCESS_TOKEN_MINUTES`, `REFRESH_TOKEN_DAYS`, `SECURE_COOKIES`, `OTP_EXPIRY_MINUTES`, `OTP_RESEND_SECONDS`, `OTP_MAX_ATTEMPTS` |
| SMTP | `SMTP_HOST`, `SMTP_PORT`, `SMTP_STARTTLS`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` |
| Cloudinary / media | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `MAX_UPLOAD_BYTES`, `MEDIA_CHUNK_BYTES`, `MEDIA_TRANSFER_TIMEOUT_SECONDS` |
| Native TCP | `TCP_HOST`, `TCP_PORT` |
| WebRTC | `WEBRTC_ICE_SERVERS`, `CALL_RING_TIMEOUT_SECONDS`, `CALL_MAX_PER_MINUTE` |

`*` = required. `JWT_SECRET` and `OTP_HMAC_SECRET` must each be **two different
random values of at least 32 characters**. When `ENVIRONMENT=production`, startup
fails fast if `MONGODB_URI`, `SMTP_USER`, `SMTP_PASSWORD`, or `EMAIL_FROM` are unset.

## API surface

REST base prefix: `/api/v1`. JSON uses `camelCase`. See
[`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) for the authoritative contract.

**Authentication** — `register`, `verify-email` (+`/resend`), `login`, `session`,
`refresh`, `logout`, `ws-ticket`, `forgot-password`, `password-reset/verify`,
`password-reset`.

**Users** — `GET /users/me`, `GET /users/search?q=…&cursor=…&limit=…`.

**Conversations & messages** — `POST /conversations`, `GET /conversations`,
`GET /conversations/{id}/messages`, `POST /conversations/{id}/messages`.

**Media** — socket-mediated chat upload; `POST /media` for profile/group assets;
authorized gallery, short-lived proxy access, ranged content streaming, and
owner-only deletion under `/media`.

**Calls** — authenticated `GET /calls/config`; call lifecycle, SDP, and ICE signaling
through WebSocket/native TCP. WebRTC transports the actual audio/video media.

**Admin** (`moderator`/`admin` only) — `GET /admin/overview`, `GET /admin/users`,
`GET /admin/monitoring`; `/admin/groups`, `/reports`, `/audit-logs`, `/settings`
return explicit `schema_pending` empty states until their models land.

### Real-time events

Connect to `/ws?ticket=<ticket>` using a ticket from `POST /api/v1/auth/ws-ticket`.
Every event carries `id`, `type`, `timestamp`, optional `correlationId`, and
`payload`. Client events include `message.send`, `message.delivered`,
`message.read`, `typing.start`/`typing.stop`, `ping`, and WebRTC signaling
(`call.offer`/`answer`/`ice`/`end`). Server events include `connection.ready`,
`message.accepted`, `message.created`, `message.delivered`, `message.read`,
`message.failed`, `presence.changed`, and `error`. Full list in
[`docs/EVENT_CONTRACT.md`](docs/EVENT_CONTRACT.md).

## Admin & utilities

Create the first administrator interactively:

```bash
python scripts/create_admin.py --username admin --email admin@example.com --display-name "Sokvia Admin"
```

Other scripts: `manage_e2e_data.py` (guarded test fixtures),
`migrate_sqlite_to_mongodb.py`, `migrate_direct_conversation_keys.py`,
`mongodb_diagnostic.py`.

## Testing & linting

```bash
pytest              # unit tests + integration tests
ruff check .        # static analysis (line-length 100)
```

Integration tests require Atlas and use deterministic, explicitly scoped data
(marked with the `integration` marker). See [`docs/MULTI_CLIENT_TESTING.md`](docs/MULTI_CLIENT_TESTING.md).

## Security model

- Short-lived bearer access tokens (15 min default).
- Rotating opaque refresh tokens stored hashed in MongoDB and only ever sent in
  HttpOnly cookies.
- Argon2 password hashing.
- One-use, 30-second WebSocket tickets.
- Server-side membership and role authorization on every content path.
- `404` for missing conversation membership to avoid disclosing private
  conversation existence; `503` + `Retry-After: 3` for transient Atlas failures.
- No secrets are ever exposed to the frontend.

Cloudinary and SMTP behavior require real credentials; their absence produces
explicit unavailable errors rather than silent mock data. Chat assets are stored as
authenticated Cloudinary resources and served through the membership-authorized
backend proxy; Cloudinary secrets and private upstream URLs are never returned to
the browser.
