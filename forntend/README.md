# Sokvia Frontend

<p align="center">
  <img src="public/sokvia-favicon.png" width="88" alt="Sokvia logo" />
</p>

The Sokvia frontend is a responsive React application for secure real-time chat,
media sharing, voice notes, WebRTC calls, personal profiles, call history, and the
role-protected **Sokvia Control** administration experience.

It uses REST for durable server state and the browser's native WebSocket API for
real-time events and socket-mediated binary uploads. No Socket.IO client or fake
administration data is used. The current experience includes functional server-backed
admin views, notifications, reviews/issue reporting, unread synchronization, a
desktop/mobile emoji picker, and a shared 1:1 image cropper. The browser generates a
512×512 file and only that confirmed crop enters the authenticated upload workflow.

- **Production:** [https://sokvia.vercel.app](https://sokvia.vercel.app)
- **Local development:** `http://127.0.0.1:5173`
- **Backend guide:** [../backend/README.md](../backend/README.md)

> The directory is intentionally named `forntend` to preserve the requested project
> structure. Use this spelling in commands, CI settings, and deployment roots.

## Contents

- [Experience](#experience)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Source layout](#source-layout)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Routes](#routes)
- [Feature details](#feature-details)
- [State management](#state-management)
- [Real-time lifecycle](#real-time-lifecycle)
- [Media and calling](#media-and-calling)
- [Design system](#design-system)
- [Accessibility and responsiveness](#accessibility-and-responsiveness)
- [Performance](#performance)
- [Testing](#testing)
- [Production build and deployment](#production-build-and-deployment)
- [Current status and roadmap](#current-status-and-roadmap)

## Experience

### Public product

- Premium Sokvia landing page
- Responsive public navigation and footer
- Login, registration, email verification, forgot-password, and reset-password flows
- Password visibility, field validation, inline errors, and loading states
- Branded 404, unauthorized, forbidden, suspended, and unavailable states

### Authenticated application

- Desktop-first conversation layout with mobile-specific navigation
- Private user discovery and conversation creation
- Real-time messages, typing, presence, delivery/read receipts, retries, and drafts
- Image, video, document, and voice-note transfers
- Media gallery, playback, downloads, and deletion-safe rendering
- Audio/video calling layer that remains mounted across authenticated navigation
- Contacts, call history, authorized groups, profile editing, and settings
- Real-time notification inbox, unread counter, read/dismiss actions, and preferences
- Reviews, issue reports, suggestions, response history, and public-review consent
- Profile picture, display-name management, and secure logout

### Sokvia Control

- Protected moderator/admin route tree
- Responsive navigation and overview dashboard
- Real backend metrics and Recharts visualization
- Members, groups, monitoring, reports, feedback, audit logs, and settings workflows
- Confirmation, loading, empty, error, and authorization states for admin mutations

## Technology stack

| Area | Package/API | How Sokvia uses it |
|---|---|---|
| Framework | React 19 | Component rendering and hooks |
| Build system | Vite 7 | Development server, HMR, production chunks |
| Language | TypeScript 5.9 strict mode | Contracts and compile-time safety |
| Styling | Tailwind CSS 4 | Responsive utility styling |
| UI primitives | shadcn-style local components | Buttons, inputs, feedback, layouts |
| Icons | Lucide React | Consistent accessible iconography |
| Animation | Motion | Carefully controlled transitions |
| Routing | React Router 7 | Lazy public/protected/admin routing |
| Server state | TanStack Query 5 | REST cache and invalidation |
| Client state | Zustand 5 | Auth, drafts, realtime, call state |
| Forms | React Hook Form | Controlled form workflows |
| Validation | Zod 4 | Auth and form schemas |
| HTTP | Axios | Typed centralized API client |
| Charts | Recharts 3 | Admin activity charts |
| Real-time | Native `WebSocket` | Events and binary media packets |
| Calls | `RTCPeerConnection` | Audio/video media transport |
| Voice | `MediaRecorder` | Voice-note recording |
| Unit/component tests | Vitest, React Testing Library | Logic and UI behavior |
| Browser tests | Playwright | Multi-context end-to-end acceptance |

## Architecture

```mermaid
flowchart TB
    Router[React Router]
    Screens[Feature screens]
    Query[TanStack Query]
    Stores[Zustand stores]
    API[Central Axios API client]
    WS[WebSocketManager singleton]
    REST[FastAPI REST]
    Gateway[FastAPI WebSocket gateway]
    Calls[Call controller + WebRTC manager]

    Router --> Screens
    Screens --> Query
    Screens --> Stores
    Query --> API --> REST
    Stores <--> WS <--> Gateway
    Calls <--> WS
    Calls --> Screens
```

### Architectural rules

- Presentation components do not create ad-hoc `fetch` calls.
- `src/services/endpoints.ts` is the typed REST service map.
- `src/services/api.ts` centralizes the base URL, bearer token, refresh handling,
  timeouts, and standardized API errors.
- One `WebSocketManager` owns one authenticated browser connection.
- TanStack Query owns persisted REST state; Zustand owns ephemeral client/realtime state.
- The backend remains the source of truth for roles, membership, receipts, and success.
- A success state is never shown before the corresponding server operation succeeds.
- Production mode does not silently replace backend responses with mock responses.

## Source layout

```text
forntend/
├── public/                         Static brand/favicons
├── src/
│   ├── app/
│   │   ├── providers.tsx           Query/session/WS/call providers
│   │   ├── route-guards.tsx        Authentication and role guards
│   │   └── router.tsx              Lazy route tree
│   ├── components/
│   │   ├── common/                 Brand, feedback, theme toggle
│   │   ├── layout/                 Shared authenticated section layout
│   │   └── ui/                     Button and input primitives
│   ├── features/
│   │   ├── auth/                   Full authentication/recovery flow
│   │   ├── chat/                   Conversations, messages, discovery
│   │   ├── contacts/               Member search and chat creation
│   │   ├── groups/                 Authorized group listing
│   │   ├── media/                  Uploads, gallery, playback, voice notes
│   │   ├── calls/                  WebRTC manager, controller, overlay, history
│   │   ├── profile/                Name/avatar/account/logout
│   │   ├── settings/               Theme/accessibility/privacy state
│   │   ├── notifications/          Inbox, unread badge, preferences
│   │   ├── feedback/               Reviews, issues, suggestions, history
│   │   ├── admin/                  Sokvia Control
│   │   ├── landing/                Marketing page
│   │   └── errors/                 Error experiences
│   ├── services/
│   │   ├── api.ts                  Axios instance and token refresh
│   │   ├── endpoints.ts            Typed REST services
│   │   └── websocket-manager.ts    Native WS lifecycle and upload protocol
│   ├── stores/
│   │   ├── auth-store.ts           In-memory access session
│   │   ├── chat-store.ts           Realtime state and drafts
│   │   └── call-store.ts           Global call state
│   ├── styles/globals.css          Tailwind, tokens, themes, motion
│   ├── types/contracts.ts          API/event/domain contracts
│   └── main.tsx
├── tests/e2e/                       Playwright specs and data lifecycle
├── docs/                            Frontend status and assumptions
├── .env.example
├── package.json
├── playwright.config.ts
└── vite.config.ts
```

## Getting started

### Requirements

- Node.js 20 or newer
- npm
- Running Sokvia backend

### Installation

```bash
cd forntend
npm install
cp .env.example .env
npm run dev
```

Open `http://127.0.0.1:5173`.

### Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start Vite with hot module replacement |
| `npm run typecheck` | Run the strict TypeScript project build |
| `npm test` | Run all Vitest tests once |
| `npm run test:watch` | Run Vitest interactively |
| `npm run test:e2e` | Run Playwright browser acceptance tests |
| `npm run build` | Typecheck and create the production bundle |
| `npm run preview` | Preview `dist` locally |

## Environment variables

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1
VITE_WS_URL=ws://127.0.0.1:8000/ws
VITE_APP_NAME=Sokvia
```

Production currently targets:

```dotenv
VITE_API_BASE_URL=https://sokviabackend.vercel.app/api/v1
VITE_WS_URL=wss://sokviabackend.vercel.app/ws
VITE_APP_NAME=Sokvia
```

Only browser-safe configuration belongs here. Never add MongoDB URIs, Cloudinary
secrets, SMTP credentials, JWT/OTP secrets, refresh tokens, or private TURN credentials.

## Routes

### Public

| Route | Screen |
|---|---|
| `/` | Landing page |
| `/login` | Login |
| `/register` | Account registration |
| `/verify-email` | Six-digit registration verification |
| `/forgot-password` | Recovery request |
| `/reset-password` | Recovery OTP and new password |
| `/unauthorized` | Authentication required |
| `/forbidden` | Insufficient role |
| `/unavailable` | Service unavailable |
| `/suspended` | Suspended account |
| `*` | Not found |

### Authenticated application

| Route | Screen | Data source |
|---|---|---|
| `/app` | Conversations and chat | REST + WebSocket/TCP |
| `/app/contacts` | User discovery | `/users/search`, `/conversations` |
| `/app/calls` | Call history and redial | `/calls`, WebRTC controller |
| `/app/groups` | Authorized group list | `/conversations` filtered by kind |
| `/app/profile` | Profile editor and logout | `/users/me`, `/media` |
| `/app/settings` | Appearance/accessibility/privacy | Browser preferences + support state |
| `/app/feedback` | Reviews, issues, suggestions, responses | `/feedback` |

Mobile navigation exposes Chats, Contacts, Calls, Groups, and You. Logout lives in
Profile so it remains available without occupying a permanent bottom-navigation slot.

### Sokvia Control

| Route | Screen |
|---|---|
| `/admin` | Overview and activity chart |
| `/admin/members` | Member-management surface |
| `/admin/groups` | Group-management surface |
| `/admin/monitoring` | TCP/network monitoring surface |
| `/admin/reports` | Moderation reports surface |
| `/admin/feedback` | Review and issue triage |
| `/admin/audit-logs` | Administrative audit surface |
| `/admin/settings` | Operational settings surface |

`ProtectedRoute` enforces authentication and accepted server roles before rendering.

## Feature details

### Authentication

Registration does not pretend to create a complete session. It submits the account,
navigates to email verification, accepts the server challenge, and stores the returned
short-lived access token only after successful verification. Session restoration uses
the backend-managed HttpOnly refresh cookie.

Axios retries one unauthorized request after a single shared refresh operation. Failed
refresh clears the local session, preventing concurrent requests from launching a
refresh storm.

### Private chat

- Server-backed discovery is debounced.
- Conversation creation is duplicate-safe on the backend.
- The composer preserves one draft per conversation.
- New messages render optimistically with a unique client ID.
- Server acceptance reconciles the optimistic entry instead of appending a duplicate.
- Failed sends remain visible with explicit retry.
- The emoji picker inserts at the active cursor and preserves the conversation draft.
- Typing events stop after inactivity.
- Incoming messages update conversation preview/unread state without full-list flicker.
- History and live events merge by stable message/client identity.
- Connection recovery invalidates conversations and messages to recover missed state.

### Contacts

Contacts provides responsive, backend-driven member search, online state, avatars,
usernames, errors, empty states, and one-click private conversation creation. Opening a
contact routes directly to the selected conversation.

### Calls history

The Calls screen displays real MongoDB call records: peer, direction, kind, outcome,
and start time. Audio/video actions re-enter the global WebRTC call controller with the
recorded conversation and participant.

### Profile and settings

- Display names are normalized and persisted through `PATCH /users/me`.
- Profile images are client-validated, uploaded through the authenticated profile
  media endpoint, and immediately reflected in app navigation.
- Account username, email, role, profile settings, and secure logout are visible.
- Theme selection persists in browser storage; reduced motion follows system settings.
- Notification preferences are persisted through the backend and exposed on Settings.

### Notifications and feedback

- The global notification center loads a cursor-based inbox and persistent unread count.
- WebSocket events add/update/dismiss notifications without requiring a page refresh.
- Users can mark one/all items read, dismiss items, clear read items, and manage preferences.
- Users can submit reviews, issues, suggestions, or other feedback and track responses.
- Reviews require a rating; public display is opt-in and still requires staff approval.
- Authorized staff can search/filter the queue, assign a status, respond, and feature
  only consent-approved reviews. Administrator actions are audit logged.

### Groups

The Groups screen displays real authorized conversations and provides a production
create flow with server user search, multi-member selection, description, and avatar.
Group chat reuses the message/media/voice pipeline and adds sender identity, unread
updates, cursor-based older-history loading, and scroll preservation. The details
drawer supports member search/add/remove, owner/admin/member roles, ownership
transfer, permissions, avatar/details editing, media gallery, leave, and soft delete.
All controls are backed by server authorization; hidden UI is never treated as the
permission boundary.

## State management

### TanStack Query

Used for:

- Conversation lists
- Message history
- User/contacts search
- Media gallery/access grants
- Call history and configuration
- Admin overview/resources

Realtime events update or invalidate relevant query keys. Query caching avoids
unnecessary refetches while preserving the backend as the durable source of truth.

### Zustand

`auth-store` holds:

- Current user
- In-memory access token
- Session-restoration status

`chat-store` holds:

- Connection status
- Drafts by conversation
- Typing users
- Presence
- Optimistic/live messages
- Bounded processed event IDs

`call-store` holds the current global incoming/outgoing/active call state.

Long-lived refresh tokens and unbounded message histories are not stored in Zustand.

## Real-time lifecycle

The `WebSocketManager` exists outside React components and provides:

- Ticket acquisition and authenticated connection establishment
- A single active connection
- Connection-state updates
- JSON event serialization
- Request correlation and acknowledgement promises
- Duplicate-event rejection with bounded history
- Exponential reconnect backoff with jitter
- Ping/pong support
- Message and upload timeouts
- Binary file chunks and server progress
- Upload cancellation
- Logout cleanup

When the connection drops, transient presence/typing is cleared, drafts remain, and
reconnection recovers durable messages through REST.

## Media and calling

### Attachments

The composer accepts a bounded set of allowed image, video, document, and archive
types. It validates count, MIME, non-empty size, and maximum size before transfer.
Each file has a transfer ID, preview, progress, phase, cancel, error, and retry state.
After `file.complete`, the successfully sent file is removed from the pending queue;
failed items remain available for retry.

Private media playback first acquires a short-lived backend grant. Audio/video controls
use the backend proxy, which supports HTTP range requests. Object URLs created for local
previews are revoked during cleanup.

### Voice notes

The MediaRecorder hook handles microphone permission, compatible MIME selection,
duration, start/stop, cancellation, preview, upload, errors, and stream cleanup.

### Audio/video calls

The WebRTC manager uses:

- `navigator.mediaDevices.getUserMedia()`
- `RTCPeerConnection`
- SDP offer/answer
- Trickle ICE with early-candidate buffering
- Local and remote `MediaStream`
- Track enable/disable for mute/camera
- Device switching where browser support exists
- Deterministic track, peer, timer, and state cleanup

The global call layer stays mounted while navigating. WebSocket/TCP transports only
authorized signaling; WebRTC transports media.

Camera/microphone access requires HTTPS on non-localhost origins. Production-quality
connectivity across restrictive NAT requires TURN.

## Design system

Sokvia uses an original messaging identity rather than cloning another product.

| Token | Dark theme role |
|---|---|
| Midnight Navy `#101724` | Primary foundation |
| Deep Navy `#18273A` | Secondary surfaces |
| Mint Cyan `#54E3CF` | Primary action/accent |
| Soft Violet `#9D8CFF` | Secondary accent |
| Ice White `#F7FAFF` | Main text |
| Mist Blue `#A8BDD3` | Muted text |

CSS variables drive light/dark surfaces, text, borders, shadows, accents, danger
states, and chat backgrounds. Product screens use compact, layered cards, controlled
ambient color, consistent radii, refined shadows, and purposeful hover/focus states.

## Accessibility and responsiveness

- Semantic buttons, labels, headings, navigation, dialogs, logs, and status regions
- Visible `:focus-visible` outlines
- Keyboard-compatible forms and Enter-to-send
- Escape handling and initial focus in discovery dialog
- Screen-reader labels on icon-only controls
- `aria-live` and `role="alert"` for meaningful asynchronous state
- System `prefers-reduced-motion` support
- WCAG-conscious theme tokens
- Mobile layouts use dynamic viewport units and do not depend on desktop rails
- The chat composer and mobile navigation remain reachable at small viewport heights
- Tables/resources use responsive layouts in Sokvia Control

## Performance

- Route-level lazy loading and Suspense fallbacks
- Server-state caching and targeted invalidation
- One WebSocket connection instead of component-owned duplicates
- Bounded realtime event history
- Stable message/client IDs and merge logic
- Debounced user search
- Lazy browser loading for remote visual media where applicable
- Cleanup for event listeners, timers, media streams, peer connections, and object URLs
- Production chunk splitting through Vite

Long-conversation virtualization and full cursor UI remain roadmap work; message state
is bounded on the realtime side and durable history is owned by the server.

## Testing

### Unit and component tests

```bash
npm test
```

Current coverage includes:

- Authentication schemas and OTP input
- Protected routes
- New-chat discovery
- Chat store reconciliation
- WebSocket reconnection/behavior
- WebRTC manager behavior
- Media validation and successful pending-queue cleanup
- Emoji insertion and notification-center behavior
- Environment URL configuration

Latest verified result: **13 test files, 26 tests passed**.

### Typecheck and build

```bash
npm run typecheck
npm run build
```

Both passed in the latest local verification.

### Browser acceptance

```bash
npm run test:e2e
```

Playwright specifications cover public/auth flows, private messaging, groups,
notifications, media sharing, and calling. The harness starts an isolated API on
`8010`, native TCP on `8767`, and Vite on `5274`, then uses a guarded MongoDB database
ending in `_e2e`.

Latest verified state: **all 12 scenarios are green**. Ten passed in the complete run;
the group and notification scenarios were corrected and passed in focused reruns.
The suite verifies real WebSocket/TCP messaging, persistence, refresh, receipts,
group workflows, notifications, media, and browser call behavior.

## Production build and deployment

```bash
npm run build
```

The deployable output is `dist/`.

Recommended Vercel configuration:

- Project root: `forntend`
- Install command: `npm install`
- Build command: `npm run build`
- Output directory: `dist`
- Framework preset: Vite
- SPA rewrite: all application routes to `index.html`

Production variables:

```dotenv
VITE_API_BASE_URL=https://sokviabackend.vercel.app/api/v1
VITE_WS_URL=wss://sokviabackend.vercel.app/ws
VITE_APP_NAME=Sokvia
```

After deployment, test more than the landing page: restore a session, open two browser
contexts, confirm `connection.ready`, exchange messages, send each attachment type,
refresh media, deny a third user, place audio/video calls, update a profile, and inspect
the actual mobile viewport.

## Current status and roadmap

### Complete locally

- Foundation, themes, routing, state, centralized API errors, and fallback screens
- Full authentication and recovery UI
- Direct messaging and realtime state
- Socket media and voice notes
- Core WebRTC calling surfaces
- Contacts, call history, profile editor, settings, and complete group workflows
- Persistent notifications, unread synchronization, preferences, reviews, and issues
- Sokvia Control resources, authorized mutations, feedback triage, and monitoring
- Responsive navigation and latest UI polish
- Upload queue clears after confirmed successful transfer
- Desktop/mobile emoji picker and direct-route SPA fallback

### Remaining

- Reply/edit/delete message UI and server mutations
- Message search, unread jump, and long-history virtualization
- REST/Atlas performance investigation after elevated concurrent p95 latency
- Production TURN and physical cross-network device testing
- Final Vercel redeployment and post-deployment acceptance for the newest changes

The authoritative backend contracts are:

- [API contract](../backend/docs/API_CONTRACT.md)
- [Realtime event contract](../backend/docs/EVENT_CONTRACT.md)
- [Media transfer protocol](../backend/docs/MEDIA_TRANSFER_PROTOCOL.md)
- [WebRTC architecture](../backend/docs/WEBRTC_ARCHITECTURE.md)
