import {html} from 'lit';
import type {Meta, StoryObj} from '@storybook/web-components-vite';
import type {EntryView} from '../src/application/entry-controller';
import type {InventoryState} from '../src/application/inventory-controller';
import type {TaskView} from '../src/application/task-controller';
import {entryDecision} from '../src/domain/entry';
import {revisionValue} from '../src/domain/administration';
import type {Language} from '../src/presentation/messages';
import '../src/presentation/domus-app';

type Example = 'default' | 'reader' | 'read-only' | 'loading' | 'empty' | 'unavailable'
  | 'uncertain' | 'missing-original' | 'saved-unavailable' | 'long-text';
type Arguments = {example:Example; language:Language; deployment:'native'|'standalone'};
const time=1_800_000_000_000, revision=revisionValue('1');
const context={installationId:'01234567-89ab-cdef-0123-456789abcdef',channel:'edge' as const,subject:'a'.repeat(32)};

function entry(args:Arguments):EntryView {
  const session={context,deployment:args.deployment,access:args.example==='read-only'?'read_only' as const:'full' as const,
    serverTime:time,expiresAt:time+900000,householdApiAvailable:true};
  const authorization={state:'active' as const,setupAllowed:false,enrollmentAllowed:false,permissions:['household.read']};
  return {phase:'ready',busy:false,session,authorization,decision:entryDecision(args.deployment,session,authorization,time),
    household:{householdId:'fictional-home',name:'Maple House',timeZone:'Europe/Madrid',revision},
    journal:null,outcome:null,notice:null,fields:[],cleanup:null};
}

function inventory(args:Arguments):InventoryState {
  const mayManage=args.example!=='reader', empty=args.example==='empty';
  const pending=args.example==='uncertain'||args.example==='missing-original';
  const unavailable=args.example==='unavailable'||args.example==='saved-unavailable';
  const brand=empty?'':args.example==='long-text'?'🧼'.repeat(160):'Fictional brand';
  const description=empty?'':args.example==='long-text'?'🧼'.repeat(1000):'Storage notes\r\nKeep the label: <b>plain text</b>\t🧼';
  const metadataRevision=empty?'0' as const:revision;
  return {scope:{key:'fictional-metadata-owner',context,readOnly:args.example==='read-only'},
    report:{mayManage,mayShop:false,mayRequest:false,cursor:null,locations:[],products:[{
      id:'fictional-soap',referenceId:'fictional-reference',name:'Fictional soap',unit:'piece',
      recorded:'2',reserved:'1',available:'1',outstandingPurchase:'0',shoppingNeeded:'0',
      replenishment:{sourceId:'fictional-soap',minimum:'0',target:'0',revision:'0',needed:'0'},
    }]},history:null,busy:args.example==='loading',pending,notice:pending?'uncertain':null,
    originalMissing:args.example==='missing-original',
    result:args.example==='saved-unavailable'?{kind:'committed',operationId:'fictional-original',productId:'fictional-soap',movement:null,
      metadataSaved:{productId:'fictional-soap',brand,description,revision,expectedRevision:'0',changes:{brand,description}}}:null,
    metadata:{productId:'fictional-soap',loading:args.example==='loading',unavailable,
      current:unavailable||args.example==='loading'?null:{productId:'fictional-soap',productName:'Fictional soap',
        mayManage,brand,description,revision:metadataRevision}}};
}

const meta:Meta<Arguments>={title:'Domus/Product metadata',args:{example:'default',language:'en',deployment:'native'},
  argTypes:{example:{control:false},language:{control:'inline-radio',options:['en','es']},
    deployment:{control:'inline-radio',options:['native','standalone']}},
  render:args=>{
    const view=entry(args);
    const tasks:TaskView={phase:'ready',busy:false,session:view.session,access:{householdId:'fictional-home',
      memberId:'fictional-reader',canCreate:false,canReviewSchedule:false},scopeKey:'fictional-metadata-workspace',
      readOnly:args.example==='read-only',page:{items:[],nextCursor:null},detail:null,materialHistory:null,template:null,templateUnavailable:false,records:[],outcome:null,notice:null};
    return html`<p style="margin:0;padding:8px 20px;background:#fff3cd;color:#523e09;font:14px system-ui">
      Fictional product state. No server is connected; actions emit intents only.</p>
      <domus-app .view=${view} .tasks=${tasks} .inventory=${inventory(args)} .language=${args.language}
        .deployment=${args.deployment} .workspaceDestination=${'inventory'}></domus-app>`;
  }};
export default meta;
type Story=StoryObj<Arguments>;
export const Default:Story={};
export const Reader:Story={args:{example:'reader'}};
export const ReadOnly:Story={args:{example:'read-only'}};
export const Loading:Story={args:{example:'loading'}};
export const Empty:Story={args:{example:'empty'}};
export const Unavailable:Story={args:{example:'unavailable'}};
export const Uncertain:Story={args:{example:'uncertain'}};
export const MissingOriginal:Story={args:{example:'missing-original'}};
export const SavedUnavailable:Story={args:{example:'saved-unavailable'}};
export const LongText:Story={args:{example:'long-text'}};
export const Spanish:Story={args:{language:'es'}};
