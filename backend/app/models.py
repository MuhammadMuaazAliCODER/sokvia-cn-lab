from enum import StrEnum


class UserRole(StrEnum):
    user = "user"
    moderator = "moderator"
    admin = "admin"


class AccountStatus(StrEnum):
    active = "active"
    suspended = "suspended"


class ConversationKind(StrEnum):
    direct = "direct"
    group = "group"


class OtpPurpose(StrEnum):
    registration = "registration"
    password_reset = "password_reset"
