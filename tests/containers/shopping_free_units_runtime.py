"""Execute real migration and unit-bearing recovery inside the installed image."""

import hashlib
import json
import sqlite3
import subprocess
import sys
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

from domus.application.inventory import CatalogAction, InventoryCommands
from domus.domain.errors import Conflict, InvalidInput, StorageFailure
from domus.domain.identity import HumanIdentity
from domus.domain.inventory import BaseUnit
from domus.domain.shopping import SessionSelection
from domus.domain.shopping_annotations import ShoppingAnnotation, ShoppingPriority
from domus.domain.storage import Installation
from domus.domain.task_material_values import MaterialQuantity
from domus.infrastructure import sqlite as adapter
from domus.infrastructure.application_runtime import SecureIdentifiers
from domus.infrastructure.owned_storage import open_storage
from domus.infrastructure.sqlite_activation import SQLiteActivation
from domus.infrastructure.sqlite_restoration import SQLiteRestorations
from domus.infrastructure.sqlite_snapshots import SQLiteSnapshots


class Actor:
    def current(self):
        return HumanIdentity("ha_admin", True, True, False)


class Clock:
    def now(self):
        return 100


def service(store):
    return InventoryCommands(store, Actor(), Clock(), SecureIdentifiers())


def verify_reopened(root, retained, restored):
    with closing(open_storage(root, "edge")) as owned:
        commands = service(owned.database)
        original = commands.original(
            CatalogAction.RECEIVE_PURCHASE, "units-later", Actor().current()
        )
        assert original.operation_id == retained["later_operation"]
        assert original.historical is restored
        assert (
            commands.receive_purchase(
                "units-later", retained["purchase"], MaterialQuantity("0.000001"), 2
            )
            == original
        )
        with owned.database.read() as unit:
            purchase = unit.shopping.purchase("home", retained["purchase"])
            assert purchase.base_unit is BaseUnit.GRAM
            assert purchase.purchased == 1_250_001
            assert purchase.received == purchase.settled == (250_000 if restored else 250_001)
            assert purchase.cancelled == (0 if restored else 1_000_000)
            assert purchase.pending == 0
            assert unit.shopping.extra("home", retained["extra"]).quantity == 2_000_001
        with closing(sqlite3.connect(owned.database.path)) as db:
            assert (
                db.execute("SELECT COUNT(*) FROM inventory_movements").fetchone()[0]
                == retained["movements"]
            )


def exercise(fixtures, version):
    assert adapter.SCHEMA_VERSION == 44
    stem = "v39-shopping-source" if version == 39 else "v20-inventory-history-source"
    source = fixtures / (stem + ".sql")
    if version == 39:
        provenance = json.loads((fixtures / (stem + ".provenance.json")).read_text())
        assert hashlib.sha256(source.read_bytes()).hexdigest() == provenance["fixtureSHA256"]
    with TemporaryDirectory(prefix="shopping-unit-image-") as temporary:
        base = Path(temporary)
        root = base / "root"
        root.mkdir(mode=0o700)
        database = root / "domus.sqlite3"
        with closing(sqlite3.connect(database, autocommit=True)) as db:
            db.executescript(source.read_bytes().decode("utf-8"))
            assert db.execute("PRAGMA user_version").fetchone() == (version,)
            installation = Installation(
                *db.execute("SELECT instance_id,channel FROM installation").fetchone()
            )
            tables = [
                row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")
            ]
            columns = {
                name: [row[1] for row in db.execute(f'PRAGMA table_info("{name}")')]
                for name in tables
            }
            rows = {
                name: sorted(db.execute(f'SELECT * FROM "{name}"').fetchall(), key=repr)
                for name in tables
            }
        database.chmod(0o600)
        store = adapter.SQLiteDatabase(database, installation)
        before = database.read_bytes()
        statements = adapter.SHOPPING_UNIT_STATEMENTS
        try:
            adapter.SHOPPING_UNIT_STATEMENTS = (
                *statements,
                "SELECT nonexistent_unit_migration_column",
            )
            try:
                store.initialize(require_existing=True)
            except StorageFailure:
                pass
            else:
                raise AssertionError("A late rebuild fault did not roll back")
        finally:
            adapter.SHOPPING_UNIT_STATEMENTS = statements
        assert database.read_bytes() == before
        identity = root / "installation.json"
        identity.write_text(
            json.dumps(
                {
                    "schema_version": 1,
                    "instance_id": installation.instance_id,
                    "channel": installation.channel,
                    "state": "ready",
                }
            )
        )
        identity.chmod(0o600)
        with closing(open_storage(root, "edge")) as owned:
            store = owned.database
            with store._connection() as db:
                assert db.execute("PRAGMA user_version").fetchone()[0] == 44
                assert db.execute("PRAGMA foreign_key_check").fetchall() == []
                for name in tables:
                    selected = ",".join('"' + column + '"' for column in columns[name])
                    assert (
                        sorted(
                            (tuple(row) for row in db.execute(f'SELECT {selected} FROM "{name}"')),
                            key=repr,
                        )
                        == rows[name]
                    )
                movements = db.execute("SELECT COUNT(*) FROM inventory_movements").fetchone()[0]
            commands = service(store)
            extras = []
            for key, unit, amount in (
                ("mass", BaseUnit.GRAM, "2.000001"),
                ("volume", BaseUnit.MILLILITRE, "750.125"),
            ):
                saved = commands.add_extra(
                    "units-" + key,
                    None,
                    "Unit " + key,
                    MaterialQuantity(amount),
                    base_unit=unit,
                    annotation=ShoppingAnnotation("One\r\nTwo\t🧼", ShoppingPriority.HIGH),
                )
                extras.append(saved.result.decode()["extra_id"])
            selections = (
                SessionSelection(None, extras[0], MaterialQuantity("1.250001"), BaseUnit.GRAM),
                SessionSelection(None, extras[1], MaterialQuantity("500.125"), BaseUnit.MILLILITRE),
            )
            saved = commands.record_purchase_session("units-session", selections)
            assert commands.record_purchase_session("units-session", selections) == saved
            try:
                commands.record_purchase_session(
                    "units-session",
                    (
                        SessionSelection(None, extras[0], MaterialQuantity("1.250001")),
                        selections[1],
                    ),
                )
            except Conflict as error:
                assert str(error) == "idempotency_conflict"
            else:
                raise AssertionError("Omitting an explicit unit changed an existing request")
            purchase = saved.result.decode()["purchase_ids"][0]
            with store.read() as unit:
                items = unit.shopping.session_items("home", saved.result.decode()["session_id"])
                assert [(item.base_unit, item.purchased) for item in items] == [
                    (BaseUnit.GRAM, 1_250_001),
                    (BaseUnit.MILLILITRE, 500_125_000),
                ]
            commands.receive_purchase("units-first", purchase, MaterialQuantity("0.25"), 1)
            archive, prepared = base / "archive", base / "prepared"
            checkpoint = SQLiteSnapshots(store, archive, installation, Clock()).create(
                "units-checkpoint"
            )
            assert checkpoint.schema_version == 44
            later = commands.receive_purchase(
                "units-later", purchase, MaterialQuantity("0.000001"), 2
            )
            commands.cancel_purchase_balance("units-cancel", purchase, "Final untracked amount", 3)
            try:
                commands.purchase(
                    "units-fractional-piece", None, "Invalid", MaterialQuantity("0.5")
                )
            except InvalidInput as error:
                assert str(error) == "invalid_material_precision"
            else:
                raise AssertionError("A fractional piece created a purchase")
            retained = {
                "purchase": purchase,
                "extra": extras[0],
                "later_operation": later.operation_id,
                "movements": movements,
            }
            SQLiteRestorations(store, archive, prepared, installation, Clock(), checkpoint).prepare(
                "units-restore"
            )
        for restored in (False, True):
            if restored:
                assert (
                    SQLiteActivation(root, installation, Clock(), prepared).activate().state
                    == "active"
                )
            result = subprocess.run(
                [
                    sys.executable,
                    __file__,
                    "reopen",
                    str(root),
                    json.dumps(retained),
                    str(restored),
                ],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            assert result.returncode == 0, result.stdout + result.stderr
    print(
        json.dumps(
            {
                "source_schema": version,
                "current_schema": 44,
                "original_columns_and_literals_preserved": True,
                "late_migration_rollback": True,
                "exact_session_units": True,
                "unit_presence_fingerprint": True,
                "partial_receipt_and_cancellation": True,
                "no_inventory_effect": True,
                "fresh_process_original_recovery": True,
                "activated_historical_restore": True,
            }
        )
    )


if __name__ == "__main__":
    if sys.argv[1] == "reopen":
        verify_reopened(Path(sys.argv[2]), json.loads(sys.argv[3]), sys.argv[4] == "True")
    else:
        exercise(Path(sys.argv[1]), int(sys.argv[2]))
