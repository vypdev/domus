"""Home Assistant setup for the read-only Domus installation projections."""

import logging
from datetime import timedelta

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_TOKEN, CONF_URL, Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util

from .attention_client import ATTENTION, ATTENTION_TITLE, AttentionClient
from .client import COMPLETION_HISTORY, CalendarClient, CalendarUnavailable, Projection
from .connection import ProjectionUnavailable
from .count_client import DEADLINES, FAMILY_BALANCE, FAMILY_POINTS, STOCK, CountClient, CountPurpose
from .shopping_client import SHOPPING, SHOPPING_TITLE, ShoppingClient, ShoppingItem
from .task_client import TASKS, TASKS_TITLE, TaskClient, TaskItem

DOMAIN = "domus_calendar"
CONF_PROJECTION = "projection"
CALENDAR = "calendar"
COUNT_PROJECTIONS = {
    DEADLINES: "Domus task deadlines",
    STOCK: "Domus low-stock products",
    FAMILY_POINTS: "Domus weekly Family points",
    FAMILY_BALANCE: "Domus posted Family points balance",
}
_LOGGER = logging.getLogger(__name__)
type DomusEntry = ConfigEntry[tuple[CalendarClient, DataUpdateCoordinator[Projection]]]
type CountEntry = ConfigEntry[DataUpdateCoordinator[dict[str, int]]]
type AttentionEntry = ConfigEntry[DataUpdateCoordinator[tuple[str, ...]]]
type ShoppingEntry = ConfigEntry[DataUpdateCoordinator[tuple[ShoppingItem, ...]]]
type TasksEntry = ConfigEntry[DataUpdateCoordinator[tuple[TaskItem, ...]]]


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Start the projection selected by the verified config entry."""
    projection = entry.data.get(CONF_PROJECTION)
    if projection == SHOPPING:
        return await _setup_shopping(hass, entry)
    if projection == TASKS:
        return await _setup_tasks(hass, entry)
    if projection == ATTENTION:
        return await _setup_attention(hass, entry)
    if projection in COUNT_PROJECTIONS:
        return await _setup_counts(hass, entry, projection)
    client = CalendarClient(
        async_get_clientsession(hass),
        entry.data[CONF_URL],
        entry.data[CONF_TOKEN],
        history=projection == COMPLETION_HISTORY,
    )

    async def update() -> Projection:
        now = dt_util.now()
        try:
            horizon = timedelta(minutes=1) if client.history else timedelta(days=31)
            return await client.read(now, now + horizon, now.tzinfo)
        except CalendarUnavailable:
            raise UpdateFailed(
                translation_domain=DOMAIN,
                translation_key="history_unavailable" if client.history else "calendar_unavailable",
            ) from None

    coordinator = DataUpdateCoordinator(
        hass,
        _LOGGER,
        name=DOMAIN,
        config_entry=entry,
        update_method=update,
        update_interval=timedelta(minutes=1),
    )
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = (client, coordinator)
    await hass.config_entries.async_forward_entry_setups(entry, [Platform.CALENDAR])
    return True


async def _setup_counts(hass: HomeAssistant, entry: CountEntry, purpose: CountPurpose) -> bool:
    client = CountClient(
        async_get_clientsession(hass), entry.data[CONF_URL], entry.data[CONF_TOKEN], purpose
    )

    async def update() -> dict[str, int]:
        try:
            return await client.read()
        except ProjectionUnavailable:
            raise UpdateFailed(
                translation_domain=DOMAIN, translation_key=f"{purpose}_unavailable"
            ) from None

    coordinator = DataUpdateCoordinator(
        hass,
        _LOGGER,
        name=COUNT_PROJECTIONS[purpose],
        config_entry=entry,
        update_method=update,
        update_interval=timedelta(minutes=1),
    )
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, [Platform.SENSOR])
    return True


async def _setup_attention(hass: HomeAssistant, entry: AttentionEntry) -> bool:
    client = AttentionClient(
        async_get_clientsession(hass), entry.data[CONF_URL], entry.data[CONF_TOKEN]
    )

    async def update() -> tuple[str, ...]:
        try:
            return await client.read()
        except ProjectionUnavailable:
            raise UpdateFailed(
                translation_domain=DOMAIN, translation_key="attention_unavailable"
            ) from None

    coordinator = DataUpdateCoordinator(
        hass,
        _LOGGER,
        name=ATTENTION_TITLE,
        config_entry=entry,
        update_method=update,
        update_interval=timedelta(minutes=1),
        always_update=False,
    )
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, [Platform.BINARY_SENSOR])
    return True


async def _setup_shopping(hass: HomeAssistant, entry: ShoppingEntry) -> bool:
    client = ShoppingClient(
        async_get_clientsession(hass), entry.data[CONF_URL], entry.data[CONF_TOKEN]
    )

    async def update() -> tuple[ShoppingItem, ...]:
        try:
            return await client.read()
        except ProjectionUnavailable:
            raise UpdateFailed(
                translation_domain=DOMAIN, translation_key="shopping_unavailable"
            ) from None

    coordinator = DataUpdateCoordinator(
        hass,
        _LOGGER,
        name=SHOPPING_TITLE,
        config_entry=entry,
        update_method=update,
        update_interval=timedelta(minutes=1),
    )
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, [Platform.TODO])
    return True


async def _setup_tasks(hass: HomeAssistant, entry: TasksEntry) -> bool:
    client = TaskClient(async_get_clientsession(hass), entry.data[CONF_URL], entry.data[CONF_TOKEN])

    async def update() -> tuple[TaskItem, ...]:
        try:
            return await client.read()
        except ProjectionUnavailable:
            raise UpdateFailed(
                translation_domain=DOMAIN, translation_key="tasks_unavailable"
            ) from None

    coordinator = DataUpdateCoordinator(
        hass,
        _LOGGER,
        name=TASKS_TITLE,
        config_entry=entry,
        update_method=update,
        update_interval=timedelta(minutes=1),
    )
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, [Platform.TODO])
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Remove the configured platform and shut down its scheduled refresh."""
    projection = entry.data.get(CONF_PROJECTION)
    if projection in (SHOPPING, TASKS):
        platform = Platform.TODO
    elif projection == ATTENTION:
        platform = Platform.BINARY_SENSOR
    elif projection in COUNT_PROJECTIONS:
        platform = Platform.SENSOR
    else:
        platform = Platform.CALENDAR
    return await hass.config_entries.async_unload_platforms(entry, [platform])
