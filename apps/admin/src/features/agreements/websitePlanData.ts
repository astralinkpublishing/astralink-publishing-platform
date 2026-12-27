// Exact copy of Main-30's published fallback plan definitions (source 9149bba).
// Reference catalogue only: not the server-reviewed agreement or checkout authority.

export interface PlanComparisonData {
  format: string;
  royalty: string;
  isbn: string;
  coverDesign: string;
  interiorFormatting: string;
  manuscriptTyping: string;
  authorCopies: string;
  socialMedia: string;
}

export interface PublishingPlan {
  id: string;
  series: 'ebook' | 'print';
  name: string;
  subtitle: string;
  bestFor: string;
  adHeadline?: string;
  adTagline?: string;
  adHighlights?: string[];
  originalPrice?: string;
  originalPriceNumeric?: number;
  price: string;
  priceNumeric: number;
  discountLabel?: string;
  priceNote: string;
  royalty: string;
  featured?: boolean;
  badgeText?: string;
  features: string[];
  excludedFeatures?: string[];
  comparison: PlanComparisonData;
  ctaLabel: string;
  medusaProductId?: string;
  medusaVariantId?: string;
  medusaHandle?: string;
  medusaSku?: string;
  currencyCode?: string;
  catalogSource?: 'medusa' | 'fallback';
}

export interface PlanComparisonRow {
  key: keyof PlanComparisonData;
  label: string;
}

export const PLAN_COMPARISON_ROWS: PlanComparisonRow[] = [
  { key: 'format', label: 'Publishing Format' },
  { key: 'royalty', label: 'Author Royalty' },
  { key: 'isbn', label: 'Official ISBN & Barcode' },
  { key: 'coverDesign', label: 'Cover Design' },
  { key: 'interiorFormatting', label: 'Interior Formatting' },
  { key: 'manuscriptTyping', label: 'Manuscript Typing' },
  { key: 'authorCopies', label: 'Author Copies' },
  { key: 'socialMedia', label: 'Social Media Promotion' },
];

export const PUBLISHING_PLANS: PublishingPlan[] = [
  // ELITE SERIES (DIGITAL / EBOOK)
  {
    id: 'starlite',
    series: 'ebook',
    name: 'Starlite',
    subtitle: 'Start Your Digital Journey',
    bestFor: 'First-time digital authors',
    adHeadline: 'Publish globally on Kindle & Google Play Books.',
    adTagline:
      'Release your eBook on Amazon Kindle and Google Play Books with 100% of net revenue as author royalty.',
    adHighlights: [
      'Kindle & Play Books Global Access',
      '100% of Net Revenue',
      'Fast-Track Digital Release',
    ],
    originalPrice: '₹1,450',
    originalPriceNumeric: 1450,
    price: '₹999',
    priceNumeric: 999,
    discountLabel: 'Save 30%+',
    priceNote: 'One-time fee + GST',
    royalty: '100% of Net Revenue',
    features: [
      'eBook Publishing (Kindle & Google Play Books)',
      'Standard Cover Design (Template-based)',
      'eBook Formatting & Conversion',
      'Self-publishing Support',
      'Publishing & Platform Setup',
      'Digital Proof for Approval',
    ],
    comparison: {
      format: 'eBook Only',
      royalty: '100%',
      isbn: '—',
      coverDesign: 'Standard Template',
      interiorFormatting: 'eBook Formatting',
      manuscriptTyping: '—',
      authorCopies: '—',
      socialMedia: '—',
    },
    ctaLabel: 'Choose Starlite',
  },
  {
    id: 'nova',
    series: 'ebook',
    name: 'Nova',
    subtitle: 'Complete eBook Publishing',
    bestFor: 'Authors seeking a complete eBook release',
    adHeadline: 'Custom cover, official ISBN, and digital release.',
    adTagline:
      'Includes custom cover design, official ISBN, professional interior formatting, and a launch post.',
    adHighlights: [
      'Custom Cover + Official ISBN',
      '100% of Net Revenue',
      'Social Media Launch Post',
    ],
    originalPrice: '₹2,150',
    originalPriceNumeric: 2150,
    price: '₹1,499',
    priceNumeric: 1499,
    discountLabel: 'Save 30%+',
    priceNote: 'One-time fee + GST',
    royalty: '100% of Net Revenue',
    featured: true,
    badgeText: 'Recommended',
    features: [
      'eBook Publishing (Kindle & Google Play Books)',
      'Official ISBN & Barcode (Astralink Imprint)',
      'Custom Cover Design',
      'Professional Interior Formatting',
      'eBook Conversion (Reflowable / Fixed)',
      'Book Description, Keywords & Category Setup',
      'Social Media Launch Post',
      'Publishing & Platform Setup + Digital Proof for Approval',
    ],
    comparison: {
      format: 'eBook Only',
      royalty: '100%',
      isbn: 'Included',
      coverDesign: 'Custom Cover',
      interiorFormatting: 'Interior + eBook',
      manuscriptTyping: '—',
      authorCopies: '—',
      socialMedia: '1 Launch Post',
    },
    ctaLabel: 'Choose Nova',
  },

  // INFINITY SERIES (PAPERBACK + EBOOK)
  {
    id: 'orbit',
    series: 'print',
    name: 'Orbit',
    subtitle: 'For Print-Ready Manuscripts',
    bestFor: 'Authors with print-ready manuscripts',
    adHeadline: 'Paperback and eBook release for print-ready drafts.',
    adTagline:
      'List your book on Amazon, Flipkart, Kindle, and Play Books with a custom cover and dedicated project manager.',
    adHighlights: [
      'Paperback + eBook Global Retail',
      'Official ISBN & Custom Cover',
      'Dedicated Project Manager',
    ],
    originalPrice: '₹3,600',
    originalPriceNumeric: 3600,
    price: '₹2,499',
    priceNumeric: 2499,
    discountLabel: 'Save 30%+',
    priceNote: 'One-time fee + GST',
    royalty: '75% of Net Profit',
    features: [
      'Paperback Publishing (Amazon & Flipkart)',
      'eBook Publishing (Kindle & Google Play Books)',
      'Official ISBN & Barcode',
      'Custom Cover Design',
      'Dedicated Project Manager',
      'Standard Author Support (Delivery Charges Applicable)',
    ],
    excludedFeatures: [
      'Interior Formatting',
      'Manuscript Typing',
      'eBook Conversion',
      'Author Copies',
      'Social Media Promotion',
    ],
    comparison: {
      format: 'Paperback + eBook',
      royalty: '75%',
      isbn: 'Included',
      coverDesign: 'Custom Cover',
      interiorFormatting: 'Print-Ready PDF',
      manuscriptTyping: '—',
      authorCopies: '—',
      socialMedia: '—',
    },
    ctaLabel: 'Choose Orbit',
  },
  {
    id: 'galaxy',
    series: 'print',
    name: 'Galaxy',
    subtitle: 'Complete Publishing Support',
    bestFor: 'Authors needing complete publishing support',
    adHeadline: 'Full-service paperback, eBook, typing, and author copies.',
    adTagline:
      'Covers manuscript typing, interior formatting, custom cover design, bookstore distribution, and 5 author copies.',
    adHighlights: [
      'Complete Editorial & Cover Studio',
      '100% of Net Profit · Print + eBook',
      '5 Author Copies Included',
    ],
    originalPrice: '₹5,750',
    originalPriceNumeric: 5750,
    price: '₹3,999',
    priceNumeric: 3999,
    discountLabel: 'Save 30%+',
    priceNote: 'One-time fee + GST',
    royalty: '100% of Net Profit',
    featured: true,
    badgeText: 'Recommended',
    features: [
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
    comparison: {
      format: 'Paperback + eBook',
      royalty: '100%',
      isbn: 'Included',
      coverDesign: 'Custom Cover',
      interiorFormatting: 'Professional Formatting',
      manuscriptTyping: 'Up to 20,000 Words',
      authorCopies: '5 Copies',
      socialMedia: '1 Launch Post',
    },
    ctaLabel: 'Choose Galaxy',
  },
  {
    id: 'infinity',
    series: 'print',
    name: 'Infinity',
    subtitle: 'Premium Publishing Experience',
    bestFor: 'Authors planning an extended book launch',
    adHeadline: 'Extended typing, 20 author copies, and priority support.',
    adTagline:
      'Includes custom formatting, up to 40,000 words of typing, 20 author copies with free delivery, and 3 promotion posts.',
    adHighlights: [
      'Custom Design & Interior Formatting',
      '20 Author Copies + Free Delivery',
      '3 Promotion Posts & Priority Support',
    ],
    originalPrice: '₹14,300',
    originalPriceNumeric: 14300,
    price: '₹9,999',
    priceNumeric: 9999,
    discountLabel: 'Save 30%+',
    priceNote: 'One-time fee + GST',
    royalty: '100% of Net Profit',
    features: [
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
    comparison: {
      format: 'Paperback + eBook',
      royalty: '100%',
      isbn: 'Included',
      coverDesign: 'Custom Cover',
      interiorFormatting: 'Formatting + Drop-Caps',
      manuscriptTyping: 'Up to 40,000 Words',
      authorCopies: '20 Copies + Free Delivery',
      socialMedia: '3 Promotion Posts',
    },
    ctaLabel: 'Choose Infinity',
  },
];

