/** Manage only current household scope and the original unresolved stock command. */
import {canonicalGtin, inventoryCommand, shoppingItemKey} from '../domain/inventory';
import type {BarcodeLookup, BaseUnit, InventoryCommand, InventoryReport, MovementHistory, PurchaseReceipts, Purchases, PurchaseSessionDetail, PurchaseSessions, ShoppingAction, ShoppingList, ShoppingSources, StorageLocation} from '../domain/inventory';
import type {JournalContext} from '../domain/journal';
import type {MetadataRevision, ProductMetadata, ProductMetadataChanges} from '../domain/product-metadata';
import type {Revision} from '../domain/administration';
import type {NamedShoppingList, ShoppingListCatalog} from '../domain/shopping-lists';
import type {EntryEntropy, EntryRead} from './ports';
import {EntryReadError} from './ports';

export const INVENTORY_ERRORS = ['permission_denied', 'idempotency_conflict', 'invalid_request',
  'invalid_product_brand', 'invalid_product_description', 'invalid_product_metadata_changes',
  'invalid_product_metadata_revision', 'inventory_product_metadata_unchanged', 'inventory_product_metadata_revision_exhausted',
  'invalid_inventory_barcode', 'inventory_barcode_linked', 'inventory_barcode_changed',
  'invalid_inventory_location_name', 'inventory_location_exists', 'inventory_location_limit',
  'inventory_location_missing', 'inventory_same_location',
  'inventory_location_not_empty', 'inventory_location_pending_effects', 'inventory_location_archived',
  'inventory_location_unchanged', 'inventory_location_state_conflict', 'inventory_location_revision_exhausted',
  'invalid_task_text', 'invalid_inventory_unit', 'invalid_inventory_receipt', 'invalid_material_quantity',
  'invalid_material_precision', 'inventory_product_missing', 'inventory_stock_capacity',
  'invalid_inventory_reason', 'inventory_insufficient_stock', 'inventory_movement_missing',
  'inventory_correction_requires_intake', 'inventory_intake_corrected', 'invalid_replenishment_bounds',
  'invalid_revision', 'revision_conflict', 'invalid_shopping_item', 'shopping_purchase_open',
  'invalid_shopping_note', 'invalid_shopping_priority', 'invalid_shopping_annotation',
  'shopping_purchase_missing', 'shopping_receipt_missing', 'shopping_receipt_exceeds_purchase',
  'shopping_balance_closed', 'shopping_receipt_untracked', 'shopping_receipt_posted',
  'shopping_purchase_not_settled', 'shopping_receipt_returned', 'shopping_receipt_not_posted', 'shopping_receipt_requires_linked_correction',
  'shopping_receipt_voided', 'shopping_receipt_balance_cancelled', 'shopping_extra_missing', 'shopping_extra_cleared',
  'invalid_shopping_session', 'invalid_shopping_store_name', 'shopping_session_missing',
  'invalid_shopping_list_label', 'shopping_list_missing', 'shopping_list_duplicate',
  'shopping_list_revision_conflict', 'shopping_list_unchanged'] as const;
export type InventoryError = typeof INVENTORY_ERRORS[number] | 'rejected';

export interface InventoryScope {
  readonly key: string;
  readonly context: JournalContext;
  readonly readOnly: boolean;
  readonly shoppingTarget?: string | null;
  readonly authorityKey?: string;
}
export interface InventoryRequest {
  readonly key: string;
  readonly scope: string;
  readonly command: InventoryCommand;
  readonly clearListId?: string;
}
export type InventoryResult = Readonly<{
  kind: 'committed' | 'historical'; operationId: string; productId: string | null;
  replenishmentSaved?: true;
  metadataSaved?: Readonly<{productId: string; brand: string; description: string; revision: Revision;
    expectedRevision: MetadataRevision; changes: ProductMetadataChanges}>;
  locationSaved?: true;
  addedLocation?: Readonly<{id: string; name: string}>;
  locationChanged?: Readonly<{
    action: 'inventory.rename-location' | 'inventory.archive-location' | 'inventory.restore-location';
    location: Pick<StorageLocation, 'id' | 'name' | 'revision' | 'archived'>;
  }>;
  barcodeSaved?: Readonly<{barcode: string; linked: boolean}>;
  shoppingAction?: ShoppingAction;
  listSaved?: NamedShoppingList;
  requestedListId?: string;
  sessionId?: string;
  movement: Readonly<{movementId: string; quantity: string; unit: BaseUnit;
    action: 'inventory.intake' | 'inventory.adjust' | 'inventory.correct-intake' | 'inventory.transfer'}> | null;
}> | Readonly<{kind: 'rejected'; reason: InventoryError; command: InventoryCommand}>;
export interface InventoryServer {
  metadata(scope: InventoryScope, productId: string): EntryRead<ProductMetadata>;
  barcode(scope: InventoryScope, value: string): EntryRead<BarcodeLookup>;
  read(scope: InventoryScope, cursor: string | null): EntryRead<InventoryReport>;
  history(scope: InventoryScope, productId: string, cursor: string | null): EntryRead<MovementHistory>;
  purchases(scope: InventoryScope, cursor: string | null): EntryRead<Purchases>;
  purchaseReceipts(scope: InventoryScope, purchaseId: string, cursor: string | null): EntryRead<PurchaseReceipts>;
  purchaseSessions(scope: InventoryScope, cursor: string | null): EntryRead<PurchaseSessions>;
  purchaseSession(scope: InventoryScope, sessionId: string): EntryRead<PurchaseSessionDetail>;
  shoppingListCatalog(scope: InventoryScope, cursor: string | null): EntryRead<ShoppingListCatalog>;
  namedShoppingList(scope: InventoryScope, listId: string): EntryRead<NamedShoppingList>;
  shoppingList(scope: InventoryScope, cursor: string | null, listId?: string | null): EntryRead<ShoppingList>;
  shoppingSources(scope: InventoryScope, productId: string, cursor: string | null, listId?: string | null): EntryRead<ShoppingSources>;
  send(scope: InventoryScope, request: InventoryRequest): EntryRead<InventoryResult>;
  original(scope: InventoryScope, request: InventoryRequest): EntryRead<InventoryResult | null>;
}
export interface InventoryJournal {
  open(scope: string): InventoryRequest | null;
  save(request: InventoryRequest): void;
  clear(request: InventoryRequest): void;
}
export interface ProductMetadataReadState {
  readonly productId: string;
  readonly current: ProductMetadata | null;
  readonly unavailable: boolean;
  readonly loading: boolean;
}
export interface InventoryState {
  readonly scope: InventoryScope;
  readonly report: InventoryReport | null;
  /** Display continuity only. Command authorization always requires the current report. */
  readonly retainedReport?: InventoryReport | null;
  readonly retainedShopping?: ShoppingReadModel | null;
  readonly accessDenied?: boolean;
  readonly history: MovementHistory | null;
  readonly metadata?: ProductMetadataReadState | null;
  readonly originalMissing?: boolean;
  readonly barcode?: Readonly<{code: string; lookup: BarcodeLookup | null; unavailable: boolean}> | null;
  readonly purchases?: Purchases | null;
  readonly purchaseReceipts?: PurchaseReceipts | null;
  readonly purchaseSessions?: PurchaseSessions | null;
  readonly purchaseSession?: PurchaseSessionDetail | null;
  readonly shoppingList?: ShoppingList | null;
  readonly listCatalog?: ShoppingListCatalog | null;
  readonly earlierListPage?: boolean;
  readonly selectedList?: NamedShoppingList | null;
  readonly selectedListId?: string | null;
  readonly requestList?: NamedShoppingList | null;
  readonly shoppingSources?: ShoppingSources | null;
  readonly shoppingFocus?: {readonly key: string; readonly found: boolean};
  readonly pending: boolean;
  /** Current-authority display only; never a replacement for the stored original. */
  readonly pendingShoppingOriginal?: Readonly<{name: string; quantity: string; unit: BaseUnit}>;
  readonly pendingListId?: string;
  readonly pendingNamedList?: NamedShoppingList | null;
  readonly busy: boolean;
  readonly result: InventoryResult | null;
  /** Generic in-memory wording only; denial still retires every private result field. */
  readonly completedMetadataSave?: true;
  readonly notice: 'unavailable' | 'uncertain' | null;
}

type ShoppingReadModel = Pick<InventoryState, 'purchases' | 'purchaseReceipts' | 'purchaseSessions'
  | 'purchaseSession' | 'shoppingList' | 'shoppingSources' | 'shoppingFocus'>;

/** Retained reads fill only absent projections; current selections always take precedence. */
export function shoppingReadSnapshot(state: InventoryState): ShoppingReadModel {
  const previous = state.retainedShopping;
  return {
    purchases:state.purchases ?? previous?.purchases,
    purchaseReceipts:state.purchaseReceipts ?? previous?.purchaseReceipts,
    purchaseSessions:state.purchaseSessions ?? previous?.purchaseSessions,
    purchaseSession:state.purchaseSession ?? previous?.purchaseSession,
    shoppingList:state.shoppingList ?? previous?.shoppingList,
    shoppingSources:state.shoppingSources ?? previous?.shoppingSources,
    shoppingFocus:state.shoppingFocus ?? previous?.shoppingFocus,
  };
}

function mayWrite(report: InventoryReport | null, action: InventoryCommand['action'], retained: boolean): boolean {
  if (retained && action.startsWith('shopping.')) return false;
  if (action === 'shopping.correct-posted-receipt' || action === 'shopping.return-receipt') return report?.mayManage === true && report.mayShop;
  if (action === 'shopping.add-extra') return report?.mayRequest === true;
  if (action === 'shopping.purchase' || action === 'shopping.receive' || action === 'shopping.clear-extra'
    || action === 'shopping.record-session' || action === 'shopping.cancel-balance' || action === 'shopping.void-receipt'
    || action === 'shopping.create-list' || action === 'shopping.rename-list')
    return report?.mayShop === true;
  return report?.mayManage === true;
}

export function deliberateInventoryRecovery(command: InventoryCommand): boolean {
  return command.action === 'inventory.update-product-metadata'
    || command.action === 'shopping.create-list' || command.action === 'shopping.rename-list'
    || command.action === 'shopping.clear-extra'
    || (command.action === 'shopping.add-extra' && command.list_id !== undefined);
}

export class InventoryController {
  private view: InventoryState | null = null;
  private owned: EntryRead<unknown> | null = null;
  private metadataOwned: EntryRead<ProductMetadata> | null = null;
  private request: InventoryRequest | null = null;
  private shoppingTarget: string | null = null;
  private shoppingTargetList: string | null = null;
  private shoppingActive = true;
  private shoppingRefreshNeeded = false;
  private shoppingNavigation = {};
  private listCatalogCursors: readonly (string | null)[] = [null];
  private requestListId: string | null = null;

  constructor(private readonly server: InventoryServer, private readonly journal: InventoryJournal,
    private readonly entropy: EntryEntropy, private readonly publish: (state: InventoryState | null) => void) {}

  bind(scope: InventoryScope | null): void {
    const previous = this.view?.scope;
    if (scope?.key === previous?.key && scope?.readOnly === previous?.readOnly
        && scope?.shoppingTarget === previous?.shoppingTarget && scope?.authorityKey === previous?.authorityKey) return;
    this.owned?.cancel();
    this.owned = null;
    this.metadataOwned = null;
    this.request = null;
    this.shoppingTarget = scope?.shoppingTarget ?? null;
    this.shoppingTargetList = null;
    this.shoppingRefreshNeeded = false;
    this.listCatalogCursors = [null];
    this.requestListId = null;
    this.view = scope === null ? null : {scope, report: null, history: null, pending: false, busy: false, result: null, notice: null};
    this.publish(this.view);
    if (scope === null) return;
    try {
      this.request = this.journal.open(scope.key);
      this.set({pending: this.request !== null});
    } catch {this.set({pending: true, notice: 'unavailable'});}
    void this.refresh();
  }

  async refresh(): Promise<void> {
    const navigation = this.shoppingNavigation;
    const currentShopping = () => this.shoppingActive && this.shoppingNavigation === navigation;
    const previous = this.view;
    const state = previous?.retainedShopping ? {...previous, ...shoppingReadSnapshot(previous)} : previous;
    await this.load(null);
    if (state?.history && this.view?.scope === state.scope && this.view.history)
      await this.showHistory(state.history.productId);
    if (currentShopping()) {
      this.shoppingRefreshNeeded = false;
      if (state?.listCatalog !== undefined && this.view?.scope === state.scope && this.view.report) {
        await this.showListCatalog();
        if (state.selectedListId && currentShopping())
          await this.readListSelection(state.scope, state.selectedListId, 'selectedList');
        if (this.requestListId && currentShopping())
          await this.readListSelection(state.scope, this.requestListId, 'requestList');
      }
      if (state?.purchases && this.view?.scope === state.scope && this.view.purchases)
        await this.showPurchases();
      if (state?.purchaseSessions && this.view?.scope === state.scope && this.view.purchaseSessions && currentShopping())
        await this.showPurchaseSessions();
      if (state?.purchaseSession && this.view?.scope === state.scope && this.view.purchaseSession && currentShopping())
        await this.showPurchaseSession(state.purchaseSession.session.id);
      if (state?.purchaseReceipts && this.view?.scope === state.scope && this.view.purchaseReceipts && currentShopping())
        await this.showPurchaseReceipts(state.purchaseReceipts.purchase.id);
      if (state && this.view?.scope === state.scope && this.view.report && currentShopping()) {
        if (this.shoppingTarget) await this.openShoppingItem(state.scope, this.shoppingTarget);
        else if (state.shoppingList || state.selectedListId != null) await this.showShoppingList();
      }
      if (state?.shoppingSources && this.view?.scope === state.scope && this.view.shoppingSources && currentShopping())
        await this.showShoppingSources(state.shoppingSources.item.productId!);
    }
    if (!currentShopping()) this.shoppingRefreshNeeded = true;
    if (state?.barcode && this.view?.scope === state.scope && this.view.report)
      await this.showBarcode(state.barcode.code);
    if (state?.metadata && this.view?.scope === state.scope && this.view.report)
      await this.showMetadata(state.metadata.productId);
  }

  async showMetadata(productId: string): Promise<void> {
    const state = this.view;
    if (state === null || this.owned !== null) return;
    if (state.report === null) {
      // The retained panel's recovery action must restore current Inventory
      // eligibility before reading its selected details or permitting a write.
      if (state.metadata?.productId === productId) await this.refresh();
      return;
    }
    const selection: ProductMetadataReadState = {productId, current:null, unavailable:false, loading:true};
    this.set({metadata:selection});
    const owned = this.server.metadata(state.scope, productId);
    this.metadataOwned = owned;
    const loaded = await this.run(owned, current => {
      this.set({metadata:{productId, current, unavailable:false, loading:false}});
    }, state.pending ? state.notice : null);
    if (this.metadataOwned === owned) this.metadataOwned = null;
    if (!loaded && this.view?.scope === state.scope && this.view.metadata === selection)
      this.set({metadata:{...selection, unavailable:true, loading:false}});
  }

  closeMetadata(): void {
    if (this.view === null) return;
    if (this.owned !== null) {
      if (this.owned !== this.metadataOwned) return;
      this.owned.cancel();
      this.owned = null;
      this.metadataOwned = null;
    }
    this.set({metadata:null, busy:false});
  }

  /** Presentation changes never replace the scope, draft or original command. */
  setShoppingActive(active: boolean): void {
    if (this.shoppingActive !== active) this.retireShoppingNavigation();
    this.shoppingActive = active;
  }

  /** Retire future route reads without canceling an admitted read or original command. */
  retireShoppingNavigation(): void {this.shoppingNavigation = {};}

  async openShoppingDestination(target: string | null, listId: string | null = null): Promise<void> {
    const state = this.view;
    if (state === null || state.report === null || this.owned !== null || !this.shoppingActive) return;
    const navigation = this.shoppingNavigation;
    this.shoppingTarget = target;
    this.shoppingTargetList = listId;
    const refresh = this.shoppingRefreshNeeded;
    // Stock refreshed while Shopping was hidden. Revalidate its retained reads
    // only on entry, using the current route rather than the former item target.
    if (refresh) await this.refresh();
    if (!this.shoppingActive || this.shoppingNavigation !== navigation || this.view?.scope !== state.scope || this.view.report === null) return;
    if (this.view.listCatalog === undefined) await this.showListCatalog();
    if (!this.shoppingActive || this.shoppingNavigation !== navigation || this.view?.scope !== state.scope || this.view.report === null) return;
    if (target !== null) {
      if (!refresh || this.view.shoppingFocus?.key !== target
          || (this.view.selectedListId ?? null) !== listId) await this.showShoppingItem(target, listId);
    } else if (this.view.shoppingList == null || this.view.shoppingFocus != null) await this.showShoppingList();
  }

  async showBarcode(value: string): Promise<void> {
    const state = this.view;
    if (state === null || state.report === null || this.owned !== null) return;
    let code: string;
    try {code = canonicalGtin(value);} catch {return;}
    this.set({barcode: {code, lookup: null, unavailable: false}});
    const loaded = await this.run(this.server.barcode(state.scope, code), lookup => {
      this.set({barcode: {code, lookup, unavailable: false}});
    }, state.pending ? state.notice : null);
    if (!loaded && this.view?.scope === state.scope && this.view.report !== null)
      this.set({barcode: {code, lookup: null, unavailable: true}});
  }

  async showHistory(productId: string): Promise<void> {await this.loadHistory(productId, null);}

  async moreHistory(): Promise<void> {
    const history = this.view?.history;
    if (history?.cursor) await this.loadHistory(history.productId, history.cursor);
  }

  closeHistory(): void {
    if (this.view && this.owned === null) this.set({history: null});
  }

  async more(): Promise<void> {
    const cursor = this.view?.report?.cursor;
    if (cursor) await this.load(cursor);
  }

  async showPurchases(): Promise<void> {await this.loadPurchases(null);}

  async morePurchases(): Promise<void> {
    const cursor = this.view?.purchases?.cursor;
    if (cursor) await this.loadPurchases(cursor);
  }

  async showPurchaseReceipts(purchaseId: string): Promise<void> {
    await this.loadPurchaseReceipts(purchaseId, null);
  }

  async morePurchaseReceipts(): Promise<void> {
    const page = this.view?.purchaseReceipts;
    if (page?.cursor) await this.loadPurchaseReceipts(page.purchase.id, page.cursor);
  }

  async showPurchaseSessions(more = false): Promise<void> {
    const state = this.view;
    if (state === null || state.report === null || this.owned !== null) return;
    const cursor = more ? state.purchaseSessions?.cursor : null;
    if (more && !cursor) return;
    const loaded = await this.run(this.server.purchaseSessions(state.scope, cursor!), page => {
      this.set({purchaseSessions:more ? {...page, items:[...state.purchaseSessions!.items, ...page.items]} : page,
        notice:state.pending ? state.notice : null});
    }, 'unavailable');
    if (!loaded && this.view?.scope === state.scope) this.set({...this.retainShopping(state), purchaseSessions:null});
  }

  async showPurchaseSession(sessionId: string): Promise<void> {
    const state = this.view;
    if (state === null || state.report === null || this.owned !== null) return;
    const loaded = await this.run(this.server.purchaseSession(state.scope, sessionId), page => {
      this.set({purchaseSession:page, notice:state.pending ? state.notice : null});
    }, 'unavailable');
    if (!loaded && this.view?.scope === state.scope) this.set({...this.retainShopping(state), purchaseSession:null});
  }

  async showShoppingList(more = false): Promise<void> {
    const state = this.view;
    if (state === null || state.report === null || this.owned !== null) return;
    const cursor = more ? state.shoppingList?.cursor : null;
    if (more && !cursor) return;
    if (!more) {this.shoppingTarget = null; this.shoppingTargetList = null;}
    if (state.selectedListId != null && state.selectedList?.id !== state.selectedListId) return;
    const loaded = await this.run(this.server.shoppingList(state.scope, cursor!, state.selectedListId), page => {
      this.set({shoppingList:more ? {...page, items:[...state.shoppingList!.items, ...page.items]} : page,
        ...(!more ? {shoppingFocus:undefined} : {}),
        notice:state.pending ? state.notice : null});
    }, 'unavailable');
    if (!loaded && this.view?.scope === state.scope) this.set({...this.retainShopping(state), shoppingList:null, shoppingSources:null});
  }

  async showShoppingItem(key: string, listId: string | null = null): Promise<void> {
    const state = this.view;
    if (state === null || state.report === null || this.owned !== null) return;
    this.shoppingTarget = key;
    this.shoppingTargetList = listId;
    await this.openShoppingItem(state.scope, key);
  }

  private async openShoppingItem(scope: InventoryScope, key: string): Promise<void> {
    const state = this.view;
    if (state === null || state.scope !== scope || this.owned !== null) return;
    const navigation = this.shoppingNavigation;
    const listId = this.shoppingTargetList;
    const sameList = (state.selectedListId ?? null) === listId;
    const selection = sameList ? state
      : {...state, shoppingList:null, shoppingSources:null, shoppingFocus:undefined, retainedShopping:null};
    const retained = selection.retainedShopping ?? null;
    this.set({retainedShopping:shoppingReadSnapshot(selection),
      selectedListId:listId, selectedList:sameList ? state.selectedList : null,
      shoppingList:null, shoppingSources:null, shoppingFocus:undefined});
    if (listId !== null && this.view?.selectedList?.id !== listId) {
      await this.readListSelection(scope, listId, 'selectedList');
      if (!this.shoppingActive || this.shoppingNavigation !== navigation
          || this.view?.scope !== scope || this.view.selectedList?.id !== listId) return;
    }
    const items: ShoppingList['items'][number][] = [];
    const seen = new Set<string>();
    let first: ShoppingList | null = null;
    let cursor: string | null = null;
    do {
      let found = false;
      const request = listId === null ? this.server.shoppingList(scope, cursor)
        : this.server.shoppingList(scope, cursor, listId);
      const loaded = await this.run(request, page => {
        first ??= page;
        items.push(...page.items);
        found = page.items.some(item => item.total !== '0' && shoppingItemKey(item) === key);
        cursor = page.cursor;
      }, 'unavailable');
      if (!loaded || this.view?.scope !== scope) {
        if (this.view?.scope === scope) this.set(this.retainShopping(selection));
        return;
      }
      if (!this.shoppingActive || this.shoppingNavigation !== navigation) {
        this.shoppingRefreshNeeded = true;
        return;
      }
      if (found) {
        this.set({shoppingList:{items, cursor}, shoppingFocus:{key, found}, retainedShopping:retained});
        if (listId !== null && key.startsWith('product:')) await this.showShoppingSources(key.slice(8));
        return;
      }
      if (cursor !== null) {
        if (seen.has(cursor)) {
          this.set({...this.retainShopping(selection), notice:'unavailable'});
          return;
        }
        seen.add(cursor);
      }
    } while (cursor !== null);
    this.set({shoppingList:first, shoppingFocus:{key, found:false}, retainedShopping:retained});
  }

  async showShoppingSources(productId: string, more = false): Promise<void> {
    const state = this.view;
    if (state === null || state.shoppingList == null || this.owned !== null) return;
    const cursor = more ? state.shoppingSources?.cursor : null;
    if (more && !cursor) return;
    const loaded = await this.run(this.server.shoppingSources(state.scope, productId, cursor!, state.selectedListId), page => {
      this.set({shoppingSources:more ? {...page, items:[...state.shoppingSources!.items, ...page.items]} : page,
        notice:state.pending ? state.notice : null});
    }, 'unavailable');
    if (!loaded && this.view?.scope === state.scope) this.set({...this.retainShopping(state), shoppingSources:null});
  }

  async moreShoppingSources(): Promise<void> {
    const productId = this.view?.shoppingSources?.item.productId;
    if (productId) await this.showShoppingSources(productId, true);
  }

  async showListCatalog(direction: 'current' | 'previous' | 'next' = 'current'): Promise<void> {
    const state = this.view;
    if (state === null || state.report === null || this.owned !== null) return;
    const previous = this.listCatalogCursors;
    if (direction === 'previous' && previous.length <= 1) return;
    if (direction === 'next' && !state.listCatalog?.cursor) return;
    const cursors = direction === 'previous' ? previous.slice(0, -1)
      : direction === 'next' ? [...previous, state.listCatalog!.cursor] : previous;
    const cursor = cursors[cursors.length - 1]!;
    const loaded = await this.run(this.server.shoppingListCatalog(state.scope, cursor), catalog => {
      this.listCatalogCursors = cursors;
      this.set({listCatalog:catalog, earlierListPage:cursors.length > 1,
        ...(this.requestListId === null ? {requestList:catalog.defaultList} : {}),
        notice:state.pending ? state.notice : null});
    }, state.pending ? state.notice : 'unavailable');
    if (!loaded && this.view?.scope === state.scope) {
      this.listCatalogCursors = [null];
      this.set({listCatalog:null, earlierListPage:false, requestList:null});
    }
    if (loaded && this.view?.scope === state.scope) {
      const {pendingListId, pendingNamedList, listCatalog, requestList, selectedList} = this.view;
      const visible = [listCatalog!.defaultList, ...listCatalog!.lists, requestList, selectedList, pendingNamedList];
      if (pendingListId !== undefined && !visible.some(list => list?.id === pendingListId))
        await this.readListSelection(state.scope, pendingListId, 'pendingNamedList');
    }
  }

  async selectShoppingView(listId: string | null): Promise<void> {
    const state = this.view;
    if (state === null || state.report === null || this.owned !== null) return;
    this.shoppingTarget = null;
    this.shoppingTargetList = null;
    this.set({selectedListId:listId, selectedList:null, shoppingList:null, shoppingSources:null,
      shoppingFocus:undefined, retainedShopping:null});
    if (listId !== null) await this.readListSelection(state.scope, listId, 'selectedList');
    if (this.view?.scope === state.scope) await this.showShoppingList();
  }

  async selectShoppingRequestList(listId: string): Promise<void> {
    const state = this.view;
    if (!state?.report || this.owned !== null) return;
    this.requestListId = listId;
    await this.readListSelection(state.scope, listId, 'requestList');
  }

  private async readListSelection(scope: InventoryScope, listId: string,
    field: 'selectedList' | 'requestList' | 'pendingNamedList'): Promise<void> {
    const state = this.view;
    if (state?.scope !== scope || state.report === null || this.owned !== null) return;
    this.set({[field]:null});
    const loaded = await this.run(this.server.namedShoppingList(state.scope, listId), list => {
      this.set({[field]:list, notice:state.pending ? state.notice : null});
    }, state.pending ? state.notice : 'unavailable');
    if (!loaded && this.view?.scope === state.scope && field === 'selectedList')
      this.set({shoppingList:null, shoppingSources:null, retainedShopping:null});
  }

  async submit(value: unknown): Promise<void> {
    const state = this.view;
    if (state === null || state.scope.readOnly || state.pending || state.report === null || this.owned !== null) return;
    let request: InventoryRequest;
    try {
      const command = inventoryCommand(value);
      if (!mayWrite(state.report, command.action, state.retainedReport != null)) return;
      if ((command.action === 'shopping.create-list' || command.action === 'shopping.rename-list')
          && state.listCatalog?.mayManage !== true) return;
      if (command.action === 'shopping.add-extra' && command.list_id !== undefined
          && state.requestList?.id !== command.list_id) return;
      const clearList = command.action === 'shopping.clear-extra' ? state.selectedList : null;
      request = {key: this.entropy.requestKey(), scope: state.scope.key, command,
        ...(clearList ? {clearListId:clearList.id} : {})};
      this.journal.save(request);
    } catch {this.set({notice: 'unavailable'}); return;}
    this.request = request;
    this.set({pending: true, notice: null, result: null, originalMissing:false,
      pendingNamedList:request.clearListId === undefined ? null : state.selectedList,
      ...(state.completedMetadataSave ? {completedMetadataSave:undefined} : {})});
    await this.send(state.scope, request);
  }

  async recover(): Promise<void> {
    const scope = this.view?.scope, request = this.request;
    if (!scope || request === null || this.owned !== null) return;
    const read = await this.run(this.server.original(scope, request), result => {
      if (result !== null) this.finish(request, result);
      else if (deliberateInventoryRecovery(request.command))
        this.set({originalMissing:true, notice:'uncertain'});
    }, 'uncertain');
    if (!read || this.view?.scope !== scope) return;
    if (this.request === null) await this.refresh();
    else if (!deliberateInventoryRecovery(request.command)
        && !scope.readOnly && mayWrite(this.view.report, request.command.action, this.view.retainedReport != null)) await this.send(scope, request);
  }

  async retryOriginal(): Promise<void> {
    const state = this.view, request = this.request;
    if (state === null || request === null || !deliberateInventoryRecovery(request.command)
        || state.originalMissing !== true || state.scope.readOnly || this.owned !== null
        || !mayWrite(state.report, request.command.action, state.retainedReport != null)) return;
    if ('list_id' in request.command && request.command.list_id !== undefined) {
      const current = await this.run(this.server.namedShoppingList(state.scope, request.command.list_id), () => {}, 'uncertain');
      if (!current || this.view?.scope !== state.scope) return;
    }
    this.set({originalMissing:false});
    await this.send(state.scope, request);
  }

  private set(patch: Partial<InventoryState>): void {
    const {pendingShoppingOriginal: _retired, pendingListId: _retiredList, ...state} = {...this.view!, ...patch};
    const command = this.request?.command;
    const listId = this.request?.clearListId ?? (command && 'list_id' in command ? command.list_id : undefined);
    // A denied, retained-only or readonly view cannot expose this private proof.
    this.view = state.pending && !state.scope.readOnly && !state.accessDenied && command !== undefined
      && (command.action === 'shopping.purchase' || command.action === 'shopping.add-extra')
      && command.product_id === null
      && mayWrite(state.report, command.action, state.retainedReport != null)
      ? {...state, pendingShoppingOriginal:{name:command.name!,quantity:command.quantity,unit:command.base_unit ?? 'piece'}}
      : state;
    if (state.pending && !state.scope.readOnly && !state.accessDenied && command && listId !== undefined
        && mayWrite(state.report, command.action, state.retainedReport != null))
      this.view = {...this.view, pendingListId:listId};
    this.publish(this.view);
  }

  private retainShopping(state: InventoryState): Partial<InventoryState> {
    return this.view?.accessDenied ? {} : {
      retainedReport:state.report,
      retainedShopping:shoppingReadSnapshot(state),
    };
  }

  private async load(cursor: string | null): Promise<void> {
    const state = this.view;
    if (state === null || this.owned !== null) return;
    const loaded = await this.run(this.server.read(state.scope, cursor), page => {
      this.set({...(cursor === null && state.retainedShopping ? shoppingReadSnapshot(state) : {}),
        report: cursor === null ? page : {...page, products: [...state.report!.products, ...page.products]},
        ...(cursor === null ? {retainedReport:null, retainedShopping:null, accessDenied:false} : {}),
        notice: state.pending ? state.notice : null});
    }, 'unavailable');
    if (!loaded && this.view?.scope === state.scope) {
      const denied = this.view.accessDenied === true;
      this.set({report:null, history:null, purchases:null, purchaseReceipts:null, shoppingList:null,
        metadata:denied || !state.metadata ? null : {...state.metadata, current:null, unavailable:true, loading:false},
        shoppingSources:null, shoppingFocus:undefined, purchaseSessions:null, purchaseSession:null, barcode:null,
        retainedReport:denied ? null : state.report ?? state.retainedReport ?? null,
        retainedShopping:denied ? null : state.retainedShopping ?? {
          purchases:state.purchases, purchaseReceipts:state.purchaseReceipts, purchaseSessions:state.purchaseSessions,
          purchaseSession:state.purchaseSession, shoppingList:state.shoppingList,
          shoppingSources:state.shoppingSources, shoppingFocus:state.shoppingFocus,
        }});
    }
  }

  private async loadPurchases(cursor: string | null): Promise<void> {
    const state = this.view;
    if (state === null || state.report === null || this.owned !== null) return;
    const loaded = await this.run(this.server.purchases(state.scope, cursor), page => {
      this.set({purchases: cursor === null ? page : {...page, items:[...state.purchases!.items, ...page.items]},
        notice: state.pending ? state.notice : null});
    }, 'unavailable');
    if (!loaded && this.view?.scope === state.scope) this.set({...this.retainShopping(state), purchases:null, purchaseReceipts:null});
  }

  private async loadPurchaseReceipts(purchaseId: string, cursor: string | null): Promise<void> {
    const state = this.view;
    if (state === null || state.report === null || (state.purchases == null && state.purchaseSession == null) || this.owned !== null) return;
    const loaded = await this.run(this.server.purchaseReceipts(state.scope, purchaseId, cursor), page => {
      this.set({purchaseReceipts: cursor === null ? page : {...page, items:[...state.purchaseReceipts!.items, ...page.items]},
        notice: state.pending ? state.notice : null});
    }, 'unavailable');
    if (!loaded && this.view?.scope === state.scope) this.set({...this.retainShopping(state), purchaseReceipts:null});
  }

  private async loadHistory(productId: string, cursor: string | null): Promise<void> {
    const state = this.view;
    if (state === null || state.report === null || this.owned !== null) return;
    const loaded = await this.run(this.server.history(state.scope, productId, cursor), page => {
      const history = cursor === null ? page : {...page, movements: [...state.history!.movements, ...page.movements]};
      this.set({history, notice: state.pending ? state.notice : null});
    }, 'unavailable');
    if (!loaded && this.view?.scope === state.scope) this.set({history: null});
  }

  private async send(scope: InventoryScope, request: InventoryRequest): Promise<void> {
    if (await this.run(this.server.send(scope, request), result => this.finish(request, result), 'uncertain'))
      await this.refresh();
  }

  private finish(request: InventoryRequest, result: InventoryResult): void {
    this.journal.clear(request);
    this.request = null;
    this.set({pending: false, notice: null, result, originalMissing:false, pendingNamedList:null});
    if ('barcode' in request.command)
      this.set({barcode: {code: request.command.barcode, lookup: null, unavailable: false}});
  }

  private async run<T>(owned: EntryRead<T>, use: (value: T) => void,
    notice: 'unavailable' | 'uncertain' | null): Promise<boolean> {
    this.owned = owned;
    this.set({busy: true});
    try {
      const value = await owned.result;
      if (this.owned !== owned) return false;
      use(value);
      return true;
    } catch (error) {
      if (this.owned === owned) {
        if (error instanceof EntryReadError && (error.code === 'authentication_required' || error.code === 'forbidden')) {
          const result = this.view!.result;
          const completedMetadataSave = this.view!.completedMetadataSave
            || (result?.kind === 'committed' && result.metadataSaved !== undefined);
          this.set({report:null, retainedReport:null, retainedShopping:null, accessDenied:true, history:null, metadata:null,
            originalMissing:false, purchases:null, purchaseReceipts:null,
            shoppingList:null, shoppingSources:null, purchaseSessions:null, purchaseSession:null,
            listCatalog:this.view!.listCatalog === undefined ? undefined : null, selectedList:null, requestList:null,
            pendingNamedList:null,
            shoppingFocus:undefined, barcode:null, result:null,
            ...(completedMetadataSave ? {completedMetadataSave:true as const} : {}),
            notice:this.view!.pending ? 'uncertain' : 'unavailable'});
        } else this.set({notice});
      }
      return false;
    } finally {
      if (this.owned === owned) {
        this.owned = null;
        this.set({busy: false});
      }
    }
  }
}
