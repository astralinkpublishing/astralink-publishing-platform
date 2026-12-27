export const SALES_CHANNEL_NAMES = {
  PUBLISHING_SERVICES: 'Astralink Publishing Services',
  BOOKSTORE: 'Astralink Bookstore',
} as const

export const CATEGORY_HANDLES = {
  PUBLISHING_PLANS: 'publishing-plans',
  EBOOK_PLANS: 'ebook-publishing-plans',
  PRINT_PLANS: 'paperback-publishing-plans',
  PRINTED_BOOKS: 'printed-books',
  EBOOKS: 'ebooks',
} as const

export const COLLECTION_HANDLES = {
  PUBLISHING_PLANS: 'astralink-publishing-plans',
  BOOKSTORE_CATALOG: 'astralink-bookstore-catalog',
} as const

export const INDIA_REGION_CONFIG = {
  name: 'India',
  currency_code: 'inr',
  countries: ['in'],
  default_gst_rate: 18,
  printed_books_gst_rate: 0,
  publishing_sac: '998912',
  ebook_sac: '998912',
  printed_book_hsn: '4901',
} as const

export const ZOHO_PAYMENT_PROVIDER_ID = 'pp_zoho-payments_zoho-payments'

export interface AstralinkPublishingPlanSeed {
  id: 'starlite' | 'nova' | 'orbit' | 'galaxy' | 'infinity'
  handle: 'starlite' | 'nova' | 'orbit' | 'galaxy' | 'infinity'
  sku: string
  series: 'ebook' | 'print'
  name: string
  subtitle: string
  bestFor: string
  adHeadline: string
  adTagline: string
  adHighlights: string[]
  originalPriceNumeric: number
  priceNumeric: number
  discountLabel: string
  priceNote: string
  royalty: string
  featured?: boolean
  badgeText?: string
  features: string[]
  excludedFeatures?: string[]
  comparison: {
    format: string
    royalty: string
    isbn: string
    coverDesign: string
    interiorFormatting: string
    manuscriptTyping: string
    authorCopies: string
    socialMedia: string
  }
  ctaLabel: string
}

/**
 * Authoritative Astralink Publishing Plans imported verbatim from the Main repository
 * (`src/data/publishingData.ts`) so `server/medusa/mapper.ts` resolves every plan, price,
 * subtitle, feature list, and comparison row with 100% fidelity.
 */
export const ASTRALINK_PUBLISHING_PLANS: AstralinkPublishingPlanSeed[] = [
  {
    id: 'starlite',
    handle: 'starlite',
    sku: 'AST-PLAN-STARLITE',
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
    originalPriceNumeric: 1450,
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
    handle: 'nova',
    sku: 'AST-PLAN-NOVA',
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
    originalPriceNumeric: 2150,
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
  {
    id: 'orbit',
    handle: 'orbit',
    sku: 'AST-PLAN-ORBIT',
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
    originalPriceNumeric: 3600,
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
    handle: 'galaxy',
    sku: 'AST-PLAN-GALAXY',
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
    originalPriceNumeric: 5750,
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
    handle: 'infinity',
    sku: 'AST-PLAN-INFINITY',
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
    originalPriceNumeric: 14300,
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
]

export interface AstralinkBookstoreTitleSeed {
  id: string
  handle: string
  title: string
  subtitle: string
  author: string
  language: 'English' | 'Hindi' | 'Bengali' | 'Bilingual'
  genre: string
  isbnPaperback: string
  isbnEbook: string
  pages: number
  paperbackPrice: number
  ebookPrice: number
  synopsis: string
  highlights: string[]
}

export const ASTRALINK_BOOKSTORE_TITLES: AstralinkBookstoreTitleSeed[] = [
  {
    id: 'book-alchemy-of-words',
    handle: 'the-alchemy-of-words',
    title: 'The Alchemy of Words',
    subtitle: 'Craft, Voice & Literary Discipline for Contemporary Storytellers',
    author: 'Aarav Sen',
    language: 'English',
    genre: 'Literary Non-Fiction',
    isbnPaperback: '978-93-94821-01-4',
    isbnEbook: '978-93-94821-02-1',
    pages: 268,
    paperbackPrice: 399,
    ebookPrice: 199,
    synopsis:
      'An editorial companion tracing how first-draft instincts transform into enduring literary prose, structured around real manuscript case studies from Indian writers.',
    highlights: [
      '268 pages on 80 GSM natural cream book stock',
      'Matte-laminated editorial paperback + Kindle/ePub edition',
      'Includes structural editing & revision checklists',
    ],
  },
  {
    id: 'book-chhau-nacher-itibritto',
    handle: 'chhau-nacher-itibritto',
    title: 'ছৌ নাচের ইতিবৃত্ত',
    subtitle: 'Purulia Chhau: Masks, Rhythm & Living Folk Heritage',
    author: 'Dr. Debashish Mahato',
    language: 'Bengali',
    genre: 'Cultural History',
    isbnPaperback: '978-93-94821-14-4',
    isbnEbook: '978-93-94821-15-1',
    pages: 312,
    paperbackPrice: 449,
    ebookPrice: 229,
    synopsis:
      'A deeply researched Bengali monograph documenting Purulia Chhau artisans, traditional mask craftsmanship, percussive taal structures, and oral histories.',
    highlights: [
      'Typeset in crisp Bengali literary Unicode serif',
      'Archival illustrations and field notes from Purulia',
      'Registered Indian ISBN with worldwide eBook availability',
    ],
  },
  {
    id: 'book-woh-jo-syllabus-mein-nahi-tha',
    handle: 'woh-jo-syllabus-mein-nahi-tha',
    title: 'वह जो सिलेबस में नहीं था',
    subtitle: 'शहर, सपने और युवा भारत की अनकही कहानियाँ',
    author: 'Meera Joshi',
    language: 'Hindi',
    genre: 'Hindi Fiction & Essays',
    isbnPaperback: '978-93-94821-22-9',
    isbnEbook: '978-93-94821-23-6',
    pages: 224,
    paperbackPrice: 325,
    ebookPrice: 149,
    synopsis:
      'आधुनिक भारत के कॉलेजों, हॉस्टलों और पहली नौकरी के अनुभवों पर आधारित बारह संवेदनशील हिंदी कहानियों व संस्मरणों का संग्रह।',
    highlights: [
      'Devanagari book typography optimized for long-form reading',
      'Signature matte-finish Jaipur editorial print run',
      'Instant digital download for eBook buyers',
    ],
  },
  {
    id: 'book-strategic-management-modern-business',
    handle: 'strategic-management-for-modern-business',
    title: 'Strategic Management for Modern Business',
    subtitle: 'Frameworks, Unit Economics & Execution Playbooks for Emerging Markets',
    author: 'Prof. Vikramaditya Kulkarni',
    language: 'English',
    genre: 'Business & Academic',
    isbnPaperback: '978-93-94821-31-1',
    isbnEbook: '978-93-94821-32-8',
    pages: 384,
    paperbackPrice: 549,
    ebookPrice: 279,
    synopsis:
      'Designed for MBA cohorts, founders, and operating leaders, combining Indian enterprise case studies with practical financial and operational models.',
    highlights: [
      '384 pages with structured diagrams and case tables',
      'Adopted across university management seminars',
      'GST-compliant invoice available for institutional orders',
    ],
  },
  {
    id: 'book-jaipur-courtyards-monsoon-verse',
    handle: 'jaipur-courtyards-and-monsoon-verse',
    title: 'Jaipur Courtyards & Monsoon Verse',
    subtitle: 'Bilingual Poetry in English and Hindi',
    author: 'Raghavendra Rathore',
    language: 'Bilingual',
    genre: 'Poetry',
    isbnPaperback: '978-93-94821-40-3',
    isbnEbook: '978-93-94821-41-0',
    pages: 156,
    paperbackPrice: 299,
    ebookPrice: 129,
    synopsis:
      'Forty-eight bilingual poems capturing sandstone dusk, monsoon rain on haveli verandas, and quiet conversations across generations.',
    highlights: [
      'Parallel Hindi & English spreads with generous editorial margins',
      'Collector-grade 5.5 × 8.5 in paperback edition',
      'Available in Paperback & DRM-free eBook',
    ],
  },
  {
    id: 'book-architects-of-quiet-change',
    handle: 'architects-of-quiet-change',
    title: 'Architects of Quiet Change',
    subtitle: 'Conversations with Grassroots Educators & Social Builders in India',
    author: 'Nandini Deshmukh',
    language: 'English',
    genre: 'Memoir & Journalism',
    isbnPaperback: '978-93-94821-55-7',
    isbnEbook: '978-93-94821-56-4',
    pages: 292,
    paperbackPrice: 429,
    ebookPrice: 199,
    synopsis:
      'Long-form narrative reportage from twelve Indian districts highlighting teachers, librarians, and community organizers rebuilding local institutions.',
    highlights: [
      '292 pages of deeply reported narrative non-fiction',
      'Printed in India with worldwide print-on-demand distribution',
      'Includes reader discussion guide',
    ],
  },
]

export const DEFAULT_PROMOTIONS_SEED = [
  {
    code: 'WELCOME10',
    type: 'standard' as const,
    is_automatic: false,
    description: '10% introductory author discount on Astralink Publishing Plans',
    application_method: {
      type: 'percentage' as const,
      target_type: 'items' as const,
      allocation: 'each' as const,
      // Publishing checkout contains one plan. Medusa v2 requires an explicit quantity cap.
      max_quantity: 1,
      value: 10,
      currency_code: 'inr',
    },
  },
  {
    code: 'AUTHOR500',
    type: 'standard' as const,
    is_automatic: false,
    description: 'Flat ₹500 off Infinity Series publishing packages',
    application_method: {
      type: 'fixed' as const,
      target_type: 'order' as const,
      value: 500,
      currency_code: 'inr',
    },
  },
]
