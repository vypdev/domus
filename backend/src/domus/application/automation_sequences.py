"""Household commands for versioned sequences and their original admissions."""

from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import timedelta

from domus.application.authorization import HouseholdAccess
from domus.application.automation_preview import (
    evaluate_sequence,
    evaluate_sequence_choice,
    owned_product,
    require_configuration,
)
from domus.application.automation_scheduled_documents import planned_document
from domus.application.automation_scheduled_planning import DailyAutomationPlanner
from domus.application.automation_sequence_documents import sequence_run_document
from domus.application.automation_sequence_execution import (
    require_active_sequence,
    require_sequence_capacity,
)
from domus.application.automation_sequence_terminal import (
    SequenceTerminals,
    terminal_run_at_current_revision,
)
from domus.application.commands import AtomicCommands, Change
from domus.application.fixed_materialization import MaintenanceScope
from domus.application.identity_ports import CurrentHuman
from domus.application.ports import Clock, Identifiers, Transactions, UnitOfWork
from domus.application.shopping_requests import ShoppingRequest
from domus.application.task_authorization import TaskAccess
from domus.application.task_ports import TaskCursors
from domus.domain.automation import (
    AutomationConditionResult,
    AutomationControl,
    AutomationDraft,
    AutomationSequence,
    ChoiceStep,
    ConditionDecision,
    DailyTrigger,
    ShoppingStep,
    TaskApprovalTrigger,
)
from domus.domain.automation_sequence_progress import (
    AutomationSequenceRun,
    SequenceActivation,
    SequenceBinding,
    SequenceProgress,
    SequenceStatus,
)
from domus.domain.errors import Conflict, Forbidden, IntegrationUnavailable, InvalidInput, NotFound
from domus.domain.identity import (
    HumanIdentity,
    Member,
    Permission,
    effective_role,
    validate_revision,
)
from domus.domain.recurrence_time import ResolvedTime, TimePolicy
from domus.domain.storage import CommandKey, JsonDocument, JsonObject, Receipt, validate_identifier
from domus.domain.tasks import TaskDefinition

SAVE_SEQUENCE = "automation.sequence.save"
ENABLE_SEQUENCE = "automation.sequence.enable"
DISABLE_SEQUENCE = "automation.sequence.disable"
ADOPT_SEQUENCE_POLICY = "automation.sequence.adopt"
ADMIT_SEQUENCE = "automation.sequence.admit"
STOP_SEQUENCE = "automation.sequence.stop"
RETRY_SEQUENCE = "automation.sequence.retry"
ACTIONS = (
    SAVE_SEQUENCE,
    ENABLE_SEQUENCE,
    DISABLE_SEQUENCE,
    ADOPT_SEQUENCE_POLICY,
    ADMIT_SEQUENCE,
    STOP_SEQUENCE,
    RETRY_SEQUENCE,
)


@dataclass(frozen=True, slots=True)
class SequenceControlRequest:
    rule_id: str
    revision: int
    expected_control_revision: int
    reviewed_time: ResolvedTime | None = None

    def __post_init__(self) -> None:
        validate_identifier(self.rule_id)
        validate_revision(self.revision)
        if type(self.expected_control_revision) is not int:
            raise InvalidInput("invalid_automation_control")
        if self.expected_control_revision != 0:
            validate_revision(self.expected_control_revision)
        if self.reviewed_time is not None and not isinstance(self.reviewed_time, ResolvedTime):
            raise InvalidInput("invalid_automation_sequence_time")

    def document(self) -> JsonDocument:
        return JsonDocument.from_value(
            {
                "rule_id": self.rule_id,
                "revision": self.revision,
                "expected_control_revision": self.expected_control_revision,
                "reviewed_time": None
                if self.reviewed_time is None
                else planned_document(self.reviewed_time).decode(),
            }
        )


@dataclass(frozen=True, slots=True)
class SequenceView:
    draft: AutomationDraft[AutomationSequence]
    control: AutomationControl | None
    active: SequenceActivation | None
    proposed: ResolvedTime | None
    adoption: ResolvedTime | None
    may_grant_tasks: bool
    approval_title: str | None = None
    may_grant_shopping: bool = False

    @property
    def may_admit_manual(self) -> bool:
        active = self.active
        return (
            active is not None
            and active.plan.trigger == "manual"
            and (self.may_grant_tasks or not active.plan.creates_tasks)
            and (self.may_grant_shopping or not active.plan.requests_shopping)
        )


@dataclass(frozen=True, slots=True)
class SequenceDraftPage:
    drafts: tuple[AutomationDraft[AutomationSequence], ...]
    next_cursor: str | None


@dataclass(frozen=True, slots=True)
class SequenceRunPage:
    runs: tuple[AutomationSequenceRun, ...]
    next_cursor: str | None


@dataclass(frozen=True, slots=True)
class SequencePreviewResult:
    matched: bool
    conditions: tuple[ConditionDecision, ...]
    choice: AutomationConditionResult | None = None


@dataclass(frozen=True, slots=True)
class SequenceRunView:
    run: AutomationSequenceRun
    available_tasks: tuple[str, ...]
    source_task_id: str | None = None
    available_shopping: tuple[str, ...] = ()

    @property
    def results(self) -> tuple[JsonObject, ...]:
        facts: list[JsonObject] = []
        for result in self.run.results:
            value: JsonObject = {
                "index": result.index,
                "completed_at": result.completed_at,
                "task_operation_id": result.task_operation_id,
                "task_occurrence_id": result.task_occurrence_id
                if result.task_occurrence_id in self.available_tasks
                else None,
                "deadline_ms": result.deadline_ms,
            }
            effect = result.shopping
            if effect is not None:
                step = self.run.progress.plan.step_at(result.index)
                assert isinstance(step, ShoppingStep)
                available = effect.extra_id in self.available_shopping
                value["shopping"] = {
                    "operation_id": effect.operation_id,
                    "extra_id": effect.extra_id if available else None,
                    "list_id": effect.list_id if available else None,
                    "product_id": step.product_id if available else None,
                }
            facts.append(value)
        return tuple(facts)


@dataclass(frozen=True, slots=True)
class SequenceHumanAuthority:
    scope: MaintenanceScope
    human: HumanIdentity
    command: CommandKey

    def owner(self, unit: UnitOfWork) -> Member:
        home = self.scope.require(unit).household_id
        return require_configuration(unit, home, self.human)

    def require(self, command: CommandKey, unit: UnitOfWork) -> None:
        if command != self.command or command.action not in ACTIONS:
            raise Forbidden("permission_denied")
        owner = self.owner(unit)
        original = unit.receipts.get(command)
        if original is not None:
            result = original.result.decode()
            if result.get("member_id") != owner.member_id:
                raise Forbidden("permission_denied")
            if result.get("requires_task_permission") is True:
                TaskAccess(self.human).require(unit, command.household_id, Permission.TASKS_CREATE)
            if result.get("requires_shopping_permission") is True:
                HouseholdAccess(self.human).require(
                    unit, command.household_id, Permission.SHOPPING_REQUEST
                )

    def require_effect_permissions(self, unit: UnitOfWork, plan: AutomationSequence) -> None:
        home = self.command.household_id
        if plan.creates_tasks:
            TaskAccess(self.human).require(unit, home, Permission.TASKS_CREATE)
        if plan.requests_shopping:
            HouseholdAccess(self.human).require(unit, home, Permission.SHOPPING_REQUEST)


def _fact(
    authority: SequenceHumanAuthority,
    unit: UnitOfWork,
    value: JsonObject,
    *,
    effects: AutomationSequence | None = None,
) -> Change:
    fact = JsonDocument.from_value(value)
    original = JsonDocument.from_value(
        {
            **value,
            "member_id": authority.owner(unit).member_id,
            "requires_task_permission": effects is not None and effects.creates_tasks,
            **(
                {"requires_shopping_permission": True}
                if effects is not None and effects.requests_shopping
                else {}
            ),
        }
    )
    return Change(original, fact, fact, requires_delivery=False)


def _require_shopping_targets(unit: UnitOfWork, home: str, plan: AutomationSequence) -> None:
    for step in plan.effect_steps:
        if isinstance(step, ShoppingStep):
            ShoppingRequest.from_step(step).resolve(unit, home)


def _draft(
    unit: UnitOfWork, home: str, rule_id: str, revision: int | None = None
) -> AutomationDraft[AutomationSequence]:
    validate_identifier(rule_id)
    if revision is None:
        draft = unit.automation_drafts.sequence_latest(home, rule_id)
    else:
        validate_revision(revision)
        draft = unit.automation_drafts.sequence_revision(home, rule_id, revision)
    if draft is None:
        raise NotFound("automation_sequence_draft_missing")
    return draft


def _require_approval_source(
    unit: UnitOfWork, home: str, human: HumanIdentity, plan: AutomationSequence
) -> TaskDefinition | None:
    if isinstance(plan.trigger, TaskApprovalTrigger):
        TaskAccess(human).require(unit, home, Permission.TASKS_READ)
        definition = unit.tasks.definition(home, plan.trigger.definition_id)
        if definition is None:
            raise NotFound("task_definition_missing")
        return definition
    return None


def _check_control(
    unit: UnitOfWork, home: str, request: SequenceControlRequest
) -> AutomationControl | None:
    previous = unit.automation_controls.get(home, request.rule_id)
    current = 0 if previous is None else previous.control_revision
    if current != request.expected_control_revision:
        raise Conflict("revision_conflict")
    return previous


@dataclass(frozen=True, slots=True)
class AutomationSequences:
    transactions: Transactions
    scope: MaintenanceScope
    actor: CurrentHuman
    read_actor: Callable[[], HumanIdentity]
    clock: Clock
    identifiers: Identifiers
    planner: DailyAutomationPlanner
    cursors: TaskCursors

    def _authority(self, human: HumanIdentity, action: str, key: str) -> SequenceHumanAuthority:
        return SequenceHumanAuthority(
            self.scope, human, CommandKey(self.scope.household_id, human.ha_user_id, action, key)
        )

    def _terminals(self) -> SequenceTerminals:
        return SequenceTerminals(self.transactions, self.scope, self.clock, self.identifiers)

    def _execute(
        self,
        authority: SequenceHumanAuthority,
        payload: JsonDocument,
        apply: Callable[[UnitOfWork], Change],
    ) -> Receipt:
        return AtomicCommands(self.transactions, authority, self.clock, self.identifiers).execute(
            authority.command, payload, apply
        )

    def _next(
        self,
        unit: UnitOfWork,
        trigger: DailyTrigger,
        now: int,
        previous: SequenceActivation | None = None,
    ) -> ResolvedTime:
        home = self.scope.require(unit)
        policy = TimePolicy(
            home.time_zone, self.planner.times.data_identity, home.repeated_time, home.revision
        )
        return self.planner.next(
            trigger.time,
            policy,
            now,
            after_date=None if previous is None else previous.last_nominal,
        )

    def _reviewed_next(
        self, unit: UnitOfWork, trigger: DailyTrigger, previous: SequenceActivation | None
    ) -> ResolvedTime | None:
        try:
            return self._next(unit, trigger, self.clock.now(), previous)
        except IntegrationUnavailable, InvalidInput:
            # Keep the enabled control available when the next time cannot be resolved.
            return None

    def preview(self, plan: AutomationSequence) -> SequencePreviewResult:
        human = self.read_actor()
        with self.transactions.read() as unit:
            home = self.scope.require(unit).household_id
            require_configuration(unit, home, human)
            _require_approval_source(unit, home, human, plan)
            _require_shopping_targets(unit, home, plan)
            initial = evaluate_sequence(unit, home, plan)
            choice = next((step for step in plan.steps if isinstance(step, ChoiceStep)), None)
            sampled = (
                None if choice is None else evaluate_sequence_choice(unit, home, choice.condition)
            )
            return SequencePreviewResult(initial.matched, initial.conditions, sampled)

    def _cursor_binding(
        self, unit: UnitOfWork, human: HumanIdentity, home: str, rule_id: str | None, limit: int
    ) -> JsonDocument:
        owner = require_configuration(unit, home, human)
        policy = unit.policies.get(home)
        assert policy is not None
        role = effective_role(human, owner, policy)
        assert role is not None
        return JsonDocument.from_value(
            {
                "query": "automation-sequence-list-v1",
                "installation": self.scope.installation.instance_id,
                "channel": self.scope.installation.channel,
                "household": home,
                "member": owner.member_id,
                "member_revision": owner.revision,
                "policy_revision": policy.revision,
                "role": role.value,
                "rule_id": rule_id,
                "limit": limit,
            }
        )

    def drafts(self, limit: int, cursor: str | None) -> SequenceDraftPage:
        if type(limit) is not int or not 1 <= limit <= 100:
            raise InvalidInput("invalid_page_size")
        human = self.read_actor()
        with self.transactions.read() as unit:
            home = self.scope.require(unit).household_id
            binding = self._cursor_binding(unit, human, home, None, limit)
            after = "" if cursor is None else self.cursors.decode(binding, cursor)
            rows = unit.automation_drafts.sequence_page(home, after, limit + 1)
            following = (
                self.cursors.encode(binding, rows[limit - 1].rule_id) if len(rows) > limit else None
            )
            return SequenceDraftPage(rows[:limit], following)

    def history(self, rule_id: str, limit: int, cursor: str | None) -> SequenceRunPage:
        if type(limit) is not int or not 1 <= limit <= 100:
            raise InvalidInput("invalid_page_size")
        human = self.read_actor()
        with self.transactions.read() as unit:
            home = self.scope.require(unit).household_id
            binding = self._cursor_binding(unit, human, home, rule_id, limit)
            _draft(unit, home, rule_id)
            before = 2**63 - 1 if cursor is None else int(self.cursors.decode(binding, cursor))
            rows = unit.automation_sequences.history(home, rule_id, before, limit + 1)
            following = (
                self.cursors.encode(binding, str(rows[limit - 1][0])) if len(rows) > limit else None
            )
            return SequenceRunPage(
                tuple(terminal_run_at_current_revision(unit, run) for _, run in rows[:limit]),
                following,
            )

    def view(self, rule_id: str) -> SequenceView:
        human = self.read_actor()
        with self.transactions.read() as unit:
            home = self.scope.require(unit).household_id
            require_configuration(unit, home, human)
            draft = _draft(unit, home, rule_id)
            active = unit.automation_sequences.activation(home, rule_id)
            trigger = draft.rule.trigger
            same = (
                active
                if active is not None and active.binding.rule_revision == draft.revision
                else None
            )
            proposed = (
                self._reviewed_next(unit, trigger, same)
                if isinstance(trigger, DailyTrigger)
                else None
            )
            adoption = (
                self._reviewed_next(unit, active.plan.trigger, active)
                if active is not None and isinstance(active.plan.trigger, DailyTrigger)
                else None
            )
            try:
                TaskAccess(human).require(unit, home, Permission.TASKS_CREATE)
            except Forbidden:
                permission = False
            else:
                permission = True
            try:
                HouseholdAccess(human).require(unit, home, Permission.SHOPPING_REQUEST)
            except Forbidden:
                shopping_permission = False
            else:
                shopping_permission = True
            try:
                approval = _require_approval_source(unit, home, human, draft.rule)
            except Forbidden, NotFound:
                approval = None
            return SequenceView(
                draft,
                unit.automation_controls.get(home, rule_id),
                active,
                proposed,
                adoption,
                permission,
                None if approval is None else approval.content.title,
                shopping_permission,
            )

    def save(
        self, key: str, rule_id: str | None, expected_revision: int, plan: AutomationSequence
    ) -> Receipt:
        authority = self._authority(self.actor.current(), SAVE_SEQUENCE, key)
        home = authority.command.household_id
        if rule_id is None:
            if type(expected_revision) is not int or expected_revision != 0:
                raise InvalidInput("invalid_revision")
        else:
            validate_identifier(rule_id)
            validate_revision(expected_revision)
        payload = JsonDocument.from_value(
            {
                **plan.document().decode(),
                "rule_id": rule_id,
                "expected_revision": expected_revision,
            }
        )

        def apply(unit: UnitOfWork) -> Change:
            _require_approval_source(unit, home, authority.human, plan)
            if rule_id is not None and _draft(unit, home, rule_id).revision != expected_revision:
                raise Conflict("revision_conflict")
            for product in plan.stock_products():
                owned_product(unit, home, product)
            _require_shopping_targets(unit, home, plan)
            identity = self.identifiers.new() if rule_id is None else rule_id
            draft = AutomationDraft(identity, expected_revision + 1, plan)
            unit.automation_drafts.append(home, draft)
            return _fact(authority, unit, {"rule_id": identity, "revision": str(draft.revision)})

        return self._execute(authority, payload, apply)

    def configure(self, key: str, action: str, request: SequenceControlRequest) -> Receipt:
        if action not in (ENABLE_SEQUENCE, DISABLE_SEQUENCE, ADOPT_SEQUENCE_POLICY):
            raise InvalidInput("invalid_automation_action")
        authority = self._authority(self.actor.current(), action, key)
        home = authority.command.household_id

        def apply(unit: UnitOfWork) -> Change:
            previous = _check_control(unit, home, request)
            draft = _draft(unit, home, request.rule_id, request.revision)
            grant = None
            if action == ENABLE_SEQUENCE:
                if draft != _draft(unit, home, request.rule_id):
                    raise Conflict("revision_conflict")
                if (
                    previous is not None
                    and previous.enabled
                    and previous.rule_revision == draft.revision
                ):
                    raise Conflict("automation_sequence_already_enabled")
                authority.require_effect_permissions(unit, draft.rule)
                grant = draft.rule
                _require_approval_source(unit, home, authority.human, draft.rule)
                for product in draft.rule.stock_products():
                    owned_product(unit, home, product)
                _require_shopping_targets(unit, home, draft.rule)
                self._enable(unit, request, draft)
            else:
                if previous is None or not previous.enabled:
                    raise Conflict("automation_disabled")
                active = require_active_sequence(unit, self.scope, request.rule_id)
                if active.binding.rule_revision != request.revision:
                    raise Conflict("revision_conflict")
                if action == DISABLE_SEQUENCE:
                    if request.reviewed_time is not None:
                        raise InvalidInput("invalid_automation_sequence_time")
                    self._terminals().cancel_pending(unit, request.rule_id)
                    unit.automation_sequences.retire(home, request.rule_id)
                    unit.automation_controls.save(
                        home,
                        replace(
                            previous, enabled=False, control_revision=previous.control_revision + 1
                        ),
                        previous.control_revision,
                    )
                else:
                    self._adopt(unit, request, active)
            control = unit.automation_controls.get(home, request.rule_id)
            assert control is not None
            return _fact(
                authority,
                unit,
                {
                    "rule_id": control.rule_id,
                    "rule_revision": str(control.rule_revision),
                    "control_revision": str(control.control_revision),
                    "enabled": control.enabled,
                },
                effects=grant,
            )

        return self._execute(authority, request.document(), apply)

    def _enable(
        self,
        unit: UnitOfWork,
        request: SequenceControlRequest,
        draft: AutomationDraft[AutomationSequence],
    ) -> None:
        now = self.clock.now()
        trigger = draft.rule.trigger
        home = self.scope.household_id
        next_time = self._next(unit, trigger, now) if isinstance(trigger, DailyTrigger) else None
        if next_time != request.reviewed_time:
            raise Conflict("automation_timing_review_changed")
        revision = request.expected_control_revision + 1
        binding = SequenceBinding(
            self.scope.installation,
            home,
            request.rule_id,
            draft.revision,
            revision,
            self.identifiers.new(),
        )
        self._terminals().cancel_pending(unit, request.rule_id)
        unit.automation_controls.save(
            home,
            AutomationControl(request.rule_id, draft.revision, revision, True),
            request.expected_control_revision,
        )
        unit.automation_sequences.save_activation(
            SequenceActivation(
                binding,
                draft.rule,
                next_time,
                None if next_time is None else now,
                approval_cursor=unit.outbox.high_water()
                if isinstance(trigger, TaskApprovalTrigger)
                else None,
            )
        )

    def _adopt(
        self, unit: UnitOfWork, request: SequenceControlRequest, active: SequenceActivation
    ) -> None:
        trigger = active.plan.trigger
        approved = active.next_time
        if not isinstance(trigger, DailyTrigger) or approved is None:
            raise Conflict("automation_sequence_requires_daily")
        now = self.clock.now()
        proposed = self._next(unit, trigger, now, active)
        if proposed != request.reviewed_time:
            raise Conflict("automation_timing_review_changed")
        prior = approved.policy
        policy = proposed.policy
        if (policy.zone, policy.repeated_time, policy.data_identity) == (
            prior.zone,
            prior.repeated_time,
            prior.data_identity,
        ):
            raise Conflict("automation_timing_unchanged")
        unit.automation_sequences.save_activation(
            replace(
                active,
                next_time=proposed,
                startup_cutoff_ms=now,
                last_nominal=proposed.nominal.local.date() - timedelta(days=1),
            )
        )

    def admit(self, key: str, request: SequenceControlRequest) -> Receipt:
        authority = self._authority(self.actor.current(), ADMIT_SEQUENCE, key)
        home = authority.command.household_id
        if request.reviewed_time is not None:
            raise InvalidInput("invalid_automation_sequence_time")

        def apply(unit: UnitOfWork) -> Change:
            _check_control(unit, home, request)
            active = require_active_sequence(unit, self.scope, request.rule_id)
            if active.binding.rule_revision != request.revision or active.plan.trigger != "manual":
                raise Conflict("automation_sequence_not_runnable")
            authority.require_effect_permissions(unit, active.plan)
            require_sequence_capacity(unit, home, request.rule_id)
            run = AutomationSequenceRun(
                active.binding,
                self.identifiers.new(),
                self.clock.now(),
                SequenceProgress(active.plan),
                admitted_by=authority.owner(unit).member_id,
                admission_actor=authority.command.actor_id,
                admission_key=authority.command.key,
            )
            unit.automation_sequences.admit(run)
            return _fact(
                authority,
                unit,
                {"run_id": run.run_id, "admitted": sequence_run_document(run).encoded},
                effects=active.plan,
            )

        return self._execute(authority, request.document(), apply)

    def change_run(self, key: str, action: str, run_id: str, revision: int) -> Receipt:
        if action not in (STOP_SEQUENCE, RETRY_SEQUENCE):
            raise InvalidInput("invalid_automation_action")
        validate_identifier(run_id)
        validate_revision(revision)
        authority = self._authority(self.actor.current(), action, key)
        home = authority.command.household_id
        payload = JsonDocument.from_value({"run_id": run_id, "revision": revision})

        def apply(unit: UnitOfWork) -> Change:
            run = self._run(unit, run_id)
            if action == RETRY_SEQUENCE and run.revision != revision:
                raise Conflict("revision_conflict")
            effects = None
            if action == STOP_SEQUENCE:
                updated = self._terminals().cancel(unit, run)
            else:
                active = require_active_sequence(unit, self.scope, run.binding.rule_id)
                if active.binding != run.binding:
                    raise Conflict("automation_sequence_retry_unavailable")
                if any(
                    item.progress.status is not SequenceStatus.QUEUED
                    for item in unit.automation_sequences.pending(home, run.binding.rule_id)
                ):
                    raise Conflict("automation_sequence_retry_unavailable")
                authority.require_effect_permissions(unit, active.plan)
                effects = active.plan
                require_sequence_capacity(unit, home, run.binding.rule_id)
                progress = run.progress.retry_failed()
                updated = run.advance(progress)
                unit.automation_sequences.save(run, updated)
            return _fact(
                authority,
                unit,
                {
                    "run_id": run_id,
                    "revision": str(updated.revision),
                    "status": updated.progress.status.value,
                },
                effects=effects,
            )

        return self._execute(authority, payload, apply)

    def _run(self, unit: UnitOfWork, run_id: str) -> AutomationSequenceRun:
        validate_identifier(run_id)
        result = unit.automation_sequences.run(self.scope.household_id, run_id)
        if result is None:
            raise NotFound("automation_sequence_run_missing")
        return result

    def run(self, run_id: str) -> AutomationSequenceRun:
        return self.run_view(run_id).run

    def run_view(self, run_id: str) -> SequenceRunView:
        human = self.read_actor()
        with self.transactions.read() as unit:
            home = self.scope.require(unit).household_id
            require_configuration(unit, home, human)
            run = terminal_run_at_current_revision(unit, self._run(unit, run_id))
            links: list[str] = []
            access = TaskAccess(human)
            for result in run.results:
                task_id = result.task_occurrence_id
                if task_id is None:
                    continue
                task = unit.tasks.occurrence(home, task_id)
                if task is None:
                    continue
                try:
                    access.require(unit, home, Permission.TASKS_READ, occurrence=task)
                except Forbidden:
                    continue
                links.append(task_id)
            source = None
            if run.approval is not None:
                task = unit.tasks.occurrence(home, run.approval.occurrence_id)
                if task is not None:
                    try:
                        access.require(unit, home, Permission.TASKS_READ, occurrence=task)
                    except Forbidden:
                        pass
                    else:
                        source = task.occurrence_id
            # Configuration access above includes the household read required by Shopping.
            shopping_links = tuple(
                result.shopping.extra_id
                for result in run.results
                if result.shopping is not None
                and (extra := unit.shopping.extra(home, result.shopping.extra_id)) is not None
                and extra.cleared_at is None
            )
            return SequenceRunView(run, tuple(links), source, shopping_links)

    def original(self, action: str, key: str) -> Receipt:
        authority = self._authority(self.read_actor(), action, key)
        with self.transactions.read() as unit:
            authority.require(authority.command, unit)
            result = unit.receipts.get(authority.command)
            if result is None:
                raise NotFound("operation_missing")
            return result
