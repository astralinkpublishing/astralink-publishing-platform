export type PlanGstMode = 'exclusive_18' | 'inclusive_18' | 'non_gst';
export type PlanFormatSupport = 'paperback' | 'ebook' | 'both';

export interface PlanComparisonFields {
  isbn: string;
  coverDesign: string;
  distribution: string;
  authorCopies: string;
  royalty: string;
  marketing: string;
  support: string;
}

export interface ManagedPublishingPlan {
  planId: string;
  planName: string;
  tagline: string;
  active: boolean;
  publicOnWebsite: boolean;
  displayOrder: number;
  popular: boolean;
  badgeLabel: string;
  enteredPricePaise: number;
  mrpPaise: number | null;
  gstMode: PlanGstMode;
  defaultRoyaltyPct: number;
  royaltyTerms: string;
  supportedFormats: PlanFormatSupport;
  includedAuthorCopies: number;
  publishingTimeline: string;
  includedServices: string[];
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
  if (offer.planId && offer.planId !== 'all' && offer.planId !== params.planId) {
    return { ok: false, error: `This code is valid only on the ${offer.planId} plan.` };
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
    ? `Hello Astralink Publishing, I would like to request a free sample design for my book "${bookTitle.trim()}" before choosing a publishing plan.`
    : 'Hello Astralink Publishing, I would like to try a free sample cover/interior design for my book before selecting a publishing plan.';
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
    planId: 'orbit',
    planName: 'Orbit',
    tagline: 'Essential print & digital release for first-time authors',
    active: true,
    publicOnWebsite: true,
    displayOrder: 1,
    popular: false,
    badgeLabel: '',
    enteredPricePaise: 799900,
    mrpPaise: 999900,
    gstMode: 'exclusive_18',
    defaultRoyaltyPct: 75,
    royaltyTerms: '75% Net Profit Royalty',
    supportedFormats: 'both',
    includedAuthorCopies: 5,
    publishingTimeline: '25-30 Working Days',
    includedServices: [
      'Government of India ISBN registration (Paperback + eBook)',
      'Standard interior typesetting & layout',
      '2 custom cover design options',
      'Amazon India, Flipkart & Sterling Store listing',
      '5 complimentary author copies',
    ],
    deliverables: ['Paperback & eBook release', 'Publishing & ISBN Certificates'],
    comparison: {
      isbn: 'Paperback + eBook',
      coverDesign: '2 Concept Options',
      distribution: 'India Online Stores',
      authorCopies: '5 Copies',
      royalty: '75% Net Profit',
      marketing: 'Basic Launch Kit',
      support: 'Email & Portal Support',
    },
  },
  {
    planId: 'galaxy',
    planName: 'Galaxy',
    tagline: 'Balanced editorial & wider distribution package',
    active: true,
    publicOnWebsite: true,
    displayOrder: 2,
    popular: false,
    badgeLabel: '',
    enteredPricePaise: 1299900,
    mrpPaise: 1599900,
    gstMode: 'exclusive_18',
    defaultRoyaltyPct: 80,
    royaltyTerms: '80% Net Profit Royalty',
    supportedFormats: 'both',
    includedAuthorCopies: 10,
    publishingTimeline: '25-35 Working Days',
    includedServices: [
      'Government of India ISBN registration (Paperback + eBook)',
      'Custom interior layout & basic proofreading check',
      '3 premium cover design options',
      'Amazon India, Flipkart, Kindle, Google Play & Sterling Store',
      '10 complimentary author copies',
    ],
    deliverables: ['Paperback + Worldwide eBook', 'Publishing & ISBN Certificates'],
    comparison: {
      isbn: 'Paperback + eBook',
      coverDesign: '3 Premium Options',
      distribution: 'Pan-India + Global eBook',
      authorCopies: '10 Copies',
      royalty: '80% Net Profit',
      marketing: 'Social Media Launch Creatives',
      support: 'Dedicated Coordinator',
    },
  },
  {
    planId: 'infinity',
    planName: 'Infinity',
    tagline: '100% author royalty with premium design & global reach',
    active: true,
    publicOnWebsite: true,
    displayOrder: 3,
    popular: true,
    badgeLabel: 'Most Popular',
    enteredPricePaise: 1999900,
    mrpPaise: 2499900,
    gstMode: 'exclusive_18',
    defaultRoyaltyPct: 100,
    royaltyTerms: '100% Net Profit Royalty',
    supportedFormats: 'both',
    includedAuthorCopies: 15,
    publishingTimeline: '20-30 Working Days',
    includedServices: [
      '100% Net Profit Author Royalty across all channels',
      'Bespoke cover art direction & custom interior typography',
      'Editorial copy-polish & pre-press quality review',
      'Amazon, Flipkart, Kindle, Google Play & Sterling Store distribution',
      '15 complimentary author copies + QR Verified Certificate',
    ],
    deliverables: ['Paperback + Global eBook', '15 Author Copies', 'QR Verified Certificate'],
    comparison: {
      isbn: 'Paperback + eBook',
      coverDesign: 'Bespoke Art Direction',
      distribution: 'India Print + Global Digital',
      authorCopies: '15 Copies',
      royalty: '100% Net Profit',
      marketing: 'Amazon A+ & Launch Banner Kit',
      support: 'Priority Publishing Manager',
    },
  },
  {
    planId: 'elite',
    planName: 'Elite',
    tagline: 'Signature flagship edition with complete editorial & launch care',
    active: true,
    publicOnWebsite: true,
    displayOrder: 4,
    popular: false,
    badgeLabel: 'Flagship',
    enteredPricePaise: 3499900,
    mrpPaise: 4199900,
    gstMode: 'exclusive_18',
    defaultRoyaltyPct: 100,
    royaltyTerms: '100% Net Profit Royalty',
    supportedFormats: 'both',
    includedAuthorCopies: 25,
    publishingTimeline: '20-30 Working Days',
    includedServices: [
      '100% Net Profit Author Royalty across print & digital',
      'Comprehensive copy-editing & bespoke interior book design',
      'Collector-grade cover design with unlimited refinements',
      'Global print & digital distribution + Sterling Store spotlight',
      '25 complimentary author copies + Press & Launch Kit',
    ],
    deliverables: ['Flagship Edition', '25 Author Copies', 'Complete Launch & Press Kit'],
    comparison: {
      isbn: 'Paperback + Hardcover/eBook',
      coverDesign: 'Collector-Grade Bespoke',
      distribution: 'Global Print + Global eBook',
      authorCopies: '25 Copies',
      royalty: '100% Net Profit',
      marketing: 'Full Launch Campaign + A+ Content',
      support: 'Senior Executive Producer',
    },
  },
];

export const DEFAULT_PLAN_CATALOG_CONFIG: PlanCatalogConfig = {
  plans: DEFAULT_MANAGED_PLANS,
  sampleDesignWhatsapp: '919829000000',
  enquiryNotifyEmail: 'astralink@outlook.in',
};

const PREVIEW_PLAN_CATALOG_KEY = 'astralink.plans.catalog.v1';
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
    return { ...DEFAULT_PLAN_CATALOG_CONFIG, ...raw };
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
