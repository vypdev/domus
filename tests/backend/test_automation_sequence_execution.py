"""Exercise sequence commands, real SQLite writers and restarts through the same engine."""

import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from dataclasses import replace

import pytest
from test_activation_compatibility import identity_at
from test_daily_automation_control import setup

from domus.application import automation_queue_limits, automation_sequence_execution
from domus.application.automation_sequence_execution import (
    SequenceDailyAuthority,
    SequenceExecution,
    SequenceTaskAuthority,
    original_sequence_admission,
)
from domus.application.automation_sequence_runner import SequenceRunner
from domus.application.automation_sequence_terminal import SequenceTerminals
from domus.application.automation_sequences import (
    ADMIT_SEQUENCE,
    ADOPT_SEQUENCE_POLICY,
    DISABLE_SEQUENCE,
    ENABLE_SEQUENCE,
    RETRY_SEQUENCE,
    SAVE_SEQUENCE,
    STOP_SEQUENCE,
    AutomationSequences,
    SequenceControlRequest,
    SequenceHumanAuthority,
)
from domus.application.inventory import InventoryCommands
from domus.application.task_requests import CreateTask
from domus.domain.automation import (
    AutomationConditionResult,
    AutomationSequence,
    ConditionGroup,
    DailyTrigger,
    StockCondition,
    TaskStep,
    WaitStep,
)
from domus.domain.automation_sequence_progress import (
    AutomationSequenceRun,
    SequenceProgress,
    SequenceStatus,
    sequence_step_key,
)
from domus.domain.errors import (
    Conflict,
    DatabaseRejected,
    Forbidden,
    IntegrationUnavailable,
    InvalidInput,
    NotFound,
    StorageFailure,
)
from domus.domain.identity import MemberStatus, Permission, PermissionRule
from domus.domain.inventory import BaseUnit
from domus.domain.recurrence_time import MAX_INSTANT_MS
from domus.domain.storage import CommandKey, JsonDocument
from domus.domain.task_material_values import MaterialQuantity
from domus.domain.task_values import TaskContent
from domus.infrastructure.owned_storage import open_storage
from domus.infrastructure.sqlite import SCHEMA_VERSION, SQLiteDatabase
from domus.infrastructure.sqlite_activation import SQLiteActivation
from domus.infrastructure.sqlite_automation_drafts import SQLiteAutomationDrafts
from domus.infrastructure.sqlite_automation_sequences import SQLiteAutomationSequences
from domus.infrastructure.sqlite_restoration import SQLiteRestorations
from domus.infrastructure.sqlite_snapshots import SQLiteSnapshots, _verify_database
from domus.infrastructure.task_cursor import TaskCursor


@pytest.fixture
def ready(tmp_path):
    prior, store, actor, clock = setup(tmp_path)
    sequences = AutomationSequences(
        store,
        prior.scope,
        actor,
        actor.current,
        clock,
        prior.identifiers,
        prior.planner,
        TaskCursor(clock, b"sequence-cursor-key".ljust(32, b"-")),
    )
    execution = SequenceExecution(
        store, prior.scope, clock, prior.identifiers, prior.planner, clock.now()
    )
    return sequences, execution, store, clock


def enabled(service, plan, tag="initial"):
    receipt = service.save("save-" + tag, None, 0, plan)
    rule_id = receipt.result.decode()["rule_id"]
    review = service.view(rule_id)
    assert review.active is None
    requested = SequenceControlRequest(rule_id, 1, 0, review.proposed)
    service.configure("enable-" + tag, ENABLE_SEQUENCE, requested)
    return rule_id, SequenceControlRequest(rule_id, 1, 1)


def advance(engine, run_id):
    return engine.advance(run_id, should_continue=lambda: True)


def test_sequence_restart_resumes_exact_deadline_and_settles_task_receipts_once(ready):
    service, engine, store, clock = ready
    plan = AutomationSequence("manual", None, (TaskStep("First"), WaitStep(2), TaskStep("Next")))
    rule_id, request = enabled(service, plan)
    receipt = service.admit("run", request)
    run_id = receipt.result.decode()["run_id"]
    assert service.original(ADMIT_SEQUENCE, "run") == receipt
    assert service.admit("run", request) == receipt
    assert advance(engine, run_id).status == "running"
    first = advance(engine, run_id)
    assert first.receipt is not None
    assert advance(engine, run_id).status == "waiting"
    waiting = service.run(run_id)
    deadline = waiting.progress.wait_until_ms
    reopened = SQLiteDatabase(store.path, store.installation)
    worker = replace(engine, transactions=reopened, startup_ms=deadline - 1)
    clock.now.return_value = deadline - 1
    assert advance(worker, run_id).status == "waiting"
    assert service.run(run_id) == waiting
    clock.now.return_value = deadline
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).status == "completed"
    assert advance(worker, run_id).receipt is None
    finished = service.run(run_id)
    assert [result.index for result in finished.results] == [0, 1, 2]
    assert finished.results[0].task_operation_id == first.receipt.operation_id
    assert finished.results[1].deadline_ms == deadline
    with reopened.read() as unit:
        assert len(unit.tasks.definitions("home")) == 2
        proof = unit.receipts.get(
            CommandKey(
                "home", finished.binding.principal, "task.create", sequence_step_key(run_id, 2)
            )
        )
        assert proof.operation_id == finished.results[2].task_operation_id
    assert service.history(rule_id, 1, None).runs == (finished,)
    with closing(sqlite3.connect(store.path)) as db:
        db.row_factory = sqlite3.Row
        assert _verify_database(db, store, previous=False) == SCHEMA_VERSION


def test_same_manual_command_is_atomic_under_concurrent_writers(ready):
    service, _, store, _ = ready
    _, request = enabled(service, AutomationSequence("manual", None, (WaitStep(0),)))
    competitor = replace(service, transactions=SQLiteDatabase(store.path, store.installation))
    with ThreadPoolExecutor(2) as pool:
        first, second = pool.map(
            lambda instance: instance.admit("same", request), (service, competitor)
        )
    assert first == second
    assert len(service.history(request.rule_id, 10, None).runs) == 1
    with pytest.raises(Conflict, match="idempotency_conflict"):
        service.admit("same", replace(request, revision=2))


def test_waiting_run_blocks_younger_work_for_its_rule_only(ready):
    service, engine, _, clock = ready
    plan = AutomationSequence("manual", None, (WaitStep(10),))
    _, target = enabled(service, plan)
    _, other = enabled(service, plan, "other")
    one = service.admit("a", target).result.decode()["run_id"]
    two = service.admit("b", target).result.decode()["run_id"]
    independent = service.admit("c", other).result.decode()["run_id"]
    runner = SequenceRunner(engine)
    assert len(runner.tick(lambda: True).steps) == 2
    assert len(runner.tick(lambda: True).steps) == 2
    assert runner.tick(lambda: True).status == "idle"
    assert advance(engine, two).status == "queued"
    assert service.run(independent).progress.status is SequenceStatus.WAITING
    clock.now.return_value = service.run(one).progress.wait_until_ms
    assert advance(engine, one).status == "completed"
    assert advance(engine, two).status == "running"


def test_enabling_new_revision_preserves_committed_effect_and_stops_pending_work(ready):
    service, engine, store, _ = ready
    plan = AutomationSequence(
        "manual", None, (TaskStep("Settled"), WaitStep(5), TaskStep("Retired"))
    )
    rule_id, request = enabled(service, plan)
    run_id = service.admit("prior-run", request).result.decode()["run_id"]
    advance(engine, run_id)
    advance(engine, run_id)
    advance(engine, run_id)
    edited = service.save("edit", rule_id, 1, replace(plan, steps=(TaskStep("New"),)))
    assert service.original(SAVE_SEQUENCE, "edit") == edited
    view = service.view(rule_id)
    assert view.draft.revision == 2 and view.active.plan == plan
    service.configure("replace", ENABLE_SEQUENCE, replace(request, revision=2))
    stopped = service.run(run_id)
    assert stopped.progress.status is SequenceStatus.CANCELLED
    assert len(stopped.results) == 1
    with pytest.raises(Conflict, match="automation_sequence_retry_unavailable"):
        service.change_run("try-stopped", RETRY_SEQUENCE, run_id, stopped.revision)
    with store.read() as unit:
        assert len(unit.tasks.definitions("home")) == 1
    assert advance(engine, run_id).status == "cancelled"


def test_stop_and_disable_serialize_and_cannot_reactivate_old_run(ready):
    service, engine, _, _ = ready
    rule_id, request = enabled(service, AutomationSequence("manual", None, (WaitStep(10),)))
    first = service.admit("one", request).result.decode()["run_id"]
    next_run = service.admit("two", request).result.decode()["run_id"]
    stop = service.change_run("stop", STOP_SEQUENCE, first, 1)
    assert service.change_run("stop", STOP_SEQUENCE, first, 1) == stop
    assert advance(engine, first).status == "cancelled"
    service.configure("disable", DISABLE_SEQUENCE, request)
    assert service.view(rule_id).active is None
    assert advance(engine, next_run).status == "cancelled"
    with pytest.raises(Conflict, match="revision_conflict"):
        service.admit("denied", request)
    service.configure("again", ENABLE_SEQUENCE, replace(request, expected_control_revision=2))
    assert advance(engine, next_run).status == "cancelled"


def test_due_daily_trigger_occurred_once_and_kept_approved_policy_on_restart(ready):
    service, engine, store, clock = ready
    rule_id, _ = enabled(service, AutomationSequence(DailyTrigger("07:15"), None, (WaitStep(0),)))
    approved = service.view(rule_id).active.next_time
    clock.now.return_value = approved.instant_ms
    competitor = replace(engine, transactions=SQLiteDatabase(store.path, store.installation))
    with ThreadPoolExecutor(2) as pool:
        steps = list(
            pool.map(
                lambda instance: instance.admit_daily(rule_id, should_continue=lambda: True),
                (engine, competitor),
            )
        )
    assert sorted(step.status for step in steps) == ["admitted", "future"]
    run = service.history(rule_id, 1, None).runs[0]
    assert run.planned == approved and run.admitted_by is None
    new_time = service.view(rule_id).active.next_time
    clock.now.return_value = new_time.instant_ms + 86_400_000
    restarted = replace(engine, transactions=competitor.transactions, startup_ms=clock.now())
    assert restarted.admit_daily(rule_id, should_continue=lambda: True).status == "future"
    assert service.view(rule_id).active.next_time.instant_ms > clock.now()
    advance(restarted, run.run_id)
    advance(restarted, run.run_id)
    assert advance(restarted, run.run_id).status == "completed"
    assert service.history(rule_id, 10, None).runs[0].planned == approved


def test_failed_wait_retry_retains_cursor_and_checks_current_grant(ready):
    service, engine, _, clock = ready
    _, request = enabled(service, AutomationSequence("manual", None, (WaitStep(1),)))
    run_id = service.admit("run", request).result.decode()["run_id"]
    assert advance(engine, run_id).status == "running"
    clock.now.return_value = MAX_INSTANT_MS
    assert advance(engine, run_id).status == "failed"
    prior = service.run(run_id)
    clock.now.return_value = 10_000
    with pytest.raises(Conflict, match="revision_conflict"):
        service.change_run("outdated", RETRY_SEQUENCE, run_id, prior.revision - 1)
    newer_id = service.admit("newer", request).result.decode()["run_id"]
    assert advance(engine, newer_id).status == "running"
    with pytest.raises(Conflict, match="automation_sequence_retry_unavailable"):
        service.change_run("busy", RETRY_SEQUENCE, run_id, prior.revision)
    service.change_run("stop-newer", STOP_SEQUENCE, newer_id, service.run(newer_id).revision)
    service.change_run("retry", RETRY_SEQUENCE, run_id, prior.revision)
    retried = service.run(run_id)
    assert retried.progress.condition_matched is True and retried.results == prior.results
    assert advance(engine, run_id).status == "waiting"
    assert service.run(run_id).progress.wait_until_ms == 11_000


def test_bounded_pages_are_scoped_by_query_and_cursors_do_not_expose_other_rules(ready):
    service, _, _, _ = ready
    plan = AutomationSequence("manual", None, (WaitStep(0),))
    first, request = enabled(service, plan)
    second, _ = enabled(service, plan, "another")
    assert first != second
    listed = service.drafts(1, None)
    assert len(listed.drafts) == 1 and listed.next_cursor is not None
    assert service.drafts(1, listed.next_cursor).drafts[0] != listed.drafts[0]
    service.admit("one", request)
    service.admit("two", request)
    history = service.history(first, 1, None)
    assert len(history.runs) == 1 and history.next_cursor is not None
    older = service.history(first, 1, history.next_cursor)
    assert older.runs[0] != history.runs[0] and older.next_cursor is None
    assert service.history(second, 1, None).runs == ()
    with pytest.raises(NotFound, match="automation_sequence_run_missing"):
        service.run("missing")


def test_snapshot_rejects_modified_run_proof_even_when_json_is_canonical(ready):
    service, engine, store, _ = ready
    _, request = enabled(service, AutomationSequence("manual", None, (TaskStep("First"),)))
    run_id = service.admit("run", request).result.decode()["run_id"]
    advance(engine, run_id)
    advance(engine, run_id)
    with closing(sqlite3.connect(store.path, autocommit=True)) as db:
        db.row_factory = sqlite3.Row
        assert _verify_database(db, store, previous=False) == SCHEMA_VERSION
        db.execute(
            "UPDATE automation_sequence_runs SET document="
            "json_set(document, '$.results[0].task_operation_id', 'forged')"
        )
        with pytest.raises(DatabaseRejected, match="invalid_snapshot_records"):
            _verify_database(db, store, previous=False)


def test_preview_is_read_only_and_workers_commit_one_condition_decision(ready, monkeypatch):
    service, engine, store, _ = ready
    plan = AutomationSequence("manual", None, (TaskStep("Never created"),))
    with store.read() as unit:
        before = unit.audit.entries("home"), unit.outbox.pending(), unit.tasks.definitions("home")
    assert service.preview(plan).matched
    with store.read() as unit:
        assert before == (
            unit.audit.entries("home"),
            unit.outbox.pending(),
            unit.tasks.definitions("home"),
        )
    _, request = enabled(service, plan)
    run_id = service.admit("run", request).result.decode()["run_id"]
    calls = []

    def evaluate(unit, home, received):
        assert home == "home" and received == plan
        calls.append(received)
        return AutomationConditionResult(False, ())

    monkeypatch.setattr(automation_sequence_execution, "evaluate_sequence", evaluate)
    assert advance(engine, run_id).status == "no_action"
    assert advance(engine, run_id).status == "no_action"
    assert calls == [plan]
    with store.read() as unit:
        assert unit.tasks.definitions("home") == ()


def test_grouped_stock_preview_and_admitted_condition_use_current_inventory_at_different_times(
    ready,
):
    service, engine, store, clock = ready
    inventory = InventoryCommands(store, service.actor, clock, service.identifiers)
    soap = inventory.register("soap", "Soap", BaseUnit.PIECE).result.decode()["product_id"]
    inventory.configure_replenishment("min", soap, MaterialQuantity("1"), MaterialQuantity("2"), 0)
    condition = StockCondition(soap)
    tree = ConditionGroup("all", (condition, ConditionGroup("any", (condition,))))
    plan = AutomationSequence("manual", tree, (TaskStep("First"), WaitStep(2), TaskStep("Later")))
    preview = service.preview(plan)
    assert preview.matched and len(preview.conditions) == 4
    _, request = enabled(service, plan)
    running = service.admit("run", request).result.decode()["run_id"]
    assert advance(engine, running).status == "running"
    assert advance(engine, running).receipt is not None
    assert advance(engine, running).status == "waiting"
    inventory.intake("update-stock", soap, MaterialQuantity("2"))
    assert not service.preview(plan).matched
    deadline = service.run(running).progress.wait_until_ms
    clock.now.return_value = deadline
    assert advance(engine, running).status == "running"
    assert advance(engine, running).receipt is not None
    with store.read() as unit:
        assert len(unit.tasks.definitions("home")) == 2
    assert service.run(running).progress.condition_matched is True


def test_original_receipt_and_task_links_follow_current_member_authority(ready):
    service, engine, store, _ = ready
    _, request = enabled(service, AutomationSequence("manual", None, (TaskStep("First"),)))
    admitted = service.admit("run", request)
    run_id = admitted.result.decode()["run_id"]
    advance(engine, run_id)
    advance(engine, run_id)
    visible = service.run_view(run_id)
    (task_id,) = visible.available_tasks
    assert visible.results[0]["task_occurrence_id"] == task_id
    authority = SequenceHumanAuthority(service.scope, service.read_actor(), admitted.command)
    with store.read() as unit, pytest.raises(Forbidden, match="permission_denied"):
        authority.require(replace(admitted.command, key="other"), unit)
    with store.write() as unit:
        member = unit.members.by_user("home", service.read_actor().ha_user_id)
        unit.members.save(
            replace(
                member,
                revision=member.revision + 1,
                exceptions=(PermissionRule(Permission.TASKS_READ, False),),
            ),
            member.revision,
        )
    view = service.run_view(run_id)
    assert len(view.run.results) == 1 and view.available_tasks == ()
    assert view.results[0] == visible.results[0] | {"task_occurrence_id": None}
    assert view.run.results[0].task_occurrence_id == task_id
    with closing(sqlite3.connect(store.path, autocommit=True)) as connection:
        connection.execute(
            "UPDATE receipts SET result=json_set(result,'$.member_id','other') "
            "WHERE operation_id=?",
            (admitted.operation_id,),
        )
    with pytest.raises(Forbidden, match="permission_denied"):
        service.original(ADMIT_SEQUENCE, "run")


def test_terminal_write_refuses_a_stale_run_snapshot_in_the_writer(ready):
    service, engine, store, clock = ready
    _, request = enabled(service, AutomationSequence("manual", None, (WaitStep(1),)))
    run_id = service.admit("run", request).result.decode()["run_id"]
    stale = service.run(run_id)
    advance(engine, run_id)
    terminals = SequenceTerminals(store, service.scope, clock, service.identifiers)
    with (
        store.write() as unit,
        pytest.raises(Forbidden, match="automation_sequence_terminal_denied"),
    ):
        terminals.cancel(unit, stale)
    assert service.run(run_id).progress.status is SequenceStatus.RUNNING


def test_committed_task_survives_an_unconfirmed_worker_reply_without_duplicate_creation(ready):
    service, engine, store, _ = ready
    _, request = enabled(
        service, AutomationSequence("manual", None, (TaskStep("First"), WaitStep(1)))
    )
    run_id = service.admit("run", request).result.decode()["run_id"]
    advance(engine, run_id)

    class LostReply:
        @contextmanager
        def write(self):
            with store.write() as unit:
                yield unit
            raise StorageFailure("simulated_reply_loss")

    with pytest.raises(StorageFailure, match="simulated_reply_loss"):
        advance(replace(engine, transactions=LostReply()), run_id)
    committed = service.run(run_id)
    assert len(committed.results) == 1
    assert advance(engine, run_id).status == "waiting"
    with store.read() as unit:
        key = CommandKey(
            "home", committed.binding.principal, "task.create", sequence_step_key(run_id, 0)
        )
        assert unit.receipts.get(key).operation_id == committed.results[0].task_operation_id
        assert len(unit.tasks.definitions("home")) == 1


def test_atomic_task_write_and_cursor_roll_back_together_on_storage_failure(ready, monkeypatch):
    service, engine, store, _ = ready
    _, request = enabled(
        service, AutomationSequence("manual", None, (TaskStep("First"), WaitStep(0)))
    )
    run_id = service.admit("run", request).result.decode()["run_id"]
    advance(engine, run_id)
    before = service.run(run_id)
    key = CommandKey("home", before.binding.principal, "task.create", sequence_step_key(run_id, 0))

    def reject_save(*_):
        raise StorageFailure("simulated_checkpoint_failure")

    with monkeypatch.context() as patch:
        patch.setattr(SQLiteAutomationSequences, "save", reject_save)
        with pytest.raises(StorageFailure, match="simulated_checkpoint_failure"):
            advance(engine, run_id)
    with store.read() as unit:
        assert unit.receipts.get(key) is None
        assert unit.tasks.definitions("home") == ()
        assert all(event.event_type != "task.create" for event in unit.outbox.pending())
    assert service.run(run_id) == before
    created = advance(engine, run_id).receipt
    assert created is not None and created.command == key
    assert advance(engine, run_id).receipt is None


def test_task_grant_survives_member_departure_and_old_human_receipt_is_private(ready):
    service, engine, store, _ = ready
    _, request = enabled(service, AutomationSequence("manual", None, (TaskStep("First"),)))
    run_id = service.admit("run", request).result.decode()["run_id"]
    with store.write() as unit:
        who = unit.members.by_user("home", service.read_actor().ha_user_id)
        unit.members.save(
            replace(who, revision=who.revision + 1, status=MemberStatus.SUSPENDED), who.revision
        )
    with pytest.raises(Forbidden, match="permission_denied"):
        service.original(ADMIT_SEQUENCE, "run")
    assert advance(engine, run_id).status == "running"
    assert advance(engine, run_id).status == "completed"
    with store.read() as unit:
        assert len(unit.tasks.definitions("home")) == 1


def test_revoking_member_task_creation_prevents_new_grants_but_allows_disabling(ready):
    service, _, store, _ = ready
    rule, request = enabled(service, AutomationSequence("manual", None, (TaskStep("First"),)))
    with store.write() as unit:
        who = unit.members.by_user("home", service.read_actor().ha_user_id)
        changed = replace(
            who,
            revision=who.revision + 1,
            exceptions=(PermissionRule(Permission.TASKS_CREATE, False),),
        )
        unit.members.save(changed, who.revision)
    assert not service.view(rule).may_grant_tasks
    assert not service.view(rule).may_admit_manual
    with pytest.raises(Forbidden):
        service.admit("denied", request)
    with pytest.raises(Forbidden):
        service.original(ENABLE_SEQUENCE, "enable-initial")
    service.configure("stop-rule", DISABLE_SEQUENCE, request)
    with pytest.raises(Forbidden):
        service.configure(
            "new-grant", ENABLE_SEQUENCE, replace(request, expected_control_revision=2)
        )


def test_manual_admission_permission_uses_the_enabled_revision_instead_of_the_latest_draft(ready):
    service, _, store, _ = ready
    tasks = AutomationSequence("manual", None, (TaskStep("First"),))
    waits = AutomationSequence("manual", None, (WaitStep(1),))
    task_rule, task_request = enabled(service, tasks, "tasks")
    wait_rule, wait_request = enabled(service, waits, "waits")
    service.save("save-new-wait-draft", task_rule, 1, waits)
    service.save("save-new-task-draft", wait_rule, 1, tasks)
    with store.write() as unit:
        who = unit.members.by_user("home", service.read_actor().ha_user_id)
        unit.members.save(
            replace(
                who,
                revision=who.revision + 1,
                exceptions=(PermissionRule(Permission.TASKS_CREATE, False),),
            ),
            who.revision,
        )
    assert not service.view(task_rule).may_admit_manual
    assert service.view(wait_rule).may_admit_manual
    with pytest.raises(Forbidden, match="permission_denied"):
        service.admit("deny-task-run", task_request)
    assert service.admit("allow-wait-run", wait_request).result.decode()["run_id"]


def test_daily_adoption_keeps_admitted_timing_even_with_newer_manual_draft(ready):
    service, engine, store, clock = ready
    daily = AutomationSequence(DailyTrigger("07:15"), None, (WaitStep(0),))
    rule, request = enabled(service, daily)
    approved = service.view(rule).active
    assert not service.view(rule).may_admit_manual
    clock.now.return_value = approved.next_time.instant_ms
    admitted = engine.admit_daily(rule, should_continue=lambda: True)
    service.save("different-trigger", rule, 1, replace(daily, trigger="manual"))
    with store.write() as unit:
        household = unit.households.current()
        unit.households.save(
            replace(household, time_zone="Europe/Madrid", revision=household.revision + 1),
            household.revision,
        )
    view = service.view(rule)
    assert view.proposed is None
    assert view.active.next_time.policy == approved.next_time.policy
    assert view.adoption.policy.zone == "Europe/Madrid"
    with pytest.raises(Conflict, match="automation_timing_review_changed"):
        service.configure("missing-review", ADOPT_SEQUENCE_POLICY, request)
    service.configure("adopt", ADOPT_SEQUENCE_POLICY, replace(request, reviewed_time=view.adoption))
    assert service.view(rule).active.next_time.policy.zone == "Europe/Madrid"
    assert service.run(admitted.trigger_key).planned == approved.next_time
    assert service.view(rule).active.binding == approved.binding
    same = service.view(rule)
    with pytest.raises(Conflict, match="automation_timing_unchanged"):
        service.configure(
            "again", ADOPT_SEQUENCE_POLICY, replace(request, reviewed_time=same.adoption)
        )


def test_scheduled_work_can_be_disabled_if_household_timing_review_is_unavailable(
    ready, monkeypatch
):
    service, _, _, _ = ready
    rule, request = enabled(
        service, AutomationSequence(DailyTrigger("07:15"), None, (WaitStep(1),))
    )

    def unavailable(*_args, **_kwargs):
        raise IntegrationUnavailable("daily_automation_times_unavailable")

    monkeypatch.setattr(type(service.planner), "next", unavailable)
    view = service.view(rule)
    assert view.proposed is view.adoption is None
    assert view.active.next_time is not None
    service.configure("disable", DISABLE_SEQUENCE, request)
    assert service.view(rule).active is None


def test_daily_sequence_remains_available_to_disable_at_the_supported_time_limit(ready):
    service, _, _, clock = ready
    rule, request = enabled(
        service, AutomationSequence(DailyTrigger("07:15"), None, (WaitStep(1),))
    )
    approved = service.view(rule).active
    clock.now.return_value = MAX_INSTANT_MS

    view = service.view(rule)
    assert view.proposed is view.adoption is None
    assert view.active == approved
    service.configure("disable-at-time-limit", DISABLE_SEQUENCE, request)
    stopped = service.view(rule)
    assert stopped.active is stopped.proposed is stopped.adoption is None


def test_task_authority_rejects_a_foreign_scope_request_and_stale_step(ready):
    service, engine, store, _ = ready
    _, request = enabled(
        service, AutomationSequence("manual", None, (TaskStep("Approved"), WaitStep(0)))
    )
    run_id = service.admit("run", request).result.decode()["run_id"]
    advance(engine, run_id)
    run = service.run(run_id)
    command = CommandKey("home", run.binding.principal, "task.create", sequence_step_key(run_id, 0))
    with store.read() as unit:
        valid = SequenceTaskAuthority(service.scope, run, CreateTask(TaskContent("Approved")))
        valid.require(command, unit)
        with pytest.raises(Forbidden, match="automation_sequence_grant_denied"):
            valid.require(replace(command, household_id="foreign"), unit)
        with pytest.raises(Forbidden, match="automation_sequence_grant_denied"):
            replace(valid, request=CreateTask(TaskContent("Different"))).require(command, unit)
    advance(engine, run_id)
    with store.read() as unit, pytest.raises(Forbidden, match="automation_sequence_grant_denied"):
        valid.require(command, unit)


def test_sequence_commands_reject_unreviewed_stale_and_wrong_action_requests(ready):
    service, engine, _, _ = ready
    _, manual = enabled(service, AutomationSequence("manual", None, (WaitStep(1),)), "manual")
    _, daily = enabled(
        service, AutomationSequence(DailyTrigger("08:00"), None, (WaitStep(1),)), "daily"
    )
    reviewed = service.view(daily.rule_id).active.next_time
    with pytest.raises(InvalidInput, match="invalid_automation_control"):
        replace(manual, expected_control_revision=True)
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_time"):
        replace(manual, reviewed_time="invented")
    with pytest.raises(InvalidInput, match="invalid_page_size"):
        service.drafts(0, None)
    with pytest.raises(InvalidInput, match="invalid_page_size"):
        service.history(manual.rule_id, 101, None)
    with pytest.raises(NotFound, match="operation_missing"):
        service.original(ADMIT_SEQUENCE, "unknown")
    with pytest.raises(InvalidInput, match="invalid_automation_action"):
        service.configure("other", SAVE_SEQUENCE, manual)
    with pytest.raises(InvalidInput, match="invalid_automation_action"):
        service.change_run("other", ENABLE_SEQUENCE, "unknown", 1)
    with pytest.raises(Conflict, match="automation_sequence_already_enabled"):
        service.configure("regrant", ENABLE_SEQUENCE, manual)
    with pytest.raises(Conflict, match="automation_sequence_requires_daily"):
        service.configure("manual-adopt", ADOPT_SEQUENCE_POLICY, manual)
    with pytest.raises(Conflict, match="automation_sequence_requires_daily"):
        engine.admit_daily(manual.rule_id, should_continue=lambda: True)
    with pytest.raises(Conflict, match="automation_sequence_not_runnable"):
        service.admit("wrong-mode", daily)
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_time"):
        service.admit("unexpected-review", replace(manual, reviewed_time=reviewed))
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_time"):
        service.configure(
            "unexpected-review", DISABLE_SEQUENCE, replace(manual, reviewed_time=reviewed)
        )
    with pytest.raises(NotFound, match="automation_sequence_run_missing"):
        advance(engine, "unknown")
    service.save(
        "save-later", manual.rule_id, 1, AutomationSequence("manual", None, (WaitStep(2),))
    )
    with pytest.raises(Conflict, match="revision_conflict"):
        service.configure("stop-wrong-version", DISABLE_SEQUENCE, replace(manual, revision=2))
    with pytest.raises(Conflict, match="automation_timing_review_changed"):
        service.configure(
            "unexpected-review",
            ENABLE_SEQUENCE,
            replace(manual, reviewed_time=reviewed, revision=2),
        )
    service.configure("disable", DISABLE_SEQUENCE, manual)
    with pytest.raises(Conflict, match="automation_disabled"):
        service.configure(
            "disable-again", DISABLE_SEQUENCE, replace(manual, expected_control_revision=2)
        )


def test_daily_admission_checks_fresh_startup_boundary_and_exact_original_scope(ready):
    service, engine, store, clock = ready
    rule, _ = enabled(service, AutomationSequence(DailyTrigger("08:00"), None, (WaitStep(1),)))
    planned = service.view(rule).active.next_time
    clock.now.return_value = planned.instant_ms
    restarted = replace(engine, startup_ms=planned.instant_ms - 1)
    admitted = restarted.admit_daily(rule, should_continue=lambda: True)
    run = service.run(admitted.trigger_key)
    assert run.planned == planned
    with store.read() as unit, pytest.raises(Forbidden, match="automation_sequence_grant_denied"):
        SequenceDailyAuthority(engine.scope, run).require(
            replace(admitted.receipt.command, key="foreign"), unit
        )
    corrupted = replace(
        admitted.receipt,
        result=JsonDocument.from_value(admitted.receipt.result.decode() | {"run_id": "foreign"}),
    )
    with pytest.raises(StorageFailure, match="invalid_automation_sequence_admission"):
        original_sequence_admission(corrupted)


def test_effect_denial_remains_visible_without_task_or_condition_probe(ready):
    service, engine, store, _ = ready
    rule_id, request = enabled(service, AutomationSequence("manual", None, (TaskStep("First"),)))
    run_id = service.admit("run", request).result.decode()["run_id"]
    with store.write() as unit:
        unit.automation_sequences.retire("home", rule_id)
    assert advance(engine, run_id).status == "denied"
    assert service.run(run_id).progress.condition_matched is None
    with store.read() as unit:
        assert unit.tasks.definitions("home") == ()


def test_ongoing_run_cannot_inherit_a_changed_grant_or_missing_condition_source(ready, monkeypatch):
    service, engine, store, _ = ready
    plan = AutomationSequence("manual", None, (TaskStep("First"),))
    rule, request = enabled(service, plan)
    run_id = service.admit("run", request).result.decode()["run_id"]
    with store.write() as unit:
        state = unit.automation_sequences.activation("home", rule)
        changed = replace(state, binding=replace(state.binding, grant_id="different"))
        unit.automation_sequences.save_activation(changed)
    assert advance(engine, run_id).status == "denied"
    second_id = service.admit("after-grant", request).result.decode()["run_id"]

    def missing_product(*_args):
        raise NotFound("inventory_product_missing")

    monkeypatch.setattr(automation_sequence_execution, "evaluate_sequence", missing_product)
    assert advance(engine, second_id).status == "denied"
    with store.read() as unit:
        assert unit.tasks.definitions("home") == ()


def test_runner_reports_missing_source_and_propagates_maintenance_scope_rejection(
    ready, monkeypatch
):
    service, engine, _, _ = ready
    _, request = enabled(service, AutomationSequence("manual", None, (WaitStep(1),)))
    run_id = service.admit("run", request).result.decode()["run_id"]
    runner = SequenceRunner(engine)
    with monkeypatch.context() as patch:
        patch.setattr(SQLiteAutomationDrafts, "sequence_revision", lambda *_args: None)
        assert runner.tick(lambda: True).steps[0].status == "unavailable"
    assert service.run(run_id).progress.status is SequenceStatus.QUEUED

    def invalid_scope(*_args):
        raise Forbidden("maintenance_scope_denied")

    monkeypatch.setattr(automation_sequence_execution, "require_active_sequence", invalid_scope)
    with pytest.raises(Forbidden, match="maintenance_scope_denied"):
        runner.tick(lambda: True)
    assert service.run(run_id).progress.status is SequenceStatus.QUEUED


def test_daily_worker_tick_retires_direct_admission_path_when_stop_is_requested(ready):
    service, engine, _, clock = ready
    rule, _ = enabled(service, AutomationSequence(DailyTrigger("07:15"), None, (WaitStep(0),)))
    approval = service.view(rule).active
    runner = SequenceRunner(engine)
    assert runner.tick(lambda: False).status == "stopped"
    assert runner.tick(lambda: True).status == "idle"
    clock.now.return_value = approval.next_time.instant_ms
    interrupted = iter((True, False))
    assert runner.tick(lambda: next(interrupted)).status == "stopped"
    assert engine.admit_daily(rule, should_continue=lambda: False).status == "stopped"
    assert service.history(rule, 1, None).runs == ()
    new = runner.tick(lambda: True).steps[0]
    assert new.status == "admitted"
    assert engine.advance(new.trigger_key, should_continue=lambda: False).status == "stopped"
    interrupted = iter((True, False))
    assert runner.tick(lambda: next(interrupted)).status == "stopped"
    assert runner.tick(lambda: True).steps[0].status == "running"
    assert runner.tick(lambda: True).steps[0].status == "waiting"
    assert runner.tick(lambda: True).steps[0].status == "completed"
    clock.now.return_value = service.view(rule).active.next_time.instant_ms
    assert runner.tick(lambda: True).steps[0].status == "admitted"


def test_restored_daily_nominal_receipt_prevents_a_second_admission(tmp_path):
    root = tmp_path / "source"
    root.mkdir(mode=0o700)
    prior, store, actor, clock = setup(root)
    identity_at(root, store.installation)
    service = AutomationSequences(
        store,
        prior.scope,
        actor,
        actor.current,
        clock,
        prior.identifiers,
        prior.planner,
        TaskCursor(clock, b"d" * 32),
    )
    engine = SequenceExecution(
        store, prior.scope, clock, prior.identifiers, prior.planner, clock.now()
    )
    rule, _ = enabled(service, AutomationSequence(DailyTrigger("07:15"), None, (WaitStep(0),)))
    archive, target = tmp_path / "checkpoint", tmp_path / "prepared"
    checkpoint = SQLiteSnapshots(store, archive, store.installation, clock).create("pre-admission")
    clock.now.return_value = service.view(rule).active.next_time.instant_ms
    original = engine.admit_daily(rule, should_continue=lambda: True)
    assert original.status == "admitted"
    SQLiteRestorations(store, archive, target, store.installation, clock, checkpoint).prepare(
        "restore-daily"
    )
    assert SQLiteActivation(root, store.installation, clock, target).activate().state == "active"
    with closing(open_storage(root, "edge")) as selected:
        restored = replace(service, transactions=selected.database)
        worker = replace(engine, transactions=selected.database)
        recovered = worker.admit_daily(rule, should_continue=lambda: True)
        assert recovered.status == "retained" and recovered.receipt.historical
        assert recovered.receipt.operation_id == original.receipt.operation_id
        assert restored.history(rule, 10, None).runs == ()
        assert worker.admit_daily(rule, should_continue=lambda: True).status == "future"


def test_pending_work_counts_waits_and_imposes_per_rule_and_shared_caps(ready, monkeypatch):
    service, engine, _, _ = ready
    monkeypatch.setattr(automation_queue_limits, "MAX_PENDING_RULE", 1)
    monkeypatch.setattr(automation_queue_limits, "MAX_PENDING_HOME", 2)
    plan = AutomationSequence("manual", None, (WaitStep(10),))
    _, first = enabled(service, plan)
    _, second = enabled(service, plan, "second")
    _, third = enabled(service, plan, "third")
    receipt = service.admit("first", first)
    run_id = receipt.result.decode()["run_id"]
    advance(engine, run_id)
    advance(engine, run_id)
    with pytest.raises(Conflict, match="automation_sequence_queue_full"):
        service.admit("over-rule", first)
    service.admit("second", second)
    with pytest.raises(Conflict, match="automation_sequence_queue_full"):
        service.admit("over-home", third)
    assert service.admit("first", first) == receipt
    service.change_run("stop", STOP_SEQUENCE, run_id, service.run(run_id).revision)
    service.admit("now-available", third)


@pytest.mark.parametrize("per_rule", [True, False])
def test_concurrent_admissions_enforce_the_real_rule_and_installation_limits(ready, per_rule):
    service, _, store, clock = ready
    plan = AutomationSequence("manual", None, (WaitStep(10),))
    rules = [enabled(service, plan, str(position)) for position in range(1 if per_rule else 11)]
    # Preload the counted queue in one writer. The two boundary contenders use
    # the complete application command and must create exactly one original.
    with store.write() as unit:
        for position, (rule, _) in enumerate(rules[:1] if per_rule else rules[:-1]):
            active = unit.automation_sequences.activation("home", rule)
            for index in range(99 if per_rule or position == 0 else 100):
                unit.automation_sequences.admit(
                    AutomationSequenceRun(
                        active.binding,
                        f"preload-{position}-{index}",
                        clock.now(),
                        SequenceProgress(plan),
                        admitted_by="fixture",
                        admission_actor="fixture",
                        admission_key=f"preload-{position}-{index}",
                    )
                )
    request = rules[-1][1]

    def admit(key):
        try:
            return service.admit(key, request)
        except Conflict as error:
            assert error.code == "automation_sequence_queue_full"
            return None

    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(admit, ("boundary-a", "boundary-b")))
    assert sum(result is not None for result in results) == 1
    maximum = 100 if per_rule else 1000
    with store.read() as unit:
        assert unit.automation_sequences.pending_count("home", limit=maximum + 1) == maximum


@pytest.mark.parametrize("stop_by", ["cancel", "disable"])
def test_stopping_and_task_creation_race_without_admitting_a_later_effect(ready, stop_by):
    service, engine, store, _ = ready
    _, request = enabled(
        service, AutomationSequence("manual", None, (TaskStep("First"), TaskStep("Later")))
    )
    run_id = service.admit("race", request).result.decode()["run_id"]
    advance(engine, run_id)
    observed = service.run(run_id)

    def stop():
        if stop_by == "cancel":
            return service.change_run("stop", STOP_SEQUENCE, run_id, observed.revision)
        return service.configure("stop", DISABLE_SEQUENCE, request)

    with ThreadPoolExecutor(2) as pool:
        effect = pool.submit(advance, engine, run_id)
        stopped = pool.submit(stop)
        result = effect.result()
        assert stopped.result() is not None
    assert advance(engine, run_id).status == "cancelled"
    expected = 0 if result.receipt is None else 1
    run = service.run(run_id)
    assert run.progress.status is SequenceStatus.CANCELLED and len(run.results) == expected
    with store.read() as unit:
        assert len(unit.tasks.definitions("home")) == expected
        assert sum(event.event_type == "task.create" for event in unit.outbox.pending()) == expected


def test_two_workers_settle_one_receipt_and_one_task_when_the_cursor_is_current(ready):
    service, engine, store, _ = ready
    _, request = enabled(service, AutomationSequence("manual", None, (TaskStep("First"),)))
    run_id = service.admit("race", request).result.decode()["run_id"]
    advance(engine, run_id)
    competitor = replace(engine, transactions=SQLiteDatabase(store.path, store.installation))
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda worker: advance(worker, run_id), (engine, competitor)))
    assert all(result.status == "completed" for result in results)
    assert sum(result.receipt is not None for result in results) == 1
    with store.read() as unit:
        assert len(unit.tasks.definitions("home")) == 1
        assert sum(item.command.action == "task.create" for item in unit.audit.entries("home")) == 1
        assert sum(item.event_type == "task.create" for item in unit.outbox.pending()) == 1


def test_legacy_and_sequence_drafts_stay_strict_and_conflicts_preserve_current_content(ready):
    service, _, store, _ = ready
    plan = AutomationSequence("manual", None, (WaitStep(1),))
    with pytest.raises(NotFound):
        service.save("legacy", "daily", 1, plan)
    with pytest.raises(InvalidInput, match="invalid_revision"):
        service.save("invalid-revision", None, 1, plan)
    rule, request = enabled(service, plan)
    with store.read() as unit:
        assert unit.automation_drafts.latest("home", rule) is None
        assert unit.automation_drafts.sequence_latest("home", "daily") is None
    service.save("new", rule, 1, replace(plan, steps=(WaitStep(2),)))
    with pytest.raises(Conflict, match="revision_conflict"):
        service.save("concurrent", rule, 1, plan)
    with pytest.raises(Conflict, match="revision_conflict"):
        service.configure("old", ENABLE_SEQUENCE, request)
    assert service.view(rule).draft.rule.steps == (WaitStep(2),)
    assert service.view(rule).active.plan == plan


@pytest.mark.parametrize(
    ("completion", "checkpoint_wait"),
    [
        (False, False),
        (True, False),
        (False, True),
        (True, True),
    ],
)
def test_restore_uses_terminal_proof_without_replaying_present_or_archived_tasks(
    tmp_path, completion, checkpoint_wait
):
    root = tmp_path / "source"
    root.mkdir(mode=0o700)
    prior, store, actor, clock = setup(root)
    identity_at(root, store.installation)
    service = AutomationSequences(
        store,
        prior.scope,
        actor,
        actor.current,
        clock,
        prior.identifiers,
        prior.planner,
        TaskCursor(clock, b"s" * 32),
    )
    engine = SequenceExecution(
        store, prior.scope, clock, prior.identifiers, prior.planner, clock.now()
    )
    plan = AutomationSequence("manual", None, (TaskStep("Created"), WaitStep(0), TaskStep("Later")))
    _, request = enabled(service, plan)
    run_id = service.admit("run", request).result.decode()["run_id"]
    advance(engine, run_id)
    if checkpoint_wait:
        assert advance(engine, run_id).receipt is not None
        assert advance(engine, run_id).status == "waiting"
        original_wait = service.run(run_id).progress.wait_until_ms
    archive, target = tmp_path / "checkpoint", tmp_path / "prepared"
    checkpoint = SQLiteSnapshots(store, archive, store.installation, clock).create("run-checkpoint")
    if not checkpoint_wait:
        assert advance(engine, run_id).receipt is not None
    if completion:
        expected = (
            ("running", "completed") if checkpoint_wait else ("waiting", "running", "completed")
        )
        for state in expected:
            assert advance(engine, run_id).status == state
    else:
        run = service.run(run_id)
        service.change_run("stop", STOP_SEQUENCE, run_id, run.revision)
    original = service.run(run_id)
    SQLiteRestorations(store, archive, target, store.installation, clock, checkpoint).prepare(
        "restore-run"
    )
    activation = SQLiteActivation(root, store.installation, clock, target).activate()
    assert activation.state == "active"
    rollback = tmp_path / "rollback"
    with closing(open_storage(root, "edge")) as selected:
        worker = replace(engine, transactions=selected.database)
        restored = replace(service, transactions=selected.database)
        if checkpoint_wait:
            with selected.database.read() as unit:
                waiting = unit.automation_sequences.run("home", run_id)
                assert waiting.progress.wait_until_ms == original_wait
        assert restored.run(run_id).progress.status == original.progress.status
        assert advance(worker, run_id).status == original.progress.status.value
        assert restored.run(run_id).results == original.results
        current_links = (original.results[0].task_occurrence_id,) if checkpoint_wait else ()
        assert restored.run_view(run_id).available_tasks == current_links
        with selected.database.read() as unit:
            assert len(unit.tasks.definitions("home")) == int(checkpoint_wait)
            current_events = {
                event.event_id
                for event in unit.outbox.pending()
                if event.event_type == "task.create"
            }
            assert current_events == (
                {original.results[0].task_operation_id} if checkpoint_wait else set()
            )
        SQLiteRestorations(
            selected.database,
            root / "activations/restore-run/source-checkpoint",
            rollback,
            store.installation,
            clock,
            activation.record.rollback_snapshot,
        ).prepare("rollback-run")
    assert SQLiteActivation(root, store.installation, clock, rollback).activate().state == "active"
    with closing(open_storage(root, "edge")) as selected:
        assert replace(service, transactions=selected.database).run(run_id) == original
        with selected.database.read() as unit:
            assert len(unit.tasks.definitions("home")) == (2 if completion else 1)
