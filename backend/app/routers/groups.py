import asyncio
from datetime import timedelta
from uuid import uuid4

from fastapi import APIRouter, HTTPException, status
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.config import settings
from app.core.security import create_access_token
from app.dependencies import CurrentUser, Db
from app.repositories import utcnow
from app.schemas import (
    AddGroupMembersIn,
    ChangeGroupRoleIn,
    CreateGroupIn,
    GroupMemberOut,
    GroupOut,
    GroupPermissions,
    TransferGroupOwnerIn,
    UpdateGroupIn,
)
from app.services.operational_settings import get_operational_settings
from app.tcp_server import request_tcp_event, tcp_server

router = APIRouter(prefix="/groups", tags=["groups"])
DEFAULT_PERMISSIONS = {
    "add_members": "admins", "edit_info": "admins", "send_messages": "everyone",
}


async def group_context(db: Db, group_id: str, user_id: str) -> tuple[dict, dict]:
    group = await db.conversations.find_one(
        {"_id": group_id, "kind": "group", "deleted_at": None}
    )
    membership = await db.conversation_members.find_one(
        {"conversation_id": group_id, "user_id": user_id, "active": {"$ne": False}}
    )
    if not group or not membership:
        raise HTTPException(status_code=404, detail="Group not found")
    if group.get("owner_id") == user_id:
        membership = {**membership, "role": "owner"}
    elif membership.get("role") == "owner":
        membership = {**membership, "role": "admin"}
    return group, membership


def can_manage(group: dict, membership: dict, permission: str) -> bool:
    role = membership.get("role", "member")
    if role == "owner":
        return True
    configured = group.get("permissions", DEFAULT_PERMISSIONS).get(permission, "admins")
    return configured == "everyone" or role == "admin"


async def group_out(db: Db, group: dict, user_id: str) -> GroupOut:
    memberships = await db.conversation_members.find(
        {"conversation_id": group["_id"], "active": {"$ne": False}}
    ).sort("joined_at", 1).to_list(settings.max_group_members)
    user_ids = [item["user_id"] for item in memberships]
    users = {
        item["_id"]: item
        for item in await db.users.find({"_id": {"$in": user_ids}}).to_list(len(user_ids))
    }
    members = []
    current_role = "member"
    for membership in memberships:
        member = users.get(membership["user_id"])
        if not member:
            continue
        role = "owner" if member["_id"] == group["owner_id"] else membership.get("role", "member")
        if role == "owner":
            role = "admin"
        if member["_id"] == group["owner_id"]:
            role = "owner"
        if member["_id"] == user_id:
            current_role = role
        members.append(GroupMemberOut(
            user_id=member["_id"], username=member["username"],
            display_name=member["display_name"], avatar_url=member.get("avatar_url"),
            role=role, online=member["_id"] in tcp_server.online_user_ids,
            joined_at=membership["joined_at"],
        ))
    return GroupOut(
        id=group["_id"], name=group.get("title", "Group"),
        description=group.get("description", ""), avatar_url=group.get("avatar_url"),
        owner_id=group["owner_id"], created_at=group["created_at"],
        updated_at=group.get("updated_at", group["created_at"]), member_count=len(members),
        current_user_role=current_role,
        permissions=GroupPermissions.model_validate(group.get("permissions", DEFAULT_PERMISSIONS)),
        members=members,
    )


async def notify_group(
    db: Db, actor: dict, group_id: str, event_type: str, payload: dict,
    extra_recipients: set[str] | None = None,
) -> None:
    memberships = await db.conversation_members.find(
        {"conversation_id": group_id, "active": {"$ne": False}}, {"user_id": 1}
    ).to_list(settings.max_group_members)
    recipients = {item["user_id"] for item in memberships} | (extra_recipients or set())
    notification_id = str(uuid4())
    group = await db.conversations.find_one({"_id": group_id}, {"title": 1}) or {}
    title = group.get("title", "Group")
    target_ids = recipients - {actor["_id"]}
    notification_type = "group_activity"
    notification_title = f"{title} was updated"
    if event_type == "group.created":
        notification_type, notification_title = "group_added", f"You were added to {title}"
    elif event_type == "group.member_added":
        target_ids = set(payload.get("userIds", []))
        notification_type, notification_title = "group_added", f"You were added to {title}"
    elif event_type == "group.member_removed":
        target_ids = {str(payload.get("userId", ""))}
        notification_type, notification_title = "group_removed", f"You were removed from {title}"
    elif event_type == "group.member_role_changed":
        target_ids = {str(payload.get("userId", ""))}
        role = str(payload.get("role", "member"))
        notification_type = "group_role"
        notification_title = f"Your role in {title} changed to {role}"
    elif event_type == "group.owner_transferred":
        target_ids = {str(payload.get("ownerId", ""))}
        notification_type, notification_title = "group_role", f"You now own {title}"
    elif event_type == "group.deleted":
        notification_type, notification_title = "group_removed", f"{title} was deleted"
    persistent_ids: list[str] = []
    now = utcnow()
    for recipient_id in target_ids - {""}:
        preferences = await db.notification_preferences.find_one({"user_id": recipient_id}) or {}
        if preferences.get("group_activity", True) is False:
            continue
        document_id = str(uuid4())
        await db.notifications.insert_one({
            "_id": document_id, "recipient_id": recipient_id,
            "actor_id": actor["_id"], "actor_name": actor.get("display_name"),
            "actor_avatar_url": actor.get("avatar_url"), "notification_type": notification_type,
            "reference_type": "group", "reference_id": group_id,
            "title": notification_title, "preview": None, "created_at": now,
            "read_at": None, "dismissed_at": None,
            "dedup_key": f"group:{notification_id}:{recipient_id}",
        })
        persistent_ids.append(document_id)
    await db.group_notifications.insert_one({
        "_id": notification_id, "actor_id": actor["_id"], "group_id": group_id,
        "event_type": event_type, "payload": {"groupId": group_id, **payload},
        "recipient_ids": list(recipients), "created_at": utcnow(),
        "persistent_notification_ids": persistent_ids,
        "expires_at": utcnow() + timedelta(minutes=1),
    })
    event = {
        "id": str(uuid4()), "type": "group.notify",
        "payload": {"notificationId": notification_id},
    }
    token = create_access_token(actor["_id"], actor["role"])
    result = await asyncio.to_thread(request_tcp_event, token, event, "group.notified")
    if result.get("type") != "group.notified":
        raise HTTPException(status_code=503, detail="Group update was saved but realtime notification failed")


@router.post("", response_model=GroupOut, status_code=status.HTTP_201_CREATED)
async def create_group(body: CreateGroupIn, user: CurrentUser, db: Db) -> GroupOut:
    operational = await get_operational_settings(db)
    if not operational["group_creation_enabled"]:
        raise HTTPException(status_code=403, detail="Group creation is temporarily disabled")
    maximum = operational["max_group_members"]
    member_ids = list(dict.fromkeys(body.member_ids))
    if len(member_ids) != len(body.member_ids):
        raise HTTPException(status_code=400, detail="Duplicate members are not allowed")
    if user["_id"] in member_ids:
        raise HTTPException(status_code=400, detail="The creator is added automatically")
    if len(member_ids) + 1 > maximum:
        raise HTTPException(status_code=400, detail=f"Groups support at most {maximum} members")
    valid = await db.users.count_documents({
        "_id": {"$in": member_ids}, "email_verified": True, "status": "active",
    })
    if valid != len(member_ids):
        raise HTTPException(status_code=400, detail="One or more selected members are invalid")
    creation_key = f'{user["_id"]}:{body.client_id}'
    existing = await db.conversations.find_one({"kind": "group", "creation_key": creation_key})
    if existing:
        return await group_out(db, existing, user["_id"])
    now = utcnow()
    group = {
        "_id": str(uuid4()), "kind": "group", "title": " ".join(body.name.split()),
        "description": body.description.strip(), "avatar_url": None,
        "owner_id": user["_id"], "creation_key": creation_key,
        "member_count": len(member_ids) + 1,
        "permissions": DEFAULT_PERMISSIONS.copy(), "created_at": now,
        "updated_at": now, "deleted_at": None,
    }
    try:
        await db.conversations.insert_one(group)
        await db.conversation_members.insert_many([
            {
                "_id": str(uuid4()), "conversation_id": group["_id"], "user_id": member_id,
                "role": "owner" if member_id == user["_id"] else "member",
                "active": True, "joined_at": now,
            }
            for member_id in [user["_id"], *member_ids]
        ])
    except DuplicateKeyError:
        await db.conversations.delete_one({"_id": group["_id"]})
        await db.conversation_members.delete_many({"conversation_id": group["_id"]})
        existing = await db.conversations.find_one({"kind": "group", "creation_key": creation_key})
        if not existing:
            raise
        return await group_out(db, existing, user["_id"])
    await notify_group(db, user, group["_id"], "group.created", {})
    return await group_out(db, group, user["_id"])


@router.get("/{group_id}", response_model=GroupOut)
async def get_group(group_id: str, user: CurrentUser, db: Db) -> GroupOut:
    group, _ = await group_context(db, group_id, user["_id"])
    return await group_out(db, group, user["_id"])


@router.patch("/{group_id}", response_model=GroupOut)
async def update_group(group_id: str, body: UpdateGroupIn, user: CurrentUser, db: Db) -> GroupOut:
    group, membership = await group_context(db, group_id, user["_id"])
    if not can_manage(group, membership, "edit_info"):
        raise HTTPException(status_code=403, detail="You cannot edit this group")
    updates: dict = {"updated_at": utcnow()}
    if body.name is not None:
        updates["title"] = " ".join(body.name.split())
    if body.description is not None:
        updates["description"] = body.description.strip()
    if body.remove_avatar:
        updates["avatar_url"] = None
        updates["avatar_attachment_id"] = None
    elif body.avatar_attachment_id:
        attachment = await db.attachments.find_one({
            "_id": body.avatar_attachment_id, "owner_id": user["_id"],
            "category": "group", "status": "ready", "content_type": {"$regex": "^image/"},
        })
        if not attachment:
            raise HTTPException(status_code=400, detail="Choose a valid group avatar")
        updates["avatar_url"] = attachment.get("public_url")
        updates["avatar_attachment_id"] = attachment["_id"]
    group = await db.conversations.find_one_and_update(
        {"_id": group_id, "deleted_at": None}, {"$set": updates},
        return_document=ReturnDocument.AFTER,
    )
    await notify_group(db, user, group_id, "group.updated", {"updatedBy": user["_id"]})
    return await group_out(db, group, user["_id"])


@router.patch("/{group_id}/permissions", response_model=GroupOut)
async def update_permissions(group_id: str, body: GroupPermissions, user: CurrentUser, db: Db) -> GroupOut:
    _, membership = await group_context(db, group_id, user["_id"])
    if membership["role"] != "owner":
        raise HTTPException(status_code=403, detail="Only the owner can change permissions")
    group = await db.conversations.find_one_and_update(
        {"_id": group_id, "owner_id": user["_id"], "deleted_at": None},
        {"$set": {"permissions": body.model_dump(), "updated_at": utcnow()}},
        return_document=ReturnDocument.AFTER,
    )
    await notify_group(db, user, group_id, "group.updated", {"permissionsChanged": True})
    return await group_out(db, group, user["_id"])


@router.post("/{group_id}/members", response_model=GroupOut)
async def add_members(group_id: str, body: AddGroupMembersIn, user: CurrentUser, db: Db) -> GroupOut:
    maximum = (await get_operational_settings(db))["max_group_members"]
    group, membership = await group_context(db, group_id, user["_id"])
    if not can_manage(group, membership, "add_members"):
        raise HTTPException(status_code=403, detail="You cannot add members")
    member_ids = list(dict.fromkeys(body.member_ids))
    if len(member_ids) != len(body.member_ids):
        raise HTTPException(status_code=400, detail="Duplicate members are not allowed")
    active_count = await db.conversation_members.count_documents({"conversation_id": group_id, "active": {"$ne": False}})
    existing = await db.conversation_members.count_documents({
        "conversation_id": group_id, "user_id": {"$in": member_ids}, "active": {"$ne": False},
    })
    if existing:
        raise HTTPException(status_code=409, detail="One or more users are already members")
    valid = await db.users.count_documents({"_id": {"$in": member_ids}, "email_verified": True, "status": "active"})
    if valid != len(member_ids):
        raise HTTPException(status_code=400, detail="One or more selected members are invalid")
    now = utcnow()
    await db.conversations.update_one(
        {"_id": group_id, "member_count": {"$exists": False}},
        {"$set": {"member_count": active_count}},
    )
    reserved = await db.conversations.find_one_and_update(
        {
            "_id": group_id, "deleted_at": None,
            "member_count": {"$lte": maximum - len(member_ids)},
        },
        {"$inc": {"member_count": len(member_ids)}, "$set": {"updated_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if not reserved:
        raise HTTPException(status_code=400, detail=f"Groups support at most {maximum} members")
    restored: list[dict | None] = []
    try:
        for member_id in member_ids:
            previous = await db.conversation_members.find_one(
                {"conversation_id": group_id, "user_id": member_id}
            )
            if previous and previous.get("active", True):
                raise DuplicateKeyError("Member was added concurrently")
            if previous:
                changed = await db.conversation_members.update_one(
                    {"_id": previous["_id"], "active": False},
                    {"$set": {"active": True, "role": "member", "joined_at": now},
                     "$unset": {"removed_at": "", "removed_by": "", "left_at": ""}},
                )
                if changed.modified_count != 1:
                    raise DuplicateKeyError("Member was added concurrently")
            else:
                await db.conversation_members.insert_one({
                    "_id": str(uuid4()), "conversation_id": group_id,
                    "user_id": member_id, "role": "member", "active": True,
                    "joined_at": now,
                })
            restored.append(previous)
    except DuplicateKeyError as exc:
        for previous, member_id in zip(restored, member_ids, strict=False):
            if previous:
                await db.conversation_members.replace_one({"_id": previous["_id"]}, previous)
            else:
                await db.conversation_members.delete_one({
                    "conversation_id": group_id, "user_id": member_id,
                    "joined_at": now,
                })
        await db.conversations.update_one(
            {"_id": group_id}, {"$inc": {"member_count": -len(member_ids)}}
        )
        raise HTTPException(status_code=409, detail="Membership changed; refresh and retry") from exc
    await notify_group(db, user, group_id, "group.member_added", {"userIds": member_ids})
    return await group_out(db, reserved, user["_id"])


@router.delete("/{group_id}/members/{member_id}", response_model=GroupOut)
async def remove_member(group_id: str, member_id: str, user: CurrentUser, db: Db) -> GroupOut:
    group, actor = await group_context(db, group_id, user["_id"])
    if actor["role"] not in {"owner", "admin"}:
        raise HTTPException(status_code=403, detail="Only owners and admins can remove members")
    target = await db.conversation_members.find_one({"conversation_id": group_id, "user_id": member_id, "active": {"$ne": False}})
    if not target:
        raise HTTPException(status_code=404, detail="Member not found")
    target_role = "owner" if member_id == group["owner_id"] else target.get("role", "member")
    if target_role == "owner" or (actor["role"] == "admin" and target_role == "admin"):
        raise HTTPException(status_code=403, detail="You cannot remove this member")
    now = utcnow()
    await db.conversation_members.update_one({"_id": target["_id"]}, {"$set": {"active": False, "removed_at": now, "removed_by": user["_id"]}})
    await db.conversations.update_one({"_id": group_id}, {"$set": {"updated_at": now}, "$inc": {"member_count": -1}})
    await notify_group(db, user, group_id, "group.member_removed", {"userId": member_id}, {member_id})
    group["updated_at"] = now
    return await group_out(db, group, user["_id"])


@router.patch("/{group_id}/members/{member_id}/role", response_model=GroupOut)
async def change_member_role(group_id: str, member_id: str, body: ChangeGroupRoleIn, user: CurrentUser, db: Db) -> GroupOut:
    group, actor = await group_context(db, group_id, user["_id"])
    if actor["role"] != "owner":
        raise HTTPException(status_code=403, detail="Only the owner can change member roles")
    if member_id == group["owner_id"]:
        raise HTTPException(status_code=400, detail="Transfer ownership to change the owner")
    result = await db.conversation_members.update_one(
        {"conversation_id": group_id, "user_id": member_id, "active": {"$ne": False}},
        {"$set": {"role": body.role, "role_updated_at": utcnow()}},
    )
    if result.matched_count != 1:
        raise HTTPException(status_code=404, detail="Member not found")
    await notify_group(db, user, group_id, "group.member_role_changed", {"userId": member_id, "role": body.role})
    return await group_out(db, group, user["_id"])


@router.post("/{group_id}/transfer-owner", response_model=GroupOut)
async def transfer_owner(group_id: str, body: TransferGroupOwnerIn, user: CurrentUser, db: Db) -> GroupOut:
    group, actor = await group_context(db, group_id, user["_id"])
    if actor["role"] != "owner":
        raise HTTPException(status_code=403, detail="Only the owner can transfer ownership")
    if body.user_id == user["_id"]:
        raise HTTPException(status_code=400, detail="Choose another member")
    target = await db.conversation_members.find_one({"conversation_id": group_id, "user_id": body.user_id, "active": {"$ne": False}})
    if not target:
        raise HTTPException(status_code=400, detail="Choose an active group member")
    now = utcnow()
    changed = await db.conversations.update_one(
        {"_id": group_id, "owner_id": user["_id"], "deleted_at": None},
        {"$set": {"owner_id": body.user_id, "updated_at": now}},
    )
    if changed.modified_count != 1:
        raise HTTPException(status_code=409, detail="Group ownership changed; refresh and retry")
    await db.conversation_members.update_one({"conversation_id": group_id, "user_id": body.user_id}, {"$set": {"role": "owner"}})
    await db.conversation_members.update_one({"conversation_id": group_id, "user_id": user["_id"]}, {"$set": {"role": "admin"}})
    group["owner_id"] = body.user_id
    group["updated_at"] = now
    await notify_group(db, user, group_id, "group.owner_transferred", {"previousOwnerId": user["_id"], "ownerId": body.user_id})
    return await group_out(db, group, user["_id"])


@router.post("/{group_id}/leave", status_code=status.HTTP_204_NO_CONTENT)
async def leave_group(group_id: str, user: CurrentUser, db: Db) -> None:
    _, membership = await group_context(db, group_id, user["_id"])
    if membership["role"] == "owner":
        raise HTTPException(status_code=409, detail="Transfer ownership before leaving")
    now = utcnow()
    await db.conversation_members.update_one({"_id": membership["_id"]}, {"$set": {"active": False, "left_at": now}})
    await db.conversations.update_one({"_id": group_id}, {"$set": {"updated_at": now}, "$inc": {"member_count": -1}})
    await notify_group(db, user, group_id, "group.member_left", {"userId": user["_id"]}, {user["_id"]})


@router.delete("/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_group(group_id: str, user: CurrentUser, db: Db) -> None:
    _, membership = await group_context(db, group_id, user["_id"])
    if membership["role"] != "owner":
        raise HTTPException(status_code=403, detail="Only the owner can delete the group")
    recipients = {
        item["user_id"] for item in await db.conversation_members.find(
            {"conversation_id": group_id, "active": {"$ne": False}}, {"user_id": 1}
        ).to_list(settings.max_group_members)
    }
    now = utcnow()
    changed = await db.conversations.update_one(
        {"_id": group_id, "owner_id": user["_id"], "deleted_at": None},
        {"$set": {"deleted_at": now, "updated_at": now, "member_count": 0}},
    )
    if changed.modified_count != 1:
        raise HTTPException(status_code=409, detail="Group was already changed or deleted")
    await db.conversation_members.update_many(
        {"conversation_id": group_id, "active": {"$ne": False}},
        {"$set": {"active": False, "group_deleted_at": now}},
    )
    await notify_group(db, user, group_id, "group.deleted", {}, recipients)
