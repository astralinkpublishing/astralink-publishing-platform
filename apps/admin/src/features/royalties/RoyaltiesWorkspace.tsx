import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookPlus,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Landmark,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings2,
  Wallet,
  X,
} from 'lucide-react';
import { money } from '../../domain/workspace';
import { parseRupees } from '../billing/ledgerModel';
import {
  CHANNEL_DISPLAY_NAMES,
  MONTH_OPTIONS,
  buildMonthlyRoyaltySeries,
  channels,
  createDetailedRoyaltyStatement,
  editRoyaltyStatement,
  formatPeriodLabel,
  getAllowedChannelsForBook,
  publishStatementToAuthor,
  reconcileLiveBooksForRoyalties,
  reverseRoyalty,
  royaltyTotals,
  settleAuthorRoyaltyBatch,
} from './royaltyModel';
import type {
  Channel,
  RegisteredRoyaltyBook,
  RoyaltyState,
  SettlementBatch,
  Statement,
} from './royaltyModel';
import type { AuthorRef, Plan, Project, ProjectState } from '../projects/projectModel';
import type { Author } from '../authors/crmModel';
import type { AgreementState } from '../agreements/agreementModel';
import type { OpsState } from '../books/distributionModel';
import {
  bankVerificationLabel,
  hasBankDetailsProvided,
  maskAccountNumber,
  resolveBankVerificationStatus,
} from '../authors/authorProfileModel';
import {
  downloadPremiumBatchVoucherPdf,
  downloadPremiumStatementVoucherFromRecord,
} from './royaltyBrandedPdf';
import {
  PLAN_DEFAULT_ROYALTY_PCT,
  clampRoyaltyPct,
  computeFormatAutoSplit,
  deriveStatementFinancialSplit,
  encodeGrossPoolInNotes,
  exportAdminRoyaltyStatements,
  formatRoyaltyShareLabel,
  getChannelStrictFormats,
  resolveBookDisplayPlan,
  resolveBookRoyaltyPct,
  stripGrossPoolFromNotes,
} from './royaltySplitAndExport';
import type {
  BookRoyaltyConfig,
  BookRoyaltyConfigMap,
  ExportStatusScope,
  RoyaltyEntryMode,
} from './royaltySplitAndExport';
import { ConnectedAuthorIdentityAdapter } from '../../backend/repositories';
import { publishingApiUrl } from '../../backend/publishingOperations';
import { hydrateCanonicalAuthor } from '../../firebase/authorPortalStore';
import MonthlyRoyaltyChart from './MonthlyRoyaltyChart';
import { ChannelLabel } from './ChannelBrandMark';
import { Button, Dialog, EmptyState, Input, Select, Status } from '@/design-system';
import type { StatusTone } from '@/design-system';
import { cn } from '@/lib/utils';

export type RoyaltiesWorkspaceProps = {
  state: RoyaltyState;
  projects: ProjectState;
  authors: Array<AuthorRef & Partial<Author>>;
  agreements?: AgreementState;
  ops?: OpsState;
  previewMode?: boolean;
  getBearerToken?: () => Promise<string | null>;
  focusedAuthorId?: string;
  defaultActor?: string;
  bookConfigs?: BookRoyaltyConfigMap;
  onSaveBookConfig?: (config: BookRoyaltyConfig) => Promise<void> | void;
  onChange: (s: RoyaltyState) => void | Promise<void>;
  onOpenAuthor?: (authorId: string) => void;
  selected: string;
  navigate: (id: string) => void;
};

type TabId = 'statements' | 'payouts';
type StatusPillFilter = 'all' | 'pending' | 'paid';

function getTodayIstIso(): string {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

const currentIstYear = Number(getTodayIstIso().slice(0, 4));
const YEAR_OPTIONS = Array.from({ length: 8 }, (_, idx) => String(currentIstYear - idx));

function parseMoneyPaise(raw: string): number {
  const t = raw.trim();
  if (!t || /^0+(\.0{1,2})?$/.test(t)) return 0;
  return parseRupees(t);
}

function paiseToInput(paise?: number): string {
  if (!paise) return '0';
  return (paise / 100).toFixed(2).replace(/\.00$/, '');
}

function bankStatusTone(status: ReturnType<typeof resolveBankVerificationStatus>): StatusTone {
  if (status === 'verified') return 'success';
  if (status === 'reverification_required') return 'danger';
  if (status === 'pending_verification') return 'warning';
  return 'neutral';
}

function channelPickerLabel(ch: Channel): string {
  if (ch === 'Amazon India') return 'Amazon India (Paperback)';
  if (ch === 'Flipkart') return 'Flipkart (Paperback)';
  if (ch === 'Amazon Kindle') return 'Amazon Kindle (eBook)';
  if (ch === 'Google Play Books') return 'Google Play Books (eBook)';
  return CHANNEL_DISPLAY_NAMES[ch] ?? ch;
}

function normalizeProjectForRoyalties(rawProject: Project): Project {
  if (rawProject.editions && rawProject.editions.length > 0 && rawProject.bookId?.trim()) {
    return rawProject;
  }
  const fallbackEditions: Project['editions'] =
    rawProject.editions && rawProject.editions.length > 0
      ? rawProject.editions
      : [
          {
            id: `${rawProject.id}-ed-paperback`,
            format: 'paperback',
            language: 'English',
            isbnStatus: 'not_recorded',
          },
          {
            id: `${rawProject.id}-ed-ebook`,
            format: 'ebook',
            language: 'English',
            isbnStatus: 'not_recorded',
          },
        ];
  return {
    ...rawProject,
    bookId: rawProject.bookId?.trim() || rawProject.id,
    editions: fallbackEditions,
  };
}

export default function RoyaltiesWorkspace({
  state,
  projects,
  authors,
  agreements = [],
  ops,
  previewMode = false,
  getBearerToken,
  focusedAuthorId,
  defaultActor = 'Admin',
  bookConfigs = {},
  onSaveBookConfig,
  onChange,
  onOpenAuthor,
  selected,
  navigate,
}: RoyaltiesWorkspaceProps) {
  const todayIst = useMemo(() => getTodayIstIso(), []);
  const activeTab: TabId =
    selected === 'payouts' || selected === 'payout-approvals' || selected === 'settlements'
      ? 'payouts'
      : 'statements';

  const [liveAuthorsById, setLiveAuthorsById] = useState<Record<string, Author>>({});
  const [locallyAddedProjects, setLocallyAddedProjects] = useState<Project[]>([]);

  const [showChart, setShowChart] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  // Export scope filter (Paid / Pending / All)
  const [exportScope, setExportScope] = useState<ExportStatusScope>('all');

  // Minimalist Filters for Tab 1
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusPillFilter>('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState('all');

  // Royalty % Settings Modal state
  const [pctSettingsOpen, setPctSettingsOpen] = useState(false);
  const [pctDrafts, setPctDrafts] = useState<Record<string, string>>({});
  const [pctSavingId, setPctSavingId] = useState('');

  // + Add / Edit Royalty Drawer state
  const [formOpen, setFormOpen] = useState(false);
  const [editingStmt, setEditingStmt] = useState<Statement | null>(null);
  const [entryMode, setEntryMode] = useState<RoyaltyEntryMode>('total_pool');
  const [fProjectId, setFProjectId] = useState('');
  const [fRoyaltyPct, setFRoyaltyPct] = useState('80');
  const [fMonth, setFMonth] = useState(todayIst.slice(5, 7));
  const [fYear, setFYear] = useState(String(currentIstYear));
  const [fChannel, setFChannel] = useState<Channel>('Amazon India');
  const [fPbQty, setFPbQty] = useState('1');
  const [fPbInput, setFPbInput] = useState('0');
  const [fEbQty, setFEbQty] = useState('1');
  const [fEbInput, setFEbInput] = useState('0');
  const [fNotes, setFNotes] = useState('');
  const [fEditReason, setFEditReason] = useState('');
  const [fVerified, setFVerified] = useState(false);
  const [fSaving, setFSaving] = useState(false);
  const [fError, setFError] = useState('');

  // Reverse dialog state
  const [reverseTarget, setReverseTarget] = useState<Statement | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // Add Old Book dialog state (with Other / Custom Plan + Royalty %)
  const [oldBookOpen, setOldBookOpen] = useState(false);
  const [obAuthorId, setObAuthorId] = useState(authors[0]?.id ?? '');
  const [obTitle, setObTitle] = useState('');
  const [obLang, setObLang] = useState('Hindi');
  const [obFormat, setObFormat] = useState<'paperback' | 'ebook' | 'both'>('paperback');
  const [obPlan, setObPlan] = useState<'Orbit' | 'Galaxy' | 'Infinity' | 'Elite' | 'Other'>('Infinity');
  const [obCustomPlanName, setObCustomPlanName] = useState('');
  const [obCustomPlanDetails, setObCustomPlanDetails] = useState('');
  const [obRoyaltyPct, setObRoyaltyPct] = useState('100');
  const [obBusy, setObBusy] = useState(false);
  const [obError, setObError] = useState('');

  // Payout modal state
  const [payoutAuthorId, setPayoutAuthorId] = useState<string | null>(null);
  const [payoutSelectedIds, setPayoutSelectedIds] = useState<string[]>([]);
  const [payoutUtr, setPayoutUtr] = useState('');
  const [payoutDate, setPayoutDate] = useState(todayIst);
  const [payoutNote, setPayoutNote] = useState('');
  const [payoutConfirmed, setPayoutConfirmed] = useState(false);
  const [payoutSaving, setPayoutSaving] = useState(false);
  const [payoutError, setPayoutError] = useState('');
  const [lastBatch, setLastBatch] = useState<SettlementBatch | null>(null);

  // Hydrate canonical author profiles (bank verification & bankDetails) in connected mode
  useEffect(() => {
    if (previewMode || !getBearerToken) return;
    const apiBaseUrl = publishingApiUrl();
    if (!apiBaseUrl) return;
    let alive = true;
    const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });
    const relevantAuthorIds = Array.from(
      new Set([
        ...state.statements
          .filter((s) => s.publishedToAuthor === true && s.status !== 'Paid' && s.amount > 0)
          .map((s) => s.authorId),
        ...(focusedAuthorId ? [focusedAuthorId] : []),
        ...(payoutAuthorId ? [payoutAuthorId] : []),
      ]),
    );
    void (async () => {
      try {
        const dir = await adapter.listAuthorDirectory().catch(() => ({ items: [] }));
        const nextMap: Record<string, Author> = {};
        for (const item of dir.items) {
          const id = typeof item.id === 'string' ? item.id : '';
          if (!id) continue;
          const base = authors.find((a) => a.id === id) as Partial<Author> | undefined;
          nextMap[id] = hydrateCanonicalAuthor(item, base);
        }
        await Promise.all(
          relevantAuthorIds.map(async (aid) => {
            const prof = await adapter.getAdminAuthorProfile(aid).catch(() => null);
            if (prof?.author) {
              const base =
                nextMap[aid] ?? (authors.find((a) => a.id === aid) as Partial<Author> | undefined);
              nextMap[aid] = hydrateCanonicalAuthor(prof.author, base);
            }
          }),
        );
        if (alive && Object.keys(nextMap).length > 0) {
          setLiveAuthorsById((prev) => ({ ...prev, ...nextMap }));
        }
      } catch {
        // Keep prop snapshot on network error
      }
    })();
    return () => {
      alive = false;
    };
  }, [previewMode, getBearerToken, state.statements.length, focusedAuthorId, payoutAuthorId, authors]);

  const mergedAuthors = useMemo(() => {
    const byId = new Map<string, AuthorRef & Partial<Author>>();
    for (const a of authors) byId.set(a.id, a);
    for (const [id, live] of Object.entries(liveAuthorsById)) {
      byId.set(id, { ...byId.get(id), ...live });
    }
    return Array.from(byId.values());
  }, [authors, liveAuthorsById]);

  const authorMap = useMemo(() => new Map(mergedAuthors.map((a) => [a.id, a])), [mergedAuthors]);
  const authorNameMap = useMemo(
    () => new Map(mergedAuthors.map((a) => [a.id, a.name || a.id])),
    [mergedAuthors],
  );

  const allProjects = useMemo(() => {
    const byId = new Map<string, Project>();
    for (const p of projects) byId.set(p.id, p);
    for (const lp of locallyAddedProjects) byId.set(lp.id, lp);
    return Array.from(byId.values());
  }, [projects, locallyAddedProjects]);

  const registeredBooks = useMemo<RegisteredRoyaltyBook[]>(
    () => reconcileLiveBooksForRoyalties(state, allProjects, mergedAuthors, agreements, ops),
    [state, allProjects, mergedAuthors, agreements, ops],
  );

  const selectableProjects = useMemo<RegisteredRoyaltyBook[]>(() => {
    const byId = new Map<string, RegisteredRoyaltyBook>();
    for (const b of registeredBooks) byId.set(b.projectId, b);
    for (const rawProj of allProjects) {
      if (byId.has(rawProj.id) || (rawProj.state as string) === 'pending_payment') continue;
      const p = normalizeProjectForRoyalties(rawProj);
      const nowIso = new Date().toISOString();
      byId.set(p.id, {
        projectId: p.id,
        bookId: p.bookId,
        authorId: p.authorId,
        authorName: authorMap.get(p.authorId)?.name ?? p.authorId,
        title: p.title,
        planName: p.plan?.name ?? 'Infinity',
        contractualRoyaltyTerms: '',
        royaltyPrintPct: 100,
        royaltyEbookPct: 100,
        supportedFormats: Array.from(new Set(p.editions.map((e) => e.format))),
        editions: p.editions.map((e) => ({
          editionId: e.id,
          format: e.format,
          language: e.language,
          isbn: '',
          isbnStatus: e.isbnStatus ?? 'not_recorded',
        })),
        liveStatus: 'live',
        registeredAt: nowIso,
        lastSyncedAt: nowIso,
        source: 'project_live',
        ...(rawProj.isInternalTestRecord
          ? { isInternalTestRecord: true, excludeFromCommercialReporting: true }
          : {}),
      });
    }
    return Array.from(byId.values());
  }, [registeredBooks, allProjects, authorMap]);

  const activeBookForForm = useMemo(
    () =>
      selectableProjects.find((b) => b.projectId === fProjectId) ?? selectableProjects[0] ?? null,
    [selectableProjects, fProjectId],
  );

  const allowedChannels = useMemo(
    () => (activeBookForForm ? getAllowedChannelsForBook(activeBookForForm) : [...channels]),
    [activeBookForForm],
  );

  // Strict platform-format visibility: Amazon India / Flipkart ONLY Paperback; Kindle / Google Play ONLY eBook
  const visibleFormats = useMemo(
    () => getChannelStrictFormats(fChannel, activeBookForForm?.supportedFormats ?? []),
    [fChannel, activeBookForForm],
  );

  useEffect(() => {
    if (!visibleFormats.showPaperback) {
      setFPbInput('0');
    }
    if (!visibleFormats.showEbook) {
      setFEbInput('0');
    }
  }, [visibleFormats.showPaperback, visibleFormats.showEbook]);

  const activePctNum = clampRoyaltyPct(Number(fRoyaltyPct || 0));

  const liveSplit = useMemo(() => {
    try {
      const pb = visibleFormats.showPaperback
        ? computeFormatAutoSplit({
            qty: Number(fPbQty || 0),
            rawInputPaise: parseMoneyPaise(fPbInput),
            royaltyPct: activePctNum,
            mode: entryMode,
          })
        : {
            qty: 0,
            perCopyAuthorRatePaise: 0,
            grossPoolPaise: 0,
            authorSharePaise: 0,
            publisherIncomePaise: 0,
          };
      const eb = visibleFormats.showEbook
        ? computeFormatAutoSplit({
            qty: Number(fEbQty || 0),
            rawInputPaise: parseMoneyPaise(fEbInput),
            royaltyPct: activePctNum,
            mode: entryMode,
          })
        : {
            qty: 0,
            perCopyAuthorRatePaise: 0,
            grossPoolPaise: 0,
            authorSharePaise: 0,
            publisherIncomePaise: 0,
          };
      return {
        pb,
        eb,
        totalCopies:
          (pb.grossPoolPaise > 0 || pb.authorSharePaise > 0 ? pb.qty : 0) +
          (eb.grossPoolPaise > 0 || eb.authorSharePaise > 0 ? eb.qty : 0),
        grossPoolPaise: pb.grossPoolPaise + eb.grossPoolPaise,
        authorSharePaise: pb.authorSharePaise + eb.authorSharePaise,
        publisherIncomePaise: pb.publisherIncomePaise + eb.publisherIncomePaise,
      };
    } catch {
      return null;
    }
  }, [
    visibleFormats.showPaperback,
    visibleFormats.showEbook,
    fPbQty,
    fPbInput,
    fEbQty,
    fEbInput,
    activePctNum,
    entryMode,
  ]);

  const totals = useMemo(() => royaltyTotals(state), [state]);
  const publisherIncomeTotalPaise = useMemo(
    () =>
      state.statements
        .filter((s) => s.publishedToAuthor === true)
        .reduce(
          (sum, s) => sum + deriveStatementFinancialSplit(s, bookConfigs).publisherIncomePaise,
          0,
        ),
    [state.statements, bookConfigs],
  );
  const monthlySeries = useMemo(() => buildMonthlyRoyaltySeries(state.statements), [state.statements]);

  const deepLinkedStatementId = useMemo(
    () => (selected && state.statements.some((s) => s.id === selected) ? selected : null),
    [selected, state.statements],
  );

  const yearsInData = useMemo(
    () => Array.from(new Set(state.statements.map((s) => s.period.slice(0, 4)))).sort().reverse(),
    [state.statements],
  );

  const filteredStatements = useMemo(() => {
    if (deepLinkedStatementId) {
      return state.statements.filter((s) => s.id === deepLinkedStatementId);
    }
    const q = query.trim().toLowerCase();
    return state.statements
      .filter((s) => {
        if (statusFilter === 'paid' && s.status !== 'Paid') return false;
        if (statusFilter === 'pending' && s.status === 'Paid') return false;
        if (yearFilter !== 'all' && !s.period.startsWith(`${yearFilter}-`)) return false;
        if (monthFilter !== 'all' && s.period.slice(5, 7) !== monthFilter) return false;
        if (!q) return true;
        const aName = authorMap.get(s.authorId)?.name ?? s.authorId;
        return `${s.id} ${s.title} ${aName} ${s.authorId} ${s.channel} ${s.utrReference ?? ''}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.period.localeCompare(a.period) || b.id.localeCompare(a.id));
  }, [
    state.statements,
    deepLinkedStatementId,
    statusFilter,
    yearFilter,
    monthFilter,
    query,
    authorMap,
  ]);

  const pendingGroups = useMemo(() => {
    const map = new Map<string, Statement[]>();
    for (const s of state.statements) {
      if (s.publishedToAuthor !== true || s.status === 'Paid' || s.amount <= 0) continue;
      const list = map.get(s.authorId) ?? [];
      list.push(s);
      map.set(s.authorId, list);
    }
    return Array.from(map.entries())
      .map(([authorId, stmts]) => {
        const author = authorMap.get(authorId) ?? null;
        const bankStatus = author ? resolveBankVerificationStatus(author) : 'not_provided';
        const hasBank = author ? hasBankDetailsProvided(author.bankDetails) : false;
        const bankVerified = bankStatus === 'verified' && hasBank;
        const bd = author?.bankDetails;
        const bankSummary = bd?.accountNumber
          ? `${bd.bankName ? `${bd.bankName} · ` : ''}${maskAccountNumber(bd.accountNumber)}${bd.ifscCode ? ` (${bd.ifscCode})` : ''}`
          : bd?.upiId
            ? `UPI: ${bd.upiId}`
            : author?.payoutInfo || 'Bank details not added';
        return {
          authorId,
          authorName: author?.name ?? authorId,
          statements: stmts.sort((a, b) => b.period.localeCompare(a.period)),
          totalPending: stmts.reduce((sum, s) => sum + s.amount, 0),
          bankStatus,
          bankVerified,
          bankSummary,
        };
      })
      .sort((a, b) => {
        if (focusedAuthorId && a.authorId === focusedAuthorId) return -1;
        if (focusedAuthorId && b.authorId === focusedAuthorId) return 1;
        return b.totalPending - a.totalPending;
      });
  }, [state.statements, authorMap, focusedAuthorId]);

  const activePayoutGroup = useMemo(
    () => pendingGroups.find((g) => g.authorId === payoutAuthorId) ?? null,
    [pendingGroups, payoutAuthorId],
  );

  const selectedPayoutTotal = useMemo(() => {
    if (!activePayoutGroup) return 0;
    const set = new Set(payoutSelectedIds);
    return activePayoutGroup.statements
      .filter((s) => set.has(s.id))
      .reduce((sum, s) => sum + s.amount, 0);
  }, [activePayoutGroup, payoutSelectedIds]);

  const settledBatches = useMemo(
    () => [...(state.settlementBatches ?? [])].reverse(),
    [state.settlementBatches],
  );

  function syncBookDefaultPct(book: RegisteredRoyaltyBook | null) {
    if (!book) return;
    const resolved = resolveBookRoyaltyPct({
      projectId: book.projectId,
      planName: book.planName,
      contractualTerms: book.contractualRoyaltyTerms,
      bookConfigs,
    });
    setFRoyaltyPct(String(resolved));
  }

  function openNewForm() {
    const first = selectableProjects[0] ?? null;
    setEditingStmt(null);
    setEntryMode('total_pool');
    setFProjectId(first?.projectId ?? '');
    syncBookDefaultPct(first);
    const ch = first ? getAllowedChannelsForBook(first)[0] ?? 'Amazon India' : 'Amazon India';
    setFChannel(ch);
    setFMonth(todayIst.slice(5, 7));
    setFYear(String(currentIstYear));
    setFPbQty('1');
    setFPbInput('0');
    setFEbQty('1');
    setFEbInput('0');
    setFNotes('');
    setFEditReason('');
    setFVerified(false);
    setFError('');
    setFormOpen(true);
  }

  function openEditForm(stmt: Statement) {
    const split = deriveStatementFinancialSplit(stmt, bookConfigs);
    setEditingStmt(stmt);
    setEntryMode('direct_author_rate');
    setFProjectId(stmt.projectId);
    setFRoyaltyPct(String(split.royaltyPct));
    setFChannel(stmt.channel);
    setFYear(stmt.period.slice(0, 4));
    setFMonth(stmt.period.slice(5, 7));
    setFPbQty(String(stmt.paperbackQty ?? (stmt.format !== 'ebook' ? stmt.units : 0)));
    setFPbInput(paiseToInput(stmt.paperbackRate ?? (stmt.format !== 'ebook' ? stmt.netRate : 0)));
    setFEbQty(String(stmt.ebookQty ?? (stmt.format === 'ebook' ? stmt.units : 0)));
    setFEbInput(paiseToInput(stmt.ebookRate ?? (stmt.format === 'ebook' ? stmt.netRate : 0)));
    setFNotes(stripGrossPoolFromNotes(stmt.notes));
    setFEditReason('');
    setFVerified(true);
    setFError('');
    setFormOpen(true);
  }

  async function saveStatement(publishNow: boolean) {
    if (fSaving) return;
    setFError('');
    setNotice('');
    setError('');
    if (!activeBookForForm || !liveSplit) {
      setFError('Select a book project and check the royalty figures.');
      return;
    }
    if (!editingStmt && !fVerified) {
      setFError('Confirm the figures verified checkbox before saving.');
      return;
    }

    setFSaving(true);
    try {
      const period = `${fYear}-${fMonth}`;
      const pbHasEntry = visibleFormats.showPaperback && parseMoneyPaise(fPbInput) > 0;
      const ebHasEntry = visibleFormats.showEbook && parseMoneyPaise(fEbInput) > 0;
      const pbQtyNum = visibleFormats.showPaperback
        ? pbHasEntry
          ? Math.max(1, liveSplit.pb.qty)
          : Number(fPbQty || 0)
        : 0;
      const ebQtyNum = visibleFormats.showEbook
        ? ebHasEntry
          ? Math.max(1, liveSplit.eb.qty)
          : Number(fEbQty || 0)
        : 0;
      const pbRatePaise = visibleFormats.showPaperback ? liveSplit.pb.perCopyAuthorRatePaise : 0;
      const ebRatePaise = visibleFormats.showEbook ? liveSplit.eb.perCopyAuthorRatePaise : 0;
      const rateLabel = formatRoyaltyShareLabel(activePctNum);
      const taggedNotes = encodeGrossPoolInNotes(fNotes, liveSplit.grossPoolPaise);
      const displayPlan = resolveBookDisplayPlan({
        projectId: activeBookForForm.projectId,
        fallbackPlan: activeBookForForm.planName,
        bookConfigs,
      });

      if (editingStmt) {
        const next = editRoyaltyStatement(
          state,
          editingStmt.id,
          {
            period,
            channel: fChannel,
            reportRef:
              editingStmt.reportRef || `${CHANNEL_DISPLAY_NAMES[fChannel].toUpperCase()}-${period}`,
            paperbackQty: pbQtyNum,
            paperbackRate: pbRatePaise,
            ebookQty: ebQtyNum,
            ebookRate: ebRatePaise,
            royaltyRateLabel: rateLabel,
            notes: taggedNotes,
            publishToAuthor: publishNow,
            editReason: fEditReason.trim() || 'Updated sales figures',
            actor: defaultActor,
          },
          new Date().toISOString(),
        );
        await onChange(next);
        setNotice(publishNow ? 'Statement updated and published.' : 'Draft statement updated.');
      } else {
        const rawProject = allProjects.find((p) => p.id === activeBookForForm.projectId);
        if (!rawProject) throw new Error('Book project record not found.');
        const normalizedProject = normalizeProjectForRoyalties(rawProject);
        const preferredFormat = ebQtyNum > 0 && pbQtyNum === 0 ? 'ebook' : 'paperback';
        const edition =
          normalizedProject.editions.find((e) => e.format === preferredFormat) ??
          normalizedProject.editions[0];

        const next = createDetailedRoyaltyStatement(
          state,
          normalizedProject,
          {
            editionId: edition?.id,
            period,
            channel: fChannel,
            reportRef: `${CHANNEL_DISPLAY_NAMES[fChannel].toUpperCase()}-${period}`,
            paperbackQty: pbQtyNum,
            paperbackRate: pbRatePaise,
            ebookQty: ebQtyNum,
            ebookRate: ebRatePaise,
            plan: displayPlan,
            royaltyRateLabel: rateLabel,
            contractualRoyaltyTerms: `${activePctNum}% Author Share`,
            editionLabel: edition ? `${edition.format} · ${edition.language}` : undefined,
            status: 'Pending',
            notes: taggedNotes,
            reviewed: true,
            publishToAuthor: publishNow,
            actor: defaultActor,
          },
          new Date().toISOString(),
        );
        await onChange(next);
        setNotice(
          publishNow
            ? `Published: ${money(liveSplit.authorSharePaise)} to Author (${activePctNum}%) and ${money(liveSplit.publisherIncomePaise)} recorded in Finance.`
            : 'Draft statement saved.',
        );
      }

      setFormOpen(false);
      setEditingStmt(null);
    } catch (err) {
      setFError(err instanceof Error ? err.message : 'Unable to save royalty statement.');
    } finally {
      setFSaving(false);
    }
  }

  async function handleSavePctRow(book: RegisteredRoyaltyBook) {
    if (!onSaveBookConfig) return;
    const rawVal = pctDrafts[book.projectId];
    const currentPct = resolveBookRoyaltyPct({
      projectId: book.projectId,
      planName: book.planName,
      contractualTerms: book.contractualRoyaltyTerms,
      bookConfigs,
    });
    const nextPct = clampRoyaltyPct(rawVal !== undefined ? Number(rawVal) : currentPct);
    setPctSavingId(book.projectId);
    try {
      await onSaveBookConfig({
        ...bookConfigs[book.projectId],
        projectId: book.projectId,
        authorId: book.authorId,
        royaltyPct: nextPct,
        updatedAt: new Date().toISOString(),
      });
      setNotice(`Saved ${nextPct}% author royalty share for "${book.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save book royalty setting.');
    } finally {
      setPctSavingId('');
    }
  }

  async function handlePublishExisting(stmt: Statement) {
    setBusyId(stmt.id);
    setError('');
    setNotice('');
    try {
      const next = publishStatementToAuthor(state, stmt.id, defaultActor, new Date().toISOString());
      await onChange(next);
      setNotice(`${stmt.id} published to Author Portal and synced with Finance.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish statement.');
    } finally {
      setBusyId('');
    }
  }

  async function handleReverseConfirm(e: FormEvent) {
    e.preventDefault();
    if (!reverseTarget) return;
    setBusyId(reverseTarget.id);
    setError('');
    setNotice('');
    try {
      const next = reverseRoyalty(
        state,
        reverseTarget.id,
        reverseReason.trim(),
        new Date().toISOString(),
        defaultActor,
      );
      await onChange(next);
      setNotice(`Settlement reversed for ${reverseTarget.id}.`);
      setReverseTarget(null);
      setReverseReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reverse settlement.');
    } finally {
      setBusyId('');
    }
  }

  async function handleRecordPayout(e: FormEvent) {
    e.preventDefault();
    if (!activePayoutGroup || payoutSaving) return;
    setPayoutSaving(true);
    setPayoutError('');
    setNotice('');
    try {
      const outcome = settleAuthorRoyaltyBatch(
        state,
        {
          authorId: activePayoutGroup.authorId,
          authorName: activePayoutGroup.authorName,
          statementIds: payoutSelectedIds,
          utrReference: payoutUtr.trim(),
          paymentDate: payoutDate,
          confirmed: payoutConfirmed,
          bankVerified: activePayoutGroup.bankVerified,
          bankSummary: activePayoutGroup.bankSummary,
          notes: payoutNote.trim(),
          actor: defaultActor,
        },
        new Date().toISOString(),
      );
      await onChange(outcome.state);
      setLastBatch(outcome.batch);
      setNotice(
        `Paid ${money(outcome.batch.totalAmount)} to ${activePayoutGroup.authorName} (UTR: ${outcome.batch.utrReference}).`,
      );
      setPayoutAuthorId(null);
    } catch (err) {
      setPayoutError(err instanceof Error ? err.message : 'Unable to record payout.');
    } finally {
      setPayoutSaving(false);
    }
  }

  async function handleCreateOldBook(e: FormEvent) {
    e.preventDefault();
    if (obBusy || !obAuthorId || !obTitle.trim()) return;
    if (obPlan === 'Other' && !obCustomPlanName.trim()) {
      setObError('Enter the custom plan name.');
      return;
    }
    setObError('');
    setObBusy(true);
    try {
      const agreedPct = clampRoyaltyPct(Number(obRoyaltyPct || 80));
      const effectivePlanName = obPlan === 'Other' ? obCustomPlanName.trim() : obPlan;

      let createdProject: Project;
      if (previewMode) {
        const pid = `OLD-${Date.now().toString(36).toUpperCase()}`;
        const editions: Project['editions'] =
          obFormat === 'both'
            ? [
                {
                  id: `${pid}-pb`,
                  format: 'paperback',
                  language: obLang || 'Hindi',
                  isbnStatus: 'not_recorded',
                },
                {
                  id: `${pid}-eb`,
                  format: 'ebook',
                  language: obLang || 'Hindi',
                  isbnStatus: 'not_recorded',
                },
              ]
            : [
                {
                  id: `${pid}-${obFormat}`,
                  format: obFormat,
                  language: obLang || 'Hindi',
                  isbnStatus: 'not_recorded',
                },
              ];
        createdProject = {
          id: pid,
          bookId: pid,
          authorId: obAuthorId,
          title: obTitle.trim(),
          plan: { name: effectivePlanName as Plan },
          stage: 'Published',
          state: 'active',
          target: '',
          manualPublication: true,
          publishedDemo: true,
          editions,
          versions: [],
          proofs: [],
          tasks: [],
          events: [],
        } as unknown as Project;
      } else {
        const base = publishingApiUrl()?.replace(/\/+$/, '');
        const token = getBearerToken ? await getBearerToken() : null;
        if (!base || !token) {
          throw new Error('Connected admin session is required.');
        }
        const catalogSafePlan = obPlan === 'Other' ? 'Infinity' : obPlan;
        const res = await fetch(`${base}/api/v1/publishing-projects`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'idempotency-key': crypto.randomUUID(),
          },
          body: JSON.stringify({
            authorId: obAuthorId,
            title: obTitle.trim(),
            plan: catalogSafePlan,
            target: '',
            royaltyOnly: true,
            manualPublication: { language: obLang.trim() || 'English', format: obFormat },
          }),
        });
        if (!res.ok) {
          throw new Error('Could not register old book. Check author profile and try again.');
        }
        createdProject = (await res.json()) as Project;
      }

      if (createdProject?.id) {
        const displayProj: Project = {
          ...createdProject,
          plan: { ...createdProject.plan, name: effectivePlanName as Plan },
        };
        setLocallyAddedProjects((prev) => [
          ...prev.filter((p) => p.id !== displayProj.id),
          displayProj,
        ]);
        if (onSaveBookConfig) {
          await onSaveBookConfig({
            projectId: displayProj.id,
            authorId: obAuthorId,
            royaltyPct: agreedPct,
            planType: obPlan,
            customPlanName: obPlan === 'Other' ? obCustomPlanName.trim() : undefined,
            customPlanDetails: obCustomPlanDetails.trim() || undefined,
            updatedAt: new Date().toISOString(),
          });
        }
        setFProjectId(displayProj.id);
        setFRoyaltyPct(String(agreedPct));
      }

      setOldBookOpen(false);
      setObTitle('');
      setObCustomPlanName('');
      setObCustomPlanDetails('');
      setNotice(
        `Registered "${obTitle.trim()}" (${effectivePlanName} · ${agreedPct}% Author Royalty).`,
      );
    } catch (err) {
      setObError(err instanceof Error ? err.message : 'Unable to add old book.');
    } finally {
      setObBusy(false);
    }
  }

  return (
    <div className="space-y-5 pb-8">
      {/* 1. Always-Visible 5-KPI Strip (Including Clickable Astralink Finance Income) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { label: 'Copies Sold', value: totals.units.toLocaleString('en-IN'), color: 'text-[#0F172A]' },
          { label: 'Author Royalty', value: money(totals.earned), color: 'text-[#0F172A]' },
          { label: 'Paid (UTR)', value: money(totals.paid), color: 'text-[#0A2A66]' },
          { label: 'Pending Payout', value: money(totals.pending), color: 'text-[#AD5528]' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-[#DCE4EF] bg-white px-4 py-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]"
          >
            <div className="text-xs font-medium text-[#64748B]">{kpi.label}</div>
            <div className={`mt-1 text-2xl font-bold tracking-tight tabular-nums ${kpi.color}`}>
              {kpi.value}
            </div>
          </div>
        ))}

        <a
          href="#/finance/royalty-income"
          className="group rounded-2xl border border-[#DCE4EF] bg-white px-4 py-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] transition hover:border-[#0A2A66]"
        >
          <div className="flex items-center justify-between gap-1 text-xs font-medium text-[#64748B] group-hover:text-[#0A2A66]">
            <span>Astralink Income</span>
            <ExternalLink className="size-3" aria-hidden="true" />
          </div>
          <div className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-[#166534]">
            {money(publisherIncomeTotalPaise)}
          </div>
        </a>
      </div>

      {/* 2. Clean 2-Tab Filled-Pill Bar + Settings & Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#DCE4EF] bg-[#F1F5F9] p-1.5">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Royalties tabs">
          {(
            [
              { id: 'statements', slug: '', label: '1. Statements', count: state.statements.length },
              { id: 'payouts', slug: 'payouts', label: '2. Payouts', count: pendingGroups.length },
            ] as const
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => navigate(t.slug)}
                className={cn(
                  'inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition cursor-pointer',
                  active ? 'bg-[#0A2A66] text-white shadow-xs' : 'text-[#334155] hover:bg-white',
                )}
              >
                <span>{t.label}</span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-xs tabular-nums',
                    active ? 'bg-white/20 text-white' : 'bg-[#E2E8F0] text-[#475569]',
                  )}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={showChart ? 'secondary' : 'ghost'}
            leadingIcon={<BarChart3 className="size-3.5" />}
            onClick={() => setShowChart((v) => !v)}
          >
            {showChart ? 'Hide Chart' : 'Chart'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            leadingIcon={<Settings2 className="size-3.5" />}
            onClick={() => setPctSettingsOpen(true)}
          >
            Royalty % Settings
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            leadingIcon={<BookPlus className="size-3.5" />}
            onClick={() => {
              setObAuthorId((cur) => cur || mergedAuthors[0]?.id || '');
              setObError('');
              setOldBookOpen(true);
            }}
          >
            Add Old Book
          </Button>
          <Button
            type="button"
            size="sm"
            variant="primary"
            leadingIcon={<Plus className="size-4" />}
            onClick={openNewForm}
          >
            Add Royalty
          </Button>
        </div>
      </div>

      {/* Feedback */}
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-semibold text-[#991B1B]"
        >
          {error}
        </p>
      )}
      {notice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-4 py-3 text-xs font-semibold text-[#166534]"
        >
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="size-4" /> {notice}
          </span>
          {lastBatch && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              leadingIcon={<FileText className="size-3.5" />}
              onClick={() => void downloadPremiumBatchVoucherPdf(lastBatch)}
            >
              Batch Voucher PDF
            </Button>
          )}
        </div>
      )}

      {/* Optional Compact Monthly Chart */}
      {showChart && (
        <section className="rounded-2xl border border-[#DCE4EF] bg-white p-5">
          <h2 className="mb-3 text-sm font-semibold text-[#0F172A]">Monthly Royalty Trend</h2>
          <MonthlyRoyaltyChart series={monthlySeries} />
        </section>
      )}

      {/* Smart + Add / Edit Royalty Drawer */}
      {formOpen && (
        <section className="overflow-hidden rounded-2xl border-2 border-[#0A2A66]/20 bg-white shadow-md">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-sm font-semibold text-[#0F172A]">
                {editingStmt ? `Edit Statement (${editingStmt.id})` : 'Add Monthly Royalty'}
              </h2>
              {activeBookForForm && (
                <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-[#0A2A66] ring-1 ring-[#CBD5E1]">
                  Author Share: {activePctNum}% · Astralink: {Math.max(0, 100 - activePctNum)}%
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-xl bg-white p-0.5 ring-1 ring-[#CBD5E1]">
                {(
                  [
                    { id: 'total_pool', label: '100% Total ₹' },
                    { id: 'gross_per_copy', label: '100% ₹ / Copy' },
                    { id: 'direct_author_rate', label: 'Direct Author ₹ / Copy' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setEntryMode(m.id)}
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-[11.5px] font-semibold transition cursor-pointer',
                      entryMode === m.id
                        ? 'bg-[#0A2A66] text-white'
                        : 'text-[#475569] hover:text-[#0F172A]',
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label="Close form"
                onClick={() => {
                  setFormOpen(false);
                  setEditingStmt(null);
                }}
              >
                <X className="size-4" />
              </Button>
            </div>
          </div>

          <div className="p-5 space-y-4">
            {fError && (
              <p
                role="alert"
                className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B]"
              >
                {fError}
              </p>
            )}

            {selectableProjects.length === 0 ? (
              <p className="text-sm text-[#64748B]">
                No book projects available yet. Click &ldquo;Add Old Book&rdquo; to register one.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="sm:col-span-2">
                    <Select
                      label="Author & Book"
                      disabled={Boolean(editingStmt)}
                      value={activeBookForForm?.projectId ?? ''}
                      onValueChange={(val) => {
                        setFProjectId(val);
                        const hit = selectableProjects.find((b) => b.projectId === val) ?? null;
                        syncBookDefaultPct(hit);
                        if (hit) {
                          const nextAllowed = getAllowedChannelsForBook(hit);
                          if (!nextAllowed.includes(fChannel) && nextAllowed[0]) {
                            setFChannel(nextAllowed[0]);
                          }
                        }
                      }}
                      options={selectableProjects.map((b) => {
                        const pct = resolveBookRoyaltyPct({
                          projectId: b.projectId,
                          planName: b.planName,
                          contractualTerms: b.contractualRoyaltyTerms,
                          bookConfigs,
                        });
                        return {
                          value: b.projectId,
                          label: `${b.title} · ${b.authorName} (${pct}%)`,
                        };
                      })}
                    />
                  </div>

                  <Select
                    label="Month"
                    value={fMonth}
                    onValueChange={setFMonth}
                    options={MONTH_OPTIONS.map((m) => ({ value: m.value, label: m.label }))}
                  />
                  <Select
                    label="Year"
                    value={fYear}
                    onValueChange={setFYear}
                    options={YEAR_OPTIONS.map((y) => ({ value: y, label: y }))}
                  />

                  <div className="sm:col-span-2">
                    <Select
                      label="Platform"
                      value={fChannel}
                      onValueChange={(v) => setFChannel(v as Channel)}
                      options={allowedChannels.map((ch) => ({
                        value: ch,
                        label: channelPickerLabel(ch),
                      }))}
                    />
                  </div>

                  <Input
                    label="Author Royalty %"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={fRoyaltyPct}
                    onChange={(e) => setFRoyaltyPct(e.target.value)}
                  />

                  <Input
                    label={editingStmt ? 'Edit Reason' : 'Note (Optional)'}
                    value={editingStmt ? fEditReason : fNotes}
                    onChange={(e) =>
                      editingStmt ? setFEditReason(e.target.value) : setFNotes(e.target.value)
                    }
                    placeholder={editingStmt ? 'Reason for edit' : 'Internal reference'}
                  />

                  {/* Dynamic Platform-Filtered Paperback Inputs (Hidden on Kindle / Google Play) */}
                  {visibleFormats.showPaperback && (
                    <>
                      <Input
                        label="Paperback Copies Sold"
                        type="number"
                        min={0}
                        value={fPbQty}
                        onChange={(e) => setFPbQty(e.target.value)}
                      />
                      <Input
                        label={
                          entryMode === 'total_pool'
                            ? 'Paperback Total 100% Received (₹)'
                            : entryMode === 'gross_per_copy'
                              ? 'Paperback 100% Profit / Copy (₹)'
                              : 'Paperback Author Share / Copy (₹)'
                        }
                        type="number"
                        min={0}
                        step="0.01"
                        value={fPbInput}
                        onChange={(e) => setFPbInput(e.target.value)}
                      />
                    </>
                  )}

                  {/* Dynamic Platform-Filtered eBook Inputs (Hidden on Amazon India / Flipkart) */}
                  {visibleFormats.showEbook && (
                    <>
                      <Input
                        label="eBook Copies Sold"
                        type="number"
                        min={0}
                        value={fEbQty}
                        onChange={(e) => setFEbQty(e.target.value)}
                      />
                      <Input
                        label={
                          entryMode === 'total_pool'
                            ? 'eBook Total 100% Received (₹)'
                            : entryMode === 'gross_per_copy'
                              ? 'eBook 100% Profit / Copy (₹)'
                              : 'eBook Author Share / Copy (₹)'
                        }
                        type="number"
                        min={0}
                        step="0.01"
                        value={fEbInput}
                        onChange={(e) => setFEbInput(e.target.value)}
                      />
                    </>
                  )}
                </div>

                {/* Live 100% -> Author Share + Astralink Finance Income Split Preview */}
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] px-4 py-3.5">
                  <div className="flex flex-wrap items-center gap-5 text-xs sm:text-sm tabular-nums">
                    <div>
                      <span className="text-[#64748B]">Total 100%: </span>
                      <strong className="text-[#0F172A]">
                        {money(liveSplit?.grossPoolPaise ?? 0)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Author ({activePctNum}%): </span>
                      <strong className="text-base text-[#0A2A66]">
                        {money(liveSplit?.authorSharePaise ?? 0)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#64748B]">
                        Astralink Finance ({Math.max(0, 100 - activePctNum)}%):{' '}
                      </span>
                      <strong className="text-base text-[#166534]">
                        {money(liveSplit?.publisherIncomePaise ?? 0)}
                      </strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {!editingStmt && (
                      <label className="flex items-center gap-2 text-xs font-medium text-[#334155]">
                        <input
                          type="checkbox"
                          checked={fVerified}
                          onChange={(e) => setFVerified(e.target.checked)}
                          className="size-4 accent-[#0A2A66]"
                        />
                        <span>Figures verified</span>
                      </label>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={fSaving}
                      onClick={() => void saveStatement(false)}
                    >
                      Save Draft
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      loading={fSaving}
                      leadingIcon={<Send className="size-3.5" />}
                      onClick={() => void saveStatement(true)}
                    >
                      Save &amp; Publish
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 1: STATEMENTS                                                 */}
      {/* ================================================================= */}
      {activeTab === 'statements' && (
        <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
            <h2 className="text-sm font-semibold text-[#0F172A]">Sales &amp; Royalty Statements</h2>

            {/* Paid / Pending / All Export Bar (Excel .xlsx & CSV) */}
            <div className="flex flex-wrap items-center gap-2">
              {deepLinkedStatementId && (
                <Button type="button" size="sm" variant="ghost" onClick={() => navigate('')}>
                  Show All
                </Button>
              )}
              <div className="w-36">
                <Select
                  aria-label="Export record scope"
                  value={exportScope}
                  onValueChange={(v) => setExportScope(v as ExportStatusScope)}
                  options={[
                    { value: 'all', label: 'Export: All' },
                    { value: 'paid', label: 'Export: Paid Only' },
                    { value: 'pending', label: 'Export: Pending Only' },
                  ]}
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<FileSpreadsheet className="size-3.5" />}
                onClick={() =>
                  exportAdminRoyaltyStatements({
                    statements: filteredStatements,
                    scope: exportScope,
                    format: 'xlsx',
                    authorNameById: authorNameMap,
                    bookConfigs,
                    dateTag: todayIst,
                  })
                }
              >
                Excel (.xlsx)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<Download className="size-3.5" />}
                onClick={() =>
                  exportAdminRoyaltyStatements({
                    statements: filteredStatements,
                    scope: exportScope,
                    format: 'csv',
                    authorNameById: authorNameMap,
                    bookConfigs,
                    dateTag: todayIst,
                  })
                }
              >
                CSV
              </Button>
            </div>
          </div>

          {!deepLinkedStatementId && (
            <div className="flex flex-wrap items-center gap-2.5 border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3">
              <div className="min-w-[200px] flex-1">
                <Input
                  aria-label="Search royalty statements"
                  placeholder="Search book, author, ID, or UTR…"
                  leadingIcon={<Search className="size-3.5" />}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>

              <div className="inline-flex rounded-xl bg-[#EEF2F6] p-0.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'pending', label: 'Pending' },
                    { id: 'paid', label: 'Paid' },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setStatusFilter(pill.id)}
                    className={cn(
                      'rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer',
                      statusFilter === pill.id
                        ? 'bg-[#0A2A66] text-white'
                        : 'text-[#475569] hover:text-[#0F172A]',
                    )}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <div className="w-28">
                <Select
                  aria-label="Filter by year"
                  value={yearFilter}
                  onValueChange={setYearFilter}
                  options={[
                    { value: 'all', label: 'All Years' },
                    ...yearsInData.map((y) => ({ value: y, label: y })),
                  ]}
                />
              </div>
              <div className="w-32">
                <Select
                  aria-label="Filter by month"
                  value={monthFilter}
                  onValueChange={setMonthFilter}
                  options={[
                    { value: 'all', label: 'All Months' },
                    ...MONTH_OPTIONS.map((m) => ({ value: m.value, label: m.label })),
                  ]}
                />
              </div>
            </div>
          )}

          {filteredStatements.length === 0 ? (
            <div className="p-8">
              <EmptyState icon={<Wallet className="size-4" />} title="No statements found" />
            </div>
          ) : (
            <ul className="divide-y divide-[#EEF2F6]">
              {filteredStatements.map((s) => {
                const aName = authorMap.get(s.authorId)?.name ?? s.authorId;
                const isPaid = s.status === 'Paid';
                const isDraft = s.publishedToAuthor !== true;
                const split = deriveStatementFinancialSplit(s, bookConfigs);
                return (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-[#FAFBFD]"
                  >
                    <div className="min-w-0 flex-1 basis-60 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm font-bold text-[#0F172A]">{s.title}</strong>
                        <ChannelLabel channel={s.channel} compact />
                        <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-semibold text-[#334155] tabular-nums">
                          {split.royaltyPct}% Share
                        </span>
                        <Status
                          tone={isPaid ? 'success' : isDraft ? 'neutral' : 'warning'}
                          label={isPaid ? 'Paid' : isDraft ? 'Draft' : 'Pending'}
                        />
                      </div>
                      <p className="text-xs text-[#64748B] tabular-nums">
                        {aName} ({s.authorId}) · {formatPeriodLabel(s.period)} · {s.units} copies
                        {split.publisherIncomePaise > 0
                          ? ` · Gross ${money(split.grossPoolPaise)} (Astralink ${money(split.publisherIncomePaise)})`
                          : ''}
                        {isPaid && s.utrReference ? ` · UTR ${s.utrReference}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="mr-2 text-base font-bold tabular-nums text-[#0A2A66]">
                        {money(s.amount)}
                      </strong>
                      {isDraft && !isPaid && (
                        <Button
                          size="sm"
                          variant="primary"
                          loading={busyId === s.id}
                          onClick={() => void handlePublishExisting(s)}
                        >
                          Publish
                        </Button>
                      )}
                      {!isPaid && (
                        <Button
                          size="sm"
                          variant="secondary"
                          leadingIcon={<Pencil className="size-3.5" />}
                          onClick={() => openEditForm(s)}
                        >
                          Edit
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        leadingIcon={<FileText className="size-3.5" />}
                        onClick={() =>
                          void downloadPremiumStatementVoucherFromRecord(s, aName, bookConfigs)
                        }
                      >
                        PDF
                      </Button>
                      {isPaid && (
                        <Button
                          size="sm"
                          variant="ghost"
                          leadingIcon={<RotateCcw className="size-3.5" />}
                          onClick={() => {
                            setReverseTarget(s);
                            setReverseReason('');
                          }}
                        >
                          Reverse
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 2: PAYOUTS (Author-Wise Bank Verification & UTR Settlement)   */}
      {/* ================================================================= */}
      {activeTab === 'payouts' && (
        <div className="space-y-5">
          <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
              <div className="flex items-center gap-2">
                <Landmark className="size-4 text-[#0A2A66]" />
                <h2 className="text-sm font-semibold text-[#0F172A]">Pending Author Payouts</h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  leadingIcon={<FileSpreadsheet className="size-3.5" />}
                  onClick={() =>
                    exportAdminRoyaltyStatements({
                      statements: state.statements.filter((s) => s.publishedToAuthor === true),
                      scope: 'pending',
                      format: 'xlsx',
                      authorNameById: authorNameMap,
                      bookConfigs,
                      dateTag: todayIst,
                    })
                  }
                >
                  Pending Excel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  leadingIcon={<FileSpreadsheet className="size-3.5" />}
                  onClick={() =>
                    exportAdminRoyaltyStatements({
                      statements: state.statements,
                      scope: 'paid',
                      format: 'xlsx',
                      authorNameById: authorNameMap,
                      bookConfigs,
                      dateTag: todayIst,
                    })
                  }
                >
                  Paid Excel
                </Button>
              </div>
            </div>

            {pendingGroups.length === 0 ? (
              <div className="p-8">
                <EmptyState icon={<CheckCircle2 className="size-4" />} title="No pending payouts" />
              </div>
            ) : (
              <ul className="divide-y divide-[#EEF2F6]">
                {pendingGroups.map((group) => (
                  <li
                    key={group.authorId}
                    className={cn(
                      'flex flex-wrap items-center justify-between gap-4 px-5 py-4',
                      focusedAuthorId === group.authorId && 'bg-[#EEF3FB]/60',
                    )}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm font-bold text-[#0F172A]">
                          {group.authorName}
                        </strong>
                        <span className="font-mono text-xs text-[#64748B]">{group.authorId}</span>
                        <Status
                          tone={bankStatusTone(group.bankStatus)}
                          label={bankVerificationLabel(group.bankStatus)}
                        />
                      </div>
                      <p className="text-xs text-[#64748B]">
                        {group.bankSummary} · {group.statements.length} unpaid{' '}
                        {group.statements.length === 1 ? 'statement' : 'statements'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <strong className="text-lg font-bold tabular-nums text-[#AD5528]">
                        {money(group.totalPending)}
                      </strong>
                      {onOpenAuthor && (
                        <Button
                          size="sm"
                          variant="ghost"
                          trailingIcon={<ExternalLink className="size-3.5" />}
                          onClick={() => onOpenAuthor(group.authorId)}
                        >
                          Profile
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={!group.bankVerified}
                        onClick={() => {
                          setPayoutAuthorId(group.authorId);
                          setPayoutSelectedIds(group.statements.map((s) => s.id));
                          setPayoutUtr('');
                          setPayoutDate(todayIst);
                          setPayoutNote('');
                          setPayoutConfirmed(false);
                          setPayoutError('');
                        }}
                      >
                        Mark Paid (UTR)
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {settledBatches.length > 0 && (
            <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white">
              <div className="border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
                <h2 className="text-sm font-semibold text-[#0F172A]">Settled Payout Batches</h2>
              </div>
              <ul className="divide-y divide-[#EEF2F6]">
                {settledBatches.map((batch) => (
                  <li
                    key={batch.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm"
                  >
                    <div>
                      <strong className="text-[#0F172A]">{batch.authorName}</strong>
                      <span className="ml-2 font-mono text-xs text-[#64748B]">
                        UTR {batch.utrReference} · {batch.paymentDate}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <strong className="tabular-nums text-[#0A2A66]">
                        {money(batch.totalAmount)}
                      </strong>
                      <Button
                        size="sm"
                        variant="secondary"
                        leadingIcon={<FileText className="size-3.5" />}
                        onClick={() => void downloadPremiumBatchVoucherPdf(batch)}
                      >
                        Voucher
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {/* ROYALTY % SETTINGS DIALOG (Book-Wise Royalty Share Configuration) */}
      <Dialog
        open={pctSettingsOpen}
        onOpenChange={setPctSettingsOpen}
        title="Book-Wise Royalty % Settings"
        maxWidth="md"
      >
        <div className="space-y-3">
          {selectableProjects.length === 0 ? (
            <p className="text-sm text-[#64748B]">No registered books available yet.</p>
          ) : (
            <ul className="max-h-[60vh] divide-y divide-[#EEF2F6] overflow-y-auto rounded-xl border border-[#DCE4EF]">
              {selectableProjects.map((book) => {
                const currentPct = resolveBookRoyaltyPct({
                  projectId: book.projectId,
                  planName: book.planName,
                  contractualTerms: book.contractualRoyaltyTerms,
                  bookConfigs,
                });
                const displayPlan = resolveBookDisplayPlan({
                  projectId: book.projectId,
                  fallbackPlan: book.planName,
                  bookConfigs,
                });
                const draftVal = pctDrafts[book.projectId] ?? String(currentPct);
                return (
                  <li
                    key={book.projectId}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-[#0F172A]">
                        {book.title}
                      </div>
                      <div className="text-xs text-[#64748B]">
                        {book.authorName} · Plan: {displayPlan}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="0.5"
                        aria-label={`Royalty percentage for ${book.title}`}
                        value={draftVal}
                        onChange={(e) =>
                          setPctDrafts((prev) => ({
                            ...prev,
                            [book.projectId]: e.target.value,
                          }))
                        }
                        className="h-9 w-20 rounded-lg border border-[#CBD5E1] px-2.5 text-right text-sm font-semibold tabular-nums text-[#0F172A]"
                      />
                      <span className="text-xs font-semibold text-[#64748B]">%</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        loading={pctSavingId === book.projectId}
                        onClick={() => void handleSavePctRow(book)}
                      >
                        Save
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex justify-end pt-1">
            <Button type="button" variant="secondary" onClick={() => setPctSettingsOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      </Dialog>

      {/* MARK PAID (UTR) DIALOG */}
      <Dialog
        open={Boolean(activePayoutGroup)}
        onOpenChange={(open) => {
          if (!open) setPayoutAuthorId(null);
        }}
        title={activePayoutGroup ? `Record Payout · ${activePayoutGroup.authorName}` : 'Record Payout'}
        maxWidth="md"
      >
        {activePayoutGroup && (
          <form onSubmit={(e) => void handleRecordPayout(e)} className="space-y-4">
            {payoutError && (
              <p
                role="alert"
                className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B]"
              >
                {payoutError}
              </p>
            )}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#334155]">
              <strong>Verified Bank / UPI:</strong> {activePayoutGroup.bankSummary}
            </div>
            <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border border-[#E2E8F0] p-3">
              {activePayoutGroup.statements.map((st) => {
                const checked = payoutSelectedIds.includes(st.id);
                return (
                  <label
                    key={st.id}
                    className="flex items-center justify-between gap-2 text-xs text-[#0F172A]"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setPayoutSelectedIds((prev) =>
                            checked ? prev.filter((id) => id !== st.id) : [...prev, st.id],
                          )
                        }
                        className="size-4 accent-[#0A2A66]"
                      />
                      <span>
                        {st.title} ({formatPeriodLabel(st.period)})
                      </span>
                    </span>
                    <strong className="tabular-nums">{money(st.amount)}</strong>
                  </label>
                );
              })}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="UTR / Bank Reference"
                required
                value={payoutUtr}
                onChange={(e) => setPayoutUtr(e.target.value)}
                placeholder="e.g. HDFC261230998123"
              />
              <Input
                label="Payment Date"
                type="date"
                required
                max={todayIst}
                value={payoutDate}
                onChange={(e) => setPayoutDate(e.target.value)}
              />
            </div>
            <Input
              label="Note (Optional)"
              value={payoutNote}
              onChange={(e) => setPayoutNote(e.target.value)}
            />
            <label className="flex items-start gap-2 text-xs text-[#334155]">
              <input
                type="checkbox"
                checked={payoutConfirmed}
                onChange={(e) => setPayoutConfirmed(e.target.checked)}
                className="mt-0.5 size-4 accent-[#0A2A66]"
              />
              <span>
                Confirm {money(selectedPayoutTotal)} transferred to verified bank/UPI account.
              </span>
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setPayoutAuthorId(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={payoutSaving}
                disabled={
                  payoutSelectedIds.length === 0 || !payoutUtr.trim() || !payoutConfirmed
                }
              >
                Save Settlement ({money(selectedPayoutTotal)})
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      {/* REVERSE SETTLEMENT DIALOG */}
      <Dialog
        open={Boolean(reverseTarget)}
        onOpenChange={(open) => {
          if (!open) setReverseTarget(null);
        }}
        title="Reverse Royalty Settlement"
        maxWidth="sm"
      >
        <form onSubmit={(e) => void handleReverseConfirm(e)} className="space-y-4">
          <div className="flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>Creates an immutable reversal entry and returns this statement to Pending.</span>
          </div>
          <Input
            label="Reason for reversal"
            required
            value={reverseReason}
            onChange={(e) => setReverseReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReverseTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={Boolean(reverseTarget && busyId === reverseTarget.id)}
              disabled={!reverseReason.trim()}
            >
              Confirm Reversal
            </Button>
          </div>
        </form>
      </Dialog>

      {/* ADD OLD BOOK DIALOG (With Other / Custom Plan + Details + Royalty %) */}
      <Dialog
        open={oldBookOpen}
        onOpenChange={setOldBookOpen}
        title="Add Previously Published Book"
        maxWidth="sm"
      >
        <form onSubmit={(e) => void handleCreateOldBook(e)} className="space-y-3.5">
          {obError && (
            <p
              role="alert"
              className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B]"
            >
              {obError}
            </p>
          )}
          <Select
            label="Author"
            value={obAuthorId}
            onValueChange={setObAuthorId}
            options={mergedAuthors.map((a) => ({ value: a.id, label: `${a.name} (${a.id})` }))}
          />
          <Input
            label="Book Title"
            required
            value={obTitle}
            onChange={(e) => setObTitle(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Language"
              required
              value={obLang}
              onChange={(e) => setObLang(e.target.value)}
            />
            <Select
              label="Format"
              value={obFormat}
              onValueChange={(v) => setObFormat(v as 'paperback' | 'ebook' | 'both')}
              options={[
                { value: 'paperback', label: 'Paperback' },
                { value: 'ebook', label: 'eBook' },
                { value: 'both', label: 'Both' },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Publishing Plan"
              value={obPlan}
              onValueChange={(v) => {
                const nextPlan = v as 'Orbit' | 'Galaxy' | 'Infinity' | 'Elite' | 'Other';
                setObPlan(nextPlan);
                if (nextPlan !== 'Other') {
                  setObRoyaltyPct(String(PLAN_DEFAULT_ROYALTY_PCT[nextPlan] ?? 80));
                }
              }}
              options={[
                { value: 'Orbit', label: 'Orbit (75%)' },
                { value: 'Galaxy', label: 'Galaxy (80%)' },
                { value: 'Infinity', label: 'Infinity (100%)' },
                { value: 'Elite', label: 'Elite (100%)' },
                { value: 'Other', label: 'Other / Custom Plan' },
              ]}
            />
            <Input
              label="Agreed Author Royalty %"
              type="number"
              min={0}
              max={100}
              step="0.5"
              required
              value={obRoyaltyPct}
              onChange={(e) => setObRoyaltyPct(e.target.value)}
            />
          </div>

          {obPlan === 'Other' && (
            <div className="space-y-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5">
              <Input
                label="Custom Plan Name"
                required
                placeholder="e.g. Custom Academic Deal"
                value={obCustomPlanName}
                onChange={(e) => setObCustomPlanName(e.target.value)}
              />
              <Input
                label="Custom Plan Details (Optional)"
                placeholder="e.g. Print + distribution with 75% net share"
                value={obCustomPlanDetails}
                onChange={(e) => setObCustomPlanDetails(e.target.value)}
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOldBookOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={obBusy} disabled={!obTitle.trim()}>
              Save Old Book
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
