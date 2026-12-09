"""Widen units only after validating genuine old records, with atomic recovery."""

import hashlib
import json
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from domus.domain.errors import DatabaseRejected, StorageFailure
from domus.domain.shopping_lists import NamedShoppingList
from domus.domain.storage import Installation
from domus.infrastructure import sqlite as storage

FIXTURES = Path(__file__).parents[1] / "fixtures/sqlite"


def imported(tmp_path, name="v39-shopping-source"):
    path = tmp_path / "domus.sqlite3"
    source = FIXTURES / (name + ".sql")
    if name in ("v39-shopping-source", "v40-shopping-source"):
        provenance = json.loads((FIXTURES / (name + ".provenance.json")).read_text())
        assert hashlib.sha256(source.read_bytes()).hexdigest() == provenance["fixtureSHA256"]
        assert (
            provenance["runtimeVersion"]
            == {
                "v39-shopping-source": "0.0.0-edge.105",
                "v40-shopping-source": "0.0.0-edge.112",
            }[name]
        )
    with closing(sqlite3.connect(path, autocommit=True)) as connection:
        # Literal CRLF/tab characters are part of the old producer's data.
        connection.executescript(source.read_bytes().decode("utf-8"))
        if name == "v39-shopping-source":
            assert connection.execute(
                "SELECT description FROM inventory_product_metadata"
            ).fetchone() == ("First\r\nSecond\t🧼 <b>literal</b>",)
            assert connection.execute(
                "SELECT note,priority FROM shopping_extras "
                "WHERE extra_id='schema39-shopping-seed-9'"
            ).fetchone() == ("One\r\nTwo\t🧼", "high")
        installation = Installation(
            *connection.execute("SELECT instance_id,channel FROM installation").fetchone()
        )
    path.chmod(0o600)
    return storage.SQLiteDatabase(path, installation)


def facts(path):
    with closing(sqlite3.connect(path)) as connection:
        return {
            name: {
                "columns": [row[1] for row in connection.execute(f'PRAGMA table_info("{name}")')],
                "rows": sorted(connection.execute(f'SELECT * FROM "{name}"').fetchall(), key=repr),
            }
            for (name,) in connection.execute(
                "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
            ).fetchall()
        }


@pytest.mark.parametrize(
    "name", ["v39-shopping-source", "v40-shopping-source", "v20-inventory-history-source"]
)
def test_real_previous_and20_migration_preserves_each_original_column_and_fact(tmp_path, name):
    store = imported(tmp_path, name)
    before = facts(store.path)
    store.initialize(require_existing=True)
    with store._connection() as connection:
        assert connection.execute("PRAGMA user_version").fetchone()[0] == 44
        assert storage._schema(connection) == storage._expected_schema(44)
        assert tuple(connection.execute("PRAGMA integrity_check").fetchone()) == ("ok",)
        assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
        for table, prior in before.items():
            columns = ",".join('"' + name + '"' for name in prior["columns"])
            actual = sorted(
                [tuple(row) for row in connection.execute(f'SELECT {columns} FROM "{table}"')],
                key=repr,
            )
            assert actual == prior["rows"], table
            if table == "shopping_extras":
                column_order = [
                    row[1] for row in connection.execute("PRAGMA table_info(shopping_extras)")
                ]
                assert column_order == [
                    *prior["columns"],
                    "list_id",
                    "automation_rule_id",
                    "automation_rule_revision",
                    "automation_run_id",
                    "automation_step_index",
                ]
                assert (
                    connection.execute(
                        "SELECT 1 FROM shopping_extras WHERE automation_rule_id IS NOT NULL"
                    ).fetchall()
                    == []
                )
        home = connection.execute("SELECT household_id FROM households").fetchone()[0]
        default = NamedShoppingList.default(store.installation, home)
        assert tuple(
            connection.execute(
                "SELECT list_id,label,revision,created_at,is_default FROM shopping_lists"
            ).fetchone()
        ) == (default.list_id, "General", 1, 0, 1)
        owners = connection.execute("SELECT DISTINCT list_id FROM shopping_extras").fetchall()
        assert [row[0] for row in owners] == (
            [default.list_id] if "shopping_extras" in before else []
        )
    # Reopening is not a second migration and preserves all exact receipts and revisions.
    after = facts(store.path)
    store.initialize(require_existing=True)
    assert facts(store.path) == after
    with store.write() as unit:
        assert unit.shopping.connection.execute("PRAGMA foreign_keys").fetchone()[0] == 1


@pytest.mark.parametrize(
    "table,change",
    [
        ("shopping_extras", "base_unit='gram'"),
        ("shopping_purchases", "base_unit='millilitre'"),
        ("shopping_extras", "quantity=500000"),
        ("shopping_extras", "member_id='foreign-member'"),
    ],
)
def test_corrupt_old_units_or_fractional_pieces_cannot_become_valid_by_widening(
    tmp_path, table, change
):
    store = imported(tmp_path)
    with closing(sqlite3.connect(store.path, autocommit=True)) as connection:
        connection.execute("PRAGMA ignore_check_constraints=ON")
        connection.execute(
            f'UPDATE "{table}" SET {change} WHERE position=('
            f'SELECT position FROM "{table}" WHERE product_id IS NULL LIMIT 1)'
        )
        old_schema = storage._schema(connection)
    before = facts(store.path)
    with pytest.raises(DatabaseRejected, match="invalid_database"):
        store.initialize(require_existing=True)
    assert facts(store.path) == before
    with closing(sqlite3.connect(store.path)) as connection:
        assert connection.execute("PRAGMA user_version").fetchone() == (39,)
        assert storage._schema(connection) == old_schema


@pytest.mark.parametrize(
    "fault,error,code",
    [
        ("SELECT missing_unit_migration_column", StorageFailure, "storage_failure"),
        (
            "UPDATE shopping_extras SET member_id='foreign-member'",
            DatabaseRejected,
            "invalid_database",
        ),
    ],
)
def test_late_rebuild_failure_rolls_back_both_tables_indexes_data_and_version(
    tmp_path, monkeypatch, fault, error, code
):
    store = imported(tmp_path)
    before = facts(store.path)
    with closing(sqlite3.connect(store.path)) as connection:
        old_schema = storage._schema(connection)
    monkeypatch.setattr(
        storage,
        "SHOPPING_UNIT_STATEMENTS",
        (*storage.SHOPPING_UNIT_STATEMENTS, fault),
    )
    with pytest.raises(error, match=code):
        store.initialize(require_existing=True)
    assert facts(store.path) == before
    with closing(sqlite3.connect(store.path)) as connection:
        assert storage._schema(connection) == old_schema
        assert connection.execute("PRAGMA user_version").fetchone() == (39,)
        assert connection.execute("PRAGMA foreign_key_check").fetchall() == []


def test_forged_current_version_cannot_reinterpret_historical_piece_only_sql(tmp_path):
    store = imported(tmp_path)
    with closing(sqlite3.connect(store.path, autocommit=True)) as connection:
        connection.execute("PRAGMA ignore_check_constraints=ON")
        connection.execute("UPDATE shopping_extras SET base_unit='gram' WHERE product_id IS NULL")
        connection.execute("PRAGMA user_version=40")
        old_schema = storage._schema(connection)
    before = facts(store.path)
    with pytest.raises(DatabaseRejected, match="unrelated_database"):
        store.initialize(require_existing=True)
    assert facts(store.path) == before
    with closing(sqlite3.connect(store.path)) as connection:
        assert storage._schema(connection) == old_schema
        assert connection.execute("PRAGMA user_version").fetchone() == (40,)


@pytest.mark.parametrize(
    "fault,error,code",
    [
        ("SELECT missing_named_list_column", StorageFailure, "storage_failure"),
        ("UPDATE shopping_extras SET list_id='foreign-list'", DatabaseRejected, "invalid_database"),
    ],
)
def test_named_list_rebuild_is_atomic_for_genuine_schema40(
    tmp_path, monkeypatch, fault, error, code
):
    store = imported(tmp_path, "v40-shopping-source")
    before = facts(store.path)
    with closing(sqlite3.connect(store.path)) as connection:
        old_schema = storage._schema(connection)
    monkeypatch.setattr(
        storage,
        "SHOPPING_NAMED_EXTRA_STATEMENTS",
        (*storage.SHOPPING_NAMED_EXTRA_STATEMENTS, fault),
    )
    with pytest.raises(error, match=code):
        store.initialize(require_existing=True)
    assert facts(store.path) == before
    with closing(sqlite3.connect(store.path)) as connection:
        assert storage._schema(connection) == old_schema
        assert connection.execute("PRAGMA user_version").fetchone() == (40,)


def test_schema40_invalid_original_quantity_cannot_gain_default_ownership(tmp_path):
    store = imported(tmp_path, "v40-shopping-source")
    with closing(sqlite3.connect(store.path, autocommit=True)) as connection:
        connection.execute(
            "UPDATE shopping_extras SET quantity=500000 "
            "WHERE extra_id=(SELECT extra_id FROM shopping_extras WHERE base_unit='piece' LIMIT 1)"
        )
    before = facts(store.path)
    with pytest.raises(DatabaseRejected, match="invalid_database"):
        store.initialize(require_existing=True)
    assert facts(store.path) == before
