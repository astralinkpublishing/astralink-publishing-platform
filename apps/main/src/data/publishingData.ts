export type PageId =
  | 'home'
  | 'plans'
  | 'bookstore'
  | 'authors'
  | 'process'
  | 'about'
  | 'faq'
  | 'contact'
  | 'publish'
  | 'account'
  | 'portal'
  | 'admin'
  | 'agreement'
  | 'privacy'
  | 'terms'
  | 'verify'
  | 'writing-challenges';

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

export interface ProcessStep {
  number: string;
  title: string;
  roleLabel: string;
  description: string;
  deliverables?: string[];
}

export interface ServiceItem {
  index: string;
  title: string;
  subtitle: string;
  description: string;
}

export interface TestimonialItem {
  id: string;
  quote: string;
  author: string;
  bookTitle: string;
  language?: string;
}

export interface FaqCategory {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  items: {
    qNum: string;
    question: string;
    answer: string;
  }[];
}

/**
 * Single toggle for the live ₹0 Testing Plan on the Main website.
 * Flip to `false` before public launch to remove it from Plans, Publish, and API catalog.
 */
export const ENABLE_PUBLIC_ZERO_TEST_PLAN = true;
export const PUBLIC_ZERO_TEST_PLAN_ID = 'sandbox-zero';

export const PUBLIC_ZERO_TEST_PLAN: PublishingPlan = {
  id: PUBLIC_ZERO_TEST_PLAN_ID,
  series: 'print',
  name: 'Testing Plan',
  subtitle: 'End-to-End Live Preview',
  bestFor: 'Full agreement & author portal walkthrough',
  price: '₹0',
  priceNumeric: 0,
  priceNote: 'Zero payment · Testing only',
  royalty: '100% of Net Profit',
  badgeText: 'Test Mode',
  features: [
    'Agreement & Digital Signing Flow',
    'Instant INR 0 Workspace Activation',
    'Full Author Portal Access',
  ],
  comparison: {
    format: 'Paperback + eBook',
    royalty: '100%',
    isbn: 'Included',
    coverDesign: 'Custom Cover',
    interiorFormatting: 'Included',
    manuscriptTyping: '—',
    authorCopies: '5 Copies',
    socialMedia: '—',
  },
  ctaLabel: 'Start ₹0 Test',
};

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

export const PROCESS_STEPS: ProcessStep[] = [
  {
    number: '01',
    title: 'Submit Manuscript',
    roleLabel: 'Author',
    description:
      'Send your draft or book concept for an initial review and a clear publishing estimate.',
  },
  {
    number: '02',
    title: 'Choose a Plan',
    roleLabel: 'Consultation',
    description:
      'Pick an eBook-only (Elite) or Paperback + eBook (Infinity) package that fits your book and budget.',
  },
  {
    number: '03',
    title: 'Design & Typesetting',
    roleLabel: 'Production',
    description:
      'Our team formats your pages, designs the cover, registers your ISBN, and prepares the eBook files.',
  },
  {
    number: '04',
    title: 'Review Your Proof',
    roleLabel: 'Approval',
    description:
      'Check the full interior PDF proof and cover spread. Nothing goes to print without your written approval.',
  },
  {
    number: '05',
    title: 'Release & Royalties',
    roleLabel: 'Distribution',
    description:
      'Your book goes live on Amazon, Flipkart, Kindle, and Google Play Books with sales tracking in your portal.',
  },
];

// Full 6-Step Dual Track Process for Our Process Page
export const INFINITY_PROCESS_STEPS: ProcessStep[] = [
  {
    number: '01',
    title: 'Choose Your Plan',
    roleLabel: 'Your Role',
    description:
      'Pick the Orbit, Galaxy, or Infinity plan based on your manuscript readiness, publishing goals, and budget.',
    deliverables: [
      'Clear pricing and royalty breakdown',
      'Guidance from a publishing consultant',
      'Dedicated project manager assigned',
    ],
  },
  {
    number: '02',
    title: 'Submit Your Manuscript',
    roleLabel: 'Your Role',
    description:
      'Share your manuscript in Word or Google Docs (or handwritten pages if your plan includes typing), along with your bio, photo, and cover ideas.',
    deliverables: [
      'Manuscript review and intake',
      'Cover brief discussion',
      'Typing support (Galaxy & Infinity)',
    ],
  },
  {
    number: '03',
    title: 'Cover Design, Formatting & ISBN',
    roleLabel: 'Our Role',
    description:
      'We design your custom cover, prepare your book files according to the selected plan, and register an official ISBN and barcode. Orbit requires a print-ready manuscript; interior formatting is included in Galaxy and Infinity.',
    deliverables: [
      'Custom print and eBook cover',
      'Interior formatting (Galaxy & Infinity)',
      'Official ISBN and barcode',
    ],
  },
  {
    number: '04',
    title: 'Review & Approve Proofs',
    roleLabel: 'Your Approval',
    description:
      'Check your interior PDF proof and full cover layout, and request edits where needed. Nothing goes to print without your written approval.',
    deliverables: [
      'Complete interior PDF proof',
      'Cover and layout revision support',
      'Final written approval before print',
    ],
  },
  {
    number: '05',
    title: 'Print & Bookstore Distribution',
    roleLabel: 'Our Role',
    description:
      'Once approved, your book is released in paperback on Amazon and Flipkart and as an eBook on Kindle and Google Play Books, with author copies dispatched where included.',
    deliverables: [
      'Amazon and Flipkart paperback listing',
      'Kindle and Google Play Books eBook',
      'Author copies dispatched (Galaxy & Infinity)',
    ],
  },
  {
    number: '06',
    title: 'Sales, Royalties & Support',
    roleLabel: 'After Publication',
    description:
      'Track your sales and access royalty statements through the Author Portal. Paperback plan royalties are based on net profit: 75% on Orbit and 100% on Galaxy and Infinity. See your current plan and agreement for the applicable terms.',
    deliverables: [
      'Author Portal sales and royalty statements',
      'Plan-specific net profit royalty (see current plan and agreement)',
      'Launch promotion posts (Galaxy & Infinity)',
    ],
  },
];

export const ELITE_PROCESS_STEPS: ProcessStep[] = [
  {
    number: '01',
    title: 'Choose an eBook Plan',
    roleLabel: 'Your Role',
    description:
      'Select Starlite for standard eBook publishing or Nova for a custom cover, interior formatting, official ISBN, and a launch post. See Publishing plans for current pricing and inclusions.',
    deliverables: [
      'Clear eBook plan inclusions',
      '100% of net revenue as royalty',
      'Guided publishing setup',
    ],
  },
  {
    number: '02',
    title: 'Submit Your Manuscript',
    roleLabel: 'Your Role',
    description:
      'Send your completed digital manuscript along with your book synopsis, author biography, and preferred categories.',
    deliverables: [
      'Manuscript file check',
      'Cover style and brief review',
      'Category and keyword setup (Nova)',
    ],
  },
  {
    number: '03',
    title: 'eBook Cover & Formatting',
    roleLabel: 'Our Role',
    description:
      'We prepare your eBook cover (template-based on Starlite, custom on Nova), convert your manuscript for digital readers, and register an ISBN on Nova.',
    deliverables: [
      'eBook cover design',
      'Kindle and Play Books formatting',
      'Official ISBN and barcode (Nova)',
    ],
  },
  {
    number: '04',
    title: 'Approve Your Digital Proof',
    roleLabel: 'Your Approval',
    description:
      'Inspect your digital proof and cover artwork before store upload. Your eBook is published only after your confirmation.',
    deliverables: [
      'Digital proof for review',
      'Final metadata verification',
      'Author approval before release',
    ],
  },
  {
    number: '05',
    title: 'Publish on Digital Stores',
    roleLabel: 'Our Role',
    description:
      'Your eBook goes live on Amazon Kindle and Google Play Books with direct store links ready to share with your readers.',
    deliverables: [
      'Amazon Kindle listing',
      'Google Play Books listing',
      'Direct reader purchase links',
    ],
  },
  {
    number: '06',
    title: 'Sales & Royalties',
    roleLabel: 'After Publication',
    description:
      'Monitor digital sales and royalty statements through your Author Portal, earning 100% of net revenue with post-publication support.',
    deliverables: [
      'Author Portal access',
      'Sales and royalty statements',
      'Launch post (Nova) & ongoing support',
    ],
  },
];

export const PUBLISHING_SERVICES: ServiceItem[] = [
  {
    index: '01',
    title: 'Cover Design',
    subtitle: 'Print & Digital',
    description:
      'Original front, spine, and back covers designed for your genre so the book looks sharp on shelves and as an online thumbnail.',
  },
  {
    index: '02',
    title: 'Interior Typesetting',
    subtitle: 'Page Layout',
    description:
      'Clean chapter openings, balanced margins, and readable typography formatted for Hindi, Bengali, English, and regional scripts.',
  },
  {
    index: '03',
    title: 'ISBN & Barcode',
    subtitle: 'Official Registration',
    description:
      'Government-allotted ISBN and scannable back-cover barcode under the Astralink imprint, while you keep 100% copyright.',
  },
  {
    index: '04',
    title: 'eBook Conversion',
    subtitle: 'Kindle & Play Books',
    description:
      'Reflowable and fixed-layout digital editions tested for clean rendering across phones, tablets, and e-readers.',
  },
  {
    index: '05',
    title: 'Paperback & Digital Print',
    subtitle: 'Dual Format',
    description:
      'Print-on-demand paperbacks and eBooks produced together so your book stays orderable without upfront bulk inventory.',
  },
  {
    index: '06',
    title: 'Bookstore Distribution',
    subtitle: 'India & Global',
    description:
      'Listing and fulfilment across Amazon.in, Flipkart, Amazon Kindle, Google Play Books, and the Astralink Bookstore.',
  },
  {
    index: '07',
    title: 'Launch Promotion',
    subtitle: 'Reader Reach',
    description:
      'Launch announcement graphics, an author profile page on our website, and direct store links you can share with readers.',
  },
];

export const TESTIMONIALS: TestimonialItem[] = [
  {
    id: 't1',
    quote:
      'For a writer chronicling an ancient folk-dance tradition, a book is more than paper and ink—it is a living cultural archive. The editorial and design desk at Astralink approached my manuscript with rare literary sensitivity.',
    author: 'Arnabesh Duary',
    bookTitle: 'ছৌ নাচের ইতিবৃত্ত',
  },
  {
    id: 't2',
    quote:
      'When you pour life’s quietest, unspoken truths into a manuscript, you need a publisher who respects the emotional cadence of your prose. Astralink preserved the soul of my writing while elevating the book with refined typesetting.',
    author: 'Shalini Chauhan',
    bookTitle: 'वह जो सिलेबस में नहीं था',
  },
  {
    id: 't3',
    quote:
      'In strategic management literature, credibility rests on clarity of thought and executive presentation. Astralink transformed an intensive manuscript into a remarkably crisp, bookstore-grade volume.',
    author: 'Afsar Ali',
    bookTitle: 'Strategic Management for Modern Business',
  },
];

export const FAQ_CATEGORIES: FaqCategory[] = [
  {
    id: 'getting-started',
    number: '01',
    title: 'Getting Started with Publishing',
    subtitle: 'Everything you need to know before submitting your manuscript',
    items: [
      {
        qNum: 'Q01',
        question: 'How do I publish my book with Astralink Publishing?',
        answer:
          'Publishing with Astralink is simple and guided. Select a publishing plan (or request a consultation), submit your manuscript and basic book details through our Publish With Us form, WhatsApp, or email, and our team will guide you through formatting, cover design, ISBN allocation, proof approval, and release on major platforms.',
      },
      {
        qNum: 'Q02',
        question: 'Can first-time authors publish with Astralink?',
        answer:
          'Yes, absolutely. Many of our published authors are first-time writers. Every plan includes dedicated guidance so you never feel lost during formatting, cover creation, ISBN registration, or marketplace listing.',
      },
      {
        qNum: 'Q03',
        question: 'What languages do you publish books in?',
        answer:
          'We actively publish books across major Indian and international languages, and we also support bilingual manuscripts upon editorial review.',
      },
      {
        qNum: 'Q04',
        question: 'What genres and types of books do you accept?',
        answer:
          'We publish Fiction, Non-Fiction, Poetry, Short Stories, Cultural & Heritage Studies, Academic & Reference Books, Biographies, Self-Help, and Children’s Literature. We do not publish plagiarized, defamatory, or illegal content.',
      },
      {
        qNum: 'Q05',
        question: 'In what format should I submit my manuscript?',
        answer:
          'Ideally, submit your typed manuscript in Microsoft Word (.doc / .docx) or Google Docs format. If your manuscript is handwritten or in PDF/image format, our Galaxy and Infinity plans include professional typing support (up to 20,000 and 40,000 words respectively).',
      },
      {
        qNum: 'Q06',
        question: 'Do I need to have a finished manuscript before contacting you?',
        answer:
          'No. You can reach out while your manuscript is still in progress to discuss plans, word counts, and timelines so you can plan your book launch smoothly.',
      },
    ],
  },
  {
    id: 'plans-pricing',
    number: '02',
    title: 'Publishing Plans, Pricing and Services',
    subtitle: 'Transparent details on packages, inclusions, and custom work',
    items: [
      {
        qNum: 'Q07',
        question: 'What is the difference between Elite Series and Infinity Series plans?',
        answer:
          "The Elite Series (Starlite and Nova) is designed for eBook-only publishing. The Infinity Series (Orbit, Galaxy and Infinity) covers paperback and eBook publishing. See our current publishing plans for prices, distribution platforms and inclusions.",
      },
      {
        qNum: 'Q08',
        question: 'Are there any hidden charges beyond the plan price?',
        answer:
          "All listed plan fees are one-time setup charges and exclude applicable GST (18%). Final GST is shown before checkout. Optional services, including typing beyond the included word limit and additional author copies, are quoted before work begins.",
      },
      {
        qNum: 'Q09',
        question: 'Which plan is best for a complete full-service paperback and eBook launch?',
        answer:
          "Galaxy is a full-service paperback and eBook plan. It includes ISBN and barcode, custom cover design, interior formatting, typing up to 20,000 words, five complimentary author copies (delivery charges applicable), 100% of net profit royalty and launch promotion. Check the current plan details before purchasing.",
      },
      {
        qNum: 'Q10',
        question: 'What if my manuscript needs typing from handwritten pages?',
        answer:
          'Our Galaxy plan includes typing work up to 20,000 words, and our Infinity plan includes typing work up to 40,000 words. For Orbit or Elite plans, typing assistance can be added as an optional service.',
      },
      {
        qNum: 'Q11',
        question: 'Can I upgrade my publishing plan after starting the process?',
        answer:
          'Yes. You can upgrade from an eBook plan to a Paperback + eBook plan, or from Orbit to Galaxy/Infinity at any stage before final print sign-off by paying only the difference between the plans.',
      },
      {
        qNum: 'Q12',
        question: 'How is the MRP (cover price) of my book decided?',
        answer:
          'The minimum MRP depends on the total page count, paper quality, and print format (Black & White or Colour). We calculate the base production and marketplace cost and share it with you—you have full freedom to set the final retail MRP above the base cost to optimize your royalty per sale.',
      },
    ],
  },
  {
    id: 'timeline-revisions',
    number: '03',
    title: 'Publishing Timeline and Revisions',
    subtitle: 'How long production takes and how proof approvals work',
    items: [
      {
        qNum: 'Q13',
        question: 'How long does it take to publish a book with Astralink?',
        answer:
          'Most books are published within 7 to 20 working days from manuscript submission, depending on the length of the book, typing/formatting complexity, and how quickly you review and approve proofs.',
      },
      {
        qNum: 'Q14',
        question: 'Will I get to see and approve the cover design and interior layout before printing?',
        answer:
          'Yes, 100%. We never print or publish any book without the author’s final proof approval. You will receive the complete interior PDF proof and full cover design for review and sign-off.',
      },
      {
        qNum: 'Q15',
        question: 'Can I request changes to the cover design or formatting during review?',
        answer:
          'Yes. During the proof review stage, you can share your feedback and revision requests on both cover design and interior layout so the final book matches your vision.',
      },
      {
        qNum: 'Q16',
        question: 'What happens if I notice corrections after the book is already published?',
        answer:
          'Minor post-publication updates to files can be processed upon request (nominal file re-upload or revision charges may apply depending on the extent of changes).',
      },
    ],
  },
  {
    id: 'royalties-portal',
    number: '04',
    title: 'Royalties, Author Login and Payments',
    subtitle: 'How author earnings are calculated, tracked, and paid out',
    items: [
      {
        qNum: 'Q17',
        question: 'How much royalty do I earn on my book sales?',
        answer:
          "Starlite and Nova offer 100% of net eBook revenue. Galaxy and Infinity offer 100% of net profit on paperback sales, while Orbit offers 75% of net profit. See your publishing plan and agreement for the applicable royalty calculation.",
      },
      {
        qNum: 'Q18',
        question: 'How is net profit royalty calculated on Paperback and eBook sales?',
        answer:
          'For Paperback sales, Net Profit = Book MRP minus (Printing Cost + Marketplace/Distribution Fee). Depending on your plan, you receive 100% (or 75% in Orbit) of this net profit on every copy sold. For eBooks, royalty is calculated on the net revenue received from Kindle and Google Play Books after platform commission.',
      },
      {
        qNum: 'Q19',
        question: 'How can I track my book sales and royalty earnings?',
        answer:
          'Every published author gets access to the official Astralink Author Portal (Author Login). Inside your dashboard, you can filter sales by year, month, and book title, compare Paperback vs. eBook performance, and download official Royalty Vouchers and CSV statements.',
      },
      {
        qNum: 'Q20',
        question: 'How do I get my Author Login credentials?',
        answer:
          "Open the Author Portal and follow its current sign-in or account setup instructions using your registered email address. If your author access is not available, contact our publishing team for assistance.",
      },
      {
        qNum: 'Q21',
        question: 'How and when are royalties paid to authors?',
        answer:
          "Royalties are tracked in the Author Portal and disbursed to your registered bank account or UPI ID. Refer to your publishing agreement or contact our team to confirm the applicable payment schedule.",
      },
      {
        qNum: 'Q22',
        question: 'Do I get complimentary author copies of my printed book?',
        answer:
          "Galaxy includes five complimentary author copies, with delivery charges applicable. Infinity includes 20 complimentary author copies with free delivery. Orbit does not include complimentary copies. Additional copies may be ordered at the applicable print cost.",
      },
    ],
  },
  {
    id: 'isbn-copyright',
    number: '05',
    title: 'ISBN, Copyright and Author Rights',
    subtitle: 'Ownership, creative control, and official book registration',
    items: [
      {
        qNum: 'Q23',
        question: 'Who owns the rights to my book after publishing with Astralink?',
        answer:
          'You—the author—retain 100% ownership and copyright of your story, text, and intellectual property at all times. Astralink only acts as your publishing and distribution partner.',
      },
      {
        qNum: 'Q24',
        question: 'Do you provide a genuine Government-allotted ISBN?',
        answer:
          'Yes. All Paperback plans (Orbit, Galaxy, Infinity) and the Nova eBook plan include a genuine Government-allotted ISBN and barcode registered under the Astralink Publishing imprint.',
      },
      {
        qNum: 'Q25',
        question: 'Why does the Starlite eBook plan not include an ISBN?',
        answer:
          "Digital platforms such as Amazon Kindle assign their own identifiers and do not strictly require an ISBN. If you want an ISBN for your eBook, compare the current Nova plan with Starlite.",
      },
      {
        qNum: 'Q26',
        question: 'Is my publishing agreement exclusive or non-exclusive?',
        answer:
          "Our standard publishing terms provide for a non-exclusive publishing licence while the author retains copyright and intellectual property rights. Refer to your signed agreement for its exact scope and conditions.",
      },
      {
        qNum: 'Q27',
        question: 'Can I publish under a Pen Name (Pseudonym)?',
        answer:
          'Yes. You can publish under any pen name of your choice while keeping your legal name on file for banking and royalty disbursements.',
      },
      {
        qNum: 'Q28',
        question: 'Will my book have a barcode on the back cover?',
        answer:
          'Yes, every paperback book and Nova eBook cover includes a scannable retail ISBN barcode on the back cover.',
      },
    ],
  },
  {
    id: 'distribution',
    number: '06',
    title: 'Distribution and Book Availability',
    subtitle: 'Where readers can discover and purchase your book',
    items: [
      {
        qNum: 'Q29',
        question: 'Where will my book be available for purchase?',
        answer:
          'Depending on your plan, your book will be available on Amazon.in, Flipkart, Amazon Kindle (Worldwide), Google Play Books (Worldwide), and the Official Astralink Bookstore.',
      },
      {
        qNum: 'Q30',
        question: 'Will my book never go “Out of Stock”?',
        answer:
          "Print-on-demand and inventory fulfilment help keep paperbacks orderable without requiring large upfront stock. Availability can still vary by marketplace, production capacity and fulfilment conditions.",
      },
      {
        qNum: 'Q31',
        question: 'Can readers outside India buy my book?',
        answer:
          'Yes! Your eBook on Amazon Kindle and Google Play Books is accessible to readers worldwide across international storefronts.',
      },
      {
        qNum: 'Q32',
        question: 'Will my book and profile be featured on the Astralink website?',
        answer:
          'Yes. Every published book is listed in the Official Astralink Bookstore with direct marketplace buy links, and every author receives a profile in our Published Authors directory.',
      },
      {
        qNum: 'Q33',
        question: 'Can I order bulk copies of my book for a book launch or event?',
        answer:
          'Yes. Published authors can order additional print copies in any quantity at special author-subsidized print rates ahead of book launches, literary festivals, or institutional events.',
      },
      {
        qNum: 'Q34',
        question: 'How does Astralink help with book promotion?',
        answer:
          'Nova, Galaxy, and Infinity plans include official social media launch posts, 3D book mockups, Official Bookstore showcasing, and shareable reader purchase links.',
      },
    ],
  },
  {
    id: 'refunds-support',
    number: '07',
    title: 'Refunds, Cancellations and Support',
    subtitle: 'Clear policies and direct author assistance',
    items: [
      {
        qNum: 'Q35',
        question: 'How can I contact support if I have a question during publishing?',
        answer:
          'You can reach our publishing desk directly via WhatsApp or call at +91 73750 70711, email at connect@astralink.in, or visit our Jaipur office (Mon–Sat, 10:00 AM – 6:00 PM IST).',
      },
      {
        qNum: 'Q36',
        question: 'Do I get a dedicated Project Manager?',
        answer:
          'Yes, all Infinity Series plans (Orbit, Galaxy, Infinity) include a dedicated Project Manager who coordinates your cover design, formatting, proof review, and launch.',
      },
      {
        qNum: 'Q37',
        question: 'What is your cancellation and refund policy?',
        answer:
          "For publishing packages purchased under our 15-day money-back guarantee, request cancellation within 15 days of purchase for a full refund of the amount paid, without deductions. Contact connect@astralink.in with your order or invoice reference. See our Terms & Conditions for details. Existing signed agreements and statutory rights remain unaffected.",
      },
      {
        qNum: 'Q38',
        question: 'I am ready to start! What is my very next step?',
        answer:
          'Click “Publish With Us” in the navigation bar to submit your book application in under 2 minutes, or message us directly on WhatsApp at +91 73750 70711 for a personal consultation.',
      },
    ],
  },
];

// Keep home page concise FAQ subset for quick preview on the Home page
export const FAQ_ITEMS = [
  {
    question: 'Who retains the copyright and intellectual property of my book?',
    answer:
      'You retain 100% copyright and creative ownership of your work at all times. Astralink Publishing acts strictly as your publishing and distribution partner under a non-exclusive agreement.',
  },
  {
    question: 'How long does it take to publish a book from manuscript submission?',
    answer:
      'Digital editions (Starlite and Nova) typically go live within 7 to 10 working days. Paperback + eBook editions (Orbit, Galaxy, and Infinity) generally take 12 to 20 working days depending on manuscript length, typing requirements, and your proof approval turnaround.',
  },
  {
    question: 'Which languages do you support for typesetting and publication?',
    answer:
      'We specialize in publishing across major Indian and international languages. Our editorial and typesetting desk is equipped with authentic literary fonts and script-accurate layout workflows for every manuscript.',
  },
  {
    question: 'How are author royalties calculated and paid out?',
    answer:
      'For plans offering 100% Author Royalty (Starlite, Nova, Galaxy, and Infinity), you receive 100% of the net profit (MRP minus actual print cost and marketplace distribution commission). Sales and royalty statements are accessible through your dedicated Author Portal.',
  },
  {
    question: 'What is the difference between the Orbit and Galaxy paperback plans?',
    answer:
      'Orbit is designed for authors with a print-ready interior PDF and offers cover design, ISBN and distribution with 75% of net profit royalty. Galaxy includes interior typesetting, up to 20,000 words of typing, eBook conversion, five complimentary author copies (delivery charges applicable), and 100% of net profit royalty. See our current publishing plans for pricing.',
  },
];
