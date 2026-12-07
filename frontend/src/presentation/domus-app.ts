import {LitElement, html, nothing} from 'lit';
import {guard} from 'lit/directives/guard.js';
import {live} from 'lit/directives/live.js';
import {navigationState} from '@vypdev/ha-ui/contracts';
import {registerTabs} from '@vypdev/ha-ui/tabs';
import type {NavigationSelectionEvent} from '@vypdev/ha-ui/tabs';
import type {PropertyValues} from 'lit';
import type {EntryView} from '../application/entry-controller';
import type {TaskView} from '../application/task-controller';
import './domus-tasks';
import './domus-task-overview';
import type {TaskOverviewView} from '../application/task-overview';
import './domus-automation-preview';
import type {AutomationPreviewView} from '../application/automation-preview';
import './domus-automation-drafts';
import './domus-automation-sequences';
import type {SequenceView} from '../application/automation-sequences';
import './domus-automation-execution';
import './domus-automation-run-history';
import './domus-automation-daily';
import './domus-automation-daily-history';
import type {DailyView} from '../application/automation-daily';
import type {DailyHistoryView} from '../application/automation-daily-history';
import './domus-automation-schedule-preview';
import type {SchedulePreviewView} from '../application/automation-schedule-preview';
import type {AutomationRunHistoryView} from '../application/automation-run-history';
import type {AutomationDraftView} from '../application/automation-drafts';
import type {AutomationExecutionView} from '../application/automation-execution';
import './domus-stock-attention';
import type {StockAttentionView} from '../application/stock-attention';
import './domus-shopping-attention';
import type {ShoppingAttentionView} from '../application/shopping-attention';
import './domus-calendar';
import './domus-family';
import './domus-family-overview';
import './domus-rewards';
import './domus-inventory';
import './domus-shopping-workspace';
import type {InventoryState} from '../application/inventory-controller';
import type {RewardsView} from '../application/rewards-controller';
import './domus-allocation-settings';
import type {AllocationView} from '../application/allocation-controller';
import type {ParticipantName} from './allocation-details';
import {familyMessage} from './family-messages';
import type {FamilyOverviewView, FamilyView} from '../application/family-controller';
import type {CalendarPreferenceView} from '../application/calendar-preferences';
import './domus-recurrence-review';
import type {ReviewView} from '../application/recurrence-review-controller';
import {reviewMessage} from './recurrence-messages';
import type {CalendarView} from '../application/calendar-controller';
import {DATE_MIN} from '../domain/calendar';
import type {AdministrationView} from '../application/administration-controller';
import './domus-administration';
import type {Deployment} from '../domain/entry';
import type {JournalRecord} from '../domain/journal';
import {instant, language, message} from './messages';
import type {Language, MessageKey} from './messages';
import {styles} from './styles';

export type WorkspaceDestination = 'overview' | 'tasks' | 'calendar' | 'family' | 'shopping' | 'inventory' | 'household';

export type EntryIntent = Readonly<{type: 'refresh' | 'request_membership' | 'logout' | 'sign_in' | 'reopen'}>
  | Readonly<{type: 'setup'; name: string; timeZone: string}>
  | Readonly<{type: 'recover' | 'dismiss'; key: string}>
  | Readonly<{type: 'language'; language: Language}>;

/** Owned rendering only; intents cross a semantic boundary and never grant command authority. */
export class DomusApp extends LitElement {
  static properties = {inventory: {attribute:false}, rewards: {attribute:false}, allocation: {attribute:false}, family: {attribute:false}, familyScopeKey: {attribute:false}, familyToday: {attribute:false}, recurrenceReview: {attribute:false}, calendar: {attribute:false}, calendarPreference: {attribute:false}, calendarScopeKey: {attribute:false}, calendarToday: {attribute:false}, tasks: {attribute: false}, view: {attribute: false}, administration: {attribute:false}, deployment: {attribute: false}, language: {attribute: false},
    taskOverview: {attribute: false}, automationPreview: {attribute: false}, automationDrafts: {attribute: false}, automationExecution: {attribute: false}, automationRunHistory: {attribute: false}, automationSchedulePreview: {attribute: false}, automationDaily: {attribute: false}, automationDailyHistory: {attribute: false}, automationSequences: {attribute: false}, stockAttention: {attribute: false}, shoppingAttention: {attribute: false}, familyOverview: {attribute: false},
    scheduleReadPending: {attribute: false}, signInRecovery: {attribute: false}, workspaceDestination: {attribute: false}, nameDraft: {state: true}, zoneDraft: {state: true}};
  static styles = styles;
  declare view: EntryView | null;
  declare administration:AdministrationView|null;
  declare tasks: TaskView | null;
  declare taskOverview: TaskOverviewView | null;
  declare automationPreview: AutomationPreviewView | null;
  declare automationDrafts: AutomationDraftView | null;
  declare automationExecution: AutomationExecutionView | null;
  declare automationRunHistory: AutomationRunHistoryView | null;
  declare automationSchedulePreview: SchedulePreviewView | null;
  declare automationDaily: DailyView | null;
  declare automationDailyHistory: DailyHistoryView | null;
  declare automationSequences: SequenceView | null;
  declare stockAttention: StockAttentionView | null;
  declare shoppingAttention: ShoppingAttentionView | null;
  declare familyOverview: FamilyOverviewView | null;
  declare calendar: CalendarView | null;
  declare family: FamilyView | null;
  declare rewards: RewardsView | null;
  declare inventory: InventoryState | null;
  declare allocation: AllocationView | null;
  declare familyScopeKey: string | null;
  declare familyToday: string;
  declare recurrenceReview: ReviewView | null;
  declare scheduleReadPending: boolean;
  declare calendarPreference: CalendarPreferenceView | null;
  declare calendarScopeKey: string | null;
  declare calendarToday: string;
  declare deployment: Deployment;
  declare signInRecovery: boolean;
  declare language: Language;
  declare workspaceDestination: WorkspaceDestination | null;
  shoppingTarget: string | null = null;
  private declare nameDraft: string;
  private declare zoneDraft: string;
  private draftScope: string | null = null;
  private focusDestination: WorkspaceDestination | null = null;
  private authenticationFocus = false;
  constructor() {
    super(); this.view = null; this.administration = null; this.tasks = null; this.deployment = 'standalone'; this.language = 'en';
    this.signInRecovery = false;
    this.recurrenceReview = null; this.scheduleReadPending = false; this.calendar = null; this.calendarPreference = null; this.calendarScopeKey = null; this.calendarToday = DATE_MIN;
    this.family = null; this.rewards = null; this.inventory = null; this.allocation = null; this.familyScopeKey = null; this.familyToday = DATE_MIN;
    this.workspaceDestination = null; this.taskOverview = null; this.automationPreview = null; this.nameDraft = ''; this.zoneDraft = '';
    this.automationDrafts = null; this.automationExecution = null; this.automationRunHistory = null; this.automationSchedulePreview = null;
    this.automationDaily = null; this.automationDailyHistory = null;
    this.automationSequences = null;
    this.stockAttention = null; this.shoppingAttention = null; this.familyOverview = null;
  }
  disconnectedCallback(): void {super.disconnectedCallback(); this.dispatchEvent(new Event('domus-detached'));}
  private text(key: MessageKey): string {return message(key, this.language);}
  private intent(detail: EntryIntent): void {
    this.dispatchEvent(new CustomEvent<EntryIntent>('domus-intent', {detail: Object.freeze(detail), bubbles: true, composed: true}));
  }
  protected willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('view')) return;
    const context = this.view?.session?.context;
    const scope = context ? `${context.installationId}:${context.channel}:${context.subject}` : null;
    const authenticationRequired = this.view?.decision?.state === 'authentication_required';
    const previous = changed.get('view') as EntryView | null | undefined;
    if (authenticationRequired && (previous?.session || this.signInRecovery && this.deployment === 'standalone'
        && this.view!.phase === 'ready' && previous?.phase !== 'ready'))
      this.authenticationFocus = true;
    else if (!authenticationRequired) this.authenticationFocus = false;
    if (this.view?.phase === 'closed' || authenticationRequired
        || (scope !== null && this.draftScope !== null && scope !== this.draftScope)) {
      this.nameDraft = ''; this.zoneDraft = ''; this.draftScope = null;
    }
    if (this.view?.phase !== 'closed' && scope !== null) this.draftScope = scope;
  }
  protected updated(changed: PropertyValues<this>): void {
    this.lang = this.language;
    if (changed.has('view') && this.view?.fields.length)
      this.shadowRoot?.querySelector<HTMLInputElement>('#' + this.view.fields[0])?.focus();
    if (this.authenticationFocus && !this.view!.busy) {
      this.renderRoot.querySelector<HTMLButtonElement>('#overview > .actions > .primary')!.focus();
      this.authenticationFocus = false;
    }
    const destination = this.hasWorkspace() ? this.workspaceDestination : null;
    if (destination !== this.focusDestination) {
      this.focusDestination = destination;
      if (destination !== null) this.focusWorkspace(destination);
    }
  }
  private hasWorkspace(): boolean {
    return this.view?.decision?.state === 'active' && this.view.phase !== 'closed' &&
      this.view.notice !== 'context_changed' && (this.view.busy || this.administration !== null || this.tasks !== null);
  }
  private focusWorkspace(destination: WorkspaceDestination): void {
    const region = this.renderRoot.querySelector<HTMLElement>('#' + destination)!;
    // Returning from independent access reconciliation must not cancel the
    // task's owned keyboard continuation. Later user input already retires it.
    if (destination === 'tasks' && region.querySelector('domus-tasks')!.hasPendingTemplateFocus()) return;
    region.focus();
    if (destination === 'shopping' || destination === 'inventory') region.scrollIntoView({block:'start'});
  }
  requestWorkspaceFocus(): void {
    // Rapid history changes can deliver two hash events for the same final URL.
    // Even then, return focus from the navigation to the current destination.
    this.focusDestination = null;
    this.requestUpdate();
  }
  private repeatWorkspaceSelection(event: NavigationSelectionEvent): void {
    const destination = this.workspaceDestination;
    if (destination !== null && this.shoppingTarget === null
        && event.detail.kind === 'navigation' && event.detail.id === destination) {
      // A same-fragment activation has no hashchange. Keep native behavior for all other links.
      event.preventDefault();
      this.focusWorkspace(destination);
    }
  }
  private workspaceNavigation() {
    const state = navigationState({
      kind: 'navigation', label: this.text('workspaceNavigation'), selected: this.workspaceDestination ?? 'overview',
      scrollStartLabel: this.text('workspaceScrollStart'), scrollEndLabel: this.text('workspaceScrollEnd'),
      items: [
        {id: 'overview', href: '#overview', label: this.text('workspaceOverview'),
          iconPath: 'M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z'},
        {id: 'tasks', href: '#tasks', label: this.text('navigationTasks'),
          iconPath: 'M3 3h18v18H3zM7 12l3 3 7-7'},
        {id: 'calendar', href: '#calendar', label: this.text('navigationCalendar'),
          iconPath: 'M3 5h18v16H3zM3 10h18M7 2v5M17 2v5'},
        {id: 'family', href: '#family', label: this.text('navigationFamily'),
          iconPath: 'M8 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-2a6 6 0 0 1 12 0v2zM16 5a4 4 0 0 1 0 8M16 15a6 6 0 0 1 6 6'},
        {id: 'shopping', href: '#shopping', label: this.text('navigationShopping'),
          iconPath: 'M3 3h2l2 12h12l2-8H6M9 20h.01M18 20h.01'},
        {id: 'inventory', href: '#inventory', label: this.text('navigationInventory'),
          iconPath: 'M3 7h18v14H3zM3 7l2-4h14l2 4M9 11h6'},
        {id: 'household', href: '#household', label: this.text('workspaceHousehold'),
          iconPath: 'M3 11l9-8 9 8v10h-6v-7H9v7H3z'},
      ],
    });
    return html`<vyp-ha-tabs class="workspace-nav" .state=${state}
      @ha-selection-request=${this.repeatWorkspaceSelection}></vyp-ha-tabs>`;
  }
  private button(key: MessageKey, type: 'refresh' | 'request_membership' | 'logout' | 'sign_in' | 'reopen', primary = false) {
    return html`<button type="button" class=${primary ? 'primary' : ''}
      ?disabled=${(this.view?.phase !== 'closed' && this.view?.busy === true) || (type === 'request_membership' && this.view?.journal === null)}
      @click=${() => this.intent({type})}>${this.text(key)}</button>`;
  }
  private setup() {
    const invalid = this.view!.fields;
    return html`<section class="card" aria-labelledby="mapping-title"><h2 id="mapping-title">${this.text('mappingTitle')}</h2>
      <p>${this.text('mappingBody')}</p><p class="help">${this.text('setupImpact')}</p>
      <form novalidate @submit=${(event: SubmitEvent) => {event.preventDefault(); this.intent({type: 'setup', name: this.nameDraft, timeZone: this.zoneDraft});}}>
        ${(['name', 'time_zone'] as const).map(field => html`<div class="field"><label for=${field}>${this.text(field)}</label>
          <input id=${field} name=${field} type="text" autocomplete="off" maxlength=${field === 'name' ? 320 : 256}
            .value=${live(field === 'name' ? this.nameDraft : this.zoneDraft)} ?disabled=${this.view!.busy}
            aria-invalid=${invalid.includes(field) ? 'true' : 'false'} aria-describedby=${field + '-help' + (invalid.includes(field) ? ' ' + field + '-error' : '')}
            @input=${(event: InputEvent) => {const value = (event.target as HTMLInputElement).value;
              if (field === 'name') this.nameDraft = value; else this.zoneDraft = value;}}>
          <small id=${field + '-help'}>${this.text(field === 'name' ? 'nameHelp' : 'zoneHelp')}</small>
          ${invalid.includes(field) ? html`<p class="error" id=${field + '-error'} role="alert">${this.text(`field_${field}`)}</p>` : nothing}</div>`)}
        <div class="actions"><button class="primary" type="submit" ?disabled=${this.view!.busy || this.view!.journal === null}>${this.text('create')}</button></div>
      </form></section>`;
  }
  private outcome() {
    const result = this.view?.outcome;
    if (!result) return nothing;
    const stage = result.kind === 'receipt' ? result.stage : result.kind;
    const body = stage === 'committed' ? 'committedBody' : stage === 'historical' ? 'historicalBody'
      : stage === 'uncertain' ? 'uncertainBody' : 'rejectedBody';
    return html`<section class="note" role="status"><h2>${this.text(`outcome_${stage}`)}</h2><p>${this.text(body)}</p>
      ${result.kind === 'receipt' ? html`<p><small>${this.text('operation')}: <code>${result.operationId}</code></small></p>` : nothing}
      ${result.kind === 'rejected' ? html`<p>${this.text(`error_${result.reason}`)}</p>
        ${result.correlationId ? html`<p><small>${this.text('correlation')}: <code>${result.correlationId}</code></small></p>` : nothing}` : nothing}</section>`;
  }
  private request(record: JournalRecord) {
    return html`<li><div class="request-title"><span>${this.text(record.action === 'setup' ? 'setupRequest' : 'enrollRequest')}</span>
      <span>${this.text(`stage_${record.stage}`)}</span></div>
      <p class="help">${this.text('requestDeadline')}: ${instant(record.expiresAt, this.language)}</p>
      ${record.operationId ? html`<p><small>${this.text('operation')}: <code>${record.operationId}</code></small></p>` : nothing}
      <div class="actions">${record.stage !== 'rejected' ? html`<button type="button" ?disabled=${this.view!.busy}
        @click=${() => this.intent({type: 'recover', key: record.key})}>${this.text('check')}</button>` : nothing}
      ${record.stage !== 'prepared' && record.stage !== 'uncertain' ? html`<button type="button" ?disabled=${this.view!.busy}
        @click=${() => this.intent({type: 'dismiss', key: record.key})}>${this.text('dismiss')}</button>` : nothing}</div></li>`;
  }
  protected render() {
    const view = this.view, closed = view?.phase === 'closed';
    const drafts = this.automationDrafts;
    // An initial list can restore an uncertain save, including after retrying a failed load.
    const draftEditorLocked = drafts?.state === 'loading' || drafts?.state === 'unavailable'
      || (drafts?.state === 'ready' && (drafts.busy || drafts.pending || drafts.locked !== null));
    const loading = view === null || view.phase === 'idle' || view.phase === 'loading' || view.phase === 'sending';
    const workspace = this.hasWorkspace();
    const decision = view?.decision, state = decision?.state ?? 'unavailable';
    const signInRecovery = this.signInRecovery && this.deployment === 'standalone' && !closed && !loading
      && state === 'authentication_required';
    const notice = signInRecovery && view!.notice === 'authentication_required' ? null : view?.notice;
    const taskWorkspace = workspace && this.workspaceDestination === 'tasks' && this.tasks?.phase === 'ready' && this.tasks.access !== null;
    const names: readonly ParticipantName[] = this.administration?.roster?.members
      .filter(row => row.member.status === 'active').map(row => ({id: row.member.memberId,
        name: row.presentation.alias ?? row.metadata.name ?? row.member.memberId})) ?? [];
    const ownId = this.tasks?.access?.memberId;
    const own = names.find(person => person.id === ownId) ?? {id: ownId ?? '', name: familyMessage('you', this.language)};
    const taskNames = this.tasks?.access?.canRecordForOthers ? [own, ...names.filter(person => person.id !== ownId)] : [own];
    const unresolved = view?.journal?.records.some(record => record.stage === 'prepared' || record.stage === 'uncertain') === true;
    return html`<main><header><div class="brand"><svg class="logo" viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5">
      <path d="M8 23 24 9l16 14v16H8Z"/><path d="M19 39V25h10v14"/></svg><div><div class="wordmark">DOMUS</div><div class="tagline">${this.text('tagline')}</div></div></div>
      <label class="language">${this.text('language')}<select aria-label=${this.text('language')} .value=${this.language}
        @change=${(event: Event) => {this.language = language((event.target as HTMLSelectElement).value, 'en'); this.intent({type: 'language', language: this.language});}}>
        <option value="en">${this.text('english')}</option><option value="es">${this.text('spanish')}</option></select></label></header>
      ${workspace ? guard([this.language, this.workspaceDestination], () => this.workspaceNavigation()) : nothing}
      <section id="overview" tabindex="-1" aria-labelledby="entry-title" aria-busy=${loading || view!.busy}>
        <div class="eyebrow">${view?.session ? this.text(view.session.context.channel === 'stable' ? 'stable' : 'edge') : 'Domus'}</div>
        <h1 id="entry-title">${taskWorkspace && !closed && !loading && view?.household ? view.household.name : this.text(closed ? 'closed' : loading ? 'loading' : signInRecovery ? 'signInRecoveryTitle' : `state_${state}`)}</h1>
        ${!taskWorkspace || closed || loading ? html`<p class="intro" role="status" aria-live="polite">${this.text(closed ? 'closedBody' : loading ? 'loadingBody' : signInRecovery ? 'signInRecoveryBody' : `body_${state}`)}</p>` : nothing}
        ${view?.session && !taskWorkspace ? html`<span class="badge">${this.text('verified')}</span><span class="badge">${this.text(view.session.access === 'read_only' ? 'readOnly' : 'full')}</span>` : nothing}
        ${decision?.readOnly ? html`<div class="note warning"><h2>${this.text('readOnly')}</h2><p>${this.text('grace')}</p>
          <p><strong>${this.text('deadline')}:</strong> ${instant(view!.session!.expiresAt, this.language)}</p></div>` : nothing}
        ${notice ? html`<p class="note" role="status">${this.text(`notice_${notice}`)}</p>` : nothing}
        ${view?.cleanup === 'unconfirmed' ? html`<p class="note warning" role="alert">${this.text('cleanup')}</p>` : nothing}
        ${taskWorkspace && view?.outcome?.kind === 'receipt' && view.outcome.stage === 'committed'
          ? html`<details><summary>${this.text('outcome_committed')}</summary>${this.outcome()}</details>` : this.outcome()}
        ${!loading && !closed && decision?.action === 'create_household' ? this.setup() : nothing}
        ${!loading && !closed && !taskWorkspace && view?.household ? html`<section class="card"><h2>${this.text('state_active')}</h2><dl>
          <dt>${this.text('householdName')}</dt><dd>${view.household.name}</dd><dt>${this.text('householdZone')}</dt><dd>${view.household.timeZone}</dd>
          <dt>${this.text('revision')}</dt><dd>${view.household.revision}</dd></dl></section>` : nothing}
        <div class="actions">${closed ? this.button(this.deployment === 'native' ? 'reopen' : 'signIn', this.deployment === 'native' ? 'reopen' : 'sign_in', true)
          : !loading && decision?.action === 'sign_in' ? this.button('signIn', 'sign_in', true)
          : !loading && decision?.action === 'reopen_home_assistant' ? this.button('reopen', 'reopen', true)
          : !loading ? html`${decision?.action === 'request_membership' ? this.button('join', 'request_membership', true) : nothing}
            ${!taskWorkspace ? this.button('refresh', 'refresh', decision?.action === 'refresh') : nothing}` : nothing}</div>
        ${!loading && decision?.action === 'contact_administrator' ? html`<p class="help">${this.text('contact')}</p>` : nothing}
        ${!closed && view?.busy ? html`<p class="busy" role="status">${this.text('busy')}</p>` : nothing}
        <domus-task-overview .view=${this.taskOverview} .language=${this.language}></domus-task-overview>
        <domus-stock-attention .view=${this.stockAttention} .language=${this.language}></domus-stock-attention>
        <domus-shopping-attention .view=${this.shoppingAttention} .language=${this.language}></domus-shopping-attention>
        <domus-family-overview .view=${this.familyOverview} .language=${this.language}></domus-family-overview>
      </section>
      <section id="tasks" tabindex="-1" aria-label=${this.text('navigationTasks')}
        ?hidden=${!workspace || this.workspaceDestination !== 'tasks'}>
        <domus-tasks .view=${this.tasks} .language=${this.language} .participantNames=${taskNames} .administration=${this.administration}
          .allocation=${this.workspaceDestination === 'tasks' ? this.allocation : null}
          .retired=${closed || view?.notice === 'context_changed' || view?.phase === 'ready' && decision?.state !== 'active'}></domus-tasks>
        ${this.scheduleReadPending ? html`<p role="alert">${reviewMessage('tasks_unavailable', this.language)}</p>` : nothing}
        <domus-recurrence-review .view=${this.recurrenceReview} .language=${this.language}></domus-recurrence-review>
      </section>
      <section id="calendar" tabindex="-1" aria-label=${this.text('navigationCalendar')}
        ?hidden=${!workspace || this.workspaceDestination !== 'calendar'}>
        <domus-calendar .preference=${this.calendarPreference} .view=${this.calendar} .language=${this.language} .today=${this.calendarToday}
          .scopeKey=${this.calendarScopeKey} .categories=${this.tasks?.access?.categoryCatalog?.categories}></domus-calendar>
      </section>
      <section id="family" tabindex="-1" aria-label=${this.text('navigationFamily')}
        ?hidden=${!workspace || this.workspaceDestination !== 'family'}>
        <domus-family .view=${this.family} .language=${this.language} .today=${this.familyToday}
          .scopeKey=${this.familyScopeKey} .names=${names}></domus-family>
        <domus-allocation-settings .view=${this.workspaceDestination === 'family' ? this.allocation : null}
          .language=${this.language}></domus-allocation-settings>
        <domus-rewards .view=${this.rewards} .language=${this.language}
          .zone=${view?.household?.timeZone ?? 'UTC'}></domus-rewards>
      </section>
      <section id="shopping" tabindex="-1" aria-label=${this.text('navigationShopping')}
        ?hidden=${!workspace || this.workspaceDestination !== 'shopping'}>
        ${workspace && this.workspaceDestination === 'shopping' && decision?.householdReadable === false
          ? html`<p role="status">${this.text('notice_forbidden')}</p>` : nothing}
        <domus-shopping-workspace .view=${this.inventory} .language=${this.language}></domus-shopping-workspace>
      </section>
      <section id="inventory" tabindex="-1" aria-label=${this.text('navigationInventory')}
        ?hidden=${!workspace || this.workspaceDestination !== 'inventory'}>
        ${workspace && this.workspaceDestination === 'inventory' && decision?.householdReadable === false
          ? html`<p role="status">${this.text('notice_forbidden')}</p>` : nothing}
        <domus-inventory .view=${this.inventory} .language=${this.language}></domus-inventory>
      </section>
      <div id="household" tabindex="-1" ?hidden=${!workspace || this.workspaceDestination !== 'household'} role=${workspace ? 'group' : nothing}
        aria-label=${workspace ? this.text('workspaceHousehold') : nothing}>
        <domus-automation-preview .view=${this.automationPreview} .language=${this.language}
          .locked=${draftEditorLocked}></domus-automation-preview>
        <domus-automation-drafts .view=${drafts} .language=${this.language}
          .canEdit=${this.automationPreview?.state === 'ready' && this.automationPreview.busy === null}>
          <domus-automation-schedule-preview slot="schedule" .view=${this.automationSchedulePreview}
            .language=${this.language}
            .timeLocked=${drafts?.state === 'ready' && drafts.trigger === 'daily' && draftEditorLocked}>
          </domus-automation-schedule-preview>
        </domus-automation-drafts>
        <domus-automation-daily .view=${this.automationDaily} .language=${this.language}></domus-automation-daily>
        <domus-automation-execution .view=${this.automationExecution} .language=${this.language}></domus-automation-execution>
        <domus-automation-daily-history .view=${this.automationDailyHistory} .language=${this.language}></domus-automation-daily-history>
        <domus-automation-run-history .view=${this.automationRunHistory} .language=${this.language}></domus-automation-run-history>
        <domus-automation-sequences .view=${this.automationSequences} .language=${this.language}></domus-automation-sequences>
        <domus-administration .view=${this.administration} .language=${this.language}
          .pending=${view?.busy===true&&(decision?.state==='active'||this.administration!==null)}
          .retired=${closed||view?.notice==='context_changed'||(view?.phase==='ready'&&decision?.state!=='active')}></domus-administration>
      </div>
      ${view?.journal?.records.length ? taskWorkspace && !unresolved
        ? html`<details><summary>${this.text('journalTitle')}</summary><p class="help">${this.text('journalBody')}</p><ul class="requests">${view.journal.records.map(record => this.request(record))}</ul></details>`
        : html`<section class="card" aria-labelledby="requests-title"><h2 id="requests-title">${this.text('journalTitle')}</h2>
          <p class="help">${this.text('journalBody')}</p><ul class="requests">${view.journal.records.map(record => this.request(record))}</ul></section>` : nothing}
      ${view?.session ? html`<details><summary>${this.text('details')}</summary><dl><dt>${this.text('status')}</dt><dd>${this.text(`state_${state}`)}</dd>
        <dt>${this.text('access')}</dt><dd>${this.text(view.session.access === 'read_only' ? 'readOnly' : 'full')}</dd></dl>
        <h2>${this.text('permissions')}</h2>${view.authorization?.permissions.length ? html`<ul>${view.authorization.permissions.map(permission => html`<li><code>${permission}</code></li>`)}</ul>`
          : html`<p>${this.text('noPermissions')}</p>`}</details>` : nothing}
      ${!closed && view?.session ? html`<footer>${this.button(this.deployment === 'native' ? 'leave' : 'logout', 'logout')}</footer>` : nothing}
    </main>`;
  }
}
registerTabs();
customElements.define('domus-app', DomusApp);
declare global {interface HTMLElementTagNameMap {'domus-app': DomusApp;}}
