// Synthetic in-memory ticket workflow. Never use as a production authorization boundary.
import type {ProjectState,AuthorRef} from '../projects/projectModel';
import type {RecordRow} from '../../domain/workspace';
export const categories=['Publishing progress','Manuscript or design','Agreement','Billing and payment','ISBN','Distribution','Dispatch','Royalties','General assistance'] as const;
export type Category=typeof categories[number];
export const states={open:'Open',in_progress:'In progress',awaiting_author:'Awaiting author response',resolved:'Resolved',closed:'Closed'} as const;
export type State=keyof typeof states;
export type Priority='normal'|'high';
export type Message={id:string;from:'Author'|'Publisher';text:string;internal:boolean;at:string};
export type Ticket={id:string;authorId:string;projectId:string|null;subject:string;category:Category;priority:Priority;state:State;source:'portal_demo'|'manual_demo';createdAt:string;updatedAt:string;revision:number;messages:Message[];events:{revision:number;action:string;at:string}[]};
export type SupportState=Ticket[];
const transitions:Record<State,State[]>={open:['in_progress','awaiting_author','resolved'],in_progress:['awaiting_author','resolved'],awaiting_author:['in_progress','resolved'],resolved:['in_progress','closed'],closed:[]};
const at='2026-11-30T09:00:00Z';
export function createDemoSupport():SupportState{return [{id:'DEMO-S01',authorId:'DEMO-A02',projectId:'DEMO-P02',subject:'Copy delivery enquiry',category:'Dispatch',priority:'normal',state:'open',source:'portal_demo',createdAt:at,updatedAt:at,revision:1,messages:[{id:'DEMO-S01-M1',from:'Author',text:'Demo: When will my author copies be dispatched?',internal:false,at}],events:[{revision:1,action:'Demo ticket opened',at}]}]}
function required(v:string,max:number,label:string){const s=v.trim();if(!s||s.length>max)throw Error('Enter valid '+label+'.');return s}
function validTime(at:string){if(!Number.isFinite(Date.parse(at)))throw Error('Invalid event time.')}
export function nextStates(t:Ticket){return transitions[t.state]}
export function actionRequired(t:Ticket){return t.state==='open'||t.state==='in_progress'}
export function supportTotals(s:SupportState){return {active:s.filter(t=>!['resolved','closed'].includes(t.state)).length,needsReply:s.filter(actionRequired).length,waiting:s.filter(t=>t.state==='awaiting_author').length,resolved:s.filter(t=>t.state==='resolved'||t.state==='closed').length}}
function nextId(s:SupportState){let n=s.length+1;while(s.some(t=>t.id==='DEMO-S'+String(n).padStart(2,'0')))n++;return 'DEMO-S'+String(n).padStart(2,'0')}
export function createTicket(s:SupportState,authors:AuthorRef[],projects:ProjectState,input:{authorId:string;projectId:string|null;subject:string;category:Category;priority:Priority;message:string;source:Ticket['source']},at:string):SupportState{
 validTime(at);if(!authors.some(a=>a.id===input.authorId))throw Error('Select an existing demo author.');
 if(input.projectId&&!projects.some(p=>p.id===input.projectId&&p.authorId===input.authorId))throw Error('Select a project belonging to the author.');
 if(!categories.includes(input.category)||!['normal','high'].includes(input.priority)||!['portal_demo','manual_demo'].includes(input.source))throw Error('Invalid ticket details.');
 const subject=required(input.subject,180,'subject'),message=required(input.message,4000,'demo message');
 const id=nextId(s);return [...s,{id,authorId:input.authorId,projectId:input.projectId,subject,category:input.category,priority:input.priority,state:'open',source:input.source,createdAt:at,updatedAt:at,revision:1,messages:[{id:id+'-M1',from:'Author',text:message,internal:false,at}],events:[{revision:1,action:'Demo ticket opened',at}]}];
}
function checked(s:SupportState,id:string,revision:number){const t=s.find(t=>t.id===id);if(!t||t.revision!==revision)throw Error('Ticket changed. Review current record.');if(t.state==='closed')throw Error('Closed tickets are read-only.');return t}
function replace(s:SupportState,t:Ticket,change:Partial<Ticket>,action:string,at:string,message?:Omit<Message,'id'|'at'>):SupportState{
 validTime(at);const revision=t.revision+1;return s.map(x=>x.id===t.id?{...t,...change,updatedAt:at,revision,messages:message?[...t.messages,{...message,id:t.id+'-M'+revision,at}]:t.messages,events:[...t.events,{revision,action,at}]}:x)
}
export function updateTicket(s:SupportState,id:string,revision:number,input:{state?:State;priority?:Priority;text?:string;internal?:boolean},at:string){
 const t=checked(s,id,revision),next=input.state??t.state,priority=input.priority??t.priority;
 const text=input.text?.trim()??'',internal=input.internal===true;
 if(!['normal','high'].includes(priority))throw Error('Invalid priority.');
 if(text.length>4000)throw Error('Message exceeds 4000 characters.');
 if(input.state&&(!transitions[t.state].includes(next)||(next==='resolved'&&(!text||internal))))throw Error('Choose an allowed transition; resolution requires an author-visible reply.');
 if(!text&&!input.state&&priority===t.priority)throw Error('Enter a reply or change ticket details.');
 if(t.state==='resolved'&&text&&!internal&&next!=='in_progress')throw Error('Reopen resolved ticket before sending another public reply.');
 return replace(s,t,{state:next,priority},input.state?'Status: '+states[next]:text?(internal?'Internal note added':'Publisher reply added'):'Priority updated',at,text?{from:'Publisher',text,internal}:undefined);
}
export function simulateAuthorReply(s:SupportState,id:string,authorId:string,revision:number,text:string,at:string){
 const t=checked(s,id,revision);if(t.authorId!==authorId||t.state==='resolved')throw Error('Ticket is not open for this author.');
 const state=t.state==='awaiting_author'?'in_progress':t.state;
 return replace(s,t,{state},'Simulated author reply',at,{from:'Author',text:required(text,4000,'demo reply'),internal:false});
}
export function supportRows(s:SupportState,authors:AuthorRef[]):RecordRow[]{return s.map(t=>({id:t.id,name:t.subject,detail:(authors.find(a=>a.id===t.authorId)?.name??t.authorId)+' · '+t.category,status:states[t.state],note:'Demo support ticket.'}))}
export function authorSupportView(s:SupportState,authorId:string,projectId?:string){
 // Explicit display allowlist; real API must derive author from verified UID.
 return s.filter(t=>t.authorId===authorId&&(projectId===undefined||t.projectId===projectId)).map(t=>({id:t.id,subject:t.subject,category:t.category,priority:t.priority,state:t.state,updatedAt:t.updatedAt,messages:t.messages.filter(m=>!m.internal).map(m=>({id:m.id,from:m.from,text:m.text,at:m.at}))}));
}
