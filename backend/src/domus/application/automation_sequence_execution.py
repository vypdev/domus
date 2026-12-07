"""Admit and advance durable sequence work in the existing command transaction."""

from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import timedelta
from typing import cast

from domus.application.automation_preview import evaluate_sequence
from domus.application.automation_queue_limits import automation_queue_full
from domus.application.automation_scheduled_execution import ScheduledAutomationStep
from domus.application.automation_scheduled_planning import DailyAutomationPlanner
from domus.application.automation_sequence_documents import read_sequence_run, sequence_run_document
from domus.application.automation_sequence_terminal import SequenceTerminals, original_terminal
from domus.application.commands import AtomicCommands, Change
from domus.application.fixed_materialization import MaintenanceScope
from domus.application.ports import Clock, Identifiers, Transactions, UnitOfWork
from domus.application.task_creation_command import TaskCreationCommand
from domus.application.task_requests import CreateTask
from domus.domain.automation import DailyTrigger, TaskStep, WaitStep
from domus.domain.automation_sequence_progress import (
    AutomationSequenceRun,
    SequenceActivation,
    SequenceHalt,
    SequenceProgress,
    SequenceStatus,
    SequenceStepResult,
    sequence_daily_key,
    sequence_step_key,
)
from domus.domain.errors import Conflict, Forbidden, InvalidInput, NotFound, StorageFailure
from domus.domain.storage import CommandKey, JsonDocument, Receipt

ADMIT_DAILY_SEQUENCE = "automation.sequence.daily.admit"


def require_sequence_capacity(unit: UnitOfWork, home: str, rule_id: str) -> None:
    if automation_queue_full(unit, home, rule_id):
        raise Conflict("automation_sequence_queue_full")


def require_active_sequence(
    unit: UnitOfWork, scope: MaintenanceScope, rule_id: str
) -> SequenceActivation:
    home = scope.require(unit).household_id
    activation = unit.automation_sequences.activation(home, rule_id)
    control = unit.automation_controls.get(home, rule_id)
    if (
        activation is None
        or activation.binding.installation != scope.installation
        or activation.binding.household_id != home
        or not activation.binding.permits(control)
    ):
        raise Forbidden("automation_sequence_grant_denied")
    draft = unit.automation_drafts.sequence_revision(
        home, rule_id, activation.binding.rule_revision
    )
    if draft is None or draft.rule != activation.plan:
        raise StorageFailure("invalid_automation_sequence_source")
    return activation


def _admission_fact(run: AutomationSequenceRun) -> JsonDocument:
    return JsonDocument.from_value(
        {"run_id": run.run_id, "admitted": sequence_run_document(run).encoded}
    )


@dataclass(frozen=True, slots=True)
class SequenceDailyAuthority:
    scope: MaintenanceScope
    run: AutomationSequenceRun

    def require(self, command: CommandKey, unit: UnitOfWork) -> None:
        binding = self.run.binding
        current = require_active_sequence(unit, self.scope, binding.rule_id)
        if (
            command
            != CommandKey(
                binding.household_id, binding.principal, ADMIT_DAILY_SEQUENCE, self.run.run_id
            )
            or current.binding != binding
            or current.plan != self.run.progress.plan
            or self.run.planned is None
            or current.next_time != self.run.planned
            or self.run.run_id != sequence_daily_key(binding, self.run.planned)
        ):
            raise Forbidden("automation_sequence_grant_denied")


@dataclass(frozen=True, slots=True)
class SequenceTaskAuthority:
    scope: MaintenanceScope
    run: AutomationSequenceRun
    request: CreateTask

    def require(self, command: CommandKey, unit: UnitOfWork) -> None:
        binding = self.run.binding
        active = require_active_sequence(unit, self.scope, binding.rule_id)
        step = self.run.progress.step
        if (
            command
            != CommandKey(
                binding.household_id,
                binding.principal,
                "task.create",
                sequence_step_key(self.run.run_id, self.run.progress.index),
            )
            or active.binding != binding
            or active.plan != self.run.progress.plan
            or unit.automation_sequences.run(binding.household_id, self.run.run_id) != self.run
            or self.run.progress.status is not SequenceStatus.RUNNING
            or not isinstance(step, TaskStep)
            or self.request != CreateTask(step.task)
        ):
            raise Forbidden("automation_sequence_grant_denied")


@dataclass(frozen=True, slots=True)
class SequenceExecution:
    transactions: Transactions
    scope: MaintenanceScope
    clock: Clock
    identifiers: Identifiers
    planner: DailyAutomationPlanner
    startup_ms: int

    def admit_daily(
        self, rule_id: str, *, should_continue: Callable[[], bool]
    ) -> ScheduledAutomationStep:
        with self.transactions.write() as unit:
            current = require_active_sequence(unit, self.scope, rule_id)
            trigger = current.plan.trigger
            first = current.next_time
            startup_cutoff = current.startup_cutoff_ms
            if not isinstance(trigger, DailyTrigger) or first is None or startup_cutoff is None:
                raise Conflict("automation_sequence_requires_daily")
            if not should_continue():
                return ScheduledAutomationStep("stopped", rule_id)
            self.planner.require_approved(first)
            if self.startup_ms > startup_cutoff:
                if first.instant_ms <= self.startup_ms:
                    first = self.planner.next(
                        trigger.time, first.policy, self.startup_ms, after_date=current.last_nominal
                    )
                current = replace(
                    current,
                    next_time=first,
                    startup_cutoff_ms=self.startup_ms,
                    last_nominal=first.nominal.local.date() - timedelta(days=1),
                )
                unit.automation_sequences.save_activation(current)
            now = self.clock.now()
            if first.instant_ms > now:
                return ScheduledAutomationStep("future", rule_id)
            binding = current.binding
            run = AutomationSequenceRun(
                binding,
                sequence_daily_key(binding, first),
                now,
                SequenceProgress(current.plan),
                planned=first,
            )
            scope = binding.household_id
            command = CommandKey(scope, binding.principal, ADMIT_DAILY_SEQUENCE, run.run_id)
            authority = SequenceDailyAuthority(self.scope, run)
            commands = AtomicCommands(self.transactions, authority, self.clock, self.identifiers)
            payload = JsonDocument.from_value(
                {
                    "plan": current.plan.document().encoded,
                    "date": first.nominal.local.date().isoformat(),
                }
            )
            previous = commands.replay_in(unit, command, payload)
            if previous is None:
                require_sequence_capacity(unit, scope, rule_id)
            following = self.planner.next(
                trigger.time, first.policy, first.instant_ms, after_date=first.nominal.local.date()
            )
            updated = replace(
                current,
                next_time=following,
                last_nominal=following.nominal.local.date() - timedelta(days=1),
            )
            if previous is not None:
                unit.automation_sequences.save_activation(updated)
                return ScheduledAutomationStep("retained", rule_id, run.run_id, previous)

            def apply(target: UnitOfWork) -> Change:
                target.automation_sequences.admit(run)
                fact = _admission_fact(run)
                return Change(fact, fact, fact, requires_delivery=False)

            receipt = commands.in_unit(unit, command, payload, apply)
            unit.automation_sequences.save_activation(updated)
            return ScheduledAutomationStep("admitted", rule_id, run.run_id, receipt)

    def advance(
        self, run_id: str, *, should_continue: Callable[[], bool]
    ) -> ScheduledAutomationStep:
        with self.transactions.write() as unit:
            home = self.scope.require(unit).household_id
            run = unit.automation_sequences.run(home, run_id)
            if run is None:
                raise NotFound("automation_sequence_run_missing")
            rule = run.binding.rule_id
            if not should_continue():
                return ScheduledAutomationStep("stopped", rule, run_id)
            if not run.progress.status.pending:
                return ScheduledAutomationStep(run.progress.status.value, rule, run_id)
            pending = unit.automation_sequences.pending(home, rule, limit=1)
            if not pending or pending[0] != run:
                return ScheduledAutomationStep("queued", rule, run_id)
            previous = original_terminal(unit.receipts, run)
            if previous is not None:
                updated = replace(previous, revision=run.revision + 1)
                unit.automation_sequences.save(run, updated)
                return ScheduledAutomationStep(updated.progress.status.value, rule, run_id)
            try:
                active = require_active_sequence(unit, self.scope, rule)
                if active.binding != run.binding or active.plan != run.progress.plan:
                    raise Forbidden("automation_sequence_grant_denied")
            except Forbidden as error:
                if error.code == "maintenance_scope_denied":
                    raise
                updated, receipt = run.advance(run.progress.halt(SequenceHalt.DENIED)), None
            else:
                updated, receipt = self._step(unit, run)
            if updated != run:
                if (
                    updated.progress.status.pending
                    or updated.progress.status is SequenceStatus.FAILED
                ):
                    unit.automation_sequences.save(run, updated)
                else:
                    updated = SequenceTerminals(
                        self.transactions, self.scope, self.clock, self.identifiers
                    ).persist(unit, run, updated)
            return ScheduledAutomationStep(updated.progress.status.value, rule, run_id, receipt)

    def _step(
        self, unit: UnitOfWork, run: AutomationSequenceRun
    ) -> tuple[AutomationSequenceRun, Receipt | None]:
        progress = run.progress
        home = run.binding.household_id
        if progress.status is SequenceStatus.QUEUED:
            try:
                evaluated = evaluate_sequence(unit, home, progress.plan)
            except NotFound:
                return run.advance(progress.halt(SequenceHalt.DENIED)), None
            return run.advance(progress.record_condition(evaluated.matched)), None
        step = progress.step
        now = self.clock.now()
        if isinstance(step, WaitStep):
            deadline = progress.wait_until_ms
            if deadline is None:
                try:
                    return run.advance(progress.enter_wait(now)), None
                except InvalidInput:
                    return run.advance(progress.halt(SequenceHalt.FAILED)), None
            matured = progress.finish_wait(now)
            if matured is progress:
                return run, None
            result = SequenceStepResult(progress.index, now, deadline_ms=deadline)
            return run.advance(matured, result), None
        # A queued or terminal run is handled before this step. Wait was the other plan variant.
        assert isinstance(step, TaskStep)
        command = CommandKey(
            home,
            run.binding.principal,
            "task.create",
            sequence_step_key(run.run_id, progress.index),
        )
        request = CreateTask(step.task)
        authority = SequenceTaskAuthority(self.scope, run, request)
        receipt = TaskCreationCommand(
            self.transactions, authority, self.clock, self.identifiers
        ).execute(command, request, unit)
        result = SequenceStepResult(
            progress.index,
            receipt.created_at,
            receipt.operation_id,
            cast(str, receipt.result.decode().get("occurrence_id")),
        )
        return run.advance(progress.finish_task(), result), receipt


def original_sequence_admission(receipt: Receipt) -> AutomationSequenceRun:
    result = receipt.result.decode()
    run = read_sequence_run(cast(str, result.get("admitted")))
    if run.run_id != result.get("run_id") or run.progress.status is not SequenceStatus.QUEUED:
        raise StorageFailure("invalid_automation_sequence_admission")
    return run
