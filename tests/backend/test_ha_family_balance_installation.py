"""Verify the HA balance against the protected Family ledger and both transports."""

import json
from contextlib import closing
from dataclasses import replace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from test_family_http import CHILD_USER, timestamp
from test_family_overview import approve, record
from test_family_overview import participation as participation
from test_ha_app_launcher import launch as launch
from test_ha_calendar_installation import ORIGIN, PUBLIC, SUPERVISOR, digest, header, runtime
from test_ha_deadline_installation import PRIVATE
from test_ha_family_points_installation import family_bearer
from test_recurrence_http import USER
from test_rewards_http import MEMBER, catalog, command, make_members, view, work_api
from test_task_commands import counts
from test_task_runtime import api as api

from domus.composition import ha_app, ingress, server
from domus.domain.errors import InvalidInput
from domus.domain.identity import MemberStatus
from domus.domain.storage import Installation
from domus.entrypoints.ha_family_points_http import (
    FAMILY_BALANCE_DIGEST_ENV,
    FAMILY_BALANCE_MEMBER_ENV,
    FAMILY_BALANCE_PATH,
    FAMILY_POINTS_PATH,
    FamilyPointsGrant,
)


def balance_bearer(installation, member="member", seed="a"):
    return (
        f"{installation.instance_id}.{installation.channel}.family-points-balance."
        f"{member}.{seed * 64}"
    )


def _read_balance(client, bearer, amount):
    response = client.get(FAMILY_BALANCE_PATH, headers=header(bearer))
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    assert response.json() == {"posted_minor": amount}


def test_balance_matches_family_after_reservation_delivery_and_reversal(api):
    store = api.store
    make_members(api)
    native = api.mode == "native"
    bearer = balance_bearer(store.installation)
    service = runtime(
        native,
        store.installation,
        store.path,
        None,
        family_balance_grant=FamilyPointsGrant("member", digest(bearer)),
    )
    client = TestClient(service.app, base_url=PRIVATE if native else PUBLIC)

    def assert_posted(amount, reserved):
        api.user(MEMBER)
        before = counts(store)
        assert view(api, MEMBER)["balance"] == {
            "posted_minor": amount,
            "reserved_minor": reserved,
        }
        _read_balance(client, bearer, amount)
        assert counts(store) == before

    with closing(service):
        assert_posted(0, 0)
        offer = catalog(api, cost=125)
        award, reverse = work_api(api)
        completed = award("balance-posted-award", 175)
        assert_posted(175, 0)
        requested = command(
            api,
            MEMBER,
            "request",
            "balance-reward",
            offer_id=offer["offer_id"],
            expected_revision=1,
        )["redemption_id"]
        assert_posted(175, 125)
        api.user(USER, True)
        command(api, USER, "approve", "balance-approve", redemption_id=requested)
        assert_posted(175, 125)
        api.user(USER, True)
        command(api, USER, "deliver", "balance-deliver", redemption_id=requested)
        assert_posted(50, 0)
        reverse("balance-reverse", completed)
        assert_posted(-125, 0)


def test_balance_excludes_points_until_posted(api, participation):
    scenario = participation
    store = api.store
    native = api.mode == "native"
    bearer = balance_bearer(store.installation, "child")
    service = runtime(
        native,
        store.installation,
        store.path,
        None,
        family_balance_grant=FamilyPointsGrant("child", digest(bearer)),
    )
    client = TestClient(service.app, base_url=PRIVATE if native else PUBLIC)
    with closing(service):
        work = record(
            scenario.commands, scenario.clock, "balance-pending", "child", timestamp(2, 10), 175
        )
        _read_balance(client, bearer, 0)
        approve(scenario.commands, scenario.clock, "balance-award", work, timestamp(2, 11))
        _read_balance(client, bearer, 0)
        scenario.worker.tick(lambda: True)
        api.user(CHILD_USER)
        assert view(api, CHILD_USER)["balance"] == {"posted_minor": 175, "reserved_minor": 0}
        _read_balance(client, bearer, 175)


def test_balance_scope_and_rotation_are_independent_of_weekly_points(api):
    make_members(api)
    store = api.store
    installation = store.installation
    native = api.mode == "native"
    weekly = family_bearer(installation, "peer")
    balance = balance_bearer(installation)
    replacement = balance_bearer(installation, seed="b")
    weekly_grant = FamilyPointsGrant("peer", digest(weekly))

    def open_projection(grant):
        return runtime(
            native,
            installation,
            store.path,
            None,
            family_points_grant=weekly_grant,
            family_balance_grant=grant,
        )

    def projection_client(service):
        return TestClient(service.app, base_url=PRIVATE if native else PUBLIC)

    with closing(open_projection(None)) as disabled:
        assert projection_client(disabled).get(FAMILY_BALANCE_PATH).status_code == 404
    with closing(open_projection(FamilyPointsGrant("member", digest(balance)))) as service:
        client = projection_client(service)
        _read_balance(client, balance, 0)
        assert client.get(FAMILY_POINTS_PATH, headers=header(weekly)).json() == {"earned_minor": 0}
        for wrong in (
            balance.replace(".member.", ".peer."),
            balance.replace(".edge.", ".stable."),
            balance.replace(installation.instance_id, str(uuid4())),
            weekly,
        ):
            denied = client.get(FAMILY_BALANCE_PATH, headers=header(wrong))
            assert denied.status_code == 401
            assert denied.json() == {"error": "invalid_family_balance_credential"}
        assert client.get(FAMILY_POINTS_PATH, headers=header(balance)).status_code == 401
        assert client.post(FAMILY_BALANCE_PATH, headers=header(balance)).status_code == 405
        selected = client.get(
            FAMILY_BALANCE_PATH, params={"member_id": "peer"}, headers=header(balance)
        )
        assert selected.status_code == 422
        distinct = "http://native:8099" if native else "http://domus.example"
        untrusted = TestClient(service.app, base_url=distinct, client=("192.0.2.1", 80))
        assert not untrusted.get(FAMILY_BALANCE_PATH, headers=header(balance)).is_success
        with store.write() as unit:
            member = unit.members.get("home", "member")
            unit.members.save(replace(member, revision=2, status=MemberStatus.SUSPENDED), 1)
        state = client.get(FAMILY_BALANCE_PATH, headers=header(balance))
        assert state.status_code == 503 and state.json() == {"error": "family_balance_unavailable"}
        with store.write() as unit:
            unit.members.save(replace(member, revision=3), 2)

    with closing(open_projection(FamilyPointsGrant("member", digest(replacement)))) as rotated:
        client = projection_client(rotated)
        assert client.get(FAMILY_BALANCE_PATH, headers=header(balance)).status_code == 401
        _read_balance(client, replacement, 0)
        assert client.get(FAMILY_POINTS_PATH, headers=header(weekly)).is_success


def test_balance_requires_persistent_secure_origin():
    with pytest.raises(InvalidInput, match="ha_family_balance_requires_persistent_secure_origin"):
        server.create_runtime(
            "https://ha.example",
            PUBLIC,
            str(uuid4()),
            "edge",
            ha_family_balance_grant=FamilyPointsGrant("member", "a" * 64),
        )


def test_app_launcher_accepts_both_independent_family_grants(launch):
    root, calls = launch
    options = root / "options.json"
    entry = {
        "public_origins": [ORIGIN],
        "ha_family_points_member": "weekly-member",
        "ha_family_points_digest": "a" * 64,
        "ha_family_balance_member": "balance-member",
    }
    options.write_text(json.dumps(entry))
    assert ha_app.main(["--channel", "edge"]) == 2 and not calls
    options.write_text(json.dumps({**entry, "ha_family_balance_digest": "b" * 64}))
    assert ha_app.main(["--channel", "edge"]) == 0
    _, arguments, environment = calls[1]
    assert "balance-member" not in arguments and "b" * 64 not in arguments
    assert environment[FAMILY_BALANCE_MEMBER_ENV] == "balance-member"
    assert environment[FAMILY_BALANCE_DIGEST_ENV] == "b" * 64


def test_balance_alone_activates_the_private_listener(monkeypatch, tmp_path):
    installation = Installation(str(uuid4()), "edge")
    bearer = balance_bearer(installation)
    monkeypatch.setenv("SUPERVISOR_TOKEN", SUPERVISOR)
    monkeypatch.setenv(FAMILY_BALANCE_MEMBER_ENV, "member")
    monkeypatch.setenv(FAMILY_BALANCE_DIGEST_ENV, digest(bearer))

    def serve(app):
        response = TestClient(app, base_url=PRIVATE).get(
            FAMILY_BALANCE_PATH, headers=header(bearer)
        )
        assert response.status_code == 503
        assert response.json() == {"error": "family_balance_unavailable"}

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
    assert FAMILY_BALANCE_MEMBER_ENV not in ingress.os.environ
    assert FAMILY_BALANCE_DIGEST_ENV not in ingress.os.environ
