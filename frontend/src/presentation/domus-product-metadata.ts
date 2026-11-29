import {LitElement, css, html, nothing} from 'lit';
import type {PropertyValues} from 'lit';
import {registerButton} from '@vypdev/ha-ui/button';
import {buttonState} from '@vypdev/ha-ui/button-contracts';
import {registerField} from '@vypdev/ha-ui/field';
import {fieldValueDetail, textFieldState} from '@vypdev/ha-ui/field-contracts';
import {registerTextArea} from '@vypdev/ha-ui/textarea';
import {textAreaState, textAreaValueDetail} from '@vypdev/ha-ui/textarea-contracts';
import {registerFeedback} from '@vypdev/ha-ui/feedback';
import {feedbackState} from '@vypdev/ha-ui/feedback-contracts';
import {ProductMetadataController} from '../application/product-metadata-controller';
import type {InventoryState} from '../application/inventory-controller';
import type {ProductMetadataCommand} from '../domain/product-metadata';
import {inventoryMessage} from './inventory-messages';
import type {InventoryMessage} from './inventory-messages';
import type {Language} from './messages';

interface MetadataOwner {readonly scope: string; readonly product: string;}
type MetadataIntent = {readonly type:'metadata'; readonly productId:string}
  | {readonly type:'submit'; readonly command:ProductMetadataCommand};

export class DomusProductMetadata extends LitElement {
  static properties = {view:{attribute:false}, language:{attribute:false}};
  static styles = css`
    :host {display:block;min-width:0}
    section, form {display:grid;gap:12px;min-width:0}
    section {border:1px solid var(--line);border-radius:8px;padding:16px;scroll-margin-block-start:68px}
    header, .actions {display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    h3,h4,p {margin:0;overflow-wrap:anywhere}
    .current-values {display:grid;gap:8px;padding:12px;border:1px solid var(--line);border-radius:8px}
    dl {display:grid;gap:6px;margin:0;min-width:0} dt {font-weight:650}
    dd {margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
    vyp-ha-field, vyp-ha-textarea {min-width:0;--vyp-ha-danger:var(--warning);
      --vyp-ha-font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    vyp-ha-button {max-width:100%;min-width:0}
    :focus-visible {outline:3px solid var(--accent);outline-offset:3px}
  `;
  declare view: InventoryState | null;
  declare language: Language;
  private readonly form = new ProductMetadataController();
  private focusVersion = 0;
  private focusRequest: {selector: string; scope: string; product: string} | null = null;
  private readonly retireFocus = (): void => {this.focusRequest=null; this.focusVersion++;};
  private readonly focusEvents = ['focusin','keydown','pointerdown','input'] as const;

  constructor() {super(); this.view=null; this.language='en';}

  connectedCallback(): void {
    super.connectedCallback();
    for (const event of this.focusEvents) this.ownerDocument.addEventListener(event, this.retireFocus, true);
  }

  disconnectedCallback(): void {
    for (const event of this.focusEvents) this.ownerDocument.removeEventListener(event, this.retireFocus, true);
    this.retireFocus(); super.disconnectedCallback();
  }

  private text(key: InventoryMessage): string {return inventoryMessage(key, this.language);}
  private intent(detail: MetadataIntent): void {
    this.dispatchEvent(new CustomEvent('domus-inventory-intent', {detail, bubbles:true, composed:true}));
  }
  private owns(owner: MetadataOwner): boolean {
    return this.view?.scope.key === owner.scope && this.view.metadata?.productId === owner.product;
  }
  private focusAfterUpdate(selector: string, owner: MetadataOwner): void {
    this.focusVersion++;
    this.focusRequest = {selector, ...owner};
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('view')) return;
    const previous = changed.get('view');
    if (previous?.scope.key !== this.view?.scope.key) this.retireFocus();
    this.form.bind(this.view);
    if (previous?.metadata?.productId !== this.view?.metadata?.productId) {
      this.retireFocus();
      if (this.view?.metadata) this.focusAfterUpdate('.metadata-heading',
        {scope:this.view.scope.key, product:this.view.metadata.productId});
    }
  }

  protected updated(): void {
    if (this.focusRequest === null || this.view?.busy) return;
    const request = this.focusRequest, version = this.focusVersion;
    this.focusRequest = null;
    void this.updateComplete.then(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))).then(() => {
      if (this.view?.scope.key !== request.scope || this.view.metadata?.productId !== request.product
          || this.focusVersion !== version || !this.ownerDocument.hasFocus()) return;
      this.renderRoot.querySelector<HTMLElement>(request.selector)?.focus();
    });
  }

  private edit(field: 'brand' | 'description', event: CustomEvent<unknown>, owner: MetadataOwner): void {
    if (!this.owns(owner)) return;
    this.form.bind(this.view);
    try {
      const detail = field === 'brand' ? fieldValueDetail(event.detail) : textAreaValueDetail(event.detail);
      this.form.edit(field, detail.value);
      this.requestUpdate();
    } catch {return;}
  }

  private submit(event: Event, owner: MetadataOwner): void {
    event.preventDefault();
    if (!this.owns(owner)) return;
    this.form.bind(this.view);
    const command = this.form.prepare();
    this.requestUpdate();
    if (command) this.intent({type:'submit', command});
    else if (this.form.draft?.error) this.focusAfterUpdate('#product-metadata-' + this.form.draft.error, owner);
  }

  private refresh(review: boolean, owner: MetadataOwner): void {
    if (!this.owns(owner)) return;
    this.form.bind(this.view);
    const selected = this.view!.metadata!;
    if (review && !this.form.requestReview()) return;
    this.intent({type:'metadata', productId:selected.productId});
  }

  protected render() {
    const view = this.view, selected = view?.metadata;
    if (!selected) return nothing;
    const current = selected.current, draft = this.form.draft;
    const productName = current?.productName
      ?? view!.report?.products.find(product => product.id === selected.productId)?.name
      ?? draft?.baseline.productName;
    const owner: MetadataOwner = {scope:view!.scope.key, product:selected.productId};
    const blocked = view!.busy || view!.pending;
    const canEdit = this.form.canEditDraft;
    return html`<section aria-labelledby="product-metadata-heading" aria-busy=${selected.loading ? 'true' : 'false'}>
      <header><h3 id="product-metadata-heading" class="metadata-heading" tabindex="-1">${this.text('productDetails')}</h3><slot></slot></header>
      ${productName === undefined ? nothing : html`<h4>${productName}</h4>`}
      ${selected.loading ? html`<p role="status">${this.text('loadingProductDetails')}</p>` : nothing}
      ${selected.unavailable ? html`<vyp-ha-feedback .state=${feedbackState({kind:'notice', tone:'warning',
        message:this.text('productDetailsUnavailable')})}></vyp-ha-feedback>` : nothing}
      <div class="actions"><vyp-ha-button .state=${buttonState({label:this.text('refreshProductDetails'), variant:'outlined'})}
        ?disabled=${view!.busy} @ha-press-request=${() => this.refresh(false, owner)}></vyp-ha-button></div>
      ${draft?.conflict ? html`<vyp-ha-feedback .state=${feedbackState({kind:'notice', tone:'warning',
        message:this.text('productMetadataConflict')})}></vyp-ha-feedback>` : nothing}
      ${draft?.conflict && current ? html`<div class="current-values"><h4>${this.text('currentProductMetadata')}</h4>
        <dl><dt>${this.text('productBrand')}</dt><dd>${current.brand || this.text('metadataNotSet')}</dd>
          <dt>${this.text('productDescription')}</dt><dd>${current.description || this.text('metadataNotSet')}</dd></dl>
        <vyp-ha-button .state=${buttonState({label:this.text('reviewProductMetadata'), variant:'outlined'})}
          ?disabled=${blocked || !this.form.editable} @ha-press-request=${() => this.refresh(true, owner)}></vyp-ha-button>
      </div>` : nothing}
      ${draft === null ? nothing : html`
        ${current === null ? html`<p>${this.text('retainedProductMetadataDraft')}</p>` : nothing}
        ${!canEdit ? html`<p>${this.text('productDetailsReadOnly')}</p>` : nothing}
        <form @submit=${(event: Event) => this.submit(event, owner)}>
          <vyp-ha-field id="product-metadata-brand" .name=${'brand'} .value=${draft.brand} .defaultValue=${draft.baseline.brand}
            .state=${textFieldState({label:this.text('productBrand'), description:this.text('productBrandHelp'),
              readOnly:!canEdit, error:draft.error === 'brand' ? this.text('invalid_product_brand') : ''})}
            @ha-value-request=${(event: CustomEvent<unknown>) => this.edit('brand', event, owner)}></vyp-ha-field>
          <vyp-ha-textarea id="product-metadata-description" .name=${'description'} .value=${draft.description}
            .defaultValue=${draft.baseline.description} .state=${textAreaState({label:this.text('productDescription'),
              description:this.text('productDescriptionHelp'), rows:4, readOnly:!canEdit,
              error:draft.error === 'description' ? this.text('invalid_product_description') : ''})}
            @ha-value-request=${(event: CustomEvent<unknown>) => this.edit('description', event, owner)}></vyp-ha-textarea>
          ${canEdit ? html`<div class="actions"><vyp-ha-button type="submit"
            .state=${buttonState({label:this.text('saveProductMetadata'), variant:'primary'})}
            ?disabled=${!this.form.canSave}></vyp-ha-button></div>` : nothing}
        </form>`}
    </section>`;
  }
}

registerButton(); registerField(); registerTextArea(); registerFeedback();
customElements.define('domus-product-metadata', DomusProductMetadata);
declare global {interface HTMLElementTagNameMap {'domus-product-metadata': DomusProductMetadata;}}
