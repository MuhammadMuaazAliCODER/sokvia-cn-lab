import re
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query
from pymongo.errors import DuplicateKeyError

from app.dependencies import AdminUser, Db, StaffUser
from app.repositories import SessionsRepository
from app.schemas import AdminGroupMutationIn, AdminSettingsIn, AdminUserMutationIn, ReviewReportIn
from app.services.operational_settings import get_operational_settings
from app.tcp_server import tcp_server

router = APIRouter(prefix="/admin", tags=["administration"])


def now() -> datetime:
    return datetime.now(UTC)


def safe_pattern(value: str) -> dict:
    return {"$regex": re.escape(value.strip()), "$options": "i"}


def public_member(row: dict) -> dict:
    return {
        "id": row["_id"], "username": row["username"], "displayName": row["display_name"],
        "email": row["email"], "role": row.get("role", "user"), "status": row.get("status", "active"),
        "emailVerified": row.get("email_verified", False), "avatarUrl": row.get("avatar_url"),
        "createdAt": row.get("created_at"), "lastSeen": row.get("last_seen"),
        "online": row["_id"] in tcp_server.online_user_ids,
    }


async def audit(db: Db, actor: dict, action: str, target_type: str, target_id: str,
                outcome: str = "success", metadata: dict | None = None) -> None:
    await db.admin_audit_logs.insert_one({
        "_id": token_urlsafe(18), "actor_id": actor["_id"], "actor_username": actor["username"],
        "action": action, "target_type": target_type, "target_id": target_id,
        "outcome": outcome, "metadata": metadata or {}, "created_at": now(),
    })


@router.get("/overview")
async def overview(_: StaffUser, db: Db, range: str = Query(default="24h", pattern=r"^(24h|7d|30d)$")) -> dict:
    duration, bucket_format = {
        "24h": (timedelta(hours=24), "%H:00"), "7d": (timedelta(days=7), "%Y-%m-%d"),
        "30d": (timedelta(days=30), "%Y-%m-%d"),
    }[range]
    since = now() - duration
    message_cursor = await db.messages.aggregate([
        {"$match": {"created_at": {"$gte": since}}},
        {"$group": {"_id": {"$dateToString": {"format": bucket_format, "date": "$created_at"}}, "messages": {"$sum": 1}}},
        {"$sort": {"_id": 1}},
    ])
    message_points = await message_cursor.to_list(None)
    registration_cursor = await db.users.aggregate([
        {"$match": {"created_at": {"$gte": since}}},
        {"$group": {"_id": {"$dateToString": {"format": bucket_format, "date": "$created_at"}}, "users": {"$sum": 1}}},
        {"$sort": {"_id": 1}},
    ])
    registrations = await registration_cursor.to_list(None)
    report_cursor = await db.reports.aggregate([{"$group": {"_id": "$status", "count": {"$sum": 1}}}])
    report_counts = await report_cursor.to_list(None)
    return {
        "totalMembers": await db.users.count_documents({}), "activeMembers": await db.users.count_documents({"status": "active"}),
        "suspendedMembers": await db.users.count_documents({"status": "suspended"}), "verifiedMembers": await db.users.count_documents({"email_verified": True}),
        "onlineMembers": len(tcp_server.online_user_ids), "activeConnections": tcp_server.active_connections,
        "activeConversations": await db.conversations.count_documents({"kind": "direct", "deleted_at": None}),
        "groups": await db.conversations.count_documents({"kind": "group", "deleted_at": None}),
        "totalMessages": await db.messages.count_documents({}),
        "messagesToday": await db.messages.count_documents({"created_at": {"$gte": now().replace(hour=0, minute=0, second=0, microsecond=0)}}),
        "mediaUploads": await db.attachments.count_documents({"status": "ready"}), "activeCalls": tcp_server.active_calls,
        "reports": {row["_id"]: row["count"] for row in report_counts},
        "activity": [{"time": row["_id"], "messages": row["messages"]} for row in message_points],
        "registrations": [{"time": row["_id"], "users": row["users"]} for row in registrations],
        "range": range, "instanceScope": "local-network-metrics",
    }


@router.get("/users")
async def users(_: StaffUser, db: Db, page: int = Query(1, ge=1), limit: int = Query(25, ge=1, le=100),
                q: str = Query("", max_length=100), role: str | None = Query(None, pattern=r"^(user|moderator|admin)$"),
                status: str | None = Query(None, pattern=r"^(active|suspended)$")) -> dict:
    query: dict = {}
    if q.strip():
        pattern = safe_pattern(q)
        query["$or"] = [{"username": pattern}, {"email": pattern}, {"display_name": pattern}]
    if role: query["role"] = role
    if status: query["status"] = status
    total = await db.users.count_documents(query)
    rows = await db.users.find(query).sort("created_at", -1).skip((page - 1) * limit).limit(limit).to_list(limit)
    return {"items": [public_member(row) for row in rows], "page": page, "limit": limit, "total": total}


@router.get("/users/{user_id}")
async def user_detail(user_id: str, _: StaffUser, db: Db) -> dict:
    row = await db.users.find_one({"_id": user_id})
    if not row: raise HTTPException(status_code=404, detail="Member not found")
    result = public_member(row)
    result["activeSessions"] = await db.sessions.count_documents({"user_id": user_id, "revoked": False, "expires_at": {"$gt": now()}})
    return result


@router.patch("/users/{user_id}")
async def mutate_user(user_id: str, body: AdminUserMutationIn, actor: AdminUser, db: Db) -> dict:
    target = await db.users.find_one({"_id": user_id})
    if not target: raise HTTPException(status_code=404, detail="Member not found")
    updates: dict = {}
    action = "user.updated"
    if body.status and body.status != target.get("status"):
        if user_id == actor["_id"] and body.status == "suspended": raise HTTPException(status_code=409, detail="You cannot suspend your own account")
        updates["status"] = body.status
        action = f"user.{body.status}"
    if body.role and body.role != target.get("role"):
        if user_id == actor["_id"]: raise HTTPException(status_code=409, detail="You cannot change your own administrator role")
        updates["role"] = body.role
        action = "user.role_changed"
    removing_admin = target.get("role") == "admin" and (updates.get("role") not in {None, "admin"} or updates.get("status") == "suspended")
    if removing_admin and await db.users.count_documents({"role": "admin", "status": "active"}) <= 1:
        raise HTTPException(status_code=409, detail="The last active administrator cannot be removed")
    if not updates: return public_member(target)
    updates["updated_at"] = now()
    await db.users.update_one({"_id": user_id}, {"$set": updates})
    await SessionsRepository(db).revoke_user(user_id)
    tcp_server.disconnect_user(user_id)
    await audit(db, actor, action, "user", user_id, metadata={"changes": updates, "reason": body.reason})
    return public_member({**target, **updates})


@router.post("/users/{user_id}/revoke-sessions")
async def revoke_sessions(user_id: str, actor: AdminUser, db: Db) -> dict:
    if not await db.users.find_one({"_id": user_id}): raise HTTPException(status_code=404, detail="Member not found")
    count = await SessionsRepository(db).revoke_user(user_id)
    sockets = tcp_server.disconnect_user(user_id)
    await audit(db, actor, "user.sessions_revoked", "user", user_id, metadata={"sessions": count, "connections": sockets})
    return {"revokedSessions": count, "closedConnections": sockets}


@router.get("/groups")
async def groups(_: StaffUser, db: Db, page: int = Query(1, ge=1), limit: int = Query(25, ge=1, le=100),
                 q: str = Query("", max_length=100), status: str | None = Query(None, pattern=r"^(active|disabled)$")) -> dict:
    query: dict = {"kind": "group"}
    if q.strip(): query["name"] = safe_pattern(q)
    if status == "active": query["deleted_at"] = None
    elif status == "disabled": query["deleted_at"] = {"$ne": None}
    total = await db.conversations.count_documents(query)
    rows = await db.conversations.find(query).sort("created_at", -1).skip((page - 1) * limit).limit(limit).to_list(limit)
    owners = {row.get("owner_id") for row in rows if row.get("owner_id")}
    owner_rows = await db.users.find({"_id": {"$in": list(owners)}}).to_list(len(owners)) if owners else []
    names = {row["_id"]: row.get("display_name", row.get("username")) for row in owner_rows}
    return {"items": [{"id": row["_id"], "name": row.get("name", row.get("title", "Untitled group")), "avatarUrl": row.get("avatar_url"),
        "ownerId": row.get("owner_id"), "ownerName": names.get(row.get("owner_id"), "Unavailable"),
        "memberCount": row.get("member_count", 0), "createdAt": row.get("created_at"),
        "status": "disabled" if row.get("deleted_at") else "active", "description": row.get("description", "")}
        for row in rows], "page": page, "limit": limit, "total": total}


@router.patch("/groups/{group_id}")
async def moderate_group(group_id: str, body: AdminGroupMutationIn, actor: AdminUser, db: Db) -> dict:
    group = await db.conversations.find_one({"_id": group_id, "kind": "group"})
    if not group: raise HTTPException(status_code=404, detail="Group not found")
    await db.conversations.update_one({"_id": group_id}, {"$set": {"deleted_at": now() if body.status == "disabled" else None, "moderated_at": now()}})
    await audit(db, actor, f"group.{body.status}", "group", group_id, metadata={"reason": body.reason})
    return {"id": group_id, "status": body.status}


@router.get("/groups/{group_id}")
async def group_detail(group_id: str, _: StaffUser, db: Db) -> dict:
    group = await db.conversations.find_one({"_id": group_id, "kind": "group"})
    if not group: raise HTTPException(status_code=404, detail="Group not found")
    memberships = await db.conversation_members.find({"conversation_id": group_id, "active": {"$ne": False}}).sort("joined_at", 1).to_list(500)
    ids = [item["user_id"] for item in memberships]
    rows = await db.users.find({"_id": {"$in": ids}}, {"username": 1, "display_name": 1, "avatar_url": 1}).to_list(len(ids)) if ids else []
    users_by_id = {row["_id"]: row for row in rows}
    return {"id": group_id, "name": group.get("name", group.get("title", "Untitled group")), "description": group.get("description", ""),
        "ownerId": group.get("owner_id"), "memberCount": len(memberships), "status": "disabled" if group.get("deleted_at") else "active",
        "createdAt": group.get("created_at"), "members": [{"userId": item["user_id"], "username": users_by_id.get(item["user_id"], {}).get("username", "unavailable"),
            "displayName": users_by_id.get(item["user_id"], {}).get("display_name", "Unavailable member"),
            "avatarUrl": users_by_id.get(item["user_id"], {}).get("avatar_url"), "role": "owner" if item["user_id"] == group.get("owner_id") else item.get("role", "member"),
            "joinedAt": item.get("joined_at")} for item in memberships]}


@router.get("/monitoring")
async def monitoring(_: StaffUser, db: Db) -> dict:
    return {"scope": "instance-local", "serverStatus": "healthy" if tcp_server.listener else "unavailable",
        "activeConnections": tcp_server.active_connections, "onlineUsers": len(tcp_server.online_user_ids),
        "activeCalls": tcp_server.active_calls, "activeTransfers": len(tcp_server.transfers),
        "messagesProcessed": tcp_server.messages_processed, "connectionAttempts": tcp_server.connection_attempts,
        "connectionsAccepted": tcp_server.connections_accepted, "connectionFailures": tcp_server.connection_failures,
        "disconnections": tcp_server.disconnections, "errors": tcp_server.errors_processed,
        "heartbeatsReceived": tcp_server.heartbeats_received, "reconnections": tcp_server.reconnections,
        "averageConnectionSeconds": round(tcp_server.completed_connection_seconds / tcp_server.completed_connections, 2) if tcp_server.completed_connections else 0,
        "threadCount": len(tcp_server.client_threads), "startedAt": tcp_server.started_at,
        "emailDeliveryFailures": await db.system_events.count_documents({"type": "email.delivery_failed"})}


@router.get("/reports")
async def reports(_: StaffUser, db: Db, page: int = Query(1, ge=1), limit: int = Query(25, ge=1, le=100),
                  status: str | None = Query(None, pattern=r"^(pending|under_review|resolved|dismissed)$"),
                  type: str | None = Query(None, pattern=r"^(user|group|message)$")) -> dict:
    query: dict = {}
    if status: query["status"] = status
    if type: query["target_type"] = type
    total = await db.reports.count_documents(query)
    rows = await db.reports.find(query).sort("created_at", -1).skip((page - 1) * limit).limit(limit).to_list(limit)
    return {"items": [{"id": row["_id"], "reporterId": row["reporter_id"], "targetType": row["target_type"],
        "targetId": row["target_id"], "category": row["category"], "detail": row["detail"], "status": row["status"],
        "assignedTo": row.get("assigned_to"), "adminNote": row.get("admin_note", ""), "createdAt": row["created_at"],
        "updatedAt": row.get("updated_at")} for row in rows], "page": page, "limit": limit, "total": total}


@router.patch("/reports/{report_id}")
async def review_report(report_id: str, body: ReviewReportIn, actor: StaffUser, db: Db) -> dict:
    report = await db.reports.find_one({"_id": report_id})
    if not report: raise HTTPException(status_code=404, detail="Report not found")
    update = {"status": body.status, "admin_note": body.note, "assigned_to": actor["_id"], "updated_at": now()}
    await db.reports.update_one({"_id": report_id}, {"$set": update})
    await audit(db, actor, f"report.{body.status}", "report", report_id, metadata={"target_type": report["target_type"]})
    notification_id = str(uuid4())
    created_at = now()
    notification = {
        "_id": notification_id, "recipient_id": report["reporter_id"],
        "actor_id": actor["_id"], "actor_name": actor.get("display_name"),
        "actor_avatar_url": actor.get("avatar_url"), "notification_type": "moderation_update",
        "reference_type": "report", "reference_id": report_id,
        "title": f"Your report was {body.status.replace('_', ' ')}", "preview": None,
        "created_at": created_at, "read_at": None, "dismissed_at": None,
        "dedup_key": f"report-status:{report_id}:{body.status}",
    }
    try:
        await db.notifications.insert_one(notification)
        tcp_server.publish_notification(report["reporter_id"], "notification.created", {
            "id": notification_id, "notificationType": "moderation_update",
            "actorId": actor["_id"], "actorName": actor.get("display_name"),
            "actorAvatarUrl": actor.get("avatar_url"), "referenceType": "report",
            "referenceId": report_id, "title": notification["title"], "preview": None,
            "createdAt": created_at.isoformat(), "readAt": None,
        })
    except DuplicateKeyError:
        pass
    return {"id": report_id, "status": body.status, "adminNote": body.note, "assignedTo": actor["_id"]}


@router.get("/audit-logs")
async def audit_logs(_: AdminUser, db: Db, page: int = Query(1, ge=1), limit: int = Query(25, ge=1, le=100),
                     actor: str = "", action: str = "", outcome: str = "",
                     date_from: datetime | None = None, date_to: datetime | None = None) -> dict:
    query: dict = {}
    if actor: query["actor_username"] = safe_pattern(actor)
    if action: query["action"] = safe_pattern(action)
    if outcome: query["outcome"] = outcome
    if date_from or date_to:
        query["created_at"] = {}
        if date_from: query["created_at"]["$gte"] = date_from
        if date_to: query["created_at"]["$lte"] = date_to
    total = await db.admin_audit_logs.count_documents(query)
    rows = await db.admin_audit_logs.find(query).sort("created_at", -1).skip((page - 1) * limit).limit(limit).to_list(limit)
    return {"items": [{"id": row["_id"], "actorId": row["actor_id"], "actorUsername": row.get("actor_username"),
        "action": row["action"], "targetType": row["target_type"], "targetId": row["target_id"], "outcome": row["outcome"],
        "metadata": row.get("metadata", {}), "createdAt": row["created_at"]} for row in rows], "page": page, "limit": limit, "total": total}


@router.get("/settings")
async def read_settings(_: AdminUser, db: Db) -> dict:
    values = await get_operational_settings(db)
    return {"registrationEnabled": values["registration_enabled"], "groupCreationEnabled": values["group_creation_enabled"],
            "maxGroupMembers": values["max_group_members"], "maxUploadBytes": values["max_upload_bytes"]}


@router.put("/settings")
async def update_settings(body: AdminSettingsIn, actor: AdminUser, db: Db) -> dict:
    values = body.model_dump()
    await db.system_settings.update_one({"_id": "operations"}, {"$set": {**values, "updated_at": now(), "updated_by": actor["_id"]}}, upsert=True)
    await audit(db, actor, "settings.updated", "settings", "operations", metadata={"changes": values})
    return {"registrationEnabled": values["registration_enabled"], "groupCreationEnabled": values["group_creation_enabled"],
            "maxGroupMembers": values["max_group_members"], "maxUploadBytes": values["max_upload_bytes"]}
