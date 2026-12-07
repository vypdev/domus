import {SEQUENCE_ACTIONS} from '../application/automation-sequences';
import type {SequenceJournal, SequenceRequest} from '../application/automation-sequences';
import {revisionValue} from '../domain/administration';
import {DAILY_AUTOMATION_JOURNAL_KEY} from './automation-daily-journal';
import {AUTOMATION_DRAFT_JOURNAL_KEY} from './automation-draft-journal';
import {AUTOMATION_EXECUTION_JOURNAL_KEY} from './automation-execution-journal';
import {sequencePlan} from './automation-sequence-http';
import {administrationJSON, check, choice, fields, identifier, text, wireJSON} from './json-values';
import {dailyTime} from './automation-daily-values';
import {ScopedCommandJournal} from './scoped-command-journal';
import type {OwnedStorage} from './session-journal';

const KEY = 'domus.automation-sequence.v1';
const LEGACY_KEYS = [AUTOMATION_DRAFT_JOURNAL_KEY, AUTOMATION_EXECUTION_JOURNAL_KEY, DAILY_AUTOMATION_JOURNAL_KEY];
const bytes = (value: string) => new TextEncoder().encode(value).byteLength;

function decode(raw: string): SequenceRequest {
  check(bytes(raw) <= 65_536);
  const row = fields(wireJSON(raw), ['action', 'target', 'body', 'scope', 'key'], []);
  const action = choice(row.action, SEQUENCE_ACTIONS);
  const target = row.target === null ? null : identifier(row.target);
  const body = text(row.body, 65_536);
  const value = wireJSON(body);
  if (action === 'save') {
    const plan = fields(value, ['version', 'trigger', 'condition', 'steps', 'rule_id', 'expected_revision'], []);
    const {rule_id, expected_revision, ...definition} = plan;
    sequencePlan(definition);
    check(rule_id === target);
    if (target === null) check(expected_revision === '0');
    else revisionValue(expected_revision);
  } else {
    check(target !== null);
    if (action === 'stop' || action === 'retry') revisionValue(fields(value, ['revision'], []).revision);
    else {
      const request = fields(value, ['revision', 'expected_control_revision'], ['reviewed_time']);
      revisionValue(request.revision);
      if (request.expected_control_revision !== '0') revisionValue(request.expected_control_revision);
      if (request.reviewed_time != null) {
        check(action === 'enable' || action === 'adopt');
        dailyTime(administrationJSON(JSON.stringify(request.reviewed_time)));
      }
    }
  }
  const request = {action, target, body, scope: text(row.scope, 1024), key: identifier(row.key)};
  check(JSON.stringify(request) === raw);
  return request;
}

export class AutomationSequenceJournal extends ScopedCommandJournal<SequenceRequest> implements SequenceJournal {
  constructor(private readonly ownedStorage: OwnedStorage) {super(ownedStorage, KEY, decode);}
  blocked(): boolean {return LEGACY_KEYS.some(key => this.ownedStorage.getItem(key) !== null);}
  override save(request: SequenceRequest): void {
    check(!this.blocked());
    super.save({action: request.action, target: request.target, body: request.body, scope: request.scope, key: request.key});
  }
}

export function legacyAutomationStorage(storage: OwnedStorage): OwnedStorage {
  return {
    getItem: key => storage.getItem(key),
    removeItem: key => storage.removeItem(key),
    setItem: (key, value) => {
      check(storage.getItem(KEY) === null);
      storage.setItem(key, value);
    },
  };
}
