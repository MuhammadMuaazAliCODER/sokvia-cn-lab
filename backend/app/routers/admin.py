from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Query

from app.dependencies import Db, StaffUser
from app.routers.auth import public_user
from app.schemas import ActivityPoint, AdminOverviewOut, CursorPage
from app.tcp_server import tcp_server

router = APIRouter(prefix="/admin", tags=["administration"])


@router.get("/overview", response_model=AdminOverviewOut)
async def overview(_: StaffUser, db: Db) -> AdminOverviewOut:
    start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    activity = []
    for hour in range(23, -1, -1):
        point = datetime.now(UTC).replace(minute=0, second=0, microsecond=0) - timedelta(hours=hour)
        count = await db.messages.count_documents({"created_at": {"$gte": point, "$lt": point + timedelta(hours=1)}})
        activity.append(ActivityPoint(time=point.strftime("%H:%M"), messages=count, connections=tcp_server.active_connections))
    return AdminOverviewOut(total_members=await db.users.count_documents({}), online_members=len(tcp_server.online_user_ids), active_connections=tcp_server.active_connections, active_conversations=await db.conversations.count_documents({}), groups=await db.conversations.count_documents({"kind": "group"}), messages_today=await db.messages.count_documents({"created_at": {"$gte": start}}), media_uploads=await db.attachments.count_documents({}), active_calls=await db.calls.count_documents({"ended_at": None}), activity=activity)


@router.get("/users", response_model=CursorPage)
async def users(_: StaffUser, db: Db, limit: int = Query(default=50, ge=1, le=100)) -> CursorPage:
    rows = await db.users.find({}).sort("created_at", -1).limit(limit).to_list(limit)
    return CursorPage(items=[public_user(row, row["_id"] in tcp_server.online_user_ids) for row in rows])


@router.get("/monitoring")
async def monitoring(_: StaffUser, db: Db) -> dict:
    email_failures = await db.system_events.count_documents({"type": "email.delivery_failed"})
    return {"serverStatus": "healthy", "activeConnections": tcp_server.active_connections, "onlineUsers": len(tcp_server.online_user_ids), "messagesProcessed": tcp_server.messages_processed, "emailDeliveryFailures": email_failures, "startedAt": tcp_server.started_at.isoformat()}


@router.get("/{resource}")
async def unavailable_admin_resource(resource: str, _: StaffUser) -> dict: return {"items": [], "nextCursor": None, "status": "schema_pending", "resource": resource}
