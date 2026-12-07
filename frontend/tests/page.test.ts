import {INVENTORY_JOURNAL_KEY} from '../src/adapters/inventory-journal';
import {REWARD_JOURNAL_KEY} from '../src/adapters/reward-journal';
import {ALLOCATION_JOURNAL_KEY} from '../src/adapters/allocation-journal';
import {CALENDAR_JOURNAL_KEY} from '../src/adapters/calendar-journal';
import {RECURRENCE_JOURNAL_KEY} from '../src/adapters/recurrence-journal';
import {afterEach, expect, test, vi} from 'vitest';
import {decodeIntent, decodeAdministrationIntent, decodeTaskIntent, decodeCalendarIntent, decodeReviewIntent, decodeInventoryIntent, mountEntry} from '../src/composition/entry-page';
import {AllocationController} from '../src/application/allocation-controller';
import {revisionValue} from '../src/domain/administration';
import {TaskController} from '../src/application/task-controller';
import {RecurrenceReviewController} from '../src/application/recurrence-review-controller';
import type {EntryPage} from '../src/composition/entry-page';
import type {DomusApp} from '../src/presentation/domus-app';
import type {DomusAdministration} from '../src/presentation/domus-administration';
import {ENTRY_JOURNAL_KEY} from '../src/adapters/session-journal';
import corpus from './fixtures/entry-wire.json';
import {inactive as dailyInactive, times as dailyTimes, wireReview as dailyReviewWire, wireTime as dailyTimeWire} from './automation-daily-fixtures';

const dispose: (() => void)[] = [], nodes: Element[] = [];
afterEach(() => {
  for (const stop of dispose.splice(0)) stop();
  for (const node of nodes.splice(0)) node.remove();
  document.querySelector('#domus-entry-error')?.remove();
});
function fixture(deployment: 'native' | 'standalone' = 'standalone', locale = 'en', canReview = false, canManagePoints = false,
  timing?: {serverTime: number; timeZone: string; elapsed: () => number; overview: () => unknown}) {
  const wire = corpus[deployment], values = new Map<string, string>(), navigation: string[] = [];
  const session = JSON.parse(wire.session);
  const sessionBody = timing ? JSON.stringify({...session, context: {...session.context,
    server_time: timing.serverTime, expires_at: timing.serverTime + 3_600_000}}) : wire.session;
  const household = timing ? JSON.stringify({...JSON.parse(wire.household), time_zone: timing.timeZone}) : wire.household;
  const root = document.createElement('div'); root.id = 'domus-entry'; document.body.append(root); nodes.push(root);
  const data = document.createElement('script'); data.id = 'domus-bootstrap'; data.type = 'application/json';
  data.textContent = JSON.stringify({version: 1, deployment, application_base: wire.endpoint.applicationBase, style_nonce: 'a'.repeat(32)});
  document.head.append(data); nodes.push(data);
  let phase = 'unconfigured', postRequests = 0, putRequests = 0;
  let taskOverviewDenied = false;
  let shoppingItemPresent = false;
  let automationTitle: string | null = null;
  let automationTime: string | null = null;
  const automationDraft = {rule_id:'saved-draft',revision:'1',state:'draft',enabled:false};
  const automationDefinitions = new Map<string, {title: string; time: string | null}>();
  let manualEnabled = false;
  let dailyEnabled = false, dailyControlRevision = 0, dailyScheduleRevision = 0;
  let dailyLoseReply = false, automationTaskCreate = true;
  const dailyOriginals = new Map<string, object>();
  let dailyRuleRevision = revisionValue('1');
  const dailyPolicy = {...dailyTimes[0].policy, zone: JSON.parse(household).time_zone};
  const dailyPlanned = dailyTimes.map(item => ({...item, policy: dailyPolicy, offsetSeconds: 0}));
  const dailyRevision = (value: number) => value === 0 ? '0' as const : revisionValue(String(value));
  const dailyReview = (revision = automationDraft.revision) => ({...dailyInactive, ruleId: 'saved-draft', ruleRevision: revisionValue(revision),
    title: automationDefinitions.get(revision)!.title, requestedTime: automationDefinitions.get(revision)!.time ?? '07:30', mayEnable: automationTaskCreate,
    controlRevision: dailyRevision(dailyControlRevision), scheduleRevision: dailyRevision(dailyScheduleRevision),
    enabled: dailyEnabled, activeTrigger: dailyEnabled ? 'daily' as const : manualEnabled ? 'manual' as const : null,
    activeRevision: dailyEnabled ? dailyRuleRevision : manualEnabled ? revisionValue(automationDraft.revision) : null,
    activeTitle: dailyEnabled ? automationDefinitions.get(dailyRuleRevision)!.title : manualEnabled ? automationTitle : null,
    approvedPolicy: dailyScheduleRevision > 0 ? dailyPolicy : null, proposedPolicy: dailyPolicy,
    approvedTimes: dailyScheduleRevision > 0 ? dailyPlanned : null, proposedTimes: dailyPlanned,
    next: dailyScheduleRevision > 0 ? dailyPlanned[0] : null});
  let memberRevision = 1, policyRevision = 1;
  const shoppingItem = {product_id:'product',extra_id:null,name:'Salt',base_unit:'gram',total:'1.000001'};
  const originalAccess=JSON.parse(wire.active);
  let preferenceReceipt:Record<string,unknown>|null=null;
  let memberId:string=originalAccess.member.member_id, preferenceLocale:'en'|'es'|null=null, preferenceRevision=1, preferencesReadable=true;
  const presentation=()=>({member_id:memberId,alias:null,revision:1});
  const preferences=()=>({member_id:memberId,locale:preferenceLocale,revision:preferenceRevision,routine_participation_summaries:true,notification_delivery:'unavailable'});
  let weekStart='monday', weekRevision=1, weekOriginal:object|null=null;
  const fetch = vi.fn(async (path: string, init: RequestInit) => {
    const route = path.slice(wire.endpoint.applicationBase.length + 'api/v1/'.length);
    let raw: string, status = 200;
    if (route === 'session') raw = phase === 'eligible' || phase === 'pending' ? wire.participantSession : sessionBody;
    else if (route === 'authorization') raw = phase === 'active' ? JSON.stringify({...originalAccess,policy_revision:policyRevision,
      member:{...originalAccess.member,member_id:memberId,revision:memberRevision},
      permissions:originalAccess.permissions.filter((permission:string)=>preferencesReadable||permission!=='preferences.read')})
      : phase === 'eligible' ? wire.eligible : phase === 'pending' ? wire.pending : wire.unconfigured;
    else if (route === 'auth/csrf') raw = JSON.stringify({csrf_token: 'c'.repeat(64)});
    else if (route === 'automation/preview-access') {
      status = automationTaskCreate ? 200 : 403;
      raw = JSON.stringify(automationTaskCreate ? {household_id: 'home'}
        : {state:'blocked',code:'permission_denied',message:'Denied.',action_required:'Review permissions.',correlation_id:'cor_automation'});
    }
    else if (route.startsWith('automation/drafts/saved-draft/daily?revision='))
      raw = JSON.stringify(dailyReviewWire(dailyReview(new URLSearchParams(route.split('?')[1]).get('revision')!)));
    else if (route === 'automation/drafts/saved-draft/daily/active') raw = JSON.stringify(dailyEnabled ? dailyReviewWire(dailyReview(dailyRuleRevision)) : null);
    else if (route === 'automation/drafts/saved-draft/daily/runs') raw = JSON.stringify({rule_id: 'saved-draft', items: [], next_cursor: null});
    else if (route.startsWith('automation/daily/requests/')) raw = JSON.stringify(dailyOriginals.get(route.slice('automation/daily/requests/'.length)));
    else if (route.startsWith('automation/drafts/saved-draft/daily/') && init.method === 'POST') {
      const action = route.split('/').at(-1)!;
      if (action === 'enable') dailyRuleRevision = revisionValue(JSON.parse(String(init.body)).rule_revision);
      dailyEnabled = action !== 'disable'; manualEnabled = false; dailyControlRevision++; dailyScheduleRevision++;
      const receipt = {state: 'committed', archived_by: null, operation_id: 'daily-' + dailyControlRevision, created_at: 100,
        result: {rule_id: 'saved-draft', rule_revision: dailyRuleRevision, control_revision: String(dailyControlRevision),
          schedule_revision: String(dailyScheduleRevision), enabled: dailyEnabled, grant_id: 'daily-grant', member_id: memberId,
          approved_next: dailyTimeWire(dailyPlanned[0], true)}, message: 'Recorded.', action_required: 'Review.'};
      const key = new Headers(init.headers).get('Idempotency-Key')!;
      dailyOriginals.set(action + '/' + key, receipt);
      if (dailyLoseReply) {dailyLoseReply = false; throw new Error('Committed daily response lost');}
      raw = JSON.stringify(receipt);
    }
    else if (route === 'automation/schedule-preview?time=07%3A30') raw = JSON.stringify({
      time_zone:JSON.parse(household).time_zone, requested_time:'07:30',
      items:Array.from({length:5}, (_, index) => {
        const date = '2026-11-2' + index;
        const local = date + 'T07:30:00.000';
        return {requested_date:date,resolved_local:local,instant_ms:Date.parse(local+'Z'),offset_seconds:0,resolution:'exact'};
      }),
    });
    else if (route === 'automation/drafts' && init.method === 'POST') {
      const definition = JSON.parse(String(init.body));
      automationTitle = definition.action.title;
      automationTime = definition.trigger.kind === 'daily' ? definition.trigger.time : null;
      automationDraft.revision = String(BigInt(definition.expected_revision) + 1n);
      automationDefinitions.set(automationDraft.revision, {title: automationTitle!, time: automationTime});
      raw = JSON.stringify({state:'committed', archived_by:null, operation_id:'saved-automation', created_at:100,
        result:{...automationDraft,member_id:memberId}, message:'Saved.',action_required:'Review.'});
    }
    else if (route === 'automation/drafts') raw = JSON.stringify({
      drafts: automationTitle === null ? [] : [{...automationDraft,title:automationTitle}], next_cursor:null,
      ...(automationTaskCreate ? {} : {may_save: false}),
    });
    else if (route === 'automation/drafts/saved-draft') raw = JSON.stringify({
      ...automationDraft, version:automationTime === null ? 1 : 2,
      trigger:automationTime === null ? {kind:'manual'} : {kind:'daily',time:automationTime}, condition:null,
      action:{kind:'task.create',title:automationTitle},
    });
    else if (route === 'automation/drafts/saved-draft/execution' && init.method === 'POST') {
      manualEnabled = JSON.parse(String(init.body)).enabled;
      raw = JSON.stringify({state:'committed',archived_by:null,operation_id:'enable-operation',created_at:100,
        result:{rule_id:'saved-draft',rule_revision:'1',control_revision:'1',enabled:manualEnabled,member_id:memberId},
        message:'Enabled.',action_required:'Review.'});
    }
    else if (route === 'automation/drafts/saved-draft/execution') {
      status = automationTaskCreate ? 200 : 403;
      raw = JSON.stringify(automationTaskCreate ? {
      rule_id:'saved-draft', latest_revision:automationDraft.revision, latest_title:automationTitle,
      ...(automationTime === null ? {} : {latest_manual:false}),
      control: dailyScheduleRevision > 0
        ? {rule_revision:dailyRuleRevision,control_revision:String(dailyControlRevision),enabled:dailyEnabled,
          title:automationDefinitions.get(dailyRuleRevision)!.title,trigger:'daily'}
        : manualEnabled ? {rule_revision:'1',control_revision:'1',enabled:true,title:automationTitle} : null,
      } : {state:'blocked',code:'permission_denied',message:'Denied.',action_required:'Review permissions.',correlation_id:'cor_manual'});
    }
    else if (route === 'automation/drafts/saved-draft/runs' && init.method === 'GET') raw = JSON.stringify({
      rule_id:'saved-draft',next_cursor:null,items:[{operation_id:'run-operation',created_at:100,
        rule_revision:'1',condition_matched:true,task_created:true,historical:false,task_occurrence_id:'work-1'}],
    });
    else if (route === 'automation/drafts/saved-draft/runs') raw = JSON.stringify({
      state:'committed',archived_by:null,operation_id:'run-operation',created_at:100,
      result:{rule_id:'saved-draft',rule_revision:'1',control_revision:'1',member_id:memberId,
        run_id:'run-1',condition_matched:true,task_occurrence_id:'work-1',task_operation_id:'task-operation'},
      message:'Ran.',action_required:'Review.'});
    else if (route === 'automation/preview') raw = JSON.stringify({version:1, trigger:'manual',
      task_title:JSON.parse(String(init.body)).action.title, would_create:true, conditions:[]});
    else if (route === 'auth/logout') raw = JSON.stringify({state: 'logged_out', upstream_revoked: true,
      message: 'You are signed out of Domus.', action_required: 'Sign in to continue.'});
    else if (route === 'tasks/calendar/preferences') {
      if (init.method === 'PUT') {
        weekStart = JSON.parse(String(init.body)).week_start; weekRevision++;
        weekOriginal = {state:'committed',archived_by:null,operation_id:'week-op',created_at:100,
          result:{week_start:weekStart,revision:weekRevision,member_id:memberId},message:'Saved.',action_required:'Review.'};
        throw new Error('Committed response lost');
      }
      raw=JSON.stringify({week_start:weekStart,revision:weekRevision});
    }
    else if (route.startsWith('tasks/calendar/preferences/requests/')) raw=JSON.stringify(weekOriginal);
    else if (route === 'family/allocation' && init.method === 'PUT') {
      const {definition_id, expected_revision, policy} = JSON.parse(String(init.body));
      raw = JSON.stringify({state:'committed',archived_by:null,operation_id:'points-policy',created_at:100,
        result:{definition_id,setting:{revision:expected_revision+1,policy}},message:'Saved.',action_required:'Review.'});
    }
    else if (init.method==='PUT') {
      if(route!=='administration/preferences')throw new Error('This fixture supports preference mutations only');
      putRequests++;const body=JSON.parse(init.body as string);preferenceLocale=body.locale;preferenceRevision++;
      preferenceReceipt={state:'committed',archived_by:null,operation_id:'profile-'+putRequests,created_at:JSON.parse(wire.session).context.server_time,
        result:preferences(),message:'Saved.',action_required:'Review current state.'};
      raw=JSON.stringify({...preferenceReceipt,notification_delivery:'unavailable'});
    }
    else if (route.startsWith('operations/')&&preferenceReceipt!==null)raw=JSON.stringify({...preferenceReceipt,delivery:'pending'});
    else if (route==='administration/capabilities') raw=JSON.stringify({state:'available',contract_version:2,household_id:'home',exact_revisions:'json-integer-int64',
      actions:['household.update','member.update','policy.update','member.presentation.update','member.preferences.update'],
      journal:{namespace:'administration',version:1,maximum_records:8,maximum_bytes:65536,lifetime_ms:3600000}});
    else if (route === 'tasks/overview') {
      if (taskOverviewDenied) {
        status = 403;
        raw = JSON.stringify({state:'blocked',code:'permission_denied',message:'Denied.',
          action_required:'Review your access.',correlation_id:'cor_test'});
      } else raw = JSON.stringify({
        assigned: {total: 1, items: [{occurrence_id: 'work-1', title: 'Wipe table', state: 'assigned'}]},
        unclaimed: {total: 0, items: []},
        due_today: {total: 0, items: []},
        overdue: {total: 0, items: []},
        upcoming_maintenance: {total: 0, items: []},
      });
    }
    else if (route === 'inventory/barcode?barcode=00036000291452') raw = JSON.stringify({
      barcode:'00036000291452',may_manage:true,association:null,product:null,
    });
    else if (route === 'inventory/stock-attention') raw = JSON.stringify({total:0,items:[]});
    else if (route === 'inventory/shopping-attention') raw = JSON.stringify(shoppingItemPresent
      ? {total:1,items:[shoppingItem]} : {total:0,items:[]});
    else if (route === 'family/overview') raw = JSON.stringify(timing ? timing.overview() : {
      period:{start:'2026-05-25',end:'2026-06-01'}, earned_minor:125,completed_count:3});
    else if (route==='tasks/access') raw=JSON.stringify({household_id:'home',member_id:memberId,can_create:automationTaskCreate,can_review_schedule:canReview,
      can_manage_points:canManagePoints,can_record_for_others:canManagePoints});
    else if (route === 'family/allocation' || route.startsWith('family/allocation?')) raw = JSON.stringify({household:null,override:null});
    else if (route === 'family/rewards/commands' && init.method === 'POST') {
      const payload = JSON.parse(String(init.body));
      raw = JSON.stringify({state:'committed',archived_by:null,operation_id:'reward-policy',created_at:100,
        result:{enabled:payload.enabled,revision:payload.expected_revision+1},message:'Saved.',action_required:'Review.'});
    }
    else if (route === 'inventory/commands' && init.method === 'POST') {
      const {name, base_unit} = JSON.parse(String(init.body));
      raw = JSON.stringify({state:'committed',archived_by:null,operation_id:'product-operation',created_at:100,
        result:{product_id:'product',name,base_unit},message:'Saved.',action_required:'Review.'});
    }
    else if (route.startsWith('inventory/products/product/movements?')) raw = JSON.stringify({
      product_id:'product', product_name:'Salt', base_unit:'gram', movements:[],
      next_cursor:route.includes('cursor=')?null:'older', total:{recorded:'0',reserved:'0',available:'0'},
      locations:[{location_id:'pantry',name:null,archived:false,stock:{recorded:'0',reserved:'0',available:'0'}}],
    });
    else if (route.startsWith('inventory/purchases/purchase/receipts?')) raw = JSON.stringify({
      purchase:{purchase_id:'purchase',product_id:null,name:'Apples',base_unit:'piece',purchased:'2',
        received:'0',remaining:'2',pending_stock:'0',cancelled:'0',revision:'1',member_id:'member',author_alias:null,created_at:'100'},
      receipts:[], cancellation:null, next_cursor:route.includes('cursor=')?null:'older-receipts',
    });
    else if (route.startsWith('inventory/purchases?')) raw = JSON.stringify({
      purchases:[], next_cursor:route.includes('cursor=')?null:'older-purchases',
    });
    else if (route.startsWith('inventory/purchase-sessions?')) raw = JSON.stringify({
      sessions:[],next_cursor:route.includes('cursor=')?null:'older-sessions',
    });
    else if (route === 'inventory/purchase-sessions/session') {
      const session = {session_id:'session',member_id:'member',author_alias:null,created_at:'100'};
      const item = {purchase_id:'a',product_id:null,name:'Apples',base_unit:'piece',purchased:'2',
        received:'0',remaining:'2',pending_stock:'0',cancelled:'0',revision:'1',member_id:'member',author_alias:null,created_at:'100'};
      raw = JSON.stringify({session,items:[item,{...item,purchase_id:'b',name:'Bread'}]});
    }
    else if (route.startsWith('inventory/shopping-lists?') || route === 'inventory/shopping-lists/default') {
      const current = {list_id:'default',label:'General',created_at:'0',revision:'1',is_default:true};
      raw = JSON.stringify(route.startsWith('inventory/shopping-lists?')
        ? {default:current,lists:[current],can_manage:true,next_cursor:null} : current);
    }
    else if (route.startsWith('inventory/shopping-list/product/sources/annotated?')) raw = JSON.stringify({
      item:{product_id:'product',extra_id:null,name:'Salt',base_unit:'gram',pantry:'0',
        tasks:'0',manual:'0',total:'0',attribution:null},
      sources:[],next_cursor:route.includes('cursor=')?null:'more-sources',
    });
    else if (route.startsWith('inventory/shopping-list/annotated?')) raw = JSON.stringify({
      items:shoppingItemPresent && route.includes('cursor=')
        ? [{item:{...shoppingItem,pantry:'1.000001',tasks:'0',manual:'0',attribution:null},annotation:null}] : [],
      next_cursor:route.includes('cursor=')?null:'more-list',
    });
    else if (route.startsWith('inventory?')) raw = JSON.stringify({location_id:'pantry', may_manage:true, may_shop:true, may_request:true, products:[],
      next_cursor:route.includes('cursor=')?null:'inventory-next', locations:[]});
    else if (route.startsWith('family/rewards?')) raw = JSON.stringify({
      enabled:false,revision:0,may_manage:canManagePoints,balance:{posted_minor:0,reserved_minor:0},
      catalog:[],requests:[],next_cursor:null,
    });
    else if (route.startsWith('family?')) {
      const query = new URLSearchParams(route.split('?')[1]);
      raw = JSON.stringify({period:{start:query.get('start'),end:query.get('end')},time_zone:'UTC',
        posted_minor:0,available_minor:0,reserved_minor:0,spent_in_period_minor:0,spending_count:0,spending:[],earned_minor:0,pending_verification_minor:0,pending_posting_minor:0,
        completed_count:0,tracked_count:0,elapsed_ms:0,pending_count:0,pending:[],history:[],next_cursor:query.has('cursor')?null:'family-next'});
    }
    else if (route.startsWith('tasks/calendar?')) {
      const query=new URLSearchParams(route.split('?')[1]);
      raw=JSON.stringify({period:{start:query.get('start'),end:query.get('end')},time_zone:'UTC',
        entries:[],count:0,occurrence_count:0,next_cursor:query.has('cursor')?null:'next-page',pending:false});
    }
    else if (route.startsWith('tasks/occurrences?')) raw=JSON.stringify({items:[],next_cursor:null});
    else if (route==='administration/preferences') raw=JSON.stringify(preferences());
    else if (route==='administration/roster') raw=JSON.stringify({directory_state:'available',members:[{
      member:{...originalAccess.member,member_id:memberId},presentation:presentation(),metadata:{state:'available',name:'Verified owner',avatar_state:'unavailable'}}]});
    else if (route==='administration/directory') raw=JSON.stringify({state:'available',profiles:[{ha_user_id:originalAccess.member.ha_user_id,name:'Verified owner'}]});
    else if (route==='administration/members/'+memberId+'/presentation') raw=JSON.stringify(presentation());
    else if (route==='policy') raw=JSON.stringify({household_id:'home',revision:1,mapping:{mode:'all_ha_administrators',target_ha_user_id:null},adjustments:[]});
    else if (init.method === 'POST') {postRequests++; phase = route === 'household' ? 'active' : 'pending'; raw = route === 'household' ? wire.setup : wire.enrollment;}
    else raw = household;
    const response = new Response(raw, {status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});
    Object.defineProperty(response, 'url', {value: wire.endpoint.origin + path}); return response;
  });
  const events = new EventTarget();
  const page: EntryPage = {document, location: {href: wire.endpoint.origin + wire.endpoint.applicationBase,
    assign: url => {navigation.push(String(url));}, reload: vi.fn()}, navigator: {language: locale},
    crypto, performance: timing ? {now: timing.elapsed} : performance, fetch, sessionStorage: {getItem: key => values.get(key) ?? null,
      setItem: (key, value) => {values.set(key, value);}, removeItem: key => {values.delete(key);}},
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events), setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window)};
  const open = async () => {const mounted = mountEntry(page); dispose.push(mounted.dispose); await mounted.ready;
    const app = root.querySelector<DomusApp>('domus-app')!; await app?.updateComplete; return {mounted, app};};
  return {root, data, page, open, values, navigation, fetch, events, postRequests: () => postRequests,
    dailyLoseReply: () => {dailyLoseReply = true;},
    automationTaskCreate: (allowed: boolean) => {automationTaskCreate = allowed; memberRevision++;},
    denyTaskOverview: () => {taskOverviewDenied = true;},
    shoppingItem: (present: boolean) => {shoppingItemPresent = present;},
    putRequests:()=>putRequests,preferences:(locale:'en'|'es'|null,revision=1)=>{preferenceLocale=locale;preferenceRevision=revision;},
    accessRevisions:(member: number, policy: number) => {memberRevision=member; policyRevision=policy;},
    member:(value:string)=>{memberId=value;},preferencesReadable:(value:boolean)=>{preferencesReadable=value;},
    phase: (value: string) => {phase = value;}};
}
test.each(['native','standalone'] as const)('metadata %s composition keeps one original across an explicit missing-result retry', async mode => {
  const f = fixture(mode); f.phase('active'); f.page.location.href += '#inventory';
  const original = f.fetch.getMockImplementation()!, posts: {key:string|null; body:unknown}[] = [];
  let brand = '', revision = '0', originals = 0;
  const reply = (path:string, value:unknown, status=200) => {
    const response = new Response(JSON.stringify(value), {status, headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
    Object.defineProperty(response, 'url', {value:corpus[mode].endpoint.origin+path}); return response;
  };
  f.fetch.mockImplementation(async (path, init) => {
    if (path.endsWith('/inventory/products/product/metadata')) return reply(path, {
      product_id:'product',product_name:'Salt',may_manage:true,brand,description:'',revision,
    });
    if (path.includes('/inventory/requests/inventory.update-product-metadata/')) {
      originals++; return reply(path, {state:'blocked',code:'operation_missing',message:'Not recorded',
        action_required:'Check original request',correlation_id:'cor_metadata'},404);
    }
    if (path.endsWith('/inventory/commands') && init.method === 'POST') {
      const body = JSON.parse(String(init.body));
      posts.push({key:new Headers(init.headers).get('Idempotency-Key'),body});
      if (posts.length === 1) throw new Error('lost reply');
      brand=body.changes.brand; revision='1';
      return reply(path,{state:'committed',archived_by:null,operation_id:'metadata-original',created_at:100,
        result:{product_id:'product',brand,description:'',revision},message:'Saved',action_required:'Review current details'});
    }
    return original(path,init);
  });
  const {app} = await f.open();
  await vi.waitFor(() => expect(app.inventory?.report?.mayManage).toBe(true));
  const emit = (detail:unknown) => app.dispatchEvent(new CustomEvent('domus-inventory-intent',{detail,bubbles:true,composed:true}));
  emit({type:'retry-original'}); emit({type:'metadata',productId:'product'});
  await vi.waitFor(() => expect(app.inventory?.metadata?.current?.revision).toBe('0'));
  emit({type:'close-metadata'}); expect(app.inventory?.metadata).toBeNull();
  emit({type:'metadata',productId:'product'});
  await vi.waitFor(() => expect(app.inventory?.metadata?.current?.revision).toBe('0'));
  const command={action:'inventory.update-product-metadata',product_id:'product',expected_revision:'0',changes:{brand:'Brand'}};
  emit({type:'submit',command});
  await vi.waitFor(() => expect(app.inventory).toMatchObject({pending:true,busy:false,notice:'uncertain'}));
  const frozen = f.values.get(INVENTORY_JOURNAL_KEY)!;
  emit({type:'recover'});
  await vi.waitFor(() => expect(app.inventory?.originalMissing).toBe(true));
  expect(posts).toHaveLength(1); expect(originals).toBe(1);
  expect(f.values.get(INVENTORY_JOURNAL_KEY)).toBe(frozen);
  emit({type:'retry-original'});
  await vi.waitFor(() => expect(app.inventory?.pending).toBe(false));
  await vi.waitFor(() => expect(app.inventory?.metadata?.current?.brand).toBe('Brand'));
  expect(posts).toHaveLength(2); expect(posts[1]).toEqual(posts[0]);
  expect(posts[0].body).toEqual(command); expect(f.values.has(INVENTORY_JOURNAL_KEY)).toBe(false);
  expect(decodeInventoryIntent({type:'metadata',productId:'../outside'})).toBeNull();
  expect(decodeInventoryIntent({type:'close-metadata',productId:'forged'})).toBeNull();
  expect(decodeInventoryIntent({type:'retry-original',key:'replacement'})).toBeNull();
});

test.each(['native','standalone'] as const)('metadata %s original requests retire when the verified member changes', async mode => {
  const f = fixture(mode); f.phase('active'); f.page.location.href += '#inventory';
  f.values.set('unrelated-owner-state','keep');
  const original = f.fetch.getMockImplementation()!;
  f.fetch.mockImplementation(async (path,init) => {
    if (path.endsWith('/inventory/commands') && init.method === 'POST') throw new Error('lost reply');
    return original(path,init);
  });
  const {app} = await f.open(); await vi.waitFor(() => expect(app.inventory?.report?.mayManage).toBe(true));
  const emit = (detail:unknown) => app.dispatchEvent(new CustomEvent('domus-inventory-intent',{detail,bubbles:true,composed:true}));
  emit({type:'submit',command:{action:'inventory.update-product-metadata',product_id:'product',
    expected_revision:'0',changes:{description:'Private former member draft'}}});
  await vi.waitFor(() => expect(app.inventory).toMatchObject({pending:true,busy:false,notice:'uncertain'}));
  expect(f.values.has(INVENTORY_JOURNAL_KEY)).toBe(true);
  f.member('replacement'); administrationIntent(app,{type:'refresh'});
  await vi.waitFor(() => expect(app.administration?.access?.member?.memberId).toBe('replacement'));
  await vi.waitFor(() => expect(app.inventory?.report?.mayManage).toBe(true));
  expect(app.inventory?.pending).toBe(false); expect(app.inventory?.metadata).toBeUndefined();
  expect(f.values.has(INVENTORY_JOURNAL_KEY)).toBe(false);
  const start=f.fetch.mock.calls.length; emit({type:'recover'}); emit({type:'retry-original'}); await Promise.resolve();
  expect(f.fetch.mock.calls.slice(start).some(([path,init]) => path.includes('/inventory/requests/') || init.method === 'POST')).toBe(false);
  expect(f.values.get('unrelated-owner-state')).toBe('keep');
});

function intent(app: DomusApp, detail: unknown) {app.dispatchEvent(new CustomEvent('domus-intent', {detail, bubbles: true, composed: true}));}
function administrationIntent(app:DomusApp,detail:unknown){app.dispatchEvent(new CustomEvent('domus-administration-intent',{detail,bubbles:true,composed:true}));}

test.each(['en', 'es'] as const)('standalone recovery in %s remains unverified until deliberate navigation', async locale => {
  const f = fixture('standalone', locale); f.page.location.href += '#sign-in-recovery';
  f.values.set('unrelated', 'keep');
  f.fetch.mockImplementation(async path => {
    const response = new Response(JSON.stringify({state:'blocked',code:'session_required',message:'Sign in.',
      action_required:'Sign in again.',correlation_id:'cor_sign_in'}),
    {status:401,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
    Object.defineProperty(response,'url',{value:corpus.standalone.endpoint.origin+path}); return response;
  });
  const {app} = await f.open();
  expect(app.shadowRoot!.querySelector('h1')!.textContent).toBe(locale === 'en'
    ? 'Sign-in was not completed' : 'No se ha completado el inicio de sesión');
  expect(app.view?.session).toBeNull(); expect(app.view?.decision?.state).toBe('authentication_required');
  expect(f.fetch.mock.calls.map(([path])=>path)).toEqual(['/api/v1/session']);
  expect(f.navigation).toEqual([]); expect(f.values.get('unrelated')).toBe('keep');
  const proof = app.view;
  f.page.location.href = f.page.location.href.split('#')[0] + '#sign-in-recovery?return=https://foreign.invalid/';
  f.events.dispatchEvent(new Event('hashchange')); await app.updateComplete;
  expect(app.shadowRoot!.querySelector('h1')!.textContent).toBe(locale === 'en' ? 'Verify your access' : 'Verifica tu acceso');
  expect(app.shadowRoot!.textContent).not.toContain('foreign.invalid');
  expect(app.view).toBe(proof); expect(f.fetch).toHaveBeenCalledTimes(1); expect(f.navigation).toEqual([]);
  intent(app,{type:'sign_in'}); expect(f.navigation).toEqual(['/api/v1/auth/start']);
});

test.each(['native','standalone'] as const)('%s public sign-in marker cannot replace verified proof or navigate', async mode => {
  const f = fixture(mode); f.phase('active'); f.page.location.href += '#sign-in-recovery';
  const {app} = await f.open();
  expect(app.view?.decision?.state).toBe('active'); expect(app.view?.session).not.toBeNull();
  expect(app.view?.household?.name).toBe('Home 🏠');
  expect(app.shadowRoot!.querySelector('h1')!.textContent).toBe('Your household');
  expect(f.navigation).toEqual([]); expect(f.postRequests()).toBe(0); expect(f.putRequests()).toBe(0);
});

function holdNavigationTimers(page: EntryPage) {
  const schedule = page.setTimeout.bind(page), clear = page.clearTimeout.bind(page);
  const ticks: {id:number; run:() => void}[] = [], cancelled: number[] = [];
  let sequence = 0;
  page.setTimeout = (run, delay) => {
    if (delay !== 0) return schedule(run, delay);
    const id = --sequence; ticks.push({id, run}); return id;
  };
  // Keep canceled callbacks available to exercise a late delivery by the host.
  page.clearTimeout = id => {if (id < 0) cancelled.push(id); else clear(id);};
  return {ticks, cancelled};
}

test.each(['native','standalone'] as const)('HADB-03: %s document mounts the actual administration widget with current independently verified facts',async mode=>{
  const f=fixture(mode);f.phase('active');const {app}=await f.open();
  expect(app.administration?.preferences?.memberId).toBe('identity-1');
  const widget=app.shadowRoot!.querySelector<DomusAdministration>('domus-administration')!;await widget.updateComplete;
  expect(widget.view).toEqual(app.administration);expect(widget.shadowRoot!.textContent).toContain('Verified owner');expect(f.putRequests()).toBe(0);
});
test('household-browser-C18: saved locale wins, a temporary language stays local, and both higher and restored lower revisions reapply current preferences',async()=>{
  const f=fixture('standalone','en-GB');f.phase('active');f.preferences('es',4);const {app}=await f.open();
  expect(app.language).toBe('es');expect(document.documentElement.lang).toBe('es');
  intent(app,{type:'language',language:'en'});administrationIntent(app,{type:'refresh'});
  await vi.waitFor(()=>expect(app.view?.busy).toBe(false));expect(app.language).toBe('en');expect(f.putRequests()).toBe(0);
  f.preferences('es',5);administrationIntent(app,{type:'refresh'});await vi.waitFor(()=>expect(app.language).toBe('es'));
  f.preferences('en',1);administrationIntent(app,{type:'refresh'});await vi.waitFor(()=>expect(app.language).toBe('en'));
  expect(f.putRequests()).toBe(0);
});
test('household-browser-C18: unavailable own preferences use browser fallback and the same saved revision applies again when readable',async()=>{
  const f=fixture();f.phase('active');f.preferences('es',3);const {app}=await f.open();expect(app.language).toBe('es');
  f.preferencesReadable(false);administrationIntent(app,{type:'refresh'});await vi.waitFor(()=>expect(app.language).toBe('en'));
  f.preferencesReadable(true);administrationIntent(app,{type:'refresh'});await vi.waitFor(()=>expect(app.language).toBe('es'));
});
test('household-browser-C13: replacing the same-HA member clears the prior temporary language and private preference scope',async()=>{
  const f=fixture();f.phase('active');const {app}=await f.open();intent(app,{type:'language',language:'es'});
  f.member('replacement');administrationIntent(app,{type:'refresh'});
  await vi.waitFor(()=>expect(app.administration?.preferences?.memberId).toBe('replacement'));
  expect(app.language).toBe('en');expect(document.documentElement.lang).toBe('en');expect(f.putRequests()).toBe(0);
});
test.each([null,{},[],{type:'other'},{type:'refresh',url:'https://foreign.invalid'},
  {type:'submit',command:{action:'member.preferences.update',payload:{expected_revision:'1',locale:'es',routine_participation_summaries:true}},actor:'forged'},
  {type:'submit',command:{action:'member.preferences.update',payload:{expected_revision:'1',locale:'es',routine_participation_summaries:true,member_id:'forged'}}},
  {type:'recover',key:'../other'},{type:'dismiss',key:''}])('household-browser-C15: closed administration intent %j cannot select a principal or route',value=>{
    expect(decodeAdministrationIntent(value)).toBeNull();
});
test('HADB-03: valid administration intents retain the exact immutable command and have no principal selector',()=>{
  const command={action:'member.preferences.update',payload:{expected_revision:'9007199254740993',locale:null,routine_participation_summaries:false}};
  expect(decodeAdministrationIntent({type:'submit',command})).toEqual({type:'submit',command});
  expect(decodeAdministrationIntent({type:'recover',key:'original'})).toEqual({type:'recover',key:'original'});
  expect(decodeAdministrationIntent({type:'dismiss',key:'original'})).toEqual({type:'dismiss',key:'original'});
  expect(decodeAdministrationIntent({type:'refresh'})).toEqual({type:'refresh'});
});
test('HADB-03: a real mounted preference form reaches the protected HTTP adapter once and applies only freshly read saved locale',async()=>{
  const f=fixture();f.phase('active');const {app}=await f.open(),widget=app.shadowRoot!.querySelector<DomusAdministration>('domus-administration')!;
  await widget.updateComplete;const button=(name:string)=>[...widget.shadowRoot!.querySelectorAll('button')].find(value=>value.textContent?.trim()===name)!;
  button('Edit preferences').click();await widget.updateComplete;const select=widget.shadowRoot!.querySelector('select')!;
  select.value='es';select.dispatchEvent(new Event('change',{bubbles:true}));await widget.updateComplete;
  button('Review changes').click();await widget.updateComplete;expect(f.putRequests()).toBe(0);button('Save changes').click();
  await vi.waitFor(()=>{expect(f.putRequests()).toBe(1);expect(app.administration?.preferences?.locale).toBe('es');expect(app.view?.busy).toBe(false);});
  expect(app.language).toBe('es');expect(document.documentElement.lang).toBe('es');
  const mutation=f.fetch.mock.calls.find(([,init])=>init.method==='PUT')!;
  expect(mutation[0]).toBe('/api/v1/administration/preferences');
  expect(JSON.parse(mutation[1].body as string)).toEqual({expected_revision:1,locale:'es',routine_participation_summaries:true});
});
test('household-browser-C17: an explicit onboarding language survives a proof tick and first membership without saving a preference',async()=>{
  const f=fixture();let tick!:()=>void;f.page.setTimeout=callback=>{tick=callback;return 1;};f.page.clearTimeout=()=>{};
  const {app}=await f.open();intent(app,{type:'language',language:'es'});tick();expect(app.language).toBe('es');
  intent(app,{type:'setup',name:'Home',timeZone:'UTC'});
  await vi.waitFor(()=>expect(app.administration?.preferences?.memberId).toBe('identity-1'));
  expect(app.language).toBe('es');expect(app.administration?.preferences?.locale).toBeNull();expect(f.putRequests()).toBe(0);
});

test.each(['native','standalone'] as const)('%s page wires the owned view to actual controller/adapters without automatic mutation', async deployment => {
  const f = fixture(deployment, 'es-ES'), {app} = await f.open();
  expect(app.deployment).toBe(deployment); expect(app.language).toBe('es');
  expect(document.documentElement.lang).toBe('es'); expect(f.page.litNonce).toBe('a'.repeat(32));
  expect(app.view?.decision?.action).toBe('create_household'); expect(f.postRequests()).toBe(0);
  expect(f.fetch.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true);
  intent(app, {type: 'setup', name: 'Maple House', timeZone: 'UTC'});
  await vi.waitFor(() => {expect(app.view?.household?.name).toBe('Home 🏠');});
  expect(f.postRequests()).toBe(1); expect(JSON.parse(f.values.get(ENTRY_JOURNAL_KEY)!).records[0].stage).toBe('committed');
});
test('deliberate enrollment, refresh, original-request recovery and dismissal route through the controller', async () => {
  const f = fixture(); f.phase('eligible'); const {app} = await f.open();
  intent(app, {type: 'request_membership'}); await vi.waitFor(() => {expect(app.view?.decision?.state).toBe('pending');});
  const key = app.view!.journal!.records[0].key;
  intent(app, {type: 'refresh'}); await vi.waitFor(() => {expect(app.view?.phase).toBe('ready');});
  intent(app, {type: 'recover', key}); await vi.waitFor(() => {expect(f.postRequests()).toBe(2);});
  await vi.waitFor(() => {expect(app.view?.busy).toBe(false);});
  intent(app, {type: 'dismiss', key}); await vi.waitFor(() => {expect(app.view?.journal?.records).toEqual([]);});
});
test('language is presentation-only, and navigation has only fixed reviewed destinations', async () => {
  const f = fixture(), {app} = await f.open(); const calls = f.fetch.mock.calls.length;
  intent(app, {type: 'language', language: 'es'}); expect(app.language).toBe('es'); expect(document.documentElement.lang).toBe('es');
  expect(f.fetch).toHaveBeenCalledTimes(calls); intent(app, {type: 'sign_in'}); intent(app, {type: 'reopen'});
  expect(f.navigation).toEqual(['/api/v1/auth/start','/']);
});
test('logout closes local access and keeps explicit deployment-specific reentry available', async () => {
  const f = fixture(), {app} = await f.open();
  f.values.set(REWARD_JOURNAL_KEY, 'private pending reward');
  f.values.set(ALLOCATION_JOURNAL_KEY, 'private pending policy');
  f.values.set(CALENDAR_JOURNAL_KEY, 'private pending preference');
  f.values.set(RECURRENCE_JOURNAL_KEY, 'private pending schedule change');
  intent(app, {type: 'logout'});
  await vi.waitFor(() => {
    expect(app.view?.notice).toBe('signed_out');
    expect(f.values.has(REWARD_JOURNAL_KEY)).toBe(false);
    expect(f.values.has(ALLOCATION_JOURNAL_KEY)).toBe(false);
    expect(f.values.has(CALENDAR_JOURNAL_KEY)).toBe(false);
    expect(f.values.has(RECURRENCE_JOURNAL_KEY)).toBe(false);
  });
  expect(f.values.has(ENTRY_JOURNAL_KEY)).toBe(false); intent(app, {type: 'sign_in'});
  expect(f.navigation).toEqual(['/api/v1/auth/start']);
});
test('detaching the owned component retires reads, events and future commands', async () => {
  const f = fixture(), {app, mounted} = await f.open(); app.remove(); const calls = f.fetch.mock.calls.length;
  intent(app, {type: 'setup', name: 'Home', timeZone: 'UTC'}); await Promise.resolve(); mounted.dispose();
  expect(app.view?.phase).toBe('closed'); expect(f.fetch).toHaveBeenCalledTimes(calls);
});
test('only intents from the actual owned component are accepted', async () => {
  const f = fixture(), {app} = await f.open(), child = document.createElement('span'); app.append(child);
  child.dispatchEvent(new CustomEvent('domus-intent', {detail: {type: 'setup', name: 'Foreign', timeZone: 'UTC'}, bubbles: true}));
  app.dispatchEvent(new Event('domus-intent')); intent(app, {type: 'setup', name: 42, timeZone: 'UTC'});
  expect(f.postRequests()).toBe(0);
});
test.each(['missing-data','duplicate-data','wrong-type','bad-json','wrong-location','missing-root'] as const)(
  '%s yields an owned safe fallback without reading storage or sending API requests', async failure => {
    const f = fixture();
    if (failure === 'missing-data') f.data.remove();
    if (failure === 'duplicate-data') {const extra = f.data.cloneNode(true) as Element; document.head.append(extra); nodes.push(extra);}
    if (failure === 'wrong-type') f.data.type = 'text/javascript';
    if (failure === 'bad-json') f.data.textContent = 'Private raw malformed data';
    if (failure === 'wrong-location') f.page.location.href = 'https://domus.example/wrong';
    if (failure === 'missing-root') f.root.remove();
    const mounted = mountEntry(f.page); dispose.push(mounted.dispose); await mounted.ready;
    const error = document.querySelector('#domus-entry-error')!;
    expect(error.textContent).toContain('Household status unavailable'); expect(error.textContent).not.toContain('Private raw');
    expect(f.fetch).not.toHaveBeenCalled(); error.querySelector('button')!.click(); expect(f.page.location.reload).toHaveBeenCalledOnce();
  });
test('unavailable storage and navigation failures never get another endpoint or implicit command', async () => {
  const f = fixture(); Object.defineProperty(f.page, 'sessionStorage', {get: () => {throw new Error('Private provider');}});
  const {app} = await f.open(); expect(app.view?.notice).toBe('journal_unavailable');
  f.page.location.assign = () => {throw new Error('Private navigation error');}; intent(app, {type: 'sign_in'});
  await vi.waitFor(() => {expect(document.querySelector('#domus-entry-error')).not.toBeNull();}); expect(f.postRequests()).toBe(0);
});
test('initial scheduling refusal has an owned fallback and a refused reload stays explicitly disabled', async () => {
  const f = fixture(); f.page.setTimeout = () => {throw new Error('Private timer failure');};
  f.page.location.reload = () => {throw new Error('Private reload failure');};
  const mounted = mountEntry(f.page); dispose.push(mounted.dispose); await mounted.ready;
  const error = document.querySelector('#domus-entry-error')!, button = error.querySelector('button')!;
  button.click(); expect(button.disabled).toBe(true); expect(error.textContent).not.toContain('Private');
});
test('later scheduling refusal replaces closed controls with an actual reload fallback', async () => {
  const f = fixture(); let tick!: () => void;
  f.page.setTimeout = callback => {tick = callback; return 1;}; f.page.clearTimeout = () => {};
  const {app} = await f.open(); f.page.setTimeout = () => {throw new Error('Private later timer failure');};
  expect(() => tick()).not.toThrow(); expect(app.isConnected).toBe(false);
  document.querySelector<HTMLButtonElement>('#domus-entry-error button')!.click();
  expect(f.page.location.reload).toHaveBeenCalledOnce(); expect(f.postRequests()).toBe(0);
});
test('replacing a page mount retires the previous generation and does not let its disposer remove the new one', async () => {
  const f = fixture(), first = await f.open(), second = await f.open(); first.mounted.dispose();
  expect(first.app.view?.phase).toBe('closed'); intent(second.app, {type: 'language', language: 'es'});
  expect(second.app.language).toBe('es');
});
test('ordinary pagehide disposes the page; a persisted hide remains owned for fresh runtime restoration', async () => {
  const f = fixture(), {app} = await f.open(); f.events.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
  f.events.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
  await vi.waitFor(() => {expect(app.view?.decision?.action).toBe('create_household');});
  f.events.dispatchEvent(new Event('pagehide')); const calls = f.fetch.mock.calls.length;
  intent(app, {type: 'refresh'}); expect(f.fetch).toHaveBeenCalledTimes(calls);
});
test.each([null, [], {}, {type: 'other'}, {type: 'refresh', url: 'https://foreign.invalid'},
  {type: 'setup', name: 'Home', timeZone: 'UTC', ha_user_id: 'forged'},
  {type: 'setup', name: {}, timeZone: 'UTC'}, {type: 'setup', name: 'Home', timeZone: false},
  {type: 'recover', key: '../new'}, {type: 'dismiss', key: ''}, {type: 'language', language: 'fr'},
])('untrusted DOM intent %s is discarded as a closed value', value => {expect(decodeIntent(value)).toBeNull();});
test('the actual module entrypoint starts safely and refuses the test runner location as a product root', async () => {
  const f = fixture(); await import('../src/composition/main');
  expect(document.querySelector('#domus-entry-error')).not.toBeNull(); expect(f.fetch).not.toHaveBeenCalled();
  const mounted = mountEntry(f.page); dispose.push(mounted.dispose); await mounted.ready;
});

test('HADB-02: owned administration events recover the actual original by protected GET and dismiss only after resolution',async()=>{
  const f=fixture();f.phase('active');const {app}=await f.open();administrationIntent(app,{type:'submit',command:{action:'member.preferences.update',
    payload:{expected_revision:'1',locale:'es',routine_participation_summaries:true}}});
  await vi.waitFor(()=>{expect(app.administration?.outcome).toMatchObject({kind:'receipt',stage:'committed'});expect(app.view?.busy).toBe(false);});
  const key=app.administration!.journal!.records[0].key,calls=f.fetch.mock.calls.length;
  administrationIntent(app,{type:'recover',key});await vi.waitFor(()=>{expect(f.fetch.mock.calls.slice(calls).some(([path,init])=>path.endsWith('/operations/profile-1')&&init.method==='GET')).toBe(true);expect(app.view?.busy).toBe(false);});
  expect(f.putRequests()).toBe(1);administrationIntent(app,{type:'dismiss',key});await vi.waitFor(()=>expect(app.administration?.journal?.records).toEqual([]));expect(f.putRequests()).toBe(1);
});
test('HADB-03: foreign and malformed administration events cannot drive the owned page',async()=>{
  const f=fixture();f.phase('active');const {app}=await f.open(),child=document.createElement('span');app.append(child);const before=f.fetch.mock.calls.length;
  child.dispatchEvent(new CustomEvent('domus-administration-intent',{detail:{type:'refresh'},bubbles:true}));
  administrationIntent(app,{type:'refresh',url:'https://foreign.invalid'});app.dispatchEvent(new Event('domus-administration-intent'));await Promise.resolve();
  expect(f.fetch).toHaveBeenCalledTimes(before);expect(f.putRequests()).toBe(0);
});
test('HADB-03: an exceptional owned administration event replaces controls with safe reload guidance',async()=>{
  const f=fixture();f.phase('active');const {app}=await f.open(),event=new Event('domus-administration-intent');
  Object.defineProperty(event,'detail',{get:()=>{throw new Error('Private malformed event source');}});app.dispatchEvent(event);
  await vi.waitFor(()=>expect(document.querySelector('#domus-entry-error')).not.toBeNull());
  expect(document.querySelector('#domus-entry-error')!.textContent).not.toContain('Private');expect(app.isConnected).toBe(false);expect(f.putRequests()).toBe(0);
});
test('household-browser-C18: temporary language persists while current own preferences are unavailable without saving them',async()=>{
  const f=fixture();f.phase('active');const {app}=await f.open();f.preferencesReadable(false);administrationIntent(app,{type:'refresh'});
  await vi.waitFor(()=>{expect(app.administration?.preferences).toBeNull();expect(app.view?.busy).toBe(false);});
  intent(app,{type:'language',language:'es'});administrationIntent(app,{type:'refresh'});await vi.waitFor(()=>expect(app.view?.busy).toBe(false));
  expect(app.language).toBe('es');expect(f.putRequests()).toBe(0);
});
test('household-browser-C18: a signed-out language choice has no identity or mutation side effect',async()=>{
  const f=fixture();const {app}=await f.open();intent(app,{type:'logout'});await vi.waitFor(()=>expect(app.view?.notice).toBe('signed_out'));
  const count=f.fetch.mock.calls.length;intent(app,{type:'language',language:'es'});expect(app.language).toBe('es');expect(f.fetch).toHaveBeenCalledTimes(count);expect(f.putRequests()).toBe(0);
});


test.each([null, {}, [], {type: 'future'}, {type: 'refresh', actor: 'forged'},
  {type:'materialHistory',more:'true'}, {type:'materialHistory',more:true,actor:'forged'},
  {type:'materialPlan',action:'future'}, {type:'materialPlan',action:'load',referenceId:'injected'},
  {type:'materialPlan',action:'edit',referenceId:'soap',input:1}, {type:'materialPlan',action:'edit',referenceId:'soap',input:'x'.repeat(65)},
  {type:'settleMaterial',occurrenceId:'work-1',intentId:'intent-1',cycleId:'cycle-1',revision:'1',quantity:'1'},
  {type:'settleMaterial',occurrenceId:'work-1',intentId:'../intent',cycleId:'cycle-1',revision:'1'},
  {type: 'create', title: 'Task', description: '', priority: 'normal', householdId: 'forged'},
  {type: 'refreshTemplate', actor: 'other'}, {type: 'updateTemplate', command: {}},
  {type: 'updateTemplate', command: {action: 'task.claim', occurrenceId: 'work', payload: {expected_revision: '1'}}},
  {type: 'create', title: 'Task', description: '', priority: 'normal', basePointsMinor: '225'},
  {type: 'assign', occurrenceId: 'work-1', revision: '1', assigneeIds: ['same', 'same']},
  {type: 'assign', occurrenceId: 'work-1', revision: '1', assigneeIds: ['../foreign']},
  {type: 'assign', occurrenceId: 'work-1', revision: '1', assigneeIds: [], householdId: 'foreign'},
  {type: 'transition', occurrenceId: 'work-1', revision: '1', target: 'completed', reason: ''},
  {type: 'transition', occurrenceId: 'work-1', revision: '1', target: 'blocked', reason: ''},
  {type: 'transition', occurrenceId: 'work-1', revision: '1', target: 'blocked', reason: 'Waiting', actor: 'other'},
  {type: 'transition', occurrenceId: '../work', revision: '1', target: 'blocked', reason: 'Waiting'},
  {type: 'transition', occurrenceId: 'work-1', revision: 1, target: 'blocked', reason: 'Waiting'},
  {type: 'create', title: 1, description: '', priority: 'normal'}, {type: 'create', title: 'Task', description: '', priority: 'future'},
  {type: 'complete', materialUsages: true}, {type: 'complete', materialUsages: [{line_id: 'line', quantity: '1.0'}]},
  {type: 'verify', decision: 'pending', reason: 'A'}, {type: 'reopen', reason: 1}, {type: 'select', occurrenceId: '../other'},
  {type: 'recover', key: ''}, {type:'createCategory', label:2}, {type:'renameCategory', categoryId:'garden', revision:'1', label:2}])('task event %# cannot select a principal, route or arbitrary command', value => {
    expect(decodeTaskIntent(value)).toBeNull();
});
test('closed task events preserve semantic user inputs and exact material quantities', () => {
  const inputs = [{type:'createCategory', label:'Garden'}, {type:'renameCategory', categoryId:'garden', revision:'9007199254740993', label:'Garden'},
    {type: 'refreshTemplate'}, {type: 'updateTemplate', command: {action: 'task.definition.update', definitionId: 'definition',
      payload: {expected_revision: '9007199254740993', title: 'Later', description: 'Exact\r\n', priority: 'high', tags: ['Kept'], state: 'paused'}}},
    {type:'materialHistory',more:false}, {type:'materialHistory',more:true},
    {type:'materialPlan',action:'load'}, {type:'materialPlan',action:'more'}, {type:'materialPlan',action:'clear'}, {type:'materialPlan',action:'add',referenceId:'soap'},
    {type:'materialPlan',action:'remove',referenceId:'soap'}, {type:'materialPlan',action:'edit',referenceId:'soap',input:'0,25'},
    {type:'settleMaterial',occurrenceId:'work-1',intentId:'intent-1',cycleId:'cycle-1',revision:'7'},
    {type:'settleMaterial',occurrenceId:'work-1',intentId:'intent-1',cycleId:'cycle-1',revision:'7',quantity:'0',reason:'Not used'},
    {type: 'assign', occurrenceId: 'work-1', revision: '9007199254740993', assigneeIds: ['member-1', 'peer']},
    {type: 'assign', occurrenceId: 'work-1', revision: '1', assigneeIds: []},
    {type: 'transition', occurrenceId: 'work-1', revision: '9007199254740993', target: 'blocked', reason: 'Waiting\n🧰'},
    {type: 'transition', occurrenceId: 'work-1', revision: '1', target: 'in_progress', reason: ''},
    {type: 'transition', occurrenceId: 'work-1', revision: '1', target: 'assigned', reason: ''},
    {type: 'transition', occurrenceId: 'work-1', revision: '1', target: 'available', reason: ''},
    {type:'archiveCategory', categoryId:'garden', revision:'9007199254740993'},
    {type:'create', title:'Clean', description:'', priority:'normal', categoryId:'garden'}, {type: 'refresh'}, {type: 'more'}, {type: 'claim'}, {type: 'select', occurrenceId: 'work-1'},
    {type: 'create', title: 'Clean', description: '', priority: 'normal', basePointsMinor: 0},
    {type: 'create', title: '  Clean 🧹  ', description: '', priority: 'high'}, {type: 'complete', materialUsages: null},
    {type: 'complete', materialUsages: [{line_id: 'line-1', quantity: '3.333333'}]},
    {type: 'verify', decision: 'approved', reason: ''}, {type: 'verify', decision: 'rejected', reason: 'Not done'},
    {type: 'reopen', reason: 'Repeat'}, {type: 'recover', key: 'original'}, {type: 'dismiss', key: 'original'}];
  for (const value of inputs) expect(decodeTaskIntent(value)).toEqual(value);
});
test('the mounted task surface routes only owned semantic intents to its application controller', async () => {
  const f = fixture(); f.phase('active'); const {app} = await f.open(); expect(app.tasks?.access?.memberId).toBe('identity-1');
  const spies = {create: vi.spyOn(TaskController.prototype, 'create').mockResolvedValue(undefined),
    refreshTemplate: vi.spyOn(TaskController.prototype, 'refreshTemplate').mockResolvedValue(undefined),
    updateTemplate: vi.spyOn(TaskController.prototype, 'updateTemplate').mockResolvedValue(undefined),
    materialHistory:vi.spyOn(TaskController.prototype,'materialHistory').mockResolvedValue(undefined),
    materialPlan: vi.spyOn(TaskController.prototype,'materialPlan').mockResolvedValue(undefined),
    settleMaterial: vi.spyOn(TaskController.prototype,'settleMaterial').mockResolvedValue(undefined),
    assign: vi.spyOn(TaskController.prototype, 'assign').mockResolvedValue(undefined),
    transition: vi.spyOn(TaskController.prototype, 'transition').mockResolvedValue(undefined),
    createCategory: vi.spyOn(TaskController.prototype, 'createCategory').mockResolvedValue(undefined),
    renameCategory: vi.spyOn(TaskController.prototype, 'renameCategory').mockResolvedValue(undefined),
    archiveCategory: vi.spyOn(TaskController.prototype, 'archiveCategory').mockResolvedValue(undefined),
    more: vi.spyOn(TaskController.prototype, 'more').mockResolvedValue(undefined), select: vi.spyOn(TaskController.prototype, 'select').mockResolvedValue(undefined),
    claim: vi.spyOn(TaskController.prototype, 'claim').mockResolvedValue(undefined), complete: vi.spyOn(TaskController.prototype, 'complete').mockResolvedValue(undefined),
    verify: vi.spyOn(TaskController.prototype, 'verify').mockResolvedValue(undefined), reopen: vi.spyOn(TaskController.prototype, 'reopen').mockResolvedValue(undefined),
    recover: vi.spyOn(TaskController.prototype, 'recover').mockResolvedValue(undefined), dismiss: vi.spyOn(TaskController.prototype, 'dismiss').mockResolvedValue(undefined),
    refresh: vi.spyOn(TaskController.prototype, 'refresh').mockResolvedValue(undefined)};
  const send = (detail: unknown, target: EventTarget = app) => target.dispatchEvent(new CustomEvent('domus-task-intent', {detail, bubbles: true, composed: true}));
  try {
    const child = document.createElement('span'); app.append(child); send({type: 'create', title: 'Other target', description: '', priority: 'normal'}, child);
    send({type: 'create', title: 'Forged actor', description: '', priority: 'normal', actor: 'other'}); await Promise.resolve(); expect(spies.create).not.toHaveBeenCalled();
    const review = {occurrenceId:'work-1',revision:'1',performerIds:['identity-1','other'],fingerprint:'c'.repeat(64)};
    const cases: readonly [unknown, keyof typeof spies, readonly unknown[]][] = [
      [{type: 'refreshTemplate'}, 'refreshTemplate', []],
      [{type: 'updateTemplate', command: {action: 'task.definition.update', definitionId: 'definition', payload: {
        expected_revision: '9007199254740993', title: 'Later', description: 'Exact\r\n', priority: 'high', tags: ['Kept'], state: 'paused'}}},
        'updateTemplate', [{action: 'task.definition.update', definitionId: 'definition', payload: {
          expected_revision: '9007199254740993', title: 'Later', description: 'Exact\r\n', priority: 'high', tags: ['Kept'], state: 'paused'}}]],
      [{type:'materialHistory',more:false},'materialHistory',[false]],
      [{type:'materialHistory',more:true},'materialHistory',[true]],
      [{type:'materialPlan',action:'load'},'materialPlan',['load']],
      [{type:'materialPlan',action:'more'},'materialPlan',['more']],
      [{type:'materialPlan',action:'clear'},'materialPlan',['clear','','']],
      [{type:'materialPlan',action:'add',referenceId:'soap'},'materialPlan',['add','soap','']],
      [{type:'materialPlan',action:'edit',referenceId:'soap',input:'0,25'},'materialPlan',['edit','soap','0,25']],
      [{type:'materialPlan',action:'remove',referenceId:'soap'},'materialPlan',['remove','soap','']],
      [{type:'settleMaterial',occurrenceId:'work-1',intentId:'intent-1',cycleId:'cycle-1',revision:'7'},'settleMaterial',['work-1','intent-1','cycle-1','7',undefined,undefined]],
      [{type:'settleMaterial',occurrenceId:'work-1',intentId:'intent-1',cycleId:'cycle-1',revision:'7',quantity:'0',reason:'Not used'},'settleMaterial',['work-1','intent-1','cycle-1','7','0','Not used']],
      [{type: 'assign', occurrenceId: 'work-1', revision: '9007199254740993', assigneeIds: ['identity-1', 'other']},
        'assign', ['work-1', '9007199254740993', ['identity-1', 'other']]],
      [{type: 'create', title: 'Clean', description: 'Wipe', priority: 'high'}, 'create', ['Clean', 'Wipe', 'high', undefined, undefined, undefined]],
      [{type: 'create', title: 'Clean', description: 'Wipe', priority: 'high',
        schedule: {kind: 'fixed', start: {kind: 'date', local: '2027-01-02'}, rrule: 'FREQ=WEEKLY'}},
      'create', ['Clean', 'Wipe', 'high', {kind: 'fixed', start: {kind: 'date', local: '2027-01-02'}, rrule: 'FREQ=WEEKLY'}, undefined, undefined]],
      [{type: 'create', title: 'Clean', description: 'Wipe', priority: 'high', basePointsMinor: 225},
        'create', ['Clean', 'Wipe', 'high', undefined, undefined, 225]],
      [{type:'createCategory', label:'Garden'}, 'createCategory', ['Garden']],
      [{type:'renameCategory', categoryId:'garden', revision:'1', label:'Garden'}, 'renameCategory', ['garden', '1', 'Garden']],
      [{type:'archiveCategory', categoryId:'garden', revision:'1'}, 'archiveCategory', ['garden', '1']],
      [{type: 'more'}, 'more', []], [{type: 'select', occurrenceId: 'work-1'}, 'select', ['work-1']], [{type: 'claim'}, 'claim', []],
      [{type: 'transition', occurrenceId: 'work-1', revision: '9007199254740993', target: 'blocked', reason: 'Waiting\n🧰'},
        'transition', ['work-1', '9007199254740993', 'blocked', 'Waiting\n🧰']],
      [{type: 'complete', materialUsages: null}, 'complete', [null]],
      [{type: 'complete', materialUsages: null, reviewed: review}, 'complete', [null, review]], [{type: 'verify', decision: 'approved', reason: ''}, 'verify', ['approved', '']],
      [{type: 'reopen', reason: 'Repeat'}, 'reopen', ['Repeat']], [{type: 'recover', key: 'original'}, 'recover', ['original']],
      [{type: 'dismiss', key: 'original'}, 'dismiss', ['original']], [{type: 'refresh'}, 'refresh', []],
    ];
    for (const [detail, method, args] of cases) {send(detail); await vi.waitFor(() => expect(app.view?.busy).toBe(false)); expect(spies[method]).toHaveBeenCalledWith(...args);}
    expect(f.putRequests()).toBe(0); expect(f.postRequests()).toBe(0);
  } finally {for (const spy of Object.values(spies)) spy.mockRestore();}
});
test('an unexpected task delegation failure closes the runtime and shows the bounded failure view', async () => {
  const f = fixture(); f.phase('active'); const {app} = await f.open();
  const spy = vi.spyOn(TaskController.prototype, 'create').mockRejectedValue(Error('private delegation fault'));
  try {app.dispatchEvent(new CustomEvent('domus-task-intent', {detail: {type: 'create', title: 'Clean', description: '', priority: 'normal'}}));
    await vi.waitFor(() => expect(document.querySelector('#domus-entry-error')).not.toBeNull());
    expect(document.querySelector('#domus-entry-error')!.textContent).not.toContain('private delegation fault');
  } finally {spy.mockRestore();}
});

test.each(['native', 'standalone'] as const)('Shopping is a direct %s destination with one retained Inventory owner', async mode => {
  const f = fixture(mode);
  const base = f.page.location.href;
  const navigate = (fragment: string) => {
    f.page.location.href = base + fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  f.phase('active');
  navigate('#shopping');
  const {app} = await f.open();
  await vi.waitFor(() => expect(app.inventory?.shoppingList?.cursor).toBe('more-list'));
  await app.updateComplete;
  expect(app.workspaceDestination).toBe('shopping');
  expect(app.shadowRoot!.querySelector('vyp-ha-tabs')!.state.selected).toBe('shopping');
  expect(app.shadowRoot!.activeElement?.id).toBe('shopping');
  const owner = app.inventory!.scope;
  const inventory = app.shadowRoot!.querySelector('domus-inventory');
  const shopping = app.shadowRoot!.querySelector('domus-shopping-workspace');
  expect(shopping).not.toBeNull();
  const catalogReads = () => f.fetch.mock.calls.filter(([path]) => path.includes('/api/v1/inventory?')).length;
  const initialReads = catalogReads();
  navigate('#inventory');
  await app.updateComplete;
  expect(app.inventory!.scope).toBe(owner);
  expect(app.inventory!.shoppingList?.cursor).toBe('more-list');
  navigate('#shopping');
  await app.updateComplete;
  expect(app.inventory!.scope).toBe(owner);
  expect(app.shadowRoot!.querySelector('domus-inventory')).toBe(inventory);
  expect(app.shadowRoot!.querySelector('domus-shopping-workspace')).toBe(shopping);
  expect(catalogReads()).toBe(initialReads);
  f.shoppingItem(true);
  navigate('#shopping/product:product');
  await vi.waitFor(() => expect(app.inventory?.shoppingFocus).toEqual({key:'product:product', found:true}));
  const shoppingList = shopping!.shadowRoot!.querySelector('domus-shopping')!.shadowRoot!.querySelector('domus-shopping-list')!;
  await vi.waitFor(() => expect(shoppingList.shadowRoot!.activeElement?.getAttribute('data-shopping-item')).toBe('product:product'));
  navigate('#inventory'); await app.updateComplete;
  navigate('#shopping/product:product');
  await vi.waitFor(() => expect(shoppingList.shadowRoot!.activeElement?.getAttribute('data-shopping-item')).toBe('product:product'));
  // Browser history can return before the first hashchange is delivered. Both
  // queued events then observe the final item URL while focus is still in tabs.
  const inventoryTab = app.shadowRoot!.querySelector('vyp-ha-tabs')!.shadowRoot!.querySelector<HTMLAnchorElement>('a[href="#inventory"]')!;
  inventoryTab.focus();
  f.events.dispatchEvent(new Event('hashchange')); f.events.dispatchEvent(new Event('hashchange'));
  await vi.waitFor(() => expect(shoppingList.shadowRoot!.activeElement?.getAttribute('data-shopping-item')).toBe('product:product'));
  expect(app.inventory!.scope).toBe(owner);
  expect(catalogReads()).toBe(initialReads);
  expect(f.fetch.mock.calls.filter(([path, init]) => path.endsWith('/inventory/commands') && init.method === 'POST')).toHaveLength(0);
  navigate('#shopping/product:../foreign');
  await app.updateComplete;
  expect(app.workspaceDestination).toBeNull();
  expect(app.inventory).toBeNull();
  expect(f.page.location.href).toBe(base + '#shopping/product:../foreign');
});

test.each([false, true])('a replacement member cannot recover the previous member\'s Shopping operation (cleanup failure: %s)', async cleanupFailure => {
  const f = fixture(); f.phase('active'); f.page.location.href += '#shopping';
  const {app} = await f.open();
  await vi.waitFor(() => expect(app.inventory?.report?.mayManage).toBe(true));
  const original = f.fetch.getMockImplementation()!;
  f.fetch.mockImplementation(async (path, init) => {
    if (path.endsWith('/inventory/commands') && init.method === 'POST') throw new Error('lost reply');
    return original(path, init);
  });
  app.dispatchEvent(new CustomEvent('domus-inventory-intent', {detail:{type:'submit', command:{
    action:'shopping.purchase', product_id:null, name:'Private first member purchase', quantity:'1',
  }}, bubbles:true, composed:true}));
  await vi.waitFor(() => expect(app.inventory).toMatchObject({pending:true, busy:false, notice:'uncertain'}));
  expect(f.values.has(INVENTORY_JOURNAL_KEY)).toBe(true);
  if (cleanupFailure) vi.spyOn(f.page.sessionStorage, 'removeItem').mockImplementation(() => {throw new Error('blocked storage');});
  f.member('replacement');
  administrationIntent(app, {type:'refresh'});
  if (cleanupFailure) {
    await vi.waitFor(() => expect(document.querySelector('#domus-entry-error')).not.toBeNull());
    expect(app.isConnected).toBe(false);
    expect(app.inventory).toBeNull();
    expect(f.values.has(INVENTORY_JOURNAL_KEY)).toBe(true);
  } else {
    await vi.waitFor(() => expect(app.administration?.access?.member?.memberId).toBe('replacement'));
    await vi.waitFor(() => expect(app.inventory?.report).toMatchObject({mayManage:true}));
    expect(app.inventory?.pending).toBe(false);
    expect(f.values.has(INVENTORY_JOURNAL_KEY)).toBe(false);
  }
  const start = f.fetch.mock.calls.length;
  app.dispatchEvent(new CustomEvent('domus-inventory-intent', {detail:{type:'recover'}, bubbles:true, composed:true}));
  await Promise.resolve();
  expect(f.fetch.mock.calls.slice(start).some(([path]) => path.includes('/inventory/requests/'))).toBe(false);
});

test.each(['same owner', 'replacement', 'legacy ownerless scope', 'failed retirement'] as const)(
  'a reloaded Shopping request validates its durable household/member owner: %s', async situation => {
  const f = fixture(); f.phase('active'); f.page.location.href += '#shopping'; f.values.set('fixture.unrelated','keep');
  const first = await f.open();
  await vi.waitFor(() => expect(first.app.inventory?.report?.mayManage).toBe(true));
  const original = f.fetch.getMockImplementation()!;
  f.fetch.mockImplementation(async (path, init) => {
    if (path.endsWith('/inventory/commands') && init.method === 'POST') throw new Error('lost reply');
    if (path.includes('/inventory/requests/')) {
      const reply = new Response(JSON.stringify({state:'blocked',code:'operation_missing',message:'No original effect.',
        action_required:'Check current access.',correlation_id:'cor_owner'}),
        {status:404,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
      Object.defineProperty(reply,'url',{value:corpus.standalone.endpoint.origin + path}); return reply;
    }
    return original(path,init);
  });
  first.app.dispatchEvent(new CustomEvent('domus-inventory-intent',{detail:{type:'submit',command:{
    action:'shopping.purchase',product_id:null,name:'Private original owner purchase',quantity:'1',
  }},bubbles:true,composed:true}));
  await vi.waitFor(() => expect(first.app.inventory).toMatchObject({pending:true,busy:false,notice:'uncertain'}));
  let packet = f.values.get(INVENTORY_JOURNAL_KEY)!;
  const request = JSON.parse(packet);
  first.mounted.dispose(); first.app.remove();
  if (situation === 'replacement' || situation === 'failed retirement') f.member('replacement');
  if (situation === 'legacy ownerless scope') {
    request.scope = JSON.stringify(JSON.parse(request.scope).slice(0,3));
    packet = JSON.stringify(request); f.values.set(INVENTORY_JOURNAL_KEY,packet);
  }
  if (situation === 'failed retirement') vi.spyOn(f.page.sessionStorage,'removeItem').mockImplementation(() => {throw new Error('blocked retirement');});
  const start = f.fetch.mock.calls.length, second = await f.open();
  await vi.waitFor(() => expect(second.app.inventory?.report?.mayManage).toBe(true));
  if (situation === 'same owner') {
    expect(second.app.inventory?.pending).toBe(true);
    expect(f.values.get(INVENTORY_JOURNAL_KEY)).toBe(packet);
  } else if (situation === 'failed retirement') {
    expect(second.app.inventory).toMatchObject({pending:true,notice:'unavailable'});
    expect(f.values.get(INVENTORY_JOURNAL_KEY)).toBe(packet);
  } else {
    expect(second.app.inventory?.pending).toBe(false);
    expect(f.values.has(INVENTORY_JOURNAL_KEY)).toBe(false);
  }
  second.app.dispatchEvent(new CustomEvent('domus-inventory-intent',{detail:{type:'recover'},bubbles:true,composed:true}));
  if (situation === 'same owner') {
    await vi.waitFor(() => expect(f.fetch.mock.calls.slice(start).filter(([,init])=>init.method==='POST')).toHaveLength(1));
    const recovery = f.fetch.mock.calls.slice(start).find(([path])=>path.includes('/inventory/requests/'))!;
    expect(recovery[0]).toContain('/shopping.purchase/'+request.key);
    const retry = f.fetch.mock.calls.slice(start).find(([,init])=>init.method==='POST')!;
    expect(new Headers(retry[1].headers).get('Idempotency-Key')).toBe(request.key);
    expect(JSON.parse(String(retry[1].body))).toEqual(request.command);
    expect(f.values.get(INVENTORY_JOURNAL_KEY)).toBe(packet);
  } else {
    await Promise.resolve();
    expect(f.fetch.mock.calls.slice(start).some(([path,init])=>path.includes('/inventory/requests/')||init.method==='POST')).toBe(false);
  }
  expect(f.values.get('fixture.unrelated')).toBe('keep');
});

test('a canceled Shopping navigation tick cannot consume its replacement or reread an already loaded list', async () => {
  const f = fixture(); f.phase('active');
  const clock = holdNavigationTimers(f.page), base = f.page.location.href;
  const navigate = (hash: string) => {f.page.location.href = base + hash; f.events.dispatchEvent(new Event('hashchange'));};
  navigate('#inventory'); const {app} = await f.open();
  await vi.waitFor(() => expect(app.inventory?.report).toMatchObject({mayManage:true}));
  const reads = () => f.fetch.mock.calls.filter(([path]) => path.includes('/inventory/shopping-list/annotated?')).length;
  navigate('#shopping'); const first = clock.ticks.shift()!;
  navigate('#inventory'); navigate('#shopping');
  const replacement = clock.ticks.shift()!;
  expect(clock.cancelled).toContain(first.id);
  first.run();
  expect(reads()).toBe(0);
  replacement.run();
  await vi.waitFor(() => expect(app.inventory?.shoppingList?.cursor).toBe('more-list'));
  expect(reads()).toBe(1);
  navigate('#inventory'); navigate('#shopping'); clock.ticks.shift()!.run();
  expect(reads()).toBe(1);
  replacement.run(); expect(reads()).toBe(1);
});

test.each(['busy', 'unavailable'] as const)('a queued Shopping item waits for an %s Inventory owner', async situation => {
  const f = fixture(); f.phase('active'); f.shoppingItem(true);
  const clock = holdNavigationTimers(f.page), base = f.page.location.href;
  f.page.location.href = base + '#inventory'; const {app} = await f.open();
  await vi.waitFor(() => expect(app.inventory?.report).toMatchObject({mayManage:true}));
  const original = f.fetch.getMockImplementation()!;
  let release!: () => void; const gate = new Promise<void>(done => {release = done;});
  f.fetch.mockImplementation(async (path, init) => {
    if (situation === 'busy' && path.endsWith('/inventory/commands') && init.method === 'POST') await gate;
    if (situation === 'unavailable' && path.includes('/api/v1/inventory?')) {await gate; throw new Error('catalog unavailable');}
    return original(path, init);
  });
  f.page.location.href = base + '#shopping/product:product'; f.events.dispatchEvent(new Event('hashchange'));
  const first = clock.ticks.shift()!;
  const detail = situation === 'busy' ? {type:'submit', command:{action:'inventory.register-product',name:'Salt',base_unit:'gram'}} : {type:'refresh'};
  app.dispatchEvent(new CustomEvent('domus-inventory-intent', {detail, bubbles:true, composed:true}));
  await vi.waitFor(() => expect(app.inventory?.busy).toBe(true));
  if (situation === 'busy') first.run();
  release();
  await vi.waitFor(() => expect(app.inventory?.busy).toBe(false));
  if (situation === 'unavailable') {
    await vi.waitFor(() => expect(app.inventory?.report).toBeNull());
    first.run();
    f.fetch.mockImplementation(original);
    app.dispatchEvent(new CustomEvent('domus-inventory-intent', {detail:{type:'refresh'}, bubbles:true, composed:true}));
    await vi.waitFor(() => expect(app.inventory?.report).toMatchObject({mayManage:true}));
    await vi.waitFor(() => expect(app.inventory?.busy).toBe(false));
  }
  expect(f.fetch.mock.calls.some(([path]) => path.includes('/inventory/shopping-list/annotated?'))).toBe(false);
  expect(clock.ticks).toHaveLength(1); clock.ticks.shift()!.run();
  await vi.waitFor(() => expect(app.inventory?.shoppingFocus).toEqual({key:'product:product',found:true}));
  expect(f.fetch.mock.calls.filter(([path, init]) => path.endsWith('/inventory/commands') && init.method === 'POST')).toHaveLength(situation === 'busy' ? 1 : 0);
});

test.each(['busy catalog','queued tick'] as const)('leaving Shopping retires its %s before Inventory can consume it', async situation => {
  const f = fixture(); f.phase('active'); f.shoppingItem(true);
  const clock = holdNavigationTimers(f.page), base = f.page.location.href;
  const navigate = (hash:string) => {f.page.location.href=base+hash;f.events.dispatchEvent(new Event('hashchange'));};
  const gate = Promise.withResolvers<void>(), original = f.fetch.getMockImplementation()!;
  let hiddenReads = 0, deny = true;
  f.fetch.mockImplementation(async (path,init) => {
    if (situation === 'busy catalog' && path.includes('/api/v1/inventory?')) await gate.promise;
    if (deny && path.includes('/inventory/shopping-list/')) {
      hiddenReads++;
      const reply=new Response(JSON.stringify({state:'blocked',code:'unavailable',message:'Unavailable.',
        action_required:'Refresh Shopping.',correlation_id:'cor_queued_shopping'}),
      {status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
      Object.defineProperty(reply,'url',{value:corpus.standalone.endpoint.origin+path});return reply;
    }
    return original(path,init);
  });
  navigate('#shopping/product:product');const {app}=await f.open();
  if (situation === 'busy catalog') await vi.waitFor(()=>expect(app.inventory?.busy).toBe(true));
  else await vi.waitFor(()=>expect(app.inventory?.report?.mayManage).toBe(true));
  navigate('#inventory');gate.resolve();
  await vi.waitFor(()=>expect(app.inventory?.busy).toBe(false));
  for (const tick of clock.ticks.splice(0)) tick.run();
  await vi.waitFor(()=>expect(app.inventory?.busy).toBe(false));
  expect(hiddenReads).toBe(0);expect(app.inventory?.report?.mayManage).toBe(true);
  expect(app.inventory?.notice).toBeNull();expect(f.postRequests()).toBe(0);
  deny=false;navigate('#shopping/product:product');clock.ticks.shift()!.run();
  await vi.waitFor(()=>expect(app.inventory?.shoppingFocus).toEqual({key:'product:product',found:true}));
});

test('Shopping obtains no catalog before the current household can be verified', async () => {
  const f = fixture(); f.phase('active'); f.page.location.href += '#shopping';
  const original = f.fetch.getMockImplementation()!;
  f.fetch.mockImplementation(async (path, init) => {
    if ((path.endsWith('/api/v1/household') || path.endsWith('/api/v1/administration/capabilities')) && init.method === 'GET') {
      const response = new Response(JSON.stringify({state:'blocked',code:'unavailable',message:'Unavailable.',action_required:'Retry.',correlation_id:'cor_home'}),
        {status:503, headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
      Object.defineProperty(response, 'url', {value:new URL(path, f.page.location.href).href}); return response;
    }
    return original(path, init);
  });
  const {app} = await f.open();
  expect(app.view?.household).toBeNull(); expect(app.inventory).toBeNull();
  expect(app.administration?.capabilities).toBeNull();
  expect(f.fetch.mock.calls.some(([path]) => path.includes('/api/v1/inventory?'))).toBe(false);
});

test.each(['inventory','shopping'] as const)('the verified %s workspace survives an unavailable household fact read', async destination => {
  const f = fixture(); f.phase('active'); f.page.location.href += '#'+destination;
  const original = f.fetch.getMockImplementation()!;
  f.fetch.mockImplementation(async (path, init) => {
    if (path.endsWith('/api/v1/household') && init.method === 'GET') {
      const reply = new Response(JSON.stringify({state:'blocked',code:'unavailable',message:'Unavailable.',
        action_required:'Retry current household facts.',correlation_id:'cor_partial_home'}),
        {status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
      Object.defineProperty(reply,'url',{value:new URL(path,f.page.location.href).href}); return reply;
    }
    return original(path,init);
  });
  const {app} = await f.open();
  expect(app.view).toMatchObject({phase:'ready',household:null,decision:{householdReadable:true}});
  expect(app.administration?.capabilities?.householdId).toBe('home');
  await vi.waitFor(() => expect(app.inventory?.report).toMatchObject({mayManage:true}));
  if (destination === 'shopping') await vi.waitFor(() => expect(app.inventory?.shoppingList?.cursor).toBe('more-list'));
  expect(f.fetch.mock.calls.some(([path])=>path.includes('/api/v1/inventory?'))).toBe(true);
  expect(f.fetch.mock.calls.some(([path,init])=>path.includes('/inventory/requests/')||init.method==='POST')).toBe(false);
});

test('a member replacement retires unsent Shopping text without changing unrelated browser state', async () => {
  const f = fixture(); f.phase('active'); f.page.location.href += '#shopping'; f.values.set('fixture.unrelated', 'keep');
  const {app} = await f.open();
  await vi.waitFor(() => expect(app.inventory?.shoppingList?.cursor).toBe('more-list'));
  const workspace = app.shadowRoot!.querySelector('domus-shopping-workspace')!;
  const oldShopping = workspace.shadowRoot!.querySelector('domus-shopping')!; await oldShopping.updateComplete;
  const oldList = oldShopping.shadowRoot!.querySelector('domus-shopping-list')!; await oldList.updateComplete;
  const field = oldList.shadowRoot!.querySelector('vyp-ha-textarea')!; await field.updateComplete;
  const textarea = field.shadowRoot!.querySelector('textarea')!;
  textarea.value = 'Private former member note'; textarea.dispatchEvent(new InputEvent('input', {bubbles:true, composed:true}));
  await oldList.updateComplete;
  f.member('replacement'); administrationIntent(app, {type:'refresh'});
  await vi.waitFor(() => expect(app.administration?.access?.member?.memberId).toBe('replacement'));
  await vi.waitFor(() => expect(app.inventory?.shoppingList?.cursor).toBe('more-list'));
  const currentShopping = workspace.shadowRoot!.querySelector('domus-shopping')!; await currentShopping.updateComplete;
  const currentList = currentShopping.shadowRoot!.querySelector('domus-shopping-list')!; await currentList.updateComplete;
  expect(currentList.shadowRoot!.querySelector('vyp-ha-textarea')!.value).toBe('');
  expect(f.values.get('fixture.unrelated')).toBe('keep'); expect(f.values.has(INVENTORY_JOURNAL_KEY)).toBe(false);
});

test('list navigation intents reach the current household catalog and independent request target', async () => {
  const f = fixture(); f.phase('active'); f.page.location.href += '#shopping';
  const source = f.fetch.getMockImplementation()!;
  const general = {list_id:'default',label:'General',created_at:'0',revision:'1',is_default:true};
  const camping = {...general,list_id:'camp',label:'Camping',is_default:false};
  f.fetch.mockImplementation(async (path,init) => {
    let response: unknown;
    if (path.includes('/inventory/shopping-lists?')) {
      response = path.includes('cursor=')
        ? {default:general,lists:[camping],can_manage:true,next_cursor:null}
        : {default:general,lists:[general],can_manage:true,next_cursor:'next-lists'};
    } else if (path.endsWith('/inventory/shopping-lists/camp')) response = camping;
    else return source(path,init);
    const reply = new Response(JSON.stringify(response),{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
    Object.defineProperty(reply,'url',{value:corpus.standalone.endpoint.origin+path});
    return reply;
  });
  const {app} = await f.open();
  const intent = (detail:unknown) => app.dispatchEvent(new CustomEvent('domus-inventory-intent',{detail,bubbles:true,composed:true}));
  await vi.waitFor(() => expect(app.inventory).toMatchObject({busy:false,listCatalog:{cursor:'next-lists'}}));
  intent({type:'next-list-page'});
  await vi.waitFor(() => expect(app.inventory).toMatchObject({busy:false,earlierListPage:true,listCatalog:{lists:[{id:'camp'}]}}));
  intent({type:'select-shopping-view',listId:'camp'});
  await vi.waitFor(() => expect(app.inventory).toMatchObject({busy:false,selectedList:{id:'camp'},requestList:{id:'default'}}));
  intent({type:'select-request-list',listId:'camp'});
  await vi.waitFor(() => expect(app.inventory).toMatchObject({busy:false,requestList:{id:'camp'}}));
  intent({type:'previous-list-page'});
  await vi.waitFor(() => expect(app.inventory).toMatchObject({busy:false,earlierListPage:false,selectedList:{id:'camp'},requestList:{id:'camp'}}));
  expect(f.fetch.mock.calls.some(([path]) => path.includes('/shopping-list/annotated?limit=25&list_id=camp'))).toBe(true);
});

test('workspace fragments preserve the mounted administration and stop after disposal', async () => {
  const f = fixture('native');
  const base = f.page.location.href;
  const route = (fragment: string) => {
    f.page.location.href = base + fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  f.phase('active');
  route('#household');
  const {app, mounted} = await f.open();
  const tabs = () => app.shadowRoot!.querySelector('vyp-ha-tabs')!;
  const widget = app.shadowRoot!.querySelector('domus-administration');
  expect(tabs()).not.toBeNull();
  expect(tabs().state.selected).toBe('household');
  expect(app.shadowRoot!.activeElement?.id).toBe('household');
  const select = (kind: 'navigation' | 'panels', id: string) => tabs().dispatchEvent(
    new CustomEvent('ha-selection-request', {detail: {kind, id}, cancelable: true}));
  const state = tabs().state;
  app.view = {...app.view!};
  await app.updateComplete;
  expect(tabs().state).toBe(state);
  const language = app.shadowRoot!.querySelector('select')!;
  language.focus();
  expect(select('panels', 'household')).toBe(true);
  expect(select('navigation', 'overview')).toBe(true);
  expect(app.shadowRoot!.activeElement).toBe(language);
  expect(select('navigation', 'household')).toBe(false);
  expect(app.shadowRoot!.activeElement?.id).toBe('household');
  route('#overview');
  await app.updateComplete;
  expect(tabs().state.selected).toBe('overview');
  expect(app.shadowRoot!.activeElement?.id).toBe('overview');
  route('#tasks');
  await app.updateComplete;
  expect(tabs().state.selected).toBe('tasks');
  expect(app.shadowRoot!.activeElement?.id).toBe('tasks');
  route('#household%2Fprivate');
  await app.updateComplete;
  expect(tabs().state.selected).toBe('overview');
  expect(f.page.location.href).toBe(base + '#household%2Fprivate');
  expect(select('navigation', 'overview')).toBe(true);
  expect(app.shadowRoot!.querySelector('domus-administration')).toBe(widget);
  expect(f.putRequests()).toBe(0);
  mounted.dispose();
  route('#household');
  await app.updateComplete;
  expect(app.workspaceDestination).toBeNull();
  expect(tabs()).toBeNull();
});

test('unverified and retired views do not expose the household destination', async () => {
  const f = fixture();
  f.page.location.href += '#household';
  const {app} = await f.open();
  const tabs = () => app.shadowRoot!.querySelector('vyp-ha-tabs');
  expect(tabs()).toBeNull();
  f.phase('active');
  intent(app, {type: 'refresh'});
  await vi.waitFor(() => expect(tabs()).not.toBeNull());
  app.view = {...app.view!, notice: 'context_changed'};
  await app.updateComplete;
  expect(tabs()).toBeNull();
});

test('calendar composition accepts bounded reads only on the verified route and clears them on navigation', async () => {
  const query = {start:'2026-11-01',end:'2026-12-01',kind:'',timing:'',state:'',priority:'',category:'',own:true};
  expect(decodeCalendarIntent({type:'load',query})).toEqual({type:'load',query});
  expect(decodeCalendarIntent({type:'more'})).toEqual({type:'more'});
  for (const day of ['monday','sunday']) expect(decodeCalendarIntent({type:'setWeekStart',weekStart:day})).toEqual({type:'setWeekStart',weekStart:day});
  expect(decodeCalendarIntent({type:'setWeekStart',weekStart:'tuesday'})).toBeNull();
  expect(decodeCalendarIntent({type:'recoverPreference'})).toEqual({type:'recoverPreference'});
  expect(decodeCalendarIntent({type:'refreshPreference'})).toEqual({type:'refreshPreference'});
  for (const value of [{type:'load'}, {type:'load',query:{...query,member:'another'}}, {type:'more',query}, {type:'refresh'}, null]) {
    expect(decodeCalendarIntent(value)).toBeNull();
  }
  const f=fixture();f.phase('active');const {app}=await f.open();
  const sends=(detail:unknown,target:EventTarget=app)=>target.dispatchEvent(new CustomEvent('domus-calendar-intent',{detail,bubbles:true,composed:true}));
  const calls=()=>f.fetch.mock.calls.filter(([path])=>path.includes('/tasks/calendar?'));
  sends({type:'load',query});expect(calls()).toHaveLength(0);
  const navigate=(fragment:string)=>{
    f.page.location.href=f.page.location.href.split('#')[0]+fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  navigate('#calendar');
  await vi.waitFor(()=>expect(app.calendar?.status).toBe('ready'));
  expect(calls()).toHaveLength(1);
  sends({type:'load',query},app.querySelector('span')??app.appendChild(document.createElement('span')));
  sends({type:'invalid'});expect(calls()).toHaveLength(1);
  sends({type:'load',query});await vi.waitFor(()=>expect(app.calendar?.page?.cursor).toBe('next-page'));
  expect(calls()[1][0]).toContain('member_id=identity-1');
  sends({type:'more'});await vi.waitFor(()=>expect(app.calendar?.page?.cursor).toBe(null));
  expect(calls()[2][0]).toContain('cursor=next-page');
  await vi.waitFor(()=>expect(app.calendarPreference?.value?.weekStart).toBe('monday'));
  sends({type:'refreshPreference'});
  await vi.waitFor(()=>expect(app.calendarPreference?.busy).toBe(false));
  sends({type:'setWeekStart',weekStart:'sunday'});
  await vi.waitFor(()=>expect(app.calendarPreference?.notice).toBe('preferenceUncertain'));
  sends({type:'recoverPreference'});
  await vi.waitFor(()=>expect(app.calendarPreference?.value?.weekStart).toBe('sunday'));
  expect(app.calendarPreference?.pending).toBe(false);
  navigate('#tasks');expect(app.calendarScopeKey).toBeNull();expect(app.calendar?.page).toBeNull();
  sends({type:'more'});expect(calls()).toHaveLength(3);
});

test('review composition accepts only closed events in the current task manager workspace', async () => {
  const draft = {kind:'attachment',date:'2026-12-01',time:'',zone:'UTC',interval:'30',
    visibility:'at_completion',choice:'adopt',fold:'first_instant',reason:'',rrule:''};
  expect(decodeReviewIntent({type:'preview',draft})).toEqual({type:'preview',draft});
  for (const value of [null,{type:'preview'}, {type:'preview',draft:{...draft, actor:'forged'}},
    {type:'open',key:'original'}, {type:'recover',key:'../x'}, {type:'resend'}]) {
    expect(decodeReviewIntent(value)).toBeNull();
  }
  const f=fixture('standalone','en',true); f.phase('active'); const {app}=await f.open();
  const navigate=(fragment:string)=>{
    f.page.location.href=f.page.location.href.split('#')[0]+fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  const send=(detail:unknown,target:EventTarget=app)=>target.dispatchEvent(new CustomEvent('domus-review-intent',{detail,bubbles:true,composed:true}));
  send({type:'open'}); expect(app.recurrenceReview).toBeNull();
  navigate('#tasks'); expect(app.recurrenceReview?.open).toBe(false);
  const nested=app.appendChild(document.createElement('span'));
  send({type:'open'},nested); send({type:'resend'}); expect(app.recurrenceReview?.open).toBe(false);
  send({type:'open'}); expect(app.recurrenceReview?.open).toBe(true);
  send({type:'preview',draft}); send({type:'apply'}); send({type:'recover',key:'saved'}); send({type:'forget',key:'saved'});
  expect(f.fetch.mock.calls.some(([path])=>path.includes('recurrence/reviews'))).toBe(false);
  send({type:'close'}); expect(app.recurrenceReview?.open).toBe(false);
  navigate('#household'); expect(app.recurrenceReview).toBeNull();
});

function scheduleFixture() {
  const f = fixture('standalone', 'en', true), fallback = f.fetch.getMockImplementation()!;
  let listReads = 0, detailReads = 0, applies = 0, failList = false;
  type FailedScope = 'session' | 'access' | 'invalid-access';
  let failedScope: FailedScope | null = null;
  let taskAccess: 'allowed' | 'denied' | 'no-review' = 'allowed';
  let holdApply: Promise<void> | null = null, holdList: Promise<void> | null = null;
  const originals = new Map<string, object>(), fingerprint = 'a'.repeat(64);
  const rules = {claim_allowed:true, eligible_roles:['administrator','adult','restricted'], verification:'role_default',
    adult_performer_may_approve:true, task_scoped_material_consumption:true, material_recording:'review_on_completion',
    point_value_minor:0, dependency_gate:'performed'};
  const summary = {occurrence_id:'work-1',definition_id:'definition',definition_revision:1,title:'Scheduled work',
    state:'available',revision:1,assignee_ids:[],due_at:null,current_cycle_id:null};
  const detail = {work:{occurrence_id:'work-1',state:'available',revision:1,assignee_ids:[],due_at:null,current_cycle_id:null,
    household_id:'home',definition_snapshot:{definition_id:'definition',household_id:'home',
    content:{title:'Scheduled work',description:'',priority:'normal',tags:[]},created_at:100,overrides:{},state:'active',revision:1,materials:[]},
    created_at:100,prerequisite_ids:[],required_subtask_ids:[],current_cycle_revision:null,state_reason:''},
    rules,task_policy_revision:1,requirements:[],cycle:null,allowed_actions:['claim','complete'],consumer_delivery:'unconfirmed',materials:[],
    dependency_reviews:{items:[],next_cursor:null},dependency_review_required:false};
  const target = {occurrence_id:'work-1',occurrence_revision:1,definition_id:'definition',definition_revision:1,zone:'UTC',
    schedule:{schedule_id:'schedule',revision:1,state:'active',nominal_kind:'date',local:'2026-12-01',zone:'UTC',interval_days:null,visibility:null},
    slot_key:'slot',actions:['fixed-state']};
  const result = (preview: boolean) => ({state:'committed',archived_by:null,operation_id:preview?'preview-op':'apply-op',created_at:100,
    result:preview ? {plan_fingerprint:fingerprint,expires_at:JSON.parse(corpus.standalone.session).context.expires_at,
      plan:{request:{kind:'fixed_state'},source:{}}} : {kind:'fixed_state',plan_fingerprint:fingerprint},message:'Saved.',action_required:'Review.'});
  f.fetch.mockImplementation(async (path, init) => {
    const route = path.slice('api/v1/'.length + 1);
    let body: unknown;
    if (failedScope !== null && route === (failedScope === 'session' ? 'session' : 'tasks/access')) {
      const malformed = failedScope === 'invalid-access'; failedScope = null;
      if (!malformed) throw new Error('Task scope unavailable');
      const response = new Response('{}', {headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
      Object.defineProperty(response,'url',{value:corpus.standalone.endpoint.origin+path}); return response;
    }
    if (route === 'tasks/access' && taskAccess !== 'allowed') {
      const raw = taskAccess === 'denied' ? {state:'blocked',code:'permission_denied',message:'Denied.',
        action_required:'Review access.',correlation_id:'cor_test'}
        : {...await (await fallback(path,init)).json(),can_review_schedule:false};
      const response = new Response(JSON.stringify(raw), {status:taskAccess === 'denied' ? 403 : 200,
        headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
      Object.defineProperty(response,'url',{value:corpus.standalone.endpoint.origin+path}); return response;
    }
    if (route.startsWith('tasks/occurrences?')) {
      listReads++; if (holdList !== null) await holdList;
      if (failList) throw new Error('Task list unavailable');
      body = {items:[summary],next_cursor:null};
    } else if (route === 'tasks/occurrences/work-1') {detailReads++; body = detail;}
    else if (route === 'tasks/recurrence/reviews/targets/work-1') body = target;
    else if (route === 'tasks/recurrence/reviews/fixed-state/preview') {
      body = result(true); originals.set('preview/' + new Headers(init.headers).get('Idempotency-Key'), body as object);
    } else if (route === 'tasks/recurrence/reviews/fixed-state/apply') {
      applies++; body = result(false); originals.set('apply/' + new Headers(init.headers).get('Idempotency-Key'), body as object);
      if (holdApply !== null) await holdApply;
    } else if (route.startsWith('tasks/recurrence/reviews/requests/recurrence.review.'))
      body = originals.get(route.split('recurrence.review.')[1]);
    else return fallback(path, init);
    const response = new Response(JSON.stringify(body), {headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
    Object.defineProperty(response, 'url', {value:corpus.standalone.endpoint.origin + path}); return response;
  });
  const navigate = (fragment: string) => {
    f.page.location.href=f.page.location.href.split('#')[0]+fragment; f.events.dispatchEvent(new Event('hashchange'));
  };
  const send = (app: DomusApp, detail: unknown, type = 'domus-review-intent') => app.dispatchEvent(new CustomEvent(type, {detail}));
  const open = async () => {
    f.phase('active'); const opened = await f.open(), app = opened.app; navigate('#tasks');
    send(app,{type:'select',occurrenceId:'work-1'},'domus-task-intent');
    await vi.waitFor(() => expect(app.tasks?.detail?.occurrenceId).toBe('work-1'));
    send(app,{type:'open'}); await vi.waitFor(() => expect(app.recurrenceReview?.target?.occurrenceId).toBe('work-1'));
    send(app,{type:'preview',draft:{kind:'fixed-state',date:'2026-12-01',time:'',zone:'UTC',interval:'30',
      visibility:'at_completion',choice:'adopt',fold:'keep_fold',reason:'',rrule:''}});
    await vi.waitFor(() => expect(app.recurrenceReview?.result?.record.command.step).toBe('preview'));
    return opened;
  };
  return {...f,open,navigate,send,reads:()=>listReads,details:()=>detailReads,applies:()=>applies,
    failScope:(value:FailedScope)=>{failedScope=value;},
    taskAccess:(value:typeof taskAccess)=>{taskAccess=value;},
    failList:(value:boolean)=>{failList=value;},holdApply:(value:Promise<void>)=>{holdApply=value;},holdList:(value:Promise<void>)=>{holdList=value;}};
}

test('confirmed scheduling refreshes the list and selection while preserving its original receipt and preview-only recovery', async () => {
  const f = scheduleFixture(), {app} = await f.open(), before = f.reads();
  const previewKey = app.recurrenceReview!.result!.record.key;
  f.send(app,{type:'apply'});
  await vi.waitFor(() => expect(app.recurrenceReview?.result?.receipt.operationId).toBe('apply-op'));
  expect(f.reads()).toBe(before+1); expect(app.tasks?.detail?.occurrenceId).toBe('work-1');
  expect(app.recurrenceReview?.target).toBeNull();
  const key = app.recurrenceReview!.result!.record.key;
  f.send(app,{type:'recover',key});
  await vi.waitFor(() => expect(f.reads()).toBe(before+2));
  await vi.waitFor(() => expect(app.recurrenceReview?.result?.receipt.operationId).toBe('apply-op'));
  f.send(app,{type:'recover',key:previewKey});
  await vi.waitFor(() => expect(app.recurrenceReview?.result?.receipt.operationId).toBe('preview-op'));
  expect(f.reads()).toBe(before+2); expect(f.applies()).toBe(1);
});

test('a failed post-save task read retains the receipt and retries the selected task without another apply', async () => {
  const f = scheduleFixture(), {app} = await f.open(); f.failList(true);
  f.send(app,{type:'apply'});
  await vi.waitFor(() => expect(app.recurrenceReview?.notice).toBe('tasks_unavailable'));
  expect(app.tasks?.page).toBeNull(); expect(app.tasks?.detail).toBeNull();
  expect(app.recurrenceReview?.result?.receipt.operationId).toBe('apply-op');
  f.failList(false); f.send(app,{type:'refresh'},'domus-task-intent');
  await vi.waitFor(() => expect(app.recurrenceReview?.notice).toBeNull());
  expect(app.tasks?.detail?.occurrenceId).toBe('work-1'); expect(f.applies()).toBe(1);
  expect(app.recurrenceReview?.result?.receipt.operationId).toBe('apply-op');
});

test.each(['session','access','invalid-access'] as const)('a failed post-save %s scope read retains read-only recovery until fresh matching task proof', async failure => {
  const f = scheduleFixture(), {app} = await f.open(); f.failScope(failure);
  f.send(app,{type:'apply'});
  await vi.waitFor(() => expect(app.tasks?.notice).toBe(failure === 'invalid-access' ? 'invalid_response' : 'unavailable'));
  await vi.waitFor(() => expect(app.view?.busy).toBe(false));
  expect(app.tasks?.scopeKey).toBeNull(); expect(app.tasks?.page).toBeNull(); expect(app.tasks?.detail).toBeNull();
  expect(app.recurrenceReview?.result ?? null).toBeNull();
  await app.updateComplete;
  expect(app.shadowRoot!.querySelector('#tasks [role="alert"]')?.textContent ?? '').toContain('The schedule change was saved');
  const tasks = app.shadowRoot!.querySelector('domus-tasks')!; await tasks.updateComplete;
  expect(tasks.shadowRoot!.activeElement?.textContent).toContain('Refresh tasks');
  expect(f.values.get(RECURRENCE_JOURNAL_KEY)).toContain('apply-op');
  f.failScope(failure); f.send(app,{type:'refresh'},'domus-task-intent');
  await vi.waitFor(() => expect(app.view?.busy).toBe(false));
  expect(app.tasks?.scopeKey).toBeNull();
  await app.updateComplete;
  expect(app.shadowRoot!.querySelector('#tasks [role="alert"]')?.textContent ?? '').toContain('The schedule change was saved');
  f.send(app,{type:'refresh'},'domus-task-intent');
  await vi.waitFor(() => expect(app.recurrenceReview?.result?.receipt.operationId).toBe('apply-op'));
  expect(app.tasks?.detail?.occurrenceId).toBe('work-1'); expect(f.applies()).toBe(1);
});

test.each(['navigation','member','denied','no-review'] as const)('a %s change retires the unbound schedule confirmation before any receipt can return', async change => {
  const f = scheduleFixture(), {app} = await f.open(); f.failScope('access');
  f.send(app,{type:'apply'});
  await vi.waitFor(() => expect(app.scheduleReadPending).toBe(true));
  if (change === 'navigation') {f.navigate('#household'); f.navigate('#tasks');}
  else if (change === 'member') f.member('other');
  else f.taskAccess(change);
  f.send(app,{type:'refresh'},'domus-task-intent');
  await vi.waitFor(() => expect(app.view?.busy).toBe(false));
  expect(app.scheduleReadPending).toBe(false);
  expect(app.recurrenceReview?.result ?? null).toBeNull(); expect(f.applies()).toBe(1);
  expect(f.fetch.mock.calls.filter(([path])=>path.includes('/reviews/requests/recurrence.review.apply/'))).toHaveLength(0);
});

test.each(['navigation','member','dispose'] as const)('an applied reply retired by %s cannot refresh or restore its receipt', async change => {
  const f = scheduleFixture(), {app,mounted} = await f.open(), before = f.reads();
  const gate = Promise.withResolvers<void>(); f.holdApply(gate.promise); f.send(app,{type:'apply'});
  await vi.waitFor(() => expect(f.applies()).toBe(1));
  if (change === 'navigation') {f.navigate('#household');f.navigate('#tasks');}
  if (change === 'member') {f.member('other');intent(app,{type:'refresh'});await vi.waitFor(()=>expect(app.tasks?.access?.memberId).toBe('other'));}
  if (change === 'dispose') mounted.dispose();
  const currentReads=f.reads(); gate.resolve(); await new Promise(resolve=>setTimeout(resolve,0));
  expect(f.reads()).toBe(currentReads); expect(f.reads()).toBeGreaterThanOrEqual(before);
  expect(app.recurrenceReview?.result ?? null).toBeNull();
});

test('navigation away and back during task reconciliation does not restore a late schedule receipt', async () => {
  const f = scheduleFixture(), {app} = await f.open(), before = f.reads();
  const gate = Promise.withResolvers<void>(); f.holdList(gate.promise); f.send(app,{type:'apply'});
  await vi.waitFor(()=>expect(f.reads()).toBe(before+1));
  f.navigate('#household');f.navigate('#tasks');gate.resolve();
  await vi.waitFor(()=>expect(app.view?.busy).toBe(false));
  expect(app.recurrenceReview?.result ?? null).toBeNull();expect(f.applies()).toBe(1);
});

test.each(['navigation','member'] as const)('a %s change between confirmation and reconciliation retires the old receipt', async change => {
  const f = scheduleFixture(), {app} = await f.open(), before = f.reads();
  const apply = RecurrenceReviewController.prototype.apply;
  const boundary = vi.spyOn(RecurrenceReviewController.prototype, 'apply').mockImplementation(async function (this: RecurrenceReviewController) {
    const confirmed = await apply.call(this);
    if (change === 'navigation') {f.navigate('#household');f.navigate('#tasks');}
    else f.member('other');
    return confirmed;
  });
  try {
    f.send(app,{type:'apply'});
    await vi.waitFor(()=>expect(boundary).toHaveResolvedTimes(1));
    await vi.waitFor(()=>expect(app.view?.busy).toBe(false));
    if (change === 'navigation') expect(f.reads()).toBe(before);
    else expect(app.tasks?.access?.memberId).toBe('other');
    expect(app.recurrenceReview?.result ?? null).toBeNull(); expect(f.applies()).toBe(1);
  } finally {boundary.mockRestore();}
});

test('an unexpected scheduling reconciliation failure closes the runtime without losing the original request', async () => {
  const f = scheduleFixture(), {app} = await f.open();
  const refresh = vi.spyOn(TaskController.prototype, 'refresh').mockRejectedValueOnce(new Error('Private read failure'));
  try {
    f.send(app,{type:'apply'});
    await vi.waitFor(()=>expect(document.querySelector('#domus-entry-error')).not.toBeNull());
    expect(document.querySelector('#domus-entry-error')!.textContent).not.toContain('Private read failure');
    expect(f.values.get(RECURRENCE_JOURNAL_KEY)).toContain('apply-op');
    expect(f.applies()).toBe(1);
  } finally {refresh.mockRestore();}
});

test.each(['native','standalone'] as const)('Family fetches only for the verified %s workspace and retires on navigation',async mode=>{
  const f=fixture(mode); f.phase('active'); const {app}=await f.open();
  const calls=()=>f.fetch.mock.calls.filter(([path])=>path.includes('/api/v1/family?'));
  const navigate=(fragment:string)=>{
    f.page.location.href=f.page.location.href.split('#')[0]+fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  const send=(detail:unknown)=>app.dispatchEvent(new CustomEvent('domus-family-intent',{detail}));
  expect(calls()).toHaveLength(0);
  navigate('#family');
  await vi.waitFor(()=>expect(app.family?.state).toBe('ready'));
  expect(calls()).toHaveLength(1);
  send(null); send({type:'period',mode:'day',anchor:'2026-05-31'});
  send({type:'period',mode:'week',anchor:'2026-02-30'});
  expect(calls()).toHaveLength(1);
  send({type:'period',mode:'month',anchor:'2026-05-31'});
  await vi.waitFor(()=>expect(app.family?.report?.period).toEqual({start:'2026-05-01',end:'2026-06-01'}));
  send({type:'period',mode:'week',anchor:'2026-05-31'});
  await vi.waitFor(()=>expect(app.family?.report?.period).toEqual({start:'2026-05-25',end:'2026-06-01'}));
  send({type:'more'}); await vi.waitFor(()=>expect(app.family?.report?.cursor).toBe(null));
  expect(calls().at(-1)?.[0]).toContain('cursor=family-next');
  send({type:'refresh'}); await vi.waitFor(()=>expect(app.family?.report?.cursor).toBe('family-next'));
  navigate('#tasks');
  expect(app.familyScopeKey).toBeNull(); expect(app.family).toBeNull();
});

test('mounted allocation uses only current workspace and owned closed intents', async () => {
  const f = fixture('standalone', 'en', false, true);
  f.phase('active');
  const base = f.page.location.href;
  const navigate = (fragment: string) => {
    f.page.location.href = base + fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  const {app} = await f.open();
  const events = (name: string, detail: unknown, target: EventTarget = app) =>
    target.dispatchEvent(new CustomEvent(name, {detail, bubbles: true, composed: true}));
  navigate('#family');
  await vi.waitFor(() => expect(app.allocation?.settings).toEqual({household: null, override: null}));
  const roster = app.administration!.roster!;
  const unnamed = roster.members[0];
  app.administration = {...app.administration!, roster: {...roster, members: [
    {...unnamed, metadata: {...unnamed.metadata, name: null}},
  ]}};
  await app.updateComplete;
  events('domus-allocation-settings', {type: 'save', policy: {mode: 'conserve_total', precision: 0, rounding: null}});
  await vi.waitFor(() => expect(app.allocation?.notice).toBe('saved'));
  const save = vi.spyOn(AllocationController.prototype, 'save').mockResolvedValue(undefined);
  const recover = vi.spyOn(AllocationController.prototype, 'recover').mockResolvedValue(undefined);
  const preview = vi.spyOn(AllocationController.prototype, 'preview').mockResolvedValue(undefined);
  const policy = {mode: 'equal_share', precision: 2, rounding: 'floor'};
  const name = 'domus-allocation-settings';
  const unowned = document.createElement('span'); app.append(unowned);
  try {
    events(name, {type: 'save', policy}, unowned);
    events(name, {type: 'save', policy, member: 'forged'});
    events(name, {type: 'anything'});
    events('domus-allocation-preview', {performerIds: ['owner']}, unowned);
    events('domus-allocation-preview', {performerIds: ['owner'], context: 'forged'});
    expect(save).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
    events(name, {type: 'save', policy});
    events(name, {type: 'save', policy: null});
    expect(save.mock.calls).toEqual([[policy], [null]]);
    events(name, {type: 'recover'}); expect(recover).toHaveBeenCalledOnce();
    events(name, {type: 'refresh'});
    const performerIds = ['identity-1', 'other'];
    const manualShares = [{member_id: 'identity-1', amount_minor: 0}, {member_id: 'other', amount_minor: 100}];
    events('domus-allocation-preview', {performerIds, manualShares});
    events('domus-allocation-preview', {performerIds});
    expect(preview.mock.calls).toEqual([[{performerIds, manualShares}], [{performerIds}]]);
    const revision = revisionValue('1');
    const reviewed = {performerIds, manualShares, occurrenceId: 'selected', revision, fingerprint: 'c'.repeat(64)};
    expect(decodeTaskIntent({type: 'complete', materialUsages: null, reviewed})).toEqual({type: 'complete', materialUsages: null, reviewed});
    expect(decodeTaskIntent({type: 'complete', materialUsages: null, reviewed: {...reviewed, manualShares: undefined}})).toBeNull();
    const withoutManual = {performerIds, occurrenceId: 'selected', revision, fingerprint: 'c'.repeat(64)};
    expect(decodeTaskIntent({type: 'complete', materialUsages: null, reviewed: withoutManual})).toMatchObject({reviewed: withoutManual});
    app.tasks = {...app.tasks!, detail: {occurrenceId: 'selected', definitionId: 'definition', definitionRevision: revision,
      title: 'Work', description: '', priority: 'normal', state: 'available', revision, assigneeIds: [], dueAt: null, currentCycleId: null,
      allowedActions: ['complete'], cycle: null, materials: [], materialRecording: 'separate_recording', pendingMaterials: false,
      dependencyReviewRequired: false}};
    navigate('#tasks');
    await vi.waitFor(() => expect(app.allocation?.scope.work?.occurrenceId).toBe('selected'));
    expect(app.allocation?.scope.canManage).toBe(true);
    navigate('#overview');
    expect(app.allocation).toBeNull();
  } finally {save.mockRestore(); recover.mockRestore(); preview.mockRestore();}
});

test('mounted rewards accept only owned semantic intents and retire on navigation', async () => {
  const f = fixture('native', 'en', false, true);
  f.phase('active');
  const base = f.page.location.href;
  const navigate = (fragment: string) => {
    f.page.location.href = base + fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  const {app} = await f.open();
  const send = (detail: unknown, target: EventTarget = app) =>
    target.dispatchEvent(new CustomEvent('domus-rewards-intent', {detail, bubbles: true, composed: true}));
  navigate('#family');
  await vi.waitFor(() => expect(app.rewards?.report?.mayManage).toBe(true));
  const attempts = () => f.fetch.mock.calls.filter(([path]) => path.includes('/family/rewards/commands')).length;
  const command = {action: 'reward.configure', enabled: true, expected_revision: '0'};
  const unowned = document.createElement('span'); app.append(unowned);
  send({type: 'submit', command}, unowned);
  send({type: 'submit', command, actor: 'forged'});
  send({type: 'anything'});
  send({type: 'refresh', command});
  expect(attempts()).toBe(0);
  send({type: 'more'}); send({type: 'recover'}); send({type: 'refresh'});
  await vi.waitFor(() => expect(app.rewards?.busy).toBe(false));
  send({type: 'submit', command});
  await vi.waitFor(() => expect(app.rewards?.result).toEqual({kind: 'committed', stage: null}));
  expect(attempts()).toBe(1);
  expect(f.values.has(REWARD_JOURNAL_KEY)).toBe(false);
  navigate('#overview');
  expect(app.rewards).toBeNull();
});


test('Inventory owns the current protected destination and accepts only closed user intents', async () => {
  const f = fixture(); f.phase('active'); const {app} = await f.open();
  const navigate = (fragment: string) => {
    f.page.location.href = f.page.location.href.split('#')[0] + fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  const emit = (detail: unknown, target: EventTarget = app) =>
    target.dispatchEvent(new CustomEvent('domus-inventory-intent', {detail,bubbles:true,composed:true}));
  const reads = () => f.fetch.mock.calls.filter(([path]) => path.includes('/api/v1/inventory?'));
  expect(reads()).toHaveLength(0);
  navigate('#inventory');
  await vi.waitFor(() => expect(app.inventory?.report?.cursor).toBe('inventory-next'));
  expect(reads()).toHaveLength(1);
  const nested = app.appendChild(document.createElement('span'));
  emit({type:'refresh'}, nested);
  emit({type:'arbitrary'}); emit({type:'refresh', command:{}});
  expect(reads()).toHaveLength(1);
  emit({type:'more'});
  await vi.waitFor(() => expect(app.inventory?.report?.cursor).toBe(null));
  emit({type:'refresh'});
  await vi.waitFor(() => expect(app.inventory?.report?.cursor).toBe('inventory-next'));
  emit({type:'recover'});
  emit({type:'submit', command:{action:'inventory.register-product',name:'Salt',base_unit:'gram'}});
  await vi.waitFor(() => expect(app.inventory?.result).toMatchObject({kind:'committed', productId:'product'}));
  expect(f.values.has(INVENTORY_JOURNAL_KEY)).toBe(false);
  await vi.waitFor(() => expect(app.inventory?.busy).toBe(false));
  emit({type:'history',productId:'product'});
  await vi.waitFor(() => expect(app.inventory?.history?.cursor).toBe('older'));
  emit({type:'more-history'});
  await vi.waitFor(() => expect(app.inventory?.history?.cursor).toBeNull());
  emit({type:'close-history'});
  expect(app.inventory?.history).toBeNull();
  emit({type:'purchases'});
  await vi.waitFor(() => expect(app.inventory?.purchases?.cursor).toBe('older-purchases'));
  emit({type:'more-purchases'});
  await vi.waitFor(() => expect(app.inventory?.purchases?.cursor).toBeNull());
  emit({type:'purchase-receipts',purchaseId:'purchase'});
  await vi.waitFor(() => expect(app.inventory?.purchaseReceipts?.cursor).toBe('older-receipts'));
  emit({type:'more-purchase-receipts'});
  await vi.waitFor(() => expect(app.inventory?.purchaseReceipts?.cursor).toBeNull());
  emit({type:'shopping-list'});
  await vi.waitFor(() => expect(app.inventory?.shoppingList?.cursor).toBe('more-list'));
  emit({type:'more-shopping-list'});
  await vi.waitFor(() => expect(app.inventory?.shoppingList?.cursor).toBeNull());
  emit({type:'shopping-sources',productId:'product'});
  await vi.waitFor(() => expect(app.inventory?.shoppingSources?.cursor).toBe('more-sources'));
  emit({type:'more-shopping-sources'});
  await vi.waitFor(() => expect(app.inventory?.shoppingSources?.cursor).toBeNull());
  expect(decodeInventoryIntent({type:'shopping-sources',productId:'../outside'})).toBeNull();
  emit({type:'purchase-sessions'});
  await vi.waitFor(() => expect(app.inventory?.purchaseSessions?.cursor).toBe('older-sessions'));
  emit({type:'more-purchase-sessions'});
  await vi.waitFor(() => expect(app.inventory?.purchaseSessions?.cursor).toBeNull());
  emit({type:'purchase-session',sessionId:'session'});
  await vi.waitFor(() => expect(app.inventory?.purchaseSession?.session.id).toBe('session'));
  expect(decodeInventoryIntent({type:'purchase-session',sessionId:'../outside'})).toBeNull();
  expect(decodeInventoryIntent({type:'purchase-receipts',purchaseId:'../outside'})).toBeNull();
  expect(decodeInventoryIntent({type:'submit',command:{action:'inventory.intake',product_id:'product',quantity:'1',location:'foreign'}})).toBeNull();
  expect(decodeInventoryIntent({type:'barcode',barcode:'036000291452'})).toEqual({type:'barcode',barcode:'00036000291452'});
  expect(decodeInventoryIntent({type:'barcode',barcode:'96385075'})).toBeNull();
  expect(decodeInventoryIntent({type:'barcode',barcode:'036000291452',household:'foreign'})).toBeNull();
  emit({type:'barcode',barcode:'036000291452'});
  await vi.waitFor(() => expect(app.inventory?.barcode?.lookup?.barcode).toBe('00036000291452'));
  expect(app.inventory?.barcode?.lookup?.product).toBeNull();
  navigate('#tasks');
  expect(app.inventory).toBeNull();
});

test.each(['native', 'standalone'] as const)('ENTRY-02/05: %s secondary authentication rejection retires shared proof without automatic verification', async mode => {
  const f = fixture(mode); f.phase('active'); const {app} = await f.open();
  f.page.location.href += '#inventory';
  f.events.dispatchEvent(new Event('hashchange'));
  await vi.waitFor(() => expect(app.inventory?.report?.cursor).toBe('inventory-next'));
  expect(app.view?.household?.name).toBe('Home 🏠');
  const original = f.fetch.getMockImplementation()!;
  f.fetch.mockImplementation(async (path, init) => {
    if (!path.includes('/api/v1/inventory/barcode?')) return original(path, init);
    const response = new Response(JSON.stringify({state:'blocked', code:'authentication_required',
      message:'Current access rejected.', action_required:'Verify current access.', correlation_id:'cor_entry_rejected'}),
    {status:401, headers:{'Content-Type':'application/json', 'Cache-Control':'no-store'}});
    Object.defineProperty(response, 'url', {value:corpus[mode].endpoint.origin + path}); return response;
  });
  const before = f.fetch.mock.calls.length;
  app.dispatchEvent(new CustomEvent('domus-inventory-intent',
    {detail:{type:'barcode', barcode:'036000291452'}, bubbles:true, composed:true}));
  await vi.waitFor(() => expect(app.inventory?.busy).not.toBe(true));
  expect(app.view?.session).toBeNull();
  expect(app.view?.decision?.state).toBe('authentication_required');
  expect(app.view?.household).toBeNull(); expect(app.administration).toBeNull(); expect(app.tasks).toBeNull();
  expect(app.inventory).toBeNull();
  await app.updateComplete;
  expect(app.shadowRoot!.textContent).not.toContain('Home 🏠');
  expect(app.shadowRoot!.textContent).not.toContain('Current verified access');
  expect(app.shadowRoot!.activeElement?.textContent).toBe(mode === 'native' ? 'Reopen Domus' : 'Sign in with Home Assistant');
  expect(f.fetch.mock.calls.slice(before).map(([path]) => path.split('/api/v1/')[1]))
    .toEqual(['inventory/barcode?barcode=00036000291452']);
});

test.each([403, 503, 'malformed401'] as const)('ENTRY-02/05: secondary %s retains verified shared proof and its bounded recovery policy', async status => {
  const f = fixture(); f.phase('active'); const {app} = await f.open();
  f.page.location.href += '#inventory'; f.events.dispatchEvent(new Event('hashchange'));
  await vi.waitFor(() => expect(app.inventory?.report).not.toBeNull());
  const proof = app.view!.session, original = f.fetch.getMockImplementation()!;
  f.fetch.mockImplementation(async (path, init) => {
    if (!path.includes('/api/v1/inventory/barcode?')) return original(path, init);
    const response = new Response(JSON.stringify(status === 'malformed401' ? {state:'blocked'} : {
      state:'blocked', code:status === 403 ? 'permission_denied' : 'unavailable', message:'Read unavailable.',
      action_required:'Review current access.', correlation_id:'cor_entry_read'}),
    {status:status === 'malformed401' ? 401 : status, headers:{'Content-Type':'application/json', 'Cache-Control':'no-store'}});
    Object.defineProperty(response, 'url', {value:corpus.standalone.endpoint.origin + path}); return response;
  });
  const calls = f.fetch.mock.calls.length;
  app.dispatchEvent(new CustomEvent('domus-inventory-intent',
    {detail:{type:'barcode', barcode:'036000291452'}, bubbles:true, composed:true}));
  await vi.waitFor(() => expect(app.inventory?.busy).toBe(false));
  expect(app.view?.session).toBe(proof); expect(app.view?.household?.name).toBe('Home 🏠');
  expect(app.administration).not.toBeNull();
  if (status === 403) expect(app.inventory?.report).toBeNull();
  else expect(app.inventory?.report).not.toBeNull();
  expect(f.fetch).toHaveBeenCalledTimes(calls + 1);
});

test.each(['native', 'standalone'] as const)('ENTRY-02/06: %s protected command rejection preserves its original request through deliberate reauthentication', async mode => {
  const f = fixture(mode); f.phase('active'); const {app} = await f.open();
  f.page.location.href += '#inventory'; f.events.dispatchEvent(new Event('hashchange'));
  await vi.waitFor(() => expect(app.inventory?.report?.mayManage).toBe(true));
  const original = f.fetch.getMockImplementation()!;
  f.fetch.mockImplementation(async (path, init) => {
    if (!path.endsWith('/api/v1/inventory/commands')) return original(path, init);
    const reply = new Response(JSON.stringify({state:'blocked', code:'authentication_required',
      message:'Session rejected.', action_required:'Verify current access.', correlation_id:'cor_command_entry'}),
    {status:401, headers:{'Content-Type':'application/json', 'Cache-Control':'no-store'}});
    Object.defineProperty(reply, 'url', {value:corpus[mode].endpoint.origin + path}); return reply;
  });
  const calls = f.fetch.mock.calls.length;
  app.dispatchEvent(new CustomEvent('domus-inventory-intent', {detail:{type:'submit',
    command:{action:'inventory.register-product', name:'Retained original', base_unit:'gram'}}, bubbles:true, composed:true}));
  await vi.waitFor(() => expect(app.view?.decision?.state).toBe('authentication_required'));
  const raw = f.values.get(INVENTORY_JOURNAL_KEY);
  expect(raw).toBeDefined(); expect(raw).toContain('Retained original');
  expect(app.inventory).toBeNull(); expect(app.view?.household).toBeNull();
  expect(f.fetch.mock.calls.slice(calls).map(([path, init]) => init.method + ' ' + path.split('/api/v1/')[1]))
    .toEqual(['GET auth/csrf', 'POST inventory/commands']);
  f.fetch.mockImplementation(original); intent(app, {type:'refresh'});
  await vi.waitFor(() => expect(app.inventory?.pending).toBe(true));
  expect(app.view?.session).not.toBeNull(); expect(f.values.get(INVENTORY_JOURNAL_KEY)).toBe(raw);
  expect(f.fetch.mock.calls.slice(calls).filter(([, init]) => init.method === 'POST')).toHaveLength(1);
});

test('Overview summary dispatches an authorized detail read through the Tasks workspace', async () => {
  const f = fixture(); f.phase('active');
  const {app} = await f.open();
  await vi.waitFor(() => expect(app.taskOverview?.state).toBe('ready'));
  const event = (detail: unknown) => new CustomEvent('domus-task-overview-intent', {detail, bubbles: true, composed: true});
  const unrelated = document.createElement('div'); app.append(unrelated);
  unrelated.dispatchEvent(event({type: 'select', occurrenceId: 'work-1'}));
  app.dispatchEvent(event({type: 'select', occurrenceId: '../forged'}));
  expect(f.navigation).toEqual([]);
  const before = f.fetch.mock.calls.filter(([path]) => path.endsWith('/tasks/overview')).length;
  app.dispatchEvent(event({type: 'refresh'}));
  await vi.waitFor(() => expect(app.taskOverview?.state).toBe('ready'));
  expect(f.fetch.mock.calls.filter(([path]) => path.endsWith('/tasks/overview'))).toHaveLength(before + 1);
  app.dispatchEvent(event({type: 'select', occurrenceId: 'work-1'}));
  await vi.waitFor(() => expect(f.fetch.mock.calls.some(([path]) => path.endsWith('/tasks/occurrences/work-1'))).toBe(true));
  expect(f.navigation).toEqual(['#tasks']);
});

test('Sequence intents belong to the verified Household workspace', async () => {
  const f = fixture(); f.phase('active');
  const {app} = await f.open();
  const navigate = (fragment: string) => {
    f.page.location.href = f.page.location.href.split('#')[0] + fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  const original = f.fetch.getMockImplementation()!;
  f.fetch.mockImplementation(async (path, init) => {
    if (!path.includes('/automation/sequences')) return original(path, init);
    const reply = new Response(JSON.stringify({drafts: [], next_cursor: null}),
      {headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});
    Object.defineProperty(reply, 'url', {value: corpus.standalone.endpoint.origin + path});
    return reply;
  });
  navigate('#household');
  await vi.waitFor(() => expect(app.automationSequences).not.toBeNull());
  const action = () => new CustomEvent('domus-automation-sequence-intent',
    {detail: {type: 'drafts'}, bubbles: true, composed: true});
  const unrelated = document.createElement('div'); app.append(unrelated);
  unrelated.dispatchEvent(action());
  expect(f.fetch.mock.calls.filter(([path]) => path.includes('/automation/sequences'))).toHaveLength(0);
  app.shadowRoot!.querySelector('domus-automation-sequences')!.dispatchEvent(action());
  await vi.waitFor(() => expect(app.automationSequences?.drafts).toEqual({items: [], next: null}));
  navigate('#tasks');
  await vi.waitFor(() => expect(app.automationSequences).toBeNull());
});

test('Household automation binds the verified member and retires requests outside its workspace', async () => {
  const f = fixture(); f.phase('active');
  const {app} = await f.open();
  const navigate = (fragment: string) => {
    f.page.location.href = f.page.location.href.split('#')[0] + fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  const emit = (target: EventTarget, detail: unknown) =>
    target.dispatchEvent(new CustomEvent('domus-automation-preview-intent', {detail, bubbles:true, composed:true}));
  const requests = () => f.fetch.mock.calls.filter(([path]) => path.endsWith('/automation/preview'));
  const saveDraft = (target: EventTarget) => target.dispatchEvent(
    new CustomEvent('domus-automation-draft-intent', {detail:{type:'save'}, bubbles:true, composed:true}));
  expect(app.automationPreview).toBeNull();
  navigate('#household');
  await vi.waitFor(() => expect(app.automationPreview?.state).toBe('ready'));
  const widget = app.shadowRoot!.querySelector('domus-automation-preview')!;
  await widget.updateComplete;
  expect(widget.view).toBe(app.automationPreview);
  const unrelated = document.createElement('div'); app.append(unrelated);
  emit(unrelated, {type:'title',value:'Foreign'});
  emit(unrelated, {type:'preview'});
  expect(requests()).toHaveLength(0);
  emit(widget, {type:'title',value:'Check lights'});
  emit(widget, {type:'preview'});
  await vi.waitFor(() => expect(app.automationPreview).toMatchObject({title:'Check lights',result:true}));
  expect(requests()).toHaveLength(1);
  await vi.waitFor(() => expect(app.automationDrafts).toMatchObject({state:'ready',busy:false,pending:false}));
  const drafts = app.shadowRoot!.querySelector('domus-automation-drafts')!;
  saveDraft(unrelated);
  expect(f.fetch.mock.calls.filter(([path, init]) => path.endsWith('/automation/drafts') && init.method === 'POST'))
    .toHaveLength(0);
  saveDraft(drafts);
  await vi.waitFor(() => expect(app.automationDrafts).toMatchObject({notice:'saved',operationId:'saved-automation'}));
  expect(f.fetch.mock.calls.filter(([path, init]) => path.endsWith('/automation/drafts') && init.method === 'POST'))
    .toHaveLength(1);
  await vi.waitFor(() => expect(app.automationDrafts).toMatchObject({busy:false,page:{drafts:[{id:'saved-draft'}]}}));
  emit(widget, {type:'title',value:'Discard this edit'});
  drafts.dispatchEvent(new CustomEvent('domus-automation-draft-intent', {
    detail:{type:'open',id:'saved-draft'}, bubbles:true, composed:true,
  }));
  await vi.waitFor(() => expect(app.automationPreview).toMatchObject({title:'Check lights',result:null}));
  navigate('#overview');
  expect(app.automationPreview).toBeNull();
  emit(widget, {type:'preview'});
  expect(requests()).toHaveLength(1);
  navigate('#household');
  await vi.waitFor(() => expect(app.automationPreview).toMatchObject({title:'Check lights',result:null}));
  f.member('replacement');
  administrationIntent(app,{type:'refresh'});
  await vi.waitFor(() => expect(app.automationPreview).toMatchObject({title:'',result:null}));
});

test('Household manual execution binds drafts, original outcomes and task navigation', async () => {
  const f = fixture(); f.phase('active');
  const {app} = await f.open();
  const navigate = (fragment: string) => {
    f.page.location.href = f.page.location.href.split('#')[0] + fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  const dispatch = (target: EventTarget, name: string, detail: unknown) =>
    target.dispatchEvent(new CustomEvent(name, {detail, bubbles:true, composed:true}));
  navigate('#household');
  await vi.waitFor(() => expect(app.automationDrafts).toMatchObject({state:'ready',busy:false}));
  await vi.waitFor(() => expect(app.automationPreview).toMatchObject({state:'ready',busy:null}));
  const preview = app.shadowRoot!.querySelector('domus-automation-preview')!;
  const drafts = app.shadowRoot!.querySelector('domus-automation-drafts')!;
  const execution = app.shadowRoot!.querySelector('domus-automation-execution')!;
  const history = app.shadowRoot!.querySelector('domus-automation-run-history')!;
  const command = 'domus-automation-execution-intent';
  const historyIntent = 'domus-automation-run-history-intent';
  const openTask = 'domus-automation-task-intent';
  dispatch(preview, 'domus-automation-preview-intent', {type:'title',value:'Check filters'});
  dispatch(drafts, 'domus-automation-draft-intent', {type:'save'});
  await vi.waitFor(() => expect(app.automationExecution).toMatchObject({
    configuration:{id:'saved-draft',latestTitle:'Check filters',control:null},busy:false,
  }));

  const other = document.createElement('div'); app.append(other);
  dispatch(other, command, 'enable');
  dispatch(execution, command, 'invalid');
  expect(app.automationExecution?.confirmation).toBeNull();
  dispatch(execution, command, 'enable');
  expect(app.automationExecution?.confirmation?.title).toBe('Check filters');
  dispatch(execution, command, 'confirm');
  await vi.waitFor(() => expect(app.automationExecution).toMatchObject({
    result:{action:'configure',enabled:true}, configuration:{control:{enabled:true}}, busy:false,
  }));
  dispatch(execution, command, 'run');
  dispatch(execution, command, 'confirm');
  await vi.waitFor(() => expect(app.automationExecution).toMatchObject({
    result:{action:'run',taskOccurrenceId:'work-1'},busy:false,
  }));

  const historyReads = () => f.fetch.mock.calls.filter(([path, init]) =>
    path.endsWith('/automation/drafts/saved-draft/runs') && init.method === 'GET');
  dispatch(other, historyIntent, 'open');
  dispatch(history, historyIntent, 'invalid');
  expect(historyReads()).toHaveLength(0);
  dispatch(history, historyIntent, 'open');
  await vi.waitFor(() => expect(app.automationRunHistory).toMatchObject({
    phase:'ready',items:[{operationId:'run-operation',taskOccurrenceId:'work-1'}],
  }));
  expect(historyReads()).toHaveLength(1);
  f.accessRevisions(2, 1);
  administrationIntent(app,{type:'refresh'});
  await vi.waitFor(() => expect(app.administration?.access?.member?.revision).toBe('2'));
  expect(app.automationRunHistory?.items ?? []).toEqual([]);
  expect(historyReads()).toHaveLength(1);
  dispatch(other, openTask, {type:'select',occurrenceId:'work-1'});
  dispatch(execution, openTask, {type:'refresh'});
  expect(f.navigation).toHaveLength(0);
  dispatch(execution, openTask, {type:'select',occurrenceId:'work-1'});
  expect(f.navigation).toEqual(['#tasks']);
  await vi.waitFor(() => expect(f.fetch.mock.calls.some(([path]) =>
    path.endsWith('/tasks/occurrences/work-1'))).toBe(true));
  navigate('#tasks');
  expect(app.automationExecution).toBeNull();
  expect(app.automationRunHistory).toBeNull();
});

test('the Household draft saves and reopens the exact time in its shared preview panel', async () => {
  const f = fixture(); f.phase('active');
  const {app} = await f.open();
  f.page.location.href = f.page.location.href.split('#')[0] + '#household';
  f.events.dispatchEvent(new Event('hashchange'));
  await vi.waitFor(() => expect(app.automationDrafts).toMatchObject({state:'ready',trigger:'manual'}));
  await vi.waitFor(() => expect(app.automationPreview).toMatchObject({state:'ready',busy:null}));
  const root = app.shadowRoot!;
  const emit = (selector: string, feature: string, detail: unknown) => root.querySelector(selector)!.dispatchEvent(
    new CustomEvent('domus-automation-' + feature + '-intent',{detail,bubbles:true,composed:true}),
  );
  emit('domus-automation-preview','preview',{type:'title',value:'Daily fixture check'});
  emit('domus-automation-drafts','draft',{type:'trigger',trigger:'daily'});
  emit('domus-automation-schedule-preview','schedule-preview',{type:'time',value:'07:30'});
  emit('domus-automation-drafts','draft',{type:'save'});
  await vi.waitFor(() => expect(app.automationDrafts).toMatchObject({state:'ready',notice:'saved',busy:false}));
  const post = f.fetch.mock.calls.find(([path,init]) => path.endsWith('/automation/drafts') && init.method === 'POST')!;
  expect(JSON.parse(String(post[1].body))).toMatchObject({version:2,trigger:{kind:'daily',time:'07:30'}});
  emit('domus-automation-schedule-preview','schedule-preview',{type:'time',value:'09:00'});
  emit('domus-automation-drafts','draft',{type:'open',id:'saved-draft'});
  await vi.waitFor(() => expect(app.automationSchedulePreview?.input).toBe('07:30'));
  expect(app.automationDrafts).toMatchObject({state:'ready',trigger:'daily'});
});

test.each(['native', 'standalone'] as const)('daily grants in %s preserve original recovery and current management without task-create permission', async mode => {
  const f = fixture(mode); f.phase('active');
  const {app} = await f.open();
  const navigate = (fragment: string) => {
    f.page.location.href = f.page.location.href.split('#')[0] + fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  navigate('#household');
  await vi.waitFor(() => expect(app.automationDrafts).toMatchObject({state: 'ready', busy: false}));
  await vi.waitFor(() => expect(app.automationPreview).toMatchObject({state: 'ready', busy: null}));
  const root = app.shadowRoot!;
  const emit = (selector: string, feature: string, detail: unknown) => root.querySelector(selector)!.dispatchEvent(
    new CustomEvent('domus-automation-' + feature + '-intent', {detail, bubbles: true, composed: true}));
  emit('domus-automation-preview', 'preview', {type: 'title', value: 'Daily exact saved task'});
  emit('domus-automation-drafts', 'draft', {type: 'trigger', trigger: 'daily'});
  emit('domus-automation-schedule-preview', 'schedule-preview', {type: 'time', value: '07:30'});
  expect(app.automationDaily).toBeNull(); // Unsaved daily editing cannot configure a rule.
  emit('domus-automation-drafts', 'draft', {type: 'save'});
  await vi.waitFor(() => expect(app.automationDaily).toMatchObject({busy: false,
    review: {ruleRevision: '1', requestedTime: '07:30', enabled: false}}));
  // Changing unsaved fields does not silently replace the immutable reviewed definition.
  emit('domus-automation-preview', 'preview', {type: 'title', value: 'Unsaved replacement title'});
  emit('domus-automation-drafts', 'draft', {type: 'trigger', trigger: 'manual'});
  emit('domus-automation-schedule-preview', 'schedule-preview', {type: 'time', value: '09:00'});
  expect(app.automationDaily?.review?.title).toBe('Daily exact saved task');
  const writes = () => f.fetch.mock.calls.filter(([path, init]) => path.includes('/daily/') && init.method === 'POST');
  emit('domus-automation-daily', 'daily', 'invalid');
  emit('domus-automation-daily-history', 'daily-history', 'invalid');
  const other = document.createElement('span'); app.append(other);
  other.dispatchEvent(new CustomEvent('domus-automation-daily-intent', {detail: 'enable', bubbles: true}));
  other.dispatchEvent(new CustomEvent('domus-automation-daily-history-intent', {detail: 'open', bubbles: true}));
  expect(app.automationDaily?.confirmation).toBeNull();
  emit('domus-automation-daily', 'daily', 'enable');
  expect(app.automationDaily?.confirmation).toMatchObject({ruleRevision: '1', reviewed: {nominal: '2026-11-22T07:30:00'}});
  f.dailyLoseReply();
  emit('domus-automation-daily', 'daily', 'confirm');
  await vi.waitFor(() => expect(app.automationDaily).toMatchObject({notice: 'uncertain', pending: true, busy: false}));
  expect(writes()).toHaveLength(1);
  const sent = writes()[0], originalBody = String(sent[1].body), key = new Headers(sent[1].headers).get('Idempotency-Key');
  emit('domus-automation-execution', 'execution', 'enable');
  expect(app.automationExecution?.confirmation).toBeNull();
  navigate('#overview'); expect(app.automationDaily).toBeNull();
  navigate('#household');
  await vi.waitFor(() => expect(app.automationDaily).toMatchObject({pending: true, busy: false}));
  emit('domus-automation-daily', 'daily', 'recover');
  await vi.waitFor(() => expect(app.automationDaily).toMatchObject({pending: false, busy: false,
    result: {action: 'enable', operationId: 'daily-1'}, review: {enabled: true}}));
  expect(writes()).toHaveLength(1); expect(String(writes()[0][1].body)).toBe(originalBody);
  expect(f.fetch.mock.calls.some(([path]) => path.endsWith('/automation/daily/requests/enable/' + key))).toBe(true);
  await vi.waitFor(() => expect(app.automationExecution?.configuration?.control).toMatchObject({trigger: 'daily', enabled: true}));
  await vi.waitFor(() => expect(app.automationPreview).toMatchObject({state: 'ready', busy: null}));
  emit('domus-automation-preview', 'preview', {type: 'title', value: 'Manual revision after daily enable'});
  emit('domus-automation-drafts', 'draft', {type: 'trigger', trigger: 'manual'});
  emit('domus-automation-drafts', 'draft', {type: 'save'});
  await vi.waitFor(() => expect(app.automationDrafts).toMatchObject({state: 'ready', busy: false,
    trigger: 'manual', selected: {revision: '2'}}));
  await vi.waitFor(() => expect(app.automationDaily).toMatchObject({busy: false,
    review: {ruleRevision: '1', title: 'Daily exact saved task', enabled: true}}));
  f.automationTaskCreate(false);
  intent(app, {type: 'refresh'});
  await vi.waitFor(() => expect(app.automationDrafts).toMatchObject({state: 'ready', readOnly: true, busy: false}));
  // A full entry refresh retires the former selection; config-only readers can reopen it.
  await app.updateComplete;
  const draftPanel = root.querySelector('domus-automation-drafts')!;
  await draftPanel.updateComplete;
  const openSaved = [...draftPanel.shadowRoot!.querySelectorAll('vyp-ha-button')]
    .find(button => button.state.label === 'Open Manual revision after daily enable')!;
  await openSaved.updateComplete;
  expect(openSaved.disabled).toBe(false);
  openSaved.click();
  await vi.waitFor(() => expect(app.automationDaily).toMatchObject({busy: false, readOnly: false,
    review: {ruleRevision: '1', enabled: true, mayEnable: false}}));
  await vi.waitFor(() => expect(app.automationExecution?.notice).toBe('denied'));
  expect(app.automationDrafts).toMatchObject({state: 'ready', readOnly: true});
  emit('domus-automation-daily', 'daily', 'disable');
  expect(app.automationDaily?.confirmation?.kind).toBe('disable');
  emit('domus-automation-daily', 'daily', 'confirm');
  await vi.waitFor(() => expect(app.automationDaily).toMatchObject({busy: false,
    result: {kind: 'committed', action: 'disable', ruleRevision: '1'}, review: null, pending: false, notice: null}));
  expect(writes()).toHaveLength(2);
  emit('domus-automation-daily', 'daily', 'enable');
  expect(app.automationDaily?.confirmation).toBeNull();
  emit('domus-automation-daily-history', 'daily-history', 'open');
  await vi.waitFor(() => expect(app.automationDailyHistory).toMatchObject({phase: 'ready', items: []}));
  emit('domus-automation-daily-history', 'daily-history', 'close');
  expect(app.automationDailyHistory?.phase).toBe('closed');
  navigate('#tasks');
  expect(app.automationDaily).toBeNull(); expect(app.automationDailyHistory).toBeNull();
});

test('Household daily preview binds verified authorization and accepts only its declared intents', async () => {
  const f = fixture(); f.phase('active');
  const {app} = await f.open();
  const navigate = (fragment: string) => {
    f.page.location.href = f.page.location.href.split('#')[0] + fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  expect(app.automationSchedulePreview).toBeNull();
  navigate('#household');
  await vi.waitFor(() => expect(app.automationSchedulePreview).toMatchObject({input:'',result:null}));
  const schedule = app.shadowRoot!.querySelector('domus-automation-schedule-preview')!;
  const emit = (target: EventTarget, detail: unknown) => target.dispatchEvent(new CustomEvent(
    'domus-automation-schedule-preview-intent', {detail,bubbles:true,composed:true},
  ));
  const other = document.createElement('div'); app.append(other);
  emit(other, {type:'time',value:'07:30'});
  emit(schedule, null);
  emit(schedule, {type:'unknown'});
  emit(schedule, {type:'time',value:730});
  emit(schedule, {type:'time',value:'7'.repeat(17)});
  expect(app.automationSchedulePreview?.input).toBe('');
  emit(schedule, {type:'time',value:'07:30'});
  emit(schedule, {type:'preview'});
  await vi.waitFor(() => expect(app.automationSchedulePreview?.result).toHaveLength(5));
  const reads = f.fetch.mock.calls.filter(([path]) => path.includes('/automation/schedule-preview?'));
  expect(reads).toHaveLength(1);
  expect(reads[0][1].method).toBe('GET');
  f.accessRevisions(1, 2);
  administrationIntent(app,{type:'refresh'});
  await vi.waitFor(() => expect(app.administration?.access?.policyRevision).toBe('2'));
  expect(app.automationSchedulePreview).toMatchObject({input:'',result:null});
  navigate('#tasks');
  expect(app.automationSchedulePreview).toBeNull();
});

test('Overview stock is independently available and retires with the verified household context', async () => {
  const f = fixture(); f.phase('active'); f.denyTaskOverview();
  const {app} = await f.open();
  await vi.waitFor(() => expect(app.taskOverview?.state).toBe('denied'));
  await vi.waitFor(() => expect(app.stockAttention).toEqual({state:'ready', data:{total:0,items:[]}}));
  const summary = app.shadowRoot!.querySelector('domus-stock-attention')!;
  await summary.updateComplete;
  expect(summary.view).toBe(app.stockAttention);
  const readCount = () => f.fetch.mock.calls.filter(([path]) => path.endsWith('/inventory/stock-attention')).length;
  const before = readCount();
  const retry = () => new Event('domus-stock-attention-retry', {bubbles:true, composed:true});
  const unrelated = document.createElement('div');
  app.append(unrelated); unrelated.dispatchEvent(retry());
  expect(readCount()).toBe(before);
  summary.dispatchEvent(retry());
  await vi.waitFor(() => expect(app.stockAttention?.state).toBe('ready'));
  expect(readCount()).toBe(before + 1);

  f.member('replacement');
  administrationIntent(app,{type:'refresh'});
  await vi.waitFor(() => expect(readCount()).toBeGreaterThan(before + 1));
  f.page.location.href += '#inventory';
  f.events.dispatchEvent(new Event('hashchange'));
  expect(app.stockAttention).toBeNull();
});

test('Overview shopping retries and opens the current shared-list item beyond an empty candidate page', async () => {
  const f = fixture(); f.phase('active'); f.denyTaskOverview();
  const {app} = await f.open();
  const summary = app.shadowRoot!.querySelector('domus-shopping-attention')!;
  const readCount = () => f.fetch.mock.calls.filter(([path]) => path.endsWith('/inventory/shopping-attention')).length;
  const retry = () => new Event('domus-shopping-attention-retry', {bubbles:true, composed:true});
  const navigate = (fragment: string) => {
    f.page.location.href = f.page.location.href.split('#')[0] + fragment;
    f.events.dispatchEvent(new Event('hashchange'));
  };
  await vi.waitFor(() => expect(app.shoppingAttention).toMatchObject({state:'ready',data:{total:0}}));
  const initialReads = readCount();
  const unrelated = app.appendChild(document.createElement('div'));
  unrelated.dispatchEvent(retry());
  expect(readCount()).toBe(initialReads);
  f.shoppingItem(true);
  summary.dispatchEvent(retry());
  await vi.waitFor(() => expect(app.shoppingAttention).toMatchObject({state:'ready',data:{total:1}}));
  await summary.updateComplete;
  const href = summary.shadowRoot!.querySelector('a')!.getAttribute('href')!;
  expect(href).toBe('#shopping/product:product');
  navigate(href);
  expect(app.workspaceDestination).toBe('shopping');
  expect(app.shoppingAttention).toBeNull();
  await vi.waitFor(() => expect(app.inventory?.shoppingFocus).toEqual({key:'product:product',found:true}));
  const list = app.shadowRoot!.querySelector('domus-shopping-workspace')!.shadowRoot!
    .querySelector('domus-shopping')!.shadowRoot!.querySelector('domus-shopping-list')!;
  await list.updateComplete;
  expect(list.shadowRoot!.activeElement?.textContent).toBe('Salt');

  navigate('#shopping');
  await vi.waitFor(() => expect(app.inventory?.shoppingFocus).toBeUndefined());
  expect(app.inventory?.shoppingList?.items).toEqual([]);
  navigate(href);
  await vi.waitFor(() => expect(app.inventory?.shoppingFocus).toEqual({key:'product:product',found:true}));

  navigate('#inventory');
  await vi.waitFor(() => expect(app.inventory?.busy).toBe(false));
  expect(app.inventory?.shoppingFocus).toEqual({key:'product:product',found:true});
  f.shoppingItem(false);
  navigate('#inventory-shopping/product:product');
  await vi.waitFor(() => expect(app.inventory?.shoppingFocus?.found).toBe(false));
  await list.updateComplete;
  const currentList = app.shadowRoot!.querySelector('domus-shopping-workspace')!.shadowRoot!
    .querySelector('domus-shopping')!.shadowRoot!.querySelector('domus-shopping-list')!;
  await currentList.updateComplete;
  expect(currentList.shadowRoot!.activeElement?.id).toBe('shopping-list-title');
  expect(currentList.shadowRoot!.textContent).toContain('This item is no longer available to buy.');
  expect(f.postRequests()).toBe(0);
});

test.each(['refresh', 'save'] as const)('Inventory %s does not replay a hidden Shopping target and re-entry refreshes retained work', async action => {
  const f = fixture(); f.phase('active'); f.shoppingItem(true);
  const base = f.page.location.href;
  const navigate = (hash:string) => {f.page.location.href = base + hash; f.events.dispatchEvent(new Event('hashchange'));};
  navigate('#shopping/product:product'); const {app} = await f.open();
  await vi.waitFor(() => expect(app.inventory?.shoppingFocus).toEqual({key:'product:product',found:true}));
  const retained = app.inventory!.shoppingList;
  navigate('#inventory');
  const original = f.fetch.getMockImplementation()!;
  let deny = true, hiddenReads = 0;
  f.fetch.mockImplementation(async (path, init) => {
    if (deny && path.includes('/inventory/shopping-list/')) {
      hiddenReads++;
      const reply = new Response(JSON.stringify({state:'blocked',code:'permission_denied',message:'Denied.',
        action_required:'Review Shopping access.',correlation_id:'cor_hidden_shopping'}),
      {status:403,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
      Object.defineProperty(reply,'url',{value:corpus.standalone.endpoint.origin + path}); return reply;
    }
    return original(path,init);
  });
  const reads = () => f.fetch.mock.calls.filter(([path]) => /\/inventory\?/.test(path)).length;
  const before = reads();
  app.dispatchEvent(new CustomEvent('domus-inventory-intent',{detail:action === 'refresh' ? {type:'refresh'} : {
    type:'submit',command:{action:'inventory.register-product',name:'New Stock product',base_unit:'piece'},
  },bubbles:true,composed:true}));
  await vi.waitFor(() => expect(reads()).toBeGreaterThan(before));
  await vi.waitFor(() => expect(app.inventory?.busy).toBe(false));
  expect(hiddenReads).toBe(0);
  expect(app.inventory?.report?.mayManage).toBe(true);
  expect(app.inventory?.shoppingList).toBe(retained);
  expect(app.inventory?.shoppingFocus).toEqual({key:'product:product',found:true});
  deny = false; f.shoppingItem(false);
  navigate('#shopping/product:product');
  await vi.waitFor(() => expect(app.inventory?.shoppingFocus).toEqual({key:'product:product',found:false}));
  expect(f.fetch.mock.calls.filter(([,init]) => init.method === 'POST' && String(init.body).includes('inventory.register-product')))
    .toHaveLength(action === 'save' ? 1 : 0);
});

test('the weekly Family summary retries its own read and retires on member and workspace changes', async () => {
  const f = fixture(); f.phase('active');
  const {app} = await f.open();
  const expected = {state:'ready',data:{period:{start:'2026-05-25',end:'2026-06-01'},earned:125,completed:3}};
  await vi.waitFor(() => expect(app.familyOverview).toEqual(expected));
  const summary = app.shadowRoot!.querySelector('domus-family-overview')!;
  await summary.updateComplete;
  expect(summary.view).toBe(app.familyOverview);
  const readCount = () => f.fetch.mock.calls.filter(([path]) => path.endsWith('/family/overview')).length;
  const before = readCount();
  const retry = () => new Event('domus-family-overview-retry',{bubbles:true,composed:true});
  const unrelated = document.createElement('div'); app.append(unrelated); unrelated.dispatchEvent(retry());
  expect(readCount()).toBe(before);
  summary.dispatchEvent(retry());
  await vi.waitFor(() => expect(app.familyOverview).toEqual(expected));
  expect(readCount()).toBe(before+1);
  f.member('replacement'); administrationIntent(app,{type:'refresh'});
  await vi.waitFor(() => expect(readCount()).toBeGreaterThan(before+1));
  f.page.location.href += '#family'; f.events.dispatchEvent(new Event('hashchange'));
  expect(app.familyOverview).toBeNull();
});

test('the weekly summary refreshes at household Monday while Overview stays open', async () => {
  let elapsed = 0, tick!: () => void;
  const f = fixture('standalone', 'en', false, false, {
    serverTime: Date.parse('2026-05-31T21:59:59Z'), timeZone: 'Europe/Madrid', elapsed: () => elapsed,
    overview: () => elapsed < 1000
      ? {period:{start:'2026-05-25',end:'2026-06-01'}, earned_minor:125, completed_count:3}
      : {period:{start:'2026-06-01',end:'2026-06-08'}, earned_minor:0, completed_count:0},
  });
  f.phase('active');
  f.page.setTimeout = callback => {tick = callback; return 1;};
  f.page.clearTimeout = () => {};
  const {app} = await f.open();
  const reads = (route: string) => f.fetch.mock.calls.filter(([path]) => path.endsWith(route)).length;
  await vi.waitFor(() => expect(app.familyOverview).toMatchObject({state:'ready', data:{earned:125}}));
  const sessions = reads('/session');
  elapsed = 999; tick();
  expect(reads('/family/overview')).toBe(1);
  elapsed = 1000; tick();
  await vi.waitFor(() => expect(app.familyOverview).toEqual({state:'ready', data:{
    period:{start:'2026-06-01',end:'2026-06-08'}, earned:0, completed:0,
  }}));
  elapsed = 2000; tick();
  expect(reads('/family/overview')).toBe(2);
  expect(reads('/session')).toBe(sessions);
  elapsed = Number.NaN;
  f.events.dispatchEvent(new Event('hashchange'));
  expect(app.familyOverview).toBeNull();
});
