import type {PublisherSnapshot} from './publisherProfile';
import {estimateGst,gstinChecksumOk} from './gstPreview.ts';
import {issueDemoInvoice,recordReceipt} from './ledgerModel.ts';
import type {BillingState} from './ledgerModel';
import {createQuote,createDirectProforma} from './documentModel.ts';
import type {DocumentState} from './documentModel';
import type {Project} from '../projects/projectModel';
export type CommercialLine={code:string;description:string;classification:string;quantity:number;unitPaise:number;discountPaise:number;rateBps:number};
export type CustomerDetails={address:string;gstin:string;placeOfSupply:string;dueDate:string};
export type InitialReceipt={amount:number;reference:string;confirmed:boolean};
export type CommercialSnapshot={publisher?:PublisherSnapshot;customer?:CustomerDetails;plan:string;mode:'inclusive'|'exclusive';supply:'intra'|'inter';lines:(CommercialLine&ReturnType<typeof estimateGst>)[];gross:number;discount:number;taxable:number;cgst:number;sgst:number;igst:number;total:number};
export function calculateCommercial(lines:CommercialLine[],plan:string,mode:CommercialSnapshot['mode'],supply:CommercialSnapshot['supply']):CommercialSnapshot{
 if(!lines.length||lines.length>30)throw Error('Enter 1 to 30 items.');
 const totals={gross:0,discount:0,taxable:0,cgst:0,sgst:0,igst:0,total:0};
 const calculated=lines.map(l=>{
  if(!l.description.trim()||l.description.length>160||!l.code.trim()||l.code.length>40||!/^\d{4,8}$/.test(l.classification)||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>100000||!Number.isSafeInteger(l.unitPaise)||l.unitPaise<1||!Number.isSafeInteger(l.discountPaise)||l.discountPaise<0)throw Error('Check item description, code, HSN/SAC, quantity, price and discount.');
  const gross=l.quantity*l.unitPaise;if(!Number.isSafeInteger(gross)||gross>99999999999||l.discountPaise>=gross)throw Error('Discount must be below line amount, within demo limits.');
  const g=estimateGst(gross-l.discountPaise,l.rateBps,mode,supply);totals.gross+=gross;totals.discount+=l.discountPaise;for(const k of ['taxable','cgst','sgst','igst','total'] as const)totals[k]+=g[k];
  return {...l,...g};
 });
 if(totals.total>99999999999||totals.gross>99999999999)throw Error('Document exceeds demo amount limit.');
 return {plan,mode,supply,lines:calculated,...totals};
}
export function saveCommercialDocument(b:BillingState,d:DocumentState,p:Project,type:'invoice'|'quotation'|'proforma',lines:CommercialLine[],mode:CommercialSnapshot['mode'],supply:CommercialSnapshot['supply'],confirmed:boolean,at:string,customer?:CustomerDetails,receipt?:InitialReceipt,publisher?:PublisherSnapshot){
 if(!confirmed)throw Error('Confirm the example prices and tax inputs.');
 const snapshot=calculateCommercial(lines,p.plan.name,mode,supply);
 if(customer)snapshot.customer=validateCustomer(customer,supply);
 if(publisher)snapshot.publisher={...publisher};
 if(receipt&&type!=='invoice')throw Error('Advance receipts must be linked to an operational invoice.');
 const description='Multi-item publishing document ('+snapshot.lines.length+' items)';
 if(type==='invoice'){
  // The separate copy-order workflow retains edition, quantity, shipping and fulfillment identity.
  if(lines.some(l=>l.code.trim().toUpperCase()==='AL-COPIES'))throw Error('Use the separate author-copy order invoice workflow for paid copies.');
  let next=issueDemoInvoice(b,p,{description,amount:snapshot.total,dueDate:snapshot.customer?.dueDate??''},at);
  const i=next.invoices.at(-1)!;
  next={...next,invoices:next.invoices.map(x=>x.id===i.id?{...x,commercial:snapshot}:x)};
  if(receipt)next=recordReceipt(next,i.id,receipt,at);
  return {billing:next,documents:d,id:i.id};
 }
 if(type==='quotation'){const next=createQuote(d,p,description,snapshot.total,at);const q=next.quotes.at(-1)!;return {billing:b,documents:{...next,quotes:next.quotes.map(x=>x.id===q.id?{...x,commercial:snapshot}:x)},id:q.id}}
 const next=createDirectProforma(d,p,description,snapshot.total,at);const pf=next.proformas.at(-1)!;return {billing:b,documents:{...next,proformas:next.proformas.map(x=>x.id===pf.id?{...x,commercial:snapshot}:x)},id:pf.id};
}

// Sample domestic state codes only. UT, special cases and export not supported here.
export const supplyStates=[['08','Rajasthan'],['07','Delhi (illustrative inter-state only)'],['09','Uttar Pradesh'],['27','Maharashtra'],['23','Madhya Pradesh'],['24','Gujarat'],['06','Haryana'],['03','Punjab'],['10','Bihar'],['19','West Bengal'],['29','Karnataka'],['33','Tamil Nadu'],['36','Telangana'],['37','Andhra Pradesh'],['32','Kerala'],['05','Uttarakhand'],['02','Himachal Pradesh'],['20','Jharkhand'],['22','Chhattisgarh'],['21','Odisha'],['18','Assam'],['30','Goa'],['12','Arunachal Pradesh'],['13','Nagaland'],['14','Manipur'],['15','Mizoram'],['16','Tripura'],['17','Meghalaya'],['11','Sikkim']] as const;
export function validateCustomer(c:CustomerDetails,supply:CommercialSnapshot['supply']):CustomerDetails{
 const address=c.address.trim(),gstin=c.gstin.trim().toUpperCase(),placeOfSupply=c.placeOfSupply.trim(),dueDate=c.dueDate;
 if(address.length>240)throw Error('Billing address exceeds 240 characters.');
 if(!supplyStates.some(x=>x[0]===placeOfSupply)||(placeOfSupply==='08'?'intra':'inter')!==supply)throw Error('Review example place of supply and tax split.');
 if(gstin&&(!gstinChecksumOk(gstin)||gstin.slice(0,2)!==placeOfSupply))throw Error('Example GSTIN checksum or state does not match. Other supply situations require review.');
 if(dueDate){if(!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)||!Number.isFinite(Date.parse(dueDate))||new Date(dueDate).toISOString().slice(0,10)!==dueDate)throw Error('Invalid due date.')}
 return {address,gstin,placeOfSupply,dueDate};
}
export function convertCommercialQuote(b:BillingState,d:DocumentState,p:Project,quoteId:string,at:string){
 const q=d.quotes.find(x=>x.id===quoteId);
 if(!q||q.status!=='accepted'||!q.commercial||q.projectId!==p.id||q.authorId!==p.authorId)throw Error('An accepted multi-item quotation for this project is required.');
 if(b.invoices.some(i=>i.sourceQuoteId===quoteId))throw Error('Quotation already converted.');
 const s=q.commercial;
 // Recheck stored monetary snapshot; do not reapply catalogue prices.
 const recalculated=calculateCommercial(s.lines,s.plan,s.mode,s.supply);
 if(recalculated.total!==q.amount||recalculated.total!==s.total||recalculated.lines.some((l,i)=>l.total!==s.lines[i].total||l.tax!==s.lines[i].tax))throw Error('Quotation amount needs reconciliation.');
 if(s.customer)validateCustomer(s.customer,s.supply);
 if(s.lines.some(l=>l.code.trim().toUpperCase()==='AL-COPIES'))throw Error('Use the separate author-copy order workflow.');
 const next=issueDemoInvoice(b,p,{description:q.description,amount:q.amount,dueDate:s.customer?.dueDate??''},at);
 const invoice=next.invoices.at(-1)!;
 return {...next,invoices:next.invoices.map(i=>i.id===invoice.id?{...i,commercial:s,sourceQuoteId:quoteId}:i)};
}
