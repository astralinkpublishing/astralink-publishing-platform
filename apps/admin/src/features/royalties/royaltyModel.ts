// Royalty & Sales Ledger statements, automatic live-book registration, auditable corrections,
// and verified manual UTR settlements with integer-paise Paperback + eBook breakdown.
// Rates are reviewed NET per-unit royalty in paise — contractual percentages are displayed
// for reference only and NEVER re-applied on top of entered net rates.
import type { Project, ProjectState, AuthorRef, Format } from '../projects/projectModel';
import type { AgreementState } from '../agreements/agreementModel';
import { currentAgreement, resolveTerms } from '../agreements/agreementModel.ts';
import type { OpsState } from '../books/distributionModel';
import type { RecordRow } from '../../domain/workspace';

export const channels = [
  'Amazon India',
  'Flipkart',
  'Amazon Kindle',
  'Google Play Books',
  'Astralink Bookstore',
  'Other',
] as const;

export type Channel = (typeof channels)[number];

export const CHANNEL_DISPLAY_NAMES: Record<Channel, string> = {
  'Amazon India': 'Amazon',
  Flipkart: 'Flipkart',
  'Amazon Kindle': 'Kindle',
  'Google Play Books': 'Google Play Books',
  'Astralink Bookstore': 'Astralink Bookstore',
  Other: 'Other',
};

export const CHANNEL_SUPPORTED_FORMATS: Record<Channel, readonly Format[]> = {
  'Amazon India': ['paperback', 'hardcover', 'ebook'],
  Flipkart: ['paperback', 'hardcover'],
  'Amazon Kindle': ['ebook'],
  'Google Play Books': ['ebook'],
  'Astralink Bookstore': ['paperback', 'hardcover', 'ebook'],
  Other: ['paperback', 'hardcover', 'ebook'],
};

export const ROYALTY_RATE_PRESETS = [
  '100% Net Profit',
  '80% Net Profit',
  '75% Net Profit',
  '50% Net Profit',
  'Custom Net Rate',
] as const;

export const ROYALTY_PLAN_PRESETS = [
  'Essential',
  'Standard',
  'Pro',
  'Infinity',
  'Elite',
  'Bestseller',
  'Custom',
] as const;

export const MONTH_OPTIONS = [
  { value: '01', label: 'January', short: 'Jan' },
  { value: '02', label: 'February', short: 'Feb' },
  { value: '03', label: 'March', short: 'Mar' },
  { value: '04', label: 'April', short: 'Apr' },
  { value: '05', label: 'May', short: 'May' },
  { value: '06', label: 'June', short: 'Jun' },
  { value: '07', label: 'July', short: 'Jul' },
  { value: '08', label: 'August', short: 'Aug' },
  { value: '09', label: 'September', short: 'Sep' },
  { value: '10', label: 'October', short: 'Oct' },
  { value: '11', label: 'November', short: 'Nov' },
  { value: '12', label: 'December', short: 'Dec' },
] as const;

export function formatPeriodLabel(period: string): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  if (!m) return period;
  const month = MONTH_OPTIONS.find((item) => item.value === m[2]);
  return month ? `${month.label} ${m[1]}` : period;
}

export function formatPeriodShort(period: string): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  if (!m) return period;
  const month = MONTH_OPTIONS.find((item) => item.value === m[2]);
  return month ? `${month.short} ${m[1].slice(2)}` : period;
}

export type StatementAuditEntry = {
  id: string;
  at: string;
  actor: string;
  action: 'created' | 'edited' | 'published' | 'processing' | 'settled' | 'reversed';
  note: string;
  previousAmount?: number;
  nextAmount?: number;
};

export type Statement = {
  revision?: number;
  id: string;
  projectId: string;
  authorId: string;
  bookId: string;
  editionId: string;
  title: string;
  format: Format;
  period: string;
  channel: Channel;
  reportRef: string;
  units: number;
  netRate: number;
  amount: number;
  plan: string;
  at: string;
  status: 'Pending' | 'Processing' | 'Paid';
  paperbackQty?: number;
  paperbackRate?: number;
  ebookQty?: number;
  ebookRate?: number;
  royaltyRateLabel?: string;
  utrReference?: string;
  paymentDate?: string;
  settlementBatchId?: string;
  notes?: string;
  isbn?: string;
  editionLabel?: string;
  contractualRoyaltyTerms?: string;
  publishedToAuthor?: boolean;
  publishedAt?: string;
  isInternalTestRecord?: boolean;
  excludeFromCommercialReporting?: boolean;
  updatedAt?: string;
  auditTrail?: StatementAuditEntry[];
};

export type Settlement = {
  id: string;
  statementId: string;
  action: 'settled' | 'reversed';
  amount: number;
  reference: string;
  reason: string;
  previousEventId: string | null;
  at: string;
  paymentDate?: string;
  batchId?: string;
  actor?: string;
};

export type SettlementBatchAllocation = {
  statementId: string;
  title: string;
  period: string;
  channel: Channel;
  amount: number;
};

export type SettlementBatch = {
  id: string;
  authorId: string;
  authorName: string;
  utrReference: string;
  paymentDate: string;
  totalAmount: number;
  allocations: SettlementBatchAllocation[];
  bankSummary?: string;
  notes?: string;
  recordedBy: string;
  at: string;
};

export type RegisteredRoyaltyEdition = {
  editionId: string;
  format: Format;
  language: string;
  isbn: string;
  isbnStatus: 'not_recorded' | 'reviewed_demo';
};

export type RegisteredRoyaltyBook = {
  projectId: string;
  bookId: string;
  title: string;
  authorId: string;
  authorName: string;
  planName: string;
  contractualRoyaltyTerms: string;
  royaltyPrintPct: number;
  royaltyEbookPct: number;
  editions: RegisteredRoyaltyEdition[];
  supportedFormats: Format[];
  liveStatus: 'live' | 'archived_preserved';
  registeredAt: string;
  lastSyncedAt: string;
  source: 'project_live' | 'catalogue_live' | 'historical_ledger';
  isInternalTestRecord?: boolean;
  excludeFromCommercialReporting?: boolean;
};

export type RoyaltyState = {
  statements: Statement[];
  events: Settlement[];
  registeredBooks?: RegisteredRoyaltyBook[];
  settlementBatches?: SettlementBatch[];
};

export function createDemoRoyalties(): RoyaltyState {
  return {
    statements: [
      {
        id: 'DEMO-R01',
        projectId: 'DEMO-P02',
        authorId: 'DEMO-A02',
        bookId: 'DEMO-T02',
        editionId: 'DEMO-P02-E01',
        title: 'Pages of Tomorrow',
        format: 'paperback',
        period: '2026-10',
        channel: 'Amazon India',
        reportRef: 'DEMO-REPORT-01',
        units: 20,
        netRate: 7500,
        amount: 150000,
        plan: 'Infinity',
        at: '2026-11-30T09:00:00Z',
        status: 'Pending',
        paperbackQty: 20,
        paperbackRate: 7500,
        ebookQty: 0,
        ebookRate: 0,
        royaltyRateLabel: '100% Net Profit',
        editionLabel: 'Paperback · English',
        contractualRoyaltyTerms: '100% Print · 100% eBook Net Profit',
        publishedToAuthor: true,
        publishedAt: '2026-11-30T09:00:00Z',
        auditTrail: [
          {
            id: 'AUD-DEMO-R01-1',
            at: '2026-11-30T09:00:00Z',
            actor: 'Astralink Finance',
            action: 'created',
            note: 'Statement created and published to Author Portal.',
            nextAmount: 150000,
          },
        ],
      },
    ],
    events: [],
  };
}

function required(v: string, max: number, label: string) {
  const s = v.trim();
  if (!s || s.length > max) throw Error('Enter valid ' + label + '.');
  return s;
}

function validTime(at: string) {
  if (!Number.isFinite(Date.parse(at))) throw Error('Invalid event time.');
}

function validDateOnly(value: string, label: string): string {
  const s = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw Error(`Enter a valid ${label} (YYYY-MM-DD).`);
  const parsed = new Date(`${s}T00:00:00Z`);
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== s) {
    throw Error(`Enter a valid ${label}.`);
  }
  return s;
}

export function calculateRoyalty(units: number, netRate: number) {
  if (
    !Number.isSafeInteger(units) ||
    units < 0 ||
    units > 1000000 ||
    !Number.isSafeInteger(netRate) ||
    netRate < 0 ||
    netRate > 99999999999
  ) {
    throw Error('Use whole nonnegative units and a valid net royalty rate in paise.');
  }
  const amount = units * netRate;
  if (!Number.isSafeInteger(amount) || amount > 99999999999) {
    throw Error('Royalty amount exceeds demo limit.');
  }
  return amount;
}

export function calculateCombinedRoyalty(
  paperbackQty: number,
  paperbackRatePaise: number,
  ebookQty: number,
  ebookRatePaise: number,
) {
  const paperbackAmount = calculateRoyalty(paperbackQty, paperbackRatePaise);
  const ebookAmount = calculateRoyalty(ebookQty, ebookRatePaise);
  const totalUnits = paperbackQty + ebookQty;
  const totalAmount = paperbackAmount + ebookAmount;
  if (!Number.isSafeInteger(totalAmount) || totalAmount > 99999999999) {
    throw Error('Combined royalty amount exceeds limit.');
  }
  const blendedRate = totalUnits > 0 ? Math.round(totalAmount / totalUnits) : 0;
  return { totalUnits, paperbackAmount, ebookAmount, totalAmount, blendedRate };
}

function nextId(prefix: string, list: { id: string }[]) {
  let n = list.length + 1;
  while (list.some((x) => x.id === prefix + String(n).padStart(3, '0'))) n++;
  return prefix + String(n).padStart(3, '0');
}

/**
 * Checks whether a project is authoritatively live for automatic royalty book registration.
 * Books qualify only when canonical book & edition identities exist and actual publication
 * status is verified as Live — Ready to List projects and unpublished New Listings drafts
 * never qualify.
 */
export function isProjectLiveForRoyalties(project: Project, ops?: OpsState): boolean {
  if (!project.bookId?.trim() || project.editions.length === 0) return false;

  if (project.manualPublication === true) return project.state === 'active';
  const projectCatalogue = ops?.catalogue.filter((c) => c.projectId === project.id) ?? [];
  if (projectCatalogue.length > 0) {
    return projectCatalogue.some((c) => c.state === 'published_demo');
  }

  return Boolean(
    project.publishedDemo || (Boolean(project.publishedAt) && project.state === 'active'),
  );
}

export function getAllowedChannelsForBook(book: Pick<RegisteredRoyaltyBook, 'supportedFormats'>): Channel[] {
  const formats = book.supportedFormats.length > 0 ? book.supportedFormats : (['paperback'] as Format[]);
  return channels.filter((ch) =>
    CHANNEL_SUPPORTED_FORMATS[ch].some((allowedFmt) => formats.includes(allowedFmt)),
  );
}

export function getBookFormatCapabilities(
  book: Pick<RegisteredRoyaltyBook, 'supportedFormats'>,
  channel: Channel,
): { allowPaperback: boolean; allowEbook: boolean } {
  const bookFormats = book.supportedFormats.length > 0 ? book.supportedFormats : (['paperback'] as Format[]);
  const chFormats = CHANNEL_SUPPORTED_FORMATS[channel] ?? ['paperback', 'hardcover', 'ebook'];
  const allowPaperback =
    (bookFormats.includes('paperback') || bookFormats.includes('hardcover')) &&
    (chFormats.includes('paperback') || chFormats.includes('hardcover'));
  const allowEbook = bookFormats.includes('ebook') && chFormats.includes('ebook');
  return { allowPaperback, allowEbook };
}

/**
 * Safe, idempotent automatic reconciliation of eligible live books into the Royalty Dashboard.
 * - Automatically registers completed/live books with author, title, ISBN, editions, plan, and contractual terms.
 * - Prevents duplicate royalty book records (keyed strictly by projectId).
 * - Preserves historical registered books if a book is later unpublished or archived.
 * - NEVER generates fictional sales, royalty amounts, or payout transactions.
 */
export function reconcileLiveBooksForRoyalties(
  state: RoyaltyState,
  projects: ProjectState,
  authors: AuthorRef[],
  agreements: AgreementState = [],
  ops?: OpsState,
  at: string = new Date().toISOString(),
): RegisteredRoyaltyBook[] {
  const existingByProject = new Map<string, RegisteredRoyaltyBook>();
  for (const prev of state.registeredBooks ?? []) {
    if (!existingByProject.has(prev.projectId)) {
      existingByProject.set(prev.projectId, prev);
    }
  }

  const projectsWithStatements = new Set(state.statements.map((s) => s.projectId));
  const result = new Map<string, RegisteredRoyaltyBook>();

  for (const project of projects) {
    const liveNow = isProjectLiveForRoyalties(project, ops);
    const hasHistory =
      projectsWithStatements.has(project.id) || existingByProject.has(project.id);
    if (!liveNow && !hasHistory) continue;

    const prev = existingByProject.get(project.id);
    const author = authors.find((a) => a.id === project.authorId);
    const agreement = currentAgreement(agreements, project.id);
    const terms = agreement ? resolveTerms(agreement) : null;
    const printPct = terms?.royaltyPrintPct ?? 100;
    const ebookPct = terms?.royaltyEbookPct ?? 100;
    const contractualRoyaltyTerms =
      agreement?.royaltyRateLabel ||
      (project.manualPublication&&!terms ? 'Use the agreed net rates for this edition' : printPct === ebookPct
        ? `${printPct}% Net Profit (Print & eBook)`
        : `${printPct}% Print · ${ebookPct}% eBook Net Profit`);

    const editions: RegisteredRoyaltyEdition[] =
      project.editions.length > 0
        ? project.editions.map((ed, idx) => ({
            editionId: ed.id,
            format: ed.format,
            language: ed.language,
            isbn:
              ed.isbnStatus === 'reviewed_demo'
                ? `978-93-${project.bookId.replace(/\D/g, '').padStart(5, '5').slice(0, 5)}-${String(idx + 1).padStart(2, '0')}-0`
                : 'Pending ISBN',
            isbnStatus: ed.isbnStatus,
          }))
        : prev?.editions ?? [
            {
              editionId: `${project.id}-E01`,
              format: 'paperback',
              language: 'English',
              isbn: 'Pending ISBN',
              isbnStatus: 'not_recorded',
            },
          ];

    const supportedFormats = Array.from(new Set(editions.map((e) => e.format)));
    const source: RegisteredRoyaltyBook['source'] =
      project.manualPublication || project.publishedDemo || Boolean(project.publishedAt)
        ? 'project_live'
        : ops?.catalogue.some((c) => c.projectId === project.id && c.state === 'published_demo')
          ? 'catalogue_live'
          : prev?.source ?? 'historical_ledger';
    const isInternalTest = project.isInternalTestRecord === true || (Boolean(prev?.isInternalTestRecord) && !liveNow);

    result.set(project.id, {
      projectId: project.id,
      bookId: project.bookId,
      title: project.title,
      authorId: project.authorId,
      authorName: author?.name ?? prev?.authorName ?? project.authorId,
      planName: agreement?.snapshot.plan || project.plan.name,
      contractualRoyaltyTerms,
      royaltyPrintPct: printPct,
      royaltyEbookPct: ebookPct,
      editions,
      supportedFormats,
      liveStatus: liveNow ? 'live' : 'archived_preserved',
      registeredAt: prev?.registeredAt ?? at,
      lastSyncedAt: at,
      source,
      ...(isInternalTest
        ? { isInternalTestRecord: true, excludeFromCommercialReporting: true }
        : {}),
    });
  }

  // Preserve historical books whose projects were removed or archived out of active project list
  for (const [projectId, prev] of existingByProject.entries()) {
    if (!result.has(projectId)) {
      result.set(projectId, {
        ...prev,
        liveStatus: 'archived_preserved',
        lastSyncedAt: at,
      });
    }
  }

  // Also ensure any historical statement whose project isn't in projects list has a preserved entry
  for (const st of state.statements) {
    if (!result.has(st.projectId)) {
      const author = authors.find((a) => a.id === st.authorId);
      result.set(st.projectId, {
        projectId: st.projectId,
        bookId: st.bookId,
        title: st.title,
        authorId: st.authorId,
        authorName: author?.name ?? st.authorId,
        planName: st.plan,
        contractualRoyaltyTerms: st.contractualRoyaltyTerms || st.royaltyRateLabel || '100% Net Profit',
        royaltyPrintPct: 100,
        royaltyEbookPct: 100,
        editions: [
          {
            editionId: st.editionId,
            format: st.format,
            language: 'English',
            isbn: st.isbn || 'Recorded in ledger',
            isbnStatus: 'reviewed_demo',
          },
        ],
        supportedFormats: [st.format],
        liveStatus: 'archived_preserved',
        registeredAt: st.at,
        lastSyncedAt: at,
        source: 'historical_ledger',
      });
    }
  }

  return Array.from(result.values()).sort((a, b) => {
    if (a.liveStatus !== b.liveStatus) return a.liveStatus === 'live' ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}

export function syncRegisteredBooksInState(
  state: RoyaltyState,
  projects: ProjectState,
  authors: AuthorRef[],
  agreements: AgreementState = [],
  ops?: OpsState,
  at: string = new Date().toISOString(),
): RoyaltyState {
  const nextBooks = reconcileLiveBooksForRoyalties(state, projects, authors, agreements, ops, at);
  const stripSyncTime = (list: RegisteredRoyaltyBook[] | undefined) =>
    (list ?? []).map(({ lastSyncedAt: _ignored, ...rest }) => rest);
  if (JSON.stringify(stripSyncTime(state.registeredBooks)) === JSON.stringify(stripSyncTime(nextBooks))) {
    return state;
  }
  return { ...state, registeredBooks: nextBooks };
}

export function createStatement(
  s: RoyaltyState,
  p: Project,
  input: {
    editionId: string;
    period: string;
    channel: Channel;
    reportRef: string;
    units: number;
    netRate: number;
    reviewed: boolean;
  },
  at: string,
) {
  validTime(at);
  const e = p.editions.find((ed) => ed.id === input.editionId);
  if (!e || !p.publishedDemo || !input.reviewed) {
    throw Error(
      'Choose a published demo edition and confirm reviewed net sales and rate. New publication and real report verification are not connected.',
    );
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period) || input.period > '9999-12' || input.period < '1900-01') {
    throw Error('Choose a valid sales month.');
  }
  if (!channels.includes(input.channel)) throw Error('Select a distribution channel.');
  if (
    s.statements.some(
      (r) => r.editionId === e.id && r.projectId === p.id && r.period === input.period && r.channel === input.channel,
    )
  ) {
    throw Error('A statement already exists for this edition, month and channel. Review existing record.');
  }
  const reportRef = required(input.reportRef, 120, 'demo sales report reference');
  const amount = calculateRoyalty(input.units, input.netRate);
  const statement: Statement = {
    id: nextId('DEMO-ROY-', s.statements),
    projectId: p.id,
    authorId: p.authorId,
    bookId: p.bookId,
    editionId: e.id,
    title: p.title,
    format: e.format,
    period: input.period,
    channel: input.channel,
    reportRef,
    units: input.units,
    netRate: input.netRate,
    amount,
    plan: p.plan.name,
    at,
    status: 'Pending',
    publishedToAuthor: true,
    publishedAt: at,
  };
  return { ...s, statements: [...s.statements, statement] };
}

export function createDetailedRoyaltyStatement(
  s: RoyaltyState,
  p: Project,
  input: {
    editionId?: string;
    period: string;
    channel: Channel;
    reportRef: string;
    paperbackQty: number;
    paperbackRate: number;
    ebookQty: number;
    ebookRate: number;
    plan?: string;
    royaltyRateLabel?: string;
    contractualRoyaltyTerms?: string;
    isbn?: string;
    editionLabel?: string;
    status: 'Pending' | 'Processing' | 'Paid';
    utrReference?: string;
    paymentDate?: string;
    notes?: string;
    reviewed: boolean;
    publishToAuthor?: boolean;
    actor?: string;
  },
  at: string,
): RoyaltyState {
  validTime(at);
  if (!input.reviewed) {
    throw Error('Confirm that you have reviewed the net sales figures and royalty rates.');
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period) || input.period > '9999-12' || input.period < '1900-01') {
    throw Error('Choose a valid sales month.');
  }
  if (!channels.includes(input.channel)) throw Error('Select a distribution channel.');

  // Validate format/channel compatibility
  const channelFormats = CHANNEL_SUPPORTED_FORMATS[input.channel];
  if (input.paperbackQty > 0 && !channelFormats.includes('paperback') && !channelFormats.includes('hardcover')) {
    throw Error(`${CHANNEL_DISPLAY_NAMES[input.channel]} supports eBook sales only. Set Paperback copies to 0.`);
  }
  if (input.ebookQty > 0 && !channelFormats.includes('ebook')) {
    throw Error(`${CHANNEL_DISPLAY_NAMES[input.channel]} supports print copies only. Set eBook copies to 0.`);
  }

  const calc = calculateCombinedRoyalty(
    input.paperbackQty,
    input.paperbackRate,
    input.ebookQty,
    input.ebookRate,
  );
  const reportRef = required(input.reportRef, 120, 'sales report reference');
  const edition =
    (input.editionId ? p.editions.find((e) => e.id === input.editionId) : undefined) ??
    p.editions[0];
  const format: Format =
    edition?.format ??
    (input.paperbackQty === 0 && input.ebookQty > 0 ? 'ebook' : 'paperback');
  const editionId = edition?.id ?? `${p.id}-E01`;

  if (
    s.statements.some(
      (r) =>
        r.editionId === editionId &&
        r.projectId === p.id &&
        r.period === input.period &&
        r.channel === input.channel,
    )
  ) {
    throw Error('A statement already exists for this book edition, month and channel.');
  }

  let utrReference = input.utrReference?.trim().slice(0, 120) || undefined;
  let paymentDate: string | undefined;
  if (input.status === 'Paid') {
    utrReference = required(utrReference ?? '', 120, 'UTR / payout reference');
    if (s.events.some((e) => e.action === 'settled' && e.reference.toLowerCase() === utrReference!.toLowerCase())) {
      throw Error('Payout UTR reference already used.');
    }
    paymentDate = input.paymentDate ? validDateOnly(input.paymentDate, 'payment date') : at.slice(0, 10);
  }

  const id = nextId('DEMO-ROY-', s.statements);
  const actor = input.actor?.trim() || 'Admin';
  const publishToAuthor = input.publishToAuthor !== false;
  const statement: Statement = {
    id,
    projectId: p.id,
    authorId: p.authorId,
    bookId: p.bookId,
    editionId,
    title: p.title,
    format,
    period: input.period,
    channel: input.channel,
    reportRef,
    units: calc.totalUnits,
    netRate: calc.blendedRate,
    amount: calc.totalAmount,
    plan: (input.plan?.trim() || p.plan.name).slice(0, 60),
    at,
    status: input.status === 'Paid' && calc.totalAmount === 0 ? 'Pending' : input.status,
    paperbackQty: input.paperbackQty,
    paperbackRate: input.paperbackRate,
    ebookQty: input.ebookQty,
    ebookRate: input.ebookRate,
    royaltyRateLabel: (input.royaltyRateLabel?.trim() || '100% Net Profit').slice(0, 60),
    ...(input.contractualRoyaltyTerms ? { contractualRoyaltyTerms: input.contractualRoyaltyTerms.slice(0, 140) } : {}),
    ...(input.isbn ? { isbn: input.isbn.slice(0, 40) } : {}),
    ...(input.editionLabel ? { editionLabel: input.editionLabel.slice(0, 100) } : {}),
    ...(utrReference ? { utrReference } : {}),
    ...(paymentDate ? { paymentDate } : {}),
    ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, 500) } : {}),
    publishedToAuthor: publishToAuthor,
    ...(publishToAuthor ? { publishedAt: at } : {}),
    updatedAt: at,
    auditTrail: [
      {
        id: `AUD-${id}-1`,
        at,
        actor,
        action: 'created',
        note: publishToAuthor
          ? 'Manual royalty statement reviewed and published to Author Portal.'
          : 'Manual royalty statement saved as internal draft (not yet published to Author Portal).',
        nextAmount: calc.totalAmount,
      },
    ],
  };

  let nextEvents = s.events;
  if (statement.status === 'Paid' && statement.amount > 0 && utrReference) {
    const evt: Settlement = {
      id: nextId('DEMO-RPAY-', s.events),
      statementId: id,
      action: 'settled',
      amount: statement.amount,
      reference: utrReference,
      reason: 'Settled upon statement entry',
      previousEventId: null,
      at,
      paymentDate,
      actor,
    };
    nextEvents = [...s.events, evt];
  }

  return { ...s, statements: [...s.statements, statement], events: nextEvents };
}

/**
 * Auditable edit for unpaid statements (Pending / Processing).
 * Settled (Paid) financial records CANNOT be silently modified or deleted.
 */
export function editRoyaltyStatement(
  s: RoyaltyState,
  statementId: string,
  input: {
    period: string;
    channel: Channel;
    reportRef: string;
    paperbackQty: number;
    paperbackRate: number;
    ebookQty: number;
    ebookRate: number;
    royaltyRateLabel?: string;
    notes?: string;
    publishToAuthor?: boolean;
    editReason: string;
    actor?: string;
  },
  at: string,
): RoyaltyState {
  validTime(at);
  const existing = find(s, statementId);
  if (existing.status === 'Paid') {
    throw Error(
      'Settled royalty statements cannot be edited or deleted. Reverse the settlement with a documented reason first.',
    );
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period) || input.period > '9999-12' || input.period < '1900-01') {
    throw Error('Choose a valid sales month.');
  }
  if (!channels.includes(input.channel)) throw Error('Select a distribution channel.');

  const channelFormats = CHANNEL_SUPPORTED_FORMATS[input.channel];
  if (input.paperbackQty > 0 && !channelFormats.includes('paperback') && !channelFormats.includes('hardcover')) {
    throw Error(`${CHANNEL_DISPLAY_NAMES[input.channel]} supports eBook sales only.`);
  }
  if (input.ebookQty > 0 && !channelFormats.includes('ebook')) {
    throw Error(`${CHANNEL_DISPLAY_NAMES[input.channel]} supports print sales only.`);
  }

  if (
    s.statements.some(
      (r) =>
        r.id !== statementId &&
        r.editionId === existing.editionId &&
        r.projectId === existing.projectId &&
        r.period === input.period &&
        r.channel === input.channel,
    )
  ) {
    throw Error('Another statement already exists for this edition, month, and channel.');
  }

  const reportRef = required(input.reportRef, 120, 'sales report reference');
  const editReason = required(input.editReason, 300, 'correction or update note');
  const calc = calculateCombinedRoyalty(
    input.paperbackQty,
    input.paperbackRate,
    input.ebookQty,
    input.ebookRate,
  );
  const actor = input.actor?.trim() || 'Admin';
  const prevTrail = existing.auditTrail ?? [];
  const nextPublish =
    input.publishToAuthor !== undefined ? input.publishToAuthor : existing.publishedToAuthor !== false;
  const auditEntry: StatementAuditEntry = {
    id: `AUD-${statementId}-${prevTrail.length + 1}`,
    at,
    actor,
    action: 'edited',
    note: editReason,
    previousAmount: existing.amount,
    nextAmount: calc.totalAmount,
  };

  const updated: Statement = {
    ...existing,
    period: input.period,
    channel: input.channel,
    reportRef,
    units: calc.totalUnits,
    netRate: calc.blendedRate,
    amount: calc.totalAmount,
    paperbackQty: input.paperbackQty,
    paperbackRate: input.paperbackRate,
    ebookQty: input.ebookQty,
    ebookRate: input.ebookRate,
    royaltyRateLabel: (input.royaltyRateLabel?.trim() || existing.royaltyRateLabel || '100% Net Profit').slice(0, 60),
    notes: input.notes?.trim() ? input.notes.trim().slice(0, 500) : undefined,
    publishedToAuthor: nextPublish,
    publishedAt: nextPublish ? existing.publishedAt ?? at : existing.publishedAt,
    updatedAt: at,
    auditTrail: [...prevTrail, auditEntry],
  };

  return {
    ...s,
    statements: s.statements.map((x) => (x.id === statementId ? updated : x)),
  };
}

export function publishStatementToAuthor(
  s: RoyaltyState,
  statementId: string,
  actor: string,
  at: string,
): RoyaltyState {
  validTime(at);
  const existing = find(s, statementId);
  if (existing.publishedToAuthor !== false) return s;
  const prevTrail = existing.auditTrail ?? [];
  const entry: StatementAuditEntry = {
    id: `AUD-${statementId}-${prevTrail.length + 1}`,
    at,
    actor: actor.trim() || 'Admin',
    action: 'published',
    note: 'Verified statement published to Author Portal.',
    nextAmount: existing.amount,
  };
  return {
    ...s,
    statements: s.statements.map((x) =>
      x.id === statementId
        ? {
            ...x,
            publishedToAuthor: true,
            publishedAt: at,
            updatedAt: at,
            auditTrail: [...prevTrail, entry],
          }
        : x,
    ),
  };
}

function find(s: RoyaltyState, id: string) {
  const r = s.statements.find((x) => x.id === id);
  if (!r) throw Error('Statement not found.');
  return r;
}

export function markProcessing(s: RoyaltyState, id: string) {
  const r = find(s, id);
  if (r.status !== 'Pending' || r.amount === 0) {
    throw Error('Only a positive pending royalty can move to processing.');
  }
  return {
    ...s,
    statements: s.statements.map((x) => (x.id === id ? { ...x, status: 'Processing' as const } : x)),
  };
}

export function settleRoyalty(
  s: RoyaltyState,
  id: string,
  reference: string,
  confirmed: boolean,
  at: string,
  options?: { paymentDate?: string; actor?: string },
) {
  const r = find(s, id);
  validTime(at);
  if (r.status === 'Paid' || !confirmed || r.amount <= 0) {
    throw Error('Confirm an unpaid positive demo royalty.');
  }
  const ref = required(reference, 120, 'payout UTR reference');
  if (s.events.some((e) => e.action === 'settled' && e.reference.toLowerCase() === ref.toLowerCase())) {
    throw Error('Payout reference already used.');
  }
  const paymentDate = options?.paymentDate
    ? validDateOnly(options.paymentDate, 'payment date')
    : at.slice(0, 10);
  const actor = options?.actor?.trim() || 'Admin';
  const last = s.events.filter((e) => e.statementId === id).at(-1);
  const event: Settlement = {
    id: nextId('DEMO-RPAY-', s.events),
    statementId: id,
    action: 'settled',
    amount: r.amount,
    reference: ref,
    reason: 'Verified manual payout recorded',
    previousEventId: last?.id ?? null,
    at,
    paymentDate,
    actor,
  };
  const prevTrail = r.auditTrail ?? [];
  const auditEntry: StatementAuditEntry = {
    id: `AUD-${id}-${prevTrail.length + 1}`,
    at,
    actor,
    action: 'settled',
    note: `Marked Paid via UTR ${ref} on ${paymentDate}.`,
    nextAmount: r.amount,
  };
  return {
    ...s,
    statements: s.statements.map((x) =>
      x.id === id
        ? {
            ...x,
            status: 'Paid' as const,
            utrReference: ref,
            paymentDate,
            publishedToAuthor: true,
            publishedAt: x.publishedAt ?? at,
            updatedAt: at,
            auditTrail: [...prevTrail, auditEntry],
          }
        : x,
    ),
    events: [...s.events, event],
  };
}

/**
 * Consolidated author-wise settlement covering one or more eligible unpaid statements
 * belonging to the same author under a single verified UTR and payment date, while
 * preserving individual statement allocations and append-only audit events.
 */
export function settleAuthorRoyaltyBatch(
  s: RoyaltyState,
  input: {
    authorId: string;
    authorName: string;
    statementIds: string[];
    utrReference: string;
    paymentDate: string;
    confirmed: boolean;
    bankVerified: boolean;
    bankSummary?: string;
    notes?: string;
    actor?: string;
  },
  at: string,
): { state: RoyaltyState; batch: SettlementBatch } {
  validTime(at);
  if (!input.confirmed) {
    throw Error('Confirm that the bank or UPI transfer has been completed before recording payment.');
  }
  if (!input.bankVerified) {
    throw Error(
      'Author bank details must be verified in the canonical Author Profile before recording a payout.',
    );
  }
  const uniqueIds = Array.from(new Set(input.statementIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw Error('Select at least one pending royalty statement to settle.');
  }
  const utr = required(input.utrReference, 120, 'UTR / payment reference');
  const paymentDate = validDateOnly(input.paymentDate, 'payment date');

  if (
    s.events.some((e) => e.action === 'settled' && e.reference.toLowerCase() === utr.toLowerCase()) ||
    (s.settlementBatches ?? []).some((b) => b.utrReference.toLowerCase() === utr.toLowerCase())
  ) {
    throw Error('This UTR / payment reference has already been used in a prior settlement.');
  }

  const targets = uniqueIds.map((id) => find(s, id));
  for (const st of targets) {
    if (st.authorId !== input.authorId) {
      throw Error('Consolidated settlements can only include statements belonging to the same author.');
    }
    if (st.status === 'Paid') {
      throw Error(`Statement ${st.id} is already settled and cannot be settled again.`);
    }
    if (st.amount <= 0) {
      throw Error(`Statement ${st.id} has zero payable royalty.`);
    }
  }

  const actor = input.actor?.trim() || 'Admin';
  const existingBatches = s.settlementBatches ?? [];
  const batchId = nextId('VCH-PAY-', existingBatches);
  const allocations: SettlementBatchAllocation[] = targets.map((st) => ({
    statementId: st.id,
    title: st.title,
    period: st.period,
    channel: st.channel,
    amount: st.amount,
  }));
  const totalAmount = allocations.reduce((sum, a) => sum + a.amount, 0);

  let nextEvents = [...s.events];
  const targetSet = new Set(uniqueIds);
  const nextStatements = s.statements.map((st) => {
    if (!targetSet.has(st.id)) return st;
    const last = nextEvents.filter((e) => e.statementId === st.id).at(-1);
    const evt: Settlement = {
      id: nextId('DEMO-RPAY-', nextEvents),
      statementId: st.id,
      action: 'settled',
      amount: st.amount,
      reference: utr,
      reason:
        uniqueIds.length > 1
          ? `Consolidated payout (${batchId} · ${uniqueIds.length} statements)`
          : `Verified manual payout (${batchId})`,
      previousEventId: last?.id ?? null,
      at,
      paymentDate,
      batchId,
      actor,
    };
    nextEvents = [...nextEvents, evt];
    const prevTrail = st.auditTrail ?? [];
    const auditEntry: StatementAuditEntry = {
      id: `AUD-${st.id}-${prevTrail.length + 1}`,
      at,
      actor,
      action: 'settled',
      note: `Settled via ${batchId} · UTR ${utr} (${paymentDate}).`,
      nextAmount: st.amount,
    };
    return {
      ...st,
      status: 'Paid' as const,
      utrReference: utr,
      paymentDate,
      settlementBatchId: batchId,
      publishedToAuthor: true,
      publishedAt: st.publishedAt ?? at,
      updatedAt: at,
      auditTrail: [...prevTrail, auditEntry],
    };
  });

  const batch: SettlementBatch = {
    id: batchId,
    authorId: input.authorId,
    authorName: input.authorName,
    utrReference: utr,
    paymentDate,
    totalAmount,
    allocations,
    ...(input.bankSummary ? { bankSummary: input.bankSummary } : {}),
    ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, 400) } : {}),
    recordedBy: actor,
    at,
  };

  return {
    state: {
      ...s,
      statements: nextStatements,
      events: nextEvents,
      settlementBatches: [...existingBatches, batch],
    },
    batch,
  };
}

export function reverseRoyalty(s: RoyaltyState, id: string, reason: string, at: string, actor = 'Admin') {
  const r = find(s, id);
  validTime(at);
  const last = s.events.filter((e) => e.statementId === id).at(-1);
  if (r.status !== 'Paid' || last?.action !== 'settled') {
    throw Error('Only the current settlement can be reversed.');
  }
  const cleanReason = required(reason, 500, 'correction reason');
  const event: Settlement = {
    id: nextId('DEMO-RPAY-', s.events),
    statementId: id,
    action: 'reversed',
    amount: last.amount,
    reference: last.reference,
    reason: cleanReason,
    previousEventId: last.id,
    at,
    actor,
  };
  const prevTrail = r.auditTrail ?? [];
  const auditEntry: StatementAuditEntry = {
    id: `AUD-${id}-${prevTrail.length + 1}`,
    at,
    actor,
    action: 'reversed',
    note: `Settlement reversed: ${cleanReason}`,
    previousAmount: r.amount,
    nextAmount: r.amount,
  };
  return {
    ...s,
    statements: s.statements.map((x) =>
      x.id === id
        ? {
            ...x,
            status: 'Pending' as const,
            updatedAt: at,
            auditTrail: [...prevTrail, auditEntry],
          }
        : x,
    ),
    events: [...s.events, event],
  };
}

export function royaltyTotals(s: RoyaltyState) {
  return s.statements.reduce(
    (t, r) => ({
      units: t.units + r.units,
      earned: t.earned + r.amount,
      paid: t.paid + (r.status === 'Paid' ? r.amount : 0),
      pending: t.pending + (r.status === 'Paid' ? 0 : r.amount),
    }),
    { units: 0, earned: 0, paid: 0, pending: 0 },
  );
}

export type MonthlyRoyaltyPoint = {
  period: string;
  label: string;
  shortLabel: string;
  units: number;
  earned: number;
  paid: number;
  pending: number;
  paperbackAmount: number;
  ebookAmount: number;
  statementCount: number;
};

export function buildMonthlyRoyaltySeries(statements: Statement[]): MonthlyRoyaltyPoint[] {
  const map = new Map<string, MonthlyRoyaltyPoint>();
  for (const st of statements) {
    const existing = map.get(st.period) ?? {
      period: st.period,
      label: formatPeriodLabel(st.period),
      shortLabel: formatPeriodShort(st.period),
      units: 0,
      earned: 0,
      paid: 0,
      pending: 0,
      paperbackAmount: 0,
      ebookAmount: 0,
      statementCount: 0,
    };
    const pbAmt =
      st.paperbackQty !== undefined
        ? (st.paperbackQty ?? 0) * (st.paperbackRate ?? 0)
        : st.format !== 'ebook'
          ? st.amount
          : 0;
    const ebAmt =
      st.ebookQty !== undefined
        ? (st.ebookQty ?? 0) * (st.ebookRate ?? 0)
        : st.format === 'ebook'
          ? st.amount
          : 0;
    existing.units += st.units;
    existing.earned += st.amount;
    existing.paid += st.status === 'Paid' ? st.amount : 0;
    existing.pending += st.status === 'Paid' ? 0 : st.amount;
    existing.paperbackAmount += pbAmt;
    existing.ebookAmount += ebAmt;
    existing.statementCount += 1;
    map.set(st.period, existing);
  }
  return Array.from(map.values()).sort((a, b) => a.period.localeCompare(b.period));
}

export type ChannelRoyaltySummary = {
  channel: Channel;
  displayName: string;
  statements: number;
  units: number;
  paperbackUnits: number;
  ebookUnits: number;
  earned: number;
  paid: number;
  pending: number;
  sharePct: number;
};

export function buildChannelRoyaltySummary(statements: Statement[]): ChannelRoyaltySummary[] {
  const totalEarned = statements.reduce((sum, s) => sum + s.amount, 0);
  return channels
    .map((ch) => {
      const items = statements.filter((s) => s.channel === ch);
      const earned = items.reduce((sum, s) => sum + s.amount, 0);
      const paid = items.filter((s) => s.status === 'Paid').reduce((sum, s) => sum + s.amount, 0);
      const units = items.reduce((sum, s) => sum + s.units, 0);
      const paperbackUnits = items.reduce(
        (sum, s) => sum + (s.paperbackQty ?? (s.format !== 'ebook' ? s.units : 0)),
        0,
      );
      const ebookUnits = items.reduce(
        (sum, s) => sum + (s.ebookQty ?? (s.format === 'ebook' ? s.units : 0)),
        0,
      );
      return {
        channel: ch,
        displayName: CHANNEL_DISPLAY_NAMES[ch],
        statements: items.length,
        units,
        paperbackUnits,
        ebookUnits,
        earned,
        paid,
        pending: earned - paid,
        sharePct: totalEarned > 0 ? Math.round((earned / totalEarned) * 100) : 0,
      };
    })
    .filter((row) => row.statements > 0)
    .sort((a, b) => b.earned - a.earned);
}

export function royaltyRows(s: RoyaltyState, authors: AuthorRef[]): RecordRow[] {
  return s.statements.map((r) => ({
    id: r.id,
    name: r.title,
    detail:
      (authors.find((a) => a.id === r.authorId)?.name ?? r.authorId) +
      ' · ' +
      r.period +
      ' · ' +
      r.channel,
    status: r.status,
    amount: r.amount,
    note: 'Royalty statement.',
  }));
}

export function authorRoyaltyView(s: RoyaltyState, authorId: string, projectId: string) {
  return s.statements
    .filter(
      (r) =>
        r.authorId === authorId &&
        r.projectId === projectId &&
        r.publishedToAuthor !== false,
    )
    .map((r) => ({
      id: r.id,
      title: r.title,
      format: r.format,
      period: r.period,
      channel: r.channel,
      units: r.units,
      netRate: r.netRate,
      amount: r.amount,
      status: r.status,
      settlements: s.events
        .filter((e) => e.statementId === r.id)
        .map((e) => ({ action: e.action, amount: e.amount, at: e.at })),
    }));
}

export function royaltyCsv(s: RoyaltyState) {
  const safe = (v: string | number) => {
    let x = String(v);
    if (/^[\s]*[=+\-@]|^[\t\r\n]/.test(x)) x = "'" + x;
    return '"' + x.replaceAll('"', '""') + '"';
  };
  return [
    [
      'Statement ID',
      'Author ID',
      'Book ID',
      'Edition ID',
      'Month',
      'Channel',
      'Paperback copies',
      'Paperback net rate INR',
      'eBook copies',
      'eBook net rate INR',
      'Net units',
      'Net royalty per unit INR',
      'Recorded royalty INR',
      'Status',
      'Payment Date',
      'UTR Reference',
      'Report reference',
    ],
    ...s.statements.map((r) => [
      r.id,
      r.authorId,
      r.bookId,
      r.editionId,
      r.period,
      r.channel,
      r.paperbackQty ?? (r.format !== 'ebook' ? r.units : 0),
      ((r.paperbackRate ?? (r.format !== 'ebook' ? r.netRate : 0)) / 100).toFixed(2),
      r.ebookQty ?? (r.format === 'ebook' ? r.units : 0),
      ((r.ebookRate ?? (r.format === 'ebook' ? r.netRate : 0)) / 100).toFixed(2),
      r.units,
      (r.netRate / 100).toFixed(2),
      (r.amount / 100).toFixed(2),
      r.status,
      r.paymentDate ?? '',
      r.status === 'Paid' ? (r.utrReference ?? '') : '',
      r.reportRef,
    ]),
  ]
    .map((row) => row.map(safe).join(','))
    .join('\r\n');
}
