import {afterEach, expect, test} from 'vitest';
import type {HaButton} from '@vypdev/ha-ui/button';
import type {HaTextField} from '@vypdev/ha-ui/field';
import type {HaTextArea} from '@vypdev/ha-ui/textarea';
import {revisionValue} from '../src/domain/administration';
import type {TaskDetail, TaskTemplate} from '../src/domain/tasks';
import type {TaskView} from '../src/application/task-controller';
import {TaskTemplateDrafts} from '../src/application/task-template-drafts';
import {taskMessage} from '../src/presentation/task-messages';
import type {TaskMessageKey} from '../src/presentation/task-messages';
import '../src/presentation/domus-task-template';
import '../src/presentation/domus-tasks';

const current: TaskTemplate = {definitionId: 'def', householdId: 'home', revision: revisionValue('5'), title: '<b>Current 🧹</b>',
  description: 'Exact\r\n\tinstructions', priority: 'high', tags: ['Kept'], state: 'active', recurring: true, canManage: true};
const detail: TaskDetail = {definitionId: 'def', occurrenceId: 'work', definitionRevision: revisionValue('1'), title: 'Old work snapshot',
  revision: revisionValue('1'), state: 'available', description: 'Old instructions', priority: 'normal', assigneeIds: [], dueAt: null,
  currentCycleId: null, cycle: null, materials: [], materialRecording: 'review_on_completion', dependencyReviewRequired: false,
  pendingMaterials: false, allowedActions: []};
function view(patch: Partial<TaskView> = {}): TaskView {
  return {phase: 'ready', busy: false, session: null, access: {householdId: 'home', memberId: 'member', canCreate: true, canReviewSchedule: true},
    scopeKey: 'scope', readOnly: false, page: {items: [detail], nextCursor: null}, detail, materialHistory: null, template: current,
    templateUnavailable: false, records: [], outcome: null, notice: null, ...patch};
}
const mounted: HTMLElement[] = [];
afterEach(() => {mounted.splice(0).forEach(element => element.remove());});
async function mount(language: 'en' | 'es' = 'en', initial = view()) {
  const element = document.createElement('domus-task-template'); element.view = initial; element.language = language;
  const intents: unknown[] = []; element.addEventListener('domus-template-intent', event => intents.push((event as CustomEvent).detail));
  document.body.append(element); mounted.push(element); await element.updateComplete;
  const root = element.shadowRoot!, text = (key: TaskMessageKey) => taskMessage(key, language);
  const press = async (key: TaskMessageKey) => {
    const button = [...root.querySelectorAll<HaButton>('vyp-ha-button')].find(value => value.state.label === text(key))!;
    await button.updateComplete; button.click(); await element.updateComplete; return button;
  };
  const change = async (id: string, value: unknown, event = 'ha-value-request') => {
    const control = root.querySelector<HaTextField>(id)!; await control.updateComplete; control.focus();
    control.dispatchEvent(new CustomEvent(event, {detail: {value, reason: event === 'ha-select-request' ? 'change' : 'input'}})); await element.updateComplete;
  };
  const submit = async () => {
    root.querySelector<HaButton>('#template-save')!.focus();
    root.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true})); await element.updateComplete;
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  };
  return {element, root, intents, press, change, submit, text};
}
test.each(['en', 'es'] as const)('C18/C19 %s published controls open current content, render it inertly, retain exact originals and cancel without mutation', async language => {
  const f = await mount(language);
  expect(f.root.querySelector('b')).toBeNull(); expect(f.root.textContent).toContain(current.title);
  expect(f.root.textContent).toContain(f.text('templateHelp'));
  await f.press('templateEdit');
  const title = f.root.querySelector<HaTextField>('#template-title')!, description = f.root.querySelector<HaTextArea>('#template-description')!;
  await title.updateComplete; await description.updateComplete;
  expect(title.value).toBe(current.title); expect(description.value).toBe(current.description);
  expect(f.root.querySelector<HaButton>('#template-save')!.disabled).toBe(true);
  await f.change('#template-title', 'New title'); await f.change('#template-description', 'New\ntext');
  await f.change('#template-priority', 'urgent', 'ha-select-request'); await f.submit();
  expect(f.intents).toEqual([{type: 'updateTemplate', command: {action: 'task.definition.update', definitionId: 'def', payload: {
    expected_revision: '5', title: 'New title', description: 'New\ntext', priority: 'urgent', tags: ['Kept'], state: 'active'}}}]);
  await f.press('templateCancel'); expect(f.root.querySelector('form')).toBeNull(); expect(f.intents).toHaveLength(1);
});
test('a task-list refresh leaves the open template priority picker available', async () => {
  const f = await mount('es');
  await f.press('templateEdit');
  const select = f.root.querySelector<HTMLElementTagNameMap['vyp-ha-select']>('#template-priority')!;
  await select.updateComplete;
  const trigger = select.shadowRoot!.querySelector<HTMLButtonElement>('[role="combobox"]')!;
  trigger.click();
  await select.updateComplete;
  expect(trigger.getAttribute('aria-expanded')).toBe('true');

  f.element.view = view({page: {items: [detail], nextCursor: 'next-page'}});
  await f.element.updateComplete;
  await select.updateComplete;

  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  const urgent = [...select.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')]
    .find(option => option.textContent === f.text('priority_urgent'))!;
  urgent.click();
  await f.element.updateComplete;
  await f.submit();
  expect(f.intents).toMatchObject([{type: 'updateTemplate', command: {payload: {priority: 'urgent'}}}]);
});

test.each(['title', 'description'] as const)('C20 invalid %s remains visible, has an accessible error and focuses that field', async field => {
  const f = await mount(); await f.press('templateEdit'); await f.change('#template-' + field, field === 'title' ? '' : '🧹'.repeat(4001));
  await f.submit(); const control = f.root.querySelector<HaTextField | HaTextArea>('#template-' + field)!;
  await control.updateComplete; expect(control.state.error).not.toBe(''); expect(f.root.activeElement).toBe(control); expect(f.intents).toEqual([]);
});
test.each(['en', 'es'] as const)('C20 %s native submit uses the localized empty-title error and retains other fields', async language => {
  const f = await mount(language); await f.press('templateEdit');
  await f.change('#template-description', 'Retained instructions'); await f.change('#template-title', '');
  await f.press('templateSave'); await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  const title = f.root.querySelector<HaTextField>('#template-title')!; await title.updateComplete;
  expect(title.state.error).toBe(f.text('templateInvalidTitle')); expect(f.root.activeElement).toBe(title);
  expect(f.root.querySelector<HaTextArea>('#template-description')!.value).toBe('Retained instructions'); expect(f.intents).toEqual([]);
});
test('C21 fresh conflict review retains the draft and displays current content before another save', async () => {
  const f = await mount(); await f.press('templateEdit'); await f.change('#template-title', 'My draft');
  f.element.view = view({template: {...current, revision: revisionValue('6'), title: 'Competing'}}); await f.element.updateComplete;
  expect(f.root.querySelector('[role=alert]')?.textContent).toContain('Competing'); expect(f.root.querySelector<HaButton>('#template-save')!.disabled).toBe(true);
  await f.press('templateReview'); expect(f.intents).toEqual([{type: 'refreshTemplate'}]);
  f.element.view = view({template: {...current, revision: revisionValue('6'), title: 'Competing'}}); await f.element.updateComplete;
  expect(f.root.querySelector<HaTextField>('#template-title')!.value).toBe('My draft');
  await f.submit(); expect(f.intents[1]).toMatchObject({type: 'updateTemplate', command: {payload: {expected_revision: '6', title: 'My draft'}}});
});
test('C23 failed current read presents a genuine read recovery action without a stale edit form', async () => {
  const f = await mount('es', view({template: null, templateUnavailable: true}));
  expect(f.root.textContent).toContain(f.text('templateUnavailable')); expect(f.root.querySelector('form')).toBeNull();
  await f.press('templateRefresh'); expect(f.intents).toEqual([{type: 'refreshTemplate'}]);
});
test('C18/C21 an empty current description is explicit both before editing and during a conflict', async () => {
  const f = await mount('en', view({template: {...current, description: ''}}));
  expect(f.root.textContent).toContain('No description'); await f.press('templateEdit'); await f.change('#template-title', 'Draft');
  f.element.view = view({readOnly: true, template: {...current, description: '', revision: revisionValue('6')}}); await f.element.updateComplete;
  expect(f.root.querySelector('[role=alert]')?.textContent).toContain('No description');
  f.root.querySelector('#template-review')!.dispatchEvent(new CustomEvent('ha-press-request'));
  expect(f.intents).toEqual([]);
});
test.each(['en', 'es'] as const)('C04 %s exhausted revision explains operator recovery while keeping cancellation available', async language => {
  const f = await mount(language, view({template: {...current, revision: revisionValue('9223372036854775807')}}));
  expect(f.root.textContent).toContain(f.text('templateRevisionExhausted')); await f.press('templateEdit');
  await f.change('#template-title', 'Retained for the operator'); await f.submit();
  expect(f.root.querySelector<HaButton>('#template-save')!.disabled).toBe(true); expect(f.intents).toEqual([]);
  await f.press('templateCancel'); expect(f.root.querySelector('form')).toBeNull();
});
test.each([{recurring: false}, {state: 'archived' as const}])('C29 an unrelated/retired template has no recurring editor %j', async patch => {
  const f = await mount('en', view({template: {...current, ...patch}})); expect(f.root.querySelector('section')).toBeNull();
});
test('C30 read-only authority has no mutation affordance and revoked manage permission retires a private draft', async () => {
  const f = await mount(); await f.press('templateEdit'); await f.change('#template-title', 'Private draft');
  f.element.view = view({readOnly: true}); await f.element.updateComplete;
  expect(f.root.textContent).toContain(f.text('templateReadOnly')); expect(f.root.querySelector<HaTextField>('#template-title')!.state.readOnly).toBe(true);
  f.element.view = view({template: {...current, canManage: false}}); await f.element.updateComplete;
  expect(f.root.querySelector('form')).toBeNull(); expect(f.root.textContent).not.toContain('Private draft');
});
test('C11 stale control callbacks cannot edit or submit after the selected owner changes', async () => {
  const f = await mount(); await f.press('templateEdit');
  const title = f.root.querySelector<HaTextField>('#template-title')!, form = f.root.querySelector('form')!;
  f.element.view = view({scopeKey: 'other', detail: {...detail, definitionId: 'other'}, template: {...current, definitionId: 'other'}});
  title.dispatchEvent(new CustomEvent('ha-value-request', {detail: {value: 'Stale', reason: 'input'}}));
  form.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true})); await f.element.updateComplete;
  expect(f.intents).toEqual([]); expect(f.root.querySelector('form')).toBeNull();
});
test('C12 detached open and cancel controls cannot change a newer owner’s draft', async () => {
  const f = await mount(), oldOpen = f.root.querySelector('#template-edit')!;
  f.element.view = view({scopeKey: 'other', detail: {...detail, definitionId: 'other'}, template: {...current, definitionId: 'other'}});
  oldOpen.dispatchEvent(new CustomEvent('ha-press-request')); await f.element.updateComplete;
  expect(f.root.querySelector('form')).toBeNull(); await f.press('templateEdit');
  const oldCancel = [...f.root.querySelectorAll<HaButton>('vyp-ha-button')].find(button => button.state.label === 'Cancel')!;
  f.element.view = view({scopeKey: 'third', detail: {...detail, definitionId: 'third'}, template: {...current, definitionId: 'third'}}); await f.element.updateComplete;
  await f.press('templateEdit'); await f.change('#template-title', 'New owner draft');
  oldCancel.dispatchEvent(new CustomEvent('ha-press-request')); await f.element.updateComplete;
  expect(f.root.querySelector<HaTextField>('#template-title')!.value).toBe('New owner draft'); expect(f.intents).toEqual([]);
});
test('C20 malformed component details are ignored and later focus cannot be taken by a retired callback', async () => {
  const f = await mount(); await f.press('templateEdit');
  await f.change('#template-title', null); await f.change('#template-priority', null, 'ha-select-request');
  expect(f.root.querySelector<HaTextField>('#template-title')!.value).toBe(current.title);
  f.root.querySelector('form')!.dispatchEvent(new Event('submit', {cancelable: true}));
  document.dispatchEvent(new Event('keydown')); await f.element.updateComplete;
  expect(f.intents).toEqual([]);
});
test('C12 parent workspace retains independent creation/template drafts through loading and routes only typed template intents', async () => {
  const element = document.createElement('domus-tasks'); element.view = view(); document.body.append(element); mounted.push(element); await element.updateComplete;
  const root = element.shadowRoot!, intents: unknown[] = [];
  element.addEventListener('domus-task-intent', event => intents.push((event as CustomEvent).detail));
  const child = root.querySelector('domus-task-template')!; await child.updateComplete;
  const button = child.shadowRoot!.querySelector<HaButton>('#template-edit')!; await button.updateComplete; button.click(); await child.updateComplete;
  child.shadowRoot!.querySelector('#template-title')!.dispatchEvent(new CustomEvent('ha-value-request', {detail: {value: 'Retained template', reason: 'input'}})); await child.updateComplete;
  const title = root.querySelector<HTMLInputElement>('#task-title')!; title.value = 'Independent new task'; title.dispatchEvent(new InputEvent('input'));
  await element.updateComplete; element.view = view({phase: 'loading', busy: true, access: null, scopeKey: null, detail: null, template: null}); await element.updateComplete;
  element.view = view(); await element.updateComplete;
  const reopened = root.querySelector('domus-task-template')!; await reopened.updateComplete;
  expect(reopened.shadowRoot!.querySelector<HaTextField>('#template-title')!.value).toBe('Retained template');
  expect(root.querySelector<HTMLInputElement>('#task-title')!.value).toBe('Independent new task');
  reopened.shadowRoot!.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true})); await reopened.updateComplete;
  expect(intents[0]).toMatchObject({type: 'updateTemplate', command: {payload: {title: 'Retained template'}}});
  element.view = view({outcome: {kind: 'receipt', action: 'task.definition.update', stage: 'committed', definitionId: 'def', operationId: 'op',
    revision: revisionValue('6'), title: 'Retained template', description: current.description, priority: current.priority, state: current.state, archivedBy: null}});
  await element.updateComplete; expect(root.textContent).toContain(taskMessage('templateSaved', 'en'));
});
test('a detached empty component has no template or focus work', async () => {
  const element = document.createElement('domus-task-template'); element.drafts = new TaskTemplateDrafts();
  document.body.append(element); mounted.push(element); await element.updateComplete; expect(element.shadowRoot!.querySelector('section')).toBeNull();
});
