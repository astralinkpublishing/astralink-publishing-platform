import {invoiceBalance} from './ledgerModel.ts';
import type {BillingState,Invoice} from './ledgerModel';
import type {CommercialSnapshot} from './commercialInvoice';
import type {sampleInvoice} from './invoiceSample';
export type PdfRow={label:string;value:string;kind?:'item'};
export type PdfItem={description:string;code:string;quantity:string;unit:string;discount:string;tax:string;total:string};
export type PdfDocument={title:string;id:string;author:string;book:string;date:string;rows:PdfRow[];items?:PdfItem[];total:PdfRow;notes:string[];compact?:boolean};
export const inr=(paise:number)=>'INR '+(paise/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
export function invoiceDocumentPdf(s:BillingState,i:Invoice,author:string):PdfDocument{
 const b=invoiceBalance(s,i);
 const rows:PdfRow[]=[{label:'Service / item',value:i.description},...(i.commercial?commercialRows(i.commercial):[])];
 if(i.copyOrder){const o=i.copyOrder;rows.push({label:'Order / edition',value:o.id+' / '+o.editionId},{label:'Copies',value:o.quantity+' x '+inr(o.unitPrice)},{label:'Shipping',value:inr(o.shipping)},{label:'Order reference',value:o.reference})}
 rows.push({label:'Original invoice amount',value:inr(b.invoiced)},{label:'Credits',value:inr(b.credits)},{label:'Net billed',value:inr(b.netInvoiced)},{label:'Net receipts',value:inr(b.received)},{label:'Status / due date',value:b.status+' / '+(i.dueDate||'Not scheduled')});
 return {title:'Invoice preview',id:i.id,author,book:i.title,date:i.issuedAt.slice(0,10),rows,items:i.commercial?commercialItems(i.commercial):undefined,total:{label:'Outstanding balance',value:inr(b.due)},notes:['Demo record; not a GST tax invoice. Tax fields, if present, are unverified demo estimates.','Amounts reflect current simulated ledger, not a certified issued snapshot.']};
}
type DocumentRecord={commercial?:CommercialSnapshot;id:string;label:string;bookTitle:string;createdAt:string;description:string;detail:string;amount:number;ref:string;remaining?:number;kind?:string;reference?:string;adjustments?:{id:string;kind:string;amount:number}[]};
export function recordDocumentPdf(d:DocumentRecord,author:string):PdfDocument{
 const rows:PdfRow[]=[{label:'Description',value:d.description},{label:'Reference',value:d.ref},{label:'Status',value:d.detail},...(d.commercial?commercialRows(d.commercial):[])];
 if(d.reference)rows.push({label:'Demo payment reference',value:d.reference});
 if(d.kind==='receipt'&&d.remaining!==undefined){rows.push({label:'Remaining after refunds / corrections',value:inr(d.remaining)});for(const e of d.adjustments??[])rows.push({label:(e.kind==='refund'?'Refund ':'Correction ')+e.id,value:inr(e.amount)})}
 return {title:d.label,id:d.id,author,book:d.bookTitle,date:d.createdAt.slice(0,10),rows,items:d.commercial?commercialItems(d.commercial):undefined,total:{label:d.kind==='receipt'?'Original receipt amount':'Document amount',value:inr(d.amount)},notes:['Demo only. No official issuance or payment requested.',d.kind==='credit_adjustment'?'Not a statutory GST credit note.':'Quotation / proforma are non-posting; receipt reflects an existing simulated event.']};
}
export function sampleDocumentPdf(s:ReturnType<typeof sampleInvoice>,mode:string,supply:string,rate:string,layout:string):PdfDocument{
 return {title:'GST tax invoice sample',id:'DEMO-SAMPLE',author:'Sample author',book:'Illustrative book project',date:'Sample only',rows:[{label:'Item',value:s.line.description},{label:'Quantity / unit price',value:s.line.quantity+' x '+inr(s.line.unitPaise)},{label:'Example rate / mode',value:rate+'% / '+mode},{label:'Taxable value',value:inr(s.taxable)},...(supply==='intra'?[{label:'CGST',value:inr(s.cgst)},{label:'SGST',value:inr(s.sgst)}]:[{label:'IGST',value:inr(s.igst)}])],total:{label:'Illustrative total',value:inr(s.total)},notes:['Example tax calculation only. Not an issued tax invoice or tax advice.'],compact:layout==='compact'};
}

export function commercialRows(s:CommercialSnapshot):PdfRow[]{return [...(s.publisher?[{label:'Publisher profile revision',value:String(s.publisher.revision)},{label:'Publisher',value:s.publisher.name},{label:'Publisher state (example)',value:s.publisher.state},{label:'Publisher address (example)',value:s.publisher.address},...(s.publisher.displayBank?[{label:'Bank details',value:'DEMO BANK - ACCOUNT NOT PROVIDED - DO NOT PAY'}]:[]),...(s.publisher.displaySignature?[{label:'Authorization',value:'UNSIGNED SAMPLE - no authorized signature'}]:[]),{label:'Payment QR',value:'Disabled - no payment requested'}]:[]),{label:'Project plan / supply',value:s.plan+' / '+s.supply},...(s.customer?[{label:'Sample billing address',value:s.customer.address||'Not entered'},{label:'Example GSTIN',value:s.customer.gstin||'Not entered'},{label:'Example place of supply',value:s.customer.placeOfSupply},{label:'Due date',value:s.customer.dueDate||'Not scheduled'}]:[]),{label:'Price mode',value:s.mode},...s.lines.map(l=>({kind:'item' as const,label:l.code+' / '+l.classification,value:l.description+' · '+l.quantity+' x '+inr(l.unitPaise)+' · Discount '+inr(l.discountPaise)+' · Example GST '+l.rateBps/100+'% · Total '+inr(l.total)})),{label:'Gross input price',value:inr(s.gross)},{label:'Discount',value:inr(s.discount)},{label:'Taxable value (estimate)',value:inr(s.taxable)},{label:'CGST (estimate)',value:inr(s.cgst)},{label:'SGST (estimate)',value:inr(s.sgst)},{label:'IGST (estimate)',value:inr(s.igst)},{label:'Document total',value:inr(s.total)}]}

export function commercialItems(s:CommercialSnapshot):PdfItem[]{return s.lines.map(l=>({description:l.description,code:l.code+' / '+l.classification,quantity:String(l.quantity),unit:inr(l.unitPaise),discount:inr(l.discountPaise),tax:String(l.rateBps/100)+'%',total:inr(l.total)}))}
