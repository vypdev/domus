import {afterEach, expect, test, vi} from 'vitest';
import type {InventoryState} from '../src/application/inventory-controller';
import type {ProductStock} from '../src/domain/inventory';
import '../src/presentation/domus-shopping';
import '../src/presentation/domus-shopping-workspace';

afterEach(()=>document.body.replaceChildren());

async function setup(kind:'purchase'|'extra',language:'en'|'es'='en') {
  const node=kind==='purchase'?document.createElement('domus-shopping'):document.createElement('domus-shopping-list');
  const view:InventoryState={scope:{key:'owned-unit-home',context:{installationId:'047cc6fb-dfb0-4fa4-b3c3-e0fe54d116b6',
    channel:'edge',subject:'a'.repeat(32)},readOnly:false},report:{mayManage:true,mayShop:true,mayRequest:true,
      products:[],locations:[],cursor:null},history:null,pending:false,busy:false,result:null,notice:null,
    purchases:{items:[],cursor:null},shoppingList:{items:[],cursor:null}};
  node.view=view;node.language=language;document.body.append(node);await node.updateComplete;
  const form=node.shadowRoot!.querySelector<HTMLFormElement>(kind==='purchase'?'#purchase-form':'#shopping-extra-form')!;
  const unit=form.querySelector<HTMLElementTagNameMap['vyp-ha-select']>(kind==='purchase'?'#purchase-input-unit':'#shopping-extra-unit')!;
  const name=form.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('vyp-ha-field[name="name"]')!;
  const quantity=form.querySelector<HTMLInputElement>('input[name="quantity"]')!;
  const events=vi.fn();node.addEventListener('domus-inventory-intent',events);
  const setUnit=async(value:string) => {
    unit.dispatchEvent(new CustomEvent('ha-select-request',{detail:{value,reason:'change'},bubbles:true,composed:true}));
    await node.updateComplete;await unit.updateComplete;
  };
  const setAmount=(value:string)=>{quantity.value=value;quantity.dispatchEvent(new Event('input',{bubbles:true}));};
  name.value='Fruit';await name.updateComplete;
  return {node,view,form,unit,name,quantity,events,setUnit,setAmount};
}

test.each(['purchase','extra'] as const)('a late %s result preserves a newer raw scale draft even when canonical amounts match',async kind=>{
  const {node,view,form,unit,name,quantity,events,setUnit,setAmount}=await setup(kind);
  await setUnit('gram');setAmount('2000');form.dispatchEvent(new Event('submit',{cancelable:true}));
  const action=kind==='purchase'?'shopping.purchase':'shopping.add-extra';
  expect(events.mock.lastCall?.[0].detail.command).toMatchObject({action,quantity:'2000',base_unit:'gram'});
  await setUnit('kilogram');setAmount('2');
  node.view={...view,result:{kind:'committed',operationId:'earlier',productId:null,shoppingAction:action,movement:null}};
  await node.updateComplete;await node.updateComplete;
  expect(name.value).toBe('Fruit');expect(quantity.value).toBe('2');expect(unit.value).toBe('kilogram');
  expect(events).toHaveBeenCalledTimes(1);
  form.dispatchEvent(new Event('submit',{cancelable:true}));
  expect(events.mock.lastCall?.[0].detail.command).toMatchObject({action,quantity:'2000',base_unit:'gram'});
  node.view={...view,result:{kind:'committed',operationId:'current',productId:null,shoppingAction:action,movement:null}};
  await node.updateComplete;await node.updateComplete;await unit.updateComplete;await name.updateComplete;
  expect(name.value).toBe('');expect(quantity.value).toBe('');expect(unit.value).toBe('piece');
});

test.each(['purchase','extra'] as const)('invalid %s precision focuses the retained amount and sends no command',async kind=>{
  const {node,form,unit,name,quantity,events,setUnit,setAmount}=await setup(kind,'es');
  await setUnit('kilogram');setAmount('0.0000000001');
  form.dispatchEvent(new Event('submit',{cancelable:true}));await node.updateComplete;
  expect(events).not.toHaveBeenCalled();expect(quantity.value).toBe('0.0000000001');
  expect(name.value).toBe('Fruit');expect(unit.value).toBe('kilogram');
  expect(node.shadowRoot!.activeElement).toBe(quantity);
  expect(form.textContent).toContain('No se ha redondeado nada');
  expect(unit.state.label).toBe('Unidad de esta cantidad');
  setAmount('0,000000001');form.dispatchEvent(new Event('submit',{cancelable:true}));
  expect(events.mock.lastCall?.[0].detail.command).toMatchObject({quantity:'0.000001',base_unit:'gram'});
});

test('a rejected extra keeps its independent note and priority with the entered unit and amount',async()=>{
  const {node,view,form,unit,name,quantity,events,setUnit,setAmount}=await setup('extra');
  const note=form.querySelector<HTMLElementTagNameMap['vyp-ha-textarea']>('#shopping-extra-note')!;
  const priority=form.querySelector<HTMLElementTagNameMap['vyp-ha-select']>('#shopping-extra-priority')!;
  note.dispatchEvent(new CustomEvent('ha-value-request',{detail:{value:'Keep\r\n😀',reason:'input'},bubbles:true,composed:true}));
  priority.dispatchEvent(new CustomEvent('ha-select-request',{detail:{value:'urgent',reason:'change'},bubbles:true,composed:true}));
  await setUnit('litre');setAmount('0,75');form.dispatchEvent(new Event('submit',{cancelable:true}));
  const command=events.mock.lastCall?.[0].detail.command;
  expect(command).toEqual({action:'shopping.add-extra',product_id:null,name:'Fruit',quantity:'750',base_unit:'millilitre',
    note:'Keep\r\n😀',priority:'urgent'});
  node.view={...view,result:{kind:'rejected',reason:'permission_denied',command}};
  await node.updateComplete;await node.updateComplete;
  expect(name.value).toBe('Fruit');expect(quantity.value).toBe('0,75');expect(unit.value).toBe('litre');
  expect(note.value).toBe('Keep\r\n😀');expect(priority.value).toBe('urgent');
});

test.each(['purchase','extra'] as const)('stored product units are visible and cannot be changed in the %s form',async kind=>{
  const {node,view,form,events,setAmount}=await setup(kind);
  const product:ProductStock={id:'rice',referenceId:'rice-reference',name:'Rice',unit:'gram',recorded:'0',reserved:'0',available:'0',
    replenishment:{sourceId:'rice',minimum:'0',target:'0',revision:'0',needed:'0'},outstandingPurchase:'0',shoppingNeeded:'0'};
  node.view={...view,report:{...view.report!,products:[product]}};await node.updateComplete;
  const selected=form.querySelector<HTMLSelectElement>('select')!;selected.value='rice';
  selected.dispatchEvent(new Event('change',{bubbles:true}));await node.updateComplete;
  expect(form.querySelector(kind==='purchase'?'#purchase-input-unit':'#shopping-extra-unit')).toBeNull();
  expect(form.textContent).toContain('This item keeps its saved unit');expect(form.textContent).toContain('grams');
  setAmount('0.000001');form.dispatchEvent(new Event('submit',{cancelable:true}));
  expect(events.mock.lastCall?.[0].detail.command).toMatchObject({product_id:'rice',name:null,quantity:'0.000001',base_unit:'gram'});
});

test.each(['purchase','extra'] as const)('disabled and malformed %s unit requests keep the original selection and draft',async kind=>{
  const {node,view,form,unit,quantity,events,setUnit,setAmount}=await setup(kind);
  await setUnit('kilogram');setAmount('2');
  node.view={...view,pending:true};await node.updateComplete;
  await setUnit('litre');form.dispatchEvent(new Event('submit',{cancelable:true}));
  expect(events).not.toHaveBeenCalled();expect(unit.value).toBe('kilogram');expect(quantity.value).toBe('2');
  node.view=view;await node.updateComplete;await setUnit('unsupported-unit');
  expect(unit.value).toBe('kilogram');expect(unit.state.error).toContain('supported');
  await setUnit('gram');expect(unit.state.error).toBe('');
});

test.each(['original-only','scope','replacement','programmatic'] as const)('an earlier purchase cannot clear a different current form owner (%s)',async change=>{
  const {node,view,form,name,quantity,setUnit,setAmount}=await setup('purchase');
  await setUnit('gram');setAmount('2');
  if(change!=='original-only') form.dispatchEvent(new Event('submit',{cancelable:true}));
  if(change==='replacement') {
    node.view={...view,report:{...view.report!,mayShop:false}};await node.updateComplete;
    node.view=view;await node.updateComplete;
    const replacement=node.shadowRoot!.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('vyp-ha-field[name="name"]')!;
    replacement.value='Replacement draft';await replacement.updateComplete;
  } else if(change==='programmatic') name.value='Later draft';
  const currentName=()=>node.shadowRoot!.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('#purchase-form vyp-ha-field[name="name"]')!.value;
  const before=currentName();
  node.view={...view,scope:change==='scope'?{...view.scope,key:'other-home'}:view.scope,
    result:{kind:'committed',operationId:'earlier',productId:null,shoppingAction:'shopping.purchase',movement:null}};
  await node.updateComplete;await node.updateComplete;
  expect(currentName()).toBe(before);
  if(change!=='replacement') expect(quantity.value).toBe('2');
});

test.each(['en','es'] as const)('unit and quantity rejections give Shopping recovery without implying a stock change (%s)',async language=>{
  const {view}=await setup('extra',language);
  const workspace=document.createElement('domus-shopping-workspace');workspace.language=language;document.body.append(workspace);
  const command={action:'shopping.add-extra',product_id:null,name:'Fruit',quantity:'2',base_unit:'gram'} as const;
  for(const reason of ['invalid_inventory_unit','invalid_material_quantity','invalid_material_precision'] as const) {
    workspace.view={...view,result:{kind:'rejected',reason,command}};await workspace.updateComplete;
    const feedback=workspace.shadowRoot!.querySelector<HTMLElementTagNameMap['vyp-ha-feedback']>('vyp-ha-feedback')!;
    expect(feedback.state!.message).toContain(language==='en'?'retained':'conserva');
    expect(feedback.state!.message).not.toContain(language==='en'?'Stock':'existencias');
    if(reason==='invalid_inventory_unit') expect(feedback.state!.message).toContain(language==='en'?'Refresh Shopping':'Actualiza la compra');
  }
});

test.each(['en','es'] as const)('pending recovery identifies the canonical original amount and retires private proof (%s)',async language=>{
  const {view}=await setup('extra',language);
  const workspace=document.createElement('domus-shopping-workspace');workspace.language=language;document.body.append(workspace);
  const pending={...view,pending:true,pendingShoppingOriginal:{name:'Original fruit',quantity:'1.25',unit:'gram' as const}};
  workspace.view=pending;await workspace.updateComplete;
  expect(workspace.shadowRoot!.textContent).toContain(language==='en'?'Original request':'Solicitud original');
  expect(workspace.shadowRoot!.textContent).toContain('Original fruit');
  expect(workspace.shadowRoot!.textContent).toContain(language==='en'?'1.25':'1,25');
  expect(workspace.shadowRoot!.textContent).toContain(language==='en'?'grams':'gramos');
  for(const unavailable of [{...pending,accessDenied:true},{...pending,report:null},{...pending,scope:{...view.scope,readOnly:true}}]) {
    workspace.view=unavailable;await workspace.updateComplete;
    expect(workspace.shadowRoot!.textContent).not.toContain('Original fruit');
  }
});
