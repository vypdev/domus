"""Sequence cursors preserve immutable decisions and absolute wait boundaries."""

from dataclasses import replace

import pytest

from domus.application.automation_sequence_documents import (
    activation_document,
    read_activation,
    read_sequence_run,
    sequence_run_document,
)
from domus.domain.automation import AutomationControl, AutomationSequence, TaskStep, WaitStep
from domus.domain.automation_sequence_progress import (
    AutomationSequenceRun,
    SequenceActivation,
    SequenceBinding,
    SequenceHalt,
    SequenceProgress,
    SequenceStatus,
    SequenceStepResult,
    sequence_step_key,
)
from domus.domain.errors import Conflict, InvalidInput, StorageFailure
from domus.domain.recurrence_time import MAX_INSTANT_MS
from domus.domain.storage import Installation, JsonDocument


@pytest.fixture
def queued():
    return SequenceProgress(
        AutomationSequence("manual", None, (TaskStep("First"), WaitStep(2), TaskStep("Next")))
    )


def test_one_initial_decision_and_ordered_wait_and_tasks(queued):
    assert queued.status is SequenceStatus.QUEUED
    with pytest.raises(InvalidInput, match="invalid_automation_condition"):
        queued.record_condition(1)
    with pytest.raises(Conflict, match="automation_sequence_task_unavailable"):
        queued.finish_task()
    running = queued.record_condition(True)
    assert running.status is SequenceStatus.RUNNING and running.step == TaskStep("First")
    with pytest.raises(Conflict, match="automation_sequence_already_started"):
        running.record_condition(False)
    with pytest.raises(Conflict, match="automation_sequence_wait_unavailable"):
        running.enter_wait(10)
    with pytest.raises(Conflict, match="automation_sequence_wait_unavailable"):
        running.finish_wait(10)
    after_task = running.finish_task()
    with pytest.raises(Conflict, match="automation_sequence_task_unavailable"):
        after_task.finish_task()
    waiting = after_task.enter_wait(10_000)
    assert waiting.status is SequenceStatus.WAITING and waiting.wait_until_ms == 12_000
    with pytest.raises(Conflict, match="automation_sequence_wait_unavailable"):
        waiting.enter_wait(15_000)
    assert waiting.finish_wait(9_000) is waiting
    assert waiting.finish_wait(11_999) is waiting
    restored = replace(waiting)
    next_task = restored.finish_wait(12_000)
    assert next_task.wait_until_ms is None and next_task.step == TaskStep("Next")
    assert next_task.finish_task().status is SequenceStatus.COMPLETED
    with pytest.raises(Conflict, match="automation_sequence_finished"):
        next_task.finish_task().halt(SequenceHalt.CANCELLED)


def test_false_condition_retires_run_without_any_effect(queued):
    stopped = queued.record_condition(False)
    assert stopped.status is SequenceStatus.NO_ACTION
    assert stopped.index == 0
    with pytest.raises(Conflict, match="automation_sequence_already_started"):
        stopped.record_condition(True)
    with pytest.raises(Conflict, match="automation_sequence_finished"):
        stopped.halt(SequenceHalt.CANCELLED)


def test_wait_stays_at_the_same_position_for_retry_until_deadline(queued):
    waiting = queued.record_condition(True).finish_task().enter_wait(10_000)
    failed = waiting.halt(SequenceHalt.FAILED)
    assert failed.status is SequenceStatus.FAILED and failed.index == waiting.index
    with pytest.raises(Conflict, match="automation_sequence_wait_unavailable"):
        failed.finish_wait(15_000)
    assert failed.retry_failed() == waiting
    for reason in (SequenceHalt.CANCELLED, SequenceHalt.DENIED):
        terminal = waiting.halt(reason)
        assert terminal.status.value == reason.value
        assert terminal.wait_until_ms == waiting.wait_until_ms
        with pytest.raises(Conflict, match="automation_sequence_retry_unavailable"):
            terminal.retry_failed()


def test_zero_wait_requires_separate_entry_and_completion_transitions():
    plan = AutomationSequence("manual", None, (WaitStep(0), WaitStep(0)))
    state = SequenceProgress(plan).record_condition(True)
    waiting = state.enter_wait(123)
    assert waiting.wait_until_ms == 123 and waiting.index == 0
    second = waiting.finish_wait(123)
    assert second.index == 1 and second.status is SequenceStatus.RUNNING
    assert second.enter_wait(123).finish_wait(123).status is SequenceStatus.COMPLETED


@pytest.mark.parametrize("now", [-1, True, 0.5, MAX_INSTANT_MS + 1])
def test_invalid_clock_is_refused_when_entering_and_advancing_wait(queued, now):
    state = queued.record_condition(True).finish_task()
    with pytest.raises(InvalidInput, match="automation_deadline_out_of_range"):
        state.enter_wait(now)
    with pytest.raises(InvalidInput, match="automation_deadline_out_of_range"):
        state.enter_wait(1).finish_wait(now)


def test_checked_deadline_refuses_overflow_without_moving_the_cursor(queued):
    state = queued.record_condition(True).finish_task()
    with pytest.raises(InvalidInput, match="automation_deadline_out_of_range"):
        state.enter_wait(MAX_INSTANT_MS)
    assert state.wait_until_ms is None and state.index == 1


@pytest.mark.parametrize(
    "changes",
    [
        {"plan": None},
        {"index": True},
        {"index": -1},
        {"index": 4},
        {"index": 1},
        {"condition_matched": 0},
        {"wait_until_ms": 100},
        {"wait_until_ms": 100, "condition_matched": True},
        {"halt_reason": "cancelled"},
        {"halt_reason": SequenceHalt.CANCELLED, "condition_matched": False},
        {"halt_reason": SequenceHalt.CANCELLED, "condition_matched": True, "index": 3},
    ],
)
def test_closed_persisted_state_rejects_inconsistent_facts(queued, changes):
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_progress"):
        replace(queued, **changes)


def test_step_key_depends_on_run_and_exact_ordinal():
    first = sequence_step_key("run-a", 0)
    assert first == sequence_step_key("run-a", 0)
    assert first != sequence_step_key("run-a", 1)
    assert first != sequence_step_key("run-b", 0)
    assert sequence_step_key("run-a", 62)
    for invalid in (-1, 63, True):
        with pytest.raises(InvalidInput, match="invalid_automation_step_index"):
            sequence_step_key("run-a", invalid)


@pytest.fixture
def binding():
    return SequenceBinding(
        Installation("047cc6fb-dfb0-4fa4-b3c3-e0fe54d116b6", "edge"), "home", "rule", 2, 4, "grant"
    )


@pytest.mark.parametrize(
    "control",
    [
        None,
        AutomationControl("other", 2, 4, True),
        AutomationControl("rule", 1, 4, True),
        AutomationControl("rule", 2, 3, True),
        AutomationControl("rule", 2, 4, False),
    ],
)
def test_binding_rejects_stale_disabled_or_foreign_control(binding, control):
    assert binding.permits(AutomationControl("rule", 2, 4, True))
    assert not binding.permits(control)


def test_binding_and_step_records_reject_ambiguous_authority_and_results(binding):
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_binding"):
        replace(binding, installation=None)
    with pytest.raises(InvalidInput, match="invalid_automation_step_index"):
        SequenceStepResult(-1, 10)
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_result"):
        SequenceStepResult(0, 10, task_operation_id="only-operation")
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_result"):
        SequenceStepResult(0, 10, deadline_ms=11)
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_result"):
        SequenceStepResult(0, 10, deadline_ms=10, task_occurrence_id="unexpected-task")


@pytest.mark.parametrize(
    "changes",
    [
        {"binding": None},
        {"progress": None},
        {"admitted_by": None},
        {"admission_actor": None},
        {"admission_key": None},
        {"results": []},
    ],
)
def test_run_rejects_forged_admission_and_inconsistent_step_arrays(binding, queued, changes):
    valid = AutomationSequenceRun(
        binding,
        "run",
        10,
        queued,
        admitted_by="member",
        admission_actor="person",
        admission_key="key",
    )
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_run"):
        replace(valid, **changes)
    running = queued.record_condition(True).finish_task()
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_run"):
        replace(valid, progress=running, results=(SequenceStepResult(0, 10, deadline_ms=10),))


def test_stored_manual_plan_and_run_are_canonical_closed_records(binding, queued):
    activation = SequenceActivation(binding, queued.plan)
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_activation"):
        replace(activation, startup_cutoff_ms=10)
    document = activation_document(activation)
    assert read_activation(document.encoded, queued.plan) == activation
    with pytest.raises(StorageFailure, match="invalid_automation_sequence_activation"):
        read_activation(" " + document.encoded, queued.plan)
    with pytest.raises(StorageFailure, match="invalid_automation_sequence_activation"):
        read_activation("{}", queued.plan)
    run = AutomationSequenceRun(
        binding,
        "run",
        10,
        queued,
        admitted_by="member",
        admission_actor="person",
        admission_key="key",
    )
    original = sequence_run_document(run)
    assert read_sequence_run(original.encoded) == run
    unknown = JsonDocument.from_value(original.decode() | {"unexpected": True})
    for modified in (unknown.encoded, "{}", " " + original.encoded):
        with pytest.raises(StorageFailure, match="invalid_automation_sequence_run"):
            read_sequence_run(modified)
