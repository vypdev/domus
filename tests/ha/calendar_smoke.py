"""Run native calendar acceptance in disposable Home Assistant Core 2026.10.4."""

import asyncio
import json
import os
import sys
import tempfile
from contextlib import asynccontextmanager, nullcontext, suppress
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

from aiohttp import ClientConnectorCertificateError, web
from homeassistant import bootstrap, loader
from homeassistant.components.calendar import DATA_COMPONENT
from homeassistant.components.todo import DATA_COMPONENT as TODO_COMPONENT
from homeassistant.const import STATE_UNAVAILABLE, __version__
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.entity_registry import async_get as entity_registry
from homeassistant.helpers.translation import async_get_translations
from homeassistant.util import dt as dt_util

DOMAIN = "domus_calendar"
NATIVE = "http://local-domus-edge:8100"
NATIVE_UUID = "79fe230b-ae32-4fee-9944-556c6c179fb2"
OTHER_UUID = "d265cddf-bcd4-4209-a365-4a8c547a0276"
FIRST = f"{NATIVE_UUID}.edge.{'a' * 64}"
ROTATED = f"{NATIVE_UUID}.edge.{'b' * 64}"
OTHER = f"{OTHER_UUID}.edge.{'c' * 64}"
PATH = "/api/v1/ha/calendar"
HISTORY_PATH = "/api/v1/ha/completion-history"
HISTORY = "completion-history"
HISTORY_FIRST = f"{NATIVE_UUID}.edge.completion-history.{'a' * 64}"
HISTORY_ROTATED = f"{NATIVE_UUID}.edge.completion-history.{'b' * 64}"
HISTORY_OTHER = f"{OTHER_UUID}.edge.completion-history.{'c' * 64}"
DEADLINES_PATH = "/api/v1/ha/task-deadlines"
DEADLINES_FIRST = f"{NATIVE_UUID}.edge.deadlines.{'a' * 64}"
DEADLINES_ROTATED = f"{NATIVE_UUID}.edge.deadlines.{'b' * 64}"
DEADLINES_OTHER = f"{OTHER_UUID}.edge.deadlines.{'c' * 64}"
ATTENTION_PATH = "/api/v1/ha/attention"
ATTENTION_FIRST = f"{NATIVE_UUID}.edge.attention.{'a' * 64}"
ATTENTION_ROTATED = f"{NATIVE_UUID}.edge.attention.{'b' * 64}"
ATTENTION_DISTINCT = f"{OTHER_UUID}.edge.attention.{'c' * 64}"
ATTENTION_REASONS = ("overdue_tasks", "low_stock_products")
STOCK_PATH = "/api/v1/ha/low-stock-products"
STOCK_FIRST = f"{NATIVE_UUID}.edge.stock.{'a' * 64}"
STOCK_ROTATED = f"{NATIVE_UUID}.edge.stock.{'b' * 64}"
FAMILY_POINTS_PATH = "/api/v1/ha/family-weekly-points"
FAMILY_POINTS_FIRST = f"{NATIVE_UUID}.edge.family-points.child.fixture.{'a' * 64}"
FAMILY_POINTS_ROTATED = f"{NATIVE_UUID}.edge.family-points.child.fixture.{'b' * 64}"
FAMILY_POINTS_OTHER = f"{NATIVE_UUID}.edge.family-points.other.{'c' * 64}"
FAMILY_POINTS_DISTINCT = f"{OTHER_UUID}.edge.family-points.child.fixture.{'d' * 64}"
FAMILY_BALANCE_PATH = "/api/v1/ha/family-points-balance"
FAMILY_BALANCE_PROJECTION = "family-points-balance"
FAMILY_BALANCE_FIRST = f"{NATIVE_UUID}.edge.family-points-balance.child.fixture.{'a' * 64}"
FAMILY_BALANCE_ROTATED = f"{NATIVE_UUID}.edge.family-points-balance.child.fixture.{'b' * 64}"
FAMILY_BALANCE_DISTINCT = f"{OTHER_UUID}.edge.family-points-balance.child.fixture.{'d' * 64}"
SHOPPING_PATH = "/api/v1/ha/shopping-list"
SHOPPING_FIRST = f"{NATIVE_UUID}.edge.shopping.{'a' * 64}"
SHOPPING_ROTATED = f"{NATIVE_UUID}.edge.shopping.{'b' * 64}"
SHOPPING_ROWS = [
    {"uid": "1" * 64, "name": "Tea filters", "quantity": "2", "unit": "piece"},
    {"uid": "2" * 64, "name": "Harina", "quantity": "1.25", "unit": "gram"},
    {"uid": "3" * 64, "name": "Oil", "quantity": "0.5", "unit": "millilitre"},
]
SHOPPING_NAMES = ("Tea filters · ×2", "Harina · 1.25 g", "Oil · 0.5 mL")
SHOPPING_NAMES_ES = ("Tea filters · ×2", "Harina · 1,25 g", "Oil · 0,5 mL")
TASKS_PATH = "/api/v1/ha/tasks"
TASKS_FIRST = f"{NATIVE_UUID}.edge.tasks.{'a' * 64}"
TASKS_ROTATED = f"{NATIVE_UUID}.edge.tasks.{'b' * 64}"
TASKS_OTHER = f"{OTHER_UUID}.edge.tasks.{'c' * 64}"
TASK_STATES = ("draft", "available", "assigned", "in_progress", "blocked")
TASK_ROWS = [
    {"uid": f"{index:064x}", "title": "Sweep <kitchen> & hall", "state": state}
    for index, state in enumerate(TASK_STATES, start=1)
]
TASK_NAMES = tuple(
    f"Sweep <kitchen> & hall · {state}"
    for state in ("Draft", "Available", "Assigned", "In progress", "Blocked")
)
TASK_NAMES_ES = tuple(
    f"Sweep <kitchen> & hall · {state}"
    for state in ("Borrador", "Disponible", "Asignada", "En curso", "Bloqueada")
)


@asynccontextmanager
async def core(config_directory=None, *, language="en"):
    directory = (
        tempfile.TemporaryDirectory() if config_directory is None else nullcontext(config_directory)
    )
    with directory as config:
        components = Path(config, "custom_components")
        if not components.is_symlink():
            components.symlink_to("/config/custom_components", target_is_directory=True)
        hass = HomeAssistant(config)
        loader.async_setup(hass)
        result = await bootstrap.async_from_config_dict(
            {
                "homeassistant": {
                    "name": "Disposable Domus test",
                    "time_zone": "Europe/Madrid",
                    "language": language,
                },
                "calendar": {},
                "todo": {},
            },
            hass,
        )
        assert result is hass
        await hass.async_start()
        try:
            yield hass
        finally:
            await hass.async_stop()


async def configure(hass, url, token, entry=None, *, projection=None):
    context = (
        {"source": "user"}
        if entry is None
        else {"source": "reconfigure", "entry_id": entry.entry_id}
    )
    data = {"url": url, "token": token}
    if projection is not None:
        data["projection"] = projection
    return await hass.config_entries.flow.async_init(DOMAIN, context=context, data=data)


async def confirm_family_visibility(hass, form, share=True):
    assert form["type"] == "form" and form["step_id"] == "family_visibility"
    return await hass.config_entries.flow.async_configure(
        form["flow_id"], {"share_family_points": share}
    )


async def confirm_attention_visibility(hass, form, share=True):
    assert form["type"] == "form" and form["step_id"] == "attention_visibility"
    return await hass.config_entries.flow.async_configure(
        form["flow_id"], {"share_attention": share}
    )


async def confirm_history_visibility(hass, form, share=True):
    assert form["type"] == "form" and form["step_id"] == "history_visibility"
    return await hass.config_entries.flow.async_configure(
        form["flow_id"], {"share_completion_history": share}
    )


def attention_entity(hass, entry):
    return entity_registry(hass).async_get_entity_id(
        "binary_sensor", DOMAIN, f"{entry.unique_id}.required"
    )


def assert_attention(hass, entity, reasons):
    state = hass.states.get(entity)
    assert state.attributes["device_class"] == "problem"
    assert not state.attributes.get("supported_features", 0)
    if reasons is None:
        assert state.state == STATE_UNAVAILABLE and "reasons" not in state.attributes
    else:
        assert state.state == ("on" if reasons else "off")
        assert tuple(state.attributes["reasons"]) == reasons
    assert set(state.attributes) <= {
        "device_class",
        "friendly_name",
        "reasons",
        "supported_features",
    }


def entity_id(hass, entry):
    return entity_registry(hass).async_get_entity_id("calendar", DOMAIN, entry.unique_id)


def deadline_entities(hass, entry):
    registry = entity_registry(hass)
    return tuple(
        registry.async_get_entity_id("sensor", DOMAIN, f"{entry.unique_id}.{group}")
        for group in ("due_today", "overdue")
    )


def stock_entity(hass, entry):
    return entity_registry(hass).async_get_entity_id(
        "sensor", DOMAIN, f"{entry.unique_id}.low_stock_products"
    )


def family_points_entity(hass, entry):
    return entity_registry(hass).async_get_entity_id(
        "sensor", DOMAIN, f"{entry.unique_id}.earned_minor"
    )


def family_balance_entity(hass, entry):
    return entity_registry(hass).async_get_entity_id(
        "sensor", DOMAIN, f"{entry.unique_id}.posted_minor"
    )


def shopping_entity(hass, entry):
    return entity_registry(hass).async_get_entity_id("todo", DOMAIN, entry.unique_id)


async def shopping_items(hass, entity):
    result = await hass.services.async_call(
        "todo", "get_items", {}, target={"entity_id": entity}, blocking=True, return_response=True
    )
    return result[entity]["items"]


async def assert_shopping_items(hass, entity, names, uids):
    state = hass.states.get(entity)
    assert state.state == str(len(names))
    assert not state.attributes.get("supported_features", 0)
    items = await shopping_items(hass, entity)
    assert items == [
        {"summary": name, "uid": uid, "status": "needs_action"}
        for name, uid in zip(names, uids, strict=True)
    ]


def assert_shopping_unavailable(hass, entity):
    assert hass.states.get(entity).state == STATE_UNAVAILABLE
    assert hass.data[TODO_COMPONENT].get_entity(entity).todo_items is None


def assert_stock_state(hass, entity, expected):
    state = hass.states.get(entity)
    assert state.state == expected
    assert set(state.attributes) <= {"friendly_name", "state_class"}
    if expected != STATE_UNAVAILABLE:
        assert state.attributes["state_class"] == "measurement"


def assert_family_points_state(hass, entity, expected):
    state = hass.states.get(entity)
    if expected == STATE_UNAVAILABLE:
        assert state.state == STATE_UNAVAILABLE
    else:
        assert Decimal(state.state) == Decimal(expected)
        assert state.attributes["unit_of_measurement"] == "pts"
        assert state.attributes["state_class"] == "measurement"
    assert set(state.attributes) <= {"friendly_name", "state_class", "unit_of_measurement"}


def entity_states(hass, entities):
    return tuple(hass.states.get(entity).state for entity in entities)


async def native_events(hass, entity_id, start, end):
    entity = hass.data[DATA_COMPONENT].get_entity(entity_id)
    return [item.as_dict() for item in await entity.async_get_events(hass, start, end)]


async def events(hass, entity, start, end):
    result = await hass.services.async_call(
        "calendar",
        "get_events",
        {"start_date_time": start.isoformat(), "end_date_time": end.isoformat()},
        target={"entity_id": entity},
        blocking=True,
        return_response=True,
    )
    return result[entity]["events"]


def fixture_event(kind, uid, start, *, all_day=False):
    return {
        "kind": kind,
        "uid": f"{kind}:{uid}",
        "summary": f"Fixture {uid}",
        "start": start,
        "all_day": all_day,
        "task_state": "open",
    }


class Fixture:
    def __init__(self):
        self.mode = "normal"
        self.accepted = {FIRST, OTHER}
        self.tick = asyncio.Event()
        self.day = dt_util.now().date() + timedelta(days=1)
        self.history_day = self.day - timedelta(days=3)
        self.history_grants = {HISTORY_FIRST, HISTORY_OTHER}
        self.history_requests = 0
        self.history_all_day = False
        self.deadline_grants = {DEADLINES_FIRST, DEADLINES_OTHER}
        self.deadline_body = b'{"due_today":0,"overdue":0}'
        self.deadline_status = 200
        self.deadline_requests = 0
        self.deadline_tick = asyncio.Event()
        self.attention_grants = {ATTENTION_FIRST, ATTENTION_DISTINCT}
        self.attention_body = b'{"reasons":[]}'
        self.attention_status = 200
        self.attention_requests = 0
        self.stock_grant = STOCK_FIRST
        self.stock_body = b'{"low_stock_products":0}'
        self.stock_status = 200
        self.family_points_grants = {
            FAMILY_POINTS_FIRST,
            FAMILY_POINTS_OTHER,
            FAMILY_POINTS_DISTINCT,
        }
        self.family_points_body = b'{"earned_minor":0}'
        self.family_points_status = 200
        self.family_points_requests = 0
        self.family_balance_grants = {FAMILY_BALANCE_FIRST, FAMILY_BALANCE_DISTINCT}
        self.family_balance_body = b'{"posted_minor":0}'
        self.family_balance_requests = 0
        self.shopping_grant = SHOPPING_FIRST
        self.shopping_body = b'{"items":[]}'
        self.shopping_status = 200
        self.tasks_grants = {TASKS_FIRST, TASKS_OTHER}
        self.tasks_body = b'{"items":[]}'
        self.tasks_status = 200
        self.tasks_requests = 0
        self.tasks_tick = asyncio.Event()

    async def respond_tasks(self, request):
        self.tasks_requests += 1
        self.tasks_tick.set()
        token = request.headers.get("Authorization", "").removeprefix("Bearer ")
        if token not in self.tasks_grants:
            return web.Response(status=401)
        return web.Response(
            status=self.tasks_status, body=self.tasks_body, content_type="application/json"
        )

    async def respond_shopping(self, request):
        if request.headers.get("Authorization") != f"Bearer {self.shopping_grant}":
            return web.Response(status=401)
        return web.Response(
            status=self.shopping_status, body=self.shopping_body, content_type="application/json"
        )

    async def respond_attention(self, request):
        self.attention_requests += 1
        token = request.headers.get("Authorization", "").removeprefix("Bearer ")
        if token not in self.attention_grants:
            return web.Response(status=401)
        return web.Response(
            status=self.attention_status, body=self.attention_body, content_type="application/json"
        )

    async def respond_stock(self, request):
        if request.headers.get("Authorization") != f"Bearer {self.stock_grant}":
            return web.Response(status=401)
        return web.Response(
            status=self.stock_status, body=self.stock_body, content_type="application/json"
        )

    async def respond_family_points(self, request):
        self.family_points_requests += 1
        token = request.headers.get("Authorization", "").removeprefix("Bearer ")
        if token not in self.family_points_grants:
            return web.Response(status=401)
        return web.Response(
            status=self.family_points_status,
            body=self.family_points_body,
            content_type="application/json",
        )

    async def respond_family_balance(self, request):
        self.family_balance_requests += 1
        token = request.headers.get("Authorization", "").removeprefix("Bearer ")
        if token not in self.family_balance_grants:
            return web.Response(status=401)
        return web.Response(body=self.family_balance_body, content_type="application/json")

    async def respond_deadlines(self, request):
        self.deadline_requests += 1
        self.deadline_tick.set()
        token = request.headers.get("Authorization", "").removeprefix("Bearer ")
        if token not in self.deadline_grants:
            return web.Response(status=401)
        return web.Response(
            status=self.deadline_status, body=self.deadline_body, content_type="application/json"
        )

    async def respond_history(self, request):
        self.history_requests += 1
        token = request.headers.get("Authorization", "").removeprefix("Bearer ")
        if token not in self.history_grants:
            return web.Response(status=401)
        instance, channel, _, _ = token.split(".")
        assert request.query["kind"] == "performed"
        start, end = request.query["start"], request.query["end"]
        past = self.history_day.isoformat()
        values = []
        if start <= past < end:
            for uid, instant in (("second", "08:32:00"), ("first", "08:31:00")):
                values.append(
                    {
                        "uid": f"performed:{uid}",
                        "kind": "performed",
                        "summary": "Recorded title",
                        "start": past if self.history_all_day else f"{past}T{instant}+00:00",
                        "all_day": self.history_all_day,
                    }
                )
        return web.json_response(
            {
                "instance_id": instance,
                "channel": channel,
                "projection": {
                    "period": {"start": start, "end": end},
                    "count": len(values),
                    "events": values,
                    "next_cursor": None,
                    "pending": False,
                    "external_sync": "disabled",
                },
            }
        )

    async def respond(self, request):
        self.tick.set()
        token = request.headers.get("Authorization", "").removeprefix("Bearer ")
        if token not in self.accepted:
            return web.Response(status=401)
        instance, channel, _ = token.split(".")
        start, end, kind = (request.query[name] for name in ("start", "end", "kind"))
        cursor = None
        values = []
        pending = self.mode in {"known_pending", "empty_pending"}
        if self.mode in {"malformed", "oversize"}:
            raw = b'{"not_valid":' if self.mode == "malformed" else b" " * (128 * 1024 + 1)
            return web.Response(body=raw, content_type="application/json")
        if self.mode == "fail_due" and kind == "due":
            return web.Response(status=503)
        if self.mode == "redirect":
            raise web.HTTPFound("/unexpected")
        if self.mode != "empty_pending":
            all_day = self.day.isoformat()
            repeated = "2026-10-25"
            if kind == "planned" and start <= all_day < end:
                values.append(fixture_event(kind, "all-day", all_day, all_day=True))
            if kind == "due" and start <= repeated < end:
                values.extend(
                    fixture_event(kind, f"fold-{offset}", f"{repeated}T02:30:00{offset}")
                    for offset in ("+02:00", "+01:00")
                )
        count = len(values)
        if self.mode == "over_limit":
            count = 1001
        if self.mode in {"loop", "exhausted"}:
            offset = int(request.query.get("cursor", "0")) + 1
            count = 101
            cursor = "1" if self.mode == "loop" else str(offset)
            values = [fixture_event(kind, str(offset), self.day.isoformat(), all_day=True)]
        if kind == "planned" and self.mode in {"not_object", "bad_event", "bad_date", "naive"}:
            item = fixture_event(kind, "invalid", self.day.isoformat(), all_day=True)
            if self.mode == "bad_event":
                item["uid"] = ""
            if self.mode == "bad_date":
                item["start"] = self.day.strftime("%Y%m%d")
            if self.mode == "naive":
                item.update(all_day=False, start=f"{self.day.isoformat()}T10:00:00")
            values = [None if self.mode == "not_object" else item]
            count = 1
        if kind == "planned" and self.mode in {"changed", "duplicate", "paged", "truncated"}:
            second = "cursor" in request.query
            item = "second" if second and self.mode != "duplicate" else "first"
            values = [fixture_event(kind, item, self.day.isoformat(), all_day=True)]
            count = 3 if second and self.mode == "changed" else 2
            cursor = None if second or self.mode == "truncated" else "continue"
        if self.mode == "over_total":
            values = [fixture_event(kind, "at-bound", self.day.isoformat(), all_day=True)]
            count = 1 if kind == "planned" else 1000
        if self.mode == "wrong_identity":
            instance = "wrong"
        return web.json_response(
            {
                "instance_id": instance,
                "channel": channel,
                "projection": {
                    "period": {"start": start, "end": end},
                    "count": count,
                    "events": values,
                    "next_cursor": cursor,
                    "pending": pending,
                    "external_sync": "disabled",
                },
            }
        )


async def fixtures():
    """Exercise failure modes and lifecycle without touching any external installation."""
    fixture = Fixture()
    app = web.Application()
    app.router.add_get(PATH, fixture.respond)
    app.router.add_get(HISTORY_PATH, fixture.respond_history)
    app.router.add_get(DEADLINES_PATH, fixture.respond_deadlines)
    app.router.add_get(STOCK_PATH, fixture.respond_stock)
    app.router.add_get(ATTENTION_PATH, fixture.respond_attention)
    app.router.add_get(FAMILY_POINTS_PATH, fixture.respond_family_points)
    app.router.add_get(FAMILY_BALANCE_PATH, fixture.respond_family_balance)
    app.router.add_get(SHOPPING_PATH, fixture.respond_shopping)
    app.router.add_get(TASKS_PATH, fixture.respond_tasks)
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()
    config = tempfile.TemporaryDirectory()
    try:
        await web.TCPSite(runner, "0.0.0.0", 8100).start()
        async with core(config.name) as hass:
            form = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
            assert form["type"] == "form" and form["step_id"] == "user"
            for url in (
                "http://localhost:8100",
                " https://domus.fixture",
                "https://user:password@domus.fixture",
                "https://domus.fixture:bad",
            ):
                assert (await configure(hass, url, FIRST))["errors"] == {"url": "invalid_endpoint"}
            nil = "00000000-0000-0000-0000-000000000000"
            for token in ("wrong-shape", f"{nil}.edge.{'a' * 64}", ROTATED):
                assert (await configure(hass, NATIVE, token))["errors"] == {"token": "invalid_auth"}
            fixture.mode = "wrong_identity"
            failed = await configure(hass, NATIVE, FIRST)
            assert failed["errors"] == {"base": "cannot_connect"}
            fixture.mode = "normal"
            first = await configure(hass, NATIVE, FIRST)
            assert first["type"] == "create_entry", first.get("errors")
            entry = first["result"]
            await hass.async_block_till_done()
            entity = entity_id(hass, entry)
            assert entity == "calendar.domus_schedule"
            assert hass.states.get(entity).attributes.get("supported_features", 0) == 0
            duplicate = await configure(hass, NATIVE, FIRST)
            assert duplicate["reason"] == "already_configured"
            wrong = await configure(hass, NATIVE, OTHER, entry)
            assert wrong["reason"] == "wrong_source"
            for language, expected in (("en", "Domus address"), ("es", "Dirección de Domus")):
                translations = await async_get_translations(hass, language, "config", [DOMAIN])
                assert translations[f"component.{DOMAIN}.config.step.user.data.url"] == expected

            zone = dt_util.DEFAULT_TIME_ZONE
            begin = datetime.combine(fixture.day, datetime.min.time(), zone)
            end = begin + timedelta(days=1)
            (service_item,) = await events(hass, entity, begin, end)
            assert service_item["summary"] == "Fixture all-day"
            (item,) = await native_events(hass, entity, begin, end)
            assert item["all_day"] and item["uid"] == "planned:all-day"
            assert (
                item["start"] == fixture.day.isoformat() and item["end"] == end.date().isoformat()
            )
            assert await events(hass, entity, end, end + timedelta(days=1)) == []
            assert await events(hass, entity, begin - timedelta(days=1), begin) == []
            repeated = datetime(2026, 10, 25, tzinfo=UTC)
            folds = await native_events(hass, entity, repeated, repeated + timedelta(hours=4))
            assert [item["uid"] for item in folds] == ["due:fold-+02:00", "due:fold-+01:00"]
            assert folds[1]["start"] == "2026-10-25T02:30:00+01:00"
            assert folds[1]["end"] == "2026-10-25T02:31:00+01:00"
            assert (
                await events(
                    hass,
                    entity,
                    datetime(2026, 10, 25, 1, 31, tzinfo=UTC),
                    repeated + timedelta(hours=4),
                )
                == []
            )
            maximum = await native_events(hass, entity, begin, begin + timedelta(days=90))
            assert any(event["uid"] == "planned:all-day" for event in maximum)

            fixture.mode = "paged"
            paged = await native_events(hass, entity, begin, end)
            assert [event["uid"] for event in paged] == ["planned:first", "planned:second"]
            for mode in (
                "malformed",
                "oversize",
                "wrong_identity",
                "fail_due",
                "loop",
                "exhausted",
                "over_limit",
                "over_total",
                "empty_pending",
                "redirect",
                "not_object",
                "bad_event",
                "bad_date",
                "naive",
                "changed",
                "duplicate",
                "truncated",
            ):
                fixture.mode = mode
                with suppress_expected_unavailable():
                    await events(hass, entity, begin, end)
            fixture.mode = "normal"
            with patch("custom_components.domus_calendar.client._READ_TIMEOUT", 0):
                with suppress_expected_unavailable():
                    await events(hass, entity, begin, end)
            fixture.mode = "known_pending"
            with suppress_expected_unavailable():
                await events(hass, entity, begin, begin + timedelta(days=91))
            history = await history_fixtures(hass, fixture)
            assert entity_id(hass, entry) == entity
            assert (await native_events(hass, entity, begin, end))[0]["uid"] == item["uid"]

            _, coordinator = entry.runtime_data
            await coordinator.async_refresh()
            assert hass.states.get(entity).attributes["projection_pending"] is True
            fixture.mode = "fail_due"
            await coordinator.async_refresh()
            assert hass.states.get(entity).state == "unavailable"
            fixture.mode = "normal"
            await coordinator.async_refresh()
            assert hass.states.get(entity).state != "unavailable"

            fixture.accepted.remove(FIRST)
            fixture.accepted.add(ROTATED)
            assert (await configure(hass, NATIVE, FIRST, entry))["errors"] == {
                "token": "invalid_auth"
            }
            reconfigured = await configure(hass, NATIVE, ROTATED, entry)
            assert reconfigured["reason"] == "reconfigure_successful"
            await hass.async_block_till_done()
            assert entity_id(hass, entry) == entity and entry.data["token"] == ROTATED
            assert (await native_events(hass, entity, begin, end))[0]["uid"] == item["uid"]

            _, coordinator = entry.runtime_data
            assert coordinator.update_interval == timedelta(minutes=1)
            coordinator.update_interval = timedelta(seconds=1)
            await coordinator.async_refresh()
            fixture.tick.clear()
            await asyncio.wait_for(fixture.tick.wait(), timeout=3)
            assert await hass.config_entries.async_unload(entry.entry_id)
            await hass.async_block_till_done()
            fixture.tick.clear()
            try:
                await asyncio.wait_for(fixture.tick.wait(), timeout=1.2)
            except TimeoutError:
                pass
            else:
                raise AssertionError("Calendar reads continued after config entry unload")
            state = hass.states.get(entity)
            assert state is None or state.state == "unavailable"
            entry_id, identity, sensors = await deadline_fixtures(hass, fixture)
            stock_entry, stock_identity, stock_id = await stock_fixtures(hass, fixture)
            family_points = await family_points_fixtures(hass, fixture)
            family_balance = await family_balance_fixtures(hass, fixture)
            attention = await attention_fixtures(hass, fixture)
            shopping = await shopping_fixtures(hass, fixture)
            tasks = await task_fixtures(hass, fixture)
        process = await asyncio.create_subprocess_exec(
            sys.executable,
            __file__,
            "restart-sensors",
            config.name,
            entry_id,
            identity,
            *sensors,
            stock_entry,
            stock_identity,
            stock_id,
            *family_points,
            *family_balance,
            *attention,
            *shopping,
            *tasks,
            *history,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        output, _ = await process.communicate()
        assert process.returncode == 0, output.decode()
    finally:
        await runner.cleanup()
        config.cleanup()


async def history_fixtures(hass, fixture):
    before = fixture.history_requests
    form = await configure(hass, NATIVE, HISTORY_ROTATED, projection=HISTORY)
    declined = await confirm_history_visibility(hass, form, share=False)
    assert declined["errors"] == {"share_completion_history": "confirm_history_visibility"}
    assert fixture.history_requests == before
    rejected = await confirm_history_visibility(hass, declined)
    assert rejected["errors"] == {"token": "invalid_auth"}
    suggested = {
        key.schema: key.description["suggested_value"]
        for key in rejected["data_schema"].schema
        if key.description and "suggested_value" in key.description
    }
    assert suggested == {"projection": HISTORY, "url": NATIVE}
    form = await configure(hass, NATIVE, HISTORY_FIRST, projection=HISTORY)
    created = await confirm_history_visibility(hass, form)
    assert created["type"] == "create_entry", created.get("errors")
    assert created["title"] == "Domus Completion History (edge)"
    entry = created["result"]
    await hass.async_block_till_done()
    entity = entity_id(hass, entry)
    assert entity == "calendar.domus_completion_history"
    state = hass.states.get(entity)
    assert state.state == "off" and "projection_pending" not in state.attributes
    assert not state.attributes.get("supported_features", 0)
    start = datetime.combine(fixture.history_day, datetime.min.time(), UTC)
    end = start + timedelta(days=1)
    history = await native_events(hass, entity, start, end)
    assert [event["uid"] for event in history] == ["performed:first", "performed:second"]
    assert {event["summary"] for event in history} == {"Recorded title"}
    point = datetime.fromisoformat(history[0]["start"])
    assert (
        await native_events(
            hass, entity, point + timedelta(seconds=30), point + timedelta(seconds=45)
        )
    ) == history[:1]
    assert await events(hass, entity, end, end + timedelta(days=1)) == []
    for language, label in (
        ("en", "Completion history (read-only)"),
        ("es", "Historial de realizaciones (solo lectura)"),
    ):
        messages = await async_get_translations(hass, language, "selector", [DOMAIN])
        assert messages[f"component.{DOMAIN}.selector.projection.options.{HISTORY}"] == label
    fixture.history_all_day = True
    with suppress_expected_unavailable():
        await native_events(hass, entity, start, end)
    fixture.history_all_day = False
    fixture.history_grants.remove(HISTORY_FIRST)
    _, coordinator = entry.runtime_data
    await coordinator.async_refresh()
    assert hass.states.get(entity).state == STATE_UNAVAILABLE
    with suppress_expected_unavailable():
        await native_events(hass, entity, start, end)
    assert (await configure(hass, NATIVE, HISTORY_OTHER, entry))["reason"] == "wrong_source"
    replacement_url = NATIVE + "/"
    rejected = await configure(hass, replacement_url, HISTORY_ROTATED, entry)
    assert rejected["errors"] == {"token": "invalid_auth"}
    suggested = {
        key.schema: key.description["suggested_value"]
        for key in rejected["data_schema"].schema
        if key.description and "suggested_value" in key.description
    }
    assert suggested == {"url": replacement_url}
    fixture.history_grants.add(HISTORY_ROTATED)
    rotated = await configure(hass, NATIVE, HISTORY_ROTATED, entry)
    assert rotated["reason"] == "reconfigure_successful"
    await hass.async_block_till_done()
    assert entity_id(hass, entry) == entity and entry.data["token"] == HISTORY_ROTATED
    assert await native_events(hass, entity, start, end) == history
    return entry.entry_id, entry.unique_id, entity


async def deadline_fixtures(hass, fixture):
    form = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert "projection" in {str(field) for field in form["data_schema"].schema}
    rejected = await configure(hass, NATIVE, FIRST, projection="deadlines")
    assert rejected["errors"] == {"token": "invalid_auth"}
    unreachable = await configure(
        hass, "http://deadbeef-domus-edge:8100", DEADLINES_FIRST, projection="deadlines"
    )
    assert unreachable["errors"] == {"base": "cannot_connect"}
    first = await configure(hass, NATIVE, DEADLINES_FIRST, projection="deadlines")
    assert first["type"] == "create_entry", first.get("errors")
    entry = first["result"]
    await hass.async_block_till_done()
    sensors = deadline_entities(hass, entry)
    assert sensors == ("sensor.domus_tasks_due_today", "sensor.domus_overdue_tasks"), sensors
    assert entity_states(hass, sensors) == ("0", "0")
    duplicate = await configure(hass, NATIVE, DEADLINES_FIRST, projection="deadlines")
    assert duplicate["reason"] == "already_configured"
    wrong_source = await configure(hass, NATIVE, DEADLINES_OTHER, entry)
    assert wrong_source["reason"] == "wrong_source"

    for locale, expected in (("en", "Task deadline counts"), ("es", "Recuentos de vencimientos")):
        translations = await async_get_translations(hass, locale, "selector", [DOMAIN])
        assert translations[f"component.{DOMAIN}.selector.projection.options.deadlines"] == expected
    coordinator = entry.runtime_data
    assert coordinator.update_interval == timedelta(minutes=1)
    before = fixture.deadline_requests
    fixture.deadline_body = b'{"due_today":2,"overdue":3}'
    await coordinator.async_refresh()
    assert fixture.deadline_requests == before + 1
    assert entity_states(hass, sensors) == ("2", "3")

    for malformed in (
        b"not json",
        b"[]",
        b'{"due_today":1,"due_today":2}',
        b'{"due_today":true,"overdue":3}',
        b'{"due_today":2,"overdue":-1}',
        b'{"due_today":1,"overdue":9223372036854775808}',
        b" " * 129,
    ):
        fixture.deadline_body = malformed
        await coordinator.async_refresh()
        assert entity_states(hass, sensors) == (STATE_UNAVAILABLE, STATE_UNAVAILABLE)
    fixture.deadline_body = b'{"due_today":2,"overdue":3}'
    fixture.deadline_status = 503
    await coordinator.async_refresh()
    assert entity_states(hass, sensors) == (STATE_UNAVAILABLE, STATE_UNAVAILABLE)
    fixture.deadline_status = 200
    await coordinator.async_refresh()
    assert entity_states(hass, sensors) == ("2", "3")

    registry = entity_registry(hass)
    renamed = "sensor.renamed_domus_deadline"
    registry.async_update_entity(sensors[0], new_entity_id=renamed)
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    sensors = (renamed, sensors[1])
    assert deadline_entities(hass, entry) == sensors
    assert entity_states(hass, sensors) == ("2", "3")

    fixture.deadline_grants.remove(DEADLINES_FIRST)
    fixture.deadline_grants.add(DEADLINES_ROTATED)
    await entry.runtime_data.async_refresh()
    assert entity_states(hass, sensors) == (STATE_UNAVAILABLE, STATE_UNAVAILABLE)
    rejected = await configure(hass, NATIVE, DEADLINES_FIRST, entry)
    assert rejected["errors"] == {"token": "invalid_auth"}
    rotated = await configure(hass, NATIVE, DEADLINES_ROTATED, entry)
    assert rotated["reason"] == "reconfigure_successful"
    await hass.async_block_till_done()
    assert deadline_entities(hass, entry) == sensors
    assert entity_states(hass, sensors) == ("2", "3")

    coordinator = entry.runtime_data
    coordinator.update_interval = timedelta(seconds=1)
    await coordinator.async_refresh()
    fixture.deadline_tick.clear()
    await asyncio.wait_for(fixture.deadline_tick.wait(), timeout=3)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    before = fixture.deadline_requests
    await asyncio.sleep(1.2)
    assert fixture.deadline_requests == before
    assert all(
        hass.states.get(entity) is None or hass.states.get(entity).state == STATE_UNAVAILABLE
        for entity in sensors
    )
    return entry.entry_id, entry.unique_id, sensors


async def stock_fixtures(hass, fixture):
    rejected = await configure(hass, NATIVE, DEADLINES_FIRST, projection="stock")
    assert rejected["errors"] == {"token": "invalid_auth"}
    first = await configure(hass, NATIVE, STOCK_FIRST, projection="stock")
    assert first["type"] == "create_entry", first.get("errors")
    entry = first["result"]
    await hass.async_block_till_done()
    entity = stock_entity(hass, entry)
    assert entity == "sensor.domus_low_stock_products", entity
    assert_stock_state(hass, entity, "0")
    assert entry.unique_id == f"{NATIVE_UUID}.edge.stock"
    duplicate = await configure(hass, NATIVE, STOCK_FIRST, projection="stock")
    assert duplicate["reason"] == "already_configured"

    for locale, label, name in (
        ("en", "Low-stock product count", "Domus low-stock products"),
        (
            "es",
            "Recuento de productos con existencias bajas",
            "Productos de Domus con existencias bajas",
        ),
    ):
        selector = await async_get_translations(hass, locale, "selector", [DOMAIN])
        assert selector[f"component.{DOMAIN}.selector.projection.options.stock"] == label
        translations = await async_get_translations(hass, locale, "entity", [DOMAIN])
        assert translations[f"component.{DOMAIN}.entity.sensor.low_stock_products.name"] == name

    coordinator = entry.runtime_data
    assert coordinator.update_interval == timedelta(minutes=1)
    for malformed in (
        b'[["low_stock_products",1]]',
        b'{"low_stock_products":',
        b'{"low_stock_products":1,"low_stock_products":2}',
        b'{"low_stock_products":1,"product":"private"}',
        b'{"low_stock_products":true}',
        b'{"low_stock_products":1.5}',
        b'{"low_stock_products":-1}',
        b'{"low_stock_products":9223372036854775808}',
    ):
        fixture.stock_body = malformed
        await coordinator.async_refresh()
        assert_stock_state(hass, entity, STATE_UNAVAILABLE)
    fixture.stock_body = b'{"low_stock_products":27}'
    fixture.stock_status = 503
    await coordinator.async_refresh()
    assert_stock_state(hass, entity, STATE_UNAVAILABLE)
    fixture.stock_status = 200
    await coordinator.async_refresh()
    assert_stock_state(hass, entity, "27")

    fixture.stock_grant = STOCK_ROTATED
    await coordinator.async_refresh()
    assert_stock_state(hass, entity, STATE_UNAVAILABLE)
    rotated = await configure(hass, NATIVE, STOCK_ROTATED, entry)
    assert rotated["reason"] == "reconfigure_successful"
    await hass.async_block_till_done()
    assert stock_entity(hass, entry) == entity
    assert_stock_state(hass, entity, "27")
    return entry.entry_id, entry.unique_id, entity


async def attention_fixtures(hass, fixture):
    form = await configure(hass, NATIVE, STOCK_FIRST, projection="attention")
    rejected = await confirm_attention_visibility(hass, form)
    assert rejected["errors"] == {"token": "invalid_auth"}
    suggested = {
        key.schema: key.description["suggested_value"]
        for key in rejected["data_schema"].schema
        if key.description and "suggested_value" in key.description
    }
    assert suggested == {"projection": "attention", "url": NATIVE}
    assert fixture.attention_requests == 0

    form = await configure(hass, NATIVE, ATTENTION_FIRST, projection="attention")
    assert form["data_schema"]({}) == {"share_attention": False}
    declined = await confirm_attention_visibility(hass, form, share=False)
    assert declined["errors"] == {"share_attention": "confirm_attention_visibility"}
    assert fixture.attention_requests == 0
    accepted = await confirm_attention_visibility(hass, declined)
    assert accepted["type"] == "create_entry", accepted.get("errors")
    assert accepted["title"] == "Domus household attention (edge)"
    entry = accepted["result"]
    await hass.async_block_till_done()
    entity = attention_entity(hass, entry)
    assert entity == "binary_sensor.domus_attention_required", (entity, entry.state)
    assert entry.unique_id == f"{NATIVE_UUID}.edge.attention"
    assert_attention(hass, entity, ())

    for locale, caption, name, audience in (
        (
            "en",
            "Household attention (read-only)",
            "Domus household attention",
            "household administrator",
        ),
        (
            "es",
            "Atención del hogar (solo lectura)",
            "Atención del hogar de Domus",
            "administra el hogar",
        ),
    ):
        selector = await async_get_translations(hass, locale, "selector", [DOMAIN])
        assert selector[f"component.{DOMAIN}.selector.projection.options.attention"] == caption
        labels = await async_get_translations(hass, locale, "entity", [DOMAIN])
        assert labels[f"component.{DOMAIN}.entity.binary_sensor.attention_required.name"] == name
        config = await async_get_translations(hass, locale, "config", [DOMAIN])
        field = f"component.{DOMAIN}.config.step.attention_visibility.data.share_attention"
        assert audience in config[field]

    coordinator = entry.runtime_data
    for body, expected in (
        (b'{"reasons":["overdue_tasks"]}', ("overdue_tasks",)),
        (b'{"reasons":["low_stock_products"]}', ("low_stock_products",)),
        (b'{"reasons":["overdue_tasks","low_stock_products"]}', ATTENTION_REASONS),
        (b'{"reasons":["low_stock_products","overdue_tasks"]}', None),
        (b'{"reasons":["overdue_tasks","overdue_tasks"]}', None),
        (b'{"reasons":["private"]}', None),
        (b'{"reasons":[1]}', None),
        (b'{"reasons":[],"reasons":[]}', None),
        (b'{"reasons":[],"record":"private"}', None),
        (b'{"reasons":', None),
        (b" " * 129, None),
        (b'{"reasons":["overdue_tasks","low_stock_products"]}', ATTENTION_REASONS),
    ):
        fixture.attention_body = body
        await coordinator.async_refresh()
        assert_attention(hass, entity, expected)
    fixture.attention_status = 503
    await coordinator.async_refresh()
    assert_attention(hass, entity, None)
    fixture.attention_status = 200
    await coordinator.async_refresh()
    assert_attention(hass, entity, ATTENTION_REASONS)

    fixture.attention_grants.remove(ATTENTION_FIRST)
    fixture.attention_grants.add(ATTENTION_ROTATED)
    await coordinator.async_refresh()
    assert_attention(hass, entity, None)
    wrong_source = await configure(hass, NATIVE, ATTENTION_DISTINCT, entry)
    assert wrong_source["reason"] == "wrong_source"
    rotated = await configure(hass, NATIVE, ATTENTION_ROTATED, entry)
    assert rotated["reason"] == "reconfigure_successful"
    await hass.async_block_till_done()
    assert attention_entity(hass, entry) == entity
    assert_attention(hass, entity, ATTENTION_REASONS)
    return entry.entry_id, entry.unique_id, entity


async def family_balance_fixtures(hass, fixture):
    form = await configure(hass, NATIVE, FAMILY_POINTS_FIRST, projection=FAMILY_BALANCE_PROJECTION)
    rejected = await confirm_family_visibility(hass, form)
    assert rejected["errors"] == {"token": "invalid_auth"}
    suggested = {
        key.schema: key.description["suggested_value"]
        for key in rejected["data_schema"].schema
        if key.description and "suggested_value" in key.description
    }
    assert suggested == {"projection": FAMILY_BALANCE_PROJECTION, "url": NATIVE}
    assert fixture.family_balance_requests == 0

    form = await configure(hass, NATIVE, FAMILY_BALANCE_FIRST, projection=FAMILY_BALANCE_PROJECTION)
    declined = await confirm_family_visibility(hass, form, share=False)
    assert declined["errors"] == {"share_family_points": "confirm_family_visibility"}
    assert fixture.family_balance_requests == 0
    created = await confirm_family_visibility(hass, declined)
    assert created["type"] == "create_entry", created.get("errors")
    assert created["title"] == "Domus posted Family points balance (edge)"
    entry = created["result"]
    await hass.async_block_till_done()
    entity = family_balance_entity(hass, entry)
    assert entity == "sensor.domus_posted_family_points_balance", entity
    assert entry.unique_id == f"{NATIVE_UUID}.edge.family-points-balance.child.fixture"
    assert_family_points_state(hass, entity, "0")

    for locale, caption, name in (
        ("en", "Posted Family points balance (read-only)", "Domus posted Family points balance"),
        (
            "es",
            "Saldo contabilizado de puntos de Familia (solo lectura)",
            "Saldo contabilizado de puntos de Familia de Domus",
        ),
    ):
        selector = await async_get_translations(hass, locale, "selector", [DOMAIN])
        assert (
            selector[f"component.{DOMAIN}.selector.projection.options.{FAMILY_BALANCE_PROJECTION}"]
            == caption
        )
        labels = await async_get_translations(hass, locale, "entity", [DOMAIN])
        assert labels[f"component.{DOMAIN}.entity.sensor.posted_family_points_balance.name"] == name

    coordinator = entry.runtime_data
    for body, expected in (
        (b'{"posted_minor":175}', "1.75"),
        (b'{"posted_minor":-125}', "-1.25"),
        (b'{"posted_minor":true}', STATE_UNAVAILABLE),
        (b'{"posted_minor":"-125"}', STATE_UNAVAILABLE),
        (b'{"posted_minor":-125,"member":"private"}', STATE_UNAVAILABLE),
        (b'{"posted_minor":-125,"posted_minor":1}', STATE_UNAVAILABLE),
        (b'{"posted_minor":-9223372036854775809}', STATE_UNAVAILABLE),
        (b'{"posted_minor":-125}', "-1.25"),
    ):
        fixture.family_balance_body = body
        await coordinator.async_refresh()
        assert_family_points_state(hass, entity, expected)

    fixture.family_balance_grants.remove(FAMILY_BALANCE_FIRST)
    fixture.family_balance_grants.add(FAMILY_BALANCE_ROTATED)
    await coordinator.async_refresh()
    assert_family_points_state(hass, entity, STATE_UNAVAILABLE)
    rotated = await configure(hass, NATIVE, FAMILY_BALANCE_ROTATED, entry)
    assert rotated["reason"] == "reconfigure_successful"
    await hass.async_block_till_done()
    assert family_balance_entity(hass, entry) == entity
    assert_family_points_state(hass, entity, "-1.25")

    with patch.object(hass.config, "language", "es"):
        form = await configure(
            hass, NATIVE, FAMILY_BALANCE_DISTINCT, projection=FAMILY_BALANCE_PROJECTION
        )
        localized = await confirm_family_visibility(hass, form)
        assert localized["type"] == "create_entry"
        assert localized["title"] == "Saldo contabilizado de puntos de Familia de Domus (edge)"
        await hass.config_entries.async_remove(localized["result"].entry_id)
    return entry.entry_id, entry.unique_id, entity


async def family_points_fixtures(hass, fixture):
    form = await configure(hass, NATIVE, STOCK_FIRST, projection="family-points")
    rejected = await confirm_family_visibility(hass, form)
    assert rejected["errors"] == {"token": "invalid_auth"}
    suggested = {
        key.schema: key.description["suggested_value"]
        for key in rejected["data_schema"].schema
        if key.description and "suggested_value" in key.description
    }
    assert suggested == {"projection": "family-points", "url": NATIVE}
    assert fixture.family_points_requests == 0

    form = await configure(hass, NATIVE, FAMILY_POINTS_FIRST, projection="family-points")
    declined = await confirm_family_visibility(hass, form, share=False)
    assert declined["errors"] == {"share_family_points": "confirm_family_visibility"}
    assert fixture.family_points_requests == 0
    created = await confirm_family_visibility(hass, declined)
    assert created["type"] == "create_entry", created.get("errors")
    assert created["title"] == "Domus weekly Family points (edge)"
    entry = created["result"]
    await hass.async_block_till_done()
    entity = family_points_entity(hass, entry)
    assert entity == "sensor.domus_weekly_family_points"
    assert entry.unique_id == f"{NATIVE_UUID}.edge.family-points.child.fixture"
    assert "share_family_points" not in entry.data
    assert_family_points_state(hass, entity, "0")

    form = await configure(hass, NATIVE, FAMILY_POINTS_FIRST, projection="family-points")
    duplicate = await confirm_family_visibility(hass, form)
    assert duplicate["reason"] == "already_configured"
    changed_member = await configure(hass, NATIVE, FAMILY_POINTS_OTHER, entry)
    assert changed_member["reason"] == "wrong_source"

    for locale, caption, name, confirm in (
        (
            "en",
            "Weekly Family points (read-only)",
            "Domus weekly Family points",
            "Confirm who can see Family points",
        ),
        (
            "es",
            "Puntos semanales de Familia (solo lectura)",
            "Puntos semanales de Familia de Domus",
            "Confirma quién puede ver los puntos de Familia",
        ),
    ):
        selector = await async_get_translations(hass, locale, "selector", [DOMAIN])
        assert selector[f"component.{DOMAIN}.selector.projection.options.family-points"] == caption
        labels = await async_get_translations(hass, locale, "entity", [DOMAIN])
        assert labels[f"component.{DOMAIN}.entity.sensor.weekly_family_points.name"] == name
        options = await async_get_translations(hass, locale, "config", [DOMAIN])
        assert options[f"component.{DOMAIN}.config.step.family_visibility.title"] == confirm

    coordinator = entry.runtime_data
    assert coordinator.update_interval == timedelta(minutes=1)
    for invalid in (
        b'{"earned_minor":"175"}',
        b'{"earned_minor":true}',
        b'{"earned_minor":1.75}',
        b'{"earned_minor":0,"earned_minor":175}',
        b'{"earned_minor":175,"member":"private"}',
        b'{"earned_minor":9223372036854775808}',
    ):
        fixture.family_points_body = invalid
        await coordinator.async_refresh()
        assert_family_points_state(hass, entity, STATE_UNAVAILABLE)
    fixture.family_points_body = b'{"earned_minor":175}'
    fixture.family_points_status = 503
    await coordinator.async_refresh()
    assert_family_points_state(hass, entity, STATE_UNAVAILABLE)
    fixture.family_points_status = 200
    await coordinator.async_refresh()
    assert_family_points_state(hass, entity, "1.75")

    fixture.family_points_grants.remove(FAMILY_POINTS_FIRST)
    fixture.family_points_grants.add(FAMILY_POINTS_ROTATED)
    await coordinator.async_refresh()
    assert_family_points_state(hass, entity, STATE_UNAVAILABLE)
    rotated = await configure(hass, NATIVE, FAMILY_POINTS_ROTATED, entry)
    assert rotated["reason"] == "reconfigure_successful"
    await hass.async_block_till_done()
    assert family_points_entity(hass, entry) == entity
    assert_family_points_state(hass, entity, "1.75")
    return entry.entry_id, entry.unique_id, entity


def shopping_body(rows):
    return json.dumps({"items": rows}).encode()


async def shopping_fixtures(hass, fixture):
    rejected = await configure(hass, NATIVE, STOCK_FIRST, projection="shopping")
    assert rejected["errors"] == {"token": "invalid_auth"}
    first = await configure(hass, NATIVE, SHOPPING_FIRST, projection="shopping")
    assert first["type"] == "create_entry", first.get("errors")
    entry = first["result"]
    await hass.async_block_till_done()
    entity = shopping_entity(hass, entry)
    assert entity == "todo.domus_shopping", entity
    assert entry.unique_id == f"{NATIVE_UUID}.edge.shopping"
    await assert_shopping_items(hass, entity, (), ())
    duplicate = await configure(hass, NATIVE, SHOPPING_FIRST, projection="shopping")
    assert duplicate["reason"] == "already_configured"

    for locale, label, name in (
        ("en", "Shared shopping list (read-only)", "Domus shopping list"),
        (
            "es",
            "Lista de la compra compartida (solo lectura)",
            "Lista de la compra de Domus",
        ),
    ):
        selector = await async_get_translations(hass, locale, "selector", [DOMAIN])
        assert selector[f"component.{DOMAIN}.selector.projection.options.shopping"] == label
        labels = await async_get_translations(hass, locale, "entity", [DOMAIN])
        assert labels[f"component.{DOMAIN}.entity.todo.shopping_list.name"] == name

    coordinator = entry.runtime_data
    assert coordinator.update_interval == timedelta(minutes=1)
    native = hass.data[TODO_COMPONENT].get_entity(entity)
    changes = []
    unsubscribe = native.async_subscribe_updates(changes.append)
    fixture.shopping_body = shopping_body(SHOPPING_ROWS)
    await coordinator.async_refresh()
    uids = tuple(row["uid"] for row in SHOPPING_ROWS)
    await assert_shopping_items(hass, entity, SHOPPING_NAMES, uids)
    assert [item.uid for item in changes[-1]] == list(uids)
    for service, arguments in (
        ("add_item", {"item": "private"}),
        ("update_item", {"item": uids[0], "status": "completed"}),
        ("remove_item", {"item": [uids[0]]}),
    ):
        with suppress(ServiceValidationError):
            await hass.services.async_call(
                "todo", service, arguments, target={"entity_id": entity}, blocking=True
            )
            raise AssertionError(f"A write was accepted by read-only {entity}: {service}")
    await assert_shopping_items(hass, entity, SHOPPING_NAMES, uids)

    fixture.shopping_body = shopping_body(
        [{**SHOPPING_ROWS[0], "quantity": "3"}, *SHOPPING_ROWS[1:]]
    )
    await coordinator.async_refresh()
    await assert_shopping_items(hass, entity, ("Tea filters · ×3", *SHOPPING_NAMES[1:]), uids)

    fixture.shopping_grant = SHOPPING_ROTATED
    await coordinator.async_refresh()
    assert_shopping_unavailable(hass, entity)
    assert changes[-1] is None
    try:
        await shopping_items(hass, entity)
    except HomeAssistantError as error:
        assert "did not match any entities" in str(error)
    else:
        raise AssertionError("A denied shopping list remained available through the read service")
    unsubscribe()
    fixture.shopping_body = shopping_body(SHOPPING_ROWS)

    rotated = await configure(hass, NATIVE, SHOPPING_ROTATED, entry)
    assert rotated["reason"] == "reconfigure_successful"
    await hass.async_block_till_done()
    assert shopping_entity(hass, entry) == entity
    await assert_shopping_items(hass, entity, SHOPPING_NAMES, uids)
    coordinator = entry.runtime_data

    row = SHOPPING_ROWS[0]
    for malformed in (
        b"[]",
        b'{"items":[],"private":"detail"}',
        b'{"items":[],"items":[]}',
        b'{"items":{}}',
        b'{"items":["\xff"]}',
        b"[" * 2000 + b"]" * 2000,
        b" " * 1_048_577,
        shopping_body([row] * 1001),
        shopping_body([[]]),
        shopping_body([{"uid": row["uid"]}]),
        shopping_body([{**row, "quantity": True}]),
        shopping_body([{**row, "uid": "private"}]),
        shopping_body([{**row, "name": " "}]),
        shopping_body([{**row, "name": "x" * 161}]),
        shopping_body([{**row, "name": "private\nname"}]),
        shopping_body([{**row, "name": "\ud800"}]),
        shopping_body([{**row, "quantity": "01"}]),
        shopping_body([{**row, "quantity": "0"}]),
        shopping_body([{**row, "unit": "unknown"}]),
        shopping_body([{**row, "quantity": "0.5"}]),
        shopping_body([row, row]),
    ):
        fixture.shopping_body = malformed
        await coordinator.async_refresh()
        assert_shopping_unavailable(hass, entity)
    fixture.shopping_body = shopping_body(SHOPPING_ROWS)
    fixture.shopping_status = 503
    await coordinator.async_refresh()
    assert_shopping_unavailable(hass, entity)
    fixture.shopping_status = 200
    await coordinator.async_refresh()
    await assert_shopping_items(hass, entity, SHOPPING_NAMES, uids)
    return entry.entry_id, entry.unique_id, entity


async def task_fixtures(hass, fixture):
    rejected = await configure(hass, NATIVE, SHOPPING_FIRST, projection="tasks")
    assert rejected["errors"] == {"token": "invalid_auth"}
    fixture.tasks_body = b"invalid json"
    failed = await configure(hass, NATIVE, TASKS_FIRST, projection="tasks")
    assert failed["errors"] == {"base": "cannot_connect"}
    fixture.tasks_body = shopping_body([])
    first = await configure(hass, NATIVE, TASKS_FIRST, projection="tasks")
    assert first["type"] == "create_entry", first.get("errors")
    assert first["title"] == "Domus open tasks (edge)"
    entry = first["result"]
    await hass.async_block_till_done()
    entity = shopping_entity(hass, entry)
    assert entity == "todo.domus_tasks" and entry.unique_id == f"{NATIVE_UUID}.edge.tasks"
    await assert_shopping_items(hass, entity, (), ())
    assert (await configure(hass, NATIVE, TASKS_FIRST, projection="tasks"))[
        "reason"
    ] == "already_configured"
    assert (await configure(hass, NATIVE, TASKS_OTHER, entry))["reason"] == "wrong_source"
    for language, label, name in (
        ("en", "Open household tasks (read-only)", "Domus open tasks"),
        ("es", "Tareas abiertas del hogar (solo lectura)", "Tareas abiertas de Domus"),
    ):
        selector = await async_get_translations(hass, language, "selector", [DOMAIN])
        assert selector[f"component.{DOMAIN}.selector.projection.options.tasks"] == label
        names = await async_get_translations(hass, language, "entity", [DOMAIN])
        assert names[f"component.{DOMAIN}.entity.todo.open_tasks.name"] == name

    coordinator = entry.runtime_data
    assert coordinator.update_interval == timedelta(minutes=1)
    native = hass.data[TODO_COMPONENT].get_entity(entity)
    changes = []
    unsubscribe = native.async_subscribe_updates(changes.append)
    fixture.tasks_body = shopping_body(TASK_ROWS)
    await coordinator.async_refresh()
    uids = tuple(row["uid"] for row in TASK_ROWS)
    await assert_shopping_items(hass, entity, TASK_NAMES, uids)
    assert [item.uid for item in changes[-1]] == list(uids)
    assert set(hass.states.get(entity).attributes) <= {"friendly_name", "supported_features"}
    before = fixture.tasks_requests
    for service, arguments in (
        ("add_item", {"item": "private"}),
        ("update_item", {"item": uids[0], "status": "completed"}),
        ("remove_item", {"item": [uids[0]]}),
    ):
        with suppress(ServiceValidationError):
            await hass.services.async_call(
                "todo", service, arguments, target={"entity_id": entity}, blocking=True
            )
            raise AssertionError(f"A task write was accepted by {entity}: {service}")
    assert fixture.tasks_requests == before
    await assert_shopping_items(hass, entity, TASK_NAMES, uids)
    fixture.tasks_body = shopping_body(
        [{**TASK_ROWS[0], "title": "Edited title", "state": "available"}, *TASK_ROWS[1:]]
    )
    await coordinator.async_refresh()
    await assert_shopping_items(hass, entity, ("Edited title · Available", *TASK_NAMES[1:]), uids)
    fixture.tasks_body = shopping_body(TASK_ROWS[1:])
    await coordinator.async_refresh()
    await assert_shopping_items(hass, entity, TASK_NAMES[1:], uids[1:])
    fixture.tasks_body = shopping_body(TASK_ROWS)
    await coordinator.async_refresh()
    await assert_shopping_items(hass, entity, TASK_NAMES, uids)

    row = TASK_ROWS[0]
    for malformed in (
        b"not json",
        b"[]",
        b'{"items":[],"private":"detail"}',
        b'{"items":[],"items":[]}',
        b'{"items":{}}',
        b'{"items":["\xff"]}',
        b"[" * 2000 + b"]" * 2000,
        b" " * 1_048_577,
        shopping_body([row] * 1001),
        shopping_body([[]]),
        shopping_body([{"uid": row["uid"]}]),
        shopping_body([{**row, "title": True}]),
        shopping_body([{**row, "uid": "private"}]),
        shopping_body([{**row, "title": " "}]),
        shopping_body([{**row, "title": "x" * 161}]),
        shopping_body([{**row, "title": "private\nname"}]),
        shopping_body([{**row, "title": "private\x7fname"}]),
        shopping_body([{**row, "title": "\ud800"}]),
        shopping_body([{**row, "state": "completed"}]),
        shopping_body([row, row]),
    ):
        fixture.tasks_body = malformed
        await coordinator.async_refresh()
        assert_shopping_unavailable(hass, entity)
        assert changes[-1] is None
    fixture.tasks_body = shopping_body(
        [
            {"uid": f"{index:064x}", "title": f"Task {index}", "state": "available"}
            for index in range(1000)
        ]
    )
    await coordinator.async_refresh()
    assert hass.states.get(entity).state == "1000"
    assert len(await shopping_items(hass, entity)) == 1000
    fixture.tasks_grants.remove(TASKS_FIRST)
    fixture.tasks_grants.add(TASKS_ROTATED)
    await coordinator.async_refresh()
    assert_shopping_unavailable(hass, entity)
    try:
        await shopping_items(hass, entity)
    except HomeAssistantError as error:
        assert "did not match any entities" in str(error)
    else:
        raise AssertionError("Revoked task details remained available")
    unsubscribe()
    fixture.tasks_body = shopping_body(TASK_ROWS)
    rotated = await configure(hass, NATIVE, TASKS_ROTATED, entry)
    assert rotated["reason"] == "reconfigure_successful"
    await hass.async_block_till_done()
    assert shopping_entity(hass, entry) == entity
    await assert_shopping_items(hass, entity, TASK_NAMES, uids)
    coordinator = entry.runtime_data
    fixture.tasks_status = 503
    await coordinator.async_refresh()
    assert_shopping_unavailable(hass, entity)
    fixture.tasks_status = 200
    await coordinator.async_refresh()
    await assert_shopping_items(hass, entity, TASK_NAMES, uids)
    coordinator.update_interval = timedelta(seconds=1)
    await coordinator.async_refresh()
    fixture.tasks_tick.clear()
    await asyncio.wait_for(fixture.tasks_tick.wait(), timeout=3)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    before = fixture.tasks_requests
    await asyncio.sleep(1.2)
    assert fixture.tasks_requests == before
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    await assert_shopping_items(hass, entity, TASK_NAMES, uids)
    return entry.entry_id, entry.unique_id, entity


async def verify_sensor_restart(
    config,
    entry_id,
    identity,
    due,
    overdue,
    stock_entry,
    stock_identity,
    stock_id,
    family_points_entry,
    family_points_identity,
    family_points_id,
    family_balance_entry,
    family_balance_identity,
    family_balance_id,
    attention_entry,
    attention_identity,
    attention_id,
    shopping_entry,
    shopping_identity,
    shopping_id,
    tasks_entry,
    tasks_identity,
    tasks_id,
    history_entry,
    history_identity,
    history_id,
):
    async with core(config, language="es") as restarted:
        await restarted.async_block_till_done()
        history = restarted.config_entries.async_get_entry(history_entry)
        assert history.unique_id == history_identity and entity_id(restarted, history) == history_id
        assert restarted.states.get(history_id).state == "off"
        assert await restarted.config_entries.async_unload(history_entry)
        form = await configure(restarted, NATIVE, HISTORY_OTHER, projection=HISTORY)
        spanish_history = await confirm_history_visibility(restarted, form)
        assert spanish_history["type"] == "create_entry"
        assert spanish_history["title"] == "Historial de realizaciones de Domus (edge)"
        await restarted.async_block_till_done()
        assert await restarted.config_entries.async_unload(spanish_history["result"].entry_id)
        restored = restarted.config_entries.async_get_entry(entry_id)
        assert restored.unique_id == identity
        assert deadline_entities(restarted, restored) == (due, overdue)
        assert entity_states(restarted, (due, overdue)) == ("2", "3")
        stock = restarted.config_entries.async_get_entry(stock_entry)
        assert stock.unique_id == stock_identity
        assert stock_entity(restarted, stock) == stock_id
        assert_stock_state(restarted, stock_id, "27")
        assert await restarted.config_entries.async_unload(stock_entry)
        family_points = restarted.config_entries.async_get_entry(family_points_entry)
        assert family_points.unique_id == family_points_identity
        assert family_points_entity(restarted, family_points) == family_points_id
        assert_family_points_state(restarted, family_points_id, "1.75")
        assert await restarted.config_entries.async_unload(family_points_entry)
        form = await configure(
            restarted, NATIVE, FAMILY_POINTS_DISTINCT, projection="family-points"
        )
        spanish_family_points = await confirm_family_visibility(restarted, form)
        assert spanish_family_points["type"] == "create_entry"
        assert spanish_family_points["title"] == "Puntos semanales de Familia de Domus (edge)"
        await restarted.async_block_till_done()
        assert await restarted.config_entries.async_unload(spanish_family_points["result"].entry_id)
        family_balance = restarted.config_entries.async_get_entry(family_balance_entry)
        assert family_balance.unique_id == family_balance_identity
        assert family_balance_entity(restarted, family_balance) == family_balance_id
        assert_family_points_state(restarted, family_balance_id, "-1.25")
        assert await restarted.config_entries.async_unload(family_balance_entry)
        form = await configure(
            restarted, NATIVE, FAMILY_BALANCE_DISTINCT, projection=FAMILY_BALANCE_PROJECTION
        )
        spanish_balance = await confirm_family_visibility(restarted, form)
        assert spanish_balance["type"] == "create_entry"
        assert (
            spanish_balance["title"] == "Saldo contabilizado de puntos de Familia de Domus (edge)"
        )
        await restarted.async_block_till_done()
        assert await restarted.config_entries.async_unload(spanish_balance["result"].entry_id)
        attention = restarted.config_entries.async_get_entry(attention_entry)
        assert attention.unique_id == attention_identity
        assert attention_entity(restarted, attention) == attention_id
        assert_attention(restarted, attention_id, ATTENTION_REASONS)
        assert await restarted.config_entries.async_unload(attention_entry)
        form = await configure(restarted, NATIVE, ATTENTION_DISTINCT, projection="attention")
        spanish_attention = await confirm_attention_visibility(restarted, form)
        assert spanish_attention["type"] == "create_entry"
        assert spanish_attention["title"] == "Atención del hogar de Domus (edge)"
        await restarted.async_block_till_done()
        assert await restarted.config_entries.async_unload(spanish_attention["result"].entry_id)
        shopping = restarted.config_entries.async_get_entry(shopping_entry)
        assert shopping.unique_id == shopping_identity
        assert shopping_entity(restarted, shopping) == shopping_id
        await assert_shopping_items(
            restarted, shopping_id, SHOPPING_NAMES_ES, tuple(row["uid"] for row in SHOPPING_ROWS)
        )
        assert await restarted.config_entries.async_unload(shopping_entry)
        tasks = restarted.config_entries.async_get_entry(tasks_entry)
        assert tasks.unique_id == tasks_identity
        assert shopping_entity(restarted, tasks) == tasks_id
        await assert_shopping_items(
            restarted, tasks_id, TASK_NAMES_ES, tuple(row["uid"] for row in TASK_ROWS)
        )
        assert await restarted.config_entries.async_unload(tasks_entry)
        spanish = await configure(restarted, NATIVE, TASKS_OTHER, projection="tasks")
        assert spanish["type"] == "create_entry", spanish.get("errors")
        assert spanish["title"] == "Tareas abiertas de Domus (edge)"
        await restarted.async_block_till_done()
        await assert_shopping_items(
            restarted,
            shopping_entity(restarted, spanish["result"]),
            TASK_NAMES_ES,
            tuple(row["uid"] for row in TASK_ROWS),
        )
        assert await restarted.config_entries.async_unload(spanish["result"].entry_id)


class suppress_expected_unavailable:
    def __enter__(self):
        return self

    def __exit__(self, kind, _value, _traceback):
        if kind is None:
            raise AssertionError("An incomplete read returned a calendar")
        return issubclass(kind, HomeAssistantError)


async def live():
    """Read materialized work through Core from isolated owned installations."""
    targets = json.loads(os.environ["DOMUS_CALENDAR_TARGETS"])
    assert {target["label"] for target in targets} == {
        "native edge",
        "native stable",
        "standalone edge",
        "standalone stable",
    }
    async with core() as hass:
        session = async_get_clientsession(hass)
        try:
            async with session.get("https://untrusted.domus.fixture:8443"):
                raise AssertionError("Core accepted a certificate for the wrong host")
        except ClientConnectorCertificateError:
            pass
        now = dt_util.now()
        entries, deadline_entries, stock_entries, shopping_entries, task_entries, family_entries = (
            [],
            [],
            [],
            [],
            [],
            [],
        )
        balance_entries = []
        attention_entries = []
        history_entries = []
        identities, item_ids = set(), set()
        for target in targets:
            url, token, label = target["url"], target["token"], target["label"]
            other_channel = "stable" if label.endswith(" edge") else "edge"
            foreign = next(
                value["token"]
                for value in targets
                if value["label"] == f"{label.split()[0]} {other_channel}"
            )
            async with session.get(
                url + PATH, headers={"Authorization": f"Bearer {foreign}"}
            ) as denied:
                assert denied.status == 401
            result = await configure(hass, url, token)
            assert result["type"] == "create_entry", result.get("errors")
            entry = result["result"]
            entries.append(entry)
            assert entry.unique_id not in identities
            identities.add(entry.unique_id)
            await hass.async_block_till_done()
            entity = entity_id(hass, entry)
            async with session.get(
                url + HISTORY_PATH, headers={"Authorization": f"Bearer {token}"}
            ) as denied:
                assert denied.status == 401
            async with session.get(
                url + PATH, headers={"Authorization": f"Bearer {target['history']}"}
            ) as denied:
                assert denied.status == 401
            form = await configure(hass, url, target["history"], projection=HISTORY)
            history = await confirm_history_visibility(hass, form)
            assert history["type"] == "create_entry", history.get("errors")
            history_entry = history["result"]
            history_entries.append(history_entry)
            assert history_entry.unique_id not in identities
            identities.add(history_entry.unique_id)
            await hass.async_block_till_done()
            history_id = entity_id(hass, history_entry)
            past = now - timedelta(days=1)
            (performed,) = await native_events(hass, history_id, past, now + timedelta(minutes=1))
            assert performed["uid"].startswith("performed:") and not performed["all_day"]
            assert performed["summary"] == "Weekly points fixture"
            performed_time = datetime.fromisoformat(performed["start"])
            assert past <= performed_time <= now
            assert datetime.fromisoformat(performed["end"]) - performed_time == timedelta(minutes=1)
            assert await events(hass, history_id, past - timedelta(days=1), past) == []
            async with session.get(
                url + DEADLINES_PATH, headers={"Authorization": f"Bearer {token}"}
            ) as denied:
                assert denied.status == 401
            deadlines = await configure(hass, url, target["deadline"], projection="deadlines")
            assert deadlines["type"] == "create_entry", deadlines.get("errors")
            deadline_entry = deadlines["result"]
            deadline_entries.append(deadline_entry)
            assert deadline_entry.unique_id not in identities
            identities.add(deadline_entry.unique_id)
            await hass.async_block_till_done()
            assert entity_states(hass, deadline_entities(hass, deadline_entry)) == ("0", "1")
            async with session.get(
                url + STOCK_PATH, headers={"Authorization": f"Bearer {target['deadline']}"}
            ) as denied:
                assert denied.status == 401
            stock = await configure(hass, url, target["stock"], projection="stock")
            assert stock["type"] == "create_entry", stock.get("errors")
            stock_entry = stock["result"]
            stock_entries.append(stock_entry)
            assert stock_entry.unique_id not in identities
            identities.add(stock_entry.unique_id)
            await hass.async_block_till_done()
            assert_stock_state(hass, stock_entity(hass, stock_entry), "1")
            async with session.get(
                url + FAMILY_POINTS_PATH, headers={"Authorization": f"Bearer {target['stock']}"}
            ) as denied:
                assert denied.status == 401
            form = await configure(hass, url, target["family_points"], projection="family-points")
            family = await confirm_family_visibility(hass, form)
            assert family["type"] == "create_entry", family.get("errors")
            family_entry = family["result"]
            family_entries.append(family_entry)
            assert family_entry.unique_id not in identities
            identities.add(family_entry.unique_id)
            await hass.async_block_till_done()
            assert_family_points_state(hass, family_points_entity(hass, family_entry), "1.75")
            weekly_header = {"Authorization": f"Bearer {target['family_points']}"}
            async with session.get(url + FAMILY_BALANCE_PATH, headers=weekly_header) as denied:
                assert denied.status == 401
            form = await configure(
                hass, url, target["family_balance"], projection=FAMILY_BALANCE_PROJECTION
            )
            balance = await confirm_family_visibility(hass, form)
            assert balance["type"] == "create_entry", balance.get("errors")
            balance_entry = balance["result"]
            balance_entries.append(balance_entry)
            assert balance_entry.unique_id not in identities
            identities.add(balance_entry.unique_id)
            await hass.async_block_till_done()
            assert_family_points_state(hass, family_balance_entity(hass, balance_entry), "1.75")
            async with session.get(
                url + ATTENTION_PATH, headers={"Authorization": f"Bearer {target['stock']}"}
            ) as denied:
                assert denied.status == 401
            form = await configure(hass, url, target["attention"], projection="attention")
            attention = await confirm_attention_visibility(hass, form)
            assert attention["type"] == "create_entry", attention.get("errors")
            attention_entry = attention["result"]
            attention_entries.append(attention_entry)
            assert attention_entry.unique_id not in identities
            identities.add(attention_entry.unique_id)
            await hass.async_block_till_done()
            assert_attention(hass, attention_entity(hass, attention_entry), ATTENTION_REASONS)
            async with session.get(
                url + SHOPPING_PATH, headers={"Authorization": f"Bearer {target['stock']}"}
            ) as denied:
                assert denied.status == 401
            shopping = await configure(hass, url, target["shopping"], projection="shopping")
            assert shopping["type"] == "create_entry", shopping.get("errors")
            shopping_entry = shopping["result"]
            shopping_entries.append(shopping_entry)
            assert shopping_entry.unique_id not in identities
            identities.add(shopping_entry.unique_id)
            await hass.async_block_till_done()
            todo = shopping_entity(hass, shopping_entry)
            items = await shopping_items(hass, todo)
            assert len(items) == 1
            uid = items[0]["uid"]
            assert len(uid) == 64 and uid not in item_ids
            item_ids.add(uid)
            await assert_shopping_items(hass, todo, (f"{label} private product · ×3",), (uid,))
            for _ in range(20):
                display = await events(hass, entity, now, now + timedelta(days=3))
                if any(item["summary"] == f"{label} plan" for item in display):
                    break
                await asyncio.sleep(0.1)
            else:
                raise AssertionError(f"{label} did not materialize the planned task")
            native = await native_events(hass, entity, now, now + timedelta(days=3))
            assert {item["summary"] for item in native} == {f"{label} deadline", f"{label} plan"}
            assert {item["summary"] for item in display} == {f"{label} deadline", f"{label} plan"}
            assert len(native) == len(display) == 3
            due = next(item for item in native if item["summary"].endswith(" deadline"))
            scheduled = [item for item in native if item["summary"].endswith(" plan")]
            assert {item["uid"].split(":")[0] for item in scheduled} == {"planned", "due"}
            assert all(item["all_day"] for item in scheduled)
            assert due["uid"].startswith("due:") and not due["all_day"]
            assert datetime.fromisoformat(due["end"]) - datetime.fromisoformat(
                due["start"]
            ) == timedelta(minutes=1)
            async with session.get(
                url + TASKS_PATH, headers={"Authorization": f"Bearer {target['shopping']}"}
            ) as denied:
                assert denied.status == 401
            tasks = await configure(hass, url, target["tasks"], projection="tasks")
            assert tasks["type"] == "create_entry", tasks.get("errors")
            task_entry = tasks["result"]
            task_entries.append(task_entry)
            assert task_entry.unique_id not in identities
            identities.add(task_entry.unique_id)
            await hass.async_block_till_done()
            todo = shopping_entity(hass, task_entry)
            items = await shopping_items(hass, todo)
            assert len(items) == 4
            assert sorted(item["summary"] for item in items) == sorted(
                [*[f"{label} deadline · Available"] * 3, f"{label} plan · Available"]
            )
            for item in items:
                assert len(item["uid"]) == 64 and item["uid"] not in item_ids
                item_ids.add(item["uid"])
                assert item["status"] == "needs_action"
            assert not hass.states.get(todo).attributes.get("supported_features", 0)
        assert len({entity_id(hass, entry) for entry in entries}) == len(targets)
        assert (
            len({entity for entry in deadline_entries for entity in deadline_entities(hass, entry)})
            == 8
        )
        assert len({stock_entity(hass, entry) for entry in stock_entries}) == len(targets)
        assert len({shopping_entity(hass, entry) for entry in shopping_entries}) == len(targets)
        assert len({shopping_entity(hass, entry) for entry in task_entries}) == len(targets)
        assert len({family_points_entity(hass, entry) for entry in family_entries}) == len(targets)
        assert len({family_balance_entity(hass, entry) for entry in balance_entries}) == len(
            targets
        )
        assert len({attention_entity(hass, entry) for entry in attention_entries}) == len(targets)
        assert len({entity_id(hass, entry) for entry in history_entries}) == len(targets)
        for entry in (
            entries
            + history_entries
            + deadline_entries
            + stock_entries
            + shopping_entries
            + task_entries
            + family_entries
            + balance_entries
            + attention_entries
        ):
            assert await hass.config_entries.async_unload(entry.entry_id)


async def live_attention_lifecycle(url, instance):
    coordination = Path("/coord")
    token = f"{instance}.edge.attention.{'8' * 64}"
    replacement = f"{instance}.edge.attention.{'7' * 64}"
    wrong = f"{instance}.edge.stock.{'f' * 64}"

    async def ready(stage):
        async with asyncio.timeout(90):
            while not (coordination / f"{stage}.ready").exists():
                await asyncio.sleep(0.1)

    async with core(language="es") as hass:
        session = async_get_clientsession(hass)
        async with session.get(
            url + ATTENTION_PATH, headers={"Authorization": f"Bearer {wrong}"}
        ) as denied:
            assert denied.status == 401
        form = await configure(hass, url, token, projection="attention")
        declined = await confirm_attention_visibility(hass, form, share=False)
        assert declined["errors"] == {"share_attention": "confirm_attention_visibility"}
        created = await confirm_attention_visibility(hass, declined)
        assert created["type"] == "create_entry", created.get("errors")
        assert created["title"] == "Atención del hogar de Domus (edge)"
        entry = created["result"]
        identity = entry.unique_id
        await hass.async_block_till_done()
        entity = attention_entity(hass, entry)
        assert entity == "binary_sensor.domus_attention_required"
        assert_attention(hass, entity, ATTENTION_REASONS)
        (coordination / "both.checked").touch()
        for stage, expected in (
            ("close", ("low_stock_products",)),
            ("restock", ()),
            ("overdue", ("overdue_tasks",)),
            ("stopped", None),
        ):
            await ready(stage)
            await entry.runtime_data.async_refresh()
            assert_attention(hass, entity, expected)
            (coordination / f"{stage}.checked").touch()
        await ready("rotated")
        async with session.get(
            url + ATTENTION_PATH, headers={"Authorization": f"Bearer {token}"}
        ) as denied:
            assert denied.status == 401
        restored = await configure(hass, url, replacement, entry)
        assert restored["reason"] == "reconfigure_successful"
        await hass.async_block_till_done()
        assert entry.unique_id == identity and attention_entity(hass, entry) == entity
        assert_attention(hass, entity, ("overdue_tasks",))
        assert await hass.config_entries.async_unload(entry.entry_id)
        (coordination / "rotated.checked").touch()


if __name__ == "__main__":
    assert __version__ == "2026.10.4", __version__
    if len(sys.argv) > 1 and sys.argv[1] == "attention-lifecycle":
        asyncio.run(live_attention_lifecycle(*sys.argv[2:]))
    elif len(sys.argv) > 1:
        assert sys.argv[1] == "restart-sensors"
        asyncio.run(verify_sensor_restart(*sys.argv[2:]))
    else:
        asyncio.run(live() if "DOMUS_CALENDAR_TARGETS" in os.environ else fixtures())
    print("Home Assistant native calendar acceptance passed")
