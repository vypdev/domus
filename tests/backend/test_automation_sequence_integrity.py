"""Exercise refusal and compare-and-swap behavior on real SQLite sequence records."""

import sqlite3
from contextlib import closing
from dataclasses import replace

import pytest
from test_automation_sequence_execution import advance, enabled
from test_automation_sequence_execution import ready as ready

from domus.application.automation_sequence_terminal import SequenceTerminals
from domus.domain.automation import AutomationSequence, DailyTrigger, TaskStep, WaitStep
from domus.domain.automation_sequence_progress import (
    AutomationSequenceRun,
    SequenceHalt,
    SequenceProgress,
)
from domus.domain.errors import Conflict, InvalidInput, StorageFailure
from domus.domain.recurrence_time import MAX_INSTANT_MS
from domus.infrastructure.sqlite_automation_drafts import verify_automation_drafts
from domus.infrastructure.sqlite_automation_sequences import verify_automation_sequences


@pytest.mark.parametrize(
    ("statement", "reader", "error"),
    [
        (
            "UPDATE automation_sequence_runs SET status='running'",
            "run",
            "invalid_automation_sequence_record",
        ),
        (
            "UPDATE automation_sequence_runs SET "
            "document=json_set(document,'$.binding.channel','stable')",
            "run",
            "invalid_automation_sequence_scope",
        ),
        (
            "UPDATE automation_draft_revisions SET definition='{}' WHERE rule_id<>'daily'",
            "activation",
            "invalid_automation_sequence_activation",
        ),
        (
            "UPDATE automation_sequence_activations SET next_at=5",
            "activation",
            "invalid_automation_sequence_record",
        ),
        (
            "UPDATE automation_rule_controls SET enabled=0 WHERE rule_id<>'daily'",
            "checkpoint",
            "invalid_automation_sequence_activation",
        ),
        (
            "DELETE FROM automation_sequence_activations",
            "checkpoint",
            "invalid_automation_sequence_activation",
        ),
        (
            "DELETE FROM receipts WHERE action='automation.sequence.admit'",
            "checkpoint",
            "invalid_automation_sequence_admission_proof",
        ),
    ],
)
def test_persisted_scope_and_source_integrity_fail_closed(ready, statement, reader, error):
    service, _, store, _ = ready
    rule, request = enabled(service, AutomationSequence("manual", None, (WaitStep(1),)))
    run_id = service.admit("admit", request).result.decode()["run_id"]
    with closing(sqlite3.connect(store.path, autocommit=True)) as connection:
        connection.row_factory = sqlite3.Row
        connection.execute(statement)
        with pytest.raises(StorageFailure, match=error):
            if reader == "checkpoint":
                verify_automation_sequences(connection, store.installation)
            else:
                with store.read() as unit:
                    if reader == "run":
                        unit.automation_sequences.run("home", run_id)
                    else:
                        unit.automation_sequences.activation("home", rule)


def test_daily_snapshot_rejects_a_run_under_a_different_nominal_identifier(ready):
    service, engine, store, clock = ready
    rule, _ = enabled(service, AutomationSequence(DailyTrigger("08:10"), None, (WaitStep(1),)))
    clock.now.return_value = service.view(rule).active.next_time.instant_ms
    engine.admit_daily(rule, should_continue=lambda: True)
    with closing(sqlite3.connect(store.path, autocommit=True)) as connection:
        connection.execute(
            "UPDATE automation_sequence_runs SET run_id='different',"
            "document=json_set(document,'$.run_id','different')"
        )
    with (
        store.read() as unit,
        pytest.raises(StorageFailure, match="invalid_automation_sequence_record"),
    ):
        unit.automation_sequences.run("home", "different")


def test_daily_binding_rejects_a_missing_reviewed_time_or_different_nominal_minute(ready):
    service, engine, _, clock = ready
    rule, _ = enabled(service, AutomationSequence(DailyTrigger("08:10"), None, (WaitStep(1),)))
    activation = service.view(rule).active
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_activation"):
        replace(activation, next_time=None)
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_time"):
        replace(activation, plan=replace(activation.plan, trigger=DailyTrigger("09:10")))
    clock.now.return_value = activation.next_time.instant_ms
    admitted = engine.admit_daily(rule, should_continue=lambda: True)
    run = service.run(admitted.trigger_key)
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_run"):
        replace(run, admitted_at=run.admitted_at - 1)


def test_completed_sequence_checkpoint_requires_the_original_terminal_receipt(ready):
    service, engine, store, _ = ready
    _, request = enabled(service, AutomationSequence("manual", None, (WaitStep(0),)))
    run_id = service.admit("run", request).result.decode()["run_id"]
    for status in ("running", "waiting", "completed"):
        assert advance(engine, run_id).status == status
    with closing(sqlite3.connect(store.path, autocommit=True)) as connection:
        connection.row_factory = sqlite3.Row
        connection.execute("DELETE FROM receipts WHERE action='automation.sequence.settle'")
        with pytest.raises(StorageFailure, match="invalid_automation_sequence_terminal_proof"):
            verify_automation_sequences(connection, store.installation)


@pytest.mark.parametrize(
    ("step", "initial_status"),
    [(WaitStep(1), "queued"), (TaskStep("First"), "running"), (WaitStep(1), "waiting")],
)
def test_snapshot_rejects_an_unreachable_failure_transition(ready, step, initial_status):
    service, engine, store, _ = ready
    _, request = enabled(service, AutomationSequence("manual", None, (step,)))
    run_id = service.admit("run", request).result.decode()["run_id"]
    if initial_status != "queued":
        assert advance(engine, run_id).status == "running"
    if initial_status == "waiting":
        assert advance(engine, run_id).status == "waiting"
    with closing(sqlite3.connect(store.path, autocommit=True)) as connection:
        connection.row_factory = sqlite3.Row
        connection.execute(
            "UPDATE automation_sequence_runs SET status='failed',"
            "document=json_set(document,'$.status','failed','$.halt_reason','failed')"
        )
        with pytest.raises(StorageFailure, match="invalid_automation_sequence_failure_transition"):
            verify_automation_sequences(connection, store.installation)


def test_snapshot_accepts_a_failed_wait_entry_from_the_worker(ready):
    service, engine, store, clock = ready
    _, request = enabled(service, AutomationSequence("manual", None, (WaitStep(1),)))
    run_id = service.admit("run", request).result.decode()["run_id"]
    assert advance(engine, run_id).status == "running"
    clock.now.return_value = MAX_INSTANT_MS
    assert advance(engine, run_id).status == "failed"
    with closing(sqlite3.connect(store.path, autocommit=True)) as connection:
        connection.row_factory = sqlite3.Row
        verify_automation_sequences(connection, store.installation)


def test_current_task_proof_must_match_the_recorded_effect(ready):
    service, engine, store, _ = ready
    _, request = enabled(service, AutomationSequence("manual", None, (TaskStep("First"),)))
    run_id = service.admit("run", request).result.decode()["run_id"]
    advance(engine, run_id)
    created = advance(engine, run_id).receipt
    with closing(sqlite3.connect(store.path, autocommit=True)) as connection:
        connection.row_factory = sqlite3.Row
        connection.execute(
            "UPDATE receipts SET result=json_set(result,'$.occurrence_id','other') "
            "WHERE operation_id=?",
            (created.operation_id,),
        )
        with pytest.raises(StorageFailure, match="invalid_automation_sequence_task_proof"):
            verify_automation_sequences(connection, store.installation)


def test_cancellation_rejects_a_corrupt_queue_above_its_bounded_writer_limit(ready):
    service, _, store, clock = ready
    plan = AutomationSequence("manual", None, (WaitStep(1),))
    rule, _ = enabled(service, plan)
    terminals = SequenceTerminals(store, service.scope, clock, service.identifiers)
    with store.write() as unit:
        binding = unit.automation_sequences.activation("home", rule).binding
        for index in range(101):
            unit.automation_sequences.admit(
                AutomationSequenceRun(
                    binding,
                    f"invalid-queue-{index}",
                    clock.now(),
                    SequenceProgress(plan),
                    admitted_by="fixture",
                    admission_actor="fixture",
                    admission_key=f"fixture-{index}",
                )
            )
        with pytest.raises(StorageFailure, match="invalid_automation_sequence_queue"):
            terminals.cancel_pending(unit, rule)


def test_writer_preserves_the_pinned_binding_and_rejects_stale_progress(ready):
    service, engine, store, _ = ready
    rule, request = enabled(service, AutomationSequence("manual", None, (WaitStep(1),)))
    run_id = service.admit("start", request).result.decode()["run_id"]
    prior = service.run(run_id)
    with store.write() as unit:
        records = unit.automation_sequences
        state = records.activation("home", rule)
        with pytest.raises(Conflict, match="automation_sequence_binding_changed"):
            records.save_activation(
                replace(state, binding=replace(state.binding, control_revision=2))
            )
        with pytest.raises(Conflict, match="automation_sequence_already_admitted"):
            records.admit(prior)
        with pytest.raises(InvalidInput, match="invalid_automation_sequence_admission"):
            records.admit(replace(prior, revision=2))
        with pytest.raises(Conflict, match="revision_conflict"):
            records.save(prior, prior)
        with pytest.raises(InvalidInput, match="invalid_page_size"):
            records.history("home", rule, 42, 0)
    advance(engine, run_id)
    with store.write() as unit, pytest.raises(Conflict, match="revision_conflict"):
        unit.automation_sequences.save(
            prior, prior.advance(prior.progress.halt(SequenceHalt.CANCELLED))
        )
    with closing(sqlite3.connect(store.path)) as connection:
        connection.row_factory = sqlite3.Row
        # A predecessor reader must reject the explicitly versioned saved plan.
        with pytest.raises(StorageFailure, match="invalid_automation_draft_record"):
            verify_automation_drafts(connection, allow_daily=True)
