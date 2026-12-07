import {LitElement, css, html, nothing} from 'lit';
import {guard} from 'lit/directives/guard.js';
import type {PropertyValues} from 'lit';
import {registerButton} from '@vypdev/ha-ui/button';
import {buttonState} from '@vypdev/ha-ui/button-contracts';
import {registerField} from '@vypdev/ha-ui/field';
import {fieldValueDetail, textFieldState} from '@vypdev/ha-ui/field-contracts';
import {registerTextArea} from '@vypdev/ha-ui/textarea';
import {textAreaState, textAreaValueDetail} from '@vypdev/ha-ui/textarea-contracts';
import {registerSelect} from '@vypdev/ha-ui/select';
import {selectState, selectValueDetail} from '@vypdev/ha-ui/select-contracts';
import type {TaskView} from '../application/task-controller';
import {TaskTemplateDrafts} from '../application/task-template-drafts';
import {TASK_PRIORITIES} from '../domain/tasks';
import type {Language} from './messages';
import {taskMessage} from './task-messages';
import type {TaskMessageKey} from './task-messages';

export class DomusTaskTemplate extends LitElement {
  static properties = {view: {attribute: false}, drafts: {attribute: false}, language: {attribute: false}};
  static styles = css`
    :host{display:block;min-width:0;margin-block:20px}section{border:1px solid var(--line);border-radius:12px;padding:16px}
    form,dl{display:grid;gap:12px;min-width:0}h4,p,dl{margin-block:0 12px}dt{font-weight:650}
    dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.actions{display:flex;gap:12px;flex-wrap:wrap;margin-block:16px 0}
    vyp-ha-field,vyp-ha-textarea,vyp-ha-select{min-width:0;--vyp-ha-danger:var(--warning)}
    vyp-ha-button{max-width:100%;min-width:0}:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
  `;
  declare view: TaskView | null;
  declare drafts: TaskTemplateDrafts;
  declare language: Language;
  private focusVersion = 0;
  private readonly retireFocus = () => {this.focusVersion++;};
  private readonly events = ['focusin', 'keydown', 'pointerdown', 'input'] as const;
  constructor() {super(); this.view = null; this.drafts = new TaskTemplateDrafts(); this.language = 'en';}
  connectedCallback(): void {
    super.connectedCallback();
    for (const event of this.events) this.ownerDocument.addEventListener(event, this.retireFocus, true);
  }
  disconnectedCallback(): void {
    for (const event of this.events) this.ownerDocument.removeEventListener(event, this.retireFocus, true);
    this.retireFocus(); super.disconnectedCallback();
  }
  protected willUpdate(changed: PropertyValues<this>): void {if (changed.has('view') || changed.has('drafts')) this.drafts.bind(this.view);}
  private text(key: TaskMessageKey): string {return taskMessage(key, this.language);}
  private owner(): string {return JSON.stringify([this.view?.scopeKey, this.view?.detail?.definitionId]);}
  private owned(owner: string, action: () => void): void {if (owner === this.owner()) action();}
  private focusAfterUpdate(selector: string): void {
    const owner = this.owner(), version = ++this.focusVersion;
    void this.updateComplete.then(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))).then(() => {
      if (this.isConnected && this.owner() === owner && this.focusVersion === version && this.ownerDocument.hasFocus())
        this.renderRoot.querySelector<HTMLElement>(selector)?.focus();
    });
  }
  private emit(detail: unknown): void {
    this.dispatchEvent(new CustomEvent('domus-template-intent', {detail, bubbles: true, composed: true}));
  }
  private change(field: 'title' | 'description' | 'priority', event: CustomEvent<unknown>, owner: string): void {
    if (owner !== this.owner()) return;
    try {
      const detail = field === 'title' ? fieldValueDetail(event.detail)
        : field === 'description' ? textAreaValueDetail(event.detail) : selectValueDetail(event.detail);
      if (typeof detail.value !== 'string') return;
      this.drafts.edit(field, detail.value); this.requestUpdate();
    } catch {return;}
  }
  private submit(event: Event, owner: string): void {
    event.preventDefault(); if (owner !== this.owner()) return;
    const command = this.drafts.prepare(); this.requestUpdate();
    if (command) this.emit({type: 'updateTemplate', command});
    else if (this.drafts.draft?.error) this.focusAfterUpdate('#template-' + this.drafts.draft.error);
  }
  protected render() {
    const view = this.view, current = view?.template, owner = this.owner();
    if (view?.templateUnavailable) return html`<section><h4>${this.text('templateTitle')}</h4>
      <p role="status">${this.text('templateUnavailable')}</p><vyp-ha-button id="template-refresh" ?disabled=${view.busy}
        .state=${buttonState({label: this.text('templateRefresh'), variant: 'outlined'})}
        @ha-press-request=${() => this.owned(owner, () => this.emit({type: 'refreshTemplate'}))}></vyp-ha-button></section>`;
    if (!current?.recurring || current.state === 'archived') return nothing;
    const draft = this.drafts.draft, blocked = this.drafts.blocked;
    return html`<section aria-labelledby="template-heading"><h4 id="template-heading" tabindex="-1">${this.text('templateTitle')}</h4>
      <p>${this.text('templateHelp')}</p>
      ${this.drafts.exhausted ? html`<p role="status">${this.text('templateRevisionExhausted')}</p>` : nothing}
      ${!this.drafts.editable ? html`<p>${this.text('templateReadOnly')}</p>` : nothing}
      ${draft === null ? html`<dl><dt>${this.text('taskTitle')}</dt><dd>${current.title}</dd>
          <dt>${this.text('description')}</dt><dd>${current.description || this.text('templateEmpty')}</dd>
          <dt>${this.text('priority')}</dt><dd>${this.text('priority_' + current.priority as TaskMessageKey)}</dd></dl>
        ${this.drafts.editable ? html`<vyp-ha-button id="template-edit" ?disabled=${blocked}
          .state=${buttonState({label: this.text('templateEdit'), variant: 'outlined'})}
          @ha-press-request=${() => this.owned(owner, () => {this.drafts.open(); this.requestUpdate(); this.focusAfterUpdate('#template-title');})}></vyp-ha-button>` : nothing}`
      : html`<form novalidate @submit=${(event: Event) => this.submit(event, owner)}>
        ${this.drafts.conflict ? html`<div role="alert"><p>${this.text('templateChanged')}</p>
          <dl><dt>${this.text('taskTitle')}</dt><dd>${current.title}</dd><dt>${this.text('description')}</dt><dd>${current.description || this.text('templateEmpty')}</dd>
            <dt>${this.text('priority')}</dt><dd>${this.text('priority_' + current.priority as TaskMessageKey)}</dd></dl>
          <vyp-ha-button id="template-review" ?disabled=${blocked || !this.drafts.editable}
            .state=${buttonState({label: this.text('templateReview'), variant: 'outlined'})}
            @ha-press-request=${() => this.owned(owner, () => {if (this.drafts.requestReview()) this.emit({type: 'refreshTemplate'});})}></vyp-ha-button></div>` : nothing}
        <vyp-ha-field id="template-title" .name=${'template-title'} .value=${draft.title} .defaultValue=${draft.baseline.title}
          ?disabled=${blocked} .state=${textFieldState({label: this.text('taskTitle'), required: true, readOnly: !this.drafts.editable,
            description: this.text('titleHelp'), error: draft.error === 'title' ? this.text('templateInvalidTitle') : ''})}
          @ha-value-request=${(event: CustomEvent<unknown>) => this.change('title', event, owner)}></vyp-ha-field>
        <vyp-ha-textarea id="template-description" .name=${'template-description'} .value=${draft.description} .defaultValue=${draft.baseline.description}
          ?disabled=${blocked} .state=${textAreaState({label: this.text('description'), rows: 4, readOnly: !this.drafts.editable,
            description: this.text('templateDescriptionHelp'), error: draft.error === 'description' ? this.text('templateInvalidDescription') : ''})}
          @ha-value-request=${(event: CustomEvent<unknown>) => this.change('description', event, owner)}></vyp-ha-textarea>
        <vyp-ha-select id="template-priority" .value=${draft.priority} ?disabled=${blocked || !this.drafts.editable}
          .state=${guard([this.language], () => selectState({label: this.text('priority'), clearable: false,
            options: TASK_PRIORITIES.map(value => ({value, label: this.text('priority_' + value as TaskMessageKey)}))}))}
          @ha-select-request=${(event: CustomEvent<unknown>) => this.change('priority', event, owner)}></vyp-ha-select>
        ${!this.drafts.dirty ? html`<p>${this.text('templateUnchanged')}</p>` : nothing}
        <div class="actions"><vyp-ha-button id="template-save" type="submit"
            ?disabled=${blocked || !this.drafts.editable || this.drafts.conflict || this.drafts.exhausted || !this.drafts.dirty}
            .state=${buttonState({label: this.text('templateSave'), variant: 'primary'})}></vyp-ha-button>
          <vyp-ha-button ?disabled=${view!.busy} .state=${buttonState({label: this.text('templateCancel'), variant: 'outlined'})}
            @ha-press-request=${() => this.owned(owner, () => {this.drafts.cancel(); this.requestUpdate(); this.focusAfterUpdate('#template-edit');})}></vyp-ha-button></div>
      </form>`}
    </section>`;
  }
}
registerButton(); registerField(); registerTextArea(); registerSelect();
customElements.define('domus-task-template', DomusTaskTemplate);
declare global {interface HTMLElementTagNameMap {'domus-task-template': DomusTaskTemplate;}}
