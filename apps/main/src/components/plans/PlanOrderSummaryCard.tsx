import React, { useState } from 'react';
import {
  ArrowUpRight,
  Check,
  CreditCard,
  Eye,
  Lock,
  ShieldCheck,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { AstralIcon } from '../icons';
import type { PublishingPlan } from '../../data/publishingData';
import {
  calculatePlanBreakdownForPrice,
  PUBLISHING_PLAN_GST_RATE,
} from '../../lib/planCheckout';
import {
  formatPlanCurrencyAmount,
  type MedusaPlanCartSummary,
} from '../../lib/medusaPlans';
import type { ZohoPublicConfig } from '../../services/zohoPaymentsClient';

interface PlanOrderSummaryCardProps {
  activePlan?: PublishingPlan;
  zohoConfig: ZohoPublicConfig | null;
  medusaConfigured?: boolean;
  medusaCart?: MedusaPlanCartSummary | null;
  promoBusy?: boolean;
  promoError?: string | null;
  onApplyPromoCode?: (code: string) => Promise<void>;
  onRemovePromoCode?: (code: string) => Promise<void>;
  checkoutBusy: boolean;
  checkoutLabel?: string;
  onTriggerBuyNow: () => void;
  onOpenPlanDetails: () => void;
}

export const PlanOrderSummaryCard: React.FC<PlanOrderSummaryCardProps> = ({
  activePlan,
  zohoConfig,
  medusaConfigured = false,
  medusaCart = null,
  promoBusy = false,
  promoError = null,
  onApplyPromoCode,
  onRemovePromoCode,
  checkoutBusy,
  checkoutLabel,
  onTriggerBuyNow,
  onOpenPlanDetails,
}) => {
  const [promoInput, setPromoInput] = useState('');

  const localBreakdown = activePlan
    ? calculatePlanBreakdownForPrice({
        id: activePlan.id,
        series: activePlan.series,
        name: activePlan.name,
        subtitle: activePlan.subtitle,
        priceNumeric: activePlan.priceNumeric,
        royalty: activePlan.royalty,
        formatLabel: activePlan.comparison.format,
      })
    : null;

  const activeCartForPlan =
    medusaCart && activePlan && medusaCart.planId === activePlan.id ? medusaCart : null;

  const currencyCode =
    activeCartForPlan?.currencyCode || activePlan?.currencyCode || 'INR';
  const baseAmount = activeCartForPlan
    ? activeCartForPlan.subtotal
    : localBreakdown?.baseAmount ?? 0;
  const discountAmount = activeCartForPlan ? activeCartForPlan.discountTotal : 0;
  const taxAmount = activeCartForPlan
    ? activeCartForPlan.effectiveTaxAmount
    : localBreakdown?.gstAmount ?? 0;
  const totalAmount = activeCartForPlan
    ? activeCartForPlan.effectiveTotalAmount
    : localBreakdown?.totalAmount ?? 0;
  const appliedPromos = activeCartForPlan?.promotions || [];

  const canUseMedusaPromos = Boolean(
    medusaConfigured && activePlan?.medusaVariantId && onApplyPromoCode,
  );

  const handlePromoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = promoInput.trim().toUpperCase();
    if (!cleaned || !onApplyPromoCode || promoBusy) return;
    await onApplyPromoCode(cleaned);
    setPromoInput('');
  };

  if (!activePlan || !localBreakdown) {
    return (
      <aside className="mt-4 rounded-2xl border border-[#E2EAF5] bg-[#FAF4EC] px-4 py-4 sm:px-5 lg:sticky lg:top-24 lg:mt-0 lg:px-5 lg:py-5">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-[#AD5528]">
          <Sparkles className="size-3.5" aria-hidden="true" />
          Guided Publishing
        </div>
        <h2 className="mt-1.5 font-serif text-xl font-bold text-[#0A2A66]">
          What happens next
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#53647C]">
          Submit your manuscript brief for free and our editorial team will reach out within 24
          hours to recommend the best plan—or choose a plan above to buy online immediately.
        </p>

        <div className="mt-4 space-y-2 border-t border-[#E2EAF5] pt-3.5 text-xs text-[#53647C]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 shrink-0 text-[#CE6C2F]" aria-hidden="true" />
            <span>100% Author Copyright Retained</span>
          </div>
          <div className="flex items-center gap-2">
            <Lock className="size-4 shrink-0 text-[#CE6C2F]" aria-hidden="true" />
            <span>Secure UPI, Card &amp; Net Banking Checkout</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenPlanDetails}
          className="mt-4 inline-flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-xl border border-[#CE6C2F]/35 bg-white px-3.5 py-2.5 text-left text-sm font-semibold text-[#0A2A66] transition-colors hover:border-[#CE6C2F] hover:text-[#AD5528]"
        >
          <AstralIcon name="plan-finder" size={20} />
          <span>Choose a plan to buy now</span>
          <ArrowUpRight aria-hidden="true" className="ml-auto size-4 text-[#CE6C2F]" />
        </button>
      </aside>
    );
  }

  return (
    <aside className="mt-4 overflow-hidden rounded-2xl border border-[#E2EAF5] bg-white shadow-[0_14px_38px_-14px_rgba(13,27,51,0.12)] lg:sticky lg:top-24 lg:mt-0">
      <div aria-hidden="true" className="h-[2.5px] w-full bg-copper-metallic" />

      {/* Matte Navy Plan Header */}
      <div className="bg-matte-navy px-5 py-4 text-white">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#E99E65]">
              {activePlan.series === 'print'
                ? 'Infinity Series · Print + eBook'
                : 'Elite Series · eBook'}
            </p>
            <h2 className="mt-1 font-serif text-xl font-bold text-white">
              {activePlan.name} Plan
            </h2>
            <p className="mt-0.5 text-xs text-[#E2EAF5]/80">{activePlan.subtitle}</p>
          </div>
          {zohoConfig?.isTestMode && zohoConfig.configured && (
            <span className="shrink-0 rounded-md border border-[#E99E65]/50 bg-[#E99E65]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#E99E65]">
              Sandbox
            </span>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs">
          <span className="text-[#E2EAF5]/80">Author Royalty</span>
          <span className="font-numeric font-bold text-[#E99E65]">{activePlan.royalty}</span>
        </div>
      </div>

      {/* Price Breakdown & Highlights */}
      <div className="space-y-4 p-5">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#53647C]">
              Key Inclusions
            </span>
            <button
              type="button"
              onClick={onOpenPlanDetails}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#0A2A66] hover:text-[#AD5528]"
            >
              <Eye className="size-3.5 text-[#CE6C2F]" aria-hidden="true" />
              All details
            </button>
          </div>
          <ul className="space-y-1.5">
            {activePlan.features.slice(0, 4).map((feature) => (
              <li
                key={feature}
                className="flex items-start gap-2 text-xs leading-snug text-[#53647C]"
              >
                <Check
                  className="mt-0.5 size-3.5 shrink-0 text-[#CE6C2F] stroke-[2.5]"
                  aria-hidden="true"
                />
                <span>{feature}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Medusa Store Promo Code Field */}
        {canUseMedusaPromos && (
          <div className="border-t border-[#E2EAF5] pt-3.5">
            <form onSubmit={handlePromoSubmit} className="flex gap-2">
              <div className="relative flex-1">
                <Tag
                  className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#53647C]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value)}
                  disabled={promoBusy || checkoutBusy}
                  placeholder="Promo code"
                  aria-label="Promo code"
                  maxLength={64}
                  className="min-h-9 w-full rounded-lg border border-[#E2EAF5] bg-[#F5F8FC] pl-8 pr-2.5 text-xs font-medium uppercase tracking-wide text-[#0A2A66] placeholder:normal-case placeholder:tracking-normal placeholder:text-[#53647C]/70 focus:border-[#0A2A66] focus:bg-white"
                />
              </div>
              <button
                type="submit"
                disabled={promoBusy || checkoutBusy || !promoInput.trim()}
                className="min-h-9 shrink-0 cursor-pointer rounded-lg border border-[#0A2A66]/20 bg-white px-3 text-xs font-semibold text-[#0A2A66] transition-colors hover:border-[#0A2A66] hover:bg-[#F5F8FC] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {promoBusy ? 'Applying…' : 'Apply'}
              </button>
            </form>

            {appliedPromos.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {appliedPromos.map((promo) => (
                  <span
                    key={promo.code}
                    className="inline-flex items-center gap-1 rounded-md border border-[#CE6C2F]/35 bg-[#FAF4EC] px-2 py-0.5 text-[11px] font-semibold text-[#AD5528]"
                  >
                    <span>{promo.code}</span>
                    {onRemovePromoCode && !promo.isAutomatic && (
                      <button
                        type="button"
                        disabled={promoBusy || checkoutBusy}
                        onClick={() => void onRemovePromoCode(promo.code)}
                        aria-label={`Remove promo code ${promo.code}`}
                        className="cursor-pointer rounded p-0.5 hover:bg-[#CE6C2F]/15"
                      >
                        <X className="size-3" aria-hidden="true" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}

            {promoError && (
              <p role="alert" className="mt-1.5 text-[11px] leading-snug text-[#AD5528]">
                {promoError}
              </p>
            )}
          </div>
        )}

        {/* Itemized GST Calculation */}
        <div className="space-y-2 border-t border-[#E2EAF5] pt-3.5 font-numeric text-sm tabular-nums">
          <div className="flex items-center justify-between text-[#53647C]">
            <span>{activePlan.name} Plan Fee</span>
            <span className="font-semibold text-[#0A2A66]">
              {formatPlanCurrencyAmount(baseAmount, currencyCode)}
            </span>
          </div>

          {discountAmount > 0 && (
            <div className="flex items-center justify-between text-[#AD5528]">
              <span>Promo Discount</span>
              <span className="font-semibold">
                -{formatPlanCurrencyAmount(discountAmount, currencyCode)}
              </span>
            </div>
          )}

          {taxAmount > 0 && (
            <div className="flex items-center justify-between text-[#53647C]">
              <span>
                {currencyCode === 'INR'
                  ? `GST (${PUBLISHING_PLAN_GST_RATE}%)`
                  : 'Estimated Tax'}
              </span>
              <span className="font-medium text-[#0A2A66]">
                {formatPlanCurrencyAmount(taxAmount, currencyCode)}
              </span>
            </div>
          )}

          <div className="flex items-baseline justify-between border-t border-[#E2EAF5] pt-2.5">
            <span className="font-semibold text-[#0A2A66]">Total Payable</span>
            <span className="font-serif text-xl font-bold text-[#AD5528]">
              {formatPlanCurrencyAmount(totalAmount, currencyCode)}
            </span>
          </div>
        </div>

        {/* Quick Buy Shortcut */}
        <button
          type="button"
          disabled={checkoutBusy}
          onClick={onTriggerBuyNow}
          className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#AD5528] px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_22px_rgba(173,85,40,0.24)] transition-colors hover:bg-[#934620] disabled:cursor-wait disabled:opacity-60"
        >
          <CreditCard className="size-4" aria-hidden="true" />
          <span>
            {checkoutBusy
              ? checkoutLabel || 'Processing Checkout…'
              : `Buy Now · ${formatPlanCurrencyAmount(totalAmount, currencyCode)}`}
          </span>
        </button>

        {/* Payment Methods & Trust Footer */}
        <div className="space-y-2 rounded-xl border border-[#E2EAF5] bg-[#F5F8FC] p-3 text-xs text-[#53647C]">
          <div className="flex items-center gap-2 font-semibold text-[#0A2A66]">
            <Lock className="size-3.5 shrink-0 text-[#CE6C2F]" aria-hidden="true" />
            <span>
              {zohoConfig?.configured
                ? 'Secured by Zoho Payments'
                : medusaConfigured
                  ? 'Direct Store Order Checkout'
                  : 'Secure Online Plan Checkout'}
            </span>
          </div>
          <p className="leading-relaxed">
            Pay via UPI, Credit/Debit Cards, Net Banking, or Wallets. Official GST tax invoice
            is issued upon confirmation.
          </p>
        </div>
      </div>
    </aside>
  );
};
