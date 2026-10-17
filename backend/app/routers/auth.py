from datetime import timedelta
from secrets import token_urlsafe

import jwt
from fastapi import APIRouter, HTTPException, Request, Response, status
from pymongo.errors import DuplicateKeyError

from app.core.config import settings
from app.core.security import (
    create_access_token,
    create_reset_token,
    decode_reset_token,
    digest_token,
    hash_password,
    new_opaque_token,
    verify_password,
)
from app.dependencies import CurrentUser, Db
from app.repositories import OtpRepository, SessionsRepository, UsersRepository, as_utc, utcnow
from app.schemas import (
    ForgotPasswordIn,
    LoginIn,
    RegisterIn,
    RegistrationPendingOut,
    ResendOtpIn,
    ResetPasswordIn,
    ResetPasswordVerifyOut,
    SessionOut,
    UserOut,
    VerifyOtpIn,
    WsTicketOut,
)
from app.services.email import EmailDeliveryError, email_service
from app.services.operational_settings import get_operational_settings
from app.services.otp import generate_otp, otp_digest, otp_times, verify_otp_digest

router = APIRouter(prefix="/auth", tags=["authentication"])
COOKIE_NAME = "sokvia_refresh"


def public_user(user: dict, online: bool = False) -> UserOut:
    return UserOut(
        id=user["_id"], username=user["username"], display_name=user["display_name"],
        email=user["email"], role=user["role"], status=user["status"], avatar_url=user.get("avatar_url"),
        last_seen=user.get("last_seen"), online=online, email_verified=user.get("email_verified", False),
    )


def email_hint(email: str) -> str:
    local, domain = email.split("@", 1)
    return f"{local[:1]}{'*' * max(2, len(local) - 1)}@{domain}"


async def issue_session(db: Db, response: Response, user: dict) -> SessionOut:
    if not user.get("email_verified") or user.get("status") != "active":
        raise HTTPException(status_code=403, detail="Account is not eligible for a session")
    raw, token_hash = new_opaque_token()
    expires = utcnow() + timedelta(days=settings.refresh_token_days)
    await SessionsRepository(db).create({"user_id": user["_id"], "token_hash": token_hash, "expires_at": expires, "revoked": False})
    response.set_cookie(COOKIE_NAME, raw, httponly=True, secure=settings.secure_cookies, samesite="lax", max_age=settings.refresh_token_days * 86_400, path=f"{settings.api_prefix}/auth")
    return SessionOut(access_token=create_access_token(user["_id"], user["role"]), user=public_user(user))


async def create_and_send_otp(db: Db, user: dict, purpose: str) -> dict:
    expires_at, resend_at = otp_times()
    code = generate_otp()
    otp = await OtpRepository(db).replace({
        "user_id": user["_id"], "email_normalized": user["email_normalized"], "purpose": purpose,
        "code_hash": otp_digest(user["_id"], purpose, code), "expires_at": expires_at, "resend_at": resend_at,
    })
    kind = "verification" if purpose == "registration" else "password_reset"
    try:
        await email_service.send(user["email"], kind, user["display_name"], code)
    except EmailDeliveryError:
        await db.email_otps.update_one({"_id": otp["_id"]}, {"$set": {"active": False, "delivery_failed_at": utcnow()}})
        await db.system_events.insert_one({"_id": token_urlsafe(18), "type": "email.delivery_failed", "user_id": user["_id"], "purpose": purpose, "created_at": utcnow()})
        raise
    return otp


@router.post("/register", response_model=RegistrationPendingOut, status_code=status.HTTP_202_ACCEPTED)
async def register(body: RegisterIn, db: Db) -> RegistrationPendingOut:
    if not (await get_operational_settings(db))["registration_enabled"]:
        raise HTTPException(status_code=403, detail="New registrations are temporarily disabled")
    users = UsersRepository(db)
    try:
        user = await users.create({
            "username": body.username.lower(), "email": body.email, "email_normalized": body.email.lower(),
            "display_name": body.display_name.strip(), "password_hash": hash_password(body.password),
            "role": "user", "status": "active", "email_verified": False, "avatar_url": None,
        })
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="Username or email is already registered") from exc
    try:
        otp = await create_and_send_otp(db, user, "registration")
    except EmailDeliveryError as exc:
        await db.email_otps.delete_many({"user_id": user["_id"]})
        await db.users.delete_one({"_id": user["_id"], "email_verified": False})
        raise HTTPException(status_code=503, detail="Verification email could not be delivered. Please try again later.") from exc
    return RegistrationPendingOut(verification_id=otp["_id"], email_hint=email_hint(user["email"]), expires_at=otp["expires_at"], resend_at=otp["resend_at"])


@router.post("/verify-email", response_model=SessionOut)
async def verify_email(body: VerifyOtpIn, response: Response, db: Db) -> SessionOut:
    otps = OtpRepository(db)
    otp = await db.email_otps.find_one({"_id": body.verification_id, "purpose": "registration", "active": True})
    if not otp or as_utc(otp["expires_at"]) <= utcnow():
        raise HTTPException(status_code=400, detail="Verification code is invalid or expired")
    if otp["attempts"] >= settings.otp_max_attempts:
        raise HTTPException(status_code=429, detail="Too many incorrect attempts")
    if not verify_otp_digest(otp["user_id"], "registration", body.code, otp["code_hash"]):
        attempts = await otps.record_failure(otp["_id"], settings.otp_max_attempts)
        raise HTTPException(status_code=400, detail=f"Invalid code. {max(0, settings.otp_max_attempts - attempts)} attempts remaining")
    if not await otps.consume(otp["_id"]):
        raise HTTPException(status_code=409, detail="Verification code was already used")
    user = await UsersRepository(db).mark_verified(otp["user_id"])
    if not user:
        raise HTTPException(status_code=409, detail="Account is already verified or unavailable")
    session = await issue_session(db, response, user)
    try: await email_service.send(user["email"], "welcome", user["display_name"])
    except EmailDeliveryError: pass
    return session


@router.post("/verify-email/resend", response_model=RegistrationPendingOut)
async def resend_verification(body: ResendOtpIn, db: Db) -> RegistrationPendingOut:
    existing = await db.email_otps.find_one({"_id": body.verification_id, "purpose": "registration"})
    if not existing: raise HTTPException(status_code=400, detail="Verification request is unavailable")
    user = await UsersRepository(db).by_id(existing["user_id"])
    if not user or user.get("email_verified"): raise HTTPException(status_code=409, detail="Account is already verified or unavailable")
    active = await OtpRepository(db).active(user["_id"], "registration")
    if active and as_utc(active["resend_at"]) > utcnow():
        retry_after = as_utc(active["resend_at"]) - utcnow()
        raise HTTPException(
            status_code=429,
            detail="Please wait before requesting another code",
            headers={"Retry-After": str(max(1, int(retry_after.total_seconds())))},
        )
    try: otp = await create_and_send_otp(db, user, "registration")
    except EmailDeliveryError as exc: raise HTTPException(status_code=503, detail="Verification email could not be delivered") from exc
    return RegistrationPendingOut(verification_id=otp["_id"], email_hint=email_hint(user["email"]), expires_at=otp["expires_at"], resend_at=otp["resend_at"])


@router.post("/login", response_model=SessionOut)
async def login(body: LoginIn, response: Response, db: Db) -> SessionOut:
    user = await UsersRepository(db).by_identifier(body.identifier)
    if not user or not verify_password(body.password, user["password_hash"]): raise HTTPException(status_code=401, detail="Incorrect username, email, or password")
    if user["status"] == "suspended": raise HTTPException(status_code=403, detail="Account suspended")
    if not user.get("email_verified"): raise HTTPException(status_code=403, detail="Email verification required", headers={"X-Sokvia-Reason": "email_unverified"})
    return await issue_session(db, response, user)


async def refresh_from_request(request: Request, response: Response, db: Db) -> SessionOut:
    raw = request.cookies.get(COOKIE_NAME)
    if not raw: raise HTTPException(status_code=401, detail="Refresh session missing")
    sessions = SessionsRepository(db)
    session = await sessions.active_by_hash(digest_token(raw))
    if not session: raise HTTPException(status_code=401, detail="Refresh session expired")
    await sessions.revoke(session["_id"])
    user = await UsersRepository(db).by_id(session["user_id"])
    if not user: raise HTTPException(status_code=401, detail="Account unavailable")
    return await issue_session(db, response, user)


@router.post("/refresh", response_model=SessionOut)
async def refresh(request: Request, response: Response, db: Db) -> SessionOut: return await refresh_from_request(request, response, db)

@router.get("/session", response_model=SessionOut)
async def restore_session(request: Request, response: Response, db: Db) -> SessionOut: return await refresh_from_request(request, response, db)

@router.post("/logout", status_code=204)
async def logout(request: Request, response: Response, db: Db) -> None:
    raw = request.cookies.get(COOKIE_NAME)
    if raw:
        session = await SessionsRepository(db).active_by_hash(digest_token(raw))
        if session: await SessionsRepository(db).revoke(session["_id"])
    response.delete_cookie(COOKIE_NAME, path=f"{settings.api_prefix}/auth")


@router.post("/forgot-password", response_model=RegistrationPendingOut)
async def forgot_password(body: ForgotPasswordIn, db: Db) -> RegistrationPendingOut:
    generic_id = token_urlsafe(24); expires_at, resend_at = otp_times()
    user = await UsersRepository(db).by_identifier(body.email)
    if user and user.get("email_verified") and user.get("status") == "active":
        active = await OtpRepository(db).active(user["_id"], "password_reset")
        if not active or as_utc(active["resend_at"]) <= utcnow():
            try:
                otp = await create_and_send_otp(db, user, "password_reset")
                generic_id, expires_at, resend_at = otp["_id"], otp["expires_at"], otp["resend_at"]
            except EmailDeliveryError: pass
    return RegistrationPendingOut(verification_id=generic_id, email_hint="your email address", expires_at=expires_at, resend_at=resend_at)


@router.post("/password-reset/verify", response_model=ResetPasswordVerifyOut)
async def verify_password_reset(body: VerifyOtpIn, db: Db) -> ResetPasswordVerifyOut:
    otp = await db.email_otps.find_one({"_id": body.verification_id, "purpose": "password_reset", "active": True})
    if not otp or as_utc(otp["expires_at"]) <= utcnow():
        raise HTTPException(status_code=400, detail="Reset code is invalid or expired")
    if not verify_otp_digest(otp["user_id"], "password_reset", body.code, otp["code_hash"]):
        attempts = await OtpRepository(db).record_failure(otp["_id"], settings.otp_max_attempts)
        raise HTTPException(status_code=400, detail=f"Invalid code. {max(0, settings.otp_max_attempts - attempts)} attempts remaining")
    if not await OtpRepository(db).consume(otp["_id"]): raise HTTPException(status_code=409, detail="Reset code was already used")
    return ResetPasswordVerifyOut(reset_token=create_reset_token(otp["user_id"], otp["_id"]), expires_at=utcnow() + timedelta(minutes=10))


@router.post("/password-reset", status_code=204)
async def reset_password(body: ResetPasswordIn, db: Db) -> None:
    try: payload = decode_reset_token(body.reset_token)
    except jwt.InvalidTokenError as exc: raise HTTPException(status_code=400, detail="Password reset authorization is invalid or expired") from exc
    otp = await db.email_otps.find_one({"_id": payload["jti"], "user_id": payload["sub"], "purpose": "password_reset", "consumed_at": {"$exists": True}, "reset_completed_at": {"$exists": False}})
    if not otp: raise HTTPException(status_code=409, detail="Password reset authorization was already used")
    result = await db.email_otps.update_one({"_id": otp["_id"], "reset_completed_at": {"$exists": False}}, {"$set": {"reset_completed_at": utcnow()}})
    if result.modified_count != 1: raise HTTPException(status_code=409, detail="Password reset authorization was already used")
    await db.users.update_one({"_id": payload["sub"]}, {"$set": {"password_hash": hash_password(body.password), "password_changed_at": utcnow()}})
    await SessionsRepository(db).revoke_user(payload["sub"])
    user = await UsersRepository(db).by_id(payload["sub"])
    if user:
        try: await email_service.send(user["email"], "password_changed", user["display_name"])
        except EmailDeliveryError: pass


@router.post("/ws-ticket", response_model=WsTicketOut)
async def websocket_ticket(user: CurrentUser, db: Db) -> WsTicketOut:
    from app.realtime import hub
    return WsTicketOut(ticket=await hub.issue_ticket(db, user["_id"], user["role"]))
