from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models import AccountStatus, ConversationKind, UserRole


def to_camel(value: str) -> str:
    first, *rest = value.split("_")
    return first + "".join(part.capitalize() for part in rest)


class ApiModel(BaseModel):
    model_config = ConfigDict(from_attributes=True, alias_generator=to_camel, populate_by_name=True)


class UserOut(ApiModel):
    id: str
    username: str
    display_name: str
    email: EmailStr
    role: UserRole
    status: AccountStatus
    avatar_url: str | None = None
    last_seen: datetime | None = None
    online: bool = False
    email_verified: bool = False


class UpdateProfileIn(ApiModel):
    display_name: str = Field(min_length=2, max_length=60)

    @field_validator("display_name")
    @classmethod
    def clean_display_name(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if len(cleaned) < 2:
            raise ValueError("Display name must contain at least two characters")
        return cleaned


class DiscoveryUserOut(ApiModel):
    id: str
    username: str
    display_name: str
    avatar_url: str | None = None
    online: bool = False
    last_seen: datetime | None = None


class SessionOut(ApiModel):
    access_token: str
    user: UserOut


class LoginIn(ApiModel):
    identifier: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)


class RegisterIn(ApiModel):
    display_name: str = Field(min_length=2, max_length=60)
    username: str = Field(pattern=r"^[a-zA-Z0-9_]{3,30}$")
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def strong_password(cls, value: str) -> str:
        if not any(char.isupper() for char in value) or not any(char.isdigit() for char in value):
            raise ValueError("Password must include an uppercase letter and a number")
        return value


class RegistrationPendingOut(ApiModel):
    verification_id: str
    email_hint: str
    expires_at: datetime
    resend_at: datetime


class VerifyOtpIn(ApiModel):
    verification_id: str
    code: str = Field(pattern=r"^\d{6}$")


class ResendOtpIn(ApiModel):
    verification_id: str


class ForgotPasswordIn(ApiModel):
    email: EmailStr


class ResetPasswordVerifyOut(ApiModel):
    reset_token: str
    expires_at: datetime


class ResetPasswordIn(ApiModel):
    reset_token: str
    password: str = Field(min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def strong_password(cls, value: str) -> str:
        if not any(char.isupper() for char in value) or not any(char.isdigit() for char in value):
            raise ValueError("Password must include an uppercase letter and a number")
        return value


class ConversationOut(ApiModel):
    id: str
    kind: ConversationKind
    title: str
    avatar_url: str | None = None
    last_message: str | None = None
    last_message_at: datetime | None = None
    unread_count: int = 0
    online: bool = False
    participant_id: str | None = None


class ConversationReadOut(ApiModel):
    conversation_id: str
    read_count: int
    read_at: datetime


class NotificationOut(ApiModel):
    id: str
    notification_type: str
    actor_id: str | None = None
    actor_name: str | None = None
    actor_avatar_url: str | None = None
    reference_type: str
    reference_id: str
    title: str
    preview: str | None = None
    created_at: datetime
    read_at: datetime | None = None


class NotificationPreferences(ApiModel):
    in_app_toasts: bool = True
    private_messages: bool = True
    group_messages: bool = True
    call_alerts: bool = True
    group_activity: bool = True
    sounds: bool = False
    show_previews: bool = True
    quiet_hours_enabled: bool = False
    quiet_hours_start: str = Field(default="22:00", pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    quiet_hours_end: str = Field(default="07:00", pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")


class AttachmentOut(ApiModel):
    id: str
    original_name: str
    content_type: str
    bytes: int
    resource_type: str
    width: int | None = None
    height: int | None = None
    duration: float | None = None
    status: str = "ready"


class MessageOut(ApiModel):
    id: str
    conversation_id: str
    sender_id: str
    client_id: str
    body: str
    created_at: datetime
    edited_at: datetime | None = None
    reply_to_id: str | None = None
    status: str = "sent"
    attachments: list[AttachmentOut] = Field(default_factory=list)
    sender_name: str | None = None
    sender_avatar_url: str | None = None


class SendMessageIn(ApiModel):
    body: str = Field(min_length=1, max_length=10_000)
    client_id: str = Field(min_length=1, max_length=64)
    reply_to_id: str | None = None


class CreateConversationIn(ApiModel):
    member_id: str


class GroupPermissions(ApiModel):
    add_members: str = Field(default="admins", pattern=r"^(admins|everyone)$")
    edit_info: str = Field(default="admins", pattern=r"^(admins|everyone)$")
    send_messages: str = Field(default="everyone", pattern=r"^(admins|everyone)$")


class CreateGroupIn(ApiModel):
    name: str = Field(min_length=2, max_length=80)
    description: str = Field(default="", max_length=500)
    member_ids: list[str] = Field(min_length=2)
    client_id: str = Field(min_length=8, max_length=64)


class UpdateGroupIn(ApiModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    description: str | None = Field(default=None, max_length=500)
    avatar_attachment_id: str | None = None
    remove_avatar: bool = False


class AddGroupMembersIn(ApiModel):
    member_ids: list[str] = Field(min_length=1)


class ChangeGroupRoleIn(ApiModel):
    role: str = Field(pattern=r"^(admin|member)$")


class TransferGroupOwnerIn(ApiModel):
    user_id: str


class GroupMemberOut(ApiModel):
    user_id: str
    username: str
    display_name: str
    avatar_url: str | None = None
    role: str
    online: bool = False
    joined_at: datetime


class GroupOut(ApiModel):
    id: str
    name: str
    description: str = ""
    avatar_url: str | None = None
    owner_id: str
    created_at: datetime
    updated_at: datetime
    member_count: int
    current_user_role: str
    permissions: GroupPermissions
    members: list[GroupMemberOut] = Field(default_factory=list)


class CursorPage(ApiModel):
    items: list
    next_cursor: str | None = None


class WsTicketOut(ApiModel):
    ticket: str
    expires_in: int = 30


class ActivityPoint(ApiModel):
    time: str
    messages: int
    connections: int


class AdminOverviewOut(ApiModel):
    total_members: int
    online_members: int
    active_connections: int
    active_conversations: int
    groups: int
    messages_today: int
    media_uploads: int
    active_calls: int
    activity: list[ActivityPoint]


class AdminUserMutationIn(ApiModel):
    status: str | None = Field(default=None, pattern=r"^(active|suspended)$")
    role: str | None = Field(default=None, pattern=r"^(user|moderator|admin)$")
    reason: str = Field(default="", max_length=300)


class AdminGroupMutationIn(ApiModel):
    status: str = Field(pattern=r"^(active|disabled)$")
    reason: str = Field(min_length=3, max_length=300)


class CreateReportIn(ApiModel):
    target_type: str = Field(pattern=r"^(user|group|message)$")
    target_id: str = Field(min_length=1, max_length=100)
    category: str = Field(pattern=r"^(spam|harassment|other)$")
    detail: str = Field(min_length=10, max_length=2000)


class ReviewReportIn(ApiModel):
    status: str = Field(pattern=r"^(under_review|resolved|dismissed)$")
    note: str = Field(default="", max_length=2000)


class CreateFeedbackIn(ApiModel):
    kind: str = Field(pattern=r"^(review|issue|suggestion|other)$")
    title: str = Field(min_length=3, max_length=120)
    detail: str = Field(min_length=10, max_length=3000)
    rating: int | None = Field(default=None, ge=1, le=5)
    allow_public: bool = False
    page_url: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validate_rating(self) -> "CreateFeedbackIn":
        if self.kind == "review" and self.rating is None:
            raise ValueError("A star rating is required for reviews")
        if self.kind != "review" and self.rating is not None:
            raise ValueError("Ratings are only valid for reviews")
        return self


class ReviewFeedbackIn(ApiModel):
    status: str = Field(pattern=r"^(new|reviewing|planned|resolved|closed)$")
    admin_response: str = Field(default="", max_length=2000)
    featured: bool | None = None


class AdminSettingsIn(ApiModel):
    registration_enabled: bool
    group_creation_enabled: bool
    max_group_members: int = Field(ge=3, le=500)
    max_upload_bytes: int = Field(ge=1_048_576, le=104_857_600)
