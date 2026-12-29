import type { RecordRow } from '../../domain/workspace';
// In-memory synthetic publishing workflow. Not production authorization or storage.
export const stages = {initiated:'Project initiated',manuscript_received:'Manuscript received',revision_required:'Revision requested',editorial_review:'Editorial review',design_in_progress:'Design in progress',author_review:'Author review',quality_control:'Quality control'} as const;
export type Stage=keyof typeof stages;
export const taskKinds={editorial_review:'Editorial review',editing:'Editing',proofreading:'Proofreading',cover_design:'Cover design',interior_layout:'Interior typesetting',ebook_design:'Ebook design'} as const;
export type TaskKind=keyof typeof taskKinds;
export const taskStates={pending:'Pending',in_progress:'In progress',completed:'Completed'} as const;
export type TaskState=keyof typeof taskStates;
export const fileKinds={manuscript:'Manuscript',front_cover:'Front cover',print_cover:'Full print cover',interior:'Interior',ebook_asset:'Ebook asset'} as const;
export type FileKind=keyof typeof fileKinds;
export const formats={paperback:'Paperback',hardcover:'Hardcover',ebook:'Ebook'} as const;
export type Format=keyof typeof formats;
export type AuthorRef={id:string;name:string;portalEmail?:string};
export type Plan='Orbit'|'Galaxy'|'Infinity'|'Elite';
export type Version={id:string;kind:FileKind;editionId:string|null;number:number;name:string;at:string};
export type Task={id:string;kind:TaskKind;assignee:string;due:string;state:TaskState;versionId:string|null};
export type Edition={id:string;format:Format;language:string;isbnStatus:'not_recorded'|'reviewed_demo'};
export type Proof={versionId:string;editionId:string;state:'pending'|'approved_demo'|'changes_requested';at:string};
export type WorkflowMilestoneId = 'manuscript_review'|'editing'|'proofreading'|'interior_layout'|'cover_design'|'author_proof'|'final_files'|'print_readiness'|'publication_readiness';
export type WorkflowMilestone = {state:'pending'|'approved'|'awaiting_author'|'changes_requested'|'not_required';at:string|null;fileId:string|null;
  due?:string;priority?:'normal'|'high';feedback?:string;actionRequired?:boolean;productionSource?:string};
export type Project={manualPublication?:boolean;publishedAt?:string|null;isInternalTestRecord?:boolean;workflowRevision?:number;progress?:number;coordinatorUid?:string;departmentAssignments?:Record<string,string>;
  milestones?:Partial<Record<WorkflowMilestoneId,WorkflowMilestone>>|Array<WorkflowMilestone & {id:WorkflowMilestoneId}>;id:string;authorId:string;bookId:string;authorEmail?:string;title:string;plan:{name:Plan;capturedAt:string;source:'demo_reference'|'authorized_activation'};target:string;stage:Stage;state:'active'|'on_hold'|'archived';publishedDemo:boolean;versions:Version[];finalManuscriptId:string|null;tasks:Task[];editions:Edition[];proofs:Proof[];events:{at:string;action:string}[]};
export type ProjectState=Project[];
const initialAt='2026-11-30T09:00:00.000Z';
const base=(id:string,authorId:string,title:string,plan:Plan):Project=>({id,authorId,bookId:id.replace('DEMO-P','DEMO-T'),title,plan:{name:plan,capturedAt:initialAt,source:'demo_reference'},target:'',stage:'initiated',state:'active',publishedDemo:false,versions:[],finalManuscriptId:null,tasks:[],editions:[],proofs:[],events:[{at:initialAt,action:'Demo project created'}]});
export function createDemoProjects():ProjectState{
 const a=base('DEMO-P01','DEMO-A01','The Quiet River','Infinity');
 a.stage='author_review';a.editions=[{id:'DEMO-P01-E01',format:'paperback',language:'English',isbnStatus:'not_recorded'}];
 a.versions=[{id:'DEMO-P01-V01',kind:'manuscript',editionId:null,number:1,name:'manuscript-v1.pdf',at:initialAt},{id:'DEMO-P01-V02',kind:'front_cover',editionId:a.editions[0].id,number:1,name:'cover-v1.pdf',at:initialAt}];a.finalManuscriptId=a.versions[0].id;
 a.proofs=[{versionId:a.versions[1].id,editionId:a.editions[0].id,state:'pending',at:initialAt}];a.tasks=[{id:'DEMO-P01-K01',kind:'editing',assignee:'Demo editor',due:'',state:'completed',versionId:a.finalManuscriptId}];
 const b=base('DEMO-P02','DEMO-A02','Pages of Tomorrow','Infinity');b.publishedDemo=true;b.state='archived';b.stage='quality_control';b.editions=[{id:'DEMO-P02-E01',format:'paperback',language:'English',isbnStatus:'reviewed_demo'}];
 const c=base('DEMO-P03','DEMO-A01','Little Discoveries','Elite');c.stage='editorial_review';
 return [a,b,c];
}
function required(v:string,max:number,label:string){const s=v.trim();if(!s||s.length>max)throw Error('Enter a valid '+label+'.');return s}
function validDate(v:string){if(!v)return '';if(!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error('Invalid date.');const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==v)throw Error('Invalid date.');return v}
function nextId(prefix:string,ids:string[]){let n=ids.length+1;while(ids.includes(prefix+String(n).padStart(2,'0')))n++;return prefix+String(n).padStart(2,'0')}
function change(state:ProjectState,id:string,at:string,action:string,fn:(p:Project)=>Project){const p=state.find(x=>x.id===id);if(!p)throw Error('Project not found.');if(p.state!=='active'||p.publishedDemo)throw Error('Only active projects can be changed.');const next=fn(p);return state.map(x=>x.id===id?{...next,events:[...p.events,{at,action}]}:x)}
export function addProject(state:ProjectState,authors:AuthorRef[],input:{authorId:string;title:string;plan:Plan;target:string},at:string){
 if(!authors.some(a=>a.id===input.authorId))throw Error('Select an existing demo author.');
 const title=required(input.title,160,'working title');if(!['Infinity','Elite'].includes(input.plan))throw Error('Select a demo plan.');
 if(state.some(p=>p.authorId===input.authorId&&p.title.toLowerCase()===title.toLowerCase()))throw Error('This author already has a project for this title. Open the existing record.');
 const id=nextId('DEMO-P',state.map(p=>p.id));return [...state,{...base(id,input.authorId,title,input.plan),target:validDate(input.target),plan:{name:input.plan,capturedAt:at,source:'demo_reference' as const},events:[{at,action:'Demo project created'}]}];
}
export function currentVersion(p:Project,kind:FileKind,editionId:string|null){return p.versions.filter(v=>v.kind===kind&&v.editionId===editionId).at(-1)}
export function currentProofs(p:Project){return p.proofs.filter(proof=>{const v=p.versions.find(x=>x.id===proof.versionId);return v&&currentVersion(p,v.kind,v.editionId)?.id===v.id})}
export function pendingProofs(p:Project){return currentProofs(p).filter(x=>x.state==='pending')}
export function addEdition(state:ProjectState,id:string,input:{format:Format;language:string},at:string){
 return change(state,id,at,'Demo edition created',p=>{if(!Object.hasOwn(formats,input.format))throw Error('Invalid format.');const language=required(input.language,60,'language');if(p.editions.some(e=>e.format===input.format&&e.language.toLowerCase()===language.toLowerCase()))throw Error('Edition already exists.');const edition:Edition={id:nextId(p.id+'-E',p.editions.map(e=>e.id)),format:input.format,language,isbnStatus:'not_recorded'};return {...p,editions:[...p.editions,edition]}});
}
export function reviewIsbn(state:ProjectState,id:string,editionId:string,at:string){return change(state,id,at,'Demo ISBN review recorded (no allocation)',p=>{if(!p.editions.some(e=>e.id===editionId&&e.isbnStatus==='not_recorded'))throw Error('Edition missing or already reviewed.');return {...p,editions:p.editions.map(e=>e.id===editionId?{...e,isbnStatus:'reviewed_demo' as const}:e)}})}
export function addVersion(state:ProjectState,id:string,input:{kind:FileKind;editionId:string|null;name:string},at:string){
 return change(state,id,at,'Demo file version registered',p=>{if(!Object.hasOwn(fileKinds,input.kind))throw Error('Invalid file kind.');if(input.kind==='manuscript'?input.editionId!==null:!p.editions.some(e=>e.id===input.editionId))throw Error('Design versions require an edition; manuscripts are project-level.');
 const name=required(input.name,120,'demo filename');if(/[\\/]/.test(name))throw Error('Enter a filename, not a path.');
 const previous=currentVersion(p,input.kind,input.editionId);
 const version:Version={...input,name,id:nextId(p.id+'-V',p.versions.map(v=>v.id)),number:(previous?.number??0)+1,at};
 return {...p,versions:[...p.versions,version],finalManuscriptId:input.kind==='manuscript'?null:p.finalManuscriptId};
 });
}
export function selectFinal(state:ProjectState,id:string,versionId:string,at:string){return change(state,id,at,'Demo final manuscript selected',p=>{if(currentVersion(p,'manuscript',null)?.id!==versionId)throw Error('Select the current manuscript version.');return {...p,finalManuscriptId:versionId}})}
export function requestProof(state:ProjectState,id:string,versionId:string,at:string){return change(state,id,at,'Demo proof request created',p=>{const v=p.versions.find(v=>v.id===versionId);if(!v||!v.editionId||v.kind==='manuscript'||currentVersion(p,v.kind,v.editionId)?.id!==v.id)throw Error('Select a current edition design version.');if(p.proofs.some(x=>x.versionId===versionId))throw Error('This version already has a proof request.');const proof:Proof={versionId,editionId:v.editionId,state:'pending',at};return {...p,proofs:[...p.proofs,proof]}})}
export function simulateProofDecision(state:ProjectState,id:string,versionId:string,decision:'approved_demo'|'changes_requested',at:string){return change(state,id,at,'Simulated author proof decision',p=>{if(!['approved_demo','changes_requested'].includes(decision)||!pendingProofs(p).some(x=>x.versionId===versionId))throw Error('Only a current pending demo proof can be decided.');return {...p,proofs:p.proofs.map(x=>x.versionId===versionId?{...x,state:decision,at}:x)}})}
export function addTask(state:ProjectState,id:string,input:{kind:TaskKind;assignee:string;due:string;versionId:string|null},at:string){return change(state,id,at,'Demo task created',p=>{if(!Object.hasOwn(taskKinds,input.kind))throw Error('Invalid task type.');if(input.versionId&&!p.versions.some(v=>v.id===input.versionId))throw Error('Version does not belong to this project.');const task:Task={...input,assignee:required(input.assignee,100,'demo assignee'),due:validDate(input.due),state:'pending',id:nextId(p.id+'-K',p.tasks.map(t=>t.id))};return {...p,tasks:[...p.tasks,task]}})}
export function updateTask(state:ProjectState,id:string,taskId:string,next:TaskState,at:string){return change(state,id,at,'Demo task status changed',p=>{if(!Object.hasOwn(taskStates,next)||!p.tasks.some(t=>t.id===taskId))throw Error('Invalid task or state.');return {...p,tasks:p.tasks.map(t=>t.id===taskId?{...t,state:next}:t)}})}
export function setStage(state:ProjectState,id:string,stage:Stage,at:string){return change(state,id,at,'Demo stage changed to '+stages[stage],p=>{if(!Object.hasOwn(stages,stage))throw Error('Invalid stage.');return {...p,stage}})}
export function projectStatus(p:Project){return p.publishedDemo?'Published':p.state==='on_hold'?'On hold':p.state==='archived'?'Archived':stages[p.stage]}
export function projectRows(state:ProjectState,authors:AuthorRef[]):RecordRow[]{return state.map(p=>({id:p.id,name:p.title,detail:(authors.find(a=>a.id===p.authorId)?.name??p.authorId)+' · '+p.plan.name,status:projectStatus(p),note:'Synthetic project only.'}))}
