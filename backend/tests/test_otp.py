from datetime import UTC, datetime

from app.repositories import as_utc
from app.services.otp import generate_otp, otp_digest, otp_times, verify_otp_digest


def test_otp_is_six_digits_and_hashed():
    code = generate_otp()
    assert len(code) == 6 and code.isdigit()
    digest = otp_digest("user-1", "registration", code)
    assert code not in digest
    assert verify_otp_digest("user-1", "registration", code, digest)


def test_otp_purposes_are_not_interchangeable():
    code = "123456"
    digest = otp_digest("user-1", "registration", code)
    assert not verify_otp_digest("user-1", "password_reset", code, digest)


def test_otp_expiry_and_resend_times_are_future_values():
    expires_at, resend_at = otp_times()
    now = datetime.now(UTC)
    assert expires_at > resend_at > now


def test_mongodb_naive_datetime_is_normalized_to_utc():
    naive = datetime(2026, 1, 2, 3, 4, 5)
    normalized = as_utc(naive)
    assert normalized.tzinfo is UTC
    assert normalized == datetime(2026, 1, 2, 3, 4, 5, tzinfo=UTC)
