"""Exercise the bounded attention read through both installation transports."""

import json
from contextlib import closing
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from test_ha_app_launcher import launch as launch
from test_ha_calendar_installation import ORIGIN, PUBLIC, SUPERVISOR, digest, header, runtime
from test_ha_deadline_installation import PRIVATE
from test_inventory_catalog_http import post, register
from test_recurrence_http import USER
from test_stock_attention import configure, reserve
from test_stock_attention import read as stock_attention
from test_task_commands import counts
from test_task_overview import OVERVIEW, millis
from test_task_runtime import api as api
from test_tasks import definition

from domus.composition import ha_app, ingress, server
from domus.domain.errors import InvalidInput
from domus.domain.storage import Installation
from domus.domain.task_values import OccurrenceState, TaskRules
from domus.domain.tasks import HouseholdTaskPolicy
from domus.entrypoints.ha_attention_http import ATTENTION_DIGEST_ENV, ATTENTION_PATH
from domus.entrypoints.ha_deadline_http import DEADLINE_PATH
from domus.entrypoints.ha_stock_http import STOCK_PATH
from domus.infrastructure.application_runtime import SystemClock


def bearer(installation, seed="a"):
    return f"{installation.instance_id}.{installation.channel}.attention.{seed * 64}"


def read(client, token):
    response = client.get(ATTENTION_PATH, headers=header(token))
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    return response.json()


def test_attention_tracks_existing_deadline_and_pantry_rules(api, monkeypatch):
    api.user(USER, True)
    now = millis(2026, 3, 29, 21, 59)
    monkeypatch.setattr(SystemClock, "now", lambda _: now)
    store = api.store
    native = api.mode == "native"
    token = bearer(store.installation)
    service = runtime(
        native, store.installation, store.path, None, attention_fingerprint=digest(token)
    )
    client = TestClient(service.app, base_url=PRIVATE if native else PUBLIC)

    def assert_reasons(*reasons):
        before = counts(store)
        overview = api.client.get(OVERVIEW)
        pantry = stock_attention(api)
        assert overview.is_success and pantry.is_success
        assert bool(overview.json()["overdue"]["total"]) == ("overdue_tasks" in reasons)
        assert bool(pantry.json()["total"]) == ("low_stock_products" in reasons)
        assert read(client, token) == {"reasons": list(reasons)}
        assert counts(store) == before

    with closing(service):
        assert_reasons()
        task = definition()
        with store.write() as unit:
            unit.tasks.save_policy(HouseholdTaskPolicy("home", TaskRules()), 0)
            unit.tasks.save_definition(task, 0)
            item = task.new_occurrence("private-attention-task", 20, due_at=now)
            unit.tasks.save_occurrence(item, 0)
        product = register(api, "attention-product", "Private paper filters", "piece")
        configure(api, product, "attention-minimum")
        assert post(api, "initial-intake", "intake", product_id=product, quantity="2").is_success
        assert_reasons()
        now += 1
        assert_reasons("overdue_tasks")
        reserve(api, product)
        assert_reasons("overdue_tasks", "low_stock_products")
        with store.write() as unit:
            unit.tasks.save_occurrence(item.transition(OccurrenceState.CANCELLED, "Withdrawn"), 1)
        assert_reasons("low_stock_products")
        assert post(api, "more-stock", "intake", product_id=product, quantity="1").is_success
        assert_reasons()


def test_attention_requires_its_own_grant_and_supports_rotation(api):
    store = api.store
    installation = store.installation
    native = api.mode == "native"
    token = bearer(installation)
    rotated = bearer(installation, "b")
    deadlines = token.replace(".attention.", ".deadlines.")
    stock = token.replace(".attention.", ".stock.")

    def open_projection(candidate):
        return runtime(
            native,
            installation,
            store.path,
            None,
            deadline_fingerprint=digest(deadlines),
            stock_fingerprint=digest(stock),
            attention_fingerprint=None if candidate is None else digest(candidate),
        )

    def client(service):
        return TestClient(service.app, base_url=PRIVATE if native else PUBLIC)

    with closing(open_projection(None)) as disabled:
        assert client(disabled).get(ATTENTION_PATH, headers=header(token)).status_code == 404
    with closing(open_projection(token)) as active:
        reader = client(active)
        assert read(reader, token) == {"reasons": []}
        for wrong in (
            "",
            SUPERVISOR,
            deadlines,
            stock,
            rotated,
            token.replace(".edge.", ".stable."),
            token.replace(installation.instance_id, str(uuid4())),
        ):
            denied = reader.get(ATTENTION_PATH, headers=header(wrong))
            assert denied.status_code == 401
            assert denied.json() == {"error": "invalid_attention_credential"}
        assert reader.get(DEADLINE_PATH, headers=header(token)).status_code == 401
        assert reader.get(STOCK_PATH, headers=header(token)).status_code == 401
        assert reader.post(ATTENTION_PATH, headers=header(token)).status_code == 405
        assert (
            reader.get(ATTENTION_PATH, params={"scope": "home"}, headers=header(token)).status_code
            == 422
        )
        too_many = {**header(token), **{f"X-Extra-{n}": "x" for n in range(32)}}
        assert reader.get(ATTENTION_PATH, headers=too_many).status_code == 422
        distinct = "http://native:8099" if native else "http://domus.example"
        outside = TestClient(active.app, base_url=distinct, client=("192.0.2.1", 80))
        assert not outside.get(ATTENTION_PATH, headers=header(token)).is_success
    with closing(open_projection(rotated)) as updated:
        reader = client(updated)
        assert reader.get(ATTENTION_PATH, headers=header(token)).status_code == 401
        assert read(reader, rotated) == {"reasons": []}
        assert reader.get(DEADLINE_PATH, headers=header(deadlines)).is_success
        assert reader.get(STOCK_PATH, headers=header(stock)).is_success


def test_standalone_attention_requires_secure_persistent_configuration(tmp_path):
    identity = str(uuid4())
    with pytest.raises(InvalidInput, match="ha_attention_requires_persistent_secure_origin"):
        server.create_runtime(
            "https://ha.example", PUBLIC, identity, "edge", ha_attention_digest="a" * 64
        )
    with pytest.raises(InvalidInput, match="invalid_ha_attention_digest"):
        runtime(
            False,
            Installation(identity, "edge"),
            tmp_path / "invalid.sqlite3",
            None,
            attention_fingerprint="invalid",
        )


def test_attention_launcher_accepts_only_valid_digest(launch, capsys):
    root, calls = launch
    options = root / "options.json"
    value = {"public_origins": [ORIGIN], "ha_attention_digest": 42}
    options.write_text(json.dumps(value))
    assert ha_app.main(["--channel", "edge"]) == 2 and not calls
    assert "42" not in capsys.readouterr().err
    value["ha_attention_digest"] = "a" * 64
    options.write_text(json.dumps(value))
    assert ha_app.main(["--channel", "edge"]) == 0
    _, arguments, environment = calls[1]
    assert value["ha_attention_digest"] not in arguments
    assert environment[ATTENTION_DIGEST_ENV] == value["ha_attention_digest"]


def test_attention_alone_activates_private_listener(monkeypatch, tmp_path):
    installation = Installation(str(uuid4()), "edge")
    token = bearer(installation)
    monkeypatch.setenv("SUPERVISOR_TOKEN", SUPERVISOR)
    monkeypatch.setenv(ATTENTION_DIGEST_ENV, digest(token))

    def serve(app):
        response = TestClient(app, base_url=PRIVATE).get(ATTENTION_PATH, headers=header(token))
        assert response.status_code == 503
        assert response.json() == {"error": "attention_unavailable"}

    monkeypatch.setattr(ingress, "_serve_ha_projections", serve)
    result = ingress.main(
        [
            "--channel",
            "edge",
            "--instance-id",
            installation.instance_id,
            "--database",
            str(tmp_path / "empty.sqlite3"),
            "--public-origin",
            ORIGIN,
        ]
    )
    assert result == 0 and ATTENTION_DIGEST_ENV not in ingress.os.environ
