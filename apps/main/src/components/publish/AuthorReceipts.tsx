import React,{useEffect,useState} from 'react';
import type {User} from 'firebase/auth';
import {downloadPaymentAcknowledgmentPdf} from '../../lib/accountDocumentPdf';

type Slip={id:string;recordedAt:string;amountPaise:number;refundedPaise:number};
type Payments={test:true;reference:string;totalPaise:number;paidPaise:number;duePaise:number;url:string|null;transactions:Slip[]};
const money=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0});
export function AuthorReceipts({user,id}:{user:User;id:string}){
 const [data,setData]=useState<Payments|null>(null);
 const [state,setState]=useState<'loading'|'off'|'error'|'ready'>('loading');
 const [version,reload]=useState(0);
 const [paymentId,setPaymentId]=useState('');
 const [checking,setChecking]=useState(false);
 const endpoint='/api/v1/publishing-requests/'+encodeURIComponent(id)+'/receipts';
 useEffect(()=>{
   const abort=new AbortController();
   setState('loading');
   (async()=>{
     const token=await user.getIdToken();
     const response=await fetch(endpoint,{
       signal:abort.signal,headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error'});
     if(abort.signal.aborted)return;
     if(response.status===404){setState('off');return;}
     if(!response.ok)throw Error();
     const next:Payments=await response.json();
     if(abort.signal.aborted)return;
     if(next.test!==true)throw Error();setData(next);setState('ready');
   })().catch(()=>{if(!abort.signal.aborted)setState('error');});
   return ()=>abort.abort();
 },[user,endpoint,version]);
 const [notice,message]=useState('');
 useEffect(()=>{
   const refresh=()=>reload(n=>n+1);
   window.addEventListener('focus',refresh);
   return ()=>window.removeEventListener('focus',refresh);
 },[]);
 if(state==='off')return null;
 const refresh=<button type="button" className="min-h-11 underline underline-offset-4" onClick={()=>reload(n=>n+1)}>Refresh payments</button>;
 if(state==='loading')return <p role="status">Checking payments…</p>;
 if(state==='error'||!data)return <p role="status" className="text-sm">Could not verify payments. {refresh}</p>;
 async function verify(event:React.FormEvent){
   event.preventDefault();
   if(checking)return;
   const value=paymentId.trim();
   if(!/^pay_[A-Za-z0-9]{1,64}$/.test(value)){
     message('Enter the Razorpay payment ID starting with pay_.');
     return;
   }
   setChecking(true);message('');
   try{
     const token=await user.getIdToken();
     const response=await fetch(endpoint+'/verify',{method:'POST',cache:'no-store',redirect:'error',
       headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({paymentId:value})});
     if(!response.ok || (await response.json()).verified!==true)throw Error();
     setPaymentId('');message('Payment record verified.');reload(n=>n+1);
   }catch{
     message('Payment not confirmed. Check the ID and refresh in a few minutes before paying again.');
   }finally{setChecking(false);}
 }
 async function download(slip:Slip){
   message('');
   try{
     await downloadPaymentAcknowledgmentPdf({...slip,kind:'payment_acknowledgment',agreementId:id,isTaxDocument:false,
       method:'Razorpay TEST',status:'SIMULATED - no real money received'},id,slip.id);
   }catch{message('Could not download the slip. Try again.');}
 }
 return <section className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-[#0A2A66] break-words" aria-label="Test payments">
   <strong>Razorpay test · Simulated payments only</strong>
   <p className="my-2">Total {money.format(data.totalPaise/100)} · Paid {money.format(data.paidPaise/100)} · Due {money.format(data.duePaise/100)}</p>
   {data.transactions.map(slip=><div key={slip.id} className="flex flex-wrap items-center justify-between border-t py-2">
     <span>{slip.id} · {money.format(slip.amountPaise/100)}</span>
     {slip.refundedPaise>0?<span>Refunded {money.format(slip.refundedPaise/100)}</span>:
      <button type="button" className="min-h-11 underline" onClick={()=>void download(slip)}>Download test slip</button>}
   </div>)}
   {data.url&&<>
     <p>Use your account email and this agreement reference on the test page.</p>
     <code className="select-all break-all">{data.reference}</code><br/>
     <a href={data.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center mr-5 font-semibold underline">Open test payment page</a>
   </>}
   {refresh}
   {data.duePaise>0&&data.url&&<details className="border-t pt-2">
     <summary className="cursor-pointer py-2 font-medium">Already paid?</summary>
     <form onSubmit={verify} className="flex flex-wrap items-end gap-2">
       <label className="min-w-0 flex-1">Razorpay payment ID
         <input className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3" value={paymentId}
           onChange={e=>{setPaymentId(e.target.value);message('');}} autoComplete="off" autoCapitalize="none"
           spellCheck={false} placeholder="pay_…" maxLength={68} required disabled={checking}/>
       </label>
       <button className="min-h-11 rounded-lg bg-[#0A2A66] px-4 font-semibold text-white" disabled={checking} type="submit">
         {checking?'Checking…':'Verify payment'}
       </button>
     </form>
   </details>}
   {data.transactions.some(t=>t.refundedPaise>0)&&<p>Refund recorded. Contact Astralink before making another payment.</p>}
   {notice&&<p className="mt-2" role="status">{notice}</p>}
 </section>;
}
