"""Display one binary attention state from the latest complete snapshot."""

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from . import AttentionEntry

PARALLEL_UPDATES = 0


async def async_setup_entry(
    _hass: HomeAssistant, entry: AttentionEntry, async_add_entities: AddEntitiesCallback
) -> None:
    async_add_entities([DomusAttentionSensor(entry)])


class DomusAttentionSensor(CoordinatorEntity, BinarySensorEntity):
    """Indicate a present reason only after a successful scoped read."""

    _attr_has_entity_name = True
    _attr_device_class = BinarySensorDeviceClass.PROBLEM
    _attr_translation_key = "attention_required"

    def __init__(self, entry: AttentionEntry) -> None:
        super().__init__(entry.runtime_data)
        self._attr_unique_id = f"{entry.unique_id}.required"

    @property
    def suggested_object_id(self) -> str:
        return "domus_attention_required"

    @property
    def is_on(self) -> bool | None:
        return bool(self.coordinator.data) if self.available else None

    @property
    def extra_state_attributes(self) -> dict[str, tuple[str, ...]] | None:
        return {"reasons": self.coordinator.data} if self.available else None
