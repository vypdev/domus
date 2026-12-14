import {isDailyTime} from '../application/automation-schedule-preview';
import {authoredSequenceSteps, sequenceEffects, SEQUENCE_STATUSES} from '../application/automation-sequences';
import type {SequenceDraft, SequencePlan, SequenceRequest, SequenceResult, SequenceRule,
  SequenceRun, SequenceRunDetail, SequenceServer, SequenceStep, SequenceEffect, SequenceWrite} from '../application/automation-sequences';
import type {DraftScope} from '../application/automation-drafts';
import {revisionValue} from '../domain/administration';
import {BASE_UNITS, intakeQuantity} from '../domain/inventory';
import {taskText} from '../domain/tasks';
import {draftCondition} from './automation-condition-values';
import {dailyTime} from './automation-daily-values';
import {BoundedHTTP, readFailure} from './http-transport';
import type {FetchTransport} from './http-transport';
import {csrf, failure} from './http-values';
import type {EntryEndpoint} from './http-values';
import {administrationJSON, boolean, check, choice, fields, identifier, integer, responseRevision, text, wireJSON} from './json-values';

const BASE = 'automation/sequences';
const PAGE = 25;

function conditionNodes(condition: NonNullable<SequencePlan['condition']>): number {
  return 1 + (condition.kind === 'stock_below_minimum' ? 0 : condition.kind === 'not'
    ? conditionNodes(condition.child) : condition.children.reduce((sum, child) => sum + conditionNodes(child), 0));
}

function sequenceEffect(value: unknown): SequenceEffect {
  const step = fields(value, ['kind'], ['title', 'seconds', 'product_id', 'list_id', 'base_unit', 'quantity']);
  const kind = choice(step.kind, ['task.create', 'wait', 'shopping.add-extra'] as const);
  if (kind === 'task.create') return {kind, title: taskText(fields(step, ['kind', 'title'], []).title, 160, true)};
  if (kind === 'shopping.add-extra') {
    const request = fields(step, ['kind', 'product_id', 'list_id', 'base_unit', 'quantity'], []);
    const base = choice(request.base_unit, BASE_UNITS);
    const quantity = text(request.quantity, 19);
    check(intakeQuantity(quantity, base) === quantity);
    return {kind, product_id: identifier(request.product_id), list_id: identifier(request.list_id),
      base_unit: base, quantity};
  }
  const seconds = fields(step, ['kind', 'seconds'], []).seconds;
  check(typeof seconds === 'number' && Number.isInteger(seconds) && seconds >= 0 && seconds <= 2_592_000);
  return {kind, seconds};
}

export function sequencePlan(value: unknown): SequencePlan {
  const row = fields(value, ['version', 'trigger', 'condition', 'steps'], []);
  check((row.version === 3 || row.version === 4 || row.version === 5 || row.version === 6)
    && Array.isArray(row.steps) && row.steps.length > 0 && row.steps.length <= 63);
  const steps: SequenceStep[] = row.steps.map(value => {
    const candidate = fields(value, ['kind'], ['condition', 'matching', 'otherwise',
      'title', 'seconds', 'product_id', 'list_id', 'base_unit', 'quantity']);
    if (candidate.kind !== 'condition.choose') return sequenceEffect(value);
    const branch = fields(candidate, ['kind', 'condition', 'matching', 'otherwise'], []);
    check(Array.isArray(branch.matching) && branch.matching.length > 0 && branch.matching.length <= 63
      && Array.isArray(branch.otherwise) && branch.otherwise.length <= 63);
    const condition = draftCondition(branch.condition);
    check(condition !== null);
    return {kind: 'condition.choose', condition,
      matching: branch.matching.map(sequenceEffect), otherwise: branch.otherwise.map(sequenceEffect)};
  });
  const plan = {steps};
  const authored = authoredSequenceSteps(plan);
  const effects = sequenceEffects(plan);
  const choices = steps.filter(step => step.kind === 'condition.choose');
  check(choices.length === (row.version === 6 ? 1 : 0)
    && authored.length <= 63 && effects.filter(step => step.kind === 'task.create').length <= 32
    && (row.version === 6 || effects.some(step => step.kind === 'shopping.add-extra') === (row.version === 5)));
  const choiceNodes = choices[0]?.kind === 'condition.choose' ? conditionNodes(choices[0].condition) : 0;
  check(1 + authored.length + choiceNodes <= 64);
  const condition = draftCondition(row.condition, authored.length + 1 + choiceNodes);
  const selected = fields(row.trigger, ['kind'], ['time', 'definition_id']);
  if (selected.kind === 'task.approved') {
    const trigger = fields(row.trigger, ['kind', 'definition_id'], []);
    check(row.version === 4 || row.version === 5 || row.version === 6);
    return {version: row.version, trigger: {kind: 'task.approved', definition_id: identifier(trigger.definition_id)},
      condition, steps};
  }
  check(row.version === 3 || row.version === 5 || row.version === 6);
  const trigger = fields(row.trigger, ['kind'], ['time']);
  const kind = choice(trigger.kind, ['manual', 'daily'] as const);
  check(kind === 'manual' ? !Object.hasOwn(trigger, 'time') : isDailyTime(trigger.time));
  return {version: row.version, trigger: kind === 'daily' ? {kind, time: text(trigger.time, 5)} : {kind}, condition, steps};
}

function draft(value: unknown): SequenceDraft {
  const row = fields(value, ['rule_id', 'revision', 'title', 'steps'], ['plan', 'requests_shopping']);
  const steps = integer(row.steps, 1);
  check(steps <= 63 && (row.requests_shopping === undefined || row.requests_shopping === true));
  return {id: identifier(row.rule_id), revision: revisionValue(row.revision),
    title: row.title === null ? null : taskText(row.title, 160, true), stepCount: steps,
    ...row.requests_shopping === true ? {requestsShopping: true} : {}};
}

function rule(value: unknown, id: string): SequenceRule {
  const row = fields(value, ['draft', 'control', 'active_trigger', 'approved_next', 'proposed_next',
    'adoption_next', 'may_grant_tasks', 'may_admit_manual'], ['approval_title', 'may_grant_shopping']);
  const saved = draft(row.draft);
  check(saved.id === id);
  const plan = sequencePlan(wireJSON(text(fields(row.draft, ['rule_id', 'revision', 'title', 'steps', 'plan'],
    ['requests_shopping']).plan, 65_536)));
  check(sequenceEffects(plan).length === saved.stepCount
    && (saved.requestsShopping === true) === sequenceEffects(plan).some(step => step.kind === 'shopping.add-extra'));
  const active = row.active_trigger === null ? null : choice(row.active_trigger, ['manual', 'daily', 'task.approved'] as const);
  const next = row.approved_next === null ? null : dailyTime(row.approved_next);
  const proposed = row.proposed_next === null ? null : dailyTime(row.proposed_next);
  const adoption = row.adoption_next === null ? null : dailyTime(row.adoption_next);
  const control = row.control === null ? null : fields(row.control, ['rule_revision', 'control_revision', 'enabled'], []);
  check((active === 'daily') === (next !== null) && (adoption === null || active === 'daily')
    && (proposed === null || plan.trigger.kind === 'daily'));
  check((active !== null) === (control?.enabled === true));
  return {draft: saved, plan, active, approved: next, proposed, adoption, mayGrantTasks: boolean(row.may_grant_tasks),
    mayAdmitManual: boolean(row.may_admit_manual),
    ...plan.trigger.kind === 'task.approved'
      ? {approvalTitle: row.approval_title === null ? null : taskText(row.approval_title, 160, true)} : {},
    ...row.may_grant_shopping === undefined ? {} : {mayGrantShopping: boolean(row.may_grant_shopping)},
    control: control === null ? null : {revision: revisionValue(control.control_revision),
      ruleRevision: revisionValue(control.rule_revision), enabled: boolean(control.enabled)}};
}

const RUN = ['rule_id', 'rule_revision', 'run_id', 'revision', 'status', 'admitted_at', 'wait_until_ms', 'settled_steps', 'total_steps'] as const;
const DETAIL = ['plan', 'planned', 'condition_matched', 'results', 'available_tasks'] as const;
const APPROVAL = ['approval_reopened', 'source_task_id'] as const;
const CHOICE = ['chosen_path', 'skipped_steps', 'choice_matched'] as const;

function summary(value: unknown): SequenceRun {
  const row = fields(value, RUN, [...DETAIL, ...APPROVAL, ...CHOICE]);
  const total = integer(row.total_steps, 1), settled = integer(row.settled_steps, 0);
  const status = choice(row.status, SEQUENCE_STATUSES);
  const deadline = row.wait_until_ms === null ? null : integer(row.wait_until_ms, 0);
  check(total <= 63 && settled <= total && (status !== 'waiting' || deadline !== null));
  check(row.approval_reopened === undefined || row.approval_reopened === true && status === 'no_action' && settled === 0);
  check((row.chosen_path === undefined) === (row.skipped_steps === undefined));
  const chosenPath = row.chosen_path === undefined || row.chosen_path === null
    ? null : choice(row.chosen_path, ['matching', 'otherwise'] as const);
  const skippedSteps = row.skipped_steps === undefined ? undefined : integer(row.skipped_steps, 0);
  check(skippedSteps === undefined || skippedSteps <= total);
  return {id: identifier(row.run_id), ruleId: identifier(row.rule_id), ruleRevision: revisionValue(row.rule_revision),
    revision: revisionValue(row.revision), status, admittedAt: integer(row.admitted_at, 0), deadline, settled, total,
    ...row.chosen_path === undefined ? {} : {chosenPath, skippedSteps},
    ...row.approval_reopened === true ? {approvalReopened: true} : {}};
}

function stepResult(value: unknown): SequenceResult {
  const row = fields(value, ['index', 'completed_at', 'task_operation_id', 'task_occurrence_id', 'deadline_ms'], ['shopping']);
  const taskOperationId = row.task_operation_id === null ? null : identifier(row.task_operation_id);
  const taskOccurrenceId = row.task_occurrence_id === null ? null : identifier(row.task_occurrence_id);
  const deadline = row.deadline_ms === null ? null : integer(row.deadline_ms, 0);
  const completedAt = integer(row.completed_at, 0);
  const base = {index: integer(row.index, 0), completedAt, taskOperationId, taskOccurrenceId, deadline};
  if (row.shopping === undefined) {
    check(deadline === null ? taskOperationId !== null
      : taskOccurrenceId === null && taskOperationId === null && deadline <= completedAt);
    return base;
  }
  check(deadline === null && taskOperationId === null && taskOccurrenceId === null);
  const source = fields(row.shopping, ['operation_id', 'extra_id', 'list_id', 'product_id'], []);
  const extraId = source.extra_id === null ? null : identifier(source.extra_id);
  const listId = source.list_id === null ? null : identifier(source.list_id);
  const productId = source.product_id === null ? null : identifier(source.product_id);
  check((extraId === null) === (listId === null) && (extraId === null) === (productId === null));
  return {...base, shopping: {operationId: identifier(source.operation_id), extraId, listId, productId}};
}

function run(value: unknown, id: string): SequenceRunDetail {
  const row = fields(value, [...RUN, ...DETAIL], [...APPROVAL, ...CHOICE]);
  const result = summary(value);
  const plan = sequencePlan(wireJSON(text(row.plan, 65_536)));
  const authored = authoredSequenceSteps(plan);
  const branch = plan.steps.find(step => step.kind === 'condition.choose');
  const choiceIndex = authored.findIndex(step => step.kind === 'condition.choose');
  const choiceMatched = row.choice_matched === undefined || row.choice_matched === null
    ? null : boolean(row.choice_matched);
  check((branch === undefined) === (row.choice_matched === undefined)
    && (branch === undefined) === (result.chosenPath === undefined));
  check(choiceMatched === null ? branch === undefined || result.chosenPath === null
    : result.chosenPath === (choiceMatched ? 'matching' : 'otherwise'));
  check(result.id === id && result.total === sequenceEffects(plan).length
    && Array.isArray(row.results) && row.results.length === result.settled);
  const results = row.results.map(stepResult);
  check(results.every((step, index) => {
    const planned = authored[step.index];
    if (!planned || planned.kind === 'condition.choose' || index > 0 && step.index <= results[index - 1].index
      || (step.deadline !== null) !== (planned.kind === 'wait')) return false;
    if (branch?.kind === 'condition.choose' && step.index > choiceIndex) {
      if (choiceMatched === null) return false;
      const alternate = choiceIndex + 1 + branch.matching.length;
      if (choiceMatched && step.index >= alternate && step.index < alternate + branch.otherwise.length) return false;
      if (!choiceMatched && step.index < alternate) return false;
    }
    if (planned.kind !== 'shopping.add-extra') return step.shopping === undefined;
    return step.shopping !== undefined && (step.shopping.extraId === null
      || step.shopping.listId === planned.list_id && step.shopping.productId === planned.product_id);
  }));
  const planned = row.planned === null ? null : dailyTime(row.planned);
  check((planned !== null) === (plan.trigger.kind === 'daily'));
  check(Array.isArray(row.available_tasks) && row.available_tasks.length <= results.length);
  const availableTasks = row.available_tasks.map(identifier);
  check(availableTasks.every(id => results.some(step => step.taskOccurrenceId === id)));
  return {...result, plan, results, planned, availableTasks,
    ...branch === undefined ? {} : {choiceMatched},
    ...plan.trigger.kind === 'task.approved'
      ? {sourceTaskId: row.source_task_id === null ? null : identifier(row.source_task_id)} : {},
    matched: row.condition_matched === null ? null : boolean(row.condition_matched)};
}

function page<T>(value: unknown, field: 'drafts' | 'runs', read: (item: unknown) => T) {
  const row = fields(value, [field, 'next_cursor'], []);
  const rows = row[field];
  check(Array.isArray(rows) && rows.length <= PAGE);
  return {items: rows.map(read), next: row.next_cursor === null ? null : text(row.next_cursor, 1024)};
}

function query(cursor: string | null): string {
  return '?limit=' + PAGE + (cursor === null ? '' : '&cursor=' + encodeURIComponent(cursor));
}

function receipt(value: unknown, request: SequenceRequest, scope: DraftScope): SequenceWrite {
  const row = fields(value, ['state', 'archived_by', 'operation_id', 'created_at', 'result', 'message', 'action_required'], []);
  const kind = choice(row.state, ['committed', 'historical'] as const);
  if (kind === 'historical' || row.archived_by !== null) identifier(row.archived_by);
  integer(row.created_at, 0);
  const fact = fields(row.result, ['member_id', 'requires_task_permission'],
    ['rule_id', 'run_id', 'revision', 'admitted', 'rule_revision', 'control_revision', 'enabled', 'status',
      'requires_shopping_permission']);
  check(fact.member_id === scope.memberId);
  boolean(fact.requires_task_permission);
  check(fact.requires_shopping_permission === undefined || fact.requires_shopping_permission === true);
  const id = fact.rule_id === undefined ? null : identifier(fact.rule_id);
  const runId = fact.run_id === undefined ? null : identifier(fact.run_id);
  const body = wireJSON(request.body) as Record<string, unknown>;
  if (request.action === 'admit') {
    const admitted = fields(administrationJSON(text(fact.admitted, 65_536)),
      ['version', 'binding', 'run_id', 'admitted_at', 'admitted_by', 'admission_actor', 'admission_key',
        'planned', 'plan', 'index', 'condition_matched', 'wait_until_ms', 'halt_reason', 'status', 'results', 'revision'],
      ['choice_matched']);
    const binding = fields(admitted.binding,
      ['installation_id', 'channel', 'household_id', 'rule_id', 'rule_revision', 'control_revision', 'grant_id'], []);
    const admittedPlan = sequencePlan(wireJSON(text(admitted.plan, 65_536)));
    const admittedVersion = integer(admitted.version, 1);
    check(runId === admitted.run_id && runId !== null && admitted.admission_key === request.key
      && admitted.admitted_by === scope.memberId && binding.rule_id === request.target
      && admitted.admission_actor === scope.context.subject && admitted.status === 'queued'
      && (admittedVersion === 1 || admittedVersion === 2)
      && (admittedVersion === 2) === (admittedPlan.version === 6)
      && (admittedVersion === 1 ? admitted.choice_matched === undefined : admitted.choice_matched === null)
      && integer(admitted.index, 0) === 0
      && admitted.wait_until_ms === null && admitted.halt_reason === null && admitted.condition_matched === null
      && Array.isArray(admitted.results) && admitted.results.length === 0
      && responseRevision(binding.rule_revision) === body.revision
      && responseRevision(binding.control_revision) === body.expected_control_revision
      && binding.installation_id === scope.context.installationId && binding.channel === scope.context.channel);
  } else if (request.action === 'stop' || request.action === 'retry') {
    check(runId === request.target);
    revisionValue(fact.revision);
    choice(fact.status, SEQUENCE_STATUSES);
  } else {
    check(id !== null && (request.target === null || id === request.target));
    if (request.action === 'save') {
      check(BigInt(revisionValue(fact.revision)) === BigInt(String(body.expected_revision)) + 1n);
    } else {
      check(revisionValue(fact.rule_revision) === body.revision && fact.enabled === (request.action !== 'disable'));
      const increment = request.action === 'adopt' ? 0n : 1n;
      check(BigInt(revisionValue(fact.control_revision)) === BigInt(String(body.expected_control_revision)) + increment);
    }
  }
  return {kind, operationId: identifier(row.operation_id), ruleId: id, runId};
}

function route(request: SequenceRequest): string {
  if (request.action === 'save') return BASE;
  const target = identifier(request.target);
  return request.action === 'stop' || request.action === 'retry'
    ? BASE + '/runs/' + target + '/' + request.action : BASE + '/' + target + '/commands/' + request.action;
}

export class HttpAutomationSequences implements SequenceServer {
  private readonly network: BoundedHTTP;
  constructor(target: EntryEndpoint, transport: FetchTransport) {this.network = new BoundedHTTP(target, transport);}
  sources(scope: DraftScope, cursor: string | null) {
    return this.network.owned(async signal => {
      const reply = await this.network.request('tasks/definitions' + query(cursor), 'GET', scope.context, null, null, null, signal);
      if (reply.status === 403) {failure(reply.value); return null;}
      if (reply.status !== 200) return readFailure(reply.status, reply.value);
      const row = fields(reply.value, ['items', 'next_cursor'], []);
      check(Array.isArray(row.items) && row.items.length <= PAGE);
      return {items: row.items.map(value => {
        const definition = fields(value, ['definition_id', 'title', 'state', 'priority', 'tags', 'revision'], []);
        return {id: identifier(definition.definition_id), title: taskText(definition.title, 160, true)};
      }), next: row.next_cursor === null ? null : text(row.next_cursor, 1024)};
    });
  }
  drafts(scope: DraftScope, cursor: string | null) {
    return this.network.owned(async signal => page(await this.network.get(BASE + query(cursor), scope.context, signal), 'drafts', draft));
  }
  rule(scope: DraftScope, id: string) {
    return this.network.owned(async signal => rule(await this.network.get(BASE + '/' + identifier(id), scope.context, signal), id));
  }
  history(scope: DraftScope, id: string, cursor: string | null) {
    return this.network.owned(async signal => {
      const result = page(await this.network.get(BASE + '/' + identifier(id) + '/runs' + query(cursor), scope.context, signal), 'runs', summary);
      check(result.items.every(item => item.ruleId === id));
      return result;
    });
  }
  run(scope: DraftScope, id: string) {
    return this.network.owned(async signal => run(await this.network.get(BASE + '/runs/' + identifier(id), scope.context, signal), id));
  }
  preview(scope: DraftScope, plan: SequencePlan) {
    return this.network.owned(async signal => {
      const token = csrf(await this.network.get('auth/csrf', scope.context, signal));
      const reply = await this.network.request(BASE + '/preview', 'POST', scope.context, JSON.stringify(plan), null, token, signal);
      if (reply.status !== 200) return readFailure(reply.status, reply.value);
      const result = fields(reply.value, ['matched', 'conditions'], ['choice_matched', 'choice_conditions']);
      check(Array.isArray(result.conditions) && result.conditions.length <= 62);
      check((result.choice_matched === undefined) === (result.choice_conditions === undefined));
      if (result.choice_conditions !== undefined) {
        check(Array.isArray(result.choice_conditions) && result.choice_conditions.length <= 62);
      }
      return {matched: boolean(result.matched),
        ...result.choice_matched === undefined ? {} : {choiceMatched: boolean(result.choice_matched)}};
    });
  }
  send(scope: DraftScope, request: SequenceRequest) {
    return this.network.owned<SequenceWrite>(async signal => {
      const token = csrf(await this.network.get('auth/csrf', scope.context, signal));
      const reply = await this.network.request(route(request), 'POST', scope.context, request.body, request.key, token, signal);
      if (reply.status === 200) return receipt(reply.value, request, scope);
      if (reply.status === 409) {failure(reply.value); return {kind: 'conflict'};}
      if (reply.status === 404 || reply.status === 422) {failure(reply.value); return {kind: 'rejected'};}
      return readFailure(reply.status, reply.value);
    });
  }
  original(scope: DraftScope, request: SequenceRequest) {
    return this.network.owned<SequenceWrite>(async signal => {
      const action = 'automation.sequence.' + request.action;
      const reply = await this.network.request(BASE + '/requests/' + action + '/' + identifier(request.key),
        'GET', scope.context, null, null, null, signal);
      if (reply.status === 404) {
        failure(reply.value);
        check((reply.value as {code: string}).code === 'operation_missing');
        return {kind: 'missing'};
      }
      if (reply.status !== 200) return readFailure(reply.status, reply.value);
      return receipt(reply.value, request, scope);
    });
  }
}
