import { AstralinkLoader } from '../../../../../main/src/components/common/AstralinkLoader';
import ProjectInvoices from './ProjectInvoices';
import AgreementFinancialRecords from './AgreementFinancialRecords';
import type {PublishingOperationsAdapter} from '../../../backend/publishingOperations';
import AuthorPaymentBalance from './AuthorPaymentBalance';
import {useEffect,useRef,useState} from 'react';
import FinancialReviewHistory from './FinancialReviewHistory';
import type {FormEvent} from 'react';
import {Button, Input, Section} from '@/design-system';
import type {CommercialDashboard, CommercialOperationsAdapter, CommercialPlan, FinancialReviewResult, SignedCommercialTerms} from '../../../backend/commercialOperations';

const currency=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const money=(value:number)=>currency.format(value/100);
const label=(value:string)=>value.replaceAll('_',' ');
function paise(value: FormDataEntryValue|null) {
  const match=/^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(value??''));
  return match ? Number(match[1])*100+Number((match[2]??'').padEnd(2,'0')) : null;
}
type Props={api:CommercialOperationsAdapter;projectId:string;author?:boolean};

function useCommercialCommand() {
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const attempt=useRef<{payload:string;key:string}|null>(null);
  const locked=useRef(false);
  const run=async(payload:unknown, execute:(key:string)=>Promise<void>)=>{
    if (locked.current) return;
    const serialized=JSON.stringify(payload);
    if (attempt.current?.payload!==serialized) attempt.current={payload:serialized,key:crypto.randomUUID()};
    locked.current=true;setBusy(true);setError('');
    try {await execute(attempt.current.key);attempt.current=null;}
    catch (err) {setError(err instanceof Error?err.message:'Commercial action unavailable.');}
    finally {locked.current=false;setBusy(false);}
  };
  return {run,error,setError,busy};
}

export function SignedAgreementTerms({api,projectId}:Props){
  const [terms,setTerms]=useState<SignedCommercialTerms|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{let current=true;setTerms(null);setError('');if(api.configured)void api.signedTerms(projectId).then(r=>{if(current)setTerms(r.terms);},e=>{if(current)setError(e.message||'Signed terms unavailable.');});return ()=>{current=false;};},[api,projectId]);
  if(error)return <p role="alert" className="text-sm">{error}</p>;
  if(!terms)return null;
  return <Section title="Your agreed publishing terms"><div className="space-y-2 text-sm"><p>Complimentary author copies: <strong>{terms.includedAuthorCopies}</strong></p><p className="whitespace-pre-wrap break-words">Royalty: {terms.royaltyTerms||'Refer to signed agreement'}</p>{terms.productionScopeConfirmed?terms.editions.map((e,i)=><p key={i}>{e.format} · {e.language} · {e.authorCopies} copies</p>):<p>Edition allocation is awaiting team confirmation.</p>}<p className="text-xs text-[var(--ds-text-muted)]">Terms from the signed agreement, not a royalty balance or payout.</p></div></Section>;
}

export function ConnectedPayments({api,projectId,author=false,publishingApi}:Props & {publishingApi?:PublishingOperationsAdapter|null}) {
  const {run,error,setError,busy}=useCommercialCommand();
  const [plan,setPlan]=useState<(CommercialPlan & {workspaceActivation?:'active'|'review_required'})|null>(null);
  const [loading,setLoading]=useState(true);
  const [rows,setRows]=useState(1);
  const [action,setAction]=useState('offline');
  const [creditResult,setCreditResult]=useState<FinancialReviewResult|null>(null);
  const [receipts,setReceipts]=useState<Awaited<ReturnType<CommercialOperationsAdapter['receipts']>>['items']>([]);
  const [receiptCursor,setReceiptCursor]=useState<string|null>(null);
  useEffect(()=>{
    if (!api.configured) return;
    let current=true;
    setAction('offline');
    setReceipts([]);
    setReceiptCursor(null);
    setLoading(true);
    api.plan(projectId).then(({plan})=>{if(current){setPlan(plan);setLoading(false);}},
      failure=>{if(current){setError(failure.message);setLoading(false);}});
    return ()=>{current=false;};
  },[api,projectId,setError]);
  useEffect(()=>{
    if(!api.configured||busy||loading)return;
    let active=true,running=false;
    const tick=async()=>{
      if(running||document.visibilityState!=='visible')return;
      running=true;
      try{const result=await api.plan(projectId);if(active)setPlan(result.plan);}
      catch{if(active)setError('Payment schedule refresh failed. Displayed amounts may be outdated.');}
      finally{running=false;}
    };
    const timer=window.setInterval(()=>void tick(),60000);
    window.addEventListener('focus',tick);
    return()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',tick);};
  },[api,projectId,busy,loading,setError]);
  if (!api.configured) return <Section title="Publishing payments"><p>Payment schedule service unavailable.</p></Section>;

  function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values=new FormData(event.currentTarget);
    const payload={mode:values.get('mode'),expectedRevision:plan?.revision??null,
      installments:Array.from({length:rows},(_,i)=>({label:values.get('label'+i),milestone:values.get('milestone'+i),
        amountPaise:paise(values.get('amount'+i)),dueDate:values.get('due'+i)}))};
    void run(payload,async key=>setPlan(await api.change(projectId,'schedule','POST',payload,key)));
  }

  function saveCreditReview(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setCreditResult(null);const values=new FormData(event.currentTarget);const payload={refundId:values.get('refundId'),invoiceReviewId:values.get('invoiceReviewId'),reason:values.get('reason'),reviewReference:values.get('reviewReference'),confirmed:values.get('confirmed')==='on',expectedRevision:plan?.revision};
    void run(['credit-review',payload],async key=>setCreditResult(await api.change<FinancialReviewResult>(projectId,'credit-review','POST',payload,key)));
  }
  function submitPayment(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values=new FormData(event.currentTarget);
    const reference=values.get('reference');
    const route=action==='books'?'books':'payments/'+action;
    const payload={expectedRevision:plan?.revision,reference,invoiceId:reference,receiptId:action==='refund'?values.get('receiptId'):reference,
      reason:values.get('reason'),method:values.get('method'),amountPaise:paise(values.get('payment')),
      installmentId:values.get('installment')};
    void run([route,payload],async key=>setPlan(await api.change(projectId,route,'POST',payload,key)));
  }

  if(plan && (plan.paymentEnvironment==='internal_test' || plan.isInternalTestRecord || plan.excludeFromCommercialReporting)){
    return <p role="status">Internal test project. No commercial payments or invoices apply.</p>;
  }
  if(author) return <div className="space-y-4">
    {error&&<p role="alert" className="text-sm">{error}</p>}
    {loading?<AstralinkLoader label="Loading payment schedule…" />:!plan?<p className="text-sm text-[var(--ds-text-muted)]">No approved payment schedule.</p>:plan.projectId!==projectId?<p role="alert">Refresh this book to view payments.</p>:<>
      {plan.paymentEnvironment==='sandbox'&&<p role="status"><strong>Sandbox test ledger — not real payments.</strong></p>}
      {publishingApi?.configured && plan.agreedTotalPaise > 0 && plan.agreementId && plan.paymentEnvironment !== 'sandbox' &&
        <ProjectInvoices key={projectId + plan.agreementId} api={publishingApi} projectId={projectId} author />}
      <AuthorPaymentBalance installments={plan.installments} agreed={plan.agreedTotalPaise} received={plan.paidPaise} outstanding={plan.outstandingPaise} test={plan.paymentEnvironment==='sandbox'}/>
      {plan.installments.length>0&&<section className="space-y-2"><h3 className="text-[16px] font-semibold">Installments &amp; due dates</h3><ul className="divide-y divide-[var(--ds-border-subtle)] rounded-[16px] border border-[var(--ds-border-subtle)] px-4">{plan.installments.map(row=><li key={row.id} className="flex flex-wrap justify-between items-center gap-2 py-3"><div><div className="font-medium">{row.label}</div><div className="text-[13px] text-[var(--ds-text-muted)]">{row.dueDate} · {label(row.status)}</div></div><div className="text-right tabular-nums"><div className="font-semibold">{money(row.amountPaise)}</div><div className="text-[13px] text-[var(--ds-text-muted)]">{money(row.paidPaise)} {plan.paymentEnvironment==='sandbox'?'test paid':'received'}</div></div></li>)}</ul></section>}
      {plan.paymentEnvironment!=='sandbox' && publishingApi?.configured && plan.agreementId &&
        <AgreementFinancialRecords key={plan.agreementId+':'+plan.revision} api={publishingApi} agreementId={plan.agreementId} projectId={projectId}/>}
      {plan.approvedInvoiceReferences?.length>0&&<p className="text-[13px] break-words text-[var(--ds-text-muted)]">Invoice references: {plan.approvedInvoiceReferences.join(', ')}</p>}
    </>}
  </div>;

  return <Section title="Publishing payments">
    <div className="space-y-4">
      {error&&<p role="alert">{error}</p>}
      {loading?<AstralinkLoader label="Loading payment schedule…" />:!plan?<p>No approved payment schedule.</p>:plan.projectId!==projectId?<p role="alert">Refresh this book to view payments.</p>:<>
        {plan.paymentEnvironment==='sandbox'&&<p role="status"><strong>Sandbox test ledger — not real payments.</strong></p>}
        <p><strong>{money(plan.outstandingPaise)} {plan.paymentEnvironment==='sandbox'?'test balance':'outstanding'}</strong> · {money(plan.paidPaise)} {plan.paymentEnvironment==='sandbox'?'test paid':'paid'} · {money(plan.agreedTotalPaise)} agreed</p>
        <ul className="space-y-2">{plan.installments.map(row=><li key={row.id}>
          {row.label} · {row.dueDate} · {money(row.paidPaise)} of {money(row.amountPaise)} · {row.status}
        </li>)}</ul>
        {publishingApi?.configured && plan.agreedTotalPaise > 0 && plan.agreementId && plan.paymentEnvironment !== 'sandbox' &&
          <ProjectInvoices key={projectId + plan.agreementId} api={publishingApi} projectId={projectId} author={false} />}
        {plan.approvedInvoiceReferences?.length>0&&<p>Approved invoice references · {plan.approvedInvoiceReferences.join(', ')}</p>}
      </>}
      {!author&&!loading&&plan?.paymentEnvironment!=='sandbox'&&<details><summary>{plan?'Revise unpaid schedule':'Approve payment schedule'}</summary>
        <form onSubmit={save} className="space-y-2">
          <label>Payment mode <select name="mode">{['full','advance','installments','milestone'].map(mode=><option key={mode}>{mode}</option>)}</select></label>
          {Array.from({length:rows},(_,i)=><fieldset key={i} className="grid gap-2 sm:grid-cols-2">
            <Input name={'label'+i} label={'Installment '+(i+1)} required/>
            <Input name={'milestone'+i} label="Milestone"/>
            <Input name={'amount'+i} label="Amount (₹)" type="number" min={0.01} step={0.01} required/>
            <Input name={'due'+i} label="Due date" type="date" required/>
          </fieldset>)}
          <Button variant="secondary" disabled={rows>=24} onClick={()=>setRows(n=>n+1)}>Add installment</Button>
          <Button type="submit" disabled={busy}>Save schedule</Button>
        </form>
      </details>}
      {!author&&plan?.workspaceActivation&&<p role="status">{plan.workspaceActivation==='active'
        ? 'Payment recorded. Author workspace active.'
        : 'Payment recorded. Review author access in Users & Access. Do not record this payment again.'}</p>}
      {!author&&plan&&<details><summary>Payment history</summary>
        <ul>{receipts.map(item=><li key={item.id}>{item.id} · {item.method} · {item.status} · {money(item.amountPaise)}</li>)}</ul>
        {(!receipts.length||receiptCursor)&&<Button variant="secondary" disabled={busy} onClick={()=>void run(receiptCursor,async()=>{
          const page=await api.receipts(projectId,receiptCursor??undefined);
          setReceipts(old=>[...old,...page.items]);setReceiptCursor(page.nextCursor);
        })}>{receipts.length?'Load more receipts':'Load receipts'}</Button>}
      </details>}
      {!author&&plan&&plan.paymentEnvironment!=='sandbox'&&<details><summary>Record or review payment</summary>
        <form onSubmit={submitPayment} className="space-y-2">
          <label>Action <select value={action} onChange={e=>setAction(e.target.value)}><option value="offline">Record offline payment</option>
            <option value="reverse">Reverse offline record</option>
            {receipts.some(item => item.method === 'zoho_payments') && <optgroup label="Past Zoho payments">
              <option value="zoho">Verify Zoho capture</option>
              <option value="books">Sync Zoho Books references</option>
              <option value="refund">Reconcile Zoho refund</option>
            </optgroup>}</select></label>
          <Input name="reference" label={action==='reverse'?'Receipt ID':'Reference'} required/>
          {action==='refund'&&<Input name="receiptId" label="Original receipt ID" required/>}
          {action==='reverse'&&<Input name="reason" label="Reason for reversal" required/>}
          {action==='offline'&&<><label>Method <select name="method"><option value="cash">Cash</option>
            <option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option></select></label>
            <Input name="payment" label="Amount (₹)" type="number" min={0.01} step={0.01} required/></>}
          {['offline','zoho'].includes(action)&&<label>Apply to <select name="installment"><option value="">Earliest outstanding</option>
            {plan.installments.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>}
          <Button type="submit" disabled={busy}>{action==='offline'?'Record payment':action==='reverse'?'Reverse record':'Confirm'}</Button>
        </form>
      </details>}
      {!author&&plan&&plan.projectId===projectId&&plan.paymentEnvironment!=='sandbox'&&<FinancialReviewHistory key={projectId+':'+plan.revision} api={api} projectId={projectId} revision={plan.revision}/>}
      {!author&&plan&&plan.paymentEnvironment!=='sandbox'&&<details><summary>Credit note review</summary>
        <p className="text-sm">Link a verified refund to its recorded invoice review. This does not issue a credit note or change the ledger.</p>
        <form onSubmit={saveCreditReview} className="space-y-2">
          <Input name="refundId" label="Verified refund record ID" required/>
          <Input name="invoiceReviewId" label="Tax review ID" required/>
          <Input name="reason" label="Reason for review" required maxLength={400}/>
          <Input name="reviewReference" label="Accounting review reference" required maxLength={160}/>
          <label><input type="checkbox" name="confirmed" required/> Confirm the review request</label>
          <Button type="submit" disabled={busy}>Request credit note review</Button>
        </form>{creditResult&&<p role="status" className="break-all">Review saved · {creditResult.id} · Accountant decision required</p>}
      </details>}
    </div>
  </Section>;
}

export function ConnectedCommercialDashboard({api,openProject}:{api:CommercialOperationsAdapter;openProject:(id:string,tab:string)=>void}) {
  const [data,setData]=useState<CommercialDashboard|null>(null);
  const [error,setError]=useState('');
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    if (!api.configured) return;
    let current=true;
    setError('');
    api.dashboard().then(result=>{if(current)setData(result);},failure=>{if(current)setError(failure.message);});
    return ()=>{current=false;};
  },[api,refresh]);
  return <Section title="Commercial operations" action={<Button variant="secondary" onClick={()=>setRefresh(n=>n+1)}>Refresh</Button>}>
    {!api.configured?<p>Commercial service unavailable.</p>:error?<p role="alert">{error}</p>:!data?<AstralinkLoader label="Loading commercial records…" />:
    <div className="space-y-3">
      <div className="rounded-xl border border-[var(--ds-border)] p-4">
        <p className="text-sm">Outstanding across displayed publishing accounts</p>
        <strong className="text-2xl tabular-nums">{money(data.dues.reduce((sum,plan)=>sum+plan.outstandingPaise,0))}</strong>
        <p className="text-sm">{data.overdue.length} overdue · {data.reconciliation.length} to reconcile</p>
      </div>
      {data.truncated&&<p>Showing up to 50 records per queue.</p>}
      {([['Outstanding publishing dues',data.dues],['Upcoming installments',data.upcoming],['Overdue payments',data.overdue],
        ['Pending reconciliation',data.reconciliation]] as const).map(([title,items])=><details key={title}><summary>{title} ({items.length})</summary>
        <ul>{items.map(item=><li key={item.id}><button type="button" className="underline" onClick={()=>openProject(item.projectId,'payment')}>
          {item.projectId}</button> · {money(item.outstandingPaise)} {item.paymentEnvironment==='sandbox'?'test balance (not real dues)':'outstanding'}{item.nextDueDate?' · '+item.nextDueDate:''}</li>)}</ul>
      </details>)}
      <details><summary>Commercial approvals ({data.commercialApprovals.length})</summary><ul>
        {data.commercialApprovals.map(item=><li key={item.id}>{item.bookTitle} · revision {item.revision}</li>)}</ul></details>
    </div>}
  </Section>;
}
