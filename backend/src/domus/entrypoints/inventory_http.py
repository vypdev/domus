"""Protected product catalog and original intake receipts."""

from collections.abc import Callable
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from fastapi.params import Depends
from pydantic import AfterValidator, ConfigDict, Field, field_validator

from domus.application.inventory import CatalogAction
from domus.application.inventory_queries import (
    BarcodeLookup,
    InventoryView,
    MovementHistory,
    PhysicalReceiptsView,
    ProductMetadataView,
    PurchaseSessionDetail,
    PurchaseSessionsView,
    PurchasesView,
    ShoppingListCatalog,
    StockAttention,
)
from domus.application.shopping_annotations import (
    AnnotatedShoppingListView,
    AnnotatedShoppingSourcesView,
)
from domus.application.shopping_list import (
    NamedShoppingListView,
    ShoppingAttention,
    ShoppingListView,
    ShoppingSourcesView,
)
from domus.domain.inventory import MAX_LOCATION_NAME, MAX_STOCK_REASON, BaseUnit
from domus.domain.product_metadata import (
    MAX_PRODUCT_BRAND,
    MAX_PRODUCT_DESCRIPTION,
    ProductMetadataChanges,
    product_brand,
    product_description,
)
from domus.domain.shopping import (
    MAX_PURCHASE_STORE_NAME,
    MAX_SESSION_ITEMS,
    MIN_SESSION_ITEMS,
    SessionSelection,
)
from domus.domain.shopping_annotations import (
    MAX_SHOPPING_NOTE,
    ShoppingAnnotation,
    ShoppingPriority,
    shopping_note,
    shopping_priority,
)
from domus.domain.shopping_lists import MAX_LIST_LABEL, shopping_list_label_key
from domus.domain.task_material_values import MaterialQuantity
from domus.entrypoints.household_http import (
    ReceiptResponse,
    _EmptyQuery,
    _JSONRoute,
    _key,
    _receipt,
)
from domus.entrypoints.http_contract import StrictModel, revision_pattern
from domus.entrypoints.recurrence_http import _require_context
from domus.entrypoints.task_dto import Identifier, PageQuery, Quantity
from domus.entrypoints.task_http import TaskHTTPContext


class ProductBody(StrictModel):
    action: Literal["inventory.register-product"]
    name: str = Field(min_length=1, max_length=160)
    base_unit: Annotated[BaseUnit, Field(strict=False)]


class ProductMetadataChangesBody(StrictModel):
    model_config = ConfigDict(json_schema_extra={"minProperties": 1})
    brand: Annotated[
        str,
        Field(
            description=(
                "Optional literal brand; omission preserves it and an empty string clears it. "
                "At most 160 Unicode codepoints on one line; no C0, DEL, C1, "
                "Unicode line/paragraph separators or malformed Unicode."
            ),
            json_schema_extra={
                "maxLength": MAX_PRODUCT_BRAND,
                "pattern": (
                    r"^(?:[^\u0000-\u001f\u007f-\u009f\u2028\u2029\ud800-\udfff]"
                    r"|[\ud800-\udbff][\udc00-\udfff])*(?![\s\S])"
                ),
            },
        ),
    ] = Field(default_factory=str)
    description: Annotated[
        str,
        Field(
            description=(
                "Optional literal plain text; omission preserves it and an empty string clears "
                "it. At most 1,000 Unicode codepoints. HT, LF and CR are preserved; other C0, "
                "DEL, C1 and malformed Unicode are rejected."
            ),
            json_schema_extra={
                "maxLength": MAX_PRODUCT_DESCRIPTION,
                "pattern": (
                    r"^(?:[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]"
                    r"|[\ud800-\udbff][\udc00-\udfff])*$"
                ),
            },
        ),
    ] = Field(default_factory=str)

    @field_validator("brand", mode="before")
    @classmethod
    def validate_brand(cls, value: object) -> str:
        return product_brand(value)

    @field_validator("description", mode="before")
    @classmethod
    def validate_description(cls, value: object) -> str:
        return product_description(value)


MetadataProductIdentifier = Annotated[
    Identifier,
    # JSON Schema's ECMAScript `$` can precede a final line terminator.
    # Preserve Identifier's runtime validation while declaring the exact boundary.
    Field(json_schema_extra={"pattern": r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}(?![\s\S])"}),
]


class ProductMetadataBody(StrictModel):
    action: Literal["inventory.update-product-metadata"]
    product_id: MetadataProductIdentifier
    expected_revision: str = Field(
        pattern=revision_pattern(allow_zero=True),
        # JSON Schema uses search semantics; `$` can precede a final newline.
        # Keep the strict end assertion in its ECMA pattern, outside Rust validation.
        json_schema_extra={
            "pattern": revision_pattern(allow_zero=True).removesuffix("$") + r"(?![\s\S])"
        },
    )
    changes: ProductMetadataChangesBody


class LocationBody(StrictModel):
    action: Literal["inventory.add-location"]
    name: str = Field(min_length=1, max_length=MAX_LOCATION_NAME)


class LocationRevisionBody(StrictModel):
    location_id: Identifier
    expected_revision: str = Field(pattern=r"^[1-9][0-9]{0,18}$")


class RenameLocationBody(LocationRevisionBody):
    action: Literal["inventory.rename-location"]
    name: str = Field(min_length=1, max_length=MAX_LOCATION_NAME)


class ArchiveLocationBody(LocationRevisionBody):
    action: Literal["inventory.archive-location"]


class RestoreLocationBody(LocationRevisionBody):
    action: Literal["inventory.restore-location"]


Barcode = Annotated[str, Field(min_length=8, max_length=14, pattern=r"^(?:[0-9]{8}|[0-9]{12,14})$")]


class BarcodeQuery(StrictModel):
    barcode: Barcode


class LinkBarcodeBody(StrictModel):
    action: Literal["inventory.link-barcode"]
    barcode: Barcode
    product_id: Identifier


class RemoveBarcodeBody(StrictModel):
    action: Literal["inventory.remove-barcode"]
    barcode: Barcode
    product_id: Identifier
    association_id: Identifier


class TransferBody(StrictModel):
    action: Literal["inventory.transfer"]
    product_id: Identifier
    source_location: Identifier
    destination_location: Identifier
    quantity: Quantity


class IntakeBody(StrictModel):
    action: Literal["inventory.intake"]
    product_id: Identifier
    quantity: Quantity


StockReason = Annotated[str, Field(min_length=1, max_length=MAX_STOCK_REASON)]
SignedQuantity = Annotated[
    str,
    Field(min_length=1, max_length=20, pattern=r"^-?(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{0,5}[1-9])?$"),
]


class AdjustmentBody(StrictModel):
    action: Literal["inventory.adjust"]
    product_id: Identifier
    quantity: SignedQuantity
    reason: StockReason


class IntakeCorrectionBody(StrictModel):
    action: Literal["inventory.correct-intake"]
    product_id: Identifier
    movement_id: Identifier
    reason: StockReason


class ReplenishmentBody(StrictModel):
    action: Literal["inventory.configure-replenishment"]
    product_id: Identifier
    minimum: Quantity
    target: Quantity
    expected_revision: str = Field(pattern=r"^(?:0|[1-9][0-9]{0,18})$")


class PurchaseBody(StrictModel):
    action: Literal["shopping.purchase"]
    product_id: Identifier | None
    name: Annotated[str, Field(min_length=1, max_length=160)] | None
    quantity: Quantity
    base_unit: Annotated[BaseUnit, Field(strict=False)] = Field(
        default_factory=lambda: BaseUnit.PIECE
    )


class ReceivePurchaseBody(StrictModel):
    action: Literal["shopping.receive"]
    purchase_id: Identifier
    quantity: Quantity
    expected_revision: str = Field(pattern=r"^[1-9][0-9]{0,18}$")


class PostReceiptBody(StrictModel):
    action: Literal["shopping.post-receipt"]
    purchase_id: Identifier
    receipt_id: Identifier


def _literal_list_label(value: str) -> str:
    shopping_list_label_key(value)
    return value


ShoppingListLabel = Annotated[
    str,
    Field(
        description="Literal nonblank list name; outer spaces are preserved.",
        json_schema_extra={
            "minLength": 1,
            "maxLength": MAX_LIST_LABEL,
            "pattern": (
                r"^(?:[^\u0000-\u001f\u007f-\u009f\u2028\u2029\ud800-\udfff]"
                r"|[\ud800-\udbff][\udc00-\udfff])+(?![\s\S])"
            ),
        },
    ),
    AfterValidator(_literal_list_label),
]


class CreateShoppingListBody(StrictModel):
    action: Literal["shopping.create-list"]
    label: ShoppingListLabel


class RenameShoppingListBody(StrictModel):
    action: Literal["shopping.rename-list"]
    list_id: Identifier
    expected_revision: str = Field(pattern=revision_pattern(allow_zero=False))
    expected_label: ShoppingListLabel
    label: ShoppingListLabel


class ShoppingItemsQuery(PageQuery):
    list_id: Identifier | None = None


class AddExtraBody(StrictModel):
    action: Literal["shopping.add-extra"]
    product_id: Identifier | None
    name: Annotated[str, Field(min_length=1, max_length=160)] | None
    quantity: Quantity
    list_id: Identifier = Field(
        default_factory=str, description="Omission assigns the request to the household default."
    )
    base_unit: Annotated[BaseUnit, Field(strict=False)] = Field(
        default_factory=lambda: BaseUnit.PIECE
    )
    note: Annotated[
        str,
        Field(
            strict=True,
            description=(
                "Literal well-formed Unicode, at most 1,000 codepoints. Tabs, line feeds and "
                "carriage returns are preserved; other C0 controls, DEL and C1 controls "
                "and unpaired UTF-16 surrogates are rejected."
            ),
            json_schema_extra={
                "maxLength": MAX_SHOPPING_NOTE,
                "pattern": (
                    r"^(?:[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]"
                    r"|[\ud800-\udbff][\udc00-\udfff])*$"
                ),
            },
        ),
    ] = ""
    priority: Literal["low", "normal", "high", "urgent"] = "normal"

    @field_validator("note", mode="before")
    @classmethod
    def validate_note(cls, value: object) -> str:
        return shopping_note(value)

    @field_validator("priority", mode="before")
    @classmethod
    def validate_priority(cls, value: object) -> str:
        return shopping_priority(value).value


class ClearExtraBody(StrictModel):
    action: Literal["shopping.clear-extra"]
    extra_id: Identifier


class SessionSelectionBody(StrictModel):
    product_id: Identifier | None
    extra_id: Identifier | None
    quantity: Quantity
    base_unit: Annotated[BaseUnit, Field(strict=False)] = Field(
        default_factory=lambda: BaseUnit.PIECE
    )


class PurchaseSessionBody(StrictModel):
    action: Literal["shopping.record-session"]
    items: Annotated[
        list[SessionSelectionBody],
        Field(min_length=MIN_SESSION_ITEMS, max_length=MAX_SESSION_ITEMS),
    ]
    store_name: Annotated[str, Field(min_length=1, max_length=MAX_PURCHASE_STORE_NAME)] | None = (
        None
    )


class CancelPurchaseBalanceBody(StrictModel):
    action: Literal["shopping.cancel-balance"]
    purchase_id: Identifier
    reason: StockReason
    expected_revision: str = Field(pattern=r"^[1-9][0-9]{0,18}$")


class ReceiptCorrectionBody(StrictModel):
    purchase_id: Identifier
    receipt_id: Identifier
    reason: StockReason
    expected_revision: str = Field(pattern=r"^[1-9][0-9]{0,18}$")


class VoidReceiptBody(ReceiptCorrectionBody):
    action: Literal["shopping.void-receipt"]


class CorrectPostedReceiptBody(ReceiptCorrectionBody):
    action: Literal["shopping.correct-posted-receipt"]


class ReturnReceiptBody(ReceiptCorrectionBody):
    action: Literal["shopping.return-receipt"]


CatalogBody = Annotated[
    ProductBody
    | ProductMetadataBody
    | LinkBarcodeBody
    | RemoveBarcodeBody
    | LocationBody
    | RenameLocationBody
    | ArchiveLocationBody
    | RestoreLocationBody
    | TransferBody
    | IntakeBody
    | AdjustmentBody
    | IntakeCorrectionBody
    | ReplenishmentBody
    | PurchaseBody
    | ReceivePurchaseBody
    | PostReceiptBody
    | CreateShoppingListBody
    | RenameShoppingListBody
    | AddExtraBody
    | ClearExtraBody
    | PurchaseSessionBody
    | CancelPurchaseBalanceBody
    | VoidReceiptBody
    | CorrectPostedReceiptBody
    | ReturnReceiptBody,
    Field(discriminator="action"),
]


def create_inventory_router(
    context: Callable[[Request], TaskHTTPContext], *, security: Depends
) -> APIRouter:
    router = APIRouter(
        prefix="/api/v1/inventory",
        dependencies=[security, Depends(_require_context)],
        route_class=_JSONRoute,
    )

    @router.get("", response_model=InventoryView)
    def catalog(request: Request, query: Annotated[PageQuery, Query()]) -> InventoryView:
        return context(request).inventory().report(limit=query.limit, cursor=query.cursor)

    @router.get("/barcode", response_model=BarcodeLookup)
    def barcode(request: Request, query: Annotated[BarcodeQuery, Query()]) -> BarcodeLookup:
        return context(request).inventory().barcode(query.barcode)

    @router.get("/stock-attention", response_model=StockAttention)
    def stock_attention(request: Request, query: Annotated[_EmptyQuery, Query()]) -> StockAttention:
        return context(request).inventory().stock_attention()

    @router.get("/products/{product_id}/movements", response_model=MovementHistory)
    def history(
        request: Request, product_id: Identifier, query: Annotated[PageQuery, Query()]
    ) -> MovementHistory:
        return (
            context(request).inventory().history(product_id, limit=query.limit, cursor=query.cursor)
        )

    @router.get("/products/{product_id}/metadata", response_model=ProductMetadataView)
    def metadata(
        request: Request,
        product_id: MetadataProductIdentifier,
        query: Annotated[_EmptyQuery, Query()],
    ) -> ProductMetadataView:
        return context(request).inventory().metadata(product_id)

    @router.get("/purchases", response_model=PurchasesView)
    def purchases(request: Request, query: Annotated[PageQuery, Query()]) -> PurchasesView:
        return context(request).inventory().purchases(limit=query.limit, cursor=query.cursor)

    @router.get("/purchase-sessions", response_model=PurchaseSessionsView)
    def purchase_sessions(
        request: Request, query: Annotated[PageQuery, Query()]
    ) -> PurchaseSessionsView:
        return (
            context(request).inventory().purchase_sessions(limit=query.limit, cursor=query.cursor)
        )

    @router.get("/purchase-sessions/{session_id}", response_model=PurchaseSessionDetail)
    def purchase_session(
        request: Request, session_id: Identifier, query: Annotated[_EmptyQuery, Query()]
    ) -> PurchaseSessionDetail:
        return context(request).inventory().purchase_session(session_id)

    @router.get("/purchases/{purchase_id}/receipts", response_model=PhysicalReceiptsView)
    def physical_receipts(
        request: Request, purchase_id: Identifier, query: Annotated[PageQuery, Query()]
    ) -> PhysicalReceiptsView:
        return (
            context(request)
            .inventory()
            .physical_receipts(purchase_id, limit=query.limit, cursor=query.cursor)
        )

    @router.get("/shopping-lists", response_model=ShoppingListCatalog)
    def shopping_lists(
        request: Request, query: Annotated[PageQuery, Query()]
    ) -> ShoppingListCatalog:
        return (
            context(request)
            .inventory()
            .shopping_list_catalog(limit=query.limit, cursor=query.cursor)
        )

    @router.get("/shopping-lists/{list_id}", response_model=NamedShoppingListView)
    def shopping_list_identity(
        request: Request, list_id: Identifier, query: Annotated[_EmptyQuery, Query()]
    ) -> NamedShoppingListView:
        return context(request).inventory().named_shopping_list(list_id)

    @router.get("/shopping-list", response_model=ShoppingListView)
    def shopping_list(
        request: Request, query: Annotated[ShoppingItemsQuery, Query()]
    ) -> ShoppingListView:
        return (
            context(request)
            .inventory()
            .shopping_list(limit=query.limit, cursor=query.cursor, list_id=query.list_id)
        )

    @router.get("/shopping-list/annotated", response_model=AnnotatedShoppingListView)
    def annotated_shopping_list(
        request: Request, query: Annotated[ShoppingItemsQuery, Query()]
    ) -> AnnotatedShoppingListView:
        return (
            context(request)
            .inventory()
            .annotated_shopping_list(limit=query.limit, cursor=query.cursor, list_id=query.list_id)
        )

    @router.get("/shopping-attention", response_model=ShoppingAttention)
    def shopping_attention(
        request: Request, query: Annotated[_EmptyQuery, Query()]
    ) -> ShoppingAttention:
        return context(request).inventory().shopping_attention()

    @router.get("/shopping-list/{product_id}/sources", response_model=ShoppingSourcesView)
    def shopping_sources(
        request: Request, product_id: Identifier, query: Annotated[ShoppingItemsQuery, Query()]
    ) -> ShoppingSourcesView:
        return (
            context(request)
            .inventory()
            .shopping_sources(
                product_id, limit=query.limit, cursor=query.cursor, list_id=query.list_id
            )
        )

    @router.get(
        "/shopping-list/{product_id}/sources/annotated", response_model=AnnotatedShoppingSourcesView
    )
    def annotated_shopping_sources(
        request: Request, product_id: Identifier, query: Annotated[ShoppingItemsQuery, Query()]
    ) -> AnnotatedShoppingSourcesView:
        return (
            context(request)
            .inventory()
            .annotated_shopping_sources(
                product_id, limit=query.limit, cursor=query.cursor, list_id=query.list_id
            )
        )

    @router.post(
        "/commands",
        response_model=ReceiptResponse,
        openapi_extra={
            "parameters": [
                {"name": name, "in": "header", "required": True, "schema": {"type": "string"}}
                for name in ("Idempotency-Key", "Origin", "X-CSRF-Token")
            ]
        },
    )
    def command(
        request: Request, body: CatalogBody, query: Annotated[_EmptyQuery, Query()]
    ) -> ReceiptResponse:
        inventory, key = context(request).inventory_commands, _key(request)
        if isinstance(body, ProductBody):
            receipt = inventory.register(key, body.name, body.base_unit)
        elif isinstance(body, ProductMetadataBody):
            fields = body.changes.model_fields_set
            receipt = inventory.update_product_metadata(
                key,
                body.product_id,
                int(body.expected_revision),
                ProductMetadataChanges(
                    brand=body.changes.brand if "brand" in fields else None,
                    description=body.changes.description if "description" in fields else None,
                ),
            )
        elif isinstance(body, LinkBarcodeBody):
            receipt = inventory.link_barcode(key, body.barcode, body.product_id)
        elif isinstance(body, RemoveBarcodeBody):
            receipt = inventory.remove_barcode(
                key, body.barcode, body.product_id, body.association_id
            )
        elif isinstance(body, LocationBody):
            receipt = inventory.add_location(key, body.name)
        elif isinstance(body, RenameLocationBody):
            receipt = inventory.rename_location(
                key, body.location_id, body.name, int(body.expected_revision)
            )
        elif isinstance(body, ArchiveLocationBody):
            receipt = inventory.archive_location(key, body.location_id, int(body.expected_revision))
        elif isinstance(body, RestoreLocationBody):
            receipt = inventory.restore_location(key, body.location_id, int(body.expected_revision))
        elif isinstance(body, TransferBody):
            receipt = inventory.transfer(
                key,
                body.product_id,
                body.source_location,
                body.destination_location,
                MaterialQuantity(body.quantity),
            )
        elif isinstance(body, IntakeBody):
            receipt = inventory.intake(key, body.product_id, MaterialQuantity(body.quantity))
        elif isinstance(body, AdjustmentBody):
            receipt = inventory.adjust(key, body.product_id, body.quantity, body.reason)
        elif isinstance(body, IntakeCorrectionBody):
            receipt = inventory.correct_intake(key, body.product_id, body.movement_id, body.reason)
        elif isinstance(body, ReplenishmentBody):
            receipt = inventory.configure_replenishment(
                key,
                body.product_id,
                MaterialQuantity(body.minimum),
                MaterialQuantity(body.target),
                int(body.expected_revision),
            )
        elif isinstance(body, PurchaseBody):
            receipt = inventory.purchase(
                key,
                body.product_id,
                body.name,
                MaterialQuantity(body.quantity),
                base_unit=body.base_unit if "base_unit" in body.model_fields_set else None,
            )
        elif isinstance(body, ReceivePurchaseBody):
            receipt = inventory.receive_purchase(
                key, body.purchase_id, MaterialQuantity(body.quantity), int(body.expected_revision)
            )
        elif isinstance(body, CreateShoppingListBody):
            receipt = inventory.create_shopping_list(key, body.label)
        elif isinstance(body, RenameShoppingListBody):
            receipt = inventory.rename_shopping_list(
                key, body.list_id, int(body.expected_revision), body.expected_label, body.label
            )
        elif isinstance(body, AddExtraBody):
            receipt = inventory.add_extra(
                key,
                body.product_id,
                body.name,
                MaterialQuantity(body.quantity),
                annotation=ShoppingAnnotation(body.note, ShoppingPriority(body.priority))
                if body.model_fields_set & {"note", "priority"}
                else None,
                base_unit=body.base_unit if "base_unit" in body.model_fields_set else None,
                list_id=body.list_id if "list_id" in body.model_fields_set else None,
            )
        elif isinstance(body, ClearExtraBody):
            receipt = inventory.clear_extra(key, body.extra_id)
        elif isinstance(body, PurchaseSessionBody):
            receipt = inventory.record_purchase_session(
                key,
                tuple(
                    SessionSelection(
                        item.product_id,
                        item.extra_id,
                        MaterialQuantity(item.quantity),
                        item.base_unit if "base_unit" in item.model_fields_set else None,
                    )
                    for item in body.items
                ),
                store_name=body.store_name,
            )
        elif isinstance(body, CancelPurchaseBalanceBody):
            receipt = inventory.cancel_purchase_balance(
                key, body.purchase_id, body.reason, int(body.expected_revision)
            )
        elif isinstance(body, ReturnReceiptBody):
            receipt = inventory.return_posted_receipt(
                key, body.purchase_id, body.receipt_id, body.reason, int(body.expected_revision)
            )
        elif isinstance(body, CorrectPostedReceiptBody):
            receipt = inventory.correct_posted_receipt(
                key, body.purchase_id, body.receipt_id, body.reason, int(body.expected_revision)
            )
        elif isinstance(body, VoidReceiptBody):
            receipt = inventory.void_purchase_receipt(
                key, body.purchase_id, body.receipt_id, body.reason, int(body.expected_revision)
            )
        else:
            receipt = inventory.post_purchase_receipt(key, body.purchase_id, body.receipt_id)
        return _receipt(receipt)

    @router.get("/requests/{action}/{key}", response_model=ReceiptResponse)
    def original(
        action: CatalogAction,
        key: Identifier,
        request: Request,
        query: Annotated[_EmptyQuery, Query()],
    ) -> ReceiptResponse:
        return _receipt(context(request).inventory_original(action, key))

    return router
