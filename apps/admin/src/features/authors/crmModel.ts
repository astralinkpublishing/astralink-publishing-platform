// Author CRM, full author profile directory, bank/UPI payout details, and verified Author Portal email binding.
export const stages = {
  new: 'New enquiry',
  contacted: 'Contacted',
  consultation: 'Consultation',
  proposal: 'Proposal shared',
  follow_up: 'Follow-up required',
  negotiation: 'Negotiation',
  converted: 'Converted',
  closed: 'Not proceeding',
} as const;

export type Stage = keyof typeof stages;
export type Event = { action: string; at: string; note: string };

export type PayoutMethodType = 'bank' | 'upi' | 'both';

export type AuthorBankDetails = {
  payoutMethod?: PayoutMethodType;
  accountHolderName?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  branchName?: string;
  accountType?: 'Savings' | 'Current';
  upiId?: string;
  upiVerified?: boolean;
};

export const BOOK_GENRE_CATEGORIES = [
  'Fiction',
  'Non-Fiction',
  'Poetry',
  'Self-Help',
  'Biography',
  'Academic',
  'Children',
  'Thriller',
  'Romance',
  'Spirituality',
  'Business',
  'General',
] as const;

export const AUTHOR_PUBLISHING_PLANS = [
  'Essential',
  'Standard',
  'Pro',
  'Infinity',
  'Elite',
  'Bestseller',
  'Custom',
] as const;

export type Lead = {
  id: string;
  name: string;
  title: string;
  stage: Stage;
  followUp: string;
  authorId: string | null;
  events: Event[];
};

export type BankVerificationStatus =
  | 'not_provided'
  | 'pending_verification'
  | 'verified'
  | 'reverification_required';

export type AuthorSocialLinks = {
  website?: string;
  instagram?: string;
  linkedin?: string;
  goodreads?: string;
};

export type Author = {
  id: string;
  name: string;
  title: string;
  status: 'Demo author';
  sourceLeadId?: string;
  portalEmail?: string;
  penName?: string;
  mobileNumber?: string;
  whatsappNumber?: string;
  address?: string;
  addressLine?: string;
  city?: string;
  district?: string;
  state?: string;
  pinCode?: string;
  panNumber?: string;
  socialLinks?: AuthorSocialLinks;
  plan?: string;
  photo?: string;
  role?: string;
  category?: string;
  location?: string;
  featuredBookTitle?: string;
  bio?: string;
  testimonial?: string;
  showOnOurAuthors?: boolean;
  displayOrder?: number;
  bankDetails?: AuthorBankDetails;
  payoutInfo?: string;
  profileUnlocked?: boolean;
  profileUnlockedAt?: string;
  profileUnlockedByAgreementId?: string;
  executedAgreementIds?: string[];
  publishedBooksCount?: number;
  royaltyPortalAccess?: boolean;
  royaltyPortalGrantedAt?: string;
  bankVerificationStatus?: BankVerificationStatus;
  bankVerifiedAt?: string;
  bankVerifiedBy?: string;
  bankUpdatedAt?: string;
  profileCompletedAt?: string;
  profileUpdatedAt?: string;
};

export type CrmState = { leads: Lead[]; authors: Author[] };

export function createDemoCrm(): CrmState {
  return {
    leads: [
      {
        id: 'DEMO-E01',
        name: 'Sample enquiry C',
        title: 'New manuscript enquiry',
        stage: 'follow_up',
        followUp: '',
        authorId: null,
        events: [
          {
            action: 'Enquiry received',
            at: '2026-11-30T09:00:00.000Z',
            note: 'Synthetic enquiry fixture',
          },
        ],
      },
    ],
    authors: [
      {
        id: 'DEMO-A01',
        name: 'Sample author A',
        penName: 'A. Sharma',
        title: 'The Quiet River',
        status: 'Demo author',
        portalEmail: 'author.a@astralink-demo.in',
        mobileNumber: '+91 98290 11223',
        whatsappNumber: '+91 98290 11223',
        address: '42 Civil Lines, Jaipur, Rajasthan 302006',
        plan: 'Elite',
        category: 'Fiction',
        location: 'Jaipur, Rajasthan',
        bio: 'Author of literary fiction inspired by desert rivers, quiet towns, and intergenerational memory across Rajasthan.',
        bankDetails: {
          payoutMethod: 'both',
          accountHolderName: 'Sample author A',
          bankName: 'State Bank of India',
          accountNumber: '384920194821',
          ifscCode: 'SBIN0001234',
          upiId: 'author.a@oksbi',
        },
        bankVerificationStatus: 'verified',
        bankVerifiedAt: '2026-11-28T10:15:00.000Z',
        bankVerifiedBy: 'Publishing Desk',
        profileUnlocked: true,
        profileUnlockedAt: '2026-11-25T11:00:00.000Z',
        profileUnlockedByAgreementId: 'DEMO-AG01',
        executedAgreementIds: ['DEMO-AG01'],
        displayOrder: 1,
        showOnOurAuthors: true,
      },
      {
        id: 'DEMO-A02',
        name: 'Sample author B',
        title: 'Pages of Tomorrow',
        status: 'Demo author',
        portalEmail: 'author.b@astralink-demo.in',
        mobileNumber: '+91 98450 77889',
        plan: 'Infinity',
        category: 'Non-Fiction',
        location: 'Bengaluru, Karnataka',
        displayOrder: 2,
        showOnOurAuthors: true,
      },
    ],
  };
}

export function isOpen(lead: Lead) {
  return lead.stage !== 'converted' && lead.stage !== 'closed';
}

export function todayLocal(now = new Date()) {
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
}

export function needsFollowUp(lead: Lead, today: string) {
  return isOpen(lead) && (lead.followUp ? lead.followUp <= today : lead.stage === 'follow_up');
}

function clean(value: string, max: number, label: string, required = false) {
  const v = value.trim();
  if ((required && !v) || v.length > max) {
    throw new Error(label + ' is required or exceeds ' + max + ' characters.');
  }
  return v;
}

function cleanOpt(value: string | undefined, max: number): string | undefined {
  if (!value) return undefined;
  const v = value.trim();
  if (!v) return undefined;
  return v.slice(0, max);
}

function validDate(value: string) {
  if (!value) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Enter a valid follow-up date.');
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('Enter a valid follow-up date.');
  }
  return value;
}

export function normalizePortalEmail(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (!v) return '';
  if (v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
    throw new Error('Enter a valid Google email address for Author Portal access.');
  }
  return v;
}

export function formatPayoutSummary(details?: AuthorBankDetails): string {
  if (!details) return '';
  const parts: string[] = [];
  if (details.bankName || details.accountNumber) {
    const maskedAcc = details.accountNumber
      ? details.accountNumber.length > 4
        ? `••••${details.accountNumber.slice(-4)}`
        : details.accountNumber
      : '';
    parts.push(
      [details.bankName, maskedAcc, details.ifscCode].filter(Boolean).join(' · '),
    );
  }
  if (details.upiId) {
    parts.push(`UPI: ${details.upiId}${details.upiVerified ? ' (Verified)' : ''}`);
  }
  return parts.filter(Boolean).join(' | ');
}

export function sortAuthorsByDisplayOrder(authors: Author[]): Author[] {
  return [...authors].sort((a, b) => {
    const oa = typeof a.displayOrder === 'number' && Number.isFinite(a.displayOrder) ? a.displayOrder : 9999;
    const ob = typeof b.displayOrder === 'number' && Number.isFinite(b.displayOrder) ? b.displayOrder : 9999;
    if (oa !== ob) return oa - ob;
    return a.name.localeCompare(b.name);
  });
}

function nextId(prefix: string, ids: string[]) {
  let n = ids.length + 1;
  while (ids.includes(prefix + String(n).padStart(2, '0'))) n++;
  return prefix + String(n).padStart(2, '0');
}

export function addLead(
  state: CrmState,
  input: { name: string; title: string; followUp: string; note: string },
  at: string,
): CrmState {
  const name = clean(input.name, 100, 'Sample name', true);
  const title = clean(input.title, 160, 'Book title', true);
  if (
    state.leads.some(
      (l) => isOpen(l) && l.name.toLowerCase() === name.toLowerCase() && l.title.toLowerCase() === title.toLowerCase(),
    )
  ) {
    throw new Error('An open demo enquiry already matches this name and title.');
  }
  const lead: Lead = {
    id: nextId(
      'DEMO-E',
      state.leads.map((l) => l.id),
    ),
    name,
    title,
    stage: 'new',
    followUp: validDate(input.followUp),
    authorId: null,
    events: [{ action: 'Enquiry created', at, note: clean(input.note, 1000, 'Note') }],
  };
  return { ...state, leads: [...state.leads, lead] };
}

export function updateLead(
  state: CrmState,
  id: string,
  input: { stage: Stage; followUp: string; note: string },
  at: string,
): CrmState {
  const lead = state.leads.find((l) => l.id === id);
  if (!lead || !isOpen(lead)) throw new Error('This enquiry is no longer open.');
  if (!Object.hasOwn(stages, input.stage) || input.stage === 'converted') {
    throw new Error('Use the explicit conversion action.');
  }
  const note = clean(input.note, 1000, 'Note');
  const followUp = input.stage === 'closed' ? '' : validDate(input.followUp);
  if (input.stage === lead.stage && followUp === lead.followUp && !note) {
    throw new Error('Make a change or enter a note.');
  }
  return {
    ...state,
    leads: state.leads.map((l) =>
      l.id === id
        ? { ...l, stage: input.stage, followUp, events: [...l.events, { action: stages[input.stage], at, note }] }
        : l,
    ),
  };
}

export function convertLead(
  state: CrmState,
  id: string,
  existingId: string | null,
  at: string,
): CrmState {
  const lead = state.leads.find((l) => l.id === id);
  if (!lead || !isOpen(lead) || lead.authorId) {
    throw new Error('Only an open enquiry can be converted once.');
  }
  const existing = existingId ? state.authors.find((a) => a.id === existingId) : null;
  if (existingId && !existing) throw new Error('Select an existing demo author.');
  if (!existing && state.authors.some((a) => a.name.trim().toLowerCase() === lead.name.toLowerCase())) {
    throw new Error('A demo author has this name. Review and link the existing profile instead.');
  }
  const author: Author = existing ?? {
    id: nextId(
      'DEMO-A',
      state.authors.map((a) => a.id),
    ),
    name: lead.name,
    title: lead.title,
    status: 'Demo author',
    sourceLeadId: id,
    displayOrder: state.authors.length + 1,
  };
  return {
    authors: existing ? state.authors : [...state.authors, author],
    leads: state.leads.map((l) =>
      l.id === id
        ? {
            ...l,
            stage: 'converted',
            authorId: author.id,
            followUp: '',
            events: [...l.events, { action: 'Converted to demo author', at, note: author.id }],
          }
        : l,
    ),
  };
}

export function updateAuthorPortalEmail(state: CrmState, authorId: string, rawEmail: string): CrmState {
  const author = state.authors.find((a) => a.id === authorId);
  if (!author) throw new Error('Author record not found.');
  const normalized = normalizePortalEmail(rawEmail);
  if (
    normalized &&
    state.authors.some((a) => a.id !== authorId && (a.portalEmail ?? '').toLowerCase() === normalized)
  ) {
    throw new Error('This Google email is already linked to another author profile.');
  }
  return {
    ...state,
    authors: state.authors.map((a) =>
      a.id === authorId ? { ...a, portalEmail: normalized || undefined } : a,
    ),
  };
}

export type AuthorProfileInput = {
  id?: string;
  name: string;
  title?: string;
  portalEmail?: string;
  penName?: string;
  mobileNumber?: string;
  whatsappNumber?: string;
  address?: string;
  addressLine?: string;
  city?: string;
  district?: string;
  state?: string;
  pinCode?: string;
  panNumber?: string;
  socialLinks?: AuthorSocialLinks;
  plan?: string;
  photo?: string;
  role?: string;
  category?: string;
  location?: string;
  featuredBookTitle?: string;
  bio?: string;
  testimonial?: string;
  showOnOurAuthors?: boolean;
  displayOrder?: number;
  bankDetails?: AuthorBankDetails;
};

function sanitizeBankDetails(input?: AuthorBankDetails): AuthorBankDetails | undefined {
  if (!input) return undefined;
  const payoutMethod: PayoutMethodType =
    input.payoutMethod === 'upi' || input.payoutMethod === 'both' ? input.payoutMethod : 'bank';
  const accountHolderName = cleanOpt(input.accountHolderName, 120);
  const bankName = cleanOpt(input.bankName, 120);
  const accountNumber = cleanOpt(input.accountNumber, 40);
  const ifscCode = cleanOpt(input.ifscCode?.toUpperCase(), 20);
  if (ifscCode && !/^[A-Z0-9]{4,20}$/.test(ifscCode)) {
    throw new Error('IFSC code must contain only letters and numbers (e.g. HDFC0001234).');
  }
  const branchName = cleanOpt(input.branchName, 120);
  const accountType: 'Savings' | 'Current' = input.accountType === 'Current' ? 'Current' : 'Savings';
  const upiId = cleanOpt(input.upiId, 120);
  if (upiId && !/^[\w.-]+@[\w.-]+$/.test(upiId)) {
    throw new Error('Enter a valid UPI ID (e.g. author@okaxis).');
  }
  const upiVerified = Boolean(input.upiVerified && upiId);
  if (!accountHolderName && !bankName && !accountNumber && !ifscCode && !branchName && !upiId) {
    return undefined;
  }
  return {
    payoutMethod,
    ...(accountHolderName ? { accountHolderName } : {}),
    ...(bankName ? { bankName } : {}),
    ...(accountNumber ? { accountNumber } : {}),
    ...(ifscCode ? { ifscCode } : {}),
    ...(branchName ? { branchName } : {}),
    accountType,
    ...(upiId ? { upiId, upiVerified } : {}),
  };
}

export function upsertAuthorProfile(
  state: CrmState,
  input: AuthorProfileInput,
): { state: CrmState; author: Author } {
  const name = clean(input.name, 100, 'Author full name', true);
  const title = clean(input.title ?? '', 160, 'Primary book title', false);
  const portalEmail = normalizePortalEmail(input.portalEmail ?? '');
  const existing = input.id ? state.authors.find((a) => a.id === input.id) : undefined;

  if (
    portalEmail &&
    state.authors.some(
      (a) => a.id !== existing?.id && (a.portalEmail ?? '').toLowerCase() === portalEmail,
    )
  ) {
    throw new Error('This Google email is already linked to another author profile.');
  }

  const photo = input.photo?.trim() || undefined;
  if (photo && photo.length > 120000) {
    throw new Error('Author photo exceeds maximum compressed size (120 KB). Choose a smaller image.');
  }

  const panNumber = cleanOpt(input.panNumber?.toUpperCase(), 16);
  if (panNumber && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panNumber)) {
    throw new Error('PAN number must follow the 10-character format (e.g. ABCDE1234F).');
  }

  const pinCode = cleanOpt(input.pinCode, 10);
  if (pinCode && !/^[1-9][0-9]{5}$/.test(pinCode)) {
    throw new Error('PIN code must be a valid 6-digit Indian postal code.');
  }

  const socialLinks: AuthorSocialLinks | undefined = input.socialLinks
    ? (() => {
        const cleanLinks: AuthorSocialLinks = {};
        for (const key of ['website', 'instagram', 'linkedin', 'goodreads'] as const) {
          const raw = cleanOpt(input.socialLinks?.[key], 240);
          if (!raw) continue;
          const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
          try {
            const parsed = new URL(candidate);
            if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname.includes('.')) {
              throw new Error('invalid');
            }
            cleanLinks[key] = parsed.toString();
          } catch {
            throw new Error(`Invalid ${key} URL.`);
          }
        }
        return Object.keys(cleanLinks).length ? cleanLinks : undefined;
      })()
    : undefined;

  const bankDetails = sanitizeBankDetails(input.bankDetails);
  const payoutInfo = formatPayoutSummary(bankDetails) || undefined;

  const orderRaw =
    typeof input.displayOrder === 'number' && Number.isFinite(input.displayOrder)
      ? Math.max(1, Math.min(9999, Math.round(input.displayOrder)))
      : existing?.displayOrder ?? state.authors.length + 1;

  const addressLine = cleanOpt(input.addressLine, 240);
  const city = cleanOpt(input.city, 80);
  const district = cleanOpt(input.district, 80);
  const stateName = cleanOpt(input.state, 80);
  const address = cleanOpt(input.address, 400);
  const location = cleanOpt(input.location, 100);

  const author: Author = {
    ...(existing ?? {}),
    id:
      existing?.id ??
      nextId(
        'DEMO-A',
        state.authors.map((a) => a.id),
      ),
    name,
    title,
    status: 'Demo author',
    ...(existing?.sourceLeadId ? { sourceLeadId: existing.sourceLeadId } : {}),
    ...(portalEmail ? { portalEmail } : {}),
    ...(cleanOpt(input.penName, 100) ? { penName: cleanOpt(input.penName, 100) } : {}),
    ...(cleanOpt(input.mobileNumber, 30) ? { mobileNumber: cleanOpt(input.mobileNumber, 30) } : {}),
    ...(cleanOpt(input.whatsappNumber, 30) ? { whatsappNumber: cleanOpt(input.whatsappNumber, 30) } : {}),
    ...(address ? { address } : {}),
    ...(addressLine ? { addressLine } : {}),
    ...(city ? { city } : {}),
    ...(district ? { district } : {}),
    ...(stateName ? { state: stateName } : {}),
    ...(pinCode ? { pinCode } : {}),
    ...(panNumber ? { panNumber } : {}),
    ...(socialLinks ? { socialLinks } : {}),
    ...(cleanOpt(input.plan, 60) ? { plan: cleanOpt(input.plan, 60) } : {}),
    ...(photo ? { photo } : {}),
    ...(cleanOpt(input.role, 100) ? { role: cleanOpt(input.role, 100) } : {}),
    ...(cleanOpt(input.category, 60) ? { category: cleanOpt(input.category, 60) } : {}),
    ...(location ? { location } : {}),
    ...(cleanOpt(input.featuredBookTitle, 160)
      ? { featuredBookTitle: cleanOpt(input.featuredBookTitle, 160) }
      : {}),
    ...(cleanOpt(input.bio, 4000) ? { bio: cleanOpt(input.bio, 4000) } : {}),
    ...(cleanOpt(input.testimonial, 1000) ? { testimonial: cleanOpt(input.testimonial, 1000) } : {}),
    showOnOurAuthors: Boolean(input.showOnOurAuthors),
    displayOrder: orderRaw,
    ...(bankDetails ? { bankDetails } : {}),
    ...(payoutInfo ? { payoutInfo } : {}),
  };

  const nextAuthors = existing
    ? state.authors.map((a) => (a.id === existing.id ? author : a))
    : [...state.authors, author];

  return { state: { ...state, authors: nextAuthors }, author };
}

export function reorderAuthorsByPosition(
  state: CrmState,
  authorId: string,
  targetPosition1Based: number,
): CrmState {
  const ordered = sortAuthorsByDisplayOrder(state.authors);
  const currentIdx = ordered.findIndex((a) => a.id === authorId);
  if (currentIdx === -1) return state;
  const clampedIdx = Math.max(0, Math.min(ordered.length - 1, Math.round(targetPosition1Based) - 1));
  if (clampedIdx === currentIdx) {
    return {
      ...state,
      authors: ordered.map((a, i) => ({ ...a, displayOrder: i + 1 })),
    };
  }
  const [moved] = ordered.splice(currentIdx, 1);
  ordered.splice(clampedIdx, 0, moved);
  const renumbered = ordered.map((a, i) => ({ ...a, displayOrder: i + 1 }));
  return { ...state, authors: renumbered };
}

export type LinkedModule = 'projects' | 'billing' | 'books' | 'royalties' | 'support';
export const authorLinks: Readonly<Record<string, Readonly<Record<LinkedModule, readonly string[]>>>> = {
  'DEMO-A01': { projects: ['DEMO-P01', 'DEMO-P03'], billing: ['DEMO-INV-001'], books: ['DEMO-B02'], royalties: [], support: [] },
  'DEMO-A02': { projects: ['DEMO-P02'], billing: ['DEMO-INV-002'], books: ['DEMO-B01'], royalties: ['DEMO-R01'], support: ['DEMO-S01'] },
};
