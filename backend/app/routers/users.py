from fastapi import APIRouter, Query

from app.dependencies import CurrentUser, Db
from app.schemas import CursorPage, DiscoveryUserOut, UpdateProfileIn, UserOut
from app.tcp_server import tcp_server

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/me", response_model=UserOut)
async def me(user: CurrentUser) -> UserOut:
    from app.routers.auth import public_user

    return public_user(user, user["_id"] in tcp_server.online_user_ids)


@router.patch("/me", response_model=UserOut)
async def update_me(body: UpdateProfileIn, user: CurrentUser, db: Db) -> UserOut:
    from app.routers.auth import public_user

    await db.users.update_one(
        {"_id": user["_id"]},
        {"$set": {"display_name": body.display_name}},
    )
    updated = {**user, "display_name": body.display_name}
    return public_user(updated, user["_id"] in tcp_server.online_user_ids)


@router.get("/search", response_model=CursorPage)
async def search_users(
    user: CurrentUser,
    db: Db,
    q: str = Query(min_length=2, max_length=60),
    cursor: str | None = None,
    limit: int = Query(default=20, ge=1, le=50),
) -> CursorPage:
    pattern = {"$regex": q.strip(), "$options": "i"}
    query: dict = {
        "_id": {"$ne": user["_id"]},
        "email_verified": True,
        "status": "active",
        "$or": [{"username": pattern}, {"display_name": pattern}],
    }
    if cursor:
        query["$and"] = [{"username": {"$gt": cursor}}]
    rows = await db.users.find(query).sort("username", 1).limit(limit + 1).to_list(limit + 1)
    has_more = len(rows) > limit
    rows = rows[:limit]
    items = [
        DiscoveryUserOut(
            id=row["_id"],
            username=row["username"],
            display_name=row["display_name"],
            avatar_url=row.get("avatar_url"),
            online=row["_id"] in tcp_server.online_user_ids,
            last_seen=row.get("last_seen"),
        )
        for row in rows
    ]
    return CursorPage(items=items, next_cursor=rows[-1]["username"] if has_more and rows else None)
