"""A calendar-only installation boundary, separate from human and Ingress routes."""

from dataclasses import dataclass
from datetime import date
from typing import Annotated, Literal

from fastapi import FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Scope

from domus.application.calendar_queries import CalendarPage, CalendarQueries
from domus.application.ha_calendar_projection import (
    HACalendarPage,
    HACompletionHistory,
    ha_calendar_projection,
    ha_completion_history,
)
from domus.domain.calendar_values import CalendarFilters, CalendarKind, CalendarRange
from domus.domain.errors import DomusError, InvalidInput
from domus.domain.storage import Installation
from domus.entrypoints.bounded_http import BoundedHTTP
from domus.entrypoints.calendar_http import LocalDate
from domus.entrypoints.ha_projection_http import NO_STORE, PROJECTION_PORT, projection_error
from domus.entrypoints.task_dto import PageQuery

CALENDAR_PATH = "/api/v1/ha/calendar"
CALENDAR_PORT = PROJECTION_PORT
CALENDAR_DIGEST_ENV = "DOMUS_HA_CALENDAR_DIGEST"
HISTORY_PATH = "/api/v1/ha/completion-history"
HISTORY_DIGEST_ENV = "DOMUS_HA_COMPLETION_HISTORY_DIGEST"
HISTORY_GRANT_PREFIX = "completion-history."


class _CalendarRangeQuery(PageQuery):
    start: LocalDate
    end: LocalDate

    def period(self) -> CalendarRange:
        start, end = date.fromisoformat(self.start), date.fromisoformat(self.end)
        if (end - start).days > 90:
            raise InvalidInput("invalid_calendar_range")
        return CalendarRange(start, end)


class _CalendarQuery(_CalendarRangeQuery):
    kind: Literal["planned", "due"]


class _HistoryQuery(_CalendarRangeQuery):
    kind: Literal["performed"]


@dataclass(frozen=True, slots=True)
class _HistorySourcePage:
    instance_id: str
    channel: str
    projection: HACompletionHistory


@dataclass(frozen=True, slots=True)
class _SourcePage:
    instance_id: str
    channel: str
    projection: HACalendarPage


def _validate(scope: Scope) -> None:
    if len(scope["query_string"]) > 2048 or len(scope["headers"]) > 32:
        raise InvalidInput("invalid_calendar_request")
    keys = [key for key, _ in Request(scope).query_params.multi_items()]
    if len(keys) != len(set(keys)):
        raise InvalidInput("invalid_calendar_request")


def _api() -> FastAPI:
    api = FastAPI(openapi_url=None, docs_url=None, redoc_url=None, redirect_slashes=False)

    @api.exception_handler(RequestValidationError)
    @api.exception_handler(InvalidInput)
    @api.exception_handler(ValueError)
    async def invalid(_request: Request, _error_detail: Exception) -> JSONResponse:
        return projection_error(422, "invalid_request")

    @api.exception_handler(DomusError)
    async def unavailable(_request: Request, _error_detail: DomusError) -> JSONResponse:
        return projection_error(503, "calendar_unavailable")

    return api


def _page(query_service: CalendarQueries, query: _CalendarQuery | _HistoryQuery) -> CalendarPage:
    return query_service.page(
        query.period(),
        CalendarFilters(CalendarKind(query.kind)),
        limit=query.limit,
        cursor=query.cursor,
    )


def calendar_api(query_service: CalendarQueries, installation: Installation) -> ASGIApp:
    api = _api()

    @api.get(CALENDAR_PATH, response_model=_SourcePage)
    def read(query: Annotated[_CalendarQuery, Query()]) -> _SourcePage:
        return _SourcePage(
            installation.instance_id,
            installation.channel,
            ha_calendar_projection(_page(query_service, query)),
        )

    return BoundedHTTP(api, _validate, lambda: "", projection_error, NO_STORE)


def completion_history_api(query_service: CalendarQueries, installation: Installation) -> ASGIApp:
    api = _api()

    @api.get(HISTORY_PATH, response_model=_HistorySourcePage)
    def read(query: Annotated[_HistoryQuery, Query()]) -> _HistorySourcePage:
        return _HistorySourcePage(
            installation.instance_id,
            installation.channel,
            ha_completion_history(_page(query_service, query)),
        )

    return BoundedHTTP(api, _validate, lambda: "", projection_error, NO_STORE)
