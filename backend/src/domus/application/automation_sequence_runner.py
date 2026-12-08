"""Rotate bounded sequence work through the existing automation worker."""

from collections.abc import Callable
from dataclasses import dataclass, field
from functools import partial

from domus.application.automation_scheduled_execution import ScheduledAutomationStep
from domus.application.automation_scheduled_runner import DailyAutomationTick
from domus.application.automation_sequence_execution import SequenceExecution
from domus.domain.errors import DomusError, Forbidden

_PAGE = 25


@dataclass
class SequenceRunner:
    engine: SequenceExecution
    _pending_after: str = field(default="", init=False)
    _daily_after: str = field(default="", init=False)
    _approval_after: str = field(default="", init=False)

    def tick(self, should_continue: Callable[[], bool]) -> DailyAutomationTick:
        if not should_continue():
            return DailyAutomationTick("stopped")
        now = self.engine.clock.now()
        with self.engine.transactions.read() as unit:
            home = self.engine.scope.require(unit).household_id
            records = unit.automation_sequences
            pending = records.eligible(home, now, self._pending_after, _PAGE)
            if not pending and self._pending_after:
                self._pending_after = ""
                pending = records.eligible(home, now, self._pending_after, _PAGE)
            due = records.due(home, now, self._daily_after, _PAGE)
            if not due and self._daily_after:
                self._daily_after = ""
                due = records.due(home, now, self._daily_after, _PAGE)
            approvals = records.approval_rules(home, self._approval_after, _PAGE)
            if not approvals and self._approval_after:
                self._approval_after = ""
                approvals = records.approval_rules(home, self._approval_after, _PAGE)

        steps: list[ScheduledAutomationStep] = []
        for rule_id, run_id in pending:
            if not should_continue():
                return DailyAutomationTick("stopped", tuple(steps))
            steps.append(
                self._attempt(
                    rule_id, partial(self.engine.advance, run_id, should_continue=should_continue)
                )
            )
            self._pending_after = rule_id
        for rule_id in due:
            if not should_continue():
                return DailyAutomationTick("stopped", tuple(steps))
            steps.append(
                self._attempt(
                    rule_id,
                    partial(self.engine.admit_daily, rule_id, should_continue=should_continue),
                )
            )
            self._daily_after = rule_id
        for rule_id in approvals:
            if not should_continue():
                return DailyAutomationTick("stopped", tuple(steps))
            step = self._attempt(
                rule_id,
                partial(self.engine.admit_approval, rule_id, should_continue=should_continue),
            )
            self._approval_after = rule_id
            if step.status != "idle":
                steps.append(step)
        return DailyAutomationTick("idle" if not steps else "processed", tuple(steps))

    def _attempt(
        self, rule_id: str, action: Callable[[], ScheduledAutomationStep]
    ) -> ScheduledAutomationStep:
        try:
            return action()
        except DomusError as failure:
            if isinstance(failure, Forbidden) and failure.code == "maintenance_scope_denied":
                raise
            return ScheduledAutomationStep("unavailable", rule_id)
