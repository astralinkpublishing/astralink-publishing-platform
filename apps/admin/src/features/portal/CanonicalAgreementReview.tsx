import { PublishingTracker } from '../../../../main/src/components/publish/PublishingTracker';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {FormEvent} from 'react';
import {ChevronDown,MessageSquare,Send,UserCheck,Clock,CheckCircle2,Download,ArrowLeft,FileSignature} from 'lucide-react';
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
import AgreementPdfPreview from '../agreements/AgreementPdfPreview';
import type {CanonicalAgreementPdfInput} from '../agreements/agreementPdf';
import BookShelfGrid, {type BookShelfItem} from './components/BookShelfGrid';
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

export default function CanonicalAgreementReview({api,onDashboard,paymentHref,onSignOut,onOpenProfile,onStartNewBook,onAccountLinked,onExecuted,embedded=false,standalone=false,initialAgreementId}:{
  onDashboard?:()=>void;
  paymentHref?:(agreementId:string)=>string;
  initialAgreementId?:string;
  onAccountLinked?:()=>void;
  onExecuted?:(review:AgreementReview)=>void;
  embedded?:boolean;
  api:PublishingOperationsAdapter;onSignOut?:()=>void;onOpenProfile?:()=>void;onStartNewBook?:()=>void;standalone?:boolean;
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
  const [openSection,setOpenSection]=useState({discussion:false});
  const [verifiedBlob,setVerifiedBlob]=useState<Blob|null>(null);
  const [verifiedLoading,setVerifiedLoading]=useState(false);
  const [verifiedError,setVerifiedError]=useState('');
  const requested=useRef(initialAgreementId);
  const generation=useRef(0);
  const signHeadingRef=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(signOpen)signHeadingRef.current?.focus();},[signOpen]);

  useEffect(()=>{
    let cancelled=false;
    if(!review?.executed||!review.pdfAvailable||typeof api.fetchAgreementPdfBlob!=='function'){
      setVerifiedBlob(null);setVerifiedLoading(false);setVerifiedError('');
      return;
    }
    setVerifiedLoading(true);setVerifiedError('');
    void api.fetchAgreementPdfBlob(review.agreementId,review.approvedRevision)
      .then(({blob})=>{if(!cancelled)setVerifiedBlob(blob);})
      .catch(err=>{if(!cancelled)setVerifiedError(err instanceof Error?err.message:'Unable to load executed PDF.');})
      .finally(()=>{if(!cancelled)setVerifiedLoading(false);});
    return ()=>{cancelled=true;};
  },[api,review?.agreementId,review?.approvedRevision,review?.executed,review?.pdfAvailable]);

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
    setOpenSection({discussion:false});setVerifiedBlob(null);setVerifiedError('');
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
      onAccountLinked?.();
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
      if(result.agreement.executed){
        onExecuted?.(result.agreement);
      }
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

  const reviewPdfInput = useMemo<CanonicalAgreementPdfInput | null>(() => {
    if (!review) return null;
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
    return {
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
    };
  }, [review]);

  async function downloadDraftPdf() {
    if(busy||!reviewPdfInput)return;
    setBusy(true);setError('');
    try {
      const { downloadCanonicalAgreementDraftPdf } = await import('../agreements/agreementPdf');
      await downloadCanonicalAgreementDraftPdf(reviewPdfInput);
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
  const totalDiscussionCount=planThread.length+agreementThread.length;

  return (
    <div className={embedded ? "w-full min-w-0 space-y-4" : "mx-auto w-full max-w-[900px] min-w-0 space-y-6"}>
      {!signOpen&&!embedded&&<div className="flex flex-wrap items-center justify-between gap-2">
        {onDashboard && <Button variant="ghost" size="sm" disabled={busy} onClick={onDashboard}>← Back to Dashboard</Button>}
        {selected ? <Button className="min-h-11" size="sm" variant="ghost" disabled={busy} onClick={()=>{setSelected('');setReview(null);setNotice('');setError('');void loadList();}}>Back to agreements</Button> :
        <div className="min-w-0">
          {standalone&&<p className="text-xs font-medium text-[var(--ds-text-muted)]">Astralink Publishing</p>}
          <h1 className="text-[24px] font-bold leading-8 tracking-[-0.02em] text-[#1D1E20]">Agreements</h1>
        </div>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="min-h-11" variant="ghost" disabled={loading||busy} onClick={()=>{if(selected)void openReview(selected);else void loadList();}}>Refresh</Button>
          {onSignOut&&<Button size="sm" variant="ghost" onClick={onSignOut}>Sign out</Button>}
        </div>
      </div>}

      {error&&!inviteOpen&&!signOpen&&!changeOpen&&<div role="alert" className="min-w-0 break-words rounded-lg border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] p-3 text-sm text-[var(--ds-danger-text)]">{error}</div>}
      {notice&&<p role="status" className="text-sm font-medium text-[var(--ds-success-text)] break-words">{notice}</p>}

      {!selected&&<div className="space-y-5 min-w-0">
        {loading&&items.length===0&&requests.length===0?<AstralinkLoader label="Loading agreements" />:<>
          {(items.length>0||waitingRequests.length>0)&&(
            <BookShelfGrid
              ariaLabel="Your publishing agreements"
              onNewBook={onStartNewBook}
              showNewBookTile={Boolean(onStartNewBook)}
              items={[
                ...items.map((item):BookShelfItem=>({
                  id:'review-'+item.agreementId,
                  title:item.bookTitle,
                  authorName:item.planName,
                  planLabel:`${item.planName} · v${item.approvedRevision}`,
                  stepIndex:item.executed?3:1,
                  stepLabels:['Submitted','Sign','Signed'],
                  statusLabel:item.executed?'Signed':'Ready to sign',
                  statusTone:item.executed?'done':'action',
                  badgeLabel:item.executed?'Signed':'Sign',
                  actionLabel:item.executed?'View':'Review & sign',
                  onOpen:()=>void openReview(item.agreementId),
                })),
                ...waitingRequests.map((row):BookShelfItem=>{
                  const isClosed=row.status==='closed';
                  const isComplete=row.status==='completed';
                  const isInvite=row.status==='invitation_required';
                  const isReady=row.status==='ready';
                  const stepIndex:BookShelfItem['stepIndex']=isComplete&&row.progress?.executionVerified
                    ?3
                    :isReady||isInvite||isComplete
                      ?1
                      :0;
                  return {
                    id:'request-'+row.agreementId,
                    title:row.bookTitle,
                    authorName:row.planName,
                    planLabel:row.planName,
                    stepIndex,
                    stepLabels:['Submitted','Sign','Signed'],
                    statusLabel:isComplete&&!row.progress?.executionVerified
                      ?'Verification needed'
                      :REQUEST_STATUS_LABELS[row.status],
                    statusTone:isClosed
                      ?'muted'
                      :isComplete&&row.progress?.executionVerified
                        ?'done'
                        :isInvite||isReady
                          ?'action'
                          :'progress',
                    badgeLabel:isInvite?'Invite':isReady?'Sign':isClosed?'Closed':undefined,
                    actionLabel:isInvite?'Enter code':isReady?'Review & sign':'View',
                    onOpen:()=>{
                      if(isInvite){setInviteOpen(true);return;}
                      if(isComplete||isReady){void openReview(row.agreementId);return;}
                      setNotice(`${row.bookTitle}: ${REQUEST_STATUS_LABELS[row.status]}.`);
                    },
                  };
                }),
              ]}
            />
          )}

          {needsInvitation&&!invitationPending&&<Section title="Enter your invitation code" className="min-w-0">
            <div className="mt-1"><Button size="sm" variant="primary" onClick={()=>setInviteOpen(true)}>Enter invitation code</Button></div>
          </Section>}
          {!needsInvitation&&<div className="pt-1"><Button size="sm" variant="ghost" onClick={()=>setInviteOpen(true)}>Have an invitation code?</Button></div>}
        </>}
      </div>}

      {selected&&<div className="space-y-4 min-w-0">
        {loading&&!review&&<AstralinkLoader label="Loading agreement" />}
        {review&&<div className="space-y-5 min-w-0">
          {!signOpen&&<div className="space-y-5 min-w-0 text-sm">
            {/* Editorial Agreement Header */}
          {!embedded&&<PublishingTracker current="agreement" plan={review.contract.selectedPlanSnapshot.planName}
            signed={review.executed && review.progress?.executionVerified === true}
            detail={review.executed ? undefined : pendingChanges ? 'Changes requested' : review.authorSignature ? 'Awaiting publisher' : undefined}
            download={review.pdfAvailable && <button type="button" disabled={busy} className="min-h-11 text-xs font-semibold underline underline-offset-4" onClick={()=>void downloadPdf()}>Download PDF</button>}
          />}
            {!embedded&&<div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#CE6C2F]">
                  {review.contract.selectedPlanSnapshot.planName} · Version {review.approvedRevision}
                </div>
                <h1 className="text-[26px] leading-tight font-semibold break-words text-[#0A2A66] lg:text-[30px]">
                  {review.contract.bookTitle}
                </h1>
                <p className="text-[13.5px] text-[#53647C] break-words">
                  {review.contract.authorName}
                  {review.publisherSignature ? ` · Signed by Astralink (${review.publisherSignature.typedName})` : ''}
                </p>
              </div>
              <div className="rounded-xl border border-[#DCE5F2] bg-[#F5F8FC] px-4 py-2.5 text-right shrink-0">
                <div className="text-[11px] text-[#53647C]">Agreed total</div>
                <div className="text-[19px] font-semibold tabular-nums text-[#0A2A66]">
                  {money(review.contract.negotiatedTerms.agreedAmountPaise)}
                </div>
              </div>
            </div>}

            {!embedded&&<AgreementMilestones progress={review.progress} status={review.executed?'completed':pendingChanges?'changes_requested':'ready'}/>}

            {/* Post-Execution Confirmation Card */}
            {review.executed&&<div className="rounded-2xl border border-[#B7DFC7] bg-[#ECF8F1] p-4 space-y-2.5">
              <p role="status" className={'flex items-center gap-2 font-semibold '+(review.progress?.executionVerified?'text-[#145B3A]':'text-[var(--ds-text-muted)]')}>
                {review.progress?.executionVerified?<CheckCircle2 size={20} aria-hidden="true"/>:<Clock size={20} aria-hidden="true"/>}
                {review.progress?.executionVerified?'Agreement executed — signed by both parties':'Agreement execution requires verification'}
              </p>
              {review.authorSignature && <p className="text-[13px] text-[#145B3A]/90">{review.authorSignature.typedName} · {formatDateTime(review.authorSignature.signedAt)}</p>}
              <div className="flex flex-wrap gap-2 pt-1">
              {paymentHref && review.progress?.executionVerified === true && <a className="inline-flex min-h-11 items-center rounded-xl bg-[#14213D] px-4 text-sm font-semibold text-white" href={paymentHref(review.agreementId)}>Continue to payment →</a>}
              {review.pdfAvailable ? (!review.progress?.executionVerified &&
                  <Button variant="primary" size="sm" leadingIcon={<Download size={15}/>} disabled={busy} onClick={()=>void downloadPdf()}>
                    Download Executed PDF
                  </Button>
                ) : (
                  <Button variant="secondary" size="sm" leadingIcon={<Download size={15}/>} disabled={busy} onClick={()=>void downloadDraftPdf()}>
                    Download Agreement Copy (PDF)
                  </Button>
                )}
                {review.progress?.executionVerified&&onOpenProfile&&<Button variant="secondary" size="sm" leadingIcon={<UserCheck size={14}/>} onClick={onOpenProfile}>Complete profile</Button>}
              </div>
            </div>}

            {/* Centerpiece Live Agreement PDF Viewer */}
            <AgreementPdfPreview
              pdfInput={review.executed && review.pdfAvailable ? null : reviewPdfInput}
              verifiedBlob={review.executed && review.pdfAvailable ? verifiedBlob : null}
              loadingExternal={review.executed && review.pdfAvailable ? verifiedLoading : false}
              externalError={review.executed && review.pdfAvailable ? verifiedError : ''}
              title={review.executed ? 'Executed Publishing Agreement' : 'Publishing Agreement'}
              subtitle={`${review.contract.selectedPlanSnapshot.planName} · ${review.contract.bookTitle} · Rev ${review.approvedRevision}`}
              statusLabel={
                review.executed
                  ? review.progress?.executionVerified ? 'Executed' : 'Pending verification'
                  : pendingChanges
                    ? 'Changes requested'
                    : review.publisherSignature
                      ? 'Publisher signed · Ready for you'
                      : review.authorSignature
                        ? 'Awaiting publisher'
                        : 'Ready for review'
              }
              statusTone={review.executed ? 'executed' : review.publisherSignature || review.authorSignature ? 'signed' : 'draft'}
              downloading={busy}
              downloadLabel={review.executed && review.pdfAvailable ? 'Download Executed PDF' : 'Download Draft PDF'}
              onDownload={() => void (review.executed && review.pdfAvailable ? downloadPdf() : downloadDraftPdf())}
            />

            {/* Status notes */}
            {review.authorSignature&&!review.executed&&<p className="rounded-xl border border-[#C8D8F0] bg-[#EEF3FB] px-4 py-3 text-[13.5px] font-medium text-[#0A2A66]">Your signature is recorded ({review.authorSignature.typedName}). Awaiting publisher countersignature.</p>}
            {pendingChanges&&!review.executed&&<p className="rounded-xl border border-[#E6C5AE] bg-[#FDF5EF] px-4 py-3 text-[13.5px] text-[#7C3A16]">Changes requested. Astralink Publishing will share an updated agreement PDF shortly.</p>}

            {/* Focused Signing & Action Bar */}
            {canRequestChanges&&<div className="rounded-2xl border border-[#DCE5F2] bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-[14.5px] font-semibold text-[#111827]">
                    {canAuthorSign ? 'Ready to sign your agreement?' : 'Review complete?'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                  <Button className="min-h-11 flex-1 sm:flex-none" variant="secondary" disabled={busy} onClick={()=>setChangeOpen(true)}>
                    Request Changes
                  </Button>
                  {canAuthorSign ? (
                    <Button className="min-h-11 flex-1 sm:flex-none px-6" variant="primary" disabled={busy} onClick={()=>{setTypedName(review.contract.authorName??'');setConsent(false);setIncludeVisual(false);setVisualMark('');setError('');setSignOpen(true);}}>
                      Review &amp; Sign Agreement
                    </Button>
                  ) : (
                    <span className="text-xs text-[var(--ds-text-muted)]">Awaiting publisher signature before you can sign.</span>
                  )}
                </div>
              </div>
            </div>}

            {/* Optional Collapsed Customization Discussion History */}
            {(totalDiscussionCount > 0 || !review.executed) && (
              <section className="overflow-hidden rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-surface)]">
                <button
                  type="button"
                  aria-expanded={openSection.discussion}
                  onClick={()=>setOpenSection(s=>({...s,discussion:!s.discussion}))}
                  className="flex min-h-[50px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--ds-surface-hover)]"
                >
                  <div className="flex items-center gap-2 text-[13.5px] font-medium text-[#0A2A66]">
                    <MessageSquare className="size-4 shrink-0" aria-hidden="true"/>
                    <span>
                      {totalDiscussionCount > 0
                        ? `View customization discussion (${totalDiscussionCount})`
                        : 'Add a note or question for our team'}
                    </span>
                  </div>
                  <ChevronDown className={'size-4 text-[var(--ds-text-muted)] transition-transform '+(openSection.discussion?'rotate-180':'')}/>
                </button>
                {openSection.discussion && (
                  <div className="border-t border-[var(--ds-border-subtle)] px-4 py-4 space-y-4">
                    {planThread.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-[#53647C]">Plan notes</div>
                        <AuthorThreadList entries={planThread}/>
                      </div>
                    )}
                    {agreementThread.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-[#53647C]">Agreement notes</div>
                        <AuthorThreadList entries={agreementThread}/>
                      </div>
                    )}
                    {review.authorReview?.note && agreementThread.length === 0 && (
                      <p className="text-xs text-[var(--ds-text-muted)]">Last request: {review.authorReview.note}</p>
                    )}
                    {!review.executed && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <label htmlFor={`canonical-plan-note-${review.agreementId}`} className="text-xs font-medium text-[var(--ds-slate)]">Note about plan</label>
                          <textarea id={`canonical-plan-note-${review.agreementId}`} aria-label="Changes to your plan" rows={2} maxLength={1500} className="w-full rounded-lg border border-[var(--ds-border)] bg-white p-2.5 text-sm" value={planNote} onChange={e=>setPlanNote(e.target.value)} disabled={busy} placeholder={PLAN_CUSTOMIZATION_PLACEHOLDER}/>
                          {typeof api.addCustomizationComment==='function' && planNote.trim() && (
                            <Button size="sm" variant="secondary" loading={busy} leadingIcon={<Send size={13}/>} onClick={()=>void postThreadComment('plan')}>Send plan note</Button>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          <label htmlFor={`canonical-terms-note-${review.agreementId}`} className="text-xs font-medium text-[var(--ds-slate)]">Note about agreement</label>
                          <textarea id={`canonical-terms-note-${review.agreementId}`} aria-label="Changes to your agreement" rows={2} maxLength={1500} className="w-full rounded-lg border border-[var(--ds-border)] bg-white p-2.5 text-sm" value={note} onChange={e=>setNote(e.target.value)} disabled={busy} placeholder={AGREEMENT_CUSTOMIZATION_PLACEHOLDER}/>
                          {typeof api.addCustomizationComment==='function' && note.trim() && (
                            <Button size="sm" variant="secondary" loading={busy} leadingIcon={<Send size={13}/>} onClick={()=>void postThreadComment('agreement')}>Send agreement note</Button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {review.executed && review.progress?.executionVerified === true && standalone && <AgreementPaymentSummaryPanel
              key={review.agreementId} load={() => api.getAgreementPaymentSummary(review.agreementId)} sandboxApi={api} />}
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
