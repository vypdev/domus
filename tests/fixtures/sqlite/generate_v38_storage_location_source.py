"""Capture genuine schema-38 location history using the accepted Edge.98 wheel.

Run with the wheel installed in an isolated environment. Every installed Python
module must match BASE; a newer runtime cannot manufacture the previous schema.
The input, identities, operations and output are synthetic public test fixtures.
Optimized Python is rejected so historical runtime assertions remain active.
"""

import argparse
import hashlib
import json
import sqlite3
import subprocess
from contextlib import closing
from importlib.util import find_spec
from pathlib import Path

BASE = "14451c596ebe4d15ef902702c3005e5bbb851fd0"
FILENAME = "v38-storage-location-source"


class Clock:
    def now(self) -> int:
        return 100


class Identifiers:
    def __init__(self) -> None:
        self.count = 0

    def new(self) -> str:
        self.count += 1
        return f"schema38-location-capture-{self.count}"


class Actor:
    def current(self):
        from domus.domain.identity import HumanIdentity

        return HumanIdentity("ha_admin", True, True, False)


def rows(path: Path) -> dict[str, list[tuple]]:
    with closing(sqlite3.connect(path)) as connection:
        return {
            name: sorted(connection.execute(f'SELECT * FROM "{name}"').fetchall(), key=repr)
            for (name,) in connection.execute(
                "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
            ).fetchall()
        }


def write_new(path: Path, value: str) -> None:
    with path.open("x", encoding="utf-8") as output:
        output.write(value)


def capture(root: Path, wheel: Path, destination: Path, work: Path) -> None:
    if not __debug__:
        raise RuntimeError(
            "fixture capture requires Python assertions; disable -O and PYTHONOPTIMIZE"
        )
    target = destination / (FILENAME + ".sql")
    provenance = destination / (FILENAME + ".provenance.json")
    if target.exists() or provenance.exists() or target.is_symlink() or provenance.is_symlink():
        raise FileExistsError("refusing to overwrite an existing fixture or provenance file")

    artifact = json.loads(
        subprocess.check_output(["git", "show", BASE + ":addon-edge/artifact.json"], cwd=root)
    )
    assert artifact["storageSchema"] == 38
    assert hashlib.sha256(wheel.read_bytes()).hexdigest() == artifact["wheelSHA256"], (
        "wheel does not match the accepted artifact"
    )
    # Resolve this top-level package without executing its initializer. Verify
    # every selected runtime source before allowing any product import.
    specification = find_spec("domus")
    assert specification is not None and specification.origin is not None
    package = Path(specification.origin).resolve().parent
    assert package != root / "backend/src/domus"
    inventory = {}
    for line in subprocess.check_output(
        ["git", "ls-tree", "-r", BASE, "--", "backend/src/domus"], cwd=root, text=True
    ).splitlines():
        metadata, name = line.split("\t", 1)
        if not name.endswith(".py"):
            continue
        mode, kind, expected = metadata.split()
        path = package / name.removeprefix("backend/src/domus/")
        assert mode == "100644" and kind == "blob" and not path.is_symlink()
        raw = path.read_bytes()
        assert (
            hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest() == expected
        ), "installed runtime does not match the accepted source"
        inventory[str(path.relative_to(package))] = hashlib.sha256(raw).hexdigest()
    assert set(inventory) == {str(path.relative_to(package)) for path in package.rglob("*.py")}
    assert len(inventory) == 251

    import domus
    from domus.application.inventory import CatalogAction, InventoryCommands
    from domus.domain.storage import Installation
    from domus.infrastructure.sqlite import APPLICATION_ID, SCHEMA_VERSION, SQLiteDatabase
    from domus.infrastructure.sqlite_snapshots import _verify_database

    assert Path(domus.__file__).resolve().parent == package
    assert SCHEMA_VERSION == 38
    prior_name = "tests/fixtures/sqlite/v37-storage-location-source.sql"
    prior = root / prior_name
    assert prior.read_bytes() == subprocess.check_output(
        ["git", "show", BASE + ":" + prior_name], cwd=root
    )
    destination.mkdir(parents=True, exist_ok=True)
    work.mkdir(parents=True, exist_ok=False)
    path = work / "source.sqlite3"
    with closing(sqlite3.connect(path, autocommit=True)) as connection:
        connection.executescript(prior.read_text())
        assert connection.execute("PRAGMA user_version").fetchone() == (37,)
        installation = Installation(
            *connection.execute("SELECT instance_id,channel FROM installation").fetchone()
        )
    path.chmod(0o600)
    store = SQLiteDatabase(path, installation)
    store.initialize(require_existing=True)
    preserved = rows(path)
    actor = Actor()
    commands = InventoryCommands(store, actor, Clock(), Identifiers())
    # All source identities and stock/Shopping/task/barcode facts below were
    # seeded by the genuine previous producer, never by future metadata code.
    prior_provenance = json.loads(
        (root / "tests/fixtures/sqlite/v37-storage-location-source.provenance.json").read_text()
    )
    product = prior_provenance["productID"]
    locations = prior_provenance["locations"]
    original = commands.original(CatalogAction.TRANSFER, "v37-location-transfer", actor.current())
    assert original.operation_id == prior_provenance["originalTransferOperation"]
    old_add = commands.add_location("v37-location-cupboard", "Lifecycle source cupboard")
    renamed = commands.rename_location(
        "v38-populated-rename", locations["cupboard"], "Lifecycle source kitchen cupboard", 1
    )
    bom_rename = commands.rename_location(
        "v38-literal-rename", locations["drawer"], "\ufeffLifecycle source drawer", 1
    )
    first_archive = commands.archive_location("v38-first-archive", locations["shelf"], 1)
    restored = commands.restore_location("v38-restore", locations["shelf"], 2)
    shelf_rename = commands.rename_location(
        "v38-restored-rename", locations["shelf"], "Lifecycle source retired shelf", 3
    )
    archived = commands.archive_location("v38-final-archive", locations["shelf"], 4)
    assert (
        commands.original(CatalogAction.RENAME_LOCATION, "v38-populated-rename", actor.current())
        == renamed
    )
    assert (
        commands.original(CatalogAction.ARCHIVE_LOCATION, "v38-first-archive", actor.current())
        == first_archive
    )
    assert (
        commands.original(CatalogAction.TRANSFER, "v37-location-transfer", actor.current())
        == original
    )
    assert commands.add_location("v37-location-cupboard", "Lifecycle source cupboard") == old_add
    assert old_add.result.decode() == {
        "location_id": locations["cupboard"],
        "name": "Lifecycle source cupboard",
    }
    current = rows(path)
    for table, before in preserved.items():
        # Appending audit/outbox rows advances SQLite's allocation counters.
        # Compare all business rows here and the complete roundtrip below.
        if table in {"sqlite_sequence", "inventory_locations"}:
            continue
        assert all(row in current[table] for row in before), table
    with closing(sqlite3.connect(path)) as connection:
        connection.row_factory = sqlite3.Row
        assert _verify_database(connection, store, previous=False) == 38
        assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
        assert connection.execute("SELECT COUNT(*) FROM inventory_transfers").fetchone()[0] == 4
        assert [row[1] for row in connection.execute("PRAGMA table_info(inventory_locations)")] == [
            "household_id",
            "location_id",
            "name",
            "name_key",
            "revision",
            "archived",
        ]
        current_locations = {
            row["location_id"]: dict(row)
            for row in connection.execute("SELECT * FROM inventory_locations")
        }
        assert current_locations[locations["cupboard"]]["revision"] == 2
        assert (
            current_locations[locations["cupboard"]]["name"] == "Lifecycle source kitchen cupboard"
        )
        assert current_locations[locations["drawer"]]["name"] == "\ufeffLifecycle source drawer"
        assert current_locations[locations["drawer"]]["revision"] == 2
        assert current_locations[locations["shelf"]]["revision"] == 5
        assert current_locations[locations["shelf"]]["archived"] == 1
        assert current_locations[locations["shelf"]]["name"] == "Lifecycle source retired shelf"
        dumped = "\n".join(connection.iterdump()) + "\n"
    dumped += f"PRAGMA application_id={APPLICATION_ID};\nPRAGMA user_version=38;\n"
    restored_path = work / "roundtrip.sqlite3"
    with closing(sqlite3.connect(restored_path, autocommit=True)) as connection:
        connection.executescript(dumped)
    restored_path.chmod(0o600)
    SQLiteDatabase(restored_path, installation).initialize(require_existing=True)
    assert rows(path) == rows(restored_path)
    write_new(target, dumped)
    write_new(
        provenance,
        json.dumps(
            {
                "schemaVersion": 38,
                "acceptedBaseCommit": BASE,
                "runtimeArtifactSource": artifact["sourceCommit"],
                "runtimeArtifactVersion": artifact["version"],
                "runtimeArtifactWheelSHA256": artifact["wheelSHA256"],
                "actualWheelChecked": True,
                "installedRuntimeFilesMatched": len(inventory),
                "installedRuntimeInventorySHA256": hashlib.sha256(
                    json.dumps(inventory, sort_keys=True).encode()
                ).hexdigest(),
                "inputFixture": prior_name,
                "inputFixtureSHA256": hashlib.sha256(prior.read_bytes()).hexdigest(),
                "outputFixtureSHA256": hashlib.sha256(target.read_bytes()).hexdigest(),
                "allBusinessRowsOtherThanIntendedLocationEditsPreserved": True,
                "intendedLocationEdits": current_locations,
                "schema38OriginalOperations": {
                    "rename": renamed.operation_id,
                    "literalRename": bom_rename.operation_id,
                    "firstArchive": first_archive.operation_id,
                    "restore": restored.operation_id,
                    "restoredRename": shelf_rename.operation_id,
                    "finalArchive": archived.operation_id,
                },
                "legacyAddLocationReceiptUnchanged": True,
                "oldTransferReceiptUnchanged": True,
                "sqliteSequenceMayAdvance": True,
                "roundtripRowsEqual": True,
                "productID": product,
                "locations": locations,
                "originalTransferOperation": original.operation_id,
                "pairedTransfers": 4,
                "scope": (
                    "Synthetic household, identity, stock and history captured by unchanged "
                    "installed Edge.98; not generated by future metadata code."
                ),
            },
            indent=2,
        )
        + "\n",
    )
    print(
        json.dumps(
            {"fixture": str(target), "sha256": hashlib.sha256(target.read_bytes()).hexdigest()}
        )
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--wheel", type=Path, required=True)
    parser.add_argument("--destination", type=Path, required=True)
    parser.add_argument("--work", type=Path, required=True)
    arguments = parser.parse_args()
    capture(
        arguments.root.resolve(),
        arguments.wheel.resolve(),
        arguments.destination.resolve(),
        arguments.work.resolve(),
    )
