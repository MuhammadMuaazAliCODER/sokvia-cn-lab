# Multi-client testing

## Automated two-browser test

From `forntend`:

```bash
npm run test:e2e
```

The configuration starts an isolated stack:

- React: `127.0.0.1:5274`
- FastAPI/WebSocket: `127.0.0.1:8010`
- Native TCP: `127.0.0.1:8767`
- Atlas database: `sokvia_e2e`

Global setup creates three verified fixture users only after checking `ENVIRONMENT=test` and an `_e2e` database suffix. Global teardown removes their sessions, conversations, messages, receipts, and users. The test uses two isolated Chromium contexts, creates a conversation, sends both directions, refreshes, and checks one persisted bubble per message.

## Automated four-client TCP test

From `backend` with Atlas configured:

```bash
pytest -q tests/integration/test_tcp_messaging.py
```

It starts a native TCP listener on an ephemeral port, authenticates four simultaneous clients, routes two-user messages, tests idempotency, delivery/read receipts, rejects an unauthorized third user, verifies multiple sessions, closes the server, and removes its UUID-scoped records.

## Manual two-browser test

1. Run the normal backend and frontend.
2. Open a normal browser profile as verified User A.
3. Open a private window or different profile as verified User B.
4. Search B from A and create a chat.
5. Confirm B sees A without refresh.
6. Keep both conversations open; send and reply.
7. Confirm sent, delivered, and read icons change only after genuine events.
8. Refresh both and confirm history.

## Four physical LAN devices

Bind Vite and FastAPI to the host LAN address, allow only the required firewall ports, configure CORS for the LAN frontend origin, and use HTTPS for camera/microphone features. Each device logs into a separate verified account and opens the WebSocket gateway. Confirm monitoring shows four TCP connections. This physical-device procedure remains manual; the project does not claim it has been performed automatically.
