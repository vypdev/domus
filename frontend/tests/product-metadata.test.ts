import {afterEach, expect, test, vi} from 'vitest';
import {HttpInventoryServer} from '../src/adapters/inventory-http';
import {INVENTORY_JOURNAL_KEY, InventorySessionJournal} from '../src/adapters/inventory-journal';
import {InventoryController} from '../src/application/inventory-controller';
import {ProductMetadataController} from '../src/application/product-metadata-controller';
import type {InventoryRequest, InventoryResult, InventoryServer, InventoryState} from '../src/application/inventory-controller';
import {EntryReadError} from '../src/application/ports';
import type {EntryRead} from '../src/application/ports';
import type {ProductMetadata} from '../src/domain/product-metadata';
import {revisionValue} from '../src/domain/administration';
import {inventoryCommand} from '../src/domain/inventory';
import {
  metadataChanges, metadataRevision, productBrand, productBrandCharacters,
  productDescription, productDescriptionCharacters,
} from '../src/domain/product-metadata';
import '../src/presentation/domus-product-metadata';
import '../src/presentation/domus-inventory';
import corpus from './fixtures/entry-wire.json';

test('metadata preserves literal Unicode boundaries and untouched multiline descriptions', () => {
  for (const value of ['', ' ', '\ufeffBrand', 'e\u0301', '🧼'.repeat(160)])
    expect(productBrand(value)).toBe(value);
  for (const value of ['', '\t\r\n', '<script>literal</script>', '🧼'.repeat(1000)])
    expect(productDescription(value)).toBe(value);
  expect(productBrandCharacters('🧼'.repeat(161))).toHaveLength(322);
  expect(productDescriptionCharacters('🧼'.repeat(1001))).toHaveLength(2002);
  for (const value of [null, true, 1, [], '\ud800', '\udfff']) {
    expect(() => productBrand(value)).toThrow('invalid_product_brand');
    expect(() => productDescription(value)).toThrow('invalid_product_description');
  }
  for (const code of [...Array(32).keys(), ...Array.from({length:33}, (_, i) => i + 127)]) {
    expect(() => productBrand(String.fromCharCode(code))).toThrow('invalid_product_brand');
    if (![9, 10, 13].includes(code))
      expect(() => productDescription(String.fromCharCode(code))).toThrow('invalid_product_description');
  }
  expect(() => productBrand('🧼'.repeat(161))).toThrow('invalid_product_brand');
  expect(() => productDescription('🧼'.repeat(1001))).toThrow('invalid_product_description');
  for (const separator of ['\u2028','\u2029']) {
    expect(() => productBrand('One'+separator+'Two')).toThrow('invalid_product_brand');
    expect(productDescription('One'+separator+'Two')).toBe('One'+separator+'Two');
  }
});

test('metadata has an explicit zero revision without widening the positive revision contract', () => {
  expect(metadataRevision('0')).toBe('0');
  expect(metadataRevision('1')).toBe(revisionValue('1'));
  expect(metadataRevision('9223372036854775807')).toBe('9223372036854775807');
  expect(() => revisionValue('0')).toThrow();
  for (const value of [0, true, null, '-1', '00', '1.0', '9223372036854775808'])
    expect(() => metadataRevision(value)).toThrow();
});

test('only explicit changed field presence enters the new command fingerprint', () => {
  const command = {action:'inventory.update-product-metadata', product_id:'product',
    expected_revision:'0', changes:{brand:'Brand'}} as const;
  expect(inventoryCommand(command)).toEqual(command);
  expect(metadataChanges({description:''})).toEqual({description:''});
  expect(metadataChanges({brand:'', description:'One\r\nTwo'}))
    .toEqual({brand:'', description:'One\r\nTwo'});
  for (const changes of [null, [], {}, true, {brand:null}, {description:undefined},
    {other:'forged'}, {brand:'Brand', extra:true}])
    expect(() => metadataChanges(changes)).toThrow();
  for (const bad of [{...command, other:true}, {...command, product_id:'../foreign'},
    {...command, expected_revision:'00'}, {...command, changes:{brand:'\n'}}])
    expect(() => inventoryCommand(bad)).toThrow();
});

const current = (patch: Partial<ProductMetadata> = {}): ProductMetadata => ({
  productId:'soap', productName:'Soap', mayManage:true, brand:'', description:'One\r\nTwo',
  revision:metadataRevision('1'), ...patch,
});
const formView = (data: ProductMetadata = current(), patch: Partial<InventoryState> = {}): InventoryState => ({
  scope:{key:'owner', context:{installationId:'047cc6fb-dfb0-4fa4-b3c3-e0fe54d116b6', channel:'edge', subject:'a'.repeat(32)}, readOnly:false},
  report:{mayManage:true, mayShop:true, mayRequest:true, products:[], locations:[], cursor:null},
  history:null, pending:false, busy:false, result:null, notice:null,
  metadata:{productId:data.productId, current:data, unavailable:false, loading:false}, ...patch,
});

function saved(command: NonNullable<ReturnType<ProductMetadataController['prepare']>>, historical = false): InventoryResult {
  return {kind:historical ? 'historical' : 'committed', operationId:'original', productId:command.product_id,
    movement:null, metadataSaved:{productId:command.product_id, expectedRevision:command.expected_revision,
      changes:command.changes, brand:command.changes.brand ?? '',
      description:command.changes.description ?? 'One\r\nTwo',
      revision:revisionValue((BigInt(command.expected_revision)+1n).toString())}};
}

test('the form saves only real field changes and never reads an untouched CRLF value back from a textarea', () => {
  const form = new ProductMetadataController();
  expect(form.draft).toBeNull(); expect(form.prepare()).toBeNull();
  expect(form.requestReview()).toBe(false);
  form.edit('brand', 'ignored');
  form.bind(formView());
  expect(form.dirty).toBe(false); expect(form.canSave).toBe(false);
  expect(form.prepare()).toBeNull();
  form.edit('brand', 'Brand');
  const command = form.prepare();
  expect(command).toEqual({action:'inventory.update-product-metadata', product_id:'soap',
    expected_revision:'1', changes:{brand:'Brand'}});
  expect(form.draft?.description).toBe('One\r\nTwo');
  form.edit('brand', ''); expect(form.dirty).toBe(false);
  form.edit('description', '');
  expect(form.prepare()?.changes).toEqual({description:''});
});

test('a saved receipt cannot turn a cached old read into current facts or erase a draft after read failure', () => {
  const form = new ProductMetadataController(), before = formView();
  form.bind(before); form.edit('brand', 'Brand');
  const command = form.prepare()!;
  const result = saved(command);
  form.bind({...before, result});
  expect(form.draft?.brand).toBe('Brand');
  expect(form.draft?.baseline.revision).toBe('1');
  form.bind({...before, result, metadata:{productId:'soap', current:null, unavailable:true, loading:false}});
  expect(form.draft?.brand).toBe('Brand'); expect(form.canSave).toBe(false);
  form.bind(formView(current({brand:'Brand', revision:revisionValue('2')}), {result}));
  expect(form.draft?.baseline.revision).toBe('2'); expect(form.dirty).toBe(false);
});

test('later input survives original recovery and needs deliberate current-version review', () => {
  const form = new ProductMetadataController();
  form.bind(formView()); form.edit('brand', 'First');
  const command = form.prepare()!;
  form.edit('brand', 'Later');
  form.bind(formView(current({brand:'First', revision:revisionValue('2')}), {result:saved(command)}));
  expect(form.draft?.brand).toBe('Later'); expect(form.draft?.conflict).toBe(true);
  expect(form.prepare()).toBeNull();
  expect(form.requestReview()).toBe(true);
  form.bind(formView(current({brand:'First', description:'New current\r\nNotes', revision:revisionValue('2')})));
  expect(form.draft?.description).toBe('New current\r\nNotes');
  expect(form.prepare()).toEqual({action:'inventory.update-product-metadata', product_id:'soap',
    expected_revision:'2', changes:{brand:'Later'}});
});

test('historical recovery waits for the selected current read and never reenacts its receipt values', () => {
  const form = new ProductMetadataController();
  form.bind(formView()); form.edit('brand', 'Historical');
  const command = form.prepare()!;
  const result = saved(command, true);
  form.bind(formView(current(), {result}));
  expect(form.draft?.brand).toBe('Historical');
  form.bind(formView(current(), {result}));
  expect(form.draft?.brand).toBe(''); expect(form.draft?.baseline.revision).toBe('1');
  expect(form.dirty).toBe(false);
});

test.each(['brand', 'description'] as const)(
  'historical recovery with later input requires review when restored %s reuses the baseline revision', field => {
    const form = new ProductMetadataController(), before = formView();
    form.bind(before); form.edit('brand', 'Submitted');
    const command = form.prepare()!;
    form.edit('description', 'Later private notes');
    const result = saved(command, true);
    form.bind({...before,result,metadata:{productId:'soap',current:null,unavailable:true,loading:false}});
    const restored=current({[field]:'Restored value'});
    expect(restored.revision).toBe(command.expected_revision);
    form.bind(formView(restored,{result}));
    expect(form.draft?.brand).toBe('Submitted');
    expect(form.draft?.description).toBe('Later private notes');
    expect(form.draft?.conflict).toBe(true); expect(form.canSave).toBe(false);
    expect(form.prepare()).toBeNull();
    expect(form.requestReview()).toBe(true);
    form.bind(formView(restored,{result}));
    expect(form.draft?.baseline).toEqual(restored);
    expect(form.prepare()).toEqual({action:'inventory.update-product-metadata',product_id:'soap',
      expected_revision:'1',changes:{brand:'Submitted',description:'Later private notes'}});
  },
);

test('equal-revision current values refresh a clean editor and require review for a dirty one', () => {
  const form = new ProductMetadataController(); form.bind(formView());
  form.bind(formView(current({description:'Restored notes'})));
  expect(form.draft?.description).toBe('Restored notes'); expect(form.draft?.conflict).toBe(false);
  form.edit('brand','My draft');
  const restored=current({description:'Another restored value'});
  form.bind(formView(restored));
  expect(form.draft?.conflict).toBe(true); expect(form.prepare()).toBeNull();
  expect(form.requestReview()).toBe(true); form.bind(formView(restored));
  expect(form.draft?.description).toBe('Another restored value');
  expect(form.prepare()?.changes).toEqual({brand:'My draft'});
});

test('independent product drafts survive close/read failures and are retired on verified owner/access loss', () => {
  const form = new ProductMetadataController();
  form.bind(formView()); form.edit('brand', 'Soap draft');
  form.bind(formView(current({productId:'tea', productName:'Tea'})));
  form.edit('description', 'Tea draft');
  form.bind(formView(current(), {metadata:null})); expect(form.draft).toBeNull();
  form.bind(formView()); expect(form.draft?.brand).toBe('Soap draft');
  form.bind(formView(current({productId:'tea', productName:'Tea'})));
  expect(form.draft?.description).toBe('Tea draft');
  form.bind({...formView(), accessDenied:true, metadata:null});
  form.bind(formView()); expect(form.draft?.brand).toBe('');
  form.edit('brand', 'Private');
  const other = formView();
  form.bind({...other, scope:{...other.scope, key:'different-verified-owner'}});
  expect(form.draft?.brand).toBe('');
  form.bind(null); expect(form.draft).toBeNull();
});

test('current read-only and management boundaries disable preparation without discarding the scoped draft', () => {
  const form = new ProductMetadataController();
  const base = formView(); form.bind(base); form.edit('brand', 'Draft');
  for (const view of [{...base, busy:true}, {...base, pending:true},
    {...base, report:null}, {...base, scope:{...base.scope, readOnly:true}},
    formView(current({mayManage:false}))]) {
    form.bind(view); expect(form.prepare()).toBeNull();
    expect(form.requestReview()).toBe(false);
  }
  form.edit('brand', 'Rejected'); expect(form.draft?.brand).toBe('Draft');
  form.bind(formView()); expect(form.canSave).toBe(true);
});

test('correctable overlong text stays intact and validation identifies the owning field', () => {
  const form = new ProductMetadataController(); form.bind(formView());
  form.edit('brand', '🧼'.repeat(161));
  expect(form.prepare()).toBeNull(); expect(form.draft?.error).toBe('brand');
  expect(form.draft?.brand).toBe('🧼'.repeat(161));
  form.edit('brand', 'Valid'); form.edit('description', '🧼'.repeat(1001));
  expect(form.prepare()).toBeNull(); expect(form.draft?.error).toBe('description');
  expect(form.draft?.description).toBe('🧼'.repeat(1001));
  form.edit('description', 'Valid'); expect(form.prepare()).not.toBeNull();
});

test('current conflicts, server validation and late errors preserve the exact later field draft', () => {
  const form = new ProductMetadataController(); form.bind(formView());
  form.edit('brand', 'Brand'); const command = form.prepare()!;
  form.bind(formView(current(), {result:{kind:'rejected', reason:'invalid_product_brand', command}}));
  expect(form.draft?.error).toBe('brand'); expect(form.draft?.brand).toBe('Brand');
  const second = form.prepare()!;
  form.bind(formView(current(), {result:{kind:'rejected', reason:'invalid_product_description', command:second}}));
  expect(form.draft?.error).toBe('description');
  const third = form.prepare()!; form.edit('brand', 'Later');
  form.bind(formView(current(), {result:{kind:'rejected', reason:'invalid_product_brand', command:third}}));
  expect(form.draft?.error).toBeNull(); expect(form.draft?.brand).toBe('Later');
  const fourth = form.prepare()!;
  form.bind(formView(current(), {result:{kind:'rejected', reason:'revision_conflict', command:fourth}}));
  expect(form.draft?.conflict).toBe(true);
});

test('an interrupted review cannot silently adopt another revision after later input or a failed read', () => {
  const form = new ProductMetadataController(); form.bind(formView()); form.edit('brand', 'Draft');
  form.bind(formView(current({brand:'Other', revision:revisionValue('2')})));
  expect(form.requestReview()).toBe(true);
  form.edit('brand', 'Later');
  form.bind(formView(current({brand:'Other', revision:revisionValue('2')})));
  expect(form.draft?.baseline.revision).toBe('1'); expect(form.draft?.brand).toBe('Later');
  expect(form.requestReview()).toBe(true);
  form.bind(formView(current(), {metadata:{productId:'soap', current:null, loading:false, unavailable:true}}));
  form.bind(formView(current({brand:'Other', revision:revisionValue('2')})));
  expect(form.draft?.conflict).toBe(true); expect(form.draft?.baseline.revision).toBe('1');
});

test('an unchanged editor adopts fresh values and explicit review preserves only the fields actually edited', () => {
  const form = new ProductMetadataController(); expect(form.dirty).toBe(false);
  form.bind(formView());
  form.bind(formView(current({brand:'Fresh', revision:revisionValue('2')})));
  expect(form.draft?.brand).toBe('Fresh'); expect(form.dirty).toBe(false);
  form.edit('description', 'My description');
  form.bind(formView(current({brand:'Newest', description:'Other notes', revision:revisionValue('3')})));
  expect(form.draft?.conflict).toBe(true); expect(form.requestReview()).toBe(true);
  form.bind(formView(current({brand:'Newest', description:'Other notes', revision:revisionValue('3')})));
  expect(form.draft?.brand).toBe('Newest');
  expect(form.prepare()?.changes).toEqual({description:'My description'});
});

test('another operation result cannot clear, reject or confirm this editor original', () => {
  const form = new ProductMetadataController(); form.bind(formView()); form.edit('brand', 'Mine');
  const command = form.prepare()!;
  const oldRevision = {...command, expected_revision:metadataRevision('0')};
  const differentPresence = {...command, changes:{...command.changes, description:'One\r\nTwo'}};
  const foreign = {...command, product_id:'foreign'};
  const unrelated: InventoryResult[] = [
    {kind:'rejected', reason:'permission_denied', command:{action:'inventory.register-product', name:'Other', base_unit:'piece'}},
    {kind:'rejected', reason:'revision_conflict', command:foreign},
    {kind:'rejected', reason:'revision_conflict', command:oldRevision},
    {kind:'rejected', reason:'revision_conflict', command:differentPresence},
    saved(foreign), saved(oldRevision), saved(differentPresence),
  ];
  for (const result of unrelated) {
    form.bind(formView(current(), {result}));
    expect(form.draft?.brand).toBe('Mine'); expect(form.draft?.conflict).toBe(false);
    expect(form.draft?.submission?.command).toEqual(command);
  }
});

test('a result received while closed resets only the unchanged submitted product when it is read again', () => {
  const form = new ProductMetadataController(); form.bind(formView()); form.edit('brand', 'Saved');
  const command = form.prepare()!, result = saved(command);
  form.bind(formView(current(), {metadata:null, result})); expect(form.draft).toBeNull();
  form.bind(formView(current({brand:'Saved', revision:revisionValue('2')}), {result}));
  expect(form.draft?.brand).toBe('Saved'); expect(form.dirty).toBe(false);
  form.bind(formView(current({productId:'tea',productName:'Tea'}), {result}));
  form.edit('brand', 'Independent tea draft');
  form.bind(formView(current({productId:'tea',productName:'Tea'}), {result:saved(command)}));
  expect(form.draft?.brand).toBe('Independent tea draft');
});

test('an original from before this editor existed cannot adopt a draft or turn current reads into receipt facts', () => {
  const form = new ProductMetadataController();
  const command = {action:'inventory.update-product-metadata',product_id:'soap',
    expected_revision:metadataRevision('0'),changes:{brand:'Earlier'}} as const;
  form.bind(formView(current(), {result:saved(command)}));
  expect(form.draft?.brand).toBe(''); expect(form.dirty).toBe(false);
  form.bind(formView(current(), {result:{kind:'rejected',reason:'revision_conflict',command}}));
  expect(form.draft?.conflict).toBe(false);
  form.bind(formView(current())); expect(form.draft?.brand).toBe('');
});

const owned = <T>(value: T): EntryRead<T> => ({result:Promise.resolve(value), cancel:vi.fn()});
const failed = <T>(error: unknown = new Error('unavailable')): EntryRead<T> => ({result:Promise.reject(error), cancel:vi.fn()});
const tick = async () => {for (let i = 0; i < 12; i++) await Promise.resolve();};

function inventoryFixture() {
  const view = formView(), scope = view.scope;
  const metadata = vi.fn((_scope: typeof scope, productId: string): EntryRead<ProductMetadata> => owned(current({productId})));
  const server: InventoryServer = {
    metadata, read:vi.fn(() => owned(view.report!)), barcode:() => failed(), history:() => failed(),
    purchases:() => failed(), purchaseReceipts:() => failed(), purchaseSessions:() => failed(),
    purchaseSession:() => failed(), shoppingListCatalog:() => failed(), namedShoppingList:() => failed(), shoppingList:() => failed(), shoppingSources:() => failed(),
    send:vi.fn((): EntryRead<InventoryResult> => failed()), original:vi.fn(() => owned(null)),
  };
  const requests = new Map<string, InventoryRequest>();
  const journal = {open:vi.fn((scope: string) => requests.get(scope) ?? null),
    save:vi.fn((request: InventoryRequest) => {requests.set(request.scope, request);}),
    clear:vi.fn((request: InventoryRequest) => {requests.delete(request.scope);})};
  let latest: InventoryState | null = null;
  const entropy = {requestKey:vi.fn(() => 'frozen-original')};
  const app = new InventoryController(server, journal, entropy, state => {latest=state;});
  return {app, server, metadata, journal, requests, entropy, scope, state:() => latest};
}

test('selected reads are lazy and a cancelled old selection cannot poison a reopened copy', async () => {
  const f = inventoryFixture();
  f.app.closeMetadata(); await f.app.showMetadata('soap'); expect(f.metadata).not.toHaveBeenCalled();
  f.app.bind(f.scope); await tick(); expect(f.metadata).not.toHaveBeenCalled();
  await f.app.showMetadata('soap'); expect(f.state()?.metadata?.current?.productId).toBe('soap');
  let release!: (value:ProductMetadata) => void;
  const read = {result:new Promise<ProductMetadata>(resolve => {release=resolve;}), cancel:vi.fn()};
  f.metadata.mockReturnValueOnce(read);
  const previous = f.app.showMetadata('soap');
  await f.app.showMetadata('tea'); expect(f.metadata).toHaveBeenCalledTimes(2);
  f.app.closeMetadata(); expect(read.cancel).toHaveBeenCalledOnce(); expect(f.state()?.metadata).toBeNull();
  await f.app.showMetadata('soap');
  release(current({brand:'Old answer'})); await previous;
  expect(f.state()?.metadata?.current?.brand).toBe('');
  f.app.bind(null); expect(f.state()).toBeNull();
});

test('lost metadata replies use lookup only; a missing original requires an explicit exact-request retry', async () => {
  const f = inventoryFixture(); f.app.bind(f.scope); await tick();
  await f.app.showMetadata('soap');
  const command = {action:'inventory.update-product-metadata', product_id:'soap',
    expected_revision:metadataRevision('1'), changes:{brand:'Brand'}} as const;
  await f.app.submit(command);
  expect(f.state()?.pending).toBe(true);
  const original = f.requests.get(f.scope.key)!;
  await f.app.retryOriginal(); expect(f.server.send).toHaveBeenCalledTimes(1);
  await f.app.recover();
  expect(f.server.original).toHaveBeenCalledOnce(); expect(f.server.send).toHaveBeenCalledTimes(1);
  expect(f.state()?.originalMissing).toBe(true);
  vi.mocked(f.server.send).mockReturnValueOnce(owned(saved(command)));
  await f.app.retryOriginal();
  expect(f.server.send).toHaveBeenLastCalledWith(f.scope, original);
  expect(f.entropy.requestKey).toHaveBeenCalledOnce();
  expect(f.state()?.pending).toBe(false); expect(f.state()?.originalMissing).toBe(false);
  expect(f.state()?.result?.kind).toBe('committed');
  await f.app.retryOriginal(); expect(f.server.send).toHaveBeenCalledTimes(2);
});

test('an original lookup success refreshes selected facts; unavailable/denied facts stay distinct from that result', async () => {
  const f = inventoryFixture(); f.app.bind(f.scope); await tick(); await f.app.showMetadata('soap');
  const command = {action:'inventory.update-product-metadata', product_id:'soap',
    expected_revision:metadataRevision('1'), changes:{brand:'Brand'}} as const;
  await f.app.submit(command);
  vi.mocked(f.server.original).mockReturnValueOnce(owned(saved(command)));
  f.metadata.mockReturnValueOnce(failed());
  await f.app.recover();
  expect(f.state()?.result?.kind).toBe('committed');
  expect(f.state()?.metadata?.unavailable).toBe(true); expect(f.state()?.metadata?.current).toBeNull();
  f.metadata.mockReturnValueOnce(failed(new EntryReadError('forbidden')));
  await f.app.showMetadata('soap');
  expect(f.state()?.metadata).toBeNull(); expect(f.state()?.accessDenied).toBe(true);
  expect(f.state()?.result).toBeNull();
});

test.each(['forbidden','authentication_required'] as const)(
  'a committed metadata save keeps only a generic completion fact after %s', async reason => {
    const f=inventoryFixture();f.app.bind(f.scope);await tick();await f.app.showMetadata('soap');
    const command={action:'inventory.update-product-metadata',product_id:'soap',
      expected_revision:metadataRevision('1'),changes:{brand:'Private saved brand'}} as const;
    vi.mocked(f.server.send).mockReturnValueOnce(owned({...saved(command),operationId:'private-operation-secret'}));
    f.metadata.mockReturnValueOnce(failed(new EntryReadError(reason)));
    await f.app.submit(command);
    expect(f.state()).toMatchObject({accessDenied:true,report:null,metadata:null,result:null,pending:false,
      completedMetadataSave:true});
    const retired=JSON.stringify({...f.state(),scope:undefined});
    expect(retired).not.toContain('Private saved brand');
    expect(retired).not.toContain('private-operation-secret');expect(retired).not.toContain('soap');
    vi.mocked(f.server.read).mockReturnValueOnce(failed(new EntryReadError(reason)));
    await f.app.refresh();expect(f.state()?.completedMetadataSave).toBe(true);
    await f.app.refresh();expect(f.state()?.accessDenied).toBe(false);
    vi.mocked(f.server.send).mockReturnValueOnce(failed(new EntryReadError(reason)));
    await f.app.submit({action:'inventory.register-product',name:'Next separate request',base_unit:'piece'});
    expect(f.state()?.completedMetadataSave).toBeUndefined();expect(f.state()?.pending).toBe(true);
    f.app.bind({...f.scope,key:'another-verified-owner'});await tick();
    expect(f.state()?.completedMetadataSave).toBeUndefined();
  },
);

test('a historical metadata result never claims the selected generation contains a completed save', async () => {
  const f=inventoryFixture();f.app.bind(f.scope);await tick();await f.app.showMetadata('soap');
  const command={action:'inventory.update-product-metadata',product_id:'soap',
    expected_revision:metadataRevision('1'),changes:{brand:'Historical private brand'}} as const;
  vi.mocked(f.server.send).mockReturnValueOnce(owned(saved(command,true)));
  f.metadata.mockReturnValueOnce(failed(new EntryReadError('forbidden')));
  await f.app.submit(command);
  expect(f.state()).toMatchObject({accessDenied:true,report:null,metadata:null,result:null});
  expect(f.state()?.completedMetadataSave).toBeUndefined();
});

test('the shared pending owner prevents close or replacement during a write and retires selection on scope changes', async () => {
  const f = inventoryFixture(); f.app.bind(f.scope); await tick(); await f.app.showMetadata('soap');
  let release!: (value:InventoryResult) => void;
  const send = {result:new Promise<InventoryResult>(resolve => {release=resolve;}), cancel:vi.fn()};
  vi.mocked(f.server.send).mockReturnValueOnce(send);
  const command = {action:'inventory.update-product-metadata', product_id:'soap',
    expected_revision:metadataRevision('1'), changes:{description:'New'}} as const;
  const pending = f.app.submit(command);
  f.app.closeMetadata(); expect(f.state()?.metadata?.productId).toBe('soap'); expect(send.cancel).not.toHaveBeenCalled();
  await f.app.retryOriginal(); expect(f.server.send).toHaveBeenCalledOnce();
  f.app.bind({...f.scope, key:'new-verified-owner'}); expect(send.cancel).toHaveBeenCalledOnce();
  release(saved(command)); await pending; await tick();
  expect(f.state()?.metadata).toBeUndefined(); expect(f.state()?.result).toBeNull();
});

test('an uncertain original allows a read/close without resolving or resending the admitted request', async () => {
  const f = inventoryFixture(); f.app.bind(f.scope); await tick(); await f.app.showMetadata('soap');
  const command = {action:'inventory.update-product-metadata', product_id:'soap',
    expected_revision:metadataRevision('1'), changes:{brand:'Draft'}} as const;
  await f.app.submit(command);
  const original = f.requests.get(f.scope.key);
  await f.app.showMetadata('soap');
  expect(f.state()?.pending).toBe(true); expect(f.state()?.notice).toBe('uncertain');
  f.app.closeMetadata(); expect(f.state()?.metadata).toBeNull();
  expect(f.requests.get(f.scope.key)).toBe(original); expect(f.server.send).toHaveBeenCalledOnce();
});

test('a failed catalog refresh retains the selected draft owner without claiming current details', async () => {
  const f = inventoryFixture(); f.app.bind(f.scope); await tick(); await f.app.showMetadata('soap');
  vi.mocked(f.server.read).mockReturnValueOnce(failed());
  await f.app.refresh();
  expect(f.state()?.report).toBeNull();
  expect(f.state()?.metadata).toEqual({productId:'soap',current:null,loading:false,unavailable:true});
  expect(f.state()?.retainedReport).not.toBeNull();
  const reads=vi.mocked(f.server.read).mock.calls.length;
  await f.app.showMetadata('tea');expect(f.server.read).toHaveBeenCalledTimes(reads);
  await f.app.showMetadata('soap');
  expect(f.state()?.report).not.toBeNull();
  expect(f.state()?.metadata?.current?.productId).toBe('soap');
  expect(f.metadata).toHaveBeenCalledTimes(2);
  expect(f.server.send).not.toHaveBeenCalled();expect(f.journal.save).not.toHaveBeenCalled();
});

test('an initial unavailable catalog does not invent a selected metadata recovery', async () => {
  const f=inventoryFixture();vi.mocked(f.server.read).mockReturnValueOnce(failed());
  f.app.bind(f.scope);await tick();await f.app.showMetadata('soap');
  expect(f.server.read).toHaveBeenCalledTimes(1);expect(f.metadata).not.toHaveBeenCalled();
  expect(f.state()?.metadata ?? null).toBeNull();expect(f.server.send).not.toHaveBeenCalled();
});

test('selected-details recovery repeats only deliberate reads while the catalog stays unavailable', async () => {
  const f=inventoryFixture();f.app.bind(f.scope);await tick();await f.app.showMetadata('soap');
  vi.mocked(f.server.read).mockReturnValueOnce(failed());await f.app.refresh();
  vi.mocked(f.server.read).mockReturnValueOnce(failed());await f.app.showMetadata('soap');
  expect(f.server.read).toHaveBeenCalledTimes(3);expect(f.metadata).toHaveBeenCalledTimes(1);
  expect(f.state()).toMatchObject({report:null,busy:false,metadata:{productId:'soap',unavailable:true}});
  await f.app.showMetadata('soap');
  expect(f.server.read).toHaveBeenCalledTimes(4);expect(f.metadata).toHaveBeenCalledTimes(2);
  expect(f.state()?.metadata?.current?.productId).toBe('soap');
  expect(f.server.send).not.toHaveBeenCalled();expect(f.journal.save).not.toHaveBeenCalled();
});

test.each(['forbidden','authentication_required'] as const)(
  'selected-details recovery retires private selection when catalog access becomes %s', async reason => {
    const f=inventoryFixture();f.app.bind(f.scope);await tick();await f.app.showMetadata('soap');
    vi.mocked(f.server.read).mockReturnValueOnce(failed());await f.app.refresh();
    vi.mocked(f.server.read).mockReturnValueOnce(failed(new EntryReadError(reason)));
    await f.app.showMetadata('soap');
    expect(f.state()).toMatchObject({report:null,metadata:null,retainedReport:null,accessDenied:true});
    expect(f.metadata).toHaveBeenCalledTimes(1);expect(f.server.send).not.toHaveBeenCalled();
  },
);

test('an old selected-details recovery cannot read or publish into a newly verified scope', async () => {
  const f=inventoryFixture();f.app.bind(f.scope);await tick();await f.app.showMetadata('soap');
  const report=f.state()!.report!;
  vi.mocked(f.server.read).mockReturnValueOnce(failed());await f.app.refresh();
  let release!: (value:typeof report)=>void;
  const pending={result:new Promise<typeof report>(resolve=>{release=resolve;}),cancel:vi.fn()};
  vi.mocked(f.server.read).mockReturnValueOnce(pending);
  const recovery=f.app.showMetadata('soap');expect(f.state()?.busy).toBe(true);
  f.app.bind({...f.scope,key:'new-verified-owner'});await tick();release(report);await recovery;
  expect(pending.cancel).toHaveBeenCalledOnce();expect(f.state()?.scope.key).toBe('new-verified-owner');
  expect(f.state()?.metadata ?? null).toBeNull();expect(f.metadata).toHaveBeenCalledTimes(1);
  expect(f.server.send).not.toHaveBeenCalled();expect(f.journal.save).not.toHaveBeenCalled();
});

test.each(['native', 'standalone'] as const)('bounded %s metadata reads and receipts reject foreign, malformed and mismatched data', async mode => {
  const endpoint = {...corpus[mode].endpoint, deployment:mode};
  const wire = {product_id:'soap', product_name:'Soap', may_manage:true, brand:'Brand',
    description:'One\r\nTwo', revision:'1'};
  const command = {action:'inventory.update-product-metadata', product_id:'soap', expected_revision:metadataRevision('0'),
    changes:{brand:'Brand', description:'One\r\nTwo'}} as const;
  const request = {key:'original', scope:'owner', command};
  const envelope = {state:'committed', archived_by:null, operation_id:'operation', created_at:100,
    result:{product_id:'soap', brand:'Brand', description:'One\r\nTwo', revision:'1'}, message:'Saved', action_required:'Review'};
  const failure = (code: string) => ({state:'blocked', code, message:'Blocked', action_required:'Review', correlation_id:'cor_test'});
  const responses: [number, unknown][] = [[200,wire], [200,{...wire, brand:'', description:'', revision:'0'}],
    ...[{...wire, product_id:'foreign'}, {...wire, extra:'private'}, {...wire, brand:'\n'},
      {...wire, description:'\ud800'}, {...wire, revision:'0'}, {...wire, revision:0}].map(value => [200,value] as [number,unknown]),
    [200,{csrf_token:'c'.repeat(64)}], [200,envelope],
    [200,{...envelope, result:{...envelope.result, brand:'Foreign'}}],
    [200,{...envelope, result:{...envelope.result, revision:'2'}}],
    [200,{...envelope, result:{...envelope.result, product_id:'foreign'}}],
    [404,failure('operation_missing')], [401,failure('session_expired')], [403,failure('permission_denied')]];
  const fetch = vi.fn(async (path:string) => {
    const [status,value] = responses.shift()!;
    const response = new Response(JSON.stringify(value), {status, headers:{'Content-Type':'application/json', 'Cache-Control':'no-store'}});
    Object.defineProperty(response, 'url', {value:endpoint.origin + path}); return response;
  });
  const server = new HttpInventoryServer(endpoint, fetch), scope = formView().scope;
  expect((await server.metadata(scope,'soap').result).description).toBe('One\r\nTwo');
  expect((await server.metadata(scope,'soap').result).revision).toBe('0');
  for (let i = 0; i < 6; i++) await expect(server.metadata(scope,'soap').result).rejects.toThrow();
  expect((await server.send(scope,request).result).kind).toBe('committed');
  for (let i = 0; i < 3; i++) await expect(server.original(scope,request).result).rejects.toThrow();
  expect(await server.original(scope,request).result).toBeNull();
  await expect(server.original(scope,request).result).rejects.toMatchObject({code:'authentication_required'});
  await expect(server.original(scope,request).result).rejects.toMatchObject({code:'forbidden'});
  expect(fetch.mock.calls.filter(([path]) => path.includes('/metadata'))).toHaveLength(8);
  expect(responses).toHaveLength(0);
});

test('the existing journal retains maximum metadata fields, exact presence and frozen legacy bytes', () => {
  const values = new Map<string,string>(), storage = {getItem:(key:string) => values.get(key) ?? null,
    setItem:(key:string,value:string) => {values.set(key,value);}, removeItem:(key:string) => {values.delete(key);}};
  for (const changes of [{brand:'🧼'.repeat(160), description:'🧼'.repeat(1000)},
    {brand:'"'.repeat(160), description:'\r\n'.repeat(500)}, {brand:''}]) {
    const request = {key:'frozen', scope:'owner', command:{action:'inventory.update-product-metadata',
      product_id:'soap', expected_revision:metadataRevision('0'), changes}} as const;
    const first = new InventorySessionJournal(storage); first.save(request);
    expect(values.get(INVENTORY_JOURNAL_KEY)).toBe(JSON.stringify(request));
    expect(new InventorySessionJournal(storage).open('owner')).toEqual(request);
    first.clear(request);
  }
});

const mounted: HTMLElement[] = [];
afterEach(() => {for (const node of mounted.splice(0)) node.remove(); vi.restoreAllMocks();});

async function metadataElement(view: InventoryState, language: 'en' | 'es' = 'en') {
  const node = document.createElement('domus-product-metadata');
  node.view=view; node.language=language; document.body.append(node); mounted.push(node);
  await node.updateComplete;
  const fields = [...node.shadowRoot!.querySelectorAll('vyp-ha-field'), ...node.shadowRoot!.querySelectorAll('vyp-ha-textarea')];
  await Promise.all(fields.map(field => field.updateComplete));
  const events = vi.fn(); node.addEventListener('domus-inventory-intent', events);
  return {node, root:node.shadowRoot!, events};
}

test.each(['en','es'] as const)('published shared fields preserve literal CRLF, supplementary input and changed-only %s saves', async language => {
  const f = await metadataElement(formView(), language);
  const brand = f.root.querySelector('vyp-ha-field')!, description = f.root.querySelector('vyp-ha-textarea')!;
  const save = () => f.root.querySelector<HTMLElementTagNameMap['vyp-ha-button']>('vyp-ha-button[type="submit"]')!;
  expect(save().disabled).toBe(true);
  expect(description.value).toBe('One\r\nTwo');
  expect(description.shadowRoot!.querySelector('textarea')!.value).toBe('One\nTwo');
  const full = '🧼'.repeat(160);
  brand.value=full; brand.dispatchEvent(new CustomEvent('ha-value-request', {detail:{value:full, reason:'input'}}));
  await f.node.updateComplete; expect(save().disabled).toBe(false);
  f.root.querySelector('form')!.dispatchEvent(new Event('submit', {cancelable:true}));
  expect(f.events.mock.lastCall?.[0].detail.command.changes).toEqual({brand:full});
  const over = full+'X'; brand.value=over;
  brand.dispatchEvent(new CustomEvent('ha-value-request', {detail:{value:over, reason:'input'}}));
  await f.node.updateComplete;
  f.events.mockClear(); f.root.querySelector('form')!.dispatchEvent(new Event('submit', {cancelable:true}));
  await f.node.updateComplete; await brand.updateComplete;
  expect(f.events).not.toHaveBeenCalled(); expect(brand.value).toBe(over); expect(brand.state.error).toContain('160');
  expect(brand.state.label).toBe(language === 'en' ? 'Brand (optional)' : 'Marca (opcional)');
  brand.dispatchEvent(new CustomEvent('ha-value-request', {detail:{value:'forged', reason:'bad'}}));
  await f.node.updateComplete; expect(brand.value).toBe(over);
});

test('current read failure retains editable local drafts, while verified access loss retires the private form', async () => {
  const f = await metadataElement(formView());
  const brand = f.root.querySelector('vyp-ha-field')!;
  brand.value='Draft'; brand.dispatchEvent(new CustomEvent('ha-value-request', {detail:{value:'Draft', reason:'input'}}));
  await f.node.updateComplete;
  f.node.view=formView(current(), {metadata:{productId:'soap', current:null, loading:false, unavailable:true}});
  await f.node.updateComplete;
  expect(brand.value).toBe('Draft'); expect(f.root.textContent).toContain('Retained draft');
  expect(f.root.querySelector<HTMLElementTagNameMap['vyp-ha-button']>('vyp-ha-button[type="submit"]')!.disabled).toBe(true);
  brand.value='Later'; brand.dispatchEvent(new CustomEvent('ha-value-request', {detail:{value:'Later', reason:'input'}}));
  await f.node.updateComplete; expect(brand.value).toBe('Later');
  f.node.view={...formView(), accessDenied:true, metadata:null}; await f.node.updateComplete;
  expect(f.root.querySelector('form')).toBeNull();
  f.node.view=formView(); await f.node.updateComplete;
  expect(f.root.querySelector('vyp-ha-field')!.value).toBe('');
});

test('a retained form cannot submit the former member draft before the verified-owner render finishes', async () => {
  const f = await metadataElement(formView());
  const brand = f.root.querySelector('vyp-ha-field')!, previous = f.root.querySelector('form')!;
  brand.value='Previous member draft';
  brand.dispatchEvent(new CustomEvent('ha-value-request', {detail:{value:'Previous member draft', reason:'input'}}));
  await f.node.updateComplete;
  const next = formView();
  f.node.view={...next, scope:{...next.scope, key:'different-current-member'}};
  previous.dispatchEvent(new Event('submit', {cancelable:true}));
  expect(f.events).not.toHaveBeenCalled();
  await f.node.updateComplete;
  expect(f.root.querySelector('vyp-ha-field')!.value).toBe('');
  previous.dispatchEvent(new Event('submit', {cancelable:true}));
  expect(f.events).not.toHaveBeenCalled();
});

test.each(['product','access','read-only'] as const)('old controls respect an immediate %s change before rendering', async change => {
  const f = await metadataElement(formView());
  const brand = f.root.querySelector('vyp-ha-field')!, form = f.root.querySelector('form')!;
  const refresh = f.root.querySelector('vyp-ha-button')!;
  brand.value='Earlier intent'; brand.dispatchEvent(new CustomEvent('ha-value-request', {detail:{value:'Earlier intent', reason:'input'}}));
  await f.node.updateComplete;
  const next = formView(current({productId:'tea', productName:'Tea'}));
  f.node.view = change === 'product' ? next : change === 'access'
    ? {...formView(), accessDenied:true, metadata:null}
    : {...formView(), scope:{...formView().scope, readOnly:true}};
  brand.dispatchEvent(new CustomEvent('ha-value-request', {detail:{value:'Stale field', reason:'input'}}));
  form.dispatchEvent(new Event('submit', {cancelable:true}));
  if (change !== 'read-only') refresh.dispatchEvent(new Event('ha-press-request'));
  expect(f.events).not.toHaveBeenCalled();
  await f.node.updateComplete;
  if (change === 'product') expect(f.root.querySelector('vyp-ha-field')!.value).toBe('');
  if (change === 'access') expect(f.root.querySelector('form')).toBeNull();
  if (change === 'read-only') {
    expect(f.root.querySelector('vyp-ha-field')!.value).toBe('Earlier intent');
    expect(f.root.querySelector('vyp-ha-field')!.state.readOnly).toBe(true);
  }
});

test('the published description control retains an overlong correctable draft and rejects malformed event payloads', async () => {
  const f = await metadataElement(formView());
  const field = f.root.querySelector('vyp-ha-textarea')!, full = '🧼'.repeat(1001);
  field.value=full; field.dispatchEvent(new CustomEvent('ha-value-request', {detail:{value:full, reason:'input'}}));
  await f.node.updateComplete; f.root.querySelector('form')!.dispatchEvent(new Event('submit', {cancelable:true}));
  await f.node.updateComplete; await field.updateComplete;
  expect(field.value).toBe(full); expect(field.state.error).toContain('1,000'); expect(f.events).not.toHaveBeenCalled();
  field.dispatchEvent(new CustomEvent('ha-value-request', {detail:{value:'forged', reason:'bad'}}));
  await f.node.updateComplete; expect(field.value).toBe(full);
});

test('conflict review shows inert current values, retains independent fields and emits only a deliberate read', async () => {
  const f = await metadataElement(formView());
  const brand = f.root.querySelector('vyp-ha-field')!;
  brand.value='Retained'; brand.dispatchEvent(new CustomEvent('ha-value-request', {detail:{value:'Retained', reason:'input'}}));
  await f.node.updateComplete;
  f.node.view=formView(current({brand:'<img src=x onerror=alert(1)>', description:'', revision:revisionValue('2')}));
  await f.node.updateComplete;
  expect(f.root.querySelectorAll('img,script,a')).toHaveLength(0);
  expect(f.root.querySelector('.current-values')!.textContent).toContain('<img src=x onerror=alert(1)>');
  expect(f.root.querySelector('.current-values')!.textContent).toContain('Not set');
  const review = [...f.root.querySelectorAll('vyp-ha-button')].find(button => button.state.label === 'Review current values')!;
  review.dispatchEvent(new Event('ha-press-request'));
  expect(f.events.mock.lastCall?.[0].detail).toEqual({type:'metadata', productId:'soap'});
  f.node.view=formView(current({brand:'Other', description:'Fresh\r\nDescription', revision:revisionValue('2')}));
  await f.node.updateComplete;
  expect(brand.value).toBe('Retained');
  expect(f.root.querySelector('vyp-ha-textarea')!.value).toBe('Fresh\r\nDescription');
  f.root.querySelector('vyp-ha-button')!.dispatchEvent(new Event('ha-press-request'));
  expect(f.events.mock.lastCall?.[0].detail).toEqual({type:'metadata', productId:'soap'});
});

test('loading, known-empty and read-only states remain distinct and expose no write for a reader', async () => {
  const f = await metadataElement(formView(current(), {busy:true,
    metadata:{productId:'soap', current:null, unavailable:false, loading:true}}));
  expect(f.root.textContent).toContain('Loading current product details');
  expect(f.root.querySelector('form')).toBeNull();
  f.node.view=formView(current({brand:'', description:'', revision:'0', mayManage:false}),
    {report:{...formView().report!, mayManage:false}});
  await f.node.updateComplete;
  expect(f.root.querySelector('vyp-ha-field')!.value).toBe('');
  expect(f.root.querySelector('vyp-ha-field')!.state.readOnly).toBe(true);
  expect(f.root.querySelector('vyp-ha-button[type="submit"]')).toBeNull();
  f.root.querySelector('form')!.dispatchEvent(new Event('submit', {cancelable:true}));
  expect(f.events).not.toHaveBeenCalled();
});

test.each(['later-focus','later-input','newer-product','close','owner-change'] as const)('queued metadata focus respects %s', async scenario => {
  const f = await metadataElement(formView(current(), {metadata:null}));
  const queued: FrameRequestCallback[] = [];
  const frames = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {queued.push(callback); return queued.length;});
  const later = document.createElement('input'); document.body.append(later); mounted.push(later);
  const before = document.createElement('button'); document.body.append(before); mounted.push(before); before.focus();
  try {
    f.node.view=formView(); await f.node.updateComplete; await tick(); expect(queued).toHaveLength(1);
    if (scenario === 'later-focus') later.focus();
    if (scenario === 'later-input') later.dispatchEvent(new InputEvent('input', {bubbles:true}));
    if (scenario === 'newer-product') {f.node.view=formView(current({productId:'tea', productName:'Tea'})); await f.node.updateComplete; await tick();}
    if (scenario === 'close') {f.node.view=formView(current(), {metadata:null}); await f.node.updateComplete;}
    if (scenario === 'owner-change') {f.node.view=null; await f.node.updateComplete;}
    frames.mockRestore(); queued[0]!(performance.now()); await tick();
    if (scenario === 'later-focus') expect(document.activeElement).toBe(later);
    else expect(f.root.activeElement?.classList.contains('metadata-heading')).not.toBe(true);
    if (scenario === 'newer-product') {
      queued[1]!(performance.now()); await tick();
      expect(f.root.activeElement?.classList.contains('metadata-heading')).toBe(true);
    }
  } finally {frames.mockRestore();}
});

test('outer navigation keeps actual document focus when a metadata heading becomes ready', async () => {
  const f = await metadataElement(formView(current(), {metadata:null})), outer = window.parent.document;
  expect(outer).not.toBe(document);
  const navigation = outer.createElement('button'); navigation.textContent='Outer navigation'; outer.body.append(navigation);
  const queued: FrameRequestCallback[] = [];
  const frames = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {queued.push(callback); return queued.length;});
  try {
    f.node.view=formView(); await f.node.updateComplete; await tick(); expect(queued).toHaveLength(1);
    navigation.focus(); expect(document.hasFocus()).toBe(false);
    frames.mockRestore(); queued[0]!(performance.now()); await tick();
    expect(outer.activeElement).toBe(navigation);
  } finally {frames.mockRestore(); navigation.remove(); (window.frameElement as HTMLElement).focus();}
});

function productView(): InventoryState {
  const view=formView();
  return {...view, report:{...view.report!, products:[{id:'soap',referenceId:'reference',name:'Soap',unit:'piece',
    recorded:'1',reserved:'0',available:'1',outstandingPurchase:'0',shoppingNeeded:'0',
    replenishment:{sourceId:'soap',minimum:'0',target:'0',revision:'0',needed:'0'}}]}};
}

async function inventoryElement(view: InventoryState) {
  const node=document.createElement('domus-inventory'); node.view=view; document.body.append(node); mounted.push(node);
  await node.updateComplete;
  const events=vi.fn(); node.addEventListener('domus-inventory-intent', events);
  const press=(label:string) => {
    const button=[...node.shadowRoot!.querySelectorAll('vyp-ha-button')].find(button=>button.state.label===label)!;
    expect(button).toBeDefined(); button.dispatchEvent(new Event('ha-press-request'));
  };
  return {node,root:node.shadowRoot!,events,press};
}

test.each(['en','es'] as const)(
  'a denied Inventory view explains the earlier completed save without private receipt data in %s', async language => {
    const f=await inventoryElement({...productView(),report:null,metadata:null,result:null,
      accessDenied:true,completedMetadataSave:true,notice:'unavailable'});
    f.node.language=language;await f.node.updateComplete;
    expect(f.root.textContent).toContain(language==='en'
      ? 'An earlier save completed before access changed. Restore access and refresh Inventory to check current details.'
      : 'Un guardado anterior se completó antes de cambiar el acceso. Recupera el acceso y actualiza Inventario para consultar los datos actuales.');
    expect(f.root.querySelector('details')).toBeNull();expect(f.root.querySelector('article')).toBeNull();
    expect(f.root.querySelector('a[href="#product-soap"]')).toBeNull();
    expect(f.events).not.toHaveBeenCalled();
  },
);

test('Inventory exposes product details, preserves independent registration input and retries only on deliberate action', async () => {
  const f=await inventoryElement(productView());
  const field=f.root.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('.registration-form vyp-ha-field')!;
  field.value='Independent product draft';
  field.dispatchEvent(new CustomEvent('ha-value-request',{detail:{value:field.value,reason:'input'}}));
  await f.node.updateComplete;
  f.press('Product details'); expect(f.events.mock.lastCall?.[0].detail).toEqual({type:'metadata',productId:'soap'});
  const command={action:'inventory.update-product-metadata',product_id:'soap',expected_revision:metadataRevision('1'),changes:{brand:'New'}} as const;
  f.node.view={...productView(),result:saved(command)}; await f.node.updateComplete;
  expect(field.value).toBe('Independent product draft'); expect(f.root.textContent).toContain('Product details saved.');
  f.node.view={...productView(),pending:true,originalMissing:true,notice:'uncertain'}; await f.node.updateComplete;
  f.press('Retry the original save'); expect(f.events.mock.lastCall?.[0].detail).toEqual({type:'retry-original'});
  expect(f.root.textContent).toContain('The original save is not recorded.');
  f.node.view=productView(); await f.node.updateComplete;
  f.node.addEventListener('domus-inventory-intent',event=>{
    if ((event as CustomEvent).detail.type==='close-metadata') f.node.view={...productView(),metadata:null};
  });
  f.press('Close product details'); expect(f.events.mock.lastCall?.[0].detail).toEqual({type:'close-metadata'});
  expect(f.root.activeElement?.id).toBe('product-soap');
});

test.each(['unavailable', 'revoked', 'read-only', 'busy'] as const)(
  'an original retry waits for current write eligibility after %s and preserves refresh recovery', async scenario => {
    const initial={...productView(),pending:true,originalMissing:true,notice:'uncertain' as const};
    const f=await inventoryElement(initial);
    const retry=() => [...f.root.querySelectorAll('vyp-ha-button')]
      .find(button=>button.state.label==='Retry the original save')!;
    expect(retry().disabled).toBe(false);
    f.node.view=scenario==='unavailable' ? {...initial,report:null,retainedReport:initial.report}
      : scenario==='revoked' ? {...initial,report:{...initial.report!,mayManage:false}}
      : scenario==='read-only' ? {...initial,scope:{...initial.scope,readOnly:true}}
      : {...initial,busy:true};
    await f.node.updateComplete;
    expect(retry().disabled).toBe(true);
    const refresh=[...f.root.querySelectorAll('vyp-ha-button')].find(button=>button.state.label==='Refresh inventory')!;
    expect(refresh.disabled).toBe(scenario==='busy');
    expect(f.node.view.originalMissing).toBe(true);
    expect(f.events).not.toHaveBeenCalled();
    f.node.view=initial; await f.node.updateComplete;
    expect(retry().disabled).toBe(false);
    f.press('Retry the original save');
    expect(f.events.mock.lastCall?.[0].detail).toEqual({type:'retry-original'});
  },
);

test('a retained close button cannot dismiss a newer product editor before rendering', async () => {
  const f=await inventoryElement(productView());
  const close=f.root.querySelector<HTMLElementTagNameMap['vyp-ha-button']>('domus-product-metadata > vyp-ha-button')!;
  const next=productView(); f.node.view={...next,metadata:{productId:'tea',current:current({productId:'tea'}),unavailable:false,loading:false}};
  close.dispatchEvent(new Event('ha-press-request'));
  expect(f.events).not.toHaveBeenCalled();
  await f.node.updateComplete; expect(f.node.view.metadata?.productId).toBe('tea');
});

test('closing a read is available while loading, but a write-owned close is blocked and missing rows use a safe focus fallback', async () => {
  const f=await inventoryElement({...productView(),busy:true});
  f.press('Close product details'); expect(f.events).not.toHaveBeenCalled();
  f.node.view={...productView(),busy:true,metadata:{productId:'soap',current:null,unavailable:false,loading:true}};
  await f.node.updateComplete;
  const close=f.root.querySelector<HTMLElementTagNameMap['vyp-ha-button']>('domus-product-metadata > vyp-ha-button')!;
  expect(close.disabled).toBe(false);
  f.node.view=formView(); await f.node.updateComplete;
  f.press('Close product details');
  expect(f.events.mock.lastCall?.[0].detail).toEqual({type:'close-metadata'});
  expect(f.root.activeElement?.tagName).toBe('VYP-HA-BUTTON');
  f.node.view={...formView(),metadata:null};
  f.press('Close product details'); expect(f.events).toHaveBeenCalledOnce();
});

test('current empty values stay explicit and a retained review control cannot adopt a read-only draft', async () => {
  const f=await metadataElement(formView());
  const description=f.root.querySelector('vyp-ha-textarea')!;
  description.value='My notes';
  description.dispatchEvent(new CustomEvent('ha-value-request',{detail:{value:'My notes',reason:'input'}}));
  await f.node.updateComplete;
  const conflict=formView(current({brand:'',description:'Current notes',revision:revisionValue('2')}));
  f.node.view=conflict; await f.node.updateComplete;
  expect(f.root.querySelector('.current-values dd')!.textContent).toBe('Not set');
  const review=[...f.root.querySelectorAll('vyp-ha-button')].find(button=>button.state.label==='Review current values')!;
  f.node.view={...conflict,scope:{...conflict.scope,readOnly:true}};
  review.dispatchEvent(new Event('ha-press-request')); expect(f.events).not.toHaveBeenCalled();
  await f.node.updateComplete; expect(description.value).toBe('My notes');
  expect(f.root.querySelector('vyp-ha-button[type="submit"]')).toBeNull();
});

test('the selected product stays named before its first details read completes', async () => {
  const view=productView();
  const f=await metadataElement({...view,busy:true,metadata:{productId:'soap',current:null,loading:true,unavailable:false}});
  expect(f.root.querySelector('h4')?.textContent).toBe('Soap');
});
