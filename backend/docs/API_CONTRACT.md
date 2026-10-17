# Sokvia API contract

Base prefix: `/api/v1`. JSON uses camelCase. The OpenAPI document at `/openapi.json` is authoritative alongside this file.

## Authentication

| Method | Path | Authentication | Response |
|---|---|---|---|
| POST | `/auth/register` | Public | `202` verification challenge; sends six-digit email OTP |
| POST | `/auth/verify-email` | Public challenge | Consumes OTP and returns `{ accessToken, user }` |
| POST | `/auth/verify-email/resend` | Public challenge | Replaces OTP after cooldown |
| POST | `/auth/login` | Public | `{ accessToken, user }`, sets HttpOnly refresh cookie |
| GET | `/auth/session` | Refresh cookie | Rotates cookie and returns `{ accessToken, user }` |
| POST | `/auth/refresh` | Refresh cookie | Rotates cookie and returns `{ accessToken, user }` |
| POST | `/auth/logout` | Optional cookie | Revokes session and clears cookie |
| POST | `/auth/ws-ticket` | Bearer access token | One-use 30-second WebSocket ticket |
| POST | `/auth/forgot-password` | Public | Uniform recovery challenge response |
| POST | `/auth/password-reset/verify` | Public challenge | Single-use reset authorization |
| POST | `/auth/password-reset` | Reset authorization | Changes password and revokes sessions |

Refresh tokens are opaque, hashed in MongoDB, rotated on use, and never returned in JSON. Access tokens expire after 15 minutes by default. Unverified and suspended users cannot receive normal sessions or WebSocket tickets.

## Users

- `GET /users/me`
- `GET /users/search?q=maya&cursor=<username>&limit=20` returns a cursor page of verified, active users excluding the requester. Results expose only ID, username, display name, avatar, presence, and last-seen data.

## Conversations and messages

- `POST /conversations` with `{ "memberId": UUID }` atomically creates or returns a direct conversation. A unique sorted-member key prevents concurrent duplicates.
- `GET /conversations` returns `{ "items": Conversation[], "nextCursor": null }`.
- `GET /conversations/{id}/messages?cursor=<ISO-8601>&limit=50` returns oldest-to-newest items.
- `POST /conversations/{id}/messages` accepts `{ "body", "clientId", "replyToId"? }` and forwards the operation through the native TCP router. Browser clients normally send `message.send` over `/ws`.

Conversation membership is checked before content is returned. `(senderId, clientId)` provides idempotency.

## Groups

Groups reuse `conversations`, `conversation_members`, `messages`, receipts, and the
socket media pipeline. All routes require a verified authenticated user and return
`404` when the caller is not an active member.

| Method | Path | Authorization |
|---|---|---|
| POST | `/groups` | Any user; creator becomes owner |
| GET | `/groups/{id}` | Active member |
| PATCH | `/groups/{id}` | Owner/admin, or everyone when `editInfo` permits |
| PATCH | `/groups/{id}/permissions` | Owner only |
| POST | `/groups/{id}/members` | Owner/admin, or everyone when `addMembers` permits |
| DELETE | `/groups/{id}/members/{userId}` | Owner/admin with role restrictions |
| PATCH | `/groups/{id}/members/{userId}/role` | Owner only |
| POST | `/groups/{id}/transfer-owner` | Owner only; target must be active |
| POST | `/groups/{id}/leave` | Non-owner active member |
| DELETE | `/groups/{id}` | Owner only; soft deletion |

Creation accepts `{ name, description, memberIds, clientId }`. `clientId` is an
idempotency key scoped to the owner. The creator plus at least two selected members
are required, and `MAX_GROUP_MEMBERS` is enforced by an atomic capacity reservation.
Roles are `owner`, `admin`, and `member`; group roles are independent from platform
administrator roles.

New and re-added members can access only messages/media created at or after their
current `joinedAt`. A member who leaves or is removed loses all group history and
media access immediately. Group deletion is soft: content remains protected for
retention/audit purposes but no member can access or receive it.

## Health

- `GET /health/live` checks that the API process is alive.
- `GET /health/ready` and the compatibility route `GET /health` check Atlas and native TCP readiness; dependency failure returns `503` without exposing credentials.

## Administration

Read-only overview, member, group, monitoring, and report access requires `moderator`
or `admin`. Account/group mutations, audit logs, and operational settings require
`admin`. Platform roles never grant private conversation/media access.

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/overview?range=24h\|7d\|30d` | Aggregated user, conversation, message, report, registration, and instance network metrics |
| GET | `/admin/users?page=&limit=&q=&role=&status=` | Server-paginated member directory |
| GET | `/admin/users/{id}` | Safe member details and active-session count |
| PATCH | `/admin/users/{id}` | Suspend/reactivate/change platform role; admin only |
| POST | `/admin/users/{id}/revoke-sessions` | Revoke refresh sessions and close live transports |
| GET | `/admin/groups?page=&limit=&q=&status=` | Server-paginated group moderation metadata, never private content |
| GET | `/admin/groups/{id}` | Active membership identities/roles only; never messages or media |
| PATCH | `/admin/groups/{id}` | Disable/restore a group; admin only |
| GET | `/admin/monitoring` | Explicitly instance-local native TCP/WebSocket counters |
| GET | `/admin/reports` | Paginated report queue |
| PATCH | `/admin/reports/{id}` | Assign/review/resolve/dismiss a report |
| GET | `/admin/audit-logs` | Admin-only, server-authored audit records |
| GET/PUT | `/admin/settings` | Runtime-safe registration, group, and upload controls |

The last active administrator cannot be demoted or suspended. Administrators cannot
change their own role or suspend themselves. Security-sensitive account changes revoke
all refresh sessions and close live TCP/WebSocket connections. All mutations generate
server-side audit records without accepting an actor ID from the browser.

## Reports

- `POST /reports` accepts `{ targetType, targetId, category, detail }` for authenticated
  users. Targets are validated and message reports require active conversation access.
- Categories are `spam`, `harassment`, and `other`; lifecycle states are `pending`,
  `under_review`, `resolved`, and `dismissed`.
- The moderation queue stores reporter-authored context and identifiers, not an
  automatic copy of private conversations.

## Media

- Chat images, videos, documents, and voice messages are uploaded through the
  authenticated WebSocket/native-TCP transfer protocol documented in
  `MEDIA_TRANSFER_PROTOCOL.md`; direct REST chat upload is deliberately rejected.
- `POST /media?category=profile|group` remains available for validated profile and
  group assets.
- `GET /media/conversation/{conversationId}?cursor=<ISO-8601>&limit=30` returns an
  authorized, cursor-paginated media gallery.
- `GET /media/{id}/access` checks current ownership or conversation membership and
  returns a five-minute URL to the authenticated backend media proxy.
- `GET /media/{id}/content?token=...` revalidates authorization, streams the private
  Cloudinary asset without exposing provider credentials or URLs, and forwards HTTP
  byte ranges for video/audio seeking.
- `DELETE /media/{id}` is owner-only. Cloudinary deletion must succeed before the
  database is marked deleted; history and gallery responses no longer expose it.

## Calls

- `GET /calls/config` requires an authenticated session and returns the server-managed
  ICE server list plus the ringing timeout. TURN credentials, when configured, are
  delivered only to authenticated clients and are never committed to frontend code.
- Call lifecycle operations use the authenticated WebSocket/native-TCP event contract;
  audio and video bytes travel only through WebRTC.

## Errors

FastAPI errors use `{ "detail": string | validation[] }` and appropriate HTTP status codes. A missing membership returns 404 to avoid disclosing private conversation existence.
Temporary MongoDB failures return `503` with `Retry-After: 3`.
# Phase 16 notification endpoints

- `GET /api/v1/notifications?unread=false&cursor=...&limit=30`
- `GET /api/v1/notifications/unread-count`
- `PATCH /api/v1/notifications/{notificationId}/read`
- `POST /api/v1/notifications/read-all`
- `DELETE /api/v1/notifications/{notificationId}`
- `DELETE /api/v1/notifications` (dismisses eligible read notifications)
- `GET /api/v1/notifications/preferences`
- `PUT /api/v1/notifications/preferences`

Every operation is recipient-scoped from the authenticated session. Notification
read state is independent from message read receipts. Real-time delivery uses
`notification.created`, `notification.updated`, `notification.dismissed`, and
`notification.reconciled`; REST remains authoritative after reconnect.
