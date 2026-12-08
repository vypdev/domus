"""List identity, ownership, permissions and exact originals through both APIs."""

import sqlite3
from contextlib import closing
from dataclasses import replace

import pytest
from test_activation_compatibility import identity_at
from test_household_commands import Clock
from test_inventory_catalog_http import INVENTORY, OUTSIDER, VIEWER, post, register
from test_inventory_catalog_storage import setup
from test_recurrence_http import USER
from test_rewards_http import member_context
from test_rewards_storage import race
from test_shared_shopping import MANAGER, REQUESTER, attention, queries, sources, view
from test_shopping_http import command, original
from test_task_runtime import api as api

from domus.application.fixed_materialization import MaintenanceScope
from domus.application.inventory import CatalogAction
from domus.application.shopping_list import InstallationShoppingList
from domus.domain.errors import Conflict, DatabaseRejected, InvalidInput, NotFound, StorageFailure
from domus.domain.identity import Member, MemberStatus, Permission, PermissionRule, Role
from domus.domain.shopping_lists import NamedShoppingList, default_shopping_list_id
from domus.domain.storage import Receipt
from domus.domain.task_material_values import MaterialQuantity
from domus.infrastructure.owned_storage import open_storage
from domus.infrastructure.sqlite import SQLiteAudit, SQLiteDatabase
from domus.infrastructure.sqlite_activation import SQLiteActivation
from domus.infrastructure.sqlite_restoration import SQLiteRestorations
from domus.infrastructure.sqlite_snapshots import SQLiteSnapshots


def catalog(api, path="", user=USER, **params):
    return api.client.get(
        INVENTORY + "/shopping-lists" + path, headers=member_context(user), params=params
    )


def create(api, key, label):
    saved = command(api, key, "create-list", label=label)
    assert saved.status_code == 200, saved.text
    return saved.json()["result"]


def extra_request(name="Tea", product_id=None, quantity="1", **fields):
    return {"product_id": product_id, "name": name, "quantity": quantity, **fields}


def test_originals_literal_names_and_optimistic_review_are_atomic(api):
    api.user(USER, True)
    newest = catalog(api).json()
    default = newest["default"]
    assert newest["lists"] == [default] and newest["can_manage"]
    assert default == {
        "list_id": default_shopping_list_id(api.store.installation, "home"),
        "label": "General",
        "revision": "1",
        "created_at": "0",
        "is_default": True,
    }

    label = "\u2002ÉTÉ "
    created = create(api, "create", label)
    assert created["label"] == label and created["revision"] == "1"
    assert (
        command(api, "create", "create-list", label=label).json()
        == original(api, "create", "create-list").json()
    )
    assert (
        command(api, "different", "create-list", label="e\u0301te\u0301").json()["code"]
        == "shopping_list_duplicate"
    )
    assert (
        command(api, "create", "create-list", label="other").json()["code"]
        == "idempotency_conflict"
    )

    path = "/" + created["list_id"]
    rename = {"list_id": created["list_id"], "expected_revision": "1", "expected_label": label}
    for name, updates, code in (
        ("same", {"label": label}, "shopping_list_unchanged"),
        (
            "restored",
            {"label": "Trip", "expected_label": "Another timeline"},
            "shopping_list_revision_conflict",
        ),
        (
            "wrong-revision",
            {"label": "Trip", "expected_revision": "2"},
            "shopping_list_revision_conflict",
        ),
        ("duplicate", {"label": "\u00a0GENERAL"}, "shopping_list_duplicate"),
    ):
        response = command(api, name, "rename-list", **(rename | updates))
        assert response.status_code == 409 and response.json()["code"] == code
        assert original(api, name, "rename-list").status_code == 404
        assert catalog(api, path).json() == created

    saved = command(api, "case", "rename-list", **rename, label="été")
    assert saved.status_code == 200, saved.text
    assert saved.json()["result"] == (created | {"label": "été", "revision": "2"})
    assert command(api, "case", "rename-list", **rename, label="été").json() == saved.json()
    assert original(api, "case", "rename-list").json() == saved.json()
    assert original(api, "create", "create-list").json()["result"] == created
    assert catalog(api, path).json() == saved.json()["result"]
    assert command(
        api,
        "default",
        "rename-list",
        list_id=default["list_id"],
        expected_revision="1",
        expected_label="General",
        label="Daily",
    ).json()["result"] == (default | {"label": "Daily", "revision": "2"})
    with api.store.read() as unit:
        audit = [
            event
            for event in unit.audit.entries("home")
            if event.command.action.startswith("shopping.")
        ]
        assert [event.command.key for event in audit] == ["create", "case", "default"]
        assert audit[1].detail.decode()["expected_label"] == label


@pytest.mark.parametrize(
    "label", ["", " \u00a0\u3000", "a\tb", "a\u007fb", "a\u2028b", "🧼" * 161, 17]
)
def test_invalid_labels_leave_no_original_and_allow_corrected_same_key(api, label):
    api.user(USER, True)
    rejected = command(api, "invalid-label", "create-list", label=label)
    assert rejected.status_code == 422, rejected.text
    assert original(api, "invalid-label", "create-list").status_code == 404
    literal = "\ufeff" + "🧼" * 159
    saved = create(api, "invalid-label", literal)
    assert catalog(api, "/" + saved["list_id"]).json()["label"] == literal


def test_lists_scope_items_sources_and_cursors_without_moving_purchase_supply(api):
    api.user(USER, True)
    product = register(api, "tea", "Tea", "piece")
    default = catalog(api).json()["default"]["list_id"]
    camp = create(api, "camp", "Camping")["list_id"]
    party = create(api, "party", "Tea")["list_id"]
    legacy = command(api, "legacy", "add-extra", **extra_request(None, product))
    data = extra_request(
        None,
        product,
        quantity="2",
        list_id=camp,
        priority="urgent",
        note=" literal\r\n🧼 <i>note</i> ",
    )
    owned = command(api, "named", "add-extra", **data)
    assert owned.status_code == 200, owned.text
    assert set(legacy.json()["result"]) == {"extra_id"}
    assert owned.json()["result"]["list_id"] == camp
    assert command(api, "named", "add-extra", **data).json() == owned.json()
    assert (
        command(api, "named", "add-extra", **(data | {"list_id": party})).json()["code"]
        == "idempotency_conflict"
    )
    assert original(api, "named", "add-extra").json() == owned.json()
    for list_id in ("absent", None, "", 3):
        response = command(api, "invalid-target", "add-extra", **extra_request(list_id=list_id))
        assert response.status_code == (404 if list_id == "absent" else 422), response.text
        assert original(api, "invalid-target", "add-extra").status_code == 404
    assert (
        post(
            api,
            "pantry",
            "configure-replenishment",
            product_id=product,
            minimum="1",
            target="5",
            expected_revision="0",
        ).status_code
        == 200
    )
    for list_id in (camp, party):
        assert (
            command(
                api, "free-" + list_id, "add-extra", **extra_request(list_id=list_id)
            ).status_code
            == 200
        )
    scoped = view(api, list_id=camp, limit=1).json()
    assert scoped["items"][0]["manual"] == "2" and scoped["items"][0]["pantry"] == "0"
    assert scoped["next_cursor"]
    free = view(api, list_id=camp, limit=1, cursor=scoped["next_cursor"]).json()
    assert free["items"][0]["name"] == "Tea" and free["next_cursor"] is None
    for different in (party, default, None):
        wrong_scope = {} if different is None else {"list_id": different}
        assert view(api, cursor=scoped["next_cursor"], limit=1, **wrong_scope).status_code == 422
    assert view(api, list_id="absent").status_code == 404
    assert view(api, list_id="").status_code == 422
    first = view(api, sources(product), list_id=default).json()
    assert (first["item"]["pantry"], first["item"]["manual"]) == ("5", "1")
    default_items = view(api, list_id=default).json()["items"]
    assert default_items == [first["item"]]
    all_sources = view(api, sources(product), limit=1).json()
    assert all_sources["item"]["manual"] == "3" and all_sources["next_cursor"]
    assert (
        view(
            api, sources(product), list_id=camp, limit=1, cursor=all_sources["next_cursor"]
        ).status_code
        == 422
    )
    selected = view(api, sources(product) + "/annotated", list_id=camp).json()
    assert selected["item"]["pantry"] == "0" and selected["item"]["manual"] == "2"
    assert len(selected["sources"]) == 1 and selected["sources"][0]["annotation"] == {
        "note": data["note"],
        "priority": data["priority"],
    }
    assert view(api, list_id=party).json()["items"][0]["extra_id"] != free["items"][0]["extra_id"]

    projection = InstallationShoppingList(
        api.store, MaintenanceScope(api.store.installation, "home")
    )
    before = projection.read().items
    assert attention(api).json()["total"] == len(before) == 3
    bought = command(api, "bought", "purchase", **extra_request(None, product, "5"))
    assert bought.status_code == 200
    purchase_id = bought.json()["result"]["purchase_id"]
    after = projection.read().items
    assert [(item.uid, item.name) for item in after] == [(item.uid, item.name) for item in before]
    assert [item.quantity for item in after] == ["3", "1", "1"]
    assert view(api, sources(product), list_id=camp).json()["item"]["total"] == "2"
    assert (
        command(api, "duplicate-buy", "purchase", **extra_request(None, product)).json()["code"]
        == "shopping_purchase_open"
    )
    received = command(
        api, "receive", "receive", purchase_id=purchase_id, quantity="1", expected_revision="1"
    )
    assert received.status_code == 200
    assert (
        command(
            api,
            "posting",
            "post-receipt",
            purchase_id=purchase_id,
            receipt_id=received.json()["result"]["receipt_id"],
        ).status_code
        == 200
    )
    assert (
        command(
            api,
            "cancel",
            "cancel-balance",
            purchase_id=purchase_id,
            expected_revision="3",
            reason="No more needed on this trip",
        ).status_code
        == 200
    )
    assert view(api, sources(product), list_id=camp).json()["item"]["manual"] == "2"
    assert view(api, sources(product), list_id=default).json()["item"]["manual"] == "1"
    assert view(api, list_id=party).json()["items"][0]["extra_id"] != free["items"][0]["extra_id"]
    assert (
        command(
            api, "clear", "clear-extra", extra_id=owned.json()["result"]["extra_id"]
        ).status_code
        == 200
    )
    assert view(api, sources(product), list_id=camp).json()["sources"] == []
    assert len(view(api, list_id=party).json()["items"]) == 1
    chosen = command(
        api,
        "combined-trip",
        "record-session",
        items=[
            {"product_id": None, "extra_id": free["items"][0]["extra_id"], "quantity": "1"},
            {"product_id": product, "extra_id": None, "quantity": "1"},
        ],
    )
    assert chosen.status_code == 200, chosen.text
    assert view(api, list_id=camp).json()["items"][0]["extra_id"] == free["items"][0]["extra_id"]


def test_catalog_is_bounded_and_authorization_is_current_for_writes_and_originals(api):
    for member_id, user, permission in (
        ("manager", MANAGER, Permission.SHOPPING_MANAGE),
        ("requester", REQUESTER, Permission.SHOPPING_REQUEST),
        ("viewer", VIEWER, None),
    ):
        rules = () if permission is None else (PermissionRule(permission, True),)
        with api.store.write() as unit:
            unit.members.save(
                Member(member_id, "home", user, Role.VIEWER, MemberStatus.ACTIVE, 1, rules), 0
            )
    api.user(USER, True)
    one = create(api, "one", "First")
    two = create(api, "two", "Second")
    api.user(MANAGER)
    catalog_reply = catalog(api, user=MANAGER, limit=1)
    assert catalog_reply.status_code == 200, catalog_reply.text
    first = catalog_reply.json()
    assert first["can_manage"] and first["lists"] == [first["default"]]
    second = catalog(api, user=MANAGER, limit=1, cursor=first["next_cursor"]).json()
    assert second["default"] == first["default"] and second["lists"] == [one]
    last = catalog(api, user=MANAGER, limit=1, cursor=second["next_cursor"]).json()
    assert last["lists"] == [two] and last["next_cursor"] is None
    assert catalog(api, "/" + two["list_id"], user=MANAGER).json() == two
    assert catalog(api, "/missing", user=MANAGER).json()["code"] == "shopping_list_missing"
    assert catalog(api, user=MANAGER, limit=2, cursor=first["next_cursor"]).status_code == 422
    assert command(api, "manager", "create-list", user=MANAGER, label="Third").status_code == 200
    assert (
        command(
            api, "extra", "add-extra", user=MANAGER, **extra_request(list_id=one["list_id"])
        ).status_code
        == 403
    )
    api.user(REQUESTER)
    assert not catalog(api, user=REQUESTER).json()["can_manage"]
    assert catalog(api, user=REQUESTER, limit=1, cursor=first["next_cursor"]).status_code == 422
    assert command(api, "denied", "create-list", user=REQUESTER, label="Denied").status_code == 403
    assert (
        command(
            api, "extra", "add-extra", user=REQUESTER, **extra_request(list_id=one["list_id"])
        ).status_code
        == 200
    )
    api.user(OUTSIDER)
    assert catalog(api, "/" + two["list_id"], user=OUTSIDER).status_code == 403
    assert catalog(api, "/missing", user=OUTSIDER).status_code == 403
    with api.store.write() as unit:
        current = unit.members.get("home", "manager")
        unit.members.save(replace(current, revision=2, exceptions=()), 1)
    api.user(MANAGER)
    assert original(api, "manager", "create-list", MANAGER).status_code == 403
    assert command(api, "manager", "create-list", user=MANAGER, label="Third").status_code == 403
    assert catalog(api, user=MANAGER, limit=1, cursor=first["next_cursor"]).status_code == 422


def test_concurrent_name_and_revision_writes_have_one_winner(tmp_path):
    _, store, commands = setup(tmp_path)
    other = replace(commands, transactions=SQLiteDatabase(store.path, store.installation))
    result = race(
        lambda: commands.create_shopping_list("one", " Cooking"),
        lambda: other.create_shopping_list("two", "COOKING"),
    )
    winner = next(value for value in result if isinstance(value, Receipt)).result.decode()
    assert result.count("shopping_list_duplicate") == 1
    values = winner["list_id"], 1, winner["label"]
    renames = race(
        lambda: commands.rename_shopping_list("a", *values, "Travel"),
        lambda: other.rename_shopping_list("b", *values, "Menu"),
    )
    assert renames.count("shopping_list_revision_conflict") == 1
    other.transactions.initialize(require_existing=True)
    assert queries(other).named_shopping_list(winner["list_id"]).revision == "2"


def test_late_write_failure_rolls_back_label_and_operation(tmp_path, monkeypatch):
    _, store, commands = setup(tmp_path)
    original = commands.create_shopping_list("new", "Camping").result.decode()
    values = original["list_id"], 1, original["label"], "Holiday"
    with monkeypatch.context() as patch:

        def fail(*_args):
            raise StorageFailure("injected_audit_failure")

        patch.setattr(SQLiteAudit, "append", fail)
        with pytest.raises(StorageFailure, match="injected_audit_failure"):
            commands.rename_shopping_list("rename", *values)
    assert queries(commands).named_shopping_list(original["list_id"]).label == "Camping"
    committed = commands.rename_shopping_list("rename", *values)
    assert (
        commands.original(CatalogAction.RENAME_LIST, "rename", commands.actor.current())
        == committed
    )
    with store.read() as unit:
        assert [event.command.key for event in unit.audit.entries("home")][-2:] == ["new", "rename"]


@pytest.mark.parametrize(
    "corruption",
    [
        "DELETE FROM shopping_lists WHERE is_default=1",
        "UPDATE shopping_lists SET list_id='replaced-default' WHERE is_default=1",
        "UPDATE shopping_lists SET label_key='incorrect' WHERE is_default=0",
        "UPDATE shopping_lists SET label=char(9) WHERE is_default=0",
        "UPDATE shopping_lists SET created_at=1 WHERE is_default=1",
        "PRAGMA ignore_check_constraints=ON; "
        "UPDATE shopping_lists SET is_default=2 WHERE is_default=0",
        "UPDATE shopping_extras SET list_id='invalid-owner'",
    ],
)
def test_startup_rejects_missing_or_corrupt_list_ownership(tmp_path, corruption):
    _, store, commands = setup(tmp_path)
    named = commands.create_shopping_list("new", "Camping").result.decode()["list_id"]
    commands.add_extra("extra", None, "Kettle", MaterialQuantity("1"), list_id=named)
    with closing(sqlite3.connect(store.path, autocommit=True)) as db:
        db.executescript(corruption)
    with pytest.raises(DatabaseRejected, match="invalid_database"):
        store.initialize(require_existing=True)


def test_sqlite_record_and_rename_guards(tmp_path):
    root = tmp_path / "owned"
    root.mkdir(mode=0o700)
    _, store, commands = setup(root)
    saved = commands.create_shopping_list("new", "Camping").result.decode()
    with pytest.raises(InvalidInput, match="invalid_shopping_list_role"):
        NamedShoppingList("valid", "Camp", 1, 0, is_default=1)
    with store.write() as unit:
        record = unit.shopping_lists.get("home", saved["list_id"])
        stale = record.rename("Travel", 1, "Camping")
        unit.shopping_lists.rename("home", record, stale)
        with pytest.raises(Conflict, match="shopping_list_revision_conflict"):
            unit.shopping_lists.rename("home", record, stale)
        assert unit.shopping_lists.get("foreign", record.list_id) is None
    identity_at(root, store.installation)
    snapshots = SQLiteSnapshots(store, tmp_path / "snapshot", store.installation, Clock())
    snapshot = snapshots.create("named-lists")
    assert snapshot.schema_version == 43 and snapshots.inspect() == snapshot


def test_unexpected_sqlite_constraint_cannot_masquerade_as_a_duplicate_name(tmp_path):
    _, store, commands = setup(tmp_path)
    chosen = commands.create_shopping_list("create", "Camping").result.decode()
    with store.write() as unit:
        current = unit.shopping_lists.get("home", chosen["list_id"])
        drafted = current.rename("Travel", 1, "Camping")
        unit.shopping_lists.connection.execute(
            "CREATE TEMP TRIGGER fail_shopping_rename BEFORE UPDATE ON shopping_lists "
            "BEGIN SELECT RAISE(ABORT, 'fixture constraint'); END"
        )
        with pytest.raises(sqlite3.IntegrityError, match="fixture constraint") as failed:
            unit.shopping_lists.rename("home", current, drafted)
        assert failed.value.sqlite_errorcode == sqlite3.SQLITE_CONSTRAINT_TRIGGER
        assert unit.shopping_lists.get("home", chosen["list_id"]) == current


def test_restored_snapshot_preserves_list_history_and_never_resurrects_later_ownership(tmp_path):
    root = tmp_path / "owned"
    root.mkdir(mode=0o700)
    _, store, commands = setup(root)
    installation = store.installation
    identity_at(root, installation)
    first = commands.create_shopping_list("first", "Camping").result.decode()
    before = commands.add_extra(
        "first-extra", None, "Kettle", MaterialQuantity("1"), list_id=first["list_id"]
    )
    snapshot, prepared = tmp_path / "archive", tmp_path / "prepared"
    protected = SQLiteSnapshots(store, snapshot, installation, Clock()).create("named-lists")
    named = commands.create_shopping_list("later", "Party").result.decode()
    after = commands.add_extra(
        "later-extra", None, "Kettle", MaterialQuantity("3"), list_id=named["list_id"]
    )
    commands.rename_shopping_list("rename", first["list_id"], 1, "Camping", "Trip")
    SQLiteRestorations(store, snapshot, prepared, installation, Clock(), protected).prepare(
        "restore"
    )
    assert SQLiteActivation(root, installation, Clock(), prepared).activate().state == "active"
    restored = open_storage(root, "edge")
    try:
        recovered = replace(commands, transactions=restored.database)
        actor = recovered.actor.current()
        assert recovered.original(CatalogAction.ADD_EXTRA, "first-extra", actor) == before
        retained = recovered.original(CatalogAction.ADD_EXTRA, "later-extra", actor)
        assert retained.result == after.result and retained.archived_by
        assert (
            recovered.add_extra(
                "later-extra", None, "Kettle", MaterialQuantity("3"), list_id=named["list_id"]
            )
            == retained
        )
        with pytest.raises(NotFound, match="shopping_list_missing"):
            queries(recovered).named_shopping_list(named["list_id"])
        with pytest.raises(NotFound, match="shopping_list_missing"):
            recovered.add_extra(
                "new-after-restore", None, "Kettle", MaterialQuantity("3"), list_id=named["list_id"]
            )
        assert queries(recovered).named_shopping_list(first["list_id"]).label == "Camping"
        [item] = queries(recovered).shopping_list(limit=25, cursor=None).items
        assert item.extra_id == before.result.decode()["extra_id"]
    finally:
        restored.close()
