"""Write a Shopping request in the caller's authorized household transaction."""

from dataclasses import dataclass

from domus.application.ports import Clock, Identifiers, UnitOfWork
from domus.application.shopping_list import require_named_list
from domus.domain.automation import ShoppingStep
from domus.domain.errors import InvalidInput, NotFound
from domus.domain.inventory import BaseUnit
from domus.domain.shopping_annotations import ShoppingAnnotation
from domus.domain.shopping_needs import ShoppingAutomationSource, ShoppingExtra, shopping_units
from domus.domain.task_material_values import MaterialQuantity


def shopping_unit(supplied: BaseUnit | None, *, stored: BaseUnit | None = None) -> BaseUnit:
    if supplied is not None and (
        not isinstance(supplied, BaseUnit) or (stored is not None and supplied is not stored)
    ):
        raise InvalidInput("invalid_inventory_unit")
    return stored if stored is not None else supplied if supplied is not None else BaseUnit.PIECE


@dataclass(frozen=True, slots=True)
class ShoppingRequest:
    product_id: str | None
    name: str | None
    quantity: MaterialQuantity
    base_unit: BaseUnit | None
    list_id: str | None
    annotation: ShoppingAnnotation = ShoppingAnnotation()

    @classmethod
    def from_step(cls, step: ShoppingStep) -> ShoppingRequest:
        return cls(step.product_id, None, step.quantity, step.base_unit, step.list_id)

    def resolve(self, unit: UnitOfWork, home: str) -> tuple[str, BaseUnit]:
        if self.list_id is not None:
            require_named_list(unit, home, self.list_id)
        if self.product_id is None:
            assert self.name is not None
            return self.name, shopping_unit(self.base_unit)
        product = unit.inventory.product(home, self.product_id)
        if product is None:
            raise NotFound("inventory_product_missing")
        return product.name, shopping_unit(self.base_unit, stored=product.base_unit)

    def add(
        self,
        unit: UnitOfWork,
        home: str,
        origin: str | ShoppingAutomationSource,
        clock: Clock,
        identifiers: Identifiers,
    ) -> ShoppingExtra:
        label, base_unit = self.resolve(unit, home)
        extra = ShoppingExtra(
            identifiers.new(),
            self.product_id,
            label,
            base_unit,
            shopping_units(self.quantity, base_unit),
            origin if isinstance(origin, str) else None,
            clock.now(),
            annotation=self.annotation,
            automation=origin if isinstance(origin, ShoppingAutomationSource) else None,
        )
        if self.list_id is None:
            unit.shopping.add_extra(home, extra)
        else:
            unit.shopping.add_extra(home, extra, list_id=self.list_id)
        return extra
