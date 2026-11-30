import {expect, test, vi} from 'vitest';
import {TaskController} from '../src/application/task-controller';
import {TaskSessionJournal} from '../src/adapters/task-journal';
import {JournalError} from '../src/domain/journal';
import {revisionValue} from '../src/domain/administration';
import {EntryReadError} from '../src/application/ports';
import {taskCommand} from '../src/domain/tasks';
import type {TaskAccess, TaskDetail, TaskReceipt, TaskScheduleDraft, TaskTemplate, TaskDefinitionReceipt} from '../src/domain/tasks';
import type {VerifiedEntrySession} from '../src/application/ports';
import type {TaskServer} from '../src/application/task-ports';
import type {InventoryServer} from '../src/application/inventory-controller';
const context = {installationId: '01234567-89ab-cdef-0123-456789abcdef', channel: 'edge' as const, subject: 'a'.repeat(32)};
const revision = revisionValue('1');
const detail: TaskDetail = {occurrenceId: 'work-1', definitionId: 'def-1', definitionRevision: revision, title: 'Clean 🧹',
  description: '', priority: 'normal', state: 'available', revision, assigneeIds: [], dueAt: null, currentCycleId: null,
  allowedActions: ['claim', 'complete'], cycle: null, materials: [], materialRecording: 'review_on_completion', dependencyReviewRequired: false, pendingMaterials: false};
const saved: TaskReceipt = {kind: 'receipt', stage: 'committed', action: 'task.create', operationId: 'op-1', occurrenceId: 'work-1', revision, state: 'available', cycle: null, archivedBy: null};
const read = <T>(value: T) => ({result: Promise.resolve(value), cancel: vi.fn()});
function fixture(catalog?: Pick<InventoryServer, 'read'>) {
  let now = 1000, sequence = 0;
  const storage = new Map<string, string>();
  const session = {context, deployment: 'native' as const, access: 'full' as 'full' | 'read_only', serverTime: now, expiresAt: 100000, householdApiAvailable: true};
  const identity = {session: vi.fn(() => read<VerifiedEntrySession | null>(session))};
  const server = {access: vi.fn(() => read<TaskAccess>({householdId: 'home', memberId: 'member-1', canCreate: true, canReviewSchedule: true})),
    list: vi.fn(() => read({items: [detail], nextCursor: null as string | null})), detail: vi.fn<TaskServer['detail']>(() => read(detail)),
    template: vi.fn<TaskServer['template']>(() => read({definitionId: 'def-1', householdId: 'home', revision,
      title: 'Clean 🧹', description: '', priority: 'normal', tags: [], state: 'active', recurring: false, canManage: true})),
    materialHistory:vi.fn<TaskServer['materialHistory']>(()=>read({items:[],nextCursor:null})), materialCycle:vi.fn<TaskServer['materialCycle']>(),
    original: vi.fn<TaskServer['original']>(() => read(saved)), send: vi.fn<TaskServer['send']>(async () => saved)};
  const journal = new TaskSessionJournal({getItem: key => storage.get(key) ?? null, setItem: (key, value) => {storage.set(key, value);}, removeItem: key => {storage.delete(key);}});
  const clock = {anchor: vi.fn((value: number) => {now = value;}), now: vi.fn(() => now)};
  const entropy = {requestKey: vi.fn(() => 'key-' + ++sequence)};
  const controller = new TaskController('native', identity, server, journal, clock, entropy, catalog);
  return {controller, server, identity, session, storage, journal, clock, entropy, setNow: (value: number) => {now = value;}, advance: () => {now = 100000;}};
}
async function templateFixture() {
  const f = fixture();
  const template: TaskTemplate = {definitionId: 'def-1', householdId: 'home', revision: revisionValue('5'), title: 'Current template',
    description: 'Exact\r\n\tinstructions', priority: 'high', tags: ['Preserved'], state: 'paused', recurring: true, canManage: true};
  f.server.access.mockReturnValue(read({householdId: 'home', memberId: 'member-1', canCreate: false, canReviewSchedule: false,
    canConfigure: false, canLinkMaterials: false}));
  f.server.template.mockReturnValue(read(template)); await f.controller.refresh(); await f.controller.select('work-1');
  const command = taskCommand({action: 'task.definition.update', definitionId: 'def-1', payload: {expected_revision: '5',
    title: 'Edited template', description: template.description, priority: template.priority, tags: template.tags, state: template.state}});
  if (command?.action !== 'task.definition.update') throw Error('invalid fixture');
  const receipt: TaskDefinitionReceipt = {kind: 'receipt', action: command.action, stage: 'committed', operationId: 'definition-operation',
    definitionId: 'def-1', revision: revisionValue('6'), title: command.payload.title, description: template.description,
    priority: template.priority, state: template.state, archivedBy: null};
  return {...f, template, command, receipt};
}
test('C05/C09/C29 selected current template uses its own revision and only manage authority', async () => {
  const f = await templateFixture();
  expect(f.server.template).toHaveBeenCalledOnce(); expect(f.server.template).toHaveBeenCalledWith('def-1', 'home', context);
  expect(f.controller.view.detail?.definitionRevision).toBe('1'); expect(f.controller.view.template?.revision).toBe('5');
  f.server.send.mockImplementationOnce(async () => {f.server.template.mockReturnValue(read({...f.template, title: f.receipt.title, revision: f.receipt.revision})); return f.receipt;});
  await f.controller.updateTemplate(f.command);
  expect(f.server.send).toHaveBeenCalledWith({key: 'key-1', command: f.command}, context);
  expect(f.controller.view.outcome).toEqual(f.receipt); expect(f.controller.view.detail).toEqual(detail);
  expect(f.controller.view.template?.title).toBe('Edited template');
  expect(f.controller.view.records?.[0]).toMatchObject({stage: 'committed', command: f.command, operationId: 'definition-operation'});
});
test('C07 current revision conflict refreshes template before admitting another intent and allocates no original', async () => {
  const f = await templateFixture(); f.server.template.mockReturnValue(read({...f.template, revision: revisionValue('6'), title: 'Competing'}));
  await f.controller.updateTemplate(f.command);
  expect(f.controller.view.notice).toBe('conflict'); expect(f.controller.view.template?.title).toBe('Competing');
  expect(f.server.send).not.toHaveBeenCalled(); expect(f.entropy.requestKey).not.toHaveBeenCalled();
});
test('C07 an after-read conflict obtains current facts without implicit replay', async () => {
  const f = await templateFixture();
  f.server.send.mockImplementationOnce(async () => {f.server.template.mockReturnValue(read({...f.template, revision: revisionValue('6'), title: 'Competing'}));
    return {kind: 'rejected', reason: 'conflict', correlationId: null};});
  await f.controller.updateTemplate(f.command);
  expect(f.controller.view.template?.title).toBe('Competing'); expect(f.server.send).toHaveBeenCalledOnce();
});
test.each([{title: 'Restored title'}, {description: 'Restored instructions'}, {priority: 'low' as const}])(
  'C09 preflight rejects same-revision restored content before allocating an original %j', async patch => {
    const f = await templateFixture(); f.server.template.mockReturnValue(read({...f.template, ...patch}));
    await f.controller.updateTemplate(f.command);
    expect(f.controller.view.notice).toBe('conflict'); expect(f.server.send).not.toHaveBeenCalled();
    expect(f.entropy.requestKey).not.toHaveBeenCalled(); expect(f.controller.view.records).toEqual([]);
  });
test('C09 an unavailable prior template cannot authorize an old submitted intent after its read recovers', async () => {
  const f = await templateFixture();
  f.server.template.mockImplementationOnce(() => ({result: Promise.reject(new EntryReadError('unavailable')), cancel: vi.fn()}));
  await f.controller.refreshTemplate(); expect(f.controller.view.template).toBeNull();
  await f.controller.updateTemplate(f.command);
  expect(f.controller.view.notice).toBe('conflict'); expect(f.server.send).not.toHaveBeenCalled();
  expect(f.entropy.requestKey).not.toHaveBeenCalled(); expect(f.controller.view.template).toEqual(f.template);
});
test.each([{recurring: false}, {canManage: false}, {state: 'archived' as const}, {definitionId: 'other'}, {state: 'active' as const}, {tags: ['Changed']}])(
  'C29 current eligibility/hidden values reject the stale intent %j', async patch => {
    const f = await templateFixture(); f.server.template.mockReturnValue(read({...f.template, ...patch}));
    await f.controller.updateTemplate(f.command); expect(f.server.send).not.toHaveBeenCalled(); expect(f.controller.view.notice).toBe('action_not_allowed');
  });
test('C08/C10 a lost definition response recovers its exact original once after reopening', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce({kind: 'uncertain'});
  await f.controller.updateTemplate(f.command); const original = f.server.send.mock.calls[0][0];
  await f.controller.refresh(); await f.controller.updateTemplate(f.command);
  expect(f.controller.view.notice).toBe('previous_request_unresolved');
  f.server.original.mockReturnValueOnce(read(f.receipt)); await f.controller.recover('key-1');
  expect(f.server.original).toHaveBeenCalledWith({...original, operationId: null}, context);
  expect(f.server.send).toHaveBeenCalledOnce(); expect(f.controller.view.outcome).toEqual(f.receipt);
});
test('C23 saved then failed Tasks read retains completion and template retry performs its read without requiring the failed list', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce(f.receipt);
  f.server.list.mockImplementationOnce(() => ({result: Promise.reject(new EntryReadError('unavailable')), cancel: vi.fn()}));
  await f.controller.updateTemplate(f.command);
  expect(f.controller.view.outcome).toEqual(f.receipt); expect(f.controller.view.template).toBeNull(); expect(f.controller.view.templateUnavailable).toBe(true);
  expect(f.controller.view.detail).toEqual(detail); const calls = f.server.list.mock.calls.length;
  f.server.template.mockReturnValue(read({...f.template, title: f.receipt.title, revision: f.receipt.revision}));
  await f.controller.refreshTemplate(); expect(f.server.list).toHaveBeenCalledTimes(calls);
  expect(f.controller.view.template?.title).toBe('Edited template'); expect(f.controller.view.outcome).toEqual(f.receipt);
  expect(f.server.send).toHaveBeenCalledOnce();
});
test('C23 template-only retry keeps the selection without depending on another occurrence read', async () => {
  const f = await templateFixture(); f.server.detail.mockClear();
  f.server.detail.mockImplementation(() => ({result: Promise.reject(new EntryReadError('unavailable')), cancel: vi.fn()}));
  await f.controller.refreshTemplate();
  expect(f.controller.view.detail).toEqual(detail); expect(f.controller.view.template).toEqual(f.template);
  expect(f.server.detail).not.toHaveBeenCalled(); expect(f.server.template).toHaveBeenLastCalledWith('def-1', 'home', context);
  expect(f.server.send).not.toHaveBeenCalled(); expect(f.entropy.requestKey).not.toHaveBeenCalled();
});
test('C23 template-only retry retains committed success and its selection after another transient template failure', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce(f.receipt);
  f.server.list.mockImplementationOnce(() => ({result: Promise.reject(new EntryReadError('unavailable')), cancel: vi.fn()}));
  await f.controller.updateTemplate(f.command);
  f.server.detail.mockClear();
  f.server.detail.mockImplementation(() => ({result: Promise.reject(new EntryReadError('unavailable')), cancel: vi.fn()}));
  f.server.template.mockReturnValue(read({...f.template, title: f.receipt.title, revision: f.receipt.revision}));
  f.server.template.mockImplementationOnce(() => ({result: Promise.reject(new EntryReadError('unavailable')), cancel: vi.fn()}));
  const listReads = f.server.list.mock.calls.length;
  await f.controller.refreshTemplate();
  expect(f.controller.view.detail).toEqual(detail); expect(f.controller.view.templateUnavailable).toBe(true);
  expect(f.controller.view.outcome).toEqual(f.receipt);
  expect(f.controller.view.records?.[0]).toMatchObject({key: 'key-1', stage: 'committed', operationId: 'definition-operation'});
  await f.controller.refreshTemplate();
  expect(f.controller.view.template?.title).toBe('Edited template'); expect(f.controller.view.detail).toEqual(detail);
  expect(f.controller.view.outcome).toEqual(f.receipt); expect(f.controller.view.templateUnavailable).toBe(false);
  expect(f.server.detail).not.toHaveBeenCalled(); expect(f.server.list).toHaveBeenCalledTimes(listReads);
  expect(f.server.send).toHaveBeenCalledOnce(); expect(f.entropy.requestKey).toHaveBeenCalledOnce();
});
test('C30 manage revocation retires definition originals from storage while keeping independent task reads', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce({kind: 'uncertain'}); await f.controller.updateTemplate(f.command);
  f.journal.prepare('second-definition', {...f.command, definitionId: 'other'}, 1000);
  f.server.template.mockReturnValue(read({...f.template, canManage: false})); await f.controller.refresh();
  expect(f.controller.view.detail).toEqual(detail); expect(f.controller.view.template?.canManage).toBe(false);
  expect(f.controller.view.records).toEqual([]); expect([...f.storage.values()].join('')).not.toContain('Edited template');
  await f.controller.recover('key-1'); expect(f.server.original).not.toHaveBeenCalled();
});
test('C30 a management change during PUT rechecks current read access without blanking Tasks', async () => {
  const f = await templateFixture(); f.server.send.mockImplementationOnce(async () => {
    f.server.template.mockReturnValue(read({...f.template, canManage: false})); return {kind: 'rejected', reason: 'forbidden', correlationId: null};});
  await f.controller.updateTemplate(f.command); expect(f.controller.view.detail).toEqual(detail);
  expect(f.controller.view.records).toEqual([]); expect(f.controller.view.template?.canManage).toBe(false);
});
test('C30 a management change during original GET rechecks current read access', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce({kind: 'uncertain'}); await f.controller.updateTemplate(f.command);
  f.server.original.mockImplementationOnce(() => {
    f.server.template.mockReturnValue(read({...f.template, canManage: false}));
    return {result: Promise.reject(new EntryReadError('forbidden')), cancel: vi.fn()};
  });
  await f.controller.recover('key-1'); expect(f.controller.view.detail).toEqual(detail); expect(f.controller.view.records).toEqual([]);
  expect(f.controller.view.template?.canManage).toBe(false); expect(f.server.send).toHaveBeenCalledOnce();
});
test.each(['unavailable', 'invalid_response'] as const)('C05 current projection %s keeps ordinary Tasks readable and offers a genuine retry', async reason => {
  const f = await templateFixture(); f.server.template.mockImplementationOnce(() => ({result: Promise.reject(new EntryReadError(reason)), cancel: vi.fn()}));
  await f.controller.refreshTemplate(); expect(f.controller.view.detail).toEqual(detail); expect(f.controller.view.templateUnavailable).toBe(true);
  await f.controller.refreshTemplate(); expect(f.controller.view.template).toEqual(f.template); expect(f.server.send).not.toHaveBeenCalled();
});
test.each(['forbidden', 'authentication_required'] as const)('C30 projection %s retires all private current facts', async reason => {
  const f = await templateFixture(); f.server.template.mockImplementationOnce(() => ({result: Promise.reject(new EntryReadError(reason)), cancel: vi.fn()}));
  await f.controller.refreshTemplate(); expect(f.controller.view.detail).toBeNull(); expect(f.controller.view.template).toBeNull(); expect(f.controller.view.notice).toBe(reason);
});
test('template refresh cannot reuse a different owner or invent a selected task', async () => {
  const f = fixture(); await f.controller.refreshTemplate(); expect(f.controller.view.notice).toBe('context_changed');
  await f.controller.refresh(); await f.controller.refreshTemplate(); expect(f.server.template).not.toHaveBeenCalled();
  await f.controller.select('work-1'); f.session.context = {...context, subject: 'b'.repeat(32)};
  await f.controller.refreshTemplate(); expect(f.controller.view.notice).toBe('context_changed'); expect(f.controller.view.detail).toBeNull();
});
test('C30 a completed definition receipt retires after manage revocation even if storage has become unavailable', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce(f.receipt); await f.controller.updateTemplate(f.command);
  f.server.template.mockReturnValue(read({...f.template, canManage: false}));
  await f.controller.refresh(); expect(f.controller.view.outcome).toBeNull(); expect(f.controller.view.records).toEqual([]);
  vi.spyOn(f.journal, 'open').mockImplementation(() => {throw Error('storage failed');});
  await f.controller.refresh(); expect(f.controller.view.detail).toEqual(detail); expect(f.controller.view.records).toBeNull();
});
test('C30 failed storage retirement blocks writes while preserving independently authorized reads', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce({kind: 'uncertain'}); await f.controller.updateTemplate(f.command);
  vi.spyOn(f.journal, 'retireDefinition').mockImplementation(() => {throw Error('storage failed');});
  f.server.template.mockReturnValue(read({...f.template, canManage: false})); await f.controller.refresh();
  expect(f.controller.view.detail).toEqual(detail); expect(f.controller.view.records).toBeNull(); expect(f.controller.view.notice).toBe('journal_unavailable');
});
test('C15 revoked management before original GET retires its proof without consulting the protected original', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce({kind: 'uncertain'}); await f.controller.updateTemplate(f.command);
  f.server.template.mockReturnValue(read({...f.template, canManage: false})); await f.controller.recover('key-1');
  expect(f.server.original).not.toHaveBeenCalled(); expect(f.controller.view.records).toEqual([]); expect(f.controller.view.detail).toEqual(detail);
});
test('C10 original lookup after reopening needs no selected occurrence and never reposts the saved definition', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce({kind: 'uncertain'}); await f.controller.updateTemplate(f.command);
  await f.controller.more();
  const reopened = new TaskController('native', f.identity, f.server, f.journal, f.clock, f.entropy);
  await reopened.refresh(); expect(reopened.view.detail).toBeNull(); f.server.original.mockReturnValueOnce(read(f.receipt));
  await reopened.recover('key-1'); expect(reopened.view.outcome).toEqual(f.receipt); expect(f.server.send).toHaveBeenCalledOnce();
  f.server.original.mockReturnValueOnce(read({...f.receipt, stage: 'historical', archivedBy: 'restore'}));
  await reopened.recover('key-1'); expect(reopened.view.outcome).toMatchObject({stage: 'historical'}); expect(reopened.view.detail).toBeNull(); reopened.close();
});
test.each(['unavailable', 'unexpected'] as const)('C16 failed original %s retains the uncertain definition request and never resends', async kind => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce({kind: 'uncertain'}); await f.controller.updateTemplate(f.command);
  f.server.original.mockImplementationOnce(() => ({result: Promise.reject(kind === 'unavailable' ? new EntryReadError('unavailable') : Error('unexpected')), cancel: vi.fn()}));
  await f.controller.recover('key-1'); expect(f.controller.view.notice).toBe('unavailable'); expect(f.server.send).toHaveBeenCalledOnce();
  expect(f.controller.view.records?.[0]).toMatchObject({stage: 'uncertain', command: f.command});
});
test('C30 changed ownership while rechecking a denied original cannot republish private facts', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce({kind: 'uncertain'}); await f.controller.updateTemplate(f.command);
  f.server.original.mockImplementationOnce(() => {f.session.context = {...context, subject: 'b'.repeat(32)};
    return {result: Promise.reject(new EntryReadError('forbidden')), cancel: vi.fn()};});
  await f.controller.recover('key-1'); expect(f.controller.view.detail).toBeNull(); expect(f.controller.view.template).toBeNull();
  expect(f.controller.view.notice).toBe('context_changed'); expect(f.server.send).toHaveBeenCalledOnce();
});
test('C15 reopened original lookup rejects a failed authority read and a later denial without needing a selected occurrence', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce(f.receipt); await f.controller.updateTemplate(f.command);
  const reopened = new TaskController('native', f.identity, f.server, f.journal, f.clock, f.entropy); await reopened.refresh();
  f.server.template.mockImplementationOnce(() => ({result: Promise.reject(new EntryReadError('unavailable')), cancel: vi.fn()}));
  await reopened.recover('key-1'); expect(reopened.view.notice).toBe('unavailable'); expect(f.server.original).not.toHaveBeenCalled();
  f.server.original.mockImplementationOnce(() => {f.server.template.mockReturnValue(read({...f.template, canManage: false}));
    return {result: Promise.reject(new EntryReadError('forbidden')), cancel: vi.fn()};});
  await reopened.recover('key-1'); expect(reopened.view.records).toEqual([]); expect(reopened.view.page?.items).toEqual([detail]);
  expect(reopened.view.detail).toBeNull(); expect(reopened.view.template?.canManage).toBe(false); reopened.close();
});
test('C30 denial retires only definition proof and preserves a separately permitted task original', async () => {
  const f = await templateFixture();
  const ordinary = taskCommand({action: 'task.create', payload: {expected_revision: 0, title: 'Ordinary', description: '', priority: 'normal'}})!;
  f.journal.prepare('ordinary-original', ordinary, 1000); f.journal.record('ordinary-original', 'committed', 'ordinary-operation', 1000);
  f.server.template.mockReturnValue(read({...f.template, canManage: false})); await f.controller.refresh();
  expect(f.controller.view.records?.map(record => record.key)).toEqual(['ordinary-original']);
});
test.each(['refresh','refreshTemplate'] as const)('C30 %s retires the uncertain template outcome with its protected original',async action=>{
  const f=await templateFixture();f.server.send.mockResolvedValueOnce({kind:'uncertain'});
  await f.controller.updateTemplate(f.command);expect(f.controller.view.outcome).toEqual({kind:'uncertain'});
  f.server.template.mockReturnValue(read({...f.template,canManage:false}));await f.controller[action]();
  expect(f.controller.view.records).toEqual([]);expect(f.controller.view.outcome).toBeNull();
  expect(f.controller.view.detail).toEqual(detail);expect(f.controller.view.page?.items).toEqual([detail]);
  expect(f.controller.view.template?.canManage).toBe(false);expect(f.server.original).not.toHaveBeenCalled();
  expect(f.server.send).toHaveBeenCalledOnce();
});
test('C30 retiring a previous template receipt preserves an independent uncertain task outcome',async()=>{
  const f=await templateFixture();f.server.send.mockResolvedValueOnce(f.receipt);await f.controller.updateTemplate(f.command);
  f.server.access.mockReturnValue(read({householdId:'home',memberId:'member-1',canCreate:true,canReviewSchedule:false}));
  f.server.send.mockResolvedValueOnce({kind:'uncertain'});await f.controller.create('Independent work','','normal');
  expect(f.controller.view.outcome).toEqual({kind:'uncertain'});
  f.server.template.mockReturnValue(read({...f.template,canManage:false}));await f.controller.select('work-1');
  expect(f.controller.view.outcome).toEqual({kind:'uncertain'});
  expect(f.controller.view.records).toHaveLength(1);
  expect(f.controller.view.records?.[0]).toMatchObject({stage:'uncertain',command:{action:'task.create'}});
  expect(f.server.original).not.toHaveBeenCalled();expect(f.server.send).toHaveBeenCalledTimes(2);
});
test('current definition authority recovered without a selected task cannot start another edit', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce(f.receipt); await f.controller.updateTemplate(f.command);
  const reopened = new TaskController('native', f.identity, f.server, f.journal, f.clock, f.entropy); await reopened.refresh();
  f.server.original.mockImplementationOnce(() => ({result: Promise.reject(new EntryReadError('unavailable')), cancel: vi.fn()}));
  await reopened.recover('key-1'); await reopened.updateTemplate(f.command);
  expect(reopened.view.notice).toBe('action_not_allowed'); expect(f.server.send).toHaveBeenCalledOnce(); reopened.close();
});
test('a reopened original loses management before its protected lookup while retaining the current task page', async () => {
  const f = await templateFixture(); f.server.send.mockResolvedValueOnce(f.receipt); await f.controller.updateTemplate(f.command);
  const reopened = new TaskController('native', f.identity, f.server, f.journal, f.clock, f.entropy); await reopened.refresh();
  f.server.template.mockReturnValue(read({...f.template, canManage: false})); await reopened.recover('key-1');
  expect(reopened.view.records).toEqual([]); expect(reopened.view.page?.items).toEqual([detail]); expect(f.server.original).not.toHaveBeenCalled(); reopened.close();
});
test.each([
  {state: 'in_progress', revision: '2', allowedActions: ['transition:blocked'], notice: 'conflict'},
  {state: 'blocked', revision: '2', allowedActions: ['transition:assigned'], notice: 'conflict'},
  {state: 'assigned', revision: '1', allowedActions: [], notice: 'action_not_allowed'},
] as const)('refused progress refreshes both list and selected $state facts before another decision', async current => {
  const f = fixture();
  const initial: TaskDetail = {...detail, state: 'assigned', assigneeIds: ['member-1'], allowedActions: ['transition:blocked']};
  f.server.list.mockReturnValue(read({items: [initial], nextCursor: null}));
  f.server.detail.mockReturnValue(read(initial));
  await f.controller.refresh(); await f.controller.select('work-1');
  const changed: TaskDetail = {...initial, state: current.state, revision: revisionValue(current.revision),
    stateReason: current.state === 'blocked' ? 'A competing reason' : '', allowedActions: current.allowedActions};
  f.server.list.mockReturnValue(read({items: [changed], nextCursor: null}));
  f.server.detail.mockReturnValue(read(changed));
  await f.controller.transition('work-1', revision, 'blocked', 'My retained reason');
  expect(f.controller.view.notice).toBe(current.notice);
  expect(f.controller.view.detail).toEqual(changed);
  expect(f.controller.view.page?.items).toEqual([changed]);
  expect(f.server.list).toHaveBeenCalledTimes(2);
  expect(f.server.send).not.toHaveBeenCalled();
  expect(f.entropy.requestKey).not.toHaveBeenCalled();
  expect(f.controller.view.records).toEqual([]);
});

test.each(['unavailable', 'forbidden'] as const)('a refused progress list refresh handles %s without stale list facts', async reason => {
  const f = fixture();
  f.server.detail.mockReturnValue(read({...detail, allowedActions: ['transition:blocked']}));
  await f.controller.refresh(); await f.controller.select('work-1');
  const changed: TaskDetail = {...detail, state: 'in_progress', revision: revisionValue('2'), allowedActions: ['transition:blocked']};
  f.server.detail.mockReturnValue(read(changed));
  f.server.list.mockImplementationOnce(() => ({result: Promise.reject(new EntryReadError(reason)), cancel: vi.fn()}));
  await f.controller.transition('work-1', revision, 'blocked', 'My retained reason');
  expect(f.controller.view.notice).toBe(reason);
  expect(f.controller.view.page).toBeNull();
  expect(f.controller.view.detail).toEqual(reason === 'forbidden' ? null : changed);
  expect(f.server.send).not.toHaveBeenCalled();
  expect(f.entropy.requestKey).not.toHaveBeenCalled();
});

test('progress preserves a lost original and recovers once under current facts', async () => {
  const f = fixture();
  await f.controller.transition('work-1', revision, 'blocked', 'Waiting');
  expect(f.server.send).not.toHaveBeenCalled();
  await f.controller.refresh();
  f.server.detail.mockReturnValue(read({...detail, allowedActions: ['transition:blocked']}));
  await f.controller.select('work-1');
  f.server.send.mockImplementationOnce(async () => {
    f.server.detail.mockReturnValue(read({...detail, revision: revisionValue('2'), state: 'blocked',
      stateReason: 'Waiting', allowedActions: ['transition:available']}));
    return {kind: 'uncertain'};
  });
  await f.controller.transition('work-1', revision, 'blocked', 'Waiting');
  const original = f.server.send.mock.calls[0][0];
  expect(original).toEqual({key: 'key-1', command: {action: 'task.transition', occurrenceId: 'work-1',
    payload: {expected_revision: revision, target: 'blocked', reason: 'Waiting'}}});
  expect(f.controller.view.records?.[0]).toMatchObject({stage: 'uncertain', command: original.command});
  await f.controller.transition('work-1', revisionValue('2'), 'available', '');
  expect(f.controller.view.notice).toBe('previous_request_unresolved');
  f.server.original.mockReturnValue(read({...saved, action: 'task.transition', revision: revisionValue('2'),
    state: 'blocked', stateReason: 'Waiting'}));
  await f.controller.recover('key-1');
  expect(f.server.original).toHaveBeenCalledWith({...original, operationId: null}, context);
  expect(f.server.send).toHaveBeenCalledOnce();
  expect(f.controller.view.detail).toMatchObject({state: 'blocked', revision: '2', stateReason: 'Waiting'});
});

test('progress conflict retains its selected target and shows refreshed competing facts', async () => {
  const f = fixture();
  await f.controller.refresh();
  f.server.detail.mockReturnValue(read({...detail, allowedActions: ['transition:blocked']}));
  await f.controller.select('work-1');
  f.server.detail.mockReturnValue(read({...detail, revision: revisionValue('2'), allowedActions: ['transition:blocked']}));
  await f.controller.transition('work-1', revision, 'blocked', 'My reason');
  expect(f.controller.view.notice).toBe('conflict');
  expect(f.controller.view.detail?.revision).toBe('2');
  expect(f.server.send).not.toHaveBeenCalled();
  await f.controller.transition('another-task', revisionValue('2'), 'blocked', 'My reason');
  expect(f.server.send).not.toHaveBeenCalled();
  f.server.send.mockImplementationOnce(async () => {
    f.server.detail.mockReturnValue(read({...detail, revision: revisionValue('3'), state: 'blocked',
      stateReason: 'A competing reason', allowedActions: ['transition:available']}));
    return {kind: 'rejected', reason: 'conflict', correlationId: 'safe-conflict'};
  });
  await f.controller.transition('work-1', revisionValue('2'), 'blocked', 'My reason');
  expect(f.controller.view.outcome).toMatchObject({kind: 'rejected', reason: 'conflict'});
  expect(f.controller.view.detail).toMatchObject({state: 'blocked', revision: '3', stateReason: 'A competing reason'});
  expect(f.controller.view.records?.[0]).toMatchObject({command: {
    payload: {expected_revision: '2', target: 'blocked', reason: 'My reason'}}});
});

test('progress uses current hints, scope and command denial before further disclosure', async () => {
  const f = fixture();
  await f.controller.refresh();
  await f.controller.select('work-1');
  await f.controller.transition('work-1', revision, 'blocked', 'Waiting');
  expect(f.controller.view.notice).toBe('action_not_allowed');
  expect(f.server.send).not.toHaveBeenCalled();
  f.server.detail.mockReturnValue(read({...detail, allowedActions: ['transition:blocked']}));
  await f.controller.select('work-1');
  f.server.send.mockResolvedValueOnce({kind: 'rejected', reason: 'forbidden', correlationId: 'safe-denial'});
  await f.controller.transition('work-1', revision, 'blocked', 'Waiting');
  expect(f.controller.view.notice).toBe('forbidden');
  expect(f.controller.view.detail).toBeNull();
  expect(f.controller.view.records).toBeNull();
  await f.controller.refresh();
  await f.controller.select('work-1');
  f.server.access.mockReturnValue(read({...f.controller.view.access!, householdId: 'foreign'}));
  await f.controller.transition('work-1', revision, 'blocked', 'Waiting');
  expect(f.controller.view.notice).toBe('context_changed');
  expect(f.server.send).toHaveBeenCalledOnce();
});

test('assignment refreshes current authority and preserves a lost original across recovery', async () => {
  const f = fixture(); await f.controller.refresh();
  await f.controller.assign('work-1', revision, ['member-2']);
  expect(f.server.send).not.toHaveBeenCalled();
  f.server.detail.mockReturnValue(read({...detail, allowedActions: ['assign']}));
  await f.controller.select('work-1');
  f.server.send.mockResolvedValueOnce({kind: 'uncertain'});
  await f.controller.assign('work-1', revision, ['member-2', 'member-1']);
  const request = f.server.send.mock.calls[0][0];
  expect(request).toEqual({key: 'key-1', command: {action: 'task.assign', occurrenceId: 'work-1',
    payload: {expected_revision: revision, assignee_ids: ['member-2', 'member-1']}}});
  await f.controller.assign('work-1', revision, []);
  expect(f.controller.view.notice).toBe('previous_request_unresolved');
  f.server.original.mockReturnValue(read({...saved, action: 'task.assign', assigneeIds: ['member-2', 'member-1']}));
  await f.controller.recover('key-1');
  expect(f.server.original).toHaveBeenCalledWith({...request, operationId: null}, context);
  expect(f.server.send).toHaveBeenCalledOnce();
});

test('assignment conflict shows fresh details and requires a deliberate current revision', async () => {
  const f = fixture(); await f.controller.refresh();
  f.server.detail.mockReturnValue(read({...detail, allowedActions: ['assign']}));
  await f.controller.select('work-1');
  f.server.detail.mockReturnValue(read({...detail, allowedActions: ['assign'], revision: revisionValue('2'), assigneeIds: ['peer']}));
  await f.controller.assign('work-1', revision, ['member-1']);
  expect(f.controller.view.notice).toBe('conflict');
  expect(f.controller.view.detail?.assigneeIds).toEqual(['peer']);
  expect(f.server.send).not.toHaveBeenCalled();
  await f.controller.assign('other-work', revisionValue('2'), []);
  expect(f.server.send).not.toHaveBeenCalled();
  f.server.send.mockImplementationOnce(async () => {
    f.server.detail.mockReturnValue(read({...detail, allowedActions: ['assign'], revision: revisionValue('3'), assigneeIds: ['peer-2']}));
    return {kind: 'rejected', reason: 'conflict', correlationId: 'conflict-safe'};
  });
  await f.controller.assign('work-1', revisionValue('2'), ['member-1']);
  expect(f.controller.view.outcome).toMatchObject({kind: 'rejected', reason: 'conflict'});
  expect(f.controller.view.detail?.revision).toBe('3');
  expect(f.controller.view.detail?.assigneeIds).toEqual(['peer-2']);
  await f.controller.assign('work-1', revisionValue('3'), []);
  expect(f.server.send.mock.calls[1][0].command).toMatchObject({payload: {expected_revision: '3', assignee_ids: []}});
});

test('assignment denial, revoked action and changed household cannot send a new effect', async () => {
  const f = fixture(); await f.controller.refresh(); await f.controller.select('work-1');
  await f.controller.assign('work-1', revision, ['member-1']);
  expect(f.controller.view.notice).toBe('action_not_allowed');
  expect(f.server.send).not.toHaveBeenCalled();
  f.server.access.mockReturnValue(read({...f.controller.view.access!, householdId: 'foreign'}));
  await f.controller.assign('work-1', revision, ['member-1']);
  expect(f.controller.view.notice).toBe('context_changed');
  expect(f.server.send).not.toHaveBeenCalled();
});

test('a failed assignment conflict read retains the rejected original until a fresh task can be reviewed', async () => {
  const f = fixture(); await f.controller.refresh();
  f.server.detail.mockReturnValue(read({...detail, allowedActions: ['assign']}));
  await f.controller.select('work-1');
  f.server.send.mockImplementationOnce(async () => {
    f.server.detail.mockReturnValue({result: Promise.reject(new EntryReadError('unavailable')), cancel: vi.fn()});
    return {kind: 'rejected', reason: 'conflict', correlationId: 'safe-conflict'};
  });
  await f.controller.assign('work-1', revision, ['member-1']);
  expect(f.controller.view.notice).toBe('unavailable');
  expect(f.controller.view.outcome).toMatchObject({kind: 'rejected', reason: 'conflict'});
  const original = f.controller.view.records![0];
  expect(original).toMatchObject({key: 'key-1', stage: 'rejected', command: {payload: {expected_revision: '1', assignee_ids: ['member-1']}}});
  f.server.detail.mockReturnValue(read({...detail, revision: revisionValue('2'), assigneeIds: ['peer'], allowedActions: ['assign']}));
  await f.controller.refresh();
  expect(f.controller.view.notice).toBeNull();
  expect(f.controller.view.detail?.revision).toBe('2');
  expect(f.controller.view.records![0]).toEqual(original);
  expect(f.server.send).toHaveBeenCalledOnce();
});

test('an unavailable assignee keeps the authorized task and rejected selection available for correction', async () => {
  const f = fixture(); await f.controller.refresh();
  f.server.detail.mockReturnValue(read({...detail, allowedActions: ['assign']}));
  await f.controller.select('work-1');
  f.server.send.mockResolvedValueOnce({kind: 'rejected', reason: 'assignees_unavailable', correlationId: 'safe-member'});
  await f.controller.assign('work-1', revision, ['stale-member']);
  expect(f.controller.view.detail?.occurrenceId).toBe('work-1');
  expect(f.controller.view.outcome).toMatchObject({kind: 'rejected', reason: 'assignees_unavailable'});
  expect(f.controller.view.records![0]).toMatchObject({stage: 'rejected', command: {payload: {assignee_ids: ['stale-member']}}});
  await f.controller.assign('work-1', revision, ['member-1']);
  expect(f.server.send.mock.calls[1][0]).toMatchObject({key: 'key-2', command: {payload: {expected_revision: revision, assignee_ids: ['member-1']}}});
});
test('a real task workspace loads under fresh identity and creates title-only work with a saved original', async () => {
  const f = fixture(); await f.controller.refresh(); expect(f.controller.view.page?.items[0].title).toBe('Clean 🧹');
  await f.controller.create('  New task 🧹  ', '', 'normal');
  expect(f.server.send).toHaveBeenCalledTimes(1);
  expect(f.server.send.mock.calls[0]).toEqual([{key: 'key-1', command: {action: 'task.create', payload: {expected_revision: 0, title: '  New task 🧹  ', description: '', priority: 'normal'}}}, context]);
  expect(f.controller.view.outcome).toEqual(saved); expect(f.controller.view.records?.[0]).toMatchObject({stage: 'committed', key: 'key-1', operationId: 'op-1'});
});
test('lost task replies block a second new key and recover by read without resending', async () => {
  const f = fixture(); await f.controller.refresh(); f.server.send.mockResolvedValueOnce({kind: 'uncertain'});
  await f.controller.create('New', '', 'normal'); expect(f.controller.view.records?.[0].stage).toBe('uncertain');
  await f.controller.create('Duplicate', '', 'normal'); expect(f.server.send).toHaveBeenCalledTimes(1);
  expect(f.controller.view.notice).toBe('previous_request_unresolved');
  await f.controller.recover('key-1'); expect(f.server.original).toHaveBeenCalledTimes(1);
  expect(f.server.send).toHaveBeenCalledTimes(1); expect(f.controller.view.outcome).toEqual(saved);
});
test.each(['committed', 'uncertain'] as const)('a %s creation restored away recovers history without reading its absent task', async stage => {
  const f = fixture(); await f.controller.refresh();
  if (stage === 'uncertain') f.server.send.mockResolvedValueOnce({kind: 'uncertain'});
  await f.controller.create('Later task', '', 'normal');
  const request = f.server.send.mock.calls[0][0];
  const checkpointTask = {...detail, occurrenceId: 'checkpoint-task', title: 'Retained task'};
  f.server.list.mockReturnValue(read({items: [checkpointTask], nextCursor: null}));
  f.server.detail.mockClear();
  f.server.detail.mockImplementation(() => ({result: Promise.reject(new EntryReadError('unavailable')), cancel: vi.fn()}));
  const historical = {...saved, stage: 'historical' as const, archivedBy: 'restore-1'};
  f.server.original.mockReturnValueOnce(read(historical));
  await f.controller.recover(request.key);
  expect(f.controller.view.notice).toBeNull();
  expect(f.controller.view.page?.items).toEqual([checkpointTask]);
  expect(f.controller.view.detail).toBeNull();
  expect(f.controller.view.outcome).toEqual(historical);
  expect(f.controller.view.records?.[0]).toMatchObject({key: request.key, stage: 'historical', operationId: saved.operationId, command: request.command});
  expect(f.server.detail).not.toHaveBeenCalled();
  expect(f.server.send).toHaveBeenCalledOnce(); expect(f.entropy.requestKey).toHaveBeenCalledOnce();
});
test.each(['unavailable', 'forbidden'] as const)('historical recovery still exposes a genuine current-list %s failure', async reason => {
  const f = fixture(); await f.controller.refresh();
  f.server.send.mockResolvedValueOnce({kind: 'uncertain'}); await f.controller.create('Later task', '', 'normal');
  f.server.original.mockReturnValueOnce(read({...saved, stage: 'historical', archivedBy: 'restore-1'}));
  f.server.list.mockImplementationOnce(() => ({result: Promise.reject(new EntryReadError(reason)), cancel: vi.fn()}));
  await f.controller.recover('key-1');
  expect(f.controller.view.notice).toBe(reason);
  expect(f.controller.view.detail).toBeNull();
  expect(f.server.send).toHaveBeenCalledOnce();
  if (reason === 'forbidden') expect(f.controller.view.page).toBeNull();
  else expect(f.controller.view.outcome).toMatchObject({stage: 'historical', operationId: saved.operationId});
});
test.each(['category', 'material'] as const)('historical %s recovery refreshes current facts without following its old resource', async kind => {
  const f = fixture(); await f.controller.refresh();
  const command = kind === 'category'
    ? {action: 'task.category.create' as const, payload: {expected_revision: 0 as const, label: 'Rolled-away category'}}
    : {action: 'task.material.settle' as const, occurrenceId: 'work-1', intentId: 'intent-1', payload: {
      expected_revision: revisionValue('7'), cycle_id: 'cycle-1', action: 'post' as const, reason: '' as const}};
  f.journal.prepare('original-key', command, 1000); await f.controller.refresh();
  const historical = kind === 'category'
    ? {...saved, action: 'task.category.create' as const, state: 'active' as const, occurrenceId: null, stage: 'historical' as const, archivedBy: 'restore-1'}
    : {...materialReceipt(pendingMaterialWork()), stage: 'historical' as const, archivedBy: 'restore-1'};
  f.server.original.mockReturnValueOnce(read(historical)); f.server.detail.mockClear();
  await f.controller.recover('original-key');
  expect(f.controller.view.notice).toBeNull(); expect(f.controller.view.outcome).toEqual(historical);
  expect(f.controller.view.page?.items).toEqual([detail]); expect(f.controller.view.detail).toBeNull();
  expect(f.controller.view.records?.[0]).toMatchObject({key: 'original-key', stage: 'historical', operationId: historical.operationId});
  expect(f.server.detail).not.toHaveBeenCalled(); expect(f.server.materialCycle).not.toHaveBeenCalled();
  expect(f.server.send).not.toHaveBeenCalled(); expect(f.entropy.requestKey).not.toHaveBeenCalled();
});
test('base points require current configuration authority and survive lost-reply recovery', async () => {
  const f = fixture();
  await f.controller.refresh();
  await f.controller.create('Check filter', '', 'normal', undefined, undefined, 225);
  expect(f.controller.view.notice).toBe('action_not_allowed');
  expect(f.server.send).not.toHaveBeenCalled();
  f.server.access.mockReturnValue(read({...f.controller.view.access!, canConfigure: true}));
  f.server.send.mockResolvedValueOnce({kind: 'uncertain'});
  await f.controller.create('Check filter', '', 'normal', undefined, undefined, 225);
  const request = f.server.send.mock.calls[0][0];
  expect(request.command.payload).toMatchObject({overrides: {point_value_minor: 225}});
  expect(f.controller.view.records?.[0]).toMatchObject({command: request.command, stage: 'uncertain'});
  f.server.original.mockReturnValue(read({...saved, basePointsMinor: 225}));
  await f.controller.recover('key-1');
  expect(f.server.original).toHaveBeenCalledWith({...request, operationId: null}, context);
  expect(f.server.send).toHaveBeenCalledOnce();
  expect(f.controller.view.outcome).toMatchObject({basePointsMinor: 225});
});
test('scheduled task creation binds the verified household policy and keeps a lost reply under its original key', async () => {
  const f = fixture();
  const draft: TaskScheduleDraft = {kind: 'relative', start: {kind: 'date', local: '2027-01-02'},
    interval_days: 18, visibility: 'at_verification'};
  await f.controller.create('Inspect', '', 'normal', draft);
  await f.controller.refresh();
  await f.controller.create('Inspect', '', 'normal', draft);
  expect(f.controller.view.notice).toBe('invalid_input');
  expect(f.server.send).not.toHaveBeenCalled();
  const policy = {zone: 'Europe/Madrid', data_identity: 'tzdata:2026.6/iana:2026f', repeated_time: 'second_instant' as const, revision};
  f.server.access.mockReturnValue(read({...f.controller.view.access!, schedulePolicy: policy}));
  await f.controller.refresh();
  f.server.send.mockResolvedValueOnce({kind: 'uncertain'});
  await f.controller.create('Inspect', '', 'normal', draft);
  const request = f.server.send.mock.calls[0][0];
  expect(request).toMatchObject({key: 'key-1', command: {payload: {schedule: {draft, policy}}}});
  f.server.original.mockReturnValue(read({...saved, state: 'active', occurrenceId: null}));
  await f.controller.recover('key-1');
  expect(f.server.original).toHaveBeenCalledWith({...request, operationId: null}, context);
  expect(f.server.send).toHaveBeenCalledOnce();
  expect(f.controller.view.outcome).toMatchObject({kind: 'receipt', state: 'active', occurrenceId: null});
});
test('self completion uses the freshly verified member and actual server-anchored time', async () => {
  const f = fixture(); await f.controller.refresh(); await f.controller.select('work-1');
  f.server.send.mockResolvedValueOnce({...saved, action: 'task.complete', state: 'completed', revision: revisionValue('2')});
  await f.controller.complete(null);
  expect(f.server.send.mock.calls[0][0].command).toEqual({action: 'task.complete', occurrenceId: 'work-1', payload: {
    expected_revision: '1', performer_ids: ['member-1'], performed_at: '1000', material_usages: null}});
});
test('invalid text, expired sessions and read-only grace cannot create work', async () => {
  const f = fixture(); await f.controller.refresh(); await f.controller.create(' ', '', 'normal'); expect(f.server.send).not.toHaveBeenCalled();
  f.session.access = 'read_only'; await f.controller.refresh(); await f.controller.create('New', '', 'normal');
  expect(f.controller.view.notice).toBe('read_only'); expect(f.server.send).not.toHaveBeenCalled();
  f.advance(); f.controller.tick(); expect(f.controller.view.page).toBeNull(); expect(f.controller.view.notice).toBe('authentication_required');
});
test('a changed verified account cannot submit the previous account draft', async () => {
  const f = fixture(); await f.controller.refresh(); f.identity.session.mockImplementation(() => read({...f.session, context: {...context, subject: 'b'.repeat(32)}}));
  await f.controller.create('Private draft', '', 'normal'); expect(f.server.send).not.toHaveBeenCalled();
  expect(f.controller.view.notice).toBe('context_changed');
});
test('closing owns cancellation and fences a late callback', async () => {
  const f = fixture(); let resolve!: (value: typeof f.session) => void;
  const cancel = vi.fn(); f.identity.session.mockReturnValue({result: new Promise(done => {resolve = done;}), cancel});
  const pending = f.controller.refresh(); f.controller.close(); resolve(f.session); await pending;
  expect(cancel).toHaveBeenCalledOnce(); expect(f.controller.view.phase).toBe('closed'); expect(f.server.list).not.toHaveBeenCalled();
});
test('a current permission denial removes task content and never submits a command', async () => {
  const f = fixture(); await f.controller.refresh(); f.server.access.mockImplementation(() => ({result: Promise.reject(new EntryReadError('forbidden')), cancel: vi.fn()}));
  await f.controller.create('New', '', 'normal'); expect(f.server.send).not.toHaveBeenCalled();
  expect(f.controller.view.page).toBeNull(); expect(f.controller.view.notice).toBe('forbidden');
});


test.each(['missing', 'expired', 'wrong_deployment', 'missing_api'])(
  '%s identity cannot probe tasks or prepare writes', async kind => {
    const f = fixture();
    f.identity.session.mockReturnValueOnce(read(kind === 'missing' ? null : {...f.session,
      ...(kind === 'expired' ? {expiresAt: 1000} : {}), ...(kind === 'wrong_deployment' ? {deployment: 'standalone' as const} : {}),
      ...(kind === 'missing_api' ? {householdApiAvailable: false} : {})}));
    await f.controller.refresh(); expect(f.controller.view.page).toBeNull(); expect(f.server.access).not.toHaveBeenCalled();
    await f.controller.create('New', '', 'normal'); expect(f.server.send).not.toHaveBeenCalled();
  });
test('unavailable or corrupt recovery storage allows queries and blocks new task effects', async () => {
  const f = fixture(); vi.spyOn(f.journal, 'open').mockImplementation(() => {throw Error('private storage fault');});
  await f.controller.refresh(); expect(f.controller.view.page?.items).toHaveLength(1); expect(f.controller.view.records).toBeNull();
  await f.controller.create('New', '', 'normal'); expect(f.server.send).not.toHaveBeenCalled(); expect(f.controller.view.notice).toBe('journal_unavailable');
});
test('no task-creation grant and changed current action hints both refuse before posting', async () => {
  const f = fixture(); await f.controller.refresh();
  f.server.access.mockReturnValue(read({householdId: 'home', memberId: 'member-1', canCreate: false, canReviewSchedule: false}));
  await f.controller.create('New', '', 'normal'); expect(f.controller.view.notice).toBe('action_not_allowed');
  await f.controller.select('work-1'); f.server.detail.mockReturnValue(read({...detail, allowedActions: []}));
  await f.controller.claim(); expect(f.controller.view.notice).toBe('action_not_allowed'); expect(f.server.send).not.toHaveBeenCalled();
});
test('a concurrently changed task revision is shown for review without rebasing the submitted intent', async () => {
  const f = fixture(); await f.controller.refresh(); await f.controller.select('work-1');
  f.server.detail.mockReturnValue(read({...detail, revision: revisionValue('2')}));
  await f.controller.claim(); expect(f.controller.view.notice).toBe('conflict'); expect(f.controller.view.detail?.revision).toBe('2');
  expect(f.server.send).not.toHaveBeenCalled();
});
test.each(['household', 'member'])(
  'a changed canonical %s rejects the previous draft even for the same HA identity', async kind => {
    const f = fixture(); await f.controller.refresh(); f.server.access.mockReturnValue(read({householdId: kind === 'household' ? 'other' : 'home',
      memberId: kind === 'member' ? 'replacement' : 'member-1', canCreate: true, canReviewSchedule: true}));
    await f.controller.create('Private draft', '', 'normal'); expect(f.controller.view.notice).toBe('context_changed'); expect(f.server.send).not.toHaveBeenCalled();
  });
test('paging uses the captured opaque cursor, and an authority change refuses its continuation', async () => {
  const f = fixture(); await f.controller.more(); expect(f.identity.session).not.toHaveBeenCalled();
  f.server.list.mockReturnValue(read({items: [detail], nextCursor: 'opaque/+?'})); await f.controller.refresh();
  await f.controller.more(); expect(f.server.list.mock.calls.at(-1)).toEqual([context, 'opaque/+?']); expect(f.controller.view.detail).toBeNull();
  f.server.access.mockReturnValue(read({householdId: 'other', memberId: 'member-1', canCreate: true, canReviewSchedule: true}));
  const calls = f.server.list.mock.calls.length; await f.controller.more(); expect(f.server.list).toHaveBeenCalledTimes(calls);
  expect(f.controller.view.notice).toBe('context_changed');
});
test('selection accepts only an identifier and does not carry a task into another verified scope', async () => {
  const f = fixture(); await f.controller.select('../work'); expect(f.identity.session).not.toHaveBeenCalled();
  await f.controller.refresh(); f.server.access.mockReturnValue(read({householdId: 'other', memberId: 'member-1', canCreate: true, canReviewSchedule: true}));
  await f.controller.select('work-1'); expect(f.server.detail).not.toHaveBeenCalled(); expect(f.controller.view.notice).toBe('context_changed');
});
test('no selected work or cycle means no implicit claim, completion, review or reopening', async () => {
  const f = fixture(); await f.controller.claim(); await f.controller.complete(null); await f.controller.verify('approved', ''); await f.controller.reopen('Repeat');
  await f.controller.refresh(); await f.controller.select('work-1'); await f.controller.verify('approved', ''); await f.controller.reopen('Repeat');
  expect(f.server.send).not.toHaveBeenCalled();
});
test.each(['approved', 'rejected', 'reopen'] as const)('current cycle %s uses its exact identity and revision', async decision => {
  const f = fixture(), cycle = {cycleId: 'cycle-1', verification: 'pending' as const, performedAt: '90', performerIds: ['member-1']};
  f.server.detail.mockReturnValue(read({...detail, cycle, state: 'completed', allowedActions: ['approve', 'reject', 'reopen']}));
  await f.controller.refresh(); await f.controller.select('work-1');
  if (decision === 'reopen') await f.controller.reopen('Repeat'); else await f.controller.verify(decision, 'Reviewed');
  expect(f.server.send).toHaveBeenCalledOnce(); const command = f.server.send.mock.calls[0][0].command;
  expect(command).toMatchObject({action: decision === 'reopen' ? 'task.reopen' : 'task.verify', occurrenceId: 'work-1', payload: {expected_revision: '1', cycle_id: 'cycle-1'}});
});
test('an exhausted or unavailable request key and a failed journal write cannot reach the server', async () => {
  const f = fixture(); await f.controller.refresh(); f.entropy.requestKey.mockImplementationOnce(() => {throw Error('entropy unavailable');});
  await f.controller.create('New', '', 'normal'); expect(f.controller.view.notice).toBe('journal_unavailable');
  vi.spyOn(f.journal, 'prepare').mockImplementationOnce(() => {throw Error('storage changed');});
  await f.controller.create('New', '', 'normal'); expect(f.server.send).not.toHaveBeenCalled();
});
test('failure to save a returned receipt retains its original prepared key and reports recovery storage failure', async () => {
  const f = fixture(); await f.controller.refresh(); vi.spyOn(f.journal, 'record').mockImplementationOnce(() => {throw Error('storage unavailable');});
  await f.controller.create('New', '', 'normal'); expect(f.controller.view.outcome).toEqual(saved);
  expect(f.controller.view.notice).toBe('journal_unavailable'); expect(f.controller.view.records?.[0].stage).toBe('prepared');
  await f.controller.recover('key-1'); expect(f.server.original).toHaveBeenCalledOnce(); expect(f.controller.view.records?.[0].stage).toBe('committed');
});
test.each(['authentication_required', 'forbidden', 'conflict'] as const)('current write rejection %s is recorded without retry', async reason => {
  const f = fixture(); await f.controller.refresh(); f.server.send.mockResolvedValueOnce({kind: 'rejected', reason, correlationId: 'cor_safe'});
  await f.controller.create('New', '', 'normal'); expect(f.server.send).toHaveBeenCalledOnce();
  if (reason === 'conflict') expect(f.controller.view.records?.[0].stage).toBe('rejected');
  else {expect(f.controller.view.notice).toBe(reason); expect(f.controller.view.page).toBeNull();}
});
test('a slow posted command can finish after closure without repopulating private data or sending twice', async () => {
  const f = fixture(); await f.controller.refresh(); let resolve!: (value: TaskReceipt) => void;
  f.server.send.mockImplementationOnce(() => new Promise(done => {resolve = done;}));
  const pending = f.controller.create('New', '', 'normal'); await vi.waitFor(() => expect(f.server.send).toHaveBeenCalledOnce());
  await f.controller.create('Duplicate', '', 'normal'); f.controller.close(); resolve(saved); await pending;
  expect(f.controller.view.phase).toBe('closed'); expect(f.controller.view.outcome).toBeNull(); expect(f.server.send).toHaveBeenCalledOnce();
  await f.controller.refresh(); f.controller.tick(); expect(f.controller.view.phase).toBe('closed');
});
test('session expiry during a query or after a posted result hides facts and keeps original evidence', async () => {
  const f = fixture(); let resolve!: (value: {items: TaskDetail[]; nextCursor: null}) => void;
  f.server.list.mockReturnValueOnce({result: new Promise(done => {resolve = done;}), cancel: vi.fn()});
  const pending = f.controller.refresh(); await vi.waitFor(() => expect(f.server.list).toHaveBeenCalledOnce());
  f.advance(); resolve({items: [detail], nextCursor: null}); await pending;
  expect(f.controller.view.notice).toBe('authentication_required'); expect(f.controller.view.page).toBeNull();
  await f.controller.refresh(); f.server.send.mockImplementationOnce(async () => {f.advance(); return saved;});
  await f.controller.create('New', '', 'normal'); expect(f.controller.view.notice).toBe('authentication_required');
});
test('a clock fault refuses completion and a later unknown lease retires the view', async () => {
  const f = fixture(); await f.controller.refresh(); await f.controller.select('work-1');
  f.clock.now.mockImplementationOnce(() => {throw Error('clock unavailable');}); await f.controller.complete(null);
  expect(f.server.send).not.toHaveBeenCalled(); expect(f.controller.view.notice).toBe('unavailable');
  f.clock.now.mockImplementationOnce(() => {throw Error('clock unavailable');}); f.controller.tick(); expect(f.controller.view.page).toBeNull();
});
test('a missing or expired original is not looked up or replaced, and unresolved dismissal fails safely', async () => {
  const f = fixture(); await f.controller.recover('missing'); expect(f.identity.session).not.toHaveBeenCalled();
  await f.controller.refresh(); f.server.send.mockResolvedValueOnce({kind: 'uncertain'}); await f.controller.create('New', '', 'normal');
  await f.controller.dismiss('key-1'); expect(f.controller.view.notice).toBe('request_unavailable');
  f.storage.clear(); await f.controller.recover('key-1'); expect(f.controller.view.notice).toBe('request_changed'); expect(f.server.original).not.toHaveBeenCalled();
});
test('resolved originals can be explicitly dismissed without changing tasks or server history', async () => {
  const f = fixture(); await f.controller.refresh(); await f.controller.create('New', '', 'normal'); await f.controller.dismiss('key-1');
  expect(f.controller.view.records).toEqual([]); expect(f.controller.view.page?.items).toHaveLength(1); expect(f.server.send).toHaveBeenCalledOnce();
});
test.each(['recover', 'dismiss'] as const)('a changed owner cannot %s an earlier private task request', async method => {
  const f = fixture(); await f.controller.refresh(); await f.controller.create('New', '', 'normal');
  f.server.access.mockReturnValue(read({householdId: 'home', memberId: 'replacement', canCreate: true, canReviewSchedule: true}));
  await f.controller[method]('key-1'); expect(f.controller.view.notice).toBe('context_changed'); expect(f.server.original).not.toHaveBeenCalled();
});
test('retired cancellation errors and unavailable server reads cannot disclose internal diagnostics', async () => {
  const f = fixture(); let resolve!: (value: VerifiedEntrySession | null) => void;
  f.identity.session.mockReturnValueOnce({result: new Promise(done => {resolve = done;}), cancel: vi.fn(() => {throw Error('private cancel fault');})});
  const pending = f.controller.refresh(); f.controller.close(); resolve(f.session); await pending; expect(f.controller.view.phase).toBe('closed');
  const next = fixture(); next.identity.session.mockReturnValueOnce({result: Promise.reject(Error('private transport')), cancel: vi.fn()});
  await next.controller.refresh(); expect(next.controller.view.notice).toBe('unavailable'); expect(JSON.stringify(next.controller.view)).not.toContain('private transport');
});
test('expired journal entries are pruned without a new proof request or a busy timer loop', async () => {
  const f = fixture(); f.session.expiresAt = 10_000_000; await f.controller.refresh(); await f.controller.create('New', '', 'normal');
  const count = f.identity.session.mock.calls.length; f.setNow(3_601_000); f.controller.tick();
  expect(f.controller.view.records).toEqual([]); expect(f.controller.view.page?.items).toHaveLength(1); expect(f.identity.session).toHaveBeenCalledTimes(count);
});


test('full recovery storage asks the user to review saved requests without evicting them or posting', async () => {
  const f = fixture(); await f.controller.refresh();
  vi.spyOn(f.journal, 'prepare').mockImplementationOnce(() => {throw new JournalError('journal_capacity');});
  await f.controller.create('New', '', 'normal'); expect(f.controller.view.notice).toBe('journal_capacity'); expect(f.server.send).not.toHaveBeenCalled();
});
test('expiry cleanup failure hides recovery records and never renews session proof', async () => {
  const f = fixture(); f.session.expiresAt = 10_000_000; await f.controller.refresh(); await f.controller.create('New', '', 'normal');
  vi.spyOn(f.journal, 'open').mockImplementationOnce(() => {throw Error('storage changed');}); f.setNow(3601000); f.controller.tick();
  expect(f.controller.view.records).toBeNull(); expect(f.controller.view.notice).toBe('journal_unavailable');
});


test('a detail response for a different task cannot authorize a command against the selected one', async () => {
  const f = fixture(); await f.controller.refresh(); await f.controller.select('work-1'); f.server.detail.mockReturnValue(read({...detail, occurrenceId: 'other'}));
  await f.controller.claim(); expect(f.server.send).not.toHaveBeenCalled(); expect(f.controller.view.notice).toBe('action_not_allowed');
});
test.each(['journal_too_large', 'duplicate_request'] as const)('journal %s refuses without posting or inventing a new key', async code => {
  const f = fixture(); await f.controller.refresh(); vi.spyOn(f.journal, 'prepare').mockImplementationOnce(() => {throw new JournalError(code);});
  await f.controller.create('New', '', 'normal'); expect(f.controller.view.notice).toBe(code === 'journal_too_large' ? 'journal_capacity' : 'journal_unavailable');
  expect(f.server.send).not.toHaveBeenCalled(); expect(f.entropy.requestKey).toHaveBeenCalledOnce();
});

test('Next page replaces one bounded page and Refresh tasks returns to the first page with fresh authority', async () => {
  const f = fixture(), first = {...detail, occurrenceId: 'work-first'}, next = {...detail, occurrenceId: 'work-next'};
  f.server.list.mockReturnValueOnce(read({items: [first], nextCursor: 'next-page'}));
  await f.controller.refresh(); expect(f.controller.view.page?.items.map(item => item.occurrenceId)).toEqual(['work-first']);
  f.server.list.mockReturnValueOnce(read({items: [next], nextCursor: null}));
  await f.controller.more(); expect(f.controller.view.page?.items.map(item => item.occurrenceId)).toEqual(['work-next']);
  expect(f.server.list.mock.calls.at(-1)).toEqual([context, 'next-page']);
  f.server.list.mockReturnValueOnce(read({items: [first], nextCursor: 'next-page'}));
  await f.controller.refresh(); expect(f.controller.view.page?.items.map(item => item.occurrenceId)).toEqual(['work-first']);
  expect(f.server.list.mock.calls.at(-1)).toEqual([context, null]); expect(f.identity.session).toHaveBeenCalledTimes(3);
});

test('category writes share the original journal and refresh only the still-current household', async () => {
  const f = fixture(), category = {id:'garden', label:'Garden', revision};
  const access = {householdId:'home', memberId:'member-1', canCreate:true, canReviewSchedule:true,
    categoryCatalog:{canManage:true, categories:[category]}};
  const categoryReceipt = {...saved, action:'task.category.create' as const, occurrenceId:null, state:'active' as const};
  f.server.access.mockImplementation(() => read(access));
  await f.controller.refresh();
  await f.controller.create('Draft', '', 'normal', undefined, 'foreign');
  expect(f.controller.view.notice).toBe('category_unavailable');
  expect(f.server.send).not.toHaveBeenCalled();
  await f.controller.renameCategory('garden', revisionValue('2'), 'Kitchen');
  expect(f.controller.view.notice).toBe('conflict');
  await f.controller.select('work-1');
  f.server.send.mockResolvedValueOnce({kind:'uncertain'});
  await f.controller.createCategory('Garden');
  expect(f.controller.view.records?.[0].stage).toBe('uncertain');
  f.server.original.mockReturnValueOnce(read(categoryReceipt));
  await f.controller.recover('key-1');
  expect(f.controller.view.outcome).toEqual(categoryReceipt);
  expect(f.server.send).toHaveBeenCalledTimes(1);
  f.server.send.mockResolvedValueOnce({...categoryReceipt, action:'task.category.rename'});
  await f.controller.renameCategory('garden', revision, 'Kitchen');
  expect(f.controller.view.access?.categoryCatalog?.canManage).toBe(true);
  await f.controller.create('Classified', '', 'normal', undefined, 'garden');
  expect(f.server.send.mock.calls.at(-1)?.[0].command.payload).toMatchObject({category_id:'garden'});
  f.server.access.mockReturnValueOnce(read(access)).mockReturnValueOnce(read({...access, memberId:'other'}));
  f.server.send.mockResolvedValueOnce({...categoryReceipt, action:'task.category.archive', state:'archived'});
  await f.controller.archiveCategory('garden', revision);
  expect(f.controller.view.notice).toBe('context_changed');
  expect(f.controller.view.records).toBeNull();
  expect(f.controller.view.outcome).toBeNull();
});

test('a task reader with no current category-management permission cannot write a category', async () => {
  const f = fixture();
  await f.controller.refresh();
  await f.controller.createCategory('Garden');
  expect(f.controller.view.notice).toBe('action_not_allowed');
  expect(f.server.send).not.toHaveBeenCalled();
});

test('reviewed completion rejects a different task revision and keeps manual shares under the original request', async () => {
  const f = fixture();
  await f.controller.refresh();
  await f.controller.select('work-1');
  const reviewed = {occurrenceId: 'work-1', revision, performerIds: ['member-1', 'other'],
    manualShares: [{member_id: 'member-1', amount_minor: 0}, {member_id: 'other', amount_minor: 150}], fingerprint: 'a'.repeat(64)};
  await f.controller.complete(null, {...reviewed, occurrenceId: 'elsewhere'});
  await f.controller.complete(null, {...reviewed, revision: revisionValue('2')});
  expect(f.controller.view.notice).toBe('conflict');
  expect(f.server.send).not.toHaveBeenCalled();
  f.server.send.mockResolvedValueOnce({kind: 'uncertain'});
  await f.controller.complete(null, reviewed);
  expect(f.server.send.mock.calls[0][0].command).toMatchObject({action: 'task.complete', payload: {
    performer_ids: reviewed.performerIds, allocation_fingerprint: reviewed.fingerprint, manual_shares: reviewed.manualShares,
  }});
  expect(f.controller.view.records?.[0].stage).toBe('uncertain');
});

function pendingMaterialWork(): TaskDetail {
  return {...detail, state:'completed', revision:revisionValue('42'), currentCycleId:'cycle-1',
    cycle:{cycleId:'cycle-1',verification:'pending',performedAt:'100',performerIds:['member-1']}, allowedActions:['materials.settle'],
    materials:[{lineId:'line-1',label:'Soap',plannedQuantity:'2',precision:6,unitId:'millilitre',locationId:'pantry'}], pendingMaterials:true,
    materialOutcomes:[{intentId:'intent-1',cycleId:'cycle-1',lineId:'line-1',revision:revisionValue('7'),effectRevision:'1',
      submittedQuantity:'2',quantity:'2',state:'pending_regularization',pendingReason:'insufficient_stock',
      confirmedQuantity:null,confirmedEffectRevision:null,movementId:null,postedAt:null}]};
}
function materialReceipt(work: TaskDetail): TaskReceipt {
  return {kind:'receipt',stage:'committed',action:'task.material.settle',operationId:'material-operation',occurrenceId:work.occurrenceId,
    intentId:'intent-1',cycle:work.cycle!,material:work.materialOutcomes![0],archivedBy:null};
}
test('settlement journals the intent revision, retains a lost reply and recovers by original read without another send', async () => {
  const f=fixture(), current=pendingMaterialWork();
  f.server.detail.mockReturnValue(read(current)); await f.controller.refresh(); await f.controller.select(current.occurrenceId);
  await f.controller.settleMaterial(current.occurrenceId,'intent-1','cycle-1',revisionValue('42'));
  expect(f.controller.view.notice).toBe('conflict'); expect(f.server.send).not.toHaveBeenCalled();
  f.server.send.mockResolvedValueOnce({kind:'uncertain'});
  await f.controller.settleMaterial(current.occurrenceId,'intent-1','cycle-1',revisionValue('7'));
  const request=f.server.send.mock.calls[0][0];
  expect(request.command).toEqual({action:'task.material.settle',occurrenceId:'work-1',intentId:'intent-1',
    payload:{expected_revision:'7',cycle_id:'cycle-1',action:'post',reason:''}});
  expect(f.controller.view.records?.[0]).toMatchObject({command:request.command,stage:'uncertain'});
  await f.controller.settleMaterial(current.occurrenceId,'intent-1','cycle-1',revisionValue('7'));
  expect(f.server.send).toHaveBeenCalledOnce();
  f.server.original.mockReturnValueOnce(read(materialReceipt(current)));
  await f.controller.recover(request.key);
  expect(f.server.original).toHaveBeenCalledWith({...request,operationId:null},context);
  expect(f.controller.view.records?.[0]).toMatchObject({stage:'committed',operationId:'material-operation'});
  expect(f.controller.view.outcome).not.toHaveProperty('revision'); expect(f.server.send).toHaveBeenCalledOnce();
});
test.each(['missing','cycle','denied','posted','known_quantity','other_work'])(
  'settlement rejects %s selectors before preparing or sending new work', async kind => {
    const f=fixture(); let current=pendingMaterialWork();
    if (kind==='denied') current={...current,allowedActions:[]};
    if (kind==='posted') current={...current,materialOutcomes:current.materialOutcomes!.map(value=>({...value,state:'posted' as const}))};
    f.server.detail.mockReturnValue(read(current)); await f.controller.refresh(); await f.controller.select(current.occurrenceId);
    if(kind==='cycle')f.server.materialCycle.mockReturnValue(read({
      cycle:{...current.cycle!,cycleId:'other-cycle',performedAt:'50'},closedAt:'75',
      materialOutcomes:current.materialOutcomes!.map(value=>({...value,cycleId:'other-cycle',intentId:'other-intent'})),
      allowedActions:['materials.settle'],
    }));
    await f.controller.settleMaterial(kind==='other_work'?'elsewhere':current.occurrenceId,kind==='missing'?'unknown':'intent-1',
      kind==='cycle'?'other-cycle':'cycle-1',revisionValue('7'),...kind==='known_quantity'?['1','Initial recording'] as const:[]);
    if(kind==='cycle'){
      expect(f.controller.view.notice).toBe('conflict');
      expect(f.server.materialCycle).toHaveBeenLastCalledWith(current,'home','other-cycle',context);
      expect(f.controller.view.materialHistory?.items[0]).toMatchObject({cycle:{cycleId:'other-cycle'},
        materialOutcomes:[{intentId:'other-intent',cycleId:'other-cycle'}]});
    }
    expect(f.server.send).not.toHaveBeenCalled(); expect(f.entropy.requestKey).not.toHaveBeenCalled();
  });
test('initial missing quantity recording uses explicit zero and reason through the existing correction command', async () => {
  const f=fixture(), current=pendingMaterialWork();
  const pending={...current,materialOutcomes:current.materialOutcomes!.map(value=>({...value,state:'pending_recording' as const,quantity:null}))};
  f.server.detail.mockReturnValue(read(pending)); await f.controller.refresh(); await f.controller.select(current.occurrenceId);
  f.server.send.mockResolvedValueOnce(materialReceipt(pending));
  await f.controller.settleMaterial(current.occurrenceId,'intent-1','cycle-1',revisionValue('7'),'0','Nothing used');
  expect(f.server.send.mock.calls[0][0].command).toMatchObject({payload:{expected_revision:'7',action:'correct',quantity:'0',reason:'Nothing used'}});
  expect(f.controller.view.detail?.cycle).toEqual(current.cycle);
});
test('granular material denial retains readable work and never resends after access refresh', async () => {
  const f=fixture(), current=pendingMaterialWork(); f.server.detail.mockReturnValue(read(current));
  await f.controller.refresh(); await f.controller.select(current.occurrenceId);
  f.server.send.mockResolvedValueOnce({kind:'rejected',reason:'forbidden',correlationId:'cor_material'});
  await f.controller.settleMaterial(current.occurrenceId,'intent-1','cycle-1',revisionValue('7'));
  expect(f.controller.view.detail).toEqual(current); expect(f.controller.view.access?.memberId).toBe('member-1');
  expect(f.controller.view.notice).toBeNull(); expect(f.controller.view.records?.[0].stage).toBe('rejected');
  expect(f.controller.view.outcome).toMatchObject({reason:'forbidden'}); expect(f.server.send).toHaveBeenCalledOnce();
});
test('identity changed during a material denial retires prior private work and draft', async () => {
  const f=fixture(),current=pendingMaterialWork(); f.server.detail.mockReturnValue(read(current));
  await f.controller.refresh(); await f.controller.select(current.occurrenceId);
  f.server.send.mockImplementationOnce(async()=>{f.server.access.mockReturnValue(read({householdId:'other',memberId:'other',canCreate:true,canReviewSchedule:false}));
    return {kind:'rejected',reason:'forbidden',correlationId:null};});
  await f.controller.settleMaterial(current.occurrenceId,'intent-1','cycle-1',revisionValue('7'));
  expect(f.controller.view.notice).toBe('context_changed'); expect(f.controller.view.detail).toBeNull();
});
test('a material plan freezes exact intent across an uncertain creation while ordinary title-only creation does not read Inventory', async () => {
  const catalog:Pick<InventoryServer,'read'>={read:vi.fn<InventoryServer['read']>(()=>read({mayManage:true,mayShop:true,mayRequest:true,cursor:null,locations:[],products:[{
    id:'soap',referenceId:'soap-reference',name:'Soap',unit:'millilitre',recorded:'0',reserved:'0',available:'0',shoppingNeeded:'0',outstandingPurchase:'0',
    replenishment:{sourceId:'minimum',minimum:'0',target:'0',revision:'0',needed:'0'}}]}))};
  const f=fixture(catalog); f.server.access.mockReturnValue(read({householdId:'home',memberId:'member-1',canCreate:true,canReviewSchedule:true,canLinkMaterials:true}));
  await f.controller.refresh(); await f.controller.create('Title only','','normal'); expect(catalog.read).not.toHaveBeenCalled();
  await f.controller.materialPlan('load'); await f.controller.materialPlan('add','soap-reference');
  await f.controller.materialPlan('edit','soap-reference','1,25');
  await f.controller.materialPlan('edit','soap-reference','invalid');
  await f.controller.create('Invalid plan retained','','normal'); expect(f.controller.view.notice).toBe('invalid_input');
  await f.controller.materialPlan('edit','soap-reference','1,25');
  f.server.send.mockResolvedValueOnce({kind:'uncertain'}); await f.controller.create('Planned','','normal');
  const request=f.server.send.mock.calls[1][0];
  expect(request.command).toMatchObject({action:'task.create',payload:{materials:[{reference_id:'soap-reference',planned_quantity:'1.25'}]}});
  await f.controller.materialPlan('edit','soap-reference','0');
  expect(f.controller.view.records?.[1].command).toEqual(request.command);
  f.server.original.mockReturnValueOnce(read(saved)); await f.controller.recover(request.key);
  expect(f.server.send).toHaveBeenCalledTimes(2); expect(f.controller.view.materialPlan?.rows).toEqual([]);
  await f.controller.materialPlan('remove','soap-reference'); expect(f.controller.view.materialPlan?.rows).toEqual([]);
  await f.controller.materialPlan('clear');
  await f.controller.materialPlan('more');
  await f.controller.materialPlan('add','unknown');
  f.server.access.mockReturnValue(read({householdId:'other-home',memberId:'other',canCreate:true,canReviewSchedule:false,canLinkMaterials:true}));
  await f.controller.materialPlan('load'); expect(f.controller.view.notice).toBe('context_changed');
  f.controller.close(); await f.controller.materialPlan('load');
});

test('a denied material-bearing creation retains the opaque plan with no previously selected occurrence', async () => {
  const catalog:Pick<InventoryServer,'read'>={read:vi.fn<InventoryServer['read']>(()=>read({mayManage:true,mayShop:true,mayRequest:true,cursor:null,locations:[],products:[{
    id:'soap',referenceId:'soap-reference',name:'Private soap',unit:'piece',recorded:'0',reserved:'0',available:'0',shoppingNeeded:'0',outstandingPurchase:'0',
    replenishment:{sourceId:'minimum',minimum:'0',target:'0',revision:'0',needed:'0'}}]}))};
  const f=fixture(catalog);
  const access={householdId:'home',memberId:'member-1',canCreate:true,canReviewSchedule:true,canLinkMaterials:true};
  f.server.access.mockReturnValue(read(access)); await f.controller.refresh();
  await f.controller.materialPlan('load'); await f.controller.materialPlan('add','soap-reference');
  f.server.send.mockImplementationOnce(async()=>{f.server.access.mockReturnValue(read({...access,canLinkMaterials:false}));
    return {kind:'rejected',reason:'forbidden',correlationId:null};});
  await f.controller.create('Keep my task','','normal');
  expect(f.controller.view.detail).toBeNull(); expect(f.controller.view.materialPlan?.rows).toEqual([{referenceId:'soap-reference',input:'1',choice:null}]);
  expect(f.controller.view.materialPlan?.notice).toBe('forbidden'); expect(f.controller.view.notice).toBeNull();
});

test.each(['list','detail'] as const)('a committed material creation retires its plan even when the follow-up %s read fails', async failed => {
  const catalog:Pick<InventoryServer,'read'>={read:vi.fn<InventoryServer['read']>(()=>read({mayManage:true,mayShop:true,mayRequest:true,cursor:null,locations:[],products:[{
    id:'soap',referenceId:'soap-reference',name:'Soap',unit:'millilitre',recorded:'5',reserved:'0',available:'5',shoppingNeeded:'0',outstandingPurchase:'0',
    replenishment:{sourceId:'minimum',minimum:'0',target:'0',revision:'0',needed:'0'}}]}))};
  const f=fixture(catalog);f.server.access.mockReturnValue(read({householdId:'home',memberId:'member-1',canCreate:true,canReviewSchedule:true,canLinkMaterials:true}));
  await f.controller.refresh();await f.controller.materialPlan('load');await f.controller.materialPlan('add','soap-reference');
  await f.controller.materialPlan('edit','soap-reference','1,25');
  const fail=()=>({result:Promise.reject(new EntryReadError('unavailable')),cancel:vi.fn()});
  if(failed==='list')f.server.list.mockImplementationOnce(fail);else f.server.detail.mockImplementationOnce(fail);
  await f.controller.create('Committed material task','','normal');
  expect(f.controller.view.notice).toBe('unavailable');expect(f.controller.view.outcome).toEqual(saved);
  expect(f.controller.view.records?.[0].stage).toBe('committed');expect(f.controller.view.materialPlan?.rows).toEqual([]);
  await f.controller.create('Unrelated title-only task','','normal');
  expect(f.server.send).toHaveBeenCalledTimes(2);
  expect(f.server.send.mock.calls[0][0].command).toMatchObject({payload:{materials:[{reference_id:'soap-reference',planned_quantity:'1.25'}]}});
  expect(f.server.send.mock.calls[1][0].command).toMatchObject({action:'task.create',payload:{title:'Unrelated title-only task'}});
  expect(f.server.send.mock.calls[1][0].command.payload).not.toHaveProperty('materials');
});

test.each(['list','detail'] as const)('original recovery retires the committed material plan before a failed %s refresh', async failed => {
  const catalog:Pick<InventoryServer,'read'>={read:vi.fn<InventoryServer['read']>(()=>read({mayManage:true,mayShop:true,mayRequest:true,cursor:null,locations:[],products:[{
    id:'soap',referenceId:'soap-reference',name:'Soap',unit:'millilitre',recorded:'5',reserved:'0',available:'5',shoppingNeeded:'0',outstandingPurchase:'0',
    replenishment:{sourceId:'minimum',minimum:'0',target:'0',revision:'0',needed:'0'}}]}))};
  const f=fixture(catalog);f.server.access.mockReturnValue(read({householdId:'home',memberId:'member-1',canCreate:true,canReviewSchedule:true,canLinkMaterials:true}));
  await f.controller.refresh();await f.controller.materialPlan('load');await f.controller.materialPlan('add','soap-reference');
  f.server.send.mockResolvedValueOnce({kind:'uncertain'});await f.controller.create('Lost creation reply','','normal');
  const request=f.server.send.mock.calls[0][0];
  const fail=()=>({result:Promise.reject(new EntryReadError('unavailable')),cancel:vi.fn()});
  if(failed==='list')f.server.list.mockImplementationOnce(fail);else f.server.detail.mockImplementationOnce(fail);
  await f.controller.recover(request.key);
  expect(f.controller.view.notice).toBe('unavailable');expect(f.controller.view.records?.[0].stage).toBe('committed');
  expect(f.controller.view.materialPlan?.rows).toEqual([]);expect(f.server.send).toHaveBeenCalledOnce();
  await f.controller.create('Next title-only task','','normal');
  expect(f.server.send).toHaveBeenCalledTimes(2);expect(f.server.send.mock.calls[1][0].command.payload).not.toHaveProperty('materials');
});

test('checking an already committed creation preserves a new material draft', async () => {
  const catalog:Pick<InventoryServer,'read'>={read:vi.fn<InventoryServer['read']>(()=>read({mayManage:true,mayShop:true,mayRequest:true,cursor:null,locations:[],products:[{
    id:'soap',referenceId:'soap-reference',name:'Soap',unit:'millilitre',recorded:'5',reserved:'0',available:'5',shoppingNeeded:'0',outstandingPurchase:'0',
    replenishment:{sourceId:'minimum',minimum:'0',target:'0',revision:'0',needed:'0'}}]}))};
  const f=fixture(catalog);f.server.access.mockReturnValue(read({householdId:'home',memberId:'member-1',canCreate:true,canReviewSchedule:true,canLinkMaterials:true}));
  await f.controller.refresh();await f.controller.create('First recorded task','','normal');
  const request=f.server.send.mock.calls[0][0];
  await f.controller.materialPlan('load');await f.controller.materialPlan('add','soap-reference');
  await f.controller.materialPlan('edit','soap-reference','2,75');
  const draft=f.controller.view.materialPlan?.rows;
  await f.controller.recover(request.key);
  expect(f.controller.view.records?.[0].stage).toBe('committed');expect(f.controller.view.materialPlan?.rows).toEqual(draft);
  expect(f.server.send).toHaveBeenCalledOnce();
  await f.controller.create('A new task with its own plan','','normal');
  expect(f.server.send).toHaveBeenCalledTimes(2);
  expect(f.server.send.mock.calls[1][0].command).toMatchObject({payload:{materials:[{reference_id:'soap-reference',planned_quantity:'2.75'}]}});
});

function historicalMaterial() {
  const current = pendingMaterialWork();
  return {cycle:current.cycle!,closedAt:'200',materialOutcomes:current.materialOutcomes!,allowedActions:['materials.settle']};
}
test.each((['detail','material'] as const).flatMap(operation =>
  (['unavailable','invalid_response','forbidden','authentication_required'] as const).map(reason=>({operation,reason}))))(
  'a historical settlement $operation preflight $reason retains recoverable history and retires denied private facts',async ({operation,reason})=>{
    const f=fixture(),old=historicalMaterial(),current={...pendingMaterialWork(),state:'available' as const,
      currentCycleId:null,cycle:null,materialOutcomes:[],allowedActions:['complete']};
    f.server.list.mockReturnValue(read({items:[current],nextCursor:null}));f.server.detail.mockReturnValue(read(current));
    await f.controller.refresh();await f.controller.select('work-1');
    f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'next-closed-cycle'}));
    await f.controller.materialHistory();const prior=f.controller.view;
    const failed=()=>({result:Promise.reject(new EntryReadError(reason)),cancel:vi.fn()});
    if(operation==='detail')f.server.detail.mockImplementationOnce(failed);else f.server.materialCycle.mockImplementationOnce(failed);
    await f.controller.settleMaterial('work-1','intent-1','cycle-1',revisionValue('7'));
    const denied=reason==='forbidden'||reason==='authentication_required';
    expect(f.controller.view.notice).toBe(reason);
    expect(f.controller.view.materialHistory).toEqual(denied?null:prior.materialHistory);
    expect(f.controller.view.detail).toEqual(denied?null:current);
    expect(f.controller.view.page).toEqual(denied?null:prior.page);
    expect(f.controller.view.records).toEqual(denied?null:prior.records);
    if(operation==='detail')expect(f.server.materialCycle).not.toHaveBeenCalled();
    expect(f.server.send).not.toHaveBeenCalled();expect(f.entropy.requestKey).not.toHaveBeenCalled();
    if(!denied){
      f.server.materialHistory.mockReturnValueOnce(read({items:[],nextCursor:null}));await f.controller.materialHistory(true);
      expect(f.server.materialHistory).toHaveBeenLastCalledWith(current,'home','next-closed-cycle',context);
    }
  });
test.each(['another_occurrence','no_selection','changed_identity'] as const)(
  'settlement preflight does not restore unrelated private facts for %s',async boundary=>{
    const f=fixture(),old=historicalMaterial(),current={...pendingMaterialWork(),state:'available' as const,
      currentCycleId:null,cycle:null,materialOutcomes:[],allowedActions:['complete']};
    f.server.detail.mockReturnValue(read(current));await f.controller.refresh();
    if(boundary!=='no_selection'){
      await f.controller.select('work-1');f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'private-next'}));
      await f.controller.materialHistory();
    }
    f.server.detail.mockClear();f.server.detail.mockImplementationOnce(()=>({result:Promise.reject(new EntryReadError('unavailable')),cancel:vi.fn()}));
    if(boundary==='changed_identity')f.session.context={...context,subject:'b'.repeat(32)};
    await f.controller.settleMaterial(boundary==='another_occurrence'?'work-2':'work-1','intent-1','cycle-1',revisionValue('7'));
    expect(f.controller.view.notice).toBe(boundary==='changed_identity'?'context_changed':'unavailable');
    expect(f.controller.view.detail).toBeNull();expect(f.controller.view.materialHistory).toBeNull();
    if(boundary==='changed_identity')expect(f.server.detail).not.toHaveBeenCalled();
    else expect(f.server.detail).toHaveBeenCalledOnce();
    expect(f.server.materialCycle).not.toHaveBeenCalled();expect(f.server.send).not.toHaveBeenCalled();
    expect(f.entropy.requestKey).not.toHaveBeenCalled();
  });
test('a pending same-work settlement detail read retains selection and closing retires it before a late reply',async()=>{
  const f=fixture(),old=historicalMaterial(),current={...pendingMaterialWork(),state:'available' as const,
    currentCycleId:null,cycle:null,materialOutcomes:[],allowedActions:['complete']};
  f.server.detail.mockReturnValue(read(current));await f.controller.refresh();await f.controller.select('work-1');
  f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'private-next'}));await f.controller.materialHistory();
  const prior=f.controller.view;let finish!:(value:TaskDetail)=>void;
  const pending={result:new Promise<TaskDetail>(resolve=>{finish=resolve;}),cancel:vi.fn()};
  f.server.detail.mockClear();f.server.detail.mockReturnValueOnce(pending);
  const loading=f.controller.settleMaterial('work-1','intent-1','cycle-1',revisionValue('7'));
  await vi.waitFor(()=>expect(f.server.detail).toHaveBeenCalledOnce());
  try{
    expect(f.controller.view.detail).toEqual(current);expect(f.controller.view.materialHistory).toEqual(prior.materialHistory);
    expect(f.controller.view.page).toEqual(prior.page);expect(f.controller.view.busy).toBe(true);
    expect(f.server.send).not.toHaveBeenCalled();expect(f.entropy.requestKey).not.toHaveBeenCalled();
  }finally{f.controller.close();finish(current);await loading;}
  expect(pending.cancel).toHaveBeenCalledOnce();expect(f.controller.view.phase).toBe('closed');
  expect(f.controller.view.detail).toBeNull();expect(f.controller.view.materialHistory).toBeNull();
  expect(f.server.send).not.toHaveBeenCalled();expect(f.entropy.requestKey).not.toHaveBeenCalled();
});
test.each(['committed','recovered'] as const)(
  '%s historical settlement retains history when reading the saved line is temporarily unavailable',async path=>{
    const f=fixture(),old=historicalMaterial(),current={...pendingMaterialWork(),state:'available' as const,
      currentCycleId:null,cycle:null,materialOutcomes:[],allowedActions:['complete']};
    f.server.list.mockReturnValue(read({items:[current],nextCursor:null}));f.server.detail.mockReturnValue(read(current));
    await f.controller.refresh();await f.controller.select('work-1');
    f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'next-closed-cycle'}));
    await f.controller.materialHistory();const prior=f.controller.view.materialHistory;
    f.server.materialCycle.mockReturnValue(read(old));
    const failed=()=>({result:Promise.reject(new EntryReadError('unavailable')),cancel:vi.fn()});
    if(path==='committed')f.server.materialCycle.mockReturnValueOnce(read(old)).mockReturnValueOnce(failed());
    f.server.send.mockResolvedValueOnce(path==='recovered'?{kind:'uncertain'}:materialReceipt(pendingMaterialWork()));
    await f.controller.settleMaterial('work-1','intent-1','cycle-1',revisionValue('7'));
    const request=f.server.send.mock.calls[0][0];
    if(path==='recovered'){
      f.server.materialCycle.mockReturnValueOnce(failed());
      f.server.original.mockReturnValueOnce(read(materialReceipt(pendingMaterialWork())));await f.controller.recover(request.key);
    }
    expect(f.controller.view.notice).toBe('unavailable');expect(f.controller.view.materialHistory).toEqual(prior);
    expect(f.controller.view.detail).toEqual(current);expect(f.controller.view.records?.[0].stage).toBe('committed');
    expect(f.server.send).toHaveBeenCalledOnce();
  });
test.each(['detail','reload','more'] as const)('failed material-history %s retains the selected facts and original continuation', async operation => {
  const f=fixture(),old=historicalMaterial(),current={...pendingMaterialWork(),state:'available' as const,currentCycleId:null,cycle:null,materialOutcomes:[],allowedActions:['complete']};
  f.server.detail.mockReturnValue(read(current));await f.controller.refresh();await f.controller.select('work-1');
  f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'next-closed-cycle'}));await f.controller.materialHistory();
  const prior=f.controller.view;
  const failure={result:Promise.reject(new EntryReadError('unavailable')),cancel:vi.fn()};
  if(operation==='detail')f.server.detail.mockReturnValueOnce(failure);else f.server.materialHistory.mockReturnValueOnce(failure);
  await f.controller.materialHistory(operation==='more');
  expect(f.controller.view.notice).toBe('unavailable');expect(f.controller.view.detail).toEqual(current);
  expect(f.controller.view.page).toEqual(prior.page);expect(f.controller.view.materialHistory).toEqual(prior.materialHistory);
  expect(f.controller.view.materialHistory?.nextCursor).toBe('next-closed-cycle');
  f.server.materialHistory.mockReturnValueOnce(read({items:[],nextCursor:null}));await f.controller.materialHistory(true);
  expect(f.server.materialHistory).toHaveBeenLastCalledWith(current,'home','next-closed-cycle',context);
  expect(f.controller.view.materialHistory).toEqual({items:[],nextCursor:null});expect(f.server.send).not.toHaveBeenCalled();
});
test.each(['detail','history'] as const)('a current material-history %s denial retires the prior private facts', async operation => {
  const f=fixture(),old=historicalMaterial();
  f.server.detail.mockReturnValue(read(pendingMaterialWork()));await f.controller.refresh();await f.controller.select('work-1');
  f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'next-closed-cycle'}));await f.controller.materialHistory();
  const failure={result:Promise.reject(new EntryReadError('forbidden')),cancel:vi.fn()};
  if(operation==='detail')f.server.detail.mockReturnValueOnce(failure);else f.server.materialHistory.mockReturnValueOnce(failure);
  await f.controller.materialHistory(true);
  expect(f.controller.view.notice).toBe('forbidden');expect(f.controller.view.detail).toBeNull();
  expect(f.controller.view.materialHistory).toBeNull();expect(f.controller.view.page).toBeNull();expect(f.server.send).not.toHaveBeenCalled();
});
test.each(['load','more','failure'] as const)('catalog reads retain the displayed material history and cursor: %s', async operation => {
  const catalog:Pick<InventoryServer,'read'>={read:vi.fn<InventoryServer['read']>(()=>read({
    mayManage:true,mayShop:true,mayRequest:true,cursor:'next-products',locations:[],products:[]}))};
  const f=fixture(catalog), old=historicalMaterial(), current={...pendingMaterialWork(),state:'available' as const,
    currentCycleId:null,cycle:null,materialOutcomes:[],allowedActions:['complete']};
  f.server.access.mockReturnValue(read({householdId:'home',memberId:'member-1',canCreate:true,canReviewSchedule:true,canLinkMaterials:true}));
  f.server.detail.mockReturnValue(read(current));await f.controller.refresh();await f.controller.select('work-1');
  await f.controller.materialPlan('load');
  f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'next-closed-cycle'}));
  await f.controller.materialHistory();const prior=f.controller.view.materialHistory;
  if(operation==='failure')vi.mocked(catalog.read).mockReturnValueOnce({result:Promise.reject(new EntryReadError('unavailable')),cancel:vi.fn()});
  await f.controller.materialPlan(operation==='more'?'more':'load');
  expect(f.controller.view.detail).toEqual(current);
  expect(f.controller.view.materialHistory).toEqual(prior);
  expect(f.controller.view.materialHistory?.nextCursor).toBe('next-closed-cycle');
  expect(f.server.send).not.toHaveBeenCalled();
});
test('closed-cycle usage is paged explicitly and settles against a fresh intent without changing current work', async () => {
  const f=fixture(), old=historicalMaterial(), current={...pendingMaterialWork(),state:'available' as const,currentCycleId:null,cycle:null,materialOutcomes:[],allowedActions:['complete']};
  await f.controller.materialHistory(); await f.controller.materialHistory(true); expect(f.server.materialHistory).not.toHaveBeenCalled();
  f.server.detail.mockReturnValue(read(current)); await f.controller.refresh(); await f.controller.select('work-1');
  await f.controller.materialHistory(true); expect(f.server.materialHistory).not.toHaveBeenCalled();
  f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'next-page'}));
  await f.controller.materialHistory();
  expect(f.server.materialHistory).toHaveBeenLastCalledWith(current,'home',null,context);
  expect(f.controller.view.materialHistory?.items[0]).toEqual(old);
  f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'later-page'}));
  await f.controller.materialHistory(true); expect(f.server.materialHistory).toHaveBeenLastCalledWith(current,'home','next-page',context);
  f.server.materialCycle.mockReturnValue(read(old));
  f.server.send.mockResolvedValueOnce({kind:'uncertain'});
  await f.controller.settleMaterial('work-1','intent-1','cycle-1',revisionValue('7'));
  const request=f.server.send.mock.calls[0][0];
  expect(request.command).toMatchObject({payload:{cycle_id:'cycle-1',expected_revision:'7'}});
  expect(f.server.materialCycle).toHaveBeenCalledWith(current,'home','cycle-1',context);
  f.server.original.mockReturnValueOnce(read(materialReceipt(pendingMaterialWork())));
  await f.controller.recover(request.key);
  expect(f.server.send).toHaveBeenCalledOnce(); expect(f.controller.view.detail).toEqual(current);
  expect(f.controller.view.materialHistory?.items[0]).toEqual(old);
  expect(f.controller.view.materialHistory?.nextCursor).toBe('later-page');
  const later={...old,cycle:{...old.cycle,cycleId:'later-cycle'},
    materialOutcomes:old.materialOutcomes.map(value=>({...value,cycleId:'later-cycle',intentId:'later-intent'}))};
  f.server.materialHistory.mockReturnValueOnce(read({items:[later],nextCursor:null}));
  await f.controller.materialHistory(true);
  expect(f.server.materialHistory).toHaveBeenLastCalledWith(current,'home','later-page',context);
  expect(f.controller.view.materialHistory?.items[0].cycle.cycleId).toBe('later-cycle');
});
test.each(['denied','stale','open','unavailable'] as const)('historical usage %s is checked before preparing a command', async kind => {
  const f=fixture(), old=historicalMaterial();
  const current={...pendingMaterialWork(),state:'available' as const,currentCycleId:null,cycle:null,materialOutcomes:[],allowedActions:[]};
  f.server.detail.mockReturnValue(read(current)); await f.controller.refresh(); await f.controller.select('work-1');
  const value={...old,...kind==='denied'?{allowedActions:[]}:kind==='open'?{closedAt:null}:{}};
  f.server.materialCycle.mockImplementation(()=>kind==='unavailable'
    ?{result:Promise.reject(new EntryReadError('unavailable')),cancel:vi.fn()}:read(value));
  await f.controller.settleMaterial('work-1','intent-1','cycle-1',revisionValue(kind==='stale'?'6':'7'));
  expect(f.server.send).not.toHaveBeenCalled(); expect(f.entropy.requestKey).not.toHaveBeenCalled();
  expect(f.controller.view.notice).toBe(kind==='denied'?'action_not_allowed':kind==='stale'?'conflict':kind==='open'?'invalid_response':'unavailable');
});
test('historical material reads retire on an owner change and late completion cannot restore private facts', async () => {
  const f=fixture(), old=historicalMaterial();
  f.server.detail.mockReturnValue(read(pendingMaterialWork())); await f.controller.refresh(); await f.controller.select('work-1');
  f.server.access.mockReturnValueOnce(read({householdId:'different',memberId:'other',canCreate:true,canReviewSchedule:false}));
  await f.controller.materialHistory(); expect(f.controller.view.notice).toBe('context_changed'); expect(f.server.materialHistory).not.toHaveBeenCalled();
  await f.controller.refresh(); await f.controller.select('work-1');
  let resolve!:(value:{items:typeof old[];nextCursor:null})=>void;
  const pending={result:new Promise<{items:typeof old[];nextCursor:null}>(accept=>{resolve=accept;}),cancel:vi.fn()};
  f.server.materialHistory.mockReturnValueOnce(pending);
  const loading=f.controller.materialHistory(); while(!f.server.materialHistory.mock.calls.length) await Promise.resolve();
  f.controller.close(); resolve({items:[old],nextCursor:null}); await loading;
  expect(pending.cancel).toHaveBeenCalledOnce(); expect(f.controller.view.materialHistory).toBeNull(); expect(f.controller.view.phase).toBe('closed');
});
test('a failed historical read retains current task facts and a retry explicitly reloads the first page', async () => {
  const f=fixture(), current=pendingMaterialWork();
  f.server.detail.mockReturnValue(read(current)); await f.controller.refresh(); await f.controller.select('work-1');
  f.server.materialHistory.mockReturnValueOnce({result:Promise.reject(new EntryReadError('unavailable')),cancel:vi.fn()});
  await f.controller.materialHistory(); expect(f.controller.view.detail).toEqual(current); expect(f.controller.view.notice).toBe('unavailable');
  f.server.materialHistory.mockReturnValueOnce(read({items:[],nextCursor:null})); await f.controller.materialHistory(false);
  expect(f.controller.view.materialHistory?.items).toEqual([]); expect(f.server.send).not.toHaveBeenCalled();
});

test('a committed historical settlement retains the next closed-cycle page', async () => {
  const f=fixture(), old=historicalMaterial();
  const current={...pendingMaterialWork(),state:'available' as const,currentCycleId:null,cycle:null,materialOutcomes:[],allowedActions:['complete']};
  f.server.detail.mockReturnValue(read(current));await f.controller.refresh();await f.controller.select('work-1');
  f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'next-closed-cycle'}));await f.controller.materialHistory();
  f.server.materialCycle.mockReturnValue(read(old));f.server.send.mockResolvedValueOnce(materialReceipt(pendingMaterialWork()));
  await f.controller.settleMaterial('work-1','intent-1','cycle-1',revisionValue('7'));
  expect(f.controller.view.records?.[0].stage).toBe('committed');
  expect(f.controller.view.materialHistory?.nextCursor).toBe('next-closed-cycle');
  expect(f.controller.view.detail).toEqual(current);
});
test.each([false,true])('original recovery cannot attach an unrelated history continuation (different work: %s)', async differentWork => {
  const f=fixture(), old=historicalMaterial();
  const current={...pendingMaterialWork(),state:'available' as const,currentCycleId:null,cycle:null,materialOutcomes:[],allowedActions:['complete']};
  const other={...current,occurrenceId:'other-work'};
  f.server.detail.mockImplementation(id=>read(id==='work-1'?current:other));
  await f.controller.refresh();await f.controller.select('work-1');
  f.server.materialCycle.mockReturnValue(read(old));f.server.send.mockResolvedValueOnce({kind:'uncertain'});
  await f.controller.settleMaterial('work-1','intent-1','cycle-1',revisionValue('7'));
  const request=f.server.send.mock.calls[0][0];
  await f.controller.select(differentWork?'other-work':'work-1');
  f.server.materialHistory.mockReturnValueOnce(read({items:[{...old,cycle:{...old.cycle,cycleId:'other-cycle'},
    materialOutcomes:old.materialOutcomes.map(value=>({...value,cycleId:'other-cycle',intentId:'other-intent'}))}],nextCursor:'other-work-cursor'}));
  await f.controller.materialHistory();
  f.server.original.mockReturnValueOnce(read(materialReceipt(pendingMaterialWork())));await f.controller.recover(request.key);
  expect(f.controller.view.detail?.occurrenceId).toBe('work-1');
  expect(f.controller.view.materialHistory?.nextCursor).toBeNull();
  expect(f.controller.view.materialHistory?.items[0].cycle.cycleId).toBe('cycle-1');
  expect(f.server.send).toHaveBeenCalledOnce();
});

function currentMaterialAndHistory() {
  const base=pendingMaterialWork();
  const current:TaskDetail={...base,cycle:{...base.cycle!,performedAt:'300'}};
  const historical=historicalMaterial();
  const old={...historical,cycle:{...historical.cycle,cycleId:'closed-cycle'},
    materialOutcomes:historical.materialOutcomes.map(value=>({...value,cycleId:'closed-cycle',intentId:'closed-intent'}))};
  const posted:TaskDetail={...current,pendingMaterials:false,allowedActions:['reopen'],materialOutcomes:current.materialOutcomes!.map(value=>
    ({...value,revision:revisionValue('8'),state:'posted',pendingReason:null,confirmedQuantity:'2',confirmedEffectRevision:revisionValue('1'),
      movementId:'current-movement',postedAt:'400'}))};
  return {current,old,posted};
}
test.each(['committed','recovered'] as const)('current-cycle settlement %s retains the displayed closed page and continuation', async path=>{
  const f=fixture(),{current,old,posted}=currentMaterialAndHistory();
  f.server.list.mockReturnValue(read({items:[current],nextCursor:null}));f.server.detail.mockReturnValue(read(current));
  await f.controller.refresh();await f.controller.select('work-1');
  f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'next-closed-cycle'}));await f.controller.materialHistory();
  const prior=f.controller.view.materialHistory;
  f.server.send.mockImplementationOnce(async()=>{
    f.server.detail.mockReturnValue(read(posted));f.server.list.mockReturnValue(read({items:[posted],nextCursor:null}));
    return path==='recovered'?{kind:'uncertain'}:materialReceipt(posted);
  });
  await f.controller.settleMaterial('work-1','intent-1','cycle-1',revisionValue('7'));
  const afterSend=f.controller.view.materialHistory,request=f.server.send.mock.calls[0][0];
  if(path==='recovered'){
    f.server.original.mockReturnValueOnce(read(materialReceipt(posted)));await f.controller.recover(request.key);
    expect(f.server.original).toHaveBeenCalledWith({...request,operationId:null},context);
  }
  expect(afterSend).toEqual(prior);expect(f.controller.view.materialHistory).toEqual(prior);
  expect(f.controller.view.materialHistory?.nextCursor).toBe('next-closed-cycle');
  expect(f.controller.view.detail).toEqual(posted);expect(f.controller.view.records?.[0].stage).toBe('committed');
  expect(f.server.send).toHaveBeenCalledOnce();expect(f.server.materialCycle).not.toHaveBeenCalled();
  const later={...old,closedAt:'250',cycle:{...old.cycle,cycleId:'closed-second'},
    materialOutcomes:old.materialOutcomes.map(value=>({...value,cycleId:'closed-second',intentId:'closed-second-intent'}))};
  f.server.materialHistory.mockReturnValueOnce(read({items:[later],nextCursor:null}));await f.controller.materialHistory(true);
  expect(f.server.materialHistory).toHaveBeenLastCalledWith(posted,'home','next-closed-cycle',context);
  expect(f.controller.view.materialHistory?.items[0].cycle.cycleId).toBe('closed-second');
  expect(f.server.send).toHaveBeenCalledOnce();
});
test.each(['forbidden','authentication_required'] as const)('current-cycle settlement cannot restore history after %s',async reason=>{
  const f=fixture(),{current,old}=currentMaterialAndHistory();
  f.server.detail.mockReturnValue(read(current));await f.controller.refresh();await f.controller.select('work-1');
  f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'private-next'}));await f.controller.materialHistory();
  f.server.access.mockReturnValueOnce({result:Promise.reject(new EntryReadError(reason)),cancel:vi.fn()});
  await f.controller.settleMaterial('work-1','intent-1','cycle-1',revisionValue('7'));
  expect(f.controller.view.materialHistory).toBeNull();expect(f.controller.view.detail).toBeNull();
  expect(f.controller.view.notice).toBe(reason);expect(f.server.send).not.toHaveBeenCalled();
});
test.each(['different_work','no_selection'] as const)('current-cycle original recovery does not attach abandoned history: %s',async navigation=>{
  const f=fixture(),{current,old,posted}=currentMaterialAndHistory();
  f.server.list.mockReturnValue(read({items:[current],nextCursor:'next-tasks'}));f.server.detail.mockReturnValue(read(current));
  await f.controller.refresh();await f.controller.select('work-1');
  f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'original-history'}));await f.controller.materialHistory();
  f.server.send.mockResolvedValueOnce({kind:'uncertain'});await f.controller.settleMaterial('work-1','intent-1','cycle-1',revisionValue('7'));
  const request=f.server.send.mock.calls[0][0];
  if(navigation==='different_work'){
    const other:TaskDetail={...current,occurrenceId:'work-2'};
    f.server.detail.mockImplementation(id=>read(id==='work-2'?other:posted));await f.controller.select('work-2');
    f.server.materialHistory.mockReturnValueOnce(read({items:[old],nextCursor:'other-work-history'}));await f.controller.materialHistory();
  }else{
    await f.controller.more();expect(f.controller.view.detail).toBeNull();f.server.detail.mockReturnValue(read(posted));
  }
  f.server.original.mockReturnValueOnce(read(materialReceipt(posted)));await f.controller.recover(request.key);
  expect(f.controller.view.detail).toEqual(posted);expect(f.controller.view.materialHistory).toBeNull();
  expect(f.controller.view.records?.[0].stage).toBe('committed');expect(f.server.send).toHaveBeenCalledOnce();
});
