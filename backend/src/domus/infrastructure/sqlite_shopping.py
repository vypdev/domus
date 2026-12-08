"""Store purchase and receipt evidence beside the Pantry ledger."""

import sqlite3
from dataclasses import astuple, dataclass

from domus.domain.errors import StorageFailure
from domus.domain.inventory import MAX_STOCK_UNITS, BaseUnit, MovementKind, validate_stock_reason
from domus.domain.shopping import (
    MAX_PURCHASE_STORE_NAME,
    MAX_SESSION_ITEMS,
    MIN_SESSION_ITEMS,
    Purchase,
    PurchaseCancellation,
    PurchaseReceipt,
    PurchaseReceiptVoid,
    PurchaseSession,
)
from domus.domain.shopping_annotations import ShoppingAnnotation, ShoppingPriority
from domus.domain.shopping_lists import NamedShoppingList
from domus.domain.shopping_needs import ShoppingAutomationSource, ShoppingExtra
from domus.domain.storage import validate_identifier
from domus.domain.task_values import validate_task_text, validate_task_time
from domus.infrastructure.sqlite_inventory import SQLiteInventory
from domus.infrastructure.sqlite_shopping_lists import SQLiteShoppingLists

SHOPPING_TABLES = {"shopping_purchases", "shopping_receipts"}
SHOPPING_STATEMENTS = (
    "CREATE TABLE shopping_purchases(position INTEGER PRIMARY KEY, household_id TEXT NOT NULL, "
    "purchase_id TEXT NOT NULL, product_id TEXT, name TEXT NOT NULL, "
    "base_unit TEXT NOT NULL CHECK(base_unit IN ('piece','gram','millilitre')), "
    f"purchased INTEGER NOT NULL CHECK(purchased BETWEEN 1 AND {MAX_STOCK_UNITS}), "
    "received INTEGER NOT NULL CHECK(received BETWEEN 0 AND purchased), "
    "settled INTEGER NOT NULL CHECK(settled BETWEEN 0 AND received), "
    "revision INTEGER NOT NULL CHECK(revision>0), member_id TEXT NOT NULL, "
    "created_at INTEGER NOT NULL CHECK(created_at>=0), UNIQUE(household_id,purchase_id), "
    "CHECK(product_id IS NOT NULL OR (base_unit='piece' AND settled=received)), "
    "FOREIGN KEY(household_id,product_id) REFERENCES inventory_products(household_id,product_id), "
    "FOREIGN KEY(household_id,member_id) REFERENCES members(household_id,member_id)) STRICT",
    "CREATE UNIQUE INDEX shopping_open_pantry ON shopping_purchases(household_id,product_id) "
    "WHERE product_id IS NOT NULL AND settled<purchased",
    "CREATE INDEX shopping_history ON shopping_purchases(household_id,position)",
    "CREATE TABLE shopping_receipts(position INTEGER PRIMARY KEY, household_id TEXT NOT NULL, "
    "receipt_id TEXT NOT NULL, purchase_id TEXT NOT NULL, "
    f"quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND {MAX_STOCK_UNITS}), "
    "member_id TEXT NOT NULL, created_at INTEGER NOT NULL CHECK(created_at>=0), "
    "movement_id TEXT, UNIQUE(household_id,receipt_id), UNIQUE(household_id,movement_id), "
    "FOREIGN KEY(household_id,purchase_id) "
    "REFERENCES shopping_purchases(household_id,purchase_id), "
    "FOREIGN KEY(household_id,member_id) REFERENCES members(household_id,member_id), "
    "FOREIGN KEY(household_id,movement_id) "
    "REFERENCES inventory_movements(household_id,movement_id)) STRICT",
    "CREATE INDEX shopping_receipt_history ON shopping_receipts(household_id,purchase_id,position)",
)


SHOPPING_EXTRA_STATEMENTS = (
    "CREATE TABLE shopping_extras(position INTEGER PRIMARY KEY, household_id TEXT NOT NULL, "
    "extra_id TEXT NOT NULL, product_id TEXT, name TEXT NOT NULL, "
    "base_unit TEXT NOT NULL CHECK(base_unit IN ('piece','gram','millilitre')), "
    f"quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND {MAX_STOCK_UNITS}), "
    "member_id TEXT NOT NULL, created_at INTEGER NOT NULL CHECK(created_at>=0), "
    "cleared_by TEXT, cleared_at INTEGER CHECK(cleared_at>=0), "
    "CHECK((cleared_by IS NULL) = (cleared_at IS NULL)), "
    "CHECK(product_id IS NOT NULL OR base_unit='piece'), UNIQUE(household_id,extra_id), "
    "FOREIGN KEY(household_id,product_id) REFERENCES inventory_products(household_id,product_id), "
    "FOREIGN KEY(household_id,member_id) REFERENCES members(household_id,member_id), "
    "FOREIGN KEY(household_id,cleared_by) REFERENCES members(household_id,member_id)) STRICT",
    "CREATE INDEX shopping_active_extras ON shopping_extras(household_id,product_id,position) "
    "WHERE cleared_at IS NULL",
)

_NOTE_COLUMN = "note TEXT NOT NULL DEFAULT '' CHECK(typeof(note)='text' AND length(note)<=1000)"
_PRIORITY_COLUMN = (
    "priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent'))"
)
SHOPPING_ANNOTATION_STATEMENTS = (
    f"ALTER TABLE shopping_extras ADD COLUMN {_NOTE_COLUMN}",
    f"ALTER TABLE shopping_extras ADD COLUMN {_PRIORITY_COLUMN}",
)


SHOPPING_SESSION_TABLES = {"shopping_sessions", "shopping_session_items"}
SHOPPING_SESSION_STATEMENTS = (
    "CREATE TABLE shopping_sessions(position INTEGER PRIMARY KEY, household_id TEXT NOT NULL, "
    "session_id TEXT NOT NULL, member_id TEXT NOT NULL, "
    "created_at INTEGER NOT NULL CHECK(created_at>=0), UNIQUE(household_id,session_id), "
    "FOREIGN KEY(household_id,member_id) REFERENCES members(household_id,member_id)) STRICT",
    "CREATE INDEX shopping_session_history ON shopping_sessions(household_id,position)",
    "CREATE TABLE shopping_session_items(household_id TEXT NOT NULL, session_id TEXT NOT NULL, "
    f"ordinal INTEGER NOT NULL CHECK(ordinal>=0 AND ordinal<{MAX_SESSION_ITEMS}), "
    "purchase_id TEXT NOT NULL, PRIMARY KEY(household_id,session_id,ordinal), "
    "UNIQUE(household_id,purchase_id), FOREIGN KEY(household_id,session_id) "
    "REFERENCES shopping_sessions(household_id,session_id), FOREIGN KEY(household_id,purchase_id) "
    "REFERENCES shopping_purchases(household_id,purchase_id)) STRICT",
)


SHOPPING_SESSION_STORE_STATEMENT = (
    "ALTER TABLE shopping_sessions ADD COLUMN store_name TEXT "
    f"CHECK(store_name IS NULL OR length(store_name) BETWEEN 1 AND {MAX_PURCHASE_STORE_NAME})"
)


SHOPPING_CANCELLATION_TABLE = "shopping_cancellations"
SHOPPING_CANCELLATION_STATEMENTS = (
    "ALTER TABLE shopping_purchases ADD COLUMN cancelled INTEGER NOT NULL DEFAULT 0 "
    "CHECK(cancelled>=0 AND (cancelled=0 OR cancelled=purchased-received))",
    "DROP INDEX shopping_open_pantry",
    "CREATE UNIQUE INDEX shopping_open_pantry ON shopping_purchases(household_id,product_id) "
    "WHERE product_id IS NOT NULL AND settled+cancelled<purchased",
    "CREATE TABLE shopping_cancellations(household_id TEXT NOT NULL, purchase_id TEXT NOT NULL, "
    f"quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND {MAX_STOCK_UNITS}), "
    "reason TEXT NOT NULL, member_id TEXT NOT NULL, "
    "created_at INTEGER NOT NULL CHECK(created_at>=0), PRIMARY KEY(household_id,purchase_id), "
    "FOREIGN KEY(household_id,purchase_id) "
    "REFERENCES shopping_purchases(household_id,purchase_id), "
    "FOREIGN KEY(household_id,member_id) REFERENCES members(household_id,member_id)) STRICT",
)


SHOPPING_RECEIPT_VOID_TABLE = "shopping_receipt_voids"
SHOPPING_RECEIPT_VOID_STATEMENTS = (
    "CREATE TABLE shopping_receipt_voids(household_id TEXT NOT NULL, receipt_id TEXT NOT NULL, "
    "reason TEXT NOT NULL, member_id TEXT NOT NULL, "
    "created_at INTEGER NOT NULL CHECK(created_at>=0), "
    "PRIMARY KEY(household_id,receipt_id), "
    "FOREIGN KEY(household_id,receipt_id) REFERENCES shopping_receipts(household_id,receipt_id), "
    "FOREIGN KEY(household_id,member_id) REFERENCES members(household_id,member_id)) STRICT",
)


SHOPPING_RECEIPT_CORRECTION_TABLE = "shopping_receipt_corrections"
SHOPPING_RECEIPT_CORRECTION_STATEMENTS = (
    "CREATE TABLE shopping_receipt_corrections(household_id TEXT NOT NULL, "
    "receipt_id TEXT NOT NULL, movement_id TEXT NOT NULL, "
    "PRIMARY KEY(household_id,receipt_id), UNIQUE(household_id,movement_id), "
    "FOREIGN KEY(household_id,receipt_id) REFERENCES shopping_receipts(household_id,receipt_id), "
    "FOREIGN KEY(household_id,movement_id) "
    "REFERENCES inventory_movements(household_id,movement_id)) STRICT",
)


SHOPPING_RECEIPT_RETURN_TABLE = "shopping_receipt_returns"
SHOPPING_RECEIPT_RETURN_STATEMENTS = (
    "CREATE TABLE shopping_receipt_returns(household_id TEXT NOT NULL, "
    "receipt_id TEXT NOT NULL, movement_id TEXT NOT NULL, "
    "PRIMARY KEY(household_id,receipt_id), UNIQUE(household_id,movement_id), "
    "FOREIGN KEY(household_id,receipt_id) REFERENCES shopping_receipts(household_id,receipt_id), "
    "FOREIGN KEY(household_id,movement_id) "
    "REFERENCES inventory_movements(household_id,movement_id)) STRICT",
)


# Keep the historical declarations above intact for old-schema inspection.
# Rebuild exactly these two tables; column order, defaults, references and indexes
# are shared with their historical declarations, including cancellation/notes.
_PURCHASE_COLUMNS = (
    "position,household_id,purchase_id,product_id,name,base_unit,purchased,received,"
    "settled,revision,member_id,created_at,cancelled"
)
_EXTRA_COLUMNS = (
    "position,household_id,extra_id,product_id,name,base_unit,quantity,member_id,"
    "created_at,cleared_by,cleared_at,note,priority"
)
_UNIT_EXTRA_TABLE = SHOPPING_EXTRA_STATEMENTS[0].replace(
    "CHECK(product_id IS NOT NULL OR base_unit='piece'), ", ""
)
SHOPPING_UNIT_STATEMENTS = (
    SHOPPING_STATEMENTS[0]
    .replace("CREATE TABLE shopping_purchases(", "CREATE TABLE shopping_purchases_units(")
    .replace("(base_unit='piece' AND settled=received)", "settled=received"),
    SHOPPING_CANCELLATION_STATEMENTS[0].replace(
        "ALTER TABLE shopping_purchases ", "ALTER TABLE shopping_purchases_units "
    ),
    f"INSERT INTO shopping_purchases_units({_PURCHASE_COLUMNS}) "
    f"SELECT {_PURCHASE_COLUMNS} FROM shopping_purchases",
    "DROP TABLE shopping_purchases",
    "ALTER TABLE shopping_purchases_units RENAME TO shopping_purchases",
    SHOPPING_CANCELLATION_STATEMENTS[2],
    SHOPPING_STATEMENTS[2],
    _UNIT_EXTRA_TABLE.replace(
        "CREATE TABLE shopping_extras(", "CREATE TABLE shopping_extras_units("
    ),
    *(
        statement.replace("ALTER TABLE shopping_extras ", "ALTER TABLE shopping_extras_units ")
        for statement in SHOPPING_ANNOTATION_STATEMENTS
    ),
    f"INSERT INTO shopping_extras_units({_EXTRA_COLUMNS}) "
    f"SELECT {_EXTRA_COLUMNS} FROM shopping_extras",
    "DROP TABLE shopping_extras",
    "ALTER TABLE shopping_extras_units RENAME TO shopping_extras",
    SHOPPING_EXTRA_STATEMENTS[1],
)
SHOPPING_NAMED_EXTRA_STATEMENTS = (
    _UNIT_EXTRA_TABLE.replace(
        "CREATE TABLE shopping_extras(", "CREATE TABLE shopping_extras_named("
    )
    .replace(
        "cleared_at INTEGER CHECK(cleared_at>=0), ",
        f"cleared_at INTEGER CHECK(cleared_at>=0), {_NOTE_COLUMN}, {_PRIORITY_COLUMN}, "
        "list_id TEXT NOT NULL, ",
    )
    .replace(
        "REFERENCES members(household_id,member_id)) STRICT",
        "REFERENCES members(household_id,member_id), "
        "FOREIGN KEY(household_id,list_id) REFERENCES shopping_lists(household_id,list_id)) STRICT",
    ),
    f"INSERT INTO shopping_extras_named({_EXTRA_COLUMNS},list_id) "
    f"SELECT {_EXTRA_COLUMNS},(SELECT list_id FROM shopping_lists "
    "WHERE household_id=extra.household_id AND is_default=1) FROM shopping_extras AS extra",
    "DROP TABLE shopping_extras",
    "ALTER TABLE shopping_extras_named RENAME TO shopping_extras",
    SHOPPING_EXTRA_STATEMENTS[1],
    "CREATE INDEX shopping_active_list_extras "
    "ON shopping_extras(household_id,list_id,product_id,position) WHERE cleared_at IS NULL",
)
SHOPPING_AUTOMATION_EXTRA_STATEMENTS = (
    SHOPPING_NAMED_EXTRA_STATEMENTS[0]
    .replace("CREATE TABLE shopping_extras_named(", "CREATE TABLE shopping_extras_automation(")
    .replace("member_id TEXT NOT NULL, ", "member_id TEXT, ")
    .replace(
        "list_id TEXT NOT NULL, ",
        "list_id TEXT NOT NULL, automation_rule_id TEXT, automation_rule_revision INTEGER, "
        "automation_run_id TEXT, automation_step_index INTEGER, ",
    )
    .replace(
        "UNIQUE(household_id,extra_id), ",
        "UNIQUE(household_id,extra_id), "
        "UNIQUE(household_id,automation_run_id,automation_step_index), "
        "CHECK((member_id IS NOT NULL AND automation_rule_id IS NULL "
        "AND automation_rule_revision IS NULL AND automation_run_id IS NULL "
        "AND automation_step_index IS NULL) OR "
        "(member_id IS NULL AND product_id IS NOT NULL AND automation_rule_id IS NOT NULL "
        "AND automation_rule_revision IS NOT NULL AND automation_rule_revision>0 "
        "AND automation_run_id IS NOT NULL AND automation_step_index IS NOT NULL "
        "AND automation_step_index>=0)), ",
    ),
    f"INSERT INTO shopping_extras_automation({_EXTRA_COLUMNS},list_id) "
    f"SELECT {_EXTRA_COLUMNS},list_id FROM shopping_extras",
    "DROP TABLE shopping_extras",
    "ALTER TABLE shopping_extras_automation RENAME TO shopping_extras",
    *SHOPPING_NAMED_EXTRA_STATEMENTS[-2:],
)


def _session(row: sqlite3.Row, *, has_store: bool = True) -> PurchaseSession:
    return PurchaseSession(
        row["session_id"],
        row["member_id"],
        row["created_at"],
        row["store_name"] if has_store else None,
    )


def _extra(
    row: sqlite3.Row, *, has_annotations: bool = True, has_automation: bool = True
) -> ShoppingExtra:
    rule_id = row["automation_rule_id"] if has_automation else None
    automation = (
        None
        if rule_id is None
        else ShoppingAutomationSource(
            rule_id,
            row["automation_rule_revision"],
            row["automation_run_id"],
            row["automation_step_index"],
        )
    )
    return ShoppingExtra(
        row["extra_id"],
        row["product_id"],
        row["name"],
        BaseUnit(row["base_unit"]),
        row["quantity"],
        row["member_id"],
        row["created_at"],
        row["cleared_by"],
        row["cleared_at"],
        ShoppingAnnotation(row["note"], ShoppingPriority(row["priority"]))
        if has_annotations
        else ShoppingAnnotation(),
        automation,
    )


def _purchase(row: sqlite3.Row) -> Purchase:
    return Purchase(
        row["purchase_id"],
        row["product_id"],
        row["name"],
        BaseUnit(row["base_unit"]),
        row["purchased"],
        row["received"],
        row["settled"],
        row["revision"],
        row["member_id"],
        row["created_at"],
        row["cancelled"] if "cancelled" in row.keys() else 0,
    )


def _receipt(row: sqlite3.Row) -> PurchaseReceipt:
    return PurchaseReceipt(
        row["receipt_id"],
        row["purchase_id"],
        row["quantity"],
        row["member_id"],
        row["created_at"],
        row["movement_id"],
    )


@dataclass(frozen=True, slots=True)
class SQLiteShopping:
    connection: sqlite3.Connection

    def purchase(self, home: str, purchase_id: str) -> Purchase | None:
        row = self.connection.execute(
            "SELECT * FROM shopping_purchases WHERE household_id=? AND purchase_id=?",
            (home, purchase_id),
        ).fetchone()
        return None if row is None else _purchase(row)

    def purchases(self, home: str, through: int, limit: int) -> tuple[tuple[int, Purchase], ...]:
        return tuple(
            (row["position"], _purchase(row))
            for row in self.connection.execute(
                "SELECT * FROM shopping_purchases WHERE household_id=? AND position<=? "
                "ORDER BY position DESC LIMIT ?",
                (home, through, limit),
            )
        )

    def purchase_session(self, home: str, session_id: str) -> PurchaseSession | None:
        row = self.connection.execute(
            "SELECT * FROM shopping_sessions WHERE household_id=? AND session_id=?",
            (home, session_id),
        ).fetchone()
        return None if row is None else _session(row)

    def purchase_sessions(
        self, home: str, through: int, limit: int
    ) -> tuple[tuple[int, PurchaseSession], ...]:
        return tuple(
            (row["position"], _session(row))
            for row in self.connection.execute(
                "SELECT * FROM shopping_sessions WHERE household_id=? AND position<=? "
                "ORDER BY position DESC LIMIT ?",
                (home, through, limit),
            )
        )

    def session_items(self, home: str, session_id: str) -> tuple[Purchase, ...]:
        return tuple(
            _purchase(row)
            for row in self.connection.execute(
                "SELECT p.* FROM shopping_session_items AS i JOIN shopping_purchases AS p "
                "USING(household_id,purchase_id) WHERE i.household_id=? AND i.session_id=? "
                "ORDER BY i.ordinal",
                (home, session_id),
            )
        )

    def add_session(
        self, home: str, session: PurchaseSession, purchase_ids: tuple[str, ...]
    ) -> None:
        self.connection.execute(
            "INSERT INTO shopping_sessions VALUES (NULL,?,?,?,?,?)", (home, *astuple(session))
        )
        self.connection.executemany(
            "INSERT INTO shopping_session_items VALUES (?,?,?,?)",
            (
                (home, session.session_id, ordinal, item)
                for ordinal, item in enumerate(purchase_ids)
            ),
        )

    def outstanding(self, home: str, product_id: str) -> int:
        row = self.connection.execute(
            "SELECT purchased-settled-cancelled FROM shopping_purchases WHERE household_id=? "
            "AND product_id=? AND settled+cancelled<purchased",
            (home, product_id),
        ).fetchone()
        return 0 if row is None else int(row[0])

    def add_purchase(self, home: str, purchase: Purchase) -> None:
        self.connection.execute(
            "INSERT INTO shopping_purchases VALUES (NULL,?,?,?,?,?,?,?,?,?,?,?,?)",
            (home, *astuple(purchase)),
        )

    def update_purchase(self, home: str, purchase: Purchase) -> None:
        self.connection.execute(
            "UPDATE shopping_purchases SET received=?,settled=?,revision=?,cancelled=? "
            "WHERE household_id=? AND purchase_id=?",
            (
                purchase.received,
                purchase.settled,
                purchase.revision,
                purchase.cancelled,
                home,
                purchase.purchase_id,
            ),
        )

    def cancellation(self, home: str, purchase_id: str) -> PurchaseCancellation | None:
        row = self.connection.execute(
            "SELECT purchase_id,quantity,reason,member_id,created_at FROM shopping_cancellations "
            "WHERE household_id=? AND purchase_id=?",
            (home, purchase_id),
        ).fetchone()
        return None if row is None else PurchaseCancellation(*row)

    def add_cancellation(self, home: str, cancellation: PurchaseCancellation) -> None:
        self.connection.execute(
            "INSERT INTO shopping_cancellations VALUES (?,?,?,?,?,?)",
            (home, *astuple(cancellation)),
        )

    def receipt(self, home: str, receipt_id: str) -> PurchaseReceipt | None:
        row = self.connection.execute(
            "SELECT * FROM shopping_receipts WHERE household_id=? AND receipt_id=?",
            (home, receipt_id),
        ).fetchone()
        return None if row is None else _receipt(row)

    def receipts(
        self, home: str, purchase_id: str, through: int, limit: int
    ) -> tuple[tuple[int, PurchaseReceipt], ...]:
        return tuple(
            (row["position"], _receipt(row))
            for row in self.connection.execute(
                "SELECT * FROM shopping_receipts WHERE household_id=? AND purchase_id=? "
                "AND position<=? ORDER BY position DESC LIMIT ?",
                (home, purchase_id, through, limit),
            )
        )

    def add_receipt(self, home: str, receipt: PurchaseReceipt) -> None:
        self.connection.execute(
            "INSERT INTO shopping_receipts VALUES (NULL,?,?,?,?,?,?,?)",
            (home, *astuple(receipt)),
        )

    def receipt_void(self, home: str, receipt_id: str) -> PurchaseReceiptVoid | None:
        row = self.connection.execute(
            "SELECT receipt_id,reason,member_id,created_at FROM shopping_receipt_voids "
            "WHERE household_id=? AND receipt_id=?",
            (home, receipt_id),
        ).fetchone()
        return None if row is None else PurchaseReceiptVoid(*row)

    def add_receipt_void(self, home: str, correction: PurchaseReceiptVoid) -> None:
        self.connection.execute(
            "INSERT INTO shopping_receipt_voids VALUES (?,?,?,?,?)", (home, *astuple(correction))
        )

    def link_movement(self, home: str, receipt_id: str, movement_id: str) -> None:
        self.connection.execute(
            "UPDATE shopping_receipts SET movement_id=? WHERE household_id=? AND receipt_id=?",
            (movement_id, home, receipt_id),
        )

    def is_receipt_movement(self, home: str, movement_id: str) -> bool:
        return (
            self.connection.execute(
                "SELECT 1 FROM shopping_receipts WHERE household_id=? AND movement_id=?",
                (home, movement_id),
            ).fetchone()
            is not None
        )

    def receipt_correction(self, home: str, receipt_id: str) -> str | None:
        row = self.connection.execute(
            "SELECT movement_id FROM shopping_receipt_corrections "
            "WHERE household_id=? AND receipt_id=?",
            (home, receipt_id),
        ).fetchone()
        return None if row is None else str(row[0])

    def link_receipt_correction(self, home: str, receipt_id: str, movement_id: str) -> None:
        self.connection.execute(
            "INSERT INTO shopping_receipt_corrections VALUES (?,?,?)",
            (home, receipt_id, movement_id),
        )

    def receipt_return(self, home: str, receipt_id: str) -> str | None:
        row = self.connection.execute(
            "SELECT movement_id FROM shopping_receipt_returns "
            "WHERE household_id=? AND receipt_id=?",
            (home, receipt_id),
        ).fetchone()
        return None if row is None else str(row[0])

    def return_of(self, home: str, movement_id: str) -> str | None:
        row = self.connection.execute(
            "SELECT r.movement_id FROM shopping_receipt_returns AS returned "
            "JOIN shopping_receipts AS r USING(household_id,receipt_id) "
            "WHERE returned.household_id=? AND returned.movement_id=? "
            "AND r.movement_id IS NOT NULL",
            (home, movement_id),
        ).fetchone()
        return None if row is None else str(row[0])

    def link_receipt_return(self, home: str, receipt_id: str, movement_id: str) -> None:
        self.connection.execute(
            "INSERT INTO shopping_receipt_returns VALUES (?,?,?)",
            (home, receipt_id, movement_id),
        )

    def extra(self, home: str, extra_id: str) -> ShoppingExtra | None:
        row = self.connection.execute(
            "SELECT * FROM shopping_extras WHERE household_id=? AND extra_id=?", (home, extra_id)
        ).fetchone()
        return None if row is None else _extra(row)

    def add_extra(self, home: str, extra: ShoppingExtra, *, list_id: str | None = None) -> None:
        if list_id is None:
            list_id = SQLiteShoppingLists(self.connection).default(home).list_id
        automation = (
            (None, None, None, None) if extra.automation is None else astuple(extra.automation)
        )
        self.connection.execute(
            "INSERT INTO shopping_extras(household_id,extra_id,product_id,name,base_unit,quantity,"
            "member_id,created_at,cleared_by,cleared_at,note,priority,list_id,"
            "automation_rule_id,automation_rule_revision,automation_run_id,automation_step_index) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                home,
                extra.extra_id,
                extra.product_id,
                extra.name,
                extra.base_unit,
                extra.quantity,
                extra.member_id,
                extra.created_at,
                extra.cleared_by,
                extra.cleared_at,
                extra.annotation.note,
                extra.annotation.priority.value,
                list_id,
                *automation,
            ),
        )

    def clear_extra(self, home: str, extra_id: str, member: str, now: int) -> None:
        self.connection.execute(
            "UPDATE shopping_extras SET cleared_by=?,cleared_at=? "
            "WHERE household_id=? AND extra_id=?",
            (member, now, home, extra_id),
        )

    def extras(
        self, home: str, product_id: str, *, list_id: str | None = None
    ) -> tuple[ShoppingExtra, ...]:
        scope, arguments = ("", ()) if list_id is None else ("AND list_id=? ", (list_id,))
        return tuple(
            _extra(row)
            for row in self.connection.execute(
                "SELECT * FROM shopping_extras WHERE household_id=? AND product_id=? "
                f"AND cleared_at IS NULL {scope}ORDER BY position",
                (home, product_id, *arguments),
            )
        )

    def list_candidates(
        self, home: str, after: str, limit: int, *, target: NamedShoppingList | None = None
    ) -> tuple[tuple[str, str, bool], ...]:
        products, extras = "", ""
        product_arguments: tuple[str, ...] = ()
        extra_arguments: tuple[str, ...] = ()
        if target is not None:
            extras, extra_arguments = " AND list_id=?", (target.list_id,)
            if not target.is_default:
                products = (
                    " AND EXISTS (SELECT 1 FROM shopping_extras AS extra "
                    "WHERE extra.household_id=product.household_id "
                    "AND extra.product_id=product.product_id AND extra.list_id=? "
                    "AND extra.cleared_at IS NULL)"
                )
                product_arguments = (target.list_id,)
        return tuple(
            (row["cursor"], row["item_id"], bool(row["tracked"]))
            for row in self.connection.execute(
                "SELECT * FROM ("
                "SELECT '0' || printf('%019d', rowid) AS cursor, product_id AS item_id, "
                f"1 AS tracked FROM inventory_products AS product WHERE household_id=?{products} "
                "UNION ALL "
                "SELECT '1' || printf('%019d', position), extra_id, 0 FROM shopping_extras "
                f"WHERE household_id=? AND product_id IS NULL AND cleared_at IS NULL{extras}"
                ") WHERE cursor>? ORDER BY cursor LIMIT ?",
                (home, *product_arguments, home, *extra_arguments, after, limit),
            )
        )


def verify_shopping_sessions(connection: sqlite3.Connection, *, has_store: bool = True) -> None:
    shopping = SQLiteShopping(connection)
    for row in connection.execute("SELECT * FROM shopping_sessions"):
        session = _session(row, has_store=has_store)
        validate_identifier(session.session_id)
        validate_task_time(session.created_at)
        items = shopping.session_items(row["household_id"], session.session_id)
        if not MIN_SESSION_ITEMS <= len(items) <= MAX_SESSION_ITEMS or any(
            (item.member_id, item.created_at) != (session.member_id, session.created_at)
            for item in items
        ):
            raise StorageFailure("invalid_shopping_records")


def verify_legacy_shopping_units(connection: sqlite3.Connection) -> None:
    """Validate whole pieces after integrity checked the intact old SQL constraints."""
    verify_shopping_records(connection, version=39)
    verify_shopping_extras(connection, has_automation=False)


def verify_shopping_extras(
    connection: sqlite3.Connection, *, has_annotations: bool = True, has_automation: bool = True
) -> None:
    stock = SQLiteInventory(connection)
    for row in connection.execute("SELECT * FROM shopping_extras"):
        extra = _extra(row, has_annotations=has_annotations, has_automation=has_automation)
        validate_identifier(extra.extra_id)
        validate_task_text(extra.name, 160, required=True)
        validate_task_time(extra.created_at)
        if extra.cleared_at is not None:
            validate_task_time(extra.cleared_at)
        if extra.base_unit is BaseUnit.PIECE and extra.quantity % 1_000_000:
            raise StorageFailure("invalid_shopping_records")
        if extra.product_id is not None:
            product = stock.product(row["household_id"], extra.product_id)
            if product is None or (extra.name, extra.base_unit) != (
                product.name,
                product.base_unit,
            ):
                raise StorageFailure("invalid_shopping_records")


def verify_shopping_records(connection: sqlite3.Connection, *, version: int = 29) -> None:
    stock = SQLiteInventory(connection)
    shopping = SQLiteShopping(connection)
    for row in connection.execute("SELECT * FROM shopping_purchases"):
        purchase, home = _purchase(row), row["household_id"]
        validate_identifier(purchase.purchase_id)
        validate_task_text(purchase.name, 160, required=True)
        validate_task_time(purchase.created_at)
        product = None
        if purchase.product_id is not None:
            product = stock.product(home, purchase.product_id)
            if product is None or product.base_unit != purchase.base_unit:
                raise StorageFailure("invalid_shopping_records")
        if purchase.base_unit is BaseUnit.PIECE and purchase.purchased % 1_000_000:
            raise StorageFailure("invalid_shopping_records")
        received, settled, revision = 0, 0, 1
        for receipt_row in connection.execute(
            "SELECT * FROM shopping_receipts WHERE household_id=? AND purchase_id=?",
            (home, purchase.purchase_id),
        ):
            receipt = _receipt(receipt_row)
            validate_identifier(receipt.receipt_id)
            validate_task_time(receipt.created_at)
            if purchase.base_unit is BaseUnit.PIECE and receipt.quantity % 1_000_000:
                raise StorageFailure("invalid_shopping_records")
            revision += 1
            movement = stock.movement(home, receipt.stock_source)
            if receipt.movement_id != (None if movement is None else movement.movement_id):
                raise StorageFailure("invalid_shopping_records")
            corrected = (
                shopping.receipt_correction(home, receipt.receipt_id) if version >= 28 else None
            )
            if corrected is not None:
                reversal = stock.movement_by_id(home, corrected)
                if (
                    movement is None
                    or reversal is None
                    or (reversal.corrects, reversal.reference_id)
                    != (movement.movement_id, movement.reference_id)
                ):
                    raise StorageFailure("invalid_shopping_records")
            if version >= 29:
                returned = stock.movement(home, receipt.return_source)
                linked = shopping.receipt_return(home, receipt.receipt_id)
                if linked != (None if returned is None else returned.movement_id):
                    raise StorageFailure("invalid_shopping_records")
                if returned is not None:
                    if (
                        movement is None
                        or stock.correction_id(home, movement.movement_id) is not None
                        or (returned.kind, returned.reference_id, returned.delta)
                        != (MovementKind.ADJUSTMENT, movement.reference_id, -receipt.quantity)
                    ):
                        raise StorageFailure("invalid_shopping_records")
                    revision += 1
            void = shopping.receipt_void(home, receipt.receipt_id) if version >= 27 else None
            if void is not None:
                if product is None or movement is not None:
                    raise StorageFailure("invalid_shopping_records")
                validate_stock_reason(void.reason)
                validate_task_time(void.created_at)
                revision += 1
                continue
            if movement is not None:
                if (
                    product is None
                    or movement.reference_id != product.reference_id
                    or movement.kind is not MovementKind.INTAKE
                    or movement.delta != receipt.quantity
                ):
                    raise StorageFailure("invalid_shopping_records")
                revision += 1
            if corrected is not None:
                revision += 1
                continue
            received += receipt.quantity
            if movement is not None:
                settled += receipt.quantity
        if product is None:
            settled = received
        cancellation = shopping.cancellation(home, purchase.purchase_id) if version >= 26 else None
        cancelled = 0
        if cancellation is not None:
            validate_stock_reason(cancellation.reason)
            validate_task_time(cancellation.created_at)
            cancelled = cancellation.quantity
            revision += 1
        if (received, settled, revision, cancelled) != (
            purchase.received,
            purchase.settled,
            purchase.revision,
            purchase.cancelled,
        ):
            raise StorageFailure("invalid_shopping_records")
