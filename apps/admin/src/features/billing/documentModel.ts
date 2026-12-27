import type {CommercialSnapshot} from './commercialInvoice';
import type {BillingState} from './ledgerModel';
import type {Project} from '../projects/projectModel';
export type Quote={commercial?:CommercialSnapshot;id:string;projectId:string;authorId:string;bookTitle:string;description:string;amount:number;createdAt:string;status:'draft'|'accepted'|'declined';decisionAt?:string};
export type Proforma={commercial?:CommercialSnapshot;id:string;quoteId:string|null;projectId:string;authorId:string;bookTitle:string;description:string;amount:number;createdAt:string};
export type DocumentState={quotes:Quote[];proformas:Proforma[]};
export function createDocumentState():DocumentState{return {quotes:[],proformas:[]}}
function eventTime(at:string){if(!Number.isFinite(Date.parse(at)))throw Error('Invalid event time.');return at}
function nextId(prefix:string,ids:string[]){let n=ids.length+1;while(ids.includes(prefix+String(n).padStart(3,'0')))n++;return prefix+String(n).padStart(3,'0')}
export function createQuote(s:DocumentState,p:Project,description:string,amount:number,at:string):DocumentState{
 if(p.state!=='active'||p.publishedDemo)throw Error('Choose an active, unpublished demo project.');
 const d=description.trim();if(!d||d.length>160)throw Error('Enter a description of up to 160 characters.');
 if(!Number.isSafeInteger(amount)||amount<=0||amount>99999999999)throw Error('Invalid amount.');
 const q:Quote={id:nextId('DEMO-Q-',s.quotes.map(q=>q.id)),projectId:p.id,authorId:p.authorId,bookTitle:p.title,description:d,amount,createdAt:eventTime(at),status:'draft'};
 return {...s,quotes:[...s.quotes,q]};
}
export function decideQuote(s:DocumentState,id:string,decision:'accepted'|'declined',at:string):DocumentState{
 const q=s.quotes.find(q=>q.id===id);if(!q||q.status!=='draft'||(decision!=='accepted'&&decision!=='declined'))throw Error('Only a draft quotation can be decided.');
 return {...s,quotes:s.quotes.map(x=>x.id===id?{...x,status:decision,decisionAt:eventTime(at)}:x)};
}
export function createProforma(s:DocumentState,id:string,at:string):DocumentState{
 const q=s.quotes.find(q=>q.id===id);if(!q||q.status!=='accepted')throw Error('An accepted demo quotation is required.');
 if(s.proformas.some(p=>p.quoteId===id))throw Error('A proforma already exists for this quotation.');
 const p:Proforma={id:nextId('DEMO-PF-',s.proformas.map(x=>x.id)),quoteId:q.id,commercial:q.commercial,projectId:q.projectId,authorId:q.authorId,bookTitle:q.bookTitle,description:q.description,amount:q.amount,createdAt:eventTime(at)};
 return {...s,proformas:[...s.proformas,p]};
}
// Read-only views over authoritative demo ledger events. Never create a second entry.
export function ledgerDocuments(s:BillingState){
 return s.entries.flatMap(e=>{
  if(e.kind!=='receipt'&&e.kind!=='credit_adjustment')return [];
  const invoice=s.invoices.find(i=>i.id===e.invoiceId);if(!invoice)return [];
  const adjustments=s.entries.filter(x=>x.sourceEntryId===e.id&&(x.kind==='receipt_reversal'||x.kind==='refund'));
  const remaining=e.amount-adjustments.reduce((n,x)=>n+x.amount,0);
  return [{id:e.id,invoiceId:invoice.id,projectId:invoice.projectId,authorId:invoice.authorId,bookTitle:invoice.title,kind:e.kind,amount:e.amount,remaining,at:e.at,reference:e.reference,reason:e.reason,status:e.kind==='credit_adjustment'?'Adjustment recorded':remaining===0?'Fully reversed / refunded':remaining<e.amount?'Partially refunded':'Recorded',adjustments}];
 });
}

export function createDirectProforma(s:DocumentState,p:Project,description:string,amount:number,at:string):DocumentState{
 const checked=createQuote(createDocumentState(),p,description,amount,at).quotes[0];
 const doc:Proforma={id:nextId('DEMO-PF-',s.proformas.map(x=>x.id)),quoteId:null,projectId:checked.projectId,authorId:checked.authorId,bookTitle:checked.bookTitle,description:checked.description,amount:checked.amount,createdAt:checked.createdAt};
 return {...s,proformas:[...s.proformas,doc]};
}
