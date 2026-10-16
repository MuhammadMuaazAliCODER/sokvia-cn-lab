# Phase 10 test report

Date: 2026-10-16

## Verified automatically

- Real Atlas-backed native TCP framing, authentication, four simultaneous clients, bidirectional routing, message persistence/idempotency, delivery/read receipts, multiple sessions, unauthorized-user rejection, and server disconnect.
- Two independent real Chromium contexts using isolated verified users and the actual REST → WebSocket → TCP → MongoDB stack.
- User A discovery/conversation creation, User B live conversation update, live A→B and B→A messages, refresh persistence, and duplicate-free message history.
- Frontend strict TypeScript, unit tests, and Vite production build.
- Backend Ruff, Python compilation, unit/integration tests, and OpenAPI application import.

## Defects found by browser integration

1. MongoDB Stable API strict mode rejected `distinct`; production unread logic and E2E cleanup were changed to supported projected `find` operations.
2. React/Zustand selectors returned new empty arrays and caused maximum update depth when opening an empty chat; stable constants fixed the external-store snapshot.
3. Initial E2E fixtures used a reserved email suffix rejected by Pydantic; valid non-delivery example addresses replaced them.

## Migration

The production dry run reported zero legacy conversations requiring backfill, zero conflicts, and a valid unique direct-conversation index. No production records were changed. The migration supports dry run, BSON-aware backup, apply, conflict refusal, and rollback.

## Not physically performed

- Four separate physical LAN devices.
- Wi-Fi radio interruption; reconnect logic is covered by code/unit behavior and browser refresh, but a physical outage remains a manual test.
- Cross-network WebRTC media calls; these are outside Phase 10.

## Final automated results

- Backend Ruff: passed.
- Python compilation: passed.
- Backend pytest: `10 passed`.
- Frontend strict TypeScript build check: passed.
- Frontend Vitest: `9 passed` across `6` files.
- Vite production build: passed (`2908` modules transformed).
- Playwright Chromium: `2 passed`, including the real isolated two-user private-messaging flow.
- Legacy migration dry run: `0` backfills, `0` conflicts, unique index ready.
- Normal development readiness: HTTP `200`, Atlas connected, indexes initialized, native TCP connected.
