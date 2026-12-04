"""Own physical movements and task-linked commitments in the caller's transaction."""

from collections.abc import Callable
from dataclasses import asdict, dataclass, replace
from enum import StrEnum
from typing import cast

from domus.application.authorization import HouseholdAccess, MembershipAuthorization
from domus.application.commands import AtomicCommands, Change
from domus.application.identity_ports import CurrentHuman
from domus.application.inventory_locations import (
    location_archive_block,
    location_is_archived,
    location_result,
    require_active_location,
)
from domus.application.inventory_ports import InventoryRecords
from domus.application.ports import Clock, Identifiers, Transactions, UnitOfWork
from domus.application.shopping_list import NamedShoppingListView, require_named_list
from domus.application.task_material_ports import InventoryMaterialResult, MaterialPostingRequest
from domus.domain.errors import Conflict, InvalidInput, NotFound, StorageFailure
from domus.domain.identity import HumanIdentity, Permission, validate_revision
from domus.domain.inventory import (
    MAX_NAMED_LOCATIONS,
    MAX_STOCK_UNITS,
    PANTRY,
    BarcodeAssociation,
    BaseUnit,
    CatalogProduct,
    EffectKind,
    InventoryEffect,
    MovementKind,
    ReplenishmentPolicy,
    StockMovement,
    StockTransfer,
    StorageLocation,
    canonical_gtin,
    stock_quantity,
    stock_units,
    validate_location_name,
    validate_stock_reason,
)
from domus.domain.product_metadata import ProductMetadataChanges, validate_metadata_revision
from domus.domain.shopping import (
    MAX_SESSION_ITEMS,
    MIN_SESSION_ITEMS,
    Purchase,
    PurchaseCancellation,
    PurchaseReceipt,
    PurchaseReceiptVoid,
    PurchaseSession,
    SessionSelection,
)
from domus.domain.shopping_annotations import ShoppingAnnotation
from domus.domain.shopping_lists import NamedShoppingList, shopping_list_label_key
from domus.domain.shopping_needs import ShoppingExtra
from domus.domain.storage import CommandKey, JsonDocument, Receipt, validate_identifier
from domus.domain.task_material_values import (
    MaterialBinding,
    MaterialPendingReason,
    MaterialQuantity,
)
from domus.domain.task_materials import MaterialPosting
from domus.domain.task_values import validate_task_text


@dataclass(frozen=True, slots=True)
class InventorySettlement:
    records: InventoryRecords
    clock: Clock
    identifiers: Identifiers

    def resolve(
        self, household_id: str, actor_member_id: str, reference_id: str
    ) -> MaterialBinding | None:
        # TaskMaterialAccess has already proved actor and household inside this unit.
        binding = self.records.material(household_id, reference_id)
        if binding is not None and location_is_archived(
            self.records, household_id, binding.location_id
        ):
            return None
        return binding

    def settle(self, request: MaterialPostingRequest) -> InventoryMaterialResult:
        intent = request.intent
        home, reference = intent.household_id, intent.line.binding.reference_id
        previous = self.records.movement(home, request.source_key)
        if previous is not None:
            return InventoryMaterialResult(posting=previous.posting)
        if self.records.material(home, reference) != intent.line.binding:
            return InventoryMaterialResult(pending_reason=MaterialPendingReason.BINDING_CHANGED)
        if location_is_archived(self.records, home, intent.line.binding.location_id):
            return InventoryMaterialResult(pending_reason=MaterialPendingReason.LOCATION_ARCHIVED)
        quantity = cast(MaterialQuantity, intent.quantity)
        used = stock_units(quantity)
        corrects = None
        if intent.posting is not None:
            corrects = intent.posting.movement_id
            original = self.records.movement_by_id(home, corrects)
            if original is None or original.posting != intent.posting:
                raise StorageFailure("invalid_inventory_posting_source")
            used -= stock_units(intent.posting.quantity)
        reservation = next(
            (
                item
                for item in self.records.effects(home, (intent.occurrence_id,))
                if item.kind is EffectKind.RESERVATION
                and item.reference_id == reference
                and item.line_id == intent.line.line_id
            ),
            None,
        )
        balance = self.records.balance(home, reference)
        available = balance - self.records.reserved(home, reference)
        usable = available + (0 if reservation is None else reservation.remaining)
        if used > usable or balance - used > MAX_STOCK_UNITS:
            return InventoryMaterialResult(pending_reason=MaterialPendingReason.STOCK_SHORTAGE)
        if reservation is not None and used > 0:
            self.records.update_effect(
                replace(
                    reservation,
                    remaining=max(0, reservation.remaining - used),
                    revision=reservation.revision + 1,
                ),
                reservation.revision,
            )
        posted = MaterialPosting(
            intent.intent_id,
            home,
            intent.occurrence_id,
            intent.cycle_id,
            intent.line.line_id,
            reference,
            intent.line.binding.revision,
            intent.revision,
            intent.effect_revision,
            quantity,
            self.identifiers.new(),
            self.identifiers.new(),
            self.clock.now(),
        )
        self.records.append(
            StockMovement(
                home,
                reference,
                posted.movement_id,
                request.source_key,
                request.actor_member_id,
                -used,
                posted.posted_at,
                intent.reason,
                MovementKind.TASK_CONSUMPTION if corrects is None else MovementKind.TASK_CORRECTION,
                posted,
                corrects,
            ),
            balance - used,
        )
        return InventoryMaterialResult(posting=posted)


class CatalogAction(StrEnum):
    REGISTER = "inventory.register-product"
    UPDATE_PRODUCT_METADATA = "inventory.update-product-metadata"
    LINK_BARCODE = "inventory.link-barcode"
    REMOVE_BARCODE = "inventory.remove-barcode"
    ADD_LOCATION = "inventory.add-location"
    RENAME_LOCATION = "inventory.rename-location"
    ARCHIVE_LOCATION = "inventory.archive-location"
    RESTORE_LOCATION = "inventory.restore-location"
    TRANSFER = "inventory.transfer"
    INTAKE = "inventory.intake"
    ADJUST = "inventory.adjust"
    CORRECT_INTAKE = "inventory.correct-intake"
    CONFIGURE_REPLENISHMENT = "inventory.configure-replenishment"
    PURCHASE = "shopping.purchase"
    RECEIVE_PURCHASE = "shopping.receive"
    POST_RECEIPT = "shopping.post-receipt"
    CREATE_LIST = "shopping.create-list"
    RENAME_LIST = "shopping.rename-list"
    ADD_EXTRA = "shopping.add-extra"
    CLEAR_EXTRA = "shopping.clear-extra"
    RECORD_SESSION = "shopping.record-session"
    CANCEL_BALANCE = "shopping.cancel-balance"
    VOID_RECEIPT = "shopping.void-receipt"
    CORRECT_POSTED_RECEIPT = "shopping.correct-posted-receipt"
    RETURN_RECEIPT = "shopping.return-receipt"


def _permission(action: str) -> Permission:
    if action == CatalogAction.ADD_EXTRA:
        return Permission.SHOPPING_REQUEST
    if action in (
        CatalogAction.PURCHASE,
        CatalogAction.RECEIVE_PURCHASE,
        CatalogAction.CREATE_LIST,
        CatalogAction.RENAME_LIST,
        CatalogAction.CLEAR_EXTRA,
        CatalogAction.RECORD_SESSION,
        CatalogAction.CANCEL_BALANCE,
        CatalogAction.VOID_RECEIPT,
    ):
        return Permission.SHOPPING_MANAGE
    return Permission.INVENTORY_MANAGE


def _catalog_authorization(access: HouseholdAccess, action: str) -> MembershipAuthorization:
    return MembershipAuthorization(
        access,
        action,
        _permission(action),
        additional_permission=Permission.SHOPPING_MANAGE
        if action in (CatalogAction.CORRECT_POSTED_RECEIPT, CatalogAction.RETURN_RECEIPT)
        else None,
    )


def _stock_balance(stock: InventoryRecords, home: str, reference: str, delta: int) -> int:
    balance = stock.balance(home, reference) + delta
    if balance < stock.reserved(home, reference):
        raise Conflict("inventory_insufficient_stock")
    if balance > MAX_STOCK_UNITS:
        raise Conflict("inventory_stock_capacity")
    return balance


def _shopping_quantity(quantity: MaterialQuantity, unit: BaseUnit) -> int:
    if quantity.is_zero:
        raise InvalidInput("invalid_material_quantity")
    if quantity.precision > unit.precision:
        raise InvalidInput("invalid_material_precision")
    return stock_units(quantity)


def _shopping_unit(supplied: BaseUnit | None, *, stored: BaseUnit | None = None) -> BaseUnit:
    if supplied is not None and (
        not isinstance(supplied, BaseUnit) or (stored is not None and supplied is not stored)
    ):
        raise InvalidInput("invalid_inventory_unit")
    return stored if stored is not None else supplied if supplied is not None else BaseUnit.PIECE


def _shopping_item(
    product_id: str | None,
    name: str | None,
    quantity: MaterialQuantity,
    base_unit: BaseUnit | None = None,
) -> JsonDocument:
    if (product_id is None) == (name is None):
        raise InvalidInput("invalid_shopping_item")
    if name is not None:
        validate_task_text(name, 160, required=True)
    _shopping_unit(base_unit)
    return JsonDocument.from_value(
        {
            "product_id": product_id,
            "name": name,
            "quantity": quantity.value,
            **({} if base_unit is None else {"base_unit": base_unit.value}),
        }
    )


@dataclass(frozen=True, slots=True)
class InventoryCommands:
    """Catalog and task integration use the same scoped physical ledger."""

    transactions: Transactions
    actor: CurrentHuman
    clock: Clock
    identifiers: Identifiers
    household_id: str = "home"

    def _execute(
        self,
        action: str,
        key: str,
        payload: JsonDocument,
        apply: Callable[[UnitOfWork, str, CommandKey], JsonDocument],
    ) -> Receipt:
        human = self.actor.current()
        command = CommandKey(self.household_id, human.ha_user_id, action, key)
        access = HouseholdAccess(human)
        authority = _catalog_authorization(access, action)

        def change(unit: UnitOfWork) -> Change:
            member = access.require(unit, self.household_id, authority.permission)
            result = apply(unit, member.member_id, command)
            return Change(result, payload, JsonDocument.from_value({"version": 1, "kind": action}))

        return AtomicCommands(self.transactions, authority, self.clock, self.identifiers).execute(
            command, payload, change
        )

    def receive(self, key: str, binding: MaterialBinding, quantity: MaterialQuantity) -> Receipt:
        binding.require_quantity(quantity)
        if binding.household_id != self.household_id or binding.revision != 1 or quantity.is_zero:
            raise InvalidInput("invalid_inventory_receipt")
        payload = JsonDocument.from_value({"binding": asdict(binding), "quantity": quantity.value})

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            stock = unit.inventory
            home, reference = binding.household_id, binding.reference_id
            current = stock.material(home, reference)
            if current is None:
                stock.add_material(binding)
            elif current != binding:
                raise Conflict("inventory_binding_changed")
            movement = self._receive_stock(stock, binding, quantity, member, command)
            return JsonDocument.from_value({"movement_id": movement.movement_id})

        return self._execute("inventory.receive", key, payload, apply)

    def _receive_stock(
        self,
        stock: InventoryRecords,
        binding: MaterialBinding,
        quantity: MaterialQuantity,
        member: str,
        command: CommandKey,
        *,
        source_key: str | None = None,
    ) -> StockMovement:
        home, reference = binding.household_id, binding.reference_id
        require_active_location(stock, home, binding.location_id)
        received = stock_units(quantity)
        balance = stock.balance(home, reference) + received
        if balance > MAX_STOCK_UNITS:
            raise Conflict("inventory_stock_capacity")
        movement = StockMovement(
            home,
            reference,
            self.identifiers.new(),
            source_key or JsonDocument.from_value(asdict(command)).fingerprint,
            member,
            received,
            self.clock.now(),
            "receipt",
            MovementKind.INTAKE,
        )
        stock.append(movement, balance)
        return movement

    def register(self, key: str, name: str, base_unit: BaseUnit) -> Receipt:
        validate_task_text(name, 160, required=True)
        if not isinstance(base_unit, BaseUnit):
            raise InvalidInput("invalid_inventory_unit")
        payload = JsonDocument.from_value({"name": name, "base_unit": base_unit.value})

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            product = CatalogProduct(
                self.identifiers.new(), self.identifiers.new(), name, base_unit
            )
            unit.inventory.add_material(product.binding(self.household_id))
            unit.inventory.add_product(self.household_id, product)
            return JsonDocument.from_value({"product_id": product.product_id, **payload.decode()})

        return self._execute(CatalogAction.REGISTER.value, key, payload, apply)

    def update_product_metadata(
        self,
        key: str,
        product_id: str,
        expected_revision: int,
        changes: ProductMetadataChanges,
    ) -> Receipt:
        validate_identifier(product_id)
        validate_metadata_revision(expected_revision)
        payload = JsonDocument.from_value(
            {
                "product_id": product_id,
                "expected_revision": str(expected_revision),
                "changes": {
                    name: value for name, value in asdict(changes).items() if value is not None
                },
            }
        )

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            stock, home = unit.inventory, self.household_id
            self._product(stock, product_id)
            current = stock.metadata(home, product_id)
            if current.revision != expected_revision:
                raise Conflict("revision_conflict")
            updated = current.change(changes)
            stock.save_metadata(home, product_id, updated, expected_revision)
            return JsonDocument.from_value(
                {
                    "product_id": product_id,
                    "brand": updated.brand,
                    "description": updated.description,
                    "revision": str(updated.revision),
                }
            )

        return self._execute(CatalogAction.UPDATE_PRODUCT_METADATA.value, key, payload, apply)

    def add_location(self, key: str, name: str) -> Receipt:
        validate_location_name(name)
        payload = JsonDocument.from_value({"name": name})

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            home, stock = self.household_id, unit.inventory
            locations = stock.locations(home)
            if any(location.name.casefold() == name.casefold() for location in locations):
                raise Conflict("inventory_location_exists")
            if len(locations) >= MAX_NAMED_LOCATIONS:
                raise Conflict("inventory_location_limit")
            location = StorageLocation(self.identifiers.new(), name)
            if stock.location_is_used(home, location.location_id):
                raise StorageFailure("inventory_location_identity_conflict")
            stock.add_location(home, location)
            # Preserve the original add-location receipt contract across migration.
            return JsonDocument.from_value({"location_id": location.location_id, "name": name})

        return self._execute(CatalogAction.ADD_LOCATION.value, key, payload, apply)

    def _named_location(
        self, stock: InventoryRecords, location_id: str, expected_revision: int
    ) -> StorageLocation:
        current = stock.location(self.household_id, location_id)
        if current is None:
            raise NotFound("inventory_location_missing")
        if current.revision != expected_revision:
            raise Conflict("revision_conflict")
        return current

    def rename_location(
        self, key: str, location_id: str, name: str, expected_revision: int
    ) -> Receipt:
        validate_identifier(location_id)
        validate_location_name(name)
        validate_revision(expected_revision)
        payload = JsonDocument.from_value(
            {"location_id": location_id, "name": name, "expected_revision": str(expected_revision)}
        )

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            stock, home = unit.inventory, self.household_id
            current = self._named_location(stock, location_id, expected_revision)
            updated = current.rename(name)
            if any(
                item.location_id != location_id and item.name.casefold() == name.casefold()
                for item in stock.locations(home)
            ):
                raise Conflict("inventory_location_exists")
            stock.save_location(home, updated, expected_revision)
            return location_result(updated)

        return self._execute(CatalogAction.RENAME_LOCATION.value, key, payload, apply)

    def archive_location(self, key: str, location_id: str, expected_revision: int) -> Receipt:
        return self._set_location_archived(key, location_id, expected_revision, archived=True)

    def restore_location(self, key: str, location_id: str, expected_revision: int) -> Receipt:
        return self._set_location_archived(key, location_id, expected_revision, archived=False)

    def _set_location_archived(
        self, key: str, location_id: str, expected_revision: int, *, archived: bool
    ) -> Receipt:
        validate_identifier(location_id)
        validate_revision(expected_revision)
        payload = JsonDocument.from_value(
            {"location_id": location_id, "expected_revision": str(expected_revision)}
        )

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            stock, home = unit.inventory, self.household_id
            current = self._named_location(stock, location_id, expected_revision)
            updated = current.set_archived(archived)
            if archived:
                block = location_archive_block(unit, home, location_id)
                if block is not None:
                    raise Conflict(block.value)
            stock.save_location(home, updated, expected_revision)
            return location_result(updated)

        action = CatalogAction.ARCHIVE_LOCATION if archived else CatalogAction.RESTORE_LOCATION
        return self._execute(action.value, key, payload, apply)

    def link_barcode(self, key: str, barcode: str, product_id: str) -> Receipt:
        canonical = canonical_gtin(barcode)
        validate_identifier(product_id)
        payload = JsonDocument.from_value({"barcode": canonical, "product_id": product_id})

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            stock = unit.inventory
            self._product(stock, product_id)
            if stock.barcode(self.household_id, canonical) is not None:
                raise Conflict("inventory_barcode_linked")
            association = BarcodeAssociation(canonical, self.identifiers.new(), product_id)
            stock.link_barcode(self.household_id, association)
            return JsonDocument.from_value(asdict(association))

        return self._execute(CatalogAction.LINK_BARCODE.value, key, payload, apply)

    def remove_barcode(
        self, key: str, barcode: str, product_id: str, association_id: str
    ) -> Receipt:
        association = BarcodeAssociation(canonical_gtin(barcode), association_id, product_id)
        payload = JsonDocument.from_value(asdict(association))

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            unit.inventory.remove_barcode(self.household_id, association)
            return payload

        return self._execute(CatalogAction.REMOVE_BARCODE.value, key, payload, apply)

    def transfer(
        self, key: str, product_id: str, source: str, destination: str, quantity: MaterialQuantity
    ) -> Receipt:
        for identifier in (product_id, source, destination):
            validate_identifier(identifier)
        if source == destination:
            raise InvalidInput("inventory_same_location")
        payload = JsonDocument.from_value(
            {
                "product_id": product_id,
                "source_location": source,
                "destination_location": destination,
                "quantity": quantity.value,
            }
        )

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            home, stock = self.household_id, unit.inventory
            product = self._product(stock, product_id)
            moved = _shopping_quantity(quantity, product.base_unit)
            locations = {PANTRY, *(location.location_id for location in stock.locations(home))}
            if source not in locations or destination not in locations:
                raise NotFound("inventory_location_missing")
            require_active_location(stock, home, source)
            require_active_location(stock, home, destination)
            references = stock.location_bindings(home, product_id)
            source_reference = references.get(source)
            if source_reference is None:
                raise Conflict("inventory_insufficient_stock")
            source_balance = _stock_balance(stock, home, source_reference, -moved)
            destination_reference = references.get(destination)
            if destination_reference is None:
                destination_reference = self.identifiers.new()
                stock.add_material(
                    product.binding(home, location=destination, reference=destination_reference)
                )
            destination_balance = _stock_balance(stock, home, destination_reference, moved)

            transfer = StockTransfer(
                self.identifiers.new(),
                product_id,
                source,
                destination,
                self.identifiers.new(),
                self.identifiers.new(),
            )
            timestamp = self.clock.now()
            source_key = JsonDocument.from_value(asdict(command)).fingerprint
            for reference, movement_id, delta, balance, leg in (
                (source_reference, transfer.withdrawal_id, -moved, source_balance, "out"),
                (destination_reference, transfer.deposit_id, moved, destination_balance, "in"),
            ):
                stock.append(
                    StockMovement(
                        home,
                        reference,
                        movement_id,
                        f"{source_key}:{leg}",
                        member,
                        delta,
                        timestamp,
                        "",
                        MovementKind.TRANSFER,
                        transfer_id=transfer.transfer_id,
                    ),
                    balance,
                )
            stock.add_transfer(home, transfer)
            return JsonDocument.from_value(
                {
                    **asdict(transfer),
                    "base_unit": product.base_unit.value,
                    "quantity": quantity.value,
                }
            )

        return self._execute(CatalogAction.TRANSFER.value, key, payload, apply)

    def intake(self, key: str, product_id: str, quantity: MaterialQuantity) -> Receipt:
        if quantity.is_zero:
            raise InvalidInput("invalid_inventory_receipt")
        payload = JsonDocument.from_value({"product_id": product_id, "quantity": quantity.value})

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            stock = unit.inventory
            product = self._product(stock, product_id)
            binding = product.binding(self.household_id)
            binding.require_quantity(quantity)
            movement = self._receive_stock(stock, binding, quantity, member, command)
            return JsonDocument.from_value(
                {
                    "product_id": product.product_id,
                    "movement_id": movement.movement_id,
                    "base_unit": product.base_unit.value,
                    "quantity": quantity.value,
                }
            )

        return self._execute(CatalogAction.INTAKE.value, key, payload, apply)

    def adjust(self, key: str, product_id: str, quantity: str, reason: str) -> Receipt:
        validate_stock_reason(reason)
        magnitude = MaterialQuantity(quantity.removeprefix("-"))
        if magnitude.is_zero:
            raise InvalidInput("invalid_material_quantity")
        delta = stock_units(magnitude)
        if quantity.startswith("-"):
            delta = -delta
        payload = JsonDocument.from_value(
            {"product_id": product_id, "quantity": quantity, "reason": reason}
        )

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            stock = unit.inventory
            product = self._product(stock, product_id)
            product.binding(self.household_id).require_quantity(magnitude)
            return self._change_stock(
                stock, product, member, command, delta, reason, MovementKind.ADJUSTMENT
            )

        return self._execute(CatalogAction.ADJUST.value, key, payload, apply)

    def correct_intake(self, key: str, product_id: str, movement_id: str, reason: str) -> Receipt:
        validate_stock_reason(reason)
        payload = JsonDocument.from_value(
            {"product_id": product_id, "movement_id": movement_id, "reason": reason}
        )

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            home, stock = self.household_id, unit.inventory
            product = self._product(stock, product_id)
            original = self._intake_to_correct(stock, product, movement_id)
            if unit.shopping.is_receipt_movement(home, movement_id):
                raise Conflict("shopping_receipt_requires_linked_correction")
            return self._change_stock(
                stock,
                product,
                member,
                command,
                -original.delta,
                reason,
                MovementKind.INTAKE_CORRECTION,
                corrects=original.movement_id,
            )

        return self._execute(CatalogAction.CORRECT_INTAKE.value, key, payload, apply)

    def _intake_to_correct(
        self, stock: InventoryRecords, product: CatalogProduct, movement_id: str
    ) -> StockMovement:
        home = self.household_id
        original = stock.movement_by_id(home, movement_id)
        if original is None or original.reference_id != product.reference_id:
            raise NotFound("inventory_movement_missing")
        if original.kind is not MovementKind.INTAKE:
            raise InvalidInput("inventory_correction_requires_intake")
        if stock.correction_id(home, movement_id) is not None:
            raise Conflict("inventory_intake_corrected")
        return original

    def _product(self, stock: InventoryRecords, product_id: str) -> CatalogProduct:
        product = stock.product(self.household_id, product_id)
        if product is None:
            raise NotFound("inventory_product_missing")
        return product

    def configure_replenishment(
        self,
        key: str,
        product_id: str,
        minimum: MaterialQuantity,
        target: MaterialQuantity,
        expected_revision: int,
    ) -> Receipt:
        if expected_revision != 0:
            validate_revision(expected_revision)
        payload = JsonDocument.from_value(
            {
                "product_id": product_id,
                "minimum": minimum.value,
                "target": target.value,
                "expected_revision": str(expected_revision),
            }
        )

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            stock, home = unit.inventory, self.household_id
            binding = self._product(stock, product_id).binding(home)
            binding.require_quantity(minimum)
            binding.require_quantity(target)
            current = stock.replenishment(home, product_id)
            if current.revision != expected_revision:
                raise Conflict("revision_conflict")
            policy = ReplenishmentPolicy(
                stock_units(minimum), stock_units(target), current.revision + 1
            )
            stock.save_replenishment(home, product_id, policy)
            return JsonDocument.from_value(
                {
                    "product_id": product_id,
                    "minimum": minimum.value,
                    "target": target.value,
                    "revision": str(policy.revision),
                }
            )

        return self._execute(CatalogAction.CONFIGURE_REPLENISHMENT.value, key, payload, apply)

    def _change_stock(
        self,
        stock: InventoryRecords,
        product: CatalogProduct,
        member: str,
        command: CommandKey,
        delta: int,
        reason: str,
        kind: MovementKind,
        *,
        corrects: str | None = None,
        source_key: str | None = None,
    ) -> JsonDocument:
        home, reference = self.household_id, product.reference_id
        balance = _stock_balance(stock, home, reference, delta)
        movement = StockMovement(
            home,
            reference,
            self.identifiers.new(),
            source_key or JsonDocument.from_value(asdict(command)).fingerprint,
            member,
            delta,
            self.clock.now(),
            reason,
            kind,
            corrects=corrects,
        )
        stock.append(movement, balance)
        return JsonDocument.from_value(
            {
                "product_id": product.product_id,
                "movement_id": movement.movement_id,
                "base_unit": product.base_unit.value,
                "quantity": stock_quantity(delta),
                "corrects": corrects,
            }
        )

    def original(self, action: CatalogAction, key: str, human: HumanIdentity) -> Receipt:
        with self.transactions.read() as unit:
            home = self.household_id
            command = CommandKey(home, human.ha_user_id, action.value, key)
            _catalog_authorization(HouseholdAccess(human), action).require(command, unit)
            receipt = unit.receipts.get(command)
            if receipt is None:
                raise NotFound("operation_missing")
            return receipt

    def _record_purchase(
        self,
        unit: UnitOfWork,
        member: str,
        created_at: int,
        product_id: str | None,
        name: str | None,
        quantity: MaterialQuantity,
        *,
        base_unit: BaseUnit | None = None,
    ) -> str:
        home = self.household_id
        if product_id is not None:
            product = self._product(unit.inventory, product_id)
            label, effective_unit = (
                product.name,
                _shopping_unit(base_unit, stored=product.base_unit),
            )
            if unit.shopping.outstanding(home, product_id):
                raise Conflict("shopping_purchase_open")
        else:
            assert name is not None
            label, effective_unit = name, _shopping_unit(base_unit)
        purchased = _shopping_quantity(quantity, effective_unit)
        purchase_id = self.identifiers.new()
        unit.shopping.add_purchase(
            home,
            Purchase(
                purchase_id,
                product_id,
                label,
                effective_unit,
                purchased,
                0,
                0,
                1,
                member,
                created_at,
            ),
        )
        return purchase_id

    def purchase(
        self,
        key: str,
        product_id: str | None,
        name: str | None,
        quantity: MaterialQuantity,
        *,
        base_unit: BaseUnit | None = None,
    ) -> Receipt:
        payload = _shopping_item(product_id, name, quantity, base_unit)

        def apply(unit: UnitOfWork, member: str, _command: CommandKey) -> JsonDocument:
            purchase_id = self._record_purchase(
                unit, member, self.clock.now(), product_id, name, quantity, base_unit=base_unit
            )
            return JsonDocument.from_value({"purchase_id": purchase_id})

        return self._execute(CatalogAction.PURCHASE.value, key, payload, apply)

    def record_purchase_session(
        self, key: str, items: tuple[SessionSelection, ...], *, store_name: str | None = None
    ) -> Receipt:
        selected = {(item.product_id, item.extra_id) for item in items}
        if not MIN_SESSION_ITEMS <= len(items) <= MAX_SESSION_ITEMS or len(selected) != len(items):
            raise InvalidInput("invalid_shopping_session")
        if any((product is None) == (extra is None) for product, extra in selected):
            raise InvalidInput("invalid_shopping_item")
        for item in items:
            _shopping_unit(item.base_unit)
        payload = JsonDocument.from_value(
            {
                "items": [
                    {
                        "product_id": item.product_id,
                        "extra_id": item.extra_id,
                        "quantity": item.quantity.value,
                        **({} if item.base_unit is None else {"base_unit": item.base_unit.value}),
                    }
                    for item in items
                ],
                **({} if store_name is None else {"store_name": store_name}),
            }
        )

        def apply(unit: UnitOfWork, member: str, _command: CommandKey) -> JsonDocument:
            home = self.household_id
            session = PurchaseSession(self.identifiers.new(), member, self.clock.now(), store_name)
            purchase_ids = []
            for item in items:
                name = None
                base_unit = item.base_unit
                if item.extra_id is not None:
                    extra = unit.shopping.extra(home, item.extra_id)
                    if extra is None or extra.product_id is not None:
                        raise NotFound("shopping_extra_missing")
                    if extra.cleared_at is not None:
                        raise Conflict("shopping_extra_cleared")
                    name = extra.name
                    base_unit = _shopping_unit(item.base_unit, stored=extra.base_unit)
                purchase_ids.append(
                    self._record_purchase(
                        unit,
                        member,
                        session.created_at,
                        item.product_id,
                        name,
                        item.quantity,
                        base_unit=base_unit,
                    )
                )
            unit.shopping.add_session(home, session, tuple(purchase_ids))
            return JsonDocument.from_value(
                {
                    "session_id": session.session_id,
                    "purchase_ids": purchase_ids,
                    **({} if session.store_name is None else {"store_name": session.store_name}),
                }
            )

        return self._execute(CatalogAction.RECORD_SESSION.value, key, payload, apply)

    def create_shopping_list(self, key: str, label: str) -> Receipt:
        shopping_list_label_key(label)
        payload = JsonDocument.from_value({"label": label})

        def apply(unit: UnitOfWork, _member: str, _command: CommandKey) -> JsonDocument:
            value = NamedShoppingList(self.identifiers.new(), label, 1, self.clock.now())
            unit.shopping_lists.create(self.household_id, value)
            return JsonDocument.from_value(asdict(NamedShoppingListView.from_record(value)))

        return self._execute(CatalogAction.CREATE_LIST.value, key, payload, apply)

    def rename_shopping_list(
        self, key: str, list_id: str, expected_revision: int, expected_label: str, label: str
    ) -> Receipt:
        validate_identifier(list_id)
        validate_revision(expected_revision)
        shopping_list_label_key(expected_label)
        shopping_list_label_key(label)
        payload = JsonDocument.from_value(
            {
                "list_id": list_id,
                "expected_revision": str(expected_revision),
                "expected_label": expected_label,
                "label": label,
            }
        )

        def apply(unit: UnitOfWork, _member: str, _command: CommandKey) -> JsonDocument:
            previous = require_named_list(unit, self.household_id, list_id)
            value = previous.rename(label, expected_revision, expected_label)
            unit.shopping_lists.rename(self.household_id, previous, value)
            return JsonDocument.from_value(asdict(NamedShoppingListView.from_record(value)))

        return self._execute(CatalogAction.RENAME_LIST.value, key, payload, apply)

    def add_extra(
        self,
        key: str,
        product_id: str | None,
        name: str | None,
        quantity: MaterialQuantity,
        *,
        annotation: ShoppingAnnotation | None = None,
        base_unit: BaseUnit | None = None,
        list_id: str | None = None,
    ) -> Receipt:
        payload = _shopping_item(product_id, name, quantity, base_unit)
        if annotation is not None:
            if not isinstance(annotation, ShoppingAnnotation):
                raise InvalidInput("invalid_shopping_annotation")
            payload = JsonDocument.from_value(
                payload.decode() | {"note": annotation.note, "priority": annotation.priority.value}
            )
        effective_annotation = ShoppingAnnotation() if annotation is None else annotation
        target_fields: dict[str, str] = {}
        if list_id is not None:
            validate_identifier(list_id)
            target_fields["list_id"] = list_id
            payload = JsonDocument.from_value(payload.decode() | target_fields)

        def apply(unit: UnitOfWork, member: str, _command: CommandKey) -> JsonDocument:
            if list_id is not None:
                require_named_list(unit, self.household_id, list_id)
            if product_id is None:
                assert name is not None
                label, effective_unit = name, _shopping_unit(base_unit)
            else:
                product = self._product(unit.inventory, product_id)
                label, effective_unit = (
                    product.name,
                    _shopping_unit(base_unit, stored=product.base_unit),
                )
            extra = ShoppingExtra(
                self.identifiers.new(),
                product_id,
                label,
                effective_unit,
                _shopping_quantity(quantity, effective_unit),
                member,
                self.clock.now(),
                annotation=effective_annotation,
            )
            if list_id is None:
                unit.shopping.add_extra(self.household_id, extra)
            else:
                unit.shopping.add_extra(self.household_id, extra, list_id=list_id)
            return JsonDocument.from_value({"extra_id": extra.extra_id, **target_fields})

        return self._execute(CatalogAction.ADD_EXTRA.value, key, payload, apply)

    def clear_extra(self, key: str, extra_id: str) -> Receipt:
        payload = JsonDocument.from_value({"extra_id": extra_id})

        def apply(unit: UnitOfWork, member: str, _command: CommandKey) -> JsonDocument:
            home = self.household_id
            extra = unit.shopping.extra(home, extra_id)
            if extra is None:
                raise NotFound("shopping_extra_missing")
            if extra.cleared_at is not None:
                raise Conflict("shopping_extra_cleared")
            unit.shopping.clear_extra(home, extra_id, member, self.clock.now())
            return payload

        return self._execute(CatalogAction.CLEAR_EXTRA.value, key, payload, apply)

    def _purchase(self, unit: UnitOfWork, purchase_id: str) -> Purchase:
        purchase = unit.shopping.purchase(self.household_id, purchase_id)
        if purchase is None:
            raise NotFound("shopping_purchase_missing")
        return purchase

    def receive_purchase(
        self, key: str, purchase_id: str, quantity: MaterialQuantity, expected_revision: int
    ) -> Receipt:
        validate_revision(expected_revision)
        payload = JsonDocument.from_value(
            {
                "purchase_id": purchase_id,
                "quantity": quantity.value,
                "expected_revision": str(expected_revision),
            }
        )

        def apply(unit: UnitOfWork, member: str, _command: CommandKey) -> JsonDocument:
            purchase = self._purchase(unit, purchase_id)
            received = _shopping_quantity(quantity, purchase.base_unit)
            changed = purchase.receive(received, expected_revision)
            receipt_id = self.identifiers.new()
            home = self.household_id
            unit.shopping.add_receipt(
                home,
                PurchaseReceipt(receipt_id, purchase_id, received, member, self.clock.now(), None),
            )
            unit.shopping.update_purchase(home, changed)
            return JsonDocument.from_value({"purchase_id": purchase_id, "receipt_id": receipt_id})

        return self._execute(CatalogAction.RECEIVE_PURCHASE.value, key, payload, apply)

    def cancel_purchase_balance(
        self, key: str, purchase_id: str, reason: str, expected_revision: int
    ) -> Receipt:
        validate_revision(expected_revision)
        validate_stock_reason(reason)
        payload = JsonDocument.from_value(
            {
                "purchase_id": purchase_id,
                "reason": reason,
                "expected_revision": str(expected_revision),
            }
        )

        def apply(unit: UnitOfWork, member: str, _command: CommandKey) -> JsonDocument:
            purchase = self._purchase(unit, purchase_id).cancel_balance(expected_revision)
            unit.shopping.update_purchase(self.household_id, purchase)
            unit.shopping.add_cancellation(
                self.household_id,
                PurchaseCancellation(
                    purchase_id, purchase.cancelled, reason, member, self.clock.now()
                ),
            )
            return JsonDocument.from_value(
                {
                    "purchase_id": purchase_id,
                    "cancelled": stock_quantity(purchase.cancelled),
                    "revision": str(purchase.revision),
                }
            )

        return self._execute(CatalogAction.CANCEL_BALANCE.value, key, payload, apply)

    def _tracked_receipt(
        self, unit: UnitOfWork, purchase: Purchase, receipt_id: str
    ) -> tuple[str, PurchaseReceipt]:
        home = self.household_id
        receipt = unit.shopping.receipt(home, receipt_id)
        if receipt is None or receipt.purchase_id != purchase.purchase_id:
            raise NotFound("shopping_receipt_missing")
        if purchase.product_id is None:
            raise InvalidInput("shopping_receipt_untracked")
        return purchase.product_id, receipt

    def _pending_receipt(
        self, unit: UnitOfWork, purchase: Purchase, receipt_id: str
    ) -> tuple[str, PurchaseReceipt]:
        product_id, receipt = self._tracked_receipt(unit, purchase, receipt_id)
        if receipt.movement_id is not None:
            raise Conflict("shopping_receipt_posted")
        if unit.shopping.receipt_void(self.household_id, receipt_id) is not None:
            raise Conflict("shopping_receipt_voided")
        return product_id, receipt

    def void_purchase_receipt(
        self, key: str, purchase_id: str, receipt_id: str, reason: str, expected_revision: int
    ) -> Receipt:
        validate_revision(expected_revision)
        validate_stock_reason(reason)
        payload = JsonDocument.from_value(
            {
                "purchase_id": purchase_id,
                "receipt_id": receipt_id,
                "reason": reason,
                "expected_revision": str(expected_revision),
            }
        )

        def apply(unit: UnitOfWork, member: str, _command: CommandKey) -> JsonDocument:
            home = self.household_id
            purchase = self._purchase(unit, purchase_id)
            _, receipt = self._pending_receipt(unit, purchase, receipt_id)
            changed = purchase.void_receipt(receipt.quantity, expected_revision)
            unit.shopping.update_purchase(home, changed)
            unit.shopping.add_receipt_void(
                home, PurchaseReceiptVoid(receipt_id, reason, member, self.clock.now())
            )
            return JsonDocument.from_value(
                {
                    "purchase_id": purchase_id,
                    "receipt_id": receipt_id,
                    "quantity": stock_quantity(receipt.quantity),
                    "revision": str(changed.revision),
                }
            )

        return self._execute(CatalogAction.VOID_RECEIPT.value, key, payload, apply)

    def correct_posted_receipt(
        self, key: str, purchase_id: str, receipt_id: str, reason: str, expected_revision: int
    ) -> Receipt:
        return self._change_posted_receipt(
            CatalogAction.CORRECT_POSTED_RECEIPT,
            key,
            purchase_id,
            receipt_id,
            reason,
            expected_revision,
        )

    def return_posted_receipt(
        self, key: str, purchase_id: str, receipt_id: str, reason: str, expected_revision: int
    ) -> Receipt:
        return self._change_posted_receipt(
            CatalogAction.RETURN_RECEIPT, key, purchase_id, receipt_id, reason, expected_revision
        )

    def _change_posted_receipt(
        self,
        action: CatalogAction,
        key: str,
        purchase_id: str,
        receipt_id: str,
        reason: str,
        expected_revision: int,
    ) -> Receipt:
        validate_revision(expected_revision)
        validate_stock_reason(reason)
        payload = JsonDocument.from_value(
            {
                "purchase_id": purchase_id,
                "receipt_id": receipt_id,
                "reason": reason,
                "expected_revision": str(expected_revision),
            }
        )

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            home, stock = self.household_id, unit.inventory
            purchase = self._purchase(unit, purchase_id)
            product_id, receipt = self._tracked_receipt(unit, purchase, receipt_id)
            if receipt.movement_id is None:
                raise Conflict("shopping_receipt_not_posted")
            if unit.shopping.receipt_return(home, receipt_id) is not None:
                raise Conflict("shopping_receipt_returned")
            product = self._product(stock, product_id)
            original = self._intake_to_correct(stock, product, receipt.movement_id)
            if original.delta != receipt.quantity:
                raise StorageFailure("invalid_shopping_records")
            if action is CatalogAction.RETURN_RECEIPT:
                changed = purchase.return_receipt(expected_revision)
                kind, corrects, source = MovementKind.ADJUSTMENT, None, receipt.return_source
                link = unit.shopping.link_receipt_return
            else:
                changed = purchase.correct_posted_receipt(receipt.quantity, expected_revision)
                if purchase.settled == purchase.purchased and unit.shopping.outstanding(
                    home, product_id
                ):
                    raise Conflict("shopping_purchase_open")
                kind, corrects, source = MovementKind.INTAKE_CORRECTION, original.movement_id, None
                link = unit.shopping.link_receipt_correction
            movement = self._change_stock(
                stock,
                product,
                member,
                command,
                -receipt.quantity,
                reason,
                kind,
                corrects=corrects,
                source_key=source,
            )
            movement_id = cast(str, movement.decode()["movement_id"])
            link(home, receipt_id, movement_id)
            unit.shopping.update_purchase(home, changed)
            return JsonDocument.from_value(
                {
                    "purchase_id": purchase_id,
                    "receipt_id": receipt_id,
                    "quantity": stock_quantity(receipt.quantity),
                    "movement_id": movement_id,
                    "revision": str(changed.revision),
                }
            )

        return self._execute(action.value, key, payload, apply)

    def post_purchase_receipt(self, key: str, purchase_id: str, receipt_id: str) -> Receipt:
        payload = JsonDocument.from_value({"purchase_id": purchase_id, "receipt_id": receipt_id})

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            home = self.household_id
            purchase = self._purchase(unit, purchase_id)
            product_id, receipt = self._pending_receipt(unit, purchase, receipt_id)
            product = self._product(unit.inventory, product_id)
            movement = self._receive_stock(
                unit.inventory,
                product.binding(home),
                MaterialQuantity(stock_quantity(receipt.quantity)),
                member,
                command,
                source_key=receipt.stock_source,
            )
            unit.shopping.link_movement(home, receipt_id, movement.movement_id)
            unit.shopping.update_purchase(home, purchase.post(receipt.quantity))
            return JsonDocument.from_value(
                {**payload.decode(), "movement_id": movement.movement_id}
            )

        return self._execute(CatalogAction.POST_RECEIPT.value, key, payload, apply)

    def commit_effect(
        self,
        key: str,
        kind: EffectKind,
        reference_id: str,
        quantity: MaterialQuantity,
        *,
        occurrence_id: str | None = None,
    ) -> Receipt:
        if (
            not isinstance(kind, EffectKind)
            or quantity.is_zero
            or (occurrence_id is None and kind is EffectKind.RESERVATION)
        ):
            raise InvalidInput("invalid_inventory_effect")
        payload = JsonDocument.from_value(
            {
                "kind": kind.value,
                "reference_id": reference_id,
                "quantity": quantity.value,
                "occurrence_id": occurrence_id,
            }
        )

        def apply(unit: UnitOfWork, member: str, command: CommandKey) -> JsonDocument:
            home, stock = self.household_id, unit.inventory
            binding = stock.material(home, reference_id)
            if binding is None:
                raise InvalidInput("invalid_material_reference")
            require_active_location(stock, home, binding.location_id)
            binding.require_quantity(quantity)
            line_id = None
            if occurrence_id is not None:
                work = unit.tasks.occurrence(home, occurrence_id)
                line = (
                    None
                    if work is None
                    else next(
                        (
                            item
                            for item in work.definition_snapshot.materials
                            if item.binding == binding
                        ),
                        None,
                    )
                )
                if line is None:
                    raise InvalidInput("invalid_material_reference")
                line_id = line.line_id
            amount = stock_units(quantity)
            if kind is EffectKind.RESERVATION and amount > stock.balance(
                home, reference_id
            ) - stock.reserved(home, reference_id):
                raise Conflict("inventory_insufficient_stock")
            value = InventoryEffect(
                home,
                self.identifiers.new(),
                kind,
                reference_id,
                occurrence_id,
                occurrence_id,
                line_id,
                amount,
            )
            stock.add_effect(value)
            return JsonDocument.from_value({"effect_id": value.effect_id})

        return self._execute("inventory.commit-effect", key, payload, apply)
