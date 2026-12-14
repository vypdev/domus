"""Exercise the protected sequence transport and its independent request version."""

import json
from dataclasses import replace

from test_automation_drafts import read
from test_automation_preview import CONTEXT, USER, snapshot
from test_inventory_catalog_http import post as inventory_post
from test_inventory_catalog_http import register
from test_shared_shopping import sources, view
from test_shopping_http import command
from test_task_http import checked, create
from test_task_runtime import api as api

from domus.domain.identity import Member, MemberStatus, Permission, PermissionRule, Role

BASE = "/api/v1/automation/sequences"


def test_conditional_choice_http_preview_save_and_trace_both_paths(api):
    api.user(USER, True)
    product = register(api, "soap", "Soap", "piece")
    minimum = inventory_post(
        api,
        "minimum",
        "configure-replenishment",
        product_id=product,
        minimum="2",
        target="4",
        expected_revision="0",
    )
    assert minimum.status_code == 200, minimum.text
    choice = {
        "kind": "condition.choose",
        "condition": {"kind": "stock_below_minimum", "product_id": product},
        "matching": [{"kind": "task.create", "title": "Buy soap"}],
        "otherwise": [{"kind": "task.create", "title": "Check soap"}],
    }
    plan = {
        "version": 6,
        "trigger": {"kind": "manual"},
        "condition": None,
        "steps": [choice, {"kind": "task.create", "title": "Store soap"}],
    }

    def post(path, key, payload):
        return api.client.post(path, json=payload, headers=api.headers(key) | CONTEXT)

    before = snapshot(api)
    preview = post(BASE + "/preview", "preview", plan)
    assert preview.status_code == 200, preview.text
    assert preview.json()["choice_matched"] is True
    assert preview.json()["matched"] is True
    assert snapshot(api) == before
    for bad in (
        plan | {"version": 5},
        plan | {"steps": [choice | {"matching": []}]},
        plan | {"steps": [choice | {"matching": [choice]}]},
        plan | {"steps": [choice | {"script": "run()"}]},
    ):
        assert post(BASE + "/preview", "bad-preview", bad).status_code == 422

    saved = post(BASE, "save", plan | {"rule_id": None, "expected_revision": "0"})
    assert saved.status_code == 200, saved.text
    rule_id = saved.json()["result"]["rule_id"]
    route = BASE + "/" + rule_id
    draft = read(api, route).json()["draft"]
    assert draft["steps"] == 3 and json.loads(draft["plan"]) == plan
    assert (
        post(
            route + "/commands/enable",
            "enable",
            {"revision": "1", "expected_control_revision": "0"},
        ).status_code
        == 200
    )

    def run(key, chosen):
        admitted = post(
            route + "/commands/admit", key, {"revision": "1", "expected_control_revision": "1"}
        )
        assert admitted.status_code == 200, admitted.text
        run_id = admitted.json()["result"]["run_id"]
        for _ in range(5):
            api.runtime.automation_worker._tick(lambda: True)
        detail = read(api, BASE + "/runs/" + run_id).json()
        assert detail["status"] == "completed", detail
        assert detail["choice_matched"] is chosen
        assert detail["chosen_path"] == ("matching" if chosen else "otherwise")
        assert detail["skipped_steps"] == 1
        assert [item["index"] for item in detail["results"]] == ([1, 3] if chosen else [2, 3])
        assert len(detail["available_tasks"]) == 2
        assert read(api, route + "/runs").json()["runs"][0]["chosen_path"] in (
            "matching",
            "otherwise",
        )
        return run_id

    first_id = run("first", True)
    intake = inventory_post(api, "intake", "intake", product_id=product, quantity="4")
    assert intake.status_code == 200, intake.text
    assert post(BASE + "/preview", "preview-after", plan).json()["choice_matched"] is False
    run("second", False)
    api.user("b" * 32, False)
    assert read(api, BASE + "/runs/" + first_id).status_code == 403
    assert read(api, route + "/runs").status_code == 403
    api.user(USER, True)
    with api.store.write() as unit:
        member = unit.members.by_user("home", USER)
        unit.members.save(
            replace(
                member,
                revision=member.revision + 1,
                exceptions=(PermissionRule(Permission.TASKS_READ, False),),
            ),
            member.revision,
        )
    restricted = read(api, BASE + "/runs/" + first_id).json()
    assert restricted["available_tasks"] == []
    assert all(item["task_occurrence_id"] is None for item in restricted["results"])


def test_shopping_sequence_uses_the_named_list_and_keeps_each_origin(api):
    api.user(USER, True)
    product = register(api, "flour", "Flour", "gram")
    named = command(api, "list", "create-list", label="Baking")
    assert named.status_code == 200, named.text
    list_id = named.json()["result"]["list_id"]
    manual = command(
        api,
        "manual-extra",
        "add-extra",
        product_id=product,
        name=None,
        quantity="10.25",
        list_id=list_id,
    )
    assert manual.status_code == 200, manual.text
    action = {
        "kind": "shopping.add-extra",
        "product_id": product,
        "list_id": list_id,
        "base_unit": "gram",
        "quantity": "500.5",
    }
    plan = {"version": 5, "trigger": {"kind": "manual"}, "condition": None, "steps": [action]}

    def post(path, key, payload):
        return api.client.post(path, json=payload, headers=api.headers(key) | CONTEXT)

    preview = post(BASE + "/preview", "preview", plan)
    assert preview.status_code == 200, preview.text
    wrong_version = post(BASE + "/preview", "bad-version", plan | {"version": 3})
    assert wrong_version.status_code == 422
    saved = post(BASE, "save", plan | {"rule_id": None, "expected_revision": "0"})
    assert saved.status_code == 200, saved.text
    rule_id = saved.json()["result"]["rule_id"]
    route = BASE + "/" + rule_id
    initial = {"revision": "1", "expected_control_revision": "0"}
    granted = post(route + "/commands/enable", "enable", initial)
    assert granted.status_code == 200, granted.text
    assert read(api, route).json()["may_grant_shopping"] is True
    admitted = post(
        route + "/commands/admit", "admit", initial | {"expected_control_revision": "1"}
    )
    assert admitted.status_code == 200, admitted.text
    run_id = admitted.json()["result"]["run_id"]
    worker = api.runtime.automation_worker
    for _ in range(3):
        worker._tick(lambda: True)
    finished = read(api, BASE + "/runs/" + run_id).json()
    assert finished["status"] == "completed", finished
    effect = finished["results"][0]["shopping"]
    assert (effect["list_id"], effect["product_id"]) == (list_id, product)
    with api.store.read() as unit:
        extra = unit.shopping.extra("home", effect["extra_id"])
        assert extra.member_id is None and extra.automation.run_id == run_id
        assert extra.automation.rule_id == rule_id and extra.automation.step_index == 0
        assert (
            unit.inventory.balance("home", unit.inventory.product("home", product).reference_id)
            == 0
        )
    shopping = view(api, sources(product), list_id=list_id).json()
    assert shopping["item"]["total"] == "510.75"
    origins = {source["origin_id"]: source["attribution"] for source in shopping["sources"]}
    assert origins[effect["extra_id"]]["kind"] == "automation"
    assert origins[manual.json()["result"]["extra_id"]]["member_id"]
    purchase = command(
        api, "buy", "purchase", product_id=product, name=None, quantity="200.25", base_unit="gram"
    )
    assert purchase.status_code == 200, purchase.text
    with api.store.read() as unit:
        assert unit.shopping.outstanding("home", product) == 200_250_000
        assert (
            unit.inventory.balance("home", unit.inventory.product("home", product).reference_id)
            == 0
        )
    assert view(api, sources(product), list_id=list_id).json()["item"]["total"] == "510.75"
    assert command(api, "clear-auto", "clear-extra", extra_id=effect["extra_id"]).status_code == 200
    assert view(api, sources(product), list_id=list_id).json()["item"]["total"] == "10.25"


def test_sequence_writes_and_bounded_reads_through_the_composed_server(api):
    api.user(USER, True)
    plan = {
        "version": 3,
        "trigger": {"kind": "manual"},
        "condition": None,
        "steps": [{"kind": "task.create", "title": "First"}, {"kind": "wait", "seconds": 0}],
    }

    def post(path, key, payload):
        return api.client.post(path, json=payload, headers=api.headers(key) | CONTEXT)

    preview = post(BASE + "/preview", "preview", plan)
    assert preview.status_code == 200 and preview.json()["matched"] is True
    fields = plan | {"rule_id": None, "expected_revision": "0"}
    rejected = post(BASE, "bad", fields | {"version": 3.0})
    assert rejected.status_code == 422
    saved = post(BASE, "save", fields)
    assert saved.status_code == 200, saved.text
    rule_id = saved.json()["result"]["rule_id"]
    route = BASE + "/" + rule_id
    view = read(api, route).json()
    assert json.loads(view["draft"]["plan"]) == plan
    assert view["control"] is None
    assert view["may_admit_manual"] is False
    assert read(api, BASE, params={"limit": "1"}).json()["drafts"][0]["steps"] == 2
    request = {"revision": "1", "expected_control_revision": "0"}
    assert post(route + "/commands/enable", "enable", request).status_code == 200
    assert read(api, route).json()["may_admit_manual"] is True
    response = post(
        route + "/commands/admit", "admit", request | {"expected_control_revision": "1"}
    )
    assert response.status_code == 200, response.text
    run_id = response.json()["result"]["run_id"]
    original = read(api, BASE + "/requests/automation.sequence.admit/admit")
    assert original.json() == response.json()
    assert read(api, route + "/runs", params={"limit": "1"}).json()["runs"][0]["run_id"] == run_id
    path = BASE + "/runs/" + run_id
    detail = read(api, path).json()
    assert detail["status"] == "queued" and json.loads(detail["plan"]) == plan
    worker = api.runtime.automation_worker
    worker._tick(lambda: True)
    worker._tick(lambda: True)
    detail = read(api, path).json()
    (created,) = detail["results"]
    assert created["task_operation_id"]
    assert detail["available_tasks"] == [created["task_occurrence_id"]]
    with api.store.write() as unit:
        member = unit.members.by_user("home", USER)
        unit.members.save(
            replace(
                member,
                revision=member.revision + 1,
                exceptions=(PermissionRule(Permission.TASKS_READ, False),),
            ),
            member.revision,
        )
    restricted = read(api, path).json()
    assert restricted["available_tasks"] == []
    assert restricted["results"] == [created | {"task_occurrence_id": None}]
    assert post(path + "/stop", "stop", {"revision": detail["revision"]}).status_code == 200
    assert read(api, path).json()["status"] == "cancelled"


def test_approval_sequence_authors_and_verifiers_use_both_business_compositions(api):
    api.user(USER, True)
    task = create(api, title="Clean filters")["result"]
    definition, occurrence = task["definition_id"], task["occurrence_id"]
    with api.store.write() as unit:
        unit.members.save(
            Member("restricted", "home", "b" * 32, Role.RESTRICTED, MemberStatus.ACTIVE, 1),
            0,
        )
    definitions = api.client.get("/api/v1/tasks/definitions").json()["items"]
    assert definitions[0]["definition_id"] == definition
    plan = {
        "version": 4,
        "trigger": {"kind": "task.approved", "definition_id": definition},
        "condition": None,
        "steps": [{"kind": "task.create", "title": "Check the filters"}],
    }

    def post(path, key, payload):
        return api.client.post(path, json=payload, headers=api.headers(key) | CONTEXT)

    assert post(BASE + "/preview", "preview-old-version", plan | {"version": 3}).status_code == 422
    daily = {"kind": "daily", "time": "07:15"}
    assert (
        post(BASE + "/preview", "preview-invalid-daily", plan | {"trigger": daily}).status_code
        == 422
    )
    assert (
        post(BASE + "/preview", "preview-daily", plan | {"version": 3, "trigger": daily}).json()[
            "matched"
        ]
        is True
    )
    assert post(BASE + "/preview", "preview", plan).json()["matched"] is True
    saved = post(BASE, "save", plan | {"rule_id": None, "expected_revision": "0"})
    assert saved.status_code == 200, saved.text
    rule = saved.json()["result"]["rule_id"]
    route = BASE + "/" + rule
    assert read(api, route).json()["approval_title"] == "Clean filters"
    assert (
        post(
            route + "/commands/enable",
            "enable",
            {"revision": "1", "expected_control_revision": "0"},
        ).status_code
        == 200
    )
    assert read(api, route).json()["active_trigger"] == "task.approved"
    source = "/occurrences/" + occurrence
    done = checked(
        api,
        "post",
        source + "/complete",
        {"expected_revision": 1, "performer_ids": ["restricted"], "performed_at": 90},
        "complete",
    )
    cycle = done["result"]["cycle"]
    assert cycle["verification"] == "pending"
    worker = api.runtime.automation_worker
    worker._tick(lambda: True)
    assert read(api, route + "/runs").json()["runs"] == []
    checked(
        api,
        "post",
        source + "/verify",
        {"expected_revision": 2, "cycle_id": cycle["cycle_id"], "decision": "approved"},
        "approve",
    )
    checked(
        api,
        "post",
        source + "/reopen",
        {"expected_revision": 3, "cycle_id": cycle["cycle_id"], "reason": "Repeat"},
        "reopen",
    )
    worker._tick(lambda: True)
    (run,) = read(api, route + "/runs").json()["runs"]
    assert run["approval_reopened"] is True and run["status"] == "no_action"
    path = BASE + "/runs/" + run["run_id"]
    details = read(api, path).json()
    assert details["source_task_id"] == occurrence and details["results"] == []
    assert json.loads(details["plan"]) == plan
    with api.store.write() as unit:
        author = unit.members.by_user("home", USER)
        unit.members.save(
            replace(
                author,
                revision=author.revision + 1,
                exceptions=(PermissionRule(Permission.TASKS_READ, False),),
            ),
            author.revision,
        )
    assert read(api, path).json()["source_task_id"] is None
    assert read(api, route).json()["approval_title"] is None
