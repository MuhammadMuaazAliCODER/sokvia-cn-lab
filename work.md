# Sokvia development roadmap and verified status

Last updated: 2026-10-17

## Current milestone

Phase 16 — persistent real-time in-app notifications: **implemented locally with
focused automated and two-browser Chromium verification**. Production deployment
and broader group/call/preference acceptance remain before official closure.

## Phase 16 — notifications and final user experience

- [x] Persistent recipient-scoped MongoDB notifications with unique deduplication,
  unread/read/dismissed state, cursor pagination, unread counts, and preferences.
- [x] Native TCP/WebSocket delivery for private/group messages, group membership and
  role activity, incoming/missed call lifecycle, reports, and moderation updates.
- [x] Responsive notification bell/drawer with All/Unread filters, navigation,
  mark-one/all read, dismiss/clear, loading/error/empty states, Escape/outside close,
  mobile-safe positioning, toasts, optional sound, quiet hours, and preview privacy.
- [x] Incoming-call overlay remains authoritative; incoming-call notification toasts
  are suppressed and stale call notifications cannot accept a call.
- [x] Notification state is reconciled from REST after reconnect and survives refresh,
  logout, login, and offline periods. Notification reads do not mark messages read.
- [x] Focused verification: Ruff/compile passed, TypeScript/build passed, Vitest 4/4,
  backend messaging/group/call tests 9/9, and real two-browser Chromium notification
  acceptance 1/1.
- [ ] Redeploy and run production smoke tests plus broader group-role, missed-call,
  preferences, and staff notification browser acceptance before closing Phase 16.

## Phase 14 — administration and image cropping

### Completed administration

- [x] MongoDB-aggregated overview with selectable 24-hour, 7-day, and 30-day ranges.
- [x] Real member search, pagination, role/status filters, details, suspension,
  reactivation, role changes, and session revocation.
- [x] Server-enforced administrator mutations, self-action protection, last-active-
  administrator protection, refresh revocation, and live TCP/WebSocket disconnects.
- [x] Group search/pagination and explicit platform disable/restore moderation without
  granting access to private messages or protected media.
- [x] Authenticated user/group/message report submission and staff review lifecycle.
- [x] Persistent server-authored audit logs with actor/action/target/outcome metadata.
- [x] Runtime-safe operational controls for registration, group creation, group size,
  and upload size; changes are validated and audited.
- [x] Native TCP/WebSocket process telemetry with active connections/users/calls/
  transfers, attempts, failures, disconnections, event count, errors, and threads.
  Counts are clearly marked `instance-local`, never presented as global cluster data.

### Role and privacy policy

- `moderator`: overview, member/group read access, monitoring, and report workflow.
- `admin`: moderator capabilities plus account mutations, group disable/restore,
  audit-log access, and operational settings.
- Platform roles remain separate from group `owner/admin/member` roles.
- Staff endpoints do not expose private message bodies or private media. Message
  reports validate reporter membership but do not copy unrelated conversation history.

### Reusable ImageCropper

- [x] One shared crop modal for profile photos, group creation, and group editing.
- [x] Fixed 1:1 circular preview, drag/touch repositioning, constrained edges, zoom,
  reset, cancel, keyboard Escape, focus entry, and accessible controls.
- [x] Canvas-generated configurable 512×512 WebP output; only the cropped file enters
  the existing authenticated upload workflow.
- [x] JPG/PNG/WebP type and 10 MB input validation, decode/process errors, and object-
  URL cleanup. Backend signature, upload-size, and 8192-pixel dimension validation
  remains authoritative.
- [x] Cancel preserves the existing avatar; upload errors preserve the server value.
- [x] Migrated avatar attachments away from the legacy compound sparse idempotency
  index to a partial unique index that applies only when `client_id` exists. This
  restores safe repeated profile/group avatar replacement. Cloudinary uploads are
  rolled back if MongoDB persistence fails.

### Phase 14 endpoint additions

- `POST /api/v1/reports`
- `GET /api/v1/admin/overview?range=24h|7d|30d`
- `GET /api/v1/admin/users` and `GET/PATCH /api/v1/admin/users/{id}`
- `POST /api/v1/admin/users/{id}/revoke-sessions`
- `GET /api/v1/admin/groups` and `PATCH /api/v1/admin/groups/{id}`
- `GET /api/v1/admin/monitoring`
- `GET /api/v1/admin/reports` and `PATCH /api/v1/admin/reports/{id}`
- `GET /api/v1/admin/audit-logs`
- `GET/PUT /api/v1/admin/settings`

### Phase 14 verification

- Backend Ruff and Python compilation: passed.
- Backend Pytest: **31/31 passed**, including live Atlas, Cloudinary, native sockets,
  media, calls, group security, and new admin contract/security tests.
- Frontend strict TypeScript: passed.
- Frontend Vitest: **21/21 passed**, including crop input and 512×512 output tests.
- Vite production build: passed.
- Chromium acceptance: admin member/report/monitoring/audit/settings workflow passed;
  profile crop zoom/cancel preservation, group crop confirmation, and real cropped
  profile/group Cloudinary upload plus refresh persistence passed.

### Remaining Phase 14 acceptance

- [x] Run the new Chromium administrator workflow and profile crop-cancel test.
- [x] Complete the new group-icon crop confirmation browser assertion.
- [ ] Confirm drag/zoom ergonomics and upload-failure preservation on a physical
  mobile browser (desktop Chromium persistence is verified).
- [ ] Redeploy backend/frontend and repeat production staff-role and instance-metric
  smoke tests.

## Phase 13 record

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
