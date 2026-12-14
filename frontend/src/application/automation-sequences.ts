import type {Revision} from '../domain/administration';
import type {BaseUnit, ProductStock} from '../domain/inventory';
import type {NamedShoppingList} from '../domain/shopping-lists';
import type {ReviewedDailyTime} from './automation-daily';
import type {DraftCondition, DraftScope} from './automation-drafts';
import type {InventoryServer} from './inventory-controller';
import {EntryReadError} from './ports';
import type {EntryEntropy, EntryRead} from './ports';

type ScheduledSequenceTrigger = Readonly<{kind: 'manual'} | {kind: 'daily'; time: string}>;
type ApprovalSequenceTrigger = Readonly<{kind: 'task.approved'; definition_id: string}>;
export type SequenceShoppingStep = Readonly<{kind: 'shopping.add-extra'; product_id: string;
  list_id: string; base_unit: BaseUnit; quantity: string}>;
export type SequenceEffect = Readonly<{kind: 'task.create'; title: string} | {kind: 'wait'; seconds: number}>
  | SequenceShoppingStep;
export type SequenceChoice = Readonly<{kind: 'condition.choose'; condition: DraftCondition;
  matching: readonly SequenceEffect[]; otherwise: readonly SequenceEffect[]}>;
export type SequenceStep = SequenceEffect | SequenceChoice;
export type SequencePlan = Readonly<(
  {version: 3; trigger: ScheduledSequenceTrigger}
  | {version: 4; trigger: ApprovalSequenceTrigger}
  | {version: 5; trigger: ScheduledSequenceTrigger | ApprovalSequenceTrigger}
  | {version: 6; trigger: ScheduledSequenceTrigger | ApprovalSequenceTrigger}
) & {condition: DraftCondition | null; steps: readonly SequenceStep[]}>;
export function authoredSequenceSteps(plan: Pick<SequencePlan, 'steps'>): readonly SequenceStep[] {
  return plan.steps.flatMap(step => step.kind === 'condition.choose'
    ? [step, ...step.matching, ...step.otherwise] : [step]);
}
export function sequenceEffects(plan: Pick<SequencePlan, 'steps'>): readonly SequenceEffect[] {
  return authoredSequenceSteps(plan).filter((step): step is SequenceEffect => step.kind !== 'condition.choose');
}
export type SequenceTraceStep = Readonly<{step: SequenceStep; index: number;
  path: 'matching' | 'otherwise' | null; skipped: boolean}>;
export function sequenceTraceSteps(plan: SequencePlan, chosen: boolean | null | undefined): readonly SequenceTraceStep[] {
  const rows: SequenceTraceStep[] = [];
  for (const step of plan.steps) {
    rows.push({step, index: rows.length, path: null, skipped: false});
    if (step.kind === 'condition.choose') {
      for (const effect of step.matching) rows.push({step: effect, index: rows.length,
        path: 'matching', skipped: chosen === false});
      for (const effect of step.otherwise) rows.push({step: effect, index: rows.length,
        path: 'otherwise', skipped: chosen === true});
    }
  }
  return rows;
}
export type SequenceSource = Readonly<{id: string; title: string}>;
export type SequenceDraft = Readonly<{id: string; revision: Revision; title: string | null; stepCount: number;
  requestsShopping?: true}>;
export type SequenceRule = Readonly<{draft: SequenceDraft; plan: SequencePlan; active: SequencePlan['trigger']['kind'] | null;
  control: Readonly<{revision: Revision; ruleRevision: Revision; enabled: boolean}> | null;
  approved: ReviewedDailyTime | null; proposed: ReviewedDailyTime | null;
  adoption: ReviewedDailyTime | null; mayGrantTasks: boolean; mayAdmitManual: boolean;
  approvalTitle?: string | null; mayGrantShopping?: boolean}>;
export const SEQUENCE_STATUSES = ['queued', 'running', 'waiting', 'completed', 'no_action', 'cancelled', 'denied', 'failed'] as const;
export type SequenceStatus = typeof SEQUENCE_STATUSES[number];
export type SequenceRun = Readonly<{id: string; ruleId: string; ruleRevision: Revision; revision: Revision;
  status: SequenceStatus; admittedAt: number; deadline: number | null; settled: number; total: number;
  approvalReopened?: true; chosenPath?: 'matching' | 'otherwise' | null; skippedSteps?: number}>;
export type SequenceResult = Readonly<{index: number; completedAt: number; deadline: number | null;
  taskOperationId: string | null; taskOccurrenceId: string | null;
  shopping?: Readonly<{operationId: string; extraId: string | null; listId: string | null;
    productId: string | null}>}>;
export type SequenceRunDetail = SequenceRun & Readonly<{plan: SequencePlan; matched: boolean | null;
  planned: ReviewedDailyTime | null; results: readonly SequenceResult[]; availableTasks: readonly string[];
  sourceTaskId?: string | null; choiceMatched?: boolean | null}>;
export type SequencePreview = Readonly<{matched: boolean; choiceMatched?: boolean}>;
export type SequencePage<T> = Readonly<{items: readonly T[]; next: string | null}>;
export const SEQUENCE_ACTIONS = ['save', 'enable', 'disable', 'adopt', 'admit', 'stop', 'retry'] as const;
export type SequenceAction = typeof SEQUENCE_ACTIONS[number];
export type SequenceRequest = Readonly<{action: SequenceAction; target: string | null; body: string; scope: string; key: string}>;
type WriteReceipt = Readonly<{kind: 'committed' | 'historical'; operationId: string; ruleId: string | null; runId: string | null}>;
export type SequenceWrite = WriteReceipt | Readonly<{kind: 'missing'}> | Readonly<{kind: 'rejected'}> | Readonly<{kind: 'conflict'}>;

export interface SequenceServer {
  sources(scope: DraftScope, cursor: string | null): EntryRead<SequencePage<SequenceSource> | null>;
  drafts(scope: DraftScope, cursor: string | null): EntryRead<SequencePage<SequenceDraft>>;
  rule(scope: DraftScope, ruleId: string): EntryRead<SequenceRule>;
  history(scope: DraftScope, ruleId: string, cursor: string | null): EntryRead<SequencePage<SequenceRun>>;
  run(scope: DraftScope, runId: string): EntryRead<SequenceRunDetail>;
  preview(scope: DraftScope, plan: SequencePlan): EntryRead<SequencePreview>;
  send(scope: DraftScope, request: SequenceRequest): EntryRead<SequenceWrite>;
  original(scope: DraftScope, request: SequenceRequest): EntryRead<SequenceWrite>;
}

export interface SequenceJournal {
  open(scope: string): SequenceRequest | null;
  blocked(): boolean;
  save(request: SequenceRequest): void;
  clear(request: SequenceRequest): void;
}

export type SequenceIntent = Readonly<{type: 'drafts' | 'more-drafts' | 'recover' | 'resend' | 'more-runs' | 'refresh-conflict'
  | 'sources' | 'more-sources'}>
  | Readonly<{type: 'shopping-options'; next?: 'products' | 'lists'}>
  | Readonly<{type: 'open' | 'history' | 'run'; id: string}>
  | Readonly<{type: 'preview'; plan: SequencePlan}>
  | Readonly<{type: 'write'; action: SequenceAction; target: string | null; body: string}>;
export type SequenceNotice = 'denied' | 'unavailable' | 'shoppingOptionsDenied' | 'uncertain' | 'missing' | 'conflict' | 'rejected' | 'historical' | 'saved' | 'legacy';
export type SequenceView = Readonly<{drafts: SequencePage<SequenceDraft> | null; rule: SequenceRule | null;
  history: SequencePage<SequenceRun> | null; run: SequenceRunDetail | null; preview: SequencePreview | null;
  editRevision: number; busy: boolean; pending: boolean; readOnly: boolean; notice: SequenceNotice | null;
  operationId: string | null; editConflict?: Readonly<{id: string; revision: Revision}>;
  sources?: SequencePage<SequenceSource> | null;
  shoppingProducts?: SequencePage<Pick<ProductStock, 'id' | 'name' | 'unit'>>;
  shoppingLists?: SequencePage<Pick<NamedShoppingList, 'id' | 'label'>>}>;

export function sequenceControlBody(rule: SequenceRule, action: SequenceAction): string {
  const review = action === 'enable' ? rule.proposed : action === 'adopt' ? rule.adoption : null;
  const revision = action === 'enable' ? rule.draft.revision : rule.control?.ruleRevision;
  return JSON.stringify({revision, expected_control_revision: rule.control?.revision ?? '0',
    reviewed_time: review === null ? null : {nominal: review.nominal,
      policy: {zone: review.policy.zone, data_identity: review.policy.dataIdentity,
        repeated_time: review.policy.repeatedTime, revision: review.policy.revision},
      resolved_local: review.resolvedLocal, offset_seconds: review.offsetSeconds,
      resolution: review.resolution, zone_digest: review.zoneDigest}});
}

export class AutomationSequenceController {
  private scope: DraftScope | null = null;
  private owned: EntryRead<unknown> | null = null;
  private pending: SequenceRequest | null = null;
  private drafts: SequencePage<SequenceDraft> | null = null;
  private rule: SequenceRule | null = null;
  private history: SequencePage<SequenceRun> | null = null;
  private run: SequenceRunDetail | null = null;
  private preview: SequencePreview | null = null;
  private notice: SequenceNotice | null = null;
  private operationId: string | null = null;
  private editRevision = 0;
  private editConflict: SequenceDraft | undefined;
  private sources: SequencePage<SequenceSource> | null | undefined;
  private shoppingProducts: SequenceView['shoppingProducts'];
  private shoppingLists: SequenceView['shoppingLists'];

  constructor(private readonly server: SequenceServer, private readonly journal: SequenceJournal,
    private readonly entropy: EntryEntropy, private readonly publish: (view: SequenceView | null) => void,
    private readonly inventory: Pick<InventoryServer, 'read' | 'shoppingListCatalog'>) {}

  bind(scope: DraftScope | null): void {
    const same = this.scope?.key === scope?.key && this.scope?.authorization === scope?.authorization;
    if (same) {
      if (this.scope?.readOnly !== scope?.readOnly) {this.scope = scope; this.emit();}
      return;
    }
    this.owned?.cancel(); this.owned = null;
    this.scope = scope;
    this.retire();
    this.pending = null;
    this.notice = null;
    if (scope === null) {this.emit(); return;}
    try {this.pending = this.journal.open(scope.key);}
    catch {this.notice = 'unavailable'; this.emit(); return;}
    if (this.pending !== null) this.notice = 'uncertain';
    this.emit();
  }

  private retire(): void {
    this.drafts = this.rule = this.history = this.run = this.preview = this.operationId = null;
    this.editRevision++;
    this.editConflict = undefined;
    this.sources = undefined;
    this.shoppingProducts = undefined;
    this.shoppingLists = undefined;
  }

  private emit(): void {
    this.publish(this.scope === null ? null : {
      drafts: this.drafts, rule: this.rule, history: this.history, run: this.run, preview: this.preview,
      editRevision: this.editRevision, notice: this.notice, operationId: this.operationId,
      pending: this.pending !== null, busy: this.owned !== null, readOnly: this.scope.readOnly,
      editConflict: this.editConflict,
      ...this.sources === undefined ? {} : {sources: this.sources},
      ...this.shoppingProducts === undefined ? {} : {shoppingProducts: this.shoppingProducts},
      ...this.shoppingLists === undefined ? {} : {shoppingLists: this.shoppingLists},
    });
  }

  private async use<T>(request: EntryRead<T>, accept: (value: T) => void | Promise<void>,
    purpose: 'read' | 'write' | 'shopping-options' = 'read'): Promise<void> {
    const writing = purpose === 'write';
    this.owned = request; this.emit();
    try {
      const value = await request.result;
      if (this.owned !== request) return;
      this.owned = null;
      if (!writing && (this.notice === 'unavailable' || this.notice === 'shoppingOptionsDenied')) this.notice = null;
      await accept(value);
    } catch (error) {
      if (this.owned === request) this.owned = null;
      else return;
      if (error instanceof EntryReadError && (error.code === 'authentication_required' || error.code === 'forbidden')) {
        if (purpose === 'shopping-options') this.notice = 'shoppingOptionsDenied';
        else {this.retire(); this.notice = 'denied';}
      } else this.notice = writing ? 'uncertain' : 'unavailable';
    } finally {this.emit();}
  }

  private loadDrafts(scope: DraftScope, cursor: string | null, notice: SequenceNotice | null = null) {
    return this.use(this.server.drafts(scope, cursor), page => {this.drafts = page; this.notice = notice;});
  }

  private loadSources(scope: DraftScope, cursor: string | null) {
    return this.use(this.server.sources(scope, cursor), page => {
      if (page === null) this.sources = null;
      else if (cursor === null || !this.sources) this.sources = page;
      else this.sources = {items: [...this.sources.items, ...page.items], next: page.next};
    });
  }

  private open(scope: DraftScope, id: string) {
    return this.use(this.server.rule(scope, id), rule => {
      this.rule = rule; this.editRevision++; this.history = this.run = this.preview = null;
      this.editConflict = undefined;
      if ((rule.plan.version === 5 || rule.plan.version === 6 && sequenceEffects(rule.plan).some(
        step => step.kind === 'shopping.add-extra')) && (!this.shoppingLists || !this.shoppingProducts))
        return this.loadShoppingOptions(scope);
    });
  }

  private loadShoppingOptions(scope: DraftScope, next?: 'products' | 'lists') {
    if (next === 'products') {
      const current = this.shoppingProducts;
      if (!current?.next) return;
      return this.use(this.inventory.read(scope, current.next), report => {
        this.shoppingProducts = {items: [...current.items, ...report.products], next: report.cursor};
      }, 'shopping-options');
    }
    if (next === 'lists') {
      const current = this.shoppingLists;
      if (!current?.next) return;
      return this.use(this.inventory.shoppingListCatalog(scope, current.next), catalog => {
        const lists = new Map([...current.items, ...catalog.lists].map(list => [list.id, list]));
        this.shoppingLists = {items: [...lists.values()], next: catalog.cursor};
      }, 'shopping-options');
    }
    const products = this.inventory.read(scope, null);
    const lists = this.inventory.shoppingListCatalog(scope, null);
    return this.use({
      result: Promise.all([products.result, lists.result]),
      cancel: () => {products.cancel(); lists.cancel();},
    }, ([report, catalog]) => {
      this.shoppingProducts = {items: report.products, next: report.cursor};
      const deduplicated = new Map([catalog.defaultList, ...catalog.lists].map(list => [list.id, list]));
      this.shoppingLists = {items: [...deduplicated.values()], next: catalog.cursor};
    }, 'shopping-options');
  }

  private refreshConflictedDraft(scope: DraftScope) {
    if (this.editConflict === undefined) return;
    return this.use(this.server.rule(scope, this.editConflict.id), rule => {
      this.rule = rule;
      this.notice = 'conflict';
    });
  }

  private loadHistory(scope: DraftScope, id: string, cursor: string | null) {
    this.run = null;
    return this.use(this.server.history(scope, id, cursor), page => {this.history = page;});
  }

  private async finish(scope: DraftScope, request: SequenceRequest, result: SequenceWrite, recover: boolean) {
    if (result.kind === 'missing') {this.notice = 'missing'; return;}
    try {this.journal.clear(request);}
    catch {this.notice = 'uncertain'; return;}
    this.pending = null;
    if (result.kind === 'conflict' || result.kind === 'rejected') {
      this.notice = result.kind;
      const selected = this.rule?.draft;
      if (result.kind === 'conflict' && request.action === 'save' && selected?.id === request.target) {
        this.editConflict = selected;
        this.preview = null;
        return this.refreshConflictedDraft(scope);
      }
      return;
    }
    this.operationId = result.operationId;
    this.notice = result.kind === 'historical' ? 'historical' : 'saved';
    if (request.action === 'save') {
      this.editConflict = undefined;
      await this.loadDrafts(scope, null, this.notice);
      if (this.scope?.key === scope.key && this.scope.authorization === scope.authorization
          && !recover && result.kind === 'committed' && result.ruleId !== null) await this.open(scope, result.ruleId);
    } else if (result.kind === 'committed' && result.runId !== null) {
      await this.use(this.server.run(scope, result.runId), run => {this.run = run;});
    } else if (result.kind === 'committed' && result.ruleId !== null && this.rule?.draft.id === result.ruleId) {
      await this.use(this.server.rule(scope, result.ruleId), rule => {this.rule = rule;});
    }
  }

  async handle(intent: SequenceIntent): Promise<void> {
    const scope = this.scope;
    if (scope === null || this.owned !== null) return;
    if (intent.type === 'recover' || intent.type === 'resend') {
      const pending = this.pending;
      if (pending === null || (intent.type === 'resend' && (scope.readOnly || this.notice !== 'missing'))) return;
      const request = intent.type === 'recover' ? this.server.original(scope, pending) : this.server.send(scope, pending);
      return this.use(request, result => this.finish(scope, pending, result, true), 'write');
    }
    if (intent.type === 'write') {
      if (scope.readOnly || this.pending !== null || this.notice === 'denied') return;
      const request = {action: intent.action, target: intent.target, body: intent.body,
        scope: scope.key, key: this.entropy.requestKey()};
      try {
        if (this.journal.blocked()) {this.notice = 'legacy'; this.emit(); return;}
        this.journal.save(request);
      } catch {this.notice = 'unavailable'; this.emit(); return;}
      this.pending = request;
      return this.use(this.server.send(scope, request), result => this.finish(scope, request, result, false), 'write');
    }
    switch (intent.type) {
      case 'shopping-options': return this.loadShoppingOptions(scope, intent.next);
      case 'sources': return this.loadSources(scope, null);
      case 'more-sources':
        if (this.sources?.next) return this.loadSources(scope, this.sources.next);
        break;
      case 'refresh-conflict': return this.refreshConflictedDraft(scope);
      case 'drafts': return this.loadDrafts(scope, null, this.pending === null ? null : 'uncertain');
      case 'more-drafts':
        if (this.drafts?.next) return this.loadDrafts(scope, this.drafts.next);
        break;
      case 'open': return this.open(scope, intent.id);
      case 'history': return this.loadHistory(scope, intent.id, null);
      case 'more-runs':
        if (this.history?.next && this.rule) return this.loadHistory(scope, this.rule.draft.id, this.history.next);
        break;
      case 'run': return this.use(this.server.run(scope, intent.id), run => {this.run = run;});
      case 'preview':
        this.preview = null;
        return this.use(this.server.preview(scope, intent.plan), matched => {this.preview = matched;});
    }
  }
}
