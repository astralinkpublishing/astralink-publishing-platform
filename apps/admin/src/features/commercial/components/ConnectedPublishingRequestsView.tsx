import { invitationDestination } from '../../../domain/invitationDestination';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Archive, Check, ChevronDown, Download, Eye, MessageSquare, Package, Plus, Phone, Mail, MessageCircle, Scale, Send, SlidersHorizontal } from 'lucide-react';
import { Button, Dialog, EmptyState, Input, Section, Select, Status } from '../../../design-system';
import type { StatusTone } from '../../../design-system';
import {
  PUBLISHING_REQUEST_ALLOWED_TRANSITIONS_V1,
  type AgreementCustomizationCommentV1,
  type ConsultationChannelV1,
  type PaymentScheduleModeV1,
  type PublishingRequestDocumentV1,
  type PublishingRequestStageV1,
} from '../../../backend/contracts.ts';
import { inrToPaise, paiseToInr } from '../money.ts';
import { REGISTRATION_SOURCE_LABELS, type RegistrationSource } from '../types.ts';
import { usePublishingRequestsBackend, type StudioPlan } from '../usePublishingRequestsBackend.ts';
import AgreementStudioDocument from './AgreementStudioDocument';
import AgreementProductionHandoff from './AgreementProductionHandoff';
import AgreementRevisionComparison from './AgreementRevisionComparison';
import {useContext} from 'react';
import {AgreementPreferences, PublisherContext} from '../../agreements/AgreementPreferences';
import type {PublisherAgreementSettings} from '../../agreements/agreementModel';
import {masterDraft} from './agreementDraftTemplate';
import type {CrmAuthorProfileDocumentV1} from '../../../backend/contracts';
import AgreementClauseReview from './AgreementClauseReview';
import type {ClauseDecision} from '../../../backend/contracts';
import {fetchConnectedJson} from '../../../backend/repositories';
import SignaturePadCanvas from '../../agreements/SignaturePadCanvas';
import AgreementPdfPreview from '../../agreements/AgreementPdfPreview';
import type {CanonicalAgreementPdfInput} from '../../agreements/agreementPdf';
import {verifiedAgreementBlob,type SignedAgreementPdf} from '../../../domain/signedAgreementPdf';
import {normalizeSignatureAppearance} from '../../agreements/signatureAppearance';
import AgreementEmailDelivery from './AgreementEmailDelivery';
import AgreementPaymentSummaryPanel from './AgreementPaymentSummaryPanel';
import type {AgreementPaymentSummary} from '../../../backend/publishingOperations';

const STAGE_LABELS: Record<PublishingRequestStageV1, string> = {
  request_received: 'Request received',
  under_review: 'Under review',
  consultation: 'Consultation',
  revised_agreement: 'Revised agreement',
  approved: 'Approved',
  awaiting_signature: 'Awaiting signature',
  verified_execution: 'Verified execution',
  signed: 'Signed',
  awaiting_payment: 'Awaiting payment',
  author_activation: 'Author activation',
  cancelled: 'Cancelled',
  rejected: 'Rejected',
};

const WORKFLOW_STAGES: PublishingRequestStageV1[] = [
  'request_received',
  'under_review',
  'consultation',
  'revised_agreement',
  'approved',
  'awaiting_signature',
  'verified_execution',
  'awaiting_payment',
  'author_activation',
];

const REVIEW_CLICKABLE_STAGES = new Set<PublishingRequestStageV1>([
  'under_review',
  'consultation',
  'revised_agreement',
]);

function stageTone(stage: PublishingRequestStageV1): StatusTone {
  if (stage === 'verified_execution' || stage === 'signed' || stage === 'author_activation') {
    return 'success';
  }
  if (stage === 'approved' || stage === 'revised_agreement' || stage === 'consultation') {
    return 'info';
  }
  if (stage === 'awaiting_signature' || stage === 'awaiting_payment') {
    return 'warning';
  }
  if (stage === 'cancelled' || stage === 'rejected') {
    return 'danger';
  }
  return 'neutral';
}

function formatPaise(paise: number): string {
  const inr = paiseToInr(paise);
  return `₹${inr.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function formatThreadTimestamp(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ConnectedThreadList({
  entries,
  emptyLabel,
}: {
  entries: AgreementCustomizationCommentV1[];
  emptyLabel: string;
}) {
  if (entries.length === 0) {
    return <p className="text-[13px] text-[var(--ds-text-muted)]">{emptyLabel}</p>;
  }
  return (
    <div className="space-y-2.5 min-w-0">
      {entries.map((entry) => {
        const isPublisher = entry.authorRole === 'publisher';
        const kindLabel =
          entry.kind === 'consultation_summary'
            ? `Consultation${entry.channel ? ` · ${entry.channel}` : ''}`
            : entry.kind === 'mutually_agreed_note'
              ? 'Mutually agreed note'
              : isPublisher
                ? 'Publisher reply'
                : 'Author';
        return (
          <div
            key={entry.id}
            className={
              'min-w-0 rounded-[var(--radius-control-lg)] border px-3.5 py-2.5 text-[13px] ' +
              (isPublisher
                ? 'ml-3 sm:ml-5 border-[var(--ds-border)] border-l-2 border-l-[var(--ds-navy)] bg-[var(--ds-surface-subtle)]'
                : 'border-[var(--ds-border-subtle)] bg-[var(--ds-surface)]')
            }
          >
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-semibold text-[var(--ds-text)] break-words">{entry.authorName}</span>
                <span
                  className={
                    'rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] ' +
                    (isPublisher
                      ? 'bg-[var(--ds-navy-soft)] text-[var(--ds-navy)]'
                      : 'bg-[var(--ds-surface-hover)] text-[var(--ds-slate)]')
                  }
                >
                  {kindLabel}
                </span>
                <span className="font-mono text-[10px] text-[var(--ds-text-muted)]">
                  Rev {entry.revision}
                </span>
              </div>
              <span className="tabular-nums text-[var(--ds-text-muted)]">
                {formatThreadTimestamp(entry.at)}
              </span>
            </div>
            <p className="whitespace-pre-wrap break-words leading-relaxed text-[var(--ds-text)]">
              {entry.body}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export interface ConnectedPublishingRequestsViewProps {
  apiBaseUrl: string | null;
  getBearerToken?: () => Promise<string | null>;
  folder?: string;
  defaultActor?: string;
  agreementSettings?: PublisherAgreementSettings;
  onSaveAgreementSettings?: (next: PublisherAgreementSettings) => void | Promise<void>;
}

export default function ConnectedPublishingRequestsView({
  apiBaseUrl,
  getBearerToken,
  folder = '',
  defaultActor = 'Coordinator',
  agreementSettings,
  onSaveAgreementSettings,
}: ConnectedPublishingRequestsViewProps) {
  const backend = usePublishingRequestsBackend({
    enabled: true,
    apiBaseUrl,
    getBearerToken,
  });

  const [selectedId, setSelectedId] = useState('');
  const queue = folder === 'completed' ? 'completed' : folder === 'in-progress' ? 'progress' : 'requests';
  const [showArchive,setShowArchive]=useState(false);
  useEffect(()=>{setShowArchive(false);setSelectedId('');},[folder]);
  const [advancedOpen,setAdvancedOpen]=useState(false);
  const contextPublisher = useContext(PublisherContext);
  const publisher = agreementSettings ?? contextPublisher;
  const [settingsModalTab, setSettingsModalTab] = useState<null | 'annexureB' | 'publisher'>(null);
  const [editing,setEditing]=useState(false);
  const [detailTab, setDetailTab] = useState<'document' | 'terms' | 'plan' | 'notes' | 'history'>('document');
  const [notice, setNotice] = useState('');

  // Dialogs
  const [newOpen, setNewOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [signOpen,setSignOpen]=useState(false);
  const [financeLinkBusy,setFinanceLinkBusy]=useState(false);
  const [financeLink,setFinanceLink]=useState<{requestId:string;items:{id:string;title:string}[];projectId:string|null;truncated:boolean;financeOnly?:boolean;canReserveFinanceProject?:boolean}|null>(null);
  const [financeProject,setFinanceProject]=useState('');
  const [crmLookupBusy,setCrmLookupBusy]=useState(false);
  const [crmLookupNotice,setCrmLookupNotice]=useState('');
  const [deliveryBusy,setDeliveryBusy]=useState(false);
  const [delivery,setDelivery]=useState<{requestId:string;email:string;body:string}|null>(null);
  const portalUrl=String(import.meta.env.VITE_AUTHOR_PORTAL_URL??'').trim();
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [revisionReason, setRevisionReason] = useState('');
  const [closeAction, setCloseAction] = useState<'cancel' | 'reject' | null>(null);
  const [closeReason, setCloseReason] = useState('');
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnNote, setReturnNote] = useState('');
  const [profileConflict, setProfileConflict] = useState(false);

  // Create form
  const [newForm, setNewForm] = useState({
    source: 'offline' as RegistrationSource,
    planId: '',
    authorName: '',
    authorEmail: '',
    authorPhone: '',
    bookTitle: '',
    manuscriptSummary: '',
    coordinatorName: defaultActor,
    customRequirements: '',
  });

  // Keep the request directory current while not editing a selected agreement.
  const requestRefreshRef=useRef(backend.refresh);
  requestRefreshRef.current=backend.refresh;
  useEffect(()=>{
    if(selectedId||newOpen||backend.saving||backend.loading||backend.loadingMore||backend.items.length>20)return;
    const refreshVisible=()=>{if(document.visibilityState==='visible')requestRefreshRef.current();};
    const timer=window.setInterval(refreshVisible,60000);
    window.addEventListener('focus',refreshVisible);
    return()=>{window.clearInterval(timer);window.removeEventListener('focus',refreshVisible);};
  },[selectedId,newOpen,backend.saving,backend.loading,backend.loadingMore,backend.items.length]);

  useEffect(()=>{
    const refresh=()=>{if(!selectedId&&!backend.saving&&!backend.loading)void requestRefreshRef.current();};
    window.addEventListener('agreements:refresh',refresh);
    return ()=>window.removeEventListener('agreements:refresh',refresh);
  },[selectedId,backend.saving,backend.loading]);

  // Active item selection
  const active = useMemo(
    () => backend.items.find((r) => r.id === selectedId) ?? null,
    [backend.items, selectedId],
  );

  useEffect(() => {
    if (active?.id) {
      void backend.loadAudit(active.id);
    }
  }, [active?.id, backend.loadAudit]);

  // Read the canonical binding automatically when opening an executed agreement.
  // Never create a project, schedule or activate access from a read effect.
  useEffect(()=>{
    if(financeLinkBusy||!active?.agreementExecuted||active.executionMethod!=='first_party_electronic_acceptance')return;
    let current=true;
    let running=false;
    const id=active.id;
    const load=async()=>{
      if(running||document.visibilityState==='hidden')return;
      running=true;
      try{
        const result=await fetchConnectedJson<{items:{id:string;title:string}[];projectId:string|null;truncated:boolean;financeOnly?:boolean;canReserveFinanceProject?:boolean}>(apiBaseUrl?.trim().replace(/\/+$/,'')||null,getBearerToken??(async()=>null),'Agreement finance','/api/v1/publishing-requests/'+encodeURIComponent(id)+'/finance-link',{method:'GET'});
        if(current)setFinanceLink({requestId:id,...result});
      }catch{
        // Existing manual refresh remains available for explicit error details.
      }finally{running=false;}
    };
    void load();
    const timer=window.setInterval(()=>void load(),60000);
    const focus=()=>void load();
    window.addEventListener('focus',focus);
    return ()=>{current=false;window.clearInterval(timer);window.removeEventListener('focus',focus);};
  },[active?.id,active?.revision,active?.agreementExecuted,active?.executionMethod,apiBaseUrl,getBearerToken,financeLinkBusy]);

  // Fetch verified executed PDF archive automatically for inline preview.
  useEffect(()=>{
    let current=true;
    if(!active?.agreementExecuted||active.executionMethod!=='first_party_electronic_acceptance'||!active.approvedRevision){
      setExecutedPdfBlob(null);setExecutedPdfLoading(false);setExecutedPdfError('');
      return;
    }
    const id=active.id,rev=active.approvedRevision;
    setExecutedPdfLoading(true);setExecutedPdfError('');
    void fetchConnectedJson<SignedAgreementPdf>(
      apiBaseUrl?.trim().replace(/\/+$/,'')||null,
      getBearerToken??(async()=>null),
      'Agreement archive',
      '/api/v1/publishing-requests/'+encodeURIComponent(id)+'/agreement-pdf/'+rev,
      {method:'GET'},
    )
      .then(async file=>verifiedAgreementBlob(file,id,rev))
      .then(blob=>{if(current)setExecutedPdfBlob(blob);})
      .catch(err=>{if(current)setExecutedPdfError(err instanceof Error?err.message:'Unable to load executed PDF.');})
      .finally(()=>{if(current)setExecutedPdfLoading(false);});
    return ()=>{current=false;};
  },[active?.id,active?.approvedRevision,active?.agreementExecuted,active?.executionMethod,apiBaseUrl,getBearerToken]);

  // Synced edit drafts
  const [draftSyncKey, setDraftSyncKey] = useState('');
  const [editBookTitle, setEditBookTitle] = useState('');
  const [editAuthorPhone, setEditAuthorPhone] = useState('');
  const [editManuscriptSummary, setEditManuscriptSummary] = useState('');
  const [editCustomRequirements, setEditCustomRequirements] = useState('');
  const [assignCoordinator, setAssignCoordinator] = useState('');
  const [assignFollowUp, setAssignFollowUp] = useState('');

  // Plan customization draft
  const [addOnsText, setAddOnsText] = useState('');
  const [discountInr, setDiscountInr] = useState('0');
  const [deliverablesText, setDeliverablesText] = useState('');
  const [includedCopies, setIncludedCopies] = useState('10');
  const [royaltyTerms, setRoyaltyTerms] = useState('');
  const [timeline, setTimeline] = useState('');
  const [scheduleMode, setScheduleMode] = useState<PaymentScheduleModeV1>('full');
  const [scheduleSummary, setScheduleSummary] = useState('');
  const [installmentsText, setInstallmentsText] = useState('');
  const [specialConditions, setSpecialConditions] = useState('');
  const [revisionNote, setRevisionNote] = useState('');
  const [legalText,setLegalText] = useState('');
  const [draftStatus,setDraftStatus]=useState<'saved'|'unsaved'|'saving'|'error'>('saved');
  const [draftError,setDraftError]=useState('');
  const [draftVersion,setDraftVersion]=useState(0);
  const draftBusy=useRef(false);
  const draftContext=useRef('');
  const [studioPlans,setStudioPlans]=useState<StudioPlan[]>([]);
  const [planChoice,setPlanChoice]=useState('');
  const [planReason,setPlanReason]=useState('');
  const [planConfirm,setPlanConfirm]=useState(false);
  const [planError,setPlanError]=useState('');
  const [executionMode,setExecutionMode]=useState<'first_party'|'external'>('first_party');
  const [publisherName,setPublisherName]=useState('');
  const [publisherConsent,setPublisherConsent]=useState(false);
  const [publisherVisual,setPublisherVisual]=useState(false);
  const [publisherMark,setPublisherMark]=useState('');
  const [signingBusy,setSigningBusy]=useState(false);
  const [signError,setSignError]=useState('');
  const [executedPdfBlob,setExecutedPdfBlob]=useState<Blob|null>(null);
  const [executedPdfLoading,setExecutedPdfLoading]=useState(false);
  const [executedPdfError,setExecutedPdfError]=useState('');
  const [customizeOpen,setCustomizeOpen]=useState(false);

  // Inline forms
  const [newChangeSummary, setNewChangeSummary] = useState('');
  const [newChangeNote, setNewChangeNote] = useState('');
  const [consultChannel, setConsultChannel] = useState<ConsultationChannelV1>('Phone');
  const [consultSummary, setConsultSummary] = useState('');
  const [consultFollowUp, setConsultFollowUp] = useState('');
  const [msgVisibility, setMsgVisibility] = useState<'author_visible' | 'internal_only'>('author_visible');
  const [msgBody, setMsgBody] = useState('');

  // Unified Four-Section Agreement Studio state (kept tucked behind Customize toggle by default)
  const [openSections, setOpenSections] = useState({
    plan: false,
    terms: true,
    planCustom: false,
    agreementCustom: false,
  });
  const [planReplyBody, setPlanReplyBody] = useState('');
  const [planReplyKind, setPlanReplyKind] = useState<'reply' | 'consultation_summary'>('reply');
  const [planReplyChannel, setPlanReplyChannel] = useState<'Portal' | 'Phone' | 'WhatsApp' | 'Email'>('Portal');
  const [agreementReplyBody, setAgreementReplyBody] = useState('');
  const [agreementReplyKind, setAgreementReplyKind] = useState<'reply' | 'mutually_agreed_note' | 'consultation_summary'>('reply');
  const [agreementReplyChannel, setAgreementReplyChannel] = useState<'Portal' | 'Phone' | 'WhatsApp' | 'Email'>('Portal');

  if (active && `${active.id}:${active.revision}` !== draftSyncKey) {
    setDraftSyncKey(`${active.id}:${active.revision}`);
    setEditBookTitle(active.bookTitle);
    setEditAuthorPhone(active.authorPhone);
    setEditManuscriptSummary(active.manuscriptSummary);
    setEditCustomRequirements(active.customRequirements);
    setAssignCoordinator(active.coordinatorName);
    setAssignFollowUp(active.followUpDate ?? '');

    const terms = active.agreementTerms;
    setAddOnsText(
      (terms?.additionalServices ?? [])
        .map((s) => `${s.name} | ${paiseToInr(s.pricePaise)}`)
        .join('\n'),
    );
    setDiscountInr(String(paiseToInr(terms?.negotiatedDiscountPaise ?? 0)));
    setDeliverablesText(
      (terms?.customizedDeliverables ?? active.selectedPlanSnapshot.deliverables).join('\n'),
    );
    setIncludedCopies(
      String(terms?.includedAuthorCopies ?? active.selectedPlanSnapshot.includedAuthorCopies),
    );
    setRoyaltyTerms(terms?.royaltyTerms ?? active.selectedPlanSnapshot.royaltyTerms);
    setTimeline(terms?.publishingTimeline ?? active.selectedPlanSnapshot.publishingTimeline);
    setScheduleMode(terms?.flexiblePaymentSchedule?.mode ?? 'full');
    setScheduleSummary(
      terms?.flexiblePaymentSchedule?.summary ?? '100% upon agreement execution',
    );
    setInstallmentsText(
      (terms?.flexiblePaymentSchedule?.installments ?? [])
        .map((row) =>
          [row.label, paiseToInr(row.amountPaise), row.dueDate ?? '', row.trigger]
            .filter((part, idx) => idx < 2 || part !== '')
            .join(' | '),
        )
        .join('\n'),
    );
    setSpecialConditions(terms?.specialConditions ?? '');
    setLegalText(active.approvedLegalText ?? active.legalDraft?.text ?? '');
    setDraftVersion(active.legalDraft?.version??0);setDraftStatus('saved');setDraftError('');
    setPlanChoice('');setPlanReason('');setPlanConfirm(false);setPlanError('');
    setExecutionMode(active.approvedExecutionMode ?? 'first_party');
    setPublisherName(publisher.signatoryName?.trim() || '');setPublisherConsent(false);setPublisherVisual(false);setPublisherMark('');setSignError('');
    setRevisionNote('');
  }

  const masterStart = legalText.search(/^Annexure B · Standard terms · v\d+$/m);
  const fixedTerms = masterStart < 0 ? '' : legalText.slice(masterStart);
  const particulars = masterStart < 0 ? legalText : legalText.slice(0,masterStart).trimEnd();
  const draftKey=active?active.id+':'+active.revision:'';
  draftContext.current=draftKey;
  const editableDraft=Boolean(active&&!active.agreementExecuted&&!active.approvedCanonicalSha256&&['request_received','under_review','consultation','revised_agreement'].includes(active.stage));
  useEffect(()=>{
    if(editing && active && editableDraft && !backend.saving && !backend.loading &&
       draftKey===draftSyncKey && !active.legalDraft && !active.approvedLegalText &&
       !legalText && draftStatus==='saved'){
      setLegalText(masterDraft(active,publisher));
      setDraftStatus('unsaved');
    }
  },[editing,active,editableDraft,backend.saving,backend.loading,draftKey,draftSyncKey,legalText,draftStatus,publisher]);

  const saveDraft=async()=>{
    if(!active||!editableDraft||draftBusy.current||draftStatus!=='unsaved')return;
    if(new TextEncoder().encode(legalText).length>48000){setDraftStatus('error');setDraftError('Legal draft exceeds 48 KB.');return;}
    const key=draftKey;
    draftBusy.current=true;setDraftStatus('saving');setDraftError('');
    try{
      const result=await backend.saveStudioDraft(active.id,{text:legalText,expectedRevision:active.revision,expectedDraftVersion:draftVersion});
      if(draftContext.current===key){setDraftVersion(result.legalDraft?.version??draftVersion);setDraftStatus('saved');}
    }catch(err){if(draftContext.current===key){setDraftStatus('error');setDraftError(err instanceof Error?err.message:'Draft save failed.');}}
    finally{draftBusy.current=false;}
  };
  useEffect(()=>{
    if(!editableDraft||draftStatus!=='unsaved'||backend.saving||backend.loading)return;
    const timer=window.setTimeout(()=>void saveDraft(),1200);
    return ()=>window.clearTimeout(timer);
  },[editableDraft,draftStatus,legalText,draftVersion,draftKey,backend.saving,backend.loading]);
  useEffect(()=>{
    if(draftStatus==='saved')return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[draftStatus]);
  useEffect(()=>{
    if(!backend.configured)return;
    let cancelled=false;
    void backend.listStudioPlans().then(result=>{if(!cancelled)setStudioPlans(result.plans);}).catch(err=>{if(!cancelled)setPlanError(err instanceof Error?err.message:'Plan catalog unavailable.');});
    return ()=>{cancelled=true;};
  },[backend.configured,backend.listStudioPlans]);

  if (!backend.configured) {
    return (
      <Section title="Publishing requests">
        <EmptyState
          title="Service not connected"
          description="Requests and agreements are unavailable. Contact the administrator."
        />
      </Section>
    );
  }

  const isTerminal = Boolean(
    active &&
      (active.stage === 'cancelled' ||
        active.stage === 'rejected' ||
        active.stage === 'author_activation'),
  );
  const termsLocked = Boolean(active?.agreementExecuted || isTerminal || active?.approvedCanonicalSha256);
  const allowedTransitions = active ? PUBLISHING_REQUEST_ALLOWED_TRANSITIONS_V1[active.stage] : [];
  const auditEvents = active ? (backend.auditByRequestId[active.id] ?? []) : [];
  const pendingClauses=(active?.clauseProposals??[]).filter(item=>item.status==='pending');

  async function lookupAuthor(){
    if(crmLookupBusy||!newForm.authorEmail.trim())return;
    const email=newForm.authorEmail.trim().toLowerCase();setCrmLookupBusy(true);setCrmLookupNotice('');
    try{
      const result=await fetchConnectedJson<{items:CrmAuthorProfileDocumentV1[]}>(apiBaseUrl?.trim().replace(/\/+$/,'')||null,getBearerToken??(async()=>null),'CRM','/api/v1/crm/authors?limit=20&search='+encodeURIComponent(email),{method:'GET'});
      const matches=result.items.filter(a=>a.email.trim().toLowerCase()===email);
      if(matches.length!==1){setCrmLookupNotice(matches.length?'Multiple profiles found. Review CRM.':'No matching CRM author. Enter details for a new author.');return;}
      const match=matches[0];
      setNewForm(form=>form.authorEmail.trim().toLowerCase()===email?{...form,authorName:match.name,authorPhone:match.phone||match.whatsapp||form.authorPhone}:form);
      setCrmLookupNotice('Existing author details loaded.');
    }catch(err){setCrmLookupNotice(err instanceof Error?err.message:'Unable to look up author.');}
    finally{setCrmLookupBusy(false);}
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setNotice('');
    try {
      const created = await backend.createRequest({
        source: newForm.source,
        planId: newForm.planId,
        authorName: newForm.authorName,
        authorEmail: newForm.authorEmail,
        authorPhone: newForm.authorPhone,
        bookTitle: newForm.bookTitle,
        manuscriptSummary: newForm.manuscriptSummary,
        coordinatorName: newForm.coordinatorName,
        customRequirements: newForm.customRequirements,
      });
      setSelectedId(created.id);
      setEditing(false);setCrmLookupNotice('');setAdvancedOpen(false);setDetailTab('document');
      setNewOpen(false);
      setNewForm({
        source: 'offline',
        planId: '',
        authorName: '',
        authorEmail: '',
        authorPhone: '',
        bookTitle: '',
        manuscriptSummary: '',
        coordinatorName: defaultActor,
        customRequirements: '',
      });
      setNotice(`Created ${created.id}.`);
    } catch {
      // Error surfaced via backend.error
    }
  }

  async function handleSaveDetails(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    setNotice('');
    try {
      await backend.updateDetails(active.id, {
        expectedRevision: active.revision,
        bookTitle: editBookTitle,
        authorPhone: editAuthorPhone,
        manuscriptSummary: editManuscriptSummary,
        customRequirements: editCustomRequirements,
      });
      setNotice('Request details saved.');
    } catch {
      // Error surfaced via backend.error
    }
  }

  async function handleSaveAssignment(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    setNotice('');
    try {
      await backend.updateReview(active.id, {
        expectedRevision: active.revision,
        coordinatorName: assignCoordinator,
        followUpDate: assignFollowUp || null,
      });
      setNotice('Assignment updated.');
    } catch {
      // Error surfaced via backend.error
    }
  }

  async function handleAddChange(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    setNotice('');
    try {
      await backend.updateDetails(active.id, {
        expectedRevision: active.revision,
        addRequestedChange: { summary: newChangeSummary, decisionNote: newChangeNote },
      });
      setNewChangeSummary('');
      setNewChangeNote('');
      setNotice('Requested change added.');
    } catch {
      // Error surfaced via backend.error
    }
  }

  async function handleDecideChange(changeId: string, status: 'accepted' | 'rejected', note: string) {
    if (!active) return;
    setNotice('');
    try {
      await backend.updateReview(active.id, {
        expectedRevision: active.revision,
        requestedChangeDecisions: [{ changeId, status, decisionNote: note }],
      });
      setNotice(status === 'accepted' ? 'Change accepted.' : 'Change rejected.');
    } catch {
      // Error surfaced via backend.error
    }
  }

  async function handleSaveAgreement(e: FormEvent) {
    e.preventDefault();
    if (!active||draftStatus!=='saved'||draftBusy.current) return;
    setNotice('');
    backend.setError('');
    try {
      const additionalServices = addOnsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, idx) => {
          const [namePart, pricePart] = line.split('|').map((p) => p.trim());
          return {
            id: `SVC-${String(idx + 1).padStart(2, '0')}`,
            name: namePart || `Service ${idx + 1}`,
            pricePaise: inrToPaise(Number(pricePart), `Service #${idx + 1} price`),
          };
        });

      const installments = installmentsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, idx) => {
          const [labelPart, amountPart, duePart, triggerPart] = line
            .split('|')
            .map((p) => p.trim());
          return {
            id: `INST-${String(idx + 1).padStart(2, '0')}`,
            label: labelPart || `Installment ${idx + 1}`,
            amountPaise: inrToPaise(Number(amountPart), `Installment #${idx + 1} amount`),
            dueDate: duePart || null,
            trigger: triggerPart || '',
          };
        });

      const deliverables = deliverablesText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      await backend.customizeAgreement(active.id, {
        expectedRevision: active.revision,
        additionalServices,
        negotiatedDiscountPaise: inrToPaise(Number(discountInr || '0'), 'Discount'),
        customizedDeliverables:
          deliverables.length > 0 ? deliverables : active.selectedPlanSnapshot.deliverables,
        includedAuthorCopies: Number(includedCopies || '0'),
        royaltyTerms,
        publishingTimeline: timeline,
        specialConditions,
        flexiblePaymentSchedule: {
          mode: scheduleMode,
          summary: scheduleSummary,
          installments,
        },
        revisionSummary: revisionNote || 'Updated agreement terms.',
        actorName: defaultActor,
      });
      setRevisionNote('');
      setNotice('Agreement revision saved.');
    } catch (err) {
      if (err instanceof Error && !backend.error) {
        backend.setError(err.message);
      }
    }
  }

  async function connectFinance(confirm=false,reserve=false){
    if(!active?.agreementExecuted||financeLinkBusy)return;
    const id=active.id;
    setFinanceLinkBusy(true);backend.setError('');
    try{
      const base=apiBaseUrl?.trim().replace(/\/+$/,'')||null,token=getBearerToken??(async()=>null),path='/api/v1/publishing-requests/'+encodeURIComponent(id)+'/finance-link';
      if(reserve){
        const result=await fetchConnectedJson<{projectId:string;financeOnly:boolean}>(base,token,'Agreement finance',path.replace('/finance-link','/reserve-finance-project'),{method:'POST',body:JSON.stringify({expectedRevision:active.revision})});
        setFinanceLink(prev=>prev?.requestId===id?{...prev,projectId:result.projectId,financeOnly:result.financeOnly,canReserveFinanceProject:false}:prev);
        setNotice('Payment project prepared. Author workspace and production remain inactive.');
      }else if(confirm){
        if(!financeProject||financeLink?.requestId!==id)return;
        const result=await fetchConnectedJson<{projectId:string}>(base,token,'Agreement finance',path,{method:'POST',body:JSON.stringify({projectId:financeProject,expectedRevision:active.revision})});
        setFinanceLink(prev=>prev?.requestId===id?{...prev,projectId:result.projectId}:prev);
        setNotice('Agreement linked to project finance. Payment is not marked as received.');
      }else{
        const result=await fetchConnectedJson<{items:{id:string;title:string}[];projectId:string|null;truncated:boolean;financeOnly?:boolean;canReserveFinanceProject?:boolean}>(base,token,'Agreement finance',path,{method:'GET'});
        setFinanceLink({requestId:id,...result});setFinanceProject('');
      }
    }catch(err){backend.setError(err instanceof Error?err.message:'Unable to link project finance.');}finally{setFinanceLinkBusy(false);}
  }

  async function prepareDelivery(){
    if(!active||!active.authorId||!active.firstPartyPublisherSignature||active.agreementExecuted||deliveryBusy)return;
    const url=invitationDestination(portalUrl,import.meta.env.BASE_URL,apiBaseUrl,window.location.origin);
    if(!url){backend.setError('Set the approved HTTPS Author Portal URL in deployment configuration before sharing invitations.');return;}
    setDeliveryBusy(true);backend.setError('');setDelivery(null);
    try{
      const base=apiBaseUrl?.trim().replace(/\/+$/,'')||null,token=getBearerToken??(async()=>null);
      const overview=await fetchConnectedJson<{account?:{status?:string;identityProofMethod?:string;verifiedEmail?:string;linkedPublishingRequestIds?:string[]}|null;mapping?:{identityProofMethod?:string}|null}>(base,token,'Author account','/api/v1/author-accounts/'+encodeURIComponent(active.authorId),{method:'GET'});
      let instructions='Open '+url+' and sign in with your verified email address. Open My Agreement to review and sign.';
      const account=overview.account;
      if(account&&['suspended','revoked'].includes(account.status??''))throw Error('Author account is suspended or revoked. Contact an administrator.');
      if(account?.identityProofMethod==='invitation_acceptance'&&['linked','active'].includes(account.status??'')){
        if(account.verifiedEmail!==active.authorEmail||!account.linkedPublishingRequestIds?.includes(active.id))throw Error('The verified author account is not linked to this agreement. Resolve the account link before sharing.');
        // Already linked: never issue an unnecessary new token.
      }else{
        const result=await fetchConnectedJson<{invitation:{id:string;expiresAt:string};invitationToken:string|null}>(base,token,'Author invitation','/api/v1/author-accounts/'+encodeURIComponent(active.authorId)+'/invitations',{method:'POST',headers:{'idempotency-key':crypto.randomUUID()},body:JSON.stringify({invitedEmail:active.authorEmail,expiresInHours:72,note:'Publishing agreement review'})});
        if(!result.invitationToken)throw Error('No fresh invitation token was returned. Create a new invitation.');
        instructions+='\n\nAccept your secure invitation using these details:\nInvitation ID: '+result.invitation.id+'\nInvitation token: '+result.invitationToken+'\nExpires: '+result.invitation.expiresAt+'\nKeep this token private.';
      }
      setDelivery({requestId:active.id,email:active.authorEmail,body:'Hello '+active.authorName+',\n\nYour publishing agreement for '+active.bookTitle+' has been signed by Astralink Publishing and is ready for your review.\n\n'+instructions+'\n\nAstralink Publishing'});
    }catch(err){backend.setError(err instanceof Error?err.message:'Unable to prepare invitation.');}
    finally{setDeliveryBusy(false);}
  }

  const savedRasterSignature = /^data:image\/(?:png|jpeg|jpg);base64,/i.test(
    publisher.adminSignatureDataUrl?.trim() ?? '',
  )
    ? publisher.adminSignatureDataUrl.trim()
    : '';

  function openSignDialog(){
    setSignError('');
    backend.setError('');
    setProfileConflict(false);
    setPublisherName(publisher.signatoryName?.trim() || defaultActor || '');
    setPublisherConsent(false);
    setPublisherVisual(false);
    setPublisherMark('');
    setSignOpen(true);
  }

  async function linkAuthorFromSignDialog(syncNameToExistingProfile = false){
    if(!active || backend.saving || signingBusy) return;
    setSigningBusy(true);
    setSignError('');
    backend.setError('');
    try{
      let current = active;
      if(current.stage==='request_received'||current.stage==='under_review'){
        current = await backend.updateReview(current.id,{expectedRevision:current.revision,stage:'consultation'});
      }
      current = await backend.prepareStudioAuthor(
        current.id,
        current.revision,
        syncNameToExistingProfile ? {syncNameToExistingProfile:true} : undefined,
      );
      setProfileConflict(false);
      setNotice(
        syncNameToExistingProfile
          ? `Author profile synced (${current.authorName}). You can now sign.`
          : 'Author CRM profile linked. You can now sign.',
      );
    }catch(err){
      const msg = err instanceof Error ? err.message : 'Unable to link author CRM profile.';
      setSignError(msg);
      if(msg.includes('Existing author name or email differs')) setProfileConflict(true);
    }finally{
      setSigningBusy(false);
    }
  }

  async function handleSignAndShare(){
    if(!active || signingBusy || backend.saving) return;
    if(!active.authorId){
      setSignError('Link this request to the author CRM profile before signing.');
      return;
    }
    if(editableDraft && draftStatus!=='saved'){
      setSignError('Save the legal draft before signing.');
      return;
    }
    const effectiveLegalText = legalText.trim() || active.approvedLegalText?.trim() || '';
    if(effectiveLegalText.length < 40){
      setSignError('Add the full agreement document before signing.');
      return;
    }
    if(/\[REVIEW:/i.test(effectiveLegalText)){
      setSignError('Replace all [REVIEW: ...] placeholders in the agreement document before signing.');
      return;
    }
    if(publisherName.trim().length < 2){
      setSignError('Enter the authorized publisher signatory name (at least 2 characters).');
      return;
    }
    if(!publisherConsent){
      setSignError('Confirm the publisher authorization checkbox before signing.');
      return;
    }
    if(publisherVisual && !publisherMark){
      setSignError('Draw or upload a signature image, or uncheck the optional signature box.');
      return;
    }
    setSigningBusy(true);setSignError('');backend.setError('');setNotice('');
    try{
      const appearance=publisherVisual?await normalizeSignatureAppearance(publisherMark):null;
      await backend.approveAgreement(active.id,{expectedRevision:active.revision,sendForSignature:true,executionMode:'first_party',legalText:effectiveLegalText,expectedDraftVersion:draftVersion,actorName:defaultActor,
        publisherSignature:{typedName:publisherName.trim(),consent:true,consentVersion:'1.0.0',appearance}});
      setSignOpen(false);setEditing(false);setSignError('');setNotice('Signed and ready for the linked author. Email has not been sent automatically.');
    }catch(err){
      const msg=err instanceof Error?err.message:'Unable to sign agreement.';
      setSignError(msg);
      backend.setError(msg);
    }finally{setSigningBusy(false);}
  }

  async function handleApprove(sendForSignature: boolean) {
    if (!active || draftStatus!=='saved' || draftBusy.current) return;
    setNotice('');
    try {
      await backend.approveAgreement(active.id, {
        expectedRevision: active.revision,
        sendForSignature,
        legalText: legalText.trim() || undefined,
        expectedDraftVersion:draftVersion,
        executionMode,
        actorName: defaultActor,
      });
      setNotice(sendForSignature ? 'Sent for signature.' : 'Agreement revision approved.');
    } catch {
      // Error surfaced via backend.error
    }
  }

  async function resolveClauses(decisions:ClauseDecision[]){
    if(!active||!active.approvedRevision||!active.approvedCanonicalSha256||backend.saving)return;
    setNotice('');
    try{
      await backend.resolveStudioClauses(active.id,{expectedRevision:active.revision,expectedDraftVersion:draftVersion,approvedRevision:active.approvedRevision,
        approvedCanonicalSha256:active.approvedCanonicalSha256,decisions});
      setDetailTab('document');setEditing(true);setAdvancedOpen(false);setNotice('Requested changes saved. Review the updated agreement.');
    }catch{/* backend error shown */}
  }
  async function handlePlanSwitch(){
    if(!active||!editableDraft||draftStatus!=='saved'||backend.saving)return;
    const plan=studioPlans.find(item=>item.planId===planChoice);
    if(!plan||!planConfirm||planReason.trim().length<5)return;
    setNotice('');setPlanError('');
    try{
      await backend.switchStudioPlan(active.id,{planId:plan.planId,planVersion:plan.version,expectedRevision:active.revision,
        expectedDraftVersion:draftVersion,confirmReset:true,reason:planReason.trim()});
      setNotice('Plan switched. Review the new commercial terms and legal document.');
    }catch(err){setPlanError(err instanceof Error?err.message:'Plan switch failed.');}
  }

  async function handleCountersign(){
    if(!active||signingBusy)return;
    if(publisherName.trim().length<2){
      setSignError('Enter the authorized signatory full name (at least 2 characters).');
      return;
    }
    if(!publisherConsent){
      setSignError('Confirm the publisher countersignature checkbox before signing.');
      return;
    }
    if(publisherVisual&&!publisherMark){
      setSignError('Draw or upload a signature image, or uncheck the optional signature box.');
      return;
    }
    setSigningBusy(true);setSignError('');backend.setError('');setNotice('');
    try{
      const appearance=publisherVisual?await normalizeSignatureAppearance(publisherMark):null;
      await fetchConnectedJson(apiBaseUrl?.trim().replace(/\/+$/,'')||null,getBearerToken??(async()=>null),'Agreement signing',
        '/api/v1/publishing-requests/'+encodeURIComponent(active.id)+'/publisher-signature',{
          method:'POST',body:JSON.stringify({expectedRevision:active.revision,approvedRevision:active.approvedRevision,
            approvedCanonicalSha256:active.approvedCanonicalSha256,typedName:publisherName.trim(),consent:publisherConsent,consentVersion:'1.0.0',appearance}),
        });
      setNotice('Both electronic signatures and the private PDF archive are recorded.');backend.refresh();
      setPublisherConsent(false);setPublisherName(publisher.signatoryName?.trim() || '');setPublisherVisual(false);setPublisherMark('');setSignError('');
    }catch(err){
      const msg=err instanceof Error?err.message:'Unable to countersign.';
      setSignError(msg);
      backend.setError(msg);
    }
    finally{setSigningBusy(false);}
  }

  async function handleDownloadExecutedPdf(){
    if(!active||signingBusy)return;
    setSigningBusy(true);backend.setError('');
    try{
      const file=await fetchConnectedJson<{name:string;base64:string}>(apiBaseUrl?.trim().replace(/\/+$/,'')||null,getBearerToken??(async()=>null),'Agreement archive',
        '/api/v1/publishing-requests/'+encodeURIComponent(active.id)+'/agreement-pdf/'+active.approvedRevision,{method:'GET'});
      const bytes=Uint8Array.from(atob(file.base64),ch=>ch.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
      const link=document.createElement('a');link.href=url;link.download=file.name;link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(err){backend.setError(err instanceof Error?err.message:'Unable to download archive.');}
    finally{setSigningBusy(false);}
  }

  const adminPdfInput = useMemo<CanonicalAgreementPdfInput | null>(() => {
    if (!active) return null;
    const plan = active.selectedPlanSnapshot;
    const t = active.agreementTerms;
    const variations: Array<[string, string]> = [];
    if (t?.negotiatedDiscountPaise) {
      variations.push(['Negotiated Discount', `INR ${(t.negotiatedDiscountPaise / 100).toFixed(2)}`]);
    }
    for (const svc of t?.additionalServices ?? []) {
      variations.push(['Additional Service', `${svc.name} · INR ${(svc.pricePaise / 100).toFixed(2)}`]);
    }
    for (const item of active.requestedChanges ?? []) {
      if (item.status === 'accepted') {
        variations.push(['Approved Change', [item.summary, item.decisionNote].filter(Boolean).join(' · ')]);
      }
    }
    const docText = (editableDraft ? legalText : active.approvedLegalText || legalText) || masterDraft(active, publisher);
    return {
      agreementId: active.id,
      revision: active.approvedRevision || active.revision || 1,
      bookTitle: active.bookTitle,
      authorName: active.authorName,
      authorEmail: active.authorEmail,
      penName: active.penName,
      billingAddress: active.billingAddress,
      planName: plan.planName,
      basePricePaise: plan.basePricePaise,
      agreedAmountPaise: active.agreedTotalPaise,
      includedAuthorCopies: t?.includedAuthorCopies ?? plan.includedAuthorCopies,
      royaltyTerms: t?.royaltyTerms ?? plan.royaltyTerms,
      publishingTimeline: t?.publishingTimeline ?? plan.publishingTimeline,
      paymentScheduleSummary: t?.flexiblePaymentSchedule?.summary,
      installments: t?.flexiblePaymentSchedule?.installments,
      includedServices: plan.includedServices,
      deliverables: t?.customizedDeliverables?.length ? t.customizedDeliverables : plan.deliverables,
      customRequirements: active.customRequirements,
      specialConditions: t?.specialConditions,
      variations,
      legalText: docText,
      executed: Boolean(active.agreementExecuted),
      publisherSignature: active.firstPartyPublisherSignature
        ? {
            typedName: active.firstPartyPublisherSignature.typedName,
            signedAt: active.firstPartyPublisherSignature.signedAt,
          }
        : null,
      authorSignature: active.firstPartyAuthorSignature
        ? {
            typedName: active.firstPartyAuthorSignature.typedName,
            signedAt: active.firstPartyAuthorSignature.signedAt,
          }
        : null,
      settings: publisher,
    };
  }, [active, editableDraft, legalText, publisher]);

  async function handleDownloadDraftPdf(){
    if(!adminPdfInput||signingBusy)return;
    setSigningBusy(true);backend.setError('');
    try{
      const { downloadCanonicalAgreementDraftPdf } = await import('../../agreements/agreementPdf');
      await downloadCanonicalAgreementDraftPdf(adminPdfInput);
    }catch(err){backend.setError(err instanceof Error?err.message:'Unable to generate draft PDF.');}
    finally{setSigningBusy(false);}
  }

  async function handleOpenRevision(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    setNotice('');
    try {
      await backend.openRevision(active.id, {
        expectedRevision: active.revision,
        reason: revisionReason,
        actorName: defaultActor,
      });
      setRevisionReason('');
      setRevisionOpen(false);
      setEditing(true);setAdvancedOpen(false);setNotice('Agreement ready to edit.');
    } catch {
      // Error surfaced via backend.error
    }
  }

  async function handleAddConsultation(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    setNotice('');
    try {
      await backend.addConsultation(active.id, {
        expectedRevision: active.revision,
        channel: consultChannel,
        summary: consultSummary,
        followUpDate: consultFollowUp || null,
        coordinator: active.coordinatorName || defaultActor,
      });
      setConsultSummary('');
      setConsultFollowUp('');
      setNotice('Consultation logged.');
    } catch {
      // Error surfaced via backend.error
    }
  }

  async function handleAddMessage(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    setNotice('');
    try {
      await backend.addMessage(active.id, {
        expectedRevision: active.revision,
        visibility: msgVisibility,
        body: msgBody,
        sender: defaultActor,
      });
      setMsgBody('');
      setNotice(msgVisibility === 'author_visible' ? 'Response sent.' : 'Internal note saved.');
    } catch {
      // Error surfaced via backend.error
    }
  }

  async function handleAddCustomizationReply(e: FormEvent, thread: 'plan' | 'agreement') {
    e.preventDefault();
    if (!active || backend.saving) return;
    const body = (thread === 'plan' ? planReplyBody : agreementReplyBody).trim();
    if (!body) return;
    setNotice('');
    try {
      await backend.addCustomizationComment(active.id, {
        expectedRevision: active.revision,
        thread,
        body,
        kind: thread === 'plan' ? planReplyKind : agreementReplyKind,
        channel: thread === 'plan' ? planReplyChannel : agreementReplyChannel,
        actorName: defaultActor,
      });
      if (thread === 'plan') {
        setPlanReplyBody('');
      } else {
        setAgreementReplyBody('');
      }
      setNotice(
        thread === 'plan'
          ? 'Plan customization reply saved.'
          : 'Agreement customization reply saved.',
      );
    } catch {
      // Error surfaced via backend.error
    }
  }

  async function handleCloseRequest(e: FormEvent) {
    e.preventDefault();
    if (!active || !closeAction) return;
    setNotice('');
    try {
      await backend.cancelOrReject(active.id, {
        expectedRevision: active.revision,
        action: closeAction,
        reason: closeReason,
        actorName: defaultActor,
      });
      setCloseReason('');
      setCloseAction(null);
      setNotice(closeAction === 'cancel' ? 'Request cancelled.' : 'Request rejected.');
    } catch {
      // Error surfaced via backend.error
    }
  }

  const isArchivedRow=(row:PublishingRequestDocumentV1)=>row.stage==='cancelled'||row.stage==='rejected';
  const category=(row:PublishingRequestDocumentV1):'requests'|'progress'|'completed' =>
    row.agreementExecuted||row.stage==='author_activation'?'completed':
    row.stage==='request_received'?'requests':'progress';
  const friendlyStatus=(row:PublishingRequestDocumentV1)=>row.agreementExecuted?'Signed by both parties':
    row.stage==='cancelled'?'Cancelled':row.stage==='rejected'?'Closed':
    ((row.clauseProposals??[]).some(item=>item.status==='pending')||row.authorAgreementReview?.decision==='changes_requested')?'Changes requested':
    row.firstPartyAuthorSignature?'Publisher signature needed':
    row.stage==='awaiting_signature'?'Waiting for author':row.stage==='request_received'?'New request':'Preparing agreement';
  const archivedCount=backend.items.filter(isArchivedRow).length;
  const directoryRows=backend.items.filter(row=>showArchive?isArchivedRow(row):(!isArchivedRow(row)&&category(row)===queue));
  const selectRequest=(row:PublishingRequestDocumentV1)=>{
    if(draftStatus!=='saved'&&row.id!==active?.id)return;
    setSelectedId(row.id);setNotice('');backend.setError('');setDetailTab('document');
    setAdvancedOpen(false);setEditing(false);setProfileConflict(false);setCustomizeOpen(false);
  };
  const returnToDirectory=()=>{
    if(draftStatus!=='saved'||backend.saving||signingBusy||deliveryBusy||financeLinkBusy)return;
    setSelectedId('');setEditing(false);setAdvancedOpen(false);setDelivery(null);setFinanceLink(null);setProfileConflict(false);setCustomizeOpen(false);
  };
  const prepareAgreement=async()=>{
    if(!active||backend.saving||!editableDraft)return;
    setProfileConflict(false);
    try{
      let current=active;
      if(current.stage==='request_received'||current.stage==='under_review'){
        current=await backend.updateReview(current.id,{expectedRevision:current.revision,stage:'consultation'});
      }
      current=await backend.prepareStudioAuthor(current.id,current.revision);
      setEditing(true);setDetailTab('document');setOpenSections(s=>({...s,terms:true}));setCustomizeOpen(true);
    }catch(err){
      const msg=err instanceof Error?err.message:'';
      if(msg.includes('Existing author name or email differs'))setProfileConflict(true);
    }
  };
  const handleSyncProfileAndPrepare=async()=>{
    if(!active||backend.saving||!editableDraft)return;
    setNotice('');
    try{
      let current=active;
      if(current.stage==='request_received'||current.stage==='under_review'){
        current=await backend.updateReview(current.id,{expectedRevision:current.revision,stage:'consultation'});
      }
      current=await backend.prepareStudioAuthor(current.id,current.revision,{syncNameToExistingProfile:true});
      setProfileConflict(false);
      setEditing(true);setDetailTab('document');setOpenSections(s=>({...s,terms:true}));setCustomizeOpen(true);
      setNotice(`Author name synced to existing CRM profile (${current.authorName}).`);
    }catch{/* backend reports error */}
  };
  async function handleReturnToAuthor(e:FormEvent){
    e.preventDefault();
    if(!active||backend.saving)return;
    setNotice('');
    try{
      await backend.returnToAuthor(active.id,{
        expectedRevision:active.revision,
        note:returnNote.trim(),
        actorName:defaultActor,
      });
      setReturnNote('');
      setReturnOpen(false);
      setProfileConflict(false);
      setEditing(false);
      setNotice('Suggestions sent back to author.');
    }catch{/* backend reports error */}
  }
  const hasProfileConflict=Boolean(
    active &&
      !active.agreementExecuted &&
      (profileConflict || backend.error.includes('Existing author name or email differs')),
  );
  const hasReviewMarker = /\[REVIEW:/i.test(legalText);
  const hasLicencePlaceholder = /\[REVIEW:\s*Confirm licence scope\]/i.test(legalText);
  const signBlockReason = !active || !editableDraft
    ? ''
    : draftStatus === 'saving'
      ? 'Saving draft…'
      : draftStatus === 'unsaved'
        ? 'Save your draft changes before signing.'
        : draftStatus === 'error'
          ? 'Draft failed to save. Click Retry save before signing.'
          : hasReviewMarker
            ? 'Replace the [REVIEW: ...] placeholder in the agreement document above before signing.'
            : (Boolean(fixedTerms) && !particulars.trim()) || legalText.trim().length < 100
              ? 'Add the agreement particulars (at least 100 characters) before signing.'
              : !allowedTransitions.includes('awaiting_signature')
                ? 'Complete consultation or agreement revision before sending for signature.'
                : '';
  const signModalDisabledReason = !publisherName.trim() || publisherName.trim().length < 2
    ? 'Enter the authorized signatory name.'
    : !publisherConsent
      ? 'Confirm the authorization checkbox above.'
      : publisherVisual && !publisherMark
        ? 'Draw or upload your signature, or uncheck the optional signature box.'
        : '';
  const termsForPreview=active?.agreementTerms;
  const originalPlan=active?.selectedPlanSnapshot;
  const previewChanges=termsForPreview && originalPlan ? [
    termsForPreview.negotiatedDiscountPaise ? 'Discount: '+formatPaise(termsForPreview.negotiatedDiscountPaise) : '',
    ...(termsForPreview.additionalServices??[]).map(item=>item.name+' · '+formatPaise(item.pricePaise)),
    ...(['includedAuthorCopies','royaltyTerms','publishingTimeline'] as const).map((key,i)=>
      termsForPreview[key]!=null && termsForPreview[key]!==originalPlan[key] ?
        ['Author copies','Royalty','Timeline'][i]+': '+termsForPreview[key] : ''),
    termsForPreview.customizedDeliverables?.length && JSON.stringify(termsForPreview.customizedDeliverables)!==JSON.stringify(originalPlan.deliverables)
      ? 'Deliverables: '+termsForPreview.customizedDeliverables.join(' · ') : '',
    termsForPreview.specialConditions,
    ...(active?.requestedChanges??[]).filter(item=>item.status==='accepted')
      .map(item=>[item.summary,item.decisionNote].filter(Boolean).join(' · '))
  ].filter(Boolean) : [];
  const contactPhone=active?.authorPhone?.replace(/[^+\d]/g,'')??'';
  // WhatsApp needs an explicit international number; do not assume an unknown country code.
  const whatsappPhone=contactPhone.startsWith('+')?contactPhone.slice(1):/^\d{10}$/.test(contactPhone)?'91'+contactPhone:'';

  return (
    <div className="agreement-simple min-w-0 max-w-full space-y-4">
      {backend.error&&<div role="alert" className="min-w-0 break-words rounded-lg border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] p-3 text-sm text-[var(--ds-danger-text)] space-y-2.5">
        <p>{backend.error}</p>
        {hasProfileConflict&&(
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" disabled={backend.saving} onClick={()=>void handleSyncProfileAndPrepare()}>
              Sync to existing CRM profile &amp; Prepare
            </Button>
            <Button size="sm" variant="secondary" disabled={backend.saving} onClick={()=>setReturnOpen(true)}>
              Suggest changes &amp; send back to author
            </Button>
          </div>
        )}
      </div>}
      {!active&&<section aria-label="Agreements">
        <div className="space-y-4 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[10rem] flex-1"><Input aria-label="Search agreements" placeholder="Search author or book" value={backend.search} onChange={e=>backend.setSearch(e.target.value)}/></div>
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<SlidersHorizontal size={13} />}
              onClick={() =>
                onSaveAgreementSettings
                  ? setSettingsModalTab('annexureB')
                  : (window.location.hash = '#/settings/agreements')
              }
            >
              Annexure B
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                onSaveAgreementSettings
                  ? setSettingsModalTab('publisher')
                  : (window.location.hash = '#/settings/publisher')
              }
            >
              Publisher Details
            </Button>
            <button type="button" aria-pressed={showArchive} onClick={()=>setShowArchive(v=>!v)} className={'mb-1.5 inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium '+(showArchive?'border-[var(--ds-navy)] bg-[var(--ds-navy-soft)] text-[var(--ds-navy)]':'border-[var(--ds-border)] text-[var(--ds-text-muted)]')}>
              <Archive size={13}/>Archive ({archivedCount})
            </button>
            <Button size="sm" variant="primary" leadingIcon={<Plus size={15}/>} disabled={backend.saving} onClick={()=>setNewOpen(true)}>Create Agreement</Button>
          </div>
          {backend.loading&&backend.items.length===0?<p role="status" className="text-sm">Loading agreements…</p>:directoryRows.length===0?<EmptyState title={backend.unavailable?'Service unavailable':showArchive?'No archived agreements':'No agreements here yet'} description={backend.unavailable?'Try refreshing.':showArchive?'Cancelled and rejected requests appear here.':'New requests and agreements appear in the appropriate folder.'}/>:<div className="divide-y divide-[var(--ds-border-subtle)]">
            {directoryRows.map(row=><button type="button" key={row.id} onClick={()=>selectRequest(row)} className="w-full min-w-0 flex items-center gap-3 text-left rounded-lg py-3 px-1 hover:bg-[var(--ds-surface-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--ds-navy)]">
              <span aria-hidden="true" className="shrink-0 w-9 h-9 rounded-full bg-[var(--ds-surface-subtle)] flex items-center justify-center text-xs font-semibold">{row.authorName.trim().slice(0,2).toUpperCase()}</span>
              <span className="min-w-0 flex-1"><span className="block font-medium break-words">{row.authorName}</span><span className="block text-xs text-[var(--ds-text-muted)] break-words">{row.bookTitle} · {row.selectedPlanSnapshot.planName}</span><span className="block text-xs mt-1 text-[var(--ds-text-muted)]">{friendlyStatus(row)}</span></span>
              <span className="shrink-0 text-sm font-medium text-[var(--ds-navy)]">{row.agreementExecuted?'View':'Open'}</span>
            </button>)}
          </div>}
          {backend.nextCursor&&<Button variant="secondary" size="sm" loading={backend.loadingMore} onClick={backend.loadMore}>Load more</Button>}
        </div>
      </section>}

      {active && (
        <Section
          title={active.authorName}
          description={`${active.bookTitle} · ${active.selectedPlanSnapshot.planName} · Rev ${active.revision}`}
          className="min-w-0"
          bodyClassName="min-w-0"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={draftStatus!=="saved" || backend.saving}
                leadingIcon={<SlidersHorizontal size={14} />}
                onClick={() => {
                  if (onSaveAgreementSettings) {
                    setSettingsModalTab('annexureB');
                  } else {
                    window.location.hash = '#/settings/agreements';
                  }
                }}
              >
                Annexure B &amp; Publisher
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={draftStatus !== 'saved' || backend.saving || signingBusy || deliveryBusy}
                onClick={returnToDirectory}
              >
                Back to agreements
              </Button>
            </div>
          }
        >
          <div className="space-y-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Status tone={stageTone(active.stage)} label={friendlyStatus(active)} />
                <span className="tabular-nums text-[var(--ds-text-muted)]">
                  · {formatPaise(active.agreedTotalPaise)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {contactPhone && (
                  <a
                    href={'tel:' + contactPhone}
                    className="inline-flex items-center gap-1 border border-[var(--ds-border)] rounded-md px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--ds-surface-hover)]"
                  >
                    <Phone size={13} />
                    Call
                  </a>
                )}
                {whatsappPhone && (
                  <a
                    href={'https://wa.me/' + whatsappPhone}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 border border-[var(--ds-border)] rounded-md px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--ds-surface-hover)]"
                  >
                    <MessageCircle size={13} />
                    WhatsApp
                  </a>
                )}
                <a
                  href={'mailto:' + encodeURIComponent(active.authorEmail)}
                  className="inline-flex items-center gap-1 border border-[var(--ds-border)] rounded-md px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--ds-surface-hover)]"
                >
                  <Mail size={13} />
                  Email
                </a>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ds-text-muted)]">
              <span className="break-all">{active.authorEmail}</span>
              {active.authorPhone && <span className="break-words">{active.authorPhone}</span>}
              {active.manuscriptSummary && <span className="break-words">{active.manuscriptSummary}</span>}
              {active.penName && <span className="break-words">Pen name: {active.penName}</span>}
            </div>
            {active.billingAddress && <details className="text-xs text-[var(--ds-text-muted)]"><summary className="cursor-pointer font-medium">Customer billing address</summary><p className="mt-1 whitespace-pre-wrap break-words">{active.billingAddress}</p></details>}

            {notice && (
              <p role="status" className="text-sm font-medium text-[var(--ds-success-text)] break-words">
                {notice}
              </p>
            )}
            {active.returnedToAuthor && !active.returnedToAuthor.resolvedAt && (
              <div role="status" className="rounded-lg border border-[#E6C5AE] bg-[#FDF5EF] p-3 text-sm text-[#7C3A16] space-y-1">
                <div className="font-semibold">Returned to author for updates</div>
                <p className="whitespace-pre-wrap break-words text-[13px]">{active.returnedToAuthor.note}</p>
              </div>
            )}

            {/* DOCUMENT-FIRST AGREEMENT PREVIEW & PRIMARY ACTION STRIP */}
            <div className="space-y-3 min-w-0" aria-label="Publishing agreement">
              {/* Primary Execution Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-[12.5px] font-semibold text-[#0A2A66] tabular-nums">
                    {active.selectedPlanSnapshot.planName} · {formatPaise(active.agreedTotalPaise)}
                  </span>
                  {(() => {
                    const step: 0 | 1 | 3 = active.agreementExecuted
                      ? 3
                      : active.stage === 'approved' || active.stage === 'awaiting_signature'
                        ? 1
                        : 0;
                    const labels = ['Submitted', 'Signing', 'Signed'] as const;
                    const stepLabel = step === 3 ? 'Signed' : labels[step];
                    return (
                      <span
                        aria-label={`Agreement step: ${stepLabel}`}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE5F2] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#53647C]"
                      >
                        <span className="inline-flex items-center gap-1" aria-hidden="true">
                          {labels.map((label, idx) => (
                            <span
                              key={label}
                              title={label}
                              className={
                                'h-1.5 w-3.5 rounded-full ' +
                                (step === 3 || idx < step
                                  ? 'bg-[#0A2A66]'
                                  : idx === step
                                    ? 'bg-[#CE6C2F]'
                                    : 'bg-[#E2E8F0]')
                              }
                            />
                          ))}
                        </span>
                        <span className="text-[#0A2A66] font-semibold">
                          {stepLabel}
                        </span>
                      </span>
                    );
                  })()}
                  {active.approvedRevision && (
                    <span className="rounded-full border border-[#DCE5F2] bg-white px-2 py-0.5 text-[11px] font-medium text-[#53647C]">
                      Rev {active.approvedRevision}
                    </span>
                  )}
                  {pendingClauses.length > 0 && (
                    <Status inline tone="warning" label={`${pendingClauses.length} clause proposal${pendingClauses.length === 1 ? '' : 's'}`} />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!editing && editableDraft && (
                    <>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={backend.saving}
                        onClick={() => void prepareAgreement()}
                      >
                        Prepare Agreement
                      </Button>
                      {!isTerminal && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={backend.saving}
                          onClick={() => setReturnOpen(true)}
                        >
                          Suggest changes &amp; send back
                        </Button>
                      )}
                    </>
                  )}
                  {editing && editableDraft && (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={
                        backend.saving ||
                        draftStatus !== 'saved' ||
                        (Boolean(fixedTerms) && !particulars.trim()) ||
                        legalText.trim().length < 100 ||
                        hasReviewMarker ||
                        !allowedTransitions.includes('awaiting_signature')
                      }
                      onClick={openSignDialog}
                    >
                      Sign &amp; Send
                    </Button>
                  )}
                  {active.stage === 'approved' && !active.agreementExecuted && (
                    <Button size="sm" variant="primary" onClick={openSignDialog}>
                      Sign &amp; Send
                    </Button>
                  )}
                  {!editableDraft && !active.agreementExecuted && !isTerminal && pendingClauses.length === 0 && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={backend.saving}
                      onClick={() => {
                        if (active.authorAgreementReview?.decision === 'changes_requested') {
                          setRevisionReason('Author requested changes');
                        }
                        setRevisionOpen(true);
                      }}
                    >
                      Edit Agreement
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={customizeOpen ? 'secondary' : 'ghost'}
                    leadingIcon={<SlidersHorizontal size={13} />}
                    onClick={() => {
                      setCustomizeOpen((open) => !open);
                      if (!customizeOpen) setOpenSections((s) => ({ ...s, terms: true }));
                    }}
                  >
                    {customizeOpen ? 'Hide editor' : 'Customize Plan & Terms'}
                  </Button>
                </div>
              </div>

              {editing && editableDraft && signBlockReason && !backend.saving && (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6C5AE] bg-[#FDF5EF] px-3 py-2 text-xs text-[#7C3A16]"
                >
                  <span>{signBlockReason}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {draftStatus === 'unsaved' && (
                      <Button size="sm" variant="secondary" onClick={() => void saveDraft()}>
                        Save draft now
                      </Button>
                    )}
                    {hasLicencePlaceholder && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setLegalText((prev) =>
                            prev.replace(
                              /\[REVIEW:\s*Confirm licence scope\]/i,
                              'Non-exclusive, worldwide print and digital (eBook) rights as per Annexure A & Annexure B; Author retains 100% copyright.',
                            ),
                          );
                          setDraftStatus('unsaved');
                          setDraftError('');
                        }}
                      >
                        Apply standard licence scope
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* Centerpiece Live Agreement PDF Preview */}
              <AgreementPdfPreview
                pdfInput={
                  active.agreementExecuted && active.executionMethod === 'first_party_electronic_acceptance'
                    ? null
                    : adminPdfInput
                }
                verifiedBlob={
                  active.agreementExecuted && active.executionMethod === 'first_party_electronic_acceptance'
                    ? executedPdfBlob
                    : null
                }
                loadingExternal={
                  active.agreementExecuted && active.executionMethod === 'first_party_electronic_acceptance'
                    ? executedPdfLoading
                    : false
                }
                externalError={
                  active.agreementExecuted && active.executionMethod === 'first_party_electronic_acceptance'
                    ? executedPdfError
                    : ''
                }
                title={active.agreementExecuted ? 'Executed Publishing Agreement' : 'Publishing Agreement Preview'}
                subtitle={`${active.authorName} · ${active.bookTitle} · ${active.selectedPlanSnapshot.planName}`}
                statusLabel={friendlyStatus(active)}
                statusTone={
                  active.agreementExecuted
                    ? 'executed'
                    : active.firstPartyPublisherSignature || active.firstPartyAuthorSignature
                      ? 'signed'
                      : 'draft'
                }
                downloading={signingBusy}
                downloadLabel={
                  active.agreementExecuted && active.executionMethod === 'first_party_electronic_acceptance'
                    ? 'Download Executed PDF'
                    : 'Download Draft PDF'
                }
                onDownload={() =>
                  void (active.agreementExecuted && active.executionMethod === 'first_party_electronic_acceptance'
                    ? handleDownloadExecutedPdf()
                    : handleDownloadDraftPdf())
                }
              />

              {/* Background Annexure A / B / C Editor & Execution Details */}
              <div className={
                (customizeOpen ||
                  pendingClauses.length > 0 ||
                  draftStatus === 'error' ||
                  active.agreementExecuted ||
                  (active.stage === 'awaiting_signature' && active.approvedExecutionMode === 'first_party') ||
                  Boolean(active.returnedToAuthor && !active.returnedToAuthor.resolvedAt))
                  ? 'space-y-3 min-w-0'
                  : 'hidden'
              }>
              {/* SECTION 01 — PUBLISHING PLAN */}
              <section className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] min-w-0">
                <button
                  type="button"
                  aria-expanded={openSections.plan}
                  onClick={() => setOpenSections((s) => ({ ...s, plan: !s.plan }))}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--ds-surface-hover)]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-[var(--ds-navy-soft)] font-mono text-[11px] font-semibold text-[var(--ds-navy)]">
                      A
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-[14px] font-semibold text-[var(--ds-text)]">Annexure A · Author &amp; package</h3>
                      <p className="text-[12px] text-[var(--ds-text-muted)] tabular-nums truncate">
                        {active.selectedPlanSnapshot.planName} · {formatPaise(active.agreedTotalPaise)} ·{' '}
                        {active.agreementTerms?.includedAuthorCopies ??
                          active.selectedPlanSnapshot.includedAuthorCopies}{' '}
                        author copies
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Package className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
                    <ChevronDown
                      className={
                        'size-4 text-[var(--ds-text-muted)] transition-transform ' +
                        (openSections.plan ? 'rotate-180' : '')
                      }
                    />
                  </div>
                </button>
                {openSections.plan && (
                  <div className="space-y-4 border-t border-[var(--ds-border-subtle)] px-4 py-4 text-sm min-w-0">
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-2.5">
                        <div className="text-[11px] text-[var(--ds-text-muted)]">Selected plan</div>
                        <div className="mt-0.5 font-semibold text-[var(--ds-text)] break-words">
                          {active.selectedPlanSnapshot.planName}
                        </div>
                      </div>
                      <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-2.5">
                        <div className="text-[11px] text-[var(--ds-text-muted)]">Agreed total</div>
                        <div className="mt-0.5 font-semibold tabular-nums text-[var(--ds-text)]">
                          {formatPaise(active.agreedTotalPaise)}
                        </div>
                      </div>
                      <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-2.5">
                        <div className="text-[11px] text-[var(--ds-text-muted)]">Author copies</div>
                        <div className="mt-0.5 font-semibold tabular-nums text-[var(--ds-text)]">
                          {active.agreementTerms?.includedAuthorCopies ??
                            active.selectedPlanSnapshot.includedAuthorCopies}{' '}
                          complimentary
                        </div>
                      </div>
                      <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-2.5">
                        <div className="text-[11px] text-[var(--ds-text-muted)]">Timeline</div>
                        <div className="mt-0.5 font-semibold text-[var(--ds-text)] break-words">
                          {active.agreementTerms?.publishingTimeline ??
                            active.selectedPlanSnapshot.publishingTimeline}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="space-y-1.5 min-w-0">
                        <h4 className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                          Included services
                        </h4>
                        <ul className="space-y-1 text-[13px]">
                          {active.selectedPlanSnapshot.includedServices.map((svc, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--ds-navy)]" aria-hidden="true" />
                              <span className="break-words">{svc}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="space-y-1.5 min-w-0">
                        <h4 className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                          Deliverables
                        </h4>
                        <ul className="space-y-1 text-[13px]">
                          {(active.agreementTerms?.customizedDeliverables?.length
                            ? active.agreementTerms.customizedDeliverables
                            : active.selectedPlanSnapshot.deliverables
                          ).map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--ds-copper)]" aria-hidden="true" />
                              <span className="break-words">{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <dl className="grid grid-cols-1 gap-3 border-t border-[var(--ds-border-subtle)] pt-3 text-[13px] sm:grid-cols-2">
                      <div>
                        <dt className="text-[11px] text-[var(--ds-text-muted)]">Royalty terms</dt>
                        <dd className="mt-0.5 font-medium text-[var(--ds-text)] break-words">
                          {active.agreementTerms?.royaltyTerms ?? active.selectedPlanSnapshot.royaltyTerms}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--ds-text-muted)]">Payment schedule</dt>
                        <dd className="mt-0.5 font-medium text-[var(--ds-text)] break-words">
                          {active.agreementTerms?.flexiblePaymentSchedule.summary ??
                            '100% upon agreement execution'}
                        </dd>
                      </div>
                    </dl>

                    {!termsLocked && (
                      <div className="flex justify-end">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={draftStatus !== 'saved'}
                          onClick={() => {
                            setAdvancedOpen(true);
                            setDetailTab('plan');
                          }}
                        >
                          Edit plan &amp; pricing
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* SECTION 02 — PUBLISHING TERMS & EXECUTION */}
              <section className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] min-w-0">
                <button
                  type="button"
                  aria-expanded={openSections.terms}
                  onClick={() => setOpenSections((s) => ({ ...s, terms: !s.terms }))}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--ds-surface-hover)]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-[var(--ds-navy-soft)] font-mono text-[11px] font-semibold text-[var(--ds-navy)]">
                      B
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-[14px] font-semibold text-[var(--ds-text)]">Annexure B · Standard terms</h3>
                      <p className="text-[12px] text-[var(--ds-text-muted)] truncate">
                        {legalText.match(/Annexure B · Standard terms · (v\d+)/)?.[1] || (legalText ? 'Saved document' : 'Master v'+(publisher.defaultTermsVersion??1))}
                        {active.approvedRevision ? ` · Approved Rev ${active.approvedRevision}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Scale className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
                    <ChevronDown
                      className={
                        'size-4 text-[var(--ds-text-muted)] transition-transform ' +
                        (openSections.terms ? 'rotate-180' : '')
                      }
                    />
                  </div>
                </button>
                {openSections.terms && (
                  <div className="space-y-4 border-t border-[var(--ds-border-subtle)] px-4 py-4 min-w-0">
                    {!editing && editableDraft && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="primary"
                          disabled={backend.saving}
                          onClick={() => void prepareAgreement()}
                        >
                          Prepare Agreement
                        </Button>
                        {!isTerminal && (
                          <Button
                            variant="secondary"
                            disabled={backend.saving}
                            onClick={() => setReturnOpen(true)}
                          >
                            Suggest changes &amp; send back
                          </Button>
                        )}
                      </div>
                    )}

                    {editing && editableDraft && (
                      <div className="space-y-3 min-w-0">
                        <div className="flex flex-wrap justify-between items-center gap-2">
                          <h4 className="font-semibold text-sm">Publishing Agreement</h4>
                          <span role="status" className="text-xs text-[var(--ds-text-muted)]">
                            {draftStatus === 'saved'
                              ? 'Draft saved'
                              : draftStatus === 'saving'
                                ? 'Saving…'
                                : draftStatus === 'error'
                                  ? 'Not saved'
                                  : 'Unsaved changes'}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs tracking-widest uppercase text-[var(--ds-text-muted)] text-center mb-3">
                            {publisher.publisherName}
                          </p>
                          {!legalText.trim() && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={backend.saving || draftStatus !== 'saved'}
                              onClick={() => {
                                setLegalText(masterDraft(active,publisher));
                                setDraftStatus('unsaved');
                              }}
                            >
                              Insert standard terms
                            </Button>
                          )}
                          <label className="block text-sm font-medium">
                            Agreement document
                            <textarea
                              aria-label="Agreement document"
                              className="mt-2 block w-full min-w-0 resize-y rounded-md border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] p-3 text-sm leading-relaxed font-serif"
                              rows={fixedTerms?9:16}
                              maxLength={48000}
                              value={particulars}
                              disabled={draftStatus === 'saving' || backend.saving}
                              onChange={(e) => {
                                setLegalText(e.target.value+(fixedTerms?'\n\n'+fixedTerms:''));
                                setDraftStatus('unsaved');
                                setDraftError('');
                              }}
                              placeholder="Enter the publishing agreement clauses and terms."
                            />
                          </label>
                          {fixedTerms && <details className="mt-3 text-sm">
                            <summary className="cursor-pointer font-medium">Read standard terms</summary>
                            <p className="mt-3 whitespace-pre-wrap break-words font-serif leading-relaxed">{fixedTerms}</p>
                          </details>}
                        </div>
                        {draftError && (
                          <p role="alert" className="text-sm text-[var(--ds-danger-text)] break-words">
                            {draftError} Copy your text before refreshing.
                          </p>
                        )}
                        {draftStatus === 'error' && (
                          <Button size="sm" variant="secondary" onClick={() => setDraftStatus('unsaved')}>
                            Retry save
                          </Button>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            leadingIcon={<Eye size={14} />}
                            onClick={() => setPreviewOpen(true)}
                          >
                            Preview
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            leadingIcon={<Download size={14} />}
                            disabled={signingBusy}
                            onClick={() => void handleDownloadDraftPdf()}
                          >
                            Download Draft PDF
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={
                              backend.saving ||
                              draftStatus !== 'saved' ||
                              (Boolean(fixedTerms) && !particulars.trim()) ||
                              legalText.trim().length < 100 ||
                              hasReviewMarker ||
                              !allowedTransitions.includes('awaiting_signature')
                            }
                            onClick={openSignDialog}
                          >
                            Sign &amp; Send
                          </Button>
                        </div>
                        {signBlockReason && !backend.saving && (
                          <div
                            role="status"
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6C5AE] bg-[#FDF5EF] px-3 py-2 text-xs text-[#7C3A16]"
                          >
                            <span>{signBlockReason}</span>
                            <div className="flex flex-wrap items-center gap-2">
                              {draftStatus === 'unsaved' && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => void saveDraft()}
                                >
                                  Save draft now
                                </Button>
                              )}
                              {hasLicencePlaceholder && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setLegalText((prev) =>
                                      prev.replace(
                                        /\[REVIEW:\s*Confirm licence scope\]/i,
                                        'Non-exclusive, worldwide print and digital (eBook) rights as per Annexure A & Annexure B; Author retains 100% copyright.',
                                      ),
                                    );
                                    setDraftStatus('unsaved');
                                    setDraftError('');
                                  }}
                                >
                                  Apply standard licence scope
                                </Button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {active.approvedLegalText && (
                      <details className="rounded-lg border border-[var(--ds-border)] p-3 min-w-0">
                        <summary className="cursor-pointer font-medium text-sm">View agreement</summary>
                        <p className="mt-3 whitespace-pre-wrap break-words text-sm font-serif leading-relaxed">
                          {active.approvedLegalText}
                        </p>
                      </details>
                    )}

                    {!editing && !active.agreementExecuted && !isTerminal && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          leadingIcon={<Download size={14} />}
                          disabled={signingBusy}
                          onClick={() => void handleDownloadDraftPdf()}
                        >
                          Download Draft PDF
                        </Button>
                      </div>
                    )}

                    {active.stage === 'approved' && !active.agreementExecuted && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={openSignDialog}
                      >
                        Sign &amp; Send
                      </Button>
                    )}

                    {active.stage === 'awaiting_signature' &&
                      active.approvedSignatureOrder === 'publisher_first' && (
                        <p className="text-sm">Signed by Astralink Publishing. Awaiting author acceptance.</p>
                      )}

                    {active.stage === 'awaiting_signature' &&
                      active.approvedSignatureOrder === 'publisher_first' && (
                        <div className="space-y-2 min-w-0">
                          <AgreementEmailDelivery
                            key={active.id + ':' + active.approvedRevision}
                            requestId={active.id}
                            apiBaseUrl={apiBaseUrl}
                            getBearerToken={getBearerToken}
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={deliveryBusy}
                            onClick={() => void prepareDelivery()}
                          >
                            Prepare email invitation
                          </Button>
                          {delivery?.requestId === active.id && (
                            <div className="rounded-lg border border-[var(--ds-border)] p-3 space-y-2 min-w-0">
                              <p className="text-sm">
                                Email draft ready. Send only to the verified recipient; no email has been sent yet.
                              </p>
                              <a
                                className="inline-flex rounded-md bg-[var(--ds-navy)] text-white px-3 py-2 text-sm"
                                href={
                                  'mailto:' +
                                  encodeURIComponent(delivery.email) +
                                  '?subject=' +
                                  encodeURIComponent('Your Astralink publishing agreement') +
                                  '&body=' +
                                  encodeURIComponent(delivery.body)
                                }
                              >
                                Open email draft
                              </a>
                              <Button variant="secondary" size="sm" onClick={() => setDelivery(null)}>
                                Close email draft
                              </Button>
                            </div>
                          )}
                        </div>
                      )}

                    {!editableDraft && !active.agreementExecuted && !isTerminal && pendingClauses.length === 0 && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={backend.saving}
                        onClick={() => {
                          if (active.authorAgreementReview?.decision === 'changes_requested') {
                            setRevisionReason('Author requested changes');
                          }
                          setRevisionOpen(true);
                        }}
                      >
                        Edit Agreement
                      </Button>
                    )}

                    {active.stage === 'awaiting_signature' &&
                      active.approvedExecutionMode === 'first_party' &&
                      active.approvedSignatureOrder !== 'publisher_first' && (
                        <div className="space-y-3 rounded-[var(--radius-control)] border border-[var(--ds-border)] p-3">
                          <h4 className="font-semibold text-sm">Publisher electronic countersignature</h4>
                          {!active.firstPartyAuthorSignature ? (
                            <p className="text-sm text-[var(--ds-text-muted)]">
                              Awaiting authenticated author signature. Refresh to check status.
                            </p>
                          ) : (
                            <>
                              <p className="text-sm">
                                Author signature: {active.firstPartyAuthorSignature.typedName} ·{' '}
                                {active.firstPartyAuthorSignature.signedAt}
                              </p>
                              <label className="block text-sm">
                                Authorized signatory full name
                                <input
                                  className="block w-full border border-[var(--ds-border)] rounded p-2"
                                  value={publisherName}
                                  onChange={(e) => setPublisherName(e.target.value)}
                                  maxLength={120}
                                  disabled={signingBusy}
                                />
                              </label>
                              <label className="flex gap-2 text-sm items-start">
                                <input
                                  type="checkbox"
                                  checked={publisherVisual}
                                  disabled={signingBusy}
                                  onChange={(e) => {
                                    setPublisherVisual(e.target.checked);
                                    setPublisherMark('');
                                  }}
                                />
                                Add optional drawn or uploaded signature appearance
                              </label>
                              {publisherVisual && (
                                <div className="space-y-2">
                                  <SignaturePadCanvas
                                    value={publisherMark}
                                    onChange={(v) => {
                                      setPublisherMark(v);
                                      setSignError('');
                                    }}
                                    disabled={signingBusy}
                                    label="Publisher signature appearance"
                                  />
                                  {savedRasterSignature && publisherMark !== savedRasterSignature && (
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      disabled={signingBusy}
                                      onClick={() => {
                                        setPublisherMark(savedRasterSignature);
                                        setSignError('');
                                      }}
                                    >
                                      Use saved publisher signature
                                    </Button>
                                  )}
                                </div>
                              )}
                              <label className="flex gap-2 text-sm items-start">
                                <input
                                  type="checkbox"
                                  checked={publisherConsent}
                                  disabled={signingBusy}
                                  onChange={(e) => setPublisherConsent(e.target.checked)}
                                />
                                I am authorized to sign for Astralink Publishing. I accept and countersign
                                this exact approved agreement electronically using my authenticated account
                                and typed name.
                              </label>
                              {signError && (
                                <p
                                  role="alert"
                                  className="rounded-md border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3 py-2 text-xs text-[var(--ds-danger-text)] break-words"
                                >
                                  {signError}
                                </p>
                              )}
                              <Button
                                size="sm"
                                variant="primary"
                                loading={signingBusy}
                                disabled={
                                  signingBusy ||
                                  backend.saving ||
                                  !publisherConsent ||
                                  publisherName.trim().length < 2 ||
                                  (publisherVisual && !publisherMark)
                                }
                                onClick={() => void handleCountersign()}
                              >
                                Countersign &amp; archive PDF
                              </Button>
                            </>
                          )}
                          <p className="text-xs text-[var(--ds-text-muted)]">
                            Authenticated electronic acceptance, not a certified digital signature.
                          </p>
                        </div>
                      )}

                    {active.agreementExecuted &&
                      active.executionMethod === 'first_party_electronic_acceptance' && (
                        <div className="space-y-3 min-w-0">
                          <section aria-label="Agreement to project workflow" className="rounded-lg border border-[var(--ds-border)] p-3">
                            <h3 className="text-sm font-semibold">Agreement to project</h3>
                            <ol className="mt-2 grid gap-2 sm:grid-cols-3">
                              <li><Status tone="success" label="Agreement executed"/></li>
                              <li><Status tone={financeLink?.requestId===active.id&&financeLink.projectId?'success':'neutral'} label={financeLink?.requestId===active.id&&financeLink.projectId?'Project linked':'Project link pending'}/></li>
                              <li><Status tone="neutral" label={financeLink?.requestId===active.id&&financeLink.projectId&&!financeLink.financeOnly?'Review production scope':'Payment & access verification'}/></li>
                            </ol>
                          </section>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={signingBusy}
                              onClick={() => void handleDownloadExecutedPdf()}
                            >
                              Download executed agreement PDF
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={financeLinkBusy}
                              onClick={() => void connectFinance()}
                            >
                              Refresh project link
                            </Button>
                          </div>
                          {financeLink?.requestId === active.id &&
                            (financeLink.projectId ? (
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ds-border)] p-3">
                                  <div><p className="text-sm font-semibold">Project linked</p><p className="text-xs text-[var(--ds-text-muted)]">{financeLink.projectId}</p></div>
                                  {!financeLink.financeOnly&&<a className="text-sm font-medium text-[var(--ds-navy)]" href={'#/projects/'+encodeURIComponent(financeLink.projectId)}>Open project</a>}
                                </div>
                                {financeLink.financeOnly ? (
                                  <p className="text-sm">
                                    Payment-only project. Prepare the signed payment schedule below. Production activation requires the server’s verified payment and account checks.
                                  </p>
                                ) : (
                                  <AgreementProductionHandoff
                                    key={active.id}
                                    requestId={active.id}
                                    apiBaseUrl={apiBaseUrl}
                                    getBearerToken={getBearerToken}
                                  />
                                )}
                              </div>
                            ) : (
                              <div className="space-y-2">
                                {financeLink.items.length ? (
                                  <>
                                    <Select
                                      label="Choose matching book project"
                                      value={financeProject}
                                      onValueChange={setFinanceProject}
                                      options={financeLink.items.map((item) => ({
                                        value: item.id,
                                        label: item.title + ' · ' + item.id,
                                      }))}
                                    />
                                    <Button
                                      size="sm"
                                      variant="primary"
                                      disabled={!financeProject}
                                      loading={financeLinkBusy}
                                      onClick={() => void connectFinance(true)}
                                    >
                                      Link agreement
                                    </Button>
                                  </>
                                ) : financeLink.canReserveFinanceProject ? (
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    loading={financeLinkBusy}
                                    onClick={() => void connectFinance(false, true)}
                                  >
                                    Reserve payment project
                                  </Button>
                                ) : (
                                  <p className="text-sm">
                                    No matching active project found. Create or reconcile the book project first.
                                  </p>
                                )}
                                {financeLink.truncated && (
                                  <p className="text-xs">Only the first 50 author projects were checked.</p>
                                )}
                              </div>
                            ))}
                          <AgreementPaymentSummaryPanel
                            key={active.id + ':' + (financeLink?.projectId ?? 'unlinked')}
                            load={() =>
                              fetchConnectedJson<AgreementPaymentSummary>(
                                apiBaseUrl?.trim().replace(/\/+$/, '') || null,
                                getBearerToken ?? (async () => null),
                                'Agreement payments',
                                '/api/v1/publishing-requests/' +
                                  encodeURIComponent(active.id) +
                                  '/payment-summary',
                                { method: 'GET' },
                              )
                            }
                            verifyCapture={(agreementRevision, paymentId, key) =>
                              fetchConnectedJson<AgreementPaymentSummary>(
                                apiBaseUrl?.trim().replace(/\/+$/, '') || null,
                                getBearerToken ?? (async () => null),
                                'Agreement payments',
                                '/api/v1/publishing-requests/' +
                                  encodeURIComponent(active.id) +
                                  '/razorpay-verify',
                                {
                                  method: 'POST',
                                  headers: { 'idempotency-key': key },
                                  body: JSON.stringify({ agreementRevision, paymentId }),
                                },
                              )
                            }
                            prepare={(agreementRevision, key) =>
                              fetchConnectedJson<AgreementPaymentSummary>(
                                apiBaseUrl?.trim().replace(/\/+$/, '') || null,
                                getBearerToken ?? (async () => null),
                                'Agreement payments',
                                '/api/v1/publishing-requests/' +
                                  encodeURIComponent(active.id) +
                                  '/prepare-payment-schedule',
                                {
                                  method: 'POST',
                                  headers: { 'idempotency-key': key },
                                  body: JSON.stringify({ agreementRevision }),
                                },
                              )
                            }
                          />
                        </div>
                      )}

                    {active.stage === 'awaiting_signature' &&
                      active.approvedExecutionMode !== 'first_party' &&
                      !backend.signatureVerifierConfigured && (
                        <p className="text-[12px] text-[var(--ds-text-muted)]" role="status">
                          Signature verification is unavailable. The agreement is still awaiting verification.
                        </p>
                      )}
                    {(active.stage === 'verified_execution' || active.stage === 'signed') &&
                      !backend.paymentProviderConfigured && (
                        <p className="text-[12px] text-[var(--ds-text-muted)]" role="status">
                          Online payment is unavailable for this agreement.
                        </p>
                      )}
                  </div>
                )}
              </section>

              <details key={active.id} className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
                <summary className="cursor-pointer px-4 py-4 text-sm font-semibold">
                  Annexure C · Special terms
                  <span className="ml-2 text-xs font-normal text-[var(--ds-text-muted)]">{previewChanges.length ? 'Customised' : 'Optional'}</span>
                </summary>
                <div className="px-4 pb-4 space-y-3">
                  {active.agreementTerms?.specialConditions && <p className="whitespace-pre-wrap text-sm">{active.agreementTerms.specialConditions}</p>}
                  {!termsLocked && <Button size="sm" variant="secondary" onClick={()=>{setAdvancedOpen(true);setDetailTab('plan');requestAnimationFrame(()=>document.getElementById('agreement-options')?.scrollIntoView({block:'start'}))}}>Customise terms</Button>}

              <section className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] min-w-0">
                <button
                  type="button"
                  aria-expanded={openSections.planCustom}
                  onClick={() => setOpenSections((s) => ({ ...s, planCustom: !s.planCustom }))}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--ds-surface-hover)]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-[var(--ds-navy-soft)] font-mono text-[11px] font-semibold text-[var(--ds-navy)]">
                      •
                    </span>
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <h3 className="text-[14px] font-semibold text-[var(--ds-text)]">Plan discussion</h3>
                      {(active.planCustomizationThread?.length ?? 0) > 0 && (
                        <Status
                          inline
                          tone="info"
                          label={`${active.planCustomizationThread!.length} note${active.planCustomizationThread!.length === 1 ? '' : 's'}`}
                        />
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <MessageSquare className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
                    <ChevronDown
                      className={
                        'size-4 text-[var(--ds-text-muted)] transition-transform ' +
                        (openSections.planCustom ? 'rotate-180' : '')
                      }
                    />
                  </div>
                </button>
                {openSections.planCustom && (
                  <div className="space-y-3 border-t border-[var(--ds-border-subtle)] px-4 py-4 min-w-0">
                    {active.customRequirements && (active.planCustomizationThread?.length ?? 0) === 0 && (
                      <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-3 text-[13px]">
                        <div className="text-[11px] font-medium text-[var(--ds-text-muted)] mb-1">
                          Author requirements
                        </div>
                        <p className="whitespace-pre-wrap break-words">{active.customRequirements}</p>
                      </div>
                    )}
                    <ConnectedThreadList
                      entries={active.planCustomizationThread ?? []}
                      emptyLabel="No plan customization comments."
                    />
                    {!isTerminal && !active.agreementExecuted && (
                      <form
                        onSubmit={(e) => void handleAddCustomizationReply(e, 'plan')}
                        className="space-y-2.5 border-t border-[var(--ds-border-subtle)] pt-3"
                      >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <Select
                            label="Entry type"
                            value={planReplyKind}
                            onValueChange={(v) =>
                              setPlanReplyKind(v as 'reply' | 'consultation_summary')
                            }
                            options={[
                              { value: 'reply', label: 'Publisher reply (visible to author)' },
                              { value: 'consultation_summary', label: 'Consultation outcome' },
                            ]}
                          />
                          <Select
                            label="Channel"
                            value={planReplyChannel}
                            onValueChange={(v) =>
                              setPlanReplyChannel(v as 'Portal' | 'Phone' | 'WhatsApp' | 'Email')
                            }
                            options={[
                              { value: 'Portal', label: 'Portal' },
                              { value: 'Phone', label: 'Phone' },
                              { value: 'WhatsApp', label: 'WhatsApp' },
                              { value: 'Email', label: 'Email' },
                            ]}
                          />
                        </div>
                        <textarea
                          rows={2}
                          maxLength={2000}
                          aria-label="Publisher reply on plan customization"
                          className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)]"
                          value={planReplyBody}
                          onChange={(e) => setPlanReplyBody(e.target.value)}
                          placeholder="Reply to author or log plan consultation outcome."
                          disabled={backend.saving}
                        />
                        <div className="flex justify-end">
                          <Button
                            type="submit"
                            size="sm"
                            variant="secondary"
                            disabled={!planReplyBody.trim() || backend.saving}
                            leadingIcon={<Send size={13} />}
                          >
                            Post reply
                          </Button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </section>

              {/* SECTION 04 — AGREEMENT CUSTOMIZATION THREAD */}
              <section className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] min-w-0">
                <button
                  type="button"
                  aria-expanded={openSections.agreementCustom}
                  onClick={() =>
                    setOpenSections((s) => ({ ...s, agreementCustom: !s.agreementCustom }))
                  }
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--ds-surface-hover)]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-[var(--ds-navy-soft)] font-mono text-[11px] font-semibold text-[var(--ds-navy)]">
                      •
                    </span>
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <h3 className="text-[14px] font-semibold text-[var(--ds-text)]">
                        Agreement discussion
                      </h3>
                      {(active.agreementCustomizationThread?.length ?? 0) > 0 && (
                        <Status
                          inline
                          tone="info"
                          label={`${active.agreementCustomizationThread!.length} note${active.agreementCustomizationThread!.length === 1 ? '' : 's'}`}
                        />
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <MessageSquare className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
                    <ChevronDown
                      className={
                        'size-4 text-[var(--ds-text-muted)] transition-transform ' +
                        (openSections.agreementCustom ? 'rotate-180' : '')
                      }
                    />
                  </div>
                </button>
                {openSections.agreementCustom && (
                  <div className="space-y-3 border-t border-[var(--ds-border-subtle)] px-4 py-4 min-w-0">
                    {active.authorAgreementReview?.decision === 'changes_requested' && (
                      <div className="rounded-lg border border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)]/40 p-3 space-y-1 min-w-0">
                        <h4 className="text-xs font-semibold">Author requested changes</h4>
                        <p className="text-sm whitespace-pre-wrap break-words">
                          {active.authorAgreementReview.note}
                        </p>
                      </div>
                    )}
                    {pendingClauses.length > 0 && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setAdvancedOpen(true);
                          setDetailTab('terms');
                        }}
                      >
                        Review requested changes
                      </Button>
                    )}
                    <ConnectedThreadList
                      entries={active.agreementCustomizationThread ?? []}
                      emptyLabel="No agreement customization comments."
                    />
                    {!isTerminal && !active.agreementExecuted && (
                      <form
                        onSubmit={(e) => void handleAddCustomizationReply(e, 'agreement')}
                        className="space-y-2.5 border-t border-[var(--ds-border-subtle)] pt-3"
                      >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <Select
                            label="Entry type"
                            value={agreementReplyKind}
                            onValueChange={(v) =>
                              setAgreementReplyKind(
                                v as 'reply' | 'mutually_agreed_note' | 'consultation_summary',
                              )
                            }
                            options={[
                              { value: 'reply', label: 'Publisher reply (visible to author)' },
                              { value: 'mutually_agreed_note', label: 'Mutually agreed change note' },
                              { value: 'consultation_summary', label: 'Consultation outcome' },
                            ]}
                          />
                          <Select
                            label="Channel"
                            value={agreementReplyChannel}
                            onValueChange={(v) =>
                              setAgreementReplyChannel(
                                v as 'Portal' | 'Phone' | 'WhatsApp' | 'Email',
                              )
                            }
                            options={[
                              { value: 'Portal', label: 'Portal' },
                              { value: 'Phone', label: 'Phone' },
                              { value: 'WhatsApp', label: 'WhatsApp' },
                              { value: 'Email', label: 'Email' },
                            ]}
                          />
                        </div>
                        <textarea
                          rows={2}
                          maxLength={2000}
                          aria-label="Publisher reply on agreement customization"
                          className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)]"
                          value={agreementReplyBody}
                          onChange={(e) => setAgreementReplyBody(e.target.value)}
                          placeholder="Reply to author or log mutually agreed clause adjustments."
                          disabled={backend.saving}
                        />
                        <div className="flex justify-end">
                          <Button
                            type="submit"
                            size="sm"
                            variant="secondary"
                            disabled={!agreementReplyBody.trim() || backend.saving}
                            leadingIcon={<Send size={13} />}
                          >
                            Post reply
                          </Button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </section>
                </div>
              </details>
              </div>
            </div>

            <details id="agreement-options" open={advancedOpen} onToggle={e=>setAdvancedOpen(e.currentTarget.open)} className="min-w-0 border-t border-[var(--ds-border-subtle)] pt-3">
              <summary className="cursor-pointer text-sm text-[var(--ds-text-muted)]">More options</summary>
              <div className="mt-3 flex flex-wrap gap-2" aria-label="Additional agreement tools">
                {([{id:'document',label:'Document preview'},{id:'plan',label:'Plan & pricing'},{id:'terms',label:'Details & changes'},{id:'notes',label:'Notes'},{id:'history',label:'History'}] as const).map(tab=><Button key={tab.id} size="sm" variant={detailTab===tab.id?'secondary':'ghost'} aria-pressed={detailTab===tab.id} onClick={()=>setDetailTab(tab.id)}>{tab.label}</Button>)}
              </div>
              <div className="mt-3 min-w-0 space-y-4">
            {detailTab === 'document' && (
              <AgreementStudioDocument key={active.id} request={active} legalDraft={legalText}
                onNavigate={setDetailTab} />
            )}


            {detailTab === 'terms' && (
              <div className="space-y-5">
                {(active.clauseProposals??[]).length>0&&<AgreementClauseReview key={active.id+':'+active.revision} proposals={active.clauseProposals??[]} busy={backend.saving||active.agreementExecuted} onResolve={resolveClauses}/>}
                <form onSubmit={handleSaveAssignment} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Input
                    label="Assigned coordinator"
                    disabled={termsLocked || backend.saving}
                    value={assignCoordinator}
                    onChange={(e) => setAssignCoordinator(e.target.value)}
                  />
                  <Input
                    label="Follow-up date"
                    type="date"
                    disabled={termsLocked || backend.saving}
                    value={assignFollowUp}
                    onChange={(e) => setAssignFollowUp(e.target.value)}
                  />
                  <div className="flex items-end gap-2">
                    <Button type="submit" size="sm" variant="secondary" disabled={termsLocked || backend.saving}>
                      Update assignment
                    </Button>
                    {!isTerminal && allowedTransitions.includes('cancelled') && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={backend.saving}
                        onClick={() => setCloseAction('cancel')}
                      >
                        Cancel
                      </Button>
                    )}
                    {!isTerminal && allowedTransitions.includes('rejected') && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={backend.saving}
                        onClick={() => setCloseAction('reject')}
                      >
                        Reject
                      </Button>
                    )}
                  </div>
                </form>

                <form onSubmit={handleSaveDetails} className="grid grid-cols-1 gap-3 border-t border-[var(--ds-border-subtle)] pt-4 sm:grid-cols-2">
                  <Input
                    label="Book title"
                    disabled={termsLocked || backend.saving}
                    value={editBookTitle}
                    onChange={(e) => setEditBookTitle(e.target.value)}
                  />
                  <Input
                    label="Author phone"
                    disabled={termsLocked || backend.saving}
                    value={editAuthorPhone}
                    onChange={(e) => setEditAuthorPhone(e.target.value)}
                  />
                  <Input
                    label="Manuscript summary"
                    disabled={termsLocked || backend.saving}
                    value={editManuscriptSummary}
                    onChange={(e) => setEditManuscriptSummary(e.target.value)}
                    wrapperClassName="sm:col-span-2"
                  />
                  <Input
                    label="Custom requirements"
                    disabled={termsLocked || backend.saving}
                    value={editCustomRequirements}
                    onChange={(e) => setEditCustomRequirements(e.target.value)}
                    wrapperClassName="sm:col-span-2"
                  />
                  {!termsLocked && (
                    <div className="sm:col-span-2">
                      <Button type="submit" size="sm" variant="secondary" disabled={backend.saving}>
                        Save details
                      </Button>
                    </div>
                  )}
                </form>

                <div className="space-y-3 border-t border-[var(--ds-border-subtle)] pt-4">
                  <h4 className="text-[13px] font-semibold text-[var(--ds-text)]">Requested changes</h4>
                  {active.requestedChanges.length === 0 ? (
                    <p className="text-[13px] text-[var(--ds-text-muted)]">No requested changes yet.</p>
                  ) : (
                    <div className="divide-y divide-[var(--ds-border-subtle)]">
                      {active.requestedChanges.map((item) => (
                        <div key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] text-[var(--ds-text)]">{item.summary}</div>
                            {item.decisionNote && (
                              <div className="text-[12px] text-[var(--ds-text-muted)]">{item.decisionNote}</div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Status
                              inline
                              tone={
                                item.status === 'accepted'
                                  ? 'success'
                                  : item.status === 'rejected'
                                    ? 'danger'
                                    : 'warning'
                              }
                              label={
                                item.status === 'accepted'
                                  ? 'Accepted'
                                  : item.status === 'rejected'
                                    ? 'Rejected'
                                    : 'Pending'
                              }
                            />
                            {!termsLocked && (
                              <>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={backend.saving}
                                  onClick={() =>
                                    void handleDecideChange(
                                      item.id,
                                      'accepted',
                                      item.decisionNote || 'Accepted into revised agreement.',
                                    )
                                  }
                                >
                                  Accept
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={backend.saving}
                                  onClick={() =>
                                    void handleDecideChange(
                                      item.id,
                                      'rejected',
                                      item.decisionNote || 'Declined under package terms.',
                                    )
                                  }
                                >
                                  Reject
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {!termsLocked && (
                    <form onSubmit={handleAddChange} className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
                      <Input
                        label="Add requested change"
                        placeholder="Clause or deliverable request"
                        value={newChangeSummary}
                        onChange={(e) => setNewChangeSummary(e.target.value)}
                        wrapperClassName="sm:col-span-2"
                      />
                      <Input
                        label="Coordinator note"
                        placeholder="Optional response"
                        value={newChangeNote}
                        onChange={(e) => setNewChangeNote(e.target.value)}
                      />
                      <div className="sm:col-span-3">
                        <Button type="submit" size="sm" variant="secondary" disabled={backend.saving}>
                          Add change
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            )}

            {detailTab === 'plan' && (
              <div className="space-y-4">
              {editableDraft&&<section className="space-y-3 border-b border-[var(--ds-border-subtle)] pb-4" aria-label="Switch publishing plan">
                <h4 className="text-sm font-semibold">Switch publishing plan</h4>
                <p className="text-xs text-[var(--ds-text-muted)]">Choose a current catalog plan. Switching resets custom commercial terms and the legal draft; previously accepted changes return to review.</p>
                <Select label="New plan" value={planChoice} onValueChange={value=>{setPlanChoice(value);setPlanConfirm(false);}} options={[{value:'',label:'Choose a plan'},...studioPlans.filter(item=>item.planId!==active.selectedPlanSnapshot.planId||item.version!==active.selectedPlanSnapshot.version).map(item=>({value:item.planId,label:item.planName+' · '+formatPaise(item.basePricePaise)}))]}/>
                {studioPlans.filter(item=>item.planId===planChoice).map(item=><div key={item.planId} className="text-sm space-y-1"><p>{item.planName} · {formatPaise(item.basePricePaise)} · {item.includedAuthorCopies} author copies</p><p>{item.royaltyTerms} · {item.publishingTimeline}</p><p className="text-xs">{item.deliverables.join(', ')}</p></div>)}
                {planChoice&&<><Input label="Reason for plan change" value={planReason} maxLength={400} onChange={e=>setPlanReason(e.target.value)}/><label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={planConfirm} onChange={e=>setPlanConfirm(e.target.checked)}/>Reset current customized terms and legal draft to prepare a new agreement revision.</label>
                <Button size="sm" variant="secondary" disabled={!planConfirm||planReason.trim().length<5||backend.saving||draftStatus!=='saved'} onClick={()=>void handlePlanSwitch()}>Switch plan &amp; create revision</Button></>}
                {planError&&<p role="alert" className="text-xs text-[var(--ds-danger-text)]">{planError}</p>}
              </section>}
              <form onSubmit={handleSaveAgreement} className="space-y-4">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-[var(--ds-text-muted)]">
                  <span>
                    Base plan:{' '}
                    <strong className="text-[var(--ds-text)]">
                      {active.selectedPlanSnapshot.planName}
                    </strong>
                  </span>
                  <span className="tabular-nums">
                    Snapshot price: {formatPaise(active.selectedPlanSnapshot.basePricePaise)}
                  </span>
                  <span className="tabular-nums">
                    Agreed total:{' '}
                    <strong className="text-[var(--ds-text)]">
                      {formatPaise(active.agreedTotalPaise)}
                    </strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label="Negotiated discount (INR)"
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={termsLocked || backend.saving}
                    value={discountInr}
                    onChange={(e) => setDiscountInr(e.target.value)}
                  />
                  <Input
                    label="Included author copies"
                    type="number"
                    min={0}
                    disabled={termsLocked || backend.saving}
                    value={includedCopies}
                    onChange={(e) => setIncludedCopies(e.target.value)}
                  />
                  <Input
                    label="Royalty terms"
                    disabled={termsLocked || backend.saving}
                    value={royaltyTerms}
                    onChange={(e) => setRoyaltyTerms(e.target.value)}
                  />
                  <Input
                    label="Publishing timeline"
                    disabled={termsLocked || backend.saving}
                    value={timeline}
                    onChange={(e) => setTimeline(e.target.value)}
                  />
                  <Select
                    label="Payment schedule mode"
                    disabled={termsLocked || backend.saving}
                    value={scheduleMode}
                    onValueChange={(v) => setScheduleMode(v as PaymentScheduleModeV1)}
                    options={[
                      { value: 'full', label: 'Full payment' },
                      { value: 'advance', label: 'Advance + balance' },
                      { value: 'installments', label: 'Installments' },
                      { value: 'milestone', label: 'Milestone-based' },
                    ]}
                  />
                  <Input
                    label="Payment schedule summary"
                    disabled={termsLocked || backend.saving}
                    value={scheduleSummary}
                    onChange={(e) => setScheduleSummary(e.target.value)}
                  />
                  <label className="block space-y-1.5 text-[12px] font-medium text-[var(--ds-slate)]">
                    <span>Additional services (Name | INR per line)</span>
                    <textarea
                      rows={3}
                      disabled={termsLocked || backend.saving}
                      value={addOnsText}
                      onChange={(e) => setAddOnsText(e.target.value)}
                      className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)]"
                    />
                  </label>
                  <label className="block space-y-1.5 text-[12px] font-medium text-[var(--ds-slate)]">
                    <span>Customized deliverables (one per line)</span>
                    <textarea
                      rows={3}
                      disabled={termsLocked || backend.saving}
                      value={deliverablesText}
                      onChange={(e) => setDeliverablesText(e.target.value)}
                      className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)]"
                    />
                  </label>
                  <label className="block space-y-1.5 text-[12px] font-medium text-[var(--ds-slate)] sm:col-span-2">
                    <span>Flexible payment installments (Label | INR | YYYY-MM-DD | Trigger — optional)</span>
                    <textarea
                      rows={3}
                      disabled={termsLocked || backend.saving}
                      value={installmentsText}
                      onChange={(e) => setInstallmentsText(e.target.value)}
                      className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)]"
                    />
                  </label>
                  <Input
                    label="Special contractual conditions"
                    disabled={termsLocked || backend.saving}
                    value={specialConditions}
                    onChange={(e) => setSpecialConditions(e.target.value)}
                    wrapperClassName="sm:col-span-2"
                  />
                  {!termsLocked && (
                    <Input
                      label="Revision summary"
                      placeholder="Short note for revision history"
                      value={revisionNote}
                      onChange={(e) => setRevisionNote(e.target.value)}
                      wrapperClassName="sm:col-span-2"
                    />
                  )}
                </div>

                {active.agreementExecuted ? (
                  <p className="text-[12px] text-[var(--ds-text-muted)]">
                    Executed agreement is immutable. Open a new revision for changes.
                  </p>
                ) : (
                  <Button type="submit" size="sm" variant="primary" disabled={termsLocked || backend.saving || draftStatus!=='saved'}>
                    Save agreement revision
                  </Button>
                )}
              </form>
              </div>
            )}

            {detailTab === 'notes' && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="space-y-4">
                  <h4 className="text-[13px] font-semibold text-[var(--ds-text)]">Consultations</h4>
                  <form onSubmit={handleAddConsultation} className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <Select
                        label="Channel"
                        value={consultChannel}
                        onValueChange={(v) => setConsultChannel(v as ConsultationChannelV1)}
                        options={[
                          { value: 'Phone', label: 'Phone' },
                          { value: 'WhatsApp', label: 'WhatsApp' },
                          { value: 'Video call', label: 'Video call' },
                          { value: 'Office visit', label: 'Office visit' },
                          { value: 'Email', label: 'Email' },
                        ]}
                      />
                      <Input
                        label="Follow-up date"
                        type="date"
                        disabled={termsLocked || backend.saving}
                        value={consultFollowUp}
                        onChange={(e) => setConsultFollowUp(e.target.value)}
                      />
                    </div>
                    <Input
                      label="Summary"
                      placeholder="Key discussion outcome"
                      disabled={termsLocked || backend.saving}
                      value={consultSummary}
                      onChange={(e) => setConsultSummary(e.target.value)}
                    />
                    <Button type="submit" size="sm" variant="secondary" disabled={termsLocked || backend.saving}>
                      Log consultation
                    </Button>
                  </form>

                  <div className="divide-y divide-[var(--ds-border-subtle)] pt-2">
                    {(active.consultations ?? []).map((c) => (
                      <div key={c.id} className="py-2.5 text-[13px]">
                        <div className="text-[12px] text-[var(--ds-text-muted)]">
                          {c.channel} · {c.coordinator} · {c.at.slice(0, 10)}
                          {c.followUpDate ? ` · Follow-up ${c.followUpDate}` : ''}
                        </div>
                        <div className="text-[var(--ds-text)]">{c.summary}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  <h4 className="text-[13px] font-semibold text-[var(--ds-text)]">Notes & responses</h4>
                  <form onSubmit={handleAddMessage} className="space-y-3">
                    <Select
                      label="Visibility"
                      value={msgVisibility}
                      onValueChange={(v) => setMsgVisibility(v as 'author_visible' | 'internal_only')}
                      options={[
                        { value: 'author_visible', label: 'Author visible' },
                        { value: 'internal_only', label: 'Internal only' },
                      ]}
                    />
                    <Input
                      label="Message"
                      disabled={isTerminal || backend.saving}
                      placeholder={msgVisibility === 'author_visible' ? 'Reply to author' : 'Private team note'}
                      value={msgBody}
                      onChange={(e) => setMsgBody(e.target.value)}
                    />
                    <Button type="submit" size="sm" variant="secondary" disabled={isTerminal || backend.saving}>
                      {msgVisibility === 'author_visible' ? 'Send reply' : 'Save note'}
                    </Button>
                  </form>

                  <div className="divide-y divide-[var(--ds-border-subtle)] pt-2">
                    {(active.messages ?? []).map((m) => (
                      <div key={m.id} className="py-2.5 text-[13px]">
                        <div className="text-[12px] text-[var(--ds-text-muted)]">
                          {m.visibility === 'author_visible' ? 'Author visible' : 'Internal'} · {m.sender} · {m.at.slice(0, 10)}
                        </div>
                        <div className="text-[var(--ds-text)]">{m.body}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {detailTab === 'history' && (
              <div className="space-y-5">
                <AgreementRevisionComparison key={active.id} request={active}/>
                <div>
                  <h4 className="mb-2 text-[12px] font-semibold text-[var(--ds-slate)]">
                    Agreement revisions ({active.agreementRevisions?.length ?? 0})
                  </h4>
                  <div className="divide-y divide-[var(--ds-border-subtle)]">
                    {(active.agreementRevisions ?? []).map((rev) => (
                      <div key={rev.revision} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px]">
                        <div>
                          <span className="font-mono text-[12px] font-semibold text-[var(--ds-text)]">
                            v{rev.revision}
                          </span>
                          <span className="mx-2 text-[var(--ds-text-muted)]">·</span>
                          <span className="text-[var(--ds-text)]">{rev.summary}</span>
                          <div className="text-[12px] text-[var(--ds-text-muted)]">
                            {rev.actorName} · {rev.at.slice(0, 10)}
                            {rev.approvedCanonicalSha256 ? ` · ${rev.approvedCanonicalSha256.slice(0, 22)}…` : ''}
                          </div>
                        </div>
                        <span className="font-mono text-[13px] tabular-nums text-[var(--ds-text)]">
                          {formatPaise(rev.agreedTotalPaise)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {(active.historicalExecutedSnapshots?.length ?? 0) > 0 && (
                  <div className="border-t border-[var(--ds-border-subtle)] pt-3">
                    <h4 className="mb-2 text-[12px] font-semibold text-[var(--ds-slate)]">
                      Executed records ({active.historicalExecutedSnapshots!.length})
                    </h4>
                    <div className="divide-y divide-[var(--ds-border-subtle)] text-[12px]">
                      {active.historicalExecutedSnapshots!.map((snap, idx) => (
                        <div key={`${snap.revision}-${idx}`} className="flex flex-wrap justify-between gap-2 py-2">
                          <span className="text-[var(--ds-text)]">
                            <strong>v{snap.revision}</strong> · {formatPaise(snap.agreedAmountPaise)} · {snap.executedAgreementRef}
                          </span>
                          <span className="font-mono text-[var(--ds-text-muted)]">
                            {snap.executedAt.slice(0, 10)} · {snap.canonicalAgreementSha256.slice(0, 22)}…
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="border-t border-[var(--ds-border-subtle)] pt-3">
                  <h4 className="mb-2 text-[12px] font-semibold text-[var(--ds-slate)]">
                    Audit log ({auditEvents.length})
                  </h4>
                  {auditEvents.length === 0 ? (
                    <p className="text-[12px] text-[var(--ds-text-muted)]">No audit records loaded.</p>
                  ) : (
                    <div className="divide-y divide-[var(--ds-border-subtle)] text-[12px]">
                      {auditEvents.map((ev) => (
                        <div key={ev.id} className="flex flex-wrap justify-between gap-2 py-2">
                          <span className="text-[var(--ds-text)]">
                            <span className="font-mono">{ev.action}</span> · {ev.actorEmail || ev.actorUid}
                          </span>
                          <span className="font-mono text-[var(--ds-text-muted)]">
                            {ev.occurredAt.slice(0, 19).replace('T', ' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
              </div>
            </details>
          </div>
        </Section>
      )}

      {active&&<Dialog open={signOpen} onOpenChange={open=>{if(!signingBusy){setSignOpen(open);if(!open)setSignError('');}}} title="Sign agreement" maxWidth="sm">
        <div className="space-y-3 min-w-0">
          <p className="text-sm break-words">{active.authorName} · {active.bookTitle}</p>
          {!active.authorId?<div className="space-y-3">
            <p role="alert" className="text-sm">Link this request to the author&apos;s CRM profile before signing. Your draft is saved.</p>
            {(signError || backend.error) && (
              <p role="alert" className="rounded-md border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3 py-2 text-xs text-[var(--ds-danger-text)] break-words">
                {signError || backend.error}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" size="sm" loading={signingBusy || backend.saving} onClick={()=>void linkAuthorFromSignDialog(false)}>
                Link author CRM profile
              </Button>
              {hasProfileConflict && (
                <Button variant="secondary" size="sm" disabled={signingBusy || backend.saving} onClick={()=>void linkAuthorFromSignDialog(true)}>
                  Sync to existing CRM profile &amp; link
                </Button>
              )}
            </div>
          </div>:<>
            <p className="text-sm">Sign the saved document and commercial terms. The linked author can then review and sign it.</p>
            <Input label="Publisher signatory name" value={publisherName} onChange={e=>{setPublisherName(e.target.value);setSignError('');}} maxLength={120} disabled={signingBusy}/>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={publisherConsent} onChange={e=>{setPublisherConsent(e.target.checked);setSignError('');}} disabled={signingBusy}/>I am authorized to sign for Astralink Publishing and electronically sign this exact agreement for the author to review and accept.</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={publisherVisual} onChange={e=>{setPublisherVisual(e.target.checked);setPublisherMark('');setSignError('');}} disabled={signingBusy}/>Add drawn or uploaded signature (optional)</label>
            {publisherVisual&&<div className="space-y-2">
              <SignaturePadCanvas value={publisherMark} onChange={v=>{setPublisherMark(v);setSignError('');}} disabled={signingBusy} label="Publisher signature appearance"/>
              {savedRasterSignature && publisherMark !== savedRasterSignature && (
                <Button variant="secondary" size="sm" disabled={signingBusy} onClick={()=>{setPublisherMark(savedRasterSignature);setSignError('');}}>
                  Use saved publisher signature
                </Button>
              )}
            </div>}
            <p className="text-xs text-[var(--ds-text-muted)]">Authenticated electronic acceptance, not a certified digital signature. Email is not automatically sent.</p>
            {(signError || backend.error) && (
              <p role="alert" className="rounded-md border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3 py-2 text-xs text-[var(--ds-danger-text)] break-words">
                {signError || backend.error}
              </p>
            )}
            <div className="space-y-1.5">
              <Button variant="primary" loading={signingBusy} disabled={signingBusy || backend.saving || Boolean(signModalDisabledReason)} onClick={()=>void handleSignAndShare()}>Sign &amp; make available</Button>
              {signModalDisabledReason && (
                <p className="text-xs text-[var(--ds-text-muted)]">{signModalDisabledReason}</p>
              )}
            </div>
          </>}
        </div>
      </Dialog>}
      <Dialog open={newOpen} onOpenChange={setNewOpen} title="Create Agreement" maxWidth="md">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select label="Publishing plan" value={newForm.planId} placeholder="Choose a plan" required onValueChange={v=>setNewForm(f=>({...f,planId:v}))} options={studioPlans.map(plan=>({value:plan.planId,label:plan.planName+' · '+formatPaise(plan.basePricePaise)}))} wrapperClassName="sm:col-span-2"/>
            {studioPlans.length===0&&<p className="text-xs sm:col-span-2 text-[var(--ds-text-muted)]">{planError||'Loading available plans…'}</p>}
            <Input
              label="Author name"
              id="manual-agreement-author-name"
              required
              value={newForm.authorName}
              onChange={(e) => setNewForm((f) => ({ ...f, authorName: e.target.value }))}
            />
            <Input
              label="Book title"
              required
              value={newForm.bookTitle}
              onChange={(e) => setNewForm((f) => ({ ...f, bookTitle: e.target.value }))}
            />
            <Input
              label="Email"
              type="email"
              required
              value={newForm.authorEmail}
              onChange={(e) => setNewForm((f) => ({ ...f, authorEmail: e.target.value }))}
            />
            <div className="sm:col-span-2"><Button type="button" size="sm" variant="secondary" loading={crmLookupBusy} disabled={!newForm.authorEmail.trim()} onClick={()=>void lookupAuthor()}>Find existing author by email</Button>{crmLookupNotice&&<p role="status" className="text-xs mt-1 break-words">{crmLookupNotice}</p>}</div>
            <Input
              label="Mobile / WhatsApp"
              id="manual-agreement-phone"
              required
              value={newForm.authorPhone}
              onChange={(e) => setNewForm((f) => ({ ...f, authorPhone: e.target.value }))}
            />
            <Input label="Language / estimated pages (optional)" value={newForm.manuscriptSummary} onChange={e=>setNewForm(f=>({...f,manuscriptSummary:e.target.value}))} wrapperClassName="sm:col-span-2"/>
            <Input
              label="Special requirements (optional)"
              value={newForm.customRequirements}
              onChange={(e) => setNewForm((f) => ({ ...f, customRequirements: e.target.value }))}
              wrapperClassName="sm:col-span-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={backend.saving} disabled={!studioPlans.some(p=>p.planId===newForm.planId)||!newForm.authorPhone.trim()}>
              Prepare Agreement
            </Button>
          </div>
        </form>
      </Dialog>

      {active && (
        <Dialog
          open={previewOpen}
          onOpenChange={setPreviewOpen}
          title="Agreement preview"
          maxWidth="lg"
        >
          <div className="space-y-4 text-[13px] min-w-0">
            <h3 className="font-semibold">Annexure A · Author &amp; package</h3>
            <dl className="divide-y divide-[var(--ds-border-subtle)]">
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Author</dt>
                <dd className="col-span-2 min-w-0 break-words text-[var(--ds-text)] font-medium">
                  {active.authorName} ({active.authorEmail})
                </dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Title</dt>
                <dd className="col-span-2 font-medium text-[var(--ds-text)]">{active.bookTitle}</dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Original plan</dt>
                <dd className="col-span-2 tabular-nums">
                  {active.selectedPlanSnapshot.planName} ·{' '}
                  {formatPaise(active.selectedPlanSnapshot.basePricePaise)}
                </dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Agreed total</dt>
                <dd className="col-span-2 font-semibold tabular-nums text-[var(--ds-text)]">
                  {formatPaise(active.agreedTotalPaise)}
                </dd>
              </div>
              <div className="grid grid-cols-3 py-2">
                <dt className="text-[var(--ds-text-muted)]">Payment schedule</dt>
                <dd className="col-span-2">
                  {active.agreementTerms?.flexiblePaymentSchedule.summary ?? '—'}
                </dd>
              </div>
              {[
                ['Requirements',active.customRequirements||'—'],
                ['Services',active.selectedPlanSnapshot.includedServices.join(' · ')],
                ['Deliverables',active.selectedPlanSnapshot.deliverables.join(' · ')],
                ['Author copies',active.selectedPlanSnapshot.includedAuthorCopies],
                ['Royalty',active.selectedPlanSnapshot.royaltyTerms],
                ['Timeline',active.selectedPlanSnapshot.publishingTimeline],
              ].map(([label,value])=><div key={label} className="grid grid-cols-3 py-2">
                <dt>{label}</dt><dd className="col-span-2 break-words">{value}</dd>
              </div>)}
              {active.agreementTerms?.flexiblePaymentSchedule.installments.map((item,i)=>
                <div className="grid grid-cols-3 py-2" key={i}><dt>{item.label}</dt>
                  <dd className="col-span-2">{[formatPaise(item.amountPaise),item.dueDate,item.trigger].filter(Boolean).join(' · ')}</dd>
                </div>)}
            </dl>
            <p className="whitespace-pre-wrap break-words leading-relaxed">{active.approvedLegalText??legalText}</p>
            {previewChanges.length>0 && <section><h3 className="font-semibold">Annexure C · Special terms</h3>
              {previewChanges.map((line,i)=><p key={i} className="whitespace-pre-wrap break-words">{line}</p>)}</section>}

          </div>
        </Dialog>
      )}

      <Dialog open={revisionOpen} onOpenChange={setRevisionOpen} title="Edit agreement" maxWidth="sm">
        <form onSubmit={handleOpenRevision} className="space-y-4">
          <Input
            label="Reason"
            required
            placeholder="Describe material scope or commercial change"
            value={revisionReason}
            onChange={(e) => setRevisionReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRevisionOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={backend.saving}>
              Edit agreement
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(closeAction)}
        onOpenChange={(open) => !open && setCloseAction(null)}
        title={closeAction === 'cancel' ? 'Cancel publishing request' : 'Reject publishing request'}
        maxWidth="sm"
      >
        <form onSubmit={handleCloseRequest} className="space-y-4">
          <Input
            label="Reason"
            required
            placeholder="State reason for audit record"
            value={closeReason}
            onChange={(e) => setCloseReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCloseAction(null)}>
              Back
            </Button>
            <Button type="submit" variant="primary" loading={backend.saving}>
              Confirm
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={returnOpen}
        onOpenChange={(open) => !open && setReturnOpen(false)}
        title="Suggest changes & return to author"
        description="The author will see your message in their dashboard and agreements inbox, edit their request, and resubmit it for review."
        maxWidth="md"
      >
        <form onSubmit={handleReturnToAuthor} className="space-y-4">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium text-[var(--ds-text)]">What should the author update?</span>
            <textarea
              required
              minLength={5}
              maxLength={1500}
              rows={4}
              value={returnNote}
              onChange={(e) => setReturnNote(e.target.value)}
              placeholder="e.g. Please confirm your legal name or update the book title before we prepare your agreement."
              className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-white p-3 text-sm text-[var(--ds-text)] focus:border-[var(--ds-navy)] focus:outline-none focus:ring-2 focus:ring-[var(--ds-navy)]/15"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReturnOpen(false)}>
              Back
            </Button>
            <Button type="submit" variant="primary" loading={backend.saving} disabled={returnNote.trim().length < 5}>
              Send back to author
            </Button>
          </div>
        </form>
      </Dialog>

      {onSaveAgreementSettings && (
        <Dialog
          open={settingsModalTab !== null}
          onOpenChange={(open) => {
            if (!open) setSettingsModalTab(null);
          }}
          title="Annexure B & Publisher Details"
          description="Changes apply live to new agreements and downloaded Draft / Executed PDFs."
          maxWidth="lg"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 border-b border-[var(--ds-border-subtle)] pb-3">
              <Button
                size="sm"
                variant={settingsModalTab === 'annexureB' ? 'primary' : 'secondary'}
                onClick={() => setSettingsModalTab('annexureB')}
              >
                Annexure B · Standard Terms
              </Button>
              <Button
                size="sm"
                variant={settingsModalTab === 'publisher' ? 'primary' : 'secondary'}
                onClick={() => setSettingsModalTab('publisher')}
              >
                Publisher Details (9 Fields)
              </Button>
            </div>
            {settingsModalTab && (
              <AgreementPreferences
                key={settingsModalTab}
                settings={publisher}
                terms={settingsModalTab === 'annexureB'}
                preview={false}
                save={async (next) => {
                  await onSaveAgreementSettings(next);
                }}
              />
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}
