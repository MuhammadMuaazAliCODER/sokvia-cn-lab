from unittest.mock import Mock

import pytest
from pydantic import ValidationError

from app.routers.admin import public_member, safe_pattern
from app.schemas import (
    AdminGroupMutationIn,
    AdminSettingsIn,
    AdminUserMutationIn,
    CreateFeedbackIn,
    CreateReportIn,
    ReviewFeedbackIn,
)
from app.tcp_server import SokviaTcpServer


def test_admin_mutation_schemas_reject_privilege_and_setting_values_outside_contract():
    assert AdminUserMutationIn(role="moderator").role == "moderator"
    with pytest.raises(ValidationError):
        AdminUserMutationIn(role="owner")
    with pytest.raises(ValidationError):
        AdminSettingsIn(
            registrationEnabled=True, groupCreationEnabled=True,
            maxGroupMembers=2, maxUploadBytes=1_048_576,
        )
    with pytest.raises(ValidationError):
        AdminGroupMutationIn(status="deleted", reason="moderation reason")


def test_report_contract_limits_target_category_and_requires_meaningful_detail():
    report = CreateReportIn(targetType="group", targetId="group-1", category="spam", detail="Repeated unsolicited posts")
    assert report.target_type == "group"
    with pytest.raises(ValidationError):
        CreateReportIn(targetType="conversation", targetId="x", category="spam", detail="Repeated unsolicited posts")
    with pytest.raises(ValidationError):
        CreateReportIn(targetType="user", targetId="x", category="spam", detail="short")


def test_feedback_contract_requires_review_rating_and_known_workflow_states():
    review = CreateFeedbackIn(kind="review", title="Really useful", detail="Calls have been reliable for our team", rating=5, allowPublic=True)
    assert review.rating == 5 and review.allow_public
    with pytest.raises(ValidationError):
        CreateFeedbackIn(kind="review", title="Missing rating", detail="This review needs a star rating")
    with pytest.raises(ValidationError):
        CreateFeedbackIn(kind="issue", title="Broken upload", detail="The upload stops before completion", rating=2)
    with pytest.raises(ValidationError):
        ReviewFeedbackIn(status="published", adminResponse="Unsupported state")


def test_member_projection_excludes_password_hash_and_regex_input_is_escaped():
    row = {"_id": "u1", "username": "alex", "display_name": "Alex", "email": "a@example.com",
           "role": "user", "status": "active", "password_hash": "secret"}
    assert "password_hash" not in public_member(row)
    assert safe_pattern("a.*") == {"$regex": "a\\.\\*", "$options": "i"}


def test_forced_disconnect_closes_every_live_session_for_target_user():
    server = SokviaTcpServer(("127.0.0.1", 0), database=object())
    first, second = Mock(), Mock()
    server.connections = {"target": {first, second}, "other": {Mock()}}
    assert server.disconnect_user("target") == 2
    first.close.assert_called_once(); second.close.assert_called_once()
