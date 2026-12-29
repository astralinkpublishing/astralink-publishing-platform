// Structured publishing agreement workflow with 14 official Jaipur Astralink clauses,
// dual digital signatures, Govt ID verification, 48-hour auto-expiry, anti-tamper audit, and IT Act 10A certificates.
import type { Project } from '../projects/projectModel';

export const agreementStates = {
  draft_link_created: 'Draft',
  submitted_by_author: 'Awaiting publisher',
  approved_by_admin: 'Awaiting author signature',
  signed_and_executed: 'Executed',
  cancelled: 'Cancelled',
} as const;

export type AgreementStatus = keyof typeof agreementStates;

export type RightsType = 'non_exclusive' | 'exclusive';

export const rightsLabels: Record<RightsType, string> = {
  non_exclusive: 'Non-exclusive publishing rights (author retains copyright)',
  exclusive: 'Exclusive print & digital publishing rights (term-bound)',
};

export const AGREEMENT_AUTO_EXPIRE_HOURS = 48;

export const PUBLISHING_TEAM_CONTACT = {
  publisherName: 'Astralink Publishing',
  cityState: 'Jaipur, Rajasthan, India',
  phoneDisplay: '+91 93514 82475',
  whatsappDigits: '919351482475',
  email: 'astralinkpublishing@gmail.com',
} as const;

export const GOVT_ID_OPTIONS = [
  'Aadhaar Card',
  'PAN Card',
  'Voter ID (EPIC Card)',
  'Passport',
  'Driving License',
  'Central / State Govt. Employee ID',
  'Ration Card / National Identity Card',
  'Bank / Post Office Photo Passbook',
  'University / Educational Institution ID',
  'Senior Citizen / Defense / Ex-Servicemen ID',
  'Other (Specify Any ID)',
] as const;

import { AGREEMENT_PREAMBLE_TEXT, DEFAULT_AGREEMENT_CLAUSES, type AgreementClauseSection } from './standardPublishingTerms.ts';
export { AGREEMENT_PREAMBLE_TEXT, DEFAULT_AGREEMENT_CLAUSES, type AgreementClauseSection } from './standardPublishingTerms.ts';

export function createDefaultAdminSignatureSvg(
  signatoryName = 'Authorized Signatory',
  designation = 'Astralink Publishing, Jaipur',
): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="110" viewBox="0 0 380 110">
  <rect x="2" y="2" width="376" height="106" rx="6" fill="#FFFFFF" stroke="#14213D" stroke-width="1.5" stroke-dasharray="4 3"/>
  <circle cx="48" cy="55" r="32" fill="none" stroke="#14213D" stroke-width="2"/>
  <circle cx="48" cy="55" r="26" fill="none" stroke="#CE6C2F" stroke-width="1.2"/>
  <text x="48" y="51" font-family="Georgia, serif" font-size="9" font-weight="bold" fill="#14213D" text-anchor="middle">ASTRALINK</text>
  <text x="48" y="63" font-family="Helvetica, sans-serif" font-size="6.5" fill="#CE6C2F" text-anchor="middle">PUBLISHING</text>
  <text x="100" y="46" font-family="Georgia, serif" font-style="italic" font-size="22" fill="#14213D">${esc(signatoryName.slice(0, 28))}</text>
  <line x1="100" y1="56" x2="352" y2="56" stroke="#CE6C2F" stroke-width="1.2"/>
  <text x="100" y="73" font-family="Helvetica, sans-serif" font-size="10.5" font-weight="bold" fill="#14213D">${esc(designation.slice(0, 42))}</text>
  <text x="100" y="89" font-family="Helvetica, sans-serif" font-size="9" fill="#53647C">Digitally Verified Publisher Seal · Jaipur, Rajasthan</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export type PublisherAgreementSettings = {
  publisherLogoDataUrl?: string;
  registrationNumber?: string;
  annexureRawText?: string;
  nextAuthorSequence?: number;
  registeredAddress?: string;
  gstin?: string;
  publisherEmail?: string;
  publisherPhone?: string;
  publisherWebsite?: string;
  jurisdiction?: string;
  publisherContact?: string;
  publisherName: string;
  publisherTagline: string;
  signatoryName: string;
  signatoryDesignation: string;
  adminSignatureDataUrl: string;
  defaultTermsSections: AgreementClauseSection[];
  defaultTermsVersion?: number;
  updatedAt?: string;
};

export const DEFAULT_AGREEMENT_SETTINGS: PublisherAgreementSettings = {
  publisherName: 'Astralink Publishing',
  registeredAddress: 'Jaipur, Rajasthan, India',
  gstin: '',
  publisherEmail: PUBLISHING_TEAM_CONTACT.email,
  publisherPhone: PUBLISHING_TEAM_CONTACT.phoneDisplay,
  publisherWebsite: 'astralink.in',
  jurisdiction: 'Jaipur, Rajasthan',
  publisherContact: `${PUBLISHING_TEAM_CONTACT.email} · ${PUBLISHING_TEAM_CONTACT.phoneDisplay}`,
  publisherTagline: 'Jaipur, Rajasthan, India · Guided Self-Publishing & Distribution',
  signatoryName: 'Astralink Publishing Desk',
  signatoryDesignation: 'Authorized Signatory · Astralink Publishing',
  adminSignatureDataUrl: createDefaultAdminSignatureSvg(
    'Astralink Publishing',
    'Authorized Signatory · Jaipur',
  ),
  defaultTermsSections: DEFAULT_AGREEMENT_CLAUSES.map((c) => ({ ...c })),
  defaultTermsVersion: 1,
};

/**
 * Flatten structured Annexure B clauses into a single clean text block for editing.
 */
export function resolveMasterAnnexureText(settings?: Partial<PublisherAgreementSettings>): string {
  if (settings?.annexureRawText && settings.annexureRawText.trim()) {
    return settings.annexureRawText.trim();
  }
  const sections = settings?.defaultTermsSections ?? DEFAULT_AGREEMENT_CLAUSES;
  return clausesToAnnexureBText(sections);
}

export function clausesToAnnexureBText(clauses: readonly AgreementClauseSection[]): string {
  return clauses
    .map((c) => {
      const heading = (c.heading ?? '').trim();
      const body = (c.body ?? '').trim();
      if (!heading) return body;
      if (!body) return heading;
      return `${heading}\n${body}`;
    })
    .filter(Boolean)
    .join('\n\n');
}

function splitChunkedBody(text: string, maxLen = 1580): string[] {
  const clean = text.trim();
  if (clean.length <= maxLen) return [clean];
  const chunks: string[] = [];
  let remaining = clean;
  while (remaining.length > maxLen) {
    let splitAt = remaining.lastIndexOf('\n', maxLen);
    if (splitAt < maxLen * 0.5) splitAt = remaining.lastIndexOf('. ', maxLen);
    if (splitAt < maxLen * 0.5) splitAt = remaining.lastIndexOf(' ', maxLen);
    if (splitAt <= 0) splitAt = maxLen;
    chunks.push(remaining.slice(0, splitAt + 1).trim());
    remaining = remaining.slice(splitAt + 1).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

/**
 * Parse a single free-form Annexure B text box into bounded AgreementClauseSection[]
 * compatible with Firestore rules (<= 30 sections, heading <= 160, body <= 1600) and versioning.
 */
export function parseAnnexureBTextToClauses(rawText: string): AgreementClauseSection[] {
  const normalized = rawText.replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    throw Error('Enter Annexure B standard terms before saving.');
  }
  if (/\[REVIEW:/i.test(normalized)) {
    throw Error('Resolve all [REVIEW: ...] placeholders before saving Annexure B.');
  }

  const blocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const sections: AgreementClauseSection[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;

    let heading = '';
    let body = '';
    if (lines.length >= 2 && lines[0].length <= 160) {
      heading = lines[0];
      body = lines.slice(1).join('\n');
    } else {
      const single = lines.join('\n');
      const colonMatch = single.match(/^(\d{1,2}[.)]\s+[^:\n]{2,100}|[A-Za-z][^:\n]{2,80}):\s+([\s\S]+)$/);
      if (colonMatch) {
        heading = colonMatch[1].trim().slice(0, 160);
        body = colonMatch[2].trim();
      } else {
        heading = `${sections.length + 1}. Publishing Condition`;
        body = single;
      }
    }

    const bodyChunks = splitChunkedBody(body, 1580);
    bodyChunks.forEach((chunk, idx) => {
      const n = sections.length + 1;
      sections.push({
        id: `clause-${n}`,
        heading: (idx === 0 ? heading : `${heading} (cont.)`).slice(0, 160),
        body: chunk.slice(0, 1600),
      });
    });
  }

  if (sections.length === 0) {
    throw Error('Enter Annexure B standard terms before saving.');
  }
  if (sections.length > 30) {
    throw Error('Annexure B cannot exceed 30 sections. Combine shorter paragraphs into numbered points.');
  }
  return sanitizeClauseSections(sections);
}

export function resolvePublisherContactSummary(settings: Partial<PublisherAgreementSettings>): string {
  const parts = [
    settings.publisherEmail?.trim(),
    settings.publisherPhone?.trim(),
  ].filter(Boolean);
  if (parts.length > 0) return parts.join(' · ');
  return settings.publisherContact?.trim() || `${PUBLISHING_TEAM_CONTACT.email} · ${PUBLISHING_TEAM_CONTACT.phoneDisplay}`;
}

export const PLAN_CUSTOMIZATION_PLACEHOLDER =
  'Let us know if you would like any changes or additions to your publishing plan.';

export const AGREEMENT_CUSTOMIZATION_PLACEHOLDER =
  'Share any changes or special terms you would like us to consider.';

export type AgreementFolder = 'requests' | 'in_progress' | 'completed' | 'archived';

export type AgreementCommentThreadKey = 'plan' | 'agreement';

export type AgreementCommentEntry = {
  id: string;
  authorRole: 'author' | 'publisher';
  authorName: string;
  body: string;
  at: string;
  kind: 'comment' | 'reply' | 'consultation_summary' | 'mutually_agreed_note';
  channel?: 'Portal' | 'Phone' | 'WhatsApp' | 'Email';
  revision?: number;
};

export type AuthoritativePlanSpec = {
  id: 'Infinity' | 'Elite';
  planName: 'Infinity' | 'Elite';
  basePriceInr: number;
  priceLabel: string;
  includedServices: readonly string[];
  deliverables: readonly string[];
  royaltyPrintPct: number;
  royaltyEbookPct: number;
  includedAuthorCopies: number;
  royaltyTerms: string;
  publishingTimeline: string;
  packageConditions: string;
};

export const AUTHORITATIVE_PUBLISHING_PLANS: readonly AuthoritativePlanSpec[] = [
  {
    id: 'Infinity',
    planName: 'Infinity',
    basePriceInr: 18500,
    priceLabel: '₹18,500',
    includedServices: [
      'Manuscript formatting & interior typesetting',
      'Custom front & full print cover design',
      'Indian ISBN registration (Paperback + eBook)',
      'Amazon, Flipkart & Astralink Bookstore distribution',
    ],
    deliverables: [
      'Paperback edition',
      'eBook edition',
      '10 complimentary copies',
      'Monthly royalty reports',
    ],
    royaltyPrintPct: 100,
    royaltyEbookPct: 100,
    includedAuthorCopies: 10,
    royaltyTerms: '100% net profit royalty (MRP minus print & channel fee)',
    publishingTimeline: '30–40 working days',
    packageConditions:
      'Non-exclusive publishing rights. Author retains 100% copyright. Production begins after agreement execution and applicable schedule milestones.',
  },
  {
    id: 'Elite',
    planName: 'Elite',
    basePriceInr: 34500,
    priceLabel: '₹34,500',
    includedServices: [
      'Developmental review & copy-editing',
      'Bespoke cover design + hardcover jacket option',
      'Indian ISBN registration (Paperback, Hardcover, eBook)',
      'National + international POD distribution & launch kit',
    ],
    deliverables: [
      'Paperback edition',
      'Hardcover edition',
      'eBook edition',
      '25 complimentary copies',
    ],
    royaltyPrintPct: 100,
    royaltyEbookPct: 100,
    includedAuthorCopies: 25,
    royaltyTerms: '100% net profit royalty across print & digital channels',
    publishingTimeline: '45–55 working days',
    packageConditions:
      'Non-exclusive publishing rights across print and digital formats. Author retains 100% copyright. Includes priority editorial and launch support.',
  },
] as const;

export function getAuthoritativePlan(planNameOrId?: string | null): AuthoritativePlanSpec {
  const normalized = String(planNameOrId ?? '').trim().toLowerCase();
  return (
    AUTHORITATIVE_PUBLISHING_PLANS.find(
      (plan) => plan.id.toLowerCase() === normalized || plan.planName.toLowerCase() === normalized,
    ) ?? AUTHORITATIVE_PUBLISHING_PLANS[0]
  );
}

export type AgreementTerms = {
  templateName: string;
  royaltyPrintPct: number;
  royaltyEbookPct: number;
  authorCopiesIncluded: number;
  rightsType: RightsType;
  territory: string;
  termYears: number;
  deliverables: string[];
  specialClauses: string;
};

export type AgreementAuthorDetails = {
  fullName: string;
  penName?: string;
  phone?: string;
  address?: string;
  language?: string;
  genre?: string;
  selectedPlan?: string;
};

export type AgreementEditAudit = {
  reason: string;
  unlockedAt: string;
  unlockedBy: 'Admin' | 'Author';
};

export type AgreementExecution = {
  authorSignerName: string;
  authorSignerEmail: string;
  authorSignedAt: string;
  authorConsent: boolean;
  publisherSignerName: string;
  publisherApprovedAt: string;
  verificationCode: string;
  publisherSignatoryDesignation?: string;
  publisherSignatureDataUrl?: string;
  govtIdType?: string;
  govtIdNumber?: string;
  authorSignatureDataUrl?: string;
  certificateHash?: string;
};

export type AgreementEvent = {
  action: string;
  at: string;
  actor?: 'Publisher' | 'Author';
  note?: string;
};

export type DemoAgreement = {
  id: string;
  projectId: string;
  authorId: string;
  bookId: string;
  authorEmail?: string;
  snapshot: {
    title: string;
    plan: string;
    scope: string;
    revision: number;
    capturedAt: string;
    terms?: AgreementTerms;
  };
  status: AgreementStatus;
  invitation: {
    issuedAt: string;
    expiresAt: string;
    revoked: boolean;
    days?: number;
  } | null;
  execution?: AgreementExecution | null;
  events: AgreementEvent[];
  termsSections?: AgreementClauseSection[];
  allowAuthorPlanSelection?: boolean;
  planPrice?: string;
  royaltyRateLabel?: string;
  paymentScheduleNote?: string;
  authorDetails?: AgreementAuthorDetails;
  authorSuggestedPoints?: string;
  approvedAddendumPoints?: string;
  adminReviewNotes?: string;
  linkDeactivated?: boolean;
  linkDeactivatedAt?: string;
  linkReactivatedAt?: string;
  editAudit?: AgreementEditAudit;
  agreedTotalInr?: number;
  includedServices?: string[];
  publishingTimeline?: string;
  packageConditions?: string;
  signatureOrder?: 'publisher_first' | 'author_first';
  defaultTermsVersionApplied?: number;
  planCustomizationThread?: AgreementCommentEntry[];
  agreementCustomizationThread?: AgreementCommentEntry[];
};

export type AgreementState = DemoAgreement[];

export type AgreementTemplatePreset = {
  id: string;
  name: string;
  planMatch?: 'Infinity' | 'Elite';
  defaultScope: string;
  defaultPrice?: string;
  terms: AgreementTerms;
};

export const agreementTemplates: readonly AgreementTemplatePreset[] = [
  {
    id: 'infinity_standard',
    name: 'Infinity Publishing Agreement',
    planMatch: 'Infinity',
    defaultPrice: '₹18,500',
    defaultScope:
      'Complete guided publishing under the Astralink Infinity plan including manuscript formatting, interior typesetting, custom front & full print cover design, Indian ISBN registration (Paperback + eBook), and distribution across Amazon, Flipkart & Astralink Bookstore.',
    terms: {
      templateName: 'Infinity Publishing Agreement',
      royaltyPrintPct: 100,
      royaltyEbookPct: 100,
      authorCopiesIncluded: 10,
      rightsType: 'non_exclusive',
      territory: 'Worldwide (Print & Digital)',
      termYears: 5,
      deliverables: [
        'Paperback edition',
        'eBook edition',
        '10 complimentary copies',
        'Monthly royalty reports',
      ],
      specialClauses:
        'Author retains 100% copyright of the work. Royalty statements are published monthly based on net sales proceeds settled by distribution partners.',
    },
  },
  {
    id: 'elite_standard',
    name: 'Elite Publishing Agreement',
    planMatch: 'Elite',
    defaultPrice: '₹34,500',
    defaultScope:
      'Comprehensive Astralink Elite publishing services covering developmental review & copy-editing, bespoke cover design with hardcover jacket option, Indian ISBN registration (Paperback, Hardcover, eBook), national + international POD distribution, and launch kit.',
    terms: {
      templateName: 'Elite Publishing Agreement',
      royaltyPrintPct: 100,
      royaltyEbookPct: 100,
      authorCopiesIncluded: 25,
      rightsType: 'non_exclusive',
      territory: 'Worldwide (Print & Digital)',
      termYears: 5,
      deliverables: [
        'Paperback edition',
        'Hardcover edition',
        'eBook edition',
        '25 complimentary copies',
      ],
      specialClauses:
        'Author retains 100% copyright of the manuscript and artwork concepts supplied. Either party may request a mutual addendum prior to final print lock.',
    },
  },
  {
    id: 'digital_first',
    name: 'Digital & Ebook First Agreement',
    defaultPrice: 'INR 9,999',
    defaultScope:
      'Digital-first publishing package covering manuscript formatting, ebook cover adaptation, EPUB/Kindle conversion, ISBN/eISBN registration, and distribution across major ebook storefronts.',
    terms: {
      templateName: 'Digital & Ebook First Agreement',
      royaltyPrintPct: 80,
      royaltyEbookPct: 100,
      authorCopiesIncluded: 0,
      rightsType: 'non_exclusive',
      territory: 'Worldwide (Digital)',
      termYears: 3,
      deliverables: [
        'Proofreading & digital manuscript cleanup',
        'Ebook cover design',
        'Reflowable EPUB & Kindle formatting',
        'Digital ISBN registration & storefront metadata',
      ],
      specialClauses:
        'Print-on-demand edition may be added later via a written addendum without terminating digital distribution.',
    },
  },
];

export function defaultTermsForPlan(plan: string): AgreementTerms {
  const match = agreementTemplates.find((t) => t.planMatch === plan) ?? agreementTemplates[0];
  return {
    ...match.terms,
    deliverables: [...match.terms.deliverables],
  };
}

export function resolveTerms(a: DemoAgreement): AgreementTerms {
  if (a.snapshot.terms) {
    return a.snapshot.terms;
  }
  return defaultTermsForPlan(a.snapshot.plan);
}

export function resolveAgreementClauses(
  a: DemoAgreement,
  settings?: PublisherAgreementSettings,
): AgreementClauseSection[] {
  if (a.termsSections && a.termsSections.length > 0) {
    return a.termsSections;
  }
  if (settings?.defaultTermsSections && settings.defaultTermsSections.length > 0) {
    return settings.defaultTermsSections;
  }
  return DEFAULT_AGREEMENT_CLAUSES.map((c) => ({ ...c }));
}

export const createDemoAgreements = (): AgreementState => [];

export const createStarterDemoAgreements = (): AgreementState => [
  {
    id: 'DEMO-P02-AG01',
    projectId: 'DEMO-P02',
    authorId: 'DEMO-A02',
    bookId: 'DEMO-T02',
    authorEmail: 'author.b@astralink-demo.in',
    snapshot: {
      title: 'Pages of Tomorrow',
      plan: 'Infinity',
      scope: agreementTemplates[0].defaultScope,
      revision: 1,
      capturedAt: '2026-11-15T10:00:00.000Z',
      terms: { ...agreementTemplates[0].terms, deliverables: [...agreementTemplates[0].terms.deliverables] },
    },
    status: 'signed_and_executed',
    invitation: null,
    termsSections: DEFAULT_AGREEMENT_CLAUSES.map((c) => ({ ...c })),
    planPrice: 'INR 19,999',
    royaltyRateLabel: '100% Net Profit',
    paymentScheduleNote: '50% at signing · 50% prior to final print release',
    authorDetails: {
      fullName: 'Sample author B',
      phone: '+91 98765 00002',
      address: 'Bengaluru, Karnataka',
      language: 'English',
      genre: 'Non-Fiction',
      selectedPlan: 'Infinity',
    },
    execution: {
      authorSignerName: 'Sample author B',
      authorSignerEmail: 'author.b@astralink-demo.in',
      authorSignedAt: '2026-11-18T14:10:00.000Z',
      authorConsent: true,
      publisherSignerName: 'Astralink Publishing Desk',
      publisherSignatoryDesignation: 'Authorized Signatory · Astralink Publishing',
      publisherSignatureDataUrl: DEFAULT_AGREEMENT_SETTINGS.adminSignatureDataUrl,
      publisherApprovedAt: '2026-11-17T11:30:00.000Z',
      verificationCode: 'AST-8F4C-29E1',
      certificateHash: 'AST-CERT-8F4C-29E1',
      govtIdType: 'PAN Card',
      govtIdNumber: 'ABCDE1234F',
    },
    events: [
      { action: 'Agreement draft created (Infinity Publishing Agreement)', at: '2026-11-15T10:00:00.000Z', actor: 'Publisher' },
      { action: 'Author invitation window issued (14 days)', at: '2026-11-15T11:00:00.000Z', actor: 'Publisher' },
      { action: 'Author confirmed draft terms in Author Portal', at: '2026-11-16T15:20:00.000Z', actor: 'Author', note: 'Royalty split and deliverables verified.' },
      { action: 'Publisher approved agreement for signature', at: '2026-11-17T11:30:00.000Z', actor: 'Publisher', note: 'Approved by Astralink Publishing Desk' },
      { action: 'Agreement digitally signed and executed by Sample author B', at: '2026-11-18T14:10:00.000Z', actor: 'Author', note: 'Certificate AST-CERT-8F4C-29E1' },
    ],
  },
  {
    id: 'DEMO-P03-AG01',
    projectId: 'DEMO-P03',
    authorId: 'DEMO-A01',
    bookId: 'DEMO-T03',
    authorEmail: 'author.a@astralink-demo.in',
    snapshot: {
      title: 'Little Discoveries',
      plan: 'Elite',
      scope: agreementTemplates[1].defaultScope,
      revision: 1,
      capturedAt: '2026-11-28T10:00:00.000Z',
      terms: { ...agreementTemplates[1].terms, deliverables: [...agreementTemplates[1].terms.deliverables] },
    },
    status: 'approved_by_admin',
    invitation: {
      issuedAt: '2026-11-29T09:00:00.000Z',
      expiresAt: '2027-01-15T09:00:00.000Z',
      revoked: false,
      days: 47,
    },
    termsSections: DEFAULT_AGREEMENT_CLAUSES.map((c) => ({ ...c })),
    planPrice: 'INR 34,999',
    royaltyRateLabel: '100% Net Profit',
    paymentScheduleNote: '50% upon execution · 50% on proof approval',
    authorDetails: {
      fullName: 'Sample author A',
      phone: '+91 98765 00001',
      address: 'Jaipur, Rajasthan',
      language: 'English',
      genre: 'Children',
      selectedPlan: 'Elite',
    },
    execution: {
      authorSignerName: '',
      authorSignerEmail: 'author.a@astralink-demo.in',
      authorSignedAt: '',
      authorConsent: false,
      publisherSignerName: 'Astralink Publishing Desk',
      publisherSignatoryDesignation: 'Authorized Signatory · Astralink Publishing',
      publisherSignatureDataUrl: DEFAULT_AGREEMENT_SETTINGS.adminSignatureDataUrl,
      publisherApprovedAt: '2026-11-30T11:30:00.000Z',
      verificationCode: '',
    },
    events: [
      { action: 'Agreement draft created (Elite Guided Publishing Agreement)', at: '2026-11-28T10:00:00.000Z', actor: 'Publisher' },
      { action: 'Author invitation window issued (47 days)', at: '2026-11-29T09:00:00.000Z', actor: 'Publisher' },
      { action: 'Author confirmed draft terms in Author Portal', at: '2026-11-29T16:20:00.000Z', actor: 'Author', note: 'Terms reviewed and confirmed.' },
      { action: 'Publisher approved agreement for signature', at: '2026-11-30T11:30:00.000Z', actor: 'Publisher', note: 'Approved by Astralink Publishing Desk' },
    ],
  },
];

function activeProject(project: Project) {
  if (project.state !== 'active' || project.publishedDemo) {
    throw Error('Only active projects can start or advance an agreement.');
  }
}

function scopeText(s: string) {
  const v = s.trim();
  if (!v || v.length > 1500) {
    throw Error('Enter a service scope between 1 and 1500 characters.');
  }
  return v;
}

function cleanText(s: string, min: number, max: number, label: string) {
  const v = s.trim();
  if (v.length < min || v.length > max) {
    throw Error(`${label} must be between ${min} and ${max} characters.`);
  }
  return v;
}

function cleanEmail(email?: string): string | undefined {
  if (!email) return undefined;
  const v = email.trim().toLowerCase();
  if (!v) return undefined;
  if (v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
    throw Error('Enter a valid email address.');
  }
  return v;
}

function time(at: string) {
  const n = Date.parse(at);
  if (!Number.isFinite(n)) throw Error('Invalid event time.');
  return n;
}

export function sanitizeClauseSections(sections: AgreementClauseSection[]): AgreementClauseSection[] {
  const cleaned = sections
    .map((c, idx) => ({
      id: (c.id || `clause-${idx + 1}`).trim().slice(0, 40),
      heading: (c.heading || '').trim().slice(0, 160),
      body: (c.body || '').trim().slice(0, 1600),
    }))
    .filter((c) => c.heading.length > 0 && c.body.length > 0)
    .slice(0, 30);
  if (cleaned.length === 0) {
    throw Error('Include at least one agreement clause.');
  }
  return cleaned;
}

export function sanitizeTerms(input?: AgreementTerms, fallbackPlan = 'Infinity'): AgreementTerms {
  if (!input) return defaultTermsForPlan(fallbackPlan);
  const templateName = cleanText(input.templateName || 'Custom Agreement', 1, 100, 'Template name');
  const territory = cleanText(input.territory || 'Worldwide', 1, 100, 'Territory');
  const specialClauses = (input.specialClauses ?? '').trim();
  if (specialClauses.length > 1500) {
    throw Error('Special clauses cannot exceed 1500 characters.');
  }
  const royaltyPrintPct = Math.round(Number(input.royaltyPrintPct));
  const royaltyEbookPct = Math.round(Number(input.royaltyEbookPct));
  const authorCopiesIncluded = Math.round(Number(input.authorCopiesIncluded));
  const termYears = Math.round(Number(input.termYears));
  if (!Number.isFinite(royaltyPrintPct) || royaltyPrintPct < 0 || royaltyPrintPct > 100) {
    throw Error('Print royalty percentage must be between 0 and 100.');
  }
  if (!Number.isFinite(royaltyEbookPct) || royaltyEbookPct < 0 || royaltyEbookPct > 100) {
    throw Error('Ebook royalty percentage must be between 0 and 100.');
  }
  if (!Number.isFinite(authorCopiesIncluded) || authorCopiesIncluded < 0 || authorCopiesIncluded > 1000) {
    throw Error('Included author copies must be between 0 and 1000.');
  }
  if (!Number.isFinite(termYears) || termYears < 1 || termYears > 50) {
    throw Error('Agreement term must be between 1 and 50 years.');
  }
  const rightsType: RightsType = input.rightsType === 'exclusive' ? 'exclusive' : 'non_exclusive';
  const deliverables = (Array.isArray(input.deliverables) ? input.deliverables : [])
    .map((d) => String(d).trim())
    .filter((d) => d.length > 0 && d.length <= 160)
    .slice(0, 20);
  if (deliverables.length === 0) {
    throw Error('Include at least one publishing deliverable.');
  }
  return {
    templateName,
    royaltyPrintPct,
    royaltyEbookPct,
    authorCopiesIncluded,
    rightsType,
    territory,
    termYears,
    deliverables,
    specialClauses,
  };
}

export function computeVerificationCode(
  a: Pick<DemoAgreement, 'id' | 'projectId' | 'authorId' | 'snapshot'>,
  signerName: string,
  signedAt: string,
): string {
  const terms = a.snapshot.terms;
  const payload = [
    a.id,
    a.projectId,
    a.authorId,
    a.snapshot.title,
    a.snapshot.plan,
    String(a.snapshot.revision),
    a.snapshot.scope,
    terms ? `${terms.royaltyPrintPct}/${terms.royaltyEbookPct}/${terms.authorCopiesIncluded}/${terms.rightsType}/${terms.termYears}` : 'legacy',
    signerName.trim().toUpperCase(),
    signedAt,
  ].join('|');

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + ((h1 << 5) >>> 0);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  const partA = h1.toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
  const partB = h2.toString(16).toUpperCase().padStart(8, '0').slice(0, 4);
  return `AST-${partA}-${partB}`;
}

export function generateDigitalCertificateHash(
  a: Pick<DemoAgreement, 'id' | 'projectId' | 'authorId' | 'snapshot'>,
  signerName: string,
  govtIdNumber: string,
  signedAt: string,
): string {
  const code = computeVerificationCode(a, `${signerName}|${govtIdNumber.trim().toUpperCase()}`, signedAt);
  return code.replace(/^AST-/, 'AST-CERT-');
}

export type AgreementUrlAccessResult = {
  isAccessible: boolean;
  reason: 'active' | 'manually_deactivated' | 'auto_expired_48h';
  hoursSinceExecution?: number;
  expiresAt?: string;
};

export function evaluateAgreementUrlAccess(
  agreement: DemoAgreement,
  nowMs = Date.now(),
): AgreementUrlAccessResult {
  if (agreement.linkDeactivated) {
    return { isAccessible: false, reason: 'manually_deactivated' };
  }
  if (agreement.status === 'signed_and_executed' && agreement.execution?.authorSignedAt) {
    const baseIso = agreement.linkReactivatedAt || agreement.execution.authorSignedAt;
    const baseMs = Date.parse(baseIso);
    if (Number.isFinite(baseMs)) {
      const elapsedHours = (nowMs - baseMs) / (1000 * 60 * 60);
      const expiresAt = new Date(baseMs + AGREEMENT_AUTO_EXPIRE_HOURS * 60 * 60 * 1000).toISOString();
      if (elapsedHours >= AGREEMENT_AUTO_EXPIRE_HOURS) {
        return {
          isAccessible: false,
          reason: 'auto_expired_48h',
          hoursSinceExecution: Math.floor(elapsedHours),
          expiresAt,
        };
      }
      return {
        isAccessible: true,
        reason: 'active',
        hoursSinceExecution: Math.max(0, Math.floor(elapsedHours)),
        expiresAt,
      };
    }
  }
  return { isAccessible: true, reason: 'active' };
}

export function buildAgreementWhatsappHref(
  agreement: DemoAgreement,
  authorName: string,
  portalUrl: string,
  phone?: string,
): string {
  const cleanDigits = (phone || '').replace(/[^\d]/g, '');
  const waNumber = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
  const bookTitle = agreement.snapshot.title;

  let text: string;
  if (agreement.status === 'approved_by_admin') {
    text = `Hello ${authorName}, great news from Astralink Publishing! Your Publishing Agreement (${agreement.id}) for "${bookTitle}" has been approved and digitally counter-signed by our Publisher. Please open your Author Portal (${portalUrl}) to verify your Govt. ID, apply your digital signature, and download your official executed PDF.`;
  } else if (agreement.status === 'signed_and_executed') {
    const cert = agreement.execution?.certificateHash || agreement.execution?.verificationCode || '';
    text = `Hello ${authorName}, your Publishing Agreement (${agreement.id}) for "${bookTitle}" is digitally executed${
      cert ? ` (Certificate: ${cert})` : ''
    }. You can download your bordered A4 PDF copy from your Author Portal: ${portalUrl}`;
  } else {
    text = `Hello ${authorName}, your Publishing Agreement draft (${agreement.id}) for "${bookTitle}" is ready for review at Astralink Publishing. Please open your Author Portal (${portalUrl}) to verify your details, review all 14 clauses & deliverables, and submit for Publisher approval.`;
  }

  return waNumber
    ? `https://wa.me/${waNumber}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function currentAgreement(state: AgreementState, projectId: string) {
  return state.filter((a) => a.projectId === projectId && a.status !== 'cancelled').at(-1);
}

export function addAgreement(
  state: AgreementState,
  p: Project,
  scope: string,
  at: string,
  options?: {
    terms?: AgreementTerms;
    authorEmail?: string;
    termsSections?: AgreementClauseSection[];
    allowAuthorPlanSelection?: boolean;
    planPrice?: string;
    royaltyRateLabel?: string;
    paymentScheduleNote?: string;
  },
): AgreementState {
  activeProject(p);
  time(at);
  if (currentAgreement(state, p.id)) {
    throw Error('This project already has an active or executed agreement.');
  }
  const n = state.filter((a) => a.projectId === p.id).length + 1;
  const terms = options?.terms ? sanitizeTerms(options.terms, p.plan.name) : defaultTermsForPlan(p.plan.name);
  const authorEmail = cleanEmail(options?.authorEmail);
  const termsSections = options?.termsSections
    ? sanitizeClauseSections(options.termsSections)
    : DEFAULT_AGREEMENT_CLAUSES.map((c) => ({ ...c }));

  const record: DemoAgreement = {
    id: p.id + '-AG' + String(n).padStart(2, '0'),
    projectId: p.id,
    authorId: p.authorId,
    bookId: p.bookId,
    ...(authorEmail ? { authorEmail } : {}),
    snapshot: {
      title: p.title,
      plan: p.plan.name,
      scope: scopeText(scope),
      revision: 1,
      capturedAt: at,
      terms,
    },
    status: 'draft_link_created',
    invitation: null,
    execution: null,
    termsSections,
    allowAuthorPlanSelection: Boolean(options?.allowAuthorPlanSelection),
    ...(options?.planPrice?.trim() ? { planPrice: options.planPrice.trim().slice(0, 60) } : {}),
    ...(options?.royaltyRateLabel?.trim()
      ? { royaltyRateLabel: options.royaltyRateLabel.trim().slice(0, 60) }
      : { royaltyRateLabel: `${terms.royaltyPrintPct}% Net Profit` }),
    ...(options?.paymentScheduleNote?.trim()
      ? { paymentScheduleNote: options.paymentScheduleNote.trim().slice(0, 300) }
      : {}),
    events: [
      {
        action: `Agreement draft created (${terms.templateName})`,
        at,
        actor: 'Publisher',
      },
    ],
  };
  return [...state, record];
}

function update(
  state: AgreementState,
  p: Project,
  id: string,
  at: string,
  event: Omit<AgreementEvent, 'at'>,
  fn: (a: DemoAgreement) => DemoAgreement,
): AgreementState {
  activeProject(p);
  time(at);
  const a = state.find(
    (x) => x.id === id && x.projectId === p.id && x.authorId === p.authorId && x.bookId === p.bookId,
  );
  if (!a || a.status === 'signed_and_executed' || a.status === 'cancelled') {
    throw Error('This agreement is not editable for this project.');
  }
  const next = fn(a);
  const fullEvent: AgreementEvent = {
    action: event.action,
    at,
    ...(event.actor ? { actor: event.actor } : {}),
    ...(event.note ? { note: event.note } : {}),
  };
  return state.map((x) => (x.id === id ? { ...next, events: [...a.events, fullEvent].slice(-100) } : x));
}

export function reviseDraft(
  state: AgreementState,
  p: Project,
  id: string,
  scope: string,
  at: string,
  options?: {
    terms?: AgreementTerms;
    note?: string;
    termsSections?: AgreementClauseSection[];
    allowAuthorPlanSelection?: boolean;
    planPrice?: string;
    royaltyRateLabel?: string;
    paymentScheduleNote?: string;
  },
) {
  const note = options?.note?.trim();
  if (note && note.length > 400) throw Error('Revision note cannot exceed 400 characters.');
  return update(
    state,
    p,
    id,
    at,
    { action: 'Agreement draft revised; previous invitation invalidated', actor: 'Publisher', note: note || undefined },
    (a) => {
      if (a.status !== 'draft_link_created') {
        throw Error('Only a draft can be revised. Request revision or cancel and create a replacement if terms must change.');
      }
      const terms = options?.terms
        ? sanitizeTerms(options.terms, p.plan.name)
        : a.snapshot.terms ?? defaultTermsForPlan(p.plan.name);
      const termsSections = options?.termsSections
        ? sanitizeClauseSections(options.termsSections)
        : a.termsSections;
      return {
        ...a,
        snapshot: {
          ...a.snapshot,
          scope: scopeText(scope),
          revision: a.snapshot.revision + 1,
          capturedAt: at,
          terms,
        },
        ...(termsSections ? { termsSections } : {}),
        ...(options?.allowAuthorPlanSelection !== undefined
          ? { allowAuthorPlanSelection: options.allowAuthorPlanSelection }
          : {}),
        ...(options?.planPrice !== undefined
          ? { planPrice: options.planPrice.trim().slice(0, 60) || undefined }
          : {}),
        ...(options?.royaltyRateLabel !== undefined
          ? { royaltyRateLabel: options.royaltyRateLabel.trim().slice(0, 60) || undefined }
          : {}),
        ...(options?.paymentScheduleNote !== undefined
          ? { paymentScheduleNote: options.paymentScheduleNote.trim().slice(0, 300) || undefined }
          : {}),
        invitation: null,
      };
    },
  );
}

/**
 * Admin review/update of clauses, Schedule B approved addendum, review notes, or Anti-Tamper unlocked amendments.
 */
export function adminUpdateAgreementReview(
  state: AgreementState,
  agreementId: string,
  input: {
    scope?: string;
    terms?: AgreementTerms;
    termsSections?: AgreementClauseSection[];
    planPrice?: string;
    royaltyRateLabel?: string;
    paymentScheduleNote?: string;
    approvedAddendumPoints?: string;
    adminReviewNotes?: string;
    editUnlockReason?: string;
  },
  at: string,
): AgreementState {
  time(at);
  const a = state.find((x) => x.id === agreementId);
  if (!a || a.status === 'cancelled') {
    throw Error('Agreement not found or already cancelled.');
  }
  if (a.status === 'signed_and_executed') {
    throw Error('Executed agreements are immutable. Create a separate signed amendment.');
  }
  const requiresUnlock = a.status === 'approved_by_admin';
  const unlockReason = input.editUnlockReason?.trim() || '';
  if (requiresUnlock && unlockReason.length < 5) {
    throw Error('A revision reason (at least 5 characters) is required to reopen an approved agreement.');
  }

  const nextTerms = input.terms ? sanitizeTerms(input.terms, a.snapshot.plan) : a.snapshot.terms;
  const nextScope = input.scope !== undefined ? scopeText(input.scope) : a.snapshot.scope;
  const nextSections = input.termsSections
    ? sanitizeClauseSections(input.termsSections)
    : a.termsSections;

  const approvedAddendumPoints =
    input.approvedAddendumPoints !== undefined
      ? input.approvedAddendumPoints.trim().slice(0, 2000) || undefined
      : a.approvedAddendumPoints;
  const adminReviewNotes =
    input.adminReviewNotes !== undefined
      ? input.adminReviewNotes.trim().slice(0, 1000) || undefined
      : a.adminReviewNotes;

  const event: AgreementEvent = {
    action: requiresUnlock
      ? 'Approval invalidated; agreement reopened for author review'
      : 'Publisher updated clauses & Schedule B addendum',
    at,
    actor: 'Publisher',
    ...(unlockReason ? { note: `Unlock reason: ${unlockReason}` } : {}),
  };

  return state.map((x) =>
    x.id === agreementId
      ? {
          ...x,
          snapshot: {
            ...x.snapshot,
            scope: nextScope,
            revision: requiresUnlock ? x.snapshot.revision + 1 : x.snapshot.revision,
            capturedAt: requiresUnlock ? at : x.snapshot.capturedAt,
            ...(nextTerms ? { terms: nextTerms } : {}),
          },
          ...(nextSections ? { termsSections: nextSections } : {}),
          ...(input.planPrice !== undefined
            ? { planPrice: input.planPrice.trim().slice(0, 60) || undefined }
            : {}),
          ...(input.royaltyRateLabel !== undefined
            ? { royaltyRateLabel: input.royaltyRateLabel.trim().slice(0, 60) || undefined }
            : {}),
          ...(input.paymentScheduleNote !== undefined
            ? { paymentScheduleNote: input.paymentScheduleNote.trim().slice(0, 300) || undefined }
            : {}),
          approvedAddendumPoints,
          adminReviewNotes,
          ...(requiresUnlock ? { status: 'draft_link_created' as const, invitation: null, execution: null } : {}),
          ...(requiresUnlock
            ? {
                editAudit: {
                  reason: unlockReason.slice(0, 400),
                  unlockedAt: at,
                  unlockedBy: 'Admin' as const,
                },
              }
            : {}),
          events: [...x.events, event].slice(-100),
        }
      : x,
  );
}

/**
 * Step 3 Publisher Approval: applies stored Admin Signature + Schedule B addendum and opens Step 4 for Author E-Sign.
 */
export function adminApproveWithSignature(
  state: AgreementState,
  agreementId: string,
  input: {
    publisherSignerName: string;
    publisherSignatoryDesignation?: string;
    publisherSignatureDataUrl?: string;
    approvedAddendumPoints?: string;
    adminReviewNotes?: string;
    termsSections?: AgreementClauseSection[];
    invitationDays?: number;
  },
  at: string,
): AgreementState {
  time(at);
  const a = state.find((x) => x.id === agreementId);
  if (!a || a.status !== 'submitted_by_author') {
    throw Error('Agreement requires author review before publisher approval.');
  }
  const pubName = cleanText(
    input.publisherSignerName || 'Astralink Publishing Desk',
    2,
    120,
    'Publisher signatory name',
  );
  const pubDesig = (input.publisherSignatoryDesignation || 'Authorized Signatory · Astralink Publishing')
    .trim()
    .slice(0, 140);
  const sigUrl = (input.publisherSignatureDataUrl || DEFAULT_AGREEMENT_SETTINGS.adminSignatureDataUrl).trim();
  if (sigUrl.length > 120000) {
    throw Error('Publisher signature image exceeds size limit (120 KB).');
  }
  const nextSections = input.termsSections
    ? sanitizeClauseSections(input.termsSections)
    : a.termsSections;
  const approvedAddendumPoints =
    input.approvedAddendumPoints !== undefined
      ? input.approvedAddendumPoints.trim().slice(0, 2000) || undefined
      : a.approvedAddendumPoints;
  const adminReviewNotes =
    input.adminReviewNotes !== undefined
      ? input.adminReviewNotes.trim().slice(0, 1000) || undefined
      : a.adminReviewNotes;

  const days = Math.max(1, Math.min(90, Math.round(Number(input.invitationDays || 14))));
  const keepInvite =
    a.invitation && !a.invitation.revoked && Date.parse(a.invitation.expiresAt) > Date.parse(at)
      ? a.invitation
      : {
          issuedAt: at,
          expiresAt: new Date(time(at) + days * 86400000).toISOString(),
          revoked: false,
          days,
        };

  const event: AgreementEvent = {
    action: `Publisher approved & applied official signature (${pubName})`,
    at,
    actor: 'Publisher',
    ...(adminReviewNotes ? { note: adminReviewNotes } : {}),
  };

  return state.map((x) =>
    x.id === agreementId
      ? {
          ...x,
          status: 'approved_by_admin',
          invitation: keepInvite,
          ...(nextSections ? { termsSections: nextSections } : {}),
          approvedAddendumPoints,
          adminReviewNotes,
          linkDeactivated: false,
          execution: {
            authorSignerName: x.execution?.authorSignerName ?? '',
            authorSignerEmail: x.execution?.authorSignerEmail ?? (x.authorEmail ?? ''),
            authorSignedAt: '',
            authorConsent: false,
            publisherSignerName: pubName,
            publisherSignatoryDesignation: pubDesig,
            publisherSignatureDataUrl: sigUrl,
            publisherApprovedAt: at,
            verificationCode: '',
          },
          events: [...x.events, event].slice(-100),
        }
      : x,
  );
}

export function adminToggleAgreementLink(
  state: AgreementState,
  agreementId: string,
  deactivate: boolean,
  at: string,
): AgreementState {
  time(at);
  const a = state.find((x) => x.id === agreementId);
  if (!a) throw Error('Agreement not found.');
  const event: AgreementEvent = {
    action: deactivate
      ? 'Agreement link manually deactivated by Publisher'
      : 'Agreement link reactivated by Publisher (48-hour window refreshed)',
    at,
    actor: 'Publisher',
  };
  return state.map((x) =>
    x.id === agreementId
      ? {
          ...x,
          linkDeactivated: deactivate,
          ...(deactivate ? { linkDeactivatedAt: at } : { linkReactivatedAt: at }),
          events: [...x.events, event].slice(-100),
        }
      : x,
  );
}

export function invitationActive(a: DemoAgreement, at: string) {
  return (
    !!a.invitation &&
    !a.invitation.revoked &&
    !a.linkDeactivated &&
    a.status !== 'cancelled' &&
    a.status !== 'signed_and_executed' &&
    time(at) >= time(a.invitation.issuedAt) &&
    time(at) < time(a.invitation.expiresAt)
  );
}

export function invitationDaysRemaining(a: DemoAgreement, at: string): number {
  if (!invitationActive(a, at) || !a.invitation) return 0;
  const diff = time(a.invitation.expiresAt) - time(at);
  return Math.max(1, Math.ceil(diff / 86400000));
}

export function issueDemoInvitation(state: AgreementState, p: Project, id: string, at: string, days = 14) {
  const windowDays = Math.round(Number(days));
  if (!Number.isFinite(windowDays) || windowDays < 1 || windowDays > 90) {
    throw Error('Invitation validity must be between 1 and 90 days.');
  }
  return update(
    state,
    p,
    id,
    at,
    { action: `Author invitation window issued (${windowDays} days)`, actor: 'Publisher' },
    (a) => ({
      ...a,
      linkDeactivated: false,
      invitation: {
        issuedAt: at,
        expiresAt: new Date(time(at) + windowDays * 86400000).toISOString(),
        revoked: false,
        days: windowDays,
      },
    }),
  );
}

export function revokeDemoInvitation(state: AgreementState, p: Project, id: string, at: string) {
  return update(
    state,
    p,
    id,
    at,
    { action: 'Author invitation revoked', actor: 'Publisher' },
    (a) => {
      if (!a.invitation || a.invitation.revoked) throw Error('No active invitation to revoke.');
      return { ...a, invitation: { ...a.invitation, revoked: true } };
    },
  );
}

export type TransitionAction = 'submit_demo' | 'approve_demo' | 'sign_demo' | 'cancel' | 'request_revision';

export function transitionAgreement(
  state: AgreementState,
  p: Project,
  id: string,
  action: TransitionAction,
  at: string,
  options?: {
    note?: string;
    publisherSignerName?: string;
    authorSignerName?: string;
    authorSignerEmail?: string;
  },
) {
  const labels: Record<TransitionAction, string> = {
    submit_demo: 'Author confirmed draft terms',
    approve_demo: 'Publisher approved agreement for signature',
    sign_demo: 'Agreement signed and executed',
    cancel: 'Agreement cancelled',
    request_revision: 'Returned to draft for revision',
  };
  if (!Object.hasOwn(labels, action)) throw Error('Unknown transition.');
  const note = options?.note?.trim();
  if (note && note.length > 500) throw Error('Note cannot exceed 500 characters.');
  const actor: 'Publisher' | 'Author' =
    action === 'submit_demo' || action === 'sign_demo' ? 'Author' : 'Publisher';

  return update(state, p, id, at, { action: labels[action], actor, note: note || undefined }, (a) => {
    if (action === 'cancel') {
      return { ...a, status: 'cancelled', invitation: null };
    }
    if (action === 'request_revision' && a.status === 'submitted_by_author') {
      return { ...a, status: 'draft_link_created', invitation: null };
    }
    if (action === 'submit_demo' && a.status === 'draft_link_created' && invitationActive(a, at)) {
      return { ...a, status: 'submitted_by_author' };
    }
    if (action === 'approve_demo' && a.status === 'submitted_by_author') {
      const pubName =
        (options?.publisherSignerName ?? 'Astralink Publishing Desk').trim().slice(0, 120) ||
        'Astralink Publishing Desk';
      return {
        ...a,
        status: 'approved_by_admin',
        execution: {
          authorSignerName: a.execution?.authorSignerName ?? '',
          authorSignerEmail: a.execution?.authorSignerEmail ?? (a.authorEmail ?? ''),
          authorSignedAt: '',
          authorConsent: false,
          publisherSignerName: pubName,
          publisherApprovedAt: at,
          verificationCode: '',
        },
      };
    }
    if (action === 'sign_demo' && a.status === 'approved_by_admin' && invitationActive(a, at)) {
      const signerName =
        (options?.authorSignerName ?? 'Authorized Author').trim().slice(0, 120) || 'Authorized Author';
      const signerEmail = (options?.authorSignerEmail ?? a.authorEmail ?? '')
        .trim()
        .toLowerCase()
        .slice(0, 254);
      const publisherSignerName = a.execution?.publisherSignerName || 'Astralink Publishing Desk';
      const publisherApprovedAt = a.execution?.publisherApprovedAt || at;
      const verificationCode = computeVerificationCode(a, signerName, at);
      return {
        ...a,
        status: 'signed_and_executed',
        invitation: null,
        execution: {
          ...a.execution,
          authorSignerName: signerName,
          authorSignerEmail: signerEmail,
          authorSignedAt: at,
          authorConsent: true,
          publisherSignerName,
          publisherApprovedAt,
          verificationCode,
          certificateHash: verificationCode.replace(/^AST-/, 'AST-CERT-'),
        },
      };
    }
    throw Error('Complete the required preceding step and verify the invitation window is active.');
  });
}

/**
 * Author-side self-service action: confirms a draft agreement from the Author Portal.
 */
export function authorSubmitAgreement(
  state: AgreementState,
  agreementId: string,
  authorId: string,
  note: string,
  at: string,
): AgreementState {
  time(at);
  const a = state.find((x) => x.id === agreementId && x.authorId === authorId);
  if (!a) throw Error('Agreement not found for your account.');
  if (a.status !== 'draft_link_created') throw Error('This agreement is not in draft stage.');
  if (!invitationActive(a, at)) throw Error('Your invitation window has expired. Contact Astralink to renew it.');
  const cleanNote = note.trim();
  if (cleanNote.length > 500) throw Error('Review note cannot exceed 500 characters.');
  const event: AgreementEvent = {
    action: 'Author confirmed draft terms in Author Portal',
    at,
    actor: 'Author',
    ...(cleanNote ? { note: cleanNote } : {}),
  };
  return state.map((x) =>
    x.id === agreementId
      ? { ...x, status: 'submitted_by_author', events: [...x.events, event].slice(-100) }
      : x,
  );
}

/**
 * Step 2 Detailed Author Submission: updates Author details, optional plan choice, and optional suggested points.
 * Also supports Author Anti-Tamper Unlock edits while status is 'submitted_by_author'.
 */
export function authorSubmitDetailedAgreement(
  state: AgreementState,
  agreementId: string,
  authorId: string,
  input: {
    authorDetails: AgreementAuthorDetails;
    authorSuggestedPoints?: string;
    editUnlockReason?: string;
  },
  at: string,
): AgreementState {
  time(at);
  const a = state.find((x) => x.id === agreementId && x.authorId === authorId);
  if (!a) throw Error('Agreement not found for your account.');
  const isResubmit = a.status === 'submitted_by_author';
  if (a.status !== 'draft_link_created' && !isResubmit) {
    throw Error('This agreement is no longer in the author review stage.');
  }
  if (!invitationActive(a, at)) {
    throw Error('Your invitation window has expired. Contact Astralink to renew it.');
  }
  const unlockReason = input.editUnlockReason?.trim() || '';
  if (isResubmit && unlockReason.length < 5) {
    throw Error('Please provide a reason (at least 5 characters) to edit your submitted details.');
  }

  const fullName = cleanText(input.authorDetails.fullName, 2, 120, 'Author full legal name');
  const authorDetails: AgreementAuthorDetails = {
    fullName,
    ...(input.authorDetails.penName?.trim()
      ? { penName: input.authorDetails.penName.trim().slice(0, 100) }
      : {}),
    ...(input.authorDetails.phone?.trim()
      ? { phone: input.authorDetails.phone.trim().slice(0, 30) }
      : {}),
    ...(input.authorDetails.address?.trim()
      ? { address: input.authorDetails.address.trim().slice(0, 300) }
      : {}),
    ...(input.authorDetails.language?.trim()
      ? { language: input.authorDetails.language.trim().slice(0, 60) }
      : {}),
    ...(input.authorDetails.genre?.trim()
      ? { genre: input.authorDetails.genre.trim().slice(0, 60) }
      : {}),
    ...(a.allowAuthorPlanSelection && input.authorDetails.selectedPlan?.trim()
      ? { selectedPlan: input.authorDetails.selectedPlan.trim().slice(0, 60) }
      : a.authorDetails?.selectedPlan
        ? { selectedPlan: a.authorDetails.selectedPlan }
        : { selectedPlan: a.snapshot.plan }),
  };

  const suggested = input.authorSuggestedPoints?.trim().slice(0, 1500) || undefined;

  const event: AgreementEvent = {
    action: isResubmit
      ? 'Author updated submitted details under unlock confirmation'
      : 'Author reviewed 14 clauses and submitted details for Publisher approval',
    at,
    actor: 'Author',
    ...(unlockReason
      ? { note: `Edit reason: ${unlockReason}` }
      : suggested
        ? { note: `Suggested addendum: ${suggested.slice(0, 350)}` }
        : {}),
  };

  return state.map((x) =>
    x.id === agreementId
      ? {
          ...x,
          status: 'submitted_by_author',
          authorDetails,
          authorSuggestedPoints: suggested,
          ...(isResubmit
            ? {
                editAudit: {
                  reason: unlockReason.slice(0, 400),
                  unlockedAt: at,
                  unlockedBy: 'Author' as const,
                },
              }
            : {}),
          events: [...x.events, event].slice(-100),
        }
      : x,
  );
}

/**
 * Author-side self-service execution: records legal signer name, consent, timestamp, and integrity verification code.
 */
export function authorSignAgreement(
  state: AgreementState,
  agreementId: string,
  authorId: string,
  input: { signerName: string; signerEmail: string; consent: boolean },
  at: string,
): AgreementState {
  time(at);
  const a = state.find((x) => x.id === agreementId && x.authorId === authorId);
  if (!a) throw Error('Agreement not found for your account.');
  if (a.status !== 'approved_by_admin') throw Error('Agreement must be approved by publisher before signing.');
  if (!invitationActive(a, at)) throw Error('Your signing window has expired. Contact Astralink to renew it.');
  if (!input.consent) throw Error('You must confirm acceptance of all agreement terms before signing.');
  const signerName = cleanText(input.signerName, 2, 120, 'Full legal name');
  const signerEmail = cleanEmail(input.signerEmail) ?? a.authorEmail ?? '';
  const publisherSignerName = a.execution?.publisherSignerName || 'Astralink Publishing Desk';
  const publisherApprovedAt = a.execution?.publisherApprovedAt || at;
  const verificationCode = computeVerificationCode(a, signerName, at);

  const event: AgreementEvent = {
    action: `Agreement digitally signed by ${signerName} (${verificationCode})`,
    at,
    actor: 'Author',
  };
  return state.map((x) =>
    x.id === agreementId
      ? {
          ...x,
          status: 'signed_and_executed',
          invitation: null,
          execution: {
            ...x.execution,
            authorSignerName: signerName,
            authorSignerEmail: signerEmail,
            authorSignedAt: at,
            authorConsent: true,
            publisherSignerName,
            publisherApprovedAt,
            verificationCode,
            certificateHash: verificationCode.replace(/^AST-/, 'AST-CERT-'),
          },
          events: [...x.events, event].slice(-100),
        }
      : x,
  );
}

/**
 * Step 4 Full Digital E-Sign Execution with Govt. ID Proof + Drawn/Uploaded Signature Canvas + IT Act 10A Certificate Hash.
 */
export function authorSignWithIdentityAndCanvas(
  state: AgreementState,
  agreementId: string,
  authorId: string,
  input: {
    signerName: string;
    signerEmail: string;
    govtIdType: string;
    govtIdNumber: string;
    authorSignatureDataUrl: string;
    consent: boolean;
  },
  at: string,
): AgreementState {
  time(at);
  const a = state.find((x) => x.id === agreementId && x.authorId === authorId);
  if (!a) throw Error('Agreement not found for your account.');
  if (a.status !== 'approved_by_admin') {
    throw Error('Agreement must be approved by publisher before final digital signature.');
  }
  if (!invitationActive(a, at)) {
    throw Error('Your signing window has expired. Contact Astralink to renew it.');
  }
  if (!input.consent) {
    throw Error('You must accept the Section 10A legal consent declaration before signing.');
  }

  const signerName = cleanText(input.signerName, 2, 120, 'Full legal name');
  const signerEmail = cleanEmail(input.signerEmail) ?? a.authorEmail ?? '';
  const govtIdType = cleanText(input.govtIdType, 2, 100, 'Identity proof type');
  const govtIdNumber = cleanText(input.govtIdNumber, 3, 60, 'Identity proof number');
  const sigUrl = (input.authorSignatureDataUrl || '').trim();
  if (!sigUrl.startsWith('data:image/')) {
    throw Error('Please draw your signature on the pad or upload a PNG/JPG signature image (≤ 50 KB).');
  }
  if (sigUrl.length > 120000) {
    throw Error('Signature image exceeds maximum size (120 KB). Please clear and sign again.');
  }

  const publisherSignerName = a.execution?.publisherSignerName || 'Astralink Publishing Desk';
  const publisherSignatoryDesignation =
    a.execution?.publisherSignatoryDesignation || 'Authorized Signatory · Astralink Publishing';
  const publisherSignatureDataUrl =
    a.execution?.publisherSignatureDataUrl || DEFAULT_AGREEMENT_SETTINGS.adminSignatureDataUrl;
  const publisherApprovedAt = a.execution?.publisherApprovedAt || at;
  const verificationCode = computeVerificationCode(a, signerName, at);
  const certificateHash = generateDigitalCertificateHash(a, signerName, govtIdNumber, at);

  const event: AgreementEvent = {
    action: `Agreement digitally signed & executed by ${signerName} (${certificateHash})`,
    at,
    actor: 'Author',
    note: `Self-declared ID type: ${govtIdType}`,
  };

  return state.map((x) =>
    x.id === agreementId
      ? {
          ...x,
          status: 'signed_and_executed',
          invitation: null,
          execution: {
            authorSignerName: signerName,
            authorSignerEmail: signerEmail,
            authorSignedAt: at,
            authorConsent: true,
            publisherSignerName,
            publisherSignatoryDesignation,
            publisherSignatureDataUrl,
            publisherApprovedAt,
            verificationCode,
            certificateHash,
            govtIdType,
            govtIdNumber,
            authorSignatureDataUrl: sigUrl,
          },
          events: [...x.events, event].slice(-100),
        }
      : x,
  );
}

export function agreementNext(a: DemoAgreement | undefined, at: string): string {
  if (!a) return 'Prepare agreement';
  if (a.status === 'signed_and_executed') return 'Agreement executed';
  if (a.status === 'cancelled') return 'Prepare replacement agreement';
  if (a.status === 'submitted_by_author') return 'Review & approve with signature';
  if (!invitationActive(a, at)) return 'Issue or renew invitation';
  return a.status === 'draft_link_created' ? 'Waiting for author review' : 'Waiting for author e-sign';
}

export function agreementStepIndex(a: DemoAgreement | undefined): number {
  if (!a || a.status === 'cancelled') return 0;
  if (a.status === 'draft_link_created') return 1;
  if (a.status === 'submitted_by_author') return 2;
  if (a.status === 'approved_by_admin') return 3;
  return 4;
}

export function authorAgreementView(state: AgreementState, authorId: string, projectId: string) {
  return state
    .filter((a) => a.authorId === authorId && a.projectId === projectId && a.status !== 'cancelled')
    .map((a) => ({
      id: a.id,
      projectId: a.projectId,
      title: a.snapshot.title,
      plan: a.snapshot.plan,
      scope: a.snapshot.scope,
      revision: a.snapshot.revision,
      capturedAt: a.snapshot.capturedAt,
      terms: resolveTerms(a),
      statusKey: a.status,
      status: agreementStates[a.status],
      execution: a.execution ?? null,
    }));
}

/**
 * Classify an agreement into one of the three primary folders or Archive.
 * - Requests: newly submitted/initial draft agreements awaiting initial review
 * - In Progress: agreements under review, being revised, publisher-signed, or awaiting author signature
 * - Completed: fully executed agreements
 * - Archived: cancelled, rejected, or historical records
 */
export function classifyAgreementFolder(a: DemoAgreement): AgreementFolder {
  if (a.status === 'cancelled') return 'archived';
  if (a.status === 'signed_and_executed') return 'completed';
  if (a.status === 'submitted_by_author') return 'requests';
  if (a.status === 'draft_link_created' && a.snapshot.revision === 1 && !a.execution?.publisherApprovedAt) {
    return 'requests';
  }
  return 'in_progress';
}

function sanitizeCommentBody(raw: string, label: string): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  if (!cleaned) throw Error(`${label} cannot be empty.`);
  if (cleaned.length > 2000) throw Error(`${label} cannot exceed 2000 characters.`);
  return cleaned;
}

/**
 * Append a contextual comment, publisher reply, or consultation summary to
 * Section 03 (Plan Customization) or Section 04 (Agreement Customization).
 * Comments are strictly non-contractual and never alter executed contract snapshots.
 */
export function addAgreementComment(
  state: AgreementState,
  agreementId: string,
  thread: AgreementCommentThreadKey,
  input: {
    authorRole: 'author' | 'publisher';
    authorName: string;
    body: string;
    kind?: AgreementCommentEntry['kind'];
    channel?: AgreementCommentEntry['channel'];
  },
  at: string,
): AgreementState {
  time(at);
  const current = state.find((x) => x.id === agreementId);
  if (!current) throw Error('Agreement not found.');
  if (current.status === 'cancelled') {
    throw Error('Archived agreements cannot receive new comments.');
  }
  const body = sanitizeCommentBody(input.body, 'Comment');
  const authorName = cleanText(input.authorName || (input.authorRole === 'publisher' ? 'Astralink Publishing' : 'Author'), 1, 120, 'Name');
  const entry: AgreementCommentEntry = {
    id: `CMT-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    authorRole: input.authorRole,
    authorName,
    body,
    at,
    kind: input.kind ?? (input.authorRole === 'publisher' ? 'reply' : 'comment'),
    channel: input.channel ?? 'Portal',
    revision: current.snapshot.revision,
  };
  const threadLabel = thread === 'plan' ? 'Plan Customization' : 'Agreement Customization';
  const event: AgreementEvent = {
    action: `${input.authorRole === 'publisher' ? 'Publisher reply' : 'Author comment'} added in ${threadLabel}`,
    at,
    actor: input.authorRole === 'publisher' ? 'Publisher' : 'Author',
    note: body.slice(0, 140),
  };

  return state.map((x) => {
    if (x.id !== agreementId) return x;
    const nextPlanThread =
      thread === 'plan' ? [...(x.planCustomizationThread ?? []), entry] : x.planCustomizationThread;
    const nextAgreementThread =
      thread === 'agreement'
        ? [...(x.agreementCustomizationThread ?? []), entry]
        : x.agreementCustomizationThread;
    return {
      ...x,
      planCustomizationThread: nextPlanThread,
      agreementCustomizationThread: nextAgreementThread,
      events: [...x.events, event].slice(-100),
    };
  });
}

/**
 * Author onboarding: start a publishing agreement directly from the authoritative plan catalogue
 * without creating duplicate active agreements for the same project.
 */
export function authorStartAgreement(
  state: AgreementState,
  project: Project,
  input: {
    planId?: string;
    authorName: string;
    authorEmail?: string;
    authorPhone?: string;
    bookTitle?: string;
    settings?: PublisherAgreementSettings;
  },
  at: string,
): { state: AgreementState; agreement: DemoAgreement; created: boolean } {
  time(at);
  const existing = currentAgreement(state, project.id);
  if (existing) {
    return { state, agreement: existing, created: false };
  }
  const plan = getAuthoritativePlan(input.planId || project.plan.name);
  const settings = input.settings ?? DEFAULT_AGREEMENT_SETTINGS;
  const tpl =
    agreementTemplates.find((t) => t.planMatch === plan.planName) ?? agreementTemplates[0];
  const terms: AgreementTerms = {
    templateName: `${plan.planName} Publishing Agreement`,
    royaltyPrintPct: plan.royaltyPrintPct,
    royaltyEbookPct: plan.royaltyEbookPct,
    authorCopiesIncluded: plan.includedAuthorCopies,
    rightsType: 'non_exclusive',
    territory: 'Worldwide (Print & Digital)',
    termYears: 5,
    deliverables: [...plan.deliverables],
    specialClauses: tpl.terms.specialClauses,
  };
  const projectForAgreement: Project = {
    ...project,
    title: input.bookTitle?.trim() || project.title,
    plan: { ...project.plan, name: plan.planName },
  };
  let nextState = addAgreement(state, projectForAgreement, tpl.defaultScope, at, {
    terms,
    authorEmail: input.authorEmail,
    termsSections: settings.defaultTermsSections.map((c) => ({ ...c })),
    planPrice: plan.priceLabel,
    royaltyRateLabel: `${plan.royaltyPrintPct}% Net Profit`,
    paymentScheduleNote: 'Zero payment required during review. Schedule confirmed on agreement approval.',
  });
  const createdId = nextState[nextState.length - 1].id;
  nextState = issueDemoInvitation(nextState, projectForAgreement, createdId, at, 30);
  nextState = nextState.map((x) =>
    x.id === createdId
      ? {
          ...x,
          agreedTotalInr: plan.basePriceInr,
          includedServices: [...plan.includedServices],
          publishingTimeline: plan.publishingTimeline,
          packageConditions: plan.packageConditions,
          signatureOrder: 'publisher_first' as const,
          defaultTermsVersionApplied: settings.defaultTermsVersion ?? 1,
          authorDetails: {
            fullName: input.authorName.trim() || 'Author',
            phone: input.authorPhone?.trim() || undefined,
            selectedPlan: plan.planName,
          },
          planCustomizationThread: [],
          agreementCustomizationThread: [],
        }
      : x,
  );
  const created = nextState.find((x) => x.id === createdId)!;
  return { state: nextState, agreement: created, created: true };
}

/**
 * Author submits the four-section agreement for publisher review.
 * Both customization comment boxes are optional; non-empty comments are appended
 * to their respective contextual threads without altering contractual clauses.
 */
export function authorSubmitFourSectionReview(
  state: AgreementState,
  agreementId: string,
  authorId: string,
  input: {
    authorName: string;
    planCustomizationComment?: string;
    agreementCustomizationComment?: string;
    authorDetails?: AgreementAuthorDetails;
  },
  at: string,
): AgreementState {
  time(at);
  const current = state.find((x) => x.id === agreementId && x.authorId === authorId);
  if (!current) throw Error('Agreement not found for your account.');
  if (current.status === 'signed_and_executed' || current.status === 'cancelled') {
    throw Error('This agreement can no longer be submitted for review.');
  }
  const planNote = (input.planCustomizationComment ?? '').trim();
  const termsNote = (input.agreementCustomizationComment ?? '').trim();
  if (planNote.length > 2000) throw Error('Plan customization comment cannot exceed 2000 characters.');
  if (termsNote.length > 2000) throw Error('Agreement customization comment cannot exceed 2000 characters.');

  let next = state;
  if (planNote) {
    next = addAgreementComment(
      next,
      agreementId,
      'plan',
      { authorRole: 'author', authorName: input.authorName, body: planNote, kind: 'comment', channel: 'Portal' },
      at,
    );
  }
  if (termsNote) {
    next = addAgreementComment(
      next,
      agreementId,
      'agreement',
      { authorRole: 'author', authorName: input.authorName, body: termsNote, kind: 'comment', channel: 'Portal' },
      at,
    );
  }

  const combinedSummary = [planNote, termsNote].filter(Boolean).join(' · ').slice(0, 1500);
  const event: AgreementEvent = {
    action: 'Author submitted agreement for publisher review',
    at,
    actor: 'Author',
    note: combinedSummary ? combinedSummary.slice(0, 240) : 'No customization comments added.',
  };

  return next.map((x) =>
    x.id === agreementId
      ? {
          ...x,
          status: 'submitted_by_author',
          authorDetails: input.authorDetails ? { ...x.authorDetails, ...input.authorDetails } : x.authorDetails,
          authorSuggestedPoints: combinedSummary || x.authorSuggestedPoints,
          events: [...x.events, event].slice(-100),
        }
      : x,
  );
}

/**
 * Default publisher-first signing workflow ("Sign & Share"):
 * Explicitly approves and signs the exact current revision on behalf of Astralink Publishing,
 * opens an active author review/signing window, and shares the publisher-signed agreement.
 */
export function publisherSignAndShare(
  state: AgreementState,
  agreementId: string,
  input: {
    publisherSignerName: string;
    publisherSignatoryDesignation?: string;
    publisherSignatureDataUrl?: string;
    consentConfirmed: boolean;
    signingWindowDays?: number;
  },
  at: string,
): AgreementState {
  time(at);
  const current = state.find((x) => x.id === agreementId);
  if (!current) throw Error('Agreement not found.');
  if (current.status === 'signed_and_executed') {
    throw Error('Executed agreements are immutable.');
  }
  if (current.status === 'cancelled') {
    throw Error('Cancelled agreements cannot be signed.');
  }
  if (!input.consentConfirmed) {
    throw Error('Explicit publisher signatory authorization is required before signing.');
  }
  const pubName = cleanText(input.publisherSignerName, 2, 120, 'Publisher signatory name');
  const pubDesig = (input.publisherSignatoryDesignation ?? 'Authorized Signatory · Astralink Publishing')
    .trim()
    .slice(0, 140);
  const pubSig = (input.publisherSignatureDataUrl ?? '').trim();
  if (pubSig && !pubSig.startsWith('data:image/')) {
    throw Error('Publisher signature appearance must be a valid image.');
  }
  const days = Math.min(90, Math.max(1, Math.round(Number(input.signingWindowDays ?? 14))));
  const event: AgreementEvent = {
    action: `Publisher signed & shared Revision ${current.snapshot.revision} (${pubName})`,
    at,
    actor: 'Publisher',
    note: 'Publisher-first electronic acceptance recorded; shared with author for review and signature.',
  };

  return state.map((x) =>
    x.id === agreementId
      ? {
          ...x,
          status: 'approved_by_admin',
          signatureOrder: 'publisher_first',
          linkDeactivated: false,
          invitation: {
            issuedAt: at,
            expiresAt: new Date(time(at) + days * 86400000).toISOString(),
            revoked: false,
            days,
          },
          execution: {
            authorSignerName: x.execution?.authorSignerName ?? '',
            authorSignerEmail: x.execution?.authorSignerEmail ?? (x.authorEmail ?? ''),
            authorSignedAt: '',
            authorConsent: false,
            publisherSignerName: pubName,
            publisherSignatoryDesignation: pubDesig,
            publisherSignatureDataUrl: pubSig || undefined,
            publisherApprovedAt: at,
            verificationCode: '',
          },
          events: [...x.events, event].slice(-100),
        }
      : x,
  );
}

/**
 * Author requests changes on a publisher-signed agreement.
 * Returns the agreement to review workflow, invalidates the superseded publisher signature,
 * and records the author's request in the Agreement Customization thread.
 */
export function authorRequestAgreementChanges(
  state: AgreementState,
  agreementId: string,
  authorId: string,
  input: {
    authorName: string;
    note: string;
    thread?: AgreementCommentThreadKey;
  },
  at: string,
): AgreementState {
  time(at);
  const current = state.find((x) => x.id === agreementId && x.authorId === authorId);
  if (!current) throw Error('Agreement not found for your account.');
  if (current.status === 'signed_and_executed') {
    throw Error('Executed agreements cannot be changed.');
  }
  const cleanNote = sanitizeCommentBody(input.note, 'Change request');
  const nextWithComment = addAgreementComment(
    state,
    agreementId,
    input.thread ?? 'agreement',
    {
      authorRole: 'author',
      authorName: input.authorName,
      body: cleanNote,
      kind: 'comment',
      channel: 'Portal',
    },
    at,
  );
  const event: AgreementEvent = {
    action: 'Author requested changes — returned for publisher revision',
    at,
    actor: 'Author',
    note: cleanNote.slice(0, 240),
  };

  return nextWithComment.map((x) =>
    x.id === agreementId
      ? {
          ...x,
          status: 'submitted_by_author',
          execution: null,
          events: [...x.events, event].slice(-100),
        }
      : x,
  );
}

/**
 * Apply contextual Agreement Settings changes to a SINGLE agreement only.
 * Any material plan, pricing, deliverable, or clause update creates a new revision
 * and invalidates any prior publisher signature so fresh signing is required.
 */
export function applyAgreementSettingsUpdate(
  state: AgreementState,
  agreementId: string,
  input: {
    planName?: 'Infinity' | 'Elite';
    agreedTotalInr?: number;
    planPrice?: string;
    includedServices?: string[];
    deliverables?: string[];
    royaltyPrintPct?: number;
    royaltyEbookPct?: number;
    authorCopiesIncluded?: number;
    publishingTimeline?: string;
    packageConditions?: string;
    paymentScheduleNote?: string;
    specialClauses?: string;
    approvedAddendumPoints?: string;
    termsSections?: AgreementClauseSection[];
    revisionReason?: string;
  },
  at: string,
): AgreementState {
  time(at);
  const current = state.find((x) => x.id === agreementId);
  if (!current) throw Error('Agreement not found.');
  if (current.status === 'signed_and_executed') {
    throw Error('Executed agreements are permanently locked and cannot be modified.');
  }
  if (current.status === 'cancelled') {
    throw Error('Cancelled agreements cannot be edited.');
  }

  const prevTerms = resolveTerms(current);
  const planSpec = input.planName ? getAuthoritativePlan(input.planName) : null;
  const nextPlanName = planSpec ? planSpec.planName : current.snapshot.plan;
  const nextTotalInr =
    typeof input.agreedTotalInr === 'number' && Number.isFinite(input.agreedTotalInr) && input.agreedTotalInr >= 0
      ? Math.round(input.agreedTotalInr)
      : planSpec
        ? planSpec.basePriceInr
        : current.agreedTotalInr ?? getAuthoritativePlan(current.snapshot.plan).basePriceInr;
  const nextPriceLabel = input.planPrice?.trim() || `₹${nextTotalInr.toLocaleString('en-IN')}`;

  const nextTerms: AgreementTerms = sanitizeTerms({
    ...prevTerms,
    templateName: planSpec ? `${planSpec.planName} Publishing Agreement` : prevTerms.templateName,
    royaltyPrintPct: input.royaltyPrintPct ?? (planSpec ? planSpec.royaltyPrintPct : prevTerms.royaltyPrintPct),
    royaltyEbookPct: input.royaltyEbookPct ?? (planSpec ? planSpec.royaltyEbookPct : prevTerms.royaltyEbookPct),
    authorCopiesIncluded:
      input.authorCopiesIncluded ?? (planSpec ? planSpec.includedAuthorCopies : prevTerms.authorCopiesIncluded),
    deliverables: input.deliverables ?? (planSpec ? [...planSpec.deliverables] : prevTerms.deliverables),
    specialClauses:
      input.specialClauses !== undefined ? input.specialClauses.trim().slice(0, 2000) : prevTerms.specialClauses,
  }, nextPlanName);

  const nextClauses = input.termsSections ? sanitizeClauseSections(input.termsSections) : current.termsSections;
  const nextRevision = current.snapshot.revision + 1;
  const hadPublisherSignature = Boolean(current.execution?.publisherApprovedAt);
  const reason =
    input.revisionReason?.trim().slice(0, 300) ||
    (planSpec ? `Switched publishing plan to ${planSpec.planName}` : 'Updated agreement plan or terms');

  const event: AgreementEvent = {
    action: `Revision ${nextRevision} saved${hadPublisherSignature ? ' (prior signature cleared for re-signing)' : ''}`,
    at,
    actor: 'Publisher',
    note: reason,
  };

  return state.map((x) =>
    x.id === agreementId
      ? {
          ...x,
          status: x.status === 'approved_by_admin' ? 'draft_link_created' : x.status,
          execution: hadPublisherSignature ? null : x.execution,
          invitation: hadPublisherSignature ? null : x.invitation,
          planPrice: nextPriceLabel,
          agreedTotalInr: nextTotalInr,
          includedServices:
            input.includedServices ??
            (planSpec ? [...planSpec.includedServices] : x.includedServices ?? [...getAuthoritativePlan(nextPlanName).includedServices]),
          publishingTimeline:
            input.publishingTimeline?.trim() ||
            (planSpec ? planSpec.publishingTimeline : x.publishingTimeline ?? getAuthoritativePlan(nextPlanName).publishingTimeline),
          packageConditions:
            input.packageConditions?.trim() ||
            (planSpec ? planSpec.packageConditions : x.packageConditions ?? getAuthoritativePlan(nextPlanName).packageConditions),
          paymentScheduleNote:
            input.paymentScheduleNote !== undefined
              ? input.paymentScheduleNote.trim().slice(0, 300)
              : x.paymentScheduleNote,
          approvedAddendumPoints:
            input.approvedAddendumPoints !== undefined
              ? input.approvedAddendumPoints.trim().slice(0, 2000)
              : x.approvedAddendumPoints,
          royaltyRateLabel: `${nextTerms.royaltyPrintPct}% Net Profit`,
          termsSections: nextClauses,
          snapshot: {
            ...x.snapshot,
            plan: nextPlanName,
            revision: nextRevision,
            capturedAt: at,
            terms: nextTerms,
          },
          events: [...x.events, event].slice(-100),
        }
      : x,
  );
}

/**
 * Update master Default Publishing Terms for FUTURE agreements only.
 * Increments defaultTermsVersion and never modifies existing or executed agreements.
 */
export function updateDefaultPublishingTerms(
  currentSettings: PublisherAgreementSettings,
  nextClauses: AgreementClauseSection[],
  confirmedForFutureOnly: boolean,
  at: string,
): PublisherAgreementSettings {
  time(at);
  if (!confirmedForFutureOnly) {
    throw Error('Explicit confirmation is required before updating master default publishing terms.');
  }
  const cleaned = sanitizeClauseSections(nextClauses);
  return {
    ...currentSettings,
    defaultTermsSections: cleaned,
    defaultTermsVersion: (currentSettings.defaultTermsVersion ?? 1) + 1,
    updatedAt: at,
  };
}
