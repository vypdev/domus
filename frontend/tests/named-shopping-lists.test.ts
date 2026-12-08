import {afterEach, expect, test, vi} from 'vitest';
import {InventorySessionJournal, INVENTORY_JOURNAL_KEY} from '../src/adapters/inventory-journal';
import {HttpInventoryServer} from '../src/adapters/inventory-http';
import type {EntryEndpoint} from '../src/adapters/http-values';
import {InventoryController} from '../src/application/inventory-controller';
import type {InventoryRequest, InventoryScope, InventoryServer, InventoryState} from '../src/application/inventory-controller';
import {EntryReadError} from '../src/application/ports';
import type {EntryRead} from '../src/application/ports';
import {revisionValue} from '../src/domain/administration';
import {inventoryCommand} from '../src/domain/inventory';
import {shoppingListLabel} from '../src/domain/shopping-lists';
import type {NamedShoppingList, ShoppingListCatalog} from '../src/domain/shopping-lists';
import {decodeInventoryIntent} from '../src/composition/entry-page';
import {InventorySessionJournal as PreviousJournal, InventoryController as PreviousController,
  INVENTORY_JOURNAL_KEY as PREVIOUS_KEY} from './fixtures/edge112-inventory-journal.mjs';
import corpus from './fixtures/entry-wire.json';
import '../src/presentation/domus-shopping-workspace';

afterEach(() => document.body.replaceChildren());

const scope: InventoryScope = {key:'named-lists-owner', readOnly:false, context:{
  installationId:'047cc6fb-dfb0-4fa4-b3c3-e0fe54d116b6', channel:'edge', subject:'a'.repeat(32),
}};
const defaultList: NamedShoppingList = {id:'default', label:'General', revision:revisionValue('1'), createdAt:'0', isDefault:true};
const camping: NamedShoppingList = {id:'camp', label:' Camping 🧼 ', revision:revisionValue('1'), createdAt:'100', isDefault:false};
const party: NamedShoppingList = {...camping,id:'party',label:'Party'};
const listCatalog: ShoppingListCatalog = {defaultList, lists:[defaultList,camping], mayManage:true, cursor:'more'};
const legacy = {action:'shopping.add-extra', product_id:null, name:'Fruit', quantity:'2', base_unit:'gram', note:'Keep\r\n😀'} as const;
const named = {...legacy, list_id:camping.id};
const rename = {action:'shopping.rename-list', list_id:camping.id, expected_revision:camping.revision,
  expected_label:camping.label, label:'Camp'} as const;
const report = {mayManage:true, mayShop:true, mayRequest:true, products:[], locations:[], cursor:null};
const items = {items:[],cursor:null};
const state: InventoryState = {scope, report, listCatalog, requestList:defaultList, history:null, shoppingList:items,
  result:null, notice:null, pending:false, busy:false};
const read = <T>(value:T):EntryRead<T> => ({result:Promise.resolve(value),cancel:vi.fn()});
const fail = <T>(code:'unavailable' | 'forbidden' = 'unavailable'):EntryRead<T> =>
  ({result:Promise.reject(new EntryReadError(code)),cancel:vi.fn()});

function slot() {
  const values = new Map<string,string>();
  const storage = {getItem:(key:string) => values.get(key) ?? null,
    setItem:vi.fn((key:string,value:string) => {values.set(key,value);}),
    removeItem:vi.fn((key:string) => {values.delete(key);})};
  return {values, storage, journal:new InventorySessionJournal(storage)};
}

function controller() {
  const backing = slot();
  const server = {
    metadata:vi.fn(), barcode:vi.fn(), read:vi.fn(() => read(report)), history:vi.fn(),
    purchases:vi.fn(), purchaseReceipts:vi.fn(), purchaseSessions:vi.fn(), purchaseSession:vi.fn(),
    shoppingListCatalog:vi.fn((_scope:InventoryScope,cursor:string|null) => read(cursor === null
      ? listCatalog : {...listCatalog, lists:[party], cursor:null})),
    namedShoppingList:vi.fn((_scope:InventoryScope,listId:string) => read([defaultList,camping,party].find(row => row.id === listId)!)),
    shoppingList:vi.fn<InventoryServer['shoppingList']>(() => read(items)), shoppingSources:vi.fn(),
    send:vi.fn<InventoryServer['send']>(() => fail()),
    original:vi.fn<InventoryServer['original']>(() => read(null)),
  } satisfies InventoryServer;
  const publish = vi.fn<(view:InventoryState|null) => void>();
  const key = vi.fn(() => 'original-key');
  const app = new InventoryController(server,backing.journal,{requestKey:key},publish);
  const current = () => publish.mock.lastCall?.[0];
  return {app,server,key,current,...backing};
}

test('literal list names and target-bearing journal intents preserve the original bytes', () => {
  for (const label of ['\ufeff', '  Él 🧼 ', '🧼'.repeat(160), '  <b>name</b>  '])
    expect(shoppingListLabel(label)).toBe(label);
  for (const label of ['', null, 2, '\u00a0\u3000', '🧼'.repeat(161), '\ud800', 'a\u007fb', 'a\u2028b'])
    expect(() => shoppingListLabel(label)).toThrow('invalid_shopping_list_label');
  expect(inventoryCommand(rename)).toEqual(rename);
  expect(inventoryCommand({action:'shopping.create-list',label:camping.label}))
    .toEqual({action:'shopping.create-list',label:camping.label});
  for (const list_id of [undefined, '', null, 'with space'])
    expect(() => inventoryCommand({...named,list_id})).toThrow();
  expect(() => inventoryCommand({...named, action:'shopping.purchase'})).toThrow();
  for (const type of ['next-list-page','previous-list-page'])
    expect(decodeInventoryIntent({type})).toEqual({type});
  for (const listId of [null,camping.id])
    expect(decodeInventoryIntent({type:'select-shopping-view',listId})).toEqual({type:'select-shopping-view',listId});
  expect(decodeInventoryIntent({type:'select-request-list',listId:camping.id}))
    .toEqual({type:'select-request-list',listId:camping.id});
  expect(decodeInventoryIntent({type:'select-request-list',listId:null})).toBeNull();
  const {storage,journal,values} = slot();
  const previous = new PreviousJournal(storage);
  expect(PREVIOUS_KEY).toBe(INVENTORY_JOURNAL_KEY);
  const request = {key:'legacy',scope:scope.key,command:legacy};
  previous.save(request);
  expect(journal.open(scope.key)).toEqual(request);
  expect(values.get(INVENTORY_JOURNAL_KEY)).toBe(JSON.stringify(request));
});

test.each([named,rename,{action:'shopping.create-list',label:'Camping'}] as const)(
  'an unsupported Edge.112 packet blocks overwrites and the current client recovers the exact original (%j)', async command => {
    const f = controller();
    const request = {key:'new-format',scope:scope.key,command};
    f.journal.save(request);
    const raw = f.values.get(INVENTORY_JOURNAL_KEY);
    const oldJournal = new PreviousJournal(f.storage), oldView = vi.fn();
    const old = new PreviousController(f.server,oldJournal,{requestKey:f.key},oldView);
    expect(() => oldJournal.open(scope.key)).toThrow();
    old.bind(scope);
    await vi.waitFor(() => expect(oldView.mock.lastCall?.[0]).toMatchObject({pending:true,busy:false,notice:'unavailable'}));
    await old.submit(legacy); await old.recover();
    expect(f.key).not.toHaveBeenCalled(); expect(f.server.send).not.toHaveBeenCalled();
    expect(f.values.get(INVENTORY_JOURNAL_KEY)).toBe(raw);
    old.bind(null);
    f.app.bind(scope);
    await vi.waitFor(() => expect(f.current()?.busy).toBe(false));
    const original = {kind:'historical',operationId:'retained',productId:null,movement:null,shoppingAction:command.action} as const;
    f.server.original.mockReturnValueOnce(read(original));
    await f.app.recover();
    expect(f.server.original).toHaveBeenCalledExactlyOnceWith(scope,request);
    expect(f.server.send).not.toHaveBeenCalled();
    expect(f.current()?.result).toEqual(original);
    expect(f.journal.open(scope.key)).toBeNull();
  },
);

test('catalog pages and selected views never retarget an original or the request form', async () => {
  const f = controller();
  await f.app.showListCatalog(); await f.app.selectShoppingView(null); await f.app.selectShoppingRequestList(party.id);
  f.app.bind(scope);
  await vi.waitFor(() => expect(f.current()?.busy).toBe(false));
  await f.app.openShoppingDestination(null);
  expect(f.current()).toMatchObject({listCatalog,requestList:defaultList,shoppingList:items});
  await f.app.showListCatalog('previous');
  await f.app.showListCatalog('next');
  await f.app.showListCatalog('next');
  expect(f.current()).toMatchObject({listCatalog:{lists:[party]},earlierListPage:true});
  await f.app.selectShoppingView(party.id);
  expect(f.server.shoppingList).toHaveBeenLastCalledWith(scope,null,party.id);
  expect(f.current()?.requestList).toEqual(defaultList);
  await f.app.showListCatalog('previous');
  expect(f.current()?.selectedList).toEqual(party);
  await f.app.submit(named);
  expect(f.server.send).not.toHaveBeenCalled();
  await f.app.selectShoppingRequestList(camping.id);
  await f.app.submit(named);
  const saved = f.journal.open(scope.key);
  expect(saved).toEqual({key:'original-key',scope:scope.key,command:named});
  await f.app.selectShoppingRequestList(party.id);
  await f.app.selectShoppingView(null);
  await f.app.recover();
  expect(f.server.original).toHaveBeenCalledExactlyOnceWith(scope,saved);
  expect(f.server.send).toHaveBeenCalledTimes(1);
  expect(f.current()).toMatchObject({requestList:party,pendingListId:camping.id,originalMissing:true,notice:'uncertain'});
  f.server.namedShoppingList.mockReturnValueOnce(fail());
  await f.app.retryOriginal();
  expect(f.server.send).toHaveBeenCalledTimes(1);
  await f.app.retryOriginal();
  expect(f.server.send).toHaveBeenCalledTimes(2);
  expect(f.server.send).toHaveBeenLastCalledWith(scope,saved);
  expect(f.key).toHaveBeenCalledTimes(1);
});

test('refresh reads the exact current selected and request identities before further scoped reads', async () => {
  const f = controller();
  f.app.bind(scope);
  await vi.waitFor(() => expect(f.current()?.busy).toBe(false));
  await f.app.openShoppingDestination(null);
  await f.app.selectShoppingView(camping.id);
  await f.app.selectShoppingRequestList(party.id);
  f.server.namedShoppingList.mockReturnValueOnce(read({...camping,label:'Restored name'}));
  await f.app.refresh();
  expect(f.current()).toMatchObject({selectedList:{label:'Restored name'},requestList:party});
  f.server.namedShoppingList.mockReturnValueOnce(fail());
  f.server.shoppingList.mockClear();
  await f.app.refresh();
  expect(f.current()).toMatchObject({selectedListId:camping.id,selectedList:null,shoppingList:null});
  expect(f.server.shoppingList).not.toHaveBeenCalled();
  await f.app.showShoppingItem('product:missing');
  expect(f.current()).toMatchObject({selectedListId:null,shoppingFocus:{key:'product:missing',found:false}});
  expect(f.server.shoppingList).toHaveBeenLastCalledWith(scope,null);
  f.server.namedShoppingList.mockClear();
  f.server.shoppingListCatalog.mockReturnValueOnce(fail('forbidden'));
  await f.app.refresh();
  expect(f.current()?.report).toBeNull();
  expect(f.server.namedShoppingList).not.toHaveBeenCalled();
});

test('a sequence result opens the product sources in its exact named list', async () => {
  const f = controller();
  const item = {productId:'flour',extraId:null,name:'Flour',unit:'gram' as const,pantry:'0',tasks:'0',
    manual:'500.5',total:'500.5',attribution:null};
  f.app.bind(scope);
  await vi.waitFor(() => expect(f.current()?.busy).toBe(false));
  f.server.shoppingList.mockReturnValueOnce(read({items:[],cursor:'next'}))
    .mockReturnValueOnce(read({items:[item],cursor:null}));
  f.server.shoppingSources.mockReturnValueOnce(read({item,items:[],cursor:null}));
  await f.app.openShoppingDestination('product:flour', party.id);
  expect(f.server.namedShoppingList).toHaveBeenLastCalledWith(scope,party.id);
  expect(f.server.shoppingList).toHaveBeenLastCalledWith(scope,'next',party.id);
  expect(f.server.shoppingSources).toHaveBeenLastCalledWith(scope,'flour',null,party.id);
  expect(f.current()).toMatchObject({selectedList:party,requestList:defaultList,
    shoppingFocus:{key:'product:flour',found:true},shoppingSources:{item}});
  f.server.namedShoppingList.mockReturnValueOnce(fail());
  f.server.shoppingList.mockClear();
  await f.app.openShoppingDestination('product:flour', camping.id);
  expect(f.current()).toMatchObject({selectedListId:camping.id,selectedList:null,shoppingList:null});
  expect(f.server.shoppingList).not.toHaveBeenCalled();
});

test('an original outside the catalog rechecks its identity and authorization without sending', async () => {
  const f = controller();
  const request = {key:'earlier',scope:scope.key,command:{...named,list_id:party.id}};
  f.journal.save(request);
  const raw = f.values.get(INVENTORY_JOURNAL_KEY);
  f.app.bind(scope);
  await vi.waitFor(() => expect(f.current()?.busy).toBe(false));
  await f.app.openShoppingDestination(null);
  expect(f.current()).toMatchObject({pendingListId:party.id,pendingNamedList:party});
  expect(f.server.namedShoppingList).toHaveBeenCalledExactlyOnceWith(scope,party.id);
  f.server.original.mockReturnValueOnce(fail('forbidden'));
  await f.app.recover();
  expect(f.current()).toMatchObject({accessDenied:true,listCatalog:null,pendingNamedList:null});
  expect(f.current()?.pendingListId).toBeUndefined();
  expect(f.values.get(INVENTORY_JOURNAL_KEY)).toBe(raw);
  expect(f.server.send).not.toHaveBeenCalled();
});

test('an uncertain clear keeps its original named list through navigation and journal recovery', async () => {
  const f = controller();
  f.app.bind(scope);
  await vi.waitFor(() => expect(f.current()?.busy).toBe(false));
  await f.app.openShoppingDestination(null);
  await f.app.selectShoppingView(party.id);
  const clear = {action:'shopping.clear-extra',extra_id:'party-request'} as const;
  await f.app.submit(clear);
  const original = {key:'original-key',scope:scope.key,command:clear,clearListId:party.id};
  expect(f.journal.open(scope.key)).toEqual(original);
  expect(() => slot().journal.save({...original,command:named})).toThrow();
  expect(() => slot().journal.save({...original,clearListId:'invalid list'})).toThrow();
  expect(f.current()).toMatchObject({pending:true,pendingListId:party.id,pendingNamedList:party});
  await f.app.selectShoppingView(camping.id);
  expect(f.current()).toMatchObject({selectedList:camping,pendingListId:party.id,pendingNamedList:party});

  const bytes = f.values.get(INVENTORY_JOURNAL_KEY);
  expect(() => new PreviousJournal(f.storage).open(scope.key)).toThrow();
  expect(f.values.get(INVENTORY_JOURNAL_KEY)).toBe(bytes);
  f.app.bind(null); f.app.bind(scope);
  await vi.waitFor(() => expect(f.current()?.busy).toBe(false));
  await f.app.openShoppingDestination(null);
  expect(f.current()).toMatchObject({pending:true,pendingListId:party.id,pendingNamedList:party});
  f.server.original.mockReturnValueOnce(read({kind:'committed',operationId:'cleared',productId:null,
    movement:null,shoppingAction:'shopping.clear-extra'}));
  await f.app.recover();
  expect(f.server.original).toHaveBeenLastCalledWith(scope,original);
  expect(f.server.send).toHaveBeenCalledTimes(1);
  expect(f.journal.open(scope.key)).toBeNull();
  expect(f.current()?.pendingListId).toBeUndefined();
  expect(f.current()?.pendingNamedList).toBeNull();
});

test('an admitted list read cannot publish catalog facts or item cursors after rebinding', async () => {
  const f = controller();
  f.app.bind(scope);
  await vi.waitFor(() => expect(f.current()?.busy).toBe(false));
  const catalogRead = Promise.withResolvers<ShoppingListCatalog>();
  const cancel = vi.fn();
  f.server.shoppingListCatalog.mockReturnValueOnce({result:catalogRead.promise,cancel});
  const destination = f.app.openShoppingDestination(null);
  await f.app.selectShoppingView(party.id);
  await f.app.selectShoppingRequestList(party.id);
  f.app.bind(null);
  catalogRead.resolve(listCatalog);
  await destination;
  expect(cancel).toHaveBeenCalledOnce();
  expect(f.current()).toBeNull();
  expect(f.server.shoppingList).not.toHaveBeenCalled();

  f.app.bind(scope);
  await vi.waitFor(() => expect(f.current()?.busy).toBe(false));
  const targetRead = Promise.withResolvers<NamedShoppingList>();
  f.server.namedShoppingList.mockReturnValueOnce({result:targetRead.promise,cancel});
  const selection = f.app.selectShoppingView(camping.id);
  f.app.bind({...scope,key:'new-owner'});
  targetRead.resolve(camping);
  await selection;
  expect(f.current()?.scope.key).toBe('new-owner');
  expect(f.current()?.selectedList).toBeUndefined();
  expect(f.server.shoppingList).not.toHaveBeenCalled();
});

test('list management needs a current catalog and does not automatically retry a lost command', async () => {
  const f = controller();
  f.app.bind(scope);
  await vi.waitFor(() => expect(f.current()?.busy).toBe(false));
  await f.app.submit(rename);
  expect(f.server.send).not.toHaveBeenCalled();
  await f.app.openShoppingDestination(null);
  await f.app.submit(rename);
  await f.app.recover();
  expect(f.current()).toMatchObject({originalMissing:true,pending:true});
  expect(f.server.send).toHaveBeenCalledTimes(1);
});

function http(entries: readonly [status:number,body:unknown][], deployment:'native'|'standalone') {
  const endpoint = {...corpus[deployment].endpoint,deployment} as EntryEndpoint;
  const replies = [...entries];
  const fetch = vi.fn(async(path:string,_init:RequestInit) => {
    const [status,value] = replies.shift()!;
    const reply = new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
    Object.defineProperty(reply,'url',{value:endpoint.origin+path}); return reply;
  });
  return {server:new HttpInventoryServer(endpoint,fetch),fetch};
}

const wire = (list: NamedShoppingList) => ({list_id:list.id,label:list.label,revision:list.revision,
  created_at:list.createdAt,is_default:list.isDefault});
const envelope = (result:unknown, state = 'committed') => ({state,archived_by:state === 'historical'?'archive':null,
  operation_id:'saved',created_at:100,result,message:'Saved',action_required:''});

test.each(['native','standalone'] as const)('strict list reads and historical originals retain identity (%s)', async mode => {
  const page = {default:wire(defaultList),lists:[wire(defaultList),wire(camping)],can_manage:true,next_cursor:'more'};
  const f = http([[200,page],[200,wire(camping)],[200,{items:[],next_cursor:null}],
    [200,envelope({extra_id:'extra',list_id:camping.id},'historical')]],mode);
  expect(await f.server.shoppingListCatalog(scope,null).result).toEqual(listCatalog);
  expect(await f.server.namedShoppingList(scope,camping.id).result).toEqual(camping);
  expect(await f.server.shoppingList(scope,'cursor',camping.id).result).toEqual(items);
  expect(f.fetch.mock.calls[2][0]).toContain('cursor=cursor&list_id=camp');
  expect((await f.server.original(scope,{key:'original',scope:scope.key,command:named}).result))
    .toMatchObject({kind:'historical',requestedListId:camping.id});
  const wrong = http([[200,envelope({extra_id:'extra',list_id:party.id})]],mode);
  await expect(wrong.server.original(scope,{key:'original',scope:scope.key,command:named}).result).rejects.toThrow();
  const created = {key:'create',scope:scope.key,command:{action:'shopping.create-list',label:camping.label}} as const;
  expect(await http([[200,envelope(wire(camping))]],mode).server.original(scope,created).result)
    .toMatchObject({kind:'committed',listSaved:camping});
  const renamed = {...camping,label:rename.label,revision:revisionValue('2')};
  expect(await http([[200,envelope(wire(renamed))]],mode)
    .server.original(scope,{key:'rename',scope:scope.key,command:rename}).result)
    .toMatchObject({kind:'committed',listSaved:renamed});
  for (const malformed of [
    {...page,default:wire(camping)}, {...page,lists:{}}, {...page,lists:Array(26).fill(wire(camping))},
    {...page,lists:[wire(camping),wire(camping)]},
    {...page,lists:[{...wire(defaultList),label:'Wrong label'}]},
  ]) await expect(http([[200,malformed]],mode).server.shoppingListCatalog(scope,null).result).rejects.toThrow();
  await expect(http([[200,wire(party)]],mode).server.namedShoppingList(scope,camping.id).result).rejects.toThrow();
});

test('list rename retains literal input until the current revision is explicitly reviewed', async () => {
  const node = document.createElement('domus-named-shopping-lists');
  const events = vi.fn();
  node.language = 'es'; node.view = {...state,selectedList:camping,selectedListId:camping.id};
  node.addEventListener('domus-inventory-intent',events);
  document.body.append(node); await node.updateComplete;
  const button = (label:string) => [...node.shadowRoot!.querySelectorAll('vyp-ha-button')]
    .find(element => element.state.label === label)!;
  const click = async(label:string) => {
    const control = button(label); await control.updateComplete;
    control.shadowRoot!.querySelector('button')!.click(); await node.updateComplete;
  };
  await click('Renombrar lista');
  const field = node.shadowRoot!.querySelector('vyp-ha-field')!;
  expect(field.value).toBe(camping.label);
  expect(button('Guardar lista').disabled).toBe(true);
  field.dispatchEvent(new CustomEvent('ha-value-request',{detail:{value:'   ',reason:'input'}}));
  await node.updateComplete;
  expect(field.state.error).toContain('160');
  const draft = '  🧼 Plan literal  ';
  field.dispatchEvent(new CustomEvent('ha-value-request',{detail:{value:draft,reason:'input'}}));
  await node.updateComplete;
  const changed = {...camping,label:'Restored name',revision:revisionValue('2')};
  node.view = {...node.view,selectedList:changed}; await node.updateComplete;
  expect(field.value).toBe(draft);
  expect(button('Guardar lista').disabled).toBe(true);
  expect(node.shadowRoot!.textContent).toContain(changed.label);
  await click('Usar la versión actual');
  expect(button('Guardar lista').disabled).toBe(false);
  node.shadowRoot!.querySelector('form')!.dispatchEvent(new SubmitEvent('submit',{cancelable:true}));
  expect(events.mock.lastCall?.[0].detail.command).toEqual({...rename,expected_label:changed.label,
    expected_revision:changed.revision,label:draft});
});

async function listEditor(view = state) {
  const node = document.createElement('domus-named-shopping-lists');
  node.language = 'en'; node.view = view; document.body.append(node);
  const events = vi.fn(); node.addEventListener('domus-inventory-intent',events);
  const button = (label:string) => [...node.shadowRoot!.querySelectorAll('vyp-ha-button')]
    .find(element => element.state.label === label);
  const click = async(label:string) => {
    const control = button(label)!; await control.updateComplete;
    control.shadowRoot!.querySelector('button')!.focus();
    control.shadowRoot!.querySelector('button')!.click();
    await node.updateComplete;
  };
  const field = () => node.shadowRoot!.querySelector('vyp-ha-field')!;
  const edit = async(value:string) => {
    field().dispatchEvent(new CustomEvent('ha-value-request',{detail:{value,reason:'input'}}));
    await node.updateComplete;
  };
  const submit = () => node.shadowRoot!.querySelector('form')!
    .dispatchEvent(new SubmitEvent('submit',{cancelable:true}));
  const show = async(next:InventoryState) => {node.view = next; await node.updateComplete;};
  await node.updateComplete;
  return {node,events,button,click,field,edit,submit,show};
}

test('create preserves a duplicate draft, focuses correction and exposes the approved identity', async () => {
  const {node,events,button,click,field,edit,submit,show} = await listEditor();
  await click('New list');
  await vi.waitFor(() => expect(node.shadowRoot!.activeElement).toBe(field()));
  submit(); expect(events).not.toHaveBeenCalled();
  await edit('');
  await edit('Camping');
  submit();
  const command = events.mock.lastCall?.[0].detail.command;
  expect(command).toEqual({action:'shopping.create-list',label:'Camping'});
  const unrelated = {kind:'historical',operationId:'prior',productId:null,movement:null,
    shoppingAction:'shopping.clear-extra'} as const;
  await show({...state,result:unrelated});
  expect(field().value).toBe('Camping');
  const duplicate = {kind:'rejected',reason:'shopping_list_duplicate',command} as const;
  await show({...state,result:duplicate});
  expect(field().state.error).toContain('equivalent');
  expect(field().value).toBe('Camping');

  await edit('A different name');
  submit();
  await show({...state,pending:true});
  await edit('Disabled edit');
  expect(field().value).toBe('A different name');
  const saved = {...camping,label:'A different name'};
  const created = {kind:'committed',operationId:'created',productId:null,movement:null,
    shoppingAction:'shopping.create-list',listSaved:saved} as const;
  await show({...state,result:created});
  await node.updateComplete;
  expect(field()).toBeNull();
  await click('Open new list');
  expect(events.mock.lastCall?.[0].detail).toEqual({type:'select-shopping-view',listId:saved.id});
  await show({...state,result:created,selectedListId:saved.id,selectedList:saved});
  expect(button('Open new list')).toBeUndefined();
});

test('a pending rename keeps its draft until the original operation is resolved', async () => {
  const selected = {...state,selectedList:camping,selectedListId:camping.id};
  const {events,button,click,field,edit,submit,show} = await listEditor(selected);
  const draft = '  🧼 Another name  ';
  await click('Rename list');
  await edit(draft);
  submit();
  const command = events.mock.lastCall?.[0].detail.command;
  expect(command).toEqual({...rename,label:draft});

  await show({...selected,pending:true,notice:'uncertain'});
  await click('Cancel');
  expect(field()?.value).toBe(draft);
  expect(button('Cancel')!.disabled).toBe(true);

  await show({...selected,result:{kind:'rejected',reason:'shopping_list_duplicate',command}});
  expect(field().value).toBe(draft);
  expect(field().state.error).toContain('equivalent');
  expect(button('Cancel')!.disabled).toBe(false);
  await click('Cancel');
  expect(field()).toBeNull();
  expect(events).toHaveBeenCalledTimes(1);
});

test('a busy list selector restores its focus only when the reader still owns it', async () => {
  const {node,show} = await listEditor();
  const select = node.shadowRoot!.querySelector('vyp-ha-select')!;
  await select.updateComplete;
  const frames: FrameRequestCallback[] = [];
  const animation = vi.spyOn(window,'requestAnimationFrame').mockImplementation(callback => frames.push(callback));
  const windowFocus = vi.spyOn(document,'hasFocus').mockReturnValue(true);
  const busy = async () => show({...state,busy:true});
  const ready = async () => show({...state});
  const frame = () => frames.shift()!(0);
  try {
    select.focus();
    expect(node.shadowRoot!.activeElement).toBe(select);
    await busy(); await ready(); await busy();
    expect(select.disabled).toBe(true);
    frame();
    await ready(); await ready();
    frame(); frame();
    expect(node.shadowRoot!.activeElement).toBe(select);

    await busy(); await ready();
    const later = document.createElement('button');
    document.body.append(later); later.focus();
    frame();
    expect(document.activeElement).toBe(later);

    select.focus();
    await busy(); await ready();
    windowFocus.mockReturnValueOnce(false);
    frame();
    expect(node.shadowRoot!.activeElement).toBeNull();
  } finally {
    animation.mockRestore();
    windowFocus.mockRestore();
  }
});

test.each([null, report])('the Shopping workspace retains the list-name draft while reads are stale (%s)', async staleReport => {
  const workspace = document.createElement('domus-shopping-workspace');
  workspace.view = state; document.body.append(workspace);
  const events = vi.fn(); workspace.addEventListener('domus-inventory-intent', events);
  await workspace.updateComplete;
  const editor = workspace.shadowRoot!.querySelector('domus-named-shopping-lists')!;
  await editor.updateComplete;
  const button = (label:string) => [...editor.shadowRoot!.querySelectorAll('vyp-ha-button')]
    .find(element => element.state.label === label)!;
  const create = button('New list'); await create.updateComplete;
  create.shadowRoot!.querySelector('button')!.click(); await editor.updateComplete;
  const label = editor.shadowRoot!.querySelector('vyp-ha-field')!;
  const draft = '  🧼 Retained plan  ';
  label.dispatchEvent(new CustomEvent('ha-value-request',{detail:{value:draft,reason:'input'}}));
  await editor.updateComplete;

  workspace.view = {...state,report:staleReport,retainedReport:report,notice:'unavailable'};
  await workspace.updateComplete; await editor.updateComplete;
  expect(workspace.shadowRoot!.querySelector('domus-named-shopping-lists')).toBe(editor);
  expect(label.value).toBe(draft);
  expect(label.disabled).toBe(true);
  const browse = editor.shadowRoot!.querySelector('vyp-ha-select')!;
  expect(browse.disabled).toBe(true);
  expect(button('More lists').disabled).toBe(true);
  expect(button('Save list').disabled).toBe(true);
  browse.dispatchEvent(new CustomEvent('ha-select-request',{detail:{value:camping.id,reason:'change'}}));
  const form = editor.shadowRoot!.querySelector('form')!;
  form.dispatchEvent(new SubmitEvent('submit',{cancelable:true}));
  expect(events).not.toHaveBeenCalled();

  workspace.view = state;
  await workspace.updateComplete; await editor.updateComplete;
  expect(label.value).toBe(draft);
  expect(label.disabled).toBe(false);
  form.dispatchEvent(new SubmitEvent('submit',{cancelable:true}));
  expect(events.mock.lastCall?.[0].detail.command).toEqual({action:'shopping.create-list',label:draft});

  workspace.view = {...state,report:null,retainedReport:report,accessDenied:true};
  await workspace.updateComplete;
  expect(workspace.shadowRoot!.querySelector('domus-named-shopping-lists')).toBeNull();
  workspace.view = state; await workspace.updateComplete;
  const replacement = workspace.shadowRoot!.querySelector('domus-named-shopping-lists')!;
  await replacement.updateComplete;
  expect(replacement.shadowRoot!.querySelector('vyp-ha-field')).toBeNull();
});

test('retained rename drafts need their own list, and chooser pages keep current selections', async () => {
  const selected = {...state,selectedListId:camping.id,selectedList:camping,earlierListPage:true};
  const {node,events,button,click,field,edit,submit,show} = await listEditor(selected);
  await click('Previous lists'); await click('More lists');
  expect(events.mock.calls.map(([event]) => event.detail.type)).toEqual(['previous-list-page','next-list-page']);
  await click('Rename list');
  await edit('Renamed after review');
  await show({...selected,selectedListId:party.id,selectedList:party});
  expect(button('Save list')!.disabled).toBe(true);
  await click('Rename list');
  expect(events.mock.lastCall?.[0].detail).toEqual({type:'select-shopping-view',listId:camping.id});
  expect(field().value).toBe('Renamed after review');
  await show(selected);
  submit(); await edit('Later local draft');
  const command = events.mock.lastCall?.[0].detail.command;
  await show({...selected,result:{kind:'rejected',reason:'shopping_list_revision_conflict',command}});
  expect(field().value).toBe('Later local draft');
  await click('Cancel');
  expect(field()).toBeNull();

  const choose = (value:unknown) => node.shadowRoot!.querySelector('vyp-ha-select')!.dispatchEvent(
    new CustomEvent('ha-select-request',{detail:{value,reason:'change'}}));
  choose('@all'); expect(events.mock.lastCall?.[0].detail).toEqual({type:'select-shopping-view',listId:null});
  choose(party.id); expect(events.mock.lastCall?.[0].detail).toEqual({type:'select-shopping-view',listId:party.id});
  events.mockClear();
  choose(true); expect(events).not.toHaveBeenCalled();
  await show({...selected,busy:true,selectedList:null});
  expect(node.shadowRoot!.querySelector('vyp-ha-select')!.disabled).toBe(true);
  choose(camping.id); expect(events).not.toHaveBeenCalled();
  await show({...state,listCatalog:null});
  expect(node.shadowRoot!.textContent).toContain('Lists are unavailable');
  await show({...state,listCatalog:null,busy:true});
  expect(node.shadowRoot!.textContent).not.toContain('Lists are unavailable');
  await show({...state,listCatalog:{...listCatalog,mayManage:false}});
  expect(button('New list')).toBeUndefined();
  await show({...state,scope:{...scope,readOnly:true}});
  expect(button('New list')).toBeUndefined();
});

test('uncertain recovery displays the original named destination without clearing a later label draft', async () => {
  const {node,events,field,edit,submit,show,click} = await listEditor({...state,selectedList:camping,selectedListId:camping.id});
  await click('Rename list'); await edit('Kept beside original'); submit();
  const original = {kind:'historical',operationId:'historical',productId:null,movement:null,
    shoppingAction:'shopping.rename-list',listSaved:camping} as const;
  await show({...node.view,result:original});
  await node.updateComplete;
  expect(field().value).toBe('Kept beside original');
  expect(events).toHaveBeenCalledTimes(1);
  const workspace = document.createElement('domus-shopping-workspace');
  workspace.view = {...state,pending:true,originalMissing:true,pendingListId:party.id,pendingNamedList:party,result:original};
  document.body.append(workspace); await workspace.updateComplete;
  expect(workspace.shadowRoot!.textContent).toContain('Original request list · Party');
  const retry = [...workspace.shadowRoot!.querySelectorAll('vyp-ha-button')]
    .find(element => element.state.label === 'Retry original operation')!;
  expect(retry).toBeTruthy();
  expect(workspace.shadowRoot!.querySelector('details')!.textContent).toContain(camping.label);
});

test('a remote validation error retains the draft and keeps focus in a later control', async () => {
  const {events,field,edit,submit,show,click} = await listEditor();
  await click('New list'); await edit('Camping'); submit();
  const later = document.createElement('button');
  document.body.append(later); later.focus();
  const command = events.mock.lastCall?.[0].detail.command;
  await show({...state,result:{kind:'rejected',reason:'invalid_shopping_list_label',command}});
  expect(field().value).toBe('Camping');
  expect(document.activeElement).toBe(later);
  await edit('New draft'); submit();
  await show({...state,result:{kind:'rejected',reason:'shopping_list_revision_conflict',command}});
  expect(field().state.error).toBe('');
});

test.each([
  ['committed', false],
  ['committed', true],
  ['historical', false],
  ['historical', true],
] as const)('request drafts stay with their targets after a %s receipt (target reopened before receipt: %s)', async (kind, reopenTarget) => {
  const node = document.createElement('domus-shopping-list');
  node.language = 'en'; node.view = {...state,requestList:camping,selectedList:party,selectedListId:party.id};
  document.body.append(node); await node.updateComplete;
  const events = vi.fn(); node.addEventListener('domus-inventory-intent',events);
  const name = () => node.shadowRoot!.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('vyp-ha-field[name=name]')!;
  const quantity = () => node.shadowRoot!.querySelector<HTMLInputElement>('input[name=quantity]')!;
  const enter = async(label:string,amount:string) => {
    name().dispatchEvent(new CustomEvent('ha-value-request',{detail:{value:label,reason:'input'}}));
    quantity().value = amount; quantity().dispatchEvent(new Event('input',{bubbles:true}));
    await node.updateComplete;
  };
  await enter('Camping draft','2');
  node.view = {...node.view,requestList:party}; await node.updateComplete;
  expect(name().value).toBe('');
  await enter('Party draft','3');
  node.view = {...node.view,requestList:camping}; await node.updateComplete;
  expect(name().value).toBe('Camping draft'); expect(quantity().value).toBe('2');
  const submittedForm = node.shadowRoot!.querySelector('#shopping-extra-form')!;
  submittedForm.dispatchEvent(new SubmitEvent('submit',{cancelable:true}));
  expect(events.mock.lastCall?.[0].detail.command).toMatchObject({list_id:camping.id,name:'Camping draft',quantity:'2'});
  node.view = {...node.view,requestList:party,pending:true};
  await node.updateComplete;
  if (reopenTarget) {
    node.view = {...node.view,requestList:camping};
    await node.updateComplete;
    expect(node.shadowRoot!.querySelector('#shopping-extra-form')).not.toBe(submittedForm);
    expect(name().value).toBe('Camping draft');
  }
  node.view = {...node.view,pending:false,result:{kind,operationId:'past',productId:null,movement:null,
    shoppingAction:'shopping.add-extra',requestedListId:camping.id}};
  await node.updateComplete;
  node.view = {...node.view,requestList:party};
  await node.updateComplete;
  expect(name().value).toBe('Party draft'); expect(quantity().value).toBe('3');
  node.view = {...node.view,requestList:camping};
  await node.updateComplete;
  expect(name().value).toBe(kind === 'committed' ? '' : 'Camping draft');
  expect(quantity().value).toBe(kind === 'committed' ? '' : '2');
});

test('request target controls fail closed during an unavailable lookup and guard a retained form', async () => {
  const node = document.createElement('domus-shopping-list');
  const events = vi.fn();
  node.language = 'en'; node.view = {...state,requestList:null};
  node.addEventListener('domus-inventory-intent',events);
  document.body.append(node); await node.updateComplete;
  const assign = async (next:InventoryState) => {node.view = next; await node.updateComplete;};
  const choose = (value:unknown) => {
    node.shadowRoot!.querySelector('#shopping-request-list')!.dispatchEvent(
      new CustomEvent('ha-select-request',{detail:{value,reason:'change'}}));
  };
  expect(node.shadowRoot!.querySelector('#shopping-extra-form')).toBeNull();
  choose(camping.id);
  expect(events.mock.lastCall?.[0].detail).toEqual({type:'select-request-list',listId:camping.id});
  events.mockClear();
  choose(true);
  await assign({...state,busy:true,requestList:null,selectedListId:camping.id,selectedList:null});
  expect(node.shadowRoot!.querySelector<HTMLElementTagNameMap['vyp-ha-select']>('#shopping-request-list')!.disabled).toBe(true);
  choose(party.id); expect(events).not.toHaveBeenCalled();
  expect(node.shadowRoot!.textContent).not.toContain('This list is unavailable');
  await assign({...state,requestList:null,selectedListId:camping.id,selectedList:null});
  expect(node.shadowRoot!.textContent).toContain('This list is unavailable');
  await assign({...state,requestList:camping,retainedReport:report});
  choose(party.id); expect(events).not.toHaveBeenCalled();
  node.shadowRoot!.querySelector('input[name=quantity]')!.dispatchEvent(new Event('input',{bubbles:true}));
});

test('a selected product remains in a retained draft when it falls outside the current product page', async () => {
  const product = {id:'tea',referenceId:'ref-tea',name:'Tea',unit:'piece',recorded:'0',reserved:'0',
    available:'0',outstandingPurchase:'0',shoppingNeeded:'0',
    replenishment:{sourceId:'tea',minimum:'0',target:'0',revision:'0',needed:'0'}} as const;
  const node = document.createElement('domus-shopping-list');
  const events = vi.fn();
  const current = {...state,requestList:camping,report:{...report,products:[product]}};
  node.language = 'en'; node.view = current; document.body.append(node);
  node.addEventListener('domus-inventory-intent',events); await node.updateComplete;
  const item = () => node.shadowRoot!.querySelector<HTMLSelectElement>('form select')!;
  item().value = product.id; item().dispatchEvent(new Event('change'));
  await node.updateComplete;
  node.view = {...current,report}; await node.updateComplete;
  expect(item().value).toBe(product.id);
  item().value = ''; item().dispatchEvent(new Event('change'));
  await node.updateComplete;
  const name = node.shadowRoot!.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('vyp-ha-field[name=name]')!;
  name.dispatchEvent(new CustomEvent('ha-value-request',{detail:{value:'Supplies',reason:'input'}}));
  const amount = node.shadowRoot!.querySelector<HTMLInputElement>('input[name=quantity]')!;
  amount.value = '2'; amount.dispatchEvent(new Event('input',{bubbles:true}));
  await node.updateComplete;
  node.shadowRoot!.querySelector('form')!.dispatchEvent(new SubmitEvent('submit',{cancelable:true}));
  expect(events.mock.lastCall?.[0].detail.command).toMatchObject({name:'Supplies',quantity:'2',list_id:camping.id});
  node.view = {...current,shoppingList:null,pending:true};
  await node.updateComplete;
  expect(node.shadowRoot!.querySelector('#shopping-extra-form')).toBeNull();
  node.view = {...node.view,pending:false,result:{kind:'committed',operationId:'added',productId:null,
    shoppingAction:'shopping.add-extra',movement:null,requestedListId:camping.id}};
  await node.updateComplete;
  node.view = current; await node.updateComplete;
  expect(node.shadowRoot!.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('vyp-ha-field[name=name]')!.value).toBe('');
});
