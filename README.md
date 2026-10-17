# Sokvia

Sokvia includes **Sokvia Control**, a server-authorized administration workspace
with real MongoDB metrics, member lifecycle controls, group moderation, reports,
reviews and issue triage, audit logs, runtime-safe settings, and explicitly
instance-scoped native network telemetry. Profile and group avatars share a
browser-based 1:1 crop workflow that uploads only the generated 512×512 result.

<p align="center">
  <img src="forntend/public/sokvia-favicon.png" width="112" alt="Sokvia logo" />
</p>

> **Connect. Communicate. Beyond.**

Sokvia is a full-stack, real-time communication platform built as a Computer
Networks project and engineered like a production messaging product. It combines
a responsive React application, a FastAPI API gateway, a native threaded Python
TCP server, MongoDB Atlas, authenticated Cloudinary media, and browser-native
WebRTC.

The project deliberately demonstrates the networking layer instead of hiding it
behind a hosted messaging SDK: browsers connect by WebSocket, FastAPI bridges each
authorized browser session to a native TCP connection, and the Python socket server
performs real-time routing, persistence, receipts, presence, file transfer, and call
signaling.

- **Frontend:** [https://sokvia.vercel.app](https://sokvia.vercel.app)
- **Backend:** [https://sokviabackend.vercel.app](https://sokviabackend.vercel.app)
- **Local frontend:** `http://127.0.0.1:5173`
- **Local API docs:** `http://127.0.0.1:8000/docs`

> The latest Contacts, Calls, Profile, Settings, navigation, and upload-queue
> improvements are present in this repository. Redeploy both applications before
> using the public URLs for final acceptance testing.

## Contents

- [Product highlights](#product-highlights)
- [System architecture](#system-architecture)
- [Technology stack](#technology-stack)
- [Repository layout](#repository-layout)
- [Quick start](#quick-start)
- [Environment configuration](#environment-configuration)
- [Application routes](#application-routes)
- [Networking model](#networking-model)
- [Development phases](#development-phases)
- [Current implementation status](#current-implementation-status)
- [Testing](#testing)
- [Security model](#security-model)
- [Deployment](#deployment)
- [Documentation map](#documentation-map)
- [Known limitations and roadmap](#known-limitations-and-roadmap)

## Product highlights

### Messaging

- Private conversation discovery and duplicate-safe conversation creation
- Persistent, real-time messages with optimistic rendering and reconciliation
- Server-accepted, delivered, and read states with honest receipt semantics
- Presence, typing indicators, unread counts, date grouping, retries, and drafts
- Persistent unread synchronization when private or group conversations are opened
- Accessible desktop/mobile emoji picker with draft insertion and cursor preservation
- Automatic WebSocket reconnection with exponential backoff and jitter
- REST history recovery after disconnection or page refresh

### Media and voice

- Image, video, document, and voice-message sharing
- Drag-and-drop selection, previews, validation, cancellation, progress, and retry
- Binary, socket-mediated transfers through the native TCP server
- Authenticated Cloudinary storage with backend-authorized delivery
- HTTP byte-range forwarding for audio/video playback and seeking
- Media gallery, download, persistence, deletion consistency, and access control
- Native `MediaRecorder` voice-note capture with permission and cleanup handling

### Calls

- Real one-to-one audio and video calls using `RTCPeerConnection`
- Server-authorized SDP offer/answer and trickle ICE signaling
- Incoming, outgoing, connecting, active, declined, missed, and failed states
- Mute, camera control, local preview, remote media, duration, and cleanup
- MongoDB call history with audio/video redial actions
- Authenticated ICE configuration; TURN credentials are never bundled in frontend code

### Product experience

- Premium Sokvia visual identity with accessible light and midnight themes
- Responsive desktop, tablet, and mobile layouts
- Dedicated Chats, Contacts, Calls, Groups, Profile, and Settings screens
- Editable display name and profile picture
- Persistent real-time notification inbox, unread counter, and user preferences
- User reviews, issue reports, suggestions, and administrator response workflow
- Protected Sokvia Control administration area
- Loading, empty, error, retry, reconnecting, and unavailable states
- Route-level code splitting, reduced-motion support, and keyboard focus treatment

## System architecture

```mermaid
flowchart LR
    A[Browser A<br/>React] -->|HTTPS REST| API[FastAPI gateway]
    A <-->|WebSocket| API
    API <-->|length-prefixed JSON<br/>and binary chunks| TCP[Native Python TCP server]
    TCP <-->|threaded routing| DB[(MongoDB Atlas)]
    TCP -->|authenticated upload| CLD[Cloudinary]
    TCP <-->|TCP session| API2[FastAPI WebSocket bridge]
    API2 <-->|WebSocket| B[Browser B<br/>React]
    A <-.->|WebRTC media| B
```

Browsers cannot open arbitrary raw TCP sockets. Sokvia therefore uses FastAPI as
a transport gateway: every authenticated WebSocket connection obtains a one-use
ticket, opens one corresponding TCP session, and copies bounded protocol frames in
both directions. The TCP server—not the React client—derives sender identity,
checks membership, persists durable state, and chooses recipients.

WebRTC carries audio/video bytes directly between peers whenever connectivity
allows. Sokvia's WebSocket-to-TCP path carries only signaling and lifecycle events.

## Technology stack

| Area | Technology | Responsibility |
|---|---|---|
| UI | React 19, TypeScript 5.9, Vite 7 | Component application and production bundling |
| Styling | Tailwind CSS 4, CSS variables | Responsive design system and themes |
| Components | shadcn-style primitives, Lucide React | Accessible controls and iconography |
| Animation | Motion | Controlled product transitions |
| Routing | React Router 7 | Public, authenticated, and role-protected routes |
| Server state | TanStack Query 5 | REST caching, invalidation, loading, and errors |
| Client state | Zustand 5 | Session, drafts, presence, typing, calls, and live events |
| Forms | React Hook Form, Zod | Typed validation and form state |
| HTTP | Axios | Centralized API configuration and refresh handling |
| Charts | Recharts | Sokvia Control statistics |
| Real-time browser transport | Native `WebSocket` | Authenticated event and binary transport |
| Calls | Native WebRTC APIs | Peer-to-peer audio/video |
| Voice notes | `MediaRecorder` | Microphone capture and encoded voice blobs |
| API | FastAPI, Pydantic | REST API, authorization, validation, gateway |
| Server | Uvicorn | ASGI development/production process |
| Socket networking | Python `socket`, `threading` | Native TCP listener and multi-client routing |
| Persistence | MongoDB Atlas, PyMongo | Users, sessions, messages, media metadata, calls |
| Authentication | PyJWT, pwdlib/Argon2 | Access tokens and password hashing |
| Email | SMTP | Verification and recovery OTP delivery |
| Media storage | Cloudinary | Authenticated upstream media storage |
| Frontend tests | Vitest, Testing Library, Playwright | Unit, component, and browser acceptance tests |
| Backend tests | Pytest, Ruff | Unit/integration validation and static analysis |

## Repository layout

```text
ChatApp Project/
├── README.md
├── backend/
│   ├── app/
│   │   ├── core/                Configuration and security
│   │   ├── realtime/            MongoDB-backed WebSocket tickets
│   │   ├── routers/             REST resource routers
│   │   ├── services/            SMTP, OTP, and Cloudinary services
│   │   ├── db.py                Atlas connection and indexes
│   │   ├── main.py              FastAPI lifecycle and WS↔TCP gateway
│   │   ├── repositories.py      Data access operations
│   │   ├── schemas.py           Typed API schemas
│   │   └── tcp_server.py        Native threaded TCP protocol server
│   ├── docs/                    Contracts, architecture, and setup guides
│   ├── scripts/                 Admin, migration, and diagnostic utilities
│   ├── tests/                   Unit and external integration tests
│   ├── .env.example
│   ├── pyproject.toml
│   ├── vercel.json
│   └── README.md
└── forntend/
    ├── public/                  Brand and favicon assets
    ├── src/
    │   ├── app/                 Providers, router, and guards
    │   ├── components/          Common, layout, and UI primitives
    │   ├── features/            Product feature modules
    │   ├── services/            HTTP endpoints and WebSocket manager
    │   ├── stores/              Zustand stores
    │   ├── styles/              Global theme and Tailwind styles
    │   └── types/               Shared frontend contracts
    ├── tests/e2e/               Playwright acceptance flows
    ├── .env.example
    ├── package.json
    └── README.md
```

> The frontend directory is intentionally named `forntend` to preserve the
> requested workspace structure. Commands and deployment settings use that exact name.

## Quick start

### Prerequisites

- Python 3.12 or newer
- Node.js 20 or newer
- npm
- MongoDB Atlas database
- SMTP account/app password for real verification email
- Cloudinary account for media upload and delivery
- A modern browser with WebSocket, WebRTC, and MediaRecorder support

### 1. Configure and start the backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -e '.[dev]'
cp .env.example .env
# Replace every placeholder in .env
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Windows activation:

```powershell
.venv\Scripts\Activate.ps1
```

FastAPI starts the native TCP server during application lifespan. Do not start a
second TCP server on the same `TCP_PORT` while FastAPI is running.

### 2. Configure and start the frontend

```bash
cd forntend
npm install
cp .env.example .env
npm run dev
```

Open `http://127.0.0.1:5173`.

### 3. Confirm service health

```bash
curl http://127.0.0.1:8000/health/live
curl http://127.0.0.1:8000/health/ready
```

- Liveness confirms that the API process is alive.
- Readiness confirms that MongoDB Atlas and the native TCP listener are usable.
- Swagger UI is available at `http://127.0.0.1:8000/docs`.

## Environment configuration

The repository includes safe templates:

- `backend/.env.example` contains server-only settings and placeholders.
- `forntend/.env.example` contains browser-safe public URLs only.

Never commit `.env` files. Never place MongoDB, Cloudinary, SMTP, JWT, OTP, or TURN
secrets in a `VITE_` variable because Vite embeds those values into browser assets.

Core frontend values:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1
VITE_WS_URL=ws://127.0.0.1:8000/ws
VITE_APP_NAME=Sokvia
```

See [backend/README.md](backend/README.md#configuration-reference) for the complete
backend configuration reference.

## Application routes

| Route | Access | Purpose |
|---|---|---|
| `/` | Public | Product landing page |
| `/login` | Public | Sign in |
| `/register` | Public | Create account |
| `/verify-email` | Verification flow | Confirm registration OTP |
| `/forgot-password` | Public | Request password recovery |
| `/reset-password` | Recovery flow | Verify OTP and set new password |
| `/app` | Authenticated | Conversation list and chat |
| `/app/contacts` | Authenticated | Discover users and start chats |
| `/app/calls` | Authenticated | Call history and redial |
| `/app/groups` | Authenticated | Authorized group conversations |
| `/app/profile` | Authenticated | Name, avatar, account, logout |
| `/app/settings` | Authenticated | Appearance, accessibility, privacy |
| `/app/feedback` | Authenticated | Reviews, issues, suggestions, and response history |
| `/admin` | Moderator/Admin | Sokvia Control overview |
| `/admin/feedback` | Moderator/Admin | Review and issue triage |
| `/admin/*` | Moderator/Admin | Members, groups, monitoring, reports, logs, settings |

## Networking model

### REST

REST is used for authentication, session restoration, discovery, conversation
metadata, history, authorized media access, call history, and administration.
All JSON responses use camelCase and the base prefix `/api/v1`.

### WebSocket gateway

1. The browser requests a short-lived ticket from `POST /api/v1/auth/ws-ticket`.
2. The browser connects to `/ws?ticket=...`.
3. FastAPI atomically consumes the one-use ticket from MongoDB.
4. FastAPI opens an authenticated TCP connection to the local socket router.
5. JSON events and binary file packets are copied between WebSocket and TCP.

### Native TCP server

The socket protocol uses a four-byte unsigned big-endian length followed by a
bounded payload. JSON frames carry events; binary packets carry file chunks. The
server maintains thread-safe session registries, derives identity from authentication,
performs membership checks, persists durable operations, and routes to every active
session belonging to authorized recipients.

### Delivery semantics

- `message.accepted` means the server persisted and accepted the send.
- `message.delivered` appears only after a recipient session acknowledges delivery.
- `message.read` appears only after the recipient opens and acknowledges the message.
- `(senderId, clientId)` makes retries idempotent and prevents duplicate messages.
- Reconnection invalidates cached history so missed durable state returns through REST.

## Development phases

| Phase | Scope | Current state |
|---|---|---|
| 1 | Vite, TypeScript, Tailwind, routing, API/state foundation | Complete |
| 2 | Branding, landing, auth, OTP, sessions, errors | Complete |
| 3 | Responsive messaging and direct conversations | Core complete |
| 4 | Native WebSocket/TCP, presence, typing, receipts, recovery | Complete |
| 5 | Socket media, Cloudinary, voice messages, gallery | Core complete |
| 6 | WebRTC audio/video and signaling | Core complete |
| 7 | Sokvia Control | Shell/overview complete; advanced workflows pending |
| 8 | Accessibility, responsiveness, performance, tests | Ongoing quality work |
| 9 | MongoDB/SMTP/Cloudinary backend correction | Complete |
| 10 | Reliable private messaging and native socket verification | Complete |
| 11 | Media sharing and secure delivery | Core complete |
| 12 | Real-time audio/video calling | Core implementation complete |
| 13 | Real-time group chat and group management | Complete locally |
| 14 | Complete admin control and reusable image cropping | Complete locally |
| 15 | Unread synchronization, SPA routing, emoji and mobile fixes | Complete locally |
| 16 | Real-time notifications and final user experience | Complete locally |
| Current | Deployment and physical-device acceptance | Live manual validation in progress |

## Current implementation status

### Complete and working

- Registration, email verification, login, refresh, logout, and password recovery
- Protected routes and `user`/`moderator`/`admin` role guards
- Private discovery, direct conversations, history, real-time messages, and receipts
- Native WebSocket-to-TCP bridge and threaded multi-client routing
- Presence, typing, drafts, optimistic UI, retry, and reconnect recovery
- Images, videos, documents, media gallery, downloads, and voice messages
- Authenticated Cloudinary storage and authorized backend proxy delivery
- Real WebRTC call state/signaling foundation and persisted call history
- Persistent real-time group chat, roles, membership, settings, media, and history
- Responsive Contacts, Calls, Groups, Profile, Settings, and navigation screens
- Profile name/avatar updates and secure profile-based logout
- Persistent notification inbox, unread counts, read/dismiss actions, and preferences
- User reviews/issues/suggestions with staff triage, responses, and featured reviews
- Sokvia Control metrics, member/group controls, monitoring, reports, audit, and settings

### Partially complete

- Message actions: backend supports a reply reference, but complete reply/edit/delete UI
  and server operations remain.
- Calls: core WebRTC and automated fake-device coverage exist; production TURN and
  physical cross-network/mobile quality testing remain deployment tasks.
- Performance: the bounded local test completed without errors, but REST p95 reached
  about 7.1 seconds at concurrency 20 and needs production capacity investigation.

## Testing

### Frontend

```bash
cd forntend
npm run typecheck
npm test
npm run build
npm run test:e2e
```

Latest verified in this workspace:

- **26/26** Vitest tests passed across 13 test files
- TypeScript strict typecheck passed
- Vite production build passed
- **12 Playwright scenarios are green**: 10 passed in the complete run and the two
  corrected scenarios passed in focused reruns
- Group, notifications, calls, private messaging, media, and public-route coverage passed

The browser suite uses an isolated backend, native TCP port, Vite port, and an
`_e2e` MongoDB database. Setup/cleanup scripts refuse unsafe database names.

### Backend

```bash
cd backend
ruff check app tests
pytest
```

Ruff and Python compilation passed in the latest local verification. External
integration tests require network access to MongoDB Atlas and Cloudinary. A restricted
sandbox can block DNS even when the application and credentials are correct; such a
run must be reported as blocked, never as passed.

Latest backend result: **32/32 Pytest tests passed**, including native TCP, Atlas,
Cloudinary, calls, groups, notifications, feedback/admin schemas, and fan-out ordering.

### Bounded local load check

The reusable load utility is `backend/scripts/local_load_test.py`. It refuses
non-local API hosts, prompts for credentials without persisting them, and exercises
authenticated REST plus WebSocket ticket/connect/ping behavior.

Latest local result with two accounts:

- 300 REST requests at concurrency 20: **300 succeeded, 0 errors**
- REST latency: 684.6 ms p50, 7,062.1 ms p95, 9,080.4 ms maximum
- 30 WebSocket ticket/connect/ping cycles at concurrency 10: **30 succeeded, 0 errors**
- WebSocket latency: 690.9 ms p50, 1,202.7 ms p95, 1,648.4 ms maximum
- Post-test readiness: MongoDB connected, indexes initialized, TCP server connected

This is a bounded development check, not a production capacity certification. Never
point the script at the public deployment without explicit infrastructure approval.

## Security model

- Passwords are hashed with Argon2.
- Access JWTs are short-lived and held in frontend memory.
- Refresh tokens are opaque, hashed at rest, rotated, and stored only in HttpOnly cookies.
- Email verification is required before normal account sessions are issued.
- Suspended accounts cannot establish sessions.
- WebSocket tickets are short-lived, one-use, and stored in MongoDB for multi-instance use.
- Sender identity comes from the authenticated TCP session, never from client claims.
- Conversation membership is checked for history, messaging, typing, receipts, and media.
- Unauthorized resource access uses safe errors without revealing private existence.
- Chat media is stored as authenticated Cloudinary content and delivered through grants.
- Cloudinary, SMTP, database, JWT, OTP, and TURN secrets remain backend-only.
- File MIME type, signature, size, ordering, byte count, and checksum are validated.
- Admin routes require server-confirmed moderator/admin roles.

## Deployment

The frontend and backend are separate Vercel projects.

### Frontend

- Root directory: `forntend`
- Build command: `npm run build`
- Output directory: `dist`
- Required public environment variables: `VITE_API_BASE_URL`, `VITE_WS_URL`,
  `VITE_APP_NAME`

### Backend

- Root directory: `backend`
- Configuration: `backend/vercel.json`
- Add every required backend secret in the Vercel project settings.
- Set production CORS origins to the deployed frontend origin.
- Set `SECURE_COOKIES=true` in production.

After deployment, run the production WebSocket diagnostic:

```bash
cd backend
python scripts/production_websocket_diagnostic.py
```

Persistent WebSockets and in-process TCP listeners depend on hosting behavior. Always
run a real production `connection.ready`, `ping`/`pong`, two-browser messaging, media,
and call-signaling acceptance pass rather than assuming REST success proves real-time
transport health.

## Documentation map

| Document | Description |
|---|---|
| [Backend README](backend/README.md) | Backend setup, services, API, protocol, security |
| [Frontend README](forntend/README.md) | Frontend architecture, features, routes, testing |
| [API contract](backend/docs/API_CONTRACT.md) | Authoritative REST endpoints and errors |
| [Event contract](backend/docs/EVENT_CONTRACT.md) | Authoritative WebSocket/TCP events |
| [Network architecture](backend/docs/NETWORK_ARCHITECTURE.md) | Browser, gateway, and TCP topology |
| [Socket protocol](backend/docs/SOCKET_PROTOCOL.md) | Wire framing and event rules |
| [Media architecture](backend/docs/MEDIA_ARCHITECTURE.md) | Storage and delivery design |
| [Media transfer protocol](backend/docs/MEDIA_TRANSFER_PROTOCOL.md) | Binary upload protocol |
| [WebRTC architecture](backend/docs/WEBRTC_ARCHITECTURE.md) | Calling state and signaling |
| [MongoDB setup](backend/docs/MONGODB_SETUP.md) | Atlas configuration |
| [SMTP setup](backend/docs/SMTP_EMAIL_SETUP.md) | Email provider setup |
| [Cloudinary setup](backend/docs/CLOUDINARY_SETUP.md) | Authenticated media configuration |
| [Multi-client testing](backend/docs/MULTI_CLIENT_TESTING.md) | Real networking acceptance guide |

## Known limitations and roadmap

1. Add complete reply, edit, delete, search, and unread-jump message workflows.
2. Add long-conversation virtualization and expand cursor navigation controls.
3. Investigate REST/Atlas latency observed during concurrent local requests.
4. Configure production TURN and validate calls across real NAT/mobile networks.
5. Run a final post-deployment acceptance matrix for auth, messaging, media, calling,
   profile updates, responsive layouts, and unauthorized access.

Sokvia never substitutes fake production success. If a backend capability or external
service is unavailable, the product reports loading, empty, error, retry, or unavailable
state explicitly.
