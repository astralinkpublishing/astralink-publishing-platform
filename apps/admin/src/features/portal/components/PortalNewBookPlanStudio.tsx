import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Tag,
} from 'lucide-react';
import type { PublishingOperationsAdapter } from '../../../backend/publishingOperations';
import type { Author } from '../../authors/crmModel';
import { formatInrPaise } from '../../finance/financeModel';
import {
  buildSampleDesignWhatsappHref,
  computePlanTaxBreakdown,
  evaluatePromoOfferLocally,
  readPreviewPlanCatalog,
  readPreviewPromos,
} from '../../plans/planCatalogModel';
import type { ManagedPublishingPlan, PlanGstMode } from '../../plans/planCatalogModel';
import { Button, Input } from '@/design-system';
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
  const [whatsappNumber, setWhatsappNumber] = useState(previewCatalog.sampleDesignWhatsapp);
  const [selectedPlanId, setSelectedPlanId] = useState(
    () =>
      initialPlanId ||
      previewCatalog.plans[2]?.planId ||
      previewCatalog.plans[0]?.planId ||
      'infinity',
  );

  const [promoInput, setPromoInput] = useState(() => {
    if (initialPromoCode?.trim()) return initialPromoCode.trim().toUpperCase();
    if (typeof window !== 'undefined') {
      const fromUrl = new URLSearchParams(window.location.search).get('promo');
      if (fromUrl?.trim()) return fromUrl.trim().toUpperCase();
    }
    return '';
  });
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    revision?: number;
    discountPaise: number;
  } | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoMsg, setPromoMsg] = useState<{ ok: boolean; text: string } | null>(null);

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
    if (!connected || isDemoMode || !publishingApi?.configured) return;
    let alive = true;
    void publishingApi
      .listWebsitePublishingPlans()
      .then((res) => {
        if (!alive || !Array.isArray(res?.plans) || res.plans.length === 0) return;
        const mapped: ManagedPublishingPlan[] = res.plans.map((p, idx) => {
          const anyP = p as typeof p & {
            enteredPricePaise?: number;
            mrpPaise?: number | null;
            gstMode?: PlanGstMode;
            tagline?: string;
            popular?: boolean;
            badgeLabel?: string;
            defaultRoyaltyPct?: number;
          };
          return {
            planId: p.planId,
            planName: p.planName,
            version: p.version,
            tagline: anyP.tagline || '',
            active: true,
            publicOnWebsite: true,
            displayOrder: idx + 1,
            popular: Boolean(anyP.popular || p.planId === 'infinity'),
            badgeLabel: anyP.badgeLabel || (p.planId === 'infinity' ? 'Most Popular' : ''),
            enteredPricePaise: anyP.enteredPricePaise ?? p.basePricePaise,
            mrpPaise: anyP.mrpPaise ?? null,
            gstMode: anyP.gstMode ?? (p.basePricePaise === 0 ? 'non_gst' : 'exclusive_18'),
            defaultRoyaltyPct: anyP.defaultRoyaltyPct ?? 80,
            royaltyTerms: p.royaltyTerms,
            supportedFormats: 'both',
            includedAuthorCopies: p.includedAuthorCopies,
            publishingTimeline: p.publishingTimeline || '25-35 Working Days',
            includedServices: p.includedServices,
            deliverables: p.deliverables ?? [],
            comparison: {
              isbn: 'Paperback + eBook',
              coverDesign: 'Custom',
              distribution: 'India + Global',
              authorCopies: `${p.includedAuthorCopies} Copies`,
              royalty: p.royaltyTerms,
              marketing: 'Included',
              support: 'Dedicated',
            },
          };
        });
        setPlans(mapped);
        if (res.agreementTemplate?.publisherPhone) {
          setWhatsappNumber(res.agreementTemplate.publisherPhone);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [connected, isDemoMode, publishingApi]);

  const activePlan = plans.find((p) => p.planId === selectedPlanId) ?? plans[0] ?? null;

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

  async function handleApplyPromo() {
    if (!activePlan) return;
    const code = promoInput.trim().toUpperCase();
    if (!code) {
      setPromoMsg({ ok: false, text: 'Enter a promo code first.' });
      return;
    }
    setPromoBusy(true);
    setPromoMsg(null);
    try {
      if (connected && !isDemoMode && publishingApi?.configured) {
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
          text: `${res.code || code} applied — You save ${formatInrPaise(discount)}.`,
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
            text: `${local.code} applied — You save ${formatInrPaise(local.discountPaise)}.`,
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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!activePlan || !bookTitle.trim()) return;
    setSubmitErr('');
    setSubmitting(true);
    try {
      const promoNote = appliedPromo
        ? `[Promo Code Applied: ${appliedPromo.code} | Discount: ${formatInrPaise(appliedPromo.discountPaise)}]`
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
          activePlan.planId.toLowerCase() === 'elite' ? 'Elite' : 'Infinity';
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
        err instanceof Error ? err.message : 'Unable to submit book request. Try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  const sampleWaHref = buildSampleDesignWhatsappHref(whatsappNumber, bookTitle);

  return (
    <div className="mx-auto w-full max-w-[1060px] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          leadingIcon={<ArrowLeft className="size-4" />}
          onClick={onBackToBooks}
        >
          My Books
        </Button>
        <span className="rounded-full bg-[#EEF3FB] px-3 py-1 text-xs font-semibold text-[#0A2A66]">
          Step 1 of 3 · Select Plan &amp; Request Custom Agreement (₹0 Today)
        </span>
      </div>

      {/* 1. 3-Pillar Trust Charter */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-2xl border border-[#DCE4EF] bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
            <ShieldCheck className="size-4 text-[#166534]" />
            <span>₹0 Payment Before Agreement</span>
          </div>
          <p className="mt-1 text-xs text-[#475569]">
            Review and customize your official contract first. Zero payment due today.
          </p>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-[#DCE4EF] bg-white p-4 shadow-xs">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#CE6C2F]">
              <MessageCircle className="size-4 text-[#166534]" />
              <span>Try Sample Design First</span>
            </div>
            <p className="mt-1 text-xs text-[#475569]">
              Preview a sample cover/interior direction before paying for any plan.
            </p>
          </div>
          <a
            href={sampleWaHref}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[#0A2A66] hover:underline"
          >
            <span>Request Sample on WhatsApp</span>
            <ExternalLink className="size-3" />
          </a>
        </div>

        <div className="rounded-2xl border border-[#DCE4EF] bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
            <RotateCcw className="size-4 text-[#0A2A66]" />
            <span>15-Day 100% Money-Back</span>
          </div>
          <p className="mt-1 text-xs text-[#475569]">
            Full refund protection within 15 days of onboarding if you choose not to proceed.
          </p>
        </div>
      </div>

      {/* 2. Plan Cards Grid */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan) => {
          const isSelected = activePlan?.planId === plan.planId;
          const tax = computePlanTaxBreakdown(plan.enteredPricePaise, plan.gstMode);
          return (
            <button
              key={plan.planId}
              type="button"
              onClick={() => {
                setSelectedPlanId(plan.planId);
                setAppliedPromo(null);
                setPromoMsg(null);
              }}
              className={cn(
                'flex flex-col justify-between rounded-2xl border bg-white p-4 text-left transition cursor-pointer',
                isSelected
                  ? 'border-2 border-[#0A2A66] ring-4 ring-[#0A2A66]/10'
                  : 'border-[#DCE4EF] hover:border-[#0A2A66]/45',
              )}
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-base font-bold text-[#0F172A]">{plan.planName}</span>
                  {plan.badgeLabel && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#0A2A66] px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                      <Sparkles className="size-2.5 text-[#FBBF24]" />
                      {plan.badgeLabel}
                    </span>
                  )}
                </div>

                <div className="tabular-nums">
                  {plan.mrpPaise && plan.mrpPaise > plan.enteredPricePaise && (
                    <div className="text-[11px] text-[#94A3B8] line-through">
                      {formatInrPaise(plan.mrpPaise)}
                    </div>
                  )}
                  <span className="text-2xl font-extrabold text-[#0A2A66]">
                    {formatInrPaise(plan.enteredPricePaise)}
                  </span>
                  <span className="ml-1.5 text-[11px] font-semibold text-[#64748B]">
                    {tax.priceSuffixLabel}
                  </span>
                </div>

                <div className="rounded-lg bg-[#F8FAFC] px-2.5 py-1.5 text-[11.5px] font-semibold text-[#334155]">
                  {plan.royaltyTerms} · {plan.includedAuthorCopies} Copies
                </div>

                <ul className="space-y-1.5 pt-1 text-xs text-[#475569]">
                  {plan.includedServices.slice(0, 4).map((s) => (
                    <li key={s} className="flex items-start gap-1.5">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-[#166534]" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div
                className={cn(
                  'mt-4 rounded-xl py-2 text-center text-xs font-bold transition',
                  isSelected
                    ? 'bg-[#0A2A66] text-white'
                    : 'bg-[#EEF3FB] text-[#0A2A66]',
                )}
              >
                {isSelected ? 'Selected ✓' : 'Select Plan'}
              </div>
            </button>
          );
        })}
      </div>

      {/* 3. Promo Code Apply Bar + Book Details Form */}
      {activePlan && breakdown && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Book Details &amp; Promo Code · {activePlan.planName} Plan
            </h2>
            <span className="text-xs font-semibold text-[#166534]">Due Today: ₹0.00</span>
          </div>

          <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-12">
            <div className="space-y-3.5 lg:col-span-7">
              {submitErr && (
                <p
                  role="alert"
                  className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-semibold text-[#991B1B]"
                >
                  {submitErr}
                </p>
              )}

              <Input
                label="Working Book Title"
                required
                placeholder="Enter your manuscript title"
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
                  label="Genre / Category"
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
                label="Custom Plan / Agreement Notes (Optional)"
                placeholder="Any specific format, copy count, or customization request"
                value={customNotes}
                onChange={(e) => setCustomNotes(e.target.value)}
              />
            </div>

            <div className="space-y-3.5 rounded-2xl border border-[#DCE4EF] bg-[#F8FAFC] p-4 lg:col-span-5">
              <div className="space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                  <Tag className="size-3.5 text-[#0A2A66]" />
                  <span>Have a Promo Code?</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    aria-label="Enter promo code"
                    placeholder="Enter code"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    className="h-10 min-w-0 flex-1 rounded-xl border border-[#CBD5E1] bg-white px-3 font-mono text-xs font-bold uppercase text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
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
                      onClick={() => void handleApplyPromo()}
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

              <dl className="space-y-2 border-t border-[#E2E8F0] pt-3 text-xs tabular-nums">
                <div className="flex justify-between text-[#475569]">
                  <dt>{activePlan.planName} Plan</dt>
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
                  <dt>Tax ({breakdown.priceSuffixLabel})</dt>
                  <dd className="font-medium">
                    {breakdown.gstMode === 'non_gst'
                      ? '₹0.00'
                      : `${formatInrPaise(breakdown.gstAmountPaise)}${breakdown.gstMode === 'inclusive_18' ? ' (Included)' : ''}`}
                  </dd>
                </div>

                <div className="flex justify-between border-t border-[#CBD5E1] pt-2 text-sm font-bold text-[#0A2A66]">
                  <dt>Agreement Total</dt>
                  <dd>{formatInrPaise(breakdown.payableTotalPaise)}</dd>
                </div>
              </dl>

              <Button
                type="submit"
                variant="primary"
                loading={submitting}
                disabled={!bookTitle.trim()}
                className="min-h-11 w-full rounded-xl"
              >
                Request Custom Agreement — ₹0 Due Today
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
