from typing import Annotated, Any

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.security import decode_access_token
from app.db import get_db

Db = Annotated[Any, Depends(get_db)]
bearer = HTTPBearer(auto_error=False)


async def current_user(db: Db, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> dict:
    if not credentials:
        raise HTTPException(status_code=401, detail="Authentication required")
    try:
        payload = decode_access_token(credentials.credentials)
        user = await db.users.find_one({"_id": payload["sub"]})
    except (jwt.InvalidTokenError, KeyError, ValueError):
        user = None
    if not user:
        raise HTTPException(status_code=401, detail="Invalid session")
    if user.get("status") == "suspended":
        raise HTTPException(status_code=403, detail="Account suspended")
    if not user.get("email_verified"):
        raise HTTPException(status_code=403, detail="Email verification required", headers={"X-Sokvia-Reason": "email_unverified"})
    return user


CurrentUser = Annotated[dict, Depends(current_user)]


async def require_staff(user: CurrentUser) -> dict:
    if user.get("role") not in {"admin", "moderator"}:
        raise HTTPException(status_code=403, detail="Staff role required")
    return user


StaffUser = Annotated[dict, Depends(require_staff)]


async def require_admin(user: CurrentUser) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Administrator role required")
    return user


AdminUser = Annotated[dict, Depends(require_admin)]
