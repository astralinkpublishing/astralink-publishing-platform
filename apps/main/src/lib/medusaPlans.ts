import type { PublishingPlan } from '../data/publishingData';

export interface MedusaPublicConfig {
  configured: boolean;
  currencyCode: string;
  hasRegionOverride: boolean;
  missingVars: string[];
}

export interface MedusaPlanCatalogResponse {
  configured: boolean;
  source: 'medusa' | 'fallback';
  regionId?: string;
  currencyCode: string;
  plans: PublishingPlan[];
  syncedAt: string;
  missingVars?: string[];
  syncWarning?: string;
}

export interface MedusaCartPromotion {
  code: string;
  isAutomatic?: boolean;
}

export interface MedusaPlanCartSummary {
  cartId: string;
  regionId: string;
  currencyCode: string;
  planId: string;
  planName: string;
  variantId: string;
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  total: number;
  /**
   * True when the Medusa region does not compute GST natively (tax_total === 0)
   * and Astralink's standard 18% GST estimate is applied for payment parity.
   */
  gstEstimated: boolean;
  effectiveTaxAmount: number;
  effectiveTotalAmount: number;
  promotions: MedusaCartPromotion[];
  email?: string;
  paymentCollectionId?: string;
}

export interface MedusaCompletedOrderReceipt {
  orderId: string;
  displayId?: number;
  cartId: string;
  planId: string;
  planName: string;
  currencyCode: string;
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  total: number;
  email: string;
  paymentProviderId: string;
  status: string;
  createdAt: string;
}

export function formatPlanCurrencyAmount(amount: number, currencyCode = 'INR'): string {
  const normalizedCurrency = (currencyCode || 'INR').trim().toUpperCase();
  const locale = normalizedCurrency === 'INR' ? 'en-IN' : 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: normalizedCurrency,
      minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    const rounded = amount % 1 === 0 ? amount.toFixed(0) : amount.toFixed(2);
    return `${normalizedCurrency} ${rounded}`;
  }
}
