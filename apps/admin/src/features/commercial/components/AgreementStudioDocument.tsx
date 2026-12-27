import {useState} from 'react';
import {ChevronLeft,PanelRightOpen,FileText,LockKeyhole} from 'lucide-react';
import {Button} from '../../../design-system';
import type {PublishingRequestDocumentV1} from '../../../backend/contracts.ts';
import {agreementStudioDocument} from './agreementStudioModel';

type View='document'|'terms'|'plan'|'notes'|'history';
const money=(paise:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(paise/100);
export default function AgreementStudioDocument({request,legalDraft,onNavigate}:{
 request:PublishingRequestDocumentV1;legalDraft:string;onNavigate:(view:View)=>void;
}){
 const [inspectorOpen,setInspectorOpen]=useState(true);
 const doc=agreementStudioDocument(request,legalDraft);
 return <section aria-label="Agreement Studio document" className="space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-3">
     <div className="flex items-center gap-2 text-sm font-medium"><FileText size={16}/><span>Agreement Studio</span></div>
     <Button size="sm" variant="ghost" aria-expanded={inspectorOpen} aria-controls="agreement-studio-inspector" onClick={()=>setInspectorOpen(v=>!v)} leadingIcon={inspectorOpen?<ChevronLeft size={14}/>:<PanelRightOpen size={14}/>}>{inspectorOpen?'Hide details':'Show details'}</Button>
   </div>
   <div className={'grid min-w-0 items-start gap-4 '+(inspectorOpen?'xl:grid-cols-[minmax(0,1fr)_260px]':'grid-cols-1')}>
     <div className="min-w-0 rounded-lg border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3 sm:p-5">
       <article className="mx-auto max-w-3xl min-w-0 rounded-lg border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] px-4 py-6 sm:px-9 sm:py-9 space-y-6 shadow-sm" aria-label="Agreement document preview">
         <header className="space-y-3 border-b border-[var(--ds-border-subtle)] pb-5">
           <p className="text-xs font-semibold tracking-widest uppercase text-[var(--ds-text-muted)]">Astralink Publishing</p>
           <h3 className="text-2xl sm:text-3xl font-serif font-medium text-[var(--ds-text)] leading-tight break-words">Publishing agreement</h3>
           <p className="text-lg break-words">{doc.bookTitle}</p>
           <p className="text-sm break-words text-[var(--ds-text-muted)]">{doc.authorName} · {doc.revisionLabel}</p>
           <p className="text-xs text-[var(--ds-text-muted)]">{doc.executed?'Executed record preview — retrieve archived PDF for official evidence.':doc.approved?'Approved document preview.':'Working preview — commercial terms shown are saved values; legal draft may be unsaved.'}</p>
         </header>
         <section className="space-y-3">
           <h4 className="text-sm font-semibold">Commercial schedule</h4>
           <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
             {[[ 'Publishing plan',doc.planName],['Agreed amount',money(doc.agreedTotalPaise)],['Author copies',String(doc.authorCopies)],['Royalties',doc.royalty||'Not specified'],['Timeline',doc.timeline||'Not specified'],['Payment schedule',doc.paymentSummary]].map(([label,value])=><div key={label} className="min-w-0"><dt className="text-xs text-[var(--ds-text-muted)]">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}
           </dl>
           {doc.discountPaise>0&&<p className="text-sm">Negotiated discount: {money(doc.discountPaise)}</p>}
           {doc.additionalServices.map(item=><p className="text-sm break-words" key={item.id}>{item.name} — {money(item.pricePaise)}</p>)}
           {doc.installments.map(item=><p className="text-sm break-words" key={item.id}>{item.label}: {money(item.amountPaise)} {item.dueDate??item.trigger}</p>)}
         </section>
         <section className="space-y-2">
           <h4 className="text-sm font-semibold">Deliverables</h4>
           <ul className="list-disc pl-5 space-y-1 text-sm break-words">{doc.deliverables.map((item,i)=><li key={i}>{item}</li>)}</ul>
           {doc.specialConditions&&<><h4 className="text-sm font-semibold pt-2">Special conditions</h4><p className="text-sm whitespace-pre-wrap break-words">{doc.specialConditions}</p></>}
         </section>
         <section className="space-y-3 border-t border-[var(--ds-border-subtle)] pt-5">
           <div className="flex flex-wrap items-center gap-2"><h4 className="text-sm font-semibold">Legal document</h4>{(doc.legalSource==='local_draft'||doc.legalSource==='saved_draft')&&<span className="text-xs text-[var(--ds-text-muted)]">{doc.legalSource==='saved_draft'?'Saved draft':'Local draft'} · not approved</span>}{doc.approved&&<LockKeyhole size={13} aria-label="Approved legal text locked"/>}</div>
           {doc.legalText?<p className="text-sm leading-[1.8] whitespace-pre-wrap break-words">{doc.legalText}</p>:<p className="text-sm text-[var(--ds-text-muted)]">No complete legal document has been entered for this revision.</p>}
         </section>
       </article>
     </div>
     {inspectorOpen&&<aside id="agreement-studio-inspector" aria-label="Agreement contextual details" className="min-w-0 space-y-4 rounded-lg border border-[var(--ds-border)] p-4">
       <div className="space-y-1"><h4 className="text-sm font-semibold">Document details</h4><p className="text-xs text-[var(--ds-text-muted)] break-words">{request.id} · {doc.revisionLabel}</p><p className="text-xs">{doc.executed?'Executed':doc.approved?'Approved':'Draft'}</p></div>
       <div className="space-y-2 border-t border-[var(--ds-border-subtle)] pt-3">
         <h4 className="text-xs font-semibold text-[var(--ds-text-muted)]">Workspace</h4>
         <Button className="w-full" size="sm" variant="secondary" onClick={()=>onNavigate('plan')}>{doc.locked?'View agreement & plan':'Edit agreement & plan'}</Button>
         <Button className="w-full" size="sm" variant="secondary" onClick={()=>onNavigate('terms')}>Terms & changes ({doc.changeCount})</Button>
         <Button className="w-full" size="sm" variant="secondary" onClick={()=>onNavigate('notes')}>Consultations & notes</Button>
         <Button className="w-full" size="sm" variant="secondary" onClick={()=>onNavigate('history')}>Revision history</Button>
       </div>
       {doc.approvedDigest&&<div className="border-t border-[var(--ds-border-subtle)] pt-3 space-y-1"><h4 className="text-xs font-semibold">Approval fingerprint</h4><p className="text-xs font-mono break-all text-[var(--ds-text-muted)]">{doc.approvedDigest}</p></div>}
       {doc.executionRef&&<div className="space-y-1"><h4 className="text-xs font-semibold">Execution reference</h4><p className="text-xs break-all">{doc.executionRef}</p></div>}
     </aside>}
   </div>
 </section>;
}
