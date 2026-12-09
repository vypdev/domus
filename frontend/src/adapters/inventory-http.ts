/** Bounded same-origin Inventory reads and exact original-command recovery. */
import {deliberateInventoryRecovery, INVENTORY_ERRORS} from '../application/inventory-controller';
import type {InventoryError, InventoryRequest, InventoryResult, InventoryScope, InventoryServer} from '../application/inventory-controller';
import type {ShoppingAttention} from '../application/shopping-attention';
import type {StockAttention} from '../application/stock-attention';
import {BASE_UNITS, LOCATION_ARCHIVE_BLOCKS, MAX_LOCATION_NAME, MAX_NAMED_LOCATIONS, MAX_SESSION_ITEMS, MIN_SESSION_ITEMS, MOVEMENT_KINDS, SHOPPING_SOURCE_KINDS, STOCK_REASON_LIMIT, canonicalGtin, inventoryCommand, locationName, positiveQuantity, purchaseStoreName, replenishmentRevision, shoppingItemKey, shoppingNote, shoppingPriority, signedQuantity, stockUnits} from '../domain/inventory';
import type {BarcodeLookup, BaseUnit, InventoryCommand, InventoryReport, LocationStock, MovementHistory, ProductStock, Purchase, PurchaseCancellation, Purchases, PurchaseReceipts, PurchaseSession, PurchaseSessionDetail, PurchaseSessions, Replenishment, ShoppingItem, ShoppingList, ShoppingSource, ShoppingSources, StockMovement, StockTotals, StockTransfer, StorageLocation} from '../domain/inventory';
import type {JournalContext} from '../domain/journal';
import {shoppingListLabel} from '../domain/shopping-lists';
import type {NamedShoppingList, ShoppingListCatalog} from '../domain/shopping-lists';
import {metadataRevision, productBrand, productDescription} from '../domain/product-metadata';
import type {ProductMetadata} from '../domain/product-metadata';
import {revisionValue} from '../domain/administration';
import {taskQuantity, taskTime} from '../domain/tasks';
import {BoundedHTTP} from './http-transport';
import type {FetchTransport} from './http-transport';
import {csrf, failure} from './http-values';
import type {EntryEndpoint} from './http-values';
import {EntryReadError} from '../application/ports';
import {boolean, check, choice, fields, identifier, integer, text, invalid} from './json-values';

const BASE = 'inventory';

function productMetadata(value: unknown, productId: string): ProductMetadata {
  const row = fields(value, ['product_id','product_name','may_manage','brand','description','revision'], []);
  check(row.product_id === productId);
  const brand = productBrand(row.brand), description = productDescription(row.description);
  const revision = metadataRevision(row.revision);
  check(revision !== '0' || (brand === '' && description === ''));
  return {productId, productName:text(row.product_name, 160), mayManage:boolean(row.may_manage),
    brand, description, revision};
}

function barcodeLookup(value: unknown, barcode: string): BarcodeLookup {
  const row = fields(value, ['barcode', 'may_manage', 'association', 'product'], []);
  check(row.barcode === barcode);
  const mayManage = boolean(row.may_manage);
  if (row.association === null) {
    check(row.product === null);
    return {barcode, mayManage, product: null};
  }
  const association = fields(row.association, ['barcode', 'association_id', 'product_id'], []);
  const product = fields(row.product, ['product_id', 'reference_id', 'name', 'base_unit'], []);
  check(association.barcode === barcode && product.product_id === association.product_id);
  return {barcode, mayManage, product: {
    id: identifier(product.product_id), referenceId: identifier(product.reference_id),
    associationId: identifier(association.association_id), name: text(product.name, 160),
    unit: choice(product.base_unit, BASE_UNITS),
  }};
}

function replenishment(value: unknown, id: string, unit: ProductStock['unit'], available: string): Replenishment {
  const row = fields(value, ['source_id','minimum','target','revision','needed'], []);
  const minimum = taskQuantity(row.minimum), target = taskQuantity(row.target), needed = taskQuantity(row.needed);
  const revision = replenishmentRevision(row.revision);
  const minimumUnits = stockUnits(minimum), targetUnits = stockUnits(target), availableUnits = stockUnits(available);
  check(row.source_id === id);
  check(minimumUnits <= targetUnits);
  check(revision !== '0' || (minimum === '0' && target === '0'));
  check(unit !== 'piece' || [minimum, target].every(amount => !amount.includes('.')));
  check(stockUnits(needed) === (availableUnits < minimumUnits ? targetUnits - availableUnits : 0n));
  return {sourceId:id, minimum, target, revision, needed};
}

function product(value: unknown): ProductStock {
  const row = fields(value, ['product_id','reference_id','name','base_unit','recorded','reserved','available',
    'replenishment','outstanding_purchase','shopping_needed'], []);
  const id = identifier(row.product_id);
  const unit = choice(row.base_unit, BASE_UNITS), recorded = taskQuantity(row.recorded);
  const reserved = taskQuantity(row.reserved), available = taskQuantity(row.available);
  check(stockUnits(recorded) === stockUnits(reserved) + stockUnits(available));
  check(unit !== 'piece' || [recorded, reserved, available].every(amount => !amount.includes('.')));
  const policy = replenishment(row.replenishment, id, unit, available);
  const outstandingPurchase = taskQuantity(row.outstanding_purchase), shoppingNeeded = taskQuantity(row.shopping_needed);
  const gap = stockUnits(policy.needed) - stockUnits(outstandingPurchase);
  check(stockUnits(shoppingNeeded) === (gap < 0n ? 0n : gap));
  check(unit !== 'piece' || !outstandingPurchase.includes('.'));
  return {id, referenceId:identifier(row.reference_id), name: text(row.name, 160), unit, recorded, reserved, available,
    replenishment:policy, outstandingPurchase, shoppingNeeded};
}

function locationRevision(value: unknown) {
  try {return revisionValue(value);} catch {return invalid();}
}

function namedLocation(value: unknown): StorageLocation {
  const row = fields(value, ['location_id','name','revision','archived','archive_blocked_reason'], []);
  const id = identifier(row.location_id);
  check(id !== 'pantry');
  const archived = boolean(row.archived);
  const archiveBlockedReason = row.archive_blocked_reason === null
    ? null : choice(row.archive_blocked_reason, LOCATION_ARCHIVE_BLOCKS);
  check(!archived || archiveBlockedReason === null);
  return {id, name:locationName(row.name), revision:locationRevision(row.revision), archived, archiveBlockedReason};
}

function report(value: unknown): InventoryReport {
  const row = fields(value, ['location_id','may_manage','may_shop','may_request','products','next_cursor','locations'], []);
  check(row.location_id === 'pantry' && Array.isArray(row.products) && row.products.length <= 25);
  check(Array.isArray(row.locations) && row.locations.length <= MAX_NAMED_LOCATIONS);
  const locations = row.locations.map(namedLocation);
  check(new Set(locations.map(item => item.id)).size === locations.length);
  const products = row.products.map(product);
  check(new Set(products.map(item => item.id)).size === products.length);
  return {mayManage: boolean(row.may_manage), mayShop:boolean(row.may_shop), mayRequest:boolean(row.may_request), products,
    cursor: cursorValue(row.next_cursor), locations};
}

function stockAttention(value: unknown): StockAttention {
  const group = fields(value, ['total', 'items'], []);
  const total = integer(group.total, 0);
  check(Array.isArray(group.items) && group.items.length === Math.min(total, 25));
  const items = group.items.map(value => {
    const row = fields(value, ['product_id', 'name', 'base_unit', 'available', 'minimum'], []);
    const unit = choice(row.base_unit, BASE_UNITS), available = taskQuantity(row.available);
    const minimum = taskQuantity(row.minimum);
    check(stockUnits(available) < stockUnits(minimum)
      && (unit !== 'piece' || (!available.includes('.') && !minimum.includes('.'))));
    return {id:identifier(row.product_id), name:text(row.name, 160), unit, available, minimum};
  });
  check(new Set(items.map(item => item.id)).size === items.length);
  return {total, items};
}

function nullableId(value: unknown): string | null {return value === null ? null : identifier(value);}
function cursorValue(value: unknown): string | null {return value === null ? null : text(value, 512);}

function namedShoppingList(value: unknown): NamedShoppingList {
  const row = fields(value, ['list_id','label','revision','created_at','is_default'], []);
  return {id:identifier(row.list_id), label:shoppingListLabel(row.label), revision:revisionValue(row.revision),
    createdAt:taskTime(row.created_at), isDefault:boolean(row.is_default)};
}

function shoppingListCatalog(value: unknown): ShoppingListCatalog {
  const row = fields(value, ['default','lists','can_manage','next_cursor'], []);
  const defaultList = namedShoppingList(row.default);
  check(defaultList.isDefault && Array.isArray(row.lists) && row.lists.length <= 25);
  const lists = row.lists.map(namedShoppingList);
  check(new Set(lists.map(list => list.id)).size === lists.length);
  for (const list of lists.filter(entry => entry.isDefault || entry.id === defaultList.id))
    check(JSON.stringify(list) === JSON.stringify(defaultList));
  return {defaultList, lists, mayManage:boolean(row.can_manage), cursor:cursorValue(row.next_cursor)};
}

function attribution(row: Record<string, unknown>) {
  return {memberId:identifier(row.member_id),
    authorAlias:row.author_alias === null ? null : text(row.author_alias, 80), createdAt:taskTime(row.created_at)};
}

function transfer(row: Record<string, unknown>): StockTransfer {
  const source = identifier(row.source_location), destination = identifier(row.destination_location);
  const withdrawalId = identifier(row.withdrawal_id), depositId = identifier(row.deposit_id);
  check(source !== destination && withdrawalId !== depositId);
  return {id:identifier(row.transfer_id), productId:identifier(row.product_id),
    source, destination, withdrawalId, depositId};
}

const TRANSFER_FIELDS = ['transfer_id','product_id','source_location','destination_location',
  'withdrawal_id','deposit_id'];

function movement(value: unknown): StockMovement {
  const row = fields(value, ['movement_id','quantity','kind','member_id','author_alias','created_at',
    'reason','task_occurrence_id','corrects','corrected_by','shopping_receipt','return_of','transfer'], []);
  const id = identifier(row.movement_id), quantity = signedQuantity(row.quantity), kind = choice(row.kind, MOVEMENT_KINDS);
  const linked = row.transfer === null ? null : transfer(fields(row.transfer, TRANSFER_FIELDS, []));
  check((kind === 'transfer') === (linked !== null));
  if (linked) check(id === (quantity.startsWith('-') ? linked.withdrawalId : linked.depositId));
  return {
    id, quantity, kind,
    ...attribution(row), reason: row.reason === null ? null : text(row.reason, STOCK_REASON_LIMIT),
    occurrenceId: nullableId(row.task_occurrence_id), corrects: nullableId(row.corrects), correctedBy: nullableId(row.corrected_by),
    shoppingReceipt:boolean(row.shopping_receipt), returnOf:nullableId(row.return_of), transfer:linked,
  };
}

const STOCK_FIELDS = ['recorded','reserved','available'] as const;

function stockTotals(value: unknown, unit: BaseUnit, parse: (value: unknown) => string): StockTotals {
  const row = fields(value, STOCK_FIELDS, []);
  const recorded = parse(row.recorded), reserved = parse(row.reserved), available = parse(row.available);
  check(stockUnits(recorded) === stockUnits(reserved) + stockUnits(available));
  check(unit !== 'piece' || [recorded, reserved, available].every(amount => !amount.includes('.')));
  return {recorded, reserved, available};
}

function aggregateQuantity(value: unknown): string {
  check(typeof value === 'string' && /^(?:0|[1-9][0-9]{0,13})(?:\.[0-9]{0,5}[1-9])?$/u.test(value));
  return value;
}

function locationStock(value: unknown, unit: BaseUnit): LocationStock {
  const row = fields(value, ['location_id','name','stock','archived'], []);
  const id = identifier(row.location_id);
  check((id === 'pantry') === (row.name === null));
  const archived = boolean(row.archived);
  check(id !== 'pantry' || !archived);
  return {id, name:row.name === null ? null : text(row.name, MAX_LOCATION_NAME),
    stock:stockTotals(row.stock, unit, taskQuantity), archived};
}

function history(value: unknown, productId: string): MovementHistory {
  const row = fields(value, ['product_id','product_name','base_unit','movements','next_cursor','locations','total'], []);
  check(row.product_id === productId && Array.isArray(row.movements) && row.movements.length <= 25);
  check(Array.isArray(row.locations) && row.locations.length > 0 && row.locations.length <= MAX_NAMED_LOCATIONS + 1);
  const unit = choice(row.base_unit, BASE_UNITS);
  const locations = row.locations.map(item => locationStock(item, unit));
  const locationIds = new Set(locations.map(item => item.id));
  check(locationIds.size === locations.length && locationIds.has('pantry'));
  const total = stockTotals(row.total, unit, aggregateQuantity);
  check(STOCK_FIELDS.every(key => stockUnits(total[key]) ===
    locations.reduce((sum, location) => sum + stockUnits(location.stock[key]), 0n)));
  const movements = row.movements.map(movement);
  check(new Set(movements.map(item => item.id)).size === movements.length);
  check(movements.every(({transfer}) => transfer === null ||
    (transfer.productId === productId && locationIds.has(transfer.source) && locationIds.has(transfer.destination))));
  return {productId, productName: text(row.product_name, 160), unit, movements, locations, total,
    cursor: cursorValue(row.next_cursor)};
}

function purchase(value: unknown): Purchase {
  const row = fields(value, ['purchase_id','product_id','name','base_unit','purchased','received','remaining',
    'pending_stock','cancelled','revision','member_id','author_alias','created_at'], []);
  const productId = nullableId(row.product_id), unit = choice(row.base_unit, BASE_UNITS);
  const purchased = positiveQuantity(row.purchased), received = taskQuantity(row.received);
  const remaining = taskQuantity(row.remaining), pendingStock = taskQuantity(row.pending_stock);
  const cancelled = taskQuantity(row.cancelled);
  check(stockUnits(purchased) === stockUnits(received) + stockUnits(remaining) + stockUnits(cancelled));
  check(cancelled === '0' || remaining === '0');
  check(stockUnits(pendingStock) <= stockUnits(received));
  check(productId !== null || pendingStock === '0');
  check(unit !== 'piece' || [purchased, received, remaining, pendingStock, cancelled].every(amount => !amount.includes('.')));
  return {id:identifier(row.purchase_id), productId, name:text(row.name, 160), unit, purchased, received, remaining,
    pendingStock, cancelled, revision:revisionValue(row.revision), ...attribution(row)};
}

function purchases(value: unknown): Purchases {
  const row = fields(value, ['purchases','next_cursor'], []);
  check(Array.isArray(row.purchases) && row.purchases.length <= 25);
  const items = row.purchases.map(purchase);
  check(new Set(items.map(item => item.id)).size === items.length);
  return {items, cursor:cursorValue(row.next_cursor)};
}

function cancellation(value: unknown): PurchaseCancellation | null {
  if (value === null) return null;
  const row = fields(value, ['quantity','reason','member_id','author_alias','created_at'], []);
  return {quantity:positiveQuantity(row.quantity), reason:text(row.reason, STOCK_REASON_LIMIT), ...attribution(row)};
}

function purchaseReceipts(value: unknown, purchaseId: string): PurchaseReceipts {
  const row = fields(value, ['purchase','receipts','cancellation','next_cursor'], []);
  const selected = purchase(row.purchase);
  check(selected.id === purchaseId && Array.isArray(row.receipts) && row.receipts.length <= 25);
  const items = row.receipts.map(value => {
    const entry = fields(value, ['receipt_id','quantity','member_id','author_alias','created_at','movement_id','voided','correction','returned'], []);
    const movementId = nullableId(entry.movement_id);
    let voided = null;
    if (entry.voided !== null) {
      check(selected.productId !== null && movementId === null);
      const correction = fields(entry.voided, ['reason','member_id','author_alias','created_at'], []);
      voided = {reason:text(correction.reason, STOCK_REASON_LIMIT), ...attribution(correction)};
    }
    let correction = null;
    if (entry.correction !== null) {
      check(selected.productId !== null && movementId !== null);
      const row = fields(entry.correction, ['movement_id','reason','member_id','author_alias','created_at','legacy'], []);
      const correctionId = identifier(row.movement_id);
      check(correctionId !== movementId);
      correction = {movementId:correctionId, reason:text(row.reason, STOCK_REASON_LIMIT),
        ...attribution(row), legacy:boolean(row.legacy)};
    }
    let returned = null;
    if (entry.returned !== null) {
      check(selected.productId !== null && movementId !== null && correction === null);
      const row = fields(entry.returned, ['movement_id','reason','member_id','author_alias','created_at'], []);
      const returnId = identifier(row.movement_id);
      check(returnId !== movementId);
      returned = {movementId:returnId, reason:text(row.reason, STOCK_REASON_LIMIT), ...attribution(row)};
    }
    return {id:identifier(entry.receipt_id), quantity:positiveQuantity(entry.quantity), ...attribution(entry),
      movementId, voided, correction, returned};
  });
  check(new Set(items.map(item => item.id)).size === items.length);
  const balance = cancellation(row.cancellation);
  check((balance?.quantity ?? '0') === selected.cancelled);
  return {purchase:selected, items, cancellation:balance, cursor:cursorValue(row.next_cursor)};
}

function purchaseSession(value: unknown): PurchaseSession {
  const row = fields(value, ['session_id','member_id','author_alias','created_at'], ['store_name']);
  const storeName = row.store_name == null ? null : purchaseStoreName(row.store_name);
  return {id:identifier(row.session_id), storeName, ...attribution(row)};
}

function purchaseSessions(value: unknown): PurchaseSessions {
  const row = fields(value, ['sessions','next_cursor'], []);
  check(Array.isArray(row.sessions) && row.sessions.length <= 25);
  const items = row.sessions.map(purchaseSession);
  check(new Set(items.map(item => item.id)).size === items.length);
  return {items, cursor:cursorValue(row.next_cursor)};
}

function purchaseSessionDetail(value: unknown, id: string): PurchaseSessionDetail {
  const row = fields(value, ['session','items'], []);
  const session = purchaseSession(row.session);
  check(session.id === id && Array.isArray(row.items)
    && row.items.length >= MIN_SESSION_ITEMS && row.items.length <= MAX_SESSION_ITEMS);
  const items = row.items.map(purchase);
  check(new Set(items.map(item => item.id)).size === items.length);
  check(items.every(item => item.memberId === session.memberId && item.createdAt === session.createdAt));
  return {session, items};
}

function shoppingAmount(value: unknown, unit: BaseUnit): string {
  const amount = text(value, 39);
  check(/^(0|[1-9][0-9]{0,31})(?:\.[0-9]{0,5}[1-9])?$/u.test(amount));
  check(unit !== 'piece' || !amount.includes('.'));
  return amount;
}

function extraAttribution(value: unknown) {
  return value === null ? null : attribution(fields(value, ['member_id','author_alias','created_at'], []));
}

function shoppingSourceAttribution(value: unknown): ShoppingSource['attribution'] {
  if (value !== null && typeof value === 'object' && 'kind' in value) {
    const row = fields(value, ['kind', 'created_at'], []);
    return {kind: choice(row.kind, ['automation'] as const), createdAt: taskTime(row.created_at)};
  }
  return extraAttribution(value);
}

function shoppingItem(value: unknown): ShoppingItem {
  const row = fields(value, ['product_id','extra_id','name','base_unit','pantry','tasks','manual','total','attribution'], []);
  const productId = nullableId(row.product_id), extraId = nullableId(row.extra_id), unit = choice(row.base_unit, BASE_UNITS);
  const pantry = shoppingAmount(row.pantry, unit), tasks = shoppingAmount(row.tasks, unit);
  const manual = shoppingAmount(row.manual, unit), total = shoppingAmount(row.total, unit);
  const author = extraAttribution(row.attribution);
  check(stockUnits(total) === stockUnits(pantry) + stockUnits(tasks) + stockUnits(manual));
  check(productId === null ? extraId !== null && author !== null
    && pantry === '0' && tasks === '0' && manual !== '0' : extraId === null && author === null);
  return {productId, extraId, name:text(row.name, 160), unit, pantry, tasks, manual, total, attribution:author};
}

function shoppingList(value: unknown): ShoppingList {
  const row = fields(value, ['items','next_cursor'], []);
  check(Array.isArray(row.items) && row.items.length <= 25);
  const items = row.items.map(value => {
    const wrapper = fields(value, ['item','annotation'], []), item = shoppingItem(wrapper.item);
    return {...item, annotation:shoppingAnnotation(wrapper.annotation, item.extraId !== null)};
  });
  check(new Set(items.map(shoppingItemKey)).size === items.length);
  return {items, cursor:cursorValue(row.next_cursor)};
}

function shoppingAnnotation(value: unknown, required: boolean) {
  if (!required) {check(value === null); return null;}
  const annotation = fields(value, ['note','priority'], []);
  try {return {note:shoppingNote(annotation.note), priority:shoppingPriority(annotation.priority)};}
  catch {return invalid();}
}

function shoppingAttention(value: unknown): ShoppingAttention {
  const group = fields(value, ['total', 'items'], []);
  const total = integer(group.total, 0);
  check(Array.isArray(group.items) && group.items.length === Math.min(total, 25));
  const items = group.items.map(value => {
    const row = fields(value, ['product_id', 'extra_id', 'name', 'base_unit', 'total'], []);
    const productId = nullableId(row.product_id), extraId = nullableId(row.extra_id);
    const unit = choice(row.base_unit, BASE_UNITS), total = shoppingAmount(row.total, unit);
    check(total !== '0' && (productId === null ? extraId !== null : extraId === null));
    return {productId, extraId, unit, total, name:text(row.name, 160)};
  });
  check(new Set(items.map(shoppingItemKey)).size === items.length);
  return {total, items};
}

function shoppingSource(value: unknown, unit: BaseUnit): ShoppingSource {
  const row = fields(value, ['source_id','kind','origin_id','line_id','name','quantity','reserved',
    'stock','incoming','to_buy','attribution'], []);
  const kind = choice(row.kind, SHOPPING_SOURCE_KINDS), lineId = nullableId(row.line_id);
  const quantity = shoppingAmount(row.quantity, unit), reserved = shoppingAmount(row.reserved, unit);
  const stock = shoppingAmount(row.stock, unit), incoming = shoppingAmount(row.incoming, unit);
  const toBuy = shoppingAmount(row.to_buy, unit), author = shoppingSourceAttribution(row.attribution);
  check(stockUnits(quantity) === stockUnits(reserved) + stockUnits(stock) + stockUnits(incoming) + stockUnits(toBuy));
  check((kind === 'task') === (lineId !== null));
  check((kind === 'extra') === (author !== null));
  return {id:identifier(row.source_id), kind, originId:identifier(row.origin_id), lineId, name:text(row.name, 160),
    quantity, reserved, stock, incoming, toBuy, attribution:author};
}

function shoppingSources(value: unknown, productId: string): ShoppingSources {
  const row = fields(value, ['item','sources','next_cursor'], []);
  const item = shoppingItem(row.item);
  check(item.productId === productId && Array.isArray(row.sources) && row.sources.length <= 25);
  const items = row.sources.map(value => {
    const wrapper = fields(value, ['source','annotation'], []), source = shoppingSource(wrapper.source, item.unit);
    return {...source, annotation:shoppingAnnotation(wrapper.annotation, source.kind === 'extra')};
  });
  check(new Set(items.map(source => source.id)).size === items.length);
  return {item, items, cursor:cursorValue(row.next_cursor)};
}

function receipt(value: unknown, command: InventoryCommand): InventoryResult {
  const row = fields(value, ['state','archived_by','operation_id','created_at','result','message','action_required'], []);
  const kind = choice(row.state, ['committed','historical'] as const);
  if (row.archived_by !== null || kind === 'historical') identifier(row.archived_by);
  const operationId = identifier(row.operation_id);
  integer(row.created_at, 0);
  if (command.action === 'inventory.link-barcode' || command.action === 'inventory.remove-barcode') {
    const result = fields(row.result, ['barcode', 'association_id', 'product_id'], []);
    const associationId = identifier(result.association_id);
    check(result.barcode === command.barcode && result.product_id === command.product_id);
    if (command.action === 'inventory.remove-barcode') check(associationId === command.association_id);
    return {kind, operationId, productId: command.product_id, movement: null,
      barcodeSaved: {barcode: command.barcode, linked: command.action === 'inventory.link-barcode'}};
  }
  if (command.action === 'inventory.register-product') {
    const result = fields(row.result, ['product_id','name','base_unit'], []);
    check(result.name === command.name && result.base_unit === command.base_unit);
    return {kind, operationId, productId: identifier(result.product_id), movement: null};
  }
  if (command.action === 'inventory.update-product-metadata') {
    const result = fields(row.result, ['product_id','brand','description','revision'], []);
    const brand = productBrand(result.brand), description = productDescription(result.description);
    const revision = revisionValue(result.revision);
    check(result.product_id === command.product_id
      && BigInt(revision) === BigInt(command.expected_revision) + 1n);
    check(command.changes.brand === undefined || brand === command.changes.brand);
    check(command.changes.description === undefined || description === command.changes.description);
    return {kind, operationId, productId:command.product_id, movement:null,
      metadataSaved:{productId:command.product_id, brand, description, revision,
        expectedRevision:command.expected_revision, changes:command.changes}};
  }
  if (command.action === 'inventory.configure-replenishment') {
    const result = fields(row.result, ['product_id','minimum','target','revision'], []);
    check(result.product_id === command.product_id && result.minimum === command.minimum && result.target === command.target);
    check(BigInt(replenishmentRevision(result.revision)) === BigInt(command.expected_revision) + 1n);
    return {kind, operationId, productId: command.product_id, movement: null, replenishmentSaved:true};
  }
  if (command.action === 'shopping.purchase' || command.action === 'shopping.receive' || command.action === 'shopping.post-receipt') {
    const keys = command.action === 'shopping.purchase' ? ['purchase_id']
      : command.action === 'shopping.receive' ? ['purchase_id','receipt_id'] : ['purchase_id','receipt_id','movement_id'];
    const result = fields(row.result, keys, []);
    const purchaseId = identifier(result.purchase_id);
    if (command.action !== 'shopping.purchase') {
      check(purchaseId === command.purchase_id);
      identifier(result.receipt_id);
    }
    if (command.action === 'shopping.post-receipt') {
      check(result.receipt_id === command.receipt_id);
      identifier(result.movement_id);
    }
    return {kind, operationId, productId:null, movement:null, shoppingAction:command.action};
  }
  if (command.action === 'shopping.void-receipt' || command.action === 'shopping.correct-posted-receipt'
      || command.action === 'shopping.return-receipt') {
    const keys = ['purchase_id','receipt_id','quantity','revision'];
    if (command.action !== 'shopping.void-receipt') keys.push('movement_id');
    const result = fields(row.result, keys, []);
    if (command.action !== 'shopping.void-receipt') identifier(result.movement_id);
    check(result.purchase_id === command.purchase_id && result.receipt_id === command.receipt_id);
    check(taskQuantity(result.quantity) !== '0');
    check(BigInt(revisionValue(result.revision)) === BigInt(command.expected_revision) + 1n);
    return {kind, operationId, productId:null, movement:null, shoppingAction:command.action};
  }
  if (command.action === 'shopping.cancel-balance') {
    const result = fields(row.result, ['purchase_id','cancelled','revision'], []);
    check(result.purchase_id === command.purchase_id);
    check(taskQuantity(result.cancelled) !== '0');
    check(BigInt(revisionValue(result.revision)) === BigInt(command.expected_revision) + 1n);
    return {kind, operationId, productId:null, movement:null, shoppingAction:command.action};
  }
  if (command.action === 'shopping.record-session') {
    const result = fields(row.result, ['session_id','purchase_ids'], ['store_name']);
    check(result.store_name === command.store_name);
    check(Array.isArray(result.purchase_ids) && result.purchase_ids.length === command.items.length);
    check(new Set(result.purchase_ids.map(identifier)).size === command.items.length);
    return {kind, operationId, productId:null, movement:null, shoppingAction:command.action,
      sessionId:identifier(result.session_id)};
  }
  if (command.action === 'shopping.add-extra' || command.action === 'shopping.clear-extra') {
    const listId = command.action === 'shopping.add-extra' ? command.list_id : undefined;
    const result = fields(row.result, listId === undefined ? ['extra_id'] : ['extra_id','list_id'], []);
    const extra = identifier(result.extra_id);
    check(result.list_id === listId);
    if (command.action === 'shopping.clear-extra') check(extra === command.extra_id);
    return {kind, operationId, productId:null, movement:null, shoppingAction:command.action,
      ...(listId === undefined ? {} : {requestedListId:listId})};
  }
  if (command.action === 'shopping.create-list' || command.action === 'shopping.rename-list') {
    const list = namedShoppingList(row.result);
    check(list.label === command.label);
    if (command.action === 'shopping.create-list') check(list.revision === '1' && !list.isDefault);
    else check(list.id === command.list_id && BigInt(list.revision) === BigInt(command.expected_revision) + 1n);
    return {kind, operationId, productId:null, movement:null, shoppingAction:command.action, listSaved:list};
  }
  if (command.action === 'inventory.add-location') {
    // Original add-location receipts retain their two-field pre-lifecycle shape.
    const result = fields(row.result, ['location_id','name'], []);
    const id = identifier(result.location_id), name = locationName(result.name);
    check(id !== 'pantry' && name === command.name);
    return {kind, operationId, productId:null, movement:null, locationSaved:true, addedLocation:{id,name}};
  }
  if (command.action === 'inventory.rename-location' || command.action === 'inventory.archive-location'
      || command.action === 'inventory.restore-location') {
    const result = fields(row.result, ['location_id','name','revision','archived'], []);
    const id = identifier(result.location_id), name = locationName(result.name);
    const revision = locationRevision(result.revision), archived = boolean(result.archived);
    check(id === command.location_id && BigInt(revision) === BigInt(command.expected_revision) + 1n);
    if (command.action === 'inventory.rename-location') check(name === command.name && !archived);
    else check(archived === (command.action === 'inventory.archive-location'));
    return {kind, operationId, productId:null, movement:null,
      locationChanged:{action:command.action, location:{id,name,revision,archived}}};
  }
  if (command.action === 'inventory.transfer') {
    const result = fields(row.result, [...TRANSFER_FIELDS,'base_unit','quantity'], []);
    const linked = transfer(result), quantity = positiveQuantity(result.quantity);
    check(linked.productId === command.product_id && linked.source === command.source_location
      && linked.destination === command.destination_location && quantity === command.quantity);
    return {kind, operationId, productId:linked.productId,
      movement:{movementId:linked.withdrawalId, unit:choice(result.base_unit, BASE_UNITS), quantity, action:command.action}};
  }
  const action = command.action;
  const result = fields(row.result, ['product_id','movement_id','base_unit','quantity'],
    action === 'inventory.intake' ? [] : ['corrects']);
  const unit = choice(result.base_unit, BASE_UNITS), quantity = signedQuantity(result.quantity);
  check(result.product_id === command.product_id);
  if (action === 'inventory.correct-intake') {
    check(result.corrects === command.movement_id && quantity.startsWith('-'));
  } else {
    check(result.quantity === command.quantity);
    if (action === 'inventory.adjust') check(result.corrects === null);
  }
  return {kind, operationId, productId: command.product_id,
    movement: {movementId: identifier(result.movement_id), unit, quantity, action}};
}

function fault(value: unknown): InventoryError {
  failure(value);
  const {code} = value as {code: InventoryError};
  return INVENTORY_ERRORS.some(known => known === code) ? code : 'rejected';
}

function pageQuery(cursor: string | null, listId: string | null = null): string {
  const query = new URLSearchParams({limit:'25'});
  if (cursor !== null) query.set('cursor', text(cursor, 512));
  if (listId !== null) query.set('list_id', identifier(listId));
  return '?' + query.toString();
}

export class HttpInventoryServer implements InventoryServer {
  private readonly network: BoundedHTTP;
  constructor(target: EntryEndpoint, transport: FetchTransport) {this.network = new BoundedHTTP(target, transport);}

  metadata(scope: InventoryScope, productId: string) {
    const id = identifier(productId);
    return this.network.owned(async signal => productMetadata(
      await this.network.get(BASE + '/products/' + id + '/metadata', scope.context, signal), id));
  }

  barcode(scope: InventoryScope, value: string) {
    const barcode = canonicalGtin(value);
    return this.network.owned(async signal => {
      const query = new URLSearchParams({barcode});
      return barcodeLookup(await this.network.get(BASE + '/barcode?' + query, scope.context, signal), barcode);
    });
  }

  stockAttention(context: JournalContext) {
    return this.network.owned(async signal => stockAttention(await this.network.get(BASE + '/stock-attention', context, signal)));
  }

  shoppingAttention(context: JournalContext) {
    return this.network.owned(async signal => shoppingAttention(await this.network.get(BASE + '/shopping-attention', context, signal)));
  }

  read(scope: InventoryScope, cursor: string | null) {
    return this.network.owned(async signal => {
      return report(await this.network.get(BASE + pageQuery(cursor), scope.context, signal));
    });
  }

  history(scope: InventoryScope, productId: string, cursor: string | null) {
    return this.network.owned(async signal => {
      const route = BASE + '/products/' + identifier(productId) + '/movements' + pageQuery(cursor);
      return history(await this.network.get(route, scope.context, signal), productId);
    });
  }

  purchases(scope: InventoryScope, cursor: string | null) {
    return this.network.owned(async signal => {
      return purchases(await this.network.get(BASE + '/purchases' + pageQuery(cursor), scope.context, signal));
    });
  }

  purchaseReceipts(scope: InventoryScope, purchaseId: string, cursor: string | null) {
    return this.network.owned(async signal => {
      const route = BASE + '/purchases/' + identifier(purchaseId) + '/receipts' + pageQuery(cursor);
      return purchaseReceipts(await this.network.get(route, scope.context, signal), purchaseId);
    });
  }

  purchaseSessions(scope: InventoryScope, cursor: string | null) {
    return this.network.owned(async signal => {
      return purchaseSessions(await this.network.get(BASE + '/purchase-sessions' + pageQuery(cursor), scope.context, signal));
    });
  }

  purchaseSession(scope: InventoryScope, sessionId: string) {
    return this.network.owned(async signal => {
      const route = BASE + '/purchase-sessions/' + identifier(sessionId);
      return purchaseSessionDetail(await this.network.get(route, scope.context, signal), sessionId);
    });
  }

  shoppingListCatalog(scope: InventoryScope, cursor: string | null) {
    return this.network.owned(async signal => shoppingListCatalog(
      await this.network.get(BASE + '/shopping-lists' + pageQuery(cursor), scope.context, signal, 'shopping')));
  }

  namedShoppingList(scope: InventoryScope, listId: string) {
    return this.network.owned(async signal => {
      const list = namedShoppingList(await this.network.get(BASE + '/shopping-lists/' + identifier(listId),
        scope.context, signal, 'shopping'));
      check(list.id === listId);
      return list;
    });
  }

  shoppingList(scope: InventoryScope, cursor: string | null, listId: string | null = null) {
    return this.network.owned(async signal => {
      return shoppingList(await this.network.get(BASE + '/shopping-list/annotated' + pageQuery(cursor, listId), scope.context, signal, 'shopping'));
    });
  }

  shoppingSources(scope: InventoryScope, productId: string, cursor: string | null, listId: string | null = null) {
    return this.network.owned(async signal => {
      const route = BASE + '/shopping-list/' + identifier(productId) + '/sources/annotated' + pageQuery(cursor, listId);
      return shoppingSources(await this.network.get(route, scope.context, signal, 'shopping'), productId);
    });
  }

  send(scope: InventoryScope, request: InventoryRequest) {
    return this.network.owned(async (signal): Promise<InventoryResult> => {
      const command = inventoryCommand(request.command);
      const token = csrf(await this.network.get('auth/csrf', scope.context, signal));
      const reply = await this.network.request(BASE + '/commands', 'POST', scope.context, JSON.stringify(command),
        identifier(request.key), token, signal);
      if (reply.status === 200) return receipt(reply.value, command);
      if ([401,403,404,409,422].includes(reply.status)) return {kind: 'rejected', reason: fault(reply.value), command};
      throw new Error('inventory_unavailable');
    });
  }

  original(scope: InventoryScope, request: InventoryRequest) {
    return this.network.owned(async signal => {
      const command = inventoryCommand(request.command);
      const reply = await this.network.request(BASE + '/requests/' + command.action + '/' + identifier(request.key),
        'GET', scope.context, null, null, null, signal);
      if (reply.status === 200) return receipt(reply.value, command);
      failure(reply.value);
      if (reply.status === 404 && (reply.value as {code: unknown}).code === 'operation_missing') return null;
      if (deliberateInventoryRecovery(command) && [401,403].includes(reply.status))
        throw new EntryReadError(reply.status === 401 ? 'authentication_required' : 'forbidden');
      throw new Error('inventory_unavailable');
    });
  }
}
