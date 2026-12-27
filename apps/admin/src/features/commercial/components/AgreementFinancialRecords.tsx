import {isPaymentAcknowledgment} from '../../../../../main/src/features/account/accountDocumentsClient';
import {useState,useRef} from 'react';
import {downloadPaymentAcknowledgmentPdf} from '../../../../../main/src/lib/accountDocumentPdf';
import type {PaymentAcknowledgment,PublishingOperationsAdapter} from '../../../backend/publishingOperations';
const money=(value:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(value/100);
export default function AgreementFinancialRecords({api,agreementId,projectId}:{api:PublishingOperationsAdapter;agreementId:string;projectId?:string}){
 const [items,setItems]=useState<PaymentAcknowledgment[]>([]),[cursor,setCursor]=useState<string|null>(null),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const matches=(row:PaymentAcknowledgment,id?:string)=>isPaymentAcknowledgment(row,agreementId,id) && (!projectId || row.projectId===projectId);
 const lock=useRef(false);
 async function load(more=false){
   if(lock.current)return;lock.current=true;setBusy(true);setError('');
   try{const result=await api.financialRecords(agreementId,more?cursor??undefined:undefined);
     if(!result.items.every(row=>matches(row)))throw Error('Unexpected payment record');
     setItems(old=>more?[...new Map([...old,...result.items].map(item=>[item.id,item])).values()]:result.items);setCursor(result.nextCursor);setLoaded(true);}
   catch{setError('Payment records unavailable. Refresh or contact Astralink.');}
   finally{lock.current=false;setBusy(false);}
 }
 async function download(id:string){
   if(lock.current)return;lock.current=true;setBusy(true);setError('');
   try{
     const record=await api.financialRecord(agreementId,id);
     if(!matches(record,id))throw Error('Unexpected record');
     await downloadPaymentAcknowledgmentPdf(record,agreementId,id);
     setItems(old=>old.map(item=>item.id===id?record:item));
   }catch{setError('Unable to download the current payment record.');}
   finally{lock.current=false;setBusy(false);}
 }
 return <details className="space-y-2"><summary className="flex min-h-11 cursor-pointer items-center font-semibold text-[var(--ds-navy)]">Payment history</summary><p className="text-sm">Download a payment acknowledgment here. For issued invoices, open Documents.</p>
 <button type="button" className="secondary-button" disabled={busy} onClick={()=>void load()}>{loaded?'Refresh records':'Load payment records'}</button>
 {error&&<p role="alert">{error}</p>}{loaded&&!items.length&&!cursor&&<p className="text-sm text-[var(--ds-text-muted)]">No payments yet.</p>}
 {items.map(item=><div key={item.id} className="border-t border-[var(--ds-border)] py-2 text-sm"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">{item.recordedAt.slice(0,10)}</p><p className="text-xs text-[var(--ds-text-muted)]">{item.method.replaceAll('_',' ')} · {item.status}{item.correction && ' on '+item.correction.recordedAt.slice(0,10)}</p></div><strong className="tabular-nums text-[var(--ds-navy)]">{money(item.amountPaise)}</strong></div><button type="button" className="secondary-button mt-2" disabled={busy} onClick={()=>void download(item.id)}>Download acknowledgment</button></div>)}
 {cursor&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void load(true)}>Load more</button>}</details>;
}
