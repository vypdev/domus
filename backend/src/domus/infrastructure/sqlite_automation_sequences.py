"""Persist versioned sequence bindings, fair queues and exact run history."""

import sqlite3
from dataclasses import dataclass, replace
from typing import cast

from domus.application.automation_sequence_documents import (
    activation_document,
    read_activation,
    read_sequence_run,
    sequence_run_document,
)
from domus.application.automation_sequence_execution import (
    ADMIT_APPROVAL_SEQUENCE,
    ADMIT_DAILY_SEQUENCE,
    original_sequence_admission,
)
from domus.application.automation_sequence_terminal import initial_run, original_terminal
from domus.application.automation_sequences import ADMIT_SEQUENCE
from domus.application.task_requests import CreateTask
from domus.domain.automation import (
    SHOPPING_REQUEST_ACTION,
    AutomationSequence,
    ShoppingStep,
    TaskStep,
    WaitStep,
)
from domus.domain.automation_sequence_progress import (
    AutomationSequenceRun,
    SequenceActivation,
    SequenceStatus,
    SequenceStepResult,
    sequence_daily_key,
    sequence_step_key,
)
from domus.domain.errors import Conflict, InvalidInput, StorageFailure
from domus.domain.shopping_needs import ShoppingAutomationSource, shopping_units
from domus.domain.storage import CommandKey, Installation, JsonDocument
from domus.infrastructure.sqlite_automation_controls import SQLiteAutomationControls
from domus.infrastructure.sqlite_receipts import SQLiteReceipts
from domus.infrastructure.sqlite_shopping import SQLiteShopping

SEQUENCE_TABLES = {"automation_sequence_activations", "automation_sequence_runs"}
_PENDING = "'queued','running','waiting'"
_DRAFT_REFERENCE = (
    "FOREIGN KEY(household_id,rule_id,rule_revision) "
    "REFERENCES automation_draft_revisions(household_id,rule_id,revision)"
)
SEQUENCE_STATEMENTS = (
    "CREATE TABLE automation_sequence_activations("
    "household_id TEXT NOT NULL, rule_id TEXT NOT NULL, rule_revision INTEGER NOT NULL, "
    "next_at INTEGER, document TEXT NOT NULL, PRIMARY KEY(household_id,rule_id), "
    + _DRAFT_REFERENCE
    + ")",
    "CREATE INDEX automation_sequence_due "
    "ON automation_sequence_activations(household_id,rule_id,next_at) WHERE next_at IS NOT NULL",
    "CREATE TABLE automation_sequence_runs("
    "ordinal INTEGER PRIMARY KEY AUTOINCREMENT, household_id TEXT NOT NULL, "
    "run_id TEXT NOT NULL, rule_id TEXT NOT NULL, rule_revision INTEGER NOT NULL, "
    "revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>=1), "
    "status TEXT NOT NULL CHECK(status IN "
    "('queued','running','waiting','completed','no_action','cancelled','denied','failed')), "
    "wait_until INTEGER, document TEXT NOT NULL, UNIQUE(household_id,run_id), "
    + _DRAFT_REFERENCE
    + ")",
    "CREATE INDEX automation_sequence_pending "
    "ON automation_sequence_runs(household_id,rule_id,ordinal) "
    f"WHERE status IN ({_PENDING})",
    "CREATE INDEX automation_sequence_history "
    "ON automation_sequence_runs(household_id,rule_id,ordinal DESC)",
)
_ACTIVATIONS = (
    "SELECT r.*,d.definition FROM automation_sequence_activations r "
    "JOIN automation_draft_revisions d USING(household_id,rule_id) "
    "WHERE d.revision=r.rule_revision"
)
_RUNS = (
    "SELECT r.*,d.definition FROM automation_sequence_runs r "
    "JOIN automation_draft_revisions d USING(household_id,rule_id) "
    "WHERE d.revision=r.rule_revision"
)


def _limit(value: int, maximum: int) -> None:
    if type(value) is not int or not 1 <= value <= maximum:
        raise InvalidInput("invalid_page_size")


def _headers(row: sqlite3.Row, *values: tuple[str, object]) -> None:
    if any(type(row[key]) is not type(value) or row[key] != value for key, value in values):
        raise StorageFailure("invalid_automation_sequence_record")


@dataclass
class SQLiteAutomationSequences:
    connection: sqlite3.Connection
    installation: Installation

    def _activation(self, row: sqlite3.Row) -> SequenceActivation:
        try:
            plan = AutomationSequence.from_document(JsonDocument(row["definition"]))
        except InvalidInput:
            raise StorageFailure("invalid_automation_sequence_activation") from None
        activation = read_activation(row["document"], plan)
        binding = activation.binding
        _headers(
            row,
            ("household_id", binding.household_id),
            ("rule_id", binding.rule_id),
            ("rule_revision", binding.rule_revision),
            ("next_at", None if activation.next_time is None else activation.next_time.instant_ms),
        )
        self._scope(binding.installation)
        return activation

    def _scope(self, installation: Installation) -> None:
        if installation != self.installation:
            raise StorageFailure("invalid_automation_sequence_scope")

    def _run(self, row: sqlite3.Row) -> AutomationSequenceRun:
        run = read_sequence_run(row["document"])
        binding = run.binding
        _headers(
            row,
            ("household_id", binding.household_id),
            ("rule_id", binding.rule_id),
            ("rule_revision", binding.rule_revision),
            ("run_id", run.run_id),
            ("status", run.progress.status.value),
            ("wait_until", run.progress.wait_until_ms),
            ("revision", run.revision),
            ("definition", run.progress.plan.document().encoded),
        )
        self._scope(binding.installation)
        if run.planned is not None and run.run_id != sequence_daily_key(binding, run.planned):
            raise StorageFailure("invalid_automation_sequence_record")
        return run

    def activation(self, household_id: str, rule_id: str) -> SequenceActivation | None:
        row = self.connection.execute(
            _ACTIVATIONS + " AND r.household_id=? AND r.rule_id=?", (household_id, rule_id)
        ).fetchone()
        return None if row is None else self._activation(row)

    def save_activation(self, value: SequenceActivation) -> None:
        binding = value.binding
        self._scope(binding.installation)
        control = SQLiteAutomationControls(self.connection).get(
            binding.household_id, binding.rule_id
        )
        if not binding.permits(control):
            raise Conflict("automation_sequence_binding_changed")
        self.connection.execute(
            "INSERT INTO automation_sequence_activations VALUES(?,?,?,?,?) "
            "ON CONFLICT(household_id,rule_id) DO UPDATE SET "
            "rule_revision=excluded.rule_revision,next_at=excluded.next_at,document=excluded.document",
            (
                binding.household_id,
                binding.rule_id,
                binding.rule_revision,
                None if value.next_time is None else value.next_time.instant_ms,
                activation_document(value).encoded,
            ),
        )

    def retire(self, household_id: str, rule_id: str) -> None:
        self.connection.execute(
            "DELETE FROM automation_sequence_activations WHERE household_id=? AND rule_id=?",
            (household_id, rule_id),
        )

    def due(self, household_id: str, through: int, after: str, limit: int) -> tuple[str, ...]:
        _limit(limit, 100)
        return tuple(
            row[0]
            for row in self.connection.execute(
                "SELECT rule_id FROM automation_sequence_activations "
                "WHERE household_id=? AND rule_id>? AND next_at<=? ORDER BY rule_id LIMIT ?",
                (household_id, after, through, limit),
            )
        )

    def approval_rules(self, household_id: str, after: str, limit: int) -> tuple[str, ...]:
        _limit(limit, 100)
        return tuple(
            row[0]
            for row in self.connection.execute(
                "SELECT rule_id FROM automation_sequence_activations "
                "WHERE household_id=? AND rule_id>? "
                "AND json_type(document,'$.approval_cursor')='integer' ORDER BY rule_id LIMIT ?",
                (household_id, after, limit),
            )
        )

    def pending_count(self, household_id: str, *, rule_id: str | None = None, limit: int) -> int:
        _limit(limit, 1001)
        scope, parameters = ("", ()) if rule_id is None else (" AND rule_id=?", (rule_id,))
        return int(
            self.connection.execute(
                "SELECT count(*) FROM (SELECT 1 FROM automation_sequence_runs "
                f"WHERE household_id=? AND status IN ({_PENDING}){scope} LIMIT ?)",
                (household_id, *parameters, limit),
            ).fetchone()[0]
        )

    def run(self, household_id: str, run_id: str) -> AutomationSequenceRun | None:
        row = self.connection.execute(
            _RUNS + " AND r.household_id=? AND r.run_id=?", (household_id, run_id)
        ).fetchone()
        return None if row is None else self._run(row)

    def admit(self, run: AutomationSequenceRun) -> None:
        binding = run.binding
        self._scope(binding.installation)
        expected = (
            SequenceStatus.NO_ACTION
            if run.approval is not None and run.approval.reopened
            else SequenceStatus.QUEUED
        )
        if run.revision != 1 or run.progress.status is not expected:
            raise InvalidInput("invalid_automation_sequence_admission")
        changed = self.connection.execute(
            "INSERT INTO automation_sequence_runs "
            "(household_id,run_id,rule_id,rule_revision,revision,status,wait_until,document) "
            "VALUES(?,?,?,?,?,?,NULL,?) ON CONFLICT(household_id,run_id) DO NOTHING",
            (
                binding.household_id,
                run.run_id,
                binding.rule_id,
                binding.rule_revision,
                run.revision,
                run.progress.status.value,
                sequence_run_document(run).encoded,
            ),
        ).rowcount
        if changed != 1:
            raise Conflict("automation_sequence_already_admitted")

    def save(self, previous: AutomationSequenceRun, run: AutomationSequenceRun) -> None:
        binding = run.binding
        self._scope(binding.installation)
        if (
            run.revision != previous.revision + 1
            or run.progress.plan != previous.progress.plan
            or run.results[: len(previous.results)] != previous.results
            or replace(
                run,
                progress=previous.progress,
                results=previous.results,
                revision=previous.revision,
            )
            != previous
        ):
            raise Conflict("revision_conflict")
        changed = self.connection.execute(
            "UPDATE automation_sequence_runs SET revision=?,status=?,wait_until=?,document=? "
            "WHERE household_id=? AND run_id=? AND revision=?",
            (
                run.revision,
                run.progress.status.value,
                run.progress.wait_until_ms,
                sequence_run_document(run).encoded,
                binding.household_id,
                run.run_id,
                previous.revision,
            ),
        ).rowcount
        if changed != 1:
            raise Conflict("revision_conflict")

    def eligible(
        self, household_id: str, now: int, after: str, limit: int
    ) -> tuple[tuple[str, str], ...]:
        _limit(limit, 100)
        return tuple(
            (row["rule_id"], row["run_id"])
            for row in self.connection.execute(
                "SELECT rule_id,run_id FROM automation_sequence_runs r "
                f"WHERE household_id=? AND rule_id>? AND status IN ({_PENDING}) "
                "AND (wait_until IS NULL OR wait_until<=?) AND NOT EXISTS ("
                "SELECT 1 FROM automation_sequence_runs p "
                "WHERE p.household_id=r.household_id AND p.rule_id=r.rule_id "
                f"AND p.status IN ({_PENDING}) AND p.ordinal<r.ordinal) "
                "ORDER BY rule_id LIMIT ?",
                (household_id, after, now, limit),
            )
        )

    def pending(
        self, household_id: str, rule_id: str, *, limit: int = 101
    ) -> tuple[AutomationSequenceRun, ...]:
        _limit(limit, 101)
        return tuple(
            self._run(row)
            for row in self.connection.execute(
                _RUNS + f" AND r.household_id=? AND r.rule_id=? AND r.status IN ({_PENDING}) "
                "ORDER BY r.ordinal LIMIT ?",
                (household_id, rule_id, limit),
            )
        )

    def history(
        self, household_id: str, rule_id: str, before: int, limit: int
    ) -> tuple[tuple[int, AutomationSequenceRun], ...]:
        _limit(limit, 101)
        return tuple(
            (row["ordinal"], self._run(row))
            for row in self.connection.execute(
                _RUNS + " AND r.household_id=? AND r.rule_id=? AND r.ordinal<? "
                "ORDER BY r.ordinal DESC LIMIT ?",
                (household_id, rule_id, before, limit),
            )
        )


def _verify_shopping_effect(
    connection: sqlite3.Connection,
    run: AutomationSequenceRun,
    step: ShoppingStep,
    result: SequenceStepResult,
    receipts: SQLiteReceipts,
) -> tuple[str, str] | None:
    effect = result.shopping
    assert effect is not None
    binding = run.binding
    home = binding.household_id
    receipt = receipts.get(
        CommandKey(
            home,
            binding.principal,
            SHOPPING_REQUEST_ACTION,
            sequence_step_key(run.run_id, result.index),
        )
    )
    if (
        receipt is None
        or receipt.operation_id != effect.operation_id
        or receipt.created_at != result.completed_at
        or receipt.payload_fingerprint != step.document().fingerprint
        or receipt.result.decode() != {"extra_id": effect.extra_id, "list_id": step.list_id}
        or effect.list_id != step.list_id
    ):
        raise StorageFailure("invalid_automation_sequence_shopping_proof")
    extra = SQLiteShopping(connection).extra(home, effect.extra_id)
    if receipt.historical:
        if extra is not None:
            raise StorageFailure("invalid_automation_sequence_shopping_proof")
        return None
    row = connection.execute(
        "SELECT list_id FROM shopping_extras WHERE household_id=? AND extra_id=?",
        (home, effect.extra_id),
    ).fetchone()
    if (
        row is None
        or row["list_id"] != step.list_id
        or extra is None
        or extra.product_id != step.product_id
        or extra.base_unit is not step.base_unit
        or extra.quantity != shopping_units(step.quantity, step.base_unit)
        or extra.automation
        != ShoppingAutomationSource(
            binding.rule_id, binding.rule_revision, run.run_id, result.index
        )
    ):
        raise StorageFailure("invalid_automation_sequence_shopping_proof")
    return home, effect.extra_id


def verify_automation_sequences(
    connection: sqlite3.Connection, installation: Installation, *, allow_shopping: bool = True
) -> None:
    sequences = SQLiteAutomationSequences(connection, installation)
    controls = SQLiteAutomationControls(connection)
    shopping_effects: set[tuple[str, str]] = set()
    for row in connection.execute(_ACTIVATIONS):
        binding = sequences._activation(row).binding
        if not binding.permits(controls.get(binding.household_id, binding.rule_id)):
            raise StorageFailure("invalid_automation_sequence_activation")
    for row in connection.execute(_RUNS):
        run = sequences._run(row)
        binding = run.binding
        home, rule = binding.household_id, binding.rule_id
        if run.progress.status.pending:
            active = sequences.activation(home, rule)
            if active is None or active.binding != binding:
                raise StorageFailure("invalid_automation_sequence_activation")
        receipts = SQLiteReceipts(connection)
        if run.approval is not None:
            command = CommandKey(home, binding.principal, ADMIT_APPROVAL_SEQUENCE, run.run_id)
        elif run.planned is not None:
            command = CommandKey(home, binding.principal, ADMIT_DAILY_SEQUENCE, run.run_id)
        else:
            command = CommandKey(
                home, cast(str, run.admission_actor), ADMIT_SEQUENCE, cast(str, run.admission_key)
            )
        admission = receipts.get(command)
        if (
            admission is None
            or admission.historical
            or original_sequence_admission(admission) != initial_run(run)
        ):
            raise StorageFailure("invalid_automation_sequence_admission_proof")
        if run.approval is not None:
            payload = JsonDocument.from_value(
                {"plan": run.progress.plan.document().encoded, "event_key": run.approval.event_key}
            )
            if admission.payload_fingerprint != payload.fingerprint:
                raise StorageFailure("invalid_automation_sequence_admission_proof")
            if run.approval.reopened:
                continue
        progress = run.progress
        if progress.status is SequenceStatus.FAILED:
            # Only wait entry can fail. The condition matched and no deadline was committed.
            if (
                progress.condition_matched is not True
                or not isinstance(progress.step, WaitStep)
                or progress.wait_until_ms is not None
            ):
                raise StorageFailure("invalid_automation_sequence_failure_transition")
        elif not progress.status.pending:
            terminal = original_terminal(receipts, run)
            if terminal is None or replace(terminal, revision=run.revision) != run:
                raise StorageFailure("invalid_automation_sequence_terminal_proof")
        for result in run.results:
            step = run.progress.plan.step_at(result.index)
            if isinstance(step, ShoppingStep):
                if not allow_shopping:
                    raise StorageFailure("invalid_automation_sequence_shopping_proof")
                current = _verify_shopping_effect(connection, run, step, result, receipts)
                if current is not None:
                    shopping_effects.add(current)
                continue
            if not isinstance(step, TaskStep):
                continue
            effect = receipts.get(
                CommandKey(
                    home,
                    binding.principal,
                    "task.create",
                    sequence_step_key(run.run_id, result.index),
                )
            )
            if (
                effect is None
                or effect.operation_id != result.task_operation_id
                or effect.created_at != result.completed_at
                or effect.payload_fingerprint != CreateTask(step.task).document().fingerprint
                or effect.result.decode().get("occurrence_id") != result.task_occurrence_id
            ):
                raise StorageFailure("invalid_automation_sequence_task_proof")
    if allow_shopping:
        recorded = {
            (row["household_id"], row["extra_id"])
            for row in connection.execute(
                "SELECT household_id,extra_id FROM shopping_extras "
                "WHERE automation_rule_id IS NOT NULL"
            )
        }
        if recorded != shopping_effects:
            raise StorageFailure("invalid_automation_sequence_shopping_proof")
