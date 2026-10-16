from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe

import jwt
from pwdlib import PasswordHash

from app.core.config import settings

password_hash = PasswordHash.recommended()


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, encoded: str) -> bool:
    return password_hash.verify(password, encoded)


def create_access_token(user_id: str, role: str) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "role": role,
        "type": "access",
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def create_reset_token(user_id: str, otp_id: str) -> str:
    now = datetime.now(UTC)
    return jwt.encode({"sub": user_id, "jti": otp_id, "type": "password_reset", "iat": now, "exp": now + timedelta(minutes=10)}, settings.jwt_secret, algorithm="HS256")


def decode_reset_token(token: str) -> dict:
    payload = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"])
    if payload.get("type") != "password_reset":
        raise jwt.InvalidTokenError("Incorrect token type")
    return payload


def decode_access_token(token: str) -> dict:
    payload = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"])
    if payload.get("type") != "access":
        raise jwt.InvalidTokenError("Incorrect token type")
    return payload


def new_opaque_token() -> tuple[str, str]:
    raw = token_urlsafe(48)
    return raw, sha256(raw.encode()).hexdigest()


def digest_token(raw: str) -> str:
    return sha256(raw.encode()).hexdigest()
