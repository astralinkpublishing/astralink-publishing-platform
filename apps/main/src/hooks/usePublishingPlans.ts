import { useCallback, useEffect, useState } from 'react';
import { PUBLISHING_PLANS, type PublishingPlan } from '../data/publishingData';
import {
  computePlanTaxBreakdown,
  resolvePlanSeries,
  type ManagedPublishingPlan,
} from '../../../admin/src/features/plans/planCatalogModel';

export type PlansCatalogNoticeTone = 'loading' | 'warning' | 'info';

export interface PlansCatalogNotice {
  tone: PlansCatalogNoticeTone;
  message: string;
  canRetry: boolean;
}

export interface PlansCatalogStatusInput {
  loading: boolean;
  configured: boolean;
  source: 'standard' | 'fallback' | 'medusa';
  syncWarning?: string;
  fetchError?: string;
  planCount: number;
}

export function resolvePlansCatalogNotice(
  input: PlansCatalogStatusInput,
): PlansCatalogNotice | null {
  if (input.loading) {
    return {
      tone: 'loading',
      message: 'Checking current publishing catalogue…',
      canRetry: false,
    };
  }

  if (input.planCount === 0) {
    return {
      tone: 'warning',
      message: 'Publishing plans are temporarily unavailable. Please retry or contact our team.',
      canRetry: true,
    };
  }

  if (input.fetchError) {
    return {
      tone: 'warning',
      message:
        'Publishing catalogue is temporarily unreachable. Showing standard published INR pricing (excl. 18% GST).',
      canRetry: true,
    };
  }

  if (input.source === 'fallback' && input.syncWarning) {
    return {
      tone: 'warning',
      message:
        'Publishing pricing could not be synced right now. Showing standard published INR rates (excl. 18% GST).',
      canRetry: true,
    };
  }

  if (input.source === 'fallback' && !input.configured) {
    return {
      tone: 'info',
      message:
        'Showing standard published INR catalogue rates. Final applicable GST (18%) is shown before checkout.',
      canRetry: false,
    };
  }

  return null;
}

export function filterPlansBySeries(
  plans: PublishingPlan[],
  filter: 'all' | 'print' | 'ebook',
): PublishingPlan[] {
  if (filter === 'all') return plans;
  return plans.filter((plan) => plan.series === filter);
}

function formatInrWhole(rupees: number): string {
  return `₹${Math.round(rupees).toLocaleString('en-IN')}`;
}

export function mapManagedPlanToWebsitePlan(raw: ManagedPublishingPlan): PublishingPlan {
  const existingStatic = PUBLISHING_PLANS.find((p) => p.id === raw.planId);
  const series = resolvePlanSeries(raw);
  const priceNumeric = Math.max(0, Math.round((raw.enteredPricePaise || 0) / 100));
  const mrpNumeric =
    raw.mrpPaise && raw.mrpPaise > raw.enteredPricePaise
      ? Math.round(raw.mrpPaise / 100)
      : undefined;
  const tax = computePlanTaxBreakdown(raw.enteredPricePaise, raw.gstMode);
  const priceNote =
    raw.gstMode === 'non_gst'
      ? 'One-time fee · No GST'
      : raw.gstMode === 'inclusive_18'
        ? 'One-time fee (Incl. 18% GST)'
        : 'One-time fee + GST';

  const autoDiscount =
    mrpNumeric && mrpNumeric > priceNumeric
      ? `Save ${Math.max(5, Math.round(((mrpNumeric - priceNumeric) / mrpNumeric) * 100))}%+`
      : undefined;

  const subtitle =
    raw.subtitle?.trim() || raw.tagline?.trim() || existingStatic?.subtitle || 'Publishing Package';
  const bestFor =
    raw.bestFor?.trim() ||
    existingStatic?.bestFor ||
    (series === 'ebook'
      ? 'Authors releasing a digital eBook edition'
      : 'Authors releasing Paperback & eBook editions');

  const excludedFeatures = Array.isArray(raw.excludedServices)
    ? raw.excludedServices.filter(Boolean)
    : (existingStatic?.excludedFeatures ?? []);

  const defaultFormat = series === 'ebook' ? 'eBook Only' : 'Paperback + eBook';

  return {
    id: raw.planId,
    series,
    name: raw.planName,
    subtitle,
    bestFor,
    adHeadline: existingStatic?.adHeadline,
    adTagline: existingStatic?.adTagline,
    adHighlights: existingStatic?.adHighlights,
    ...(mrpNumeric
      ? {
          originalPrice: formatInrWhole(mrpNumeric),
          originalPriceNumeric: mrpNumeric,
        }
      : {}),
    price: formatInrWhole(priceNumeric),
    priceNumeric,
    discountLabel:
      raw.discountLabel?.trim() ||
      (mrpNumeric ? existingStatic?.discountLabel || autoDiscount : undefined),
    priceNote:
      tax.gstRatePct === 18 && raw.gstMode === 'exclusive_18' ? 'One-time fee + GST' : priceNote,
    royalty:
      raw.royaltyTerms?.trim() ||
      `${raw.defaultRoyaltyPct}% of ${series === 'ebook' ? 'Net Revenue' : 'Net Profit'}`,
    featured: Boolean(raw.popular),
    badgeText: raw.badgeLabel?.trim() || (raw.popular ? 'Recommended' : undefined),
    features:
      raw.includedServices?.length > 0
        ? raw.includedServices
        : (existingStatic?.features ?? []),
    ...(excludedFeatures.length > 0 ? { excludedFeatures } : {}),
    comparison: {
      format: raw.comparison?.format?.trim() || existingStatic?.comparison.format || defaultFormat,
      royalty:
        raw.comparison?.royalty?.trim() ||
        existingStatic?.comparison.royalty ||
        `${raw.defaultRoyaltyPct}%`,
      isbn: raw.comparison?.isbn?.trim() || existingStatic?.comparison.isbn || 'Included',
      coverDesign:
        raw.comparison?.coverDesign?.trim() ||
        existingStatic?.comparison.coverDesign ||
        'Custom Cover',
      interiorFormatting:
        raw.comparison?.interiorFormatting?.trim() ||
        existingStatic?.comparison.interiorFormatting ||
        'Included',
      manuscriptTyping:
        raw.comparison?.manuscriptTyping?.trim() ||
        existingStatic?.comparison.manuscriptTyping ||
        '—',
      authorCopies:
        raw.comparison?.authorCopies?.trim() ||
        (raw.includedAuthorCopies > 0 ? `${raw.includedAuthorCopies} Copies` : '—'),
      socialMedia:
        raw.comparison?.socialMedia?.trim() ||
        raw.comparison?.marketing?.trim() ||
        existingStatic?.comparison.socialMedia ||
        '—',
    },
    ctaLabel: `Choose ${raw.planName}`,
    currencyCode: 'INR',
  };
}

export interface UsePublishingPlansResult {
  plans: PublishingPlan[];
  loading: boolean;
  configured: boolean;
  source: 'standard' | 'fallback';
  regionId?: string;
  currencyCode: string;
  missingVars: string[];
  syncWarning?: string;
  fetchError?: string;
  sampleDesignWhatsapp?: string;
  refresh: () => Promise<void>;
}

let cachedLivePlans: PublishingPlan[] | null = null;
let cachedWhatsappNumber = '919829000000';

export function usePublishingPlans(enabled = true): UsePublishingPlansResult {
  const [plans, setPlans] = useState<PublishingPlan[]>(() =>
    typeof window !== 'undefined' && cachedLivePlans ? cachedLivePlans : PUBLISHING_PLANS,
  );
  const [sampleDesignWhatsapp, setSampleDesignWhatsapp] = useState<string>(cachedWhatsappNumber);

  const refresh = useCallback(async () => {
    if (!enabled || typeof window === 'undefined' || typeof fetch !== 'function') return;
    try {
      const res = await fetch('/api/v1/public/publishing-plans', {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        plans?: ManagedPublishingPlan[];
        sampleDesignWhatsapp?: string;
      };
      if (Array.isArray(data?.plans) && data.plans.length > 0) {
        const mapped = data.plans
          .filter((p) => p.active !== false && p.publicOnWebsite !== false)
          .sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99))
          .map(mapManagedPlanToWebsitePlan);
        if (mapped.length > 0) {
          cachedLivePlans = mapped;
          setPlans(mapped);
        }
      }
      if (typeof data?.sampleDesignWhatsapp === 'string' && data.sampleDesignWhatsapp.trim()) {
        cachedWhatsappNumber = data.sampleDesignWhatsapp.trim();
        setSampleDesignWhatsapp(cachedWhatsappNumber);
      }
    } catch {
      // Keep static fallback silently when offline
    }
  }, [enabled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    plans,
    loading: false,
    configured: true,
    source: 'standard',
    currencyCode: 'INR',
    missingVars: [],
    sampleDesignWhatsapp,
    refresh,
  };
}
