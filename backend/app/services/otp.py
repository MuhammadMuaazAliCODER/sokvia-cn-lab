import hmac
import secrets
from datetime import UTC, datetime, timedelta
from hashlib import sha256

from app.core.config import settings


def generate_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def otp_digest(user_id: str, purpose: str, code: str) -> str:
    value = f"{user_id}:{purpose}:{code}".encode()
    return hmac.new(settings.otp_hmac_secret.encode(), value, sha256).hexdigest()


def verify_otp_digest(user_id: str, purpose: str, code: str, expected: str) -> bool:
    return hmac.compare_digest(otp_digest(user_id, purpose, code), expected)


def otp_times() -> tuple[datetime, datetime]:
    now = datetime.now(UTC)
    return now + timedelta(minutes=settings.otp_expiry_minutes), now + timedelta(seconds=settings.otp_resend_seconds)
