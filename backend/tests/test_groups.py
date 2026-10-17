import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.routers.groups import DEFAULT_PERMISSIONS, can_manage
from app.routers.media import authorized_attachment
from app.schemas import CreateGroupIn, GroupPermissions
from app.tcp_server import SokviaTcpServer


class FakeCollection:
    def __init__(self, rows: list[dict]):
        self.rows = rows

    def find_one(self, query: dict, *_args, **_kwargs):
        return next((row for row in self.rows if self._matches(row, query)), None)

    def find(self, query: dict, *_args, **_kwargs):
        return [row for row in self.rows if self._matches(row, query)]

    @staticmethod
    def _matches(row: dict, query: dict) -> bool:
        for key, expected in query.items():
            actual = row.get(key)
            if isinstance(expected, dict) and "$ne" in expected:
                if actual == expected["$ne"]:
                    return False
            elif actual != expected:
                return False
        return True


class FakeDatabase:
    def __init__(self, conversation: dict, memberships: list[dict]):
        self.conversations = FakeCollection([conversation])
        self.conversation_members = FakeCollection(memberships)


class AsyncFakeCollection(FakeCollection):
    async def find_one(self, query: dict, *_args, **_kwargs):
        return super().find_one(query)


class AsyncMediaDatabase:
    def __init__(self, membership: dict):
        created_at = datetime.now(UTC)
        self.created_at = created_at
        self.attachments = AsyncFakeCollection([{
            "_id": "attachment-1", "status": "ready", "owner_id": "sender",
            "message_id": "message-1",
        }])
        self.messages = AsyncFakeCollection([{
            "_id": "message-1", "conversation_id": "group-1", "created_at": created_at,
        }])
        self.conversations = AsyncFakeCollection([{
            "_id": "group-1", "kind": "group", "deleted_at": None,
        }])
        self.conversation_members = AsyncFakeCollection([membership])


class CapturingConnection:
    def __init__(self, session_id: str):
        self.session_id = session_id
        self.events: list[dict] = []

    def send(self, event: dict) -> None:
        self.events.append(event)


def test_group_creation_contract_enforces_limits_and_minimum_members():
    valid = CreateGroupIn(
        name="Project crew", description="A shared space",
        memberIds=["member-b", "member-c"], clientId="client-operation-1",
    )
    assert valid.name == "Project crew"
    with pytest.raises(ValidationError):
        CreateGroupIn(name="x", memberIds=["member-b", "member-c"], clientId="short")
    with pytest.raises(ValidationError):
        CreateGroupIn(name="Valid", memberIds=["member-b"], clientId="client-operation-2")


def test_group_permissions_reject_unknown_policy_values():
    assert GroupPermissions().model_dump() == DEFAULT_PERMISSIONS
    with pytest.raises(ValidationError):
        GroupPermissions(sendMessages="owners")


def test_group_management_permissions_distinguish_owner_admin_and_member():
    group = {"permissions": {"add_members": "admins", "edit_info": "everyone"}}
    assert can_manage(group, {"role": "owner"}, "add_members")
    assert can_manage(group, {"role": "admin"}, "add_members")
    assert not can_manage(group, {"role": "member"}, "add_members")
    assert can_manage(group, {"role": "member"}, "edit_info")


def test_tcp_group_send_policy_and_active_membership_are_authoritative():
    conversation = {
        "_id": "group-1", "kind": "group", "deleted_at": None,
        "permissions": {"send_messages": "admins"},
    }
    memberships = [
        {"conversation_id": "group-1", "user_id": "owner", "role": "owner", "active": True},
        {"conversation_id": "group-1", "user_id": "admin", "role": "admin", "active": True},
        {"conversation_id": "group-1", "user_id": "member", "role": "member", "active": True},
        {"conversation_id": "group-1", "user_id": "removed", "role": "admin", "active": False},
    ]
    server = SokviaTcpServer(("127.0.0.1", 0), database=FakeDatabase(conversation, memberships))
    assert server._can_send("group-1", "owner")
    assert server._can_send("group-1", "admin")
    assert not server._can_send("group-1", "member")
    assert not server._can_send("group-1", "removed")
    assert server._member_ids("group-1") == {"owner", "admin", "member"}


def test_group_history_policy_blocks_prejoin_and_removed_member_receipts():
    joined_at = datetime.now(UTC)
    conversation = {"_id": "group-1", "kind": "group", "deleted_at": None}
    memberships = [
        {
            "conversation_id": "group-1", "user_id": "new-member",
            "role": "member", "active": True, "joined_at": joined_at,
        },
        {
            "conversation_id": "group-1", "user_id": "removed-member",
            "role": "member", "active": False, "joined_at": joined_at - timedelta(days=1),
        },
    ]
    server = SokviaTcpServer(("127.0.0.1", 0), database=FakeDatabase(conversation, memberships))
    old_message = {"conversation_id": "group-1", "created_at": joined_at - timedelta(seconds=1)}
    new_message = {"conversation_id": "group-1", "created_at": joined_at}
    assert not server._can_access_message(old_message, "new-member")
    assert server._can_access_message(new_message, "new-member")
    assert not server._can_access_message(new_message, "removed-member")


def test_group_media_requires_active_membership_and_respects_join_time():
    now = datetime.now(UTC)
    active = AsyncMediaDatabase({
        "conversation_id": "group-1", "user_id": "member", "active": True,
        "joined_at": now - timedelta(days=1),
    })
    assert asyncio.run(authorized_attachment("attachment-1", "member", active))["_id"] == "attachment-1"

    joined_late = AsyncMediaDatabase({
        "conversation_id": "group-1", "user_id": "member", "active": True,
        "joined_at": now + timedelta(days=1),
    })
    with pytest.raises(HTTPException) as late_error:
        asyncio.run(authorized_attachment("attachment-1", "member", joined_late))
    assert late_error.value.status_code == 404

    removed = AsyncMediaDatabase({
        "conversation_id": "group-1", "user_id": "member", "active": False,
        "joined_at": now - timedelta(days=1),
    })
    with pytest.raises(HTTPException) as removed_error:
        asyncio.run(authorized_attachment("attachment-1", "member", removed))
    assert removed_error.value.status_code == 404


def test_internal_publisher_session_can_be_excluded_from_management_fanout():
    server = SokviaTcpServer(("127.0.0.1", 0), database=object())
    publisher = CapturingConnection("publisher")
    browser = CapturingConnection("browser")
    server.connections = {"member": {publisher, browser}}  # type: ignore[assignment]
    event = {"type": "group.updated", "payload": {"groupId": "group-1"}}
    delivered = server._route_to_users(
        {"member"}, event, exclude_session_ids={publisher.session_id}
    )
    assert delivered == 1
    assert publisher.events == []
    assert browser.events == [event]
