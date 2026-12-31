import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  MessageCircle,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Tag,
} from 'lucide-react';
import {
  DEFAULT_PLAN_CATALOG_CONFIG,
  buildSampleDesignWhatsappHref,
  computePlanTaxBreakdown,
} from '../../../../admin/src/features/plans/planCatalogModel';
import type {
  ManagedPublishingPlan,
  PlanTaxBreakdown,
} from '../../../../admin/src/features/plans/planCatalogModel';

function inr(paise: number): string {
  return `₹${Math.round((paise || 0) / 100).toLocaleString('en-IN')}`;
}

export interface PublishWithUsTrustExperienceProps {
  initialMode?: 'online' | 'consultation';
  onProceedToOnlineAgreement?: (selection: {
    planId: string;
    promoCode?: string;
  }) => void;
}

export default function PublishWithUsTrustExperience({
  initialMode = 'online',
  onProceedToOnlineAgreement,
}: PublishWithUsTrustExperienceProps) {
  const [mode, setMode] = useState<'online' | 'consultation'>(initialMode);
  const [plans, setPlans] = useState<ManagedPublishingPlan[]>(() =>
    DEFAULT_PLAN_CATALOG_CONFIG.plans.filter((p) => p.active && p.publicOnWebsite),
  );
  const [sampleWhatsapp, setSampleWhatsapp] = useState(
    DEFAULT_PLAN_CATALOG_CONFIG.sampleDesignWhatsapp,
  );
  const [selectedPlanId, setSelectedPlanId] = useState('infinity');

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
    let alive = true;
    fetch('/api/v1/public/publishing-plans', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !data) return;
        if (Array.isArray(data.plans) && data.plans.length > 0) {
          setPlans(data.plans);
          setSelectedPlanId((prev) =>
            data.plans.some((p: ManagedPublishingPlan) => p.planId === prev)
              ? prev
              : data.plans[0].planId,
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
        msg: `${body.code} applied — Saving ${inr(discount)}`,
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
          message: cNote.trim() || 'Requested free publishing callback.',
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
      <div className="sticky top-0 z-20 border-b border-[#DCE4EF] bg-[#0A2A66] px-3 py-2 text-center text-[11px] font-semibold text-white md:hidden">
        ₹0 Before Agreement · Try Sample on WhatsApp · 15-Day 100% Money-Back
      </div>

      <div className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6 lg:py-14">
        <div className="mx-auto max-w-2xl text-center space-y-4">
          <h1 className="text-3xl font-extrabold tracking-tight text-[#0F172A] sm:text-4xl">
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
              className={`min-h-11 rounded-xl px-5 py-2 text-sm font-bold transition cursor-pointer ${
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
              className={`min-h-11 rounded-xl px-5 py-2 text-sm font-bold transition cursor-pointer ${
                mode === 'consultation'
                  ? 'bg-[#0A2A66] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Free Consultation
            </button>
          </div>
        </div>

        {/* 3-Pillar Interactive Trust Charter */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-[#DCE4EF] bg-white p-5 shadow-[0_4px_16px_-8px_rgba(10,42,102,0.1)]">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 place-items-center rounded-xl bg-[#ECFDF5] text-[#166534]">
                <ShieldCheck className="size-5" />
              </span>
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-[#0A2A66]">
                ₹0 Payment Before Agreement
              </h2>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-[#475569]">
              Select your plan, review your personalized publishing contract, and request clause adjustments before paying a single rupee.
            </p>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border-2 border-[#CE6C2F]/45 bg-white p-5 shadow-[0_4px_16px_-8px_rgba(206,108,47,0.18)]">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="grid size-9 place-items-center rounded-xl bg-[#FFF4EC] text-[#CE6C2F]">
                  <MessageCircle className="size-5" />
                </span>
                <h2 className="text-sm font-extrabold uppercase tracking-wide text-[#0F172A]">
                  Try Sample Design First
                </h2>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-[#475569]">
                Experience a sample cover &amp; interior page layout for your manuscript on WhatsApp before purchasing any package.
              </p>
            </div>
            <a
              href={sampleWaHref}
              target="_blank"
              rel="noreferrer"
              className="mt-3.5 inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-[#ECFDF5] px-3.5 py-2 text-xs font-bold text-[#166534] ring-1 ring-[#BBF7D0] transition hover:bg-[#DCFCE7]"
            >
              <span>Get Free Sample on WhatsApp</span>
              <ExternalLink className="size-3.5" />
            </a>
          </div>

          <div className="rounded-2xl border border-[#DCE4EF] bg-white p-5 shadow-[0_4px_16px_-8px_rgba(10,42,102,0.1)]">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 place-items-center rounded-xl bg-[#EEF3FB] text-[#0A2A66]">
                <RotateCcw className="size-5" />
              </span>
              <h2 className="text-sm font-extrabold uppercase tracking-wide text-[#0A2A66]">
                15-Day 100% Money-Back
              </h2>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-[#475569]">
              Protected by a straightforward 15-day 100% refund commitment from onboarding if you decide not to continue.
            </p>
          </div>
        </div>

        {mode === 'online' ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-[#DCE4EF] bg-white p-3 text-xs font-semibold sm:grid-cols-3">
              <div className="flex items-center gap-2.5 rounded-xl bg-[#EEF3FB] px-3.5 py-2.5 text-[#0A2A66]">
                <span className="grid size-6 place-items-center rounded-full bg-[#0A2A66] text-[11px] font-bold text-white">
                  1
                </span>
                <span>Choose Plan &amp; Apply Promo</span>
              </div>
              <div className="flex items-center gap-2.5 px-3.5 py-2.5 text-[#334155]">
                <span className="grid size-6 place-items-center rounded-full bg-[#E2E8F0] text-[11px] font-bold text-[#0F172A]">
                  2
                </span>
                <span>Review Custom Agreement (₹0 Due)</span>
              </div>
              <div className="flex items-center gap-2.5 px-3.5 py-2.5 text-[#334155]">
                <span className="grid size-6 place-items-center rounded-full bg-[#E2E8F0] text-[11px] font-bold text-[#0F172A]">
                  3
                </span>
                <span>Sign &amp; Begin Production</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {plans.map((plan) => {
                const selected = activePlan?.planId === plan.planId;
                const pTax = computePlanTaxBreakdown(plan.enteredPricePaise, plan.gstMode);
                return (
                  <div
                    key={plan.planId}
                    onClick={() => {
                      setSelectedPlanId(plan.planId);
                      setPromoDiscountPaise(0);
                      setAppliedCode('');
                      setPromoStatus(null);
                    }}
                    className={`flex flex-col justify-between rounded-2xl border bg-white p-5 transition cursor-pointer ${
                      selected
                        ? 'border-2 border-[#0A2A66] shadow-lg ring-4 ring-[#0A2A66]/10'
                        : 'border-[#DCE4EF] hover:border-[#0A2A66]/45'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-lg font-extrabold text-[#0F172A]">{plan.planName}</h3>
                        {plan.badgeLabel && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#0A2A66] px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                            <Sparkles className="size-2.5 text-[#FBBF24]" />
                            {plan.badgeLabel}
                          </span>
                        )}
                      </div>

                      {plan.tagline && <p className="text-xs text-[#64748B]">{plan.tagline}</p>}

                      <div className="border-y border-[#EEF2F6] py-3 tabular-nums">
                        {plan.mrpPaise && plan.mrpPaise > plan.enteredPricePaise && (
                          <div className="text-xs text-[#94A3B8] line-through">
                            {inr(plan.mrpPaise)}
                          </div>
                        )}
                        <span className="text-3xl font-extrabold text-[#0A2A66]">
                          {inr(plan.enteredPricePaise)}
                        </span>
                        <span className="ml-1.5 text-xs font-semibold text-[#64748B]">
                          {pTax.priceSuffixLabel}
                        </span>
                      </div>

                      <div className="text-xs font-bold text-[#334155]">
                        {plan.royaltyTerms} · {plan.includedAuthorCopies} Author Copies
                      </div>

                      <ul className="space-y-2 text-xs text-[#475569]">
                        {plan.includedServices.slice(0, 5).map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check className="mt-0.5 size-3.5 shrink-0 text-[#166534]" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      className={`mt-5 w-full rounded-xl py-2.5 text-xs font-bold transition cursor-pointer ${
                        selected
                          ? 'bg-[#0A2A66] text-white'
                          : 'bg-[#EEF3FB] text-[#0A2A66] hover:bg-[#DCE7F9]'
                      }`}
                    >
                      {selected ? 'Selected Plan ✓' : `Choose ${plan.planName}`}
                    </button>
                  </div>
                );
              })}
            </div>

            {activePlan && breakdown && (
              <div className="flex flex-col justify-between gap-5 rounded-2xl border border-[#DCE4EF] bg-white p-5 shadow-sm lg:flex-row lg:items-center">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
                    <Tag className="size-4 text-[#0A2A66]" />
                    <span>Apply Promo Code on {activePlan.planName}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      placeholder="Enter promo code"
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                      className="h-10 w-48 rounded-xl border border-[#CBD5E1] px-3 font-mono text-xs font-bold uppercase text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={promoLoading}
                      onClick={() => void handleApplyPublicPromo()}
                      className="h-10 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-4 text-xs font-bold text-[#0A2A66] hover:bg-[#EEF3FB] cursor-pointer"
                    >
                      {promoLoading ? 'Checking…' : 'Apply'}
                    </button>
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
                </div>

                <div className="flex flex-wrap items-center gap-5">
                  <div className="text-left lg:text-right tabular-nums">
                    <div className="text-xs text-[#64748B]">
                      Package Total ({breakdown.priceSuffixLabel}):{' '}
                      <strong className="text-[#0F172A]">
                        {inr(breakdown.payableTotalPaise)}
                      </strong>
                    </div>
                    <div className="text-sm font-extrabold text-[#166534]">
                      Payable Today: ₹0 (Before Agreement)
                    </div>
                  </div>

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
                        window.location.assign(`/account/publishing?${q.toString()}`);
                      }
                    }}
                    className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-[#0A2A66] px-6 py-3 text-sm font-bold text-white shadow-md transition hover:bg-[#14377A] cursor-pointer"
                  >
                    <span>Request Custom Agreement — ₹0 Today</span>
                    <ArrowRight className="size-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto max-w-xl overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-md">
            <div className="border-b border-[#DCE4EF] bg-[#EEF3FB] px-6 py-4">
              <h2 className="text-base font-bold text-[#0F172A]">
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
                    <span>Request Sample Design on WhatsApp</span>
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
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#166534] hover:underline"
                  >
                    <MessageCircle className="size-4" />
                    <span>Or get sample design on WhatsApp</span>
                  </a>

                  <button
                    type="submit"
                    disabled={cSubmitting}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A2A66] px-6 py-2.5 text-sm font-bold text-white transition hover:bg-[#14377A] cursor-pointer"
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
