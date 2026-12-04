"""Project protected product stock and its append-only movement history."""

from collections.abc import Iterator
from dataclasses import dataclass

from domus.application.authorization import HouseholdAccess
from domus.application.fixed_materialization import MaintenanceScope
from domus.application.inventory_locations import location_archive_block
from domus.application.inventory_ports import InventoryRecords
from domus.application.ports import Transactions, UnitOfWork
from domus.application.shopping_annotations import (
    AnnotatedShoppingListView,
    AnnotatedShoppingSourcesView,
    annotate_list,
    annotate_sources,
)
from domus.application.shopping_list import (
    SHOPPING_ATTENTION_LIMIT,
    NamedShoppingListView,
    ShoppingAttention,
    ShoppingAttentionItem,
    ShoppingListView,
    ShoppingSourcesView,
    list_items,
    outstanding_items,
    project,
    require_named_list,
    task_needs,
)
from domus.application.task_ports import TaskCursors
from domus.domain.errors import NotFound
from domus.domain.identity import HumanIdentity, Permission, allows, effective_role
from domus.domain.inventory import (
    PANTRY,
    BarcodeAssociation,
    BaseUnit,
    CatalogProduct,
    LocationArchiveBlock,
    MovementKind,
    StockTransfer,
    StorageLocation,
    canonical_gtin,
    stock_quantity,
)
from domus.domain.shopping import Purchase, PurchaseReceipt, PurchaseSession
from domus.domain.storage import JsonDocument

STOCK_ATTENTION_LIMIT = 25


@dataclass(frozen=True, slots=True)
class ReplenishmentView:
    source_id: str
    minimum: str
    target: str
    revision: str
    needed: str


@dataclass(frozen=True, slots=True)
class CatalogStock:
    product_id: str
    reference_id: str
    name: str
    base_unit: BaseUnit
    recorded: str
    reserved: str
    available: str
    replenishment: ReplenishmentView
    outstanding_purchase: str
    shopping_needed: str


@dataclass(frozen=True, slots=True)
class StorageLocationView:
    location_id: str
    name: str
    revision: str
    archived: bool
    archive_blocked_reason: LocationArchiveBlock | None


def _location_view(
    unit: UnitOfWork, home: str, value: StorageLocation, *, include_tasks: bool
) -> StorageLocationView:
    return StorageLocationView(
        value.location_id,
        value.name,
        str(value.revision),
        value.archived,
        None
        if value.archived
        else location_archive_block(unit, home, value.location_id, include_tasks=include_tasks),
    )


@dataclass(frozen=True, slots=True)
class InventoryView:
    location_id: str
    may_manage: bool
    may_shop: bool
    may_request: bool
    products: tuple[CatalogStock, ...]
    next_cursor: str | None
    locations: tuple[StorageLocationView, ...]


@dataclass(frozen=True, slots=True)
class StockAttentionItem:
    product_id: str
    name: str
    base_unit: BaseUnit
    available: str
    minimum: str


@dataclass(frozen=True, slots=True)
class StockAttention:
    total: int
    items: tuple[StockAttentionItem, ...]


@dataclass(frozen=True, slots=True)
class LowStockCount:
    low_stock_products: int


@dataclass(frozen=True, slots=True)
class BarcodeLookup:
    barcode: str
    may_manage: bool
    association: BarcodeAssociation | None
    product: CatalogProduct | None


@dataclass(frozen=True, slots=True)
class ProductMetadataView:
    product_id: str
    product_name: str
    may_manage: bool
    brand: str
    description: str
    revision: str


@dataclass(frozen=True, slots=True)
class InstallationLowStock:
    transactions: Transactions
    scope: MaintenanceScope

    def read(self) -> LowStockCount:
        with self.transactions.read() as unit:
            household = self.scope.require(unit)
            total = sum(1 for _ in _low_stock_products(unit.inventory, household.household_id))
            return LowStockCount(total)


def _low_stock_products(
    stock: InventoryRecords, home: str
) -> Iterator[tuple[CatalogProduct, int, int]]:
    after = ""
    while products := stock.products(home, after, STOCK_ATTENTION_LIMIT):
        for product in products:
            available = stock.balance(home, product.reference_id) - stock.reserved(
                home, product.reference_id
            )
            policy = stock.replenishment(home, product.product_id)
            if policy.needed(available) > 0:
                yield product, available, policy.minimum
        if len(products) < STOCK_ATTENTION_LIMIT:
            break
        after = products[-1].product_id


@dataclass(frozen=True, slots=True)
class MovementView:
    movement_id: str
    quantity: str
    kind: MovementKind
    member_id: str
    author_alias: str | None
    created_at: str
    reason: str | None
    task_occurrence_id: str | None
    corrects: str | None
    corrected_by: str | None
    shopping_receipt: bool
    return_of: str | None
    transfer: StockTransfer | None


@dataclass(frozen=True, slots=True)
class StockTotals:
    recorded: str
    reserved: str
    available: str


@dataclass(frozen=True, slots=True)
class LocationStock:
    location_id: str
    name: str | None
    stock: StockTotals
    archived: bool = False


@dataclass(frozen=True, slots=True)
class MovementHistory:
    product_id: str
    product_name: str
    base_unit: BaseUnit
    movements: tuple[MovementView, ...]
    next_cursor: str | None
    locations: tuple[LocationStock, ...]
    total: StockTotals


@dataclass(frozen=True, slots=True)
class PurchaseView:
    purchase_id: str
    product_id: str | None
    name: str
    base_unit: BaseUnit
    purchased: str
    received: str
    remaining: str
    pending_stock: str
    cancelled: str
    revision: str
    member_id: str
    author_alias: str | None
    created_at: str


@dataclass(frozen=True, slots=True)
class PurchasesView:
    purchases: tuple[PurchaseView, ...]
    next_cursor: str | None


@dataclass(frozen=True, slots=True)
class PurchaseSessionView:
    session_id: str
    member_id: str
    author_alias: str | None
    created_at: str
    store_name: str | None


@dataclass(frozen=True, slots=True)
class PurchaseSessionsView:
    sessions: tuple[PurchaseSessionView, ...]
    next_cursor: str | None


@dataclass(frozen=True, slots=True)
class PurchaseSessionDetail:
    session: PurchaseSessionView
    items: tuple[PurchaseView, ...]


@dataclass(frozen=True, slots=True)
class PhysicalReceiptVoidView:
    reason: str
    member_id: str
    author_alias: str | None
    created_at: str


@dataclass(frozen=True, slots=True)
class PostedReceiptCorrectionView:
    movement_id: str
    reason: str
    member_id: str
    author_alias: str | None
    created_at: str
    legacy: bool


@dataclass(frozen=True, slots=True)
class ReceiptReturnView:
    movement_id: str
    reason: str
    member_id: str
    author_alias: str | None
    created_at: str


@dataclass(frozen=True, slots=True)
class PhysicalReceiptView:
    receipt_id: str
    quantity: str
    member_id: str
    author_alias: str | None
    created_at: str
    movement_id: str | None
    voided: PhysicalReceiptVoidView | None
    correction: PostedReceiptCorrectionView | None
    returned: ReceiptReturnView | None


@dataclass(frozen=True, slots=True)
class PurchaseCancellationView:
    quantity: str
    reason: str
    member_id: str
    author_alias: str | None
    created_at: str


@dataclass(frozen=True, slots=True)
class PhysicalReceiptsView:
    purchase: PurchaseView
    receipts: tuple[PhysicalReceiptView, ...]
    next_cursor: str | None
    cancellation: PurchaseCancellationView | None


def _posted_correction_view(
    unit: UnitOfWork, home: str, receipt: PurchaseReceipt
) -> PostedReceiptCorrectionView | None:
    if receipt.movement_id is None:
        return None
    correction_id = unit.inventory.correction_id(home, receipt.movement_id)
    if correction_id is None:
        return None
    movement = unit.inventory.movement_by_id(home, correction_id)
    assert movement is not None
    author = unit.presentations.get(home, movement.member_id)
    assert author is not None
    return PostedReceiptCorrectionView(
        correction_id,
        movement.reason,
        movement.member_id,
        author.alias,
        str(movement.created_at),
        unit.shopping.receipt_correction(home, receipt.receipt_id) != correction_id,
    )


def _receipt_return_view(unit: UnitOfWork, home: str, receipt_id: str) -> ReceiptReturnView | None:
    movement_id = unit.shopping.receipt_return(home, receipt_id)
    if movement_id is None:
        return None
    movement = unit.inventory.movement_by_id(home, movement_id)
    assert movement is not None
    author = unit.presentations.get(home, movement.member_id)
    assert author is not None
    return ReceiptReturnView(
        movement_id, movement.reason, movement.member_id, author.alias, str(movement.created_at)
    )


def _purchase_view(unit: UnitOfWork, home: str, purchase: Purchase) -> PurchaseView:
    author = unit.presentations.get(home, purchase.member_id)
    assert author is not None
    return PurchaseView(
        purchase.purchase_id,
        purchase.product_id,
        purchase.name,
        purchase.base_unit,
        stock_quantity(purchase.purchased),
        stock_quantity(purchase.received),
        stock_quantity(purchase.remaining),
        stock_quantity(purchase.pending),
        stock_quantity(purchase.cancelled),
        str(purchase.revision),
        purchase.member_id,
        author.alias,
        str(purchase.created_at),
    )


def _session_view(unit: UnitOfWork, home: str, session: PurchaseSession) -> PurchaseSessionView:
    author = unit.presentations.get(home, session.member_id)
    assert author is not None
    return PurchaseSessionView(
        session.session_id,
        session.member_id,
        author.alias,
        str(session.created_at),
        session.store_name,
    )


def _stock_totals(recorded: int, reserved: int) -> StockTotals:
    return StockTotals(
        stock_quantity(recorded), stock_quantity(reserved), stock_quantity(recorded - reserved)
    )


def _location_stock(
    stock: InventoryRecords, home: str, references: dict[str, str]
) -> tuple[tuple[LocationStock, ...], StockTotals]:
    recorded_total = reserved_total = 0
    locations: list[tuple[str, str | None, bool]] = [
        (PANTRY, None, False),
        *((item.location_id, item.name, item.archived) for item in stock.locations(home)),
    ]
    view = []
    for location, name, archived in locations:
        reference = references.get(location)
        recorded, reserved = (
            (0, 0)
            if reference is None
            else (stock.balance(home, reference), stock.reserved(home, reference))
        )
        recorded_total += recorded
        reserved_total += reserved
        view.append(LocationStock(location, name, _stock_totals(recorded, reserved), archived))
    return tuple(view), _stock_totals(recorded_total, reserved_total)


@dataclass(frozen=True, slots=True)
class _InventoryGrants:
    manage: bool
    shop: bool
    request: bool
    tasks: bool


@dataclass(frozen=True, slots=True)
class ShoppingListCatalog:
    default: NamedShoppingListView
    lists: tuple[NamedShoppingListView, ...]
    can_manage: bool
    next_cursor: str | None


@dataclass(frozen=True, slots=True)
class InventoryQueries:
    store: Transactions
    scope: MaintenanceScope
    human: HumanIdentity
    cursors: TaskCursors

    def metadata(self, product_id: str) -> ProductMetadataView:
        with self.store.read() as unit:
            home, grants, _ = self._access(unit, "inventory-product-metadata-v1", 1, product_id)
            product = unit.inventory.product(home, product_id)
            if product is None:
                raise NotFound("inventory_product_missing")
            value = unit.inventory.metadata(home, product_id)
            return ProductMetadataView(
                product_id,
                product.name,
                grants.manage,
                value.brand,
                value.description,
                str(value.revision),
            )

    def barcode(self, value: str) -> BarcodeLookup:
        canonical = canonical_gtin(value)
        with self.store.read() as unit:
            home, grants, _ = self._access(unit, "inventory-barcode-v1", 1, None)
            association = unit.inventory.barcode(home, canonical)
            product = (
                None
                if association is None
                else unit.inventory.product(home, association.product_id)
            )
            return BarcodeLookup(canonical, grants.manage, association, product)

    def _access(
        self,
        unit: UnitOfWork,
        query: str,
        limit: int,
        product_id: str | None,
        *,
        list_id: str | None = None,
    ) -> tuple[str, _InventoryGrants, JsonDocument]:
        home = self.scope.require(unit).household_id
        member = HouseholdAccess(self.human).require(unit, home, Permission.HOUSEHOLD_READ)
        policy = unit.policies.get(home)
        assert policy is not None
        role = effective_role(self.human, member, policy)
        assert role is not None
        binding = JsonDocument.from_value(
            {
                "query": query,
                "product": product_id,
                **({} if list_id is None else {"list": list_id}),
                "installation": self.scope.installation.instance_id,
                "channel": self.scope.installation.channel,
                "household": home,
                "member": member.member_id,
                "membership_revision": member.revision,
                "policy_revision": policy.revision,
                "role": role.value,
                "limit": limit,
            }
        )
        return (
            home,
            _InventoryGrants(
                allows(self.human, member, policy, Permission.INVENTORY_MANAGE, home),
                allows(self.human, member, policy, Permission.SHOPPING_MANAGE, home),
                allows(self.human, member, policy, Permission.SHOPPING_REQUEST, home),
                allows(self.human, member, policy, Permission.TASKS_READ, home),
            ),
            binding,
        )

    def report(self, *, limit: int, cursor: str | None) -> InventoryView:
        with self.store.read() as unit:
            home, grants, binding = self._access(unit, "inventory-catalog-v1", limit, None)
            after = "" if cursor is None else self.cursors.decode(binding, cursor)
            stock = unit.inventory
            products = stock.products(home, after, limit + 1)
            next_cursor = (
                self.cursors.encode(binding, products[limit - 1].product_id)
                if len(products) > limit
                else None
            )
            page: list[CatalogStock] = []
            for product in products[:limit]:
                recorded = stock.balance(home, product.reference_id)
                reserved = stock.reserved(home, product.reference_id)
                available = recorded - reserved
                policy = stock.replenishment(home, product.product_id)
                needed = policy.needed(available)
                outstanding = unit.shopping.outstanding(home, product.product_id)
                page.append(
                    CatalogStock(
                        product.product_id,
                        product.reference_id,
                        product.name,
                        product.base_unit,
                        stock_quantity(recorded),
                        stock_quantity(reserved),
                        stock_quantity(available),
                        ReplenishmentView(
                            product.product_id,
                            stock_quantity(policy.minimum),
                            stock_quantity(policy.target),
                            str(policy.revision),
                            stock_quantity(needed),
                        ),
                        stock_quantity(outstanding),
                        stock_quantity(max(0, needed - outstanding)),
                    )
                )
            return InventoryView(
                PANTRY,
                grants.manage,
                grants.shop,
                grants.request,
                tuple(page),
                next_cursor,
                tuple(
                    _location_view(unit, home, item, include_tasks=grants.tasks)
                    for item in stock.locations(home)
                ),
            )

    def stock_attention(self) -> StockAttention:
        with self.store.read() as unit:
            home, _, _ = self._access(
                unit, "inventory-stock-attention-v1", STOCK_ATTENTION_LIMIT, None
            )
            total = 0
            items: list[StockAttentionItem] = []
            for product, available, minimum in _low_stock_products(unit.inventory, home):
                total += 1
                if len(items) < STOCK_ATTENTION_LIMIT:
                    items.append(
                        StockAttentionItem(
                            product.product_id,
                            product.name,
                            product.base_unit,
                            stock_quantity(available),
                            stock_quantity(minimum),
                        )
                    )
            return StockAttention(total, tuple(items))

    def history(self, product_id: str, *, limit: int, cursor: str | None) -> MovementHistory:
        with self.store.read() as unit:
            home, _, binding = self._access(unit, "inventory-history-v1", limit, product_id)
            stock = unit.inventory
            product = stock.product(home, product_id)
            if product is None:
                raise NotFound("inventory_product_missing")
            through = 2**63 - 1 if cursor is None else int(self.cursors.decode(binding, cursor))
            references = stock.location_bindings(home, product_id)
            records = stock.history(home, tuple(references.values()), through, limit + 1)
            next_cursor = (
                self.cursors.encode(binding, str(records[limit - 1].position - 1))
                if len(records) > limit
                else None
            )
            page: list[MovementView] = []
            for entry in records[:limit]:
                movement = entry.movement
                author = unit.presentations.get(home, movement.member_id)
                assert author is not None
                page.append(
                    MovementView(
                        movement.movement_id,
                        stock_quantity(movement.delta),
                        movement.kind,
                        movement.member_id,
                        author.alias,
                        str(movement.created_at),
                        movement.reason
                        if movement.kind
                        in (MovementKind.ADJUSTMENT, MovementKind.INTAKE_CORRECTION)
                        else None,
                        None if movement.posting is None else movement.posting.occurrence_id,
                        movement.corrects,
                        entry.corrected_by,
                        movement.kind is MovementKind.INTAKE
                        and unit.shopping.is_receipt_movement(home, movement.movement_id),
                        unit.shopping.return_of(home, movement.movement_id)
                        if movement.kind is MovementKind.ADJUSTMENT
                        else None,
                        entry.transfer,
                    )
                )
            locations, total = _location_stock(stock, home, references)
            return MovementHistory(
                product_id,
                product.name,
                product.base_unit,
                tuple(page),
                next_cursor,
                locations,
                total,
            )

    def purchases(self, *, limit: int, cursor: str | None) -> PurchasesView:
        with self.store.read() as unit:
            home, _, binding = self._access(unit, "shopping-purchases-v1", limit, None)
            through = 2**63 - 1 if cursor is None else int(self.cursors.decode(binding, cursor))
            rows = unit.shopping.purchases(home, through, limit + 1)
            next_cursor = (
                self.cursors.encode(binding, str(rows[limit - 1][0] - 1))
                if len(rows) > limit
                else None
            )
            page = tuple(_purchase_view(unit, home, purchase) for _, purchase in rows[:limit])
            return PurchasesView(page, next_cursor)

    def purchase_sessions(self, *, limit: int, cursor: str | None) -> PurchaseSessionsView:
        with self.store.read() as unit:
            home, _, binding = self._access(unit, "shopping-sessions-v1", limit, None)
            through = 2**63 - 1 if cursor is None else int(self.cursors.decode(binding, cursor))
            rows = unit.shopping.purchase_sessions(home, through, limit + 1)
            next_cursor = (
                self.cursors.encode(binding, str(rows[limit - 1][0] - 1))
                if len(rows) > limit
                else None
            )
            return PurchaseSessionsView(
                tuple(_session_view(unit, home, session) for _, session in rows[:limit]),
                next_cursor,
            )

    def purchase_session(self, session_id: str) -> PurchaseSessionDetail:
        with self.store.read() as unit:
            home, _, _ = self._access(unit, "shopping-session-v1", 0, session_id)
            session = unit.shopping.purchase_session(home, session_id)
            if session is None:
                raise NotFound("shopping_session_missing")
            return PurchaseSessionDetail(
                _session_view(unit, home, session),
                tuple(
                    _purchase_view(unit, home, purchase)
                    for purchase in unit.shopping.session_items(home, session_id)
                ),
            )

    def physical_receipts(
        self, purchase_id: str, *, limit: int, cursor: str | None
    ) -> PhysicalReceiptsView:
        with self.store.read() as unit:
            home, _, binding = self._access(unit, "shopping-receipts-v1", limit, purchase_id)
            purchase = unit.shopping.purchase(home, purchase_id)
            if purchase is None:
                raise NotFound("shopping_purchase_missing")
            through = 2**63 - 1 if cursor is None else int(self.cursors.decode(binding, cursor))
            rows = unit.shopping.receipts(home, purchase_id, through, limit + 1)
            next_cursor = (
                self.cursors.encode(binding, str(rows[limit - 1][0] - 1))
                if len(rows) > limit
                else None
            )
            page: list[PhysicalReceiptView] = []
            for _, receipt in rows[:limit]:
                correction = unit.shopping.receipt_void(home, receipt.receipt_id)
                voided = None
                if correction is not None:
                    member = unit.presentations.get(home, correction.member_id)
                    assert member is not None
                    voided = PhysicalReceiptVoidView(
                        correction.reason,
                        correction.member_id,
                        member.alias,
                        str(correction.created_at),
                    )
                author = unit.presentations.get(home, receipt.member_id)
                assert author is not None
                page.append(
                    PhysicalReceiptView(
                        receipt.receipt_id,
                        stock_quantity(receipt.quantity),
                        receipt.member_id,
                        author.alias,
                        str(receipt.created_at),
                        receipt.movement_id,
                        voided,
                        _posted_correction_view(unit, home, receipt),
                        _receipt_return_view(unit, home, receipt.receipt_id),
                    )
                )
            cancellation = unit.shopping.cancellation(home, purchase_id)
            closed = None
            if cancellation is not None:
                author = unit.presentations.get(home, cancellation.member_id)
                assert author is not None
                closed = PurchaseCancellationView(
                    stock_quantity(cancellation.quantity),
                    cancellation.reason,
                    cancellation.member_id,
                    author.alias,
                    str(cancellation.created_at),
                )
            return PhysicalReceiptsView(
                _purchase_view(unit, home, purchase), tuple(page), next_cursor, closed
            )

    def shopping_list_catalog(self, *, limit: int, cursor: str | None) -> ShoppingListCatalog:
        with self.store.read() as unit:
            home, grants, binding = self._access(unit, "shopping-list-catalog-v1", limit, None)
            after = 0 if cursor is None else int(self.cursors.decode(binding, cursor))
            rows = unit.shopping_lists.page(home, after, limit + 1)
            next_cursor = (
                self.cursors.encode(binding, str(rows[limit - 1][0])) if len(rows) > limit else None
            )
            return ShoppingListCatalog(
                NamedShoppingListView.from_record(unit.shopping_lists.default(home)),
                tuple(NamedShoppingListView.from_record(value) for _, value in rows[:limit]),
                grants.shop,
                next_cursor,
            )

    def named_shopping_list(self, list_id: str) -> NamedShoppingListView:
        with self.store.read() as unit:
            home, _, _ = self._access(unit, "shopping-list-identity-v1", 1, None)
            return NamedShoppingListView.from_record(require_named_list(unit, home, list_id))

    def shopping_list(
        self, *, limit: int, cursor: str | None, list_id: str | None = None
    ) -> ShoppingListView:
        with self.store.read() as unit:
            return self._shopping_list_page(unit, limit, cursor, "shopping-list-v1", list_id)[1]

    def annotated_shopping_list(
        self, *, limit: int, cursor: str | None, list_id: str | None = None
    ) -> AnnotatedShoppingListView:
        with self.store.read() as unit:
            home, page = self._shopping_list_page(
                unit, limit, cursor, "shopping-list-annotations-v1", list_id
            )
            return annotate_list(unit, home, page)

    def _shopping_list_page(
        self, unit: UnitOfWork, limit: int, cursor: str | None, query: str, list_id: str | None
    ) -> tuple[str, ShoppingListView]:
        home, grants, binding = self._access(unit, query, limit, None, list_id=list_id)
        target = None if list_id is None else require_named_list(unit, home, list_id)
        after = "" if cursor is None else self.cursors.decode(binding, cursor)
        rows = unit.shopping.list_candidates(home, after, limit + 1, target=target)
        next_cursor = (
            self.cursors.encode(binding, rows[limit - 1][0]) if len(rows) > limit else None
        )
        items = list_items(unit, home, rows[:limit], include_tasks=grants.tasks, target=target)
        return home, ShoppingListView(items, next_cursor)

    def shopping_attention(self) -> ShoppingAttention:
        limit = SHOPPING_ATTENTION_LIMIT
        with self.store.read() as unit:
            home, grants, _ = self._access(unit, "shopping-attention-v1", limit, None)
            total = 0
            items: list[ShoppingAttentionItem] = []
            for item in outstanding_items(unit, home, include_tasks=grants.tasks):
                total += 1
                if len(items) < limit:
                    items.append(
                        ShoppingAttentionItem(
                            item.product_id, item.extra_id, item.name, item.base_unit, item.total
                        )
                    )
            return ShoppingAttention(total, tuple(items))

    def shopping_sources(
        self, product_id: str, *, limit: int, cursor: str | None, list_id: str | None = None
    ) -> ShoppingSourcesView:
        with self.store.read() as unit:
            return self._shopping_sources_page(
                unit, product_id, limit, cursor, "shopping-sources-v1", list_id
            )[1]

    def annotated_shopping_sources(
        self, product_id: str, *, limit: int, cursor: str | None, list_id: str | None = None
    ) -> AnnotatedShoppingSourcesView:
        with self.store.read() as unit:
            home, page = self._shopping_sources_page(
                unit, product_id, limit, cursor, "shopping-source-annotations-v1", list_id
            )
            return annotate_sources(unit, home, page)

    def _shopping_sources_page(
        self,
        unit: UnitOfWork,
        product_id: str,
        limit: int,
        cursor: str | None,
        query: str,
        list_id: str | None,
    ) -> tuple[str, ShoppingSourcesView]:
        home, grants, binding = self._access(unit, query, limit, product_id, list_id=list_id)
        target = None if list_id is None else require_named_list(unit, home, list_id)
        product = unit.inventory.product(home, product_id)
        if product is None:
            raise NotFound("inventory_product_missing")
        task_sources = (
            task_needs(unit, home, (product,))
            if grants.tasks and (target is None or target.is_default)
            else {}
        )
        projected = project(
            unit, home, product, tuple(task_sources.get(product.reference_id, ())), target=target
        )
        after = "" if cursor is None else self.cursors.decode(binding, cursor)
        sources = sorted(
            (source for source in projected.sources if source.source_id > after),
            key=lambda source: source.source_id,
        )
        next_cursor = (
            self.cursors.encode(binding, sources[limit - 1].source_id)
            if len(sources) > limit
            else None
        )
        return home, ShoppingSourcesView(
            projected.item,
            tuple(projected.view(unit, home, source) for source in sources[:limit]),
            next_cursor,
        )
