"""Project private ledger and work facts from one authorized read transaction."""

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal

from domus.application.authorization import HouseholdAccess
from domus.application.calendar_queries import calendar_boundary
from domus.application.family_ports import FamilyAllocationEvidence, FamilyLedgerEntry
from domus.application.fixed_materialization import MaintenanceScope
from domus.application.ports import Clock, Transactions, UnitOfWork
from domus.application.recurrence_ports import RecurrenceTimes
from domus.application.reward_funding import reward_balance
from domus.application.task_authorization import TaskAccess, TaskActor
from domus.application.task_ports import TaskCursors
from domus.domain.calendar_values import CalendarRange
from domus.domain.errors import NotFound
from domus.domain.identity import HumanIdentity, MemberStatus, Permission
from domus.domain.points import conserved_shares
from domus.domain.recurrence_time import TimePolicy
from domus.domain.rewards import RewardSpend
from domus.domain.storage import Household, JsonDocument
from domus.domain.task_values import VerificationState

PENDING_LIMIT = 4


@dataclass(frozen=True, slots=True)
class FamilyPendingAllocation:
    cycle_id: str
    title: str
    performed_at: int
    state: Literal["verification", "posting"]
    allocation: FamilyAllocationEvidence


@dataclass(frozen=True, slots=True)
class FamilyReport:
    period: CalendarRange
    time_zone: str
    posted_minor: int
    available_minor: int
    reserved_minor: int
    spent_in_period_minor: int
    spending_count: int
    spending: tuple[RewardSpend, ...]
    earned_minor: int
    pending_verification_minor: int
    pending_posting_minor: int
    completed_count: int
    tracked_count: int
    elapsed_ms: int
    pending_count: int
    pending: tuple[FamilyPendingAllocation, ...]
    history: tuple[FamilyLedgerEntry, ...]
    next_cursor: str | None


@dataclass(frozen=True, slots=True)
class FamilyWeek:
    period: CalendarRange
    earned_minor: int
    completed_count: int


def _current_week(
    home: Household, times: RecurrenceTimes, clock: Clock
) -> tuple[CalendarRange, int, int]:
    policy = TimePolicy(home.time_zone, times.data_identity)
    today = times.local_at(clock.now(), policy).local.date()
    monday = today - timedelta(days=today.weekday())
    period = CalendarRange(max(date(1970, 1, 1), monday), monday + timedelta(days=7))
    return (
        period,
        calendar_boundary(period.start, times, policy),
        calendar_boundary(period.end, times, policy),
    )


@dataclass(frozen=True, slots=True)
class WeeklyFamilyPoints:
    earned_minor: int


@dataclass(frozen=True, slots=True)
class PostedFamilyBalance:
    posted_minor: int


def _projection_household(unit: UnitOfWork, scope: MaintenanceScope, member_id: str) -> Household:
    home = scope.require(unit)
    member = unit.members.get(home.household_id, member_id)
    if member is None or member.status is not MemberStatus.ACTIVE:
        raise NotFound("family_points_member_unavailable")
    return home


@dataclass(frozen=True, slots=True)
class InstallationFamilyPoints:
    transactions: Transactions
    scope: MaintenanceScope
    member_id: str
    clock: Clock
    times: RecurrenceTimes

    def read(self) -> WeeklyFamilyPoints:
        with self.transactions.read() as unit:
            home = _projection_household(unit, self.scope, self.member_id)
            _, start, end = _current_week(home, self.times, self.clock)
            _, earned = unit.points.member_totals(home.household_id, self.member_id, start, end)
            return WeeklyFamilyPoints(earned)


@dataclass(frozen=True, slots=True)
class InstallationFamilyBalance:
    transactions: Transactions
    scope: MaintenanceScope
    member_id: str

    def read(self) -> PostedFamilyBalance:
        with self.transactions.read() as unit:
            home = _projection_household(unit, self.scope, self.member_id)
            task_posted = unit.points.member_balance(home.household_id, self.member_id)
            balance = reward_balance(unit, home.household_id, self.member_id, task_posted)
            return PostedFamilyBalance(balance.posted_minor)


@dataclass(frozen=True, slots=True)
class FamilyQueries:
    transactions: Transactions
    scope: MaintenanceScope
    human: HumanIdentity
    cursors: TaskCursors
    times: RecurrenceTimes

    def _access(self, unit: UnitOfWork) -> tuple[Household, TaskActor]:
        home = self.scope.require(unit)
        HouseholdAccess(self.human).require(unit, home.household_id, Permission.HOUSEHOLD_READ)
        actor = TaskAccess(self.human).require(unit, home.household_id, Permission.TASKS_READ)
        return home, actor

    def overview(self, clock: Clock) -> FamilyWeek:
        with self.transactions.read() as unit:
            home, actor = self._access(unit)
            period, start, end = _current_week(home, self.times, clock)
            household_id, member_id = home.household_id, actor.member.member_id
            _, earned = unit.points.member_totals(household_id, member_id, start, end)
            completed = sum(1 for _ in unit.points.member_work(household_id, member_id, start, end))
            return FamilyWeek(period, earned, completed)

    def report(self, period: CalendarRange, *, limit: int, cursor: str | None) -> FamilyReport:
        with self.transactions.read() as unit:
            home, actor = self._access(unit)
            household_id = home.household_id
            member_id = actor.member.member_id
            policy = TimePolicy(home.time_zone, self.times.data_identity)
            start = calendar_boundary(period.start, self.times, policy)
            end = calendar_boundary(period.end, self.times, policy)
            binding = JsonDocument.from_value(
                {
                    "query": "family-history-v1",
                    "installation": self.scope.installation.instance_id,
                    "channel": self.scope.installation.channel,
                    "household": household_id,
                    "household_revision": home.revision,
                    "member": member_id,
                    "membership_revision": actor.member.revision,
                    "policy_revision": actor.identity_policy_revision,
                    "role": actor.role.value,
                    "start": period.start.isoformat(),
                    "end": period.end.isoformat(),
                    "limit": limit,
                }
            )
            after = None if cursor is None else self.cursors.decode(binding, cursor)
            posted, earned = unit.points.member_totals(household_id, member_id, start, end)
            balance = reward_balance(unit, household_id, member_id, posted)
            spent, spending_count = unit.rewards.spending_totals(
                household_id, member_id, start, end
            )
            spending = unit.rewards.spending(household_id, member_id, start, end, limit=4)
            history = unit.points.member_history(household_id, member_id, after, limit + 1)
            next_cursor = (
                self.cursors.encode(binding, history[limit - 1].event_id)
                if len(history) > limit
                else None
            )
            verification = posting = count = tracked = elapsed = pending_count = 0
            pending: list[FamilyPendingAllocation] = []
            for work in unit.points.member_work(household_id, member_id, start, end):
                cycle = work.cycle
                count += 1
                if work.started_at is not None:
                    tracked += 1
                    elapsed += cycle.performed_at - work.started_at
                if work.awaiting_credit:
                    snapshot = unit.point_allocations.snapshot(household_id, cycle.cycle_id)
                    if snapshot is None:
                        rotation = unit.points.next_recipient(household_id, work.definition_id)
                        shares, precision, _ = conserved_shares(cycle, rotation)
                        allocation = FamilyAllocationEvidence.legacy(precision, shares)
                    else:
                        allocation = FamilyAllocationEvidence.from_snapshot(snapshot)
                    amount = dict(allocation.shares)[member_id]
                    awaiting_verification = cycle.verification is VerificationState.PENDING
                    if awaiting_verification:
                        verification += amount
                    else:
                        posting += amount
                    pending_count += 1
                    if len(pending) < PENDING_LIMIT:
                        pending.append(
                            FamilyPendingAllocation(
                                cycle.cycle_id,
                                work.title,
                                cycle.performed_at,
                                "verification" if awaiting_verification else "posting",
                                allocation,
                            )
                        )
            return FamilyReport(
                period,
                home.time_zone,
                balance.posted_minor,
                balance.available_minor,
                balance.reserved_minor,
                spent,
                spending_count,
                spending,
                earned,
                verification,
                posting,
                count,
                tracked,
                elapsed,
                pending_count,
                tuple(pending),
                history[:limit],
                next_cursor,
            )
