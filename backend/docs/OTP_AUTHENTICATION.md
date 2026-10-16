# OTP authentication

Registration and password reset use separate six-digit OTP purposes. Codes are generated with `secrets.randbelow`; MongoDB stores only an HMAC using a backend-only secret.

- Expiry: 10 minutes
- Resend cooldown: 60 seconds
- Maximum failures: 5
- A resend invalidates every previous active code for the same user and purpose
- Verification atomically consumes the active code
- Reset verification returns a separate 10-minute, single-use reset authorization
- Password reset revokes all refresh sessions

Unverified users cannot log in, restore sessions, request WebSocket tickets, search users, or enter conversations. Public recovery returns a uniform response whether or not an account exists.
