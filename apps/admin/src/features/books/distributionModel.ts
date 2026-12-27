// Synthetic session-only operations. No real printing, publication or courier calls.
import type {Project,ProjectState,AuthorRef,Edition} from '../projects/projectModel';
import {currentVersion,currentProofs} from '../projects/projectModel.ts';
import type {BillingState} from '../billing/ledgerModel';
import {invoiceBalance} from '../billing/ledgerModel.ts';
import type {RecordRow} from '../../domain/workspace';
export type PrintRun={id:string;projectId:string;editionId:string;quantity:number;state:'ordered'|'in_production'|'inspection'|'completed';evidence:string;at:string};
export type Included={id:string;projectId:string;editionId:string;quantity:number;reviewRef:string};
export type Shipment={id:string;orderId:string;projectId:string;editionId:string;quantity:number;runId:string;tracking:string;courier:string;state:'packed'|'shipped'|'in_transit'|'delivered';at:string};
export type Catalogue={projectId:string;editionId:string;description:string;purchaseUrl:string;title:string;authorName:string;format:string;language:string;evidence:string;state:'draft'|'published_demo'|'withdrawn';at:string};
export type OpsState={runs:PrintRun[];included:Included[];shipments:Shipment[];catalogue:Catalogue[]};
export type Order={id:string;projectId:string;editionId:string;quantity:number;kind:'included'|'paid';invoiceId:string|null;paymentReady:boolean};
export const createDemoOps=():OpsState=>({runs:[],included:[],shipments:[],catalogue:[]});
const fail=(message:string):never=>{throw Error(message)};
const qty=(n:number)=>{if(!Number.isSafeInteger(n)||n<1||n>100000)fail('Enter a whole quantity from 1 to 100000.');return n};
const clean=(v:string,max:number)=>{const s=v.trim();if(!s||s.length>max)fail('Enter valid demo details.');return s};
function edition(p:Project,id:string,printOnly=false):Edition{const e=p.editions.find(e=>e.id===id);if(!e||(printOnly&&e.format==='ebook'))return fail('Select an eligible edition of this book.');return e}
function id(prefix:string,list:{id:string}[]){let n=list.length+1;while(list.some(x=>x.id===prefix+String(n).padStart(3,'0')))n++;return prefix+String(n).padStart(3,'0')}
export function evidence(p:Project,editionId:string):string|null{
 const e=edition(p,editionId);
 // Imported published fixture only; not permission to release a new book.
 if(p.publishedDemo&&p.id==='DEMO-P02'&&e.id==='DEMO-P02-E01')return 'historical-demo-fixture:'+e.id;
 if(p.state!=='active'||e.isbnStatus!=='reviewed_demo')return null;
 const manuscript=currentVersion(p,'manuscript',null);if(!manuscript||p.finalManuscriptId!==manuscript.id)return null;
 const kinds=e.format==='ebook'?['front_cover','ebook_asset'] as const:['print_cover','interior'] as const;
 const versions=kinds.map(k=>currentVersion(p,k,e.id));
 if(versions.some(v=>!v||!currentProofs(p).some(pr=>pr.versionId===v.id&&pr.state==='approved_demo')))return null;
 return [manuscript.id,...versions.map(v=>v!.id)].join('|');
}
export function copyOrders(s:OpsState,billing:BillingState):Order[]{
 return [...s.included.map(o=>({id:o.id,projectId:o.projectId,editionId:o.editionId,quantity:o.quantity,kind:'included' as const,invoiceId:null,paymentReady:true})),...billing.invoices.flatMap(i=>i.copyOrder?[{id:i.copyOrder.id,projectId:i.projectId,editionId:i.copyOrder.editionId,quantity:i.copyOrder.quantity,kind:'paid' as const,invoiceId:i.id,paymentReady:invoiceBalance(billing,i).due===0}]:[])];
}
export function addIncluded(s:OpsState,p:Project,editionId:string,quantity:number,reviewRef:string){
 edition(p,editionId,true);if(p.state!=='active'&&!p.publishedDemo)fail('Project is not eligible.');
 if(s.included.some(o=>o.projectId===p.id&&o.editionId===editionId))fail('Included entitlement already recorded for this edition.');
 return {...s,included:[...s.included,{id:id('DEMO-INC-',s.included),projectId:p.id,editionId,quantity:qty(quantity),reviewRef:clean(reviewRef,120)}]};
}
export function addPrintRun(s:OpsState,p:Project,editionId:string,quantity:number,confirmed:boolean,at:string){
 edition(p,editionId,true);const ev=evidence(p,editionId);if(!ev||!confirmed)return fail('Current demo proof evidence and manual quality confirmation required.');
 const run:PrintRun={id:id('DEMO-PRINT-',s.runs),projectId:p.id,editionId,quantity:qty(quantity),state:'ordered',evidence:ev,at};
 return {...s,runs:[...s.runs,run]};
}
const printNext={ordered:'in_production',in_production:'inspection',inspection:'completed'} as const;
export function advancePrint(s:OpsState,p:Project,runId:string,at:string){
 const r=s.runs.find(x=>x.id===runId&&x.projectId===p.id);
 if(!r||r.state==='completed')return fail('No further print transition.');
 if(evidence(p,r.editionId)!==r.evidence)return fail('Proof evidence changed. Stop and review this print run.');
 const next=printNext[r.state];return {...s,runs:s.runs.map(x=>x.id===runId?{...x,state:next,at}:x)};
}
export function orderProgress(s:OpsState,o:Order){
 const ships=s.shipments.filter(x=>x.orderId===o.id);
 const packed=ships.reduce((n,x)=>n+x.quantity,0),dispatched=ships.filter(x=>x.state!=='packed').reduce((n,x)=>n+x.quantity,0),delivered=ships.filter(x=>x.state==='delivered').reduce((n,x)=>n+x.quantity,0);
 return {allocated:packed,dispatched,delivered,remaining:o.quantity-packed};
}
export function availableStock(s:OpsState,r:PrintRun){return r.state==='completed'?r.quantity-s.shipments.filter(x=>x.runId===r.id).reduce((n,x)=>n+x.quantity,0):0}
export function packCopies(s:OpsState,b:BillingState,p:Project,orderId:string,runId:string,quantity:number,at:string){
 const o=copyOrders(s,b).find(x=>x.id===orderId&&x.projectId===p.id),r=s.runs.find(x=>x.id===runId&&x.projectId===p.id);
 if(!o||!r||o.editionId!==r.editionId||!o.paymentReady)return fail('Use a matching completed print run and a settled paid order (or reviewed included entitlement).');
 if(evidence(p,r.editionId)!==r.evidence)return fail('Print evidence is no longer current. Review stock before allocation.');
 qty(quantity);if(quantity>orderProgress(s,o).remaining||quantity>availableStock(s,r))return fail('Quantity exceeds remaining order or available stock.');
 const shipment:Shipment={id:id('DEMO-SHIP-',s.shipments),orderId,projectId:p.id,editionId:o.editionId,quantity,runId,tracking:'',courier:'',state:'packed',at};
 return {...s,shipments:[...s.shipments,shipment]};
}
export function shipCopies(s:OpsState,b:BillingState,p:Project,shipmentId:string,courier:string,tracking:string,at:string){
 const sh=s.shipments.find(x=>x.id===shipmentId&&x.projectId===p.id);
 if(!sh||sh.state!=='packed')return fail('Only packed copies can be shipped.');
 const o=copyOrders(s,b).find(o=>o.id===sh.orderId),r=s.runs.find(r=>r.id===sh.runId);
 if(!o?.paymentReady||!r||evidence(p,sh.editionId)!==r.evidence)return fail('Payment or proof evidence needs review.');
 const ref=clean(tracking,100),c=clean(courier,80);
 if(s.shipments.some(x=>x.tracking.toLowerCase()===ref.toLowerCase()))return fail('Tracking reference already used.');
 return {...s,shipments:s.shipments.map(x=>x.id===sh.id?{...x,tracking:ref,courier:c,state:'shipped' as const,at}:x)};
}
export function advanceShipment(s:OpsState,p:Project,shipmentId:string,at:string){
 const sh=s.shipments.find(x=>x.id===shipmentId&&x.projectId===p.id);
 if(!sh||(sh.state!=='shipped'&&sh.state!=='in_transit'))return fail('Only dispatched shipments can advance.');
 const state:Shipment['state']=sh.state==='shipped'?'in_transit':'delivered';
 return {...s,shipments:s.shipments.map(x=>x.id===shipmentId?{...x,state,at}:x)};
}
export function saveCatalogue(s:OpsState,p:Project,author:AuthorRef,editionId:string,description:string,purchaseUrl:string,at:string){
 const e=edition(p,editionId),ev=evidence(p,editionId);if(!ev||author.id!==p.authorId)return fail('Current demo evidence and matching author required.');
 const url=purchaseUrl.trim();if(url){let parsed:URL;try{parsed=new URL(url)}catch{return fail('Enter a valid HTTPS purchase URL.')}if(parsed.protocol!=='https:'||parsed.username||parsed.password)return fail('Use an HTTPS purchase URL without credentials.')}
 const record:Catalogue={projectId:p.id,editionId,title:p.title,authorName:author.name,format:e.format,language:e.language,description:clean(description,1000),purchaseUrl:url,evidence:ev,state:'draft',at};
 return {...s,catalogue:[...s.catalogue.filter(x=>x.editionId!==editionId),record]};
}
export function releaseCatalogue(s:OpsState,p:Project,editionId:string,confirmed:boolean,at:string){
 const c=s.catalogue.find(x=>x.projectId===p.id&&x.editionId===editionId);
 if(!c||c.state!=='draft'||!confirmed||evidence(p,editionId)!==c.evidence)return fail('Review current evidence and confirm the staging preview release.');
 return {...s,catalogue:s.catalogue.map(x=>x===c?{...x,state:'published_demo' as const,at}:x)};
}
export function withdrawCatalogue(s:OpsState,p:Project,editionId:string,at:string){return {...s,catalogue:s.catalogue.map(c=>c.projectId===p.id&&c.editionId===editionId?{...c,state:'withdrawn' as const,at}:c)}}
export function publicCatalogue(s:OpsState,projects:ProjectState){
 return s.catalogue.filter(c=>{const p=projects.find(p=>p.id===c.projectId);return p&&c.state==='published_demo'&&evidence(p,c.editionId)===c.evidence}).map(c=>({title:c.title,authorName:c.authorName,format:c.format,language:c.language,description:c.description,purchaseUrl:c.purchaseUrl}));
}
export function bookRows(projects:ProjectState,authors:AuthorRef[]):RecordRow[]{return projects.filter(p=>p.editions.length>0).map(p=>({id:p.bookId,name:p.title,detail:authors.find(a=>a.id===p.authorId)?.name??p.authorId,status:p.publishedDemo?'Published fixture':'Pre-publication',note:'Demo edition and fulfillment workspace.'}))}
export function authorFulfillment(s:OpsState,b:BillingState,p:Project,authorId:string){if(p.authorId!==authorId)return [];return copyOrders(s,b).filter(o=>o.projectId===p.id).map(o=>({id:o.id,kind:o.kind,quantity:o.quantity,paymentReady:o.paymentReady,...orderProgress(s,o),shipments:s.shipments.filter(sh=>sh.orderId===o.id).map(sh=>({id:sh.id,quantity:sh.quantity,state:sh.state,tracking:sh.tracking,courier:sh.courier}))}))}
