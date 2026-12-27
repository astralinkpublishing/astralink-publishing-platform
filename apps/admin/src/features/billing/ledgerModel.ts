import type {CommercialSnapshot} from './commercialInvoice';
// Session-only operational billing prototype. No tax invoice, gateway or real money movement.
import type {RecordRow} from '../../domain/workspace';
import type {Project, AuthorRef} from '../projects/projectModel';
export type CopyOrder={id:string;reference:string;editionId:string;format:'paperback'|'hardcover';language:string;quantity:number;unitPrice:number;shipping:number};
export type Invoice={commercial?:CommercialSnapshot;sourceQuoteId?:string;category:'publishing_services'|'author_copies';copyOrder?:CopyOrder;id:string;authorId:string;projectId:string;bookId:string;title:string;description:string;amount:number;issuedAt:string;dueDate:string};
export type Entry={id:string;invoiceId:string;kind:'invoice_issued'|'receipt'|'receipt_reversal'|'credit_adjustment'|'refund';amount:number;at:string;reference:string;reason:string;sourceEntryId:string|null};
export type BillingState={invoices:Invoice[];entries:Entry[]};
const at='2026-11-30T09:00:00Z';
const seedInvoice=(id:string,authorId:string,projectId:string,bookId:string,title:string,amount:number):Invoice=>({category:'publishing_services',id,authorId,projectId,bookId,title,description:'Demo publishing services',amount,issuedAt:at,dueDate:''});
export function createDemoBilling():BillingState{
 const invoices=[seedInvoice('DEMO-INV-001','DEMO-A01','DEMO-P01','DEMO-T01','The Quiet River',1200000),seedInvoice('DEMO-INV-002','DEMO-A02','DEMO-P02','DEMO-T02','Pages of Tomorrow',800000)];
 const entries:Entry[]=[];
 for(const [i,invoice] of invoices.entries()){
  entries.push({id:'DEMO-TXN-'+String(entries.length+1).padStart(4,'0'),invoiceId:invoice.id,kind:'invoice_issued',amount:invoice.amount,at,reference:invoice.id,reason:'Synthetic fixture',sourceEntryId:null});
  entries.push({id:'DEMO-TXN-'+String(entries.length+1).padStart(4,'0'),invoiceId:invoice.id,kind:'receipt',amount:i===0?500000:800000,at,reference:'DEMO-PAY-'+(i+1),reason:'Synthetic fixture',sourceEntryId:null});
 }
 return {invoices,entries};
}
export function parseRupees(s:string){const v=s.trim();if(!/^\d{1,9}(\.\d{1,2})?$/.test(v))throw Error('Enter a positive rupee amount with at most two decimal places.');const [whole,decimal='']=v.split('.');const amount=Number(whole)*100+Number(decimal.padEnd(2,'0'));return positive(amount)}
function positive(n:number){if(!Number.isSafeInteger(n)||n<=0||n>99999999999)throw Error('Invalid amount in paise.');return n}
function text(v:string,max:number,label:string){const s=v.trim();if(!s||s.length>max)throw Error('Enter a valid '+label+'.');return s}
function checkAt(at:string){if(!Number.isFinite(Date.parse(at)))throw Error('Invalid event time.')}
function date(v:string){if(!v)return '';if(!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error('Invalid due date.');const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==v)throw Error('Invalid due date.');return v}
function nextId(prefix:string,ids:string[],width:number){let n=ids.length+1;while(ids.includes(prefix+String(n).padStart(width,'0')))n++;return prefix+String(n).padStart(width,'0')}
export function invoiceBalance(s:BillingState,i:Invoice){
 const entries=s.entries.filter(e=>e.invoiceId===i.id);
 const sum=(kind:Entry['kind'])=>entries.filter(e=>e.kind===kind).reduce((n,e)=>n+e.amount,0);
 const grossReceipts=sum('receipt'),reversals=sum('receipt_reversal'),refunds=sum('refund'),credits=sum('credit_adjustment');
 const received=grossReceipts-reversals-refunds,netInvoiced=i.amount-credits,due=netInvoiced-received;
 return {invoiced:i.amount,credits,netInvoiced,grossReceipts,reversals,refunds,received,due,status:due===0?'Settled':received>0?'Part paid':'Unpaid'};
}
export function billingTotals(s:BillingState){return s.invoices.reduce((t,i)=>{const b=invoiceBalance(s,i);return {invoiced:t.invoiced+b.invoiced,credits:t.credits+b.credits,received:t.received+b.received,due:t.due+b.due,refunds:t.refunds+b.refunds}}, {invoiced:0,credits:0,received:0,due:0,refunds:0})}
function getInvoice(s:BillingState,id:string){const i=s.invoices.find(i=>i.id===id);if(!i)throw Error('Invoice not found.');return i}
function append(s:BillingState,input:Omit<Entry,'id'>):BillingState{checkAt(input.at);positive(input.amount);return {...s,entries:[...s.entries,{...input,id:nextId('DEMO-TXN-',s.entries.map(e=>e.id),4)}]}}
export function issueDemoInvoice(s:BillingState,p:Project,input:{description:string;amount:number;dueDate:string},at:string){
 if(p.state!=='active'||p.publishedDemo)throw Error('Select an active demo project.');
 if(s.invoices.some(i=>i.projectId===p.id&&i.category==='publishing_services'))throw Error('This project already has a demo publishing-services invoice. Additional author-copy orders can have separate invoices.');
 checkAt(at);const id=nextId('DEMO-INV-',s.invoices.map(i=>i.id),3);
 const i:Invoice={category:'publishing_services',id,authorId:p.authorId,projectId:p.id,bookId:p.bookId,title:p.title,description:text(input.description,160,'description'),amount:positive(input.amount),issuedAt:at,dueDate:date(input.dueDate)};
 return append({...s,invoices:[...s.invoices,i]},{invoiceId:id,kind:'invoice_issued',amount:i.amount,at,reference:id,reason:'Demo issuance; not a tax invoice',sourceEntryId:null});
}
export function copyOrderTotal(quantity:number,unitPrice:number,shipping:number){
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100000)throw Error('Enter a whole copy quantity from 1 to 100000.');
 positive(unitPrice);if(!Number.isSafeInteger(shipping)||shipping<0)throw Error('Shipping must be zero or a positive amount.');
 return positive(quantity*unitPrice+shipping);
}
export function eligibleCopyProject(p:Project){return (p.state==='active'||p.publishedDemo)&&p.editions.some(e=>e.format==='paperback'||e.format==='hardcover')}
export function invoiceCategory(i:Pick<Invoice,'category'>){return i.category==='author_copies'?'Additional author copies':'Publishing services'}
export function issueCopyOrderInvoice(s:BillingState,p:Project,input:{editionId:string;reference:string;quantity:number;unitPrice:number;shipping:number;dueDate:string},at:string){
 if(!eligibleCopyProject(p))throw Error('Choose an active or published demo project with a print edition.');
 const edition=p.editions.find(e=>e.id===input.editionId);
 if(!edition||(edition.format!=='paperback'&&edition.format!=='hardcover'))throw Error('Select a print edition belonging to this project.');
 const reference=text(input.reference,100,'invented order reference');
 if(s.invoices.some(i=>i.copyOrder?.reference.toLowerCase()===reference.toLowerCase()))throw Error('This author-copy order reference already exists.');
 const amount=copyOrderTotal(input.quantity,input.unitPrice,input.shipping);checkAt(at);
 const order:CopyOrder={id:nextId('DEMO-CO-',s.invoices.flatMap(i=>i.copyOrder?[i.copyOrder.id]:[]),3),reference,editionId:edition.id,format:edition.format,language:edition.language,quantity:input.quantity,unitPrice:input.unitPrice,shipping:input.shipping};
 const id=nextId('DEMO-INV-',s.invoices.map(i=>i.id),3);
 const i:Invoice={category:'author_copies',copyOrder:order,id,authorId:p.authorId,projectId:p.id,bookId:p.bookId,title:p.title,description:'Additional author copies',amount,issuedAt:at,dueDate:date(input.dueDate)};
 return append({...s,invoices:[...s.invoices,i]},{invoiceId:id,kind:'invoice_issued',amount,at,reference:id,reason:'Demo copy order '+order.id+'; not a tax invoice',sourceEntryId:null});
}
function paymentRef(s:BillingState,reference:string){const r=text(reference,100,'invented payment reference');if(s.entries.some(e=>(e.kind==='receipt'||e.kind==='refund')&&e.reference.toLowerCase()===r.toLowerCase()))throw Error('This payment reference already exists.');return r}
export function recordReceipt(s:BillingState,id:string,input:{amount:number;reference:string;confirmed:boolean},at:string){
 const i=getInvoice(s,id);const amount=positive(input.amount);
 if(!input.confirmed)throw Error('Confirm the simulated receipt before recording it.');
 if(amount>invoiceBalance(s,i).due)throw Error('Receipt exceeds outstanding balance.');
 return append(s,{invoiceId:id,kind:'receipt',amount,reference:paymentRef(s,input.reference),reason:'Manually confirmed demo receipt',sourceEntryId:null,at});
}
export function remainingReceipt(s:BillingState,e:Entry){return e.kind==='receipt'?e.amount-s.entries.filter(x=>x.sourceEntryId===e.id&&(x.kind==='receipt_reversal'||x.kind==='refund')).reduce((n,x)=>n+x.amount,0):0}
export function reverseReceipt(s:BillingState,id:string,entryId:string,reason:string,at:string){
 getInvoice(s,id);const source=s.entries.find(e=>e.id===entryId&&e.invoiceId===id&&e.kind==='receipt');
 if(!source||remainingReceipt(s,source)!==source.amount)throw Error('Only an untouched receipt can be fully reversed. Refunds and earlier reversals remain in history.');
 return append(s,{invoiceId:id,kind:'receipt_reversal',amount:source.amount,reference:source.reference,reason:text(reason,250,'correction reason'),sourceEntryId:source.id,at});
}
export function recordCredit(s:BillingState,id:string,amount:number,reason:string,at:string){
 const i=getInvoice(s,id);positive(amount);if(amount>invoiceBalance(s,i).due)throw Error('Demo credit may only reduce outstanding balance.');
 return append(s,{invoiceId:id,kind:'credit_adjustment',amount,reference:'',reason:text(reason,250,'credit reason'),sourceEntryId:null,at});
}
export function recordRefund(s:BillingState,id:string,entryId:string,input:{amount:number;reference:string;reason:string;confirmed:boolean},at:string){
 getInvoice(s,id);const source=s.entries.find(e=>e.id===entryId&&e.invoiceId===id&&e.kind==='receipt');const amount=positive(input.amount);
 if(!input.confirmed||!source||amount>remainingReceipt(s,source))throw Error('Confirm the demo refund and select a receipt with sufficient remaining amount.');
 return append(s,{invoiceId:id,kind:'refund',amount,reference:paymentRef(s,input.reference),reason:text(input.reason,250,'refund reason'),sourceEntryId:entryId,at});
}
export function billingRows(s:BillingState,authors:AuthorRef[]):RecordRow[]{return s.invoices.map(i=>{const b=invoiceBalance(s,i);return {id:i.id,name:i.title+' · '+invoiceCategory(i),detail:authors.find(a=>a.id===i.authorId)?.name??i.authorId,status:b.status,amount:b.due,note:'Demo outstanding balance.'}})}
export function authorBillingView(s:BillingState,authorId:string,projectId:string){return s.invoices.filter(i=>i.authorId===authorId&&i.projectId===projectId).map(i=>({id:i.id,title:i.title,category:i.category,copyOrder:i.copyOrder?{id:i.copyOrder.id,quantity:i.copyOrder.quantity,format:i.copyOrder.format,language:i.copyOrder.language,unitPrice:i.copyOrder.unitPrice,shipping:i.copyOrder.shipping}:undefined,issuedAt:i.issuedAt,dueDate:i.dueDate,...invoiceBalance(s,i),payments:s.entries.filter(e=>e.invoiceId===i.id&&['receipt','receipt_reversal','refund'].includes(e.kind)).map(e=>({id:e.id,kind:e.kind,amount:e.amount,at:e.at}))}))}
export function ledgerCsv(s:BillingState){
 const safe=(v:string|number)=>{let x=String(v);if(/^[\s]*[=+\-@]|^[\t\r\n]/.test(x))x="'"+x;return '"'+x.replaceAll('"','""')+'"'};
 const header=['Demo transaction ID','Invoice ID','Author ID','Project ID','Invoice category','Copy order ID','Copy quantity','Type','Amount INR','Recorded at','Demo reference','Reason','Source entry'];
 return [header,...s.entries.map(e=>{const i=getInvoice(s,e.invoiceId);return [e.id,e.invoiceId,i.authorId,i.projectId,i.category,i.copyOrder?.id??'',i.copyOrder?.quantity??'',e.kind,(e.amount/100).toFixed(2),e.at,e.reference,e.reason,e.sourceEntryId??'']})].map(row=>row.map(safe).join(',')).join('\r\n');
}
