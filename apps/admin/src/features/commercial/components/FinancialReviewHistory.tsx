import {useState,useRef} from 'react';
import type {CommercialOperationsAdapter,SavedFinancialReview} from '../../../backend/commercialOperations';
import {Button} from '@/design-system';
const money=(p:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(p/100);
export default function FinancialReviewHistory({api,projectId,revision}:{api:CommercialOperationsAdapter;projectId:string;revision:number}){
 const [kind,setKind]=useState<'invoice'|'credit'>('invoice'),[items,setItems]=useState<SavedFinancialReview[]>([]),[cursor,setCursor]=useState<string|null>(null),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 async function load(nextKind=kind,more=false){
   if(lock.current)return;lock.current=true;setBusy(true);setError('');setKind(nextKind);
   if(!more){setItems([]);setLoaded(false);setCursor(null);}
   try{const result=await api.financialReviews(projectId,nextKind,more?cursor??undefined:undefined);
     setItems(old=>more?[...new Map([...old,...result.items].map(row=>[row.id,row])).values()]:result.items);
     setCursor(result.nextCursor);setLoaded(true);
   }catch(err){setError(err instanceof Error?err.message:'Saved reviews unavailable.');}
   finally{lock.current=false;setBusy(false);}
 }
 return <details className="space-y-3"><summary>Saved financial reviews</summary>
  <p className="text-sm">Internal review records only. No tax invoice or credit note is issued here.</p>
  <div className="flex flex-wrap gap-2"><Button variant="secondary" disabled={busy} onClick={()=>void load('invoice')}>Tax reviews</Button><Button variant="secondary" disabled={busy} onClick={()=>void load('credit')}>Credit note reviews</Button></div>
  {error&&<p role="alert">{error}</p>}{loaded&&!items.length&&!cursor&&<p>No saved reviews.</p>}
  {items.map(row=><div key={row.id} className="space-y-1 border-t border-[var(--ds-border)] pt-2 text-sm">
    <strong>{row.kind==='invoice'?'Tax review — not issued':'Credit note review — accountant decision required'}</strong>
    <p>{row.reviewedAt?.slice(0,10)} · {row.reviewReference}</p><p className="break-all">Review ID: {row.id}</p>
    {row.kind==='invoice'?<><p>Total: {money(row.totalPaise??0)} · HSN/SAC: {row.classification}</p><p>{row.planRevision===revision?'Current ledger revision':'Earlier ledger revision — refresh tax review before matching Books.'}</p>
      </>:<><p>Verified refund: {money(row.refundAmountPaise??0)} · {row.reason}</p><p className="break-all">Linked tax review: {row.invoiceReviewId}</p></>}
  </div>)}
  {cursor&&<Button variant="secondary" disabled={busy} onClick={()=>void load(kind,true)}>Load more</Button>}
 </details>;
}
