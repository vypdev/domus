import {LitElement, css, html, nothing} from 'lit';
import type {PropertyValues} from 'lit';
import {registerButton} from '@vypdev/ha-ui/button';
import {buttonState} from '@vypdev/ha-ui/button-contracts';
import {registerField} from '@vypdev/ha-ui/field';
import type {FieldValueEvent} from '@vypdev/ha-ui/field';
import {textFieldState} from '@vypdev/ha-ui/field-contracts';
import {registerSelect} from '@vypdev/ha-ui/select';
import type {SelectValueEvent} from '@vypdev/ha-ui/select';
import {selectState, selectValueDetail} from '@vypdev/ha-ui/select-contracts';
import type {InventoryState} from '../application/inventory-controller';
import type {InventoryCommand} from '../domain/inventory';
import {shoppingListLabel} from '../domain/shopping-lists';
import type {NamedShoppingList} from '../domain/shopping-lists';
import type {InventoryIntent} from './domus-inventory';
import {inventoryMessage} from './inventory-messages';
import type {InventoryMessage} from './inventory-messages';
import type {Language} from './messages';
import {shoppingListOptions, shoppingSelectorDisabled} from './shopping-list-options';

const ALL_LISTS = '@all';
type ListCommand = Extract<InventoryCommand, {action:'shopping.create-list' | 'shopping.rename-list'}>;
interface Editor {
  readonly baseline: NamedShoppingList | null;
  readonly label: string;
}

export class DomusNamedShoppingLists extends LitElement {
  static properties = {view:{attribute:false}, language:{attribute:false}, editor:{state:true}, error:{state:true}};
  static styles = css`
    :host, form {display:grid;min-width:0;gap:8px}
    .actions {display:flex;flex-wrap:wrap;gap:8px}
    p {margin:0;overflow-wrap:anywhere;white-space:pre-wrap}
    vyp-ha-field, vyp-ha-select {min-width:0;--vyp-ha-danger:var(--warning)}
  `;
  declare view: InventoryState;
  declare language: Language;
  private declare editor: Editor | null;
  private declare error: InventoryMessage | null;
  private submitted: {editor: Editor; command: ListCommand} | null = null;

  constructor() {
    super();
    this.editor = null;
    this.error = null;
  }

  private text(key: InventoryMessage): string {return inventoryMessage(key, this.language);}

  private intent(detail: InventoryIntent): void {
    this.dispatchEvent(new CustomEvent('domus-inventory-intent', {detail, bubbles:true, composed:true}));
  }

  private action(label: InventoryMessage, disabled: boolean, activate: () => void) {
    return html`<vyp-ha-button .state=${buttonState({label:this.text(label), variant:'outlined'})}
      ?disabled=${disabled} @ha-press-request=${activate}></vyp-ha-button>`;
  }

  private begin(baseline: NamedShoppingList | null): void {
    const editor = {baseline, label:baseline?.label ?? ''};
    this.editor = editor;
    this.error = null;
    void this.focusEditor(editor);
  }

  private async focusEditor(editor: Editor): Promise<void> {
    const previous = this.shadowRoot?.activeElement;
    const previousDocumentFocus = this.ownerDocument.activeElement;
    await this.updateComplete;
    const field = this.renderRoot.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('vyp-ha-field');
    await field?.updateComplete;
    const active = this.shadowRoot?.activeElement;
    const sameFocus = active === previous && this.ownerDocument.activeElement === previousDocumentFocus;
    const removedTrigger = previous && !previous.isConnected && this.ownerDocument.activeElement === this.ownerDocument.body;
    if (this.isConnected && this.editor === editor && (sameFocus || removedTrigger)) field?.focus();
  }

  protected updated(changed: PropertyValues<this>): void {
    const result = this.view.result, submitted = this.submitted;
    if (!changed.has('view') || result === changed.get('view')?.result || result === null || submitted === null) return;
    const action = result.kind === 'rejected' ? result.command.action : result.shoppingAction;
    if (action !== submitted.command.action) return;
    this.submitted = null;
    if (this.editor !== submitted.editor) return;
    if (result.kind === 'committed') {
      this.editor = null;
      this.error = null;
    } else if (result.kind === 'rejected') {
      if (result.reason === 'shopping_list_duplicate' || result.reason === 'invalid_shopping_list_label') {
        this.error = result.reason;
        if (this.shadowRoot?.activeElement) void this.focusEditor(submitted.editor);
      }
    }
  }

  private editForm(editor: Editor, blocked: boolean) {
    const baseline = editor.baseline, current = this.view.selectedList;
    const relevant = baseline === null || current?.id === baseline.id;
    const changed = baseline !== null && current?.id === baseline.id
      && (current.revision !== baseline.revision || current.label !== baseline.label);
    let valid = false;
    try {shoppingListLabel(editor.label); valid = editor.label !== baseline?.label;} catch { /* Field holds the literal draft. */ }
    const saveDisabled = blocked || !relevant || changed || !valid;
    return html`<form novalidate @submit=${(event: SubmitEvent) => {
      event.preventDefault();
      if (saveDisabled) return;
      const command: ListCommand = baseline === null ? {action:'shopping.create-list', label:editor.label}
        : {action:'shopping.rename-list', list_id:baseline.id, expected_revision:baseline.revision,
          expected_label:baseline.label, label:editor.label};
      this.submitted = {editor, command};
      this.intent({type:'submit', command});
    }}>
      ${baseline === null ? nothing : html`<p>${this.text('shoppingRenameList')} · ${baseline.label}</p>`}
      <vyp-ha-field .value=${editor.label} ?disabled=${blocked}
        .state=${textFieldState({label:this.text('shoppingListName'), required:true,
          requiredMessage:this.text('invalid_shopping_list_label'), error:this.error === null ? '' : this.text(this.error)})}
        @ha-value-request=${(event: FieldValueEvent) => {
          if (blocked) return;
          this.editor = {...editor, label:event.detail.value};
          this.error = null;
          if (event.detail.value !== '') {
            try {shoppingListLabel(event.detail.value);} catch {this.error = 'invalid_shopping_list_label';}
          }
        }}></vyp-ha-field>
      ${changed ? html`<p role="status">${this.text('shoppingCurrentListName')} · ${current.label}</p>`
        : nothing}
      <div class="actions">
        <vyp-ha-button type="submit" .state=${buttonState({label:this.text('shoppingSaveList'), variant:'primary'})}
          ?disabled=${saveDisabled}></vyp-ha-button>
        ${changed ? this.action('shoppingReviewList', blocked, () => {
          this.editor = {baseline:current, label:editor.label}; this.error = null;
        }) : nothing}
        ${baseline !== null && !relevant ? this.action('shoppingRenameList', blocked,
          () => this.intent({type:'select-shopping-view', listId:baseline.id})) : nothing}
        ${this.action('shoppingCancelList', this.view.busy || this.view.pending, () => {
          this.editor = null; this.error = null;
        })}
      </div>
    </form>`;
  }

  protected render() {
    const {listCatalog, selectedList, selectedListId, earlierListPage, busy, pending, scope, result} = this.view;
    if (listCatalog == null) return listCatalog === null && !busy
      ? html`<p role="status">${this.text('shoppingListCatalogUnavailable')}</p>` : nothing;
    const options = [{value:ALL_LISTS,label:this.text('shoppingAllLists')},
      ...shoppingListOptions(listCatalog, selectedList, this.language)];
    const manage = listCatalog.mayManage && !scope.readOnly;
    const stale = this.view.report === null || this.view.retainedReport != null;
    const navigationBlocked = busy || stale;
    const editingBlocked = navigationBlocked || pending;
    const saved = result?.kind === 'committed' && result.shoppingAction === 'shopping.create-list' ? result.listSaved : undefined;
    const value = selectedListId == null ? ALL_LISTS : selectedList?.id ?? null;
    return html`
      <vyp-ha-select id="shopping-view" .value=${value} ?disabled=${shoppingSelectorDisabled(busy, stale)} aria-busy=${busy}
        .state=${selectState({label:this.text('shoppingView'), options, clearable:false,
          placeholder:this.text('shoppingChooseList')})}
        @ha-select-request=${(event: SelectValueEvent) => {
          const value = selectValueDetail(event.detail).value;
          if (!navigationBlocked && typeof value === 'string')
            this.intent({type:'select-shopping-view', listId:value === ALL_LISTS ? null : value});
        }}></vyp-ha-select>
      <div class="actions">
        ${earlierListPage ? this.action('shoppingEarlierLists', navigationBlocked, () => this.intent({type:'previous-list-page'})) : nothing}
        ${listCatalog.cursor !== null ? this.action('shoppingLaterLists', navigationBlocked, () => this.intent({type:'next-list-page'})) : nothing}
        ${manage && this.editor === null ? this.action('shoppingNewList', editingBlocked, () => this.begin(null)) : nothing}
        ${manage && this.editor === null && selectedList ? this.action('shoppingRenameList', editingBlocked, () => this.begin(selectedList)) : nothing}
        ${saved && saved.id !== selectedListId ? this.action('shoppingOpenCreatedList', navigationBlocked,
          () => this.intent({type:'select-shopping-view', listId:saved.id})) : nothing}
      </div>
      ${manage && this.editor ? this.editForm(this.editor, editingBlocked) : nothing}
    `;
  }
}

registerButton();
registerField();
registerSelect();
customElements.define('domus-named-shopping-lists', DomusNamedShoppingLists);
declare global {interface HTMLElementTagNameMap {'domus-named-shopping-lists': DomusNamedShoppingLists;}}
