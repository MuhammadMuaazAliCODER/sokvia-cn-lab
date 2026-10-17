from functools import lru_cache
from typing import Any

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Sokvia"
    environment: str = "development"
    api_prefix: str = "/api/v1"
    mongodb_uri: str = Field("", validation_alias="MONGODB_URI")
    mongodb_database: str = Field("sokvia", validation_alias="MONGODB_DATABASE")
    mongodb_timeout_ms: int = Field(10_000, validation_alias="MONGODB_TIMEOUT_MS")
    jwt_secret: str = Field("development-only-change-this-secret", validation_alias="JWT_SECRET")
    otp_hmac_secret: str = Field("development-only-change-this-otp-secret", validation_alias="OTP_HMAC_SECRET")
    access_token_minutes: int = 15
    refresh_token_days: int = 14
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:5173"], validation_alias="CORS_ORIGINS")
    secure_cookies: bool = False
    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_starttls: bool = True
    smtp_user: str = ""
    smtp_password: str = ""
    email_from: str = ""
    cloudinary_cloud_name: str = ""
    cloudinary_api_key: str = ""
    cloudinary_api_secret: str = ""
    max_upload_bytes: int = 25 * 1024 * 1024
    media_chunk_bytes: int = 256 * 1024
    media_transfer_timeout_seconds: int = 120
    cloudinary_upload_timeout_seconds: int = 60
    tcp_host: str = "127.0.0.1"
    tcp_port: int = 8766
    webrtc_ice_servers: list[dict[str, Any]] = Field(
        default_factory=lambda: [{"urls": ["stun:stun.l.google.com:19302"]}],
        validation_alias="WEBRTC_ICE_SERVERS",
    )
    call_ring_timeout_seconds: int = 30
    call_max_per_minute: int = 5
    max_group_members: int = Field(100, validation_alias="MAX_GROUP_MEMBERS")
    otp_expiry_minutes: int = 10
    otp_resend_seconds: int = 60
    otp_max_attempts: int = 5

    @field_validator("jwt_secret")
    @classmethod
    def validate_secret(cls, value: str) -> str:
        if len(value) < 32:
            raise ValueError("JWT_SECRET must contain at least 32 characters")
        return value

    @field_validator("call_ring_timeout_seconds")
    @classmethod
    def validate_call_timeout(cls, value: int) -> int:
        if not 10 <= value <= 120:
            raise ValueError("CALL_RING_TIMEOUT_SECONDS must be between 10 and 120")
        return value

    @field_validator("max_group_members")
    @classmethod
    def validate_group_size(cls, value: int) -> int:
        if not 3 <= value <= 500:
            raise ValueError("MAX_GROUP_MEMBERS must be between 3 and 500")
        return value

    @model_validator(mode="after")
    def validate_production(self) -> "Settings":
        if self.environment == "production":
            missing = []
            for name in ("mongodb_uri", "smtp_user", "smtp_password", "email_from"):
                if not getattr(self, name):
                    missing.append(name.upper())
            if missing:
                raise ValueError(f"Missing production settings: {', '.join(missing)}")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
