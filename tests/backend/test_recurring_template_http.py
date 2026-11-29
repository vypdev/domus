"""Both protected compositions expose current templates without changing legacy work."""

from dataclasses import replace

import pytest
from test_recurrence_http import CONTEXT, USER
from test_schedule_creation_http import material_schedule_body
from test_task_commands import counts
from test_task_http import create
from test_task_material_http import complete, selection
from test_task_material_http import inventory as inventory
from test_task_runtime import api as api

from domus.application.points import PointsConsumer
from domus.domain.identity import (
    Member,
    MemberStatus,
    Permission,
    PermissionRule,
    Role,
)

TASKS = "/api/v1/tasks"


def test_content_edit_preserves_real_closed_cycle_material_history_and_posted_awards(
    api, inventory
):
    api.user(USER, True)
    created = create(
        api,
        description="Captured work",
        materials=[selection("0.25")],
        overrides={"point_value_minor": 75},
    )
    definition_id, occurrence_id = (
        created["result"]["definition_id"],
        created["result"]["occurrence_id"],
    )
    path = TASKS + "/occurrences/" + occurrence_id
    line_id = api.client.get(path).json()["work"]["definition_snapshot"]["materials"][0]["line_id"]
    performed = complete(
        api, created, {"material_usages": [{"line_id": line_id, "quantity": "0.25"}]}
    )
    assert performed.status_code == 200, performed.text
    cycle_id = performed.json()["result"]["cycle"]["cycle_id"]
    points = PointsConsumer(api.store, api.store.installation, api.clock)
    assert points.tick(lambda: True) == 1
    award = points.ledger("home", cycle_id)
    assert len(award) == 1 and sum(amount for _, amount in award[0].shares) == 75
    reopened = api.client.post(
        path + "/reopen",
        json={"expected_revision": 2, "cycle_id": cycle_id, "reason": "Retain closed QA history"},
        headers=api.headers("reopen") | CONTEXT,
    )
    assert reopened.status_code == 200, reopened.text
    assert points.tick(lambda: True) == 1
    ledger = points.ledger("home", cycle_id)
    assert len(ledger) == 2 and ledger[0] == award[0]
    before = api.client.get(path).json()
    closed_path = path + "/materials?cycle_id=" + cycle_id
    history = api.client.get(closed_path).json()
    assert history["cycle"]["closed_at"] is not None
    assert history["materials"][0]["movement_id"] is not None
    definition = api.client.get(TASKS + "/definitions/" + definition_id).json()
    body = {
        "expected_revision": 1,
        "title": "Later template",
        "description": "New instructions",
        "priority": "urgent",
        "tags": [],
        "state": "active",
    }
    result = api.client.put(
        TASKS + "/definitions/" + definition_id,
        json=body,
        headers=api.headers("later-template") | CONTEXT,
    )
    assert result.status_code == 200, result.text
    points.tick(lambda: True)
    assert points.ledger("home", cycle_id) == ledger
    assert api.client.get(path).json() == before
    assert api.client.get(closed_path).json() == history
    after = api.client.get(TASKS + "/definitions/" + definition_id).json()
    assert (
        after["materials"] == definition["materials"]
        and after["overrides"] == definition["overrides"]
    )


def test_manage_only_content_update_preserves_archived_category_material_identity_and_overrides(
    api, inventory
):
    api.user(USER, True)
    category = api.client.post(
        TASKS + "/categories",
        json={"label": "Captured category"},
        headers=api.headers("category") | CONTEXT,
    )
    assert category.status_code == 200
    category_id = category.json()["result"]["category_id"]
    created = create(
        api,
        category_id=category_id,
        tags=["Kept"],
        materials=[selection("0.25")],
        overrides={"point_value_minor": 75},
    )
    definition_id = created["result"]["definition_id"]
    occurrence_id = created["result"]["occurrence_id"]
    assert (
        api.client.post(
            TASKS + f"/categories/{category_id}/archive",
            json={"expected_revision": 1},
            headers=api.headers("archive") | CONTEXT,
        ).status_code
        == 200
    )
    path = TASKS + "/definitions/" + definition_id
    before = api.client.get(path).json()
    work = api.client.get(TASKS + "/occurrences/" + occurrence_id).json()
    manager = "b" * 32
    with api.store.write() as unit:
        unit.members.save(
            Member(
                "content-manager",
                "home",
                manager,
                Role.ADULT,
                MemberStatus.ACTIVE,
                1,
                tuple(
                    PermissionRule(permission, False)
                    for permission in (
                        Permission.TASKS_CREATE,
                        Permission.TASKS_MATERIAL_USE,
                        Permission.OPERATIONS_READ,
                    )
                ),
            ),
            0,
        )
    api.user(manager)
    current_context = {"X-Domus-Context": f"v1:{api.store.installation.instance_id}:edge:{manager}"}
    access = api.client.get(TASKS + "/access").json()
    assert (
        not access["can_create"]
        and not access["can_configure"]
        and not access["can_link_materials"]
    )
    body = {
        "expected_revision": before["revision"],
        **{key: before["content"][key] for key in ("title", "description", "priority", "tags")},
        "state": before["state"],
    }
    body["title"] = "Later instructions"
    response = api.client.put(path, json=body, headers=api.headers("manage-only") | current_context)
    assert response.status_code == 200, response.text
    after = api.client.get(path).json()
    assert after == before | {
        "revision": before["revision"] + 1,
        "content": before["content"] | {"title": "Later instructions"},
    }
    assert api.client.get(TASKS + "/occurrences/" + occurrence_id).json() == work
    assert (
        api.client.get(
            TASKS + "/requests/task.definition.update/manage-only", headers=current_context
        ).status_code
        == 200
    )


def test_duplicate_and_changed_body_keep_one_definition_effect_and_the_original_result(api):
    api.user(USER, True)
    definition = create(api)["result"]["definition_id"]
    path = TASKS + "/definitions/" + definition
    body = {
        "expected_revision": 1,
        "title": "One effect",
        "description": "",
        "priority": "normal",
        "tags": [],
        "state": "active",
    }
    headers = api.headers("original-template") | CONTEXT
    first = api.client.put(path, json=body, headers=headers)
    assert first.status_code == 200
    committed = counts(api.store)
    assert api.client.put(path, json=body, headers=headers).json() == first.json()
    changed = api.client.put(path, json=body | {"title": "Wrong replacement"}, headers=headers)
    assert changed.status_code == 409 and changed.json()["code"] == "idempotency_conflict"
    assert counts(api.store) == committed
    assert api.client.get(path).json()["revision"] == 2
    assert (
        api.client.get(
            TASKS + "/requests/task.definition.update/original-template", headers=CONTEXT
        ).json()["result"]
        == first.json()["result"]
    )


def template(api, definition):
    return api.client.get(TASKS + f"/definitions/{definition}/template", headers=CONTEXT)


def test_template_projection_is_a_separate_context_bound_read_without_legacy_shape_change(api):
    api.user(USER, True)
    receipt = create(api, description="Exact\r\n\t<b>plain text</b>")
    definition = receipt["result"]["definition_id"]
    legacy_path = TASKS + "/definitions/" + definition
    legacy = api.client.get(legacy_path).json()
    current = template(api, definition)
    assert current.status_code == 200, current.text
    assert current.json() == {"definition": legacy, "recurring": False, "can_manage": True}
    assert api.client.get(legacy_path).json() == legacy
    path = legacy_path + "/template"
    assert api.client.get(path).status_code == 422
    assert api.client.get(path + "?actor_id=other", headers=CONTEXT).status_code == 422
    assert template(api, "missing").status_code == 404
    assert (
        api.client.get(path, headers={"X-Domus-Context": "v1:other:edge:" + USER}).status_code
        == 403
    )


@pytest.mark.parametrize("kind", ["fixed", "relative"])
def test_current_template_reflects_each_actual_nonretired_schedule(api, kind):
    api.user(USER, True)
    body = material_schedule_body(api, kind, {"title": "Template", "description": "Initial"})
    created = api.client.post(
        TASKS + "/recurrence/creation/" + kind,
        json=body,
        headers=api.headers("scheduled") | CONTEXT,
    )
    assert created.status_code == 200, created.text
    definition = created.json()["result"]["definition_id"]
    current = template(api, definition)
    assert current.status_code == 200 and current.json()["recurring"] is True
    assert current.json()["definition"]["content"]["title"] == "Template"


def test_definition_original_has_its_own_result_and_current_manage_authority(api):
    api.user(USER, True)
    created = create(api, description="Preserve\r\nliteral")
    definition = created["result"]["definition_id"]
    occurrence = created["result"]["occurrence_id"]
    old_work = api.client.get(TASKS + "/occurrences/" + occurrence).json()
    path = TASKS + "/definitions/" + definition
    body = {
        "expected_revision": 1,
        "title": "Later title",
        "description": "Preserve\r\nliteral",
        "priority": "high",
        "tags": [],
        "state": "active",
    }
    response = api.client.put(path, json=body, headers=api.headers("template-edit") | CONTEXT)
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    assert result["definition_id"] == definition and result["revision"] == 2
    assert "occurrence_id" not in result and result["content"]["title"] == "Later title"
    original_path = TASKS + "/requests/task.definition.update/template-edit"
    original = api.client.get(original_path, headers=CONTEXT)
    assert original.status_code == 200, original.text
    assert original.json()["result"] == result
    assert original.json()["action"] == "task.definition.update"
    assert (
        api.client.put(path, json=body, headers=api.headers("template-edit") | CONTEXT).json()
        == response.json()
    )
    assert api.client.get(TASKS + "/occurrences/" + occurrence).json() == old_work
    with api.store.write() as unit:
        member = unit.members.by_user("home", USER)
        unit.members.save(
            replace(
                member,
                exceptions=(PermissionRule(Permission.TASKS_MANAGE, False),),
                revision=member.revision + 1,
            ),
            member.revision,
        )
    current = template(api, definition)
    assert current.status_code == 200 and current.json()["can_manage"] is False
    assert api.client.get(path).status_code == 200
    assert api.client.get(TASKS + "/occurrences/" + occurrence).status_code == 200
    assert api.client.get(original_path, headers=CONTEXT).status_code == 403
    assert (
        api.client.put(path, json=body, headers=api.headers("template-edit") | CONTEXT).status_code
        == 403
    )


def test_rejected_task_read_retires_new_projection_before_definition_discovery(api):
    api.user(USER, True)
    definition = create(api)["result"]["definition_id"]
    with api.store.write() as unit:
        member = unit.members.by_user("home", USER)
        unit.members.save(
            replace(
                member,
                exceptions=(PermissionRule(Permission.TASKS_READ, False),),
                revision=member.revision + 1,
            ),
            member.revision,
        )
    assert template(api, definition).status_code == 403
    assert template(api, "missing").status_code == 403
