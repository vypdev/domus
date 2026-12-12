"""Bounded local task reads and current action hints never mutate or establish write authority."""

from bisect import insort
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import date, timedelta
from functools import partial
from typing import Literal, cast

from domus.application.authorization import HouseholdAccess
from domus.application.calendar_queries import calendar_boundary
from domus.application.fixed_materialization import MaintenanceScope
from domus.application.household_queries import OperationView
from domus.application.point_allocations import effective_allocation
from domus.application.ports import Clock, Transactions, UnitOfWork
from domus.application.recurrence_ports import RecurrenceTimes
from domus.application.reschedule_review import effective_deadline
from domus.application.schedule_creation_policy import schedule_creation_policy
from domus.application.task_authorization import (
    TaskAccess,
    TaskActor,
    TaskCommandAuthorization,
    TaskMaterialAccess,
    recorded_authorization,
    recorded_request,
    recorded_schedule_authorization,
)
from domus.application.task_category_commands import CategoryCatalog, category_catalog
from domus.application.task_facts import (
    current_cycle,
    cycle_materials,
    required_work,
    resolved_rules,
)
from domus.application.task_material_views import MaterialOutcome, material_outcome
from domus.application.task_ports import TaskCursors, TaskOccurrenceGroup
from domus.application.task_reviews import DependencyReviewView, review_cycle, review_items
from domus.domain.errors import (
    Conflict,
    Forbidden,
    IntegrationUnavailable,
    InvalidInput,
    NotFound,
    StorageFailure,
)
from domus.domain.identity import HumanIdentity, Permission, validate_revision
from domus.domain.point_allocation import AllocationMode
from domus.domain.recurrence_time import TimePolicy
from domus.domain.restoration import RetainedOperation
from domus.domain.storage import (
    CommandKey,
    Installation,
    JsonDocument,
    RestorationProvenance,
    validate_identifier,
)
from domus.domain.task_material_values import MaterialAction
from domus.domain.task_policy import require_completion_state, requirements_satisfied
from domus.domain.task_reviews import DependencyReviewState
from domus.domain.task_values import (
    DefinitionState,
    OccurrenceState,
    Priority,
    TaskRequirement,
    TaskRules,
    VerificationState,
    validate_task_text,
    validate_task_time,
)
from domus.domain.tasks import TaskCycle, TaskDefinition, TaskOccurrence

OVERVIEW_LIMIT = 25
OVERVIEW_MAINTENANCE_DAYS = 7
HA_TASK_ITEM_LIMIT = 1000


@dataclass(frozen=True, slots=True)
class TaskPage[T]:
    items: tuple[T, ...]
    next_cursor: str | None


@dataclass(frozen=True, slots=True)
class TaskWorkspaceView:
    household_id: str
    member_id: str
    can_create: bool
    can_review_schedule: bool
    category_catalog: CategoryCatalog
    can_record_for_others: bool
    can_manage_points: bool
    schedule_policy: TimePolicy | None = None
    can_configure: bool = False
    can_link_materials: bool = False


@dataclass(frozen=True, slots=True)
class TaskPolicyView:
    rules: TaskRules
    revision: int
    can_configure: bool


@dataclass(frozen=True, slots=True)
class DefinitionSummary:
    definition_id: str
    title: str
    state: DefinitionState
    priority: Priority
    tags: tuple[str, ...]
    revision: int


@dataclass(frozen=True, slots=True)
class TaskTemplateView:
    definition: TaskDefinition
    recurring: bool
    can_manage: bool


@dataclass(frozen=True, slots=True)
class OccurrenceSummary:
    occurrence_id: str
    definition_id: str
    definition_revision: int
    title: str
    state: OccurrenceState
    revision: int
    assignee_ids: tuple[str, ...]
    due_at: int | None
    current_cycle_id: str | None
    due_date: date | None = None


@dataclass(frozen=True, slots=True)
class TaskOverviewItem:
    occurrence_id: str
    title: str
    state: OccurrenceState


@dataclass(frozen=True, slots=True)
class TaskOverviewDeadline:
    local_date: date | None
    instant_ms: str | None
    time_zone: str


@dataclass(frozen=True, slots=True)
class TaskOverviewDeadlineItem(TaskOverviewItem):
    deadline: TaskOverviewDeadline


@dataclass(frozen=True, slots=True)
class TaskOverviewGroup[T: TaskOverviewItem]:
    total: int
    items: tuple[T, ...]


@dataclass(frozen=True, slots=True)
class TaskOverview:
    assigned: TaskOverviewGroup[TaskOverviewItem]
    unclaimed: TaskOverviewGroup[TaskOverviewItem]
    due_today: TaskOverviewGroup[TaskOverviewDeadlineItem]
    overdue: TaskOverviewGroup[TaskOverviewDeadlineItem]
    upcoming_maintenance: TaskOverviewGroup[TaskOverviewDeadlineItem]


@dataclass(frozen=True, slots=True)
class TaskDeadlineCounts:
    due_today: int
    overdue: int


@dataclass(frozen=True, slots=True)
class OpenTaskSnapshotItem:
    uid: str
    title: str
    state: OccurrenceState


@dataclass(frozen=True, slots=True)
class OpenTaskSnapshot:
    items: tuple[OpenTaskSnapshotItem, ...]


@dataclass(frozen=True, slots=True)
class InstallationOpenTasks:
    transactions: Transactions
    scope: MaintenanceScope

    def read(self) -> OpenTaskSnapshot:
        installation = self.scope.installation
        with self.transactions.read() as unit:
            household = self.scope.require(unit)
            items: list[OpenTaskSnapshotItem] = []
            after: str | None = None
            while batch := unit.tasks.occurrences(
                household.household_id, open_only=True, limit=101, after=after
            ):
                for work in batch:
                    if len(items) == HA_TASK_ITEM_LIMIT:
                        raise IntegrationUnavailable("ha_task_list_capacity")
                    identity = JsonDocument.from_value(
                        {
                            "installation": installation.instance_id,
                            "channel": installation.channel,
                            "occurrence": work.occurrence_id,
                        }
                    ).fingerprint
                    items.append(
                        OpenTaskSnapshotItem(
                            identity, work.definition_snapshot.content.title, work.state
                        )
                    )
                after = batch[-1].occurrence_id
            return OpenTaskSnapshot(tuple(items))


@dataclass(frozen=True, slots=True)
class InstallationTaskDeadlines:
    transactions: Transactions
    scope: MaintenanceScope
    clock: Clock
    times: RecurrenceTimes

    def read(self) -> TaskDeadlineCounts:
        with self.transactions.read() as unit:
            household = self.scope.require(unit)
            return task_deadline_counts(unit, household.household_id, self.clock.now(), self.times)


def task_deadline_counts(
    unit: UnitOfWork, household_id: str, now: int, times: RecurrenceTimes
) -> TaskDeadlineCounts:
    today, overdue, _ = _overview_deadline_groups(unit, household_id, now, times)
    return TaskDeadlineCounts(today.total, overdue.total)


def _overview_group(group: TaskOccurrenceGroup) -> TaskOverviewGroup[TaskOverviewItem]:
    return TaskOverviewGroup(
        group.total,
        tuple(
            TaskOverviewItem(item.occurrence_id, item.definition_snapshot.content.title, item.state)
            for item in group.items
        ),
    )


def _date_only_deadline(unit: UnitOfWork, work: TaskOccurrence) -> tuple[date, TimePolicy] | None:
    if work.due_at is not None:
        return None
    slot = unit.recurrence.fixed_slot_for_occurrence(
        work.household_id, work.occurrence_id
    ) or unit.recurrence.relative_slot_for_occurrence(work.household_id, work.occurrence_id)
    if slot is None:
        return None
    deadline = effective_deadline(unit, work, slot)
    assert deadline.local_date is not None
    return deadline.local_date, slot.schedule.policy


def _due_date(unit: UnitOfWork, work: TaskOccurrence) -> date | None:
    deadline = _date_only_deadline(unit, work)
    return None if deadline is None else deadline[0]


def _overview_deadline_groups(
    unit: UnitOfWork, household_id: str, now: int, times: RecurrenceTimes
) -> tuple[
    TaskOverviewGroup[TaskOverviewDeadlineItem],
    TaskOverviewGroup[TaskOverviewDeadlineItem],
    TaskOverviewGroup[TaskOverviewDeadlineItem],
]:
    household = unit.households.get(household_id)
    assert household is not None
    policy = TimePolicy(household.time_zone, times.data_identity)
    today = times.local_at(now, policy).local.date()
    timed_before = calendar_boundary(today + timedelta(days=1), times, policy)
    scheduled_before = calendar_boundary(
        today + timedelta(days=OVERVIEW_MAINTENANCE_DAYS + 1), times, policy
    )
    days = {policy: today}
    totals = {False: 0, True: 0}
    items: dict[bool, list[TaskOverviewDeadlineItem]] = {False: [], True: []}
    maintenance_total = 0
    maintenance: list[tuple[date, str, TaskOverviewDeadlineItem]] = []
    for work in unit.tasks.deadline_occurrences(household_id, timed_before, scheduled_before):
        future_day: date | None = None
        if work.due_at is not None:
            overdue = work.due_at < now
            deadline = TaskOverviewDeadline(None, str(work.due_at), policy.zone)
            if work.due_at >= timed_before:
                future_day = times.local_at(work.due_at, policy).local.date()
        else:
            date_only = _date_only_deadline(unit, work)
            assert date_only is not None
            due_date, saved_policy = date_only
            if saved_policy not in days:
                days[saved_policy] = times.local_at(now, saved_policy).local.date()
            days_until_due = (due_date - days[saved_policy]).days
            if days_until_due > OVERVIEW_MAINTENANCE_DAYS:
                continue
            if days_until_due > 0:
                future_day = due_date
            overdue = days_until_due < 0
            deadline = TaskOverviewDeadline(due_date, None, saved_policy.zone)
        if future_day is not None:
            maintenance_total += 1
            item = TaskOverviewDeadlineItem(
                work.occurrence_id, work.definition_snapshot.content.title, work.state, deadline
            )
            insort(maintenance, (future_day, item.occurrence_id, item))
            if len(maintenance) > OVERVIEW_LIMIT:
                maintenance.pop()
            continue
        totals[overdue] += 1
        if len(items[overdue]) < OVERVIEW_LIMIT:
            items[overdue].append(
                TaskOverviewDeadlineItem(
                    work.occurrence_id, work.definition_snapshot.content.title, work.state, deadline
                )
            )
    return (
        TaskOverviewGroup(totals[False], tuple(items[False])),
        TaskOverviewGroup(totals[True], tuple(items[True])),
        TaskOverviewGroup(maintenance_total, tuple(item for _, _, item in maintenance)),
    )


CompletionPoints = Literal["automatic", "manual", "manager_required"]


@dataclass(frozen=True, slots=True)
class TaskDetail:
    work: TaskOccurrence
    rules: TaskRules
    task_policy_revision: int
    requirements: tuple[TaskRequirement, ...]
    cycle: TaskCycle | None
    allowed_actions: tuple[str, ...]
    completion_points: CompletionPoints
    consumer_delivery: str = "unconfirmed"
    materials: tuple[MaterialOutcome, ...] = ()
    dependency_reviews: TaskPage[DependencyReviewView] = TaskPage((), None)
    dependency_review_required: bool = False
    due_date: date | None = None


@dataclass(frozen=True, slots=True)
class TaskMaterialsView:
    occurrence_id: str
    cycle: TaskCycle
    materials: tuple[MaterialOutcome, ...]
    allowed_actions: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class TaskHistoryItem:
    operation_id: str
    action: str
    actor_member_id: str | None
    created_at: int
    revision: int
    state: OccurrenceState
    cycle_id: str | None
    verification: VerificationState | None
    performed_at: int | None
    reason: str
    historical: bool
    archived_by: str | None
    outbox_delivery: str
    consumer_delivery: str = "unconfirmed"
    material_action: MaterialAction | None = None
    material_intent_id: str | None = None


def _position(marker: str | None) -> int:
    if marker is None:
        return 0
    if (
        not marker.isascii()
        or not marker.isdecimal()
        or not 1 <= int(marker) <= 2**63 - 1
        or str(int(marker)) != marker
    ):
        raise InvalidInput("invalid_task_cursor")
    return int(marker)


def _possible(check: Callable[[], object]) -> bool:
    try:
        check()
    except Forbidden, Conflict, InvalidInput:
        return False
    return True


@dataclass(frozen=True, slots=True)
class TaskQueries:
    """Composition supplies proven identity or a valid outage lease, never caller actor IDs."""

    transactions: Transactions
    human: HumanIdentity
    cursors: TaskCursors
    installation: Installation
    household_id: str = "home"
    schedule_data_identity: str | None = None

    def __post_init__(self) -> None:
        validate_identifier(self.household_id)

    def _read(self, unit: UnitOfWork) -> TaskActor:
        return TaskAccess(self.human).require(unit, self.household_id, Permission.TASKS_READ)

    def _context(
        self, kind: str, limit: int, filters: JsonDocument, cursor: str | None
    ) -> tuple[JsonDocument, str | None]:
        if type(limit) is not int or not 1 <= limit <= 100:
            raise InvalidInput("invalid_page_size")
        binding = JsonDocument.from_value(
            {
                "version": 1,
                "instance": self.installation.instance_id,
                "channel": self.installation.channel,
                "household": self.household_id,
                "actor": self.human.ha_user_id,
                "query": kind,
                "limit": limit,
                "filters": filters.decode(),
            }
        )
        return binding, None if cursor is None else self.cursors.decode(binding, cursor)

    def _page[T](
        self, items: tuple[T, ...], limit: int, binding: JsonDocument, key: Callable[[T], str]
    ) -> TaskPage[T]:
        return TaskPage(
            items[:limit],
            self.cursors.encode(binding, key(items[limit - 1])) if len(items) > limit else None,
        )

    def policy(self) -> TaskPolicyView:
        with self.transactions.read() as unit:
            self._read(unit)
            policy = unit.tasks.policy(self.household_id)
            return TaskPolicyView(
                TaskRules() if policy is None else policy.rules,
                0 if policy is None else policy.revision,
                _possible(
                    lambda: TaskAccess(self.human).require(
                        unit, self.household_id, Permission.TASKS_CONFIGURE
                    )
                ),
            )

    def definition(self, definition_id: str) -> TaskDefinition:
        with self.transactions.read() as unit:
            self._read(unit)
            result = unit.tasks.definition(self.household_id, definition_id)
            if result is None:
                raise NotFound("task_definition_missing")
            return result

    def template(self, definition_id: str) -> TaskTemplateView:
        """Read current content and recurrence without deriving authority from old work."""
        with self.transactions.read() as unit:
            self._read(unit)
            definition = unit.tasks.definition(self.household_id, definition_id)
            if definition is None:
                raise NotFound("task_definition_missing")
            return TaskTemplateView(
                definition,
                unit.recurrence.has_current_schedule(self.household_id, definition_id),
                _possible(
                    lambda: TaskAccess(self.human).require(
                        unit, self.household_id, Permission.TASKS_MANAGE
                    )
                ),
            )

    def definitions(
        self, *, limit: int = 25, cursor: str | None = None, state: DefinitionState | None = None
    ) -> TaskPage[DefinitionSummary]:
        with self.transactions.read() as unit:
            self._read(unit)
            if state is not None and not isinstance(state, DefinitionState):
                raise InvalidInput("invalid_task_query")
            binding, after = self._context(
                "definitions",
                limit,
                JsonDocument.from_value({"state": None if state is None else state.value}),
                cursor,
            )
            rows = unit.tasks.definitions(
                self.household_id, limit=limit + 1, after=after, state=state
            )
            summaries = tuple(
                DefinitionSummary(
                    item.definition_id,
                    item.content.title,
                    item.state,
                    item.content.priority,
                    item.content.tags,
                    item.revision,
                )
                for item in rows
            )
            return self._page(summaries, limit, binding, lambda item: item.definition_id)

    def occurrences(
        self,
        *,
        limit: int = 25,
        cursor: str | None = None,
        state: OccurrenceState | None = None,
        definition_id: str | None = None,
        assignee_id: str | None = None,
    ) -> TaskPage[OccurrenceSummary]:
        with self.transactions.read() as unit:
            self._read(unit)
            if state is not None and not isinstance(state, OccurrenceState):
                raise InvalidInput("invalid_task_query")
            for identity in (definition_id, assignee_id):
                if identity is not None:
                    validate_identifier(identity)
            binding, after = self._context(
                "occurrences",
                limit,
                JsonDocument.from_value(
                    {
                        "state": None if state is None else state.value,
                        "definition_id": definition_id,
                        "assignee_id": assignee_id,
                    }
                ),
                cursor,
            )
            rows = unit.tasks.occurrences(
                self.household_id,
                limit=limit + 1,
                after=after,
                state=state,
                definition_id=definition_id,
                assignee_id=assignee_id,
            )
            summaries = tuple(
                OccurrenceSummary(
                    item.occurrence_id,
                    item.definition_snapshot.definition_id,
                    item.definition_snapshot.revision,
                    item.definition_snapshot.content.title,
                    item.state,
                    item.revision,
                    item.assignee_ids,
                    item.due_at,
                    item.current_cycle_id,
                    _due_date(unit, item),
                )
                for item in rows
            )
            return self._page(summaries, limit, binding, lambda item: item.occurrence_id)

    def overview(self, clock: Clock, times: RecurrenceTimes) -> TaskOverview:
        with self.transactions.read() as unit:
            actor = self._read(unit)
            assigned = unit.tasks.occurrence_group(
                self.household_id,
                (OccurrenceState.ASSIGNED, OccurrenceState.IN_PROGRESS, OccurrenceState.BLOCKED),
                actor.member.member_id,
                limit=OVERVIEW_LIMIT,
            )
            unclaimed = unit.tasks.occurrence_group(
                self.household_id, (OccurrenceState.AVAILABLE,), None, limit=OVERVIEW_LIMIT
            )
            due_today, overdue, upcoming_maintenance = _overview_deadline_groups(
                unit, self.household_id, clock.now(), times
            )
            return TaskOverview(
                _overview_group(assigned),
                _overview_group(unclaimed),
                due_today,
                overdue,
                upcoming_maintenance,
            )

    def occurrence(self, occurrence_id: str) -> TaskDetail:
        with self.transactions.read() as unit:
            actor = self._read(unit)
            work = unit.tasks.occurrence(self.household_id, occurrence_id)
            if work is None:
                raise NotFound("task_occurrence_missing")
            rules, revision = resolved_rules(unit, work)
            requirements = required_work(unit, work)
            cycle = (
                None
                if work.current_cycle_id is None
                else current_cycle(unit, work, work.current_cycle_id)
            )
            reviews = (
                TaskPage[DependencyReviewView]((), None)
                if cycle is None
                else self._reviews(unit, work, cycle, state=DependencyReviewState.PENDING)
            )
            actions = self._actions(unit, actor, work, rules, requirements, cycle)
            completion_points: CompletionPoints = "automatic"
            if "complete" in actions:
                allocation, _, _ = effective_allocation(
                    unit,
                    self.household_id,
                    work.definition_snapshot.definition_id,
                    rules.point_value_minor,
                )
                if allocation.mode is AllocationMode.MANUAL:
                    if _possible(
                        lambda: HouseholdAccess(self.human).require(
                            unit, self.household_id, Permission.POINTS_MANAGE
                        )
                    ):
                        completion_points = "manual"
                    else:
                        actions = tuple(action for action in actions if action != "complete")
                        completion_points = "manager_required"
            return TaskDetail(
                work,
                rules,
                revision,
                requirements,
                cycle,
                actions,
                completion_points,
                materials=()
                if cycle is None
                else tuple(material_outcome(value) for value in cycle_materials(unit, work, cycle)),
                dependency_reviews=reviews,
                dependency_review_required=bool(reviews.items),
                due_date=_due_date(unit, work),
            )

    def dependency_reviews(
        self,
        occurrence_id: str,
        cycle_id: str,
        *,
        limit: int = 25,
        cursor: str | None = None,
        state: DependencyReviewState | None = None,
    ) -> TaskPage[DependencyReviewView]:
        with self.transactions.read() as unit:
            self._read(unit)
            validate_identifier(occurrence_id)
            validate_identifier(cycle_id)
            work = unit.tasks.occurrence(self.household_id, occurrence_id)
            if work is None:
                raise NotFound("task_occurrence_missing")
            return self._reviews(
                unit,
                work,
                review_cycle(unit, work, cycle_id),
                limit=limit,
                cursor=cursor,
                state=state,
            )

    def _reviews(
        self,
        unit: UnitOfWork,
        work: TaskOccurrence,
        cycle: TaskCycle,
        *,
        limit: int = 25,
        cursor: str | None = None,
        state: DependencyReviewState | None = None,
    ) -> TaskPage[DependencyReviewView]:
        if state is not None and not isinstance(state, DependencyReviewState):
            raise InvalidInput("invalid_task_query")
        binding, marker = self._context(
            "dependency_reviews",
            limit,
            JsonDocument.from_value(
                {
                    "occurrence_id": work.occurrence_id,
                    "cycle_id": cycle.cycle_id,
                    "state": None if state is None else state.value,
                }
            ),
            cursor,
        )
        after = _position(marker)
        evidence = unit.tasks.review_evidence(
            self.household_id,
            work.occurrence_id,
            cycle.cycle_id,
            limit=limit + 1,
            after=after,
            state=state,
        )
        rows = review_items(unit, work, cycle, evidence)
        return self._page(rows, limit, binding, lambda value: str(value.cause.source_position))

    def materials(self, occurrence_id: str, cycle_id: str) -> TaskMaterialsView:
        with self.transactions.read() as unit:
            self._read(unit)
            validate_identifier(occurrence_id)
            validate_identifier(cycle_id)
            work = unit.tasks.occurrence(self.household_id, occurrence_id)
            if work is None:
                raise NotFound("task_occurrence_missing")
            cycle = unit.tasks.cycle(self.household_id, cycle_id)
            if cycle is None or cycle.occurrence_id != work.occurrence_id:
                raise NotFound("task_cycle_missing")
            return TaskMaterialsView(
                occurrence_id,
                cycle,
                tuple(material_outcome(value) for value in cycle_materials(unit, work, cycle)),
                self._material_actions(unit, work, cycle),
            )

    def material_history(
        self, occurrence_id: str, *, limit: int = 1, cursor: str | None = None
    ) -> TaskPage[TaskMaterialsView]:
        with self.transactions.read() as unit:
            self._read(unit)
            validate_identifier(occurrence_id)
            if type(limit) is not int or not 1 <= limit <= 5:
                raise InvalidInput("invalid_page_size")
            binding, after = self._context(
                "material_history",
                limit,
                JsonDocument.from_value({"occurrence_id": occurrence_id}),
                cursor,
            )
            work = unit.tasks.occurrence(self.household_id, occurrence_id)
            if work is None:
                raise NotFound("task_occurrence_missing")
            # At most one current cycle can occur in this indexed, bounded batch.
            rows = unit.tasks.cycles(self.household_id, occurrence_id, limit=limit + 2, after=after)
            closed = tuple(value for value in rows if value.cycle_id != work.current_cycle_id)
            if any(value.closed_at is None for value in closed):
                raise StorageFailure("invalid_task_cycle")
            page = self._page(closed, limit, binding, lambda value: value.cycle_id)
            return TaskPage(
                tuple(
                    TaskMaterialsView(
                        occurrence_id,
                        cycle,
                        tuple(
                            material_outcome(value) for value in cycle_materials(unit, work, cycle)
                        ),
                        self._material_actions(unit, work, cycle),
                    )
                    for cycle in page.items
                ),
                page.next_cursor,
            )

    def _material_actions(
        self, unit: UnitOfWork, work: TaskOccurrence, cycle: TaskCycle
    ) -> tuple[str, ...]:
        pending = tuple(
            value
            for value in cycle_materials(unit, work, cycle)
            if value.pending_reason is not None
        )
        if pending and _possible(
            lambda: TaskMaterialAccess(TaskAccess(self.human), unit, self.household_id).require(
                pending[0], MaterialAction.POST
            )
        ):
            return ("materials.settle",)
        return ()

    def history(
        self, occurrence_id: str, *, limit: int = 25, cursor: str | None = None
    ) -> TaskPage[TaskHistoryItem]:
        with self.transactions.read() as unit:
            self._read(unit)
            validate_identifier(occurrence_id)
            binding, marker = self._context(
                "history", limit, JsonDocument.from_value({"occurrence_id": occurrence_id}), cursor
            )
            after = _position(marker)
            if unit.tasks.occurrence(self.household_id, occurrence_id) is None:
                raise NotFound("task_occurrence_missing")
            rows = unit.tasks.history(
                self.household_id, occurrence_id, limit=limit + 1, after=after
            )
            page = self._page(rows, limit, binding, lambda item: str(item.evidence.position))
            return TaskPage(
                tuple(self._history_item(unit, occurrence_id, row) for row in page.items),
                page.next_cursor,
            )

    def _history_item(
        self, unit: UnitOfWork, occurrence_id: str, row: RetainedOperation
    ) -> TaskHistoryItem:
        evidence = row.evidence
        request = recorded_request(evidence)
        value = evidence.receipt.result.decode()
        try:
            if value.get("occurrence_id") != occurrence_id:
                raise InvalidInput("invalid_task_operation")
            revision = cast(int, value.get("revision"))
            validate_revision(revision)
            state = OccurrenceState(cast(str, value.get("state")))
            reason = cast(str, value.get("state_reason", ""))
            material_action = None
            material_intent_id = None
            if evidence.receipt.command.action == "task.material.settle":
                reason = cast(str, request["reason"])
                material_action = MaterialAction(cast(str, request["action"]))
                material_intent_id = cast(str, request["intent_id"])
            if evidence.receipt.command.action in {
                "task.dependency.review",
                "task.recurrence.reschedule",
            }:
                reason = cast(str, request["reason"])
            validate_task_text(reason, 1000, required=False, multiline=True)
            cycle = value.get("cycle")
            cycle_id = verification = performed_at = None
            if cycle is not None:
                if not isinstance(cycle, dict):
                    raise InvalidInput("invalid_task_cycle")
                cycle_id = cast(str, cycle.get("cycle_id"))
                validate_identifier(cycle_id)
                verification = VerificationState(cast(str, cycle.get("verification")))
                performed_at = cast(int, cycle.get("performed_at"))
                validate_task_time(performed_at)
                if (
                    cycle.get("household_id") != self.household_id
                    or cycle.get("occurrence_id") != occurrence_id
                ):
                    raise InvalidInput("invalid_task_cycle")
            elif state is OccurrenceState.COMPLETED:
                raise InvalidInput("invalid_task_cycle")
        except InvalidInput, ValueError:
            raise StorageFailure("invalid_task_operation") from None
        member = unit.members.by_user(self.household_id, evidence.receipt.command.actor_id)
        return TaskHistoryItem(
            evidence.receipt.operation_id,
            evidence.receipt.command.action,
            None if member is None else member.member_id,
            evidence.receipt.created_at,
            revision,
            state,
            cycle_id,
            verification,
            performed_at,
            reason,
            not row.current,
            row.archived_by,
            "suppressed"
            if not row.current
            else "acknowledged"
            if evidence.delivered
            else "pending",
            material_action=material_action,
            material_intent_id=material_intent_id,
        )

    def workspace(self) -> TaskWorkspaceView:
        """Return task-specific affordances without widening the administration permission scope."""
        with self.transactions.read() as unit:
            actor = self._read(unit)
            can_create = _possible(
                lambda: TaskAccess(self.human).require(
                    unit, self.household_id, Permission.TASKS_CREATE
                )
            )
            can_review = _possible(
                lambda: TaskAccess(self.human).require(
                    unit, self.household_id, Permission.TASKS_MANAGE
                )
            )
            catalog = category_catalog(unit, TaskAccess(self.human), self.household_id)
            return TaskWorkspaceView(
                self.household_id,
                actor.member.member_id,
                can_create,
                can_review,
                catalog,
                _possible(
                    lambda: TaskAccess(self.human).require(
                        unit, self.household_id, Permission.TASKS_RECORD_FOR_OTHERS
                    )
                ),
                _possible(
                    lambda: HouseholdAccess(self.human).require(
                        unit, self.household_id, Permission.POINTS_MANAGE
                    )
                ),
                schedule_creation_policy(unit, self.household_id, self.schedule_data_identity)
                if can_create and self.schedule_data_identity is not None
                else None,
                can_configure=catalog.can_manage,
                can_link_materials=can_create
                and _possible(
                    lambda: HouseholdAccess(self.human).require(
                        unit, self.household_id, Permission.HOUSEHOLD_READ
                    )
                )
                and _possible(
                    lambda: TaskMaterialAccess(
                        TaskAccess(self.human), unit, self.household_id
                    ).link_actor(self.household_id)
                ),
            )

    def _operation_access(self, unit: UnitOfWork) -> None:
        actor = self._read(unit)
        HouseholdAccess(self.human).require(
            unit,
            self.household_id,
            Permission.OPERATIONS_READ,
            subject_member_id=actor.member.member_id,
        )

    def _operation_view(self, unit: UnitOfWork, operation_id: str) -> OperationView:
        row = unit.tasks.operation(self.household_id, self.human.ha_user_id, operation_id)
        if row is None:
            raise NotFound("operation_missing")
        authority = recorded_authorization(TaskAccess(self.human), row.evidence)
        authority.require(row.evidence.receipt.command, unit)
        receipt = replace(
            row.evidence.receipt,
            restoration=None
            if row.archived_by is None
            else RestorationProvenance(row.archived_by, row.current),
        )
        return OperationView(receipt, row.evidence.delivered)

    def operation(self, operation_id: str) -> OperationView:
        validate_identifier(operation_id)
        with self.transactions.read() as unit:
            self._operation_access(unit)
            return self._operation_view(unit, operation_id)

    def original(self, action: str, key: str) -> OperationView:
        """Recover the caller's original workspace request without executing or resending it."""
        if action not in {
            "task.create",
            "task.definition.update",
            "task.claim",
            "task.assign",
            "task.transition",
            "task.complete",
            "task.verify",
            "task.reopen",
            "task.material.settle",
        }:
            raise Forbidden("permission_denied")
        command = CommandKey(self.household_id, self.human.ha_user_id, action, key)
        with self.transactions.read() as unit:
            self._read(unit)
            receipt = unit.receipts.get(command)
            if receipt is None:
                raise NotFound("operation_missing")
            return self._operation_view(unit, receipt.operation_id)

    def original_schedule(self, action: str, key: str) -> OperationView:
        if action not in ("recurrence.fixed.create", "recurrence.relative.create"):
            raise Forbidden("permission_denied")
        command = CommandKey(self.household_id, self.human.ha_user_id, action, key)
        with self.transactions.read() as unit:
            self._operation_access(unit)
            TaskAccess(self.human).require(unit, self.household_id, Permission.TASKS_CREATE)
            receipt = unit.receipts.get(command)
            if receipt is None:
                raise NotFound("operation_missing")
            row = unit.recurrence.creation(command)
            if row is None or replace(receipt, restoration=None) != row.evidence.receipt:
                raise StorageFailure("invalid_recurrence_operation")
            recorded_schedule_authorization(TaskAccess(self.human), row.evidence).require(
                command, unit
            )
            return OperationView(receipt, row.evidence.delivered)

    def _actions(
        self,
        unit: UnitOfWork,
        actor: TaskActor,
        work: TaskOccurrence,
        rules: TaskRules,
        requirements: tuple[TaskRequirement, ...],
        cycle: TaskCycle | None,
    ) -> tuple[str, ...]:
        if work.revision == 2**63 - 1:
            return () if cycle is None else self._material_actions(unit, work, cycle)
        access = TaskAccess(self.human)
        result = []
        manage = _possible(
            lambda: access.require(unit, self.household_id, Permission.TASKS_MANAGE, work)
        )
        if work.state not in (
            OccurrenceState.COMPLETED,
            OccurrenceState.CANCELLED,
            OccurrenceState.SKIPPED,
        ):
            if manage:
                result.append("dependencies.update")
                if work.state is not OccurrenceState.DRAFT:
                    result.append("assign")
            if work.state is OccurrenceState.AVAILABLE and _possible(
                lambda: access.claim(unit, work)
            ):
                result.append("claim")

        def transition(target: OccurrenceState) -> None:
            TaskCommandAuthorization(
                access,
                self.household_id,
                "task.transition",
                work.occurrence_id,
                transition_target=target,
            ).require(
                CommandKey(self.household_id, self.human.ha_user_id, "task.transition", "preview"),
                unit,
            )
            work.transition(target, "Preview")

        for target in OccurrenceState:
            if _possible(partial(transition, target)):
                result.append("transition:" + target.value)

        def complete() -> None:
            access.performance_actor(unit, work, (actor.member.member_id,))
            require_completion_state(work.state)
            if not requirements_satisfied(requirements, rules.dependency_gate):
                raise Conflict("task_dependencies_incomplete")

        if _possible(complete):
            result.append("complete")
        if cycle is not None and cycle.revision < 2**63 - 1:
            if cycle.verification is VerificationState.PENDING and _possible(
                lambda: access.approver(unit, work, cycle)
            ):
                result.extend(("approve", "reject"))
            if manage:
                result.append("reopen")
        if cycle is not None:
            result.extend(self._material_actions(unit, work, cycle))
        return tuple(result)
