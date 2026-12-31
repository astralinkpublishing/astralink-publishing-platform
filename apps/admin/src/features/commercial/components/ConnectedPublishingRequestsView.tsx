import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Archive,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSignature,
  Info,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  Send,
  SlidersHorizontal,
} from 'lucide-react';
import { Button, Dialog, EmptyState, Input, Select, Status } from '../../../design-system';
import type { StatusTone } from '../../../design-system';
import {
  PUBLISHING_REQUEST_ALLOWED_TRANSITIONS_V1,
  type CrmAuthorProfileDocumentV1,
  type PaymentScheduleModeV1,
  type PublishingRequestDocumentV1,
  type PublishingRequestStageV1,
} from '../../../backend/contracts.ts';
import { inrToPaise, paiseToInr } from '../money.ts';
import type { RegistrationSource } from '../types.ts';
import { usePublishingRequestsBackend, type StudioPlan } from '../usePublishingRequestsBackend.ts';
import AgreementProductionHandoff from './AgreementProductionHandoff';
import { AgreementSetupView, PublisherContext } from '../../agreements/AgreementPreferences';
import type { PublisherAgreementSettings } from '../../agreements/agreementModel';
import { masterDraft } from './agreementDraftTemplate';
import { fetchConnectedJson } from '../../../backend/repositories';
import SignaturePadCanvas from '../../agreements/SignaturePadCanvas';
import AgreementPdfPreview from '../../agreements/AgreementPdfPreview';
import type { CanonicalAgreementPdfInput } from '../../agreements/agreementPdf';
import { verifiedAgreementBlob, type SignedAgreementPdf } from '../../../domain/signedAgreementPdf';
import { normalizeSignatureAppearance } from '../../agreements/signatureAppearance';
import AgreementPaymentSummaryPanel from './AgreementPaymentSummaryPanel';
import type { AgreementPaymentSummary } from '../../../backend/publishingOperations';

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

function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        aria-label="Details"
        onClick={() => setOpen((v) => !v)}
        className="grid size-5 place-items-center rounded-full text-[#475569] transition hover:bg-white/90 hover:text-[#0A2A66]"
      >
        <Info className="size-3.5" />
      </button>
      {open && (
        <span className="absolute left-0 top-7 z-30 w-72 rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs font-normal leading-relaxed text-[#334155] shadow-lg">
          {text}
        </span>
      )}
    </span>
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
  const isSetupView = folder === 'setup';
  const queue =
    folder === 'completed' ? 'completed' : folder === 'in-progress' ? 'progress' : 'requests';
  const [showArchive, setShowArchive] = useState(false);

  useEffect(() => {
    setShowArchive(false);
    setSelectedId('');
  }, [folder]);

  const contextPublisher = useContext(PublisherContext);
  const publisher = agreementSettings ?? contextPublisher;

  const [notice, setNotice] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [signOpen, setSignOpen] = useState(false);
  const [closeAction, setCloseAction] = useState<'cancel' | 'reject' | null>(null);
  const [closeReason, setCloseReason] = useState('');
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnNote, setReturnNote] = useState('');
  const [profileConflict, setProfileConflict] = useState(false);

  const [financeLinkBusy, setFinanceLinkBusy] = useState(false);
  const [financeLink, setFinanceLink] = useState<{
    requestId: string;
    items: { id: string; title: string }[];
    projectId: string | null;
    truncated: boolean;
    financeOnly?: boolean;
    canReserveFinanceProject?: boolean;
  } | null>(null);
  const [financeProject, setFinanceProject] = useState('');
  const [crmLookupBusy, setCrmLookupBusy] = useState(false);
  const [crmLookupNotice, setCrmLookupNotice] = useState('');
  const [directLinkBusy, setDirectLinkBusy] = useState(false);
  const [directLinksByReq, setDirectLinksByReq] = useState<Record<string, string>>({});

  // Linked Author Profile details fetched automatically for PDF enrichment
  const [linkedProfile, setLinkedProfile] = useState<{
    id: string;
    penName?: string;
    address?: string;
    panNumber?: string;
    phone?: string;
  } | null>(null);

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

  const requestRefreshRef = useRef(backend.refresh);
  requestRefreshRef.current = backend.refresh;

  useEffect(() => {
    if (selectedId || newOpen || isSetupView || backend.saving || backend.loading || backend.loadingMore || backend.items.length > 20) {
      return;
    }
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') requestRefreshRef.current();
    };
    const timer = window.setInterval(refreshVisible, 60000);
    window.addEventListener('focus', refreshVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshVisible);
    };
  }, [selectedId, newOpen, isSetupView, backend.saving, backend.loading, backend.loadingMore, backend.items.length]);

  const active = useMemo(
    () => backend.items.find((r) => r.id === selectedId) ?? null,
    [backend.items, selectedId],
  );

  // Pull canonical Author Profile details (AST-AT-001, Address, Pen Name, PAN) for PDF rendering
  useEffect(() => {
    setLinkedProfile(null);
    if (!active?.authorId || !apiBaseUrl) return;
    let alive = true;
    const base = apiBaseUrl.trim().replace(/\/+$/, '') || null;
    const token = getBearerToken ?? (async () => null);
    void fetchConnectedJson<{ author?: Record<string, unknown> }>(
      base,
      token,
      'Author profile',
      `/api/v1/authors/${encodeURIComponent(active.authorId)}/profile`,
      { method: 'GET' },
    )
      .then((res) => {
        if (!alive || !res?.author) return;
        const a = res.author;
        setLinkedProfile({
          id: String(a.id ?? active.authorId),
          penName: typeof a.penName === 'string' ? a.penName : '',
          address:
            (typeof a.address === 'string' && a.address) ||
            (typeof a.location === 'string' ? a.location : ''),
          panNumber: typeof a.panNumber === 'string' ? a.panNumber : '',
          phone:
            (typeof a.mobileNumber === 'string' && a.mobileNumber) ||
            (typeof a.phone === 'string' ? a.phone : ''),
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [active?.authorId, apiBaseUrl, getBearerToken]);

  useEffect(() => {
    if (financeLinkBusy || !active?.agreementExecuted || active.executionMethod !== 'first_party_electronic_acceptance') {
      return;
    }
    let current = true;
    const id = active.id;
    const load = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const result = await fetchConnectedJson<{
          items: { id: string; title: string }[];
          projectId: string | null;
          truncated: boolean;
          financeOnly?: boolean;
          canReserveFinanceProject?: boolean;
        }>(
          apiBaseUrl?.trim().replace(/\/+$/, '') || null,
          getBearerToken ?? (async () => null),
          'Agreement finance',
          '/api/v1/publishing-requests/' + encodeURIComponent(id) + '/finance-link',
          { method: 'GET' },
        );
        if (current) setFinanceLink({ requestId: id, ...result });
      } catch {
        // Manual refresh remains available
      }
    };
    void load();
    return () => {
      current = false;
    };
  }, [active?.id, active?.revision, active?.agreementExecuted, active?.executionMethod, apiBaseUrl, getBearerToken, financeLinkBusy]);

  const [executedPdfBlob, setExecutedPdfBlob] = useState<Blob | null>(null);
  const [executedPdfLoading, setExecutedPdfLoading] = useState(false);
  const [executedPdfError, setExecutedPdfError] = useState('');

  useEffect(() => {
    let current = true;
    if (!active?.agreementExecuted || active.executionMethod !== 'first_party_electronic_acceptance' || !active.approvedRevision) {
      setExecutedPdfBlob(null);
      setExecutedPdfLoading(false);
      setExecutedPdfError('');
      return;
    }
    const id = active.id;
    const rev = active.approvedRevision;
    setExecutedPdfLoading(true);
    setExecutedPdfError('');
    void fetchConnectedJson<SignedAgreementPdf>(
      apiBaseUrl?.trim().replace(/\/+$/, '') || null,
      getBearerToken ?? (async () => null),
      'Agreement archive',
      '/api/v1/publishing-requests/' + encodeURIComponent(id) + '/agreement-pdf/' + rev,
      { method: 'GET' },
    )
      .then(async (file) => verifiedAgreementBlob(file, id, rev))
      .then((blob) => {
        if (current) setExecutedPdfBlob(blob);
      })
      .catch((err) => {
        if (current) setExecutedPdfError(err instanceof Error ? err.message : 'Unable to load executed PDF.');
      })
      .finally(() => {
        if (current) setExecutedPdfLoading(false);
      });
    return () => {
      current = false;
    };
  }, [active?.id, active?.approvedRevision, active?.agreementExecuted, active?.executionMethod, apiBaseUrl, getBearerToken]);

  // Below-PDF 3-in-1 Customization State
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [customTab, setCustomTab] = useState<'profile' | 'plan' | 'annexure'>('profile');
  const [customSaving, setCustomSaving] = useState(false);
  const [draftSyncKey, setDraftSyncKey] = useState('');

  // Tab 1: Profile & Book fields
  const [editAuthorName, setEditAuthorName] = useState('');
  const [editPenName, setEditPenName] = useState('');
  const [editAuthorPhone, setEditAuthorPhone] = useState('');
  const [editAuthorGovtId, setEditAuthorGovtId] = useState('');
  const [editBillingAddress, setEditBillingAddress] = useState('');
  const [editBookTitle, setEditBookTitle] = useState('');
  const [editLanguage, setEditLanguage] = useState('');
  const [editGenre, setEditGenre] = useState('');
  const [editManuscriptSummary, setEditManuscriptSummary] = useState('');

  // Tab 2: Plan & Extra Items fields
  const [studioPlans, setStudioPlans] = useState<StudioPlan[]>([]);
  const [planChoice, setPlanChoice] = useState('');
  const [planError, setPlanError] = useState('');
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

  // Tab 3: Annexure Direct Edit + Optional Reply Note
  const [legalText, setLegalText] = useState('');
  const [draftVersion, setDraftVersion] = useState(0);
  const [replyNoteToAuthor, setReplyNoteToAuthor] = useState('');

  // Signing modal state
  const [publisherName, setPublisherName] = useState('');
  const [publisherConsent, setPublisherConsent] = useState(false);
  const [publisherVisual, setPublisherVisual] = useState(false);
  const [publisherMark, setPublisherMark] = useState('');
  const [signingBusy, setSigningBusy] = useState(false);
  const [signError, setSignError] = useState('');

  if (active && `${active.id}:${active.revision}` !== draftSyncKey) {
    setDraftSyncKey(`${active.id}:${active.revision}`);
    setEditAuthorName(active.authorName);
    setEditPenName(active.penName ?? linkedProfile?.penName ?? '');
    setEditAuthorPhone(active.authorPhone || linkedProfile?.phone || '');
    setEditAuthorGovtId(active.authorGovtId ?? linkedProfile?.panNumber ?? '');
    setEditBillingAddress(active.billingAddress ?? linkedProfile?.address ?? '');
    setEditBookTitle(active.bookTitle);
    setEditLanguage(active.language ?? '');
    setEditGenre(active.genre ?? '');
    setEditManuscriptSummary(active.manuscriptSummary ?? '');

    const terms = active.agreementTerms;
    setPlanChoice(active.selectedPlanSnapshot.planId);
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
    setLegalText(active.approvedLegalText ?? active.legalDraft?.text ?? masterDraft(active, publisher));
    setDraftVersion(active.legalDraft?.version ?? 0);
    setPublisherName(publisher.signatoryName?.trim() || '');
    setPublisherConsent(false);
    setPublisherVisual(false);
    setPublisherMark('');
    setSignError('');
  }

  // Hydrate missing profile fields into customization inputs once linkedProfile arrives
  useEffect(() => {
    if (!linkedProfile || !active) return;
    if (!editPenName && linkedProfile.penName) setEditPenName(linkedProfile.penName);
    if (!editBillingAddress && linkedProfile.address) setEditBillingAddress(linkedProfile.address);
    if (!editAuthorGovtId && linkedProfile.panNumber) setEditAuthorGovtId(linkedProfile.panNumber);
  }, [linkedProfile, active?.id]);

  useEffect(() => {
    if (!backend.configured) return;
    let cancelled = false;
    void backend
      .listStudioPlans()
      .then((result) => {
        if (!cancelled) setStudioPlans(result.plans);
      })
      .catch((err) => {
        if (!cancelled) setPlanError(err instanceof Error ? err.message : 'Plan catalog unavailable.');
      });
    return () => {
      cancelled = true;
    };
  }, [backend.configured, backend.listStudioPlans]);

  const isTerminal = Boolean(
    active &&
      (active.stage === 'cancelled' ||
        active.stage === 'rejected' ||
        active.stage === 'author_activation'),
  );
  const allowedTransitions = active ? PUBLISHING_REQUEST_ALLOWED_TRANSITIONS_V1[active.stage] : [];

  const stripLegacyPromoTag = (raw: string) =>
    raw.replace(/\[Promo Code(?: Applied)?:\s*[^\]]+\]/gi, '').trim();

  const activePromoSummary = useMemo(() => {
    if (!active) return null;
    if (active.promotion && active.promotion.code) {
      return {
        code: active.promotion.code,
        originalPaise: active.promotion.originalPaise ?? active.selectedPlanSnapshot.basePricePaise,
        discountPaise: active.promotion.discountPaise,
        payablePaise: active.promotion.payablePaise ?? active.agreedTotalPaise,
      };
    }
    const specCond = active.agreementTerms?.specialConditions ?? '';
    const specMatch = specCond.match(/^Promo\s+([A-Z0-9_-]+)\s+on\s+/i);
    if (specMatch && (active.agreementTerms?.negotiatedDiscountPaise ?? 0) > 0) {
      return {
        code: specMatch[1].toUpperCase(),
        originalPaise: active.selectedPlanSnapshot.basePricePaise,
        discountPaise: active.agreementTerms?.negotiatedDiscountPaise ?? 0,
        payablePaise: active.agreedTotalPaise,
      };
    }
    const tagBlob = [
      active.customRequirements ?? '',
      ...(active.planCustomizationThread ?? []).map((c) => c.body),
    ].join(' ');
    const tagMatch = tagBlob.match(/\[Promo Code(?: Applied)?:\s*([A-Z0-9_-]+)/i);
    if (tagMatch) {
      const disc =
        active.agreementTerms?.negotiatedDiscountPaise ??
        Math.max(0, active.selectedPlanSnapshot.basePricePaise - active.agreedTotalPaise);
      return {
        code: tagMatch[1].toUpperCase(),
        originalPaise: active.selectedPlanSnapshot.basePricePaise,
        discountPaise: disc,
        payablePaise: active.agreedTotalPaise,
      };
    }
    return null;
  }, [active]);

  // Aggregate genuine author comments / change requests (excluding promo code tags)
  const authorComments = useMemo(() => {
    if (!active) return [];
    const list: Array<{ key: string; label: string; text: string; at?: string }> = [];
    if (active.authorAgreementReview?.decision === 'changes_requested' && active.authorAgreementReview.note) {
      const cleaned = stripLegacyPromoTag(active.authorAgreementReview.note);
      if (cleaned) {
        list.push({
          key: 'review-note',
          label: 'Change Request',
          text: cleaned,
          at: active.authorAgreementReview.at,
        });
      }
    }
    for (const c of active.agreementCustomizationThread ?? []) {
      const cleaned = c.authorRole === 'author' ? stripLegacyPromoTag(c.body) : '';
      if (cleaned) {
        list.push({ key: `ag-${c.id}`, label: 'Agreement Note', text: cleaned, at: c.at });
      }
    }
    for (const c of active.planCustomizationThread ?? []) {
      const cleaned = c.authorRole === 'author' ? stripLegacyPromoTag(c.body) : '';
      if (cleaned) {
        list.push({ key: `pl-${c.id}`, label: 'Plan Note', text: cleaned, at: c.at });
      }
    }
    for (const p of active.clauseProposals ?? []) {
      if (p.status === 'pending') {
        list.push({
          key: `cl-${p.id}`,
          label: 'Clause Request',
          text: `${p.proposedText}${p.reason ? ` (${p.reason})` : ''}`,
        });
      }
    }
    const cleanReq = stripLegacyPromoTag(active.customRequirements ?? '');
    if (cleanReq) {
      list.push({
        key: 'req-custom',
        label: 'Initial Note',
        text: cleanReq,
      });
    }
    const seen = new Set<string>();
    return list.filter((item) => {
      const sig = item.text.trim().toLowerCase();
      if (seen.has(sig)) return false;
      seen.add(sig);
      return true;
    });
  }, [active]);

  const adminPdfInput = useMemo<CanonicalAgreementPdfInput | null>(() => {
    if (!active) return null;
    const plan = active.selectedPlanSnapshot;
    const t = active.agreementTerms;
    const variations: Array<[string, string]> = [];
    if (t?.negotiatedDiscountPaise) {
      variations.push([
        'Negotiated Discount',
        `INR ${(t.negotiatedDiscountPaise / 100).toFixed(2)}`,
      ]);
    }
    for (const svc of t?.additionalServices ?? []) {
      variations.push([
        svc.pricePaise > 0 ? 'Extra Item / Add-on' : 'Included Extra Item',
        svc.pricePaise > 0
          ? `${svc.name} · INR ${(svc.pricePaise / 100).toFixed(2)}`
          : `${svc.name} · Included`,
      ]);
    }
    for (const item of active.requestedChanges ?? []) {
      if (item.status === 'accepted') {
        variations.push([
          'Agreed Point',
          [item.summary, item.decisionNote].filter(Boolean).join(' · '),
        ]);
      }
    }
    const docText =
      (customizeOpen ? legalText : active.approvedLegalText || active.legalDraft?.text || legalText) ||
      masterDraft(active, publisher);

    return {
      agreementId: active.id,
      revision: active.approvedRevision || active.revision || 1,
      authorId: active.authorId ?? linkedProfile?.id ?? null,
      bookTitle: customizeOpen ? editBookTitle || active.bookTitle : active.bookTitle,
      bookLanguage: customizeOpen ? editLanguage || active.language : active.language,
      bookGenre: customizeOpen ? editGenre || active.genre : active.genre,
      manuscriptSummary: customizeOpen
        ? editManuscriptSummary || active.manuscriptSummary
        : active.manuscriptSummary,
      authorName: customizeOpen ? editAuthorName || active.authorName : active.authorName,
      authorEmail: active.authorEmail,
      authorPhone:
        (customizeOpen ? editAuthorPhone : active.authorPhone) || linkedProfile?.phone || '',
      authorGovtId:
        (customizeOpen ? editAuthorGovtId : active.authorGovtId) || linkedProfile?.panNumber || '',
      penName: (customizeOpen ? editPenName : active.penName) || linkedProfile?.penName || '',
      billingAddress:
        (customizeOpen ? editBillingAddress : active.billingAddress) ||
        linkedProfile?.address ||
        '',
      planName: plan.planName,
      basePricePaise: plan.basePricePaise,
      agreedAmountPaise: active.agreedTotalPaise,
      includedAuthorCopies: t?.includedAuthorCopies ?? plan.includedAuthorCopies,
      royaltyTerms: t?.royaltyTerms ?? plan.royaltyTerms,
      publishingTimeline: t?.publishingTimeline ?? plan.publishingTimeline,
      paymentScheduleSummary: t?.flexiblePaymentSchedule?.summary,
      installments: t?.flexiblePaymentSchedule?.installments,
      includedServices: plan.includedServices,
      deliverables: t?.customizedDeliverables?.length
        ? t.customizedDeliverables
        : plan.deliverables,
      customRequirements: stripLegacyPromoTag(active.customRequirements ?? '') || undefined,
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
  }, [
    active,
    customizeOpen,
    legalText,
    publisher,
    linkedProfile,
    editBookTitle,
    editLanguage,
    editGenre,
    editManuscriptSummary,
    editAuthorName,
    editAuthorPhone,
    editAuthorGovtId,
    editPenName,
    editBillingAddress,
  ]);

  if (!backend.configured) {
    return (
      <div className="rounded-2xl border border-[#DCE4EF] bg-white p-6">
        <EmptyState
          title="Service not connected"
          description="Requests and agreements are unavailable. Contact the administrator."
        />
      </div>
    );
  }

  async function lookupAuthor() {
    if (crmLookupBusy || !newForm.authorEmail.trim()) return;
    const email = newForm.authorEmail.trim().toLowerCase();
    setCrmLookupBusy(true);
    setCrmLookupNotice('');
    try {
      const result = await fetchConnectedJson<{ items: CrmAuthorProfileDocumentV1[] }>(
        apiBaseUrl?.trim().replace(/\/+$/, '') || null,
        getBearerToken ?? (async () => null),
        'CRM',
        '/api/v1/crm/authors?limit=20&search=' + encodeURIComponent(email),
        { method: 'GET' },
      );
      const matches = result.items.filter((a) => a.email.trim().toLowerCase() === email);
      if (matches.length !== 1) {
        setCrmLookupNotice(
          matches.length
            ? 'Multiple profiles found.'
            : 'No existing author found — a new AST-AT ID will be assigned.',
        );
        return;
      }
      const match = matches[0];
      setNewForm((form) =>
        form.authorEmail.trim().toLowerCase() === email
          ? {
              ...form,
              authorName: match.name,
              authorPhone: match.phone || match.whatsapp || form.authorPhone,
            }
          : form,
      );
      setCrmLookupNotice(`Loaded ${match.name} (${match.id}).`);
    } catch (err) {
      setCrmLookupNotice(err instanceof Error ? err.message : 'Unable to look up author.');
    } finally {
      setCrmLookupBusy(false);
    }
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
      setCustomizeOpen(false);
      setCrmLookupNotice('');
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
      setNotice(`Agreement request created.`);
    } catch {
      // backend.error shown
    }
  }

  // Unified 3-in-1 Customization Save -> Updates Profile/Book, Plan/Extra Items, and Annexure & Refreshes Live PDF!
  async function handleSaveAllCustomizations() {
    if (!active || customSaving || backend.saving) return;
    setCustomSaving(true);
    setNotice('');
    backend.setError('');
    try {
      let current = active;

      // 1. If already approved or awaiting signature, automatically unlock a new revision
      if (
        current.approvedCanonicalSha256 ||
        current.stage === 'approved' ||
        current.stage === 'awaiting_signature'
      ) {
        current = await backend.openRevision(current.id, {
          expectedRevision: current.revision,
          reason: replyNoteToAuthor.trim() || 'Customized agreement details',
          actorName: defaultActor,
        });
      } else if (current.stage === 'request_received' || current.stage === 'under_review') {
        current = await backend.updateReview(current.id, {
          expectedRevision: current.revision,
          stage: 'consultation',
        });
      }

      // 2. Link / assign sequential AST-AT-001 Author Profile if not linked yet
      if (!current.authorId) {
        try {
          current = await backend.prepareStudioAuthor(current.id, current.revision);
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('Existing author name or email differs')) {
            setProfileConflict(true);
          }
        }
      }

      // 3. Save Profile & Book details
      current = await backend.updateDetails(current.id, {
        expectedRevision: current.revision,
        authorName: editAuthorName.trim() || current.authorName,
        authorPhone: editAuthorPhone.trim(),
        penName: editPenName.trim(),
        billingAddress: editBillingAddress.trim(),
        authorGovtId: editAuthorGovtId.trim().toUpperCase(),
        bookTitle: editBookTitle.trim() || current.bookTitle,
        language: editLanguage.trim(),
        genre: editGenre.trim(),
        manuscriptSummary: editManuscriptSummary.trim(),
      });

      // 4. Switch base plan if changed
      if (planChoice && planChoice !== current.selectedPlanSnapshot.planId) {
        const chosenPlan = studioPlans.find((p) => p.planId === planChoice);
        if (chosenPlan) {
          current = await backend.switchStudioPlan(current.id, {
            planId: chosenPlan.planId,
            planVersion: chosenPlan.version,
            expectedRevision: current.revision,
            expectedDraftVersion: current.legalDraft?.version ?? draftVersion,
            confirmReset: true,
            reason: 'Updated publishing plan',
          });
        }
      }

      // 5. Save Plan Details + Extra Items Sub-Box
      const additionalServices = addOnsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, idx) => {
          const [namePart, pricePart] = line.split('|').map((p) => p.trim());
          return {
            id: `SVC-${String(idx + 1).padStart(2, '0')}`,
            name: namePart || `Extra Item ${idx + 1}`,
            pricePaise: inrToPaise(Number(pricePart || '0'), `Extra item #${idx + 1}`),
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
            amountPaise: inrToPaise(Number(amountPart || '0'), `Installment #${idx + 1}`),
            dueDate: duePart || null,
            trigger: triggerPart || '',
          };
        });

      const deliverables = deliverablesText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      current = await backend.customizeAgreement(current.id, {
        expectedRevision: current.revision,
        additionalServices,
        negotiatedDiscountPaise: inrToPaise(Number(discountInr || '0'), 'Discount'),
        customizedDeliverables:
          deliverables.length > 0 ? deliverables : current.selectedPlanSnapshot.deliverables,
        includedAuthorCopies: Number(includedCopies || '0'),
        royaltyTerms: royaltyTerms.trim() || current.selectedPlanSnapshot.royaltyTerms,
        publishingTimeline: timeline.trim() || current.selectedPlanSnapshot.publishingTimeline,
        specialConditions: specialConditions.trim(),
        flexiblePaymentSchedule: {
          mode: scheduleMode,
          summary: scheduleSummary.trim() || '100% upon agreement execution',
          installments,
        },
        revisionSummary: replyNoteToAuthor.trim() || 'Updated agreement customization.',
        actorName: defaultActor,
      });

      // 6. Save Direct Annexure Text for this agreement
      const cleanAnnexure = (legalText.trim() || masterDraft(current, publisher)).replace(
        /\[REVIEW:[^\]]*\]/gi,
        'Non-exclusive, worldwide print and digital rights; Author retains 100% copyright.',
      );
      const savedDraft = await backend.saveStudioDraft(current.id, {
        text: cleanAnnexure,
        expectedRevision: current.revision,
        expectedDraftVersion: current.legalDraft?.version ?? draftVersion,
      });
      current = savedDraft;
      setLegalText(cleanAnnexure);
      setDraftVersion(savedDraft.legalDraft?.version ?? draftVersion);

      // 7. Post optional reply note to Author Portal
      if (replyNoteToAuthor.trim()) {
        current = await backend.addCustomizationComment(current.id, {
          expectedRevision: current.revision,
          thread: 'agreement',
          body: replyNoteToAuthor.trim(),
          kind: 'reply',
          channel: 'Portal',
          actorName: defaultActor,
        });
        setReplyNoteToAuthor('');
      }

      setDraftSyncKey(`${current.id}:${current.revision}`);
      setNotice('Customizations saved and PDF preview updated. Ready to Sign & Forward.');
    } catch (err) {
      if (err instanceof Error && !backend.error) {
        backend.setError(err.message);
      }
    } finally {
      setCustomSaving(false);
    }
  }

  // One-click Prepare + Open Sign & Forward Modal
  async function handlePrepareAndOpenSign() {
    if (!active || signingBusy || backend.saving) return;
    setSignError('');
    backend.setError('');
    setProfileConflict(false);
    setPublisherName(publisher.signatoryName?.trim() || defaultActor || '');
    setPublisherConsent(false);
    setPublisherVisual(false);
    setPublisherMark('');

    // Auto-prepare stage, AST-AT-001 author profile, and default Master Annexure if untouched
    if (
      !active.authorId ||
      active.stage === 'request_received' ||
      active.stage === 'under_review' ||
      (!active.legalDraft?.text && !active.approvedLegalText)
    ) {
      setSigningBusy(true);
      try {
        let current = active;
        if (current.stage === 'request_received' || current.stage === 'under_review') {
          current = await backend.updateReview(current.id, {
            expectedRevision: current.revision,
            stage: 'consultation',
          });
        }
        if (!current.authorId) {
          current = await backend.prepareStudioAuthor(current.id, current.revision);
        }
        if (!current.legalDraft?.text && !current.approvedLegalText) {
          const defaultText = (legalText.trim() || masterDraft(current, publisher)).replace(
            /\[REVIEW:[^\]]*\]/gi,
            'Non-exclusive, worldwide print and digital rights; Author retains 100% copyright.',
          );
          const saved = await backend.saveStudioDraft(current.id, {
            text: defaultText,
            expectedRevision: current.revision,
            expectedDraftVersion: current.legalDraft?.version ?? 0,
          });
          setLegalText(defaultText);
          setDraftVersion(saved.legalDraft?.version ?? 1);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to prepare agreement.';
        if (msg.includes('Existing author name or email differs')) {
          setProfileConflict(true);
        }
        backend.setError(msg);
        setSigningBusy(false);
        return;
      }
      setSigningBusy(false);
    }

    setSignOpen(true);
  }

  async function handleSyncProfileConflict() {
    if (!active || backend.saving) return;
    setNotice('');
    try {
      let current = active;
      if (current.stage === 'request_received' || current.stage === 'under_review') {
        current = await backend.updateReview(current.id, {
          expectedRevision: current.revision,
          stage: 'consultation',
        });
      }
      current = await backend.prepareStudioAuthor(current.id, current.revision, {
        syncNameToExistingProfile: true,
      });
      setProfileConflict(false);
      setNotice(`Synced with existing author profile (${current.authorId}).`);
    } catch {
      // backend.error shown
    }
  }

  const savedRasterSignature = /^data:image\/(?:png|jpeg|jpg);base64,/i.test(
    publisher.adminSignatureDataUrl?.trim() ?? '',
  )
    ? publisher.adminSignatureDataUrl.trim()
    : '';

  async function handleSignAndShare() {
    if (!active || signingBusy || backend.saving) return;
    if (!active.authorId) {
      setSignError('Author profile is not linked yet.');
      return;
    }
    if (publisherName.trim().length < 2) {
      setSignError('Enter the authorized signatory name.');
      return;
    }
    if (!publisherConsent) {
      setSignError('Confirm the authorization checkbox.');
      return;
    }
    if (publisherVisual && !publisherMark) {
      setSignError('Draw/upload a signature or uncheck the visual signature option.');
      return;
    }

    setSigningBusy(true);
    setSignError('');
    backend.setError('');
    setNotice('');
    try {
      let current = active;
      let effectiveVersion = current.legalDraft?.version ?? draftVersion;
      const effectiveLegalText = (
        legalText.trim() ||
        current.legalDraft?.text?.trim() ||
        current.approvedLegalText?.trim() ||
        masterDraft(current, publisher)
      ).replace(
        /\[REVIEW:[^\]]*\]/gi,
        'Non-exclusive, worldwide print and digital rights; Author retains 100% copyright.',
      );

      if (!current.legalDraft || current.legalDraft.text !== effectiveLegalText) {
        const saved = await backend.saveStudioDraft(current.id, {
          text: effectiveLegalText,
          expectedRevision: current.revision,
          expectedDraftVersion: effectiveVersion,
        });
        current = saved;
        effectiveVersion = saved.legalDraft?.version ?? effectiveVersion;
        setDraftVersion(effectiveVersion);
      }

      const appearance = publisherVisual
        ? await normalizeSignatureAppearance(publisherMark)
        : savedRasterSignature
          ? await normalizeSignatureAppearance(savedRasterSignature).catch(() => null)
          : null;

      await backend.approveAgreement(current.id, {
        expectedRevision: current.revision,
        sendForSignature: true,
        executionMode: 'first_party',
        legalText: effectiveLegalText,
        expectedDraftVersion: effectiveVersion,
        actorName: defaultActor,
        publisherSignature: {
          typedName: publisherName.trim(),
          consent: true,
          consentVersion: '1.0.0',
          appearance,
        },
      });
      setSignOpen(false);
      setCustomizeOpen(false);
      setNotice('Signed and forwarded to the Author Portal for E-Sign.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign agreement.';
      setSignError(msg);
      backend.setError(msg);
    } finally {
      setSigningBusy(false);
    }
  }

  async function handleReturnToAuthor(e: FormEvent) {
    e.preventDefault();
    if (!active || backend.saving) return;
    setNotice('');
    try {
      await backend.returnToAuthor(active.id, {
        expectedRevision: active.revision,
        note: returnNote.trim(),
        actorName: defaultActor,
      });
      setReturnNote('');
      setReturnOpen(false);
      setProfileConflict(false);
      setNotice('Returned to author with note.');
    } catch {
      // backend.error shown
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
      setNotice('Moved to archive.');
    } catch {
      // backend.error shown
    }
  }

  async function handleDownloadExecutedPdf() {
    if (!active || signingBusy) return;
    setSigningBusy(true);
    backend.setError('');
    try {
      const file = await fetchConnectedJson<{ name: string; base64: string }>(
        apiBaseUrl?.trim().replace(/\/+$/, '') || null,
        getBearerToken ?? (async () => null),
        'Agreement archive',
        '/api/v1/publishing-requests/' + encodeURIComponent(active.id) + '/agreement-pdf/' + active.approvedRevision,
        { method: 'GET' },
      );
      const bytes = Uint8Array.from(atob(file.base64), (ch) => ch.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      backend.setError(err instanceof Error ? err.message : 'Unable to download PDF.');
    } finally {
      setSigningBusy(false);
    }
  }

  async function handleDownloadDraftPdf() {
    if (!adminPdfInput || signingBusy) return;
    setSigningBusy(true);
    backend.setError('');
    try {
      const { downloadCanonicalAgreementDraftPdf } = await import('../../agreements/agreementPdf');
      await downloadCanonicalAgreementDraftPdf(adminPdfInput);
    } catch (err) {
      backend.setError(err instanceof Error ? err.message : 'Unable to generate PDF.');
    } finally {
      setSigningBusy(false);
    }
  }

  async function handleIssueDirectSigningLink() {
    if (!active || !active.firstPartyPublisherSignature || active.agreementExecuted || directLinkBusy) {
      return;
    }
    setDirectLinkBusy(true);
    backend.setError('');
    try {
      const base = apiBaseUrl?.trim().replace(/\/+$/, '') || null;
      const token = getBearerToken ?? (async () => null);
      const res = await fetchConnectedJson<{
        token: string;
        signingPath: string;
        expiresAt: string;
      }>(
        base,
        token,
        'Direct signing link',
        `/api/v1/publishing-requests/${encodeURIComponent(active.id)}/direct-signing-link`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      const publicOrigin =
        String(import.meta.env.VITE_ASTRALINK_PUBLISHING_ORIGIN ?? '').trim().replace(/\/+$/, '') ||
        window.location.origin;
      const fullUrl = `${publicOrigin}${res.signingPath}`;
      setDirectLinksByReq((prev) => ({ ...prev, [active.id]: fullUrl }));
      try {
        await navigator.clipboard?.writeText(fullUrl);
        setNotice('Direct no-login signing link generated and copied to clipboard.');
      } catch {
        setNotice('Direct no-login signing link generated.');
      }
    } catch (err) {
      backend.setError(err instanceof Error ? err.message : 'Unable to generate direct signing link.');
    } finally {
      setDirectLinkBusy(false);
    }
  }

  async function connectFinance(confirm = false, reserve = false) {
    if (!active?.agreementExecuted || financeLinkBusy) return;
    const id = active.id;
    setFinanceLinkBusy(true);
    backend.setError('');
    try {
      const base = apiBaseUrl?.trim().replace(/\/+$/, '') || null;
      const token = getBearerToken ?? (async () => null);
      const path = '/api/v1/publishing-requests/' + encodeURIComponent(id) + '/finance-link';
      if (reserve) {
        const result = await fetchConnectedJson<{ projectId: string; financeOnly: boolean }>(
          base,
          token,
          'Agreement finance',
          path.replace('/finance-link', '/reserve-finance-project'),
          { method: 'POST', body: JSON.stringify({ expectedRevision: active.revision }) },
        );
        setFinanceLink((prev) =>
          prev?.requestId === id
            ? { ...prev, projectId: result.projectId, financeOnly: result.financeOnly, canReserveFinanceProject: false }
            : prev,
        );
      } else if (confirm && financeProject) {
        const result = await fetchConnectedJson<{ projectId: string }>(
          base,
          token,
          'Agreement finance',
          path,
          { method: 'POST', body: JSON.stringify({ projectId: financeProject, expectedRevision: active.revision }) },
        );
        setFinanceLink((prev) => (prev?.requestId === id ? { ...prev, projectId: result.projectId } : prev));
      } else {
        const result = await fetchConnectedJson<{
          items: { id: string; title: string }[];
          projectId: string | null;
          truncated: boolean;
          financeOnly?: boolean;
          canReserveFinanceProject?: boolean;
        }>(base, token, 'Agreement finance', path, { method: 'GET' });
        setFinanceLink({ requestId: id, ...result });
      }
    } catch (err) {
      backend.setError(err instanceof Error ? err.message : 'Unable to link project.');
    } finally {
      setFinanceLinkBusy(false);
    }
  }

  const isArchivedRow = (row: PublishingRequestDocumentV1) =>
    row.stage === 'cancelled' || row.stage === 'rejected';
  const category = (row: PublishingRequestDocumentV1): 'requests' | 'progress' | 'completed' =>
    row.agreementExecuted || row.stage === 'author_activation'
      ? 'completed'
      : row.stage === 'request_received'
        ? 'requests'
        : 'progress';
  const friendlyStatus = (row: PublishingRequestDocumentV1) =>
    row.agreementExecuted
      ? 'Completed · Signed'
      : row.stage === 'cancelled'
        ? 'Cancelled'
        : row.stage === 'rejected'
          ? 'Rejected'
          : (row.clauseProposals ?? []).some((item) => item.status === 'pending') ||
              row.authorAgreementReview?.decision === 'changes_requested'
            ? 'Changes Requested'
            : row.stage === 'awaiting_signature'
              ? 'Sent · Awaiting Author'
              : row.stage === 'request_received'
                ? 'New Request'
                : 'In Progress';

  const counts = {
    requests: backend.items.filter((r) => !isArchivedRow(r) && category(r) === 'requests').length,
    progress: backend.items.filter((r) => !isArchivedRow(r) && category(r) === 'progress').length,
    completed: backend.items.filter((r) => !isArchivedRow(r) && category(r) === 'completed').length,
    archived: backend.items.filter(isArchivedRow).length,
  };
  const directoryRows = backend.items.filter((row) =>
    showArchive ? isArchivedRow(row) : !isArchivedRow(row) && category(row) === queue,
  );

  const hasProfileConflict = Boolean(
    active &&
      !active.agreementExecuted &&
      (profileConflict || backend.error.includes('Existing author name or email differs')),
  );
  const contactPhone = active?.authorPhone?.replace(/[^+\d]/g, '') ?? '';
  const whatsappPhone = contactPhone.startsWith('+')
    ? contactPhone.slice(1)
    : /^\d{10}$/.test(contactPhone)
      ? '91' + contactPhone
      : '';

  return (
    <div className="min-w-0 max-w-full space-y-5">
      {/* TOP BAR: 3 STEPS (Requests | In Progress | Completed) + SIDE AGREEMENT SETUP */}
      {!active && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DCE4EF] bg-[#F1F5F9] p-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { slug: '', key: 'requests', label: '1. Requests', count: counts.requests },
              { slug: 'in-progress', key: 'progress', label: '2. In Progress', count: counts.progress },
              { slug: 'completed', key: 'completed', label: '3. Completed', count: counts.completed },
            ] as const).map((tab) => {
              const isCurrent = !isSetupView && !showArchive && queue === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setShowArchive(false);
                    setSelectedId('');
                    window.location.hash = tab.slug ? `#/agreements/${tab.slug}` : '#/agreements';
                  }}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                    isCurrent
                      ? 'bg-[#0A2A66] text-white shadow-sm'
                      : 'text-[#334155] hover:bg-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${
                      isCurrent ? 'bg-white/20 text-white' : 'bg-[#E2E8F0] text-[#475569]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedId('');
                window.location.hash = '#/agreements/setup';
              }}
              className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                isSetupView
                  ? 'bg-[#0A2A66] text-white shadow-sm'
                  : 'border border-[#CBD5E1] bg-white text-[#0A2A66] hover:bg-[#EEF3FB]'
              }`}
            >
              <SlidersHorizontal size={15} />
              <span>Agreement Setup</span>
            </button>
          </div>
        </div>
      )}

      {backend.error && (
        <div
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs font-medium text-[#991B1B] space-y-2"
        >
          <p>{backend.error}</p>
          {hasProfileConflict && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => void handleSyncProfileConflict()}>
                Sync to Existing Profile
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setReturnOpen(true)}>
                Return to Author
              </Button>
            </div>
          )}
        </div>
      )}

      {/* SIDE VIEW: AGREEMENT SETUP (2 Cards: Publisher Details + Single-Paste Master Annexure) */}
      {isSetupView && !active && (
        <AgreementSetupView
          settings={publisher}
          preview={false}
          save={async (next) => {
            if (onSaveAgreementSettings) await onSaveAgreementSettings(next);
          }}
        />
      )}

      {/* DIRECTORY VIEW */}
      {!isSetupView && !active && (
        <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <div className="flex items-center gap-2">
              <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                <FileSignature className="size-4" />
              </span>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                {showArchive
                  ? 'Archived Agreements'
                  : queue === 'requests'
                    ? 'New Agreement Requests'
                    : queue === 'progress'
                      ? 'Agreements In Progress'
                      : 'Completed Agreements'}
              </h2>
              <InfoTip text="Open any agreement to view its live PDF, customize Profile/Plan/Annexure if needed, and Sign & Forward to the Author Portal." />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={showArchive}
                onClick={() => setShowArchive((v) => !v)}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition cursor-pointer ${
                  showArchive
                    ? 'border-[#0A2A66] bg-[#0A2A66] text-white'
                    : 'border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                <Archive size={13} />
                <span>Archive ({counts.archived})</span>
              </button>
              <Button
                size="sm"
                variant="primary"
                leadingIcon={<Plus size={15} />}
                disabled={backend.saving}
                onClick={() => setNewOpen(true)}
              >
                Create Agreement
              </Button>
            </div>
          </div>

          <div className="border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3">
            <Input
              aria-label="Search agreements"
              placeholder="Search by author, book title, or plan…"
              value={backend.search}
              onChange={(e) => backend.setSearch(e.target.value)}
            />
          </div>

          {backend.loading && backend.items.length === 0 ? (
            <p role="status" className="p-6 text-sm text-[#64748B]">
              Loading agreements…
            </p>
          ) : directoryRows.length === 0 ? (
            <div className="p-8">
              <EmptyState
                title={showArchive ? 'No archived agreements' : 'No agreements in this stage'}
                description="Agreements move automatically across Requests, In Progress, and Completed."
              />
            </div>
          ) : (
            <div className="divide-y divide-[#EEF2F6]">
              {directoryRows.map((row) => {
                const hasAuthorReq =
                  row.authorAgreementReview?.decision === 'changes_requested' ||
                  (row.clauseProposals ?? []).some((p) => p.status === 'pending');
                return (
                  <button
                    type="button"
                    key={row.id}
                    onClick={() => {
                      setSelectedId(row.id);
                      setNotice('');
                      backend.setError('');
                      setCustomizeOpen(hasAuthorReq);
                    }}
                    className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition hover:bg-[#F8FAFC] cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#EEF3FB] text-xs font-bold text-[#0A2A66]">
                        {row.authorName.trim().slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#0F172A]">{row.bookTitle}</span>
                          <Status tone={stageTone(row.stage)} label={friendlyStatus(row)} />
                        </div>
                        <p className="truncate text-xs text-[#64748B] tabular-nums">
                          {row.authorName}
                          {row.authorId ? ` (${row.authorId})` : ''} · {row.selectedPlanSnapshot.planName} ·{' '}
                          {formatPaise(row.agreedTotalPaise)}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0A2A66]">
                      {row.agreementExecuted ? 'View PDF' : 'Open'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {backend.nextCursor && (
            <div className="border-t border-[#EEF2F6] p-3 text-center">
              <Button variant="secondary" size="sm" loading={backend.loadingMore} onClick={backend.loadMore}>
                Load more
              </Button>
            </div>
          )}
        </section>
      )}

      {/* SINGLE AGREEMENT STUDIO: FILLED HEADER -> AUTHOR COMMENT ALERT -> LIVE PDF -> BELOW-PDF 3-IN-1 CUSTOMIZE */}
      {active && (
        <div className="space-y-4">
          {/* 1. Filled Header Card */}
          <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-gradient-to-r from-[#EEF3FB] via-[#F5F8FD] to-white px-5 py-4">
              <div className="min-w-0 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId('');
                    setCustomizeOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] hover:text-[#0A2A66] cursor-pointer"
                >
                  <ArrowLeft size={14} />
                  <span>All Agreements</span>
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-bold tracking-tight text-[#0F172A]">
                    {active.bookTitle}
                  </h1>
                  <Status tone={stageTone(active.stage)} label={friendlyStatus(active)} />
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0A2A66] ring-1 ring-[#CBD5E1]">
                    Rev {active.approvedRevision || active.revision}
                  </span>
                </div>
                <p className="text-xs text-[#64748B] tabular-nums">
                  {active.authorName}
                  {active.authorId ? ` · ${active.authorId}` : ''} · {active.selectedPlanSnapshot.planName} (
                  {formatPaise(active.agreedTotalPaise)})
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {contactPhone && (
                  <a
                    href={'tel:' + contactPhone}
                    className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                  >
                    <Phone size={13} /> Call
                  </a>
                )}
                {whatsappPhone && (
                  <a
                    href={'https://wa.me/' + whatsappPhone}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                  >
                    <MessageCircle size={13} /> WhatsApp
                  </a>
                )}
                <a
                  href={'mailto:' + encodeURIComponent(active.authorEmail)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                >
                  <Mail size={13} /> Email
                </a>

                {!active.agreementExecuted && !isTerminal && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={backend.saving}
                      onClick={() => setReturnOpen(true)}
                    >
                      Return Note
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      loading={signingBusy}
                      leadingIcon={<Send size={14} />}
                      onClick={() => void handlePrepareAndOpenSign()}
                    >
                      Sign &amp; Forward
                    </Button>
                  </>
                )}
              </div>
            </div>

            {notice && (
              <div className="flex items-center gap-2 bg-[#ECFDF5] px-5 py-2.5 text-xs font-semibold text-[#166534]">
                <CheckCircle2 size={15} />
                <span>{notice}</span>
              </div>
            )}
          </section>

          {/* 2A. Highlighted Promo Code Summary Card (Separate from Author Comments) */}
          {activePromoSummary && (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] px-5 py-3 text-xs text-[#065F46]">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-lg bg-[#065F46] px-2.5 py-1 font-mono text-xs font-bold uppercase text-white">
                  PROMO: {activePromoSummary.code}
                </span>
                <span className="font-semibold">
                  Promotional offer applied on {active.selectedPlanSnapshot.planName}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-semibold tabular-nums">
                <span className="text-[#047857]">
                  List Fee: {formatPaise(activePromoSummary.originalPaise)}
                </span>
                <span className="rounded-md bg-white px-2 py-0.5 font-bold text-[#166534] ring-1 ring-[#A7F3D0]">
                  Discount: -{formatPaise(activePromoSummary.discountPaise)}
                </span>
                <span className="font-bold text-[#0A2A66]">
                  Net Fee: {formatPaise(activePromoSummary.payablePaise)}
                </span>
              </div>
            </section>
          )}

          {/* 2B. Author Comment / Change Request Alert (Shown immediately above PDF when present) */}
          {authorComments.length > 0 && !active.agreementExecuted && (
            <section className="overflow-hidden rounded-2xl border border-[#F3D0B8] bg-[#FFF8F3]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F3D0B8] bg-[#FFEDD5]/70 px-4 py-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#9A3412]">
                  <MessageSquare size={15} />
                  <span>Author Comment / Requested Changes ({authorComments.length})</span>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setCustomizeOpen(true);
                    requestAnimationFrame(() =>
                      document.getElementById('below-pdf-customizer')?.scrollIntoView({ behavior: 'smooth' }),
                    );
                  }}
                >
                  Customize Below ↓
                </Button>
              </div>
              <div className="divide-y divide-[#F3D0B8]/60 px-4 py-2.5 text-xs text-[#7C2D12]">
                {authorComments.map((c) => (
                  <div key={c.key} className="py-1.5">
                    <strong className="mr-2 rounded bg-white/80 px-1.5 py-0.5 text-[11px] uppercase">
                      {c.label}
                    </strong>
                    <span className="whitespace-pre-wrap">{c.text}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Direct Signing Link Strip when awaiting author signature (No Invitation Code Needed) */}
          {active.stage === 'awaiting_signature' && !active.agreementExecuted && (
            <section className="space-y-2.5 rounded-2xl border border-[#DCE4EF] bg-white px-5 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <strong className="block text-xs font-semibold text-[#0A2A66]">
                    Publisher Signed · Ready for Author E-Sign
                  </strong>
                  <p className="text-xs text-[#64748B]">
                    Portal authors can sign directly in their dashboard without any invitation code. For offline signing without login, generate a direct signing link below.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    loading={directLinkBusy}
                    onClick={() => void handleIssueDirectSigningLink()}
                  >
                    {directLinksByReq[active.id]
                      ? 'Regenerate Direct Signing Link'
                      : 'Generate Direct Signing Link'}
                  </Button>
                </div>
              </div>

              {directLinksByReq[active.id] && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2 text-xs">
                  <code className="min-w-0 flex-1 truncate font-mono text-[#0A2A66]">
                    {directLinksByReq[active.id]}
                  </code>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        void navigator.clipboard?.writeText(directLinksByReq[active.id]);
                        setNotice('Direct signing link copied.');
                      }}
                    >
                      Copy Link
                    </Button>
                    {whatsappPhone && (
                      <a
                        href={`https://wa.me/${whatsappPhone}?text=${encodeURIComponent(
                          `Hello ${active.authorName}, please review and sign your Astralink Publishing Agreement for "${active.bookTitle}" here (no login required): ${directLinksByReq[active.id]}`,
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-8 items-center rounded-lg bg-[#166534] px-3 text-xs font-semibold text-white hover:bg-[#14532D]"
                      >
                        Send on WhatsApp
                      </a>
                    )}
                    {active.authorEmail && (
                      <a
                        href={`mailto:${encodeURIComponent(active.authorEmail)}?subject=${encodeURIComponent(
                          `Publishing Agreement for "${active.bookTitle}" — Astralink Publishing`,
                        )}&body=${encodeURIComponent(
                          `Hello ${active.authorName},

Please review the PDF and sign your Astralink Publishing Agreement for "${active.bookTitle}" using this direct link (no sign-in required):

${directLinksByReq[active.id]}

Regards,
Astralink Publishing`,
                        )}`}
                        className="inline-flex min-h-8 items-center rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0A2A66] hover:bg-[#EEF3FB]"
                      >
                        Email Link
                      </a>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 3. Centerpiece Live Agreement PDF Preview */}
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
            title={
              active.agreementExecuted
                ? 'Executed Publishing Agreement'
                : 'Publishing Agreement PDF Preview'
            }
            subtitle={`${active.authorName}${active.authorId ? ` (${active.authorId})` : ''} · ${active.bookTitle} · ${active.selectedPlanSnapshot.planName}`}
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

          {/* 4. BELOW-PDF 3-IN-1 CUSTOMIZE AGREEMENT PANEL (Profile & Book | Plan & Extra Items | Annexure) */}
          {!active.agreementExecuted && !isTerminal && (
            <section
              id="below-pdf-customizer"
              className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]"
            >
              <button
                type="button"
                aria-expanded={customizeOpen}
                onClick={() => setCustomizeOpen((v) => !v)}
                className="flex w-full items-center justify-between gap-3 bg-[#EEF3FB] px-5 py-3.5 text-left transition hover:bg-[#E3ECFA] cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                    <SlidersHorizontal size={15} />
                  </span>
                  <span className="text-sm font-semibold text-[#0F172A]">
                    Customize Agreement (Profile · Plan &amp; Extra Items · Annexure)
                  </span>
                </div>
                <ChevronDown
                  className={`size-4 text-[#0A2A66] transition-transform ${customizeOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {customizeOpen && (
                <div className="p-5 space-y-5">
                  {/* 3 Pill Tabs */}
                  <div className="flex flex-wrap gap-1.5 rounded-xl bg-[#F1F5F9] p-1">
                    {([
                      { id: 'profile', label: '1. Profile & Book' },
                      { id: 'plan', label: '2. Plan & Extra Items' },
                      { id: 'annexure', label: '3. Annexure (Direct Edit)' },
                    ] as const).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setCustomTab(t.id)}
                        className={`flex-1 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                          customTab === t.id
                            ? 'bg-[#0A2A66] text-white shadow-sm'
                            : 'text-[#334155] hover:bg-white'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {/* TAB 1: PROFILE & BOOK */}
                  {customTab === 'profile' && (
                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                      <Input
                        label="Author Full Name"
                        value={editAuthorName}
                        onChange={(e) => setEditAuthorName(e.target.value)}
                      />
                      <Input
                        label="Pen Name (Optional)"
                        value={editPenName}
                        onChange={(e) => setEditPenName(e.target.value)}
                      />
                      <Input
                        label="Phone / WhatsApp"
                        value={editAuthorPhone}
                        onChange={(e) => setEditAuthorPhone(e.target.value)}
                      />
                      <Input
                        label="Author PAN / Govt ID (Optional)"
                        placeholder="ABCDE1234F"
                        value={editAuthorGovtId}
                        onChange={(e) => setEditAuthorGovtId(e.target.value.toUpperCase())}
                      />
                      <div className="sm:col-span-2">
                        <Input
                          label="Full Address"
                          value={editBillingAddress}
                          onChange={(e) => setEditBillingAddress(e.target.value)}
                        />
                      </div>
                      <Input
                        label="Book Title"
                        value={editBookTitle}
                        onChange={(e) => setEditBookTitle(e.target.value)}
                      />
                      <Input
                        label="Book Language"
                        placeholder="Hindi / English"
                        value={editLanguage}
                        onChange={(e) => setEditLanguage(e.target.value)}
                      />
                      <Input
                        label="Genre"
                        placeholder="Fiction / Poetry / Non-Fiction"
                        value={editGenre}
                        onChange={(e) => setEditGenre(e.target.value)}
                      />
                      <Input
                        label="Book Details / Pages"
                        value={editManuscriptSummary}
                        onChange={(e) => setEditManuscriptSummary(e.target.value)}
                      />
                    </div>
                  )}

                  {/* TAB 2: PLAN DETAILS + EXTRA ITEMS SUB-BOX */}
                  {customTab === 'plan' && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                        {studioPlans.length > 0 && (
                          <Select
                            label="Publishing Plan"
                            value={planChoice}
                            onValueChange={setPlanChoice}
                            options={studioPlans.map((p) => ({
                              value: p.planId,
                              label: `${p.planName} · ${formatPaise(p.basePricePaise)}`,
                            }))}
                          />
                        )}
                        <Input
                          label="Discount (₹)"
                          type="number"
                          min={0}
                          value={discountInr}
                          onChange={(e) => setDiscountInr(e.target.value)}
                        />
                        <Input
                          label="Author Copies"
                          type="number"
                          min={0}
                          value={includedCopies}
                          onChange={(e) => setIncludedCopies(e.target.value)}
                        />
                        <Input
                          label="Estimated Timeline"
                          value={timeline}
                          onChange={(e) => setTimeline(e.target.value)}
                        />
                        <div className="sm:col-span-2">
                          <Input
                            label="Royalty Terms"
                            value={royaltyTerms}
                            onChange={(e) => setRoyaltyTerms(e.target.value)}
                          />
                        </div>
                        <Select
                          label="Payment Mode"
                          value={scheduleMode}
                          onValueChange={(v) => setScheduleMode(v as PaymentScheduleModeV1)}
                          options={[
                            { value: 'full', label: 'Full Payment' },
                            { value: 'two_part', label: '2 Installments' },
                            { value: 'three_part', label: '3 Installments' },
                            { value: 'custom', label: 'Custom Schedule' },
                          ]}
                        />
                        <div className="sm:col-span-2">
                          <Input
                            label="Payment Schedule Summary"
                            value={scheduleSummary}
                            onChange={(e) => setScheduleSummary(e.target.value)}
                          />
                        </div>
                      </div>

                      {scheduleMode !== 'full' && (
                        <label className="block space-y-1 text-xs font-semibold text-[#334155]">
                          <span>Installment Breakdown (Label | Amount INR | Due Date | Trigger)</span>
                          <textarea
                            rows={2}
                            value={installmentsText}
                            onChange={(e) => setInstallmentsText(e.target.value)}
                            placeholder={'Installment 1 | 7500 | | On signing\nInstallment 2 | 7500 | | Before print'}
                            className="w-full rounded-lg border border-[#CBD5E1] bg-white p-2.5 font-mono text-xs text-[#0F172A]"
                          />
                        </label>
                      )}

                      <label className="block space-y-1 text-xs font-semibold text-[#334155]">
                        <span>Included Deliverables (One per line)</span>
                        <textarea
                          rows={3}
                          value={deliverablesText}
                          onChange={(e) => setDeliverablesText(e.target.value)}
                          className="w-full rounded-lg border border-[#CBD5E1] bg-white p-2.5 text-xs text-[#0F172A]"
                        />
                      </label>

                      {/* SUB-BOX: EXTRA ITEMS / CUSTOM ADD-ONS */}
                      <div className="rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <strong className="text-xs font-semibold uppercase tracking-wider text-[#0A2A66]">
                            Extra Items &amp; Custom Additions (Sub-Box)
                          </strong>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            leadingIcon={<Plus size={13} />}
                            onClick={() =>
                              setAddOnsText((prev) =>
                                prev.trim() ? `${prev}\nAdditional Item | 0` : 'Additional Item | 0',
                              )
                            }
                          >
                            Add Extra Item
                          </Button>
                        </div>
                        <textarea
                          rows={3}
                          value={addOnsText}
                          onChange={(e) => setAddOnsText(e.target.value)}
                          placeholder={'Item Name | Price in INR (use 0 if Included free)\ne.g. 5 Extra Author Copies | 0\ne.g. Hardcover Upgrade | 2500'}
                          className="w-full rounded-lg border border-[#CBD5E1] bg-white p-2.5 font-mono text-xs text-[#0F172A]"
                        />
                        <label className="block space-y-1 text-xs font-semibold text-[#334155]">
                          <span>Special Agreed Conditions (Optional)</span>
                          <textarea
                            rows={2}
                            value={specialConditions}
                            onChange={(e) => setSpecialConditions(e.target.value)}
                            placeholder="Any custom point or special note for this agreement..."
                            className="w-full rounded-lg border border-[#CBD5E1] bg-white p-2.5 text-sm font-normal text-[#0F172A]"
                          />
                        </label>
                      </div>
                    </div>
                  )}

                  {/* TAB 3: ANNEXURE (DIRECT EDIT FOR THIS AGREEMENT) */}
                  {customTab === 'annexure' && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#475569]">
                          Direct Annexure editor for this agreement (Master Setup remains untouched).
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setLegalText(masterDraft(active, publisher))}
                        >
                          Reset from Master Annexure
                        </Button>
                      </div>
                      <textarea
                        rows={15}
                        maxLength={45000}
                        value={legalText}
                        onChange={(e) => setLegalText(e.target.value)}
                        className="w-full rounded-xl border border-[#CBD5E1] bg-[#FAFBFD] p-4 font-serif text-sm leading-relaxed text-[#0F172A] focus:border-[#0A2A66] focus:bg-white focus:outline-none"
                      />
                    </div>
                  )}

                  {/* REPLY NOTE + SAVE & UPDATE PDF + ARCHIVE CONTROLS */}
                  <div className="flex flex-col gap-3 border-t border-[#EEF2F6] pt-4 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <Input
                        label="Reply Note to Author (Optional)"
                        placeholder="e.g. Updated your address and added the requested items."
                        value={replyNoteToAuthor}
                        onChange={(e) => setReplyNoteToAuthor(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {allowedTransitions.includes('cancelled') && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setCloseAction('cancel')}
                        >
                          Archive
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="primary"
                        loading={customSaving || backend.saving}
                        onClick={() => void handleSaveAllCustomizations()}
                      >
                        Save &amp; Update PDF Preview
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 5. POST-EXECUTION PROJECT & PAYMENT HANDOFF (Only when Completed) */}
          {active.agreementExecuted &&
            active.executionMethod === 'first_party_electronic_acceptance' && (
              <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#0F172A]">
                    Completed Agreement · Project &amp; Payment Link
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={signingBusy}
                      leadingIcon={<Download size={14} />}
                      onClick={() => void handleDownloadExecutedPdf()}
                    >
                      Executed PDF
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={financeLinkBusy}
                      onClick={() => void connectFinance()}
                    >
                      Refresh Project Link
                    </Button>
                  </div>
                </div>

                {financeLink?.requestId === active.id &&
                  (financeLink.projectId ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                        <span className="text-xs font-semibold text-[#0F172A]">
                          Linked Project: {financeLink.projectId}
                        </span>
                        {!financeLink.financeOnly && (
                          <a
                            className="text-xs font-semibold text-[#0A2A66] hover:underline"
                            href={'#/projects/' + encodeURIComponent(financeLink.projectId)}
                          >
                            Open Book Project →
                          </a>
                        )}
                      </div>
                      {!financeLink.financeOnly && (
                        <AgreementProductionHandoff
                          key={active.id}
                          requestId={active.id}
                          apiBaseUrl={apiBaseUrl}
                          getBearerToken={getBearerToken}
                        />
                      )}
                    </div>
                  ) : financeLink.items.length > 0 ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <Select
                        label="Link matching book project"
                        value={financeProject}
                        onValueChange={setFinanceProject}
                        options={financeLink.items.map((item) => ({
                          value: item.id,
                          label: `${item.title} · ${item.id}`,
                        }))}
                      />
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={!financeProject}
                        loading={financeLinkBusy}
                        onClick={() => void connectFinance(true)}
                      >
                        Link Project
                      </Button>
                    </div>
                  ) : financeLink.canReserveFinanceProject ? (
                    <Button
                      size="sm"
                      variant="primary"
                      loading={financeLinkBusy}
                      onClick={() => void connectFinance(false, true)}
                    >
                      Prepare Payment Project
                    </Button>
                  ) : null)}

                <AgreementPaymentSummaryPanel
                  key={active.id + ':' + (financeLink?.projectId ?? 'unlinked')}
                  load={() =>
                    fetchConnectedJson<AgreementPaymentSummary>(
                      apiBaseUrl?.trim().replace(/\/+$/, '') || null,
                      getBearerToken ?? (async () => null),
                      'Agreement payments',
                      '/api/v1/publishing-requests/' + encodeURIComponent(active.id) + '/payment-summary',
                      { method: 'GET' },
                    )
                  }
                  verifyCapture={(agreementRevision, paymentId, key) =>
                    fetchConnectedJson<AgreementPaymentSummary>(
                      apiBaseUrl?.trim().replace(/\/+$/, '') || null,
                      getBearerToken ?? (async () => null),
                      'Agreement payments',
                      '/api/v1/publishing-requests/' + encodeURIComponent(active.id) + '/razorpay-verify',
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
                      '/api/v1/publishing-requests/' + encodeURIComponent(active.id) + '/prepare-payment-schedule',
                      {
                        method: 'POST',
                        headers: { 'idempotency-key': key },
                        body: JSON.stringify({ agreementRevision }),
                      },
                    )
                  }
                />
              </section>
            )}
        </div>
      )}

      {/* SIGN & FORWARD DIALOG */}
      {active && (
        <Dialog
          open={signOpen}
          onOpenChange={(open) => {
            if (!signingBusy) {
              setSignOpen(open);
              if (!open) setSignError('');
            }
          }}
          title="Sign & Forward Agreement"
          maxWidth="sm"
        >
          <div className="space-y-3.5 min-w-0">
            <p className="text-xs font-medium text-[#475569]">
              {active.authorName}
              {active.authorId ? ` (${active.authorId})` : ''} · {active.bookTitle}
            </p>
            <Input
              label="Authorized Signatory Name"
              value={publisherName}
              onChange={(e) => {
                setPublisherName(e.target.value);
                setSignError('');
              }}
              maxLength={120}
              disabled={signingBusy}
            />
            <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[#0F172A]">
              <input
                type="checkbox"
                checked={publisherConsent}
                onChange={(e) => {
                  setPublisherConsent(e.target.checked);
                  setSignError('');
                }}
                disabled={signingBusy}
                className="mt-0.5 size-4 accent-[#0A2A66]"
              />
              <span>
                I am authorized to sign on behalf of {publisher.publisherName || 'Astralink Publishing'} and forward this agreement to the author for electronic acceptance.
              </span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#334155]">
              <input
                type="checkbox"
                checked={publisherVisual}
                onChange={(e) => {
                  setPublisherVisual(e.target.checked);
                  setPublisherMark('');
                  setSignError('');
                }}
                disabled={signingBusy}
                className="size-4 accent-[#0A2A66]"
              />
              <span>Draw custom signature now (otherwise uses saved Setup signature)</span>
            </label>
            {publisherVisual && (
              <SignaturePadCanvas
                value={publisherMark}
                onChange={(v) => {
                  setPublisherMark(v);
                  setSignError('');
                }}
                disabled={signingBusy}
                label="Signature"
              />
            )}
            {(signError || backend.error) && (
              <p role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                {signError || backend.error}
              </p>
            )}
            <Button
              variant="primary"
              className="w-full"
              loading={signingBusy}
              disabled={
                signingBusy ||
                backend.saving ||
                publisherName.trim().length < 2 ||
                !publisherConsent ||
                (publisherVisual && !publisherMark)
              }
              onClick={() => void handleSignAndShare()}
            >
              Sign &amp; Forward to Author
            </Button>
          </div>
        </Dialog>
      )}

      {/* CREATE MANUAL AGREEMENT DIALOG */}
      <Dialog open={newOpen} onOpenChange={setNewOpen} title="Create Agreement" maxWidth="md">
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Publishing Plan"
              value={newForm.planId}
              placeholder="Choose a plan"
              required
              onValueChange={(v) => setNewForm((f) => ({ ...f, planId: v }))}
              options={studioPlans.map((plan) => ({
                value: plan.planId,
                label: `${plan.planName} · ${formatPaise(plan.basePricePaise)}`,
              }))}
              wrapperClassName="sm:col-span-2"
            />
            {studioPlans.length === 0 && (
              <p className="text-xs text-[#64748B] sm:col-span-2">{planError || 'Loading plans…'}</p>
            )}
            <Input
              label="Author Email"
              type="email"
              required
              value={newForm.authorEmail}
              onChange={(e) => setNewForm((f) => ({ ...f, authorEmail: e.target.value }))}
            />
            <div className="flex items-end">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={crmLookupBusy}
                disabled={!newForm.authorEmail.trim()}
                onClick={() => void lookupAuthor()}
              >
                Check Existing Author
              </Button>
            </div>
            {crmLookupNotice && (
              <p role="status" className="text-xs text-[#0A2A66] sm:col-span-2">
                {crmLookupNotice}
              </p>
            )}
            <Input
              label="Author Full Name"
              required
              value={newForm.authorName}
              onChange={(e) => setNewForm((f) => ({ ...f, authorName: e.target.value }))}
            />
            <Input
              label="Mobile / WhatsApp"
              required
              value={newForm.authorPhone}
              onChange={(e) => setNewForm((f) => ({ ...f, authorPhone: e.target.value }))}
            />
            <Input
              label="Book Title"
              required
              value={newForm.bookTitle}
              onChange={(e) => setNewForm((f) => ({ ...f, bookTitle: e.target.value }))}
              wrapperClassName="sm:col-span-2"
            />
            <Input
              label="Language / Book Details (Optional)"
              value={newForm.manuscriptSummary}
              onChange={(e) => setNewForm((f) => ({ ...f, manuscriptSummary: e.target.value }))}
              wrapperClassName="sm:col-span-2"
            />
            <Input
              label="Custom Note (Optional)"
              value={newForm.customRequirements}
              onChange={(e) => setNewForm((f) => ({ ...f, customRequirements: e.target.value }))}
              wrapperClassName="sm:col-span-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={backend.saving}
              disabled={!studioPlans.some((p) => p.planId === newForm.planId) || !newForm.authorPhone.trim()}
            >
              Create Agreement
            </Button>
          </div>
        </form>
      </Dialog>

      {/* RETURN TO AUTHOR DIALOG */}
      <Dialog
        open={returnOpen}
        onOpenChange={(open) => !open && setReturnOpen(false)}
        title="Return Note to Author"
        maxWidth="md"
      >
        <form onSubmit={(e) => void handleReturnToAuthor(e)} className="space-y-4">
          <textarea
            required
            minLength={5}
            maxLength={1500}
            rows={4}
            value={returnNote}
            onChange={(e) => setReturnNote(e.target.value)}
            placeholder="Write what the author should update or confirm..."
            className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-sm text-[#0F172A]"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReturnOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={backend.saving}
              disabled={returnNote.trim().length < 5}
            >
              Send to Author
            </Button>
          </div>
        </form>
      </Dialog>

      {/* ARCHIVE DIALOG */}
      <Dialog
        open={Boolean(closeAction)}
        onOpenChange={(open) => !open && setCloseAction(null)}
        title="Archive Agreement Request"
        maxWidth="sm"
      >
        <form onSubmit={(e) => void handleCloseRequest(e)} className="space-y-4">
          <Input
            label="Reason"
            required
            value={closeReason}
            onChange={(e) => setCloseReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCloseAction(null)}>
              Back
            </Button>
            <Button type="submit" variant="primary" loading={backend.saving}>
              Confirm Archive
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
