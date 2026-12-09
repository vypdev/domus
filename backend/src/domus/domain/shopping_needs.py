"""Allocate exact Pantry supply to the household's automatic shopping needs."""

from dataclasses import dataclass, replace
from enum import StrEnum

from domus.domain.errors import InvalidInput
from domus.domain.identity import validate_revision
from domus.domain.inventory import BaseUnit, stock_units
from domus.domain.shopping_annotations import ShoppingAnnotation
from domus.domain.storage import JsonDocument, validate_identifier
from domus.domain.task_material_values import MaterialQuantity


def shopping_units(quantity: MaterialQuantity, unit: BaseUnit) -> int:
    if quantity.is_zero:
        raise InvalidInput("invalid_material_quantity")
    if quantity.precision > unit.precision:
        raise InvalidInput("invalid_material_precision")
    return stock_units(quantity)


@dataclass(frozen=True, slots=True)
class ShoppingAutomationSource:
    rule_id: str
    rule_revision: int
    run_id: str
    step_index: int

    def __post_init__(self) -> None:
        validate_identifier(self.rule_id)
        validate_revision(self.rule_revision)
        validate_identifier(self.run_id)
        if type(self.step_index) is not int or self.step_index < 0:
            raise InvalidInput("invalid_shopping_automation_source")


@dataclass(frozen=True, slots=True)
class ShoppingExtra:
    extra_id: str
    product_id: str | None
    name: str
    base_unit: BaseUnit
    quantity: int
    member_id: str | None
    created_at: int
    cleared_by: str | None = None
    cleared_at: int | None = None
    annotation: ShoppingAnnotation = ShoppingAnnotation()
    automation: ShoppingAutomationSource | None = None

    def __post_init__(self) -> None:
        if (self.member_id is None) == (self.automation is None) or (
            self.automation is not None and self.product_id is None
        ):
            raise InvalidInput("invalid_shopping_extra_origin")


class NeedKind(StrEnum):
    PANTRY = "pantry"
    TASK = "task"
    EXTRA = "extra"


@dataclass(frozen=True, slots=True)
class ShoppingNeed:
    kind: NeedKind
    origin_id: str
    name: str
    quantity: int
    line_id: str | None = None
    reserved: int = 0
    stock: int = 0
    incoming: int = 0

    @property
    def source_id(self) -> str:
        return JsonDocument.from_value(
            {"kind": self.kind.value, "origin": self.origin_id, "line": self.line_id}
        ).fingerprint

    @property
    def to_buy(self) -> int:
        return self.quantity - self.reserved - self.stock - self.incoming


def allocate_needs(
    automatic: tuple[ShoppingNeed, ...], available: int, incoming: int
) -> tuple[ShoppingNeed, ...]:
    """Pantry takes incoming first. Task lines take free stock in source order."""
    allocated = []
    for need in automatic:
        stock = min(available, need.to_buy) if need.kind is NeedKind.TASK else 0
        supplied = min(incoming, need.to_buy - stock)
        allocated.append(replace(need, stock=stock, incoming=supplied))
        available -= stock
        incoming -= supplied
    return tuple(allocated)
