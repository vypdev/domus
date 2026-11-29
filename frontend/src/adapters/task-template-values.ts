/** The selected template is current definition data, never an occurrence snapshot. */
import {TASK_DEFINITION_STATES, TASK_PRIORITIES, taskText} from '../domain/tasks';
import type {TaskTemplate} from '../domain/tasks';
import {boolean, check, choice, fields, identifier, invalid, responseRevision} from './json-values';

export function definitionFacts(raw: unknown, definitionId: string, householdId?: string) {
  const value = fields(raw, ['definition_id', 'household_id', 'content', 'created_at', 'overrides', 'state', 'revision'],
    ['materials', 'category_label']);
  const home = identifier(value.household_id);
  check(identifier(value.definition_id) === definitionId && (householdId === undefined || home === householdId));
  const content = fields(value.content, ['title', 'description', 'priority', 'tags'], ['category_id']);
  const category = content.category_id ?? null, label = value.category_label ?? null;
  check((category === null) === (label === null));
  check(Array.isArray(content.tags) && content.tags.length <= 16);
  try {
    if (category !== null) {identifier(category); taskText(label, 80, true);}
    const tags = content.tags.map(tag => taskText(tag, 64, true));
    check(new Set(tags).size === tags.length);
    return Object.freeze({definitionId, householdId: home, revision: responseRevision(value.revision),
      title: taskText(content.title, 160, true), description: taskText(content.description, 4000, false, true),
      priority: choice(content.priority, TASK_PRIORITIES), tags: Object.freeze(tags), state: choice(value.state, TASK_DEFINITION_STATES)});
  } catch {return invalid();}
}

export function taskTemplate(raw: unknown, definitionId: string, householdId: string): TaskTemplate {
  const value = fields(raw, ['definition', 'recurring', 'can_manage'], []);
  return Object.freeze({...definitionFacts(value.definition, definitionId, householdId),
    recurring: boolean(value.recurring), canManage: boolean(value.can_manage)});
}
