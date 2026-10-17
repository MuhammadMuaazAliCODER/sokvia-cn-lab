# Sokvia development roadmap and verified status

Last updated: 2026-10-17

## Current milestone

Phase 13 — Complete real-time group chat system: **implemented and verified locally**.
Production deployment still requires redeploying both applications and repeating the
smoke test against the production WebSocket host.

## Phase 13 architecture

- Groups extend the existing `conversations` collection with `kind: "group"`.
- Active and historical membership remains in `conversation_members` with one unique
  `(conversation_id, user_id)` document per user.
- Memberships are soft-ended with `active: false`; re-adding a user creates a new
  `joined_at` authorization boundary on the same membership record.
- Text and media messages reuse `messages`, `message_receipts`, `attachments`, the
  native TCP router, WebSocket bridge, Cloudinary service, and frontend chat store.
- `owner_id` on the conversation is authoritative. Roles are `owner`, `admin`, and
  `member` and are independent from Sokvia platform roles.
- Group deletion is soft. Messages/media are retained but become inaccessible.

## History and media policy

- New or re-added members see only messages and attachments created at or after the
  current membership's `joined_at` value.
- Removed and departed members lose all group history and media access immediately.
- The same rule is applied to conversation previews, unread counts, REST history,
  media galleries, access grants, streamed content, and message receipts.

## Completed backend work

- [x] Idempotent group creation with owner-scoped `clientId`.
- [x] Name/description validation, verified-user validation, duplicate prevention.
- [x] Configurable `MAX_GROUP_MEMBERS` and atomic capacity reservation.
- [x] Group detail, update, permissions, member add/remove, role change, ownership
  transfer, leave, and owner-only soft-delete endpoints.
- [x] Concurrency-safe membership uniqueness and rollback for competing additions.
- [x] Active-membership validation on messages, typing, receipts, uploads, history,
  gallery access, and protected downloads.
- [x] Mid-transfer membership/permission revalidation before media persistence.
- [x] Owner/admin/member permission enforcement for every sensitive operation.
- [x] Native TCP group fan-out across all active sessions.
- [x] Sender display name/avatar on group messages.
- [x] One-use MongoDB-backed `group.notify` records for non-forgeable management
  events.
- [x] MongoDB indexes for group creation idempotency, active roles, active groups,
  and expiring management notifications.

## Completed frontend work

- [x] Real Groups list with avatars, last message, unread state, loading/error/empty
  states, and direct opening into the shared chat view.
- [x] Create Group dialog with debounced user search, multi-select, selected-member
  review/removal, description, avatar preview/upload, validation, and stable retry ID.
- [x] Real-time group text, typing, receipts, optimistic sends, failures/retry,
  unread updates, sender labels/avatars, and duplicate reconciliation.
- [x] Cursor-based older-history loading with scroll-position preservation.
- [x] Existing image/video/document/voice upload composer and secure media gallery
  reused for groups.
- [x] Group Details drawer with edit/avatar, member/presence list, add/remove,
  promote/demote, transfer owner, permission controls, gallery, leave, and delete.
- [x] Group events invalidate durable TanStack Query state and remove access promptly
  after leave/removal/deletion.
- [x] Desktop/mobile and light/dark compatibility retained.

## Group REST endpoints

- `POST /api/v1/groups`
- `GET /api/v1/groups/{groupId}`
- `PATCH /api/v1/groups/{groupId}`
- `PATCH /api/v1/groups/{groupId}/permissions`
- `POST /api/v1/groups/{groupId}/members`
- `DELETE /api/v1/groups/{groupId}/members/{memberId}`
- `PATCH /api/v1/groups/{groupId}/members/{memberId}/role`
- `POST /api/v1/groups/{groupId}/transfer-owner`
- `POST /api/v1/groups/{groupId}/leave`
- `DELETE /api/v1/groups/{groupId}`

## Real-time events

- Management: `group.created`, `group.updated`, `group.member_added`,
  `group.member_removed`, `group.member_left`, `group.member_role_changed`,
  `group.owner_transferred`, `group.deleted`.
- Messaging/media: existing `message.accepted`, `message.created`, receipt, typing,
  and `file.*` events; no duplicate group-specific transport was introduced.
- Recovery: `connection.ready` refreshes conversations/messages/group metadata from
  MongoDB after reconnect.

## Verified results

- Backend Ruff: passed.
- Backend Python compilation: passed.
- Backend Pytest: 27/27 passed, including Atlas, TCP framing/routing, Cloudinary,
  WebRTC signaling, group authorization, media policy, and publisher fan-out.
- Frontend strict TypeScript: passed.
- Frontend Vitest: 19/19 passed.
- Vite production build: passed.
- Four-user Chromium group acceptance: passed, including creation, real-time
  three-recipient delivery, refresh persistence, add/remove, join-time history,
  role denial/promotion, ownership transfer, leave, and immediate 404 revocation.
- Existing call, private-message, and public-route Playwright scenarios passed.
- The complete media scenario passed in an isolated 42-second run. Later acceptance
  attempts were blocked by external Cloudinary latency (one hidden upstream image;
  one run exceeded 120 seconds) rather than a failed application assertion.
- A sustained call + group + private regression run passed 5/5 after fixing internal
  TCP publisher acknowledgement/fan-out ordering.
- An additional owner-deletion browser assertion was added; its rerun was blocked
  before test execution by Atlas DNS resolution failure. Owner deletion remains
  implemented and protected, but that newest assertion is not counted as passed.

## Final verification checklist

- [x] Rerun full backend suite after the final media-policy test.
- [x] Rerun frontend unit/type/build checks after final documentation/UI edits.
- [ ] Obtain one clean complete Playwright suite run when Atlas DNS and Cloudinary
  latency are stable. Every earlier scenario has passed, but not in one final
  combined run; the newest deletion assertion has not executed successfully yet.
- [ ] Redeploy backend and frontend.
- [ ] Perform physical multi-device/mobile testing on production HTTPS.

## Known limitations outside Phase 13

- Production TURN deployment and physical cross-network WebRTC quality validation.
- Complete message reply/edit/delete workflows.
- Advanced Sokvia Control member/group/report/audit/settings mutations.
- Physical-device media permission and long-duration load testing.
