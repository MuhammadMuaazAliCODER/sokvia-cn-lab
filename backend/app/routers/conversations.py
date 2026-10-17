import asyncio
from datetime import datetime
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query, status
from pymongo.errors import DuplicateKeyError

from app.core.security import create_access_token
from app.dependencies import CurrentUser, Db
from app.repositories import ConversationsRepository, MessagesRepository, utcnow
from app.schemas import (
    ConversationOut,
    ConversationReadOut,
    CreateConversationIn,
    CursorPage,
    MessageOut,
    SendMessageIn,
)
from app.tcp_server import request_tcp_event, tcp_server

router = APIRouter(prefix="/conversations", tags=["conversations"])


def message_out(message: dict, message_status: str = "sent", attachments: list[dict] | None = None, sender: dict | None = None) -> MessageOut:
    return MessageOut(
        id=message["_id"],
        conversation_id=message["conversation_id"],
        sender_id=message["sender_id"],
        client_id=message.get("client_id", message["_id"]),
        body=message["body"],
        created_at=message["created_at"],
        edited_at=message.get("edited_at"),
        reply_to_id=message.get("reply_to_id"),
        status=message_status,
        attachments=attachments or [],
        sender_name=sender.get("display_name") if sender else None,
        sender_avatar_url=sender.get("avatar_url") if sender else None,
    )


async def require_member(db: Db, conversation_id: str, user_id: str) -> None:
    if not await ConversationsRepository(db).is_member(conversation_id, user_id):
        raise HTTPException(status_code=404, detail="Conversation not found")


@router.post("", response_model=ConversationOut, status_code=status.HTTP_201_CREATED)
async def create_direct(body: CreateConversationIn, user: CurrentUser, db: Db) -> ConversationOut:
    if body.member_id == user["_id"]: raise HTTPException(status_code=400, detail="Choose another member")
    other = await db.users.find_one({"_id": body.member_id, "email_verified": True, "status": "active"})
    if not other: raise HTTPException(status_code=400, detail="Choose another valid member")
    direct_key = ":".join(sorted((user["_id"], body.member_id)))
    existing = await db.conversations.find_one({"direct_key": direct_key, "kind": "direct"})
    created = False
    if existing:
        conversation_id = existing["_id"]
    else:
        conversation_id = str(uuid4())
        created_at = utcnow()
        try:
            await db.conversations.insert_one(
                {
                    "_id": conversation_id,
                    "kind": "direct",
                    "direct_key": direct_key,
                    "owner_id": user["_id"],
                    "created_at": created_at,
                }
            )
            await db.conversation_members.insert_many(
                [
                    {"_id": str(uuid4()), "conversation_id": conversation_id, "user_id": user["_id"], "role": "member", "active": True, "joined_at": created_at},
                    {"_id": str(uuid4()), "conversation_id": conversation_id, "user_id": body.member_id, "role": "member", "active": True, "joined_at": created_at},
                ]
            )
            created = True
        except DuplicateKeyError:
            existing = await db.conversations.find_one({"direct_key": direct_key, "kind": "direct"})
            if not existing:
                raise
            conversation_id = existing["_id"]
    if created:
        token = create_access_token(user["_id"], user["role"])
        event = {
            "id": str(uuid4()),
            "type": "conversation.notify",
            "payload": {"conversationId": conversation_id},
        }
        await asyncio.to_thread(request_tcp_event, token, event, "conversation.notified")
    return ConversationOut(
        id=conversation_id,
        kind="direct",
        title=other["display_name"],
        avatar_url=other.get("avatar_url"),
        online=other["_id"] in tcp_server.online_user_ids,
        participant_id=other["_id"],
    )


@router.get("", response_model=CursorPage)
async def list_conversations(user: CurrentUser, db: Db) -> CursorPage:
    rows = await ConversationsRepository(db).list_for_user(user["_id"]); items = []
    for item in rows:
        membership = await db.conversation_members.find_one({"conversation_id": item["_id"], "user_id": user["_id"], "active": {"$ne": False}})
        last_query: dict = {"conversation_id": item["_id"], "deleted_at": None}
        if item["kind"] == "group" and membership:
            last_query["created_at"] = {"$gte": membership["joined_at"]}
        last = await db.messages.find_one(last_query, sort=[("created_at", -1)])
        if item["kind"] == "direct":
            ids = await ConversationsRepository(db).member_ids(item["_id"]); ids.discard(user["_id"])
            other = await db.users.find_one({"_id": next(iter(ids), "")})
            title = other["display_name"] if other else "Conversation"
            online = bool(other and other["_id"] in tcp_server.online_user_ids)
            avatar_url = other.get("avatar_url") if other else None
            participant_id = other.get("_id") if other else None
        else:
            title, online, avatar_url, participant_id = item.get("title", "Group"), False, item.get("avatar_url"), None
        read_receipts = await db.message_receipts.find(
            {"conversation_id": item["_id"], "user_id": user["_id"], "read_at": {"$exists": True}},
            {"message_id": 1},
        ).to_list(None)
        read_ids = [receipt["message_id"] for receipt in read_receipts]
        unread_query: dict = {
            "conversation_id": item["_id"],
            "sender_id": {"$ne": user["_id"]},
            "deleted_at": None,
        }
        if item["kind"] == "group" and membership:
            unread_query["created_at"] = {"$gte": membership["joined_at"]}
        if read_ids:
            unread_query["_id"] = {"$nin": read_ids}
        unread_count = await db.messages.count_documents(unread_query)
        items.append(ConversationOut(id=item["_id"], kind=item["kind"], title=title, avatar_url=avatar_url, last_message=last.get("body") if last else None, last_message_at=last.get("created_at") if last else None, unread_count=unread_count, online=online, participant_id=participant_id))
    items.sort(
        key=lambda item: item.last_message_at or datetime.min.replace(tzinfo=utcnow().tzinfo),
        reverse=True,
    )
    return CursorPage(items=items)


@router.get("/{conversation_id}/messages", response_model=CursorPage)
async def list_messages(conversation_id: str, user: CurrentUser, db: Db, cursor: datetime | None = None, limit: int = Query(default=50, ge=1, le=100)) -> CursorPage:
    await require_member(db, conversation_id, user["_id"])
    conversation = await db.conversations.find_one({"_id": conversation_id, "deleted_at": None})
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")
    joined_after = None
    if conversation.get("kind") == "group":
        membership = await db.conversation_members.find_one({"conversation_id": conversation_id, "user_id": user["_id"], "active": {"$ne": False}})
        joined_after = membership.get("joined_at") if membership else None
    rows, next_cursor = await MessagesRepository(db).history(conversation_id, cursor, limit, joined_after)
    output = []
    for item in rows:
        item_status = "sent"
        if item["sender_id"] == user["_id"]:
            receipt = await db.message_receipts.find_one({"message_id": item["_id"]}, sort=[("read_at", -1), ("delivered_at", -1)])
            if receipt and receipt.get("read_at"):
                item_status = "read"
            elif receipt and receipt.get("delivered_at"):
                item_status = "delivered"
        attachments = await db.attachments.find(
            {"message_id": item["_id"], "status": "ready"},
            {"public_id": 0},
        ).to_list(20)
        for attachment in attachments:
            attachment["id"] = attachment.pop("_id")
        sender = await db.users.find_one({"_id": item["sender_id"]}, {"display_name": 1, "avatar_url": 1}) if conversation.get("kind") == "group" else None
        output.append(message_out(item, item_status, attachments, sender))
    return CursorPage(items=output, next_cursor=next_cursor)


@router.post("/{conversation_id}/read", response_model=ConversationReadOut)
async def mark_conversation_read(conversation_id: str, user: CurrentUser, db: Db) -> ConversationReadOut:
    await require_member(db, conversation_id, user["_id"])
    token = create_access_token(user["_id"], user["role"])
    correlation = str(uuid4())
    event = {
        "id": correlation,
        "correlationId": correlation,
        "type": "conversation.read",
        "payload": {"conversationId": conversation_id},
    }
    result = await asyncio.to_thread(request_tcp_event, token, event, "conversation.read")
    if result.get("type") != "conversation.read":
        raise HTTPException(status_code=400, detail=result.get("payload", {}).get("code", "Read receipt rejected"))
    return ConversationReadOut.model_validate(result["payload"])


@router.post("/{conversation_id}/messages", response_model=MessageOut, status_code=status.HTTP_201_CREATED)
async def send_message(conversation_id: str, body: SendMessageIn, user: CurrentUser, db: Db) -> MessageOut:
    await require_member(db, conversation_id, user["_id"])
    token = create_access_token(user["_id"], user["role"])
    correlation = str(uuid4())
    event = {
        "id": correlation,
        "correlationId": correlation,
        "type": "message.send",
        "payload": {
            "conversationId": conversation_id,
            "clientId": body.client_id,
            "body": body.body,
            "replyToId": body.reply_to_id,
        },
    }
    result = await asyncio.to_thread(request_tcp_event, token, event, "message.accepted")
    if result.get("type") != "message.accepted":
        raise HTTPException(status_code=400, detail=result.get("payload", {}).get("code", "Message rejected"))
    payload = result["payload"]
    return MessageOut.model_validate(payload)
