"""Present the aggregate sensors from their coordinated snapshots."""

from decimal import Decimal

from homeassistant.components.sensor import SensorEntity, SensorStateClass
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from . import CONF_PROJECTION, CountEntry
from .count_client import FAMILY_BALANCE, FAMILY_POINTS, STOCK


async def async_setup_entry(
    _hass: HomeAssistant, entry: CountEntry, async_add_entities: AddEntitiesCallback
) -> None:
    projection = entry.data[CONF_PROJECTION]
    if projection == FAMILY_POINTS:
        async_add_entities(
            [
                DomusFamilyPointsSensor(
                    entry, "earned_minor", "weekly_family_points", "domus_weekly_family_points"
                )
            ]
        )
    elif projection == FAMILY_BALANCE:
        async_add_entities(
            [
                DomusFamilyPointsSensor(
                    entry,
                    "posted_minor",
                    "posted_family_points_balance",
                    "domus_posted_family_points_balance",
                )
            ]
        )
    elif projection == STOCK:
        async_add_entities(
            [
                DomusCountSensor(
                    entry, "low_stock_products", "low_stock_products", "domus_low_stock_products"
                )
            ]
        )
    else:
        async_add_entities(
            [
                DomusCountSensor(entry, "due_today", "tasks_due_today"),
                DomusCountSensor(entry, "overdue", "tasks_overdue"),
            ]
        )


class DomusCountSensor(CoordinatorEntity, SensorEntity):
    """One count from the latest available Domus snapshot."""

    _attr_has_entity_name = True
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(
        self, entry: CountEntry, field: str, translation_key: str, suggested_id: str | None = None
    ) -> None:
        super().__init__(entry.runtime_data)
        self._field = field
        self._attr_translation_key = translation_key
        self._attr_unique_id = f"{entry.unique_id}.{field}"
        if suggested_id is not None:
            self._attr_suggested_object_id = suggested_id

    @property
    def native_value(self) -> int | Decimal:
        return self.coordinator.data[self._field]


class DomusFamilyPointsSensor(DomusCountSensor):
    """Display ledger values in points with their original decimal precision."""

    _attr_native_unit_of_measurement = "pts"

    @property
    def native_value(self) -> Decimal:
        return Decimal(self.coordinator.data[self._field]).scaleb(-2)
