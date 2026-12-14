"""Admit and advance durable sequence work in the existing command transaction."""

from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import timedelta
from typing import cast

from domus.application.automation_preview import evaluate_sequence, evaluate_sequence_choice
from domus.application.automation_queue_limits import automation_queue_full
from domus.application.automation_scheduled_execution import ScheduledAutomationStep
from domus.application.automation_scheduled_planning import DailyAutomationPlanner
from domus.application.automation_sequence_documents import read_sequence_run, sequence_run_document
from domus.application.automation_sequence_terminal import SequenceTerminals, original_terminal
from domus.application.commands import AtomicCommands, Change
from domus.application.fixed_materialization import MaintenanceScope
from domus.application.ports import Clock, Identifiers, Transactions, UnitOfWork
from domus.application.shopping_requests import ShoppingRequest
from domus.application.task_creation_command import TaskCreationCommand
from domus.application.task_events import lifecycle_page
from domus.application.task_requests import CreateTask
from domus.domain.automation import (
    SHOPPING_REQUEST_ACTION,
    ChoiceStep,
    DailyTrigger,
    ShoppingStep,
    TaskApprovalTrigger,
    TaskStep,
    WaitStep,
)
from domus.domain.automation_sequence_progress import (
    AutomationSequenceRun,
    SequenceActivation,
    SequenceApproval,
    SequenceHalt,
    SequenceProgress,
    SequenceStatus,
    SequenceStepResult,
    ShoppingStepResult,
    sequence_approval_key,
    sequence_daily_key,
    sequence_step_key,
)
from domus.domain.errors import Conflict, Forbidden, InvalidInput, NotFound, StorageFailure
from domus.domain.shopping_needs import ShoppingAutomationSource
from domus.domain.storage import CommandKey, JsonDocument, Receipt
from domus.domain.task_events import TaskEventKind
from domus.domain.task_values import VerificationState

ADMIT_DAILY_SEQUENCE = "automation.sequence.daily.admit"
ADMIT_APPROVAL_SEQUENCE = "automation.sequence.approval.admit"
_APPROVAL_PAGE_SIZE = 25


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
class SequenceApprovalAuthority:
    scope: MaintenanceScope
    activation: SequenceActivation
    command: CommandKey

    def require(self, command: CommandKey, unit: UnitOfWork) -> None:
        current = require_active_sequence(unit, self.scope, self.activation.binding.rule_id)
        if command != self.command or current != self.activation:
            raise Forbidden("automation_sequence_grant_denied")


@dataclass(frozen=True, slots=True)
class SequenceTaskAuthority:
    scope: MaintenanceScope
    run: AutomationSequenceRun
    request: CreateTask

    def require(self, command: CommandKey, unit: UnitOfWork) -> None:
        _require_step_authority(command, unit, self.scope, self.run, "task.create")
        step = self.run.progress.step
        if not isinstance(step, TaskStep) or self.request != CreateTask(step.task):
            raise Forbidden("automation_sequence_grant_denied")


@dataclass(frozen=True, slots=True)
class SequenceShoppingAuthority:
    scope: MaintenanceScope
    run: AutomationSequenceRun
    step: ShoppingStep

    def require(self, command: CommandKey, unit: UnitOfWork) -> None:
        _require_step_authority(command, unit, self.scope, self.run, SHOPPING_REQUEST_ACTION)
        if self.run.progress.step != self.step:
            raise Forbidden("automation_sequence_grant_denied")


def _require_step_authority(
    command: CommandKey,
    unit: UnitOfWork,
    scope: MaintenanceScope,
    run: AutomationSequenceRun,
    action: str,
) -> None:
    binding = run.binding
    active = require_active_sequence(unit, scope, binding.rule_id)
    if (
        command != _step_command(run, action)
        or active.binding != binding
        or active.plan != run.progress.plan
        or unit.automation_sequences.run(binding.household_id, run.run_id) != run
        or run.progress.status is not SequenceStatus.RUNNING
    ):
        raise Forbidden("automation_sequence_grant_denied")


def _step_command(run: AutomationSequenceRun, action: str) -> CommandKey:
    return CommandKey(
        run.binding.household_id,
        run.binding.principal,
        action,
        sequence_step_key(run.run_id, run.progress.index),
    )


@dataclass(frozen=True, slots=True)
class SequenceExecution:
    transactions: Transactions
    scope: MaintenanceScope
    clock: Clock
    identifiers: Identifiers
    planner: DailyAutomationPlanner
    startup_ms: int

    def admit_approval(
        self, rule_id: str, *, should_continue: Callable[[], bool]
    ) -> ScheduledAutomationStep:
        with self.transactions.write() as unit:
            current = require_active_sequence(unit, self.scope, rule_id)
            trigger, cursor = current.plan.trigger, current.approval_cursor
            if not isinstance(trigger, TaskApprovalTrigger) or cursor is None:
                raise Conflict("automation_sequence_requires_approval")
            if not should_continue():
                return ScheduledAutomationStep("stopped", rule_id)
            binding = current.binding
            home = binding.household_id
            page = lifecycle_page(unit, binding.installation, home, _APPROVAL_PAGE_SIZE, cursor)
            next_position = cursor
            for event in page.items:
                next_position = event.position
                if (
                    event.kind is TaskEventKind.VERIFIED
                    and event.cycle.verification is VerificationState.APPROVED
                    and event.definition_id == trigger.definition_id
                ):
                    break
            else:
                if next_position != cursor:
                    unit.automation_sequences.save_activation(
                        replace(current, approval_cursor=next_position)
                    )
                return ScheduledAutomationStep("idle", rule_id)

            run_id = sequence_approval_key(binding, event.event_key)
            command = CommandKey(home, binding.principal, ADMIT_APPROVAL_SEQUENCE, run_id)
            payload = JsonDocument.from_value(
                {"plan": current.plan.document().encoded, "event_key": event.event_key}
            )
            authority = SequenceApprovalAuthority(self.scope, current, command)
            commands = AtomicCommands(self.transactions, authority, self.clock, self.identifiers)
            previous = commands.replay_in(unit, command, payload)
            updated = replace(current, approval_cursor=next_position)
            if previous is not None:
                admitted = original_sequence_admission(previous)
                if (
                    admitted.run_id != run_id
                    or admitted.binding != binding
                    or admitted.progress.plan != current.plan
                    or admitted.approval is None
                    or admitted.approval.event_key != event.event_key
                    or admitted.approval.occurrence_id != event.cycle.occurrence_id
                ):
                    raise StorageFailure("invalid_automation_sequence_admission")
                unit.automation_sequences.save_activation(updated)
                return ScheduledAutomationStep("retained", rule_id, run_id, previous)
            work = unit.tasks.occurrence(home, event.cycle.occurrence_id)
            if work is None:
                raise StorageFailure("invalid_task_event")
            reopened = work.current_cycle_id != event.cycle.cycle_id
            if not reopened:
                require_sequence_capacity(unit, home, rule_id)
            run = AutomationSequenceRun(
                binding,
                run_id,
                self.clock.now(),
                SequenceProgress(current.plan, condition_matched=False if reopened else None),
                approval=SequenceApproval(event.event_key, work.occurrence_id, reopened),
            )

            def apply(target: UnitOfWork) -> Change:
                target.automation_sequences.admit(run)
                fact = _admission_fact(run)
                return Change(fact, fact, fact, requires_delivery=False)

            receipt = commands.in_unit(unit, command, payload, apply)
            unit.automation_sequences.save_activation(updated)
            return ScheduledAutomationStep(
                "skipped" if reopened else "admitted", rule_id, run_id, receipt
            )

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
        if isinstance(step, ChoiceStep):
            try:
                evaluated = evaluate_sequence_choice(unit, home, step.condition)
            except NotFound:
                return run.advance(progress.halt(SequenceHalt.DENIED)), None
            return run.advance(progress.record_choice(evaluated.matched)), None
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
        if isinstance(step, ShoppingStep):
            return self._request_shopping(unit, run, step)
        assert isinstance(step, TaskStep)
        command = _step_command(run, "task.create")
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

    def _request_shopping(
        self, unit: UnitOfWork, run: AutomationSequenceRun, step: ShoppingStep
    ) -> tuple[AutomationSequenceRun, Receipt | None]:
        binding = run.binding
        progress = run.progress
        command = _step_command(run, SHOPPING_REQUEST_ACTION)
        payload = step.document()
        request = ShoppingRequest.from_step(step)
        source = ShoppingAutomationSource(
            binding.rule_id, binding.rule_revision, run.run_id, progress.index
        )

        def apply(current: UnitOfWork) -> Change:
            extra = request.add(current, binding.household_id, source, self.clock, self.identifiers)
            result = JsonDocument.from_value({"extra_id": extra.extra_id, "list_id": step.list_id})
            event = JsonDocument.from_value({"version": 1, "kind": SHOPPING_REQUEST_ACTION})
            return Change(result, payload, event)

        authority = SequenceShoppingAuthority(self.scope, run, step)
        commands = AtomicCommands(self.transactions, authority, self.clock, self.identifiers)
        try:
            receipt = commands.in_unit(unit, command, payload, apply)
        except (NotFound, InvalidInput) as error:
            # Target validation happens before insertion. Failures after that point roll back.
            if error.code not in (
                "inventory_product_missing",
                "shopping_list_missing",
                "invalid_inventory_unit",
            ):
                raise
            return run.advance(progress.halt(SequenceHalt.DENIED)), None
        result = receipt.result.decode()
        if result.get("list_id") != step.list_id:
            raise StorageFailure("invalid_automation_sequence_shopping_proof")
        effect = ShoppingStepResult(
            receipt.operation_id, cast(str, result.get("extra_id")), step.list_id
        )
        completed = SequenceStepResult(progress.index, receipt.created_at, shopping=effect)
        return run.advance(progress.finish_shopping(), completed), receipt


def original_sequence_admission(receipt: Receipt) -> AutomationSequenceRun:
    result = receipt.result.decode()
    run = read_sequence_run(cast(str, result.get("admitted")))
    expected = (
        SequenceStatus.NO_ACTION
        if run.approval is not None and run.approval.reopened
        else SequenceStatus.QUEUED
    )
    if run.run_id != result.get("run_id") or run.progress.status is not expected:
        raise StorageFailure("invalid_automation_sequence_admission")
    return run
