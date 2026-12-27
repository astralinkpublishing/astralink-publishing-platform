import { PlanPackageIcon } from '../../../../../main/src/components/plans/PlanPackageIcon';
import { AstralinkLoader } from '../../../../../main/src/components/common/AstralinkLoader';
import { useEffect, useMemo, useRef, useState } from 'react';
import { canonicalDraftKey, canonicalTabStorage, readCanonicalSessionDraft, writeCanonicalSessionDraft, clearCanonicalSessionDraft } from '../../../../../main/src/features/agreements/canonicalSessionDraft';
import type { FormEvent } from 'react';
import { ArrowLeft, Check, ChevronDown, Download, MessageSquare, Package, Scale, Send } from 'lucide-react';
import type {
  PublishingOperationsAdapter,
  WebsitePublishingPlan,
} from '../../../backend/publishingOperations';
import {
  AGREEMENT_CUSTOMIZATION_PLACEHOLDER,
  AGREEMENT_PREAMBLE_TEXT,
  AUTHORITATIVE_PUBLISHING_PLANS,
  DEFAULT_AGREEMENT_CLAUSES,
  PLAN_CUSTOMIZATION_PLACEHOLDER,
} from '../../agreements/agreementModel';
import { Button, InlineFeedback, Input } from '@/design-system';
import { cn } from '@/lib/utils';

export interface PreviewPlanRequestPayload {
  planId: 'Infinity' | 'Elite';
  bookTitle: string;
  authorName: string;
  authorPhone: string;
  language: string;
  planCustomizationComment: string;
  agreementCustomizationComment: string;
}

type PlanCardData = {
  planId: string;
  version: string;
  planName: string;
  priceLabel: string;
  basePricePaise: number;
  includedAuthorCopies: number;
  royaltyTerms: string;
  publishingTimeline: string;
  includedServices: string[];
  deliverables: string[];
};

const COMMON_BOOK_LANGUAGES = [
  'English',
  'Hindi',
  'Marathi',
  'Bengali',
  'Tamil',
  'Telugu',
  'Gujarati',
  'Kannada',
  'Malayalam',
  'Punjabi',
  'Urdu',
  'Odia',
  'Assamese',
  'Sanskrit',
  'Bilingual',
] as const;

const QUICK_LANGUAGES = ['English', 'Hindi', 'Marathi', 'Bengali', 'Tamil', 'Telugu'] as const;

function formatInrPaise(paise: number): string {
  const rupees = Math.round(paise) / 100;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function previewCatalogToCards(): PlanCardData[] {
  return AUTHORITATIVE_PUBLISHING_PLANS.map((plan) => ({
    planId: plan.id,
    version: '1',
    planName: plan.planName,
    priceLabel: plan.priceLabel,
    basePricePaise: plan.basePriceInr * 100,
    includedAuthorCopies: plan.includedAuthorCopies,
    royaltyTerms: plan.royaltyTerms,
    publishingTimeline: plan.publishingTimeline,
    includedServices: [...plan.includedServices],
    deliverables: [...plan.deliverables],
  }));
}

function connectedPlanToCard(plan: WebsitePublishingPlan): PlanCardData {
  return {
    planId: plan.planId,
    version: plan.version,
    planName: plan.planName,
    priceLabel: formatInrPaise(plan.basePricePaise),
    basePricePaise: plan.basePricePaise,
    includedAuthorCopies: plan.includedAuthorCopies,
    royaltyTerms: plan.royaltyTerms,
    publishingTimeline: plan.publishingTimeline,
    includedServices: plan.includedServices,
    deliverables: plan.deliverables,
  };
}

export default function PublishingPlansFlow({
  initialPlanId,
  intakeUid,
  defaultAuthorName,
  defaultAuthorPhone = '',
  defaultAuthorPenName = '',
  defaultAuthorAddress = '',
  defaultBookTitle = '',
  connected,
  publishingApi,
  isAdditionalBook = false,
  onSubmittedConnected,
  onSubmitPreviewRequest,
  onCancel,
}: {
  initialPlanId?: string;
  intakeUid?: string;
  defaultAuthorName: string;
  defaultAuthorPhone?: string;
  defaultAuthorPenName?: string;
  defaultAuthorAddress?: string;
  defaultBookTitle?: string;
  connected: boolean;
  publishingApi?: PublishingOperationsAdapter;
  isAdditionalBook?: boolean;
  onSubmittedConnected?: (result: { id: string; bookTitle: string; planName: string }) => void;
  onSubmitPreviewRequest?: (payload: PreviewPlanRequestPayload) => void;
  onCancel?: () => void;
}) {
  const isLiveApi = Boolean(connected && publishingApi?.configured);
  const [plans, setPlans] = useState<PlanCardData[]>(() =>
    isLiveApi ? [] : previewCatalogToCards(),
  );
  const [loadingPlans, setLoadingPlans] = useState(isLiveApi);
  const [plansError, setPlansError] = useState('');

  const draftKey = isLiveApi && intakeUid && import.meta.env.DEV && import.meta.env.VITE_DEV_PREVIEW_PUBLISHING_API === 'true' && typeof window !== 'undefined' ? canonicalDraftKey(intakeUid, window.location.origin, initialPlanId ?? '') : null;
  const [restored]=useState(()=>{
    const draft = draftKey ? readCanonicalSessionDraft(canonicalTabStorage(),draftKey) : null;
    return initialPlanId && draft?.planId !== initialPlanId ? null : draft;
  });
  const [rememberDraft,setRememberDraft]=useState(Boolean(restored));
  const [draftStorageFailed,setDraftStorageFailed]=useState(false);
  const attempt=useRef<{body:string;key:string}|null>(null);
  const inFlight=useRef(false);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(restored?.planId || initialPlanId || null);
  const [bookTitle,setBookTitle]=useState(restored?.title??defaultBookTitle);
  const [authorName,setAuthorName]=useState(restored?.name??defaultAuthorName);
  const [authorPhone,setAuthorPhone]=useState(restored?.phone??defaultAuthorPhone);
  const [language,setLanguage]=useState(restored?.language??'English');
  const [genre,setGenre]=useState(restored?.genre??'');
  const [pages,setPages]=useState(restored?.pages??'');
  const [requirements,setRequirements]=useState(restored?.requirements??'');
  const [penName,setPenName]=useState(restored?.penName??defaultAuthorPenName);
  const [usesPenName,setUsesPenName]=useState(restored?.usesPenName??Boolean(defaultAuthorPenName.trim()));
  const [billingAddress,setBillingAddress]=useState(defaultAuthorAddress);
  const [planComment,setPlanComment]=useState(restored?.planComment??'');
  const [agreementComment,setAgreementComment]=useState(restored?.agreementComment??'');
  useEffect(()=>{
    if(!draftKey)return;
    if(!rememberDraft){clearCanonicalSessionDraft(canonicalTabStorage(),draftKey);setDraftStorageFailed(false);return;}
    setDraftStorageFailed(!writeCanonicalSessionDraft(canonicalTabStorage(),draftKey,{
      planId:selectedPlanId??'',name:authorName,phone:authorPhone,title:bookTitle,language,genre,pages,requirements,usesPenName,penName:usesPenName?penName:'',planComment,agreementComment
    }));
  },[draftKey,rememberDraft,selectedPlanId,authorName,authorPhone,bookTitle,language,genre,pages,requirements,usesPenName,penName,planComment,agreementComment]);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [openSections, setOpenSections] = useState({
    plan: true,
    terms: true,
    customNotes: true,
  });

  const [submitting, setSubmitting] = useState(false);
  const [downloadingDraft, setDownloadingDraft] = useState(false);
  const [submitted,setSubmitted]=useState(false);
  const [submitError, setSubmitError] = useState('');
  const [linkedAuthor, setLinkedAuthor] = useState<{
    authorId: string;
    name: string;
    email: string;
    phone?: string;
  } | null>(null);
  const [agreementTemplate, setAgreementTemplate] = useState<{
    publisherName: string;
    registeredAddress?: string;
    gstin?: string;
    publisherEmail?: string;
    publisherPhone?: string;
    publisherWebsite?: string;
    jurisdiction?: string;
    termsVersion: number;
    termsSections: Array<{ id: string; heading: string; body: string }>;
  } | null>(null);

  useEffect(() => {
    if (!isLiveApi || !publishingApi) {
      setPlans(previewCatalogToCards());
      setAgreementTemplate(null);
      setLinkedAuthor(null);
      setLoadingPlans(false);
      return;
    }
    let cancelled = false;
    setLoadingPlans(true);
    setPlansError('');
    void publishingApi
      .listWebsitePublishingPlans()
      .then((res) => {
        if (cancelled) return;
        setPlans((res.plans ?? []).map(connectedPlanToCard));
        setAgreementTemplate(res.agreementTemplate ?? null);
        if (res.linkedAuthor?.name) {
          setLinkedAuthor(res.linkedAuthor);
          setAuthorName(res.linkedAuthor.name);
          if (res.linkedAuthor.phone) {
            setAuthorPhone((prev) => prev.trim() || res.linkedAuthor!.phone || '');
          }
        } else {
          setLinkedAuthor(null);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setPlansError(
          err instanceof Error ? err.message : 'Unable to load publishing plans.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingPlans(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isLiveApi, publishingApi]);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.planId === selectedPlanId) ?? null,
    [plans, selectedPlanId],
  );

  const activeClauses = useMemo(
    () =>
      agreementTemplate?.termsSections?.length
        ? agreementTemplate.termsSections
        : DEFAULT_AGREEMENT_CLAUSES,
    [agreementTemplate],
  );

  const generatedTerms = useMemo(() => {
    if (!selectedPlan) return '';
    const pubHeader = agreementTemplate
      ? [
          `Publisher: ${agreementTemplate.publisherName}`,
          agreementTemplate.registeredAddress ? `Registered address: ${agreementTemplate.registeredAddress}` : '',
          agreementTemplate.gstin ? `GSTIN: ${agreementTemplate.gstin}` : '',
          [agreementTemplate.publisherEmail, agreementTemplate.publisherPhone, agreementTemplate.publisherWebsite]
            .filter(Boolean)
            .join(' · '),
        ]
          .filter(Boolean)
          .join('\n')
      : '';
    const clauses = activeClauses
      .map((c) => (c.heading ? `${c.heading}\n${c.body}` : c.body))
      .join('\n\n');
    return [pubHeader, AGREEMENT_PREAMBLE_TEXT, clauses].filter(Boolean).join('\n\n');
  }, [selectedPlan, agreementTemplate, activeClauses]);

  async function handleDownloadDraftPdf() {
    if (!selectedPlan || downloadingDraft) return;
    setDownloadingDraft(true);
    setSubmitError('');
    try {
      const { downloadCanonicalAgreementDraftPdf } = await import('../../agreements/agreementPdf');
      const variations: Array<[string, string]> = [];
      if (planComment.trim()) variations.push(['Plan Customization Request', planComment.trim()]);
      if (agreementComment.trim()) variations.push(['Agreement Terms Request', agreementComment.trim()]);
      await downloadCanonicalAgreementDraftPdf({
        agreementId: 'DRAFT-REQUEST',
        revision: 1,
        bookTitle: bookTitle.trim() || 'Untitled Book',
        authorName: authorName.trim() || defaultAuthorName || 'Author',
        penName: usesPenName ? penName.trim() : undefined,
        billingAddress: billingAddress.trim() || undefined,
        planName: selectedPlan.planName,
        basePricePaise: selectedPlan.basePricePaise,
        agreedAmountPaise: selectedPlan.basePricePaise,
        includedAuthorCopies: selectedPlan.includedAuthorCopies,
        royaltyTerms: selectedPlan.royaltyTerms,
        publishingTimeline: selectedPlan.publishingTimeline,
        includedServices: selectedPlan.includedServices,
        deliverables: selectedPlan.deliverables,
        customRequirements: requirements.trim() || undefined,
        variations,
        legalText: generatedTerms,
        executed: false,
        settings: agreementTemplate
          ? {
              publisherName: agreementTemplate.publisherName,
              registeredAddress: agreementTemplate.registeredAddress,
              gstin: agreementTemplate.gstin,
              publisherEmail: agreementTemplate.publisherEmail,
              publisherPhone: agreementTemplate.publisherPhone,
              publisherWebsite: agreementTemplate.publisherWebsite,
              jurisdiction: agreementTemplate.jurisdiction,
              publisherTagline: '',
              signatoryName: 'Authorized Signatory',
              signatoryDesignation: 'Authorized Signatory',
              adminSignatureDataUrl: '',
              defaultTermsSections: activeClauses.map((c) => ({ ...c })),
              defaultTermsVersion: agreementTemplate.termsVersion,
            }
          : undefined,
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to generate draft PDF.');
    } finally {
      setDownloadingDraft(false);
    }
  }

  const hasUnsentEdits = Boolean(
    bookTitle.trim() !== defaultBookTitle.trim() ||
      planComment.trim().length > 0 ||
      agreementComment.trim().length > 0 || genre.trim().length > 0 || pages.trim().length > 0 || requirements.trim().length > 0 || penName.trim().length > 0 || billingAddress.trim().length > 0,
  );

  function handleSafeCancel() {
    if (!onCancel) return;
    if (hasUnsentEdits && !confirmCancel) {
      setConfirmCancel(true);
      return;
    }
    setConfirmCancel(false);
    onCancel();
  }

  async function handleSubmitAgreementRequest(e: FormEvent) {
    e.preventDefault();
    if (!selectedPlan || submitting || submitted || inFlight.current) return;
    setSubmitError('');
    setConfirmCancel(false);

    const cleanTitle = bookTitle.trim();
    const cleanName = authorName.trim();
    if (!cleanName || cleanName.length < 2) {
      setSubmitError('Enter your full legal name.');
      return;
    }
    if (!cleanTitle || cleanTitle.length < 2) {
      setSubmitError('Enter your book title.');
      return;
    }

    const pageCount=pages.trim()?Number(pages):null;
    if(pageCount!==null&&(!Number.isSafeInteger(pageCount)||pageCount<1||pageCount>10000)){setSubmitError('Enter a valid estimated page count.');return;}
    if(usesPenName&&!penName.trim()){setSubmitError('Enter your pen name.');return;}
    if(isLiveApi&&(!/^\+?[0-9 ()-]{10,24}$/.test(authorPhone.trim())||authorPhone.replace(/\D/g,'').length<10||authorPhone.replace(/\D/g,'').length>15)){setSubmitError('Enter a valid mobile number.');return;}
    inFlight.current=true;
    setSubmitting(true);
    try {
      if (isLiveApi && publishingApi) {
        const input = {
            planId: selectedPlan.planId,
            planVersion: selectedPlan.version,
            authorName: cleanName,
            ...(authorPhone.trim() ? { authorPhone: authorPhone.trim() } : {}),
            bookTitle: cleanTitle,
            ...(language.trim() ? { language: language.trim() } : {}),
            ...(genre.trim()?{genre:genre.trim()}:{}),
            ...(pageCount!==null?{pageCount}:{}),
            ...(requirements.trim()?{requirements:requirements.trim()}:{}),
            ...(usesPenName?{penName:penName.trim()}:{}),
            ...(billingAddress.trim()?{billingAddress:billingAddress.trim()}:{}),
            ...(planComment.trim() ? { planCustomizationComment: planComment.trim() } : {}),
            ...(agreementComment.trim()
              ? { agreementCustomizationComment: agreementComment.trim() }
              : {}),
          };
        const body=JSON.stringify(input);
        if(attempt.current?.body!==body)attempt.current={body,key:crypto.randomUUID()};
        const res=await publishingApi.createWebsitePublishingRequest(input,attempt.current.key);
        if(!res.id)throw new Error('Request confirmation unavailable. Check your agreements before retrying.');
        if(draftKey)clearCanonicalSessionDraft(canonicalTabStorage(),draftKey);
        setRememberDraft(false);
        setSubmitted(true);
        onSubmittedConnected?.({
          id: res.id,
          bookTitle: res.bookTitle || cleanTitle,
          planName: res.planName || selectedPlan.planName,
        });
      } else if (onSubmitPreviewRequest) {
        onSubmitPreviewRequest({
          planId: selectedPlan.planId === 'Elite' ? 'Elite' : 'Infinity',
          bookTitle: cleanTitle,
          authorName: cleanName,
          authorPhone: authorPhone.trim(),
          language: language.trim() || 'English',
          planCustomizationComment: planComment.trim(),
          agreementCustomizationComment: agreementComment.trim(),
        });
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to send agreement for publisher review.',
      );
    } finally {
      inFlight.current=false;
      setSubmitting(false);
    }
  }

  /* Step 2: Four-Section Agreement Submission (after selecting a plan) */
  if (selectedPlan) {
    return (
      <div className="mx-auto max-w-[820px] space-y-6" data-testid="portal-four-section-request">
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => {
              setSelectedPlanId(null);
              setSubmitError('');
              setConfirmCancel(false);
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-medium text-[var(--ds-slate)] hover:text-[var(--ds-navy)]"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Publishing plans</span>
          </button>

          <div className="space-y-1">
            <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[var(--ds-text)] lg:text-[28px]">
              Review your publishing agreement
            </h1>
            <p className="text-[14px] leading-[1.6] text-[var(--ds-slate)] tabular-nums">
              {selectedPlan.planName} · {selectedPlan.priceLabel} · Draft
            </p>
            <p className="max-w-2xl text-sm leading-6 text-[var(--ds-slate)]">
              Add your book details and tell us what you’d like to change. Sending a request does not sign the agreement or collect a payment.
            </p>
          </div>
        </div>

        {submitError && <InlineFeedback tone="danger" message={submitError} />}
        {submitted && <p role="status">Request sent for review. Your agreement will appear when your account refreshes.</p>}
        {selectedPlan.planId === 'internal_test_v1' && <p role="status" className="text-sm">Internal Test Plan (₹0, non-production only). Admin review, both signatures and zero-due test settlement are required. Excluded from commercial billing and GST invoices.</p>}

        <form onSubmit={(e) => void handleSubmitAgreementRequest(e)} className="space-y-4">
          {/* Book & Author Identification */}
          <section className="rounded-[16px] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 space-y-4">
            <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--ds-text)]">
              Book details
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Book title"
                required
                maxLength={240}
                value={bookTitle}
                onChange={(e) => {
                  setBookTitle(e.target.value);
                  setConfirmCancel(false);
                }}
                placeholder="Enter your book title"
                hint="A working title is fine — you can finalize it later with our editorial team."
                className="text-base sm:text-[13px]"
              />
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <label className="text-[13px] font-medium text-[var(--ds-text)]">
                    Full legal name
                  </label>
                  {Boolean(linkedAuthor || (isAdditionalBook && defaultAuthorName.trim())) && (
                    <span className="inline-flex items-center rounded-full bg-[#EEF3FB] px-2 py-0.5 text-[11px] font-semibold text-[#0A2A66]">
                      Linked to account
                    </span>
                  )}
                </div>
                <input
                  required
                  maxLength={160}
                  readOnly={Boolean(linkedAuthor || (isAdditionalBook && defaultAuthorName.trim()))}
                  value={linkedAuthor?.name || (isAdditionalBook && defaultAuthorName.trim() ? defaultAuthorName.trim() : authorName)}
                  onChange={(e) => {
                    if (!linkedAuthor && !(isAdditionalBook && defaultAuthorName.trim())) {
                      setAuthorName(e.target.value);
                    }
                  }}
                  placeholder="Author full name"
                  className={cn(
                    'min-h-11 w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] px-3 text-base sm:text-[13px]',
                    Boolean(linkedAuthor || (isAdditionalBook && defaultAuthorName.trim()))
                      ? 'cursor-not-allowed bg-[#F8FAFC] text-[#475569]'
                      : 'bg-white text-[var(--ds-text)]',
                  )}
                />
                {linkedAuthor?.email && (
                  <p className="text-[12px] text-[var(--ds-text-muted)]">
                    Verified email: <strong className="font-medium text-[var(--ds-text)]">{linkedAuthor.email}</strong>
                  </p>
                )}
                {Boolean(linkedAuthor || (isAdditionalBook && defaultAuthorName.trim())) && (
                  <p className="text-[11.5px] text-[var(--ds-text-muted)]">
                    Linked to your verified author account. Use Pen name below for a different book name, or update in My Profile.
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Input
                  label="Language"
                  list="portal-book-languages"
                  maxLength={80}
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  placeholder="Search or enter language"
                  className="text-base sm:text-[13px]"
                />
                <datalist id="portal-book-languages">
                  {COMMON_BOOK_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang} />
                  ))}
                </datalist>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Common book languages">
                  {QUICK_LANGUAGES.map((lang) => {
                    const active = language.trim().toLowerCase() === lang.toLowerCase();
                    return (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => setLanguage(lang)}
                        className={cn(
                          'min-h-9 rounded-lg border px-2.5 text-[12px] font-medium transition-colors',
                          active
                            ? 'border-[var(--ds-navy)] bg-[var(--ds-navy)] text-white'
                            : 'border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[var(--ds-slate)] hover:border-[var(--ds-navy)]/40 hover:text-[var(--ds-navy)]',
                        )}
                      >
                        {lang}
                      </button>
                    );
                  })}
                </div>
              </div>
              <Input
                label={isLiveApi ? "Mobile number" : "Phone or WhatsApp (optional)"}
                required={isLiveApi}
                maxLength={24}
                value={authorPhone}
                onChange={(e) => setAuthorPhone(e.target.value)}
                placeholder="+91 98XXX XXXXX"
                className="text-base sm:text-[13px]"
              />
              <Input label="Genre (optional)" maxLength={100} value={genre} onChange={e=>setGenre(e.target.value)}/>
              <Input label="Estimated pages (optional)" type="number" min={1} max={10000} value={pages} onChange={e=>setPages(e.target.value)}/>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={usesPenName} onChange={e=>setUsesPenName(e.target.checked)}/> I publish under a pen name</label>
              {usesPenName&&<Input label="Pen name" required maxLength={120} value={penName} onChange={e=>setPenName(e.target.value)}/>}
              <label className="space-y-1 text-sm sm:col-span-2"><span>Billing address (optional)</span><textarea className="w-full rounded-lg border border-[var(--ds-border)] p-3" rows={3} maxLength={400} value={billingAddress} onChange={e=>setBillingAddress(e.target.value)}/></label>
              <label className="space-y-1 text-sm sm:col-span-2"><span>Other requirements (optional)</span><textarea className="w-full rounded-lg border border-[var(--ds-border)] p-3" rows={3} maxLength={1500} value={requirements} onChange={e=>setRequirements(e.target.value)}/></label>
              {draftKey&&<label className="flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={rememberDraft} onChange={e=>setRememberDraft(e.target.checked)}/> Remember this draft in this browser tab for up to two hours (excludes billing address). Avoid on shared devices.</label>}
              {restored&&<p className="text-sm sm:col-span-2">Draft restored. Review current plan details and re-enter billing address if needed.</p>}
              {draftStorageFailed&&<p role="status" className="text-sm sm:col-span-2">This browser could not save the draft.</p>}
            </div>
          </section>

          {/* SECTION 01: YOUR PUBLISHING PLAN */}
          <section className="overflow-hidden rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface)]">
            <button
              type="button"
              aria-expanded={openSections.plan}
              onClick={() => setOpenSections((s) => ({ ...s, plan: !s.plan }))}
              className="flex min-h-[60px] w-full items-center justify-between gap-3 px-5 py-4 text-left hover:bg-[var(--ds-surface-hover)]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--ds-navy-tint)] font-mono text-[12px] font-semibold text-[var(--ds-navy)]">
                  01
                </span>
                <div className="min-w-0">
                  <div className="text-[16px] font-semibold text-[var(--ds-text)]">
                    Your publishing plan
                  </div>
                  <div className="truncate text-[13px] tabular-nums text-[var(--ds-text-muted)]">
                    Services, price, and included benefits · {selectedPlan.planName} ·{' '}
                    {selectedPlan.priceLabel}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Package className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
                <ChevronDown
                  className={cn(
                    'size-4 text-[var(--ds-text-muted)] transition-transform duration-[var(--motion-fast)]',
                    openSections.plan && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </div>
            </button>
            {openSections.plan && (
              <div className="space-y-4 border-t border-[var(--ds-border-subtle)] p-5">
                <dl className="grid grid-cols-2 gap-4 text-[14px] sm:grid-cols-4">
                  <div>
                    <dt className="text-[12px] text-[var(--ds-text-muted)]">Plan</dt>
                    <dd className="mt-0.5 font-semibold text-[var(--ds-text)]">
                      {selectedPlan.planName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[var(--ds-text-muted)]">Package fee</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums text-[var(--ds-text)]">
                      {selectedPlan.priceLabel}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[var(--ds-text-muted)]">Author copies</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums text-[var(--ds-text)]">
                      {selectedPlan.includedAuthorCopies} complimentary
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[var(--ds-text-muted)]">Royalty</dt>
                    <dd className="mt-0.5 font-semibold text-[var(--ds-text)]">
                      {selectedPlan.royaltyTerms}
                    </dd>
                  </div>
                </dl>

                {selectedPlan.includedServices.length > 0 && (
                  <div className="grid grid-cols-1 gap-4 border-t border-[var(--ds-border-subtle)] pt-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <div className="text-[13px] font-semibold text-[var(--ds-text)]">
                        Included services
                      </div>
                      <ul className="space-y-1.5 text-[14px] text-[var(--ds-slate)]">
                        {selectedPlan.includedServices.map((svc) => (
                          <li key={svc} className="flex items-start gap-2">
                            <Check
                              className="mt-1 size-3.5 shrink-0 text-[var(--ds-navy)]"
                              aria-hidden="true"
                            />
                            <span>{svc}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    {selectedPlan.deliverables.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-[13px] font-semibold text-[var(--ds-text)]">
                          Deliverables
                        </div>
                        <ul className="space-y-1.5 text-[14px] text-[var(--ds-slate)]">
                          {selectedPlan.deliverables.map((item) => (
                            <li key={item} className="flex items-start gap-2">
                              <Check
                                className="mt-1 size-3.5 shrink-0 text-[var(--ds-copper)]"
                                aria-hidden="true"
                              />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* SECTION 02: PUBLISHING TERMS */}
          <section className="overflow-hidden rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface)]">
            <button
              type="button"
              aria-expanded={openSections.terms}
              onClick={() => setOpenSections((s) => ({ ...s, terms: !s.terms }))}
              className="flex min-h-[60px] w-full items-center justify-between gap-3 px-5 py-4 text-left hover:bg-[var(--ds-surface-hover)]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--ds-navy-tint)] font-mono text-[12px] font-semibold text-[var(--ds-navy)]">
                  02
                </span>
                <div className="min-w-0">
                  <div className="text-[16px] font-semibold text-[var(--ds-text)]">
                    Annexure B · Publishing terms
                  </div>
                  <div className="truncate text-[13px] text-[var(--ds-text-muted)]">
                    {agreementTemplate
                      ? `Standard terms v${agreementTemplate.termsVersion} · ${activeClauses.length} sections`
                      : `Copyright, royalties, and responsibilities · ${activeClauses.length} sections`}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Scale className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
                <ChevronDown
                  className={cn(
                    'size-4 text-[var(--ds-text-muted)] transition-transform duration-[var(--motion-fast)]',
                    openSections.terms && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </div>
            </button>
            {openSections.terms && (
              <div className="border-t border-[var(--ds-border-subtle)] p-5">
                <div className="mx-auto max-w-[68ch] whitespace-pre-wrap break-words font-serif text-[15px] leading-[1.85] text-[var(--ds-text)]">
                  {generatedTerms}
                </div>
              </div>
            )}
          </section>

          {/* SECTION 03: CUSTOMIZATION NOTES (OPTIONAL) */}
          <section className="overflow-hidden rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface)]">
            <button
              type="button"
              aria-expanded={openSections.customNotes}
              onClick={() => setOpenSections((s) => ({ ...s, customNotes: !s.customNotes }))}
              className="flex min-h-[60px] w-full items-center justify-between gap-3 px-5 py-4 text-left hover:bg-[var(--ds-surface-hover)]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--ds-navy-tint)] font-mono text-[12px] font-semibold text-[var(--ds-navy)]">
                  03
                </span>
                <div className="min-w-0">
                  <div className="text-[16px] font-semibold text-[var(--ds-text)]">
                    Customization notes (optional)
                  </div>
                  <div className="text-[13px] text-[var(--ds-text-muted)]">
                    Request plan adjustments or agreement changes before review
                    {planComment.trim() || agreementComment.trim() ? ' · Notes added' : ''}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <MessageSquare className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
                <ChevronDown
                  className={cn(
                    'size-4 text-[var(--ds-text-muted)] transition-transform duration-[var(--motion-fast)]',
                    openSections.customNotes && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </div>
            </button>
            {openSections.customNotes && (
              <div className="grid grid-cols-1 gap-4 border-t border-[var(--ds-border-subtle)] p-5 md:grid-cols-2">
                <label className="block space-y-1.5 text-[13px] font-medium text-[var(--ds-text)]">
                  <span>Changes to your plan</span>
                  <textarea
                    aria-label="Changes to your plan"
                    rows={3}
                    maxLength={1500}
                    value={planComment}
                    onChange={(e) => {
                      setPlanComment(e.target.value);
                      setConfirmCancel(false);
                    }}
                    disabled={submitting}
                    placeholder={PLAN_CUSTOMIZATION_PLACEHOLDER}
                    className="w-full rounded-[10px] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3.5 py-2.5 text-base sm:text-[14px] leading-[1.6] text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
                  />
                </label>
                <label className="block space-y-1.5 text-[13px] font-medium text-[var(--ds-text)]">
                  <span>Changes to your agreement</span>
                  <textarea
                    aria-label="Changes to your agreement"
                    rows={3}
                    maxLength={1500}
                    value={agreementComment}
                    onChange={(e) => {
                      setAgreementComment(e.target.value);
                      setConfirmCancel(false);
                    }}
                    disabled={submitting}
                    placeholder={AGREEMENT_CUSTOMIZATION_PLACEHOLDER}
                    className="w-full rounded-[10px] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3.5 py-2.5 text-base sm:text-[14px] leading-[1.6] text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
                  />
                </label>
              </div>
            )}
          </section>

          <div className="space-y-3 rounded-[16px] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[14px] text-[var(--ds-slate)]">
                After our review, you can check the updated terms in Agreement before signing.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  loading={downloadingDraft}
                  disabled={submitting || downloadingDraft}
                  leadingIcon={<Download className="size-4" />}
                  className="min-h-[46px] px-4 text-[14px]"
                  onClick={() => void handleDownloadDraftPdf()}
                >
                  Download Draft PDF
                </Button>
                {onCancel && !confirmCancel && (
                  <Button
                    variant="secondary"
                    className="min-h-[46px] px-5 text-[14px]"
                    onClick={handleSafeCancel}
                  >
                    Cancel
                  </Button>
                )}
                <Button
                  type="submit"
                  variant="primary"
                  loading={submitting}
                  disabled={submitted}
                  leadingIcon={<Send className="size-4" />}
                  className="min-h-[46px] px-5 text-[14px]"
                >
                  Send for review
                </Button>
              </div>
            </div>
            {confirmCancel && onCancel && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ds-border-subtle)] pt-3 text-[13px] text-[var(--ds-slate)]"
              >
                <span>Leave without sending your unsent draft?</span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="min-h-[40px]"
                    onClick={() => setConfirmCancel(false)}
                  >
                    Keep editing
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="min-h-[40px]"
                    onClick={() => {
                      setConfirmCancel(false);
                      if(draftKey)clearCanonicalSessionDraft(canonicalTabStorage(),draftKey);
                      onCancel();
                    }}
                  >
                    Discard draft
                  </Button>
                </div>
              </div>
            )}
          </div>
        </form>
      </div>
    );
  }

  /* Step 1: Plan Selection Directory */
  return (
    <div className="space-y-6" data-testid="portal-publishing-plans">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="mb-1 inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-medium text-[var(--ds-slate)] hover:text-[var(--ds-navy)]"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              <span>Back</span>
            </button>
          )}
          <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[var(--ds-text)] lg:text-[28px]">
            {isAdditionalBook ? 'Publish a book' : 'Choose your plan'}
          </h1>
        </div>
      </div>

      {plansError && <InlineFeedback tone="danger" message={plansError} />}

      {!loadingPlans && selectedPlanId && !selectedPlan && plans.length > 0 && (
        <p role="status">Your selected plan is unavailable. Choose a current plan to continue.</p>
      )}
      {loadingPlans ? (
        <AstralinkLoader label="Loading publishing plans" />
      ) : plans.length === 0 ? (
        <div className="rounded-[16px] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 text-[15px] text-[var(--ds-slate)]">
          Publishing plans unavailable. Contact support.
        </div>
      ) : (
        <div className="mx-auto max-w-[740px] space-y-3">
          {plans.map((plan) => (
            <article
              key={plan.planId}
              className="flex flex-col gap-3 rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4"
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex size-11 shrink-0 items-center justify-center rounded-[12px] bg-[var(--astral-plans-wash)]">
                      <PlanPackageIcon
                        planId={plan.planId.toLowerCase().replace(/^starlight$/, 'starlite')}
                        size={34}
                      />
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-[var(--astral-navy)]">
                        {plan.planName}
                      </h2>
                      <p className="mt-0.5 text-[13px] text-[var(--astral-slate)]">
                        {plan.publishingTimeline} · {plan.includedAuthorCopies} author copies
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-semibold tabular-nums text-[var(--astral-navy)]">
                      {plan.priceLabel}
                    </div>
                  </div>
                </div>

                <details className="text-sm text-[var(--ds-slate)]">
                  <summary className="min-h-11 cursor-pointer font-medium text-[var(--ds-navy)]">
                    Plan details
                  </summary>
                  <dl className="grid grid-cols-2 gap-3 border-y border-[var(--ds-border-subtle)] py-3.5 text-[14px]">
                    <div>
                      <dt className="text-[12px] text-[var(--ds-text-muted)]">Author copies</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-[var(--ds-text)]">
                        {plan.includedAuthorCopies} complimentary
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[12px] text-[var(--ds-text-muted)]">Royalty</dt>
                      <dd className="mt-0.5 font-semibold text-[var(--ds-text)]">
                        {plan.royaltyTerms}
                      </dd>
                    </div>
                  </dl>

                  <p className="mt-3 font-medium text-[var(--ds-navy)]">Included services</p>
                  <ul className="mt-2 space-y-2">
                    {plan.includedServices.map((svc) => (
                      <li key={svc} className="flex items-start gap-2">
                        <Check
                          className="mt-1 size-4 shrink-0 text-[var(--ds-navy)]"
                          aria-hidden="true"
                        />
                        <span>{svc}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </div>

              <Button
                variant="primary"
                className="min-h-[46px] w-full text-[14px]"
                onClick={() => setSelectedPlanId(plan.planId)}
              >
                Select {plan.planName}
              </Button>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
