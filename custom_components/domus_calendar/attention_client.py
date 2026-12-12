"""Read bounded attention reasons from one Domus installation."""

import re

from aiohttp import ClientSession

from .connection import (
    ProjectionUnavailable,
    bearer_source,
    connection_origin,
    projection_items,
    read_projection,
)

ATTENTION = "attention"
ATTENTION_TITLE = "Domus household attention"
_PATH = "/api/v1/ha/attention"
_TOKEN = re.compile(r"([0-9a-f-]{36})\.(stable|edge)\.attention\.[0-9a-f]{64}")
_REASONS = ("overdue_tasks", "low_stock_products")
_MAX_BODY_BYTES = 128


class AttentionClient:
    def __init__(self, session: ClientSession, url: str, token: str) -> None:
        instance, self.channel = bearer_source(token, _TOKEN)
        self.identity = f"{instance}.{self.channel}.{ATTENTION}"
        self.url = connection_origin(url, self.channel)
        self._endpoint = self.url.with_path(_PATH)
        self._authorization = f"Bearer {token}"
        self._session = session

    async def read(self) -> tuple[str, ...]:
        body = await read_projection(
            self._session, self._endpoint, self._authorization, byte_limit=_MAX_BODY_BYTES
        )
        try:
            incoming = projection_items(body, item_limit=len(_REASONS), field="reasons")
        except ValueError, RecursionError:
            raise ProjectionUnavailable from None
        ordered = tuple(code for code in _REASONS if code in incoming)
        if tuple(incoming) != ordered:
            raise ProjectionUnavailable
        return ordered
