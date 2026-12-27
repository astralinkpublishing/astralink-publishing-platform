export type BookEdition = 'paperback' | 'ebook';

export interface BookstoreTitle {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  author: string;
  language: 'English' | 'Hindi' | 'Bengali' | 'Bilingual';
  genre: string;
  isbnPaperback: string;
  isbnEbook: string;
  pages: number;
  paperbackPrice: number;
  ebookPrice: number;
  coverImage?: string;
  accentColor: string;
  badge?: string;
  synopsis: string;
  highlights: string[];
}

export interface BookOrderBreakdown {
  book: BookstoreTitle;
  edition: BookEdition;
  formatLabel: string;
  quantity: number;
  unitPrice: number;
  baseAmount: number;
  gstRatePercent: number;
  gstAmount: number;
  totalAmount: number;
  totalAmountFixed: string;
  hsnOrSac: string;
  currency: 'INR';
}

// Under Indian GST law: printed books (HSN 4901) are 0% GST exempt; digital eBooks (SAC 998912) attract 18% GST.
export const PRINTED_BOOK_GST_RATE = 0;
export const EBOOK_GST_RATE = 18;
export const PRINTED_BOOK_HSN = '4901';
export const EBOOK_SAC = '998912';

export const ASTRALINK_BOOKSTORE_CATALOG: BookstoreTitle[] = [
  {
    id: 'book-alchemy-of-words',
    slug: 'the-alchemy-of-words',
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
    coverImage: '/assets/aistudio/Confident_Woman_Holding_The_Alchemy_of_Words_079dd840.png',
    accentColor: '#0A2A66',
    badge: 'Flagship Edition',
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
    slug: 'chhau-nacher-itibritto',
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
    accentColor: '#8B3A1E',
    badge: 'Heritage Press',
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
    slug: 'woh-jo-syllabus-mein-nahi-tha',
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
    accentColor: '#AD5528',
    badge: 'Bestseller',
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
    slug: 'strategic-management-for-modern-business',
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
    accentColor: '#1B3B6F',
    badge: 'Academic Press',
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
    slug: 'jaipur-courtyards-and-monsoon-verse',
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
    accentColor: '#7A4226',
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
    slug: 'architects-of-quiet-change',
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
    accentColor: '#264653',
    synopsis:
      'Long-form narrative reportage from twelve Indian districts highlighting teachers, librarians, and community organizers rebuilding local institutions.',
    highlights: [
      '292 pages of deeply reported narrative non-fiction',
      'Printed in India with worldwide print-on-demand distribution',
      'Includes reader discussion guide',
    ],
  },
];

export function findBookstoreTitleById(bookId: string): BookstoreTitle | null {
  const normalized = bookId.trim().toLowerCase();
  if (!normalized) return null;
  return (
    ASTRALINK_BOOKSTORE_CATALOG.find(
      (b) => b.id.toLowerCase() === normalized || b.slug.toLowerCase() === normalized,
    ) ?? null
  );
}

export function calculateBookOrderBreakdown(
  bookId: string,
  edition: BookEdition = 'paperback',
  rawQuantity = 1,
): BookOrderBreakdown | null {
  const book = findBookstoreTitleById(bookId);
  if (!book) return null;

  const quantity = Math.min(50, Math.max(1, Math.floor(Number.isFinite(rawQuantity) ? rawQuantity : 1)));
  const unitPrice = edition === 'ebook' ? book.ebookPrice : book.paperbackPrice;
  const baseAmount = Number((unitPrice * quantity).toFixed(2));
  const gstRatePercent = edition === 'ebook' ? EBOOK_GST_RATE : PRINTED_BOOK_GST_RATE;
  const gstAmount = Number(((baseAmount * gstRatePercent) / 100).toFixed(2));
  const totalAmount = Number((baseAmount + gstAmount).toFixed(2));

  return {
    book,
    edition,
    formatLabel: edition === 'ebook' ? 'eBook (Digital Edition)' : 'Paperback (Print Edition)',
    quantity,
    unitPrice,
    baseAmount,
    gstRatePercent,
    gstAmount,
    totalAmount,
    totalAmountFixed: totalAmount.toFixed(2),
    hsnOrSac: edition === 'ebook' ? EBOOK_SAC : PRINTED_BOOK_HSN,
    currency: 'INR',
  };
}
