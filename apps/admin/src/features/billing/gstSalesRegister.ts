import type {BillingState} from './ledgerModel';
import {invoiceBalance} from './ledgerModel.ts';
import {calculateCommercial} from './commercialInvoice.ts';
import {indiaMonth,validMonth} from './financeReportsModel.ts';
type Totals={taxable:number;cgst:number;sgst:number;igst:number;total:number};
const zero=():Totals=>({taxable:0,cgst:0,sgst:0,igst:0,total:0});
function add(a:Totals,b:Totals){for(const k of ['taxable','cgst','sgst','igst','total'] as const)a[k]+=b[k]}
export function gstSalesRegister(b:BillingState,month:string){
 if(!validMonth(month))throw Error('Select a valid month.');
 const selected=b.invoices.filter(i=>indiaMonth(i.issuedAt)===month),totals=zero(),groups=new Map<string,Totals&{classification:string;rateBps:number;lineCount:number}>(),rows:({id:string;authorId:string;title:string;date:string;amount:number;received:number;due:number;credit:number;place:string;tax:Totals|null;status:string})[]=[];
 for(const i of selected){
  const balance=invoiceBalance(b,i),s=i.commercial;let tax:Totals|null=null,status='Missing tax snapshot';
  if(s){try{const checked=calculateCommercial(s.lines,s.plan,s.mode,s.supply);if(checked.total!==i.amount||(['gross','discount','taxable','cgst','sgst','igst','total'] as const).some(k=>checked[k]!==s[k])||checked.lines.some((l,n)=>(['taxable','cgst','sgst','igst','total'] as const).some(k=>l[k]!==s.lines[n][k])))throw Error('Mismatch');tax={taxable:checked.taxable,cgst:checked.cgst,sgst:checked.sgst,igst:checked.igst,total:checked.total};status='Unverified demo estimate';add(totals,tax);for(const l of checked.lines){const key=l.classification+'|'+l.rateBps;const g=groups.get(key)??{classification:l.classification,rateBps:l.rateBps,lineCount:0,...zero()};add(g,l);g.lineCount++;groups.set(key,g)}}catch{tax=null;status='Tax snapshot mismatch'}}
  rows.push({id:i.id,authorId:i.authorId,title:i.title,date:i.issuedAt.slice(0,10),amount:i.amount,received:balance.received,due:balance.due,credit:balance.credits,place:s?.customer?.placeOfSupply??'',tax,status});
 }
 const credits=b.entries.filter(e=>e.kind==='credit_adjustment'&&indiaMonth(e.at)===month).reduce((n,e)=>n+e.amount,0);
 return {rows,groups:[...groups.values()],totals,missing:rows.filter(r=>!r.tax).length,estimated:rows.filter(r=>r.tax).length,recordedGross:rows.reduce((n,r)=>n+r.amount,0),periodCredits:credits,filingReady:false as const};
}
export function gstRegisterCsv(r:ReturnType<typeof gstSalesRegister>){
 const cell=(v:string|number)=>{let s=String(v);if(/^[\s]*[=+\-@]|^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
 const rupees=(n:number|undefined)=>n===undefined?'':(n/100).toFixed(2);
 return [['DEMO - NOT FOR GST FILING','Invoice ID','Date (UTC record date)','Author ID','Book','Place of supply (example)','Recorded gross INR','Estimated taxable INR','Estimated CGST INR','Estimated SGST INR','Estimated IGST INR','Tax snapshot status','Current credits INR','Current net receipts INR','Current due INR'],...r.rows.map(x=>['DEMO',x.id,x.date,x.authorId,x.title,x.place,rupees(x.amount),rupees(x.tax?.taxable),rupees(x.tax?.cgst),rupees(x.tax?.sgst),rupees(x.tax?.igst),x.status,rupees(x.credit),rupees(x.received),rupees(x.due)])].map(row=>row.map(cell).join(',')).join('\r\n');
}
