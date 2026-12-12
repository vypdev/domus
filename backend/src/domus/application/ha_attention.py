"""Read the actionable household conditions in one installation-scoped snapshot."""

from dataclasses import dataclass
from typing import Literal

from domus.application.fixed_materialization import MaintenanceScope
from domus.application.inventory_queries import low_stock_products
from domus.application.ports import Clock, Transactions
from domus.application.recurrence_ports import RecurrenceTimes
from domus.application.task_queries import task_deadline_counts

type AttentionReason = Literal["overdue_tasks", "low_stock_products"]


@dataclass(frozen=True, slots=True)
class AttentionSnapshot:
    reasons: tuple[AttentionReason, ...]


@dataclass(frozen=True, slots=True)
class InstallationAttention:
    transactions: Transactions
    scope: MaintenanceScope
    clock: Clock
    times: RecurrenceTimes

    def read(self) -> AttentionSnapshot:
        with self.transactions.read() as unit:
            home = self.scope.require(unit).household_id
            deadlines = task_deadline_counts(unit, home, self.clock.now(), self.times)
            reasons: list[AttentionReason] = []
            if deadlines.overdue:
                reasons.append("overdue_tasks")
            if next(low_stock_products(unit.inventory, home), None) is not None:
                reasons.append("low_stock_products")
            return AttentionSnapshot(tuple(reasons))
