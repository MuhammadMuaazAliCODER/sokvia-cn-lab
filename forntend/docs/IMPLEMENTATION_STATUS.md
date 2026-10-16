# Sokvia implementation status

## Phase 1 — Foundation: complete

Vite, strict TypeScript, Tailwind CSS, accessible UI primitives, light/dark themes, routing, centralized Axios services, TanStack Query, Zustand, environment configuration, and feature-oriented folders are implemented.

## Phase 2 — Branding and authentication: complete pending backend confirmation

The responsive landing page, login, registration, validation, password visibility, session restoration, refresh-cookie flow, protected routes, role guards, suspended-account handling, and error pages are implemented. Endpoint payloads remain provisional.

## Phase 3 — Messaging: partial

The responsive desktop/mobile shell, navigation, conversation loading/search/filter presentation, message history, composer, server-confirmed sending, draft preservation, and honest loading/error/empty states are implemented. Discovery, group workflows, pagination, edit/delete/reply, and receipts require confirmed contracts.

## Phase 4 — Real-time: core transport complete, event integration blocked

The native WebSocket manager implements one-time ticket authorization, a single connection, state tracking, duplicate protection, correlation IDs, cleanup, and exponential backoff with jitter. Presence, typing, receipts, heartbeats, and missed-event recovery require `EVENT_CONTRACT.md`.

## Phase 5 — Media: browser capture foundation complete, transfer blocked

The MediaRecorder hook handles permissions, duration, stop, cancel, preview blobs, and cleanup. Attachment upload/download UI and progress require the authenticated socket-transfer protocol.

## Phase 6 — Calling: WebRTC foundation complete, full UI blocked

Native media acquisition, peer connection, offers, answers, ICE exchange, mute, camera control, remote streams, and cleanup are implemented. Incoming/active call surfaces await authoritative signaling payloads. HTTPS requirements are documented.

## Phase 7 — Sokvia Control: shell and overview complete, workflows blocked

Protected role-aware routes, responsive navigation, overview metrics, Recharts activity visualization, resource search/loading/error surfaces, and every requested route exist. Tables, drawers, mutations, and monitoring visualizations await actual response schemas. No statistics are fabricated.

## Phase 8 — Quality: baseline complete

Route splitting, responsive styling, visible focus, reduced-motion support, semantic labels, skeleton/error states, unit tests, Playwright configuration, environment docs, and production build validation are present.

## Backend integration correction

The backend now defines authoritative MongoDB/OTP contracts. Registration no longer creates a session immediately: it navigates to `/verify-email`, verifies the six-digit server challenge, then stores the returned access session. `/forgot-password` and `/reset-password` are implemented against separate password-reset OTP endpoints. External Atlas, SMTP, and Cloudinary behavior still requires real credentials and integration testing.
