"""Verify the Family sensor projection against real ledgers and both compositions."""

import json
from dataclasses import replace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from test_family_http import CHILD_USER, timestamp
from test_family_overview import approve, overview, record
from test_family_overview import participation as participation
from test_ha_app_launcher import launch as launch
from test_ha_calendar_installation import (
    ORIGIN,
    PUBLIC,
    SUPERVISOR,
    bearer,
    digest,
    header,
    runtime,
)
from test_ha_deadline_installation import PRIVATE
from test_task_commands import counts
from test_task_runtime import api as api

from domus.application.task_requests import ReopenTask
from domus.composition import ha_app, ingress, server
from domus.domain.errors import InvalidInput
from domus.domain.identity import MemberStatus
from domus.domain.storage import Installation
from domus.entrypoints.ha_calendar_http import CALENDAR_PATH
from domus.entrypoints.ha_family_points_http import (
    FAMILY_POINTS_DIGEST_ENV,
    FAMILY_POINTS_MEMBER_ENV,
    FAMILY_POINTS_PATH,
    FamilyPointsGrant,
)


def family_bearer(installation, member="child", seed="a"):
    return f"{installation.instance_id}.{installation.channel}.family-points.{member}.{seed * 64}"


def test_weekly_sensor_matches_family_overview_through_posting_and_reversal(api, participation):
    scenario = participation
    store = api.store
    native = api.mode == "native"
    token = family_bearer(store.installation)
    service = runtime(
        native,
        store.installation,
        store.path,
        None,
        family_points_grant=FamilyPointsGrant("child", digest(token)),
    )
    client = TestClient(service.app, base_url=PRIVATE if native else PUBLIC)
    api.user(CHILD_USER)

    def assert_earned(expected):
        before = counts(store)
        response = client.get(FAMILY_POINTS_PATH, headers=header(token))
        assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
        assert response.json() == {"earned_minor": expected}
        assert overview(api)["earned_minor"] == expected
        assert counts(store) == before

    try:
        assert_earned(0)
        work = record(
            scenario.commands, scenario.clock, "sunday", "child", timestamp(31, 21, 50), 175
        )
        scenario.observation.value = timestamp(31, 21, 59)
        assert_earned(0)
        approve(scenario.commands, scenario.clock, "late-approval", work, timestamp(31, 22, 5))
        assert_earned(0)
        scenario.worker.tick(lambda: True)
        assert_earned(175)
        scenario.observation.value = timestamp(31, 22)
        assert_earned(0)

        scenario.clock.value = timestamp(1, 10)
        occurrence, revision, cycle = work
        scenario.commands.reopen(
            "reopen", ReopenTask(occurrence, revision + 1, cycle, "Correct the award")
        )
        scenario.worker.tick(lambda: True)
        scenario.observation.value = timestamp(31, 21, 59)
        assert_earned(0)
        current = record(
            scenario.commands, scenario.clock, "current", "child", timestamp(2, 10), 225
        )
        approve(
            scenario.commands, scenario.clock, "current-approval", current, timestamp(2, 10, 30)
        )
        record(scenario.commands, scenario.clock, "owner", scenario.owner, timestamp(2, 11), 900)
        scenario.worker.tick(lambda: True)
        scenario.observation.value = timestamp(2, 12)
        assert_earned(225)

        with store.write() as unit:
            member = unit.members.get("home", "child")
            unit.members.save(replace(member, revision=2, status=MemberStatus.SUSPENDED), 1)
        unavailable = client.get(FAMILY_POINTS_PATH, headers=header(token))
        assert unavailable.status_code == 503
        assert unavailable.json() == {"error": "family_points_unavailable"}
        with store.write() as unit:
            unit.members.save(replace(member, revision=3), 2)
        assert_earned(225)
    finally:
        service.close()


def test_weekly_sensor_rejects_other_subjects_routes_and_transports(api, participation):
    store = api.store
    native = api.mode == "native"
    installation = store.installation
    token = family_bearer(installation)
    replacement = family_bearer(installation, seed="b")
    calendar = bearer(installation)
    mode = PRIVATE if native else PUBLIC
    for grant, expected in (
        (None, 404),
        (FamilyPointsGrant("child", digest(token)), 200),
        (FamilyPointsGrant("child", digest(replacement)), 401),
        (FamilyPointsGrant("missing", digest(token)), 401),
        (FamilyPointsGrant("missing", digest(family_bearer(installation, "missing"))), 401),
    ):
        service = runtime(
            native, installation, store.path, digest(calendar), family_points_grant=grant
        )
        client = TestClient(service.app, base_url=mode)
        try:
            assert client.get(FAMILY_POINTS_PATH, headers=header(token)).status_code == expected
            if grant is None:
                continue
            if grant.digest == digest(replacement):
                assert client.get(FAMILY_POINTS_PATH, headers=header(replacement)).is_success
            if grant.member_id == "missing":
                missing = family_bearer(installation, "missing")
                missing_read = client.get(FAMILY_POINTS_PATH, headers=header(missing))
                assert missing_read.status_code == (503 if grant.digest == digest(missing) else 401)
            if expected != 200:
                continue
            for wrong in (
                calendar,
                token.replace("family-points.child", "family-points.other"),
                token.replace(".edge.", ".stable."),
                token.replace(installation.instance_id, str(uuid4())),
            ):
                denied = client.get(FAMILY_POINTS_PATH, headers=header(wrong))
                assert denied.status_code == 401
                assert denied.json() == {"error": "invalid_family_points_credential"}
            assert client.get(CALENDAR_PATH, headers=header(token)).status_code == 401
            assert client.post(FAMILY_POINTS_PATH, headers=header(token)).status_code == 405
            for headers, params in (
                (header(token), {"member_id": "other"}),
                ({**header(token), **{f"x-extra-{i}": "x" for i in range(33)}}, {}),
            ):
                rejected = client.get(FAMILY_POINTS_PATH, headers=headers, params=params)
                assert rejected.status_code == 422
            untrusted = (
                TestClient(service.app, base_url="http://native:8099")
                if native
                else TestClient(
                    service.app, base_url="http://domus.example", client=("192.0.2.1", 80)
                )
            )
            assert not untrusted.get(FAMILY_POINTS_PATH, headers=header(token)).is_success
        finally:
            service.close()


def test_weekly_sensor_grant_requires_persistence_and_both_options():
    assert FamilyPointsGrant.optional(None, None) is None
    for member, fingerprint in ((None, "a" * 64), ("child", None)):
        with pytest.raises(InvalidInput, match="incomplete_ha_family_points_grant"):
            FamilyPointsGrant.optional(member, fingerprint)
    with pytest.raises(InvalidInput, match="invalid_identifier"):
        FamilyPointsGrant("invalid ID", "a" * 64)
    with pytest.raises(InvalidInput, match="invalid_ha_family_points_digest"):
        FamilyPointsGrant("child", "invalid")
    with pytest.raises(InvalidInput, match="ha_family_points_requires_persistent_secure_origin"):
        server.create_runtime(
            "https://ha.example",
            PUBLIC,
            str(uuid4()),
            "edge",
            ha_family_points_grant=FamilyPointsGrant("child", "a" * 64),
        )


def test_app_launcher_passes_private_family_sensor_options_only_in_environment(launch):
    root, calls = launch
    options = root / "options.json"
    configuration = {"public_origins": [ORIGIN], "ha_family_points_member": "child"}
    options.write_text(json.dumps(configuration))
    assert ha_app.main(["--channel", "edge"]) == 2 and not calls
    options.write_text(json.dumps({**configuration, "ha_family_points_digest": "a" * 64}))
    assert ha_app.main(["--channel", "edge"]) == 0
    _, arguments, environment = calls[1]
    assert "child" not in arguments and "a" * 64 not in arguments
    assert environment[FAMILY_POINTS_MEMBER_ENV] == "child"
    assert environment[FAMILY_POINTS_DIGEST_ENV] == "a" * 64


def test_family_points_alone_activates_the_private_listener(monkeypatch, tmp_path):
    installation = Installation(str(uuid4()), "edge")
    token = family_bearer(installation)
    monkeypatch.setenv("SUPERVISOR_TOKEN", SUPERVISOR)
    monkeypatch.setenv(FAMILY_POINTS_MEMBER_ENV, "child")
    monkeypatch.setenv(FAMILY_POINTS_DIGEST_ENV, digest(token))

    def serve(app):
        response = TestClient(app, base_url=PRIVATE).get(FAMILY_POINTS_PATH, headers=header(token))
        assert response.status_code == 503
        assert response.json() == {"error": "family_points_unavailable"}

    monkeypatch.setattr(ingress, "_serve_ha_projections", serve)
    assert (
        ingress.main(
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
        == 0
    )
    assert FAMILY_POINTS_MEMBER_ENV not in ingress.os.environ
    assert FAMILY_POINTS_DIGEST_ENV not in ingress.os.environ
