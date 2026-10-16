# Backend correction audit — 2026-10-15

## Repository findings before correction

- The frontend existed in `forntend/` and compiled successfully. Registration previously expected an immediate authenticated session; login had no email-verification or password-recovery UI.
- The backend persistence layer was SQLAlchemy with `sqlite:///./sokvia.db`. Models existed for users, refresh sessions, conversations, memberships, and messages.
- No SQLite, PostgreSQL, or other database file existed anywhere in the repository. Therefore there were no records to migrate, back up, or delete.
- Authentication implemented registration, login, refresh-cookie rotation, logout, and WebSocket tickets. It did not implement email verification, forgot password, reset password, profile updates, role changes, or administrative session revocation.
- The browser-facing native WebSocket endpoint existed. A separate native Python TCP socket server did not exist, and the WebSocket endpoint did not bridge to one.
- There was no Cloudinary SDK, media persistence, SMTP service, email template, OTP collection, or OTP UI.
- Admin group/report/audit/settings endpoints were explicit schema-pending placeholders.
- Existing API and event contracts described only the provisional SQL-backed implementation.

## Corrections now implemented

- SQLAlchemy application code and dependency were replaced by official PyMongo `AsyncMongoClient` persistence. MongoDB is mandatory at startup and there is no fallback database.
- Thirteen required collections and unique, compound, and TTL indexes are initialized after a successful ping.
- A safe Atlas diagnostic command was added.
- Registration verification and password-reset OTP foundations use six random digits, HMAC-only storage, 10-minute expiry, 60-second cooldown, five-attempt blocking, purpose separation, and single-use consumption.
- SMTP delivery uses STARTTLS in a worker thread and branded HTML/plain-text templates.
- Cloudinary authenticated upload, validation, metadata, signed access, deletion service, and media endpoints were added. No live upload has been claimed.
- A native length-prefixed, threaded Python TCP server now authenticates access tokens and persists messages through a synchronous thread-safe `MongoClient`.
- Frontend verification, forgot-password, and reset-password pages now call real backend endpoints.

## Still incomplete or awaiting proof

- No Atlas URI, SMTP account, or Cloudinary credentials were supplied, so external integration tests cannot run.
- The WebSocket endpoint is not yet a full TCP bridge; both transports exist, but browser events are still handled in the FastAPI process.
- Socket-mediated attachment chunk transfer is not complete. Current uploads enter FastAPI over authenticated HTTP.
- Group workflows, message receipts, presence recovery, reports, audit mutation workflows, and settings persistence remain incomplete.
- No legacy database existed, so the migration script could not be tested against real project records.
