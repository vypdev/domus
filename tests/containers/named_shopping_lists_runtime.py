"""Verify genuine predecessor migrations through the packaged list application."""

import hashlib
import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

from domus.application.fixed_materialization import MaintenanceScope
from domus.application.inventory import CatalogAction, InventoryCommands
from domus.application.inventory_queries import InventoryQueries
from domus.application.shopping_list import InstallationShoppingList
from domus.domain.identity import HumanIdentity
from domus.domain.shopping_lists import default_shopping_list_id
from domus.domain.storage import Installation
from domus.domain.task_material_values import MaterialQuantity
from domus.infrastructure.application_runtime import SecureIdentifiers
from domus.infrastructure.sqlite import SCHEMA_VERSION, SQLiteDatabase
from domus.infrastructure.task_cursor import TaskCursor


class FixtureAuthority:
    def current(self):
        return HumanIdentity("ha_admin", True, True, False)

    def now(self):
        return 100


def exercise(source_directory, version):
    source_name = "v40-shopping-source" if version == 40 else "v20-inventory-history-source"
    source = (source_directory / (source_name + ".sql")).read_bytes()
    if version == 40:
        provenance = json.loads((source_directory / (source_name + ".provenance.json")).read_text())
        assert hashlib.sha256(source).hexdigest() == provenance["fixtureSHA256"]
    with TemporaryDirectory(prefix="named-shopping-image-") as directory:
        path = Path(directory) / "domus.sqlite3"
        with closing(sqlite3.connect(path, autocommit=True)) as db:
            db.executescript(source.decode("utf-8"))
            assert db.execute("PRAGMA user_version").fetchone()[0] == version
            installation = Installation(
                *db.execute("SELECT instance_id,channel FROM installation").fetchone()
            )
            home = db.execute("SELECT household_id FROM households").fetchone()[0]
            old_receipts = db.execute("SELECT * FROM receipts ORDER BY operation_id").fetchall()
            old_extras = (
                db.execute(
                    "SELECT extra_id,quantity,note,priority FROM shopping_extras ORDER BY position"
                ).fetchall()
                if version == 40
                else []
            )
        path.chmod(0o600)
        store = SQLiteDatabase(path, installation)
        store.initialize(require_existing=True)
        default = default_shopping_list_id(installation, home)
        with closing(sqlite3.connect(path)) as db:
            assert db.execute("PRAGMA user_version").fetchone()[0] == SCHEMA_VERSION == 44
            assert (
                db.execute("SELECT * FROM receipts ORDER BY operation_id").fetchall()
                == old_receipts
            )
            assert db.execute("PRAGMA foreign_key_check").fetchall() == []
            extras = db.execute(
                "SELECT extra_id,quantity,note,priority,list_id "
                "FROM shopping_extras ORDER BY position"
            ).fetchall()
            assert extras == [(*row, default) for row in old_extras]
        authority = FixtureAuthority()
        commands = InventoryCommands(store, authority, authority, SecureIdentifiers(), home)
        scope = MaintenanceScope(installation, home)
        queries = InventoryQueries(
            store, scope, authority.current(), TaskCursor(authority, b"l" * 32)
        )
        before = InstallationShoppingList(store, scope).read()
        created = commands.create_shopping_list("packaged-list", "  Camping 🧼 ").result.decode()
        list_id = created["list_id"]
        added = commands.add_extra(
            "packaged-extra", None, "Kettle", MaterialQuantity("2"), list_id=list_id
        )
        [selected] = queries.shopping_list(limit=25, cursor=None, list_id=list_id).items
        assert selected.extra_id == added.result.decode()["extra_id"] and selected.manual == "2"
        assert InstallationShoppingList(store, scope).read().items[:-1] == before.items
        commands.rename_shopping_list("packaged-rename", list_id, 1, created["label"], "Camping")
        store.initialize(require_existing=True)
        assert queries.named_shopping_list(list_id).revision == "2"
        assert queries.shopping_list_catalog(limit=1, cursor=None).default.list_id == default
        assert (
            commands.original(CatalogAction.ADD_EXTRA, "packaged-extra", authority.current())
            == added
        )
        assert commands.clear_extra("packaged-clear", selected.extra_id).result.decode() == {
            "extra_id": selected.extra_id,
        }
        assert queries.shopping_list(limit=25, cursor=None, list_id=list_id).items == ()
        assert InstallationShoppingList(store, scope).read() == before
    print(
        json.dumps(
            {
                "inputSchema": version,
                "outputSchema": 44,
                "oldReceipts": len(old_receipts),
                "oldExtras": len(old_extras),
                "aggregateAndExactOwnership": True,
            }
        )
    )


if __name__ == "__main__":
    exercise(Path(sys.argv[1]), int(sys.argv[2]))
