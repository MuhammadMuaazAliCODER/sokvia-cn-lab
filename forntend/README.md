# Sokvia frontend

Sokvia is a strict-TypeScript React frontend for real-time messaging and the protected Sokvia Control administration area.

## Run locally

1. Copy `.env.example` to `.env` and point it at the FastAPI server.
2. Install dependencies with `npm install`.
3. Start development with `npm run dev`.

The FastAPI backend exposes REST under `/api/v1`, mandatory email verification, password recovery, access tokens with secure refresh cookies, and one-time WebSocket tickets. The authoritative contracts now live in `../backend/docs/API_CONTRACT.md` and `../backend/docs/EVENT_CONTRACT.md`.

## Checks

- `npm run typecheck`
- `npm test`
- `npm run build`
- `npm run test:e2e`

The E2E command launches an isolated backend on port `8010`, native TCP on `8767`, Vite on `5274`, and uses the `sokvia_e2e` Atlas database. Safety guards refuse fixture operations unless `ENVIRONMENT=test` and the database name ends in `_e2e`. Two independent browser contexts verify private conversation creation, live bidirectional messages, refresh persistence, and duplicate-free message history.

WebRTC camera and microphone access requires HTTPS outside localhost. No secrets belong in `VITE_` environment variables.

## Architecture

TanStack Query owns REST server state. Zustand owns the in-memory access token, drafts, connection state, optimistic messages, presence, typing, and bounded event state. `WebSocketManager` owns the single browser WebSocket, ticket acquisition, TCP-gateway events, acknowledgments, duplicate-event protection, heartbeats, and exponential backoff. Refresh tokens are never persisted in browser storage.

Backend-dependent views never substitute production responses with mock data. When the backend is absent or its schema is unconfirmed, the UI reports that state explicitly.
