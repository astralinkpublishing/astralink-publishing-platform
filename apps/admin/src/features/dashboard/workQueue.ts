import { projectAgreement, publishingJourney } from '../projects/publishingJourney.ts';
// Read-only derived recommendations, not a job runner or an authorization boundary.
import type {LegacyModuleId, ModuleId} from '../../domain/workspace';
import {money} from '../../domain/workspace.ts';
import type {CrmState} from '../authors/crmModel';
import {isOpen,needsFollowUp} from '../authors/crmModel.ts';
import type {ProjectState} from '../projects/projectModel';
import {currentProofs,taskKinds,fileKinds} from '../projects/projectModel.ts';
import type {AgreementState} from '../agreements/agreementModel';
import {currentAgreement,invitationActive} from '../agreements/agreementModel.ts';
import type {BillingState} from '../billing/ledgerModel';
import {invoiceBalance,billingTotals} from '../billing/ledgerModel.ts';
import type {OpsState} from '../books/distributionModel';
import {copyOrders,orderProgress,availableStock,evidence} from '../books/distributionModel.ts';
import type {RoyaltyState} from '../royalties/royaltyModel';
import {royaltyTotals} from '../royalties/royaltyModel.ts';
import type {SupportState} from '../support/supportModel';
import {actionRequired} from '../support/supportModel.ts';
export type WorkspaceSnapshot={crm:CrmState;projects:ProjectState;agreements:AgreementState;billing:BillingState;ops:OpsState;royalties:RoyaltyState;support:SupportState};
export type PpmsSnapshot={demo?:boolean;crm:CrmState;projects:ProjectState;agreements:AgreementState;ops:OpsState;royalties:RoyaltyState;support:SupportState};
export type Priority='urgent'|'overdue'|'today'|'attention'|'upcoming'|'waiting';
export const priorities:Record<Priority,string>={urgent:'High priority',overdue:'Overdue',today:'Due today',attention:'Needs action',upcoming:'Next 7 days',waiting:'Waiting'};
export type WorkItem={id:string;module:LegacyModuleId;record:string;tab?:string;title:string;detail:string;priority:Priority;due?:string};
export type PpmsWorkItem=Omit<WorkItem,'module'>&{module:ModuleId};
export function businessDate(now:Date){const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);return ['year','month','day'].map(k=>parts.find(p=>p.type===k)!.value).join('-')}
function datePriority(due:string,today:string):Priority{if(!due)return 'attention';if(due<today)return 'overdue';if(due===today)return 'today';const end=new Date(today+'T00:00:00Z');end.setUTCDate(end.getUTCDate()+7);return due<=end.toISOString().slice(0,10)?'upcoming':'waiting'}
const order:Priority[]=['urgent','overdue','today','attention','upcoming','waiting'];
function deriveCorePpmsItems(s:{crm:CrmState;projects:ProjectState;agreements:AgreementState;support:SupportState},now:Date,agreementModule:ModuleId='projects'):PpmsWorkItem[]{
 const today=businessDate(now),at=now.toISOString(),out:PpmsWorkItem[]=[];
 const add=(id:string,module:ModuleId,record:string,title:string,detail:string,priority:Priority,tab?:string,due?:string)=>out.push({id,module,record,title,detail,priority,tab,due:due||undefined});
 for(const l of s.crm.leads.filter(isOpen)){
  if(l.followUp||needsFollowUp(l,today))add('lead:'+l.id,'authors',l.id,'Follow up: '+l.name,l.title,datePriority(l.followUp,today),undefined,l.followUp);
  else if(l.stage==='new')add('lead:'+l.id,'authors',l.id,'Review new enquiry: '+l.name,l.title,'attention');
 }
 for(const p of s.projects.filter(p=>p.state==='active'&&!p.publishedDemo)){
  if(p.target)add('target:'+p.id,'projects',p.id,'Review project deadline',p.title,datePriority(p.target,today),'overview',p.target);
  const a=projectAgreement(p,s.agreements);
  const agTab=agreementModule==='projects'?'agreements':undefined;
  if(!a)add('agreement:'+p.id,agreementModule,p.id,'Prepare agreement',p.title,'attention',agTab);
  else if(a.status==='cancelled')add('agreement:'+p.id,agreementModule,p.id,'Review cancelled agreement',p.title,'attention',agTab);
  else if(a.status==='submitted_by_author')add('agreement:'+p.id,agreementModule,p.id,'Review author submission',p.title,'attention',agTab);
  else if(a.status!=='signed_and_executed'){
   if(!invitationActive(a,at))add('agreement:'+p.id,agreementModule,p.id,'Prepare or renew invitation',p.title,'attention',agTab);
   else add('agreement:'+p.id,agreementModule,p.id,a.status==='draft_link_created'?'Awaiting author submission':'Awaiting author signature',p.title,'waiting',agTab);
  }
  for(const proof of currentProofs(p)){
   const v=p.versions.find(v=>v.id===proof.versionId);if(!v||proof.state==='approved_demo')continue;
   add('proof:'+p.id+':'+proof.versionId,'projects',p.id,proof.state==='pending'?'Awaiting proof decision':'Review requested proof changes',p.title+' · '+fileKinds[v.kind]+' v'+v.number,proof.state==='pending'?'waiting':'attention','proofs');
  }
  for(const t of p.tasks.filter(t=>t.state!=='completed'))add('task:'+p.id+':'+t.id,'projects',p.id,taskKinds[t.kind],p.title+' · '+t.assignee+' · '+t.id,datePriority(t.due,today),'tasks',t.due);
 }
 for(const t of s.support.filter(t=>actionRequired(t)||t.state==='awaiting_author'))add('support:'+t.id,'support',t.id,actionRequired(t)?'Reply: '+t.subject:'Awaiting author: '+t.subject,s.crm.authors.find(a=>a.id===t.authorId)?.name??t.authorId,actionRequired(t)?t.priority==='high'?'urgent':'attention':'waiting');
 return out;
}
export function derivePpmsWorkQueue(s:PpmsSnapshot,now:Date):PpmsWorkItem[]{
 const out:PpmsWorkItem[]=[...deriveCorePpmsItems(s,now,'agreements')];
 const add=(id:string,module:ModuleId,record:string,title:string,detail:string,priority:Priority,tab?:string,due?:string)=>out.push({id,module,record,title,detail,priority,tab,due:due||undefined});
 for (const p of s.projects.filter(project => project.state === 'active' && !project.publishedDemo)) {
  const steps = publishingJourney(p, s.agreements, s.ops, s.demo === true).flatMap(m => m.steps);
  const pending = new Map(steps.filter(step => !step.done).map(step => [step.id, step]));
  const a = projectAgreement(p, s.agreements);
  if (pending.has('contract-payment')) add('payment:' + p.id, 'projects', p.id, 'Verify publishing payment', p.title, 'waiting', 'overview');
  else if (a?.status === 'signed_and_executed' && pending.has('contract-scope')) add('scope:' + p.id, 'agreements', p.id, 'Confirm contracted services', p.title, 'attention');
  if (!pending.has('manuscript-received') && pending.has('manuscript-editorial_review') &&
      !p.tasks.some(t => t.kind === 'editorial_review' && t.state !== 'completed')) {
   add('manuscript:' + p.id, 'projects', p.id, 'Review current manuscript', p.title, 'attention', 'tasks');
  }
  for (const edition of p.editions) {
   if (pending.has(edition.id + '-isbn')) add('isbn:' + p.id + ':' + edition.id, 'projects', p.id, 'Verify edition ISBN', p.title + ' · ' + edition.format, 'attention', 'editions');
  }
 }
 for(const r of s.ops.runs.filter(r=>r.state!=='completed')){
  const p=s.projects.find(p=>p.id===r.projectId);if(!p)continue;
  const stale=evidence(p,r.editionId)!==r.evidence;
  add('print:'+r.id,'books',p.bookId,stale?'Review changed print evidence':r.state==='inspection'?'Review print inspection':'Check print run',p.title+' · '+r.id,stale?'urgent':r.state==='inspection'?'attention':'waiting','printing');
 }
 const orders=copyOrders(s.ops,{invoices:[],entries:[]});
 for(const o of orders){const p=s.projects.find(p=>p.id===o.projectId);if(!p)continue;const progress=orderProgress(s.ops,o);
  if(progress.remaining>0&&o.paymentReady){
   const stock=s.ops.runs.filter(r=>r.projectId===p.id&&r.editionId===o.editionId&&evidence(p,r.editionId)===r.evidence).reduce((n,r)=>n+availableStock(s.ops,r),0);
   add('copies:'+o.id,'books',p.bookId,stock>0?'Review packing allocation':'Review print or stock requirement',p.title+' · '+o.id+' · '+progress.remaining+' remaining','attention',stock>0?'dispatch':'printing');
  }
 }
 for(const sh of s.ops.shipments.filter(sh=>sh.state!=='delivered')){
  const p=s.projects.find(p=>p.id===sh.projectId);if(!p)continue;
  const o=orders.find(o=>o.id===sh.orderId),r=s.ops.runs.find(r=>r.id===sh.runId);
  const blocked=sh.state==='packed'&&(!o?.paymentReady||!r||evidence(p,sh.editionId)!==r.evidence);
  add('shipment:'+sh.id,'books',p.bookId,blocked?'Review blocked shipment':sh.state==='packed'?'Review packed shipment':'Awaiting delivery confirmation',p.title+' · '+sh.id,blocked?'urgent':sh.state==='packed'?'attention':'waiting','dispatch');
 }
 for(const r of s.royalties.statements.filter(r=>r.amount>0&&r.status!=='Paid'))add('royalty:'+r.id,'royalties',r.id,r.status==='Processing'?'Verify royalty settlement':'Review royalty statement',r.title+' · '+money(r.amount),'attention');
 return [...new Map(out.map(item => [item.id, item])).values()].sort((a,b)=>order.indexOf(a.priority)-order.indexOf(b.priority)||(a.due||'9999-12-31').localeCompare(b.due||'9999-12-31')||a.id.localeCompare(b.id));
}
export function ppmsSummary(s:PpmsSnapshot,queue:PpmsWorkItem[]){
 const active=s.projects.filter(p=>p.state==='active'&&!p.publishedDemo);
 const pendingAgreements=active.filter(p=>{const a=currentAgreement(s.agreements,p.id);return !a||(a.status!=='signed_and_executed'&&a.status!=='cancelled');}).length;
 const openTasks=active.reduce((n,p)=>n+p.tasks.filter(t=>t.state!=='completed').length,0);
 return {
  openEnquiries:s.crm.leads.filter(isOpen).length,
  activeProjects:active.length,
  pendingApprovals:active.reduce((n,p)=>n+currentProofs(p).filter(x=>x.state==='pending').length,0),
  pendingAgreements,
  openTasks,
  pendingRoyalties:royaltyTotals(s.royalties).pending,
  needsReply:s.support.filter(actionRequired).length,
  urgent:queue.filter(a=>a.priority==='urgent'||a.priority==='overdue').length,
  waiting:queue.filter(a=>a.priority==='waiting').length,
  today:queue.filter(a=>a.priority==='today'||a.priority==='attention'||a.priority==='urgent'||a.priority==='overdue').length,
 };
}
export function deriveWorkQueue(s:WorkspaceSnapshot,now:Date):WorkItem[]{
 const today=businessDate(now),out:WorkItem[]=[...deriveCorePpmsItems(s,now,'projects')];
 const add=(id:string,module:LegacyModuleId,record:string,title:string,detail:string,priority:Priority,tab?:string,due?:string)=>out.push({id,module,record,title,detail,priority,tab,due:due||undefined});
 for(const i of s.billing.invoices){const due=invoiceBalance(s.billing,i).due;if(due>0)add('invoice:'+i.id,'billing',i.id,'Review outstanding invoice',i.title+' · '+money(due),datePriority(i.dueDate,today),undefined,i.dueDate)}
 for(const r of s.ops.runs.filter(r=>r.state!=='completed')){
  const p=s.projects.find(p=>p.id===r.projectId);if(!p)continue;
  const stale=evidence(p,r.editionId)!==r.evidence;
  add('print:'+r.id,'books',p.bookId,stale?'Review changed print evidence':r.state==='inspection'?'Review print inspection':'Check print run',p.title+' · '+r.id,stale?'urgent':r.state==='inspection'?'attention':'waiting','printing');
 }
 const orders=copyOrders(s.ops,s.billing);
 for(const o of orders){const p=s.projects.find(p=>p.id===o.projectId);if(!p)continue;const progress=orderProgress(s.ops,o);
  if(progress.remaining>0&&o.paymentReady){
   const stock=s.ops.runs.filter(r=>r.projectId===p.id&&r.editionId===o.editionId&&evidence(p,r.editionId)===r.evidence).reduce((n,r)=>n+availableStock(s.ops,r),0);
   add('copies:'+o.id,'books',p.bookId,stock>0?'Review packing allocation':'Review print or stock requirement',p.title+' · '+o.id+' · '+progress.remaining+' remaining', 'attention',stock>0?'dispatch':'printing');
  }
 }
 for(const sh of s.ops.shipments.filter(sh=>sh.state!=='delivered')){
  const p=s.projects.find(p=>p.id===sh.projectId);if(!p)continue;
  const o=orders.find(o=>o.id===sh.orderId),r=s.ops.runs.find(r=>r.id===sh.runId);
  const blocked=sh.state==='packed'&&(!o?.paymentReady||!r||evidence(p,sh.editionId)!==r.evidence);
  add('shipment:'+sh.id,'books',p.bookId,blocked?'Review blocked shipment':sh.state==='packed'?'Review packed shipment':'Awaiting delivery confirmation',p.title+' · '+sh.id,blocked?'urgent':sh.state==='packed'?'attention':'waiting','dispatch');
 }
 for(const c of s.ops.catalogue.filter(c=>c.state==='draft'||c.state==='published_demo')){
  const p=s.projects.find(p=>p.id===c.projectId);if(!p)continue;const stale=evidence(p,c.editionId)!==c.evidence;
  if(stale||c.state==='draft')add('catalogue:'+c.editionId,'books',p.bookId,stale?'Review changed catalogue evidence':'Review catalogue draft',p.title+' · '+c.format,stale?'urgent':'attention','catalogue');
 }
 for(const r of s.royalties.statements.filter(r=>r.amount>0&&r.status!=='Paid'))add('royalty:'+r.id,'royalties',r.id,r.status==='Processing'?'Verify royalty settlement':'Review royalty statement',r.title+' · '+money(r.amount),'attention');
 return out.sort((a,b)=>order.indexOf(a.priority)-order.indexOf(b.priority)||(a.due||'9999-12-31').localeCompare(b.due||'9999-12-31')||a.id.localeCompare(b.id));
}
export function dashboardSummary(s:WorkspaceSnapshot,queue:WorkItem[]){
 const active=s.projects.filter(p=>p.state==='active'&&!p.publishedDemo);
 return {openEnquiries:s.crm.leads.filter(isOpen).length,activeProjects:active.length,pendingApprovals:active.reduce((n,p)=>n+currentProofs(p).filter(x=>x.state==='pending').length,0),outstanding:billingTotals(s.billing).due,pendingRoyalties:royaltyTotals(s.royalties).pending,needsReply:s.support.filter(actionRequired).length,urgent:queue.filter(a=>a.priority==='urgent'||a.priority==='overdue').length,waiting:queue.filter(a=>a.priority==='waiting').length,today:queue.filter(a=>a.priority==='today'||a.priority==='attention'||a.priority==='urgent'||a.priority==='overdue').length}
}
