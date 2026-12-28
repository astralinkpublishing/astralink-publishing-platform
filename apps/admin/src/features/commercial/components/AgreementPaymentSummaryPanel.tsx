import {authorCheckoutHref} from '../authorCheckout';
import ProjectInvoices from './ProjectInvoices';
import {Button,Input} from '@/design-system';
import AuthorPaymentBalance from './AuthorPaymentBalance';
import {AstralinkLoader} from '../../../../../main/src/components/common/AstralinkLoader';
import {useEffect,useRef,useState} from 'react';
import type {AgreementPaymentSummary} from '../../../backend/publishingOperations';
import type {PublishingOperationsAdapter} from '../../../backend/publishingOperations';
import SandboxAgreementCheckout from './SandboxAgreementCheckout';
import AgreementFinancialRecords from './AgreementFinancialRecords';
const money=(p:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(p/100);
const messages:Record<AgreementPaymentSummary['status'],string>={awaiting_project:'The publishing team is linking your book project.',awaiting_schedule:'The payment schedule is being prepared.',reconciliation_required:'Payment records are under review. Contact Astralink before paying.',settled:'Payment schedule settled.',outstanding:'Payment outstanding.'};
export default function AgreementPaymentSummaryPanel({load,prepare,verifyCapture,sandboxApi,compact=false,renderProgress}:{renderProgress?:(summary:AgreementPaymentSummary)=>import('react').ReactNode;load:()=>Promise<AgreementPaymentSummary>;verifyCapture?:(revision:string,paymentId:string,key:string)=>Promise<AgreementPaymentSummary>;prepare?:(revision:string,key:string)=>Promise<AgreementPaymentSummary>;sandboxApi?:PublishingOperationsAdapter;compact?:boolean}){
 const [data,setData]=useState<AgreementPaymentSummary|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
 const key=useRef<string|null>(null),inFlight=useRef(false),loadRef=useRef(load);
 loadRef.current=load;
 useEffect(()=>{let mounted=true;setBusy(true);setError('');void Promise.resolve().then(()=>loadRef.current()).then(value=>{if(mounted)setData(value);},()=>{if(mounted){setData(null);setError('Payment details are unavailable. Refresh or contact Astralink.');}}).finally(()=>{if(mounted)setBusy(false);});return()=>{mounted=false;};},[refresh]);
 // Keep author and staff payment projections fresh without starting any payment or ledger mutation.
 useEffect(()=>{
  let active=true,running=false;
  const update=async()=>{
   if(!active||running||inFlight.current||document.visibilityState!=='visible')return;
   running=true;
   try{
    const value=await loadRef.current();
    if(active&&!inFlight.current){setData(value);setError('');}
   }catch{
    if(active&&!inFlight.current)setError('Payment details could not be refreshed. Last retrieved balance may be outdated.');
   }finally{running=false;}
  };
  const timer=window.setInterval(()=>void update(),60000);
  const focus=()=>void update();
  window.addEventListener('focus',focus);
  return()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',focus);};
 },[refresh]);
 async function create(){
  if(!data?.canPrepare||!prepare||inFlight.current)return;
  inFlight.current=true;setBusy(true);setError('');key.current??=crypto.randomUUID();
  try{setData(await prepare(data.agreementRevision,key.current));key.current=null;}
  catch(e){setError(e instanceof Error?e.message:'Unable to prepare the schedule. Refresh before trying again.');}
  finally{inFlight.current=false;setBusy(false);}
 }
 const [paymentId,setPaymentId]=useState('');
 async function confirmCapture(){
   if(!data?.razorpayLink?.reference||!verifyCapture||inFlight.current)return;
   inFlight.current=true;setBusy(true);setError('');
   try{
     setData(await verifyCapture(data.agreementRevision,paymentId.trim(),crypto.randomUUID()));
     setPaymentId('');
   }catch{setError('Capture not confirmed. Refresh the balance and check the payment ID before retrying.');}
   finally{inFlight.current=false;setBusy(false);}
 }
 async function settleZeroDue(){
  if(!data?.canSettleZeroDueTest||!sandboxApi||inFlight.current)return;
  inFlight.current=true;setBusy(true);setError('');
  try{
   await sandboxApi.settleZeroDueTest(data.agreementId);
   setRefresh(v=>v+1);
  }catch(e){
   setError(e instanceof Error?e.message:'Unable to complete zero-due test settlement. Refresh before trying again.');
  }finally{inFlight.current=false;setBusy(false);}
 }
 const checkoutHref=data&&!prepare&&!busy&&!error ? authorCheckoutHref(data) : null;
 return <section className={compact ? "min-w-0 space-y-4" : "space-y-4 rounded-xl border border-[var(--ds-border)] p-4 sm:p-5 min-w-0"} aria-label="Agreement payments">
  {(!compact || error) && <div className="flex flex-wrap items-center justify-between gap-2">{!compact && <h4 className="text-lg font-semibold text-[var(--ds-navy)]">Payment</h4>}<button type="button" className="secondary-button" disabled={busy} onClick={()=>setRefresh(v=>v+1)}>Refresh payments</button></div>}
  {busy&&!data&&<AstralinkLoader label="Loading payment details" />}{error&&<p className="text-sm" role="alert">{error}</p>}
  {data && !error && !busy && renderProgress?.(data)}
  {data?.razorpayTestBalance&&<aside aria-label="Razorpay test invoice" className="rounded-lg border border-[var(--ds-border)] p-3 text-sm">
    <strong>Razorpay test invoice · {data.razorpayTestBalance.status==='paid'?'Paid':data.razorpayTestBalance.status==='partially_paid'?'Partially paid':'Issued'}</strong>
    <p>Simulated payment {money(data.razorpayTestBalance.paidPaise)} · Test balance {money(data.razorpayTestBalance.outstandingPaise)}</p>
    <p>These test amounts do not change your agreement balance.</p>
    {!busy&&!error&&data.razorpayTestBalance.outstandingPaise>0&&data.razorpayTestBalance.checkoutUrl&&
      /^https:\/\/rzp\.io\/(?:rzp|i)\/[A-Za-z0-9_-]{1,128}$/.test(data.razorpayTestBalance.checkoutUrl)&&
      <a className="secondary-button" href={data.razorpayTestBalance.checkoutUrl} target="_blank" rel="noopener noreferrer">Open test checkout</a>}
  </aside>}
  {data&&<><p className="text-sm">{data.paymentMode==='zero_due_test'?(data.status==='settled'?'Test complete (₹0). No payment collected or GST invoice issued.':'Internal Test Plan (₹0) executed and ready for zero-due test settlement.'):data.paymentMode==='sandbox'?(data.status==='settled'?'Test payment schedule settled — no real payment received.':data.status==='outstanding'?'Sandbox test balance outstanding.':messages[data.status]):messages[data.status]}</p>{prepare?<dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm"><div><dt>Agreed total</dt><dd className="font-semibold">{money(data.agreedTotalPaise)}</dd></div><div><dt>{data.paymentMode==='sandbox'||data.paymentMode==='zero_due_test'?'Test paid':'Paid'}</dt><dd className="font-semibold">{data.paidPaise===null?'Not available':money(data.paidPaise)}</dd></div><div><dt>{data.paymentMode==='sandbox'||data.paymentMode==='zero_due_test'?'Test balance':'Outstanding'}</dt><dd className="font-semibold">{data.outstandingPaise===null?'Not available':money(data.outstandingPaise)}</dd></div></dl>:<AuthorPaymentBalance installments={data.status==='outstanding'?data.installments:undefined} agreed={data.agreedTotalPaise} received={data.paidPaise} outstanding={data.outstandingPaise} test={data.paymentMode==='sandbox'||data.paymentMode==='zero_due_test'}/>}
  {!prepare && (data.razorpayLink?.awaitingConfirmation
    ? <p role="status" className="rounded-xl border border-[var(--ds-border)] p-3 text-sm font-medium">Payment awaiting confirmation. Please do not pay again.</p>
    : checkoutHref && <div className="space-y-2 text-sm">
        <a className="primary-button min-h-12 w-full sm:w-auto" href={checkoutHref} target="_blank" rel="noopener noreferrer">Pay with Razorpay</a>
        <p className="text-[var(--ds-slate)]">Already paid? Wait for the publishing team to confirm your payment before paying again.</p>
      </div>)}
  <details className="rounded-xl border border-[var(--ds-border)] p-3"><summary className="min-h-11 cursor-pointer font-semibold text-sm">Installments &amp; due dates</summary><p className="text-sm break-words text-[var(--ds-slate)]">{data.signedSchedule.summary}</p>
  {data.installments.map(row=><div key={row.id} className="border-t border-[var(--ds-border)] pt-2 text-sm"><strong>{row.label}</strong><p>{row.dueDate} · {money(row.amountPaise)} · {data.paymentMode==='sandbox'?'Test paid':'Paid'} {money(row.paidPaise)} · {row.status}</p></div>)}
  </details>
  {data.invoiceReferences.length>0&&<p className="text-sm break-words">Invoice references: {data.invoiceReferences.join(', ')}</p>}
  {sandboxApi&&data.projectId&&data.agreedTotalPaise>0&&data.outstandingPaise!==null&&
    !data.isInternalTestRecord&&!data.razorpayTestBalance&&data.paymentMode!=='sandbox'&&data.paymentMode!=='zero_due_test'&&
    <ProjectInvoices key={data.projectId+':'+data.agreementId} api={sandboxApi} projectId={data.projectId} author/>}
  {sandboxApi&&data.projectId&&data.paymentMode!=='sandbox'&&data.paymentMode!=='zero_due_test'&&<AgreementFinancialRecords key={data.agreementId} api={sandboxApi} agreementId={data.agreementId} projectId={data.projectId}/>}
  {data.canSettleZeroDueTest&&sandboxApi&&<button type="button" className="primary-button" disabled={busy} onClick={()=>void settleZeroDue()}>Complete ₹0 test settlement &amp; activate</button>}
  {data.canPrepare&&prepare&&<button type="button" className="primary-button" disabled={busy} onClick={()=>void create()}>Prepare payment schedule</button>}
  {data.razorpayLink ? prepare && <div className="space-y-2 text-sm">
    {data.razorpayLink.reference&&<>
      <strong>Razorpay payment link</strong>
      <p>Create one INR link for {money(data.agreedTotalPaise)} in Razorpay. Use this reference ID and enable partial payments for instalments.</p>
      <code className="block select-all break-all">{data.razorpayLink.reference}</code>
      <p>Verify receipts in Razorpay before recording payments. Cancel the old link before changing terms or accepting offline payment.</p>
      {verifyCapture&&<>
        <Input label="Razorpay payment ID" placeholder="pay_…" value={paymentId} disabled={busy} onChange={event=>setPaymentId(event.target.value)}/>
        <Button type="button" disabled={busy||!/^pay_[a-zA-Z0-9]{1,64}$/.test(paymentId.trim())} onClick={()=>void confirmCapture()}>Verify and record payment</Button>
      </>}
    </>}
    {data.razorpayLink.awaitingConfirmation&&<p role="status">Payment awaiting confirmation. Please do not pay again.</p>}
  </div> : data.paymentMode==='zero_due_test'
   ? <p className="text-xs text-[var(--ds-text-muted)]">Test only (₹0). Excluded from payments, GST invoices and revenue.</p>
   : data.paymentMode==='sandbox'
   ? <><p className="text-sm">Sandbox payment details. Use test data only.</p>{sandboxApi&&data.projectId&&data.outstandingPaise!==null&&
     <SandboxAgreementCheckout agreement={data} api={sandboxApi} onPaymentUpdate={()=>setRefresh(v=>v+1)}/>}</>
   : data.status!=='settled'&&<p className="text-xs text-[var(--ds-text-muted)]">{data.paymentMode==='gateway_unconfigured'?'Online payment is not enabled. No payment can be initiated here.':'Offline payments are recorded by the publishing team. This page does not collect money.'}</p>}</>}
 </section>;
}
