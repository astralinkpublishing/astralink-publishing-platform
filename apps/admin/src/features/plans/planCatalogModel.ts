export type PlanGstMode = 'exclusive_18' | 'inclusive_18' | 'non_gst';
export type PlanFormatSupport = 'paperback' | 'ebook' | 'both';
export type PlanSeriesKind = 'ebook' | 'print';

export interface PlanComparisonFields {
  format?: string;
  isbn: string;
  coverDesign: string;
  interiorFormatting?: string;
  manuscriptTyping?: string;
  distribution: string;
  authorCopies: string;
  royalty: string;
  socialMedia?: string;
  marketing: string;
  support: string;
}

export interface ManagedPublishingPlan {
  planId: string;
  planName: string;
  series?: PlanSeriesKind;
  subtitle?: string;
  bestFor?: string;
  tagline: string;
  active: boolean;
  publicOnWebsite: boolean;
  displayOrder: number;
  popular: boolean;
  badgeLabel: string;
  enteredPricePaise: number;
  mrpPaise: number | null;
  discountLabel?: string;
  gstMode: PlanGstMode;
  defaultRoyaltyPct: number;
  royaltyTerms: string;
  supportedFormats: PlanFormatSupport;
  includedAuthorCopies: number;
  publishingTimeline: string;
  includedServices: string[];
  excludedServices?: string[];
  deliverables: string[];
  comparison: PlanComparisonFields;
  version?: string;
}

export interface PlanCatalogConfig {
  plans: ManagedPublishingPlan[];
  sampleDesignWhatsapp: string;
  enquiryNotifyEmail: string;
  updatedAt?: string;
}

export type EnquirySource = 'free_consultation' | 'contact_us' | 'sample_design';
export type EnquiryStatus = 'new' | 'contacted' | 'converted' | 'closed';

export interface WebsiteEnquiryRecord {
  id: string;
  source: EnquirySource;
  name: string;
  phone: string;
  whatsapp?: string;
  email?: string;
  bookTitle?: string;
  bookLanguage?: string;
  bookGenre?: string;
  subject?: string;
  message: string;
  status: EnquiryStatus;
  emailDeliveryStatus: 'sent' | 'logged' | 'failed';
  emailDeliveredTo?: string;
  staffNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlanTaxBreakdown {
  gstMode: PlanGstMode;
  gstRatePct: number;
  enteredPricePaise: number;
  discountPaise: number;
  netEnteredPaise: number;
  taxableBasePaise: number;
  gstAmountPaise: number;
  payableTotalPaise: number;
  priceSuffixLabel: string;
}

export interface PromoOfferRule {
  code: string;
  planId: string;
  email: string;
  kind: 'percent' | 'fixed';
  value: number;
  expiresAt: string;
  uses: number;
  maxUses: number;
  active: boolean;
}

export function resolvePlanSeries(
  plan: Pick<ManagedPublishingPlan, 'series' | 'supportedFormats'> & {
    planId?: string;
    comparison?: { format?: string };
  },
): PlanSeriesKind {
  if (plan.series === 'ebook' || plan.series === 'print') return plan.series;
  if (plan.supportedFormats === 'ebook') return 'ebook';
  if (plan.comparison?.format && /ebook\s*only/i.test(plan.comparison.format)) return 'ebook';
  if (
    plan.planId &&
    ['starlite', 'nova'].includes(plan.planId.trim().toLowerCase()) &&
    plan.supportedFormats !== 'paperback'
  ) {
    return 'ebook';
  }
  return 'print';
}

export function computePlanTaxBreakdown(
  enteredPricePaise: number,
  gstMode: PlanGstMode,
  discountPaise = 0,
): PlanTaxBreakdown {
  const cleanEntered = Math.max(0, Math.round(enteredPricePaise || 0));
  const cleanDiscount = Math.min(cleanEntered, Math.max(0, Math.round(discountPaise || 0)));
  const netEnteredPaise = Math.max(0, cleanEntered - cleanDiscount);

  if (gstMode === 'non_gst') {
    return {
      gstMode,
      gstRatePct: 0,
      enteredPricePaise: cleanEntered,
      discountPaise: cleanDiscount,
      netEnteredPaise,
      taxableBasePaise: netEnteredPaise,
      gstAmountPaise: 0,
      payableTotalPaise: netEnteredPaise,
      priceSuffixLabel: 'No GST',
    };
  }

  if (gstMode === 'inclusive_18') {
    const taxableBasePaise = Math.round((netEnteredPaise * 100) / 118);
    const gstAmountPaise = Math.max(0, netEnteredPaise - taxableBasePaise);
    return {
      gstMode,
      gstRatePct: 18,
      enteredPricePaise: cleanEntered,
      discountPaise: cleanDiscount,
      netEnteredPaise,
      taxableBasePaise,
      gstAmountPaise,
      payableTotalPaise: netEnteredPaise,
      priceSuffixLabel: 'Incl. 18% GST',
    };
  }

  const gstAmountPaise = Math.round(netEnteredPaise * 0.18);
  return {
    gstMode: 'exclusive_18',
    gstRatePct: 18,
    enteredPricePaise: cleanEntered,
    discountPaise: cleanDiscount,
    netEnteredPaise,
    taxableBasePaise: netEnteredPaise,
    gstAmountPaise,
    payableTotalPaise: netEnteredPaise + gstAmountPaise,
    priceSuffixLabel: '+ 18% GST',
  };
}

export function evaluatePromoOfferLocally(params: {
  codeInput: string;
  planId: string;
  enteredPricePaise: number;
  gstMode: PlanGstMode;
  authorEmail?: string;
  offers: readonly PromoOfferRule[];
  todayIso?: string;
}):
  | { ok: true; code: string; discountPaise: number; breakdown: PlanTaxBreakdown }
  | { ok: false; error: string } {
  const cleanCode = params.codeInput.trim().toUpperCase();
  if (!cleanCode) return { ok: false, error: 'Enter a promo code.' };
  const offer = params.offers.find((o) => o.code.toUpperCase() === cleanCode);
  if (!offer || !offer.active) {
    return { ok: false, error: 'Invalid or inactive promo code.' };
  }
  const today =
    params.todayIso || new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
  if (offer.expiresAt && offer.expiresAt.slice(0, 10) < today) {
    return { ok: false, error: 'This promo code has expired.' };
  }
  if (offer.maxUses > 0 && offer.uses >= offer.maxUses) {
    return { ok: false, error: 'This promo code has reached its usage limit.' };
  }
  if (
    offer.planId &&
    offer.planId !== 'all' &&
    offer.planId !== '*' &&
    offer.planId.toLowerCase() !== params.planId.toLowerCase()
  ) {
    return { ok: false, error: `This code applies only to the ${offer.planId} plan.` };
  }
  if (
    offer.email &&
    (!params.authorEmail ||
      offer.email.trim().toLowerCase() !== params.authorEmail.trim().toLowerCase())
  ) {
    return { ok: false, error: 'This promo code is reserved for a specific author account.' };
  }

  const discountPaise =
    offer.kind === 'percent'
      ? Math.round((params.enteredPricePaise * Math.min(100, Math.max(0, offer.value))) / 100)
      : Math.min(params.enteredPricePaise, Math.max(0, Math.round(offer.value * 100)));

  return {
    ok: true,
    code: offer.code.toUpperCase(),
    discountPaise,
    breakdown: computePlanTaxBreakdown(params.enteredPricePaise, params.gstMode, discountPaise),
  };
}

export function buildSampleDesignWhatsappHref(
  rawWhatsappNumber: string,
  bookTitle?: string,
): string {
  const digits = (rawWhatsappNumber || '919829000000').replace(/\D/g, '');
  const normalized = digits.length === 10 ? `91${digits}` : digits || '919829000000';
  const msg = bookTitle?.trim()
    ? `Hello Astralink Publishing, I would like to request a sample design for my book "${bookTitle.trim()}".`
    : 'Hello Astralink Publishing, I would like to request a sample cover/interior layout before selecting a plan.';
  return `https://wa.me/${normalized}?text=${encodeURIComponent(msg)}`;
}

export function slugifyPlanId(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 36) || `plan-${Date.now().toString(36)}`
  );
}

export const DEFAULT_MANAGED_PLANS: ManagedPublishingPlan[] = [
  {
    planId: 'starlite',
    planName: 'Starlite',
    series: 'ebook',
    subtitle: 'Start Your Digital Journey',
    bestFor: 'First-time digital authors',
    tagline: 'Start Your Digital Journey',
    active: true,
    publicOnWebsite: true,
    displayOrder: 1,
    popular: false,
    badgeLabel: '',
    enteredPricePaise: 99900,
    mrpPaise: 145000,
    discountLabel: 'Save 30%+',
    gstMode: 'exclusive_18',
    defaultRoyaltyPct: 100,
    royaltyTerms: '100% of Net Revenue',
    supportedFormats: 'ebook',
    includedAuthorCopies: 0,
    publishingTimeline: '10-15 Working Days',
    includedServices: [
      'eBook Publishing (Kindle & Google Play Books)',
      'Standard Cover Design (Template-based)',
      'eBook Formatting & Conversion',
      'Self-publishing Support',
      'Publishing & Platform Setup',
      'Digital Proof for Approval',
    ],
    excludedServices: [],
    deliverables: ['eBook release on Kindle & Google Play Books'],
    comparison: {
      format: 'eBook Only',
      royalty: '100%',
      isbn: '—',
      coverDesign: 'Standard Template',
      interiorFormatting: 'eBook Formatting',
      manuscriptTyping: '—',
      authorCopies: '—',
      socialMedia: '—',
      distribution: 'Kindle & Google Play Books',
      marketing: '—',
      support: 'Self-publishing Support',
    },
  },
  {
    planId: 'nova',
    planName: 'Nova',
    series: 'ebook',
    subtitle: 'Complete eBook Publishing',
    bestFor: 'Authors seeking a complete eBook release',
    tagline: 'Complete eBook Publishing',
    active: true,
    publicOnWebsite: true,
    displayOrder: 2,
    popular: true,
    badgeLabel: 'Recommended',
    enteredPricePaise: 149900,
    mrpPaise: 215000,
    discountLabel: 'Save 30%+',
    gstMode: 'exclusive_18',
    defaultRoyaltyPct: 100,
    royaltyTerms: '100% of Net Revenue',
    supportedFormats: 'ebook',
    includedAuthorCopies: 0,
    publishingTimeline: '12-18 Working Days',
    includedServices: [
      'eBook Publishing (Kindle & Google Play Books)',
      'Official ISBN & Barcode (Astralink Imprint)',
      'Custom Cover Design',
      'Professional Interior Formatting',
      'eBook Conversion (Reflowable / Fixed)',
      'Book Description, Keywords & Category Setup',
      'Social Media Launch Post',
      'Publishing & Platform Setup + Digital Proof for Approval',
    ],
    excludedServices: [],
    deliverables: ['eBook release', 'Official ISBN', 'Social Media Launch Post'],
    comparison: {
      format: 'eBook Only',
      royalty: '100%',
      isbn: 'Included',
      coverDesign: 'Custom Cover',
      interiorFormatting: 'Interior + eBook',
      manuscriptTyping: '—',
      authorCopies: '—',
      socialMedia: '1 Launch Post',
      distribution: 'Kindle & Google Play Books',
      marketing: '1 Launch Post',
      support: 'Dedicated Setup Support',
    },
  },
  {
    planId: 'orbit',
    planName: 'Orbit',
    series: 'print',
    subtitle: 'For Print-Ready Manuscripts',
    bestFor: 'Authors with print-ready manuscripts',
    tagline: 'For Print-Ready Manuscripts',
    active: true,
    publicOnWebsite: true,
    displayOrder: 3,
    popular: false,
    badgeLabel: '',
    enteredPricePaise: 249900,
    mrpPaise: 360000,
    discountLabel: 'Save 30%+',
    gstMode: 'exclusive_18',
    defaultRoyaltyPct: 75,
    royaltyTerms: '75% of Net Profit',
    supportedFormats: 'both',
    includedAuthorCopies: 0,
    publishingTimeline: '20-25 Working Days',
    includedServices: [
      'Paperback Publishing (Amazon & Flipkart)',
      'eBook Publishing (Kindle & Google Play Books)',
      'Official ISBN & Barcode',
      'Custom Cover Design',
      'Dedicated Project Manager',
      'Standard Author Support (Delivery Charges Applicable)',
    ],
    excludedServices: [
      'Interior Formatting',
      'Manuscript Typing',
      'eBook Conversion',
      'Author Copies',
      'Social Media Promotion',
    ],
    deliverables: ['Paperback & eBook release', 'Official ISBN & Custom Cover'],
    comparison: {
      format: 'Paperback + eBook',
      royalty: '75%',
      isbn: 'Included',
      coverDesign: 'Custom Cover',
      interiorFormatting: 'Print-Ready PDF',
      manuscriptTyping: '—',
      authorCopies: '—',
      socialMedia: '—',
      distribution: 'Amazon, Flipkart, Kindle & Play Books',
      marketing: '—',
      support: 'Dedicated Project Manager',
    },
  },
  {
    planId: 'galaxy',
    planName: 'Galaxy',
    series: 'print',
    subtitle: 'Complete Publishing Support',
    bestFor: 'Authors needing complete publishing support',
    tagline: 'Complete Publishing Support',
    active: true,
    publicOnWebsite: true,
    displayOrder: 4,
    popular: true,
    badgeLabel: 'Recommended',
    enteredPricePaise: 399900,
    mrpPaise: 575000,
    discountLabel: 'Save 30%+',
    gstMode: 'exclusive_18',
    defaultRoyaltyPct: 100,
    royaltyTerms: '100% of Net Profit',
    supportedFormats: 'both',
    includedAuthorCopies: 5,
    publishingTimeline: '25-30 Working Days',
    includedServices: [
      'Paperback Publishing (Amazon & Flipkart)',
      'eBook Publishing (Kindle & Google Play Books)',
      'Official ISBN & Barcode',
      'Custom Cover Design',
      'Professional Interior Formatting',
      'Manuscript Typing (Up to 20,000 Words)',
      'eBook Conversion',
      'Dedicated Project Manager',
      '5 Author Copies (Delivery Charges Applicable)',
      'Social Media Launch Post',
    ],
    excludedServices: [],
    deliverables: ['Paperback & eBook release', '5 Author Copies', 'Launch Post'],
    comparison: {
      format: 'Paperback + eBook',
      royalty: '100%',
      isbn: 'Included',
      coverDesign: 'Custom Cover',
      interiorFormatting: 'Professional Formatting',
      manuscriptTyping: 'Up to 20,000 Words',
      authorCopies: '5 Copies',
      socialMedia: '1 Launch Post',
      distribution: 'Amazon, Flipkart, Kindle & Play Books',
      marketing: '1 Launch Post',
      support: 'Dedicated Project Manager',
    },
  },
  {
    planId: 'infinity',
    planName: 'Infinity',
    series: 'print',
    subtitle: 'Premium Publishing Experience',
    bestFor: 'Authors planning an extended book launch',
    tagline: 'Premium Publishing Experience',
    active: true,
    publicOnWebsite: true,
    displayOrder: 5,
    popular: false,
    badgeLabel: '',
    enteredPricePaise: 999900,
    mrpPaise: 1430000,
    discountLabel: 'Save 30%+',
    gstMode: 'exclusive_18',
    defaultRoyaltyPct: 100,
    royaltyTerms: '100% of Net Profit',
    supportedFormats: 'both',
    includedAuthorCopies: 20,
    publishingTimeline: '25-35 Working Days',
    includedServices: [
      'Paperback Publishing (Amazon & Flipkart)',
      'eBook Publishing (Kindle & Google Play Books)',
      'Official ISBN & Barcode',
      'Custom Cover Design',
      'Professional Interior Formatting & Custom Drop-Caps',
      'Manuscript Typing (Up to 40,000 Words)',
      'eBook Conversion',
      'Dedicated Senior Project Manager',
      '20 Author Copies + Free Delivery',
      '3 Social Media Promotion Posts',
      'Priority Author Support',
    ],
    excludedServices: [],
    deliverables: ['Paperback & eBook release', '20 Author Copies + Free Delivery', '3 Promotion Posts'],
    comparison: {
      format: 'Paperback + eBook',
      royalty: '100%',
      isbn: 'Included',
      coverDesign: 'Custom Cover',
      interiorFormatting: 'Formatting + Drop-Caps',
      manuscriptTyping: 'Up to 40,000 Words',
      authorCopies: '20 Copies + Free Delivery',
      socialMedia: '3 Promotion Posts',
      distribution: 'Amazon, Flipkart, Kindle & Play Books',
      marketing: '3 Promotion Posts',
      support: 'Senior Project Manager',
    },
  },
];

export const DEFAULT_PLAN_CATALOG_CONFIG: PlanCatalogConfig = {
  plans: DEFAULT_MANAGED_PLANS,
  sampleDesignWhatsapp: '919829000000',
  enquiryNotifyEmail: 'astralink@outlook.in',
};

const PREVIEW_PLAN_CATALOG_KEY = 'astralink.plans.catalog.v3';
const PREVIEW_ENQUIRIES_KEY = 'astralink.website.enquiries.v1';
const PREVIEW_PROMOS_KEY = 'astralink.plans.previewPromos.v1';

export const DEFAULT_PREVIEW_PROMOS: PromoOfferRule[] = [
  {
    code: 'WELCOME10',
    planId: 'all',
    email: '',
    kind: 'percent',
    value: 10,
    expiresAt: '2027-12-31',
    uses: 0,
    maxUses: 100,
    active: true,
  },
];

export function readPreviewPlanCatalog(): PlanCatalogConfig {
  if (typeof localStorage === 'undefined') return DEFAULT_PLAN_CATALOG_CONFIG;
  try {
    const raw = JSON.parse(localStorage.getItem(PREVIEW_PLAN_CATALOG_KEY) ?? 'null');
    if (!raw || !Array.isArray(raw.plans) || raw.plans.length === 0) {
      return DEFAULT_PLAN_CATALOG_CONFIG;
    }
    const normalizedPlans = (raw.plans as ManagedPublishingPlan[]).map((p) => {
      const series = resolvePlanSeries(p);
      return {
        ...p,
        series,
        supportedFormats: series === 'ebook' ? 'ebook' : p.supportedFormats,
      };
    });
    return { ...DEFAULT_PLAN_CATALOG_CONFIG, ...raw, plans: normalizedPlans };
  } catch {
    return DEFAULT_PLAN_CATALOG_CONFIG;
  }
}

export function writePreviewPlanCatalog(next: PlanCatalogConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PREVIEW_PLAN_CATALOG_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function readPreviewEnquiries(): WebsiteEnquiryRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(PREVIEW_ENQUIRIES_KEY) ?? '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function writePreviewEnquiries(items: WebsiteEnquiryRecord[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PREVIEW_ENQUIRIES_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function readPreviewPromos(): PromoOfferRule[] {
  if (typeof localStorage === 'undefined') return DEFAULT_PREVIEW_PROMOS;
  try {
    const raw = JSON.parse(localStorage.getItem(PREVIEW_PROMOS_KEY) ?? 'null');
    return Array.isArray(raw) ? raw : DEFAULT_PREVIEW_PROMOS;
  } catch {
    return DEFAULT_PREVIEW_PROMOS;
  }
}

export function writePreviewPromos(items: PromoOfferRule[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PREVIEW_PROMOS_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}
