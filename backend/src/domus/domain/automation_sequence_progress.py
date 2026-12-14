"""Durable in-order transitions with one persisted decision and wait deadline."""

from dataclasses import dataclass, replace
from datetime import date, time
from enum import StrEnum

from domus.domain.automation import (
    MAX_SEQUENCE_STEPS,
    AutomationControl,
    AutomationSequence,
    ChoiceStep,
    DailyTrigger,
    SequenceStep,
    ShoppingStep,
    TaskApprovalTrigger,
    TaskStep,
    WaitStep,
)
from domus.domain.automation_scheduling import automation_rule_principal
from domus.domain.errors import Conflict, InvalidInput
from domus.domain.identity import validate_revision
from domus.domain.recurrence_time import MAX_INSTANT_MS, ResolvedTime
from domus.domain.storage import Installation, JsonDocument, validate_identifier


class SequenceHalt(StrEnum):
    CANCELLED = "cancelled"
    DENIED = "denied"
    FAILED = "failed"


class SequenceStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    WAITING = "waiting"
    COMPLETED = "completed"
    NO_ACTION = "no_action"
    CANCELLED = "cancelled"
    DENIED = "denied"
    FAILED = "failed"

    @property
    def pending(self) -> bool:
        return self in (self.QUEUED, self.RUNNING, self.WAITING)


def _instant(value: int) -> None:
    if type(value) is not int or not 0 <= value <= MAX_INSTANT_MS:
        raise InvalidInput("automation_deadline_out_of_range")


def sequence_step_key(run_id: str, index: int) -> str:
    validate_identifier(run_id)
    if type(index) is not int or not 0 <= index < MAX_SEQUENCE_STEPS:
        raise InvalidInput("invalid_automation_step_index")
    return JsonDocument.from_value(
        {"purpose": "automation.sequence.step", "run_id": run_id, "index": index}
    ).fingerprint


@dataclass(frozen=True, slots=True)
class SequenceProgress:
    plan: AutomationSequence
    index: int = 0
    condition_matched: bool | None = None
    wait_until_ms: int | None = None
    halt_reason: SequenceHalt | None = None
    choice_matched: bool | None = None

    def __post_init__(self) -> None:
        if (
            not isinstance(self.plan, AutomationSequence)
            or type(self.index) is not int
            or not self.plan.cursor_allowed(self.index, self.choice_matched)
            or (self.condition_matched is not None and type(self.condition_matched) is not bool)
            or (self.condition_matched is not True and self.index != 0)
        ):
            raise InvalidInput("invalid_automation_sequence_progress")
        if self.wait_until_ms is not None:
            _instant(self.wait_until_ms)
            if self.condition_matched is not True or not isinstance(self.step, WaitStep):
                raise InvalidInput("invalid_automation_sequence_progress")
        if self.halt_reason is not None and (
            not isinstance(self.halt_reason, SequenceHalt)
            or self.condition_matched is False
            or self.step is None
        ):
            raise InvalidInput("invalid_automation_sequence_progress")

    @property
    def step(self) -> SequenceStep | None:
        return self.plan.step_at(self.index)

    @property
    def status(self) -> SequenceStatus:
        if self.halt_reason is not None:
            return SequenceStatus(self.halt_reason.value)
        if self.condition_matched is None:
            return SequenceStatus.QUEUED
        if not self.condition_matched:
            return SequenceStatus.NO_ACTION
        if self.step is None:
            return SequenceStatus.COMPLETED
        if self.wait_until_ms is not None:
            return SequenceStatus.WAITING
        return SequenceStatus.RUNNING

    def record_condition(self, matched: bool) -> SequenceProgress:
        if self.status is not SequenceStatus.QUEUED:
            raise Conflict("automation_sequence_already_started")
        if type(matched) is not bool:
            raise InvalidInput("invalid_automation_condition")
        return replace(self, condition_matched=matched)

    def record_choice(self, matched: bool) -> SequenceProgress:
        if self.status is not SequenceStatus.RUNNING or not isinstance(self.step, ChoiceStep):
            raise Conflict("automation_sequence_choice_unavailable")
        if type(matched) is not bool:
            raise InvalidInput("invalid_automation_condition")
        return replace(
            self,
            index=self.plan.next_position(self.index, matched),
            choice_matched=matched,
        )

    def enter_wait(self, now_ms: int) -> SequenceProgress:
        step = self.step
        if self.status is not SequenceStatus.RUNNING or not isinstance(step, WaitStep):
            raise Conflict("automation_sequence_wait_unavailable")
        _instant(now_ms)
        # Millisecond clocks and the whole-second authored duration share this absolute deadline.
        return replace(self, wait_until_ms=now_ms + step.seconds * 1000)

    def finish_wait(self, now_ms: int) -> SequenceProgress:
        deadline = self.wait_until_ms
        if deadline is None or self.status is not SequenceStatus.WAITING:
            raise Conflict("automation_sequence_wait_unavailable")
        _instant(now_ms)
        if now_ms < deadline:
            return self
        return replace(
            self,
            wait_until_ms=None,
            index=self.plan.next_position(self.index, self.choice_matched),
        )

    def finish_task(self) -> SequenceProgress:
        if self.status is not SequenceStatus.RUNNING or not isinstance(self.step, TaskStep):
            raise Conflict("automation_sequence_task_unavailable")
        return replace(self, index=self.plan.next_position(self.index, self.choice_matched))

    def finish_shopping(self) -> SequenceProgress:
        if self.status is not SequenceStatus.RUNNING or not isinstance(self.step, ShoppingStep):
            raise Conflict("automation_sequence_shopping_unavailable")
        return replace(self, index=self.plan.next_position(self.index, self.choice_matched))

    def halt(self, reason: SequenceHalt) -> SequenceProgress:
        if not self.status.pending:
            raise Conflict("automation_sequence_finished")
        return replace(self, halt_reason=reason)

    def retry_failed(self) -> SequenceProgress:
        """Retain the exact cursor and deadline after the use case checks authority."""
        if self.halt_reason is not SequenceHalt.FAILED:
            raise Conflict("automation_sequence_retry_unavailable")
        return replace(self, halt_reason=None)


@dataclass(frozen=True, slots=True)
class SequenceBinding:
    """Authority belongs to the reviewed revision inside one installation."""

    installation: Installation
    household_id: str
    rule_id: str
    rule_revision: int
    control_revision: int
    grant_id: str

    def __post_init__(self) -> None:
        if not isinstance(self.installation, Installation):
            raise InvalidInput("invalid_automation_sequence_binding")
        for value in (self.household_id, self.rule_id, self.grant_id):
            validate_identifier(value)
        validate_revision(self.rule_revision)
        validate_revision(self.control_revision)

    @property
    def principal(self) -> str:
        return automation_rule_principal(self.installation, self.household_id, self.rule_id)

    def permits(self, control: AutomationControl | None) -> bool:
        return (
            control is not None
            and control.enabled
            and control.rule_id == self.rule_id
            and control.rule_revision == self.rule_revision
            and control.control_revision == self.control_revision
        )


def require_sequence_time(trigger: DailyTrigger, planned: ResolvedTime) -> None:
    if planned.nominal.local.time() != time.fromisoformat(trigger.time):
        raise InvalidInput("invalid_automation_sequence_time")


@dataclass(frozen=True, slots=True)
class SequenceActivation:
    binding: SequenceBinding
    plan: AutomationSequence
    next_time: ResolvedTime | None = None
    startup_cutoff_ms: int | None = None
    last_nominal: date | None = None
    approval_cursor: int | None = None

    def __post_init__(self) -> None:
        if isinstance(self.plan.trigger, TaskApprovalTrigger):
            if type(self.approval_cursor) is not int or not 0 <= self.approval_cursor <= 2**63 - 1:
                raise InvalidInput("invalid_automation_sequence_activation")
        elif self.approval_cursor is not None:
            raise InvalidInput("invalid_automation_sequence_activation")
        if isinstance(self.plan.trigger, DailyTrigger):
            if (
                not isinstance(self.next_time, ResolvedTime)
                or self.startup_cutoff_ms is None
                or self.next_time.instant_ms <= self.startup_cutoff_ms
                or (
                    self.last_nominal is not None
                    and (
                        type(self.last_nominal) is not date
                        or self.last_nominal >= self.next_time.nominal.local.date()
                    )
                )
            ):
                raise InvalidInput("invalid_automation_sequence_activation")
            _instant(self.startup_cutoff_ms)
            require_sequence_time(self.plan.trigger, self.next_time)
        elif any(
            value is not None
            for value in (self.next_time, self.startup_cutoff_ms, self.last_nominal)
        ):
            raise InvalidInput("invalid_automation_sequence_activation")


@dataclass(frozen=True, slots=True)
class ShoppingStepResult:
    operation_id: str
    extra_id: str
    list_id: str

    def __post_init__(self) -> None:
        for value in (self.operation_id, self.extra_id, self.list_id):
            validate_identifier(value)


@dataclass(frozen=True, slots=True)
class SequenceStepResult:
    index: int
    completed_at: int
    task_operation_id: str | None = None
    task_occurrence_id: str | None = None
    deadline_ms: int | None = None
    shopping: ShoppingStepResult | None = None

    def __post_init__(self) -> None:
        if type(self.index) is not int or not 0 <= self.index < MAX_SEQUENCE_STEPS:
            raise InvalidInput("invalid_automation_step_index")
        _instant(self.completed_at)
        if self.shopping is not None:
            if (
                not isinstance(self.shopping, ShoppingStepResult)
                or self.deadline_ms is not None
                or self.task_operation_id is not None
                or self.task_occurrence_id is not None
            ):
                raise InvalidInput("invalid_automation_sequence_result")
        elif self.deadline_ms is None:
            if self.task_operation_id is None or self.task_occurrence_id is None:
                raise InvalidInput("invalid_automation_sequence_result")
            validate_identifier(self.task_operation_id)
            validate_identifier(self.task_occurrence_id)
        else:
            _instant(self.deadline_ms)
            if (
                self.completed_at < self.deadline_ms
                or self.task_operation_id is not None
                or self.task_occurrence_id is not None
            ):
                raise InvalidInput("invalid_automation_sequence_result")


@dataclass(frozen=True, slots=True)
class SequenceApproval:
    event_key: str
    occurrence_id: str
    reopened: bool = False

    def __post_init__(self) -> None:
        validate_identifier(self.event_key)
        validate_identifier(self.occurrence_id)
        if type(self.reopened) is not bool:
            raise InvalidInput("invalid_automation_sequence_run")


@dataclass(frozen=True, slots=True)
class AutomationSequenceRun:
    """Pin one sequenced admission and its retained effects."""

    binding: SequenceBinding
    run_id: str
    admitted_at: int
    progress: SequenceProgress
    admitted_by: str | None = None
    admission_actor: str | None = None
    admission_key: str | None = None
    planned: ResolvedTime | None = None
    results: tuple[SequenceStepResult, ...] = ()
    revision: int = 1
    approval: SequenceApproval | None = None

    def __post_init__(self) -> None:
        validate_identifier(self.run_id)
        validate_revision(self.revision)
        _instant(self.admitted_at)
        if not isinstance(self.binding, SequenceBinding) or not isinstance(
            self.progress, SequenceProgress
        ):
            raise InvalidInput("invalid_automation_sequence_run")
        trigger = self.progress.plan.trigger
        if not isinstance(trigger, TaskApprovalTrigger) and self.approval is not None:
            raise InvalidInput("invalid_automation_sequence_run")
        if isinstance(trigger, DailyTrigger):
            if (
                self.admitted_by is not None
                or self.admission_actor is not None
                or self.admission_key is not None
                or not isinstance(self.planned, ResolvedTime)
                or self.admitted_at < self.planned.instant_ms
            ):
                raise InvalidInput("invalid_automation_sequence_run")
            require_sequence_time(trigger, self.planned)
        elif isinstance(trigger, TaskApprovalTrigger):
            approval = self.approval
            if (
                not isinstance(approval, SequenceApproval)
                or self.planned is not None
                or self.admitted_by is not None
                or self.admission_actor is not None
                or self.admission_key is not None
                or self.run_id != sequence_approval_key(self.binding, approval.event_key)
                or (
                    approval.reopened
                    and (
                        self.revision != 1
                        or self.progress
                        != SequenceProgress(self.progress.plan, condition_matched=False)
                    )
                )
            ):
                raise InvalidInput("invalid_automation_sequence_run")
        else:
            if (
                self.planned is not None
                or self.admitted_by is None
                or self.admission_actor is None
                or self.admission_key is None
            ):
                raise InvalidInput("invalid_automation_sequence_run")
            validate_identifier(self.admitted_by)
            validate_identifier(self.admission_actor)
            validate_identifier(self.admission_key)
        expected = self.progress.plan.result_positions_before(
            self.progress.index, self.progress.choice_matched
        )
        if type(self.results) is not tuple or len(self.results) != len(expected):
            raise InvalidInput("invalid_automation_sequence_run")
        for index, result in enumerate(self.results):
            step = self.progress.plan.step_at(expected[index])
            if (
                not isinstance(result, SequenceStepResult)
                or result.index != expected[index]
                or (result.deadline_ms is not None) != isinstance(step, WaitStep)
                or (result.shopping is not None) != isinstance(step, ShoppingStep)
            ):
                raise InvalidInput("invalid_automation_sequence_run")

    def advance(
        self, progress: SequenceProgress, result: SequenceStepResult | None = None
    ) -> AutomationSequenceRun:
        results = self.results if result is None else (*self.results, result)
        return replace(self, progress=progress, results=results, revision=self.revision + 1)


def sequence_daily_key(binding: SequenceBinding, planned: ResolvedTime) -> str:
    return JsonDocument.from_value(
        {
            "purpose": "automation.sequence.daily",
            "principal": binding.principal,
            "rule_revision": binding.rule_revision,
            "nominal_date": planned.nominal.local.date().isoformat(),
        }
    ).fingerprint


def sequence_approval_key(binding: SequenceBinding, event_key: str) -> str:
    return JsonDocument.from_value(
        {
            "purpose": "automation.sequence.approval",
            "principal": binding.principal,
            "event": event_key,
        }
    ).fingerprint
