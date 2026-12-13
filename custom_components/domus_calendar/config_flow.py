"""Set up or reconfigure the same Domus installation through Home Assistant."""

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.const import CONF_TOKEN, CONF_URL
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import (
    SelectSelector,
    SelectSelectorConfig,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)
from homeassistant.util import dt as dt_util

from . import CALENDAR, CONF_PROJECTION, COUNT_PROJECTIONS, DOMAIN
from .attention_client import ATTENTION, ATTENTION_TITLE, AttentionClient
from .client import COMPLETION_HISTORY, CalendarClient
from .connection import InvalidCredential, InvalidEndpoint, ProjectionUnavailable
from .count_client import FAMILY_BALANCE, FAMILY_POINTS, FAMILY_PROJECTIONS, CountClient
from .shopping_client import SHOPPING, SHOPPING_TITLE, ShoppingClient
from .task_client import TASKS, TASKS_TITLE, TaskClient

CONF_SHARE_ATTENTION = "share_attention"
CONF_SHARE_HISTORY = "share_completion_history"
CONF_SHARE_FAMILY_POINTS = "share_family_points"
_FAMILY_TITLES_ES = {
    FAMILY_POINTS: "Puntos semanales de Familia de Domus",
    FAMILY_BALANCE: "Saldo contabilizado de puntos de Familia de Domus",
}


class DomusCalendarFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Verify a connection before accepting an installation-bound entry."""

    VERSION = 1
    _visibility_input: dict[str, str]

    async def async_step_user(self, user_input: dict[str, str] | None = None):
        if user_input is not None:
            projection = user_input.get(CONF_PROJECTION)
            if projection == ATTENTION:
                self._visibility_input = user_input
                return await self.async_step_attention_visibility()
            if projection == COMPLETION_HISTORY:
                self._visibility_input = user_input
                return await self.async_step_history_visibility()
            if projection in FAMILY_PROJECTIONS:
                self._visibility_input = user_input
                return await self.async_step_family_visibility()
        return await self._configure("user", user_input)

    async def async_step_family_visibility(self, user_input: dict[str, bool] | None = None):
        return await self._confirm_visibility(
            "family_visibility", CONF_SHARE_FAMILY_POINTS, user_input
        )

    async def async_step_attention_visibility(self, user_input: dict[str, bool] | None = None):
        return await self._confirm_visibility(
            "attention_visibility", CONF_SHARE_ATTENTION, user_input
        )

    async def async_step_history_visibility(self, user_input: dict[str, bool] | None = None):
        return await self._confirm_visibility("history_visibility", CONF_SHARE_HISTORY, user_input)

    async def _confirm_visibility(self, step: str, field: str, user_input: dict[str, bool] | None):
        errors: dict[str, str] = {}
        if user_input is not None:
            if user_input.get(field) is True:
                details = self._visibility_input
                del self._visibility_input
                return await self._configure("user", details)
            errors[field] = f"confirm_{step}"
        return self.async_show_form(
            step_id=step,
            data_schema=vol.Schema({vol.Required(field, default=False): bool}),
            errors=errors,
        )

    async def async_step_reconfigure(self, user_input: dict[str, str] | None = None):
        return await self._configure("reconfigure", user_input)

    async def _configure(self, step: str, user_input: dict[str, str] | None):
        entry = self._get_reconfigure_entry() if step == "reconfigure" else None
        errors: dict[str, str] = {}
        if user_input is not None:
            projection = (user_input if entry is None else entry.data).get(
                CONF_PROJECTION, CALENDAR
            )
            try:
                session = async_get_clientsession(self.hass)
                url, token = user_input[CONF_URL], user_input[CONF_TOKEN]
                if projection == ATTENTION:
                    client = AttentionClient(session, url, token)
                    await client.read()
                    name = (
                        "Atención del hogar de Domus"
                        if self.hass.config.language.split("-", 1)[0].lower() == "es"
                        else ATTENTION_TITLE
                    )
                    title = f"{name} ({client.channel})"
                elif projection == SHOPPING:
                    client = ShoppingClient(session, url, token)
                    await client.read()
                    title = f"{SHOPPING_TITLE} ({client.channel})"
                elif projection == TASKS:
                    client = TaskClient(session, url, token)
                    await client.read()
                    name = (
                        "Tareas abiertas de Domus"
                        if self.hass.config.language.split("-", 1)[0].lower() == "es"
                        else TASKS_TITLE
                    )
                    title = f"{name} ({client.channel})"
                elif projection in COUNT_PROJECTIONS:
                    client = CountClient(session, url, token, projection)
                    await client.read()
                    name = COUNT_PROJECTIONS[projection]
                    if self.hass.config.language.split("-", 1)[0].lower() == "es":
                        name = _FAMILY_TITLES_ES.get(projection, name)
                    title = f"{name} ({client.channel})"
                else:
                    client = CalendarClient(
                        session, url, token, history=projection == COMPLETION_HISTORY
                    )
                    await client.probe(dt_util.utcnow())
                    title = f"Domus ({client.channel})"
                    if client.history:
                        name = (
                            "Historial de realizaciones de Domus"
                            if self.hass.config.language.split("-", 1)[0].lower() == "es"
                            else "Domus Completion History"
                        )
                        title = f"{name} ({client.channel})"
            except InvalidEndpoint:
                errors[CONF_URL] = "invalid_endpoint"
            except InvalidCredential:
                errors[CONF_TOKEN] = "invalid_auth"
            except ProjectionUnavailable:
                errors["base"] = "cannot_connect"
            else:
                await self.async_set_unique_id(client.identity)
                data = {CONF_URL: str(client.url), CONF_TOKEN: user_input[CONF_TOKEN]}
                if (
                    projection in (SHOPPING, TASKS, ATTENTION, COMPLETION_HISTORY)
                    or projection in COUNT_PROJECTIONS
                ):
                    data[CONF_PROJECTION] = projection
                if entry is None:
                    self._abort_if_unique_id_configured()
                    return self.async_create_entry(title=title, data=data)
                self._abort_if_unique_id_mismatch(reason="wrong_source")
                return self.async_update_reload_and_abort(entry, data_updates=data)
        fields = {
            vol.Required(CONF_URL): TextSelector(TextSelectorConfig(type=TextSelectorType.URL)),
            vol.Required(CONF_TOKEN): TextSelector(
                TextSelectorConfig(type=TextSelectorType.PASSWORD)
            ),
        }
        if entry is None:
            fields = {
                vol.Optional(CONF_PROJECTION, default=CALENDAR): SelectSelector(
                    SelectSelectorConfig(
                        options=[
                            CALENDAR,
                            COMPLETION_HISTORY,
                            *COUNT_PROJECTIONS,
                            ATTENTION,
                            SHOPPING,
                            TASKS,
                        ],
                        translation_key="projection",
                    )
                ),
                **fields,
            }
        suggested = {} if entry is None else {CONF_URL: entry.data[CONF_URL]}
        if user_input is not None and user_input.get(CONF_PROJECTION) in (
            *FAMILY_PROJECTIONS,
            ATTENTION,
            COMPLETION_HISTORY,
        ):
            suggested = {
                CONF_PROJECTION: user_input[CONF_PROJECTION],
                CONF_URL: user_input[CONF_URL],
            }
        if (
            entry is not None
            and user_input is not None
            and entry.data.get(CONF_PROJECTION) == COMPLETION_HISTORY
        ):
            suggested[CONF_URL] = user_input[CONF_URL]
        return self.async_show_form(
            step_id=step,
            data_schema=self.add_suggested_values_to_schema(
                vol.Schema(fields),
                suggested,
            ),
            errors=errors,
        )
