import {afterEach, expect, test, vi} from 'vitest';
import {AutomationSequenceController, sequenceControlBody} from '../src/application/automation-sequences';
import type {SequencePlan, SequenceRequest, SequenceRule, SequenceRunDetail, SequenceServer, SequenceView} from '../src/application/automation-sequences';
import {EntryReadError} from '../src/application/ports';
import type {InventoryServer} from '../src/application/inventory-controller';
import type {ProductStock} from '../src/domain/inventory';
import {AutomationSequenceJournal, legacyAutomationStorage} from '../src/adapters/automation-sequence-journal';
import {AUTOMATION_DRAFT_JOURNAL_KEY} from '../src/adapters/automation-draft-journal';
import {HttpAutomationSequences, sequencePlan} from '../src/adapters/automation-sequence-http';
import {envelope, failed, one, point, response, scope, settled, target, three, two, wireError, wireTime} from './automation-daily-fixtures';
import '../src/presentation/domus-automation-sequences';

const plan: SequencePlan = {version: 3, trigger: {kind: 'manual'}, condition: null,
  steps: [{kind: 'task.create', title: 'First task'}, {kind: 'wait', seconds: 5}, {kind: 'task.create', title: 'Follow-up'}]};
const rule: SequenceRule = {draft: {id: 'sequence', revision: two, title: 'First task', stepCount: 3}, plan,
  active: null, approved: null, proposed: null, adoption: null, control: null, mayGrantTasks: true, mayAdmitManual: false};
const empty = {items: [], next: null};
const approvalPlan: SequencePlan = {...plan, version: 4, trigger: {kind: 'task.approved', definition_id: 'chosen'}};
const shoppingStep = {kind: 'shopping.add-extra', product_id: 'flour', list_id: 'baking',
  base_unit: 'gram', quantity: '500.5'} as const;
const shoppingPlan: SequencePlan = {version: 5, trigger: {kind: 'manual'}, condition: null, steps: [shoppingStep]};
const save = {type: 'write', action: 'save', target: null,
  body: JSON.stringify({...plan, rule_id: null, expected_revision: '0'})} as const;

function fixture() {
  const contents = new Map<string, string>();
  const storage = {getItem: (key: string) => contents.get(key) ?? null,
    setItem: (key: string, value: string) => {contents.set(key, value);},
    removeItem: (key: string) => {contents.delete(key);}};
  const journal = new AutomationSequenceJournal(storage);
  const server = {
    sources: vi.fn<SequenceServer['sources']>(() => settled(empty)),
    drafts: vi.fn<SequenceServer['drafts']>(() => settled(empty)),
    rule: vi.fn<SequenceServer['rule']>(() => settled(rule)),
    history: vi.fn<SequenceServer['history']>(() => settled(empty)),
    run: vi.fn<SequenceServer['run']>(() => failed()),
    preview: vi.fn<SequenceServer['preview']>(() => settled({matched: true})),
    send: vi.fn<SequenceServer['send']>(() => settled({kind: 'committed', operationId: 'original', ruleId: 'sequence', runId: null})),
    original: vi.fn<SequenceServer['original']>(() => settled({kind: 'missing'})),
  };
  const view = vi.fn<(state: SequenceView | null) => void>();
  const inventory = {read: vi.fn<InventoryServer['read']>(), shoppingListCatalog: vi.fn<InventoryServer['shoppingListCatalog']>()};
  const owner = () => new AutomationSequenceController(server, journal, {requestKey: () => 'same-key'}, view, inventory);
  return {server, inventory, owner, journal, storage, last: () => view.mock.lastCall?.[0]};
}

test('only version five can encode an exact Shopping request step on any supported trigger', () => {
  for (const trigger of [shoppingPlan.trigger, {kind: 'daily', time: '07:30'}, approvalPlan.trigger]) {
    const source = {...shoppingPlan, trigger};
    expect(sequencePlan(source)).toEqual(source);
  }
  for (const invalid of [
    {...shoppingPlan, version: 3}, {...shoppingPlan, steps: plan.steps},
    {...shoppingPlan, steps: [{...shoppingStep, quantity: '0'}]},
    {...shoppingPlan, steps: [{...shoppingStep, quantity: '1.0000001'}]},
    {...shoppingPlan, steps: [{...shoppingStep, base_unit: 'piece'}]},
    {...shoppingPlan, steps: [{...shoppingStep, list_id: ''}]},
  ]) expect(() => sequencePlan(invalid)).toThrow();
  const f = fixture();
  const authored = request('save', {...shoppingPlan, rule_id: null, expected_revision: '0'}, null);
  f.journal.save(authored);
  expect(f.journal.open(scope.key)).toEqual(authored);
});

test('loads, pages and retires Shopping choices with the sequence scope', async () => {
  const f = fixture(), controller = f.owner();
  const product: ProductStock = {id: 'flour', referenceId: 'ref', name: 'Flour', unit: 'gram',
    recorded: '0', reserved: '0', available: '0', outstandingPurchase: '0', shoppingNeeded: '0',
    replenishment: {sourceId: 'ref', minimum: '0', target: '0', revision: '0', needed: '0'}};
  const productPage = {mayManage: false, mayShop: false, mayRequest: true, products: [product], locations: [], cursor: 'next-product'};
  const defaultList = {id: 'general', isDefault: true, label: 'General', revision: one, createdAt: '0'};
  f.inventory.read.mockReturnValueOnce(settled(productPage))
    .mockReturnValueOnce(settled({...productPage, products: [{...product, id: 'oil'}], cursor: null}));
  const catalog = {defaultList, lists: [defaultList], mayManage: false, cursor: 'next-list'};
  f.inventory.shoppingListCatalog.mockReturnValueOnce(settled(catalog))
    .mockReturnValueOnce(settled({...catalog, lists: [{...defaultList, id: 'baking', isDefault: false}], cursor: null}));
  f.server.rule.mockReturnValueOnce(settled({...rule, plan: shoppingPlan}));
  controller.bind(scope);
  await controller.handle({type: 'open', id: 'sequence'});
  expect(f.last()?.shoppingProducts?.items).toHaveLength(1);
  expect(f.last()?.shoppingLists?.items).toEqual([defaultList]);
  await controller.handle({type: 'shopping-options', next: 'products'});
  await controller.handle({type: 'shopping-options', next: 'lists'});
  expect(f.inventory.read).toHaveBeenLastCalledWith(scope, 'next-product');
  expect(f.inventory.shoppingListCatalog).toHaveBeenLastCalledWith(scope, 'next-list');
  expect(f.last()?.shoppingProducts?.items).toHaveLength(2);
  expect(f.last()?.shoppingLists?.items).toHaveLength(2);
  f.server.rule.mockReturnValueOnce(settled({...rule, plan: shoppingPlan}));
  await controller.handle({type: 'open', id: 'sequence'});
  await controller.handle({type: 'shopping-options', next: 'products'});
  await controller.handle({type: 'shopping-options', next: 'lists'});
  expect(f.inventory.read).toHaveBeenCalledTimes(2);
  expect(f.inventory.shoppingListCatalog).toHaveBeenCalledTimes(2);
  const cancelProducts = vi.fn(), cancelLists = vi.fn();
  f.inventory.read.mockReturnValueOnce({result: new Promise(() => {}), cancel: cancelProducts});
  f.inventory.shoppingListCatalog.mockReturnValueOnce({result: new Promise(() => {}), cancel: cancelLists});
  void controller.handle({type: 'shopping-options'});
  controller.bind({...scope, authorization: 'new-permission'});
  expect(cancelProducts).toHaveBeenCalledOnce();
  expect(cancelLists).toHaveBeenCalledOnce();
  expect(f.last()?.shoppingProducts).toBeUndefined();
  expect(f.last()?.shoppingLists).toBeUndefined();
});

test.each(['forbidden', 'authentication_required'] as const)('a Shopping lookup with %s preserves the sequence and allows retry', async code => {
  const f = fixture(), controller = f.owner();
  const saved = {...rule, plan: shoppingPlan};
  const defaultList = {id: 'general', isDefault: true, label: 'General', revision: one, createdAt: '0'};
  const productPage = {mayManage: false, mayShop: false, mayRequest: true, products: [], locations: [], cursor: 'more-products'};
  const catalog = {defaultList, lists: [defaultList], mayManage: false, cursor: 'more-lists'};
  f.server.rule.mockReturnValueOnce(settled(saved));
  f.inventory.read.mockReturnValue(settled(productPage));
  f.inventory.shoppingListCatalog.mockReturnValue(settled(catalog)).mockReturnValueOnce(failed(new EntryReadError(code)));
  controller.bind(scope);
  await controller.handle({type: 'drafts'});
  await controller.handle({type: 'open', id: 'sequence'});
  const editRevision = f.last()?.editRevision;
  expect(f.last()).toMatchObject({notice: 'shoppingOptionsDenied', rule: saved, drafts: empty, busy: false});

  await controller.handle({type: 'shopping-options'});
  expect(f.last()).toMatchObject({notice: null, editRevision, rule: saved});
  f.inventory.read.mockReturnValueOnce(failed(new EntryReadError(code)));
  await controller.handle({type: 'shopping-options', next: 'products'});
  expect(f.last()).toMatchObject({notice: 'shoppingOptionsDenied', editRevision, rule: saved});
  f.inventory.shoppingListCatalog.mockReturnValueOnce(failed(new EntryReadError(code)));
  await controller.handle({type: 'shopping-options', next: 'lists'});
  expect(f.last()).toMatchObject({notice: 'shoppingOptionsDenied', editRevision, rule: saved});

  controller.bind(null);
  expect(f.last()).toBeNull();
});

test('one application preserves a lost reply and resends only the confirmed missing original', async () => {
  const f = fixture();
  const first = f.owner(); first.bind(scope);
  f.server.send.mockReturnValueOnce(failed());
  await first.handle(save);
  const request = f.journal.open(scope.key);
  expect(request?.body).toBe(save.body);
  expect(f.last()).toMatchObject({pending: true, notice: 'uncertain'});
  const reopened = f.owner(); reopened.bind(scope);
  await reopened.handle(save); await reopened.handle({type: 'resend'});
  expect(f.server.send).toHaveBeenCalledOnce();
  await reopened.handle({type: 'recover'});
  expect(f.last()).toMatchObject({pending: true, notice: 'missing'});
  await reopened.handle({type: 'resend'});
  expect(f.server.send).toHaveBeenLastCalledWith(scope, request);
  expect(f.last()).toMatchObject({pending: false, notice: 'saved', operationId: 'original'});
  expect(f.journal.open(scope.key)).toBeNull();
});

test('sequence recovery retains the original through proof loss and clears it for a different verified scope', async () => {
  const f = fixture();
  const controller = f.owner();
  controller.bind(scope);
  let settle!: (result: {kind: 'committed'; operationId: string; ruleId: string; runId: null}) => void;
  const cancel = vi.fn();
  f.server.send.mockReturnValueOnce({result: new Promise(done => {settle = done;}), cancel});
  const sending = controller.handle(save);
  const pending = f.journal.open(scope.key);
  expect(pending?.body).toBe(save.body);

  controller.bind(null);
  expect(cancel).toHaveBeenCalledOnce();
  expect(f.last()).toBeNull();
  settle({kind: 'committed', operationId: 'stale-reply', ruleId: rule.draft.id, runId: null});
  await sending;
  const refreshed = {...scope, authorization: 'refreshed-proof'};
  controller.bind(refreshed);
  expect(f.last()).toMatchObject({pending: true, notice: 'uncertain', operationId: null});
  await controller.handle({type: 'recover'});
  expect(f.server.original).toHaveBeenCalledExactlyOnceWith(refreshed, pending);

  controller.bind({...scope, key: 'other-verified-scope', memberId: 'other-member'});
  expect(f.last()).toMatchObject({pending: false, notice: null, operationId: null});
  await controller.handle({type: 'recover'});
  expect(f.server.original).toHaveBeenCalledOnce();
  controller.bind(scope);
  expect(f.journal.open(scope.key)).toBeNull();
  expect(f.server.send).toHaveBeenCalledOnce();
});

test('journals arbitrate both directions without rewriting a legacy record', async () => {
  const f = fixture(), controller = f.owner(); controller.bind(scope);
  const legacy = legacyAutomationStorage(f.storage);
  legacy.setItem(AUTOMATION_DRAFT_JOURNAL_KEY, 'exact-predecessor-record');
  await controller.handle(save);
  expect(f.last()?.notice).toBe('legacy');
  expect(f.storage.getItem(AUTOMATION_DRAFT_JOURNAL_KEY)).toBe('exact-predecessor-record');
  expect(f.server.send).not.toHaveBeenCalled();
  legacy.removeItem(AUTOMATION_DRAFT_JOURNAL_KEY);
  f.server.send.mockReturnValueOnce(failed());
  await controller.handle(save);
  expect(() => legacy.setItem(AUTOMATION_DRAFT_JOURNAL_KEY, 'another')).toThrow();
  expect(f.journal.open(scope.key)?.key).toBe('same-key');
});

test('the v3 journal keeps Unicode and nested conditions outside the legacy request envelope', () => {
  const f = fixture();
  const title = '🏠'.repeat(160);
  const input = {...plan, steps: Array.from({length: 32}, () => ({kind: 'task.create', title}))};
  const body = JSON.stringify({...input, rule_id: null, expected_revision: '0'});
  const request: SequenceRequest = {action: 'save', target: null, body, scope: scope.key, key: 'original'};
  f.journal.save(request);
  expect(f.journal.open(scope.key)).toEqual(request);
  expect(sequencePlan(input).steps).toHaveLength(32);
  expect(() => sequencePlan({...input, steps: [...input.steps, input.steps[0]]})).toThrow();
  expect(() => sequencePlan({...plan, steps: [{kind: 'wait', seconds: 2_592_001}]})).toThrow();
});

test('HTTP distinguishes an original absence and validates the bounded flat saved plan', async () => {
  const wireDraft = {rule_id: 'sequence', revision: '2', title: 'First task', steps: 3};
  const transport = vi.fn(async (route: string) => {
    if (route.includes('/requests/')) return response(route, wireError('operation_missing'), 404);
    if (route.endsWith('/sequence')) return response(route, {draft: {...wireDraft, plan: JSON.stringify(plan)},
      control: null, active_trigger: null, approved_next: null, proposed_next: null,
      adoption_next: null, may_grant_tasks: true, may_admit_manual: false});
    return response(route, {drafts: [wireDraft], next_cursor: null});
  });
  const http = new HttpAutomationSequences(target, transport);
  expect(await http.drafts(scope, null).result).toEqual({items: [rule.draft], next: null});
  expect(await http.rule(scope, 'sequence').result).toEqual(rule);
  expect(await http.original(scope, {action: 'save', target: null, body: save.body,
    scope: scope.key, key: 'same-key'}).result).toEqual({kind: 'missing'});
  const schedule = {...rule, active: 'daily' as const, proposed: point(23), adoption: point(24),
    control: {revision: two, ruleRevision: two, enabled: true}};
  expect(JSON.parse(sequenceControlBody(schedule, 'adopt')).reviewed_time).toEqual(wireTime(point(24)));
});

const completed: SequenceRunDetail = {id: 'run', ruleId: 'sequence', ruleRevision: two, revision: two,
  status: 'completed', admittedAt: 10_000, deadline: null, settled: 3, total: 3, plan, matched: true, planned: null,
  availableTasks: ['now-present'],
  results: [
    {index: 0, completedAt: 10_000, deadline: null, taskOperationId: 'first-operation', taskOccurrenceId: 'now-present'},
    {index: 1, completedAt: 15_000, deadline: 15_000, taskOperationId: null, taskOccurrenceId: null},
    {index: 2, completedAt: 15_000, deadline: null, taskOperationId: 'second-operation', taskOccurrenceId: 'archived'},
  ]};

function wireRun(run = completed) {
  return {rule_id: run.ruleId, rule_revision: run.ruleRevision, run_id: run.id, revision: run.revision,
    status: run.status, admitted_at: run.admittedAt, wait_until_ms: run.deadline, settled_steps: run.settled, total_steps: run.total};
}

function detail(run = completed) {
  return {...wireRun(run), plan: JSON.stringify(run.plan), planned: null, condition_matched: run.matched,
    available_tasks: run.availableTasks, results: run.results.map(step => ({
      index: step.index, completed_at: step.completedAt, deadline_ms: step.deadline,
      task_operation_id: step.taskOperationId, task_occurrence_id: step.taskOccurrenceId,
    }))};
}

test('flat run results cover every settled position in order', async () => {
  const original = detail();
  const body = {...original, status: 'running', settled_steps: 2,
    results: [original.results[0], original.results[2]], available_tasks: ['now-present']};
  const transport = vi.fn(async route => response(route, body));
  const http = new HttpAutomationSequences(target, transport);
  await expect(http.run(scope, 'run').result).rejects.toMatchObject({code: 'invalid_response'});
  transport.mockImplementationOnce(async route => response(route, {...body, results: original.results.slice(0, 2)}));
  expect(await http.run(scope, 'run').result).toMatchObject({results: [{index: 0}, {index: 1}]});
});

test('Shopping results retain the operation without exposing an unavailable target', async () => {
  const run = {...completed, plan: shoppingPlan, settled: 1, total: 1, availableTasks: [],
    results: [{index: 0, completedAt: 10_000, deadline: null, taskOperationId: null, taskOccurrenceId: null}]};
  const effects = [{operation_id: 'shopping-proof', extra_id: 'extra', list_id: 'baking', product_id: 'flour'},
    {operation_id: 'shopping-proof', extra_id: null, list_id: null, product_id: null}];
  const body = detail(run);
  const transport = vi.fn(async route => response(route, body));
  const http = new HttpAutomationSequences(target, transport);
  for (const effect of effects) {
    transport.mockImplementationOnce(async route => response(route, {...body,
      results: [{...body.results[0], shopping: effect}]}));
    expect(await http.run(scope, 'run').result).toMatchObject({results: [{
      shopping: {operationId: effect.operation_id, extraId: effect.extra_id, listId: effect.list_id, productId: effect.product_id},
    }]});
  }
  for (const result of [{...body.results[0], index: 1, shopping: effects[0]},
    {...body.results[0], shopping: {...effects[0], list_id: 'other'}}]) {
    transport.mockImplementationOnce(async route => response(route, {...body, results: [result]}));
    await expect(http.run(scope, 'run').result).rejects.toMatchObject({code: 'invalid_response'});
  }
});

test('HTTP reads require matching Shopping version, saved origin and effect grant', async () => {
  const draft = {rule_id: 'sequence', revision: '2', title: null, steps: 1, requests_shopping: true,
    plan: JSON.stringify(shoppingPlan)};
  const body = {draft, control: null, active_trigger: null, approved_next: null, proposed_next: null,
    adoption_next: null, may_grant_tasks: false, may_admit_manual: false, may_grant_shopping: true};
  const transport = vi.fn(async route => response(route, body));
  const http = new HttpAutomationSequences(target, transport);
  expect(await http.rule(scope, 'sequence').result).toMatchObject({plan: shoppingPlan, mayGrantShopping: true,
    draft: {requestsShopping: true}});
  transport.mockImplementationOnce(async route => response(route, {...body, draft: {...draft, requests_shopping: false}}));
  await expect(http.rule(scope, 'sequence').result).rejects.toMatchObject({code: 'invalid_response'});
});

test('approval HTTP reads protect source paging and distinguish a reopened decision', async () => {
  const approvalRun: SequenceRunDetail = {...completed, plan: approvalPlan, status: 'no_action',
    settled: 0, matched: false, results: [], availableTasks: [], approvalReopened: true, sourceTaskId: 'original-task'};
  const approvalRule = {draft: {rule_id: 'sequence', revision: '2', title: 'First task',
    steps: 3, plan: JSON.stringify(approvalPlan)}, control: {rule_revision: '2', control_revision: '1', enabled: true},
    active_trigger: 'task.approved', approved_next: null, proposed_next: null, adoption_next: null,
    may_grant_tasks: true, may_admit_manual: false, approval_title: 'Clean filters'};
  const transport = vi.fn(async (route: string) => {
    if (route.includes('/tasks/definitions')) return response(route, {items: [
      {definition_id: 'chosen', title: 'Clean filters', state: 'active', priority: 'normal', tags: [], revision: '1'},
    ], next_cursor: 'next'});
    if (route.endsWith('/runs/run')) return response(route, {...detail(approvalRun),
      source_task_id: 'original-task', approval_reopened: true});
    return response(route, approvalRule);
  });
  const client = new HttpAutomationSequences(target, transport);
  expect(sequencePlan(approvalPlan)).toEqual(approvalPlan);
  expect(() => sequencePlan({...approvalPlan, version: 3})).toThrow();
  expect(() => sequencePlan({...plan, version: 4})).toThrow();
  expect(await client.sources(scope, 'after ?').result).toEqual({items: [{id: 'chosen', title: 'Clean filters'}], next: 'next'});
  expect(transport.mock.lastCall?.[0]).toContain('&cursor=after%20%3F');
  transport.mockImplementationOnce(async route => response(route, {items: [], next_cursor: null}));
  expect(await client.sources(scope, null).result).toEqual(empty);
  transport.mockImplementationOnce(async route => response(route, wireError('permission_denied'), 403));
  expect(await client.sources(scope, null).result).toBeNull();
  transport.mockImplementationOnce(async route => response(route, wireError('server_unavailable'), 503));
  await expect(client.sources(scope, null).result).rejects.toBeInstanceOf(EntryReadError);
  expect(await client.rule(scope, 'sequence').result).toMatchObject({approvalTitle: 'Clean filters', plan: approvalPlan});
  transport.mockImplementationOnce(async route => response(route, {...approvalRule, approval_title: null}));
  expect(await client.rule(scope, 'sequence').result).toMatchObject({approvalTitle: null});
  expect(await client.run(scope, 'run').result).toEqual(approvalRun);
  transport.mockImplementationOnce(async route => response(route, {...detail(approvalRun), source_task_id: null,
    approval_reopened: true}));
  expect(await client.run(scope, 'run').result).toMatchObject({sourceTaskId: null});
});

test('the controller appends bounded source pages and retires them when access changes', async () => {
  const f = fixture();
  const controller = f.owner();
  controller.bind(scope);
  const source = {id: 'chosen', title: 'Clean filters'};
  f.server.sources.mockReturnValueOnce(settled({items: [source], next: 'more'}))
    .mockReturnValueOnce(settled({items: [{id: 'another', title: 'Clean windows'}], next: null}))
    .mockReturnValueOnce(settled(null));
  await controller.handle({type: 'sources'});
  expect(f.last()?.sources).toMatchObject({items: [source]});
  await controller.handle({type: 'more-sources'});
  expect(f.server.sources).toHaveBeenLastCalledWith(scope, 'more');
  expect(f.last()?.sources?.items).toHaveLength(2);
  await controller.handle({type: 'more-sources'});
  expect(f.server.sources).toHaveBeenCalledTimes(2);
  await controller.handle({type: 'sources'});
  expect(f.last()?.sources).toBeNull();
  await controller.handle({type: 'sources'});
  expect(f.last()?.sources).toEqual(empty);
  controller.bind(null);
  expect(f.last()).toBeNull();
});

function request(action: SequenceRequest['action'], body: unknown, target: string | null = 'sequence'): SequenceRequest {
  return {action, target, body: JSON.stringify(body), scope: scope.key, key: 'same-key'};
}

test('HTTP qualifies protected preview, history and best-effort task links with bounded pages', async () => {
  const token = 'a'.repeat(64), waiting = {...completed, status: 'waiting' as const, deadline: 15_000};
  const transport = vi.fn(async (route: string, init: RequestInit) => {
    if (route.endsWith('/csrf')) return response(route, {csrf_token: token});
    if (route.endsWith('/preview')) {
      expect(init.method).toBe('POST');
      expect(init.body).toBe(JSON.stringify(plan));
      expect((init.headers as Headers).get('X-CSRF-Token')).toBe(token);
      return response(route, {matched: true, conditions: []});
    }
    if (route.endsWith('/runs/run')) return response(route, detail());
    if (route.includes('/sequence/runs')) return response(route, {runs: [wireRun(waiting)], next_cursor: 'older'});
    return response(route, {drafts: [], next_cursor: null});
  });
  const client = new HttpAutomationSequences(target, transport);
  expect(await client.run(scope, 'run').result).toEqual(completed);
  const restricted = {...completed, availableTasks: [], results: completed.results.map(step =>
    ({...step, taskOccurrenceId: null}))};
  transport.mockImplementationOnce(async route => response(route, detail(restricted)));
  expect(await client.run(scope, 'run').result).toEqual(restricted);
  expect(await client.history(scope, 'sequence', 'prior ?').result).toMatchObject({items: [{id: 'run', deadline: 15_000}], next: 'older'});
  expect(transport.mock.lastCall?.[0]).toContain('&cursor=prior%20%3F');
  expect(await client.preview(scope, plan).result).toEqual({matched: true});
  await expect(client.history(scope, 'different', null).result).rejects.toMatchObject({code: 'invalid_response'});
});

test('HTTP writes and historical originals check the exact command and member', async () => {
  const member_id = scope.memberId, requires_task_permission = false;
  const control = {revision: two, expected_control_revision: one};
  const routeForRun = '/automation/sequences/runs/run/stop';
  const transport = vi.fn(async (route: string, init: RequestInit) => {
    if (route.endsWith('/csrf')) return response(route, {csrf_token: 'a'.repeat(64)});
    if (route.endsWith(routeForRun)) return response(route, envelope({member_id, requires_task_permission,
      run_id: 'run', revision: two, status: 'cancelled'}));
    if (route.endsWith('/commands/enable')) return response(route, envelope({member_id, requires_task_permission,
      rule_id: 'sequence', rule_revision: two, control_revision: two, enabled: true}));
    if (route.endsWith('/commands/disable')) return response(route, wireError('revision_conflict'), 409);
    if (route.endsWith('/commands/adopt')) return response(route, wireError('invalid_input'), 422);
    if (route.endsWith('/commands/admit')) {
      const admission = {version: 1, binding: {installation_id: scope.context.installationId,
        channel: scope.context.channel, household_id: 'home', rule_id: 'sequence', rule_revision: 2, control_revision: 1, grant_id: 'grant'},
        run_id: 'run', admitted_at: 10_000, admitted_by: member_id, admission_actor: scope.context.subject,
        admission_key: 'same-key', planned: null, plan: JSON.stringify(plan), index: 0, condition_matched: null, wait_until_ms: null,
        halt_reason: null, status: 'queued', results: [], revision: 1};
      return response(route, envelope({member_id, requires_task_permission, run_id: 'run', admitted: JSON.stringify(admission)}));
    }
    expect(init.method).toBe('GET');
    return response(route, envelope({member_id, requires_task_permission, requires_shopping_permission: true,
      rule_id: 'sequence', revision: one}, true));
  });
  const client = new HttpAutomationSequences(target, transport);
  expect(await client.send(scope, request('stop', {revision: one}, 'run')).result).toMatchObject({kind: 'committed', runId: 'run'});
  expect(await client.send(scope, request('enable', control)).result).toMatchObject({kind: 'committed', ruleId: 'sequence'});
  expect(await client.send(scope, request('disable', control)).result).toEqual({kind: 'conflict'});
  expect(await client.send(scope, request('adopt', control)).result).toEqual({kind: 'rejected'});
  expect(await client.send(scope, request('admit', control)).result).toMatchObject({kind: 'committed', runId: 'run'});
  expect(await client.original(scope, request('save', {...shoppingPlan, rule_id: null, expected_revision: '0'}, null)).result)
    .toMatchObject({kind: 'historical', ruleId: 'sequence'});
  await expect(client.send({...scope, memberId: 'other'}, request('admit', control)).result)
    .rejects.toMatchObject({code: 'invalid_response'});
});

test('HTTP accepts and recovers the version-two receipt for a queued conditional choice', async () => {
  const choicePlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null, steps: [
    {kind: 'task.create', title: 'Before'},
    {kind: 'condition.choose', condition: {kind: 'stock_below_minimum', product_id: 'soap'},
      matching: [{kind: 'task.create', title: 'Low'}], otherwise: [{kind: 'task.create', title: 'Stocked'}]},
    {kind: 'task.create', title: 'After'},
  ]};
  const admission = {version: 2, binding: {installation_id: scope.context.installationId,
    channel: scope.context.channel, household_id: 'home', rule_id: 'sequence', rule_revision: 2,
    control_revision: 1, grant_id: 'grant'}, run_id: 'run', admitted_at: 10_000,
    admitted_by: scope.memberId, admission_actor: scope.context.subject, admission_key: 'same-key',
    planned: null, plan: JSON.stringify(choicePlan), index: 0, condition_matched: null,
    choice_matched: null, wait_until_ms: null, halt_reason: null, status: 'queued', results: [], revision: 1};
  let valid = true;
  let receiptVersion = 2;
  let receiptPlan: SequencePlan = choicePlan;
  const transport = vi.fn(async (route: string) => route.endsWith('/csrf')
    ? response(route, {csrf_token: 'a'.repeat(64)})
    : response(route, envelope({member_id: scope.memberId, requires_task_permission: true,
      run_id: 'run', admitted: JSON.stringify({...admission, version: receiptVersion,
        plan: JSON.stringify(receiptPlan), choice_matched: valid ? null : true})})));
  const client = new HttpAutomationSequences(target, transport);
  const command = request('admit', {revision: two, expected_control_revision: one});
  expect(await client.send(scope, command).result).toMatchObject({kind: 'committed', runId: 'run'});
  expect(await client.original(scope, command).result).toMatchObject({kind: 'committed', runId: 'run'});
  valid = false;
  await expect(client.original(scope, command).result).rejects.toMatchObject({code: 'invalid_response'});
  valid = true;
  receiptVersion = 3;
  receiptPlan = shoppingPlan;
  await expect(client.original(scope, command).result).rejects.toMatchObject({code: 'invalid_response'});
});

test('controller retains a later draft during recovery and clears private state on proof rejection', async () => {
  const f = fixture(), controller = f.owner(); controller.bind(scope);
  await controller.handle({type: 'drafts'});
  await controller.handle({type: 'open', id: rule.draft.id});
  await controller.handle({type: 'preview', plan});
  await controller.handle({type: 'history', id: rule.draft.id});
  expect(f.last()).toMatchObject({rule, preview: {matched: true}, history: empty});
  f.server.history.mockReturnValueOnce(settled({items: [completed], next: 'older'}));
  await controller.handle({type: 'history', id: rule.draft.id});
  await controller.handle({type: 'more-runs'});
  expect(f.server.history).toHaveBeenLastCalledWith(scope, rule.draft.id, 'older');
  f.server.run.mockReturnValueOnce(settled(completed));
  await controller.handle({type: 'run', id: 'run'});
  expect(f.last()?.run).toEqual(completed);
  f.server.send.mockReturnValueOnce(failed());
  await controller.handle(save);
  f.server.original.mockReturnValueOnce(settled({kind: 'historical', operationId: 'from-archive', ruleId: 'other', runId: null}));
  await controller.handle({type: 'recover'});
  expect(f.last()).toMatchObject({rule, run: completed, notice: 'historical', operationId: 'from-archive'});
  controller.bind({...scope, readOnly: true});
  await controller.handle(save);
  expect(f.server.send).toHaveBeenCalledOnce();
  f.server.run.mockReturnValueOnce(failed(new EntryReadError('forbidden')));
  await controller.handle({type: 'run', id: 'run'});
  expect(f.last()).toMatchObject({rule: null, history: null, run: null, notice: 'denied', operationId: null});
  controller.bind(null);
  expect(f.last()).toBeNull();
});

test('daily control and run writes retain canonical reviewed and retry records', () => {
  const f = fixture();
  const body = {revision: two, expected_control_revision: one, reviewed_time: wireTime()};
  for (const [action, payload, id] of [
    ['enable', body, 'sequence'], ['adopt', body, 'sequence'],
    ['enable', {...body, expected_control_revision: '0'}, 'sequence'],
    ['disable', {...body, reviewed_time: null}, 'sequence'],
    ['admit', {revision: two, expected_control_revision: two}, 'sequence'],
    ['stop', {revision: one}, 'run'], ['retry', {revision: two}, 'run'],
  ] as const) {
    const saved = request(action, payload, id);
    f.journal.save(saved);
    expect(f.journal.open(scope.key)).toEqual(saved);
    f.journal.clear(saved);
  }
  const edited = request('save', {...plan, rule_id: 'sequence', expected_revision: one});
  f.journal.save(edited);
  expect(f.journal.open(scope.key)).toEqual(edited);
  f.journal.clear(edited);
  expect(() => f.journal.save(request('disable', body))).toThrow();
});

test('daily pages and protected failures keep timing and access values separate', async () => {
  const daily: SequencePlan = {...plan, trigger: {kind: 'daily', time: '07:30'}, steps: [{kind: 'wait', seconds: 5}]};
  const saved = {rule_id: 'sequence', revision: two, title: null, steps: 1, plan: JSON.stringify(daily)};
  const clock = wireTime();
  const dailyView = {draft: saved, control: {rule_revision: two, control_revision: two, enabled: true},
    active_trigger: 'daily', approved_next: clock, proposed_next: clock, adoption_next: clock,
    may_grant_tasks: false, may_admit_manual: false};
  const run = {...detail(), plan: JSON.stringify(daily), status: 'queued', settled_steps: 0,
    total_steps: 1, results: [], available_tasks: [], condition_matched: null, planned: clock};
  const transport = vi.fn(async (route: string) => {
    if (route.endsWith('/csrf')) return response(route, {csrf_token: 'a'.repeat(64)});
    if (route.endsWith('/sequence')) return response(route, dailyView);
    if (route.endsWith('/run')) return response(route, run);
    if (route.includes('/requests/')) return response(route, wireError('authentication_required'), 401);
    if (route.endsWith('/preview')) return response(route, wireError('permission_denied'), 403);
    if (route.endsWith('/commands/adopt')) return response(route, envelope({member_id: scope.memberId,
      requires_task_permission: false, rule_id: 'sequence', rule_revision: two, control_revision: two, enabled: true}));
    if (route.endsWith('/commands/disable')) return response(route, envelope({member_id: scope.memberId,
      requires_task_permission: false, rule_id: 'sequence', rule_revision: two, control_revision: two, enabled: false}));
    if (route.endsWith('/automation/sequences')) return response(route, envelope({member_id: scope.memberId,
      requires_task_permission: false, rule_id: 'sequence', revision: two}));
    return response(route, wireError('permission_denied'), 403);
  });
  const http = new HttpAutomationSequences(target, transport);
  await expect(http.rule(scope, 'sequence').result).resolves.toMatchObject({plan: daily, approved: point(), proposed: point(), adoption: point()});
  await expect(http.run(scope, 'run').result).resolves.toMatchObject({plan: daily, matched: null, planned: point()});
  await expect(http.preview(scope, daily).result).rejects.toMatchObject({code: 'forbidden'});
  const body = {revision: two, expected_control_revision: two, reviewed_time: clock};
  await expect(http.original(scope, request('adopt', body)).result).rejects.toMatchObject({code: 'authentication_required'});
  await expect(http.send(scope, request('adopt', body)).result).resolves.toMatchObject({kind: 'committed'});
  await expect(http.send(scope, request('disable', {...body, expected_control_revision: one})).result).resolves.toMatchObject({kind: 'committed'});
  await expect(http.send(scope, request('save', {...daily, rule_id: 'sequence', expected_revision: one})).result).resolves.toMatchObject({kind: 'committed'});
  await expect(http.send(scope, request('admit', body)).result).rejects.toMatchObject({code: 'forbidden'});
});

test('controller preserves old bytes through journal errors and retains a successful operation on read failure', async () => {
  const f = fixture(), controller = f.owner();
  const old = vi.spyOn(f.journal, 'open').mockImplementationOnce(() => {throw new Error('incompatible bytes');});
  controller.bind(scope);
  expect(f.last()?.notice).toBe('unavailable');
  controller.bind(null);
  controller.bind(scope);
  expect(old).toHaveBeenCalledTimes(2);
  await controller.handle({type: 'more-drafts'});
  await controller.handle({type: 'more-runs'});
  await controller.handle({type: 'recover'});
  f.server.drafts.mockReturnValueOnce(settled({items: [rule.draft], next: 'page-two'}));
  await controller.handle({type: 'drafts'});
  await controller.handle({type: 'more-drafts'});
  expect(f.server.drafts).toHaveBeenLastCalledWith(scope, 'page-two');
  await controller.handle({type: 'open', id: rule.draft.id});
  f.server.send.mockReturnValueOnce(settled({kind: 'conflict'}));
  await controller.handle(save);
  expect(f.last()).toMatchObject({rule, pending: false, notice: 'conflict'});
  const write = {type: 'write', action: 'admit', target: rule.draft.id,
    body: JSON.stringify({revision: two, expected_control_revision: one})} as const;
  f.server.send.mockReturnValueOnce(settled({kind: 'committed', operationId: 'original-admission', ruleId: null, runId: 'run'}));
  await controller.handle(write);
  expect(f.last()).toMatchObject({operationId: 'original-admission', pending: false, notice: 'unavailable'});
  f.server.send.mockReturnValueOnce(settled({kind: 'committed', operationId: 'admitted', ruleId: null, runId: 'run'}));
  f.server.run.mockReturnValueOnce(settled(completed));
  await controller.handle(write);
  expect(f.last()).toMatchObject({run: completed, pending: false, operationId: 'admitted'});
  f.server.send.mockReturnValueOnce(settled({kind: 'committed', operationId: 'enabled', ruleId: 'sequence', runId: null}));
  const enable = {...write, action: 'enable'} as const;
  await controller.handle(enable);
  expect(f.last()).toMatchObject({operationId: 'enabled', rule});
  expect(f.server.rule).toHaveBeenLastCalledWith(scope, rule.draft.id);
  vi.spyOn(f.journal, 'save').mockImplementationOnce(() => {throw new Error('storage unavailable');});
  await controller.handle(enable);
  expect(f.last()).toMatchObject({pending: false, notice: 'unavailable'});
  vi.spyOn(f.journal, 'clear').mockImplementationOnce(() => {throw new Error('storage unavailable');});
  await controller.handle(enable);
  expect(f.last()).toMatchObject({pending: true, notice: 'uncertain'});
  await controller.handle({type: 'drafts'});
  expect(f.last()?.notice).toBe('uncertain');
});

test('a successful sequence read clears a stale unavailable notice and preserves write outcomes', async () => {
  const f = fixture(), controller = f.owner();
  controller.bind(scope);
  const open = {type: 'open', id: rule.draft.id} as const;
  f.server.rule.mockReturnValueOnce(failed());
  await controller.handle(open);
  expect(f.last()).toMatchObject({rule: null, notice: 'unavailable'});
  await controller.handle(open);
  expect(f.last()).toMatchObject({rule, notice: null});

  const history = {type: 'history', id: rule.draft.id} as const;
  f.server.history.mockReturnValueOnce(failed());
  await controller.handle(history);
  expect(f.last()?.notice).toBe('unavailable');
  await controller.handle(history);
  expect(f.last()).toMatchObject({history: empty, notice: null});

  await controller.handle(save);
  await controller.handle({type: 'preview', plan});
  expect(f.last()).toMatchObject({preview: {matched: true}, notice: 'saved', operationId: 'original'});
});

test('a late read or returned original cannot repaint a retired member context', async () => {
  const f = fixture(), controller = f.owner();
  await controller.handle({type: 'drafts'});
  controller.bind(scope);
  await controller.handle(save);
  expect(f.last()).toMatchObject({rule, pending: false, notice: 'saved'});
  f.server.drafts.mockClear();
  for (const lateFailure of [false, true]) {
    let succeed!: (value: typeof rule) => void, fail!: (cause: Error) => void;
    const result = new Promise<typeof rule>((resolve, reject) => {succeed = resolve; fail = reject;});
    const cancel = vi.fn();
    f.server.rule.mockReturnValueOnce({result, cancel});
    const opening = controller.handle({type: 'open', id: rule.draft.id});
    await controller.handle({type: 'preview', plan});
    expect(f.server.preview).not.toHaveBeenCalled();
    controller.bind(null);
    if (lateFailure) fail(new Error('stale'));
    else succeed(rule);
    await opening;
    expect(cancel).toHaveBeenCalledOnce();
    expect(f.last()).toBeNull();
    controller.bind(scope);
  }
  for (const scopeChange of [null, {...scope, authorization: 'changed-policy'}]) {
    let resolve!: (value: typeof empty) => void;
    f.server.drafts.mockReturnValueOnce({result: new Promise(done => {resolve = done;}), cancel: vi.fn()});
    const saving = controller.handle(save);
    await vi.waitFor(() => expect(f.server.drafts).toHaveBeenCalled());
    controller.bind(scopeChange);
    const openCount = f.server.rule.mock.calls.length;
    resolve(empty);
    await saving;
    expect(f.server.rule).toHaveBeenCalledTimes(openCount);
    controller.bind(scope);
    f.server.drafts.mockClear();
  }
  for (const kind of ['historical', 'committed'] as const) {
    f.server.send.mockReturnValueOnce(settled({kind, operationId: 'original', ruleId: null, runId: null}));
    await controller.handle(save);
    expect(f.last()).toMatchObject({pending: false, operationId: 'original'});
  }
  const original = {type: 'write', action: 'disable', target: rule.draft.id,
    body: sequenceControlBody({...rule, control: {revision: two, ruleRevision: two, enabled: true}}, 'disable')} as const;
  f.server.send.mockReturnValueOnce(settled({kind: 'historical', operationId: 'prior', ruleId: 'sequence', runId: null}));
  await controller.handle(original);
  expect(f.last()?.notice).toBe('historical');
});

afterEach(() => document.querySelectorAll('domus-automation-sequences').forEach(element => element.remove()));

test('version six keeps the two paths closed and the simple view preserves advanced edits', async () => {
  const branchPlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null, steps: [
    {kind: 'condition.choose', condition: {kind: 'stock_below_minimum', product_id: 'soap'},
      matching: [{kind: 'task.create', title: 'Buy soap'}], otherwise: [{kind: 'wait', seconds: 0}]},
    {kind: 'task.create', title: 'Store soap'},
  ]};
  expect(sequencePlan(branchPlan)).toEqual(branchPlan);
  for (const invalid of [
    {...branchPlan, version: 5},
    {...branchPlan, steps: [{...branchPlan.steps[0], matching: []}]},
    {...branchPlan, steps: [{...branchPlan.steps[0], matching: [branchPlan.steps[0]]}]},
    {...branchPlan, steps: [{...branchPlan.steps[0], script: 'run()'}]},
  ]) expect(() => sequencePlan(invalid)).toThrow();

  const component = document.createElement('domus-automation-sequences');
  const saved = {...rule, plan: branchPlan, draft: {...rule.draft, stepCount: 3}};
  const initial: SequenceView = {drafts: empty, rule: saved, run: null, history: null, preview: null,
    editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  component.view = initial;
  const intents = vi.fn();
  component.addEventListener('domus-automation-sequence-intent', intents);
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const button = (label: string) => Array.from(root.querySelectorAll('vyp-ha-button'))
    .find(element => element.state.label === label)!;
  const press = (label: string) => button(label).dispatchEvent(new CustomEvent('ha-press-request'));
  expect(root.textContent).toContain('This plan has a conditional choice');
  expect(button('Save draft')).toBeUndefined();
  press('Open Advanced editor');
  await component.updateComplete;
  root.querySelector('#step-0-matching-0')!.dispatchEvent(new CustomEvent('ha-value-request',
    {detail: {value: 'Buy more soap'}}));
  await component.updateComplete;
  press('Simple editor');
  await component.updateComplete;
  expect(root.textContent).toContain('Buy more soap');
  press('Open Advanced editor');
  await component.updateComplete;
  press('Preview');
  expect(intents.mock.lastCall?.[0].detail.plan.steps[0].matching[0].title).toBe('Buy more soap');
  component.view = {...initial, preview: {matched: true, choiceMatched: false}};
  await component.updateComplete;
  expect(root.textContent).toContain('Choice condition does not match now');
  expect(root.textContent).toContain('Otherwise');
  component.view = {...initial, preview: {matched: true, choiceMatched: true}};
  await component.updateComplete;
  expect(root.textContent).toContain('Choice condition matches now');
  press('Save draft');
  const submitted = JSON.parse(intents.mock.lastCall?.[0].detail.body);
  expect(submitted).toMatchObject({version: 6, rule_id: 'sequence', expected_revision: two});
  expect(submitted.steps[0].matching[0].title).toBe('Buy more soap');
  component.language = 'es';
  await component.updateComplete;
  expect(root.textContent).toContain('Si no se cumple');
});

test('branch trace accepts only the selected authored positions', async () => {
  const branchPlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null, steps: [
    {kind: 'condition.choose', condition: {kind: 'stock_below_minimum', product_id: 'soap'},
      matching: [{kind: 'task.create', title: 'Buy soap'}], otherwise: [{kind: 'wait', seconds: 0}]},
    {kind: 'task.create', title: 'Store soap'},
  ]};
  const task = (index: number, id: string) => ({index, completed_at: 10_000, deadline_ms: null,
    task_operation_id: 'op-' + id, task_occurrence_id: id});
  const raw = {...wireRun(completed), plan: JSON.stringify(branchPlan), settled_steps: 2, total_steps: 3,
    chosen_path: 'matching', skipped_steps: 1, choice_matched: true,
    results: [task(1, 'soap-task'), task(3, 'store-task')], available_tasks: ['soap-task', 'store-task'],
    planned: null, condition_matched: true};
  const transport = vi.fn(async route => response(route, raw));
  const http = new HttpAutomationSequences(target, transport);
  expect(await http.run(scope, 'run').result).toMatchObject({choiceMatched: true, chosenPath: 'matching',
    skippedSteps: 1, results: [{index: 1}, {index: 3}]});
  transport.mockImplementationOnce(async route => response(route, {...raw, settled_steps: 1,
    results: [task(3, 'store-task')], available_tasks: ['store-task']}));
  await expect(http.run(scope, 'run').result).rejects.toMatchObject({code: 'invalid_response'});
  const wait = {index: 2, completed_at: 10_000, deadline_ms: 10_000,
    task_operation_id: null, task_occurrence_id: null};
  transport.mockImplementationOnce(async route => response(route, {...raw,
    results: [wait, task(3, 'store-task')]}));
  await expect(http.run(scope, 'run').result).rejects.toMatchObject({code: 'invalid_response'});
  transport.mockImplementationOnce(async route => response(route, {...raw,
    choice_matched: false, chosen_path: 'otherwise',
    results: [wait, task(3, 'store-task')], available_tasks: ['store-task']}));
  expect(await http.run(scope, 'run').result).toMatchObject({choiceMatched: false,
    results: [{index: 2}, {index: 3}]});
  transport.mockImplementationOnce(async route => response(route, {...raw,
    choice_matched: false, chosen_path: 'otherwise'}));
  await expect(http.run(scope, 'run').result).rejects.toMatchObject({code: 'invalid_response'});
  transport.mockImplementationOnce(async route => response(route, {...raw, choice_matched: null, chosen_path: null}));
  await expect(http.run(scope, 'run').result).rejects.toMatchObject({code: 'invalid_response'});
  const beforePlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null,
    steps: [{kind: 'task.create', title: 'Before'}, ...branchPlan.steps]};
  const before = {...raw, status: 'running', plan: JSON.stringify(beforePlan), settled_steps: 1, total_steps: 4,
    choice_matched: null, chosen_path: null, skipped_steps: 0,
    results: [task(0, 'before-task')], available_tasks: ['before-task']};
  transport.mockImplementationOnce(async route => response(route, before));
  expect(await http.run(scope, 'run').result).toMatchObject({choiceMatched: null, results: [{index: 0}]});
  transport.mockImplementationOnce(async route => response(route, {...before,
    results: [task(2, 'soap-task')], available_tasks: ['soap-task']}));
  await expect(http.run(scope, 'run').result).rejects.toMatchObject({code: 'invalid_response'});
});

test('branch preview reports the sampled path and opens Shopping options for either branch', async () => {
  const branchPlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null, steps: [
    {kind: 'condition.choose', condition: {kind: 'all', children: [
      {kind: 'stock_below_minimum', product_id: 'soap'},
      {kind: 'not', child: {kind: 'stock_below_minimum', product_id: 'flour'}},
    ]}, matching: [{kind: 'wait', seconds: 0}], otherwise: [shoppingStep]},
  ]};
  expect(sequencePlan(branchPlan)).toEqual(branchPlan);
  const token = 'a'.repeat(64);
  const transport = vi.fn(async (route: string) => route.endsWith('/csrf')
    ? response(route, {csrf_token: token}) : response(route, {matched: true, conditions: [],
      choice_matched: false, choice_conditions: []}));
  const http = new HttpAutomationSequences(target, transport);
  expect(await http.preview(scope, branchPlan).result).toEqual({matched: true, choiceMatched: false});
  transport.mockImplementationOnce(async route => response(route, {csrf_token: token}));
  transport.mockImplementationOnce(async route => response(route, {matched: true, conditions: [],
    choice_matched: true, choice_conditions: 'invalid'}));
  await expect(http.preview(scope, branchPlan).result).rejects.toMatchObject({code: 'invalid_response'});

  const f = fixture(), controller = f.owner();
  f.inventory.read.mockReturnValue(settled({mayManage: false, mayShop: false, mayRequest: true,
    products: [], locations: [], cursor: null}));
  const defaultList = {id: 'general', isDefault: true, label: 'General', revision: one, createdAt: '0'};
  f.inventory.shoppingListCatalog.mockReturnValue(settled({defaultList, lists: [defaultList],
    mayManage: false, cursor: null}));
  f.server.rule.mockReturnValueOnce(settled({...rule, plan: branchPlan}));
  controller.bind(scope);
  await controller.handle({type: 'open', id: 'sequence'});
  expect(f.inventory.read).toHaveBeenCalledOnce();
  expect(f.inventory.shoppingListCatalog).toHaveBeenCalledOnce();
});

test('a new Advanced choice edits both paths and refuses an incomplete condition', async () => {
  const component = document.createElement('domus-automation-sequences');
  const initial: SequenceView = {drafts: empty, rule: null, run: null, history: null, preview: null,
    editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  component.view = initial;
  const intents = vi.fn();
  component.addEventListener('domus-automation-sequence-intent', intents);
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const buttons = (label: string) => Array.from(root.querySelectorAll('vyp-ha-button'))
    .filter(element => element.state.label === label);
  const press = (label: string, index = 0) => buttons(label)[index].dispatchEvent(new CustomEvent('ha-press-request'));
  const field = (id: string, value: string) => root.querySelector('#' + id)!
    .dispatchEvent(new CustomEvent('ha-value-request', {detail: {value}}));
  expect(buttons('Add conditional choice')).toHaveLength(0);
  press('Advanced editor');
  await component.updateComplete;
  press('Add conditional choice');
  await component.updateComplete;
  field('step-0', 'Prepare');
  field('step-1-matching-0', 'Buy soap');
  press('Save draft');
  await component.updateComplete;
  expect(root.textContent).toContain('Check the title, condition');
  expect(intents).not.toHaveBeenCalled();
  field('stock-product-choice-1', 'soap');
  await component.updateComplete;
  press('Add wait to this path', 1);
  await component.updateComplete;
  expect(root.querySelector('#step-1-otherwise-0')).not.toBeNull();
  press('Save draft');
  const authored = JSON.parse(intents.mock.lastCall?.[0].detail.body);
  expect(authored).toMatchObject({version: 6, rule_id: null, expected_revision: '0', steps: [
    {kind: 'task.create', title: 'Prepare'},
    {kind: 'condition.choose', condition: {kind: 'stock_below_minimum', product_id: 'soap'},
      matching: [{kind: 'task.create', title: 'Buy soap'}], otherwise: [{kind: 'wait', seconds: 0}]},
  ]});
  press('Simple editor');
  await component.updateComplete;
  expect(root.textContent).toContain('Buy soap');
  press('Open Advanced editor');
  await component.updateComplete;
  expect(root.querySelector('#step-1-otherwise-0')).not.toBeNull();
  const matching = Array.from(root.querySelectorAll('fieldset')).find(fieldset =>
    fieldset.querySelector('legend')?.textContent === 'If condition matches')!;
  Array.from(matching.querySelectorAll('vyp-ha-button')).find(button =>
    button.state.label.startsWith('Remove'))!.dispatchEvent(new CustomEvent('ha-press-request'));
  await component.updateComplete;
  press('Save draft');
  await component.updateComplete;
  expect(root.textContent).toContain('Check the title, condition');
  expect(JSON.parse(intents.mock.lastCall?.[0].detail.body).steps[1].matching).toHaveLength(1);
});

test('adding a choice at the task limit keeps its matching path within the plan budget', async () => {
  for (const taskCount of [31, 32]) {
    const component = document.createElement('domus-automation-sequences');
    const intents = vi.fn();
    component.addEventListener('domus-automation-sequence-intent', intents);
    const steps = Array.from({length: taskCount}, (_, index) =>
      ({kind: 'task.create' as const, title: 'Task ' + index}));
    const view: SequenceView = {drafts: empty, rule: {...rule, plan: {...plan, steps}},
      run: null, history: null, preview: null, editRevision: 1, busy: false, pending: false,
      readOnly: false, notice: null, operationId: null};
    component.view = view;
    document.body.append(component);
    await component.updateComplete;
    const root = component.shadowRoot!;
    const control = (label: string) => Array.from(root.querySelectorAll('vyp-ha-button'))
      .find(button => button.state.label === label)!;
    const press = async (label: string) => {
      control(label).dispatchEvent(new CustomEvent('ha-press-request'));
      await component.updateComplete;
    };
    await press('Advanced editor');
    expect(control('Add conditional choice').disabled).toBe(false);
    await press('Add conditional choice');
    const matching = root.querySelector('#step-' + taskCount + '-matching-0');
    expect(matching).not.toBeNull();
    matching!.dispatchEvent(new CustomEvent('ha-value-request', {detail: {value: '1'}}));
    await component.updateComplete;
    root.querySelector('#stock-product-choice-' + taskCount)!
      .dispatchEvent(new CustomEvent('ha-value-request', {detail: {value: 'soap'}}));
    await component.updateComplete;
    expect(control('Add task').disabled).toBe(true);
    expect(control('Add task to this path').disabled).toBe(true);
    await press('Preview');
    const authored = intents.mock.lastCall?.[0].detail.plan as SequencePlan;
    expect(authored.steps[taskCount]).toMatchObject({kind: 'condition.choose', matching: [
      taskCount === 31 ? {kind: 'task.create', title: '1'} : {kind: 'wait', seconds: 1},
    ]});
    expect(authored.steps.reduce((total, step) => total + (step.kind === 'task.create' ? 1
      : step.kind === 'condition.choose' ? step.matching.filter(effect => effect.kind === 'task.create').length : 0), 0))
      .toBe(32);
    component.remove();
  }
});

test('run history names the chosen, skipped and pending paths in both languages', async () => {
  const branchPlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null, steps: [
    {kind: 'condition.choose', condition: {kind: 'stock_below_minimum', product_id: 'soap'},
      matching: [{kind: 'task.create', title: 'Buy soap'}], otherwise: [{kind: 'wait', seconds: 0}]},
    {kind: 'task.create', title: 'Store soap'},
  ]};
  const trueRun: SequenceRunDetail = {...completed, plan: branchPlan, settled: 2, total: 3,
    chosenPath: 'matching', choiceMatched: true, skippedSteps: 1,
    results: [{index: 1, completedAt: 10_000, deadline: null, taskOperationId: 'buy-op', taskOccurrenceId: 'buy-task'},
      {index: 3, completedAt: 10_001, deadline: null, taskOperationId: 'store-op', taskOccurrenceId: 'store-task'}],
    availableTasks: ['buy-task', 'store-task']};
  const component = document.createElement('domus-automation-sequences');
  const initial: SequenceView = {drafts: empty, rule: {...rule, plan: branchPlan,
    draft: {...rule.draft, stepCount: 3}}, run: trueRun, history: {items: [trueRun], next: null},
    preview: null, editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  component.view = initial;
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  expect(root.textContent).toContain('Chosen path: If condition matches');
  expect(root.textContent).toContain('Otherwise · Wait in seconds · 0 · Skipped');
  expect(Array.from(root.querySelectorAll('vyp-ha-button')).some(button =>
    button.state.label.includes('2 + 1 Skipped/3'))).toBe(true);
  const falseRun: SequenceRunDetail = {...trueRun, chosenPath: 'otherwise', choiceMatched: false,
    results: [{index: 2, completedAt: 10_000, deadline: 10_000, taskOperationId: null, taskOccurrenceId: null},
      trueRun.results[1]], availableTasks: ['store-task']};
  component.view = {...initial, run: falseRun};
  await component.updateComplete;
  expect(root.textContent).toContain('Chosen path: Otherwise');
  expect(root.textContent).toContain('If condition matches · Buy soap · Skipped');
  component.view = {...initial, run: {...trueRun, status: 'running', settled: 0,
    chosenPath: null, choiceMatched: null, skippedSteps: 0, results: [], availableTasks: []}};
  await component.updateComplete;
  expect(root.textContent).toMatch(/Add conditional choice ·\s+Upcoming/u);
  component.language = 'es';
  await component.updateComplete;
  expect(root.textContent).toMatch(/Añadir elección condicional ·\s+Pendiente/u);
});

test('advanced path controls reorder effects, retain Shopping input and remove a choice', async () => {
  const branchPlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null, steps: [
    {kind: 'condition.choose', condition: {kind: 'stock_below_minimum', product_id: 'soap'},
      matching: [{kind: 'task.create', title: 'Buy soap'}, {kind: 'wait', seconds: 1}], otherwise: [shoppingStep]},
    {kind: 'task.create', title: 'Store soap'},
  ]};
  const component = document.createElement('domus-automation-sequences');
  const initial: SequenceView = {drafts: empty, rule: {...rule, plan: branchPlan,
    draft: {...rule.draft, stepCount: 4, requestsShopping: true}}, run: null, history: null, preview: null,
    editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  component.view = initial;
  const intents = vi.fn();
  component.addEventListener('domus-automation-sequence-intent', intents);
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  expect(root.textContent).toContain('Shopping request · flour · 500.5 grams · baking');
  const press = (label: string, index = 0) => Array.from(root.querySelectorAll('vyp-ha-button'))
    .filter(element => element.state.label === label)[index].dispatchEvent(new CustomEvent('ha-press-request'));
  press('Open Advanced editor');
  await component.updateComplete;
  press('Move down · 1. Task title');
  await component.updateComplete;
  expect(root.querySelector('#step-0-matching-0')).toHaveProperty('value', '1');
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('step-0-matching-1'));
  press('Move up · 2. Task title');
  await component.updateComplete;
  expect(root.querySelector('#step-0-matching-0')).toHaveProperty('value', 'Buy soap');
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('step-0-matching-0'));
  root.querySelector('#step-0-matching-0')!.dispatchEvent(new CustomEvent('ha-value-request',
    {detail: {value: 'Buy more soap'}}));
  await component.updateComplete;
  expect(root.querySelector('#step-0-matching-0')).toHaveProperty('value', 'Buy more soap');
  press('Add task to this path');
  await component.updateComplete;
  expect(root.querySelector('#step-0-matching-2')).not.toBeNull();
  press('Remove · 3. Task title');
  await component.updateComplete;
  press('Add Shopping request to this path');
  await component.updateComplete;
  expect(intents.mock.lastCall?.[0].detail).toEqual({type: 'shopping-options'});
  component.view = {...initial, shoppingProducts: empty, shoppingLists: empty};
  await component.updateComplete;
  intents.mockClear();
  press('Add Shopping request to this path', 1);
  await component.updateComplete;
  expect(intents).not.toHaveBeenCalled();
  press('Move down');
  await component.updateComplete;
  expect(root.querySelector('#stock-product-choice-1')).not.toBeNull();
  press('Move up');
  await component.updateComplete;
  expect(root.querySelector('#stock-product-choice-0')).not.toBeNull();
  press('Remove · 2. Task title');
  await component.updateComplete;
  expect(root.querySelector('#stock-product-choice-0')).not.toBeNull();
  press('Remove');
  await component.updateComplete;
  expect(root.querySelector('#stock-product-choice-0')).toBeNull();
  press('Add task');
  await component.updateComplete;
  expect(root.querySelector('#step-0')).not.toBeNull();
});

test('removing a branch effect restores keyboard focus within its path', async () => {
  const choicePlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null, steps: [
    {kind: 'condition.choose', condition: {kind: 'stock_below_minimum', product_id: 'soap'},
      matching: [{kind: 'task.create', title: 'First'}, {kind: 'task.create', title: 'Second'},
        {kind: 'task.create', title: 'Third'}], otherwise: [{kind: 'wait', seconds: 1}]},
  ]};
  const component = document.createElement('domus-automation-sequences');
  component.view = {drafts: empty, rule: {...rule, plan: choicePlan}, run: null, history: null,
    preview: null, editRevision: 1, busy: false, pending: false, readOnly: false,
    notice: null, operationId: null};
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const button = (label: string, fieldset?: Element) => Array.from((fieldset ?? root).querySelectorAll('vyp-ha-button'))
    .find(control => control.state.label === label)!;
  button('Open Advanced editor').dispatchEvent(new CustomEvent('ha-press-request'));
  await component.updateComplete;
  const remove = async (id: string) => {
    const row = root.querySelector('#' + id)!.closest('li')!;
    const control = Array.from(row.querySelectorAll('vyp-ha-button'))
      .find(item => item.state.label.startsWith('Remove ·'))!;
    control.focus();
    expect(root.activeElement).toBe(control);
    control.dispatchEvent(new CustomEvent('ha-press-request'));
    await component.updateComplete;
  };
  await remove('step-0-matching-1');
  expect(root.querySelector('#step-0-matching-1')).toHaveProperty('value', 'Third');
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('step-0-matching-1'));
  await remove('step-0-matching-1');
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('step-0-matching-0'));
  await remove('step-0-matching-0');
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('add-branch-wait-0-matching'));
  await remove('step-0-otherwise-0');
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('add-branch-wait-0-otherwise'));

  const matching = root.querySelector('#add-branch-wait-0-matching')!.closest('fieldset')!;
  button('Add Shopping request to this path', matching).dispatchEvent(new CustomEvent('ha-press-request'));
  await component.updateComplete;
  expect(root.querySelector('#step-0-matching-0')).toHaveProperty('disabled', true);
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('add-branch-wait-0-matching'));
  button('Add task to this path', matching).dispatchEvent(new CustomEvent('ha-press-request'));
  await component.updateComplete;
  const shoppingRow = root.querySelector('#step-0-matching-0')!.closest('li')!;
  Array.from(shoppingRow.querySelectorAll('vyp-ha-button'))
    .find(control => control.state.label.startsWith('Move down ·'))!
    .dispatchEvent(new CustomEvent('ha-press-request'));
  await component.updateComplete;
  expect(root.querySelector('#step-0-matching-1')).toHaveProperty('disabled', true);
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('add-branch-wait-0-matching'));
  await remove('step-0-matching-0');
  expect(root.querySelector('#step-0-matching-0')).toHaveProperty('disabled', true);
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('add-branch-wait-0-matching'));
});

test('moving or removing a choice clears its previous preview', async () => {
  const choicePlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null, steps: [
    {kind: 'condition.choose', condition: {kind: 'stock_below_minimum', product_id: 'soap'},
      matching: [{kind: 'wait', seconds: 1}], otherwise: []},
    {kind: 'task.create', title: 'After choice'},
  ]};
  const component = document.createElement('domus-automation-sequences');
  const initial: SequenceView = {drafts: empty, rule: {...rule, plan: choicePlan}, run: null, history: null,
    preview: null, editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  component.view = initial;
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const press = async (label: string) => {
    Array.from(root.querySelectorAll('vyp-ha-button')).find(button => button.state.label === label)!
      .dispatchEvent(new CustomEvent('ha-press-request'));
    await component.updateComplete;
  };
  await press('Open Advanced editor');
  await press('Preview');
  component.view = {...initial, preview: {matched: true, choiceMatched: true}};
  await component.updateComplete;
  expect(root.textContent).toContain('Possible paths in this plan');
  await press('Move down');
  expect(root.textContent).not.toContain('Possible paths in this plan');
  expect(root.textContent).not.toContain('The condition is met now.');
  await press('Preview');
  component.view = {...initial, preview: {matched: true, choiceMatched: true}};
  await component.updateComplete;
  expect(root.textContent).toContain('Possible paths in this plan');
  await press('Remove');
  expect(root.querySelector('#stock-product-choice-1')).toBeNull();
  expect(root.textContent).not.toContain('Possible paths in this plan');
  expect(root.textContent).not.toContain('The condition is met now.');
});

test('sequence selectors localize their empty prompt in both languages', async () => {
  const branchPlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null, steps: [
    {kind: 'condition.choose', condition: {kind: 'stock_below_minimum', product_id: 'flour'},
      matching: [shoppingStep], otherwise: [{kind: 'wait', seconds: 0}]},
  ]};
  const component = document.createElement('domus-automation-sequences');
  component.language = 'es';
  component.view = {drafts: empty, rule: {...rule, plan: branchPlan}, run: null, history: null, preview: null,
    editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const button = Array.from(root.querySelectorAll('vyp-ha-button'))
    .find(element => element.state.label === 'Abrir editor avanzado')!;
  button.dispatchEvent(new CustomEvent('ha-press-request'));
  await component.updateComplete;
  const prompts = () => Array.from(root.querySelectorAll('vyp-ha-select'))
    .map(element => element.state.placeholder);
  expect(prompts()).toHaveLength(5);
  expect(prompts()).toEqual(Array(5).fill('Elige una opción'));
  component.language = 'en';
  await component.updateComplete;
  expect(prompts()).toEqual(Array(5).fill('Select an option'));
});

test('Simple choice summary shows unsaved Shopping product, unit and destination in both languages', async () => {
  const branchPlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null, steps: [
    {kind: 'condition.choose', condition: {kind: 'stock_below_minimum', product_id: 'flour'},
      matching: [shoppingStep], otherwise: [{kind: 'wait', seconds: 0}]},
  ]};
  const component = document.createElement('domus-automation-sequences');
  component.view = {drafts: empty, rule: {...rule, plan: branchPlan}, run: null, history: null, preview: null,
    editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null,
    shoppingProducts: {items: [{id: 'flour', name: 'Flour', unit: 'gram'},
      {id: 'tea', name: 'Tea', unit: 'piece'}], next: null},
    shoppingLists: {items: [{id: 'baking', label: 'Baking'}, {id: 'weekly', label: 'Weekly'}], next: null}};
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const summary = () => root.querySelector('.editor')!.textContent!;
  const press = (label: string) => Array.from(root.querySelectorAll('vyp-ha-button'))
    .find(element => element.state.label === label)!.dispatchEvent(new CustomEvent('ha-press-request'));
  expect(summary()).toContain('Shopping request · Flour · 500.5 grams · Baking');
  press('Open Advanced editor');
  await component.updateComplete;
  root.querySelector('#step-0-matching-0')!.dispatchEvent(new CustomEvent('ha-select-request',
    {detail: {value: 'tea'}}));
  await component.updateComplete;
  root.querySelector('#shopping-list-0-matching-0')!.dispatchEvent(new CustomEvent('ha-select-request',
    {detail: {value: 'weekly'}}));
  await component.updateComplete;
  root.querySelector('#quantity-0-matching-0')!.dispatchEvent(new CustomEvent('ha-value-request',
    {detail: {value: '3'}}));
  await component.updateComplete;
  press('Simple editor');
  await component.updateComplete;
  expect(summary()).toContain('Shopping request · Tea · 3 pieces · Weekly');
  expect(summary()).not.toContain('Shopping request · Flour');
  component.language = 'es';
  await component.updateComplete;
  expect(summary()).toContain('Solicitud de compra · Tea · 3 unidades · Weekly');
  component.language = 'en';
  await component.updateComplete;
  press('Open Advanced editor');
  await component.updateComplete;
  press('Add Shopping request to this path');
  await component.updateComplete;
  press('Simple editor');
  await component.updateComplete;
  expect(summary()).toContain('Shopping request · Pantry product · Quantity to request · Destination shopping list');
});

test('moving a grouped or negated choice restores focus to its rendered condition', async () => {
  for (const condition of [
    {kind: 'not', child: {kind: 'stock_below_minimum', product_id: 'soap'}} as const,
    {kind: 'all', children: [{kind: 'stock_below_minimum', product_id: 'soap'}]} as const,
  ]) {
    const component = document.createElement('domus-automation-sequences');
    component.view = {drafts: empty, rule: {...rule, plan: {version: 6, trigger: {kind: 'manual'}, condition: null,
      steps: [{kind: 'condition.choose', condition, matching: [{kind: 'task.create', title: 'Buy soap'}], otherwise: []},
        {kind: 'task.create', title: 'Later task'}]}}, run: null, history: null, preview: null,
    editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
    document.body.append(component);
    await component.updateComplete;
    const root = component.shadowRoot!;
    const press = (label: string) => Array.from(root.querySelectorAll('vyp-ha-button'))
      .find(button => button.state.label === label)!.dispatchEvent(new CustomEvent('ha-press-request'));
    press('Open Advanced editor');
    await component.updateComplete;
    press('Move down');
    await component.updateComplete;
    await vi.waitFor(() => expect(root.activeElement?.id).toBe('stock-product-choice-1-0'));
    press('Move up');
    await component.updateComplete;
    await vi.waitFor(() => expect(root.activeElement?.id).toBe('stock-product-choice-0-0'));
    component.remove();
  }
});

test('a branching revision is visible during conflict review without discarding local flat edits', async () => {
  const branchPlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null, steps: [
    {kind: 'condition.choose', condition: {kind: 'stock_below_minimum', product_id: 'soap'},
      matching: [{kind: 'task.create', title: 'Buy soap'}],
      otherwise: [{kind: 'task.create', title: 'Use stocked soap'}]},
  ]};
  const component = document.createElement('domus-automation-sequences');
  const initial: SequenceView = {drafts: empty, rule, run: null, history: null, preview: null,
    editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  const intents = vi.fn();
  component.addEventListener('domus-automation-sequence-intent', intents);
  component.view = initial;
  document.body.append(component);
  await component.updateComplete;
  component.view = {...initial, rule: {...rule, plan: branchPlan, draft: {...rule.draft, revision: three, stepCount: 1}},
    editConflict: {id: 'sequence', revision: two}};
  await component.updateComplete;
  const root = component.shadowRoot!;
  const review = root.querySelector('[aria-labelledby="latest-conflict-draft"]')!;
  expect(review.textContent).toContain('If condition matches / Otherwise');
  expect(review.textContent).toContain('Product ID for stock below minimum · soap');
  expect(review.textContent).toContain('Buy soap');
  expect(review.textContent).toContain('Use stocked soap');
  component.view = {...initial, rule: {...rule, plan: {...branchPlan, steps: [{...branchPlan.steps[0],
    otherwise: []} as SequencePlan['steps'][number]]}, draft: {...rule.draft, revision: three, stepCount: 1}},
  editConflict: {id: 'sequence', revision: two}};
  await component.updateComplete;
  expect(review.textContent).toContain('No steps in this path.');
  component.language = 'es';
  await component.updateComplete;
  expect(review.textContent).toContain('No hay pasos en esta ruta.');
  component.language = 'en';
  await component.updateComplete;
  const keep = Array.from(root.querySelectorAll('vyp-ha-button')).find(button =>
    button.state.label === 'Keep my edits for the next revision')!;
  keep.dispatchEvent(new CustomEvent('ha-press-request'));
  await component.updateComplete;
  const saveButton = Array.from(root.querySelectorAll('vyp-ha-button')).find(button =>
    button.state.label === 'Save draft')!;
  saveButton.dispatchEvent(new CustomEvent('ha-press-request'));
  expect(JSON.parse(intents.mock.lastCall?.[0].detail.body)).toMatchObject({version: 3,
    expected_revision: three, steps: plan.steps});
});

test('a denied branch shows Shopping help only when the chosen path still needs it', async () => {
  const branchPlan: SequencePlan = {version: 6, trigger: {kind: 'manual'}, condition: null, steps: [
    {kind: 'condition.choose', condition: {kind: 'stock_below_minimum', product_id: 'soap'},
      matching: [shoppingStep], otherwise: [{kind: 'wait', seconds: 0}]},
  ]};
  const denied: SequenceRunDetail = {...completed, plan: branchPlan, status: 'denied', settled: 0, total: 2,
    chosenPath: 'matching', choiceMatched: true, skippedSteps: 1, results: [], availableTasks: []};
  const component = document.createElement('domus-automation-sequences');
  const initial: SequenceView = {drafts: empty, rule: null, run: denied, history: null, preview: null,
    editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  component.view = initial;
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  expect(root.textContent).toContain('Review the Shopping permission');
  component.view = {...initial, run: {...denied, chosenPath: 'otherwise', choiceMatched: false}};
  await component.updateComplete;
  expect(root.textContent).not.toContain('Review the Shopping permission');
  component.view = {...initial, run: {...denied, chosenPath: null, choiceMatched: null, skippedSteps: 0}};
  await component.updateComplete;
  expect(root.textContent).not.toContain('Review the Shopping permission');
  component.view = {...initial, run: {...denied, settled: 1,
    results: [{index: 1, completedAt: 10_000, deadline: null, taskOperationId: null, taskOccurrenceId: null,
      shopping: {operationId: 'shopping-op', extraId: 'extra', listId: 'baking', productId: 'flour'}}]}};
  await component.updateComplete;
  expect(root.textContent).not.toContain('Review the Shopping permission');
  const taskBeforeShopping: SequencePlan = {...branchPlan, steps: [{kind: 'condition.choose',
    condition: {kind: 'stock_below_minimum', product_id: 'soap'},
    matching: [{kind: 'task.create', title: 'First task'}, shoppingStep], otherwise: []}]};
  component.view = {...initial, run: {...denied, plan: taskBeforeShopping, settled: 0, results: []}};
  await component.updateComplete;
  expect(root.textContent).not.toContain('Review the Shopping permission');
  component.view = {...initial, run: {...denied, plan: taskBeforeShopping, settled: 1,
    results: [{index: 1, completedAt: 10_000, deadline: null, taskOperationId: 'task-op',
      taskOccurrenceId: 'task', shopping: undefined}]}};
  await component.updateComplete;
  expect(root.textContent).toContain('Review the Shopping permission');
  component.view = {...initial, run: {...denied, plan: {...taskBeforeShopping,
    steps: [...taskBeforeShopping.steps, shoppingStep]}, choiceMatched: null, chosenPath: null,
    settled: 0, results: []}};
  await component.updateComplete;
  expect(root.textContent).not.toContain('Review the Shopping permission');
});

test('Shopping authoring keeps the selected quantity and names through review and links settled results', async () => {
  const component = document.createElement('domus-automation-sequences');
  const initial: SequenceView = {drafts: empty, rule: null, run: null, history: null, preview: null, editRevision: 1,
    busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  const product = {id: 'flour', name: 'Flour', unit: 'gram' as const};
  const list = {id: 'baking', label: 'Baking'};
  component.view = initial;
  const intents = vi.fn();
  component.addEventListener('domus-automation-sequence-intent', intents);
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const button = (label: string) => Array.from(root.querySelectorAll('vyp-ha-button'))
    .find(element => element.state.label.startsWith(label))!;
  const press = (label: string) => button(label).dispatchEvent(new CustomEvent('ha-press-request'));
  const choose = (id: string, value: string) => root.querySelector('#' + id)!
    .dispatchEvent(new CustomEvent('ha-select-request', {detail: {value}}));
  press('Add Shopping request');
  await component.updateComplete;
  expect(intents.mock.lastCall?.[0].detail).toEqual({type: 'shopping-options'});
  press('Remove · 1.');
  await component.updateComplete;
  component.view = {...initial, shoppingProducts: empty, shoppingLists: empty};
  await component.updateComplete;
  expect(root.textContent).toContain('Add a Pantry product');
  expect(root.querySelector('vyp-ha-select#step-0')).toHaveProperty('disabled', true);
  press('Load products and lists');
  expect(intents.mock.lastCall?.[0].detail).toEqual({type: 'shopping-options'});
  const choices = {shoppingProducts: {items: [product], next: 'more-products'},
    shoppingLists: {items: [list], next: 'more-lists'}};
  component.view = {...initial, ...choices};
  await component.updateComplete;
  press('More products');
  expect(intents.mock.lastCall?.[0].detail).toEqual({type: 'shopping-options', next: 'products'});
  press('More shopping lists');
  expect(intents.mock.lastCall?.[0].detail).toEqual({type: 'shopping-options', next: 'lists'});
  choose('step-0', 'unavailable');
  choose('shopping-list-0', 'unavailable');
  press('Save draft');
  await component.updateComplete;
  expect(root.textContent).toContain('Choose a product and list');
  choose('step-0', 'flour');
  await component.updateComplete;
  choose('shopping-list-0', 'baking');
  await component.updateComplete;
  root.querySelector('#quantity-0')!.dispatchEvent(new CustomEvent('ha-value-request', {detail: {value: '500.5'}}));
  component.view = {...initial, ...choices, notice: 'shoppingOptionsDenied'};
  await component.updateComplete;
  expect(root.querySelector('vyp-ha-feedback')).toMatchObject({state: {
    message: 'Could not access products and shopping lists. Check your access and try again.',
  }});
  press('Load products and lists');
  expect(intents.mock.lastCall?.[0].detail).toEqual({type: 'shopping-options'});
  press('Save draft');
  expect(JSON.parse(intents.mock.lastCall?.[0].detail.body)).toMatchObject(shoppingPlan);
  press('Add wait');
  await component.updateComplete;
  root.querySelector('#quantity-0')!.dispatchEvent(new CustomEvent('ha-value-request', {detail: {value: '501.5'}}));
  press('Save draft');
  expect(JSON.parse(intents.mock.lastCall?.[0].detail.body).steps).toEqual([
    {...shoppingStep, quantity: '501.5'}, {kind: 'wait', seconds: 0},
  ]);
  press('Remove · 2.');
  await component.updateComplete;
  root.querySelector('#quantity-0')!.dispatchEvent(new CustomEvent('ha-value-request', {detail: {value: '500.5'}}));

  component.view = {...initial, ...choices, sources: {items: [{id: 'chosen', title: 'Clean filters'}], next: null}};
  await component.updateComplete;
  root.querySelectorAll('vyp-ha-select')[0].dispatchEvent(new CustomEvent('ha-select-request', {detail: {value: 'task.approved'}}));
  await component.updateComplete;
  root.querySelectorAll('vyp-ha-select')[1].dispatchEvent(new CustomEvent('ha-select-request', {detail: {value: 'chosen'}}));
  await component.updateComplete;
  press('Save draft');
  expect(JSON.parse(intents.mock.lastCall?.[0].detail.body)).toMatchObject({...shoppingPlan, trigger: approvalPlan.trigger});
  const draft = {...rule.draft, title: null, requestsShopping: true as const};
  const saved = {...initial, ...choices, drafts: {items: [draft], next: null}, editRevision: 2,
    rule: {...rule, draft, plan: shoppingPlan, mayGrantShopping: false}};
  component.view = saved;
  await component.updateComplete;
  expect(button('Open sequence · Shopping sequence')).toBeDefined();
  expect(button('Enable revision').disabled).toBe(true);
  expect(root.textContent).toContain('You need permission to add Shopping requests');
  const granted = {...saved, rule: {...saved.rule, mayGrantShopping: true}};
  component.view = granted;
  await component.updateComplete;
  press('Enable revision');
  await component.updateComplete;
  const dialog = root.querySelector('vyp-ha-dialog')!;
  expect(dialog.state.description).toMatch(/Flour.*500\.5.*Baking/);
  dialog.dispatchEvent(new CustomEvent('ha-dialog-request', {detail: {action: 'confirm'}}));
  expect(intents.mock.lastCall?.[0].detail.action).toBe('enable');

  const result = {index: 0, completedAt: 10_000, deadline: null, taskOperationId: null, taskOccurrenceId: null,
    shopping: {operationId: 'shopping-proof', extraId: 'extra', listId: 'baking', productId: 'flour'}};
  const settled = {...completed, plan: shoppingPlan, settled: 1, total: 1, availableTasks: [], results: [result]};
  component.view = {...granted, run: settled};
  await component.updateComplete;
  expect(root.querySelector('a[href="#shopping/list:baking/product:flour"]')).not.toBeNull();
  component.view = {...initial, rule: granted.rule, run: {...settled,
    results: [{...result, shopping: {...result.shopping, extraId: null, listId: null, productId: null}}]}};
  await component.updateComplete;
  expect(root.textContent).toContain('The request is no longer available in Shopping');
  expect(root.querySelector('a[href^="#shopping"]')).toBeNull();
  component.language = 'es';
  await component.updateComplete;
  expect(root.textContent).toContain('500,5');
  component.language = 'en';
  component.view = {...granted, run: {...settled, status: 'denied', settled: 0, results: []}};
  await component.updateComplete;
  expect(root.textContent).toContain('Review the Shopping permission');
  intents.mockClear();
  press('Add Shopping request');
  expect(intents).not.toHaveBeenCalled();
});

test('approval authoring reviews the selected task and hides restricted source details', async () => {
  const component = document.createElement('domus-automation-sequences');
  const initial: SequenceView = {drafts: empty, rule, run: null, history: null, preview: null, editRevision: 1,
    busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  component.view = initial;
  const intents = vi.fn(), tasks = vi.fn();
  component.addEventListener('domus-automation-sequence-intent', intents);
  component.addEventListener('domus-automation-task-intent', tasks);
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const choose = (index: number, value: string | null) => root.querySelectorAll('vyp-ha-select')[index]
    .dispatchEvent(new CustomEvent('ha-select-request', {detail: {value}}));
  const button = (label: string) => Array.from(root.querySelectorAll('vyp-ha-button'))
    .find(value => value.state.label.startsWith(label))!;
  const press = (label: string) => button(label).dispatchEvent(new CustomEvent('ha-press-request'));
  choose(0, 'not-a-trigger');
  expect(intents).not.toHaveBeenCalled();
  choose(0, 'task.approved');
  await component.updateComplete;
  expect(intents.mock.lastCall?.[0].detail).toEqual({type: 'sources'});
  expect(button('Save draft').disabled).toBe(true);
  press('Preview');
  await component.updateComplete;
  expect(root.querySelector('[role="alert"]')).not.toBeNull();
  press('Load tasks');
  expect(intents.mock.lastCall?.[0].detail).toEqual({type: 'sources'});
  component.view = {...initial, sources: empty};
  await component.updateComplete;
  expect(root.textContent).toContain('No task definitions are available.');
  component.view = {...initial, sources: {items: [{id: 'chosen', title: 'Clean filters'}], next: 'more'}};
  await component.updateComplete;
  press('More tasks');
  expect(intents.mock.lastCall?.[0].detail).toEqual({type: 'more-sources'});
  choose(1, null);
  choose(1, 'not-visible');
  expect(button('Save draft').disabled).toBe(true);
  choose(1, 'chosen');
  await component.updateComplete;
  press('Preview');
  expect(intents.mock.lastCall?.[0].detail).toEqual({type: 'preview', plan: approvalPlan});
  press('Save draft');
  expect(JSON.parse(intents.mock.lastCall?.[0].detail.body)).toMatchObject(approvalPlan);
  const saved = {...initial, editRevision: 2, rule: {...rule, plan: approvalPlan, approvalTitle: 'Clean filters'}};
  const skipped: SequenceRunDetail = {...completed, plan: approvalPlan, approvalReopened: true,
    sourceTaskId: 'approved-task', status: 'no_action', settled: 0, matched: false, results: [], availableTasks: []};
  component.view = {...saved, run: skipped, history: {items: [skipped], next: null}};
  await component.updateComplete;
  component.view = {...saved, sources: {items: [{id: 'chosen', title: 'Clean filters'}], next: null}, run: skipped};
  await component.updateComplete;
  press('Enable revision');
  await component.updateComplete;
  const dialog = root.querySelector('vyp-ha-dialog')!;
  expect(dialog.state.description).toContain('Task to watch · Clean filters');
  dialog.dispatchEvent(new CustomEvent('ha-dialog-request', {detail: {action: 'confirm'}}));
  expect(intents.mock.lastCall?.[0].detail.action).toBe('enable');
  expect(root.textContent).toContain('Skipped because the task was reopened');
  root.querySelector<HTMLAnchorElement>('a[href="#tasks"]')!.click();
  expect(tasks.mock.lastCall?.[0].detail).toMatchObject({occurrenceId: 'approved-task'});
  press('Enable revision');
  component.view = {...saved, sources: null, run: skipped};
  await component.updateComplete;
  expect(dialog.open).toBe(false);
  expect(root.textContent).not.toContain('Clean filters');
  expect(root.querySelector('a[href="#tasks"]')).toBeNull();
  expect(button('Enable revision').disabled).toBe(true);
});

test('narrow Spanish editor reorders steps, retains focus and reviews replacement before sending', async () => {
  const component = document.createElement('domus-automation-sequences');
  component.style.width = '390px';
  component.language = 'es';
  component.view = {drafts: empty, rule: {...rule, active: 'manual',
    control: {revision: two, ruleRevision: '1' as typeof two, enabled: true}}, run: null, history: null,
    preview: null, editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  const requests = vi.fn();
  component.addEventListener('domus-automation-sequence-intent', requests);
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const press = (label: string) => {
    const buttons = Array.from(root.querySelectorAll('vyp-ha-button'));
    buttons.find(button => button.state.label.startsWith(label))!.dispatchEvent(new CustomEvent('ha-press-request'));
  };
  press('Bajar · 1.');
  await component.updateComplete;
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('step-1'));
  press('Guardar borrador');
  const body = JSON.parse(requests.mock.lastCall?.[0].detail.body);
  expect(body.steps.map((step: {kind: string}) => step.kind)).toEqual(['wait', 'task.create', 'task.create']);
  press('Activar revisión');
  await component.updateComplete;
  const dialog = root.querySelector('vyp-ha-dialog')!;
  expect(dialog.open).toBe(true);
  expect(dialog.state.description).toContain('detener el trabajo pendiente');
  dialog.dispatchEvent(new CustomEvent('ha-dialog-request', {detail: {action: 'confirm'}}));
  expect(requests.mock.lastCall?.[0].detail.action).toBe('enable');
});

test('history distinguishes waiting and retained task links from unavailable effects', async () => {
  const component = document.createElement('domus-automation-sequences');
  const waiting = {...completed, status: 'waiting' as const, settled: 1, deadline: 15_000, results: completed.results.slice(0, 1)};
  const initial: SequenceView = {drafts: {items: [rule.draft], next: 'more'}, rule: {...rule, active: 'manual', mayAdmitManual: true,
    control: {revision: two, ruleRevision: two, enabled: true}}, run: waiting, history: {items: [waiting], next: 'prior'},
    preview: null, editRevision: 1, busy: false, pending: false, readOnly: false, notice: 'saved', operationId: 'proof'};
  component.view = initial;
  const intents = vi.fn(), task = vi.fn();
  component.addEventListener('domus-automation-sequence-intent', intents);
  component.addEventListener('domus-automation-task-intent', task);
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const press = (label: string) => {
    const buttons = Array.from(root.querySelectorAll('vyp-ha-button'));
    buttons.find(button => button.state.label.startsWith(label))!.dispatchEvent(new CustomEvent('ha-press-request'));
  };
  expect(root.textContent).toContain('Waiting until the saved deadline');
  expect(root.textContent).toContain('Wait in seconds · 5 · Waiting until the saved deadline');
  component.view = {...initial, run: {...waiting, status: 'cancelled'}};
  await component.updateComplete;
  expect(root.textContent).toContain('Wait in seconds · 5 · Stopped during wait');
  expect(root.textContent).toContain('Follow-up · Not run');
  component.view = initial;
  await component.updateComplete;
  press('Refresh sequences');
  expect(intents.mock.lastCall?.[0].detail.type).toBe('drafts');
  press('Waiting until the saved deadline ·');
  expect(intents.mock.lastCall?.[0].detail).toEqual({type: 'run', id: waiting.id});
  press('Run sequence');
  expect(intents.mock.lastCall?.[0].detail.action).toBe('admit');
  press('Stop run');
  await component.updateComplete;
  const dialog = root.querySelector('vyp-ha-dialog')!;
  dialog.dispatchEvent(new CustomEvent('ha-dialog-request', {detail: {action: 'cancel'}}));
  expect(intents).toHaveBeenCalledTimes(3);
  press('Open sequence'); expect(intents.mock.lastCall?.[0].detail.type).toBe('open');
  press('Run history'); expect(intents.mock.lastCall?.[0].detail.type).toBe('history');
  press('Refresh run'); expect(intents.mock.lastCall?.[0].detail.type).toBe('run');
  press('Next page'); expect(intents.mock.lastCall?.[0].detail.type).toBe('more-drafts');
  component.view = {...initial, history: {items: [], next: null}, run: {...completed, status: 'cancelled'}};
  await component.updateComplete;
  expect(root.textContent).toContain('No runs yet.');
  expect(root.textContent).toContain('The tasks already created are still available.');
  expect(root.textContent).toContain('Task result retained from before restoration');
  expect(root.querySelectorAll('a[href="#tasks"]')).toHaveLength(1);
  root.querySelector<HTMLAnchorElement>('a[href="#tasks"]')!.click();
  expect(task.mock.lastCall?.[0].detail.occurrenceId).toBe('now-present');
  component.view = {...initial, run: {...completed, availableTasks: [], results: completed.results.map(step =>
    ({...step, taskOccurrenceId: null}))}};
  await component.updateComplete;
  expect(root.textContent).toContain('Task result retained from before restoration or unavailable with current access.');
  expect(root.querySelectorAll('a[href="#tasks"]')).toHaveLength(0);
});

test('daily authoring keeps grouped conditions, reviews timing and exposes pending controls', async () => {
  const component = document.createElement('domus-automation-sequences');
  const conditions = {kind: 'all', children: [{kind: 'not', child: {kind: 'stock_below_minimum', product_id: 'milk'}},
    {kind: 'any', children: [{kind: 'stock_below_minimum', product_id: 'tea'}]}]} as const;
  const daily: SequenceRule = {...rule, active: 'daily', plan: {...plan,
    trigger: {kind: 'daily', time: '07:30'}, condition: conditions},
    control: {revision: two, ruleRevision: one, enabled: true}, approved: point(22), proposed: point(23),
    adoption: {...point(24), offsetSeconds: 0, policy: {...point().policy, zone: 'UTC'}}};
  const failedRun = {...completed, status: 'failed' as const, matched: false};
  const initial: SequenceView = {drafts: {items: [{...rule.draft, title: null}], next: null}, rule: daily, run: failedRun,
    history: {items: [failedRun], next: 'older'}, preview: null,
    editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  component.view = initial;
  const intents = vi.fn();
  component.addEventListener('domus-automation-sequence-intent', intents);
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const button = (label: string) => Array.from(root.querySelectorAll('vyp-ha-button'))
    .find(control => control.state.label.startsWith(label))!;
  const press = async (label: string) => {
    button(label).dispatchEvent(new CustomEvent('ha-press-request'));
    await component.updateComplete;
  };
  const input = async (id: string, value: string) => {
    root.querySelector('#' + id)!.dispatchEvent(new CustomEvent('ha-value-request', {detail: {value, reason: 'input'}}));
    await component.updateComplete;
  };
  const dialog = root.querySelector('vyp-ha-dialog')!;
  const confirm = async () => {
    dialog.dispatchEvent(new CustomEvent('ha-dialog-request', {detail: {action: 'confirm'}}));
    await component.updateComplete;
  };
  expect(root.textContent).toContain('All conditions');
  expect(root.textContent).toContain('Negated condition');
  expect(root.textContent).toContain('Any condition');
  expect(root.textContent).toContain('Approved next time');
  const paragraphs = () => Array.from(root.querySelectorAll('p'), item => item.textContent);
  expect(paragraphs()).toContain('Proposed next time for the draft · Nov 23, 2026, 7:30 AM · Europe/Madrid (UTC+01:00) · First occurrence if the time repeats');
  const adoptionRow = 'Next time after adoption for the enabled revision · Nov 24, 2026, 7:30 AM · UTC (UTC+00:00) · First occurrence if the time repeats';
  expect(paragraphs()).toContain(adoptionRow);
  component.view = {...initial, rule: {...daily, proposed: null, plan: {...daily.plan, version: 3, trigger: {kind: 'manual'}}}};
  await component.updateComplete;
  expect(root.textContent).not.toContain('Proposed next time for the draft');
  expect(paragraphs()).toContain(adoptionRow);
  component.view = initial;
  await component.updateComplete;
  await press('Preview');
  component.view = {...initial, preview: {matched: true}};
  await component.updateComplete;
  expect(root.textContent).toContain('The condition is met now.');
  await press('Adopt new timing');
  expect(dialog.state.description).toContain('Already admitted runs');
  await confirm();
  expect(intents.mock.lastCall?.[0].detail.action).toBe('adopt');
  expect(JSON.parse(intents.mock.lastCall?.[0].detail.body).reviewed_time).toEqual(wireTime(daily.adoption!));
  await press('Disable'); await confirm();
  expect(intents.mock.lastCall?.[0].detail.action).toBe('disable');
  await press('Retry step'); await confirm();
  expect(intents.mock.lastCall?.[0].detail.action).toBe('retry');
  await press('Next page');
  expect(intents.mock.lastCall?.[0].detail.type).toBe('more-runs');
  root.querySelector('#remove-condition-root')!.dispatchEvent(new CustomEvent('ha-press-request'));
  await component.updateComplete;
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('stock-product'));
  expect(root.textContent).not.toContain('The condition is met now.');
  await input('stock-product', 'soap');
  await input('daily-time', '09:45');
  await input('step-1', '120');
  await press('Add wait'); await press('Add task');
  await press('Remove · 5.');
  await press('Move up · 4.');
  await press('Preview');
  expect(intents.mock.lastCall?.[0].detail).toMatchObject({type: 'preview', plan: {
    trigger: {kind: 'daily', time: '09:45'}, condition: {kind: 'stock_below_minimum', product_id: 'soap'}}});
  await input('step-1', '2.5'); await press('Preview');
  expect(root.textContent).toContain('Check the title, condition and duration');
  root.querySelector('vyp-ha-select')!.dispatchEvent(new CustomEvent('ha-select-request', {detail: {value: 'manual'}}));
  await component.updateComplete;
  expect(root.querySelector('#daily-time')).toBeNull();
  await press('New sequence');
  expect(root.querySelector('#step-0')).not.toBeNull();
  await input('step-0', 'Fresh draft');
  await press('Save draft');
  expect(JSON.parse(intents.mock.lastCall?.[0].detail.body)).toMatchObject({rule_id: null, expected_revision: '0'});
  await press('Remove · 1.');
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('add-task'));
  await press('Save draft');
  expect(root.textContent).toContain('Check the title, condition and duration');
  root.querySelector('vyp-ha-select')!.dispatchEvent(new CustomEvent('ha-select-request', {detail: {value: 'daily'}}));
  await component.updateComplete;
  expect(root.querySelector('#daily-time')).not.toBeNull();
  component.view = {...initial, editRevision: 2, notice: 'missing', pending: true, busy: false};
  await component.updateComplete;
  await press('Check original request'); await press('Retry the original request');
  expect(intents.mock.lastCall?.[0].detail.type).toBe('resend');
  component.view = {...initial, editRevision: 3, busy: true, rule: {...daily, proposed: null, adoption: null}};
  await component.updateComplete;
  expect(button('Enable revision').disabled).toBe(true);
  expect(root.textContent).toContain('current household timing could not be calculated');
  expect(root.querySelector('[aria-busy="true"]')).not.toBeNull();
  const savedStock = {...rule, plan: {...plan, condition: {kind: 'stock_below_minimum', product_id: 'milk'} as const}};
  component.view = {...initial, editRevision: 4, run: {...failedRun, matched: null},
    rule: {...savedStock, mayGrantTasks: false}};
  await component.updateComplete;
  expect(root.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('#stock-product')?.value).toBe('milk');
  expect(button('Enable revision').disabled).toBe(true);
  component.view = {...initial, editRevision: 4, rule: savedStock};
  await component.updateComplete;
  await press('Enable revision');
  expect(dialog.state.description).toContain('This household rule can create');
  const policy = point().policy;
  for (const [adoption, expected] of [
    [{...point(), policy: {...policy, repeatedTime: 'second_instant'}}, true],
    [{...point(), policy: {...policy, dataIdentity: 'tzdata:2026c'}}, true],
    [point(), false],
  ] as const) {
    component.view = {...initial, editRevision: 5, rule: {...daily, approved: point(), adoption}};
    await component.updateComplete;
    expect(Boolean(button('Adopt new timing'))).toBe(expected);
  }
});

test('grouped stock conditions can be created, edited and simplified through their controls', async () => {
  const component = document.createElement('domus-automation-sequences');
  const initial: SequenceView = {drafts: {items: [], next: null}, rule, run: null, history: null,
    preview: null, editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  component.view = initial;
  const intents = vi.fn();
  component.addEventListener('domus-automation-sequence-intent', intents);
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const select = (id: string) => root.querySelector<HTMLElementTagNameMap['vyp-ha-select']>('#wrap-condition-' + id)!;
  const wrap = async (id: string, value: string | null) => {
    select(id).dispatchEvent(new CustomEvent('ha-select-request', {detail: {value}}));
    await component.updateComplete;
  };
  const button = (label: string) => Array.from(root.querySelectorAll('vyp-ha-button'))
    .find(control => control.state.label === label || control.id === label)!;
  const press = async (label: string) => {
    button(label).dispatchEvent(new CustomEvent('ha-press-request'));
    await component.updateComplete;
  };
  const input = async (id: string, value: string) => {
    root.querySelector('#' + id)!.dispatchEvent(new CustomEvent('ha-value-request', {detail: {value, reason: 'input'}}));
    await component.updateComplete;
  };
  await input('stock-product', 'milk');
  await wrap('root', null);
  expect(root.querySelector('fieldset')).toBeNull();
  await wrap('root', 'all');
  expect(root.querySelector('legend')?.textContent).toBe('All conditions');
  await press('add-condition-root');
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('stock-product-root-1'));
  await press('Preview');
  expect(intents).not.toHaveBeenCalled();
  expect(root.querySelector('[role="alert"]')).not.toBeNull();
  await input('stock-product-root-1', 'tea');
  await wrap('root-1', 'not');
  await press('Preview');
  const stock = (product_id: string) => ({kind: 'stock_below_minimum', product_id} as const);
  expect(intents.mock.lastCall?.[0].detail.plan.condition).toEqual({
    kind: 'all', children: [stock('milk'), {kind: 'not', child: stock('tea')}],
  });
  component.view = {...initial, preview: {matched: true}};
  await component.updateComplete;
  await input('stock-product-root-1-0', ' tea ');
  expect(root.textContent).toContain('The condition is met now.');
  await input('stock-product-root-1-0', 'coffee');
  expect(root.textContent).not.toContain('The condition is met now.');
  const toggle = root.querySelector('fieldset > .actions vyp-ha-button:nth-child(2)')!;
  toggle.dispatchEvent(new CustomEvent('ha-press-request'));
  await component.updateComplete;
  expect(root.querySelector('legend')?.textContent).toBe('Any condition');
  toggle.dispatchEvent(new CustomEvent('ha-press-request'));
  await component.updateComplete;
  expect(root.querySelector('legend')?.textContent).toBe('All conditions');
  const removeNegation = Array.from(root.querySelectorAll<HTMLElementTagNameMap['vyp-ha-button']>('fieldset vyp-ha-button'))
    .find(control => /negation/i.test(control.state.label))!;
  removeNegation.dispatchEvent(new CustomEvent('ha-press-request'));
  await component.updateComplete;
  await press('remove-condition-root-0');
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('add-condition-root'));
  await press('Save draft');
  expect(JSON.parse(intents.mock.lastCall?.[0].detail.body).condition).toEqual({kind: 'all', children: [stock('coffee')]});

  let deep: NonNullable<SequencePlan['condition']> = stock('milk');
  for (let index = 0; index < 7; index++) deep = {kind: 'not', child: deep};
  component.view = {...initial, editRevision: 2, rule: {...rule, plan: {...plan, condition: deep}}};
  await component.updateComplete;
  expect(select('root').disabled).toBe(true);
  expect(select('root' + '-0'.repeat(7)).disabled).toBe(true);
});

test('a concurrent save leaves local edits editable and requires review before saving them on the newer revision', async () => {
  const component = document.createElement('domus-automation-sequences');
  const f = fixture();
  const controller = f.owner();
  controller.bind(scope);
  await controller.handle({type: 'drafts'});
  await controller.handle({type: 'open', id: rule.draft.id});
  const render = async () => {
    component.view = f.last()!;
    await component.updateComplete;
  };
  const intents = vi.fn<(event: CustomEvent) => void>();
  component.addEventListener('domus-automation-sequence-intent', event => intents(event as CustomEvent));
  document.body.append(component);
  await render();
  const root = component.shadowRoot!;
  const button = (label: string) => Array.from(root.querySelectorAll('vyp-ha-button'))
    .find(control => control.state.label === label)!;
  const press = async (label: string) => {
    button(label).dispatchEvent(new CustomEvent('ha-press-request'));
    await component.updateComplete;
  };
  const title = () => root.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('#step-0')!;
  title().dispatchEvent(new CustomEvent('ha-value-request', {detail: {value: 'Keep my local title', reason: 'input'}}));
  await component.updateComplete;
  await press('Save draft');
  const stale = intents.mock.lastCall![0].detail;
  expect(JSON.parse(stale.body).expected_revision).toBe(two);
  const oldEdit = f.last()!.editRevision;
  f.server.send.mockReturnValueOnce(settled({kind: 'conflict'}));
  f.server.rule.mockReturnValueOnce(failed());
  await controller.handle(stale);
  await render();
  expect(f.last()).toMatchObject({pending: false, notice: 'unavailable', editRevision: oldEdit,
    editConflict: {id: rule.draft.id, revision: two}});
  expect(f.journal.open(scope.key)).toBeNull();
  expect(button('Save draft').disabled).toBe(true);
  expect(title().value).toBe('Keep my local title');

  const updated: SequenceRule = {...rule, draft: {...rule.draft, revision: three}, plan: {
    ...plan, trigger: {kind: 'daily', time: '06:15'},
    condition: {kind: 'all', children: [{kind: 'stock_below_minimum', product_id: 'milk'}]},
    steps: [{kind: 'task.create', title: 'The other saved title'}, {kind: 'wait', seconds: 210}],
  }};
  f.server.rule.mockReturnValueOnce(settled(updated));
  await press('Read the latest draft');
  await controller.handle(intents.mock.lastCall![0].detail);
  await render();
  expect(f.last()).toMatchObject({rule: updated, editRevision: oldEdit, notice: 'conflict'});
  const review = root.querySelector('[aria-labelledby="latest-conflict-draft"]')!;
  expect(review.textContent).toContain('Saved revision 3');
  expect(review.textContent).toContain('Daily · 06:15');
  expect(review.textContent).toContain('All conditions');
  expect(review.textContent).toContain('milk');
  expect(review.textContent).toContain('The other saved title');
  expect(review.textContent).toContain('210');
  expect(f.server.send).toHaveBeenCalledOnce();
  expect(button('Save draft').disabled).toBe(true);

  component.view = {...f.last()!, rule: {...updated, plan}};
  await component.updateComplete;
  expect(root.querySelector('[aria-labelledby="latest-conflict-draft"]')?.textContent).toContain('No condition');
  await render();
  await press('Keep my edits for the next revision');
  expect(root.querySelector('[aria-labelledby="latest-conflict-draft"]')).toBeNull();
  expect(title().value).toBe('Keep my local title');
  expect(button('Save draft').disabled).toBe(false);
  await vi.waitFor(() => expect(root.activeElement?.id).toBe('save-sequence'));
  await press('Save draft');
  const rebased = intents.mock.lastCall![0].detail;
  expect(JSON.parse(rebased.body)).toEqual({...plan, rule_id: rule.draft.id, expected_revision: three,
    steps: [{kind: 'task.create', title: 'Keep my local title'}, ...plan.steps.slice(1)]});
  await controller.handle(rebased);
  expect(f.last()?.editConflict).toBeUndefined();
  await controller.handle({type: 'refresh-conflict'});
  expect(f.server.send).toHaveBeenCalledTimes(2);
});

test.each(['en', 'es'] as const)('daily timing review distinguishes both occurrences of a repeated hour in %s', async language => {
  const component = document.createElement('domus-automation-sequences');
  const local = '2026-10-25T02:30:00';
  const first = {...point(), nominal: local, resolvedLocal: local, offsetSeconds: 7200, resolution: 'fold_first' as const};
  const second = {...first, offsetSeconds: 3600, resolution: 'fold_second' as const,
    policy: {...first.policy, repeatedTime: 'second_instant' as const}};
  const daily: SequenceRule = {...rule, active: 'daily', plan: {...plan, trigger: {kind: 'daily', time: '02:30'}},
    control: {revision: two, ruleRevision: one, enabled: true}, approved: first, proposed: second, adoption: second};
  const view: SequenceView = {drafts: {items: [], next: null}, rule: daily, history: null, run: null,
    editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null, preview: null};
  component.language = language;
  component.style.setProperty('--text', '#edf4fa');
  component.view = view;
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const intents = vi.fn();
  component.addEventListener('domus-automation-sequence-intent', intents);
  const copy = language === 'en'
    ? {approved: 'Approved next time', proposed: 'Proposed next time for the draft',
      adoption: 'Next time after adoption for the enabled revision', use: 'Adopt new timing', enable: 'Enable revision',
      first: 'First occurrence of the repeated time', second: 'Second occurrence of the repeated time',
      gap: 'Moved to the first valid time after the clock change'}
    : {approved: 'Próxima hora aprobada', proposed: 'Próxima hora propuesta para el borrador',
      adoption: 'Próxima hora tras adoptar el horario para la revisión activa', use: 'Adoptar nuevo horario', enable: 'Activar revisión',
      first: 'Primera aparición de la hora repetida', second: 'Segunda aparición de la hora repetida',
      gap: 'Se ajustó a la primera hora válida tras el cambio de hora'};
  const row = (label: string) => Array.from(root.querySelectorAll('p')).find(item => item.textContent?.startsWith(label));
  expect(row(copy.approved)?.textContent).toContain('Europe/Madrid (UTC+02:00) · ' + copy.first);
  expect(row(copy.proposed)?.textContent).toContain('Europe/Madrid (UTC+01:00) · ' + copy.second);
  expect(row(copy.adoption)?.textContent).toContain('Europe/Madrid (UTC+01:00) · ' + copy.second);

  const press = async (label: string) => {
    Array.from(root.querySelectorAll('vyp-ha-button')).find(button => button.state.label === label)!
      .dispatchEvent(new CustomEvent('ha-press-request'));
    await component.updateComplete;
  };
  await press(copy.use);
  const dialog = root.querySelector('vyp-ha-dialog')!;
  expect(dialog.state.description).toContain('Europe/Madrid (UTC+01:00) · ' + copy.second);
  await dialog.updateComplete;
  const close = dialog.shadowRoot!.querySelector<HTMLElementTagNameMap['vyp-ha-button']>('[part="close"]')!;
  await close.updateComplete;
  expect(getComputedStyle(close.querySelector('svg')!).fill).toBe('rgb(237, 244, 250)');
  dialog.dispatchEvent(new CustomEvent('ha-dialog-request', {detail: {action: 'confirm'}}));
  expect(JSON.parse(intents.mock.lastCall?.[0].detail.body).reviewed_time).toEqual(wireTime(second));

  const gap = {...first, nominal: '2026-03-29T02:30:00', resolvedLocal: '2026-03-29T03:00:00',
    resolution: 'gap_first_valid' as const};
  component.view = {...view, rule: {...daily, proposed: gap}};
  await component.updateComplete;
  expect(row(copy.proposed)?.textContent).toContain('Europe/Madrid (UTC+02:00) · ' + copy.gap);
  await press(copy.enable);
  expect(dialog.state.description).toContain('Europe/Madrid (UTC+02:00) · ' + copy.gap);
  dialog.dispatchEvent(new CustomEvent('ha-dialog-request', {detail: {action: 'confirm'}}));
  expect(JSON.parse(intents.mock.lastCall?.[0].detail.body).reviewed_time).toEqual(wireTime(gap));
});

test('the editor shares its node budget between the trigger, conditions and steps', async () => {
  const component = document.createElement('domus-automation-sequences');
  const intents = vi.fn();
  component.addEventListener('domus-automation-sequence-intent', intents);
  const stock = {kind: 'stock_below_minimum', product_id: 'milk'} as const;
  const condition = {kind: 'all', children: [stock, {kind: 'not', child: stock}]} as const;
  const waits = (count: number) => Array.from({length: count}, () => ({kind: 'wait', seconds: 1} as const));
  const saved = {...rule, plan: {...plan, condition, steps: waits(59)}};
  const view: SequenceView = {drafts: {items: [], next: null}, rule: saved, history: null, run: null,
    editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null, preview: null};
  component.view = view;
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const control = (label: string) => Array.from(root.querySelectorAll('vyp-ha-button'))
    .find(button => button.state.label === label)!;
  const press = async (label: string) => {
    control(label).dispatchEvent(new CustomEvent('ha-press-request'));
    await component.updateComplete;
  };
  expect(control('Add task').disabled).toBe(true);
  expect(control('Add wait').disabled).toBe(true);
  await press('Preview');
  expect(intents.mock.lastCall?.[0].detail.plan.steps).toHaveLength(59);

  component.view = {...view, editRevision: 2, rule: {...saved, plan: {...plan, steps: waits(63)}}};
  await component.updateComplete;
  const product = root.querySelector<HTMLElementTagNameMap['vyp-ha-field']>('#stock-product')!;
  expect(product.value).toBe('');
  product.dispatchEvent(new CustomEvent('ha-value-request', {detail: {value: 'milk', reason: 'input'}}));
  await component.updateComplete;
  intents.mockClear();
  await press('Preview');
  await press('Save draft');
  expect(intents).not.toHaveBeenCalled();
  expect(root.querySelector('[role="alert"]')?.textContent).toContain('Check the title, condition and duration');
  await press('Remove · 63. Wait in seconds');
  expect(control('Add wait').disabled).toBe(true);
  await press('Save draft');
  expect(JSON.parse(intents.mock.lastCall?.[0].detail.body)).toMatchObject({condition: stock, steps: waits(62)});
});

test('manual execution follows enabled-revision permission and distinguishes a blocked run', async () => {
  const component = document.createElement('domus-automation-sequences');
  const deniedRun = {...completed, status: 'denied' as const};
  const manual: SequenceRule = {...rule, active: 'manual', control: {revision: two, ruleRevision: one, enabled: true},
    mayGrantTasks: false, mayAdmitManual: false};
  const initial: SequenceView = {drafts: {items: [], next: null}, rule: manual, run: deniedRun,
    history: {items: [deniedRun], next: null}, preview: null, editRevision: 1, busy: false, pending: false,
    readOnly: false, notice: null, operationId: null};
  component.view = initial;
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const buttons = () => Array.from(root.querySelectorAll('vyp-ha-button'));
  const run = () => buttons().find(button => button.state.label === 'Run sequence')!;
  expect(run().disabled).toBe(true);
  expect(root.textContent).toContain('You need permission to create tasks to run this enabled revision.');
  expect(root.textContent).toContain('Execution blocked');
  expect(buttons().some(button => button.state.label.startsWith('Execution blocked ·'))).toBe(true);
  expect(root.querySelector('vyp-ha-feedback')).toBeNull();

  component.view = {...initial, rule: {...manual, mayAdmitManual: true}};
  await component.updateComplete;
  expect(run().disabled).toBe(false);
  expect(buttons().find(button => button.state.label === 'Enable revision')?.disabled).toBe(true);

  component.view = {...initial, rule: null, run: null, history: null, notice: 'denied'};
  await component.updateComplete;
  expect(root.querySelector('vyp-ha-feedback')?.state?.message).toBe('Your current permissions do not allow access to these sequences.');
  expect(root.textContent).not.toContain('Execution blocked');
});

test('condition previews disappear when the authored condition changes or a draft is reset', async () => {
  const component = document.createElement('domus-automation-sequences');
  const stock = {kind: 'stock_below_minimum', product_id: 'milk'} as const;
  const waits: SequenceRule = {...rule, plan: {...plan, condition: stock, steps: [{kind: 'wait', seconds: 5}]}};
  const initial: SequenceView = {drafts: {items: [], next: null}, rule: waits, run: null, history: null,
    preview: null, editRevision: 1, busy: false, pending: false, readOnly: false, notice: null, operationId: null};
  component.view = initial;
  document.body.append(component);
  await component.updateComplete;
  const root = component.shadowRoot!;
  const press = async (label: string) => {
    Array.from(root.querySelectorAll('vyp-ha-button')).find(button => button.state.label === label)!
      .dispatchEvent(new CustomEvent('ha-press-request'));
    await component.updateComplete;
  };
  await press('Enable revision');
  expect(root.querySelector('vyp-ha-dialog')?.state.description).toBe('Enable the saved sequence for this household?');
  await press('Preview');
  component.view = {...initial, preview: {matched: false}};
  await component.updateComplete;
  expect(root.textContent).toContain('The condition is not met now.');
  const product = root.querySelector('#stock-product')!;
  product.dispatchEvent(new CustomEvent('ha-value-request', {detail: {value: ' milk ', reason: 'input'}}));
  await component.updateComplete;
  expect(root.textContent).toContain('The condition is not met now.');
  product.dispatchEvent(new CustomEvent('ha-value-request', {detail: {value: 'tea', reason: 'input'}}));
  await component.updateComplete;
  expect(root.textContent).not.toContain('The condition is not met now.');
  await press('Preview');
  component.view = {...initial, preview: {matched: true}};
  await component.updateComplete;
  expect(root.textContent).toContain('The condition is met now.');
  await press('New sequence');
  expect(root.textContent).not.toContain('The condition is met now.');
});
