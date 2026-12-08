"""Exercise the additive schema transition with genuine predecessor records."""

import hashlib
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest
from test_automation_sequence_execution import enabled
from test_daily_automation_control import setup

from domus.application.automation_sequences import AutomationSequences
from domus.domain.automation import AutomationSequence, WaitStep
from domus.domain.errors import StorageFailure
from domus.domain.storage import Installation
from domus.infrastructure import sqlite as storage
from domus.infrastructure.sqlite_snapshots import _verify_database
from domus.infrastructure.task_cursor import TaskCursor


@pytest.mark.parametrize(
    ("source_schema", "filename"),
    [(20, "v20-inventory-history-source.sql"), (41, "v41-automation-source.sql")],
)
def test_real_predecessor_migrates_with_exact_existing_definitions_and_receipts(
    tmp_path, monkeypatch, source_schema, filename
):
    source = (Path(__file__).parents[1] / "fixtures" / "sqlite" / filename).read_bytes()
    if source_schema == 41:
        assert hashlib.sha256(source).hexdigest() == (
            "e286ef2cb8a62d0c88d2e06f99a99ae44a9b26576d2290b8a5b1516c69f65dc3"
        )
    target = tmp_path / "domus.sqlite3"
    with closing(sqlite3.connect(target, autocommit=True)) as connection:
        connection.executescript(source.decode())
        installation = Installation(
            *connection.execute("SELECT instance_id,channel FROM installation").fetchone()
        )
        database = storage.SQLiteDatabase(target, installation)
        connection.row_factory = sqlite3.Row
        assert _verify_database(connection, database, previous=True) == source_schema
        tables = ["households", "members", "receipts", "audit", "outbox"]
        if source_schema == 41:
            tables.extend(
                [
                    "automation_draft_revisions",
                    "automation_rule_controls",
                    "automation_daily_schedules",
                    "automation_scheduled_runs",
                    "shopping_lists",
                ]
            )
        before = {name: connection.execute("SELECT * FROM " + name).fetchall() for name in tables}
    target.chmod(0o600)
    original = target.read_bytes()
    with monkeypatch.context() as patch:
        patch.setattr(
            storage, "SEQUENCE_STATEMENTS", (*storage.SEQUENCE_STATEMENTS, "not a SQL statement")
        )
        with pytest.raises(StorageFailure):
            database.initialize(require_existing=True)
    assert target.read_bytes() == original
    database.initialize(require_existing=True)
    reopened = storage.SQLiteDatabase(target, installation)
    reopened.initialize(require_existing=True)
    with closing(sqlite3.connect(target)) as connection:
        connection.row_factory = sqlite3.Row
        assert _verify_database(connection, reopened, previous=False) == 44
        assert before == {
            name: connection.execute("SELECT * FROM " + name).fetchall() for name in tables
        }
        assert (
            connection.execute("SELECT count(*) FROM automation_sequence_runs").fetchone()[0] == 0
        )


def test_schema_42_advances_without_recreating_sequence_tables(tmp_path, monkeypatch):
    with monkeypatch.context() as previous:
        previous.setattr(storage, "SCHEMA_VERSION", 42)
        previous.setattr(
            storage,
            "SCHEMA_STATEMENTS",
            storage.SCHEMA_STATEMENTS[: -len(storage.SHOPPING_AUTOMATION_EXTRA_STATEMENTS)],
        )
        daily, database, actor, clock = setup(tmp_path)
        service = AutomationSequences(
            database,
            daily.scope,
            actor,
            actor.current,
            clock,
            daily.identifiers,
            daily.planner,
            TaskCursor(clock, b"migration-42".ljust(32, b"-")),
        )
        rule, request = enabled(service, AutomationSequence("manual", None, (WaitStep(30),)))
        receipt = service.admit("manual-42", request)
        run = service.run(receipt.result.decode()["run_id"])
    with closing(sqlite3.connect(database.path)) as connection:
        connection.row_factory = sqlite3.Row
        assert _verify_database(connection, database, previous=True) == 42
    database.initialize(require_existing=True)
    with closing(sqlite3.connect(database.path)) as connection:
        connection.row_factory = sqlite3.Row
        assert _verify_database(connection, database, previous=False) == 44
    assert service.run(run.run_id) == run
    assert service.history(rule, 1, None).runs == (run,)
    assert service.admit("manual-42", request) == receipt
