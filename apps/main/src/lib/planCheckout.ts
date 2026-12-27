export interface CheckoutPlanDefinition {
  id: string;
  series: 'ebook' | 'print';
  name: string;
  subtitle: string;
  priceNumeric: number;
  royalty: string;
  formatLabel: string;
}

export const CHECKOUT_PLAN_CATALOG: readonly CheckoutPlanDefinition[] = [
  {
    id: 'starlite',
    series: 'ebook',
    name: 'Starlite',
    subtitle: 'Start Your Digital Journey',
    priceNumeric: 999,
    royalty: '100% of Net Revenue',
    formatLabel: 'eBook Only',
  },
  {
    id: 'nova',
    series: 'ebook',
    name: 'Nova',
    subtitle: 'Complete eBook Publishing',
    priceNumeric: 1499,
    royalty: '100% of Net Revenue',
    formatLabel: 'eBook Only',
  },
  {
    id: 'orbit',
    series: 'print',
    name: 'Orbit',
    subtitle: 'For Print-Ready Manuscripts',
    priceNumeric: 2499,
    royalty: '75% of Net Profit',
    formatLabel: 'Paperback + eBook',
  },
  {
    id: 'galaxy',
    series: 'print',
    name: 'Galaxy',
    subtitle: 'Complete Publishing Support',
    priceNumeric: 3999,
    royalty: '100% of Net Profit',
    formatLabel: 'Paperback + eBook',
  },
  {
    id: 'infinity',
    series: 'print',
    name: 'Infinity',
    subtitle: 'Premium Publishing Experience',
    priceNumeric: 9999,
    royalty: '100% of Net Profit',
    formatLabel: 'Paperback + eBook',
  },
] as const;

export const PUBLISHING_PLAN_GST_RATE = 18;

export interface PlanCheckoutBreakdown {
  plan: CheckoutPlanDefinition;
  baseAmount: number;
  gstRatePercent: number;
  gstAmount: number;
  totalAmount: number;
  totalAmountFixed: string;
  currency: 'INR';
}

export function getCheckoutPlanById(planId: string | null | undefined): CheckoutPlanDefinition | null {
  if (!planId) return null;
  const normalized = planId.trim().toLowerCase();
  return CHECKOUT_PLAN_CATALOG.find((plan) => plan.id === normalized) ?? null;
}

export function calculatePlanBreakdownForPrice(
  plan: CheckoutPlanDefinition,
): PlanCheckoutBreakdown {
  const baseAmount = Number(plan.priceNumeric.toFixed(2));
  const gstAmount = Number(((baseAmount * PUBLISHING_PLAN_GST_RATE) / 100).toFixed(2));
  const totalAmount = Number((baseAmount + gstAmount).toFixed(2));

  return {
    plan,
    baseAmount,
    gstRatePercent: PUBLISHING_PLAN_GST_RATE,
    gstAmount,
    totalAmount,
    totalAmountFixed: totalAmount.toFixed(2),
    currency: 'INR',
  };
}

export function calculatePlanCheckoutBreakdown(planId: string): PlanCheckoutBreakdown | null {
  const plan = getCheckoutPlanById(planId);
  if (!plan) return null;
  return calculatePlanBreakdownForPrice(plan);
}

export function formatInrAmount(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
