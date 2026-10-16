# Sokvia — Frontend

The React client for Sokvia: real-time messaging, authentication flows, media,
call foundations, and the role-guarded **Sokvia Control** administration area.

Built with **React 19 + Vite 7 + TypeScript 5.9** and **Tailwind CSS 4**.

> **Note on naming:** this directory is spelled `forntend` intentionally to match
> the requested project layout. It is not a typo.

## Run locally

**Prerequisite:** a running Sokvia backend (see [`../backend/README.md`](../backend/README.md)).

```bash
cd forntend
npm install
cp .env.example .env      # point it at the FastAPI server
npm run dev               # http://localhost:5173
```

### Environment variables

| Variable | Default | Description |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8000/api/v1` | REST base URL |
| `VITE_WS_URL` | `ws://localhost:8000/ws` | WebSocket gateway URL |
| `VITE_APP_NAME` | `Sokvia` | Display name |

> **No secrets belong in `VITE_` variables** — anything with this prefix is
> bundled into the browser build. Cloudinary, SMTP, JWT, and database credentials
> stay backend-side.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | Type-check (`tsc -b`) then production build |
| `npm run preview` | Serve the production build locally |
| `npm run typecheck` | TypeScript project build (no emit) |
| `npm test` | Vitest unit/component tests |
| `npm run test:watch` | Vitest in watch mode |
| `npm run test:e2e` | Playwright end-to-end suite |

## Project structure

```
forntend/
├── src/
│   ├── app/            router.tsx, providers.tsx, route-guards.tsx
│   ├── components/
│   │   ├── common/     brand, feedback (loading/empty/error), theme toggle
│   │   └── ui/         button, input primitives
│   ├── features/
│   │   ├── auth/       login, register, verify-email, forgot/reset password, OTP input
│   │   ├── chat/       chat layout, chat page, new-chat dialog
│   │   ├── admin/      Control layout, dashboard, resource pages
│   │   ├── calls/      global controller, WebRTC manager, responsive call interface
│   │   ├── media/      attachment composer/messages/gallery + voice recorder
│   │   ├── errors/     error page (404 / 403 / 401 / unavailable / suspended)
│   │   └── landing/    public landing page
│   ├── services/       api client, endpoint map, websocket-manager
│   ├── stores/         auth-store, chat-store (Zustand)
│   ├── lib/            config, utils
│   ├── types/          contracts
│   └── styles/         globals.css (Tailwind)
├── tests/e2e/          Playwright specs + global setup/teardown
├── public/             static assets (favicon)
└── docs/               contract assumptions, implementation status
```

## Routes

| Path | Access | Screen |
|---|---|---|
| `/` | Public | Landing |
| `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password` | Public | Auth flow |
| `/app` | Authenticated | Chat (index) |
| `/app/groups`, `/calls`, `/contacts`, `/settings`, `/profile` | Authenticated | Placeholders pending their APIs |
| `/admin` | `admin` / `moderator` | Control dashboard |
| `/admin/members`, `/groups`, `/monitoring`, `/reports`, `/audit-logs`, `/settings` | `admin` / `moderator` | Control resources |
| `/unauthorized`, `/forbidden`, `/unavailable`, `/suspended`, `*` | Public | Error pages |

Route access is enforced by `ProtectedRoute` in `src/app/route-guards.tsx`.

## Architecture

- **TanStack Query** owns all REST server state (queries, caching, invalidation).
- **Zustand** owns the in-memory access token, drafts, connection state, optimistic
  messages, presence, typing, and bounded event state.
- **`WebSocketManager`** (`src/services/websocket-manager.ts`) owns the single
  browser WebSocket: ticket acquisition, TCP-gateway events, acknowledgments,
  duplicate-event protection, heartbeats, and bounded exponential backoff + jitter.
- **Refresh tokens are never persisted in browser storage** — they live only in
  HttpOnly cookies set by the backend.

On WebSocket loss the client clears transient typing/presence state, marks
unacknowledged sends failed, preserves drafts, and reconnects with backoff;
`connection.ready` invalidates conversation/history queries so durable state is
recovered from the backend. Chat media uses binary socket chunks with authoritative
server progress; private playback/download URLs are short-lived grants to the
backend proxy and are reacquired after refresh.

Backend-dependent views never substitute production responses with mock data.
When the backend is absent or a schema is unconfirmed, the UI reports that state
explicitly (loading / empty / error components in `components/common/feedback.tsx`).

One-to-one calls are initiated from a direct conversation. The global call layer stays
mounted across authenticated navigation; WebSocket/TCP carries only authorized SDP,
ICE, and lifecycle events while `RTCPeerConnection` carries audio/video. ICE servers
come from authenticated backend configuration so TURN credentials are not bundled in
the frontend.

The authoritative contracts live in the backend:
[`../backend/docs/API_CONTRACT.md`](../backend/docs/API_CONTRACT.md) and
[`../backend/docs/EVENT_CONTRACT.md`](../backend/docs/EVENT_CONTRACT.md).

## Testing

```bash
npm test          # Vitest unit + component tests
npm run test:e2e  # Playwright
```

The E2E command launches an isolated stack — a backend on port `8010`, native TCP
on `8767`, Vite on `5274` — against the `sokvia_e2e` database. Safety guards
refuse fixture operations unless `ENVIRONMENT=test` and the database name ends in
`_e2e`. Independent browser contexts verify private conversation creation, live
bidirectional messages, refresh persistence, and duplicate-free history. The media
acceptance flow additionally uploads an image, video, document, and recorded voice
message through WebSocket/TCP to real Cloudinary storage; verifies playback/range,
refresh persistence, deletion consistency, and denial to an unrelated third user.

> **WebRTC note:** camera and microphone access requires HTTPS when the app is not
> served from `localhost`.

## Related docs

- [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md)
- [`docs/FRONTEND_CONTRACT_ASSUMPTIONS.md`](docs/FRONTEND_CONTRACT_ASSUMPTIONS.md)
