import {useEffect,useMemo,useRef,useState} from 'react';
import type {FormEvent} from 'react';
import {Check,ChevronDown,MessageSquare,Package,Send,UserCheck,FileText,Clock,CheckCircle2,Download,ArrowLeft,FileSignature,LockKeyhole} from 'lucide-react';
import {AstralinkLoader} from '../../../../main/src/components/common/AstralinkLoader';
import {AgreementMilestones} from '../../../../main/src/components/publish/AgreementMilestones';
import {Button,Dialog,Input,Section} from '../../design-system';
import type {AgreementCustomizationCommentV1} from '../../backend/contracts';
import type {
  AgreementRequestStatus,
  AgreementReview,
  AgreementReviewSummary,
  PublishingOperationsAdapter,
} from '../../backend/publishingOperations';
import SignaturePadCanvas from '../agreements/SignaturePadCanvas';
import {normalizeSignatureAppearance} from '../agreements/signatureAppearance';
import {
  AGREEMENT_CUSTOMIZATION_PLACEHOLDER,
  PLAN_CUSTOMIZATION_PLACEHOLDER,
} from '../agreements/agreementModel';
import AgreementPaymentSummaryPanel from '../commercial/components/AgreementPaymentSummaryPanel';

const money=(paise:number)=>'₹'+(paise/100).toLocaleString('en-IN',{maximumFractionDigits:2});

const REQUEST_STATUS_LABELS:Record<AgreementRequestStatus['status'],string>={
  received:'Request received',
  preparing:'Preparing agreement',
  changes_requested:'Changes requested',
  ready:'Ready for review',
  invitation_required:'Check your email for the invitation',
  completed:'Agreement signed',
  closed:'Closed',
};

function formatDateTime(iso?:string):string {
  if(!iso)return '';
  const ts=Date.parse(iso);
  if(!Number.isFinite(ts))return iso;
  return new Date(ts).toLocaleString('en-IN',{
    day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',
  });
}

function AuthorThreadList({entries}:{entries:AgreementCustomizationCommentV1[]}) {
  if(entries.length===0)return null;
  return (
    <div className="space-y-2 min-w-0">
      {entries.map(entry=>{
        const isPublisher=entry.authorRole==='publisher';
        const kindLabel=entry.kind==='consultation_summary'
          ?`Consultation${entry.channel?` · ${entry.channel}`:''}`
          :entry.kind==='mutually_agreed_note'
            ?'Mutually agreed note'
            :isPublisher?'Publisher':'Author';
        return (
          <div
            key={entry.id}
            className={
              'min-w-0 rounded-[var(--radius-control-lg)] border px-3.5 py-2.5 text-[13px] '+
              (isPublisher
                ?'ml-3 sm:ml-5 border-[var(--ds-border)] bg-[var(--ds-surface-subtle)]'
                :'border-[var(--ds-border-subtle)] bg-[var(--ds-surface)]')
            }
          >
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--ds-text-muted)]">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="font-semibold text-[var(--ds-text)] break-words">{entry.authorName}</span>
                <span aria-hidden="true">·</span>
                <span className={isPublisher?'font-medium text-[var(--ds-navy)]':''}>{kindLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Version {entry.revision}</span>
              </div>
              <span className="tabular-nums">{formatDateTime(entry.at)}</span>
            </div>
            <p className="whitespace-pre-wrap break-words leading-relaxed text-[var(--ds-text)]">{entry.body}</p>
          </div>
        );
      })}
    </div>
  );
}

export default function CanonicalAgreementReview({api,onSignOut,onOpenProfile,standalone=false,initialAgreementId}:{
  initialAgreementId?:string;
  api:PublishingOperationsAdapter;onSignOut?:()=>void;onOpenProfile?:()=>void;standalone?:boolean;
}) {
  const [items,setItems]=useState<AgreementReviewSummary[]>([]);
  const [requests,setRequests]=useState<AgreementRequestStatus[]>([]);
  const [selected,setSelected]=useState<string>('');
  const [review,setReview]=useState<AgreementReview|null>(null);
  const [note,setNote]=useState('');
  const [planNote,setPlanNote]=useState('');
  const [changeOpen,setChangeOpen]=useState(false);
  const [signOpen,setSignOpen]=useState(false);
  const [typedName,setTypedName]=useState('');
  const [consent,setConsent]=useState(false);
  const [includeVisual,setIncludeVisual]=useState(false);
  const [visualMark,setVisualMark]=useState('');
  const [inviteOpen,setInviteOpen]=useState(false);
  const [inviteId,setInviteId]=useState('');
  const [inviteCode,setInviteCode]=useState('');
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [openSection,setOpenSection]=useState({plan:true,terms:false,planCustom:false,agreementCustom:false});
  const requested=useRef(initialAgreementId);
  const generation=useRef(0);
  const signHeadingRef=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(signOpen)signHeadingRef.current?.focus();},[signOpen]);

  async function loadList() {
    const gen=++generation.current;
    setLoading(true);setError('');
    try {
      const [approved,mine]=await Promise.all([
        api.listAgreementReviews(),
        api.listMyAgreementRequests().catch(()=>({requests:[] as AgreementRequestStatus[],truncated:false})),
      ]);
      if(gen===generation.current){
        setItems(approved.agreements);
        setRequests(mine.requests);
        const id=requested.current;
        requested.current=undefined;
        if(id && approved.agreements.some(row=>row.agreementId===id)) void openReview(id);
        else if(id && mine.requests.some(row=>row.agreementId===id)) {
          setRequests([...mine.requests].sort((a,b)=>Number(b.agreementId===id)-Number(a.agreementId===id)));
        } else if(id) setError('This agreement is unavailable. Choose an agreement from your account.');

      }
    }
    catch(e){if(gen===generation.current)setError(e instanceof Error?e.message:'Unable to load agreements.');}
    finally{if(gen===generation.current)setLoading(false);}
  }
  useEffect(()=>{void loadList();},[api]);

  async function openReview(id:string) {
    const gen=++generation.current;
    setSelected(id);setReview(null);setError('');setNotice('');setLoading(true);
    setTypedName('');setConsent(false);setIncludeVisual(false);setVisualMark('');
    setChangeOpen(false);setSignOpen(false);setPlanNote('');
    setOpenSection({plan:true,terms:false,planCustom:false,agreementCustom:false});
    try{
      const result=await api.getAgreementReview(id);
      if(gen===generation.current){
        setReview(result.agreement);
        setNote('');
      }
    }
    catch(e){if(gen===generation.current)setError(e instanceof Error?e.message:'Unable to load agreement review.');}
    finally{if(gen===generation.current)setLoading(false);}
  }

  async function requestChanges() {
    if(busy)return;
    const cleanPlan=planNote.trim();
    const cleanAgreement=note.trim();
    const summaryNote=cleanAgreement||cleanPlan;
    if(!review||!summaryNote)return;
    setBusy(true);setError('');setNotice('');
    try {
      const result=await api.submitAgreementReview(review,'changes_requested',summaryNote,{
        ...(cleanPlan?{planCustomizationComment:cleanPlan}:{}),
        ...(cleanAgreement?{agreementCustomizationComment:cleanAgreement}:{}),
      });
      setReview(result.agreement);
      setPlanNote('');
      setNote('');
      setChangeOpen(false);
      setNotice('Change request recorded. Await publisher revision.');
    } catch(e){setError(e instanceof Error?e.message:'Unable to submit request.');}
    finally{setBusy(false);}
  }

  async function postThreadComment(thread:'plan'|'agreement') {
    if(busy||!review||review.executed)return;
    const body=(thread==='plan'?planNote:note).trim();
    if(!body)return;
    setBusy(true);setError('');setNotice('');
    try {
      await api.addCustomizationComment(review.agreementId,review.requestRevision,{thread,body});
      if(thread==='plan')setPlanNote('');
      else setNote('');
      const refreshed=await api.getAgreementReview(review.agreementId);
      setReview(refreshed.agreement);
      setNotice('Comment sent.');
    } catch(e){setError(e instanceof Error?e.message:'Unable to save comment.');}
    finally{setBusy(false);}
  }

  async function acceptInvitation(e:FormEvent) {
    e.preventDefault();
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    try {
      await api.acceptAgreementInvitation(inviteId.trim(),inviteCode.trim(),crypto.randomUUID());
      setInviteId('');setInviteCode('');setInviteOpen(false);
      setNotice('Invitation accepted. Loading your linked agreements.');
      await loadList();
    } catch(err){setError(err instanceof Error?err.message:'Unable to accept invitation.');}
    finally{setBusy(false);}
  }

  async function signAgreement() {
    if(busy||!review)return;
    setBusy(true);setError('');setNotice('');
    try {
      const appearance=includeVisual?await normalizeSignatureAppearance(visualMark):null;
      const result=await api.signAgreement(review,typedName,consent,appearance);
      setReview(result.agreement);setSignOpen(false);
      setNotice(result.agreement.executed?'':'Your signature is recorded. Awaiting publisher countersignature.');
      void loadList();
    } catch(e){setError(e instanceof Error?e.message:'Unable to record your signature.');}
    finally{setBusy(false);}
  }

  async function downloadPdf() {
    if(busy||!review)return;
    setBusy(true);setError('');
    try {
      await api.downloadAgreementPdf(review.agreementId,review.approvedRevision);
    } catch(e){setError(e instanceof Error?e.message:'Unable to download PDF.');}
    finally{setBusy(false);}
  }

  async function downloadDraftPdf() {
    if(busy||!review)return;
    setBusy(true);setError('');
    try {
      const { downloadCanonicalAgreementDraftPdf } = await import('../agreements/agreementPdf');
      const plan = review.contract.selectedPlanSnapshot;
      const negotiated = review.contract.negotiatedTerms;
      const variations: Array<[string, string]> = [];
      if (negotiated.negotiatedDiscountPaise) {
        variations.push(['Negotiated Discount', money(negotiated.negotiatedDiscountPaise)]);
      }
      for (const svc of negotiated.additionalServices ?? []) {
        variations.push(['Additional Service', `${svc.name} · ${money(svc.pricePaise)}`]);
      }
      for (const item of review.contract.acceptedRequestedChanges ?? []) {
        variations.push(['Approved Change', [item.summary, item.decisionNote].filter(Boolean).join(' · ')]);
      }
      await downloadCanonicalAgreementDraftPdf({
        agreementId: review.agreementId,
        revision: review.approvedRevision,
        bookTitle: review.contract.bookTitle,
        authorName: review.contract.authorName,
        planName: plan.planName,
        basePricePaise: plan.basePricePaise,
        agreedAmountPaise: negotiated.agreedAmountPaise,
        includedAuthorCopies: negotiated.includedAuthorCopies,
        royaltyTerms: negotiated.royaltyTerms,
        publishingTimeline: negotiated.publishingTimeline,
        paymentScheduleSummary: negotiated.flexiblePaymentSchedule?.summary,
        installments: negotiated.flexiblePaymentSchedule?.installments,
        includedServices: plan.includedServices,
        deliverables: negotiated.customizedDeliverables?.length ? negotiated.customizedDeliverables : plan.deliverables,
        customRequirements: review.contract.customRequirements,
        specialConditions: negotiated.specialConditions,
        variations,
        legalText: review.contract.legalDocument?.text ?? '',
        executed: review.executed,
        publisherSignature: review.publisherSignature
          ? {
              typedName: review.publisherSignature.typedName,
              signedAt: review.publisherSignature.signedAt,
            }
          : null,
        authorSignature: review.authorSignature
          ? {
              typedName: review.authorSignature.typedName,
              signedAt: review.authorSignature.signedAt,
            }
          : null,
      });
    } catch(e){setError(e instanceof Error?e.message:'Unable to generate draft PDF.');}
    finally{setBusy(false);}
  }

  const reviewById=useMemo(()=>new Map(items.map(item=>[item.agreementId,item])),[items]);
  const waitingRequests=requests.filter(row=>!reviewById.has(row.agreementId));
  const invitationPending=waitingRequests.some(row=>row.status==='invitation_required');
  const pendingChanges=review?.authorReview?.decision==='changes_requested'||Boolean((review?.clauseProposals??[]).some(item=>item.status==='pending'));
  const canRequestChanges=Boolean(review&&!review.executed&&review.stage==='awaiting_signature'&&!review.authorSignature&&!pendingChanges);
  const canAuthorSign=Boolean(canRequestChanges&&review&&review.firstPartySigningAvailable&&review.executionMode==='first_party'&&
    (review.signatureOrder!=='publisher_first'||review.publisherSignature));
  const needsInvitation=Boolean(!loading&&items.length===0&&(requests.length===0||invitationPending));
  const planThread=review?.planCustomizationThread??[];
  const agreementThread=review?.agreementCustomizationThread??[];
  const hasUnsentPlanDraft=planNote.trim().length>0;
  const hasUnsentAgreementDraft=note.trim().length>0;

  return (
    <div className="mx-auto w-full max-w-[820px] min-w-0 space-y-6">
      {!signOpen&&<div className="flex flex-wrap items-center justify-between gap-2">
        {selected ? <Button className="min-h-11" size="sm" variant="ghost" disabled={busy} onClick={()=>{setSelected('');setReview(null);setNotice('');setError('');void loadList();}}>Back to agreements</Button> :
        <div className="min-w-0">
          {standalone&&<p className="text-xs font-medium text-[var(--ds-text-muted)]">Astralink Publishing</p>}
          <h1 className="text-[28px] font-semibold tracking-tight text-[var(--ds-navy)]">Publishing agreement</h1>
        </div>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="min-h-11" variant="ghost" disabled={loading||busy} onClick={()=>{if(selected)void openReview(selected);else void loadList();}}>Refresh</Button>
          {onSignOut&&<Button size="sm" variant="ghost" onClick={onSignOut}>Sign out</Button>}
        </div>
      </div>}

      {error&&!inviteOpen&&!signOpen&&!changeOpen&&<div role="alert" className="min-w-0 break-words rounded-lg border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] p-3 text-sm text-[var(--ds-danger-text)]">{error}</div>}
      {notice&&<p role="status" className="text-sm font-medium text-[var(--ds-success-text)] break-words">{notice}</p>}

      {!selected&&<div className="space-y-4 min-w-0">
        {loading&&items.length===0&&requests.length===0?<AstralinkLoader label="Loading agreements" />:<>
          {items.map(item=><button key={item.agreementId} type="button" disabled={loading||busy} onClick={()=>void openReview(item.agreementId)} className="w-full text-left rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 space-y-1.5 hover:bg-[var(--ds-surface-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--ds-navy)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-base break-words">{item.bookTitle}</strong>
              <span className="text-xs font-medium text-[var(--ds-navy)]">{item.executed?'Agreement signed':'Review agreement'}</span>
            </div>
            <p className="text-sm text-[var(--ds-text-muted)] break-words">{item.planName} · Version {item.approvedRevision}</p>
          </button>)}

          {waitingRequests.map(row=><Section key={row.agreementId} title={row.bookTitle} description={row.planName} className="min-w-0">
            <div className="space-y-2 text-sm">
              <AgreementMilestones progress={row.progress} status={row.status}/>
              <div className="flex items-center gap-2"><Clock size={18} className="shrink-0 text-[var(--ds-navy)]" aria-hidden="true"/><p className="font-semibold">{row.status==='completed'&&!row.progress?.executionVerified?'Execution verification required':REQUEST_STATUS_LABELS[row.status]}</p></div>
              {row.status==='invitation_required'
                ? <div className="pt-2"><Button size="sm" variant="primary" onClick={()=>setInviteOpen(true)}>Accept invitation</Button></div>
                : <p className="text-[var(--ds-text-muted)]">{row.status==='closed'?'This request is closed.':row.status==='completed'?(row.progress?.executionVerified?'Agreement signed.':'Execution verification required.'):row.status==='ready'?'Your agreement is ready for review.':'Your agreement is under publisher review.'}</p>}
            </div>
          </Section>)}

          {needsInvitation&&!invitationPending&&<Section title="Check your email for the invitation" className="min-w-0">
            <p className="text-sm text-[var(--ds-text-muted)]">Open the invitation link sent to your email, or enter your invitation code below.</p>
            <div className="mt-3"><Button size="sm" variant="primary" onClick={()=>setInviteOpen(true)}>Enter invitation code</Button></div>
          </Section>}
          {!needsInvitation&&<div className="pt-1"><Button size="sm" variant="ghost" onClick={()=>setInviteOpen(true)}>Have an invitation code?</Button></div>}
        </>}
      </div>}

      {selected&&<div className="space-y-4 min-w-0">
        {loading&&!review&&<AstralinkLoader label="Loading agreement" />}
        {review&&<div className="space-y-4 min-w-0">
          {!signOpen&&<div className="space-y-4 min-w-0 text-sm">
            <div className="space-y-1">
              <h1 className="font-serif text-[24px] leading-tight font-semibold break-words text-[var(--ds-navy)]">{review.contract.bookTitle}</h1>
              <p className="text-sm text-[var(--ds-text-muted)] break-words">{review.contract.authorName} · {review.contract.selectedPlanSnapshot.planName}</p>
            </div>
              <AgreementMilestones progress={review.progress} status={review.executed?'completed':pendingChanges?'changes_requested':'ready'}/>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span role="status" className="font-medium text-[var(--ds-navy)]">{review.executed ? (review.progress?.executionVerified ? 'Signed by both parties' : 'Execution verification required') : pendingChanges ? 'Changes requested' : review.authorSignature ? 'Awaiting publisher signature' : canAuthorSign ? 'Ready for your review' : 'Agreement review'}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[var(--ds-text-muted)]">Version {review.approvedRevision}</span>
                  {!review.executed && (
                    <Button
                      size="sm"
                      variant="secondary"
                      leadingIcon={<Download size={14} />}
                      disabled={busy}
                      onClick={() => void downloadDraftPdf()}
                    >
                      Download Draft PDF
                    </Button>
                  )}
                </div>
              </div>
              {review.publisherSignature&&<p className="font-medium text-[var(--ds-text)]">Signed by Astralink Publishing · {review.publisherSignature.typedName}</p>}

              {(!review.executed || !review.pdfAvailable) && <div className="overflow-hidden rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-surface)] divide-y divide-[var(--ds-border-subtle)]">
              {/* SECTION 01: YOUR PUBLISHING PLAN */}
              <div className="min-w-0">
                <button type="button" aria-expanded={openSection.plan} onClick={()=>setOpenSection(s=>({...s,plan:!s.plan}))} className="w-full min-h-[60px] flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 text-left hover:bg-[var(--ds-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ds-navy)]">
                  <div className="flex min-w-0 items-center gap-3">
                    <Package className="size-5 shrink-0 text-[var(--ds-navy)]" aria-hidden="true"/>
                    <div className="min-w-0">
                      <span className="block font-semibold">Your publishing plan</span>
                      <span className="block text-xs text-[var(--ds-text-muted)] tabular-nums break-words">
                        {review.contract.selectedPlanSnapshot.planName} · {money(review.contract.negotiatedTerms.agreedAmountPaise)}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <ChevronDown className={'size-4 text-[var(--ds-text-muted)] transition-transform '+(openSection.plan?'rotate-180':'')}/>
                  </div>
                </button>
                {openSection.plan&&<div className="border-t border-[var(--ds-border-subtle)] px-4 py-4 space-y-4 text-sm">
                  <div className="grid grid-cols-2 gap-5 pb-4 border-b border-[var(--ds-border-subtle)]">
                    <div className="min-w-0">
                      <span className="block text-[11px] text-[var(--ds-text-muted)]">Selected plan</span>
                      <strong className="mt-1 block break-words text-xl text-[var(--ds-navy)]">{review.contract.selectedPlanSnapshot.planName}</strong>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[11px] text-[var(--ds-text-muted)]">Agreed total</span>
                      <strong className="mt-1 block tabular-nums text-xl text-[var(--ds-navy)]">{money(review.contract.negotiatedTerms.agreedAmountPaise)}</strong>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[11px] text-[var(--ds-text-muted)]">Author copies</span>
                      <strong className="mt-0.5 block tabular-nums">{review.contract.negotiatedTerms.includedAuthorCopies} complimentary</strong>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[11px] text-[var(--ds-text-muted)]">Royalty terms</span>
                      <strong className="mt-0.5 block break-words">{review.contract.negotiatedTerms.royaltyTerms}</strong>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {review.contract.selectedPlanSnapshot.includedServices.length>0&&<div className="space-y-1.5">
                      <div className="text-xs font-semibold text-[var(--ds-text-muted)]">Included services</div>
                      <ul className="space-y-1 text-[13px]">
                        {review.contract.selectedPlanSnapshot.includedServices.map((svc:string,i:number)=><li key={i} className="flex items-start gap-2"><Check className="mt-0.5 size-3.5 shrink-0 text-[var(--ds-navy)]" aria-hidden="true"/><span className="break-words">{svc}</span></li>)}
                      </ul>
                    </div>}
                    {review.contract.negotiatedTerms.customizedDeliverables.length>0&&<div className="space-y-1.5">
                      <div className="text-xs font-semibold text-[var(--ds-text-muted)]">Deliverables</div>
                      <ul className="space-y-1 text-[13px]">
                        {review.contract.negotiatedTerms.customizedDeliverables.map((d:string,i:number)=><li key={i} className="flex items-start gap-2"><Check className="mt-0.5 size-3.5 shrink-0 text-[var(--ds-copper)]" aria-hidden="true"/><span className="break-words">{d}</span></li>)}
                      </ul>
                    </div>}
                  </div>
                  <dl className="grid grid-cols-1 gap-2 border-t border-[var(--ds-border-subtle)] pt-3 text-xs sm:grid-cols-2">
                    <div><dt className="text-[var(--ds-text-muted)]">Timeline</dt><dd className="font-medium text-[var(--ds-text)]">{review.contract.negotiatedTerms.publishingTimeline}</dd></div>
                    <div><dt className="text-[var(--ds-text-muted)]">Upcoming payments</dt><dd className="font-medium text-[var(--ds-text)]">{review.contract.negotiatedTerms.flexiblePaymentSchedule.summary}</dd></div>
                  </dl>
                </div>}
              </div>

              {/* SECTION 02: PUBLISHING TERMS */}
              <div className="min-w-0">
                <button type="button" aria-expanded={openSection.terms} onClick={()=>setOpenSection(s=>({...s,terms:!s.terms}))} className="w-full min-h-[60px] flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 text-left hover:bg-[var(--ds-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ds-navy)]">
                  <div className="flex min-w-0 items-center gap-3">
                    <FileText className="size-5 shrink-0 text-[var(--ds-navy)]" aria-hidden="true"/>
                    <div className="min-w-0">
                      <span className="block font-semibold">Publishing terms</span>
                      <span className="block text-xs text-[var(--ds-text-muted)]">Copyright, royalties, and responsibilities</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <ChevronDown className={'size-4 text-[var(--ds-text-muted)] transition-transform '+(openSection.terms?'rotate-180':'')}/>
                  </div>
                </button>
                {openSection.terms&&<div className="border-t border-[var(--ds-border-subtle)] px-4 py-4">
                  <div className="mx-auto max-w-[68ch] whitespace-pre-wrap break-words font-serif text-[15px] leading-[1.85] text-[var(--ds-text)]">{review.contract.legalDocument?.text??''}</div>
                </div>}
              </div>

              {/* SECTION 03: CHANGES TO YOUR PLAN */}
              <div className="min-w-0">
                <button type="button" aria-expanded={openSection.planCustom} onClick={()=>setOpenSection(s=>({...s,planCustom:!s.planCustom}))} className="w-full min-h-[60px] flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 text-left hover:bg-[var(--ds-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ds-navy)]">
                  <div className="flex min-w-0 items-center gap-3">
                    <MessageSquare className="size-5 shrink-0 text-[var(--ds-navy)]" aria-hidden="true"/>
                    <div className="min-w-0">
                      <span className="block font-semibold">Changes to your plan</span>
                      <span className="block text-xs text-[var(--ds-text-muted)]">
                        Optional requests and custom services
                        {planThread.length>0?` · ${planThread.length} saved note${planThread.length===1?'':'s'}`:''}
                        {hasUnsentPlanDraft?' · Unsent draft':''}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <ChevronDown className={'size-4 text-[var(--ds-text-muted)] transition-transform '+(openSection.planCustom?'rotate-180':'')}/>
                  </div>
                </button>
                {openSection.planCustom&&<div className="border-t border-[var(--ds-border-subtle)] px-4 py-3.5 space-y-3">
                  <AuthorThreadList entries={planThread}/>
                  {!review.executed&&<div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ds-text-muted)]">
                      <label htmlFor={`canonical-plan-note-${review.agreementId}`} className="font-medium text-[var(--ds-slate)]">Add a note about your plan</label>
                      {hasUnsentPlanDraft&&<span className="font-medium text-[var(--ds-copper-shadow)]">Unsent draft</span>}
                    </div>
                    <textarea id={`canonical-plan-note-${review.agreementId}`} aria-label="Changes to your plan" rows={3} maxLength={1500} className="w-full rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3 text-base sm:text-sm leading-relaxed focus-visible:outline-2 focus-visible:outline-[var(--ds-navy)]" value={planNote} onChange={e=>setPlanNote(e.target.value)} disabled={busy} placeholder={PLAN_CUSTOMIZATION_PLACEHOLDER}/>
                    {typeof api.addCustomizationComment==='function'&&hasUnsentPlanDraft&&<div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-[var(--ds-text-muted)]">Send now as a comment, or include when you click Request changes.</span><Button size="sm" variant="secondary" loading={busy} leadingIcon={<Send size={13}/>} onClick={()=>void postThreadComment('plan')}>Add comment</Button></div>}
                  </div>}
                  {review.executed&&planThread.length===0&&<p className="text-xs text-[var(--ds-text-muted)]">Plan terms locked in signed agreement.</p>}
                </div>}
              </div>

              {/* SECTION 04: CHANGES TO YOUR AGREEMENT */}
              <div className="min-w-0">
                <button type="button" aria-expanded={openSection.agreementCustom} onClick={()=>setOpenSection(s=>({...s,agreementCustom:!s.agreementCustom}))} className="w-full min-h-[60px] flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 text-left hover:bg-[var(--ds-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ds-navy)]">
                  <div className="flex min-w-0 items-center gap-3">
                    <MessageSquare className="size-5 shrink-0 text-[var(--ds-navy)]" aria-hidden="true"/>
                    <div className="min-w-0">
                      <span className="block font-semibold">Changes to your agreement</span>
                      <span className="block text-xs text-[var(--ds-text-muted)]">
                        Discuss any terms with our team
                        {agreementThread.length>0?` · ${agreementThread.length} saved note${agreementThread.length===1?'':'s'}`:''}
                        {hasUnsentAgreementDraft?' · Unsent draft':''}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <ChevronDown className={'size-4 text-[var(--ds-text-muted)] transition-transform '+(openSection.agreementCustom?'rotate-180':'')}/>
                  </div>
                </button>
                {openSection.agreementCustom&&<div className="border-t border-[var(--ds-border-subtle)] px-4 py-3.5 space-y-3">
                  <AuthorThreadList entries={agreementThread}/>
                  {review.authorReview?.note&&agreementThread.length===0&&<p className="text-xs text-[var(--ds-text-muted)]">Last request: {review.authorReview.note}</p>}
                  {!review.executed&&<div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ds-text-muted)]">
                      <label htmlFor={`canonical-terms-note-${review.agreementId}`} className="font-medium text-[var(--ds-slate)]">Add a note about agreement terms</label>
                      {hasUnsentAgreementDraft&&<span className="font-medium text-[var(--ds-copper-shadow)]">Unsent draft</span>}
                    </div>
                    <textarea id={`canonical-terms-note-${review.agreementId}`} aria-label="Changes to your agreement" rows={3} maxLength={1500} className="w-full rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3 text-base sm:text-sm leading-relaxed focus-visible:outline-2 focus-visible:outline-[var(--ds-navy)]" value={note} onChange={e=>setNote(e.target.value)} disabled={busy} placeholder={AGREEMENT_CUSTOMIZATION_PLACEHOLDER}/>
                    {typeof api.addCustomizationComment==='function'&&hasUnsentAgreementDraft&&<div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-[var(--ds-text-muted)]">Send now as a comment, or include when you click Request changes.</span><Button size="sm" variant="secondary" loading={busy} leadingIcon={<Send size={13}/>} onClick={()=>void postThreadComment('agreement')}>Add comment</Button></div>}
                  </div>}
                  {review.executed&&agreementThread.length===0&&<p className="text-xs text-[var(--ds-text-muted)]">Legal terms locked in signed agreement.</p>}
                </div>}
              </div>

              </div>}

              {review.executed&&<div className="rounded-xl border border-[var(--ds-border)] p-4 space-y-3">
                <p role="status" className={'flex items-center gap-2 font-semibold '+(review.progress?.executionVerified?'text-[var(--ds-success-text)]':'text-[var(--ds-text-muted)]')}>{review.progress?.executionVerified?<CheckCircle2 size={20} aria-hidden="true"/>:<Clock size={20} aria-hidden="true"/>}{review.progress?.executionVerified?'Signed by both parties':'Agreement execution requires verification'}</p>
                {review.authorSignature && <p className="text-sm">{review.authorSignature.typedName} · {formatDateTime(review.authorSignature.signedAt)}</p>}
                <div className="flex flex-wrap gap-2">
                  {review.pdfAvailable ? (
                    <Button variant="primary" leadingIcon={<Download size={16}/>} disabled={busy} onClick={()=>void downloadPdf()}>
                      Download Executed Agreement (PDF)
                    </Button>
                  ) : (
                    <Button variant="secondary" leadingIcon={<Download size={16}/>} disabled={busy} onClick={()=>void downloadDraftPdf()}>
                      Download Agreement Copy (PDF)
                    </Button>
                  )}
                  {review.progress?.executionVerified&&onOpenProfile&&<Button variant="secondary" leadingIcon={<UserCheck size={14}/>} onClick={onOpenProfile}>Complete profile</Button>}
                </div>
              </div>}

              {review.executed && review.progress?.executionVerified === true && standalone && <AgreementPaymentSummaryPanel
                key={review.agreementId} load={() => api.getAgreementPaymentSummary(review.agreementId)} sandboxApi={api} />}

              {review.authorSignature&&!review.executed&&<p className="font-medium">Your signature is recorded ({review.authorSignature.typedName}). Awaiting publisher signature.</p>}
              {pendingChanges&&!review.executed&&<p className="text-[var(--ds-text-muted)]">Changes requested. Astralink Publishing will share an updated agreement.</p>}

              {canRequestChanges&&<div className="mx-auto grid w-full max-w-[420px] gap-3 pt-2">
                {canAuthorSign?<Button className="min-h-12" variant="primary" disabled={busy} onClick={()=>{setTypedName(review.contract.authorName??'');setConsent(false);setIncludeVisual(false);setVisualMark('');setSignOpen(true);}}>Review &amp; sign</Button>:<p className="text-sm text-center">You can request changes now. Signing is not available yet.</p>}
                <Button className="min-h-12" variant="secondary" disabled={busy} onClick={()=>setChangeOpen(true)}>Request changes</Button>
                <p className="flex items-center justify-center gap-1.5 text-center text-xs text-[var(--ds-text-muted)]"><LockKeyhole size={13} aria-hidden="true"/> No payment is collected at this step.</p>
              </div>}
          </div>}

          <Dialog open={changeOpen} onOpenChange={open=>{if(!busy)setChangeOpen(open);}} title="Request changes" maxWidth="sm">
            <div className="space-y-3 min-w-0">
              {error&&<p role="alert" className="text-sm text-[var(--ds-danger-text)]">{error}</p>}
              {(
                <label className="block text-sm font-medium text-[var(--ds-text)]">
                  Changes to your plan <span className="font-normal text-[var(--ds-text-muted)]">(optional)</span>
                  <textarea rows={3} maxLength={1500} className="mt-1 block w-full min-w-0 rounded-md border border-[var(--ds-border)] p-2.5 text-base sm:text-sm" value={planNote} onChange={e=>setPlanNote(e.target.value)} disabled={busy}/>
                </label>
              )}
              <label className="block text-sm font-medium text-[var(--ds-text)]">
                Changes to your agreement (optional)
                <textarea rows={4} maxLength={1500} className="mt-1 block w-full min-w-0 rounded-md border border-[var(--ds-border)] p-2.5 text-base sm:text-sm" value={note} onChange={e=>setNote(e.target.value)} disabled={busy} placeholder="Describe the adjustments you would like before signing"/>
              </label>
              <p className="text-xs text-[var(--ds-text-muted)]">Your draft notes will be submitted once and cleared after sending.</p>
              <Button className="min-h-11" variant="primary" loading={busy} disabled={(!note.trim()&&!planNote.trim())||busy} onClick={()=>void requestChanges()}>Send request</Button>
            </div>
          </Dialog>

          {signOpen&&<section aria-labelledby="agreement-sign-heading" className="mx-auto max-w-[520px] rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 sm:p-8 space-y-5 min-w-0">
              <Button variant="ghost" size="sm" disabled={busy} leadingIcon={<ArrowLeft size={16}/>} onClick={()=>setSignOpen(false)}>Back to agreement</Button>
              <div className="space-y-2 text-center">
                <FileSignature size={38} className="mx-auto text-[var(--ds-copper)]" aria-hidden="true"/>
                <h1 id="agreement-sign-heading" tabIndex={-1} ref={signHeadingRef} className="text-2xl font-semibold tracking-tight text-[var(--ds-navy)]">Sign your agreement</h1>
              </div>
              {error&&<p role="alert" className="text-sm text-[var(--ds-danger-text)]">{error}</p>}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ds-border-subtle)] pb-4 text-sm"><div className="min-w-0"><p className="font-semibold break-words">{review.contract.bookTitle}</p><p className="text-[var(--ds-text-muted)]">{review.contract.selectedPlanSnapshot.planName} · Version {review.approvedRevision}</p></div><strong className="text-lg tabular-nums text-[var(--ds-navy)]">{money(review.contract.negotiatedTerms.agreedAmountPaise)}</strong></div>
              <Input label="Full legal name" aria-label="Full legal name" value={typedName} onChange={e=>setTypedName(e.target.value)} maxLength={120} disabled={busy} className="text-base sm:text-[13px]"/>
              <div className="rounded-xl border border-[var(--ds-border-subtle)] p-5 text-center space-y-2"><p className="text-xs text-[var(--ds-text-muted)]">Typed signature preview</p><p className="font-serif text-2xl italic break-words text-[var(--ds-navy)]">{typedName||'Your name'}</p><div className="mx-auto w-3/4 border-b border-[var(--ds-border)]"/></div>
              <label className="flex items-start gap-3 rounded-xl border border-[var(--ds-border)] p-3 text-sm leading-relaxed"><input className="mt-1 size-4 shrink-0 accent-[#0A2A66]" type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/>I have read the approved legal document and commercial schedule. I intend to sign this exact agreement electronically using my authenticated account and typed name.</label>
              <label className="flex min-h-11 items-center gap-3 text-sm"><input className="size-4 shrink-0 accent-[#0A2A66]" type="checkbox" checked={includeVisual} disabled={busy} onChange={e=>{setIncludeVisual(e.target.checked);setVisualMark('');}}/>Draw or upload signature (optional)</label>
              {includeVisual&&<SignaturePadCanvas value={visualMark} onChange={setVisualMark} disabled={busy} label="Author signature appearance"/>}
              <p className="text-xs text-[var(--ds-text-muted)]">Authenticated electronic acceptance, not a certified digital signature or Aadhaar eSign.</p>
              <Button className="min-h-12 w-full" variant="primary" loading={busy} disabled={!canAuthorSign||!consent||typedName.trim().length<2||(includeVisual&&!visualMark)} onClick={()=>void signAgreement()}>Accept &amp; Sign</Button>
          </section>}
        </div>}
      </div>}

      <Dialog open={inviteOpen} onOpenChange={open=>{if(!busy)setInviteOpen(open);}} title="Accept invitation" maxWidth="sm">
        <form className="space-y-3 min-w-0" onSubmit={acceptInvitation}>
          {error&&<p role="alert" className="text-sm text-[var(--ds-danger-text)]">{error}</p>}
          <p className="text-sm text-[var(--ds-text-muted)]">Enter the invitation ID and private code sent to your signed-in email address.</p>
          <Input label="Invitation ID" aria-label="Invitation ID" value={inviteId} onChange={e=>setInviteId(e.target.value)} maxLength={64} disabled={busy} required className="text-base sm:text-[13px]"/>
          <Input label="Invitation code" aria-label="Invitation code" value={inviteCode} onChange={e=>setInviteCode(e.target.value)} maxLength={128} disabled={busy} required className="text-base sm:text-[13px]"/>
          <Button type="submit" className="min-h-11" variant="primary" loading={busy} disabled={!inviteId.trim()||!inviteCode.trim()}>Accept invitation</Button>
        </form>
      </Dialog>
    </div>
  );
}
