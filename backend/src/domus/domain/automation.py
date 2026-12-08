"""Bounded declarative rules and a pure explanation of proposed effects."""

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal, Self

from domus.domain.errors import InvalidInput
from domus.domain.identity import validate_revision
from domus.domain.inventory import BaseUnit
from domus.domain.shopping_needs import shopping_units
from domus.domain.storage import JsonDocument, JsonObject, JsonValue, validate_identifier
from domus.domain.task_material_values import MaterialQuantity
from domus.domain.task_values import TaskContent

AUTOMATION_RULE_VERSION = 1
DAILY_AUTOMATION_RULE_VERSION = 2
SEQUENCE_AUTOMATION_RULE_VERSION = 3
APPROVAL_SEQUENCE_RULE_VERSION = 4
SHOPPING_SEQUENCE_RULE_VERSION = 5
SHOPPING_REQUEST_ACTION = "shopping.add-extra"
MAX_RULE_NODES = 64
MAX_CONDITION_DEPTH = 8
MAX_SEQUENCE_STEPS = MAX_RULE_NODES - 1
MAX_SEQUENCE_TASKS = 32
MAX_SEQUENCE_WAIT_SECONDS = 2_592_000
DAILY_TIME_PATTERN = r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$"


def require_daily_time(value: str) -> None:
    if re.fullmatch(DAILY_TIME_PATTERN, value) is None:
        raise InvalidInput("invalid_daily_automation_time")


@dataclass(frozen=True, slots=True)
class DailyTrigger:
    time: str

    def __post_init__(self) -> None:
        require_daily_time(self.time)


type AutomationTrigger = Literal["manual"] | DailyTrigger


@dataclass(frozen=True, slots=True)
class TaskApprovalTrigger:
    definition_id: str

    def __post_init__(self) -> None:
        validate_identifier(self.definition_id)


type SequenceTrigger = AutomationTrigger | TaskApprovalTrigger


def _read_sequence_trigger(version: int, value: JsonValue) -> SequenceTrigger:
    match value:
        case {"kind": "task.approved", "definition_id": str() as definition_id, **extra} if (
            not extra and version != SEQUENCE_AUTOMATION_RULE_VERSION
        ):
            return TaskApprovalTrigger(definition_id)
    if version == APPROVAL_SEQUENCE_RULE_VERSION:
        raise InvalidInput("invalid_automation_rule")
    return _read_trigger(value)


def _read_trigger(value: JsonValue) -> AutomationTrigger:
    match value:
        case {"kind": "manual", **extra} if not extra:
            return "manual"
        case {"kind": "daily", "time": str() as local_time, **extra} if not extra:
            return DailyTrigger(local_time)
        case _:
            raise InvalidInput("invalid_automation_rule")


def _trigger_value(trigger: AutomationTrigger) -> JsonObject:
    if trigger == "manual":
        return {"kind": "manual"}
    return {"kind": "daily", "time": trigger.time}


@dataclass(frozen=True, slots=True)
class StockCondition:
    product_id: str

    def __post_init__(self) -> None:
        validate_identifier(self.product_id)


@dataclass(frozen=True, slots=True)
class ConditionGroup:
    kind: Literal["all", "any"]
    children: tuple[Condition, ...]

    def __post_init__(self) -> None:
        if self.kind not in ("all", "any") or type(self.children) is not tuple or not self.children:
            raise InvalidInput("invalid_automation_condition")


@dataclass(frozen=True, slots=True)
class NegatedCondition:
    child: Condition


type Condition = StockCondition | ConditionGroup | NegatedCondition
type ConditionKind = Literal["stock_below_minimum", "all", "any", "not"]


def _children(condition: Condition) -> tuple[Condition, ...]:
    if isinstance(condition, ConditionGroup):
        return condition.children
    if isinstance(condition, NegatedCondition):
        return (condition.child,)
    if isinstance(condition, StockCondition):
        return ()
    raise InvalidInput("invalid_automation_condition")


def _condition_value(condition: Condition) -> JsonObject:
    if isinstance(condition, StockCondition):
        return {"kind": "stock_below_minimum", "product_id": condition.product_id}
    if isinstance(condition, NegatedCondition):
        return {"kind": "not", "child": _condition_value(condition.child)}
    return {
        "kind": condition.kind,
        "children": [_condition_value(child) for child in condition.children],
    }


def _read_condition(value: JsonValue) -> Condition:
    match value:
        case {"kind": "stock_below_minimum", "product_id": str() as product, **extra} if not extra:
            return StockCondition(product)
        case {"kind": "not", "child": child, **extra} if not extra:
            return NegatedCondition(_read_condition(child))
        case {
            "kind": ("all" | "any") as kind,
            "children": list() as children,
            **extra,
        } if not extra:
            return ConditionGroup(kind, tuple(_read_condition(child) for child in children))
        case _:
            raise InvalidInput("invalid_automation_condition")


def _require_node_budget(condition: Condition | None, initial_nodes: int) -> None:
    pending = [] if condition is None else [(condition, 1)]
    size = initial_nodes
    while pending:
        current, depth = pending.pop()
        if depth > MAX_CONDITION_DEPTH:
            raise InvalidInput("automation_condition_depth")
        size += 1
        children = _children(current)
        if size + len(pending) + len(children) > MAX_RULE_NODES:
            raise InvalidInput("automation_rule_node_limit")
        pending.extend((child, depth + 1) for child in reversed(children))


def _stock_products(condition: Condition | None) -> tuple[str, ...]:
    pending = [] if condition is None else [condition]
    products: dict[str, None] = {}
    while pending:
        current = pending.pop()
        if isinstance(current, StockCondition):
            products[current.product_id] = None
        pending.extend(reversed(_children(current)))
    return tuple(products)


@dataclass(frozen=True, slots=True)
class AutomationRule:
    version: int
    trigger: AutomationTrigger
    condition: Condition | None
    task: TaskContent

    def __post_init__(self) -> None:
        match self.trigger:
            case "manual":
                expected = AUTOMATION_RULE_VERSION
            case DailyTrigger():
                expected = DAILY_AUTOMATION_RULE_VERSION
            case _:
                raise InvalidInput("invalid_automation_rule")
        if (
            type(self.version) is not int
            or self.version != expected
            or not isinstance(self.task, TaskContent)
        ):
            raise InvalidInput("invalid_automation_rule")
        _require_node_budget(self.condition, 2)

    def document(self) -> JsonDocument:
        """Persist the closed definition of the proposed task."""
        if self.task != TaskContent(self.task.title):
            raise InvalidInput("invalid_automation_rule")
        return JsonDocument.from_value(
            {
                "version": self.version,
                "trigger": _trigger_value(self.trigger),
                "action": {"kind": "task.create", "title": self.task.title},
                "condition": None if self.condition is None else _condition_value(self.condition),
            }
        )

    def stock_products(self) -> tuple[str, ...]:
        return _stock_products(self.condition)

    @classmethod
    def from_document(cls, document: JsonDocument) -> Self:
        match document.decode():
            case {
                "version": int() as version,
                "trigger": trigger,
                "action": {"kind": "task.create", "title": str() as title, **action_extra},
                "condition": condition,
                **extra,
            } if not (extra or action_extra):
                return cls(
                    version,
                    _read_trigger(trigger),
                    None if condition is None else _read_condition(condition),
                    TaskContent(title),
                )
            case _:
                raise InvalidInput("invalid_automation_rule")


@dataclass(frozen=True, slots=True)
class TaskStep:
    title: str

    def __post_init__(self) -> None:
        TaskContent(self.title)

    @property
    def task(self) -> TaskContent:
        return TaskContent(self.title)


@dataclass(frozen=True, slots=True)
class WaitStep:
    seconds: int

    def __post_init__(self) -> None:
        if type(self.seconds) is not int or not 0 <= self.seconds <= MAX_SEQUENCE_WAIT_SECONDS:
            raise InvalidInput("invalid_automation_wait")


@dataclass(frozen=True, slots=True)
class ShoppingStep:
    product_id: str
    list_id: str
    base_unit: BaseUnit
    quantity: MaterialQuantity

    def __post_init__(self) -> None:
        validate_identifier(self.product_id)
        validate_identifier(self.list_id)
        if not isinstance(self.base_unit, BaseUnit):
            raise InvalidInput("invalid_inventory_unit")
        shopping_units(self.quantity, self.base_unit)

    def document(self) -> JsonDocument:
        return JsonDocument.from_value(self.value)

    @property
    def value(self) -> JsonObject:
        return {
            "kind": SHOPPING_REQUEST_ACTION,
            "product_id": self.product_id,
            "list_id": self.list_id,
            "base_unit": self.base_unit.value,
            "quantity": self.quantity.value,
        }


type SequenceStep = TaskStep | WaitStep | ShoppingStep


def _step_value(step: SequenceStep) -> JsonObject:
    if isinstance(step, TaskStep):
        return {"kind": "task.create", "title": step.title}
    if isinstance(step, ShoppingStep):
        return step.value
    return {"kind": "wait", "seconds": step.seconds}


def _read_step(value: JsonValue) -> SequenceStep:
    match value:
        case {"kind": "task.create", "title": str() as title, **extra} if not extra:
            return TaskStep(title)
        case {"kind": "wait", "seconds": int() as seconds, **extra} if not extra:
            return WaitStep(seconds)
        case {
            "kind": "shopping.add-extra",
            "product_id": str() as product,
            "list_id": str() as target,
            "base_unit": ("piece" | "gram" | "millilitre") as unit,
            "quantity": str() as quantity,
            **extra,
        } if not extra:
            return ShoppingStep(product, target, BaseUnit(unit), MaterialQuantity(quantity))
        case _:
            raise InvalidInput("invalid_automation_step")


@dataclass(frozen=True, slots=True)
class AutomationSequence:
    """The typed plan shared by all sequence entrypoints."""

    trigger: SequenceTrigger
    condition: Condition | None
    steps: tuple[SequenceStep, ...]

    def __post_init__(self) -> None:
        if self.trigger != "manual" and not isinstance(
            self.trigger, (DailyTrigger, TaskApprovalTrigger)
        ):
            raise InvalidInput("invalid_automation_rule")
        if type(self.steps) is not tuple or not 1 <= len(self.steps) <= MAX_SEQUENCE_STEPS:
            raise InvalidInput("invalid_automation_steps")
        if not all(isinstance(step, (TaskStep, WaitStep, ShoppingStep)) for step in self.steps):
            raise InvalidInput("invalid_automation_step")
        if sum(isinstance(step, TaskStep) for step in self.steps) > MAX_SEQUENCE_TASKS:
            raise InvalidInput("automation_task_limit")
        _require_node_budget(self.condition, 1 + len(self.steps))

    @property
    def creates_tasks(self) -> bool:
        return any(isinstance(step, TaskStep) for step in self.steps)

    @property
    def requests_shopping(self) -> bool:
        return any(isinstance(step, ShoppingStep) for step in self.steps)

    def document(self) -> JsonDocument:
        trigger = self.trigger
        if isinstance(trigger, TaskApprovalTrigger):
            version = APPROVAL_SEQUENCE_RULE_VERSION
            trigger_value: JsonObject = {
                "kind": "task.approved",
                "definition_id": trigger.definition_id,
            }
        else:
            version = SEQUENCE_AUTOMATION_RULE_VERSION
            trigger_value = _trigger_value(trigger)
        if self.requests_shopping:
            version = SHOPPING_SEQUENCE_RULE_VERSION
        return JsonDocument.from_value(
            {
                "version": version,
                "trigger": trigger_value,
                "condition": None if self.condition is None else _condition_value(self.condition),
                "steps": [_step_value(step) for step in self.steps],
            }
        )

    def stock_products(self) -> tuple[str, ...]:
        return _stock_products(self.condition)

    @classmethod
    def from_document(cls, document: JsonDocument) -> Self:
        match document.decode():
            case {
                "version": int() as version,
                "trigger": trigger,
                "condition": condition,
                "steps": list() as steps,
                **extra,
            } if (
                version
                in (
                    SEQUENCE_AUTOMATION_RULE_VERSION,
                    APPROVAL_SEQUENCE_RULE_VERSION,
                    SHOPPING_SEQUENCE_RULE_VERSION,
                )
                and not extra
            ):
                # Check the step bound before interpreting individual fields.
                if not 1 <= len(steps) <= MAX_SEQUENCE_STEPS:
                    raise InvalidInput("invalid_automation_steps")
                plan = cls(
                    _read_sequence_trigger(version, trigger),
                    None if condition is None else _read_condition(condition),
                    tuple(_read_step(step) for step in steps),
                )
                if plan.requests_shopping != (version == SHOPPING_SEQUENCE_RULE_VERSION):
                    raise InvalidInput("invalid_automation_rule")
                return plan
            case _:
                raise InvalidInput("invalid_automation_rule")


@dataclass(frozen=True, slots=True)
class AutomationDraft[Definition: AutomationRule | AutomationSequence = AutomationRule]:
    rule_id: str
    revision: int
    rule: Definition

    def __post_init__(self) -> None:
        validate_identifier(self.rule_id)
        validate_revision(self.revision)


@dataclass(frozen=True, slots=True)
class AutomationControl:
    """Identify the exact configured definition independently of the latest draft."""

    rule_id: str
    rule_revision: int
    control_revision: int
    enabled: bool

    def __post_init__(self) -> None:
        validate_identifier(self.rule_id)
        validate_revision(self.rule_revision)
        validate_revision(self.control_revision)
        if type(self.enabled) is not bool:
            raise InvalidInput("invalid_automation_control")


@dataclass(frozen=True, slots=True)
class ConditionDecision:
    path: tuple[int, ...]
    kind: ConditionKind
    matched: bool
    product_id: str | None = None


@dataclass(frozen=True, slots=True)
class AutomationSimulation:
    version: int
    trigger: Literal["manual"]
    task_title: str
    would_create: bool
    conditions: tuple[ConditionDecision, ...]


@dataclass(frozen=True, slots=True)
class AutomationConditionResult:
    matched: bool
    conditions: tuple[ConditionDecision, ...]


def evaluate_conditions(
    condition: Condition | None, below_minimum: Callable[[str], bool]
) -> AutomationConditionResult:
    decisions: list[ConditionDecision] = []

    def evaluate(condition: Condition, path: tuple[int, ...]) -> bool:
        if isinstance(condition, StockCondition):
            matched = below_minimum(condition.product_id)
            decisions.append(
                ConditionDecision(path, "stock_below_minimum", matched, condition.product_id)
            )
        elif isinstance(condition, NegatedCondition):
            matched = not evaluate(condition.child, (*path, 0))
            decisions.append(ConditionDecision(path, "not", matched))
        else:
            matches = tuple(
                evaluate(child, (*path, index)) for index, child in enumerate(condition.children)
            )
            matched = all(matches) if condition.kind == "all" else any(matches)
            decisions.append(ConditionDecision(path, condition.kind, matched))
        return matched

    matched = condition is None or evaluate(condition, ())
    return AutomationConditionResult(matched, tuple(decisions))


def simulate(rule: AutomationRule, below_minimum: Callable[[str], bool]) -> AutomationSimulation:
    if rule.trigger != "manual":
        raise InvalidInput("automation_requires_manual_trigger")
    result = evaluate_conditions(rule.condition, below_minimum)
    return AutomationSimulation(
        rule.version, rule.trigger, rule.task.title, result.matched, result.conditions
    )
