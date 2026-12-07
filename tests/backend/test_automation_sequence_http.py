"""Exercise the protected sequence transport and its independent request version."""

import json

from test_automation_drafts import read
from test_automation_preview import CONTEXT, USER
from test_task_runtime import api as api

BASE = "/api/v1/automation/sequences"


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
    assert post(path + "/stop", "stop", {"revision": "1"}).status_code == 200
    assert read(api, path).json()["status"] == "cancelled"
