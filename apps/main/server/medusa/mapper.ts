import {
  PUBLISHING_PLANS,
  type PlanComparisonData,
  type PublishingPlan,
} from '../../src/data/publishingData';
import { PUBLISHING_PLAN_GST_RATE } from '../../src/lib/planCheckout';
import {
  formatPlanCurrencyAmount,
  type MedusaCartPromotion,
  type MedusaPlanCartSummary,
} from '../../src/lib/medusaPlans';

export interface MedusaCalculatedPrice {
  calculated_amount?: number | null;
  original_amount?: number | null;
  currency_code?: string | null;
}

export interface MedusaVariantPrice {
  amount?: number | null;
  currency_code?: string | null;
}

export interface MedusaStoreVariant {
  id: string;
  title?: string | null;
  sku?: string | null;
  calculated_price?: MedusaCalculatedPrice | null;
  prices?: MedusaVariantPrice[] | null;
  metadata?: Record<string, unknown> | null;
}

export interface MedusaStoreProduct {
  id: string;
  handle?: string | null;
  title?: string | null;
  subtitle?: string | null;
  description?: string | null;
  metadata?: Record<string, unknown> | null;
  variants?: MedusaStoreVariant[] | null;
  tags?: Array<{ id?: string; value?: string | null }> | null;
  categories?: Array<{ id?: string; handle?: string | null; name?: string | null }> | null;
  collection?: { id?: string; handle?: string | null; title?: string | null } | null;
}

export interface MedusaStoreCartLineItem {
  id?: string;
  title?: string | null;
  variant_id?: string | null;
  product_id?: string | null;
  product_handle?: string | null;
  quantity?: number | null;
  unit_price?: number | null;
  subtotal?: number | null;
  tax_total?: number | null;
  total?: number | null;
  metadata?: Record<string, unknown> | null;
}

export interface MedusaStoreCart {
  id: string;
  region_id?: string | null;
  currency_code?: string | null;
  email?: string | null;
  subtotal?: number | null;
  item_subtotal?: number | null;
  tax_total?: number | null;
  discount_total?: number | null;
  total?: number | null;
  items?: MedusaStoreCartLineItem[] | null;
  promotions?: Array<{ code?: string | null; is_automatic?: boolean | null }> | null;
  payment_collection?: { id?: string | null } | null;
  metadata?: Record<string, unknown> | null;
}

const KNOWN_PLAN_IDS = new Set(PUBLISHING_PLANS.map((plan) => plan.id));

function readMetaString(
  metadata: Record<string, unknown> | null | undefined,
  keys: string[],
): string | undefined {
  if (!metadata) return undefined;
  for (const key of keys) {
    const val = metadata[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

function readMetaBoolean(
  metadata: Record<string, unknown> | null | undefined,
  keys: string[],
): boolean | undefined {
  if (!metadata) return undefined;
  for (const key of keys) {
    const val = metadata[key];
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') {
      const lower = val.trim().toLowerCase();
      if (lower === 'true' || lower === '1' || lower === 'yes') return true;
      if (lower === 'false' || lower === '0' || lower === 'no') return false;
    }
  }
  return undefined;
}

function readMetaNumber(
  metadata: Record<string, unknown> | null | undefined,
  keys: string[],
): number | undefined {
  if (!metadata) return undefined;
  for (const key of keys) {
    const val = metadata[key];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
    if (typeof val === 'string' && val.trim()) {
      const parsed = Number(val.trim());
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return undefined;
}

function readMetaStringList(
  metadata: Record<string, unknown> | null | undefined,
  keys: string[],
): string[] | undefined {
  if (!metadata) return undefined;
  for (const key of keys) {
    const val = metadata[key];
    if (Array.isArray(val)) {
      const cleaned = val
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim());
      if (cleaned.length > 0) return cleaned;
    }
    if (typeof val === 'string' && val.trim()) {
      const trimmed = val.trim();
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            const cleaned = parsed
              .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
              .map((item) => item.trim());
            if (cleaned.length > 0) return cleaned;
          }
        } catch {
          // Fall back to line/delimiter splitting
        }
      }
      const split = trimmed
        .split(/\r?\n|\s*\|\s*/)
        .map((item) => item.trim())
        .filter(Boolean);
      if (split.length > 0) return split;
    }
  }
  return undefined;
}

function normalizeHandleCandidate(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^astralink[-_\s]+/, '')
    .replace(/^publishing[-_\s]+plan[-_\s]+/, '')
    .replace(/^plan[-_\s]+/, '')
    .replace(/[-_\s]+publishing[-_\s]+plan$/, '')
    .replace(/[-_\s]+plan$/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function resolvePlanIdFromMedusaProduct(product: MedusaStoreProduct): string | null {
  const metaPlanId = readMetaString(product.metadata, ['plan_id', 'planId', 'astralink_plan_id']);
  if (metaPlanId) {
    const normalized = normalizeHandleCandidate(metaPlanId);
    if (normalized) return normalized;
  }

  const handleCandidate = product.handle ? normalizeHandleCandidate(product.handle) : '';
  if (handleCandidate && KNOWN_PLAN_IDS.has(handleCandidate)) {
    return handleCandidate;
  }

  const titleCandidate = product.title ? normalizeHandleCandidate(product.title) : '';
  if (titleCandidate && KNOWN_PLAN_IDS.has(titleCandidate)) {
    return titleCandidate;
  }

  for (const knownId of KNOWN_PLAN_IDS) {
    if (
      (handleCandidate && handleCandidate.split('-').includes(knownId)) ||
      (titleCandidate && titleCandidate.split('-').includes(knownId))
    ) {
      return knownId;
    }
  }

  // Allow custom publishing plans created in Medusa Admin when explicitly tagged/marked as publishing plans
  const isTaggedPlan = Boolean(
    readMetaString(product.metadata, ['series', 'plan_series', 'publishing_series']) ||
      product.tags?.some((tag) =>
        /publishing[-_\s]?plan|astralink[-_\s]?plan/i.test(tag.value || ''),
      ) ||
      product.categories?.some((cat) =>
        /publishing[-_\s]?plans?/i.test(cat.handle || cat.name || ''),
      ) ||
      (product.collection && /publishing[-_\s]?plans?/i.test(product.collection.handle || product.collection.title || '')),
  );

  if (isTaggedPlan && (handleCandidate || titleCandidate)) {
    return handleCandidate || titleCandidate;
  }

  return null;
}

function selectPrimaryVariant(
  product: MedusaStoreProduct,
  preferredCurrency: string,
): MedusaStoreVariant | null {
  const variants = product.variants || [];
  if (variants.length === 0) return null;

  const withCalculated = variants.find(
    (v) =>
      typeof v.calculated_price?.calculated_amount === 'number' &&
      Number.isFinite(v.calculated_price.calculated_amount) &&
      v.calculated_price.calculated_amount > 0,
  );
  if (withCalculated) return withCalculated;

  const lowerCurrency = preferredCurrency.toLowerCase();
  const withCurrencyPrice = variants.find((v) =>
    v.prices?.some(
      (p) =>
        (p.currency_code || '').toLowerCase() === lowerCurrency &&
        typeof p.amount === 'number' &&
        p.amount > 0,
    ),
  );
  if (withCurrencyPrice) return withCurrencyPrice;

  return variants[0];
}

function extractVariantPricing(
  variant: MedusaStoreVariant | null,
  preferredCurrency: string,
): {
  priceNumeric?: number;
  originalPriceNumeric?: number;
  currencyCode: string;
} {
  const fallbackCurrency = (preferredCurrency || 'inr').toUpperCase();
  if (!variant) return { currencyCode: fallbackCurrency };

  const calc = variant.calculated_price;
  if (
    calc &&
    typeof calc.calculated_amount === 'number' &&
    Number.isFinite(calc.calculated_amount) &&
    calc.calculated_amount > 0
  ) {
    const currencyCode = (calc.currency_code || fallbackCurrency).toUpperCase();
    const priceNumeric = Number(calc.calculated_amount.toFixed(2));
    const originalPriceNumeric =
      typeof calc.original_amount === 'number' &&
      Number.isFinite(calc.original_amount) &&
      calc.original_amount > priceNumeric
        ? Number(calc.original_amount.toFixed(2))
        : undefined;
    return { priceNumeric, originalPriceNumeric, currencyCode };
  }

  const lowerCurrency = fallbackCurrency.toLowerCase();
  const matchedPrice =
    variant.prices?.find(
      (p) => (p.currency_code || '').toLowerCase() === lowerCurrency && typeof p.amount === 'number' && p.amount > 0,
    ) || variant.prices?.find((p) => typeof p.amount === 'number' && p.amount > 0);

  if (matchedPrice && typeof matchedPrice.amount === 'number') {
    return {
      priceNumeric: Number(matchedPrice.amount.toFixed(2)),
      currencyCode: (matchedPrice.currency_code || fallbackCurrency).toUpperCase(),
    };
  }

  return { currencyCode: fallbackCurrency };
}

function resolveComparisonOverrides(
  base: PlanComparisonData,
  metadata: Record<string, unknown> | null | undefined,
): PlanComparisonData {
  const nested =
    metadata?.comparison && typeof metadata.comparison === 'object'
      ? (metadata.comparison as Record<string, unknown>)
      : null;

  const pick = (key: keyof PlanComparisonData, metaKeys: string[]): string => {
    const nestedVal = nested?.[key];
    if (typeof nestedVal === 'string' && nestedVal.trim()) return nestedVal.trim();
    return readMetaString(metadata, metaKeys) || base[key];
  };

  return {
    format: pick('format', ['comparison_format', 'format']),
    royalty: pick('royalty', ['comparison_royalty']),
    isbn: pick('isbn', ['comparison_isbn', 'isbn']),
    coverDesign: pick('coverDesign', ['comparison_cover_design', 'cover_design']),
    interiorFormatting: pick('interiorFormatting', [
      'comparison_interior_formatting',
      'interior_formatting',
    ]),
    manuscriptTyping: pick('manuscriptTyping', ['comparison_manuscript_typing', 'manuscript_typing']),
    authorCopies: pick('authorCopies', ['comparison_author_copies', 'author_copies']),
    socialMedia: pick('socialMedia', ['comparison_social_media', 'social_media']),
  };
}

function computeDiscountLabel(
  priceNumeric: number,
  originalPriceNumeric: number | undefined,
  explicitLabel: string | undefined,
): string | undefined {
  if (explicitLabel) return explicitLabel;
  if (!originalPriceNumeric || originalPriceNumeric <= priceNumeric) return undefined;
  const pct = Math.round(((originalPriceNumeric - priceNumeric) / originalPriceNumeric) * 100);
  if (pct >= 5) return `Save ${pct}%`;
  return undefined;
}

export function mergeMedusaProductsIntoPlans(
  products: MedusaStoreProduct[],
  preferredCurrency = 'inr',
  basePlans: readonly PublishingPlan[] = PUBLISHING_PLANS,
): PublishingPlan[] {
  const matchedByPlanId = new Map<string, MedusaStoreProduct>();
  const customPlans: PublishingPlan[] = [];

  for (const product of products) {
    const planId = resolvePlanIdFromMedusaProduct(product);
    if (!planId) continue;
    if (!matchedByPlanId.has(planId)) {
      matchedByPlanId.set(planId, product);
    }
  }

  const mergedBasePlans = basePlans.map((basePlan): PublishingPlan => {
    const medusaProduct = matchedByPlanId.get(basePlan.id);
    if (!medusaProduct) {
      return {
        ...basePlan,
        currencyCode: preferredCurrency.toUpperCase(),
        catalogSource: 'fallback',
      };
    }

    const variant = selectPrimaryVariant(medusaProduct, preferredCurrency);
    const pricing = extractVariantPricing(variant, preferredCurrency);
    const meta = medusaProduct.metadata;

    const priceNumeric = pricing.priceNumeric ?? basePlan.priceNumeric;
    const metaOriginalPrice = readMetaNumber(meta, ['original_price', 'originalPrice', 'mrp']);
    const originalPriceNumeric =
      pricing.originalPriceNumeric ??
      (metaOriginalPrice && metaOriginalPrice > priceNumeric ? metaOriginalPrice : undefined) ??
      (basePlan.originalPriceNumeric && basePlan.originalPriceNumeric > priceNumeric
        ? basePlan.originalPriceNumeric
        : undefined);

    const seriesMeta = readMetaString(meta, ['series', 'plan_series', 'publishing_series']);
    const series: 'ebook' | 'print' =
      seriesMeta === 'ebook' || seriesMeta === 'print' ? seriesMeta : basePlan.series;

    const displayName =
      readMetaString(meta, ['display_name', 'plan_name']) ||
      (medusaProduct.title || '').replace(/\s+publishing\s+plan$/i, '').replace(/\s+plan$/i, '').trim() ||
      basePlan.name;

    return {
      ...basePlan,
      series,
      name: displayName,
      subtitle: medusaProduct.subtitle?.trim() || readMetaString(meta, ['subtitle']) || basePlan.subtitle,
      bestFor: readMetaString(meta, ['best_for', 'bestFor']) || basePlan.bestFor,
      adHeadline:
        readMetaString(meta, ['ad_headline', 'headline']) ||
        medusaProduct.description?.trim() ||
        basePlan.adHeadline,
      priceNumeric,
      price: formatPlanCurrencyAmount(priceNumeric, pricing.currencyCode),
      originalPriceNumeric,
      originalPrice: originalPriceNumeric
        ? formatPlanCurrencyAmount(originalPriceNumeric, pricing.currencyCode)
        : undefined,
      discountLabel: computeDiscountLabel(
        priceNumeric,
        originalPriceNumeric,
        readMetaString(meta, ['discount_label', 'discountLabel']) ||
          (originalPriceNumeric === basePlan.originalPriceNumeric &&
          priceNumeric === basePlan.priceNumeric
            ? basePlan.discountLabel
            : undefined),
      ),
      priceNote: readMetaString(meta, ['price_note', 'priceNote']) || basePlan.priceNote,
      royalty: readMetaString(meta, ['royalty']) || basePlan.royalty,
      featured: readMetaBoolean(meta, ['featured']) ?? basePlan.featured,
      badgeText: readMetaString(meta, ['badge_text', 'badgeText']) ?? basePlan.badgeText,
      features: readMetaStringList(meta, ['features', 'inclusions']) || basePlan.features,
      excludedFeatures:
        readMetaStringList(meta, ['excluded_features', 'exclusions']) ?? basePlan.excludedFeatures,
      comparison: resolveComparisonOverrides(basePlan.comparison, meta),
      ctaLabel: readMetaString(meta, ['cta_label', 'ctaLabel']) || `Choose ${displayName}`,
      medusaProductId: medusaProduct.id,
      medusaVariantId: variant?.id,
      medusaHandle: medusaProduct.handle || undefined,
      medusaSku: variant?.sku || undefined,
      currencyCode: pricing.currencyCode,
      catalogSource: 'medusa',
    };
  });

  // Include any additional Medusa-only publishing plans (beyond the 5 core Astralink plans)
  for (const [planId, product] of matchedByPlanId.entries()) {
    if (KNOWN_PLAN_IDS.has(planId)) continue;
    const variant = selectPrimaryVariant(product, preferredCurrency);
    const pricing = extractVariantPricing(variant, preferredCurrency);
    if (!pricing.priceNumeric || !variant?.id) continue;

    const meta = product.metadata;
    const rawSeries = readMetaString(meta, ['series', 'plan_series', 'publishing_series']);
    const series: 'ebook' | 'print' = rawSeries === 'ebook' ? 'ebook' : 'print';
    const name =
      readMetaString(meta, ['display_name', 'plan_name']) ||
      (product.title || planId).replace(/\s+publishing\s+plan$/i, '').replace(/\s+plan$/i, '').trim();
    const metaOriginal = readMetaNumber(meta, ['original_price', 'originalPrice', 'mrp']);
    const originalPriceNumeric =
      pricing.originalPriceNumeric ??
      (metaOriginal && metaOriginal > pricing.priceNumeric ? metaOriginal : undefined);
    const royalty = readMetaString(meta, ['royalty']) || '100% of Net Profit';

    const defaultComparison: PlanComparisonData = {
      format: series === 'ebook' ? 'eBook Only' : 'Paperback + eBook',
      royalty,
      isbn: 'Included',
      coverDesign: 'Custom Cover',
      interiorFormatting: 'Included',
      manuscriptTyping: '—',
      authorCopies: '—',
      socialMedia: '—',
    };

    customPlans.push({
      id: planId,
      series,
      name,
      subtitle: product.subtitle?.trim() || readMetaString(meta, ['subtitle']) || 'Publishing Package',
      bestFor: readMetaString(meta, ['best_for', 'bestFor']) || 'Authors seeking tailored publishing support',
      adHeadline:
        readMetaString(meta, ['ad_headline', 'headline']) ||
        product.description?.trim() ||
        'Complete editorial and bookstore distribution package.',
      priceNumeric: pricing.priceNumeric,
      price: formatPlanCurrencyAmount(pricing.priceNumeric, pricing.currencyCode),
      originalPriceNumeric,
      originalPrice: originalPriceNumeric
        ? formatPlanCurrencyAmount(originalPriceNumeric, pricing.currencyCode)
        : undefined,
      discountLabel: computeDiscountLabel(
        pricing.priceNumeric,
        originalPriceNumeric,
        readMetaString(meta, ['discount_label', 'discountLabel']),
      ),
      priceNote: readMetaString(meta, ['price_note', 'priceNote']) || 'One-time fee + GST',
      royalty,
      featured: readMetaBoolean(meta, ['featured']) ?? false,
      badgeText: readMetaString(meta, ['badge_text', 'badgeText']),
      features: readMetaStringList(meta, ['features', 'inclusions']) || [
        series === 'ebook'
          ? 'eBook Publishing (Kindle & Google Play Books)'
          : 'Paperback & eBook Publishing',
        'Official ISBN & Barcode',
        'Cover Design & Interior Formatting',
      ],
      excludedFeatures: readMetaStringList(meta, ['excluded_features', 'exclusions']),
      comparison: resolveComparisonOverrides(defaultComparison, meta),
      ctaLabel: readMetaString(meta, ['cta_label', 'ctaLabel']) || `Choose ${name}`,
      medusaProductId: product.id,
      medusaVariantId: variant.id,
      medusaHandle: product.handle || undefined,
      medusaSku: variant.sku || undefined,
      currencyCode: pricing.currencyCode,
      catalogSource: 'medusa',
    });
  }

  return [...mergedBasePlans, ...customPlans];
}

export function mapMedusaCartToSummary(
  cart: MedusaStoreCart,
  fallbackPlan: { id: string; name: string; variantId: string },
): MedusaPlanCartSummary {
  const firstItem = cart.items?.[0];
  const metaPlanId = readMetaString(cart.metadata, ['plan_id', 'planId']);
  const metaPlanName = readMetaString(cart.metadata, ['plan_name', 'planName']);
  const currencyCode = (cart.currency_code || 'inr').toUpperCase();

  const subtotal = Number(
    (typeof cart.subtotal === 'number'
      ? cart.subtotal
      : typeof cart.item_subtotal === 'number'
        ? cart.item_subtotal
        : typeof firstItem?.subtotal === 'number'
          ? firstItem.subtotal
          : 0
    ).toFixed(2),
  );

  const discountTotal = Number(
    (typeof cart.discount_total === 'number' ? cart.discount_total : 0).toFixed(2),
  );
  const taxTotal = Number((typeof cart.tax_total === 'number' ? cart.tax_total : 0).toFixed(2));
  const rawTotal = Number(
    (typeof cart.total === 'number'
      ? cart.total
      : Math.max(0, subtotal - discountTotal + taxTotal)
    ).toFixed(2),
  );

  // If Medusa region doesn't configure an automatic 18% GST tax rate (tax_total === 0),
  // compute Astralink's standard 18% GST estimate on the discounted subtotal for transparent INR billing.
  const taxableBase = Math.max(0, Number((subtotal - discountTotal).toFixed(2)));
  const gstEstimated = taxTotal <= 0 && currencyCode === 'INR' && taxableBase > 0;
  const effectiveTaxAmount = gstEstimated
    ? Number(((taxableBase * PUBLISHING_PLAN_GST_RATE) / 100).toFixed(2))
    : taxTotal;
  const effectiveTotalAmount = gstEstimated
    ? Number((taxableBase + effectiveTaxAmount).toFixed(2))
    : rawTotal;

  const promotions: MedusaCartPromotion[] = (cart.promotions || [])
    .filter((promo) => typeof promo.code === 'string' && promo.code.trim().length > 0)
    .map((promo) => ({
      code: (promo.code || '').trim(),
      isAutomatic: Boolean(promo.is_automatic),
    }));

  return {
    cartId: cart.id,
    regionId: cart.region_id || '',
    currencyCode,
    planId: metaPlanId || fallbackPlan.id,
    planName: metaPlanName || firstItem?.title || fallbackPlan.name,
    variantId: firstItem?.variant_id || fallbackPlan.variantId,
    subtotal,
    taxTotal,
    discountTotal,
    total: rawTotal,
    gstEstimated,
    effectiveTaxAmount,
    effectiveTotalAmount,
    promotions,
    email: cart.email || undefined,
    paymentCollectionId: cart.payment_collection?.id || undefined,
  };
}
