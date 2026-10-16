# Sokvia

A real-time chat application built for the **Computer Networks (CN) Lab** project.
Sokvia pairs a strict-TypeScript React client with a FastAPI backend that routes
messages over a **native, length-prefixed TCP server** — a deliberate design that
exercises real socket programming instead of hiding everything behind REST.

```
React browser A ──HTTPS REST + WebSocket──┐
                                          ▼
                                   FastAPI gateway  ◄── auth, history, tickets
                                          │
                        length-prefixed JSON over native TCP
                                          ▼
                              Python threaded TCP router
                                          │
                                   MongoDB Atlas
                                          │
                                          ▼
                                   FastAPI gateway
                                          │
                                    WebSocket
                                          ▼
                                   React browser B
```

Browsers cannot open raw TCP sockets, so FastAPI acts as a **transport gateway**
(not a second router): each WebSocket owns exactly one authenticated TCP
connection and copies validated JSON frames in both directions. Message
persistence and recipient selection happen inside `backend/app/tcp_server.py`.

## Features

- **Auth** — registration with email OTP verification, password recovery, Argon2
  hashing, short-lived access tokens, and rotating HttpOnly refresh cookies.
- **Real-time messaging** — direct conversations, delivery/read receipts, typing
  indicators, presence, replies, and idempotent sends (`senderId + clientId`).
- **Native TCP transport** — one-use 30-second WebSocket tickets, framed routing,
  and multiple device sessions per account.
- **Media** — authenticated uploads backed by Cloudinary.
- **Calls (foundation)** — WebRTC signaling events (`offer`/`answer`/`ice`/`end`)
  with a `MediaRecorder`-based voice recorder.
- **Sokvia Control** — a role-guarded (`admin`/`moderator`) administration area
  for members, monitoring, reports, audit logs, and settings.
- **Resilience** — automatic WebSocket reconnection with bounded exponential
  backoff, optimistic sends, and durable-state recovery from REST history.

## Tech stack

| Layer     | Technology                                                                 |
|-----------|----------------------------------------------------------------------------|
| Frontend  | React 19, Vite 7, TypeScript 5.9, Tailwind CSS 4, Radix-style UI primitives |
| State     | TanStack Query (server state), Zustand (client/session state)              |
| Backend   | FastAPI, Uvicorn, Pydantic Settings, PyJWT, pwdlib (Argon2)                |
| Transport | Native threaded TCP server + FastAPI WebSocket gateway                     |
| Database  | MongoDB Atlas (mandatory — no SQLite fallback)                             |
| Media     | Cloudinary                                                                 |
| Testing   | Pytest, Vitest + Testing Library, Playwright (E2E)                         |

## Repository layout

```
.
├── backend/     FastAPI app, TCP server, routers, tests and contracts (see backend/README.md)
├── forntend/    React + Vite client and Control area (see forntend/README.md)
├── .gitignore
└── README.md
```

> **Note on naming:** the client directory is spelled `forntend` intentionally to
> match the requested project layout. It is not a typo and is referenced verbatim
> throughout the tooling and docs.

## Quick start

**Prerequisites:** Python ≥ 3.12, Node.js ≥ 20, and a MongoDB Atlas connection
string. SMTP (email OTP) and Cloudinary credentials are required for the email
and media features.

### 1. Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -e '.[dev]'
cp .env.example .env               # then fill in every placeholder
uvicorn app.main:app --reload
```

- API docs: <http://localhost:8000/docs>
- Readiness: `GET /health` · Liveness: `GET /health/live`
- REST base: `/api/v1` · WebSocket gateway: `/ws`

FastAPI starts the native TCP server automatically on `TCP_HOST:TCP_PORT`
(default `127.0.0.1:8766`) — do **not** start a second copy while it runs.

### 2. Frontend

```bash
cd forntend
npm install
cp .env.example .env
npm run dev
```

Opens at <http://localhost:5173> and talks to the backend at `VITE_API_BASE_URL`.

## Documentation

Authoritative contracts live with the backend:

| Document | Purpose |
|---|---|
| [`backend/docs/API_CONTRACT.md`](backend/docs/API_CONTRACT.md) | REST endpoints, auth, errors |
| [`backend/docs/EVENT_CONTRACT.md`](backend/docs/EVENT_CONTRACT.md) | WebSocket client/server events |
| [`backend/docs/NETWORK_ARCHITECTURE.md`](backend/docs/NETWORK_ARCHITECTURE.md) | TCP/WebSocket routing model |
| [`backend/docs/SOCKET_PROTOCOL.md`](backend/docs/SOCKET_PROTOCOL.md) | Frame format on the wire |
| [`backend/docs/OTP_AUTHENTICATION.md`](backend/docs/OTP_AUTHENTICATION.md) | Email OTP flow |
| [`backend/docs/MONGODB_SETUP.md`](backend/docs/MONGODB_SETUP.md) | Atlas setup |
| [`backend/docs/SMTP_EMAIL_SETUP.md`](backend/docs/SMTP_EMAIL_SETUP.md) | Email provider setup |
| [`backend/docs/CLOUDINARY_SETUP.md`](backend/docs/CLOUDINARY_SETUP.md) | Media service setup |
| [`backend/docs/MULTI_CLIENT_TESTING.md`](backend/docs/MULTI_CLIENT_TESTING.md) | End-to-end multi-client test guide |

## Testing

```bash
# Backend unit + integration
cd backend && pytest

# Frontend unit/component
cd forntend && npm test

# Full browser E2E (spins up isolated backend + Vite + Playwright)
cd forntend && npm run test:e2e
```

## Security notes

- Secrets stay in `backend/.env` (git-ignored). **No secret ever belongs in a
  `VITE_` variable** — anything prefixed `VITE_` ships to the browser.
- Refresh tokens are opaque, hashed at rest, rotated on use, and stored only in
  HttpOnly cookies; they are never persisted in browser storage or returned in JSON.
- WebSocket access requires a one-use, 30-second ticket; browsers never learn the
  TCP port or database credentials.
- Conversation membership is verified before any content is returned. Missing
  membership yields `404` to avoid disclosing private conversation existence.
