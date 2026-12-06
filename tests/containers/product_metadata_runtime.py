"""Qualify metadata migration and durable original recovery in the actual image."""

import json
import sqlite3
import subprocess
import sys
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

from domus.application.inventory import CatalogAction, InventoryCommands
from domus.domain.errors import Conflict, StorageFailure
from domus.domain.identity import HumanIdentity
from domus.domain.inventory import BaseUnit
from domus.domain.product_metadata import ProductMetadata, ProductMetadataChanges
from domus.infrastructure import sqlite as adapter
from domus.infrastructure.application_runtime import SecureIdentifiers
from domus.infrastructure.owned_storage import open_storage
from domus.infrastructure.sqlite import SCHEMA_VERSION, SQLiteAudit, SQLiteDatabase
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


def current(store, product):
    with store.read() as unit:
        return unit.inventory.metadata("home", product)


def evidence(store):
    with closing(sqlite3.connect(store.path)) as db:
        return tuple(
            db.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]
            for table in ("receipts", "audit", "outbox", "inventory_movements", "inventory_effects")
        )


def verify_reopened(root, retained, restored):
    with closing(open_storage(root, "edge")) as owned:
        commands = service(owned.database)
        original = commands.original(
            CatalogAction.UPDATE_PRODUCT_METADATA, "image-later-metadata", Actor().current()
        )
        assert original.operation_id == retained["operation"] and original.historical is restored
        assert (
            commands.update_product_metadata(
                "image-later-metadata",
                retained["product"],
                1,
                ProductMetadataChanges(brand="Later"),
            )
            == original
        )
        expected = (
            ProductMetadata("🧼" * 160, retained["literal"], 1)
            if restored
            else ProductMetadata("Later", retained["literal"], 2)
        )
        assert current(owned.database, retained["product"]) == expected


def exercise(fixtures, version):
    assert SCHEMA_VERSION == 42
    source = (
        fixtures
        / {
            20: "v20-inventory-history-source.sql",
            30: "v30-purchase-store-source.sql",
            37: "v37-storage-location-source.sql",
            38: "v38-storage-location-source.sql",
        }[version]
    )
    with TemporaryDirectory(prefix="product-metadata-image-") as directory:
        base = Path(directory)
        root = base / "root"
        root.mkdir(mode=0o700)
        database = root / "domus.sqlite3"
        with closing(sqlite3.connect(database, autocommit=True)) as db:
            db.executescript(source.read_text())
            assert db.execute("PRAGMA user_version").fetchone() == (version,)
            instance, channel = db.execute(
                "SELECT instance_id,channel FROM installation"
            ).fetchone()
            tables = [
                row[0] for row in db.execute("SELECT name FROM sqlite_schema WHERE type='table'")
            ]
            columns = {
                name: [row[1] for row in db.execute(f'PRAGMA table_info("{name}")')]
                for name in tables
            }
            rows = {name: db.execute(f'SELECT * FROM "{name}"').fetchall() for name in tables}
        database.chmod(0o600)
        from domus.domain.storage import Installation

        installation = Installation(instance, channel)
        store = SQLiteDatabase(database, installation)
        # A real failed previous-to-current migration retains the original bytes.
        before = database.read_bytes()
        statement = adapter.PRODUCT_METADATA_STATEMENT
        try:
            adapter.PRODUCT_METADATA_STATEMENT = statement + " BROKEN"
            try:
                store.initialize(require_existing=True)
            except StorageFailure:
                pass
            else:
                raise AssertionError("Invalid migration unexpectedly succeeded")
        finally:
            adapter.PRODUCT_METADATA_STATEMENT = statement
        assert database.read_bytes() == before
        identity = root / "installation.json"
        identity.write_text(
            json.dumps(
                {"schema_version": 1, "instance_id": instance, "channel": channel, "state": "ready"}
            )
        )
        identity.chmod(0o600)
        owned = open_storage(root, "edge")
        try:
            store = owned.database
            with store._connection() as db:
                assert db.execute("PRAGMA user_version").fetchone()[0] == 42
                assert db.execute("PRAGMA foreign_key_check").fetchall() == []
                for name in tables:
                    selection = ",".join('"' + column + '"' for column in columns[name])
                    assert sorted(
                        (tuple(row) for row in db.execute(f'SELECT {selection} FROM "{name}"')),
                        key=repr,
                    ) == sorted(rows[name], key=repr)
                assert (
                    db.execute("SELECT COUNT(*) FROM inventory_product_metadata").fetchone()[0] == 0
                )
            commands = service(store)
            if version == 38:
                provenance = json.loads(
                    (fixtures / "v38-storage-location-source.provenance.json").read_text()
                )
                assert (
                    commands.original(
                        CatalogAction.TRANSFER, "v37-location-transfer", Actor().current()
                    ).operation_id
                    == provenance["originalTransferOperation"]
                )
                assert (
                    commands.original(
                        CatalogAction.ARCHIVE_LOCATION, "v38-final-archive", Actor().current()
                    ).operation_id
                    == provenance["schema38OriginalOperations"]["finalArchive"]
                )
            product = commands.register(
                "image-product", "Image metadata soap", BaseUnit.PIECE
            ).result.decode()["product_id"]
            counts = evidence(store)
            assert current(store, product) == ProductMetadata()
            assert evidence(store) == counts
            literal = "First\r\nSecond\t😀 <b>plain text</b>\rThird"
            changes = ProductMetadataChanges(brand="🧼" * 160, description=literal)
            saved = commands.update_product_metadata("image-first-metadata", product, 0, changes)
            assert current(store, product) == ProductMetadata("🧼" * 160, literal, 1)
            assert evidence(store) == tuple(
                count + (index < 3) for index, count in enumerate(counts)
            )
            assert (
                commands.update_product_metadata("image-first-metadata", product, 0, changes)
                == saved
            )
            for key, revision, change, code in [
                (
                    "image-unchanged",
                    1,
                    ProductMetadataChanges(brand="🧼" * 160),
                    "inventory_product_metadata_unchanged",
                ),
                ("image-stale", 0, ProductMetadataChanges(brand="Stale"), "revision_conflict"),
                (
                    "image-first-metadata",
                    0,
                    ProductMetadataChanges(brand="🧼" * 160),
                    "idempotency_conflict",
                ),
            ]:
                before_counts = evidence(store)
                try:
                    commands.update_product_metadata(key, product, revision, change)
                except Conflict as error:
                    assert error.code == code
                else:
                    raise AssertionError("Rejected metadata command unexpectedly committed")
                assert evidence(store) == before_counts
            # Throw after the real audit append, after the actual metadata mutation.
            append = SQLiteAudit.append
            before_counts = evidence(store)

            def fail_after_append(*args, **kwargs):
                append(*args, **kwargs)
                raise StorageFailure("injected_metadata_image_failure")

            try:
                SQLiteAudit.append = fail_after_append
                try:
                    commands.update_product_metadata(
                        "image-rollback", product, 1, ProductMetadataChanges(brand="Rolled back")
                    )
                except StorageFailure as error:
                    assert error.code == "injected_metadata_image_failure"
                else:
                    raise AssertionError("Injected real write failure unexpectedly committed")
            finally:
                SQLiteAudit.append = append
            assert evidence(store) == before_counts and current(store, product) == ProductMetadata(
                "🧼" * 160, literal, 1
            )
            archive, prepared = base / "snapshots", base / "prepared"
            checkpoint = SQLiteSnapshots(store, archive, store.installation, Clock()).create(
                "image-metadata"
            )
            later = commands.update_product_metadata(
                "image-later-metadata", product, 1, ProductMetadataChanges(brand="Later")
            )
            assert (
                commands.update_product_metadata("image-first-metadata", product, 0, changes)
                == saved
            )
            retained = {"operation": later.operation_id, "product": product, "literal": literal}
            SQLiteRestorations(
                store, archive, prepared, store.installation, Clock(), checkpoint
            ).prepare("image-restore")
        finally:
            owned.close()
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
                    json.dumps(restored),
                ],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            assert result.returncode == 0, result.stdout + result.stderr
        print(
            json.dumps(
                {
                    "source_schema": version,
                    "current_schema": 42,
                    "original_columns_preserved": True,
                    "migration_rollback": True,
                    "literal_metadata": True,
                    "field_presence_replay": True,
                    "atomic_write_rollback": True,
                    "no_stock_or_demand_effect": True,
                    "fresh_process_replay": True,
                    "snapshot_restoration": True,
                    "historical_restore_did_not_reenact": True,
                }
            )
        )


if __name__ == "__main__":
    if sys.argv[1] == "reopen":
        verify_reopened(Path(sys.argv[2]), json.loads(sys.argv[3]), json.loads(sys.argv[4]))
    else:
        exercise(Path(sys.argv[1]), int(sys.argv[2]))
