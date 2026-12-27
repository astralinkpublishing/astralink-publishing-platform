import {useEffect,useRef,useState} from 'react';
import type {AgreementPaymentSummary,PublishingOperationsAdapter,SandboxPaymentAttempt,SandboxPaymentDetails} from '../../../backend/publishingOperations';

type Widget = {
 requestPaymentMethod(options:{amount:string;currency_code:'INR';payments_session_id:string;reference_number:string}):Promise<unknown>;
 close():void|Promise<void>;
};
type WidgetConstructor = new(config:{account_id:string;domain:'IN';otherOptions:{api_key:string;is_test_mode:true}})=>Widget;
const widgetUrl='https://static.zohocdn.com/zpay/zpay-js/v1/zpayments.js';
let pendingWidget:Promise<WidgetConstructor>|null=null;

function loadWidget(){
 const getWidget=()=>(window as Window & {ZPayments?:WidgetConstructor}).ZPayments;
 const existing=getWidget();
 if(existing)return Promise.resolve(existing);
 pendingWidget??=new Promise<WidgetConstructor>((resolve,reject)=>{
  const script=document.createElement('script');
  script.src=widgetUrl;
  script.async=true;
  const timeout=window.setTimeout(failed,12_000);
  function failed(){
   window.clearTimeout(timeout);
   script.remove();
   reject(new Error('Zoho checkout could not open.'));
  }
  script.addEventListener('load',()=>{
   window.clearTimeout(timeout);
   const widget=getWidget();
   if(widget)resolve(widget);else failed();
  },{once:true});
  script.addEventListener('error',failed,{once:true});
  document.head.append(script);
 }).catch(error=>{pendingWidget=null;throw error;});
 return pendingWidget;
}

const money=(paise:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(paise/100);
const partialPaise=(value:string)=>/^\d{1,10}(\.\d{1,2})?$/.test(value)?Math.round(Number(value)*100):0;
const messages={
 session_requested:'A test checkout is being prepared. Check its status shortly.',
 session_linked:'Your test checkout is ready to resume.',
 settled:'Zoho verified the test payment and the test balance was updated.',
 expired:'Zoho confirmed the test checkout expired without a payment.',
 needs_review:'The publishing team needs to reconcile this test checkout before you try again.',
 pending:'Zoho has yet to confirm the test payment. Check again shortly.',
 no_attempt:'No test checkout is open.',
};

export default function SandboxAgreementCheckout({agreement,api,onPaymentUpdate}:{
 agreement:AgreementPaymentSummary;
 api:PublishingOperationsAdapter;
 onPaymentUpdate:()=>void;
}){
 const id=agreement.agreementId;
 const [details,setDetails]=useState<SandboxPaymentDetails|null>(null);
 const [choice,setChoice]=useState('balance');
 const [amount,setAmount]=useState('');
 const [busy,setBusy]=useState(false);
 const [status,setStatus]=useState('');
 const [error,setError]=useState('');
 const [refresh,setRefresh]=useState(0);
 const retry=useRef<{input:string;key:string}|null>(null);
 const inFlight=useRef(false);
 useEffect(()=>{
  let current=true;
  void api.sandboxPaymentDetails(id).then(value=>{if(current){setDetails(value);setError('');}},
   ()=>{if(current){setDetails(null);setError('Test checkout is unavailable.');}});
  return()=>{current=false;};
 },[api,id,refresh,agreement.paidPaise,agreement.outstandingPaise]);

 async function checkPayment(){
  const result=await api.recoverSandboxPayment(id);
  setStatus(messages[result.status]);
  if(result.status==='settled')onPaymentUpdate();
  setRefresh(value=>value+1);
 }

 async function openCheckout(attempt:SandboxPaymentAttempt,checkout:SandboxPaymentDetails){
  if(attempt.status!=='session_linked'||!attempt.sessionId){
   setStatus(messages[attempt.status]);
   setRefresh(value=>value+1);
   return;
  }
  const Constructor=await loadWidget();
  const widget=new Constructor({account_id:checkout.accountId,domain:'IN',otherOptions:{api_key:checkout.widgetKey,is_test_mode:true}});
  // A browser callback only triggers a fresh server-side status check.
  try{
   await widget.requestPaymentMethod({amount:(attempt.amountPaise/100).toFixed(2),currency_code:'INR',payments_session_id:attempt.sessionId,reference_number:attempt.attemptId});
  }catch{
   setStatus('Checkout closed. Checking with Zoho for a test payment.');
  }finally{
   try{await widget.close();}catch{}
  }
  await checkPayment();
 }

 async function run(action:'start'|'resume'|'check'){
  if(inFlight.current||!details)return;
  inFlight.current=true;
  setBusy(true);
  setError('');
  setStatus('');
  try{
   if(action==='check'){await checkPayment();return;}
   if(action==='resume'&&details.attempt){await openCheckout(details.attempt,details);return;}
   if(action!=='start'||!details.canStart)return;
   const input={expectedPlanRevision:details.planRevision,...(choice==='partial'?{amountPaise:partialPaise(amount)}:choice==='balance'?{}:{installmentId:choice})};
   const description=JSON.stringify(input);
   if(retry.current?.input!==description)retry.current={input:description,key:crypto.randomUUID()};
   const attempt=await api.startSandboxPayment(id,input,retry.current.key);
   retry.current=null;
   await openCheckout(attempt,details);
  }catch{
   setError('Test checkout could not be confirmed. Check its status before trying again.');
   setRefresh(value=>value+1);
  }finally{
   inFlight.current=false;
   setBusy(false);
  }
 }
 const latest=details?.attempt;
 const partialValid=choice!=='partial'||(partialPaise(amount)>0&&partialPaise(amount)<=(details?.outstandingPaise??0));
 return <div className="space-y-3 border-t border-[var(--ds-border)] pt-3 text-sm">
  {details?.canStart&&<form className="space-y-3" onSubmit={event=>{event.preventDefault();void run('start');}}>
   <label className="block">Test payment amount
    <select className="block w-full rounded border p-2" value={choice} disabled={busy} onChange={event=>setChoice(event.target.value)}>
     <option value="balance">{details.outstandingPaise===agreement.agreedTotalPaise?'Pay in full':'Pay outstanding balance'} · {money(details.outstandingPaise)}</option>
     <option value="partial">Choose a partial amount</option>
     {agreement.installments.filter(row=>row.paidPaise<row.amountPaise).map(row=><option value={row.id} key={row.id}>{row.label} · {money(row.amountPaise-row.paidPaise)}</option>)}
    </select>
   </label>
   {choice==='partial'&&<label className="block">Amount in rupees<input className="block w-full rounded border p-2" required inputMode="decimal" maxLength={13} value={amount} onChange={event=>setAmount(event.target.value)}/></label>}
   <button className="primary-button" type="submit" disabled={busy||!partialValid}>Open sandbox checkout</button>
  </form>}
  {latest&&<p>{messages[latest.status]} {latest.status==='settled'&&money(latest.amountPaise)}</p>}
  {!!details?.payments.length&&<div><h5 className="font-semibold">Test payment history</h5><ul>
   {details.payments.map(row=><li key={row.id}>{money(row.amountPaise)} · {new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(row.recordedAt))}</li>)}
  </ul>{details.historyTruncated&&<p>Contact the publishing team for more test payments.</p>}</div>}
  <div className="flex flex-wrap gap-2">
   {details?.canResume&&<button type="button" className="primary-button" disabled={busy} onClick={()=>void run('resume')}>Resume sandbox checkout</button>}
   {latest&&!['settled','expired'].includes(latest.status)&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>void run('check')}>Check test payment</button>}
  </div>
  {busy&&<p role="status">Checking sandbox payment…</p>}
  {status&&<p role="status">{status}</p>}
  {error&&<p role="alert">{error}</p>}
 </div>;
}
