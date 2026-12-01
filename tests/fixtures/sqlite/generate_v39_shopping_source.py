"""Capture public synthetic schema39 Shopping through the genuine accepted105 wheel.

Run with that immutable wheel installed in an isolated environment. All252 Python
modules and4 UI files are verified before product imports; no live data is read.
The original producer is Edge105, not Edge110 or the new schema40 application.
"""

import argparse
import hashlib
import importlib.util
import json
import os
import sqlite3
import subprocess
import sys
from contextlib import closing
from pathlib import Path


def capture(root: Path, wheel: Path, out: Path, work: Path) -> None:
    if not __debug__:
        raise RuntimeError("Capture requires assertions; disable -O and PYTHONOPTIMIZE")
    assert not (out / "v39-shopping-source.sql").exists()
    assert not (out / "v39-shopping-source.provenance.json").exists()
    out.mkdir(parents=True, exist_ok=True)
    work.mkdir(mode=0o700, parents=True, exist_ok=False)
    base = "cd5f5cf6a26eafbef6bccce72ebe67735464afa9"
    artifact = json.loads(
        subprocess.check_output(["git", "show", base + ":addon-edge/artifact.json"], cwd=root)
    )
    assert __debug__ and not any(k == "domus" or k.startswith("domus.") for k in sys.modules)
    package = Path(importlib.util.find_spec("domus").origin).resolve().parent
    assert package != root / "backend/src/domus"
    assert artifact["version"] == "0.0.0-edge.105" and artifact["storageSchema"] == 39
    assert hashlib.sha256(wheel.read_bytes()).hexdigest() == artifact["wheelSHA256"]
    assert len(artifact["pythonFiles"]) == 252 and len(artifact["uiFiles"]) == 4
    assert set(artifact["pythonFiles"]) == {
        str(p.relative_to(package.parent)) for p in package.rglob("*.py")
    }
    assert set(artifact["uiFiles"]) == {
        str(p.relative_to(package / "ui")) for p in (package / "ui").rglob("*") if p.is_file()
    }
    assert all(
        hashlib.sha256((package.parent / p).read_bytes()).hexdigest() == h
        for p, h in artifact["pythonFiles"].items()
    )
    assert all(
        hashlib.sha256((package / "ui" / p).read_bytes()).hexdigest() == h
        for p, h in artifact["uiFiles"].items()
    )

    from domus.application.inventory import CatalogAction, InventoryCommands
    from domus.domain.identity import HumanIdentity
    from domus.domain.inventory import BaseUnit
    from domus.domain.product_metadata import ProductMetadataChanges
    from domus.domain.shopping import SessionSelection
    from domus.domain.shopping_annotations import ShoppingAnnotation, ShoppingPriority
    from domus.domain.storage import Installation
    from domus.domain.task_material_values import MaterialQuantity as Q
    from domus.infrastructure.sqlite import APPLICATION_ID, SCHEMA_VERSION, SQLiteDatabase
    from domus.infrastructure.sqlite_snapshots import _verify_database

    assert SCHEMA_VERSION == 39

    class Actor:
        def current(self):
            return HumanIdentity("ha_admin", True, True, False)

    class Clock:
        def now(self):
            return 200

    class IDs:
        count = 0

        def new(self):
            self.count += 1
            return "schema39-shopping-seed-" + str(self.count)

    def rows(path):
        with closing(sqlite3.connect(path)) as c:
            return {
                name: sorted(c.execute('SELECT * FROM "' + name + '"').fetchall(), key=repr)
                for (name,) in c.execute(
                    "SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name"
                )
            }

    def write_new(path, text):
        with path.open("x", encoding="utf-8") as f:
            f.write(text)

    input_name = "tests/fixtures/sqlite/v38-storage-location-source.sql"
    source = subprocess.check_output(["git", "show", base + ":" + input_name], cwd=root)
    assert (root / input_name).read_bytes() == source
    prior = json.loads(
        (root / "tests/fixtures/sqlite/v38-storage-location-source.provenance.json").read_text()
    )
    assert hashlib.sha256(source).hexdigest() == prior["outputFixtureSHA256"]
    path = work / "source.sqlite3"
    assert not path.exists()
    with closing(sqlite3.connect(path, autocommit=True)) as c:
        c.executescript(source.decode())
        assert c.execute("PRAGMA user_version").fetchone() == (38,)
        installation = Installation(
            *c.execute("SELECT instance_id,channel FROM installation").fetchone()
        )
    os.chmod(path, 0o600)
    before = rows(path)
    store = SQLiteDatabase(path, installation)
    store.initialize(require_existing=True)
    commands = InventoryCommands(store, Actor(), Clock(), IDs())
    receipts = {}

    def keep(key, value):
        receipts[key] = value
        return value.result.decode()

    old_product = prior["productID"]
    keep(
        "metadata",
        commands.update_product_metadata(
            "v39-metadata-original",
            old_product,
            0,
            ProductMetadataChanges(
                brand="QA39 Brand 🧼", description="First\r\nSecond\t🧼 <b>literal</b>"
            ),
        ),
    )
    keep(
        "clear",
        commands.update_product_metadata(
            "v39-metadata-clear", old_product, 1, ProductMetadataChanges(brand="")
        ),
    )
    gram = keep(
        "gramProduct", commands.register("v39-gram-product", "QA39 tracked grams", BaseUnit.GRAM)
    )["product_id"]
    ml = keep(
        "volumeProduct",
        commands.register("v39-volume-product", "QA39 tracked millilitres", BaseUnit.MILLILITRE),
    )["product_id"]
    first = keep(
        "freeExtra",
        commands.add_extra(
            "v39-free-extra",
            None,
            "QA39 untracked pieces",
            Q("3"),
            annotation=ShoppingAnnotation("One\r\nTwo\t🧼", ShoppingPriority.HIGH),
        ),
    )["extra_id"]
    second = keep(
        "legacyExtra",
        commands.add_extra("v39-legacy-extra", None, "QA39 legacy omitted fields", Q("2")),
    )["extra_id"]
    keep("trackedExtra", commands.add_extra("v39-tracked-extra", gram, None, Q("0.000001")))
    purchase = keep(
        "freePurchase", commands.purchase("v39-free-purchase", None, "QA39 partial pieces", Q("5"))
    )["purchase_id"]
    keep("freeArrival", commands.receive_purchase("v39-free-arrival", purchase, Q("2"), 1))
    keep(
        "freeCancellation",
        commands.cancel_purchase_balance(
            "v39-free-cancel", purchase, "QA39 remainder not delivered", 2
        ),
    )
    gp = keep("gramPurchase", commands.purchase("v39-gram-purchase", gram, None, Q("2.000001")))[
        "purchase_id"
    ]
    gr = keep("gramArrival", commands.receive_purchase("v39-gram-arrival", gp, Q("1.5"), 1))[
        "receipt_id"
    ]
    keep("gramPosting", commands.post_purchase_receipt("v39-gram-post", gp, gr))
    keep("gramPending", commands.receive_purchase("v39-gram-pending", gp, Q("0.25"), 3))
    vp = keep("volumePurchase", commands.purchase("v39-volume-purchase", ml, None, Q("750.125")))[
        "purchase_id"
    ]
    keep("volumePending", commands.receive_purchase("v39-volume-pending", vp, Q("100.000001"), 1))
    trip = keep(
        "session",
        commands.record_purchase_session(
            "v39-piece-session",
            (SessionSelection(None, first, Q("3")), SessionSelection(None, second, Q("2"))),
            store_name="QA39 store 🧼",
        ),
    )
    keep(
        "sessionArrival",
        commands.receive_purchase("v39-session-arrival", trip["purchase_ids"][0], Q("1"), 1),
    )
    assert (
        commands.original(
            CatalogAction.UPDATE_PRODUCT_METADATA, "v39-metadata-original", Actor().current()
        )
        == receipts["metadata"]
    )
    assert (
        commands.add_extra("v39-legacy-extra", None, "QA39 legacy omitted fields", Q("2"))
        == receipts["legacyExtra"]
    )
    current = rows(path)
    for table, old_rows in before.items():
        if table == "sqlite_sequence":
            continue
        assert all(row in current[table] for row in old_rows), table
    with closing(sqlite3.connect(path)) as c:
        c.row_factory = sqlite3.Row
        assert _verify_database(c, store, previous=False) == 39
        assert c.execute("PRAGMA foreign_key_check").fetchall() == []
        assert c.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert (
            c.execute(
                "SELECT COUNT(*) FROM shopping_extras "
                "WHERE product_id IS NULL AND base_unit!='piece'"
            ).fetchone()[0]
            == 0
        )
        assert (
            c.execute(
                "SELECT COUNT(*) FROM shopping_purchases WHERE product_id IS NULL "
                "AND (base_unit!='piece' OR settled!=received)"
            ).fetchone()[0]
            == 0
        )
        sql = (
            "\n".join(c.iterdump())
            + f"\nPRAGMA application_id={APPLICATION_ID};\nPRAGMA user_version=39;\n"
        )
    roundtrip = work / "roundtrip.sqlite3"
    assert not roundtrip.exists()
    with closing(sqlite3.connect(roundtrip, autocommit=True)) as c:
        c.executescript(sql)
    os.chmod(roundtrip, 0o600)
    SQLiteDatabase(roundtrip, installation).initialize(require_existing=True)
    assert rows(roundtrip) == current
    target = out / "v39-shopping-source.sql"
    write_new(target, sql)
    record = {
        "schemaVersion": 39,
        "acceptedProducerBase": base,
        "runtimeSource": artifact["sourceCommit"],
        "runtimeVersion": artifact["version"],
        "wheelSHA256": artifact["wheelSHA256"],
        "all252PythonAnd4UIVerifiedBeforeImport": True,
        "inputFixture": input_name,
        "inputFixtureSHA256": hashlib.sha256(source).hexdigest(),
        "inputProducerSource": prior["runtimeArtifactSource"],
        "inputProducerVersion": prior["runtimeArtifactVersion"],
        "fixtureSHA256": hashlib.sha256(target.read_bytes()).hexdigest(),
        "oldRowsPreserved": True,
        "wholeSQLRoundtripExact": True,
        "integrity": "ok",
        "foreignKeyViolations": 0,
        "rows": {k: len(v) for k, v in current.items()},
        "newOriginals": {
            k: {"operation": v.operation_id, "result": v.result.decode()}
            for k, v in receipts.items()
        },
        "scope": (
            "Public synthetic schema39 input captured by unchanged accepted105. "
            "No real HA/user data, future migration, branch/admission "
            "or feature168 acceptance claim."
        ),
    }
    write_new(
        out / "v39-shopping-source.provenance.json",
        json.dumps(record, indent=2, ensure_ascii=False) + "\n",
    )
    print(
        json.dumps(
            {
                "schema": 39,
                "tables": len(current),
                "rows": sum(map(len, current.values())),
                "oldRowsPreserved": True,
                "wholeSQLRoundtripExact": True,
                "newOriginals": len(receipts),
                "fixtureSHA256": record["fixtureSHA256"],
                "scope": record["scope"],
            },
            indent=2,
        )
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--wheel", type=Path, required=True)
    parser.add_argument("--destination", type=Path, required=True)
    parser.add_argument("--work", type=Path, required=True)
    args = parser.parse_args()
    capture(
        args.root.resolve(), args.wheel.resolve(), args.destination.resolve(), args.work.resolve()
    )


if __name__ == "__main__":
    main()
