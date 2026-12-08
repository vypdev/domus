"""Free-text units preserve real amounts, source ownership and original commands."""

import sqlite3
from contextlib import closing
from dataclasses import replace

import pytest
from test_activation_compatibility import identity_at
from test_household_commands import Clock
from test_inventory_catalog_http import get, register
from test_inventory_catalog_storage import setup
from test_purchase_sessions import read as sessions
from test_purchase_sessions import selected
from test_recurrence_http import USER
from test_rewards_storage import race
from test_shared_shopping import REQUESTER
from test_shared_shopping import view as shopping_list
from test_shopping_http import command, original, view
from test_task_runtime import api as api

from domus.application.inventory import CatalogAction
from domus.domain.errors import InvalidInput, StorageFailure
from domus.domain.identity import Member, MemberStatus, Permission, PermissionRule, Role
from domus.domain.inventory import BaseUnit
from domus.domain.storage import Receipt
from domus.domain.task_material_values import MaterialQuantity
from domus.entrypoints.inventory_http import AddExtraBody, PurchaseBody, SessionSelectionBody
from domus.infrastructure.owned_storage import open_storage
from domus.infrastructure.sqlite import SQLiteDatabase
from domus.infrastructure.sqlite_activation import SQLiteActivation
from domus.infrastructure.sqlite_restoration import SQLiteRestorations
from domus.infrastructure.sqlite_shopping import SQLiteShopping
from domus.infrastructure.sqlite_snapshots import SQLiteSnapshots


@pytest.mark.parametrize("base_unit", ["gram", "millilitre"])
def test_untracked_partial_receipt_and_cancellation_keep_exact_units_without_stock(api, base_unit):
    api.user(USER, True)
    fields = {
        "product_id": None,
        "name": "Loose goods",
        "quantity": "2.000001",
        "base_unit": base_unit,
    }
    bought = command(api, "buy-unit", "purchase", **fields)
    assert bought.status_code == 200, bought.text
    assert command(api, "buy-unit", "purchase", **fields).json() == bought.json()
    assert original(api, "buy-unit", "purchase").json() == bought.json()
    purchase = bought.json()["result"]["purchase_id"]
    arrival = command(
        api,
        "receive-unit",
        "receive",
        purchase_id=purchase,
        quantity="0.000001",
        expected_revision="1",
    )
    assert arrival.status_code == 200, arrival.text
    receipt = arrival.json()["result"]["receipt_id"]
    row = view(api).json()["purchases"][0]
    assert (
        row["base_unit"],
        row["purchased"],
        row["received"],
        row["remaining"],
        row["pending_stock"],
    ) == (base_unit, "2.000001", "0.000001", "2", "0")
    for action in ("void-receipt", "correct-posted-receipt", "return-receipt"):
        denied = command(
            api,
            "untracked-" + action,
            action,
            purchase_id=purchase,
            receipt_id=receipt,
            reason="No tracked stock",
            expected_revision="2",
        )
        assert denied.json()["code"] == "shopping_receipt_untracked", denied.text
        assert original(api, "untracked-" + action, action).status_code == 404
    cancelled = command(
        api,
        "cancel-unit",
        "cancel-balance",
        purchase_id=purchase,
        reason="Not delivered",
        expected_revision="2",
    )
    assert cancelled.status_code == 200, cancelled.text
    row = view(api).json()["purchases"][0]
    assert (row["base_unit"], row["cancelled"], row["remaining"], row["pending_stock"]) == (
        base_unit,
        "2",
        "0",
        "0",
    )
    assert get(api).json()["products"] == []
    with closing(sqlite3.connect(api.store.path)) as db:
        assert db.execute("SELECT COUNT(*) FROM inventory_movements").fetchone() == (0,)


def test_session_uses_each_durable_extra_unit_and_rejects_an_override_atomically(api):
    api.user(USER, True)
    register(api, "same-name-product", "Fruit", "piece")
    extras = []
    for key, unit, quantity in (("fruit", "gram", "2000"), ("juice", "millilitre", "750.125")):
        saved = command(
            api,
            key,
            "add-extra",
            product_id=None,
            name="Fruit",
            quantity=quantity,
            base_unit=unit,
            note="Keep\r\nthis note 😀",
            priority="high",
        )
        assert saved.status_code == 200, saved.text
        extras.append(saved.json()["result"]["extra_id"])
    rows = shopping_list(api).json()["items"]
    assert [
        (row["product_id"], row["extra_id"], row["base_unit"], row["total"]) for row in rows
    ] == [(None, extras[0], "gram", "2000"), (None, extras[1], "millilitre", "750.125")]
    selected_items = [
        selected(extra=extras[0], quantity="1000.000001"),
        selected(extra=extras[1], quantity="0.000001"),
    ]
    wrong = [selected_items[0], selected_items[1] | {"base_unit": "gram"}]
    rejected = command(api, "unit-session", "record-session", items=wrong)
    assert rejected.status_code == 422, rejected.text
    assert original(api, "unit-session", "record-session").status_code == 404
    assert sessions(api).json()["sessions"] == []
    assert view(api).json()["purchases"] == []
    saved = command(api, "unit-session", "record-session", items=selected_items)
    assert saved.status_code == 200, saved.text
    assert (
        command(api, "unit-session", "record-session", items=selected_items).json() == saved.json()
    )
    assert original(api, "unit-session", "record-session").json() == saved.json()
    detail = sessions(api, "/" + saved.json()["result"]["session_id"]).json()
    assert [(row["base_unit"], row["purchased"]) for row in detail["items"]] == [
        ("gram", "1000.000001"),
        ("millilitre", "0.000001"),
    ]
    changed_presence = [selected_items[0] | {"base_unit": "gram"}, selected_items[1]]
    assert (
        command(api, "unit-session", "record-session", items=changed_presence).json()["code"]
        == "idempotency_conflict"
    )
    assert get(api).json()["products"][0]["recorded"] == "0"


@pytest.mark.parametrize("action", ["purchase", "add-extra"])
def test_legacy_omission_and_explicit_piece_have_distinct_original_fingerprints(api, action):
    api.user(USER, True)
    fields = {"product_id": None, "name": "Legacy pieces", "quantity": "2"}
    legacy = command(api, "legacy-unit", action, **fields)
    assert legacy.status_code == 200, legacy.text
    supplied = fields | {"base_unit": "piece"}
    mismatch = command(api, "legacy-unit", action, **supplied)
    assert mismatch.json()["code"] == "idempotency_conflict", mismatch.text
    assert command(api, "legacy-unit", action, **fields).json() == legacy.json()
    explicit = command(api, "explicit-unit", action, **supplied)
    assert explicit.status_code == 200, explicit.text
    assert command(api, "explicit-unit", action, **supplied).json() == explicit.json()
    assert original(api, "explicit-unit", action).json() == explicit.json()
    for changed in (fields, fields | {"base_unit": "gram"}):
        assert (
            command(api, "explicit-unit", action, **changed).json()["code"]
            == "idempotency_conflict"
        )


@pytest.mark.parametrize("action", ["purchase", "add-extra"])
def test_optional_unit_is_strict_and_selected_product_unit_remains_authoritative(api, action):
    api.user(USER, True)
    product = register(api, "rice-product", "Rice", "gram")
    fields = {"product_id": product, "name": None, "quantity": "0.000001"}
    for index, value in enumerate((None, "kg", "litre", "GRAM", 1, True)):
        rejected = command(api, f"invalid-unit-{index}", action, **fields, base_unit=value)
        assert rejected.status_code == 422, rejected.text
        assert original(api, f"invalid-unit-{index}", action).status_code == 404
    mismatch = command(api, "product-unit", action, **fields, base_unit="millilitre")
    assert mismatch.status_code == 422, mismatch.text
    assert original(api, "product-unit", action).status_code == 404
    saved = command(api, "product-unit", action, **fields, base_unit="gram")
    assert saved.status_code == 200, saved.text
    assert command(api, "product-unit", action, **fields, base_unit="gram").json() == saved.json()
    assert get(api).json()["products"][0]["recorded"] == "0"


def write_facts(path):
    with closing(sqlite3.connect(path)) as connection:
        return {
            name: connection.execute(f'SELECT * FROM "{name}"').fetchall()
            for name in (
                "shopping_purchases",
                "shopping_extras",
                "receipts",
                "audit",
                "outbox",
                "inventory_movements",
            )
        }


@pytest.mark.parametrize("model", [PurchaseBody, AddExtraBody, SessionSelectionBody])
def test_optional_unit_schema_and_serialization_preserve_true_legacy_omission(model):
    fields = {"product_id": None, "quantity": "2"}
    if model is SessionSelectionBody:
        fields["extra_id"] = "extra"
    else:
        fields.update(
            {
                "action": "shopping.purchase" if model is PurchaseBody else "shopping.add-extra",
                "name": "Fruit",
            }
        )
    omitted = model.model_validate(fields)
    assert omitted.model_dump(exclude_unset=True, mode="json") == fields
    explicit = model.model_validate(fields | {"base_unit": "piece"})
    assert explicit.model_dump(exclude_unset=True, mode="json") == fields | {"base_unit": "piece"}
    schema = model.model_json_schema()
    assert "base_unit" not in schema["required"]
    assert schema["properties"]["base_unit"] == {"$ref": "#/$defs/BaseUnit"}


@pytest.mark.parametrize("method", ["purchase", "add_extra"])
@pytest.mark.parametrize("invalid", ["gram", True])
def test_python_command_boundary_rejects_untyped_units_without_consuming_an_original(
    tmp_path, method, invalid
):
    _, store, commands = setup(tmp_path)
    before = write_facts(store.path)
    with pytest.raises(InvalidInput, match="invalid_inventory_unit"):
        getattr(commands, method)(
            "untyped", None, "Fruit", MaterialQuantity("1"), base_unit=invalid
        )
    assert write_facts(store.path) == before


@pytest.mark.parametrize("changed", [False, True])
def test_racing_unit_bearing_writers_keep_one_original_and_one_exact_unit(tmp_path, changed):
    _, store, commands = setup(tmp_path)
    other = replace(commands, transactions=SQLiteDatabase(store.path, store.installation))
    quantity = MaterialQuantity("2.000001")
    second_unit = BaseUnit.MILLILITRE if changed else BaseUnit.GRAM
    outcomes = race(
        lambda: commands.purchase("racing-units", None, "Fruit", quantity, base_unit=BaseUnit.GRAM),
        lambda: other.purchase("racing-units", None, "Fruit", quantity, base_unit=second_unit),
    )
    saved = next(value for value in outcomes if isinstance(value, Receipt))
    assert outcomes.count("idempotency_conflict") == int(changed)
    if not changed:
        assert outcomes == (saved, saved)
    assert other.original(CatalogAction.PURCHASE, "racing-units", commands.actor.current()) == saved
    with store.read() as unit:
        purchase = unit.shopping.purchase("home", saved.result.decode()["purchase_id"])
        assert purchase.base_unit in (BaseUnit.GRAM, second_unit)
        assert purchase.purchased == 2_000_001 and purchase.received == purchase.settled == 0
        assert (
            unit.audit.entries("home")[-1].detail.decode()["base_unit"] == purchase.base_unit.value
        )
    with closing(sqlite3.connect(store.path)) as db:
        assert db.execute("SELECT COUNT(*) FROM shopping_purchases").fetchone() == (1,)
        assert db.execute("SELECT COUNT(*) FROM inventory_movements").fetchone() == (0,)


@pytest.mark.parametrize(
    "method,writer", [("purchase", "add_purchase"), ("add_extra", "add_extra")]
)
def test_late_unit_write_failure_rolls_back_and_same_original_key_remains_available(
    tmp_path, monkeypatch, method, writer
):
    _, store, commands = setup(tmp_path)
    before = write_facts(store.path)
    original_write = getattr(SQLiteShopping, writer)

    def interrupted(self, *args):
        original_write(self, *args)
        raise StorageFailure("unit_interrupted")

    with monkeypatch.context() as patch:
        patch.setattr(SQLiteShopping, writer, interrupted)
        with pytest.raises(StorageFailure, match="unit_interrupted"):
            getattr(commands, method)(
                "interrupted-units",
                None,
                "Fruit",
                MaterialQuantity("0.000001"),
                base_unit=BaseUnit.GRAM,
            )
    assert write_facts(store.path) == before
    saved = getattr(commands, method)(
        "interrupted-units", None, "Fruit", MaterialQuantity("0.000001"), base_unit=BaseUnit.GRAM
    )
    assert (
        getattr(commands, method)(
            "interrupted-units",
            None,
            "Fruit",
            MaterialQuantity("0.000001"),
            base_unit=BaseUnit.GRAM,
        )
        == saved
    )


def test_unit_bearing_request_requires_current_grant_even_for_original_recovery(api):
    with api.store.write() as unit:
        unit.members.save(
            Member(
                "requester",
                "home",
                REQUESTER,
                Role.VIEWER,
                MemberStatus.ACTIVE,
                1,
                (PermissionRule(Permission.SHOPPING_REQUEST, True),),
            ),
            0,
        )
    api.user(REQUESTER)
    fields = {"product_id": None, "name": "Fruit", "quantity": "2000", "base_unit": "gram"}
    saved = command(api, "granted-unit", "add-extra", user=REQUESTER, **fields)
    assert saved.status_code == 200, saved.text
    assert original(api, "granted-unit", "add-extra", REQUESTER).json() == saved.json()
    assert command(api, "no-shop-grant", "purchase", user=REQUESTER, **fields).status_code == 403
    with api.store.write() as unit:
        member = unit.members.get("home", "requester")
        unit.members.save(replace(member, revision=2, exceptions=()), 1)
    before = write_facts(api.store.path)
    assert command(api, "granted-unit", "add-extra", user=REQUESTER, **fields).status_code == 403
    assert (
        command(api, "revoked-new-unit", "add-extra", user=REQUESTER, **fields).status_code == 403
    )
    assert original(api, "granted-unit", "add-extra", REQUESTER).status_code == 403
    assert write_facts(api.store.path) == before


def test_restart_and_actual_activation_keep_unit_facts_and_retire_later_receipts(tmp_path):
    root = tmp_path / "owned"
    root.mkdir(mode=0o700)
    _, store, commands = setup(root)
    identity_at(root, store.installation)
    amount = MaterialQuantity("2.000001")
    bought = commands.purchase("unit-purchase", None, "Fruit", amount, base_unit=BaseUnit.GRAM)
    purchase_id = bought.result.decode()["purchase_id"]
    first = commands.receive_purchase("first-unit-arrival", purchase_id, MaterialQuantity("0.5"), 1)
    extra = commands.add_extra(
        "unit-extra", None, "Juice", MaterialQuantity("750.125"), base_unit=BaseUnit.MILLILITRE
    )
    reopened = replace(commands, transactions=SQLiteDatabase(store.path, store.installation))
    reopened.transactions.initialize(require_existing=True)
    assert (
        reopened.purchase("unit-purchase", None, "Fruit", amount, base_unit=BaseUnit.GRAM) == bought
    )
    before = write_facts(store.path)
    archive, target = tmp_path / "checkpoint", tmp_path / "prepared"
    snapshot = SQLiteSnapshots(store, archive, store.installation, Clock()).create("unit-snapshot")
    assert snapshot.schema_version == 44
    later = commands.receive_purchase(
        "later-unit-arrival", purchase_id, MaterialQuantity("0.25"), 2
    )
    SQLiteRestorations(store, archive, target, store.installation, Clock(), snapshot).prepare(
        "restore-units"
    )
    assert SQLiteActivation(root, store.installation, Clock(), target).activate().state == "active"
    restored = open_storage(root, "edge")
    try:
        recovered = replace(commands, transactions=restored.database)
        assert (
            recovered.purchase("unit-purchase", None, "Fruit", amount, base_unit=BaseUnit.GRAM)
            == bought
        )
        assert (
            recovered.receive_purchase(
                "first-unit-arrival", purchase_id, MaterialQuantity("0.5"), 1
            )
            == first
        )
        historical = recovered.original(
            CatalogAction("shopping.receive"), "later-unit-arrival", commands.actor.current()
        )
        assert historical.historical and historical.operation_id == later.operation_id
        assert (
            recovered.receive_purchase(
                "later-unit-arrival", purchase_id, MaterialQuantity("0.25"), 2
            )
            == historical
        )
        with restored.database.read() as unit:
            purchase = unit.shopping.purchase("home", purchase_id)
            assert (
                purchase.base_unit,
                purchase.purchased,
                purchase.received,
                purchase.settled,
            ) == (BaseUnit.GRAM, 2_000_001, 500_000, 500_000)
            requested = unit.shopping.extra("home", extra.result.decode()["extra_id"])
            assert (requested.base_unit, requested.quantity) == (BaseUnit.MILLILITRE, 750_125_000)
        after = write_facts(restored.database.path)
        for table in ("shopping_purchases", "shopping_extras", "inventory_movements"):
            assert after[table] == before[table]
        recovered.receive_purchase("new-unit-arrival", purchase_id, MaterialQuantity("0.000001"), 2)
        with restored.database.read() as unit:
            assert unit.shopping.purchase("home", purchase_id).received == 500_001
    finally:
        restored.close()
