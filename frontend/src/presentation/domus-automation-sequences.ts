import {LitElement, css, html, nothing} from 'lit';
import type {PropertyValues, TemplateResult} from 'lit';
import {registerButton} from '@vypdev/ha-ui/button';
import {buttonState} from '@vypdev/ha-ui/button-contracts';
import {registerCard} from '@vypdev/ha-ui/card';
import {cardState} from '@vypdev/ha-ui/card-contracts';
import {registerDialog} from '@vypdev/ha-ui/dialog';
import type {DialogRequestEvent} from '@vypdev/ha-ui/dialog';
import {dialogState} from '@vypdev/ha-ui/dialog-contracts';
import {registerField} from '@vypdev/ha-ui/field';
import type {FieldValueEvent} from '@vypdev/ha-ui/field';
import {textFieldState} from '@vypdev/ha-ui/field-contracts';
import {registerFeedback} from '@vypdev/ha-ui/feedback';
import {feedbackState} from '@vypdev/ha-ui/feedback-contracts';
import {registerSelect} from '@vypdev/ha-ui/select';
import type {SelectValueEvent} from '@vypdev/ha-ui/select';
import {selectState} from '@vypdev/ha-ui/select-contracts';
import type {DraftCondition} from '../application/automation-drafts';
import type {ReviewedDailyTime} from '../application/automation-daily';
import {sequenceControlBody, sequenceEffects, sequenceTraceSteps} from '../application/automation-sequences';
import type {SequenceAction, SequenceDraft, SequenceEffect, SequenceIntent, SequencePlan, SequenceRule, SequenceRunDetail,
  SequenceStep, SequenceView} from '../application/automation-sequences';
import {intakeQuantity} from '../domain/inventory';
import type {BaseUnit} from '../domain/inventory';
import {taskText} from '../domain/tasks';
import {inventoryMessage, inventoryUnitMessage} from './inventory-messages';
import type {Language} from './messages';
import {formatUtcOffset} from './utc-offset';

const COPY = {
  en: {
    name: 'Automation sequences', addTask: 'Add task', addWait: 'Add wait', new: 'New sequence',
    duration: 'Wait in seconds', title: 'Task title', movesUp: 'Move up', movesDown: 'Move down', remove: 'Remove',
    addShopping: 'Add Shopping request', shoppingProduct: 'Pantry product', shoppingList: 'Destination shopping list',
    shoppingQuantity: 'Quantity to request', shoppingOptions: 'Load products and lists', moreProducts: 'More products',
    moreLists: 'More shopping lists', shoppingRequest: 'Shopping request', shoppingOpen: 'Open request in Shopping',
    shoppingSequence: 'Shopping sequence', shoppingNoProducts: 'Add a Pantry product before configuring this step.',
    shoppingUnavailable: 'The request is no longer available in Shopping.',
    shoppingBlocked: 'Review the Shopping permission, product and destination list before starting a new run.',
    shoppingGrant: 'This household rule can request the products shown in the saved plan.',
    shoppingPermission: 'You need permission to add Shopping requests for this revision.',
    shoppingInvalid: 'Choose a product and list, then enter a positive quantity in the shown unit.',
    trigger: 'Trigger', manual: 'Manual', daily: 'Daily', dailyTime: 'Daily time (HH:MM)',
    approval: 'When a task is approved', source: 'Task to watch', loadSources: 'Load tasks', moreSources: 'More tasks',
    noSources: 'No task definitions are available.', sourceUnavailable: 'The task is unavailable with current access.',
    approvalHelp: 'A new approval for the selected task starts the enabled sequence.',
    approvalSkipped: 'Skipped because the task was reopened before the sequence started.',
    sourceLink: 'Open the approved task',
    chooseOption: 'Select an option',
    condition: 'Condition', product: 'Product ID for stock below minimum', all: 'All conditions',
    any: 'Any condition', not: 'Negated condition', save: 'Save draft', preview: 'Preview',
    wrapCondition: 'Group or negate this condition', addCondition: 'Add stock condition',
    useAll: 'Require all conditions', useAny: 'Require any condition', removeNegation: 'Remove negation',
    matched: 'The condition is met now.', unmatched: 'The condition is not met now.',
    open: 'Open sequence', drafts: 'Refresh sequences', show: 'Show sequences', more: 'Next page', history: 'Run history',
    inspect: 'Open run', refresh: 'Refresh run', empty: 'No runs yet.', allWait: 'Wait-only sequence',
    enable: 'Enable revision', disable: 'Disable', adopt: 'Adopt new timing', admit: 'Run sequence',
    stop: 'Stop run', retry: 'Retry step', confirm: 'Confirm', cancel: 'Cancel',
    grant: 'This household rule can create the tasks shown in the saved plan.',
    enableWait: 'Enable the saved sequence for this household?',
    runPermission: 'You need permission to create tasks to run this enabled revision.',
    replace: 'Enable this revision and stop pending work from the previous revision? Tasks already created will remain.',
    stopHelp: 'Stop pending work? Tasks already created will remain.',
    adoptHelp: 'Use the reviewed timing for future runs. Already admitted runs keep their original timing.',
    retryHelp: 'Retry the pending step. Earlier steps keep their recorded results.',
    latest: 'Saved revision', enabled: 'Enabled revision', approved: 'Approved next time',
    proposed: 'Proposed next time for the draft', adoption: 'Next time after adoption for the enabled revision',
    first_instant: 'First occurrence if the time repeats', second_instant: 'Second occurrence if the time repeats',
    fold_first: 'First occurrence of the repeated time', fold_second: 'Second occurrence of the repeated time',
    gap_first_valid: 'Moved to the first valid time after the clock change',
    operation: 'Operation ID', task: 'Open task',
    timingUnavailable: 'The current household timing could not be calculated. Refresh before enabling or adopting it.',
    recover: 'Check original request', resend: 'Retry the original request', busy: 'Checking sequences…',
    accessDenied: 'Your current permissions do not allow access to these sequences.',
    unavailable: 'Could not load the requested sequence information. Try again.',
    shoppingOptionsDenied: 'Could not access products and shopping lists. Check your access and try again.',
    uncertain: 'The request result is unknown. Check the original request before making another change.',
    missing: 'The original request was not found. You can resend it with the same details.',
    conflict: 'The state changed. Review the current revision before retrying.',
    refreshConflict: 'Read the latest draft',
    keepEdits: 'Keep my edits for the next revision',
    reviewConflict: 'Compare the latest saved plan with your edits below before saving a new revision.',
    noCondition: 'No condition',
    rejected: 'The change was rejected. Check the plan and the current state.',
    legacy: 'Resolve the pending automation request above before submitting a sequence change.',
    historical: 'This operation was processed before restoration.',
    saved: 'Change saved.',
    invalid: 'Check the title, condition and duration of each step.',
    queued: 'Queued', running: 'Running', waiting: 'Waiting until the saved deadline',
    completed: 'Completed', no_action: 'No action', cancelled: 'Stopped', denied: 'Execution blocked', failed: 'Failed',
    kept: 'The tasks already created are still available.', archived: 'Task result retained from before restoration or unavailable with current access.',
    simpleEditor: 'Simple editor', advancedEditor: 'Advanced editor', openAdvanced: 'Open Advanced editor',
    branchingSummary: 'This plan has a conditional choice. Open Advanced to edit it; switching views keeps your changes.',
    addChoice: 'Add conditional choice', matching: 'If condition matches', otherwise: 'Otherwise',
    emptyPath: 'No steps in this path.',
    alternateHelp: 'Optional alternate path', continuation: 'Continue after the choice',
    addBranchTask: 'Add task to this path', addBranchWait: 'Add wait to this path',
    addBranchShopping: 'Add Shopping request to this path', chosen: 'Chosen path', skipped: 'Skipped',
    upcoming: 'Upcoming', settled: 'Settled', choiceNow: 'Choice condition matches now',
    choiceNotNow: 'Choice condition does not match now', previewPaths: 'Possible paths in this plan',
    notRun: 'Not run', waitStopped: 'Stopped during wait',
  },
  es: {
    name: 'Secuencias de automatización', addTask: 'Añadir tarea', addWait: 'Añadir espera', new: 'Nueva secuencia',
    duration: 'Espera en segundos', title: 'Título de la tarea', movesUp: 'Subir', movesDown: 'Bajar', remove: 'Quitar',
    addShopping: 'Añadir solicitud de compra', shoppingProduct: 'Producto de la despensa', shoppingList: 'Lista de compra de destino',
    shoppingQuantity: 'Cantidad solicitada', shoppingOptions: 'Cargar productos y listas', moreProducts: 'Más productos',
    moreLists: 'Más listas de compra', shoppingRequest: 'Solicitud de compra', shoppingOpen: 'Abrir solicitud en Compras',
    shoppingSequence: 'Secuencia de compra', shoppingNoProducts: 'Añade un producto a la despensa para configurar este paso.',
    shoppingUnavailable: 'La solicitud ya no está disponible en Compras.',
    shoppingBlocked: 'Revisa el permiso de Compras, el producto y la lista de destino antes de iniciar otra ejecución.',
    shoppingGrant: 'Esta regla del hogar puede solicitar los productos que se muestran en el plan guardado.',
    shoppingPermission: 'Necesitas permiso para añadir solicitudes de compra en esta revisión.',
    shoppingInvalid: 'Elige un producto y una lista e introduce una cantidad positiva en la unidad indicada.',
    trigger: 'Activador', manual: 'Manual', daily: 'Diario', dailyTime: 'Hora diaria (HH:MM)',
    approval: 'Cuando se aprueba una tarea', source: 'Tarea que activa la secuencia', loadSources: 'Cargar tareas', moreSources: 'Más tareas',
    noSources: 'No hay definiciones de tareas disponibles.', sourceUnavailable: 'La tarea no está disponible con tu acceso actual.',
    approvalHelp: 'Una nueva aprobación de la tarea seleccionada inicia la secuencia activa.',
    approvalSkipped: 'La tarea se reabrió antes de iniciar la secuencia y se omitió la aprobación.',
    sourceLink: 'Abrir la tarea aprobada',
    chooseOption: 'Elige una opción',
    condition: 'Condición', product: 'ID del producto con existencias bajo el mínimo', all: 'Todas las condiciones',
    any: 'Alguna condición', not: 'Negación de la condición', save: 'Guardar borrador', preview: 'Previsualizar',
    wrapCondition: 'Agrupar o negar esta condición', addCondition: 'Añadir condición de existencias',
    useAll: 'Exigir todas las condiciones', useAny: 'Exigir alguna condición', removeNegation: 'Quitar negación',
    matched: 'La condición se cumple ahora.', unmatched: 'La condición no se cumple ahora.',
    open: 'Abrir secuencia', drafts: 'Actualizar secuencias', show: 'Mostrar secuencias', more: 'Siguiente página', history: 'Historial de ejecuciones',
    inspect: 'Abrir ejecución', refresh: 'Actualizar ejecución', empty: 'Aún no hay ejecuciones.', allWait: 'Secuencia de esperas',
    enable: 'Activar revisión', disable: 'Desactivar', adopt: 'Adoptar nuevo horario', admit: 'Ejecutar secuencia',
    stop: 'Detener ejecución', retry: 'Reintentar paso', confirm: 'Confirmar', cancel: 'Cancelar',
    grant: 'Esta regla del hogar puede crear las tareas que se muestran en el plan guardado.',
    enableWait: '¿Activar la secuencia guardada para este hogar?',
    runPermission: 'Necesitas permiso para crear tareas para ejecutar esta revisión activa.',
    replace: '¿Activar esta revisión y detener el trabajo pendiente de la anterior? Las tareas ya creadas se conservarán.',
    stopHelp: '¿Detener el trabajo pendiente? Las tareas ya creadas se conservarán.',
    adoptHelp: 'Aplicar el horario revisado a las ejecuciones futuras. Las ya admitidas conservan su horario original.',
    retryHelp: 'Reintentar el paso pendiente. Los pasos anteriores conservan sus resultados.',
    latest: 'Revisión guardada', enabled: 'Revisión activa', approved: 'Próxima hora aprobada',
    proposed: 'Próxima hora propuesta para el borrador', adoption: 'Próxima hora tras adoptar el horario para la revisión activa',
    first_instant: 'Primera aparición si la hora se repite', second_instant: 'Segunda aparición si la hora se repite',
    fold_first: 'Primera aparición de la hora repetida', fold_second: 'Segunda aparición de la hora repetida',
    gap_first_valid: 'Se ajustó a la primera hora válida tras el cambio de hora',
    operation: 'Identificador de operación', task: 'Abrir tarea',
    timingUnavailable: 'No se pudo calcular el horario actual del hogar. Actualízalo antes de activar la revisión o adoptar el horario.',
    recover: 'Consultar solicitud original', resend: 'Reenviar la solicitud original', busy: 'Consultando secuencias…',
    accessDenied: 'Tus permisos actuales no permiten acceder a estas secuencias.',
    unavailable: 'No se pudo cargar la información de la secuencia. Vuelve a intentarlo.',
    shoppingOptionsDenied: 'No se pudo acceder a los productos y las listas de compra. Comprueba tu acceso y vuelve a intentarlo.',
    uncertain: 'No se conoce el resultado. Consulta la solicitud original antes de hacer otro cambio.',
    missing: 'No se encontró la solicitud original. Puedes reenviarla con los mismos datos.',
    conflict: 'El estado cambió. Revisa la revisión actual antes de reintentar.',
    refreshConflict: 'Leer el borrador más reciente',
    keepEdits: 'Conservar mis cambios para la siguiente revisión',
    reviewConflict: 'Compara el último plan guardado con tus cambios antes de guardar una revisión nueva.',
    noCondition: 'Sin condición',
    rejected: 'Se rechazó el cambio. Comprueba el plan y el estado actual.',
    legacy: 'Resuelve primero la solicitud de automatización pendiente que aparece arriba.',
    historical: 'Esta operación se procesó antes de la restauración.',
    saved: 'Cambio guardado.',
    invalid: 'Revisa el título, la condición y la duración de cada paso.',
    queued: 'En cola', running: 'En ejecución', waiting: 'En espera hasta la hora guardada',
    completed: 'Completada', no_action: 'Sin acción', cancelled: 'Detenida', denied: 'Ejecución bloqueada', failed: 'Fallida',
    kept: 'Las tareas ya creadas siguen disponibles.', archived: 'Resultado anterior a la restauración o tarea no disponible con el acceso actual.',
    simpleEditor: 'Editor sencillo', advancedEditor: 'Editor avanzado', openAdvanced: 'Abrir editor avanzado',
    branchingSummary: 'Este plan tiene una elección condicional. Ábrelo en Avanzado para editarlo; cambiar de vista conserva tus cambios.',
    addChoice: 'Añadir elección condicional', matching: 'Si se cumple la condición', otherwise: 'Si no se cumple',
    emptyPath: 'No hay pasos en esta ruta.',
    alternateHelp: 'Ruta alternativa opcional', continuation: 'Continuar después de la elección',
    addBranchTask: 'Añadir tarea a esta ruta', addBranchWait: 'Añadir espera a esta ruta',
    addBranchShopping: 'Añadir solicitud de compra a esta ruta', chosen: 'Ruta elegida', skipped: 'Omitido',
    upcoming: 'Pendiente', settled: 'Realizado', choiceNow: 'La condición de elección se cumple ahora',
    choiceNotNow: 'La condición de elección no se cumple ahora', previewPaths: 'Rutas posibles en este plan',
    notRun: 'No ejecutado', waitStopped: 'Detenida durante la espera',
  },
} as const;
type Copy = keyof typeof COPY.en;
type ShoppingEdit = Readonly<{kind: 'shopping.add-extra'; productId: string; listId: string;
  unit: BaseUnit | null; quantity: string}>;
type EffectEdit = Readonly<{kind: 'task.create' | 'wait'; value: string}> | ShoppingEdit;
type ChoiceEdit = Readonly<{kind: 'condition.choose'; condition: DraftCondition;
  matching: readonly EffectEdit[]; otherwise: readonly EffectEdit[]}>;
type Edit = EffectEdit | ChoiceEdit;
type Write = Extract<SequenceIntent, {type: 'write'}>;
type ReplaceCondition = (value: DraftCondition, sameMeaning?: boolean) => void;
const MAX_PLAN_NODES = 64;
const MAX_CONDITION_DEPTH = 8;
const EMPTY_CONDITION = {kind: 'stock_below_minimum', product_id: ''} as const;

function editEffect(step: SequenceEffect): EffectEdit {
  return step.kind === 'shopping.add-extra'
    ? {kind: step.kind, productId: step.product_id, listId: step.list_id, unit: step.base_unit, quantity: step.quantity}
    : {kind: step.kind, value: step.kind === 'wait' ? String(step.seconds) : step.title};
}

function newEffect(kind: EffectEdit['kind']): EffectEdit {
  return kind === 'shopping.add-extra' ? {kind, productId: '', listId: '', unit: null, quantity: ''}
    : {kind, value: kind === 'wait' ? '0' : ''};
}

function editNodes(edits: readonly Edit[], condition: DraftCondition): number {
  return 1 + (isEmptyCondition(condition) ? 0 : conditionSize(condition)) + edits.reduce((total, step) =>
    total + (step.kind === 'condition.choose' ? 1 + conditionSize(step.condition)
      + step.matching.length + step.otherwise.length : 1), 0);
}

function editTaskCount(edits: readonly Edit[]): number {
  return edits.flatMap(step => step.kind === 'condition.choose' ? [...step.matching, ...step.otherwise] : [step])
    .filter(step => step.kind === 'task.create').length;
}

function conditionChildren(value: DraftCondition): readonly DraftCondition[] {
  if (value.kind === 'stock_below_minimum') return [];
  return value.kind === 'not' ? [value.child] : value.children;
}

function conditionSize(value: DraftCondition): number {
  return 1 + conditionChildren(value).reduce((size, child) => size + conditionSize(child), 0);
}

function conditionDepth(value: DraftCondition): number {
  return 1 + conditionChildren(value).reduce((depth, child) => Math.max(depth, conditionDepth(child)), 0);
}

function isEmptyCondition(value: DraftCondition): boolean {
  return value.kind === 'stock_below_minimum' && value.product_id.trim() === '';
}

function normalizeCondition(value: DraftCondition): DraftCondition {
  if (value.kind === 'stock_below_minimum') {
    const productId = value.product_id.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/u.test(productId)) throw new Error('invalid_sequence_condition');
    return {kind: value.kind, product_id: productId};
  }
  if (value.kind === 'not') return {kind: value.kind, child: normalizeCondition(value.child)};
  return {kind: value.kind, children: value.children.map(normalizeCondition)};
}

export class DomusAutomationSequences extends LitElement {
  static properties = {view: {attribute: false}, language: {attribute: false}};
  static styles = css`
    :host {display:block;--vyp-ha-surface:var(--surface);--vyp-ha-text:var(--text);--vyp-ha-text-secondary:var(--muted);
      --vyp-ha-border:var(--line);--vyp-ha-primary:var(--accent);--vyp-ha-on-accent:var(--surface);
      --vyp-ha-focus-ring:3px solid var(--accent)}
    vyp-ha-card {margin-block-end:16px}
    vyp-ha-dialog {--primary-text-color:var(--text)}
    .content,.editor,ol,li,.condition-node {display:grid;min-width:0;gap:8px}
    ol {padding-inline-start:0;list-style:none}
    li {border-block-start:1px solid var(--line);padding-block:8px}
    fieldset {min-inline-size:0;margin:0;padding:4px 8px 8px;border:1px solid var(--line);border-radius:8px}
    fieldset > .condition-node + .condition-node {margin-block-start:8px}
    .actions {display:flex;flex-wrap:wrap;gap:8px;align-items:center}
    p,ol {margin:0;overflow-wrap:anywhere}
    a {color:var(--accent)}
  `;
  declare view: SequenceView | null;
  declare language: Language;
  private edits: readonly Edit[] = [{kind: 'task.create', value: ''}];
  private trigger: SequencePlan['trigger']['kind'] = 'manual';
  private definitionId = '';
  private time = '08:00';
  private conditionDraft: DraftCondition = EMPTY_CONDITION;
  private draft: SequenceDraft | null = null;
  private invalid = false;
  private previewCurrent = false;
  private editorMode: 'simple' | 'advanced' = 'simple';
  private confirmation: Readonly<{intent: Write; description: Copy; timing: ReviewedDailyTime | null;
    approvalTitle: string | null; shopping: readonly string[]}> | null = null;

  constructor() {super(); this.view = null; this.language = 'en';}

  protected willUpdate(changes: PropertyValues<this>): void {
    if (!changes.has('view')) return;
    const previous = changes.get('view') as SequenceView | null | undefined;
    if (previous?.editRevision !== this.view?.editRevision) {
      this.reset(this.view?.rule ?? null);
    }
    if (this.view?.sources === null && this.confirmation?.approvalTitle) this.confirmation = null;
  }

  private reset(rule: SequenceRule | null = null): void {
    const plan = rule?.plan;
    this.draft = rule?.draft ?? null;
    this.edits = plan?.steps.map(step => step.kind === 'condition.choose'
      ? {kind: step.kind, condition: step.condition,
        matching: step.matching.map(editEffect), otherwise: step.otherwise.map(editEffect)} : editEffect(step))
      ?? [{kind: 'task.create', value: ''}];
    this.editorMode = 'simple';
    this.trigger = plan?.trigger.kind ?? 'manual';
    this.time = plan?.trigger.kind === 'daily' ? plan.trigger.time : '08:00';
    this.definitionId = plan?.trigger.kind === 'task.approved' ? plan.trigger.definition_id : '';
    this.conditionDraft = plan?.condition ?? EMPTY_CONDITION;
    this.confirmation = null;
    this.invalid = false;
    this.previewCurrent = false;
    this.requestUpdate();
  }

  private copy(key: Copy): string {return COPY[this.language][key];}
  private intent(detail: SequenceIntent): void {
    this.dispatchEvent(new CustomEvent('domus-automation-sequence-intent', {detail, bubbles: true, composed: true}));
  }
  private button(key: Copy, action: () => void, disabled = false, label = this.copy(key), id?: string) {
    return html`<vyp-ha-button id=${id ?? nothing} .state=${buttonState({label, variant: key === 'save' ? 'primary' : 'outlined'})}
      ?disabled=${disabled} @ha-press-request=${action}></vyp-ha-button>`;
  }
  private field(id: string, label: string, value: string, edit: (value: string) => void, disabled: boolean, maximum: number) {
    return html`<vyp-ha-field id=${id} .state=${textFieldState({label, maxLength: maximum})} .value=${value}
      ?disabled=${disabled} @ha-value-request=${(event: FieldValueEvent) => {edit(event.detail.value); this.requestUpdate();}}></vyp-ha-field>`;
  }
  private focusControl(id: string, fallbackId?: string): void {
    void this.updateComplete.then(() => {
      const control = this.renderRoot.querySelector<HTMLElement>('#' + id);
      control?.focus();
      if (fallbackId && this.shadowRoot?.activeElement !== control)
        this.renderRoot.querySelector<HTMLElement>('#' + fallbackId)?.focus();
    });
  }
  private conditionFocusId(value: DraftCondition, id: string): string {
    if (value.kind === 'stock_below_minimum') return 'stock-product-' + id;
    if (value.kind === 'not') return this.conditionFocusId(value.child, id + '-0');
    return this.conditionFocusId(value.children[0]!, id + '-0');
  }
  private change(index: number, position: number | null): void {
    const rows = [...this.edits];
    const [current] = rows.splice(index, 1);
    if (position !== null) rows.splice(position, 0, current);
    this.edits = rows; this.previewCurrent = false; this.requestUpdate();
    const target = rows[Math.min(position ?? index, rows.length - 1)];
    const targetIndex = Math.min(position ?? index, rows.length - 1);
    this.focusControl(rows.length ? target.kind === 'condition.choose'
      ? this.conditionFocusId(target.condition, 'choice-' + targetIndex)
      : 'step-' + targetIndex : 'add-task');
  }
  private add(kind: Edit['kind']): void {
    const step: Edit = kind === 'condition.choose'
      ? {kind, condition: EMPTY_CONDITION,
        matching: [newEffect(editTaskCount(this.edits) >= 32 ? 'wait' : 'task.create')], otherwise: []}
      : newEffect(kind);
    this.edits = [...this.edits, step];
    this.previewCurrent = false;
    if (kind === 'shopping.add-extra' && (!this.view?.shoppingProducts || !this.view.shoppingLists))
      this.intent({type: 'shopping-options'});
    this.requestUpdate(); this.focusControl(kind === 'condition.choose'
      ? this.conditionFocusId((step as ChoiceEdit).condition, 'choice-' + (this.edits.length - 1))
      : 'step-' + (this.edits.length - 1));
  }
  private shoppingStep(step: ShoppingEdit, id: string, blocked: boolean, update: (next: ShoppingEdit) => void) {
    const suffix = id.replace(/^step-/u, '');
    const products = this.view?.shoppingProducts?.items ?? [];
    const lists = this.view?.shoppingLists?.items ?? [];
    const productOptions = products.map(product => ({value: product.id, label: product.name}));
    const listOptions = lists.map(list => ({value: list.id, label: list.label}));
    if (step.productId && !productOptions.some(option => option.value === step.productId))
      productOptions.unshift({value: step.productId, label: step.productId});
    if (step.listId && !listOptions.some(option => option.value === step.listId))
      listOptions.unshift({value: step.listId, label: step.listId});
    const change = (changes: Partial<ShoppingEdit>) => {
      update({...step, ...changes});
      this.previewCurrent = false;
    };
    const unit = step.unit === null ? '' : ' · ' + inventoryMessage(step.unit, this.language);
    return html`<vyp-ha-select id=${id} .value=${step.productId || null}
      .state=${selectState({placeholder: this.copy('chooseOption'), label: this.copy('shoppingProduct'), options: productOptions, clearable: false})}
      ?disabled=${blocked || productOptions.length === 0} @ha-select-request=${(event: SelectValueEvent) => {
        const product = products.find(item => item.id === event.detail.value);
        if (product) change({productId: product.id, unit: product.unit});
      }}></vyp-ha-select>
      <vyp-ha-select id=${'shopping-list-' + suffix} .value=${step.listId || null}
        .state=${selectState({placeholder: this.copy('chooseOption'), label: this.copy('shoppingList'), options: listOptions, clearable: false})}
        ?disabled=${blocked || listOptions.length === 0} @ha-select-request=${(event: SelectValueEvent) => {
          const list = lists.find(item => item.id === event.detail.value);
          if (list) change({listId: list.id});
        }}></vyp-ha-select>
      ${this.field('quantity-' + suffix, this.copy('shoppingQuantity') + unit, step.quantity,
        quantity => change({quantity}), blocked || step.unit === null, 24)}
      ${this.view?.shoppingProducts && products.length === 0 && !this.view.shoppingProducts.next
        ? html`<p role="status">${this.copy('shoppingNoProducts')}</p>` : nothing}
      <div class="actions">
        ${this.button('shoppingOptions', () => this.intent({type: 'shopping-options'}), blocked)}
        ${this.view?.shoppingProducts?.next ? this.button('moreProducts',
          () => this.intent({type: 'shopping-options', next: 'products'}), blocked) : nothing}
        ${this.view?.shoppingLists?.next ? this.button('moreLists',
          () => this.intent({type: 'shopping-options', next: 'lists'}), blocked) : nothing}
      </div>`;
  }

  private stepSummary(step: SequenceStep): string {
    if (step.kind === 'condition.choose') return this.copy('matching') + ' / ' + this.copy('otherwise');
    if (step.kind === 'task.create') return step.title;
    if (step.kind === 'wait') return this.copy('duration') + ' · ' + step.seconds;
    return this.shoppingSummary(step.product_id, step.list_id, step.base_unit, step.quantity);
  }
  private shoppingSummary(productId: string, listId: string, baseUnit: BaseUnit | null, quantity: string): string {
    const product = this.view?.shoppingProducts?.items.find(item => item.id === productId)?.name
      ?? (productId || this.copy('shoppingProduct'));
    const list = this.view?.shoppingLists?.items.find(item => item.id === listId)?.label
      ?? (listId || this.copy('shoppingList'));
    const displayQuantity = this.language === 'es' ? quantity.replace('.', ',') : quantity;
    const unit = baseUnit === null ? '' : ' ' + inventoryMessage(inventoryUnitMessage(baseUnit, quantity), this.language);
    return [this.copy('shoppingRequest'), product, (displayQuantity || this.copy('shoppingQuantity')) + unit, list].join(' · ');
  }
  private effectPlan(step: EffectEdit): SequenceEffect {
    if (step.kind === 'task.create') return {kind: step.kind, title: taskText(step.value, 160, true)};
    if (step.kind === 'shopping.add-extra') {
      const unit = step.unit;
      const quantity = unit === null ? null : intakeQuantity(step.quantity, unit);
      if (!step.productId || !step.listId || unit === null || quantity === null) throw new Error('invalid_shopping_step');
      return {kind: step.kind, product_id: step.productId, list_id: step.listId, base_unit: unit, quantity};
    }
    const seconds = Number(step.value);
    if (!/^[0-9]+$/u.test(step.value) || !Number.isSafeInteger(seconds) || seconds > 2_592_000)
      throw new Error('invalid_wait');
    return {kind: step.kind, seconds};
  }
  private getPlan(): SequencePlan {
    if (!this.edits.length || editNodes(this.edits, this.conditionDraft) > MAX_PLAN_NODES
        || this.trigger === 'daily' && !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/u.test(this.time)) throw new Error('invalid_sequence');
    const condition = isEmptyCondition(this.conditionDraft) ? null : normalizeCondition(this.conditionDraft);
    const steps: SequenceStep[] = this.edits.map(step => step.kind === 'condition.choose'
      ? {kind: step.kind, condition: normalizeCondition(step.condition),
        matching: step.matching.map(item => this.effectPlan(item)), otherwise: step.otherwise.map(item => this.effectPlan(item))}
      : this.effectPlan(step));
    const choices = steps.filter(step => step.kind === 'condition.choose');
    if (choices[0]?.kind === 'condition.choose' && choices[0].matching.length === 0) {
      throw new Error('invalid_sequence_choice');
    }
    const effects = steps.flatMap(step => step.kind === 'condition.choose' ? [...step.matching, ...step.otherwise] : [step]);
    const shopping = effects.some(step => step.kind === 'shopping.add-extra');
    const version = choices.length ? 6 : shopping ? 5 : this.trigger === 'task.approved' ? 4 : 3;
    if (this.trigger === 'task.approved') {
      if (!this.definitionId) throw new Error('invalid_sequence');
      return {version: version as 4 | 5 | 6, trigger: {kind: 'task.approved', definition_id: this.definitionId}, condition, steps};
    }
    return {version: version as 3 | 5 | 6, trigger: this.trigger === 'daily' ? {kind: 'daily', time: this.time} : {kind: 'manual'},
      condition, steps};
  }
  private submit(preview: boolean): void {
    try {
      const plan = this.getPlan();
      this.invalid = false;
      const draft = this.draft;
      if (preview) {
        this.previewCurrent = true;
        this.intent({type: 'preview', plan});
      }
      else this.intent({type: 'write', action: 'save', target: draft?.id ?? null,
        body: JSON.stringify({...plan, rule_id: draft?.id ?? null, expected_revision: draft?.revision ?? '0'})});
    } catch {this.invalid = true; this.requestUpdate();}
  }
  private updateCondition: ReplaceCondition = (value, sameMeaning = false) => {
    this.conditionDraft = value;
    if (!sameMeaning) this.previewCurrent = false;
    this.requestUpdate();
  };
  private conditionEditor(value: DraftCondition, id: string, depth: number, blocked: boolean,
    change: ReplaceCondition, remove?: () => void): TemplateResult {
    const room = editNodes(this.edits, this.conditionDraft) < MAX_PLAN_NODES;
    const wrapId = 'wrap-condition-' + id;
    const kind = value.kind;
    return html`<div class="condition-node">
      ${kind === 'stock_below_minimum'
        ? this.field(id === 'root' ? 'stock-product' : 'stock-product-' + id, this.copy('product'), value.product_id,
          productId => change({...value, product_id: productId}, productId.trim() === value.product_id.trim()),
          blocked, 128)
        : html`<fieldset>
          <legend>${this.copy(kind)}</legend>
          ${kind === 'not'
            ? this.conditionEditor(value.child, id + '-0', depth + 1, blocked,
              (child, sameMeaning) => change({...value, child}, sameMeaning))
            : value.children.map((child, index) =>
              this.conditionEditor(child, id + '-' + index, depth + 1, blocked,
                (next, sameMeaning) => change({...value, children: value.children.map((item, position) =>
                  position === index ? next : item)}, sameMeaning),
                value.children.length === 1 ? undefined : () => {
                  change({...value, children: value.children.filter((_, position) => position !== index)});
                  this.focusControl('add-condition-' + id);
                }))}
          <div class="actions">
            ${kind === 'not' ? this.button('removeNegation', () => {
              change(value.child);
              this.focusControl(wrapId);
            }, blocked) : html`
              ${this.button('addCondition', () => {
                change({...value, children: [...value.children, EMPTY_CONDITION]});
                this.focusControl('stock-product-' + id + '-' + value.children.length);
              }, blocked || !room || depth >= MAX_CONDITION_DEPTH, this.copy('addCondition'), 'add-condition-' + id)}
              ${this.button(kind === 'all' ? 'useAny' : 'useAll',
                () => change({...value, kind: kind === 'all' ? 'any' : 'all'}), blocked)}`}
          </div>
        </fieldset>`}
      <div class="actions">
        <vyp-ha-select id=${wrapId} .value=${null} .state=${selectState({
          placeholder: this.copy('chooseOption'), label: this.copy('wrapCondition'), clearable: false, options: [
            {value: 'all', label: this.copy('all')}, {value: 'any', label: this.copy('any')},
            {value: 'not', label: this.copy('not')},
          ],
        })} ?disabled=${blocked || !room || depth + conditionDepth(value) > MAX_CONDITION_DEPTH}
          @ha-select-request=${(event: SelectValueEvent) => {
            const wrapper = event.detail.value;
            if (wrapper === 'not') change({kind: wrapper, child: value});
            else if (wrapper === 'all' || wrapper === 'any') change({kind: wrapper, children: [value]});
          }}></vyp-ha-select>
        ${remove ? this.button('remove', remove, blocked, this.copy('remove') + ' · ' + this.copy('condition'),
          'remove-condition-' + id) : nothing}
      </div>
    </div>`;
  }
  private conditionSummary(value: DraftCondition): TemplateResult {
    if (value.kind === 'stock_below_minimum') return html`<span>${this.copy('product')} · ${value.product_id}</span>`;
    return html`<span>${this.copy(value.kind)}</span>
      <ul>${conditionChildren(value).map(child => html`<li>${this.conditionSummary(child)}</li>`)}</ul>`;
  }

  private reviewConflict(rule: SequenceRule | null, revision: SequenceDraft['revision'], blocked: boolean) {
    if (rule === null || rule.draft.revision === revision) {
      return this.button('refreshConflict', () => this.intent({type: 'refresh-conflict'}), blocked);
    }
    const plan = rule.plan;
    return html`<section aria-labelledby="latest-conflict-draft">
      <h3 id="latest-conflict-draft">${this.copy('latest')} ${rule.draft.revision}</h3>
      <p>${this.copy('reviewConflict')}</p>
      <p>${plan.trigger.kind === 'daily' ? this.copy('daily') + ' · ' + plan.trigger.time : this.copy('manual')}</p>
      ${plan.condition === null ? html`<p>${this.copy('noCondition')}</p>` : this.conditionSummary(plan.condition)}
      <ol>${plan.steps.map((step, index) => html`<li>${index + 1}. ${this.stepSummary(step)}
        ${step.kind === 'condition.choose' ? html`<div>${this.conditionSummary(step.condition)}</div>
          <p>${this.copy('matching')}</p><ol>${step.matching.map(effect => html`<li>${this.stepSummary(effect)}</li>`)}</ol>
          <p>${this.copy('otherwise')}</p>${step.otherwise.length
            ? html`<ol>${step.otherwise.map(effect => html`<li>${this.stepSummary(effect)}</li>`)}</ol>`
            : html`<p>${this.copy('emptyPath')}</p>`}` : nothing}</li>`)}</ol>
      ${this.button('keepEdits', () => {
        this.draft = rule.draft;
        this.requestUpdate();
        this.focusControl('save-sequence');
      }, blocked)}
    </section>`;
  }

  private updateChoice(index: number, value: ChoiceEdit): void {
    this.edits = this.edits.map((step, position) => position === index ? value : step);
    this.previewCurrent = false;
    this.requestUpdate();
  }

  private editSummary(step: Edit): string {
    if (step.kind === 'condition.choose') return this.copy('matching') + ' / ' + this.copy('otherwise');
    if (step.kind === 'shopping.add-extra')
      return this.shoppingSummary(step.productId, step.listId, step.unit, step.quantity);
    return step.kind === 'wait' ? this.copy('duration') + ' · ' + step.value : step.value;
  }

  private effectEditor(step: EffectEdit, id: string, label: string, blocked: boolean,
    update: (next: EffectEdit) => void, up: () => void, down: () => void, remove: () => void,
    first: boolean, last: boolean) {
    return html`<li>${step.kind === 'shopping.add-extra'
      ? this.shoppingStep(step, id, blocked, update)
      : this.field(id, label, step.value, value => {update({...step, value}); this.previewCurrent = false;},
        blocked, step.kind === 'wait' ? 7 : 320)}
      <div class="actions">
        ${this.button('movesUp', up, blocked || first, this.copy('movesUp') + ' · ' + label)}
        ${this.button('movesDown', down, blocked || last, this.copy('movesDown') + ' · ' + label)}
        ${this.button('remove', remove, blocked, this.copy('remove') + ' · ' + label)}
      </div></li>`;
  }

  private branchEditor(choice: ChoiceEdit, index: number, path: 'matching' | 'otherwise', blocked: boolean) {
    const steps = choice[path];
    const update = (next: readonly EffectEdit[]) => this.updateChoice(index, {...choice, [path]: next});
    const full = editNodes(this.edits, this.conditionDraft) >= MAX_PLAN_NODES;
    return html`<fieldset><legend>${this.copy(path)}</legend>
      ${path === 'otherwise' ? html`<p>${this.copy('alternateHelp')}</p>` : nothing}
      <ol>${steps.map((step, position) => {
        const id = 'step-' + index + '-' + path + '-' + position;
        const label = (position + 1) + '. ' + this.copy(step.kind === 'wait' ? 'duration'
          : step.kind === 'shopping.add-extra' ? 'shoppingRequest' : 'title');
        const move = (offset: number) => {
          const rows = [...steps]; const [selected] = rows.splice(position, 1);
          rows.splice(position + offset, 0, selected); update(rows);
          this.focusControl('step-' + index + '-' + path + '-' + (position + offset),
            'add-branch-wait-' + index + '-' + path);
        };
        return this.effectEditor(step, id, label, blocked,
          next => update(steps.map((item, at) => at === position ? next : item)),
          () => move(-1), () => move(1), () => {
            const remaining = steps.filter((_, at) => at !== position);
            update(remaining);
            const addWait = 'add-branch-wait-' + index + '-' + path;
            this.focusControl(remaining.length
              ? 'step-' + index + '-' + path + '-' + Math.min(position, remaining.length - 1) : addWait, addWait);
          },
          position === 0, position === steps.length - 1);
      })}</ol>
      <div class="actions">
        ${this.button('addBranchTask', () => {
          update([...steps, newEffect('task.create')]); this.focusControl('step-' + index + '-' + path + '-' + steps.length);
        }, blocked || full || editTaskCount(this.edits) >= 32)}
        ${this.button('addBranchWait', () => {
          update([...steps, newEffect('wait')]); this.focusControl('step-' + index + '-' + path + '-' + steps.length);
        }, blocked || full, this.copy('addBranchWait'), 'add-branch-wait-' + index + '-' + path)}
        ${this.button('addBranchShopping', () => {
          update([...steps, newEffect('shopping.add-extra')]);
          if (!this.view?.shoppingProducts || !this.view.shoppingLists) this.intent({type: 'shopping-options'});
          this.focusControl('step-' + index + '-' + path + '-' + steps.length,
            'add-branch-wait-' + index + '-' + path);
        }, blocked || full)}
      </div>
    </fieldset>`;
  }

  private choiceEditor(choice: ChoiceEdit, index: number, blocked: boolean) {
    const change: ReplaceCondition = value => this.updateChoice(index, {...choice, condition: value});
    return html`<li><fieldset><legend>${this.copy('addChoice')}</legend>
      ${this.conditionEditor(choice.condition, 'choice-' + index, 1, blocked, change)}
      ${this.branchEditor(choice, index, 'matching', blocked)}
      ${this.branchEditor(choice, index, 'otherwise', blocked)}
      <p>${this.copy('continuation')}</p>
      <div class="actions">
        ${this.button('movesUp', () => this.change(index, index - 1), blocked || index === 0)}
        ${this.button('movesDown', () => this.change(index, index + 1), blocked || index === this.edits.length - 1)}
        ${this.button('remove', () => this.change(index, null), blocked)}
      </div>
    </fieldset></li>`;
  }

  private simpleBranchSummary() {
    return html`<p>${this.copy('branchingSummary')}</p><ol>${this.edits.map((step, index) => html`<li>
      ${index + 1}. ${this.editSummary(step)}
      ${step.kind === 'condition.choose' ? html`<div>${this.conditionSummary(step.condition)}</div>
        <p>${this.copy('matching')}</p><ol>${step.matching.map(item => html`<li>${this.editSummary(item)}</li>`)}</ol>
        <p>${this.copy('otherwise')}</p><ol>${step.otherwise.map(item => html`<li>${this.editSummary(item)}</li>`)}</ol>
        <p>${this.copy('continuation')}</p>` : nothing}
    </li>`)}</ol>`;
  }

  private edit(blocked: boolean, canPreview: boolean, conflicted: boolean) {
    const full = editNodes(this.edits, this.conditionDraft) >= MAX_PLAN_NODES;
    const branching = this.edits.some(step => step.kind === 'condition.choose');
    if (this.editorMode === 'simple' && branching) return html`<div class="editor">
      <p>${this.copy('simpleEditor')}</p>${this.simpleBranchSummary()}
      ${this.button('openAdvanced', () => {this.editorMode = 'advanced'; this.requestUpdate();})}
    </div>`;
    return html`<div class="editor">
      <div class="actions" role="group" aria-label=${this.copy('advancedEditor')}>
        ${this.button('simpleEditor', () => {this.editorMode = 'simple'; this.requestUpdate();}, this.editorMode === 'simple')}
        ${this.button('advancedEditor', () => {this.editorMode = 'advanced'; this.requestUpdate();}, this.editorMode === 'advanced')}
      </div>
      <vyp-ha-select .value=${this.trigger} .state=${selectState({placeholder: this.copy('chooseOption'), label: this.copy('trigger'), clearable: false, options: [
        {value: 'manual', label: this.copy('manual')}, {value: 'daily', label: this.copy('daily')},
        {value: 'task.approved', label: this.copy('approval')},
      ]})} ?disabled=${blocked} @ha-select-request=${(event: SelectValueEvent) => {
        const value = event.detail.value;
        if (value !== 'manual' && value !== 'daily' && value !== 'task.approved') return;
        this.trigger = value;
        this.previewCurrent = false;
        if (value === 'task.approved' && this.view?.sources === undefined) this.intent({type: 'sources'});
        this.requestUpdate();
      }}></vyp-ha-select>
      ${this.trigger === 'daily' ? this.field('daily-time', this.copy('dailyTime'), this.time, value => {this.time = value;}, blocked, 5) : nothing}
      ${this.trigger === 'task.approved' ? this.approvalSource(blocked) : nothing}
      ${this.conditionEditor(this.conditionDraft, 'root', 1, blocked, this.updateCondition,
        this.conditionDraft.kind === 'stock_below_minimum' ? undefined : () => {
          this.updateCondition(EMPTY_CONDITION);
          this.focusControl('stock-product');
        })}
      <ol>${this.edits.map((step, index) => {
        if (step.kind === 'condition.choose') return this.choiceEditor(step, index, blocked);
        const label = (index + 1) + '. ' + this.copy(step.kind === 'wait' ? 'duration'
          : step.kind === 'shopping.add-extra' ? 'shoppingRequest' : 'title');
        return this.effectEditor(step, 'step-' + index, label, blocked,
          next => {this.edits = this.edits.map((item, at) => at === index ? next : item); this.requestUpdate();},
          () => this.change(index, index - 1), () => this.change(index, index + 1), () => this.change(index, null),
          index === 0, index === this.edits.length - 1);
      })}</ol>
      <div class="actions">
        ${this.button('addTask', () => this.add('task.create'), blocked || full || editTaskCount(this.edits) >= 32,
          this.copy('addTask'), 'add-task')}
        ${this.button('addWait', () => this.add('wait'), blocked || full)}
        ${this.button('addShopping', () => this.add('shopping.add-extra'), blocked || full)}
        ${this.editorMode === 'advanced' && !branching ? this.button('addChoice', () => this.add('condition.choose'),
          blocked || editNodes(this.edits, this.conditionDraft) > MAX_PLAN_NODES - 3) : nothing}
        ${this.button('preview', () => this.submit(true), !canPreview || this.trigger === 'task.approved' && (!this.definitionId || this.view?.sources === null))}
        ${this.button('save', () => this.submit(false), blocked || conflicted || this.trigger === 'task.approved' && (!this.definitionId || this.view?.sources === null), this.copy('save'), 'save-sequence')}
      </div>
      ${this.invalid ? html`<p role="alert">${this.copy('invalid')}</p>` : nothing}
      ${this.invalid && this.edits.some(step => step.kind === 'shopping.add-extra')
        ? html`<p>${this.copy('shoppingInvalid')}</p>` : nothing}
    </div>`;
  }
  private approvalSource(blocked: boolean) {
    const sources = this.view?.sources;
    const options = (sources?.items ?? []).map(task => ({value: task.id, label: task.title}));
    const rule = this.view?.rule;
    const saved = rule?.plan.trigger;
    const title = sources === null ? null : rule?.approvalTitle;
    if (saved?.kind === 'task.approved' && title && !options.some(task => task.value === saved.definition_id)) {
      options.unshift({value: saved.definition_id, label: title});
    }
    return html`<p>${this.copy('approvalHelp')}</p>
      ${options.length ? html`<vyp-ha-select .value=${this.definitionId || null}
        .state=${selectState({placeholder: this.copy('chooseOption'), label: this.copy('source'), clearable: false, options})} ?disabled=${blocked}
        @ha-select-request=${(event: SelectValueEvent) => {
          if (typeof event.detail.value !== 'string' || !options.some(task => task.value === event.detail.value)) return;
          this.definitionId = event.detail.value;
          this.previewCurrent = false;
          this.requestUpdate();
        }}></vyp-ha-select>` : nothing}
      ${sources === null ? html`<p>${this.copy('sourceUnavailable')}</p>` : nothing}
      ${sources?.items.length === 0 ? html`<p>${this.copy('noSources')}</p>` : nothing}
      ${sources == null ? this.button('loadSources', () => this.intent({type: 'sources'}), blocked) : nothing}
      ${sources?.next ? this.button('moreSources', () => this.intent({type: 'more-sources'}), blocked) : nothing}`;
  }
  private timeAt(value: number, timeZone?: string): string {
    return new Intl.DateTimeFormat(this.language, {dateStyle: 'medium', timeStyle: 'short', timeZone}).format(value);
  }
  private reviewedTiming(value: ReviewedDailyTime): string {
    const local = this.timeAt(Date.parse(value.resolvedLocal + 'Z'), 'UTC');
    const timing = `${local} · ${value.policy.zone} (${formatUtcOffset(value.offsetSeconds)})`;
    const resolution = value.resolution;
    if (resolution === 'fold_first' || resolution === 'fold_second') return `${timing} · ${this.copy(resolution)}`;
    const policy = this.copy(value.policy.repeatedTime);
    return resolution === 'gap_first_valid' ? `${timing} · ${this.copy(resolution)} · ${policy}` : `${timing} · ${policy}`;
  }
  private confirm(intent: Write, description: Copy, timing: ReviewedDailyTime | null = null,
    approvalTitle: string | null = null, shopping: readonly string[] = []): void {
    this.confirmation = {intent, description, timing, approvalTitle, shopping}; this.requestUpdate();
  }
  private ruleDetails(view: SequenceView, blocked: boolean) {
    const rule = view.rule;
    if (rule === null || this.draft === null) return nothing;
    const write = (action: SequenceAction): Write => ({type: 'write', action, target: rule.draft.id,
      body: sequenceControlBody(rule, action)});
    const enabled = rule.control?.enabled === true;
    const approvalTitle = view.sources === null ? null : rule.approvalTitle ?? null;
    const manual = enabled && rule.active === 'manual';
    const createsTasks = sequenceEffects(rule.plan).some(step => step.kind === 'task.create');
    const shopping = sequenceEffects(rule.plan).filter(step => step.kind === 'shopping.add-extra');
    const shoppingDenied = shopping.length > 0 && !rule.mayGrantShopping;
    const changedTiming = rule.approved !== null && rule.adoption !== null
      && (rule.approved.policy.zone !== rule.adoption.policy.zone || rule.approved.policy.repeatedTime !== rule.adoption.policy.repeatedTime
        || rule.approved.policy.dataIdentity !== rule.adoption.policy.dataIdentity);
    return html`<p>${this.copy('latest')} ${rule.draft.revision}${enabled ? html` · ${this.copy('enabled')} ${rule.control?.ruleRevision}` : nothing}</p>
      ${rule.plan.trigger.kind === 'task.approved' ? html`<p>${approvalTitle ?? this.copy('sourceUnavailable')}</p>` : nothing}
      ${rule.approved ? html`<p>${this.copy('approved')} · ${this.reviewedTiming(rule.approved)}</p>` : nothing}
      ${rule.proposed ? html`<p>${this.copy('proposed')} · ${this.reviewedTiming(rule.proposed)}</p>` : nothing}
      ${changedTiming ? html`<p>${this.copy('adoption')} · ${this.reviewedTiming(rule.adoption)}</p>` : nothing}
      ${rule.plan.trigger.kind === 'daily' && rule.proposed === null || rule.active === 'daily' && rule.adoption === null
        ? html`<p role="status">${this.copy('timingUnavailable')}</p>` : nothing}
      ${manual && !rule.mayAdmitManual ? html`<p>${this.copy('runPermission')}</p>` : nothing}
      ${shoppingDenied ? html`<p>${this.copy('shoppingPermission')}</p>` : nothing}
      ${shopping.length ? html`<ul>${shopping.map(step => html`<li>${this.stepSummary(step)}</li>`)}</ul>` : nothing}
      <div class="actions">
        ${this.button('enable', () => this.confirm(write('enable'), enabled ? 'replace' : createsTasks ? 'grant'
          : shopping.length ? 'shoppingGrant' : 'enableWait', rule.proposed, approvalTitle, shopping.map(step => this.stepSummary(step))),
          blocked || enabled && rule.control?.ruleRevision === rule.draft.revision
          || rule.plan.trigger.kind === 'daily' && rule.proposed === null
          || rule.plan.trigger.kind === 'task.approved' && approvalTitle === null
          || !rule.mayGrantTasks && createsTasks || shoppingDenied)}
        ${enabled ? this.button('disable', () => this.confirm(write('disable'), 'stopHelp'), blocked) : nothing}
        ${manual ? this.button('admit', () => this.intent(write('admit')), blocked || !rule.mayAdmitManual) : nothing}
        ${enabled && changedTiming ? this.button('adopt', () => this.confirm(write('adopt'), 'adoptHelp', rule.adoption), blocked) : nothing}
        ${this.button('history', () => this.intent({type: 'history', id: rule.draft.id}), view.busy)}
      </div>`;
  }
  private runDetails(view: SequenceView, run: SequenceRunDetail, blocked: boolean) {
    const write = (action: 'stop' | 'retry') => this.confirm({type: 'write', action, target: run.id,
      body: JSON.stringify({revision: run.revision})}, action === 'stop' ? 'stopHelp' : 'retryHelp');
    const pending = run.status === 'waiting' || run.status === 'running' || run.status === 'queued';
    const trace = sequenceTraceSteps(run.plan, run.choiceMatched);
    const firstUnsettled = trace.find(row => !row.skipped && (
      row.step.kind === 'condition.choose' ? run.choiceMatched == null
        : !run.results.some(result => result.index === row.index)));
    return html`<p>${this.copy(run.approvalReopened ? 'approvalSkipped' : run.status)}${run.deadline === null ? nothing : html` · ${this.timeAt(run.deadline)}`}</p>
      ${run.plan.trigger.kind === 'task.approved' ? run.sourceTaskId && view.sources !== null ? this.taskLink(run.sourceTaskId, 'sourceLink')
        : html`<p>${this.copy('sourceUnavailable')}</p>` : nothing}
      ${!run.approvalReopened && run.matched !== null ? html`<p>${this.copy(run.matched ? 'matched' : 'unmatched')}</p>` : nothing}
      ${run.status === 'cancelled' && run.availableTasks.length ? html`<p>${this.copy('kept')}</p>` : nothing}
      ${run.status === 'denied' && firstUnsettled?.step.kind === 'shopping.add-extra'
        ? html`<p>${this.copy('shoppingBlocked')}</p>` : nothing}
      ${run.approvalReopened ? nothing : html`<ol>${trace.map(({step, index, path, skipped}) => {
        const result = run.results.find(item => item.index === index);
        const terminal = ['completed', 'no_action', 'cancelled', 'denied', 'failed'].includes(run.status);
        const activeWait = step.kind === 'wait' && run.deadline !== null && firstUnsettled?.index === index;
        const state = skipped ? 'skipped' : result ? 'settled'
          : activeWait ? terminal ? 'waitStopped' : 'waiting' : terminal ? 'notRun' : 'upcoming';
        if (step.kind === 'condition.choose') return html`<li><p>${index + 1}. ${this.copy('addChoice')} ·
          ${run.choiceMatched == null ? this.copy(terminal ? 'notRun' : 'upcoming')
            : this.copy('chosen') + ': ' + this.copy(run.choiceMatched ? 'matching' : 'otherwise')}</p>
          ${this.conditionSummary(step.condition)}</li>`;
        return html`<li><p>${index + 1}. ${path ? this.copy(path) + ' · ' : ''}${this.stepSummary(step)} · ${this.copy(state)}
          ${result ? html` · ${this.timeAt(result.completedAt)}` : nothing}</p>
          ${result?.taskOperationId ? !result.taskOccurrenceId || !run.availableTasks.includes(result.taskOccurrenceId)
            ? html`<p>${this.copy('archived')}</p>` : this.taskLink(result.taskOccurrenceId, 'task') : nothing}
          ${result?.shopping ? html`<small>${this.copy('operation')} · <code>${result.shopping.operationId}</code></small>
            ${result.shopping.listId && result.shopping.productId
              ? html`<a href=${'#shopping/list:' + result.shopping.listId + '/product:' + result.shopping.productId}>
                  ${this.copy('shoppingOpen')}</a>`
              : html`<p>${this.copy('shoppingUnavailable')}</p>`}` : nothing}
          </li>`;
      })}</ol>`}
      <div class="actions">
        ${this.button('refresh', () => this.intent({type: 'run', id: run.id}), view.busy)}
        ${pending ? this.button('stop', () => write('stop'), blocked) : nothing}
        ${run.status === 'failed' ? this.button('retry', () => write('retry'), blocked) : nothing}
      </div>`;
  }
  private taskLink(occurrenceId: string, label: 'sourceLink' | 'task') {
    return html`<a href="#tasks" @click=${(event: MouseEvent) => {
      event.preventDefault();
      this.dispatchEvent(new CustomEvent('domus-automation-task-intent', {
        detail: {type: 'select', occurrenceId}, bubbles: true, composed: true,
      }));
    }}>${this.copy(label)}</a>`;
  }
  protected render() {
    const view = this.view;
    if (view === null) return nothing;
    const blocked = view.busy || view.pending || view.readOnly || view.notice === 'denied';
    const confirm = this.confirmation;
    const conflict = view.editConflict !== undefined && this.draft?.id === view.editConflict.id
      && this.draft.revision === view.editConflict.revision ? view.editConflict : null;
    return html`<vyp-ha-card .state=${cardState({title: this.copy('name'), headingLevel: 2})}>
      <div class="content" aria-busy=${view.busy}>
        ${view.notice ? html`<vyp-ha-feedback .state=${feedbackState({kind: 'notice', tone: view.notice === 'saved' ? 'success' : 'warning',
          message: this.copy(view.notice === 'denied' ? 'accessDenied' : view.notice)})}></vyp-ha-feedback>` : nothing}
        ${view.busy ? html`<p role="status">${this.copy('busy')}</p>` : nothing}
        ${view.operationId ? html`<small>${this.copy('operation')} · <code>${view.operationId}</code></small>` : nothing}
        <div class="actions">
          ${this.button(view.drafts === null ? 'show' : 'drafts', () => this.intent({type: 'drafts'}), view.busy)}
          ${view.drafts !== null ? this.button('new', () => this.reset(), blocked) : nothing}
          ${view.pending ? this.button('recover', () => this.intent({type: 'recover'}), view.busy) : nothing}
          ${view.pending && view.notice === 'missing' ? this.button('resend', () => this.intent({type: 'resend'}), blocked && (view.busy || view.readOnly)) : nothing}
        </div>
        ${view.drafts ? html`<ol>${view.drafts.items.map(draft => html`<li>${this.button('open',
          () => this.intent({type: 'open', id: draft.id}), view.busy, this.copy('open') + ' · '
            + (draft.title ?? this.copy(draft.requestsShopping ? 'shoppingSequence' : 'allWait')))}</li>`)}</ol>
          ${view.drafts.next ? this.button('more', () => this.intent({type: 'more-drafts'}), view.busy) : nothing}` : nothing}
        ${conflict === null ? nothing : this.reviewConflict(view.rule, conflict.revision, blocked)}
        ${view.drafts === null ? nothing : this.edit(blocked, !view.busy, conflict !== null)}
        ${!this.previewCurrent || view.preview === null ? nothing : html`<section role="status">
          <p>${this.copy(view.preview.matched ? 'matched' : 'unmatched')}</p>
          ${view.preview.choiceMatched === undefined ? nothing : html`<p>${this.copy('previewPaths')} ·
            ${this.copy(view.preview.choiceMatched ? 'choiceNow' : 'choiceNotNow')}</p>
            ${this.edits.filter((step): step is ChoiceEdit => step.kind === 'condition.choose').map(step =>
              html`<p>${this.copy('matching')}</p><ol>${step.matching.map(item => html`<li>${this.editSummary(item)}</li>`)}</ol>
                <p>${this.copy('otherwise')}</p><ol>${step.otherwise.map(item => html`<li>${this.editSummary(item)}</li>`)}</ol>`)}
          `}
        </section>`}
        ${this.ruleDetails(view, blocked)}
        ${view.history ? html`<ol>${view.history.items.map(run => html`<li>${this.button('inspect',
          () => this.intent({type: 'run', id: run.id}), view.busy,
          this.copy(run.approvalReopened ? 'approvalSkipped' : run.status) + ' · ' + this.timeAt(run.admittedAt) + ' · '
            + run.settled + (run.skippedSteps ? ' + ' + run.skippedSteps + ' ' + this.copy('skipped') : '') + '/' + run.total)}</li>`)}</ol>
          ${view.history.items.length ? nothing : html`<p>${this.copy('empty')}</p>`}
          ${view.history.next ? this.button('more', () => this.intent({type: 'more-runs'}), view.busy) : nothing}` : nothing}
        ${view.run === null ? nothing : this.runDetails(view, view.run, blocked)}
      </div>
      <vyp-ha-dialog .open=${confirm !== null} .state=${dialogState({title: this.copy('confirm'),
        description: confirm === null ? '' : this.copy(confirm.description)
          + (confirm.timing === null ? '' : ' ' + this.reviewedTiming(confirm.timing))
          + (confirm.approvalTitle === null ? '' : ' ' + this.copy('approvalHelp') + ' ' + this.copy('source') + ' · ' + confirm.approvalTitle)
          + (confirm.shopping.length ? ' ' + confirm.shopping.join('. ') : ''),
        confirmLabel: this.copy('confirm'),
        cancelLabel: this.copy('cancel'), closeLabel: this.copy('cancel')})}
        @ha-dialog-request=${(event: DialogRequestEvent) => {
          this.confirmation = null; this.requestUpdate();
          if (confirm !== null && event.detail.action === 'confirm') this.intent(confirm.intent);
        }}></vyp-ha-dialog>
    </vyp-ha-card>`;
  }
}

registerButton(); registerCard(); registerDialog(); registerField(); registerFeedback(); registerSelect();
customElements.define('domus-automation-sequences', DomusAutomationSequences);
declare global {interface HTMLElementTagNameMap {'domus-automation-sequences': DomusAutomationSequences;}}
