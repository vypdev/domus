import {LitElement, css, html, nothing} from 'lit';
import type {PropertyValues} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {repeat} from 'lit/directives/repeat.js';
import {registerButton} from '@vypdev/ha-ui/button';
import {buttonState} from '@vypdev/ha-ui/button-contracts';
import {registerField} from '@vypdev/ha-ui/field';
import type {FieldValueEvent} from '@vypdev/ha-ui/field';
import {textFieldState} from '@vypdev/ha-ui/field-contracts';
import {registerTextArea} from '@vypdev/ha-ui/textarea';
import type {TextAreaValueEvent} from '@vypdev/ha-ui/textarea';
import {textAreaState, textAreaValue, textAreaValueDetail} from '@vypdev/ha-ui/textarea-contracts';
import {registerSelect} from '@vypdev/ha-ui/select';
import type {SelectValueEvent} from '@vypdev/ha-ui/select';
import {selectState, selectValueDetail} from '@vypdev/ha-ui/select-contracts';
import type {InventoryState} from '../application/inventory-controller';
import {MAX_SESSION_ITEMS, MIN_SESSION_ITEMS, MAX_SHOPPING_NOTE_CODEPOINTS, SHOPPING_INPUT_UNITS, SHOPPING_PRIORITIES, intakeQuantity, purchaseStoreName, shoppingInputUnit, shoppingItemKey, shoppingPriority, shoppingQuantity, shoppingNote, shoppingNoteCharacters} from '../domain/inventory';
import type {BaseUnit, InventoryCommand, ProductStock, SessionSelection, ShoppingAnnotation, ShoppingInputUnit, ShoppingItem, ShoppingPriority, ShoppingSource} from '../domain/inventory';
import {taskText} from '../domain/tasks';
import {inventoryMessage, inventoryUnitMessage} from './inventory-messages';
import type {InventoryMessage} from './inventory-messages';
import {instant} from './messages';
import type {Language} from './messages';
import {shoppingListOptions, shoppingSelectorDisabled} from './shopping-list-options';

export type ShoppingListIntent = {readonly type: 'shopping-list' | 'more-shopping-list' | 'more-shopping-sources'}
  | {readonly type: 'shopping-sources'; readonly productId: string}
  | {readonly type: 'select-request-list'; readonly listId: string}
  | {readonly type: 'submit'; readonly command: InventoryCommand};

const SOURCE_LABELS = {pantry:'pantrySource', task:'taskSource', extra:'manualSource'} as const;
const PRIORITY_LABELS = {low:'priorityLow', normal:'priorityNormal', high:'priorityHigh', urgent:'priorityUrgent'} as const;

interface SessionDraft {
  readonly key: string;
  readonly item: ShoppingItem;
  readonly quantity: string;
}

interface ExtraDraft {
  readonly product: ProductStock | null;
  readonly name: string;
  readonly quantity: string;
  readonly unit: ShoppingInputUnit;
  readonly priority: ShoppingPriority;
  readonly note: string;
}

const EMPTY_EXTRA: ExtraDraft = {product:null, name:'', quantity:'', unit:'piece', priority:'normal', note:''};

export class DomusShoppingList extends LitElement {
  static properties = {view:{attribute:false}, language:{attribute:false}, extraDrafts:{state:true}, error:{state:true},
    sessionDraft:{state:true}, sessionStoreDraft:{state:true}, sessionError:{state:true}};

  static styles = css`
    vyp-ha-field {--vyp-ha-danger:var(--warning);--vyp-ha-font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    section, form, label, li {display:grid;gap:8px}
    ol {display:grid;gap:12px;margin:0;padding:0;list-style:none}
    li + li {padding-block-start:8px;border-block-start:1px solid var(--line)}
    h4, h5, p, dl, dd {margin:0}
    dl {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
    dt {font-weight:650}
    input,select {font:inherit;color:inherit;background:var(--surface);padding:8px;border:1px solid var(--line);
      border-radius:8px;min-width:0}
    li, h4 {overflow-wrap:anywhere}
    h4 {white-space:pre-wrap}
    .manual-note {white-space:pre-wrap}
    #shopping-extra-note, #shopping-extra-priority, #shopping-extra-unit {
      --vyp-ha-danger:var(--warning);
      --vyp-ha-font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif
    }
    :focus-visible {outline:3px solid var(--accent);outline-offset:3px}
  `;

  declare view: InventoryState;
  declare language: Language;
  private declare error: 'invalidName' | 'invalidQuantity' | 'invalid_inventory_unit' | 'invalid_shopping_priority' | 'invalid_shopping_note' | null;
  private declare extraDrafts: ReadonlyMap<string, ExtraDraft>;
  private declare sessionDraft: readonly SessionDraft[];
  private declare sessionStoreDraft: string;
  private declare sessionError: string | null;
  private extraSubmission: {scope: string; target: string; draft: ExtraDraft} | null = null;

  constructor() {
    super();
    this.error = null;
    this.extraDrafts = new Map();
    this.sessionDraft = [];
    this.sessionStoreDraft = '';
    this.sessionError = null;
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    const previous = changed.get('view');
    if (previous === undefined) return;
    if (previous.scope.key !== this.view.scope.key || this.view.accessDenied) {
      this.extraDrafts = new Map();
      this.extraSubmission = null;
      this.sessionDraft = [];
      this.sessionStoreDraft = '';
      this.sessionError = null;
      return;
    }
    const target = previous.requestList?.id ?? (previous.listCatalog === undefined ? '' : null);
    const form = this.renderRoot.querySelector<HTMLFormElement>('#shopping-extra-form');
    if (target !== null && form) {
      const current = this.extraDrafts.get(target) ?? EMPTY_EXTRA;
      const text = this.extraText(form, current);
      if (text.name !== current.name || text.quantity !== current.quantity) this.setExtra(target, text);
    }
    if (previous?.requestList?.id !== this.view.requestList?.id) this.error = null;
    this.finishExtra(previous.result, target, form);
  }

  private finishExtra(previous: InventoryState['result'], renderedTarget: string | null, form: HTMLFormElement | null): void {
    const {result} = this.view;
    const extraResult = (result?.kind === 'rejected' ? result.command.action : result?.shoppingAction) === 'shopping.add-extra';
    if (extraResult && result !== previous) {
      const submitted = this.extraSubmission;
      this.extraSubmission = null;
      // Capture live edits before comparing the submitted draft. The form may
      // have been remounted while the same draft was waiting for its receipt.
      if (result?.kind === 'committed' && submitted !== null && submitted.scope === this.view.scope.key
          && (result.requestedListId ?? '') === submitted.target
          && submitted.draft === this.extraDrafts.get(submitted.target)) {
        // The controls may contain submitted values before Lit has rendered the draft.
        if (renderedTarget === submitted.target) {
          form?.reset();
          this.error = null;
        }
        const remaining = new Map(this.extraDrafts);
        remaining.delete(submitted.target);
        this.extraDrafts = remaining;
      }
    }
  }

  protected updated(changed: PropertyValues<this>): void {
    if (!changed.has('view')) return;
    const previous = changed.get('view'), {result, shoppingSources, shoppingFocus} = this.view;
    if (shoppingFocus && shoppingFocus !== previous?.shoppingFocus) {
      const selector = shoppingFocus.found
        ? '[data-shopping-item="' + CSS.escape(shoppingFocus.key) + '"]'
        : '#shopping-list-title';
      const target = this.renderRoot.querySelector<HTMLElement>(selector);
      target?.focus();
      // Nested shared controls finish layout before the next frame. A later
      // user focus must win over this continuation of the requested item entry.
      requestAnimationFrame(() => {if (target?.matches(':focus')) target.scrollIntoView({block:'center'});});
    }
    if (shoppingSources && shoppingSources.item.productId !== previous?.shoppingSources?.item.productId)
      this.renderRoot.querySelector<HTMLElement>('#shopping-sources-title')?.focus();
    if (result?.kind === 'committed' && result.shoppingAction === 'shopping.record-session' && result !== previous?.result) {
      this.sessionDraft = [];
      this.sessionStoreDraft = '';
      this.sessionError = null;
    }
  }

  private noteInsertion(event: InputEvent, blocked: boolean): void {
    if (blocked) return;
    const inserted = event.data ?? event.dataTransfer?.getData('text/plain') ?? null;
    if (inserted === null) return;
    try {shoppingNoteCharacters(textAreaValue(inserted));}
    catch {event.preventDefault(); this.error = 'invalid_shopping_note';}
  }

  private setExtra(target: string, patch: Partial<ExtraDraft>): ExtraDraft {
    const updated = {...(this.extraDrafts.get(target) ?? EMPTY_EXTRA), ...patch};
    this.extraDrafts = new Map(this.extraDrafts).set(target, updated);
    return updated;
  }

  private extraText(form: HTMLFormElement, fallback: ExtraDraft): Pick<ExtraDraft, 'name' | 'quantity'> {
    return {name:form.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('vyp-ha-field[name="name"]')?.value ?? fallback.name,
      quantity:form.querySelector<HTMLInputElement>('input[name="quantity"]')!.value};
  }

  private text(key: InventoryMessage): string {return inventoryMessage(key, this.language);}

  private amount(quantity: string, unit: BaseUnit): string {
    return (this.language === 'es' ? quantity.replace('.', ',') : quantity) + ' ' + this.text(inventoryUnitMessage(unit, quantity));
  }

  private intent(detail: ShoppingListIntent): void {
    this.dispatchEvent(new CustomEvent('domus-inventory-intent', {detail, bubbles:true, composed:true}));
  }

  private button(key: InventoryMessage, blocked: boolean, detail?: ShoppingListIntent | (() => void)) {
    return html`<vyp-ha-button type=${detail ? 'button' : 'submit'}
      .state=${buttonState({label:this.text(key), variant:detail ? 'outlined' : 'primary'})} ?disabled=${blocked}
      @ha-press-request=${typeof detail === 'function' ? detail : detail ? () => this.intent(detail) : nothing}></vyp-ha-button>`;
  }

  private extraTarget(blocked: boolean) {
    const {listCatalog, requestList, busy} = this.view;
    if (!listCatalog) return nothing;
    return html`<vyp-ha-select id="shopping-request-list" .value=${requestList?.id ?? null}
      ?disabled=${shoppingSelectorDisabled(busy, blocked)} aria-busy=${busy}
      .state=${selectState({label:this.text('shoppingRequestList'), clearable:false,
        placeholder:this.text('shoppingChooseList'), options:shoppingListOptions(listCatalog, requestList, this.language)})}
      @ha-select-request=${(event: SelectValueEvent) => {
        const value = selectValueDetail(event.detail).value;
        if (!busy && !blocked && typeof value === 'string') this.intent({type:'select-request-list', listId:value});
      }}></vyp-ha-select>`;
  }

  private extraForm(target: string, blocked: boolean) {
    const products = this.view.report!.products;
    const draft = this.extraDrafts.get(target) ?? EMPTY_EXTRA;
    const product = draft.product;
    const choices = product && !products.some(item => item.id === product.id) ? [...products, product] : products;
    const scale = product?.unit ?? draft.unit;
    const error = this.error;
    return html`<form id="shopping-extra-form" novalidate @input=${(event: InputEvent) => {
      if (!blocked) this.setExtra(target, this.extraText(event.currentTarget as HTMLFormElement, draft));
    }}
      @submit=${(event: SubmitEvent) => {
      event.preventDefault();
      if (blocked) return;
      const form = event.currentTarget as HTMLFormElement;
      const current = this.setExtra(target, this.extraText(form, draft));
      const amount = shoppingQuantity(current.quantity, scale);
      if (amount === null) {
        this.error = 'invalidQuantity';
        this.renderRoot.querySelector<HTMLInputElement>('#shopping-extra-form input[name="quantity"]')?.focus();
        return;
      }
      let name: string | null = null;
      if (product === null) {
        try {name = taskText(current.name, 160, true);}
        catch {
          this.error = 'invalidName';
          this.renderRoot.querySelector<HTMLElement>('vyp-ha-field[name="name"]')?.focus();
          return;
        }
      }
      let note: string;
      try {note = shoppingNote(current.note);}
      catch {
        this.error = 'invalid_shopping_note';
        this.renderRoot.querySelector<HTMLElement>('#shopping-extra-note')?.focus();
        return;
      }
      this.error = null;
      this.extraSubmission = {scope:this.view.scope.key, target, draft:current};
      this.intent({type:'submit', command:{action:'shopping.add-extra', product_id:product?.id ?? null, name,
        quantity:amount.quantity, base_unit:amount.unit, note,
        priority:current.priority, ...(target === '' ? {} : {list_id:target})}});
    }}>
      <label>${this.text('extraItem')}<select .value=${product?.id ?? ''} ?disabled=${blocked}
        @change=${(event: Event) => {
          const value = (event.target as HTMLSelectElement).value;
          this.setExtra(target, {product:choices.find(item => item.id === value) ?? null});
          this.error = null;
        }}>
        <option value="">${this.text('freeItem')}</option>
        ${choices.map(item => html`<option value=${item.id}>${item.name}</option>`)}
      </select></label>
      ${product === null ? html`<vyp-ha-field name="name" .value=${draft.name} ?disabled=${blocked}
        .state=${textFieldState({label:this.text('extraName'), required:true,
          requiredMessage:this.text('invalidName'), error:error === 'invalidName' ? this.text('invalidName') : ''})}
        @ha-value-request=${(event: FieldValueEvent) => {
          if (blocked && event.detail.reason !== 'reset') return;
          (event.currentTarget as HTMLElementTagNameMap['vyp-ha-field']).value = event.detail.value;
          this.setExtra(target, {name:event.detail.value});
          if (this.error === 'invalidName') this.error = null;
        }}></vyp-ha-field>` : nothing}
      ${product === null ? html`<vyp-ha-select id="shopping-extra-unit" .name=${'input_unit'}
        .value=${draft.unit} .defaultValue=${'piece'} ?disabled=${blocked}
        .state=${selectState({label:this.text('shoppingInputUnit'), clearable:false,
          options:SHOPPING_INPUT_UNITS.map(value => ({value,label:this.text(value)})),
          error:error === 'invalid_inventory_unit' ? this.text('invalid_inventory_unit') : ''})}
        @ha-select-request=${(event: SelectValueEvent) => {
          if (blocked) return;
          try {this.setExtra(target, {unit:shoppingInputUnit(selectValueDetail(event.detail).value)});}
          catch {this.error = 'invalid_inventory_unit'; return;}
          this.error = null;
        }}></vyp-ha-select>` : html`<p>${this.text('unit')} · ${this.text(product.unit)}. ${this.text('fixedShoppingUnit')}</p>`}
      <label>${this.text('extraQuantity')} · ${this.text(scale)}
        <input name="quantity" inputmode=${scale === 'piece' ? 'numeric' : 'decimal'} maxlength="22" ?disabled=${blocked}
          .value=${draft.quantity}
          aria-invalid=${error === 'invalidQuantity'} aria-describedby="shopping-extra-quantity-help shopping-extra-error">
      </label>
      <p id="shopping-extra-quantity-help">${this.text('shoppingAmountHelp')}</p>
      <vyp-ha-textarea id="shopping-extra-note" .name=${'note'} .value=${draft.note} .defaultValue=${''}
        ?disabled=${blocked} .state=${textAreaState({label:this.text('extraNoteOptional'),
          description:this.text('extraNoteHelp'), maxLength:MAX_SHOPPING_NOTE_CODEPOINTS,
          tooLongMessage:this.text('invalid_shopping_note'), error:error === 'invalid_shopping_note' ? this.text(error) : ''})}
        @beforeinput=${(event: InputEvent) => this.noteInsertion(event, blocked)}
        @input=${(event: InputEvent) => this.noteInsertion(event, blocked)}
        @ha-value-request=${(event: TextAreaValueEvent) => {
          if (blocked) return;
          let note: string;
          try {note = shoppingNoteCharacters(textAreaValueDetail(event.detail).value);}
          catch {this.error = 'invalid_shopping_note'; return;}
          this.setExtra(target, {note});
          // Reveal the domain error before blur can shift the touch submit target.
          try {
            shoppingNote(note);
            if (this.error === 'invalid_shopping_note') this.error = null;
          } catch {this.error = 'invalid_shopping_note';}
        }}></vyp-ha-textarea>
      <vyp-ha-select id="shopping-extra-priority" .name=${'priority'} .value=${draft.priority} .defaultValue=${'normal'}
        ?disabled=${blocked} .state=${selectState({label:this.text('extraPriority'), clearable:false,
          options:SHOPPING_PRIORITIES.map(value => ({value,label:this.text(PRIORITY_LABELS[value])})),
          error:error === 'invalid_shopping_priority' ? this.text(error) : ''})}
        @ha-select-request=${(event: SelectValueEvent) => {
          if (blocked) return;
          try {this.setExtra(target, {priority:shoppingPriority(selectValueDetail(event.detail).value)});}
          catch {this.error = 'invalid_shopping_priority'; return;}
          if (this.error === 'invalid_shopping_priority') this.error = null;
        }}></vyp-ha-select>
      <span id="shopping-extra-error" role="alert">${error === null || error === 'invalidName' || error === 'invalid_inventory_unit'
        ? nothing : this.text(error === 'invalidQuantity' ? 'shoppingInvalidQuantity' : error)}</span>
      ${this.button('addExtra', blocked)}
    </form>`;
  }

  private canSelect(key: string): boolean {
    return this.sessionDraft.length < MAX_SESSION_ITEMS && this.sessionDraft.every(draft => draft.key !== key);
  }

  private addToSession(item: ShoppingItem): void {
    const key = shoppingItemKey(item);
    if (!this.canSelect(key)) return;
    this.sessionDraft = [...this.sessionDraft, {key,item,quantity:item.total}];
  }

  private submitSession(event: SubmitEvent, blocked: boolean): void {
    event.preventDefault();
    if (blocked || this.sessionDraft.length < MIN_SESSION_ITEMS) return;
    let storeName: string | undefined;
    try {
      if (this.sessionStoreDraft !== '') storeName = purchaseStoreName(this.sessionStoreDraft);
    } catch {
      this.sessionError = 'store_name';
      this.renderRoot.querySelector<HTMLElement>('#session-store')?.focus();
      return;
    }
    const items: SessionSelection[] = [];
    for (const {key, item, quantity: entered} of this.sessionDraft) {
      const quantity = intakeQuantity(entered, item.unit);
      if (quantity === null) {this.sessionError = key; return;}
      items.push({product_id:item.productId, extra_id:item.extraId, quantity, base_unit:item.unit});
    }
    this.sessionError = null;
    const command = {action:'shopping.record-session',items} as const;
    this.intent({type:'submit',command:storeName === undefined ? command : {...command,store_name:storeName}});
  }

  private sessionForm(blocked: boolean) {
    return html`<form id="purchase-session-form" aria-labelledby="purchase-session-form-title" novalidate
      @submit=${(event: SubmitEvent) => this.submitSession(event, blocked)}>
      <h5 id="purchase-session-form-title">${this.text('recordSession')}</h5>
      <p>${this.text('sessionItemLimit')}</p>
      <vyp-ha-field id="session-store" .value=${this.sessionStoreDraft} ?disabled=${blocked}
        .state=${textFieldState({label:this.text('sessionStoreOptional'),
          error:this.sessionError === 'store_name' ? this.text('invalid_shopping_store_name') : ''})}
        @ha-value-request=${(event: FieldValueEvent) => {
          this.sessionStoreDraft = event.detail.value;
          if (this.sessionError === 'store_name') this.sessionError = null;
        }}></vyp-ha-field>
      ${repeat(this.sessionDraft, draft => draft.key, ({key,item,quantity}) => html`<div>
        <label>${item.name} · ${this.text(item.unit)}<input name="quantity" inputmode="decimal"
          .value=${quantity} ?disabled=${blocked} maxlength="20" aria-invalid=${this.sessionError === key}
          aria-describedby="purchase-session-error" @input=${(event: Event) => {
            const value = (event.target as HTMLInputElement).value;
            this.sessionDraft = this.sessionDraft.map(draft => draft.key === key ? {...draft,quantity:value} : draft);
          }}></label>
        ${this.button('removeFromSession', blocked, () => {
          this.sessionDraft = this.sessionDraft.filter(draft => draft.key !== key);
          this.sessionError = null;
        })}
      </div>`)}
      <span id="purchase-session-error" role="alert">${this.sessionError === null || this.sessionError === 'store_name'
        ? nothing : this.text('invalidQuantity')}</span>
      ${this.button('saveSession', blocked || this.sessionDraft.length < MIN_SESSION_ITEMS)}
    </form>`;
  }

  private author(value: ShoppingSource['attribution']) {
    if (value === null) return nothing;
    if ('kind' in value) return html`<p>${instant(Number(value.createdAt), this.language)}</p>`;
    return html`<p>${value.authorAlias ?? value.memberId} · ${instant(Number(value.createdAt), this.language)}</p>`;
  }

  private clearButton(extraId: string, blocked: boolean, automatic = false) {
    return this.button(automatic ? 'clearAutomatedRequest' : 'clearExtra', blocked,
      {type:'submit',command:{action:'shopping.clear-extra',extra_id:extraId}});
  }

  private annotation(value: ShoppingAnnotation | null | undefined) {
    if (value == null) return nothing;
    return html`<div class="manual-annotation">
      <p>${this.text('extraPriority')}: ${this.text(PRIORITY_LABELS[value.priority])}</p>
      ${value.note === '' ? nothing : html`<p>${this.text('requestNote')}</p><p class="manual-note">${value.note}</p>`}
    </div>`;
  }

  private item(item: ShoppingItem, mayClear: boolean, blocked: boolean) {
    const amount = (value: string) => this.amount(value, item.unit);
    return html`<li>
      <strong data-shopping-item=${shoppingItemKey(item)} tabindex="-1">${item.name}</strong>
      <dl>
        <dt>${this.text('toBuy')}</dt><dd>${amount(item.total)}</dd>
        <dt>${this.text('pantrySource')}</dt><dd>${amount(item.pantry)}</dd>
        <dt>${this.text('taskSource')}</dt><dd>${amount(item.tasks)}</dd>
        <dt>${this.text('additionalRequests')}</dt><dd>${amount(item.manual)}</dd>
      </dl>
      ${this.author(item.attribution)}
      ${item.productId === null ? this.annotation(item.annotation) : nothing}
      ${mayClear ? this.button('addToSession', blocked || !this.canSelect(shoppingItemKey(item)), () => this.addToSession(item)) : nothing}
      ${item.productId !== null
        ? this.button('showSources', this.view.busy || this.view.retainedReport != null, {type:'shopping-sources', productId:item.productId})
        : mayClear ? this.clearButton(item.extraId!, blocked) : nothing}
    </li>`;
  }

  private source(source: ShoppingSource, unit: BaseUnit, mayClear: boolean, blocked: boolean) {
    const amount = (value: string) => this.amount(value, unit);
    const automatic = source.attribution !== null && 'kind' in source.attribution;
    return html`<li>
      <strong>${this.text(automatic ? 'automatedRequest' : SOURCE_LABELS[source.kind])} · ${source.name}</strong>
      <dl>
        <dt>${this.text('requestedQuantity')}</dt><dd>${amount(source.quantity)}</dd>
        <dt>${this.text('reserved')}</dt><dd>${amount(source.reserved)}</dd>
        <dt>${this.text('fromStock')}</dt><dd>${amount(source.stock)}</dd>
        <dt>${this.text('fromIncoming')}</dt><dd>${amount(source.incoming)}</dd>
        <dt>${this.text('toBuy')}</dt><dd>${amount(source.toBuy)}</dd>
      </dl>
      ${this.author(source.attribution)}
      ${source.kind === 'extra' ? this.annotation(source.annotation) : nothing}
      ${mayClear && source.kind === 'extra' ? this.clearButton(source.originId, blocked, automatic) : nothing}
    </li>`;
  }

  protected render() {
    const {report, shoppingList, shoppingSources, pending, scope, requestList, listCatalog, selectedList, selectedListId} = this.view;
    const busy = this.view.busy || this.view.retainedReport != null;
    const blocked = busy || pending || scope.readOnly;
    const mayClear = report!.mayShop && !scope.readOnly;
    const unavailable = selectedListId != null && selectedList == null;
    const target = requestList?.id ?? (listCatalog === undefined ? '' : null);
    return html`<section aria-labelledby="shopping-list-title">
      <h4 id="shopping-list-title" tabindex="-1">${selectedList?.label ?? this.text('sharedShoppingList')}</h4>
      ${this.view.shoppingFocus?.found === false ? html`<p role="status">${this.text('shoppingSelectionMissing')}</p>` : nothing}
      ${report!.mayRequest && !scope.readOnly ? this.extraTarget(this.view.retainedReport != null) : nothing}
      ${unavailable ? (busy ? nothing : html`<p role="status">${this.text('shopping_list_missing')}</p>`) :
      shoppingList == null ? this.button('showShoppingList', busy, {type:'shopping-list'}) : html`
        ${report!.mayRequest && !scope.readOnly && target !== null
          ? keyed(JSON.stringify([scope.key, target]), this.extraForm(target, blocked)) : nothing}
        ${shoppingList.items.length === 0 ? html`<p>${this.text('emptyShoppingList')}</p>`
          : html`<ol>${shoppingList.items.map(item => this.item(item, mayClear, blocked))}</ol>`}
        ${shoppingList.cursor === null ? nothing : this.button('moreShoppingList', busy, {type:'more-shopping-list'})}
        ${mayClear && this.sessionDraft.length > 0 ? this.sessionForm(blocked) : nothing}
        ${shoppingSources == null ? nothing : html`<section aria-labelledby="shopping-sources-title">
          <h5 id="shopping-sources-title" tabindex="-1">${this.text('showSources')} · ${shoppingSources.item.name}</h5>
          ${shoppingSources.items.length === 0 ? html`<p>${this.text('emptySources')}</p>`
            : html`<ol>${shoppingSources.items.map(source => this.source(source, shoppingSources.item.unit, mayClear, blocked))}</ol>`}
          ${shoppingSources.cursor === null ? nothing : this.button('moreSources', busy, {type:'more-shopping-sources'})}
        </section>`}
      `}
    </section>`;
  }
}

registerButton();
registerField();
registerSelect();
registerTextArea();
customElements.define('domus-shopping-list', DomusShoppingList);

declare global {
  interface HTMLElementTagNameMap {'domus-shopping-list': DomusShoppingList;}
}
