"""Expose scoped weekly earnings and posted balances to Home Assistant."""

from dataclasses import dataclass, field

from fastapi import FastAPI
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Scope

from domus.application.family_queries import (
    InstallationFamilyBalance,
    InstallationFamilyPoints,
    PostedFamilyBalance,
    WeeklyFamilyPoints,
)
from domus.domain.errors import DomusError, InvalidInput
from domus.domain.storage import validate_identifier
from domus.entrypoints.bounded_http import BoundedHTTP
from domus.entrypoints.ha_projection_http import NO_STORE, projection_error, validate_digest

FAMILY_POINTS_PATH = "/api/v1/ha/family-weekly-points"
FAMILY_POINTS_MEMBER_ENV = "DOMUS_HA_FAMILY_POINTS_MEMBER"
FAMILY_POINTS_DIGEST_ENV = "DOMUS_HA_FAMILY_POINTS_DIGEST"
FAMILY_BALANCE_PATH = "/api/v1/ha/family-points-balance"
FAMILY_BALANCE_MEMBER_ENV = "DOMUS_HA_FAMILY_BALANCE_MEMBER"
FAMILY_BALANCE_DIGEST_ENV = "DOMUS_HA_FAMILY_BALANCE_DIGEST"


@dataclass(frozen=True, slots=True)
class FamilyPointsGrant:
    member_id: str
    digest: str = field(repr=False)

    def __post_init__(self) -> None:
        validate_identifier(self.member_id)
        validate_digest(self.digest, "invalid_ha_family_points_digest")

    @classmethod
    def optional(cls, member_id: str | None, digest: str | None) -> FamilyPointsGrant | None:
        if member_id is None and digest is None:
            return None
        if member_id is None or digest is None:
            raise InvalidInput("incomplete_ha_family_points_grant")
        return cls(member_id, digest)

    @property
    def scope_prefix(self) -> str:
        return f"family-points.{self.member_id}."


def _validate(scope: Scope) -> None:
    if scope["query_string"] or len(scope["headers"]) > 32:
        raise InvalidInput("invalid_family_points_request")


def family_points_api(query: InstallationFamilyPoints) -> ASGIApp:
    api = FastAPI(openapi_url=None, docs_url=None, redoc_url=None, redirect_slashes=False)

    @api.get(FAMILY_POINTS_PATH, response_model=WeeklyFamilyPoints)
    def read() -> WeeklyFamilyPoints | JSONResponse:
        try:
            return query.read()
        except DomusError:
            return projection_error(503, "family_points_unavailable")

    return BoundedHTTP(api, _validate, lambda: "", projection_error, NO_STORE)


def family_balance_api(query: InstallationFamilyBalance) -> ASGIApp:
    api = FastAPI(openapi_url=None, docs_url=None, redoc_url=None, redirect_slashes=False)

    @api.get(FAMILY_BALANCE_PATH, response_model=PostedFamilyBalance)
    def read() -> PostedFamilyBalance | JSONResponse:
        try:
            return query.read()
        except DomusError:
            return projection_error(503, "family_balance_unavailable")

    return BoundedHTTP(api, _validate, lambda: "", projection_error, NO_STORE)
