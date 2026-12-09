/** Catalog commands and exact base-unit quantities shared by the protected workspace. */
import {taskIdentifier, taskQuantity, taskText} from './tasks';
import {revisionValue} from './administration';
import type {Revision} from './administration';
import {metadataChanges, metadataRevision} from './product-metadata';
import type {ProductMetadataCommand} from './product-metadata';
import {shoppingListLabel} from './shopping-lists';

export const BASE_UNITS = ['piece', 'gram', 'millilitre'] as const;
export type BaseUnit = typeof BASE_UNITS[number];
export const SHOPPING_INPUT_UNITS = ['piece', 'gram', 'kilogram', 'millilitre', 'litre'] as const;
export type ShoppingInputUnit = typeof SHOPPING_INPUT_UNITS[number];
export type ReplenishmentRevision = Revision | '0';
export type ShoppingAction = 'shopping.purchase' | 'shopping.receive' | 'shopping.post-receipt'
  | 'shopping.return-receipt' | 'shopping.correct-posted-receipt' | 'shopping.void-receipt' | 'shopping.cancel-balance'
  | 'shopping.add-extra' | 'shopping.clear-extra' | 'shopping.record-session' | 'shopping.create-list' | 'shopping.rename-list';

export const MIN_SESSION_ITEMS = 2;
export const MAX_SESSION_ITEMS = 16;
export const MAX_PURCHASE_STORE_NAME = 160;
export const MAX_LOCATION_NAME = 80;
export const MAX_NAMED_LOCATIONS = 32;
export const LOCATION_ARCHIVE_BLOCKS = ['inventory_location_not_empty', 'inventory_location_pending_effects'] as const;
export type LocationArchiveBlock = typeof LOCATION_ARCHIVE_BLOCKS[number];
export const MAX_SHOPPING_NOTE_CODEPOINTS = 1000;
export const SHOPPING_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type ShoppingPriority = typeof SHOPPING_PRIORITIES[number];
export interface ShoppingAnnotation {readonly note: string; readonly priority: ShoppingPriority;}

/** Character admission is shared by input interception and the bounded command. */
export function shoppingNoteCharacters(value: unknown): string {
  if (typeof value !== 'string' || !value.isWellFormed()
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value))
    throw new Error('invalid_shopping_note');
  return value;
}

/** Literal request notes preserve whitespace and count Unicode codepoints, not UTF-16 units. */
export function shoppingNote(value: unknown): string {
  const note = shoppingNoteCharacters(value);
  if (Array.from(note).length > MAX_SHOPPING_NOTE_CODEPOINTS) throw new Error('invalid_shopping_note');
  return note;
}

export function shoppingPriority(value: unknown): ShoppingPriority {
  if (typeof value !== 'string' || !SHOPPING_PRIORITIES.includes(value as ShoppingPriority))
    throw new Error('invalid_shopping_priority');
  return value as ShoppingPriority;
}

export function canonicalGtin(value: unknown): string {
  if (typeof value !== 'string' || ![8, 12, 13, 14].includes(value.length) || /[^0-9]/u.test(value))
    throw new Error('invalid_inventory_barcode');
  let total = Number(value[value.length - 1]);
  for (const [index, digit] of [...value.slice(0, -1)].reverse().entries())
    total += Number(digit) * (index % 2 === 0 ? 3 : 1);
  if (total % 10 !== 0) throw new Error('invalid_inventory_barcode');
  return value.padStart(14, '0');
}

export interface BarcodeLookup {
  readonly barcode: string;
  readonly mayManage: boolean;
  readonly product: Readonly<{
    id: string;
    referenceId: string;
    associationId: string;
    name: string;
    unit: BaseUnit;
  }> | null;
}

export interface SessionSelection {
  readonly product_id: string | null;
  readonly extra_id: string | null;
  readonly quantity: string;
  readonly base_unit?: BaseUnit;
}

export type InventoryCommand =
  | ProductMetadataCommand
  | Readonly<{action: 'inventory.register-product'; name: string; base_unit: BaseUnit}>
  | Readonly<{action: 'inventory.link-barcode'; barcode: string; product_id: string}>
  | Readonly<{action: 'inventory.remove-barcode'; barcode: string; product_id: string; association_id: string}>
  | Readonly<{action: 'inventory.add-location'; name: string}>
  | Readonly<{action: 'inventory.rename-location'; location_id: string; name: string; expected_revision: Revision}>
  | Readonly<{action: 'inventory.archive-location'; location_id: string; expected_revision: Revision}>
  | Readonly<{action: 'inventory.restore-location'; location_id: string; expected_revision: Revision}>
  | Readonly<{action: 'inventory.transfer'; product_id: string; source_location: string;
    destination_location: string; quantity: string}>
  | Readonly<{action: 'inventory.intake'; product_id: string; quantity: string}>
  | Readonly<{action: 'inventory.adjust'; product_id: string; quantity: string; reason: string}>
  | Readonly<{action: 'inventory.correct-intake'; product_id: string; movement_id: string; reason: string}>
  | Readonly<{action: 'inventory.configure-replenishment'; product_id: string; minimum: string;
    target: string; expected_revision: ReplenishmentRevision}>
  | Readonly<{action: 'shopping.purchase'; product_id: string | null; name: string | null; quantity: string;
    base_unit?: BaseUnit}>
  | Readonly<{action: 'shopping.add-extra'; product_id: string | null; name: string | null; quantity: string;
    base_unit?: BaseUnit; note?: string; priority?: ShoppingPriority; list_id?: string}>
  | Readonly<{action: 'shopping.create-list'; label: string}>
  | Readonly<{action: 'shopping.rename-list'; list_id: string; expected_revision: Revision;
    expected_label: string; label: string}>
  | Readonly<{action: 'shopping.receive'; purchase_id: string; quantity: string; expected_revision: Revision}>
  | Readonly<{action: 'shopping.cancel-balance'; purchase_id: string; reason: string; expected_revision: Revision}>
  | Readonly<{action: 'shopping.void-receipt'; purchase_id: string; receipt_id: string; reason: string;
    expected_revision: Revision}>
  | Readonly<{action: 'shopping.correct-posted-receipt'; purchase_id: string; receipt_id: string; reason: string;
    expected_revision: Revision}>
  | Readonly<{action: 'shopping.return-receipt'; purchase_id: string; receipt_id: string; reason: string;
    expected_revision: Revision}>
  | Readonly<{action: 'shopping.post-receipt'; purchase_id: string; receipt_id: string}>
  | Readonly<{action: 'shopping.clear-extra'; extra_id: string}>
  | Readonly<{action: 'shopping.record-session'; items: readonly SessionSelection[]; store_name?: string}>;

export const MOVEMENT_KINDS = ['intake', 'task_consumption', 'task_correction', 'adjustment', 'intake_correction', 'transfer'] as const;
export type MovementKind = typeof MOVEMENT_KINDS[number];
export const STOCK_REASON_LIMIT = 240;

export interface StockTransfer {
  readonly id: string;
  readonly productId: string;
  readonly source: string;
  readonly destination: string;
  readonly withdrawalId: string;
  readonly depositId: string;
}

export interface StorageLocation {
  readonly id: string;
  readonly name: string;
  readonly revision: Revision;
  readonly archived: boolean;
  readonly archiveBlockedReason: LocationArchiveBlock | null;
}

export interface StockTotals {
  readonly recorded: string;
  readonly reserved: string;
  readonly available: string;
}

export interface LocationStock {
  readonly id: string;
  readonly name: string | null;
  readonly stock: StockTotals;
  readonly archived: boolean;
}

export interface StockMovement {
  readonly id: string;
  readonly quantity: string;
  readonly kind: MovementKind;
  readonly memberId: string;
  readonly authorAlias: string | null;
  readonly createdAt: string;
  readonly reason: string | null;
  readonly occurrenceId: string | null;
  readonly corrects: string | null;
  readonly correctedBy: string | null;
  readonly shoppingReceipt: boolean;
  readonly returnOf: string | null;
  readonly transfer: StockTransfer | null;
}

export interface MovementHistory {
  readonly productId: string;
  readonly productName: string;
  readonly unit: BaseUnit;
  readonly movements: readonly StockMovement[];
  readonly locations: readonly LocationStock[];
  readonly total: StockTotals;
  readonly cursor: string | null;
}

export interface ProductStock {
  readonly id: string;
  readonly referenceId: string;
  readonly name: string;
  readonly unit: BaseUnit;
  readonly recorded: string;
  readonly reserved: string;
  readonly available: string;
  readonly replenishment: Replenishment;
  readonly outstandingPurchase: string;
  readonly shoppingNeeded: string;
}

export interface Replenishment {
  readonly sourceId: string;
  readonly minimum: string;
  readonly target: string;
  readonly revision: ReplenishmentRevision;
  readonly needed: string;
}

export interface InventoryReport {
  readonly mayManage: boolean;
  readonly mayShop: boolean;
  readonly mayRequest: boolean;
  readonly products: readonly ProductStock[];
  readonly locations: readonly StorageLocation[];
  readonly cursor: string | null;
}

export interface Purchase {
  readonly id: string;
  readonly productId: string | null;
  readonly name: string;
  readonly unit: BaseUnit;
  readonly purchased: string;
  readonly received: string;
  readonly remaining: string;
  readonly pendingStock: string;
  readonly cancelled: string;
  readonly revision: Revision;
  readonly memberId: string;
  readonly authorAlias: string | null;
  readonly createdAt: string;
}

export interface PhysicalReceiptVoid extends ExtraAttribution {
  readonly reason: string;
}

export interface PostedReceiptCorrection extends PhysicalReceiptVoid {
  readonly movementId: string;
  readonly legacy: boolean;
}

export interface ReceiptReturn extends PhysicalReceiptVoid {
  readonly movementId: string;
}

export interface PhysicalReceipt {
  readonly id: string;
  readonly quantity: string;
  readonly memberId: string;
  readonly authorAlias: string | null;
  readonly createdAt: string;
  readonly movementId: string | null;
  readonly voided: PhysicalReceiptVoid | null;
  readonly correction: PostedReceiptCorrection | null;
  readonly returned: ReceiptReturn | null;
}

export interface Purchases {
  readonly items: readonly Purchase[];
  readonly cursor: string | null;
}

export interface PurchaseCancellation extends ExtraAttribution {
  readonly quantity: string;
  readonly reason: string;
}

export interface PurchaseReceipts {
  readonly purchase: Purchase;
  readonly items: readonly PhysicalReceipt[];
  readonly cancellation: PurchaseCancellation | null;
  readonly cursor: string | null;
}

export interface ExtraAttribution {
  readonly memberId: string;
  readonly authorAlias: string | null;
  readonly createdAt: string;
}

export interface AutomatedExtraAttribution {
  readonly kind: 'automation';
  readonly createdAt: string;
}

export interface PurchaseSession extends ExtraAttribution {
  readonly id: string;
  readonly storeName: string | null;
}

export interface PurchaseSessions {
  readonly items: readonly PurchaseSession[];
  readonly cursor: string | null;
}

export interface PurchaseSessionDetail {
  readonly session: PurchaseSession;
  readonly items: readonly Purchase[];
}

export interface ShoppingItem {
  readonly productId: string | null;
  readonly extraId: string | null;
  readonly name: string;
  readonly unit: BaseUnit;
  readonly pantry: string;
  readonly tasks: string;
  readonly manual: string;
  readonly total: string;
  readonly attribution: ExtraAttribution | null;
  /** Only an individual free-text extra carries an annotation; aggregates never synthesize one. */
  readonly annotation?: ShoppingAnnotation | null;
}

export function shoppingItemKey(item: Pick<ShoppingItem, 'productId' | 'extraId'>): string {
  return item.productId === null ? 'extra:' + item.extraId : 'product:' + item.productId;
}

export interface ShoppingList {
  readonly items: readonly ShoppingItem[];
  readonly cursor: string | null;
}

export const SHOPPING_SOURCE_KINDS = ['pantry','task','extra'] as const;
export interface ShoppingSource {
  readonly id: string;
  readonly kind: typeof SHOPPING_SOURCE_KINDS[number];
  readonly originId: string;
  readonly lineId: string | null;
  readonly name: string;
  readonly quantity: string;
  readonly reserved: string;
  readonly stock: string;
  readonly incoming: string;
  readonly toBuy: string;
  readonly attribution: ExtraAttribution | AutomatedExtraAttribution | null;
  readonly annotation?: ShoppingAnnotation | null;
}

export interface ShoppingSources {
  readonly item: ShoppingItem;
  readonly items: readonly ShoppingSource[];
  readonly cursor: string | null;
}

function hasFields(record: Record<string, unknown>, fields: readonly string[]): boolean {
  return Object.keys(record).length === fields.length && fields.every(key => Object.hasOwn(record, key));
}

/** Match the server's admitted whitespace; U+FEFF is literal name content. */
export function trimLocationName(value: string): string {
  return value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu,'');
}

export function locationName(value: unknown): string {
  const name = taskText(value, MAX_LOCATION_NAME, true);
  if (name !== trimLocationName(name) || ['pantry', 'despensa'].includes(name.toLowerCase()))
    throw new Error('invalid_inventory_location_name');
  return name;
}

export function purchaseStoreName(value: unknown): string {
  return taskText(value, MAX_PURCHASE_STORE_NAME, true);
}

function lifecycleLocation(value: unknown): string {
  const id = taskIdentifier(value);
  if (id === 'pantry') throw new Error('invalid_inventory_command');
  return id;
}

export function positiveQuantity(value: unknown): string {
  const quantity = taskQuantity(value);
  if (quantity === '0') throw new Error('invalid_inventory_quantity');
  return quantity;
}

function sessionSelection(value: unknown): SessionSelection {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error('invalid_inventory_command');
  const item = value as Record<string, unknown>;
  const keys = ['product_id','extra_id','quantity'];
  if (Object.hasOwn(item, 'base_unit')) keys.push('base_unit');
  if (!hasFields(item, keys) || (item.product_id === null) === (item.extra_id === null))
    throw new Error('invalid_inventory_command');
  return {product_id:item.product_id === null ? null : taskIdentifier(item.product_id),
    extra_id:item.extra_id === null ? null : taskIdentifier(item.extra_id), quantity:positiveQuantity(item.quantity),
    ...shoppingCommandUnit(item)};
}

/** Absence is part of the durable command, including legacy packet ordering. */
function shoppingCommandUnit(record: Record<string, unknown>): Readonly<{base_unit?: BaseUnit}> {
  if (!Object.hasOwn(record, 'base_unit')) return {};
  const unit = record.base_unit;
  if (typeof unit !== 'string' || !BASE_UNITS.includes(unit as BaseUnit))
    throw new Error('invalid_inventory_command');
  return {base_unit:unit as BaseUnit};
}

export function inventoryCommand(value: unknown): InventoryCommand {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error('invalid_inventory_command');
  const record = value as Record<string, unknown>;
  const {action} = record;
  if (action === 'inventory.update-product-metadata'
      && hasFields(record, ['action','product_id','expected_revision','changes']))
    return {action, product_id:taskIdentifier(record.product_id),
      expected_revision:metadataRevision(record.expected_revision), changes:metadataChanges(record.changes)};
  if (action === 'inventory.link-barcode' && hasFields(record, ['action', 'barcode', 'product_id']))
    return {action, barcode: canonicalGtin(record.barcode), product_id: taskIdentifier(record.product_id)};
  if (action === 'inventory.remove-barcode'
      && hasFields(record, ['action', 'barcode', 'product_id', 'association_id']))
    return {action, barcode: canonicalGtin(record.barcode), product_id: taskIdentifier(record.product_id),
      association_id: taskIdentifier(record.association_id)};
  if (action === 'inventory.add-location' && hasFields(record, ['action', 'name']))
    return {action, name: locationName(record.name)};
  if (action === 'inventory.rename-location'
      && hasFields(record, ['action', 'location_id', 'name', 'expected_revision']))
    return {action, location_id:lifecycleLocation(record.location_id), name:locationName(record.name),
      expected_revision:revisionValue(record.expected_revision)};
  if ((action === 'inventory.archive-location' || action === 'inventory.restore-location')
      && hasFields(record, ['action', 'location_id', 'expected_revision']))
    return {action, location_id:lifecycleLocation(record.location_id),
      expected_revision:revisionValue(record.expected_revision)};
  if (action === 'inventory.transfer'
      && hasFields(record, ['action','product_id','source_location','destination_location','quantity'])) {
    const source_location = taskIdentifier(record.source_location);
    const destination_location = taskIdentifier(record.destination_location);
    if (source_location !== destination_location)
      return {action, product_id:taskIdentifier(record.product_id), source_location,
        destination_location, quantity:positiveQuantity(record.quantity)};
  }
  if (Object.keys(record).length === 3 && Object.hasOwn(record, 'action')) {
    if (action === 'inventory.register-product' && Object.hasOwn(record, 'name') && Object.hasOwn(record, 'base_unit')) {
      const base_unit = record.base_unit as BaseUnit;
      if (BASE_UNITS.includes(base_unit)) return {action, name: taskText(record.name, 160, true), base_unit};
    }
    if (action === 'inventory.intake' && Object.hasOwn(record, 'product_id') && Object.hasOwn(record, 'quantity')) {
      const quantity = taskQuantity(record.quantity);
      if (quantity !== '0') return {action, product_id: taskIdentifier(record.product_id), quantity};
    }
  }
  if (Object.keys(record).length === 4 && Object.hasOwn(record, 'action')
      && Object.hasOwn(record, 'product_id') && Object.hasOwn(record, 'reason')) {
    if (action === 'inventory.adjust' && Object.hasOwn(record, 'quantity')) {
      return {action, product_id: taskIdentifier(record.product_id), quantity: signedQuantity(record.quantity),
        reason: taskText(record.reason, STOCK_REASON_LIMIT, true)};
    }
    if (action === 'inventory.correct-intake' && Object.hasOwn(record, 'movement_id')) {
      return {action, product_id: taskIdentifier(record.product_id), movement_id: taskIdentifier(record.movement_id),
        reason: taskText(record.reason, STOCK_REASON_LIMIT, true)};
    }
  }
  const policyKeys = ['action', 'product_id', 'minimum', 'target', 'expected_revision'];
  if (action === 'inventory.configure-replenishment' && Object.keys(record).length === policyKeys.length
      && policyKeys.every(key => Object.hasOwn(record, key))) {
    return {action, product_id: taskIdentifier(record.product_id), minimum: taskQuantity(record.minimum),
      target: taskQuantity(record.target), expected_revision: replenishmentRevision(record.expected_revision)};
  }
  if (action === 'shopping.create-list' && hasFields(record, ['action','label']))
    return {action, label:shoppingListLabel(record.label)};
  if (action === 'shopping.rename-list'
      && hasFields(record, ['action','list_id','expected_revision','expected_label','label']))
    return {action, list_id:taskIdentifier(record.list_id), expected_revision:revisionValue(record.expected_revision),
      expected_label:shoppingListLabel(record.expected_label), label:shoppingListLabel(record.label)};
  const shoppingKeys = ['action','product_id','name','quantity'];
  if (Object.hasOwn(record, 'base_unit')) shoppingKeys.push('base_unit');
  if (action === 'shopping.add-extra') {
    if (Object.hasOwn(record, 'note')) shoppingKeys.push('note');
    if (Object.hasOwn(record, 'priority')) shoppingKeys.push('priority');
    if (Object.hasOwn(record, 'list_id')) shoppingKeys.push('list_id');
  }
  if ((action === 'shopping.purchase' || action === 'shopping.add-extra') && hasFields(record, shoppingKeys)) {
    const product_id = record.product_id === null ? null : taskIdentifier(record.product_id);
    const name = record.name === null ? null : taskText(record.name, 160, true);
    if ((product_id === null) !== (name === null)) {
      const base = {action, product_id, name, quantity: positiveQuantity(record.quantity),
        ...shoppingCommandUnit(record)} as const;
      // Omitted annotations keep the exact legacy command and idempotency fingerprint.
      return {...base, ...(Object.hasOwn(record, 'note') ? {note:shoppingNote(record.note)} : {}),
        ...(Object.hasOwn(record, 'priority') ? {priority:shoppingPriority(record.priority)} : {}),
        ...(Object.hasOwn(record, 'list_id') ? {list_id:taskIdentifier(record.list_id)} : {})};
    }
  }
  if (action === 'shopping.receive' && hasFields(record, ['action','purchase_id','quantity','expected_revision'])) {
    return {action, purchase_id:taskIdentifier(record.purchase_id), quantity:positiveQuantity(record.quantity),
      expected_revision:revisionValue(record.expected_revision)};
  }
  if (action === 'shopping.cancel-balance' && hasFields(record, ['action','purchase_id','reason','expected_revision'])) {
    return {action, purchase_id:taskIdentifier(record.purchase_id), reason:taskText(record.reason, STOCK_REASON_LIMIT, true),
      expected_revision:revisionValue(record.expected_revision)};
  }
  if ((action === 'shopping.void-receipt' || action === 'shopping.correct-posted-receipt' || action === 'shopping.return-receipt')
      && hasFields(record, ['action','purchase_id','receipt_id','reason','expected_revision'])) {
    return {action, purchase_id:taskIdentifier(record.purchase_id), receipt_id:taskIdentifier(record.receipt_id),
      reason:taskText(record.reason, STOCK_REASON_LIMIT, true), expected_revision:revisionValue(record.expected_revision)};
  }
  if (action === 'shopping.post-receipt' && hasFields(record, ['action','purchase_id','receipt_id'])) {
    return {action, purchase_id:taskIdentifier(record.purchase_id), receipt_id:taskIdentifier(record.receipt_id)};
  }
  if (action === 'shopping.clear-extra' && hasFields(record, ['action','extra_id']))
    return {action, extra_id:taskIdentifier(record.extra_id)};
  if (action === 'shopping.record-session' && Array.isArray(record.items)
      && record.items.length >= MIN_SESSION_ITEMS && record.items.length <= MAX_SESSION_ITEMS
      && (hasFields(record, ['action','items']) || hasFields(record, ['action','items','store_name']))) {
    const items = record.items.map(sessionSelection);
    if (new Set(items.map(item => JSON.stringify([item.product_id,item.extra_id]))).size === items.length)
      return Object.hasOwn(record, 'store_name') ? {action, items, store_name:purchaseStoreName(record.store_name)}
        : {action, items};
  }
  throw new Error('invalid_inventory_command');
}

export function replenishmentRevision(value: unknown): ReplenishmentRevision {
  return value === '0' ? value : revisionValue(value);
}

export function signedQuantity(value: unknown): string {
  const negative = typeof value === 'string' && value.startsWith('-');
  const amount = taskQuantity(negative ? value.slice(1) : value);
  if (amount === '0') throw new Error('invalid_inventory_quantity');
  return negative ? '-' + amount : amount;
}

export function adjustmentQuantity(value: string, unit: BaseUnit): string | null {
  const trimmed = value.trim();
  const quantity = intakeQuantity(trimmed.replace(/^[+-]/u, ''), unit);
  if (quantity === null) return null;
  return trimmed.startsWith('-') ? '-' + quantity : quantity;
}

export function intakeQuantity(value: string, unit: BaseUnit): string | null {
  const quantity = policyQuantity(value, unit);
  return quantity === '0' ? null : quantity;
}

export function policyQuantity(value: string, unit: BaseUnit): string | null {
  const match = /^(0|[1-9][0-9]{0,11})(?:[.,]([0-9]{1,6}))?$/u.exec(value.trim());
  if (match === null || (unit === 'piece' && match[2] !== undefined)) return null;
  const fraction = match[2]?.replace(/0+$/u, '') ?? '';
  return fraction ? match[1] + '.' + fraction : match[1];
}

export function stockUnits(quantity: string): bigint {
  const [whole, fraction = ''] = quantity.split('.');
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0'));
}

export function shoppingInputUnit(value: unknown): ShoppingInputUnit {
  if (typeof value !== 'string' || !SHOPPING_INPUT_UNITS.includes(value as ShoppingInputUnit))
    throw new Error('invalid_inventory_unit');
  return value as ShoppingInputUnit;
}

/** Metric input scale changes magnitude exactly; persisted units remain canonical. */
export function shoppingQuantity(value: string, scale: ShoppingInputUnit): Readonly<{unit: BaseUnit; quantity: string}> | null {
  if (scale !== 'kilogram' && scale !== 'litre') {
    const quantity = intakeQuantity(value, scale);
    return quantity === null ? null : {unit:scale, quantity};
  }
  const match = /^(0|[1-9][0-9]{0,11})(?:[.,]([0-9]{1,9}))?$/u.exec(value.trim());
  if (match === null) return null;
  const units = BigInt(match[1]) * 1_000_000_000n + BigInt((match[2] ?? '').padEnd(9, '0'));
  if (units === 0n || units >= 1_000_000_000_000_000_000n) return null;
  const whole = String(units / 1_000_000n), fraction = String(units % 1_000_000n).padStart(6, '0').replace(/0+$/u, '');
  return {unit:scale === 'kilogram' ? 'gram' : 'millilitre', quantity:fraction ? whole + '.' + fraction : whole};
}
