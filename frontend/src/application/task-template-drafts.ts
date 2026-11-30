/** In-memory field intent only; TaskController owns identity, reads and durable commands. */
import {nextRevision} from '../domain/administration';
import {sameTaskTemplateValues, taskText, TASK_TEXT_LIMITS} from '../domain/tasks';
import type {TaskDefinitionCommand, TaskPriority, TaskTemplate} from '../domain/tasks';
import type {TaskView} from './task-controller';

export interface TemplateDraft {
  readonly baseline: TaskTemplate; readonly title: string; readonly description: string; readonly priority: TaskPriority;
  readonly error: 'title' | 'description' | null;
}
export class TaskTemplateDrafts {
  private owner: string | null = null;
  private view: TaskView | null = null;
  private readonly drafts = new Map<string, TemplateDraft>();
  private readonly submitted = new Map<string, {draft: TemplateDraft; command: TaskDefinitionCommand}>();
  private review: {id: string; draft: TemplateDraft; current: TaskTemplate} | null = null;
  clear(): void {this.drafts.clear(); this.submitted.clear(); this.review = null; this.owner = null;}
  bind(view: TaskView | null): void {
    this.view = view;
    if (view?.phase === 'closed' || view?.notice === 'authentication_required' || view?.notice === 'forbidden'
        || view?.scopeKey != null && this.owner !== null && view.scopeKey !== this.owner) this.clear();
    if (view?.scopeKey != null) this.owner = view.scopeKey;
    if (view?.phase !== 'ready') return;
    const current = view.template;
    if (current && !current.canManage) {this.clear(); this.owner = view.scopeKey; return;}
    if (this.review && (!current || current.definitionId !== this.review.id)) this.review = null;
    if (current && this.review && current !== this.review.current) {
      const {id, draft} = this.review; this.review = null;
      if (this.editable) this.drafts.set(id, {...draft, baseline: current,
        title: draft.title === draft.baseline.title ? current.title : draft.title,
        description: draft.description === draft.baseline.description ? current.description : draft.description,
        priority: draft.priority === draft.baseline.priority ? current.priority : draft.priority, error: null});
    }
    const result = view.outcome;
    if (result?.kind !== 'receipt' || result.action !== 'task.definition.update' || result.stage !== 'committed') return;
    const pending = this.submitted.get(result.definitionId);
    if (!pending) return;
    const body = pending.command.payload;
    if (result.revision === nextRevision(body.expected_revision) && result.title === body.title
        && result.description === body.description && result.priority === body.priority && result.state === body.state) {
      if (this.drafts.get(result.definitionId) === pending.draft) this.drafts.delete(result.definitionId);
      this.submitted.delete(result.definitionId);
    }
  }
  get current(): TaskTemplate | null {return this.view?.template ?? null;}
  get draft(): TemplateDraft | null {return this.current ? this.drafts.get(this.current.definitionId) ?? null : null;}
  get editable(): boolean {
    const current = this.current;
    return !!current && current.recurring && current.canManage && current.state !== 'archived' && this.view?.readOnly === false;
  }
  get blocked(): boolean {
    return this.view?.busy !== false || this.view.records === null
      || this.view.records.some(record => record.stage === 'prepared' || record.stage === 'uncertain');
  }
  get conflict(): boolean {return !!this.draft && !sameTaskTemplateValues(this.draft.baseline, this.current!);}
  get exhausted(): boolean {
    if (!this.current) return false;
    try {nextRevision(this.current.revision); return false;} catch {return true;}
  }
  get dirty(): boolean {
    const draft = this.draft;
    return !!draft && (draft.title !== draft.baseline.title || draft.description !== draft.baseline.description || draft.priority !== draft.baseline.priority);
  }
  open(): void {
    if (!this.editable || this.blocked || this.draft) return;
    const current = this.current!;
    this.drafts.set(current.definitionId, {baseline: current, title: current.title, description: current.description, priority: current.priority, error: null});
  }
  edit(field: 'title' | 'description' | 'priority', value: string): void {
    const draft = this.draft;
    if (!draft || !this.editable || this.blocked) return;
    if (field === 'priority' && !['low', 'normal', 'high', 'urgent'].includes(value)) return;
    // Native textareas normalize line endings even when the user leaves the field untouched.
    const original = draft.baseline.description;
    const preserved = field === 'description' && value === original.replace(/\r\n?/gu, '\n') ? original : value;
    this.review = null;
    this.drafts.set(draft.baseline.definitionId, {...draft, [field]: preserved, error: null});
  }
  cancel(): void {if (this.current && !this.view?.busy) this.drafts.delete(this.current.definitionId); this.review = null;}
  requestReview(): boolean {
    if (!this.draft || !this.editable || this.blocked) return false;
    this.review = {id: this.current!.definitionId, draft: this.draft, current: this.current!}; return true;
  }
  prepare(): TaskDefinitionCommand | null {
    const draft = this.draft;
    if (!draft || !this.editable || this.blocked || this.conflict || this.exhausted || !this.dirty) return null;
    let error: TemplateDraft['error'] = null;
    try {taskText(draft.title, TASK_TEXT_LIMITS.title, true);} catch {error = 'title';}
    if (error === null) try {taskText(draft.description, TASK_TEXT_LIMITS.description, false, true);} catch {error = 'description';}
    if (error) {this.drafts.set(draft.baseline.definitionId, {...draft, error}); return null;}
    const command: TaskDefinitionCommand = Object.freeze({action: 'task.definition.update', definitionId: draft.baseline.definitionId,
      payload: Object.freeze({expected_revision: draft.baseline.revision, title: draft.title, description: draft.description, priority: draft.priority,
        tags: Object.freeze([...draft.baseline.tags]), state: draft.baseline.state})});
    this.submitted.set(command.definitionId, {draft, command}); return command;
  }
}
