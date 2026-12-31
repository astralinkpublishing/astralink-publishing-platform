import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FileSignature,
  Tag,
} from 'lucide-react';
import type { PublishingOperationsAdapter } from '../../../backend/publishingOperations';
import type { Author } from '../../authors/crmModel';
import { formatInrPaise } from '../../finance/financeModel';
import {
  computePlanTaxBreakdown,
  evaluatePromoOfferLocally,
  readPreviewPlanCatalog,
  readPreviewPromos,
  resolvePlanSeries,
} from '../../plans/planCatalogModel';
import type {
  ManagedPublishingPlan,
  PlanGstMode,
  PlanSeriesKind,
} from '../../plans/planCatalogModel';
import { Button, Input, Select } from '@/design-system';
import { cn } from '@/lib/utils';

export interface PortalNewBookSubmissionResult {
  id: string;
  bookTitle: string;
  planName: string;
}

export interface PortalNewBookPlanStudioProps {
  author: Author;
  connected: boolean;
  isDemoMode: boolean;
  publishingApi?: PublishingOperationsAdapter;
  initialPlanId?: string;
  initialPromoCode?: string;
  onBackToBooks: () => void;
  onSubmittedConnected: (res: PortalNewBookSubmissionResult) => void;
  onSubmitPreview: (payload: {
    planId: 'Infinity' | 'Elite';
    authorName: string;
    authorPhone: string;
    bookTitle: string;
    language: string;
    planCustomizationComment: string;
    agreementCustomizationComment: string;
  }) => void;
}

export default function PortalNewBookPlanStudio({
  author,
  connected,
  isDemoMode,
  publishingApi,
  initialPlanId,
  initialPromoCode,
  onBackToBooks,
  onSubmittedConnected,
  onSubmitPreview,
}: PortalNewBookPlanStudioProps) {
  const previewCatalog = useMemo(() => readPreviewPlanCatalog(), []);
  const [plans, setPlans] = useState<ManagedPublishingPlan[]>(() =>
    previewCatalog.plans.filter((p) => p.active),
  );
  const [plansLoadedFromApi, setPlansLoadedFromApi] = useState(
    !(connected && !isDemoMode && publishingApi?.configured),
  );

  const requestedUrlPlan = useMemo(() => {
    if (initialPlanId?.trim()) return initialPlanId.trim().toLowerCase();
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('plan');
      if (p?.trim()) return p.trim().toLowerCase();
    }
    return '';
  }, [initialPlanId]);

  const [selectedPlanId, setSelectedPlanId] = useState<string>(() => {
    if (requestedUrlPlan) return requestedUrlPlan;
    return (
      previewCatalog.plans.find((p) => p.popular)?.planId ||
      previewCatalog.plans[0]?.planId ||
      'galaxy'
    );
  });

  const initialCodeFromUrl = useMemo(() => {
    if (initialPromoCode?.trim()) return initialPromoCode.trim().toUpperCase();
    if (typeof window !== 'undefined') {
      const fromUrl = new URLSearchParams(window.location.search).get('promo');
      if (fromUrl?.trim()) return fromUrl.trim().toUpperCase();
    }
    return '';
  }, [initialPromoCode]);

  const [promoInput, setPromoInput] = useState(initialCodeFromUrl);
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    revision?: number;
    discountPaise: number;
  } | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoMsg, setPromoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const autoAppliedRef = useRef(false);

  const [bookTitle, setBookTitle] = useState('');
  const [language, setLanguage] = useState('Hindi');
  const [genre, setGenre] = useState('');
  const [authorPhone, setAuthorPhone] = useState(
    author.mobileNumber || author.whatsappNumber || '',
  );
  const [customNotes, setCustomNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState('');

  useEffect(() => {
    if (requestedUrlPlan) {
      setSelectedPlanId(requestedUrlPlan);
    }
  }, [requestedUrlPlan]);

  useEffect(() => {
    if (!connected || isDemoMode || !publishingApi?.configured) return;
    let alive = true;
    void Promise.all([
      publishingApi.listWebsitePublishingPlans(),
      typeof fetch === 'function'
        ? fetch('/api/v1/public/publishing-plans', {
            headers: { Accept: 'application/json' },
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([res, publicRes]) => {
        if (!alive || !Array.isArray(res?.plans) || res.plans.length === 0) {
          if (alive) setPlansLoadedFromApi(true);
          return;
        }
        const publicById = new Map<string, ManagedPublishingPlan>();
        if (Array.isArray(publicRes?.plans)) {
          for (const item of publicRes.plans as ManagedPublishingPlan[]) {
            if (item?.planId) publicById.set(item.planId.toLowerCase(), item);
          }
        }

        const mapped: ManagedPublishingPlan[] = res.plans.map((p, idx) => {
          const pubMeta = publicById.get(p.planId.toLowerCase());
          const inferredSeries: PlanSeriesKind =
            pubMeta?.series === 'ebook' ||
            pubMeta?.supportedFormats === 'ebook' ||
            p.planId === 'starlite' ||
            p.planId === 'nova'
              ? 'ebook'
              : 'print';
          const gstMode: PlanGstMode =
            pubMeta?.gstMode ?? (p.basePricePaise === 0 ? 'non_gst' : 'exclusive_18');
          const enteredPricePaise = pubMeta?.enteredPricePaise ?? p.basePricePaise;
          return {
            planId: p.planId,
            planName: p.planName,
            series: inferredSeries,
            subtitle: pubMeta?.subtitle || pubMeta?.tagline || '',
            version: p.version,
            tagline: pubMeta?.tagline || pubMeta?.subtitle || '',
            active: true,
            publicOnWebsite: true,
            displayOrder: pubMeta?.displayOrder ?? idx + 1,
            popular: Boolean(pubMeta?.popular),
            badgeLabel: pubMeta?.badgeLabel || '',
            enteredPricePaise,
            mrpPaise: pubMeta?.mrpPaise ?? null,
            gstMode,
            defaultRoyaltyPct: pubMeta?.defaultRoyaltyPct ?? 100,
            royaltyTerms: p.royaltyTerms,
            supportedFormats: inferredSeries === 'ebook' ? 'ebook' : 'both',
            includedAuthorCopies: p.includedAuthorCopies,
            publishingTimeline:
              p.publishingTimeline || pubMeta?.publishingTimeline || '20-30 Working Days',
            includedServices: p.includedServices,
            deliverables: p.deliverables ?? [],
            comparison: {
              format: inferredSeries === 'ebook' ? 'eBook Only' : 'Paperback + eBook',
              isbn: 'Included',
              coverDesign: 'Custom',
              distribution: 'India + Global',
              authorCopies:
                p.includedAuthorCopies > 0 ? `${p.includedAuthorCopies} Copies` : '—',
              royalty: p.royaltyTerms,
              marketing: 'Included',
              support: 'Dedicated',
            },
          };
        });
        mapped.sort((a, b) => a.displayOrder - b.displayOrder);
        setPlans(mapped);
        setSelectedPlanId((prev) => {
          const target = (requestedUrlPlan || prev).toLowerCase();
          const hit = mapped.find((m) => m.planId.toLowerCase() === target);
          return hit ? hit.planId : mapped[0].planId;
        });
        setPlansLoadedFromApi(true);
      })
      .catch(() => {
        if (alive) setPlansLoadedFromApi(true);
      });
    return () => {
      alive = false;
    };
  }, [connected, isDemoMode, publishingApi, requestedUrlPlan]);

  const activePlan =
    plans.find((p) => p.planId.toLowerCase() === selectedPlanId.toLowerCase()) ??
    plans[0] ??
    null;

  const breakdown = useMemo(
    () =>
      activePlan
        ? computePlanTaxBreakdown(
            activePlan.enteredPricePaise,
            activePlan.gstMode,
            appliedPromo?.discountPaise ?? 0,
          )
        : null,
    [activePlan, appliedPromo],
  );

  async function applyPromoCode(rawCode: string) {
    if (!activePlan) return;
    const code = rawCode.trim().toUpperCase();
    if (!code) {
      setPromoMsg({ ok: false, text: 'Enter a promo code.' });
      return;
    }
    setPromoBusy(true);
    setPromoMsg(null);
    try {
      if (connected && !isDemoMode && publishingApi?.configured && activePlan.version) {
        const res = await publishingApi.quoteWebsitePromoCode({
          planId: activePlan.planId,
          planVersion: activePlan.version,
          promoCode: code,
        });
        const discount = Math.max(0, Number(res.discountPaise ?? 0));
        setAppliedPromo({
          code: res.code || code,
          revision: typeof res.revision === 'number' ? res.revision : undefined,
          discountPaise: discount,
        });
        setPromoMsg({
          ok: true,
          text: `${res.code || code} applied (-${formatInrPaise(discount)})`,
        });
      } else if (connected && !isDemoMode) {
        const r = await fetch('/api/v1/public/promo-quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ planId: activePlan.planId, promoCode: code }),
        });
        const body = await r.json();
        if (!r.ok) {
          throw new Error(body?.error || 'Invalid or expired promo code.');
        }
        const discount = Math.max(0, Number(body.discountPaise ?? 0));
        setAppliedPromo({
          code: body.code || code,
          revision:
            typeof body.promoRevision === 'number' ? body.promoRevision : undefined,
          discountPaise: discount,
        });
        setPromoMsg({
          ok: true,
          text: `${body.code || code} applied (-${formatInrPaise(discount)})`,
        });
      } else {
        const local = evaluatePromoOfferLocally({
          codeInput: code,
          planId: activePlan.planId,
          enteredPricePaise: activePlan.enteredPricePaise,
          gstMode: activePlan.gstMode,
          authorEmail: author.portalEmail,
          offers: readPreviewPromos(),
        });
        if (!local.ok) {
          setAppliedPromo(null);
          setPromoMsg({ ok: false, text: local.error });
        } else {
          setAppliedPromo({ code: local.code, discountPaise: local.discountPaise });
          setPromoMsg({
            ok: true,
            text: `${local.code} applied (-${formatInrPaise(local.discountPaise)})`,
          });
        }
      }
    } catch (err) {
      setAppliedPromo(null);
      setPromoMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Invalid or expired promo code.',
      });
    } finally {
      setPromoBusy(false);
    }
  }

  useEffect(() => {
    if (
      !autoAppliedRef.current &&
      initialCodeFromUrl &&
      plansLoadedFromApi &&
      activePlan
    ) {
      autoAppliedRef.current = true;
      void applyPromoCode(initialCodeFromUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCodeFromUrl, plansLoadedFromApi, activePlan?.planId]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!activePlan || !bookTitle.trim()) return;
    setSubmitErr('');
    setSubmitting(true);
    try {
      const promoNote = appliedPromo
        ? `[Promo Code: ${appliedPromo.code} | Discount: ${formatInrPaise(appliedPromo.discountPaise)}]`
        : '';
      const combinedNotes = [customNotes.trim(), promoNote].filter(Boolean).join(' ');

      if (connected && !isDemoMode && publishingApi?.configured && activePlan.version) {
        const res = await publishingApi.createWebsitePublishingRequest({
          planId: activePlan.planId,
          planVersion: activePlan.version,
          authorName: author.name,
          authorPhone: authorPhone.trim() || undefined,
          penName: author.penName || undefined,
          bookTitle: bookTitle.trim(),
          language: language.trim() || undefined,
          genre: genre.trim() || undefined,
          requirements: combinedNotes || undefined,
          planCustomizationComment: combinedNotes || undefined,
          ...(appliedPromo && typeof appliedPromo.revision === 'number'
            ? { promoCode: appliedPromo.code, promoRevision: appliedPromo.revision }
            : {}),
        });
        onSubmittedConnected({
          id: res.id,
          bookTitle: res.bookTitle,
          planName: res.planName,
        });
      } else {
        const previewPlanId: 'Infinity' | 'Elite' =
          resolvePlanSeries(activePlan) === 'ebook' ? 'Elite' : 'Infinity';
        onSubmitPreview({
          planId: previewPlanId,
          authorName: author.name,
          authorPhone: authorPhone.trim(),
          bookTitle: bookTitle.trim(),
          language: language.trim() || 'Hindi',
          planCustomizationComment: combinedNotes,
          agreementCustomizationComment: '',
        });
      }
    } catch (err) {
      setSubmitErr(
        err instanceof Error ? err.message : 'Unable to submit agreement request. Try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[780px] space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          leadingIcon={<ArrowLeft className="size-4" />}
          onClick={onBackToBooks}
        >
          My Books
        </Button>
        <span className="text-xs font-semibold text-[#166534]">₹0 payable before agreement</span>
      </div>

      {activePlan && breakdown && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                <FileSignature className="size-4" />
              </span>
              <h1 className="text-sm font-semibold text-[#0F172A]">
                Request Publishing Agreement
              </h1>
            </div>
            <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-[#0A2A66] ring-1 ring-[#CBD5E1]">
              {resolvePlanSeries(activePlan) === 'ebook' ? 'eBook Only' : 'Paperback + eBook'}
            </span>
          </div>

          <div className="space-y-5 p-5 sm:p-6">
            {submitErr && (
              <p
                role="alert"
                className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-semibold text-[#991B1B]"
              >
                {submitErr}
              </p>
            )}

            <div className="rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-4 space-y-3">
              <Select
                label="Selected Publishing Plan"
                value={activePlan.planId}
                onValueChange={(val) => {
                  setSelectedPlanId(val);
                  setAppliedPromo(null);
                  setPromoMsg(null);
                }}
                options={plans.map((p) => {
                  const pTax = computePlanTaxBreakdown(p.enteredPricePaise, p.gstMode);
                  const formatTag =
                    p.planId.toLowerCase() === 'sandbox-zero'
                      ? 'Testing Only'
                      : resolvePlanSeries(p) === 'ebook'
                        ? 'eBook Only'
                        : 'Paperback + eBook';
                  return {
                    value: p.planId,
                    label: `${p.planName} (${formatTag}) — ${formatInrPaise(p.enteredPricePaise)} (${pTax.priceSuffixLabel})`,
                  };
                })}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-2.5 text-xs text-[#334155]">
                <span>
                  <strong>{activePlan.royaltyTerms}</strong>
                  {activePlan.includedAuthorCopies > 0
                    ? ` · ${activePlan.includedAuthorCopies} Author Copies`
                    : ''}
                  {activePlan.publishingTimeline ? ` · ${activePlan.publishingTimeline}` : ''}
                </span>
                <a
                  href="/plans#compare-plans"
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[#0A2A66] hover:underline"
                >
                  View plan details
                </a>
              </div>
            </div>

            <div className="space-y-3.5">
              <Input
                label="Book Title"
                required
                placeholder="Enter your working book title"
                value={bookTitle}
                onChange={(e) => setBookTitle(e.target.value)}
              />

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <Input
                  label="Book Language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  placeholder="Hindi / English"
                />
                <Input
                  label="Genre (Optional)"
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  placeholder="Poetry / Fiction"
                />
                <Input
                  label="Mobile / WhatsApp"
                  value={authorPhone}
                  onChange={(e) => setAuthorPhone(e.target.value)}
                />
              </div>

              <Input
                label="Notes for Agreement (Optional)"
                placeholder="Any custom copy count or specific requirement"
                value={customNotes}
                onChange={(e) => setCustomNotes(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#DCE4EF] bg-[#FAFBFD] p-4 sm:grid-cols-12 sm:items-center">
              <div className="space-y-1.5 sm:col-span-7">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#334155]">
                  <Tag className="size-3.5 text-[#0A2A66]" />
                  <span>Promo Code</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    aria-label="Enter promo code"
                    placeholder="Optional code"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    className="h-9 min-w-0 flex-1 rounded-xl border border-[#CBD5E1] bg-white px-3 font-mono text-xs font-bold uppercase text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                  />
                  {appliedPromo ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setAppliedPromo(null);
                        setPromoInput('');
                        setPromoMsg(null);
                      }}
                    >
                      Remove
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={promoBusy}
                      disabled={!promoInput.trim()}
                      onClick={() => void applyPromoCode(promoInput)}
                    >
                      Apply
                    </Button>
                  )}
                </div>
                {promoMsg && (
                  <p
                    className={cn(
                      'flex items-center gap-1 text-xs font-semibold',
                      promoMsg.ok ? 'text-[#166534]' : 'text-[#B45309]',
                    )}
                  >
                    {promoMsg.ok && <CheckCircle2 className="size-3.5 shrink-0" />}
                    <span>{promoMsg.text}</span>
                  </p>
                )}
              </div>

              <dl className="space-y-1 text-xs tabular-nums sm:col-span-5 sm:border-l sm:border-[#E2E8F0] sm:pl-4">
                <div className="flex justify-between text-[#475569]">
                  <dt>{activePlan.planName} Fee</dt>
                  <dd className="font-semibold text-[#0F172A]">
                    {formatInrPaise(breakdown.enteredPricePaise)}
                  </dd>
                </div>
                {breakdown.discountPaise > 0 && (
                  <div className="flex justify-between text-[#166534]">
                    <dt>Promo ({appliedPromo?.code})</dt>
                    <dd className="font-bold">- {formatInrPaise(breakdown.discountPaise)}</dd>
                  </div>
                )}
                <div className="flex justify-between text-[#475569]">
                  <dt>GST ({breakdown.priceSuffixLabel})</dt>
                  <dd>
                    {breakdown.gstMode === 'non_gst'
                      ? '₹0.00'
                      : `${formatInrPaise(breakdown.gstAmountPaise)}${breakdown.gstMode === 'inclusive_18' ? ' (Incl.)' : ''}`}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-[#CBD5E1] pt-1.5 text-sm font-bold text-[#0A2A66]">
                  <dt>Agreement Total</dt>
                  <dd>{formatInrPaise(breakdown.payableTotalPaise)}</dd>
                </div>
              </dl>
            </div>

            <Button
              type="submit"
              variant="primary"
              loading={submitting}
              disabled={!bookTitle.trim()}
              className="min-h-11 w-full rounded-xl"
            >
              Submit Agreement Request
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
