import {expect, test, vi} from 'vitest';
import {inventoryCommand, shoppingInputUnit, shoppingQuantity, SHOPPING_INPUT_UNITS} from '../src/domain/inventory';
import {InventorySessionJournal, INVENTORY_JOURNAL_KEY} from '../src/adapters/inventory-journal';
import {HttpInventoryServer} from '../src/adapters/inventory-http';
import {InventoryController} from '../src/application/inventory-controller';
import {InventorySessionJournal as PreviousJournal, InventoryController as PreviousController,
  INVENTORY_JOURNAL_KEY as PREVIOUS_KEY} from './fixtures/edge110-inventory-journal.mjs';
import type {EntryEndpoint} from '../src/adapters/http-values';
import type {InventoryRequest, InventoryScope, InventoryServer, InventoryState} from '../src/application/inventory-controller';
import {EntryReadError} from '../src/application/ports';
import corpus from './fixtures/entry-wire.json';

const scope: InventoryScope = {key:'unit-home',context:{installationId:'047cc6fb-dfb0-4fa4-b3c3-e0fe54d116b6',
  channel:'edge',subject:'a'.repeat(32)},readOnly:false};

test.each([
  ['piece','12','piece','12'], ['gram',' 1,25 ','gram','1.25'], ['millilitre','0.000001','millilitre','0.000001'],
  ['gram','999999999999.999999','gram','999999999999.999999'],
  ['kilogram','2','gram','2000'], ['kilogram','0.000000001','gram','0.000001'],
  ['kilogram','999999999.999999999','gram','999999999999.999999'],
  ['kilogram','1.234567890','gram','1234.56789'], ['litre',' 0,001 ','millilitre','1'],
  ['litre','1.000000000','millilitre','1000'], ['litre','0.000000001','millilitre','0.000001'],
] as const)('exact physical amount %s %s becomes %s %s', (scale,input,unit,quantity) => {
  expect(shoppingQuantity(input,scale)).toEqual({unit,quantity});
});

test.each(SHOPPING_INPUT_UNITS)('invalid raw input is retained for correction rather than rounded (%s)', scale => {
  expect(shoppingInputUnit(scale)).toBe(scale);
  for (const raw of ['', '0', '-1', '+1', '1e3', '01', '00.1', '1,000.001', '.5', '1.', 'NaN', '1 000', '0.0000000001'])
    expect(shoppingQuantity(raw,scale)).toBeNull();
});

test('piece fractions, canonical precision and scaled capacity have separate exact boundaries', () => {
  for (const raw of ['1.0','0,5','2.000001']) expect(shoppingQuantity(raw,'piece')).toBeNull();
  for (const scale of ['gram','millilitre'] as const)
    for (const raw of ['1.0000000','1000000000000','0.0000001']) expect(shoppingQuantity(raw,scale)).toBeNull();
  for (const scale of ['kilogram','litre'] as const)
    for (const raw of ['1000000000','999999999999.999999999','0.000000000']) expect(shoppingQuantity(raw,scale)).toBeNull();
  for (const value of [undefined,null,true,1,{},'kg','liter','GRAM'])
    expect(()=>shoppingInputUnit(value)).toThrow('invalid_inventory_unit');
});

test('legacy omission stays byte exact while supplied canonical unit is an immutable part of each command', () => {
  for (const action of ['shopping.purchase','shopping.add-extra'] as const) {
    const legacy={action,product_id:null,name:'Fruit',quantity:'2'};
    expect(JSON.stringify(inventoryCommand(legacy))).toBe(JSON.stringify(legacy));
    for (const base_unit of ['piece','gram','millilitre'] as const) {
      const current={...legacy,base_unit};
      expect(JSON.stringify(inventoryCommand(current))).toBe(JSON.stringify(current));
    }
    for (const base_unit of [undefined,null,true,1,'kilogram','litre','GRAM'])
      expect(()=>inventoryCommand({...legacy,base_unit})).toThrow();
    expect(()=>inventoryCommand({...legacy,base_unit:'gram',forged:true})).toThrow();
  }
  const items=[{product_id:null,extra_id:'extra',quantity:'0.000001'},
    {product_id:'product',extra_id:null,quantity:'2'}];
  const legacy={action:'shopping.record-session',items};
  expect(JSON.stringify(inventoryCommand(legacy))).toBe(JSON.stringify(legacy));
  const supplied={...legacy,items:[{...items[0],base_unit:'gram'}, {...items[1],base_unit:'piece'}]};
  expect(JSON.stringify(inventoryCommand(supplied))).toBe(JSON.stringify(supplied));
  for (const base_unit of [undefined,null,true,'kilogram','unknown'])
    expect(()=>inventoryCommand({...legacy,items:[{...items[0],base_unit},items[1]]})).toThrow();
});

test('the existing journal slot preserves original absent versus explicit unit packets without rewriting', () => {
  const values=new Map<string,string>();
  const local={getItem:(key:string)=>values.get(key)??null,setItem:vi.fn((key:string,value:string)=>values.set(key,value)),
    removeItem:vi.fn((key:string)=>values.delete(key))};
  const journal=new InventorySessionJournal(local);
  for (const base_unit of [undefined,'piece','gram','millilitre'] as const) {
    const command=inventoryCommand({action:'shopping.add-extra',product_id:null,name:'Fruit',quantity:'2',
      ...(base_unit===undefined?{}:{base_unit}),note:'Keep\r\n😀',priority:'high'});
    const request={key:'original-unit',scope:scope.key,command};
    journal.save(request);
    const original=values.get(INVENTORY_JOURNAL_KEY);
    expect(original).toBe(JSON.stringify(request));
    expect(journal.open(scope.key)).toEqual(request);
    expect(values.get(INVENTORY_JOURNAL_KEY)).toBe(original);
    journal.clear(request);
  }
});

const report={mayManage:true,mayShop:true,mayRequest:true,products:[],locations:[],cursor:null};
const saved={kind:'committed',operationId:'unit-original-result',productId:null,shoppingAction:'shopping.add-extra',movement:null} as const;
function recoveryServer():InventoryServer {
  return {metadata:vi.fn(),barcode:vi.fn(),read:()=>({result:Promise.resolve(report),cancel:vi.fn()}),history:vi.fn(),
    purchases:vi.fn(),purchaseReceipts:vi.fn(),purchaseSessions:vi.fn(),purchaseSession:vi.fn(),shoppingListCatalog:vi.fn(), namedShoppingList:vi.fn(), shoppingList:vi.fn(),shoppingSources:vi.fn(),
    send:vi.fn(()=>({result:Promise.resolve(saved),cancel:vi.fn()})),original:vi.fn(()=>({result:Promise.resolve(saved),cancel:vi.fn()}))};
}

test.each(['shopping.purchase','shopping.add-extra'] as const)('a genuine110 pending %s displays its original pieces without rewriting or resending',async action=>{
  const values=new Map<string,string>();
  const storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value),
    removeItem:(key:string)=>values.delete(key)};
  const request:InventoryRequest={key:'legacy-piece-original',scope:scope.key,
    command:{action,product_id:null,name:'Legacy original',quantity:'2'}};
  new PreviousJournal(storage).save(request);
  const originalBytes=values.get(INVENTORY_JOURNAL_KEY),server=recoveryServer(),publish=vi.fn<(state:InventoryState|null)=>void>();
  server.original=vi.fn(()=>({result:Promise.resolve({...saved,shoppingAction:action}),cancel:vi.fn()}));
  const newKey=vi.fn(()=> 'must-not-replace');
  const app=new InventoryController(server,new InventorySessionJournal(storage),{requestKey:newKey},publish);
  app.bind(scope);
  await vi.waitFor(()=>expect(publish.mock.lastCall?.[0]).toMatchObject({pending:true,busy:false,
    pendingShoppingOriginal:{name:'Legacy original',quantity:'2',unit:'piece'}}));
  expect(values.get(INVENTORY_JOURNAL_KEY)).toBe(originalBytes);
  expect(server.send).not.toHaveBeenCalled();expect(newKey).not.toHaveBeenCalled();
  await app.recover();
  expect(server.original).toHaveBeenCalledExactlyOnceWith(scope,request);
  expect(server.send).not.toHaveBeenCalled();expect(newKey).not.toHaveBeenCalled();
  expect(values.size).toBe(0);expect(publish.mock.lastCall?.[0]?.pendingShoppingOriginal).toBeUndefined();
  app.bind(null);
});

test.each(['piece','gram','millilitre'] as const)('the genuine110 client preserves unsupported %s originals and cannot start another write',async base_unit=>{
  const values=new Map<string,string>();
  const local={getItem:(key:string)=>values.get(key)??null,setItem:vi.fn((key:string,value:string)=>values.set(key,value)),
    removeItem:vi.fn((key:string)=>values.delete(key))};
  const previous=new PreviousJournal(local),current=new InventorySessionJournal(local);
  expect(PREVIOUS_KEY).toBe(INVENTORY_JOURNAL_KEY);
  const legacy:InventoryRequest={key:'legacy-noted-pieces',scope:scope.key,
    command:{action:'shopping.add-extra',product_id:null,name:'Fruit',quantity:'2',note:'Keep\r\n😀',priority:'high'}};
  previous.save(legacy);const legacyBytes=values.get(INVENTORY_JOURNAL_KEY);
  expect(current.open(scope.key)).toEqual(legacy);expect(values.get(INVENTORY_JOURNAL_KEY)).toBe(legacyBytes);
  current.clear(legacy);
  const request:InventoryRequest={key:'unit-original',scope:scope.key,
    command:{action:'shopping.add-extra',product_id:null,name:'Fruit',quantity:'2',base_unit,note:'Keep\r\n😀',priority:'high'}};
  current.save(request);const originalBytes=values.get(INVENTORY_JOURNAL_KEY);
  expect(()=>previous.open(scope.key)).toThrow();expect(()=>previous.open('foreign-home')).toThrow();
  expect(()=>previous.save(request)).toThrow();
  const oldServer=recoveryServer(),oldPublish=vi.fn<(state:InventoryState|null)=>void>(),newKey=vi.fn(()=> 'must-not-replace');
  const old=new PreviousController(oldServer,previous,{requestKey:newKey},oldPublish);old.bind(scope);
  await vi.waitFor(()=>expect(oldPublish.mock.lastCall?.[0]).toMatchObject({report,pending:true,notice:'unavailable'}));
  await old.submit(legacy.command);await old.recover();
  expect(newKey).not.toHaveBeenCalled();expect(oldServer.send).not.toHaveBeenCalled();expect(oldServer.original).not.toHaveBeenCalled();
  expect(values.get(INVENTORY_JOURNAL_KEY)).toBe(originalBytes);
  old.bind(null);
  const modernServer=recoveryServer(),publish=vi.fn<(state:InventoryState|null)=>void>();
  const modern=new InventoryController(modernServer,new InventorySessionJournal(local),{requestKey:newKey},publish);modern.bind(scope);
  await vi.waitFor(()=>expect(publish.mock.lastCall?.[0]).toMatchObject({report,pending:true,busy:false,
    pendingShoppingOriginal:{name:'Fruit',quantity:'2',unit:base_unit}}));
  await modern.recover();
  expect(modernServer.original).toHaveBeenCalledExactlyOnceWith(scope,request);expect(modernServer.send).not.toHaveBeenCalled();
  expect(newKey).not.toHaveBeenCalled();expect(values.size).toBe(0);
  expect(publish.mock.lastCall?.[0]?.pendingShoppingOriginal).toBeUndefined();modern.bind(null);
});

test.each(['revoked','unavailable','denied','readonly'] as const)('private original summary retires when current proof is %s while the durable packet remains',async change=>{
  const values=new Map<string,string>();
  const local={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key)};
  const journal=new InventorySessionJournal(local);
  const request:InventoryRequest={key:'private-original',scope:scope.key,
    command:{action:'shopping.add-extra',product_id:null,name:'Private original',quantity:'1.25',base_unit:'gram'}};
  journal.save(request);const raw=values.get(INVENTORY_JOURNAL_KEY);
  const server=recoveryServer(),publish=vi.fn<(state:InventoryState|null)=>void>();
  const app=new InventoryController(server,journal,{requestKey:()=> 'never'},publish);app.bind(scope);
  await vi.waitFor(()=>expect(publish.mock.lastCall?.[0]?.pendingShoppingOriginal).toEqual({name:'Private original',quantity:'1.25',unit:'gram'}));
  if(change==='readonly')app.bind({...scope,readOnly:true});
  else {
    server.read=change==='revoked'?()=>({result:Promise.resolve({...report,mayRequest:false}),cancel:vi.fn()})
      :()=>({result:Promise.reject(new EntryReadError(change==='denied'?'forbidden':'unavailable')),cancel:vi.fn()});
    await app.refresh();
  }
  await vi.waitFor(()=>expect(publish.mock.lastCall?.[0]?.busy).toBe(false));
  expect(publish.mock.lastCall?.[0]?.pendingShoppingOriginal).toBeUndefined();
  if(change==='denied') expect(publish.mock.lastCall?.[0]?.accessDenied).toBe(true);
  expect(values.get(INVENTORY_JOURNAL_KEY)).toBe(raw);app.bind(null);
});

test.each(['purchase','session'] as const)('genuine110 refuses the new %s unit field without altering the durable original',kind=>{
  const values=new Map<string,string>();
  const storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key)};
  const command=inventoryCommand(kind==='purchase'
    ?{action:'shopping.purchase',product_id:null,name:'Fruit',quantity:'2000',base_unit:'gram'}
    :{action:'shopping.record-session',items:[{product_id:null,extra_id:'fruit',quantity:'2000',base_unit:'gram'},
      {product_id:null,extra_id:'juice',quantity:'750',base_unit:'millilitre'}]});
  const request={key:'other-unit-original',scope:scope.key,command},current=new InventorySessionJournal(storage),old=new PreviousJournal(storage);
  current.save(request);const raw=values.get(INVENTORY_JOURNAL_KEY);
  expect(()=>old.open(scope.key)).toThrow();expect(values.get(INVENTORY_JOURNAL_KEY)).toBe(raw);
  expect(current.open(scope.key)).toEqual(request);expect(values.get(INVENTORY_JOURNAL_KEY)).toBe(raw);
});

function http(value:unknown,deployment:'native'|'standalone') {
  const endpoint={...corpus[deployment].endpoint,deployment} as EntryEndpoint;
  const fetch=vi.fn(async(path:string) => {
    const response=new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
    Object.defineProperty(response,'url',{value:endpoint.origin+path});return response;
  });
  return new HttpInventoryServer(endpoint,fetch);
}

const author={member_id:'member',author_alias:'Requester',created_at:'100'};
const purchase={purchase_id:'purchase',product_id:null,name:'Fruit',base_unit:'gram',purchased:'2.000001',received:'0.000001',
  remaining:'2',pending_stock:'0',cancelled:'0',revision:'2',...author};
const extra={product_id:null,extra_id:'extra',name:'Fruit',base_unit:'gram',pantry:'0',tasks:'0',manual:'1.25',total:'1.25',attribution:author};

test.each(['native','standalone'] as const)('untracked units survive strict read decoding without admitting stock or malformed quantities (%s)', async mode => {
  for (const base_unit of ['gram','millilitre'] as const) {
    const purchases=await http({purchases:[{...purchase,base_unit}],next_cursor:null},mode).purchases(scope,null).result;
    expect(purchases.items[0]).toMatchObject({productId:null,unit:base_unit,pendingStock:'0',purchased:'2.000001'});
    const items=[{item:{...extra,base_unit},annotation:{note:'Literal\n😀',priority:'high'}}];
    expect((await http({items,next_cursor:null},mode).shoppingList(scope,null).result).items[0])
      .toMatchObject({extraId:'extra',unit:base_unit,manual:'1.25',annotation:{note:'Literal\n😀',priority:'high'}});
    const attention={total:1,items:[{product_id:null,extra_id:'extra',name:'Fruit',base_unit,total:'1.25'}]};
    expect((await http(attention,mode).shoppingAttention(scope.context).result).items[0]).toMatchObject({unit:base_unit,total:'1.25'});
  }
  for (const changed of [{pending_stock:'0.000001'},{base_unit:'piece'},{remaining:'1'},{base_unit:'kilogram'}])
    await expect(http({purchases:[{...purchase,...changed}],next_cursor:null},mode).purchases(scope,null).result)
      .rejects.toMatchObject({code:'invalid_response'});
  for (const changed of [{pantry:'1',total:'2.25'},{base_unit:'piece'},{attribution:null},{extra_id:null}])
    await expect(http({items:[{item:{...extra,...changed},annotation:{note:'',priority:'normal'}}],next_cursor:null},mode)
      .shoppingList(scope,null).result).rejects.toMatchObject({code:'invalid_response'});
});
