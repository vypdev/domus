"""Persist list identities, names and the household's automatic destination."""

import sqlite3
from dataclasses import dataclass

from domus.domain.errors import Conflict, InvalidInput, StorageFailure
from domus.domain.shopping_lists import (
    MAX_LIST_LABEL,
    NamedShoppingList,
    default_shopping_list_id,
    shopping_list_label_key,
)
from domus.domain.storage import Installation

SHOPPING_NAMED_LIST_TABLE = "shopping_lists"
SHOPPING_NAMED_LIST_STATEMENTS = (
    "CREATE TABLE shopping_lists(position INTEGER PRIMARY KEY, "
    "household_id TEXT NOT NULL REFERENCES households(household_id), list_id TEXT NOT NULL, "
    f"label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND {MAX_LIST_LABEL}), "
    "label_key TEXT NOT NULL CHECK(length(label_key)>0), "
    "revision INTEGER NOT NULL CHECK(revision>0), "
    "created_at INTEGER NOT NULL CHECK(created_at>=0), "
    "is_default INTEGER NOT NULL CHECK(is_default IN (0,1)), "
    "UNIQUE(household_id,list_id), UNIQUE(household_id,label_key)) STRICT",
    "CREATE UNIQUE INDEX shopping_lists_default ON shopping_lists(household_id) WHERE is_default=1",
    "CREATE INDEX shopping_lists_order ON shopping_lists(household_id,position)",
)


def _named_list(row: sqlite3.Row) -> NamedShoppingList:
    if row["is_default"] not in (0, 1):
        raise StorageFailure("invalid_shopping_list_record")
    try:
        value = NamedShoppingList(
            row["list_id"],
            row["label"],
            row["revision"],
            row["created_at"],
            bool(row["is_default"]),
        )
        if row["label_key"] != shopping_list_label_key(value.label):
            raise StorageFailure("invalid_shopping_list_record")
    except InvalidInput:
        raise StorageFailure("invalid_shopping_list_record") from None
    return value


@dataclass
class SQLiteShoppingLists:
    connection: sqlite3.Connection

    def get(self, home: str, list_id: str) -> NamedShoppingList | None:
        row = self.connection.execute(
            "SELECT * FROM shopping_lists WHERE household_id=? AND list_id=?", (home, list_id)
        ).fetchone()
        return None if row is None else _named_list(row)

    def default(self, home: str) -> NamedShoppingList:
        row = self.connection.execute(
            "SELECT * FROM shopping_lists WHERE household_id=? AND is_default=1", (home,)
        ).fetchone()
        if row is None:
            raise StorageFailure("shopping_default_list_missing")
        return _named_list(row)

    def page(self, home: str, after: int, limit: int) -> tuple[tuple[int, NamedShoppingList], ...]:
        return tuple(
            (row["position"], _named_list(row))
            for row in self.connection.execute(
                "SELECT * FROM shopping_lists WHERE household_id=? AND position>? "
                "ORDER BY position LIMIT ?",
                (home, after, limit),
            )
        )

    def create(self, home: str, value: NamedShoppingList) -> None:
        cursor = self.connection.execute(
            "INSERT INTO shopping_lists(household_id,list_id,label,label_key,revision,"
            "created_at,is_default) VALUES (?,?,?,?,?,?,?) "
            "ON CONFLICT(household_id,label_key) DO NOTHING",
            (
                home,
                value.list_id,
                value.label,
                shopping_list_label_key(value.label),
                value.revision,
                value.created_at,
                value.is_default,
            ),
        )
        if cursor.rowcount != 1:
            raise Conflict("shopping_list_duplicate")

    def rename(self, home: str, previous: NamedShoppingList, current: NamedShoppingList) -> None:
        try:
            cursor = self.connection.execute(
                "UPDATE shopping_lists SET label=?,label_key=?,revision=? WHERE household_id=? "
                "AND list_id=? AND revision=? AND label=?",
                (
                    current.label,
                    shopping_list_label_key(current.label),
                    current.revision,
                    home,
                    previous.list_id,
                    previous.revision,
                    previous.label,
                ),
            )
        except sqlite3.IntegrityError as error:
            if error.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
                raise
            raise Conflict("shopping_list_duplicate") from None
        if cursor.rowcount != 1:
            raise Conflict("shopping_list_revision_conflict")


def verify_shopping_lists(connection: sqlite3.Connection, installation: Installation) -> None:
    records = SQLiteShoppingLists(connection)
    for (home,) in connection.execute("SELECT household_id FROM households"):
        default = records.default(home)
        if (
            default.list_id != default_shopping_list_id(installation, home)
            or default.created_at != 0
        ):
            raise StorageFailure("invalid_shopping_default_list")
    for row in connection.execute("SELECT * FROM shopping_lists"):
        _named_list(row)
    if (
        connection.execute(
            "SELECT 1 FROM shopping_extras AS extra LEFT JOIN shopping_lists AS owner "
            "ON (extra.household_id,extra.list_id)=(owner.household_id,owner.list_id) "
            "WHERE owner.list_id IS NULL LIMIT 1"
        ).fetchone()
        is not None
    ):
        raise StorageFailure("invalid_shopping_list_owner")
