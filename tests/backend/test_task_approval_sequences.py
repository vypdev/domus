"""Verify durable admissions against the original task lifecycle and real writers."""

import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import replace

import pytest
from test_activation_compatibility import identity_at
from test_automation_sequence_execution import advance, enabled
from test_task_commands import resource
from test_task_events import prepared

from domus.application import automation_queue_limits, automation_sequence_execution
from domus.application.automation_scheduled_planning import DailyAutomationPlanner
from domus.application.automation_sequence_documents import (
    activation_document,
    read_activation,
    read_sequence_run,
    sequence_run_document,
)
from domus.application.automation_sequence_execution import (
    SequenceApprovalAuthority,
    SequenceExecution,
)
from domus.application.automation_sequence_runner import SequenceRunner
from domus.application.automation_sequences import (
    DISABLE_SEQUENCE,
    ENABLE_SEQUENCE,
    AutomationSequences,
    SequenceControlRequest,
)
from domus.application.fixed_materialization import MaintenanceScope
from domus.application.task_commands import CompleteTask, CreateTask, ReopenTask, VerifyTask
from domus.domain.automation import AutomationSequence, TaskApprovalTrigger, TaskStep, WaitStep
from domus.domain.automation_sequence_progress import SequenceStatus
from domus.domain.errors import Conflict, Forbidden, InvalidInput, NotFound, StorageFailure
from domus.domain.identity import Permission, PermissionRule
from domus.domain.task_values import TaskContent, VerificationState
from domus.infrastructure.owned_storage import open_storage
from domus.infrastructure.recurrence_time import PinnedRecurrenceTime
from domus.infrastructure.sqlite import SCHEMA_VERSION, SQLiteDatabase
from domus.infrastructure.sqlite_activation import SQLiteActivation
from domus.infrastructure.sqlite_automation_drafts import verify_automation_drafts
from domus.infrastructure.sqlite_automation_sequences import verify_automation_sequences
from domus.infrastructure.sqlite_restoration import SQLiteRestorations
from domus.infrastructure.sqlite_snapshots import SQLiteSnapshots, _verify_database
from domus.infrastructure.sqlite_tasks import SQLiteTasks
from domus.infrastructure.task_cursor import TaskCursor


@pytest.fixture
def approval(tmp_path):
    root = tmp_path / "source"
    root.mkdir(mode=0o700)
    tasks, store, actor, ids, oid, done = prepared(root, child=True)
    scope = MaintenanceScope(store.installation, "home")
    planner = DailyAutomationPlanner(PinnedRecurrenceTime())
    service = AutomationSequences(
        store,
        scope,
        actor,
        actor.current,
        tasks.clock,
        ids,
        planner,
        TaskCursor(tasks.clock, b"a" * 32),
    )
    engine = SequenceExecution(store, scope, tasks.clock, ids, planner, tasks.clock.now())
    with store.read() as unit:
        definition_id = unit.tasks.occurrence("home", oid).definition_snapshot.definition_id
    plan = AutomationSequence(
        TaskApprovalTrigger(definition_id), None, (TaskStep("From approval"), WaitStep(0))
    )
    return tasks, service, engine, store, plan, oid, done.result.decode()["cycle"]["cycle_id"]


def verify(tasks, oid, cid, revision=2, state=VerificationState.APPROVED):
    return tasks.verify(
        f"review-{oid}-{revision}", VerifyTask(oid, revision, cid, state, "Reviewed")
    )


def again(tasks, oid, cid):
    tasks.reopen("reopen", ReopenTask(oid, 3, cid, "Perform again"))
    done = tasks.complete("perform-new", CompleteTask(oid, 4, ("child",), 95))
    return done.result.decode()["cycle"]["cycle_id"]


def scan(engine, rule):
    return engine.admit_approval(rule, should_continue=lambda: True)


def test_activation_uses_commit_position_and_the_enabled_plan(approval):
    tasks, service, engine, store, plan, oid, cid = approval
    assert service.preview(plan).matched
    with store.read() as unit:
        assert len(unit.tasks.definitions("home")) == 1
    verify(tasks, oid, cid)
    rule, request = enabled(service, plan)
    assert service.view(rule).approval_title == "Test lifecycle"
    assert scan(engine, rule).status == "idle"
    service.save("save-later", rule, 1, replace(plan, steps=(TaskStep("Different"),)))
    fresh_cid = again(tasks, oid, cid)
    assert scan(engine, rule).status == "idle"
    verify(tasks, oid, fresh_cid, 5)
    result = scan(engine, rule)
    assert result.status == "admitted"
    assert service.run(result.trigger_key).progress.plan == plan
    assert service.run_view(result.trigger_key).source_task_id == oid
    with pytest.raises(Conflict, match="automation_sequence_not_runnable"):
        service.admit("manual-attempt", request)
    assert scan(engine, rule).status == "idle"


def test_rejection_other_definition_and_pre_admission_reopening(approval):
    tasks, service, engine, store, plan, oid, cid = approval
    rule, _ = enabled(service, plan)
    other = resource(tasks.create("create-other", CreateTask(TaskContent("Other"))))[1]
    done = tasks.complete("complete-other", CompleteTask(other, 1, ("child",), 90))
    verify(tasks, other, done.result.decode()["cycle"]["cycle_id"])
    assert scan(engine, rule).status == "idle"
    verify(tasks, oid, cid, state=VerificationState.REJECTED)
    fresh_cid = again(tasks, oid, cid)
    assert scan(engine, rule).status == "idle"
    verify(tasks, oid, fresh_cid, 5)
    tasks.reopen("reopen-again", ReopenTask(oid, 6, fresh_cid, "Perform again"))
    skipped = scan(engine, rule)
    assert skipped.status == "skipped"
    run = service.run(skipped.trigger_key)
    assert run.approval.reopened
    assert run.progress.status is SequenceStatus.NO_ACTION
    assert not run.results and scan(engine, rule).status == "idle"
    done = tasks.complete("perform-third", CompleteTask(oid, 7, ("child",), 96))
    verify(tasks, oid, done.result.decode()["cycle"]["cycle_id"], 8)
    assert scan(engine, rule).status == "admitted"
    with closing(sqlite3.connect(store.path)) as db:
        db.row_factory = sqlite3.Row
        assert _verify_database(db, store, previous=False) == SCHEMA_VERSION


def test_concurrent_workers_and_restart_keep_single_original_after_admission(approval):
    tasks, service, engine, store, plan, oid, cid = approval
    rule, _ = enabled(service, plan)
    verify(tasks, oid, cid)
    with ThreadPoolExecutor(2) as pool:
        outcomes = list(pool.map(lambda _: scan(engine, rule), range(2)))
    assert sorted(result.status for result in outcomes) == ["admitted", "idle"]
    admitted = next(result for result in outcomes if result.status == "admitted")
    again(tasks, oid, cid)
    run_id = admitted.trigger_key
    assert advance(engine, run_id).status == "running"
    task = advance(engine, run_id).receipt
    assert advance(engine, run_id).status == "waiting"
    waiting = service.run(run_id)
    restarted = replace(engine, transactions=SQLiteDatabase(store.path, store.installation))
    assert advance(restarted, run_id).status == "completed"
    finished = service.run(run_id)
    assert finished.results[0].task_operation_id == task.operation_id
    assert finished.results[1].deadline_ms == waiting.progress.wait_until_ms
    assert scan(restarted, rule).status == "idle"
    assert service.history(rule, 25, None).runs == (finished,)


def test_capacity_and_pages_do_not_drop_earliest_undecided_approval(approval, monkeypatch):
    tasks, service, engine, _, plan, oid, cid = approval
    monkeypatch.setattr(automation_sequence_execution, "_APPROVAL_PAGE_SIZE", 1)
    monkeypatch.setattr(automation_queue_limits, "MAX_PENDING_RULE", 1)
    rule, _ = enabled(service, plan)
    verify(tasks, oid, cid)
    worker = SequenceRunner(engine)
    admitted = worker.tick(lambda: True).steps[0]
    assert admitted.status == "admitted"
    fresh_cid = again(tasks, oid, cid)
    verify(tasks, oid, fresh_cid, 5)
    assert scan(engine, rule).status == "idle"
    assert scan(engine, rule).status == "idle"
    with pytest.raises(Conflict, match="automation_sequence_queue_full"):
        scan(engine, rule)
    for status in ("running", "running", "waiting", "completed"):
        assert advance(engine, admitted.trigger_key).status == status
    assert scan(engine, rule).status == "admitted"


def test_snapshot_before_approval_excludes_archived_facts_and_accepts_a_new_verification(
    approval, tmp_path
):
    tasks, service, engine, store, plan, oid, cid = approval
    identity_at(store.path.parent, store.installation)
    rule, _ = enabled(service, plan)
    archive, target = tmp_path / "checkpoint", tmp_path / "target"
    checkpoint = SQLiteSnapshots(store, archive, store.installation, tasks.clock).create("pending")
    historical = verify(tasks, oid, cid)
    assert scan(engine, rule).status == "admitted"
    SQLiteRestorations(store, archive, target, store.installation, tasks.clock, checkpoint).prepare(
        "restore-pending"
    )
    assert (
        SQLiteActivation(store.path.parent, store.installation, tasks.clock, target)
        .activate()
        .state
        == "active"
    )
    with closing(open_storage(store.path.parent, "edge")) as selected:
        restored_tasks = replace(tasks, transactions=selected.database)
        worker = replace(engine, transactions=selected.database)
        restored = replace(service, transactions=selected.database)
        assert scan(worker, rule).status == "idle"
        assert not restored.history(rule, 25, None).runs
        fresh = restored_tasks.verify(
            "new-key", VerifyTask(oid, 2, cid, VerificationState.APPROVED)
        )
        assert fresh.operation_id != historical.operation_id
        assert scan(worker, rule).status == "admitted"


@pytest.mark.parametrize("checkpoint_after", [False, True])
def test_restore_reconciles_original_approval_without_reissuing_effects(
    approval, tmp_path, checkpoint_after
):
    tasks, service, engine, store, plan, oid, cid = approval
    identity_at(store.path.parent, store.installation)
    rule, _ = enabled(service, plan)
    verify(tasks, oid, cid)
    archive, target = tmp_path / "checkpoint", tmp_path / "target"
    snapshots = SQLiteSnapshots(store, archive, store.installation, tasks.clock)
    if checkpoint_after:
        original = scan(engine, rule)
        checkpoint = snapshots.create("after-admission")
    else:
        checkpoint = snapshots.create("before-admission")
        original = scan(engine, rule)
    assert original.status == "admitted"
    assert advance(engine, original.trigger_key).status == "running"
    assert advance(engine, original.trigger_key).receipt is not None
    SQLiteRestorations(store, archive, target, store.installation, tasks.clock, checkpoint).prepare(
        "restore-approval"
    )
    assert (
        SQLiteActivation(store.path.parent, store.installation, tasks.clock, target)
        .activate()
        .state
        == "active"
    )
    with closing(open_storage(store.path.parent, "edge")) as selected:
        restored = replace(service, transactions=selected.database)
        worker = replace(engine, transactions=selected.database)
        if checkpoint_after:
            assert scan(worker, rule).status == "idle"
            original_run = restored.run(original.trigger_key)
            assert original_run.progress.status is SequenceStatus.QUEUED
            assert advance(worker, original.trigger_key).status == "running"
            assert advance(worker, original.trigger_key).receipt.historical
        else:
            recovered = scan(worker, rule)
            assert recovered.status == "retained" and recovered.receipt.historical
            assert recovered.receipt.operation_id == original.receipt.operation_id
            assert restored.history(rule, 25, None).runs == ()
        restored_tasks = replace(tasks, transactions=selected.database)
        fresh_cid = again(restored_tasks, oid, cid)
        verify(restored_tasks, oid, fresh_cid, 5)
        assert scan(worker, rule).status == "admitted"


def test_permissions_and_disabled_activation_hide_source_and_block_future_admission(approval):
    tasks, service, engine, store, plan, oid, cid = approval
    with pytest.raises(NotFound):
        service.preview(replace(plan, trigger=TaskApprovalTrigger("missing")))
    rule, request = enabled(service, plan)
    verify(tasks, oid, cid)
    admitted = scan(engine, rule)
    fresh_cid = again(tasks, oid, cid)
    verify(tasks, oid, fresh_cid, 5)
    service.configure("stop-rule", DISABLE_SEQUENCE, request)
    with pytest.raises(Forbidden, match="automation_sequence_grant_denied"):
        scan(engine, rule)
    service.configure("restart-rule", ENABLE_SEQUENCE, SequenceControlRequest(rule, 1, 2))
    assert scan(engine, rule).status == "idle"
    with store.write() as unit:
        owner = unit.members.by_user("home", service.read_actor().ha_user_id)
        unit.members.save(
            replace(
                owner,
                revision=owner.revision + 1,
                exceptions=(PermissionRule(Permission.TASKS_READ, False),),
            ),
            owner.revision,
        )
    assert service.view(rule).approval_title is None
    assert service.run_view(admitted.trigger_key).source_task_id is None
    with pytest.raises(Forbidden):
        service.preview(plan)
    with pytest.raises(Forbidden):
        service.save("denied", None, 0, plan)


def test_approval_run_proofs_reject_wrong_grant_replay_and_schema(approval, monkeypatch):
    tasks, service, engine, store, plan, oid, cid = approval
    rule, _ = enabled(service, plan)
    manual, _ = enabled(service, AutomationSequence("manual", None, (WaitStep(0),)), "manual")
    with pytest.raises(Conflict, match="automation_sequence_requires_approval"):
        scan(engine, manual)
    assert engine.admit_approval(rule, should_continue=lambda: False).status == "stopped"
    active = service.view(rule).active
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_activation"):
        replace(active, approval_cursor=None)
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_activation"):
        replace(service.view(manual).active, approval_cursor=0)
    assert read_activation(activation_document(active).encoded, plan) == active
    verify(tasks, oid, cid)
    admitted = scan(engine, rule)
    initial = service.run(admitted.trigger_key)
    with store.write() as unit:
        command = admitted.receipt.command
        authority = SequenceApprovalAuthority(engine.scope, active, command)
        with pytest.raises(Forbidden, match="automation_sequence_grant_denied"):
            authority.require(replace(command, key="wrong"), unit)
        with pytest.raises(Forbidden, match="automation_sequence_grant_denied"):
            authority.require(command, unit)
        unit.automation_sequences.save_activation(active)
    assert read_sequence_run(sequence_run_document(initial).encoded) == initial
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_run"):
        replace(initial.approval, reopened=1)
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_run"):
        replace(initial, run_id="unexpected")
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_run"):
        replace(initial, progress=replace(initial.progress, plan=service.view(manual).draft.rule))
    with monkeypatch.context() as patch:
        patch.setattr(
            automation_sequence_execution,
            "original_sequence_admission",
            lambda _: replace(initial, approval=replace(initial.approval, occurrence_id="wrong")),
        )
        with pytest.raises(StorageFailure, match="invalid_automation_sequence_admission"):
            scan(engine, rule)
    assert scan(engine, rule).receipt == admitted.receipt
    with closing(sqlite3.connect(store.path)) as db:
        db.row_factory = sqlite3.Row
        with pytest.raises(StorageFailure, match="invalid_automation_draft_record"):
            verify_automation_drafts(db, allow_daily=True, allow_sequences=True)
        db.execute(
            "UPDATE receipts SET payload_fingerprint=? WHERE operation_id=?",
            ("0" * 64, admitted.receipt.operation_id),
        )
        with pytest.raises(StorageFailure, match="invalid_automation_sequence_admission_proof"):
            verify_automation_sequences(db, store.installation)


def test_missing_source_preserves_visible_history_but_refuses_a_new_unproven_admission(
    approval, monkeypatch
):
    tasks, service, engine, _, plan, oid, cid = approval
    rule, _ = enabled(service, plan)
    worker = SequenceRunner(engine)
    assert worker.tick(iter((True, False)).__next__).status == "stopped"
    verify(tasks, oid, cid)
    admitted = scan(engine, rule)
    with monkeypatch.context() as patch:
        patch.setattr(SQLiteTasks, "occurrence", lambda *_: None)
        assert service.run_view(admitted.trigger_key).source_task_id is None
        assert len(service.history(rule, 25, None).runs) == 1
    fresh_cid = again(tasks, oid, cid)
    verify(tasks, oid, fresh_cid, 5)
    page = automation_sequence_execution.lifecycle_page

    def vanished(*args):
        events = page(*args)
        monkeypatch.setattr(SQLiteTasks, "occurrence", lambda *_: None)
        return events

    monkeypatch.setattr(automation_sequence_execution, "lifecycle_page", vanished)
    with pytest.raises(StorageFailure, match="invalid_task_event"):
        scan(engine, rule)
