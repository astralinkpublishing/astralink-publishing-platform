import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  Send,
  Tag,
} from 'lucide-react';
import {
  DEFAULT_PLAN_CATALOG_CONFIG,
  buildSampleDesignWhatsappHref,
  computePlanTaxBreakdown,
  resolvePlanSeries,
} from '../../../../admin/src/features/plans/planCatalogModel';
import type {
  ManagedPublishingPlan,
  PlanTaxBreakdown,
} from '../../../../admin/src/features/plans/planCatalogModel';
import {
  ENABLE_PUBLIC_ZERO_TEST_PLAN,
  PUBLIC_ZERO_TEST_PLAN,
} from '../../data/publishingData';

const PUBLIC_ZERO_MANAGED_PLAN: ManagedPublishingPlan = {
  planId: PUBLIC_ZERO_TEST_PLAN.id,
  planName: PUBLIC_ZERO_TEST_PLAN.name,
  series: 'print',
  subtitle: PUBLIC_ZERO_TEST_PLAN.subtitle,
  bestFor: PUBLIC_ZERO_TEST_PLAN.bestFor,
  tagline: PUBLIC_ZERO_TEST_PLAN.subtitle,
  active: true,
  publicOnWebsite: true,
  displayOrder: 99,
  popular: false,
  badgeLabel: PUBLIC_ZERO_TEST_PLAN.badgeText || 'Test Mode',
  enteredPricePaise: 0,
  mrpPaise: null,
  gstMode: 'non_gst',
  defaultRoyaltyPct: 100,
  royaltyTerms: PUBLIC_ZERO_TEST_PLAN.royalty,
  supportedFormats: 'both',
  includedAuthorCopies: 5,
  publishingTimeline: 'Live testing workflow',
  includedServices: PUBLIC_ZERO_TEST_PLAN.features,
  excludedServices: [],
  deliverables: [],
  comparison: {
    ...PUBLIC_ZERO_TEST_PLAN.comparison,
    distribution: 'Testing Only',
    marketing: '—',
    support: 'Live Testing Workflow',
  },
};

function appendPublicZeroPlan(list: ManagedPublishingPlan[]): ManagedPublishingPlan[] {
  if (!ENABLE_PUBLIC_ZERO_TEST_PLAN) return list;
  if (list.some((p) => p.planId.toLowerCase() === PUBLIC_ZERO_TEST_PLAN.id.toLowerCase())) {
    return list;
  }
  return [...list, PUBLIC_ZERO_MANAGED_PLAN];
}

function inr(paise: number): string {
  return `₹${Math.round((paise || 0) / 100).toLocaleString('en-IN')}`;
}

export interface PublishWithUsTrustExperienceProps {
  initialMode?: 'online' | 'consultation';
  initialSelectedPlanId?: string;
  onComparePlans?: () => void;
  onProceedToOnlineAgreement?: (selection: {
    planId: string;
    promoCode?: string;
  }) => void;
}

export default function PublishWithUsTrustExperience({
  initialMode = 'online',
  initialSelectedPlanId,
  onComparePlans,
  onProceedToOnlineAgreement,
}: PublishWithUsTrustExperienceProps) {
  const [mode, setMode] = useState<'online' | 'consultation'>(initialMode);
  const [plans, setPlans] = useState<ManagedPublishingPlan[]>(() =>
    appendPublicZeroPlan(
      DEFAULT_PLAN_CATALOG_CONFIG.plans.filter((p) => p.active && p.publicOnWebsite),
    ),
  );
  const [sampleWhatsapp, setSampleWhatsapp] = useState(
    DEFAULT_PLAN_CATALOG_CONFIG.sampleDesignWhatsapp,
  );
  const [selectedPlanId, setSelectedPlanId] = useState<string>(() => {
    const clean = initialSelectedPlanId?.trim().toLowerCase();
    return clean && clean !== 'unsure' ? clean : 'galaxy';
  });

  const [promoCode, setPromoCode] = useState('');
  const [promoDiscountPaise, setPromoDiscountPaise] = useState(0);
  const [appliedCode, setAppliedCode] = useState('');
  const [promoStatus, setPromoStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [promoLoading, setPromoLoading] = useState(false);

  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cBookMeta, setCBookMeta] = useState('');
  const [cNote, setCNote] = useState('');
  const [cWebsiteTrap, setCWebsiteTrap] = useState('');
  const [cSubmitting, setCSubmitting] = useState(false);
  const [cSentId, setCSentId] = useState('');
  const [cError, setCError] = useState('');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    const clean = initialSelectedPlanId?.trim().toLowerCase();
    if (clean && clean !== 'unsure') {
      setSelectedPlanId(clean);
    }
  }, [initialSelectedPlanId]);

  useEffect(() => {
    let alive = true;
    fetch('/api/v1/public/publishing-plans', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !data) return;
        if (Array.isArray(data.plans) && data.plans.length > 0) {
          const nextPlans = appendPublicZeroPlan(data.plans as ManagedPublishingPlan[]);
          setPlans(nextPlans);
          setSelectedPlanId((prev) =>
            nextPlans.some((p) => p.planId === prev)
              ? prev
              : (nextPlans.find((p) => p.popular)?.planId ?? nextPlans[0].planId),
          );
        }
        if (typeof data.sampleDesignWhatsapp === 'string' && data.sampleDesignWhatsapp.trim()) {
          setSampleWhatsapp(data.sampleDesignWhatsapp.trim());
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const activePlan = plans.find((p) => p.planId === selectedPlanId) ?? plans[0] ?? null;

  const breakdown: PlanTaxBreakdown | null = useMemo(
    () =>
      activePlan
        ? computePlanTaxBreakdown(
            activePlan.enteredPricePaise,
            activePlan.gstMode,
            promoDiscountPaise,
          )
        : null,
    [activePlan, promoDiscountPaise],
  );

  async function handleApplyPublicPromo() {
    if (!activePlan || !promoCode.trim()) return;
    setPromoLoading(true);
    setPromoStatus(null);
    try {
      const res = await fetch('/api/v1/public/promo-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          planId: activePlan.planId,
          promoCode: promoCode.trim().toUpperCase(),
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body?.error || 'Promo code is not valid for this plan.');
      }
      const discount = Math.max(0, Number(body.discountPaise || 0));
      setPromoDiscountPaise(discount);
      setAppliedCode(body.code || promoCode.trim().toUpperCase());
      setPromoStatus({
        ok: true,
        msg: `${body.code} applied (-${inr(discount)})`,
      });
    } catch (err) {
      setPromoDiscountPaise(0);
      setAppliedCode('');
      setPromoStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Unable to apply promo code.',
      });
    } finally {
      setPromoLoading(false);
    }
  }

  async function handleConsultationSubmit(e: FormEvent) {
    e.preventDefault();
    if (cSubmitting) return;
    setCError('');
    setCSubmitting(true);
    try {
      const res = await fetch('/api/v1/public/enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          source: 'free_consultation',
          name: cName.trim(),
          phone: cPhone.trim(),
          whatsapp: cPhone.trim(),
          bookGenre: cBookMeta.trim(),
          message:
            cNote.trim() ||
            (activePlan
              ? `Callback requested (Interested in ${activePlan.planName} plan).`
              : 'Callback requested.'),
          companyWebsite: cWebsiteTrap,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || 'Could not submit request. Please try again.');
      setCSentId(body.id || 'RECEIVED');
      setCName('');
      setCPhone('');
      setCBookMeta('');
      setCNote('');
    } catch (err) {
      setCError(err instanceof Error ? err.message : 'Unable to submit request.');
    } finally {
      setCSubmitting(false);
    }
  }

  const sampleWaHref = buildSampleDesignWhatsappHref(sampleWhatsapp);

  return (
    <section className="bg-[#F7F9FC] text-[#0F172A]">
      <div className="mx-auto max-w-2xl space-y-6 px-4 py-10 sm:px-6 lg:py-12">
        <div className="text-center space-y-3">
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-[#0A2A66] sm:text-4xl">
            Publish With Astralink
          </h1>

          <div
            role="tablist"
            aria-label="Publishing start options"
            className="mx-auto inline-flex rounded-2xl border border-[#DCE4EF] bg-white p-1.5 shadow-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'online'}
              onClick={() => setMode('online')}
              className={`min-h-10 rounded-xl px-5 py-2 text-sm font-semibold transition cursor-pointer ${
                mode === 'online'
                  ? 'bg-[#0A2A66] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Start Online
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'consultation'}
              onClick={() => setMode('consultation')}
              className={`min-h-10 rounded-xl px-5 py-2 text-sm font-semibold transition cursor-pointer ${
                mode === 'consultation'
                  ? 'bg-[#0A2A66] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Free Consultation
            </button>
          </div>
        </div>

        {mode === 'online' ? (
          <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_4px_18px_-8px_rgba(10,42,102,0.1)]">
            <div className="space-y-3 border-b border-[#EEF2F6] bg-[#FAFBFD] p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="publish-plan-select"
                  className="text-xs font-semibold uppercase tracking-wider text-[#53647C]"
                >
                  Select Publishing Plan
                </label>
                {onComparePlans ? (
                  <button
                    type="button"
                    onClick={onComparePlans}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0A2A66] hover:underline cursor-pointer"
                  >
                    <span>Compare all plans</span>
                    <ExternalLink className="size-3.5" />
                  </button>
                ) : (
                  <a
                    href="/plans#compare-plans"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0A2A66] hover:underline"
                  >
                    <span>Compare all plans</span>
                    <ExternalLink className="size-3.5" />
                  </a>
                )}
              </div>

              <select
                id="publish-plan-select"
                aria-label="Select publishing plan"
                value={activePlan?.planId ?? ''}
                onChange={(e) => {
                  setSelectedPlanId(e.target.value);
                  setPromoDiscountPaise(0);
                  setAppliedCode('');
                  setPromoStatus(null);
                }}
                className="h-12 w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-sm font-semibold text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
              >
                {plans.map((p) => {
                  const pTax = computePlanTaxBreakdown(p.enteredPricePaise, p.gstMode);
                  const formatTag =
                    p.planId === PUBLIC_ZERO_TEST_PLAN.id
                      ? 'Testing Only'
                      : resolvePlanSeries(p) === 'ebook'
                        ? 'eBook Only'
                        : 'Paperback + eBook';
                  return (
                    <option key={p.planId} value={p.planId}>
                      {p.planName} ({formatTag}) — {inr(p.enteredPricePaise)} ({pTax.priceSuffixLabel})
                    </option>
                  );
                })}
              </select>
            </div>

            {activePlan && breakdown && (
              <div className="space-y-5 p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-serif text-2xl font-semibold text-[#0A2A66]">
                        {activePlan.planName}
                      </h2>
                      <span className="rounded-full bg-[#EEF3FB] px-2.5 py-0.5 text-xs font-medium text-[#0A2A66]">
                        {resolvePlanSeries(activePlan) === 'ebook'
                          ? 'eBook Only'
                          : 'Paperback + eBook'}
                      </span>
                      {activePlan.badgeLabel && (
                        <span className="rounded-full bg-[#FAF4EC] px-2.5 py-0.5 text-xs font-medium text-[#AD5528]">
                          {activePlan.badgeLabel}
                        </span>
                      )}
                    </div>
                    {(activePlan.subtitle || activePlan.tagline) && (
                      <p className="mt-0.5 text-xs text-[#53647C]">
                        {activePlan.subtitle || activePlan.tagline}
                      </p>
                    )}
                  </div>

                  <div className="text-left sm:text-right tabular-nums">
                    <div className="flex items-baseline gap-2 sm:justify-end">
                      {activePlan.mrpPaise &&
                        activePlan.mrpPaise > activePlan.enteredPricePaise && (
                          <span className="text-xs text-[#94A3B8] line-through">
                            {inr(activePlan.mrpPaise)}
                          </span>
                        )}
                      <span className="text-2xl font-bold text-[#0A2A66]">
                        {inr(breakdown.netEnteredPaise)}
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-[#64748B]">
                      {breakdown.priceSuffixLabel} · Total {inr(breakdown.payableTotalPaise)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-[#E2EAF5] bg-[#F8FAFC] p-3 text-xs sm:grid-cols-3">
                  <div>
                    <span className="text-[#64748B]">Author Royalty</span>
                    <div className="mt-0.5 font-semibold text-[#0F172A]">
                      {activePlan.royaltyTerms}
                    </div>
                  </div>
                  <div>
                    <span className="text-[#64748B]">Author Copies</span>
                    <div className="mt-0.5 font-semibold text-[#0F172A]">
                      {activePlan.includedAuthorCopies > 0
                        ? `${activePlan.includedAuthorCopies} Copies`
                        : 'Digital Edition'}
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <span className="text-[#64748B]">Timeline</span>
                    <div className="mt-0.5 font-semibold text-[#0F172A]">
                      {activePlan.publishingTimeline || '20-30 Working Days'}
                    </div>
                  </div>
                </div>

                <ul className="grid grid-cols-1 gap-2 text-xs text-[#1D1D1F] sm:grid-cols-2">
                  {activePlan.includedServices.slice(0, 6).map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-[#AD5528]" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>

                <div className="rounded-xl border border-[#E2EAF5] bg-[#FAFBFD] p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#334155]">
                      <Tag className="size-3.5 text-[#0A2A66]" />
                      <span>Promo Code (Optional)</span>
                    </span>
                    {promoStatus && (
                      <span
                        className={`text-xs font-semibold ${
                          promoStatus.ok ? 'text-[#166534]' : 'text-[#B45309]'
                        }`}
                      >
                        {promoStatus.msg}
                      </span>
                    )}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      aria-label="Promo code"
                      placeholder="Enter code"
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                      className="h-10 min-w-0 flex-1 rounded-xl border border-[#CBD5E1] bg-white px-3 font-mono text-xs font-bold uppercase text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                    />
                    {appliedCode ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedCode('');
                          setPromoCode('');
                          setPromoDiscountPaise(0);
                          setPromoStatus(null);
                        }}
                        className="h-10 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC] cursor-pointer"
                      >
                        Remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={promoLoading || !promoCode.trim()}
                        onClick={() => void handleApplyPublicPromo()}
                        className="h-10 rounded-xl border border-[#CBD5E1] bg-white px-4 text-xs font-semibold text-[#0A2A66] hover:bg-[#EEF3FB] disabled:opacity-50 cursor-pointer"
                      >
                        {promoLoading ? 'Checking…' : 'Apply'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (onProceedToOnlineAgreement) {
                        onProceedToOnlineAgreement({
                          planId: activePlan.planId,
                          promoCode: appliedCode || undefined,
                        });
                      } else {
                        const q = new URLSearchParams({
                          section: 'plans',
                          plan: activePlan.planId,
                          ...(appliedCode ? { promo: appliedCode } : {}),
                        });
                        window.location.assign(`/account/publishing/?${q.toString()}`);
                      }
                    }}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0A2A66] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#14377A] cursor-pointer"
                  >
                    <span>Continue to Agreement</span>
                    <ArrowRight className="size-4" />
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                    <span>₹0 payable today — pay after reviewing your agreement.</span>
                    <a
                      href={sampleWaHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#166534] hover:underline"
                    >
                      <MessageCircle className="size-3.5" />
                      <span>Sample design on WhatsApp</span>
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_4px_18px_-8px_rgba(10,42,102,0.1)]">
            <div className="border-b border-[#DCE4EF] bg-[#EEF3FB] px-6 py-4">
              <h2 className="text-base font-semibold text-[#0F172A]">
                Request a Publishing Callback
              </h2>
            </div>

            {cSentId ? (
              <div className="space-y-4 p-6 text-center">
                <CheckCircle2 className="mx-auto size-10 text-[#166534]" />
                <div className="space-y-1">
                  <h3 className="text-lg font-bold text-[#0F172A]">Callback Request Received</h3>
                  <p className="text-xs text-[#64748B]">Reference: {cSentId}</p>
                </div>
                <div className="flex flex-wrap justify-center gap-3 pt-2">
                  <a
                    href={sampleWaHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#ECFDF5] px-4 py-2 text-xs font-bold text-[#166534] ring-1 ring-[#BBF7D0]"
                  >
                    <MessageCircle className="size-4" />
                    <span>Sample Design on WhatsApp</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setCSentId('')}
                    className="min-h-10 rounded-xl border border-[#CBD5E1] px-4 py-2 text-xs font-semibold text-[#334155]"
                  >
                    Send Another Note
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleConsultationSubmit(e)} className="space-y-4 p-6">
                {cError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-semibold text-[#991B1B]"
                  >
                    {cError}
                  </p>
                )}

                <input
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={cWebsiteTrap}
                  onChange={(e) => setCWebsiteTrap(e.target.value)}
                  className="hidden"
                  aria-hidden="true"
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block space-y-1 text-xs font-semibold text-[#334155]">
                    <span>Your Name *</span>
                    <input
                      type="text"
                      required
                      value={cName}
                      onChange={(e) => setCName(e.target.value)}
                      className="h-11 w-full rounded-xl border border-[#CBD5E1] px-3.5 text-sm text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1 text-xs font-semibold text-[#334155]">
                    <span>Mobile / WhatsApp *</span>
                    <input
                      type="tel"
                      required
                      value={cPhone}
                      onChange={(e) => setCPhone(e.target.value)}
                      className="h-11 w-full rounded-xl border border-[#CBD5E1] px-3.5 text-sm text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                    />
                  </label>
                </div>

                <label className="block space-y-1 text-xs font-semibold text-[#334155]">
                  <span>Book Language &amp; Genre</span>
                  <input
                    type="text"
                    placeholder="e.g. Hindi Poetry / English Non-Fiction"
                    value={cBookMeta}
                    onChange={(e) => setCBookMeta(e.target.value)}
                    className="h-11 w-full rounded-xl border border-[#CBD5E1] px-3.5 text-sm text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1 text-xs font-semibold text-[#334155]">
                  <span>Short Note (Optional)</span>
                  <textarea
                    rows={3}
                    value={cNote}
                    onChange={(e) => setCNote(e.target.value)}
                    placeholder="Manuscript status or questions"
                    className="w-full rounded-xl border border-[#CBD5E1] p-3.5 text-sm text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <a
                    href={sampleWaHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#166534] hover:underline"
                  >
                    <MessageCircle className="size-4" />
                    <span>Sample design on WhatsApp</span>
                  </a>

                  <button
                    type="submit"
                    disabled={cSubmitting}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A2A66] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#14377A] cursor-pointer"
                  >
                    <Send className="size-4" />
                    <span>{cSubmitting ? 'Sending…' : 'Request Callback'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export function FirstPartyContactForm() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [trap, setTrap] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentId, setSentId] = useState('');
  const [err, setErr] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setErr('');
    setBusy(true);
    try {
      const res = await fetch('/api/v1/public/enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          source: 'contact_us',
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          subject: subject.trim(),
          message: message.trim(),
          companyWebsite: trap,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || 'Unable to send message.');
      setSentId(body.id || 'SENT');
      setName('');
      setPhone('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch (submitErr) {
      setErr(submitErr instanceof Error ? submitErr.message : 'Unable to send message.');
    } finally {
      setBusy(false);
    }
  }

  if (sentId) {
    return (
      <div className="rounded-2xl border border-[#BBF7D0] bg-[#ECFDF5] p-6 text-center space-y-2">
        <CheckCircle2 className="mx-auto size-8 text-[#166534]" />
        <h3 className="text-base font-bold text-[#0F172A]">Message Received</h3>
        <p className="text-xs text-[#166534]">Reference ID: {sentId}</p>
        <button
          type="button"
          onClick={() => setSentId('')}
          className="mt-2 rounded-xl border border-[#CBD5E1] bg-white px-4 py-1.5 text-xs font-semibold text-[#0F172A]"
        >
          Send Another Message
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      {err && (
        <p
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-semibold text-[#991B1B]"
        >
          {err}
        </p>
      )}
      <input
        type="text"
        tabIndex={-1}
        autoComplete="off"
        value={trap}
        onChange={(e) => setTrap(e.target.value)}
        className="hidden"
        aria-hidden="true"
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <input
          type="text"
          required
          placeholder="Your Name *"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="h-11 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#0F172A]"
        />
        <input
          type="tel"
          required
          placeholder="Mobile / WhatsApp *"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className="h-11 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#0F172A]"
        />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <input
          type="email"
          placeholder="Email Address"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="h-11 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#0F172A]"
        />
        <input
          type="text"
          placeholder="Subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="h-11 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#0F172A]"
        />
      </div>
      <textarea
        rows={4}
        required
        placeholder="Your Message *"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3.5 text-sm text-[#0F172A]"
      />
      <button
        type="submit"
        disabled={busy}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A2A66] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#14377A] cursor-pointer"
      >
        <Send className="size-4" />
        <span>{busy ? 'Sending…' : 'Send Message'}</span>
      </button>
    </form>
  );
}
