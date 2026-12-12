"""Expose the bounded read-only reasons for the Home Assistant attention sensor."""

from fastapi import FastAPI
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Scope

from domus.application.ha_attention import AttentionSnapshot, InstallationAttention
from domus.domain.errors import DomusError, InvalidInput
from domus.entrypoints.bounded_http import BoundedHTTP
from domus.entrypoints.ha_projection_http import NO_STORE, projection_error

ATTENTION_PATH = "/api/v1/ha/attention"
ATTENTION_DIGEST_ENV = "DOMUS_HA_ATTENTION_DIGEST"
ATTENTION_GRANT_PREFIX = "attention."


def _validate(scope: Scope) -> None:
    if scope["query_string"] or len(scope["headers"]) > 32:
        raise InvalidInput("invalid_attention_request")


def attention_api(query: InstallationAttention) -> ASGIApp:
    api = FastAPI(openapi_url=None, docs_url=None, redoc_url=None, redirect_slashes=False)

    @api.get(ATTENTION_PATH, response_model=AttentionSnapshot)
    def read() -> AttentionSnapshot | JSONResponse:
        try:
            return query.read()
        except DomusError:
            return projection_error(503, "attention_unavailable")

    return BoundedHTTP(api, _validate, lambda: "", projection_error, NO_STORE)
