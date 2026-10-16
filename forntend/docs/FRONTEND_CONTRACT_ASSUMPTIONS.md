# Frontend contract assumptions

`docs/API_CONTRACT.md` and `docs/EVENT_CONTRACT.md` were not present when the frontend was created. The frontend therefore isolates provisional contracts in `src/types/contracts.ts`, `src/services/endpoints.ts`, and `src/services/websocket-manager.ts`.

## REST assumptions requiring backend confirmation

- Prefix: `/api/v1`
- Secure refresh cookie: `POST /auth/refresh`
- Session: `GET /auth/session`, login/register/logout under `/auth/*`
- One-time WebSocket ticket: `POST /auth/ws-ticket` returning `{ "ticket": string }`
- Conversations: `GET /conversations`
- Messages: `GET|POST /conversations/:id/messages`
- Admin resources: `/admin/overview`, `/admin/users`, `/admin/groups`, `/admin/monitoring`, `/admin/reports`, `/admin/audit-logs`, `/admin/settings`
- Cursor pages return `{ "items": [], "nextCursor"?: string }`

## Event assumptions requiring backend confirmation

WebSocket envelopes are JSON objects with `id`, `type`, `timestamp`, optional `correlationId`, and `payload`. The currently recognized event is `message.created`; call signaling reserves `call.offer`, `call.answer`, `call.ice`, and `call.end`.

Delivery/read receipts are deliberately not inferred. Upload transport, missed-event recovery, heartbeat cadence, group membership events, typing events, and monitoring event schemas remain blocked on the authoritative backend contracts.

Camera and microphone access requires HTTPS on non-localhost origins for reliable browser support, including LAN devices.
