import {LitElement, css, html, nothing} from 'lit';
import type {PropertyValues} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {registerButton} from '@vypdev/ha-ui/button';
import {buttonState} from '@vypdev/ha-ui/button-contracts';
import {registerCard} from '@vypdev/ha-ui/card';
import {cardState} from '@vypdev/ha-ui/card-contracts';
import {registerField} from '@vypdev/ha-ui/field';
import type {FieldValueEvent} from '@vypdev/ha-ui/field';
import {textFieldState} from '@vypdev/ha-ui/field-contracts';
import {registerSelect} from '@vypdev/ha-ui/select';
import type {SelectValueEvent} from '@vypdev/ha-ui/select';
import {selectState, selectValueDetail} from '@vypdev/ha-ui/select-contracts';
import type {InventoryState} from '../application/inventory-controller';
import {SHOPPING_INPUT_UNITS, STOCK_REASON_LIMIT, intakeQuantity, shoppingInputUnit, shoppingQuantity, stockUnits} from '../domain/inventory';
import type {BaseUnit, InventoryCommand, PhysicalReceipt, ProductStock, Purchase, PurchaseReceipts, PurchaseSession, ShoppingInputUnit} from '../domain/inventory';
import {taskText} from '../domain/tasks';
import {inventoryMessage, inventoryUnitMessage} from './inventory-messages';
import type {InventoryMessage} from './inventory-messages';
import {instant} from './messages';
import type {Language} from './messages';
import './domus-shopping-list';

export type ShoppingIntent = {readonly type: 'purchases' | 'more-purchases' | 'more-purchase-receipts'
    | 'purchase-sessions' | 'more-purchase-sessions'}
  | {readonly type: 'purchase-receipts'; readonly purchaseId: string}
  | {readonly type: 'purchase-session'; readonly sessionId: string}
  | {readonly type: 'submit'; readonly command: InventoryCommand};

const RECEIPT_ACTIONS = {
  'shopping.void-receipt': {summary:'voidReceipt', confirm:'confirmVoid', amount:'voidAmount', form:'receipt-void-form'},
  'shopping.correct-posted-receipt': {summary:'correctPostedReceipt', confirm:'confirmPostedCorrection',
    amount:'postedCorrectionAmount', form:'posted-receipt-correction-form'},
  'shopping.return-receipt': {summary:'returnReceipt', confirm:'confirmReturn', amount:'returnAmount', form:'receipt-return-form'},
} as const;

export class DomusShopping extends LitElement {
  static properties = {view:{attribute:false}, language:{attribute:false}, selected:{state:true},
    purchaseError:{state:true}, purchaseUnit:{state:true}, arrivalError:{state:true}, cancelError:{state:true}, receiptError:{state:true}};

  static styles = css`
    vyp-ha-field, vyp-ha-select {--vyp-ha-danger:var(--warning);--vyp-ha-font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    .shopping, form, label, li {display:grid;gap:8px}
    ol {display:grid;gap:12px;margin:0;padding:0;list-style:none}
    li + li {padding-block-start:8px;border-block-start:1px solid var(--line)}
    h4, h5, p, dl {margin:0} dl {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
    dd {margin:0} dt {font-weight:650}
    input,select {font:inherit;color:inherit;background:var(--surface);padding:8px;border:1px solid var(--line);
      border-radius:8px;min-width:0}
    li,code,.session-store {overflow-wrap:anywhere}
    :focus-visible {outline:3px solid var(--accent);outline-offset:3px}
  `;

  declare view: InventoryState;
  declare language: Language;
  private declare selected: string;
  private declare purchaseError: 'invalidName' | 'invalidQuantity' | 'invalid_inventory_unit' | null;
  private declare purchaseUnit: ShoppingInputUnit;
  private purchaseRevision = 0;
  private purchaseSubmission: {scope: string; form: HTMLFormElement; revision: number; fingerprint: string} | null = null;
  private declare cancelError: boolean;
  private declare receiptError: string | null;
  private declare arrivalError: 'invalidQuantity' | 'shopping_receipt_exceeds_purchase' | null;

  constructor() {
    super();
    this.selected = '';
    this.purchaseError = null;
    this.purchaseUnit = 'piece';
    this.arrivalError = null;
    this.cancelError = false;
    this.receiptError = null;
  }

  protected updated(changed: PropertyValues<this>): void {
    if (!changed.has('view')) return;
    const previous = changed.get('view'), {result, purchaseReceipts, purchaseSession} = this.view;
    if (purchaseSession && purchaseSession.session.id !== previous?.purchaseSession?.session.id)
      this.renderRoot.querySelector<HTMLElement>('#purchase-session-title')?.focus();
    if (purchaseReceipts && purchaseReceipts.purchase.id !== previous?.purchaseReceipts?.purchase.id) {
      this.arrivalError = null;
      this.cancelError = false;
      this.receiptError = null;
      this.renderRoot.querySelector<HTMLElement>('#purchase-receipts-title')?.focus();
      this.renderRoot.querySelector<HTMLFormElement>('#arrival-form')?.reset();
      this.renderRoot.querySelector<HTMLFormElement>('#cancel-form')?.reset();
      const confirmation = this.renderRoot.querySelector<HTMLDetailsElement>('#cancel-confirmation');
      if (confirmation) confirmation.open = false;
    }
    const purchaseResult = (result?.kind === 'rejected' ? result.command.action : result?.shoppingAction) === 'shopping.purchase';
    if (purchaseResult && result !== previous?.result) {
      const submitted = this.purchaseSubmission;
      this.purchaseSubmission = null;
      const form = this.renderRoot.querySelector<HTMLFormElement>('#purchase-form');
      if (result?.kind === 'committed' && submitted !== null && submitted.scope === this.view.scope.key
          && submitted.form === form && submitted.revision === this.purchaseRevision
          && submitted.fingerprint === this.purchaseFingerprint(form)) {
        this.selected = '';
        this.purchaseUnit = 'piece';
        this.purchaseError = null;
        form.reset();
      }
    }
    if (result?.kind === 'committed' && result !== previous?.result) {
      if (result.shoppingAction === 'shopping.receive')
        this.renderRoot.querySelector<HTMLFormElement>('#arrival-form')?.reset();
    }
  }

  private text(key: InventoryMessage): string {return inventoryMessage(key, this.language);}

  private purchaseFingerprint(form: HTMLFormElement): string {
    return JSON.stringify([this.selected, this.purchaseUnit,
      form.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('vyp-ha-field[name="name"]')?.value ?? null,
      form.querySelector<HTMLInputElement>('input[name="quantity"]')!.value]);
  }
  private amount(quantity: string, unit: BaseUnit): string {
    return (this.language === 'es' ? quantity.replace('.', ',') : quantity) + ' ' + this.text(inventoryUnitMessage(unit, quantity));
  }
  private intent(detail: ShoppingIntent): void {
    this.dispatchEvent(new CustomEvent('domus-inventory-intent', {detail, bubbles:true, composed:true}));
  }
  private button(key: InventoryMessage, blocked: boolean, detail?: ShoppingIntent) {
    return html`<vyp-ha-button type=${detail ? 'button' : 'submit'}
      .state=${buttonState({label:this.text(key), variant:detail ? 'outlined' : 'primary'})} ?disabled=${blocked}
      @ha-press-request=${detail ? () => this.intent(detail) : nothing}></vyp-ha-button>`;
  }

  private purchaseForm(products: readonly ProductStock[], blocked: boolean) {
    const product = products.find(item => item.id === this.selected);
    const scale = product?.unit ?? this.purchaseUnit;
    return html`<form id="purchase-form" novalidate @input=${() => {this.purchaseRevision++;}}
      @submit=${(event: SubmitEvent) => {
      event.preventDefault();
      if (blocked) return;
      const fields = new FormData(event.currentTarget as HTMLFormElement);
      const amount = shoppingQuantity(String(fields.get('quantity')), scale);
      if (amount === null) {
        this.purchaseError = 'invalidQuantity';
        this.renderRoot.querySelector<HTMLInputElement>('#purchase-form input[name="quantity"]')?.focus();
        return;
      }
      let name: string | null = null;
      if (product === undefined) {
        try {name = taskText(fields.get('name'), 160, true);}
        catch {this.purchaseError = 'invalidName'; return;}
      }
      this.purchaseError = null;
      const form = event.currentTarget as HTMLFormElement;
      this.purchaseSubmission = {scope:this.view.scope.key, form, revision:this.purchaseRevision,
        fingerprint:this.purchaseFingerprint(form)};
      this.intent({type:'submit',command:{action:'shopping.purchase',product_id:product?.id ?? null,name,
        quantity:amount.quantity,base_unit:amount.unit}});
    }}>
      <label>${this.text('shoppingItem')}<select .value=${this.selected} ?disabled=${blocked}
        @change=${(event: Event) => {this.selected = (event.target as HTMLSelectElement).value; this.purchaseError = null; this.purchaseRevision++;}}>
        <option value="">${this.text('freeItem')}</option>
        ${products.map(item => html`<option value=${item.id} ?disabled=${item.outstandingPurchase !== '0'}>${item.name}</option>`)}
      </select></label>
      ${product === undefined
        ? html`<vyp-ha-field name="name" ?disabled=${blocked}
            .state=${textFieldState({label:this.text('freeItemName'), required:true,
              requiredMessage:this.text('invalidName'), error:this.purchaseError === 'invalidName' ? this.text('invalidName') : ''})}
            @ha-value-request=${(event: FieldValueEvent) => {
              if (blocked && event.detail.reason !== 'reset') return;
              (event.currentTarget as HTMLElementTagNameMap['vyp-ha-field']).value = event.detail.value;
              this.purchaseRevision++;
              if (this.purchaseError === 'invalidName') this.purchaseError = null;
            }}></vyp-ha-field>`
        : html`<p>${this.text('shoppingNeeded')} · ${this.amount(product.shoppingNeeded, product.unit)}</p>`}
      ${product === undefined ? html`<vyp-ha-select id="purchase-input-unit" .name=${'input_unit'}
        .value=${this.purchaseUnit} .defaultValue=${'piece'} ?disabled=${blocked}
        .state=${selectState({label:this.text('shoppingInputUnit'), clearable:false,
          options:SHOPPING_INPUT_UNITS.map(value => ({value,label:this.text(value)})),
          error:this.purchaseError === 'invalid_inventory_unit' ? this.text('invalid_inventory_unit') : ''})}
        @ha-select-request=${(event: SelectValueEvent) => {
          if (blocked) return;
          try {this.purchaseUnit = shoppingInputUnit(selectValueDetail(event.detail).value);}
          catch {this.purchaseError = 'invalid_inventory_unit'; return;}
          this.purchaseRevision++;
          this.purchaseError = null;
        }}></vyp-ha-select>` : html`<p>${this.text('unit')} · ${this.text(product.unit)}. ${this.text('fixedShoppingUnit')}</p>`}
      <label>${this.text('purchaseQuantity')}<input name="quantity" required maxlength="22"
        inputmode=${scale === 'piece' ? 'numeric' : 'decimal'} ?disabled=${blocked}
        aria-invalid=${this.purchaseError === 'invalidQuantity'}
        aria-describedby=${'purchase-quantity-help' + (this.purchaseError === 'invalidQuantity' ? ' purchase-error' : '')}></label>
      <p id="purchase-quantity-help">${this.text('shoppingAmountHelp')}</p>
      ${this.purchaseError === 'invalidQuantity' ? html`<p role="alert" id="purchase-error">${this.text('shoppingInvalidQuantity')}</p>` : nothing}
      ${this.button('recordPurchase', blocked)}
    </form>`;
  }

  private facts(purchase: Purchase) {
    return html`<dl>${(['purchased', 'received', 'remaining', 'pendingStock'] as const).map(key =>
      html`<dt>${this.text(key)}</dt><dd>${this.amount(purchase[key], purchase.unit)}</dd>`)}
      ${purchase.cancelled === '0' ? nothing : html`<dt>${this.text('cancelled')}</dt>
        <dd>${this.amount(purchase.cancelled, purchase.unit)}</dd>`}</dl>
      <p>${purchase.authorAlias ?? purchase.memberId} · ${instant(Number(purchase.createdAt), this.language)}</p>`;
  }

  private arrivalForm(purchase: Purchase, blocked: boolean) {
    return html`<form id="arrival-form" novalidate @submit=${(event: SubmitEvent) => {
      event.preventDefault();
      if (blocked) return;
      const fields = new FormData(event.currentTarget as HTMLFormElement);
      const quantity = intakeQuantity(String(fields.get('quantity')), purchase.unit);
      if (quantity === null) {this.arrivalError = 'invalidQuantity'; return;}
      if (stockUnits(quantity) > stockUnits(purchase.remaining)) {
        this.arrivalError = 'shopping_receipt_exceeds_purchase'; return;
      }
      this.arrivalError = null;
      this.intent({type:'submit',command:{action:'shopping.receive',purchase_id:purchase.id,
        quantity,expected_revision:purchase.revision}});
    }}>
      <label>${this.text('arrivalQuantity')}<input name="quantity" required maxlength="19"
        inputmode=${purchase.unit === 'piece' ? 'numeric' : 'decimal'} ?disabled=${blocked}
        aria-invalid=${this.arrivalError !== null}
        aria-describedby=${'arrival-unit' + (this.arrivalError === null ? '' : ' arrival-error')}></label>
      <p id="arrival-unit">${this.text('unit')} · ${this.text(purchase.unit)}</p>
      ${this.arrivalError === null ? nothing : html`<p role="alert" id="arrival-error">${this.text(this.arrivalError)}</p>`}
      ${this.button('recordArrival', blocked)}
    </form>`;
  }

  private cancellationForm(purchase: Purchase, blocked: boolean) {
    return html`<details id="cancel-confirmation"><summary>${this.text('cancelBalance')}</summary>
      <form id="cancel-form" novalidate @submit=${(event: SubmitEvent) => {
        event.preventDefault();
        if (blocked) return;
        const fields = new FormData(event.currentTarget as HTMLFormElement);
        let reason: string;
        try {reason = taskText(fields.get('reason'), STOCK_REASON_LIMIT, true);}
        catch {this.cancelError = true; return;}
        this.cancelError = false;
        this.intent({type:'submit', command:{action:'shopping.cancel-balance', purchase_id:purchase.id,
          reason, expected_revision:purchase.revision}});
      }}>
        <p>${this.text('cancellationAmount')} · <strong>${this.amount(purchase.remaining, purchase.unit)}</strong></p>
        <vyp-ha-field name="reason" ?disabled=${blocked}
          .state=${textFieldState({label:this.text('reason'), required:true,
            requiredMessage:this.text('invalid_inventory_reason'), error:this.cancelError ? this.text('invalid_inventory_reason') : ''})}
          @ha-value-request=${(event: FieldValueEvent) => {
            if (blocked && event.detail.reason !== 'reset') return;
            (event.currentTarget as HTMLElementTagNameMap['vyp-ha-field']).value = event.detail.value;
            this.cancelError = false;
          }}></vyp-ha-field>
        ${this.button('confirmCancellation', blocked)}
      </form>
    </details>`;
  }

  private receiptActionForm(entry: PhysicalReceipt, purchase: Purchase, blocked: boolean,
    action: keyof typeof RECEIPT_ACTIONS) {
    const labels = RECEIPT_ACTIONS[action];
    const errorId = labels.form + '-' + entry.id;
    const invalid = this.receiptError === errorId;
    return html`<details><summary>${this.text(labels.summary)}</summary>
      <form class=${labels.form} novalidate @submit=${(event: SubmitEvent) => {
        event.preventDefault();
        if (blocked) return;
        const fields = new FormData(event.currentTarget as HTMLFormElement);
        let reason: string;
        try {reason = taskText(fields.get('reason'), STOCK_REASON_LIMIT, true);}
        catch {this.receiptError = errorId; return;}
        this.receiptError = null;
        this.intent({type:'submit', command:{action, purchase_id:purchase.id,
          receipt_id:entry.id, reason, expected_revision:purchase.revision}});
      }}>
        <p>${this.text(labels.amount)} · <strong>${this.amount(entry.quantity, purchase.unit)}</strong></p>
        <vyp-ha-field name="reason" ?disabled=${blocked}
          .state=${textFieldState({label:this.text('reason'), required:true,
            requiredMessage:this.text('invalid_inventory_reason'), error:invalid ? this.text('invalid_inventory_reason') : ''})}
          @ha-value-request=${(event: FieldValueEvent) => {
            if (blocked && event.detail.reason !== 'reset') return;
            (event.currentTarget as HTMLElementTagNameMap['vyp-ha-field']).value = event.detail.value;
            this.receiptError = null;
          }}></vyp-ha-field>
        ${this.button(labels.confirm, blocked)}
      </form>
    </details>`;
  }

  private physicalReceipt(entry: PhysicalReceipt, purchase: Purchase, mayShop: boolean, mayPost: boolean, blocked: boolean) {
    const tracked = purchase.productId !== null;
    const pending = tracked && entry.movementId === null && entry.voided === null;
    const correction = entry.correction;
    const returned = entry.returned;
    const canCorrectPosting = tracked && entry.movementId !== null && correction === null && returned === null && mayPost;
    const status = returned !== null ? 'receiptReturned' : correction !== null ? correction.legacy ? 'legacyReceiptReversal' : 'postedReceiptCorrected'
      : entry.voided !== null ? 'voidedReceipt' : pending ? 'awaitingPosting' : tracked ? 'posted' : 'untrackedReceived';
    const annotation = returned ?? correction ?? entry.voided;
    return html`<li>
      <p><strong>${this.amount(entry.quantity, purchase.unit)}</strong> ·
        ${entry.authorAlias ?? entry.memberId} · ${instant(Number(entry.createdAt), this.language)}</p>
      <p>${this.text(status)}</p>
      ${annotation === null ? nothing : html`
        <p>${annotation.authorAlias ?? annotation.memberId} · ${instant(Number(annotation.createdAt), this.language)}</p>
        <dl><dt>${this.text('reason')}</dt><dd>${annotation.reason}</dd></dl>`}
      <details><summary>${this.text('receipt')}</summary><code>${entry.id}</code>
        ${entry.movementId === null ? nothing : html`<p>${this.text('movement')} <code>${entry.movementId}</code></p>`}
        ${correction === null ? nothing : html`<p>${this.text('correctedBy')} <code>${correction.movementId}</code></p>`}
        ${returned === null ? nothing : html`<p>${this.text('returnLink')} <code>${returned.movementId}</code></p>`}
      </details>
      ${mayShop && purchase.cancelled === '0' && (pending || canCorrectPosting)
        ? html`${this.receiptActionForm(entry, purchase, blocked,
          pending ? 'shopping.void-receipt' : 'shopping.correct-posted-receipt')}
          ${canCorrectPosting && purchase.remaining === '0' && purchase.pendingStock === '0'
            ? this.receiptActionForm(entry, purchase, blocked, 'shopping.return-receipt') : nothing}` : nothing}
      ${pending && mayPost ? this.button('postToPantry', blocked,
        {type:'submit',command:{action:'shopping.post-receipt',purchase_id:purchase.id,receipt_id:entry.id}}) : nothing}
    </li>`;
  }

  private detail(page: PurchaseReceipts, mayShop: boolean, mayPost: boolean, blocked: boolean, busy: boolean) {
    const {purchase, items, cursor, cancellation} = page;
    return html`<section class="shopping" aria-labelledby="purchase-receipts-title">
      <h4 id="purchase-receipts-title" tabindex="-1">${this.text('physicalReceipts')} · ${purchase.name}</h4>
      ${this.facts(purchase)}
      ${mayShop && purchase.remaining !== '0'
        ? html`${this.arrivalForm(purchase, blocked)}${this.cancellationForm(purchase, blocked)}` : nothing}
      ${cancellation === null ? nothing : html`<div class="shopping">
        <h5>${this.text('balanceCancellation')}</h5>
        <p>${cancellation.authorAlias ?? cancellation.memberId} · ${instant(Number(cancellation.createdAt), this.language)}</p>
        <dl><dt>${this.text('reason')}</dt><dd>${cancellation.reason}</dd></dl>
      </div>`}
      ${items.length === 0 ? html`<p>${this.text('emptyReceipts')}</p>`
        : html`<ol>${repeat(items, entry => entry.id, entry => this.physicalReceipt(entry, purchase, mayShop, mayPost, blocked))}</ol>`}
      ${cursor === null ? nothing : this.button('olderReceipts', busy, {type:'more-purchase-receipts'})}
    </section>`;
  }

  private sessionLabel(session: PurchaseSession): string {
    return (session.authorAlias ?? session.memberId) + ' · ' + instant(Number(session.createdAt), this.language);
  }

  private sessionStore(session: PurchaseSession) {
    return session.storeName === null ? nothing
      : html`<p class="session-store">${this.text('sessionStore')} · ${session.storeName}</p>`;
  }

  private sessionHistory(busy: boolean) {
    const {purchaseSessions, purchaseSession, result} = this.view;
    const recent = result?.kind === 'committed' ? result.sessionId : undefined;
    return html`<section class="shopping" aria-labelledby="session-history-title">
      <h4 id="session-history-title">${this.text('sessionHistory')}</h4>
      ${recent ? this.button('showRecordedSession', busy, {type:'purchase-session',sessionId:recent}) : nothing}
      ${purchaseSessions == null ? this.button('showSessions', busy, {type:'purchase-sessions'}) : html`
        ${purchaseSessions.items.length === 0 ? html`<p>${this.text('emptySessions')}</p>` : html`<ol>
          ${purchaseSessions.items.map(session => html`<li><strong>${this.sessionLabel(session)}</strong>
            ${this.sessionStore(session)}
            ${this.button('showSessionItems', busy, {type:'purchase-session',sessionId:session.id})}</li>`)}
        </ol>`}
        ${purchaseSessions.cursor === null ? nothing : this.button('moreSessions', busy, {type:'more-purchase-sessions'})}
      `}
      ${purchaseSession == null ? nothing : html`<section class="shopping" aria-labelledby="purchase-session-title">
        <h5 id="purchase-session-title" tabindex="-1">${this.text('sessionItems')} · ${this.sessionLabel(purchaseSession.session)}</h5>
        ${this.sessionStore(purchaseSession.session)}
        <ol>${purchaseSession.items.map(item => html`<li><strong>${item.name}</strong>${this.facts(item)}
          ${this.button('showReceipts', busy, {type:'purchase-receipts',purchaseId:item.id})}</li>`)}</ol>
      </section>`}
    </section>`;
  }

  protected render() {
    const {report, purchases, purchaseReceipts, pending, scope} = this.view;
    const busy = this.view.busy || this.view.retainedReport != null;
    const blocked = busy || pending || scope.readOnly;
    const mayShop = report!.mayShop && !scope.readOnly;
    const mayPost = report!.mayManage && !scope.readOnly;
    return html`<vyp-ha-card .state=${cardState({title:this.text('shoppingWorkflow'), headingLevel:3})}>
      <div class="shopping">
      <domus-shopping-list .view=${this.view} .language=${this.language}></domus-shopping-list>
      ${this.sessionHistory(busy)}
      ${purchases == null ? this.button('showPurchases', busy, {type:'purchases'}) : html`
        ${mayShop ? this.purchaseForm(report!.products, blocked) : nothing}
        ${purchases.items.length === 0 ? html`<p>${this.text('emptyPurchases')}</p>` : html`<ol>
          ${purchases.items.map(purchase => html`<li><strong>${purchase.name}</strong>${this.facts(purchase)}
            ${this.button('showReceipts', busy, {type:'purchase-receipts',purchaseId:purchase.id})}
          </li>`)}
        </ol>`}
        ${purchases.cursor === null ? nothing : this.button('olderPurchases', busy, {type:'more-purchases'})}
      `}
      ${purchaseReceipts == null ? nothing : this.detail(purchaseReceipts, mayShop, mayPost, blocked, busy)}
      </div>
    </vyp-ha-card>`;
  }
}

registerButton();
registerCard();
registerField();
registerSelect();
customElements.define('domus-shopping', DomusShopping);

declare global {
  interface HTMLElementTagNameMap {'domus-shopping': DomusShopping;}
}
