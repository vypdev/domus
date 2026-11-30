import {expect, test} from 'vitest';
import {TaskTemplateDrafts} from '../src/application/task-template-drafts';
import type {TaskView} from '../src/application/task-controller';
import {revisionValue} from '../src/domain/administration';
import {taskCommand} from '../src/domain/tasks';
import type {TaskTemplate} from '../src/domain/tasks';

const original: TaskTemplate = {definitionId: 'definition', householdId: 'home', revision: revisionValue('9007199254740993'),
  title: 'Original 🧹', description: 'Exact\r\n\t<script>inert</script>\u0085\u2028\u2029', priority: 'normal',
  tags: ['Kept', '🧹'], state: 'paused', recurring: true, canManage: true};
function view(current: TaskTemplate | null = original, patch: Partial<TaskView> = {}): TaskView {
  return {phase: 'ready', busy: false, session: null, access: {householdId: 'home', memberId: 'member', canCreate: false, canReviewSchedule: false},
    scopeKey: 'owned', readOnly: false, page: null, detail: null, materialHistory: null, template: current, templateUnavailable: false,
    records: [], outcome: null, notice: null, ...patch};
}
function fixture() {const model = new TaskTemplateDrafts(); model.bind(view()); model.open(); return model;}

test('C01/C03/C04 exact definition intent preserves hidden state, tags and untouched CRLF without a no-op', () => {
  const model = fixture(); expect(model.dirty).toBe(false); expect(model.prepare()).toBeNull();
  model.edit('description', original.description.replace(/\r\n/gu, '\n')); expect(model.dirty).toBe(false);
  model.edit('title', '  Later 🧹  '); const command = model.prepare();
  expect(command).toEqual({action: 'task.definition.update', definitionId: 'definition', payload: {
    expected_revision: original.revision, title: '  Later 🧹  ', description: original.description,
    priority: 'normal', tags: ['Kept', '🧹'], state: 'paused'}});
  expect(Object.isFrozen(command!.payload.tags)).toBe(true);
  expect(command!.payload).not.toHaveProperty('category_id'); expect(command!.payload).not.toHaveProperty('overrides');
  expect(command!.payload).not.toHaveProperty('materials');
});
test('C02 maximum Unicode code points and deliberate multiline replacement remain exact', () => {
  const model = fixture(); model.edit('title', '🧹'.repeat(160)); model.edit('description', '🧹'.repeat(3997) + '\r\n\t');
  model.edit('priority', 'urgent'); const command = model.prepare();
  expect(command?.payload).toMatchObject({title: '🧹'.repeat(160), description: '🧹'.repeat(3997) + '\r\n\t', priority: 'urgent'});
});
test.each(['', '\u2003', '🧹'.repeat(161), 'bad\nline', '\ud800', '\u0000', '\u007f'])('C02 title rejection retains invalid input %j', input => {
  const model = fixture(); model.edit('title', input); expect(model.prepare()).toBeNull();
  expect(model.draft).toMatchObject({title: input, error: 'title'});
});
test.each(['🧹'.repeat(4001), '\udfff', '\u0000', '\u007f'])('C02 invalid description is retained %j', input => {
  const model = fixture(); model.edit('description', input); expect(model.prepare()).toBeNull();
  expect(model.draft).toMatchObject({description: input, error: 'description'});
});
test('C07 explicit fresh review adopts hidden current facts while retaining only deliberately edited exposed fields', () => {
  const model = fixture(); model.edit('title', 'My title');
  const changed = {...original, revision: revisionValue('9007199254740994'), description: 'Other instructions', priority: 'high' as const, tags: ['Changed'], state: 'active' as const};
  model.bind(view(changed)); expect(model.conflict).toBe(true); expect(model.prepare()).toBeNull();
  expect(model.requestReview()).toBe(true); model.bind(view(changed)); expect(model.conflict).toBe(true);
  model.bind(view({...changed})); expect(model.conflict).toBe(false);
  expect(model.prepare()?.payload).toEqual({expected_revision: changed.revision, title: 'My title', description: 'Other instructions', priority: 'high', tags: ['Changed'], state: 'active'});
});
test('C07 a description and priority edit survives review without replacing its intent', () => {
  const model = fixture(); model.edit('description', 'Mine'); model.edit('priority', 'low');
  const changed = {...original, title: 'Their title', revision: revisionValue('9007199254740994')};
  model.bind(view(changed)); model.requestReview(); model.bind(view({...changed}));
  expect(model.prepare()?.payload).toMatchObject({title: 'Their title', description: 'Mine', priority: 'low'});
});
test.each([{title: 'Restored title'}, {description: 'Restored instructions'}, {priority: 'high' as const},
  {tags: ['Restored']}, {state: 'active' as const}])('C09 same-revision restored values require deliberate review %j', patch => {
  const model = fixture(); model.edit('title', 'My retained title');
  const restored = {...original, ...patch}; model.bind(view(restored));
  expect(model.conflict).toBe(true); expect(model.prepare()).toBeNull();
  expect(model.draft?.title).toBe('My retained title');
  expect(model.requestReview()).toBe(true); model.bind(view({...restored}));
  expect(model.conflict).toBe(false);
  expect(model.prepare()?.payload).toMatchObject({expected_revision: restored.revision, title: 'My retained title',
    description: restored.description, priority: restored.priority, tags: restored.tags, state: restored.state});
});
test('C11/C12 late review cannot rebase newer typing, a different selection or an unavailable read', () => {
  const model = fixture(); model.edit('title', 'Mine'); model.requestReview(); model.edit('title', 'Newer');
  const changed = {...original, revision: revisionValue('9007199254740994')};
  model.bind(view(changed)); expect(model.conflict).toBe(true); expect(model.draft?.title).toBe('Newer');
  model.requestReview(); model.bind(view({...changed, definitionId: 'other'})); model.open(); model.edit('title', 'Independent');
  model.bind(view(changed)); expect(model.draft?.title).toBe('Newer'); expect(model.conflict).toBe(true);
  model.requestReview(); model.bind(view(null)); model.bind(view({...changed})); expect(model.conflict).toBe(true);
});
test('C06/C10 only an exact own committed result clears its unchanged submitted draft', () => {
  const model = fixture(); model.edit('title', 'Mine'); const command = model.prepare()!;
  const receipt = {kind: 'receipt' as const, action: 'task.definition.update' as const, stage: 'committed' as const, operationId: 'operation',
    definitionId: 'definition', revision: revisionValue('9007199254740994'), title: 'Mine', description: original.description,
    priority: original.priority, state: original.state, archivedBy: null};
  model.bind(view(original, {outcome: {...receipt, stage: 'historical', archivedBy: 'restore'}})); expect(model.draft).not.toBeNull();
  model.bind(view(original, {outcome: {...receipt, title: 'Different'}})); expect(model.draft).not.toBeNull();
  model.bind(view(original, {outcome: {...receipt, definitionId: 'other'}})); expect(model.draft).not.toBeNull();
  model.bind(view({...original, title: command.payload.title, revision: receipt.revision}, {outcome: receipt})); expect(model.draft).toBeNull();
  model.bind(view(original, {outcome: receipt})); expect(model.draft).toBeNull();
});
test('C12 newer typing survives an older successful response and requires explicit review', () => {
  const model = fixture(); model.edit('title', 'Sent'); model.prepare(); model.edit('title', 'Newer');
  const changed = {...original, title: 'Sent', revision: revisionValue('9007199254740994')};
  model.bind(view(changed, {outcome: {kind: 'receipt', action: 'task.definition.update', stage: 'committed', operationId: 'op',
    definitionId: 'definition', revision: changed.revision, title: 'Sent', description: original.description, priority: original.priority, state: original.state, archivedBy: null}}));
  expect(model.draft?.title).toBe('Newer'); expect(model.conflict).toBe(true);
});
test.each([{readOnly: true}, {busy: true}, {records: null}, {records: [{stage: 'uncertain', key: 'pending', operationId: null,
  createdAt: 1000, expiresAt: 3601000, command: {action: 'task.create', payload: {expected_revision: 0, title: 'Pending', description: '', priority: 'normal'}},
  scope: {householdId: 'home', memberId: 'member', context: {installationId: '01234567-89ab-cdef-0123-456789abcdef', channel: 'edge', subject: 'a'.repeat(32)}}}] as const}])('C08 unavailable write authority/storage preserves draft without preparing a new request %j', patch => {
  const model = fixture(); model.edit('title', 'Retained'); model.bind(view(original, patch));
  model.open(); model.edit('title', 'Forbidden replacement'); expect(model.prepare()).toBeNull();
  expect(model.draft?.title).toBe('Retained'); expect(model.requestReview()).toBe(false);
});
test.each([{notice: 'authentication_required' as const}, {notice: 'forbidden' as const}, {phase: 'closed' as const}, {scopeKey: 'other'}])('C30 ownership rejection retires all private drafts %j', patch => {
  const model = fixture(); model.edit('title', 'Private'); model.bind(view(null, patch)); model.bind(view());
  expect(model.draft).toBeNull();
});
test.each([{canManage: false}, {recurring: false}, {state: 'archived' as const}])('C29 current eligibility is independent of old snapshots %j', patch => {
  const model = fixture(); model.bind(view({...original, ...patch})); model.open(); expect(model.prepare()).toBeNull(); expect(model.editable).toBe(false);
});
test('C19 cancel changes no data and loading retains only same-scope intent', () => {
  const model = fixture(); model.edit('priority', 'not-valid'); expect(model.draft?.priority).toBe('normal');
  model.bind(view(null, {phase: 'loading', busy: true, scopeKey: null})); model.bind(view()); expect(model.draft?.title).toBe(original.title);
  model.open(); model.cancel(); expect(model.draft).toBeNull(); model.cancel(); expect(model.requestReview()).toBe(false); expect(model.prepare()).toBeNull();
  model.edit('title', 'No draft'); model.bind(null); model.cancel(); expect(model.current).toBeNull(); expect(model.draft).toBeNull(); expect(model.blocked).toBe(true);
});
test('C09 an outstanding review cannot adopt new authority after a read-only transition', () => {
  const model = fixture(); model.edit('title', 'Retained'); model.requestReview();
  model.bind(view({...original, revision: revisionValue('9007199254740994')}, {readOnly: true}));
  expect(model.conflict).toBe(true); expect(model.draft?.title).toBe('Retained');
  model.bind(view(original, {busy: true})); model.cancel(); model.bind(view()); expect(model.draft).not.toBeNull();
});
test('C04 a known exhausted revision never prepares another write and preserves the draft', () => {
  const model = fixture(); model.edit('title', 'Retained');
  model.bind(view({...original, revision: revisionValue('9223372036854775807')})); model.requestReview();
  model.bind(view({...original, revision: revisionValue('9223372036854775807')}));
  expect(model.exhausted).toBe(true); expect(model.prepare()).toBeNull(); expect(model.draft?.title).toBe('Retained');
  model.bind(null); expect(model.exhausted).toBe(false);
});
test.each([null, {}, {action: 'task.definition.update', occurrenceId: 'wrong', payload: {}},
  {action: 'task.definition.update', definitionId: 'def', payload: {expected_revision: '1', title: 'x', description: '', priority: 'normal', state: 'active', tags: ['x', 'x']}},
  {action: 'task.definition.update', definitionId: 'def', payload: {expected_revision: '1', title: 'x', description: '', priority: 'normal', state: 'active', tags: Array(17).fill('x')}}])('C01 typed definition intent rejects malformed or occurrence-shaped data %j', raw => {
  expect(taskCommand(raw)).toBeUndefined();
});
