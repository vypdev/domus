"""Fetch small integer aggregates over a purpose-bound installation grant."""

import json
import re
from typing import Literal

from aiohttp import ClientSession

from .connection import ProjectionUnavailable, bearer_source, connection_origin, read_projection

DEADLINES = "deadlines"
STOCK = "stock"
FAMILY_POINTS = "family-points"
FAMILY_BALANCE = "family-points-balance"
FAMILY_PROJECTIONS = frozenset((FAMILY_POINTS, FAMILY_BALANCE))
type CountPurpose = Literal["deadlines", "stock", "family-points", "family-points-balance"]

_PATHS = {
    DEADLINES: "/api/v1/ha/task-deadlines",
    STOCK: "/api/v1/ha/low-stock-products",
    FAMILY_POINTS: "/api/v1/ha/family-weekly-points",
    FAMILY_BALANCE: "/api/v1/ha/family-points-balance",
}
_FIELDS = {
    DEADLINES: {"due_today", "overdue"},
    STOCK: {"low_stock_products"},
    FAMILY_POINTS: {"earned_minor"},
    FAMILY_BALANCE: {"posted_minor"},
}
_MAX_BODY_BYTES = 128
_MAX_COUNT = (1 << 63) - 1


def _counts(body: bytearray, expected: set[str], minimum: int) -> dict[str, int]:
    if not body.lstrip().startswith(b"{"):
        raise ProjectionUnavailable
    fields = json.loads(body, object_pairs_hook=tuple)
    if not isinstance(fields, tuple) or len(fields) != len(expected):
        raise ProjectionUnavailable
    values = dict(fields)
    if set(values) != expected:
        raise ProjectionUnavailable
    if any(
        type(value) is not int or not minimum <= value <= _MAX_COUNT for value in values.values()
    ):
        raise ProjectionUnavailable
    return values


class CountClient:
    def __init__(self, session: ClientSession, url: str, token: str, purpose: CountPurpose) -> None:
        family = purpose in FAMILY_PROJECTIONS
        member = r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}\." if family else ""
        pattern = re.compile(
            rf"([0-9a-f-]{{36}})\.(stable|edge)\.{purpose}\.{member}[0-9a-f]{{64}}"
        )
        _, self.channel = bearer_source(token, pattern)
        self.identity = token.rsplit(".", 1)[0]
        self.url = connection_origin(url, self.channel)
        self._endpoint = self.url.with_path(_PATHS[purpose])
        self._fields = _FIELDS[purpose]
        self._minimum = -(1 << 63) if family else 0
        self._authorization = f"Bearer {token}"
        self._session = session

    async def read(self) -> dict[str, int]:
        body = await read_projection(
            self._session, self._endpoint, self._authorization, byte_limit=_MAX_BODY_BYTES
        )
        try:
            return _counts(body, self._fields, self._minimum)
        except ValueError, RecursionError:
            raise ProjectionUnavailable from None
