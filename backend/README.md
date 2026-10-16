# Sokvia backend

FastAPI backend using mandatory MongoDB Atlas persistence, one-time-ticket WebSocket authorization, a native threaded TCP server, SMTP email OTPs, Cloudinary media services, real-time messages, and WebRTC signaling.

## Setup

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -e '.[dev]'
cp .env.example .env
# Configure MongoDB Atlas before startup; there is no SQLite fallback.
uvicorn app.main:app --reload
```

The API documentation is available at `http://localhost:8000/docs`, readiness at `/health`, liveness at `/health/live`, REST under `/api/v1`, and the browser gateway at `/ws`.

FastAPI starts the native TCP server on `TCP_HOST:TCP_PORT`; do not start a second copy while FastAPI is running. Standalone assignment testing remains available with `python -m app.tcp_server`. Run the safe Atlas diagnostic with `python scripts/mongodb_diagnostic.py`.

Create the first administrator interactively:

```bash
python scripts/create_admin.py --username admin --email admin@example.com --display-name "Sokvia Admin"
```

Run tests with `pytest` and static checks with `ruff check .`. Real integration tests require Atlas and use deterministic, explicitly scoped data. See `docs/MULTI_CLIENT_TESTING.md`.

The actual messaging route is React → FastAPI WebSocket gateway → native framed TCP connection → Python threaded router → MongoDB → recipient TCP connection → recipient WebSocket → React.

## Security model

- Short-lived bearer access tokens
- Rotating opaque refresh tokens stored only in HttpOnly cookies
- Only hashes of refresh tokens are stored
- Argon2 password hashing
- One-use, 30-second WebSocket tickets
- Server-side membership and role authorization
- No secrets in frontend environment variables

MongoDB Atlas is the only application persistence layer. External Cloudinary and SMTP behavior must be tested after real credentials are configured; their absence produces explicit unavailable errors.
