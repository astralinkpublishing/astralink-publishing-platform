import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookPlus,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Info,
  Landmark,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Wallet,
  X,
} from 'lucide-react';
import { money } from '../../domain/workspace';
import { parseRupees } from '../billing/ledgerModel';
import {
  CHANNEL_DISPLAY_NAMES,
  MONTH_OPTIONS,
  ROYALTY_RATE_PRESETS,
  buildMonthlyRoyaltySeries,
  calculateCombinedRoyalty,
  channels,
  createDetailedRoyaltyStatement,
  editRoyaltyStatement,
  formatPeriodLabel,
  getAllowedChannelsForBook,
  getBookFormatCapabilities,
  publishStatementToAuthor,
  reconcileLiveBooksForRoyalties,
  reverseRoyalty,
  royaltyCsv,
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
import type { AuthorRef, Project, ProjectState } from '../projects/projectModel';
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
  downloadBatchSettlementVoucherPdf,
  downloadStatementVoucherFromRecord,
} from './royaltyVoucherPdf';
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

function parseRatePaise(raw: string): number {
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

function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        aria-label="Details"
        onClick={() => setOpen((v) => !v)}
        className="grid size-5 place-items-center rounded-full text-[#475569] transition hover:bg-white/90 hover:text-[#0A2A66]"
      >
        <Info className="size-3.5" />
      </button>
      {open && (
        <span className="absolute left-0 top-7 z-30 w-72 rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs font-normal leading-relaxed text-[#334155] shadow-lg">
          {text}
        </span>
      )}
    </span>
  );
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

  // Minimalist Filters for Tab 1
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusPillFilter>('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState('all');

  // Compact + Add / Edit Royalty Drawer state
  const [formOpen, setFormOpen] = useState(false);
  const [editingStmt, setEditingStmt] = useState<Statement | null>(null);
  const [fProjectId, setFProjectId] = useState('');
  const [fMonth, setFMonth] = useState(todayIst.slice(5, 7));
  const [fYear, setFYear] = useState(String(currentIstYear));
  const [fChannel, setFChannel] = useState<Channel>('Amazon India');
  const [fPbQty, setFPbQty] = useState('0');
  const [fPbRate, setFPbRate] = useState('0');
  const [fEbQty, setFEbQty] = useState('0');
  const [fEbRate, setFEbRate] = useState('0');
  const [fNotes, setFNotes] = useState('');
  const [fEditReason, setFEditReason] = useState('');
  const [fVerified, setFVerified] = useState(false);
  const [fSaving, setFSaving] = useState(false);
  const [fError, setFError] = useState('');

  // Reverse dialog state
  const [reverseTarget, setReverseTarget] = useState<Statement | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // Add Old Book dialog state
  const [oldBookOpen, setOldBookOpen] = useState(false);
  const [obAuthorId, setObAuthorId] = useState(authors[0]?.id ?? '');
  const [obTitle, setObTitle] = useState('');
  const [obLang, setObLang] = useState('Hindi');
  const [obFormat, setObFormat] = useState<'paperback' | 'ebook' | 'both'>('paperback');
  const [obPlan, setObPlan] = useState('Infinity');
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

  // Hydrate canonical author profiles (AST-AT-001 bank verification & bankDetails) in connected mode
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
              const base = nextMap[aid] ?? (authors.find((a) => a.id === aid) as Partial<Author> | undefined);
              nextMap[aid] = hydrateCanonicalAuthor(prof.author, base);
            }
          }),
        );
        if (alive && Object.keys(nextMap).length > 0) {
          setLiveAuthorsById((prev) => ({ ...prev, ...nextMap }));
        }
      } catch {
        // Keep prop authors snapshot on network failure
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

  const authorMap = useMemo(
    () => new Map(mergedAuthors.map((a) => [a.id, a])),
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

  // Include all active projects (even if Books -> Catalogue is retired or editions were empty)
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

  const formatCaps = useMemo(() => {
    if (!activeBookForForm) return { allowPaperback: true, allowEbook: true };
    return getBookFormatCapabilities(activeBookForForm, fChannel);
  }, [activeBookForForm, fChannel]);

  const liveCalc = useMemo(() => {
    try {
      return calculateCombinedRoyalty(
        formatCaps.allowPaperback ? Number(fPbQty || 0) : 0,
        formatCaps.allowPaperback ? parseRatePaise(fPbRate) : 0,
        formatCaps.allowEbook ? Number(fEbQty || 0) : 0,
        formatCaps.allowEbook ? parseRatePaise(fEbRate) : 0,
      );
    } catch {
      return null;
    }
  }, [fPbQty, fPbRate, fEbQty, fEbRate, formatCaps.allowPaperback, formatCaps.allowEbook]);

  const totals = useMemo(() => royaltyTotals(state), [state]);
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
  }, [state.statements, deepLinkedStatementId, statusFilter, yearFilter, monthFilter, query, authorMap]);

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

  function openNewForm() {
    const first = selectableProjects[0];
    setEditingStmt(null);
    setFProjectId(first?.projectId ?? '');
    const ch = first ? getAllowedChannelsForBook(first)[0] ?? 'Amazon India' : 'Amazon India';
    setFChannel(ch);
    setFMonth(todayIst.slice(5, 7));
    setFYear(String(currentIstYear));
    setFPbQty('0');
    setFPbRate('0');
    setFEbQty('0');
    setFEbRate('0');
    setFNotes('');
    setFEditReason('');
    setFVerified(false);
    setFError('');
    setFormOpen(true);
  }

  function openEditForm(stmt: Statement) {
    setEditingStmt(stmt);
    setFProjectId(stmt.projectId);
    setFChannel(stmt.channel);
    setFYear(stmt.period.slice(0, 4));
    setFMonth(stmt.period.slice(5, 7));
    setFPbQty(String(stmt.paperbackQty ?? (stmt.format !== 'ebook' ? stmt.units : 0)));
    setFPbRate(paiseToInput(stmt.paperbackRate ?? (stmt.format !== 'ebook' ? stmt.netRate : 0)));
    setFEbQty(String(stmt.ebookQty ?? (stmt.format === 'ebook' ? stmt.units : 0)));
    setFEbRate(paiseToInput(stmt.ebookRate ?? (stmt.format === 'ebook' ? stmt.netRate : 0)));
    setFNotes(stmt.notes ?? '');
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
    if (!activeBookForForm) {
      setFError('Select an author book project first.');
      return;
    }
    if (!editingStmt && !fVerified) {
      setFError('Confirm the figures verified checkbox before saving.');
      return;
    }

    setFSaving(true);
    try {
      const period = `${fYear}-${fMonth}`;
      const pbQtyNum = formatCaps.allowPaperback ? Number(fPbQty || 0) : 0;
      const pbRatePaise = formatCaps.allowPaperback ? parseRatePaise(fPbRate) : 0;
      const ebQtyNum = formatCaps.allowEbook ? Number(fEbQty || 0) : 0;
      const ebRatePaise = formatCaps.allowEbook ? parseRatePaise(fEbRate) : 0;

      if (editingStmt) {
        const next = editRoyaltyStatement(
          state,
          editingStmt.id,
          {
            period,
            channel: fChannel,
            reportRef: editingStmt.reportRef || `${CHANNEL_DISPLAY_NAMES[fChannel].toUpperCase()}-${period}`,
            paperbackQty: pbQtyNum,
            paperbackRate: pbRatePaise,
            ebookQty: ebQtyNum,
            ebookRate: ebRatePaise,
            royaltyRateLabel: editingStmt.royaltyRateLabel ?? ROYALTY_RATE_PRESETS[0],
            notes: fNotes,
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
            plan: activeBookForForm.planName,
            royaltyRateLabel: ROYALTY_RATE_PRESETS[0],
            contractualRoyaltyTerms: activeBookForForm.contractualRoyaltyTerms,
            editionLabel: edition ? `${edition.format} · ${edition.language}` : undefined,
            status: 'Pending',
            notes: fNotes,
            reviewed: true,
            publishToAuthor: publishNow,
            actor: defaultActor,
          },
          new Date().toISOString(),
        );
        await onChange(next);
        setNotice(
          publishNow
            ? 'Royalty statement saved and published to Author Portal.'
            : 'Draft statement saved (private until published).',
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

  async function handlePublishExisting(stmt: Statement) {
    setBusyId(stmt.id);
    setError('');
    setNotice('');
    try {
      const next = publishStatementToAuthor(state, stmt.id, defaultActor, new Date().toISOString());
      await onChange(next);
      setNotice(`${stmt.id} published to Author Portal.`);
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
    setObError('');
    setObBusy(true);
    try {
      const base = publishingApiUrl()?.replace(/\/+$/, '');
      const token = getBearerToken ? await getBearerToken() : null;
      if (!base || !token || previewMode) {
        throw new Error('Old book registration requires a connected admin session.');
      }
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
          plan: obPlan,
          target: '',
          royaltyOnly: true,
          manualPublication: { language: obLang.trim() || 'English', format: obFormat },
        }),
      });
      if (!res.ok) {
        throw new Error('Could not register old book. Check author profile and try again.');
      }
      const created = (await res.json()) as Project;
      if (created?.id) {
        setLocallyAddedProjects((prev) => [...prev.filter((p) => p.id !== created.id), created]);
        setFProjectId(created.id);
      }
      setOldBookOpen(false);
      setObTitle('');
      setNotice(`Registered "${created.title}" — ready for royalty entry.`);
    } catch (err) {
      setObError(err instanceof Error ? err.message : 'Unable to add old book.');
    } finally {
      setObBusy(false);
    }
  }

  function handleExportCsv() {
    const url = URL.createObjectURL(
      new Blob([royaltyCsv({ statements: filteredStatements, events: state.events })], { type: 'text/csv;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `astralink-royalties-${todayIst}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="space-y-5 pb-8">
      {/* 1. Always-Visible 4-KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Copies Sold', value: totals.units.toLocaleString('en-IN'), color: 'text-[#0F172A]' },
          { label: 'Total Royalty', value: money(totals.earned), color: 'text-[#0F172A]' },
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
      </div>

      {/* 2. Clean 2-Tab Filled-Pill Bar + Primary Actions */}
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
          {!previewMode && (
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
          )}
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
              onClick={() => void downloadBatchSettlementVoucherPdf(lastBatch)}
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

      {/* Compact + Add / Edit Royalty Drawer */}
      {formOpen && (
        <section className="overflow-hidden rounded-2xl border-2 border-[#0A2A66]/20 bg-white shadow-md">
          <div className="flex items-center justify-between border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#0F172A]">
                {editingStmt ? `Edit Statement (${editingStmt.id})` : 'Add Monthly Royalty Statement'}
              </h2>
              <InfoTip text="Enter sales only for authors who sold copies in that month. Authors without entries can download a Nil statement directly from the Author Portal." />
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

          <div className="p-5 space-y-4">
            {fError && (
              <p role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B]">
                {fError}
              </p>
            )}

            {selectableProjects.length === 0 ? (
              <p className="text-sm text-[#64748B]">
                No book projects found yet. Create a project or click &ldquo;Add Old Book&rdquo; first.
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
                        const hit = selectableProjects.find((b) => b.projectId === val);
                        if (hit) {
                          const nextAllowed = getAllowedChannelsForBook(hit);
                          if (!nextAllowed.includes(fChannel) && nextAllowed[0]) {
                            setFChannel(nextAllowed[0]);
                          }
                        }
                      }}
                      options={selectableProjects.map((b) => ({
                        value: b.projectId,
                        label: `${b.title} · ${b.authorName} (${b.authorId})`,
                      }))}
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
                      label="Sales Channel"
                      value={fChannel}
                      onValueChange={(v) => setFChannel(v as Channel)}
                      options={allowedChannels.map((ch) => ({
                        value: ch,
                        label: CHANNEL_DISPLAY_NAMES[ch] ?? ch,
                      }))}
                    />
                  </div>
                  <Input
                    label="Paperback Qty"
                    type="number"
                    min={0}
                    disabled={!formatCaps.allowPaperback}
                    value={formatCaps.allowPaperback ? fPbQty : '0'}
                    onChange={(e) => setFPbQty(e.target.value)}
                  />
                  <Input
                    label="Paperback ₹ / Copy"
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={!formatCaps.allowPaperback}
                    value={formatCaps.allowPaperback ? fPbRate : '0'}
                    onChange={(e) => setFPbRate(e.target.value)}
                  />
                  <Input
                    label="eBook Qty"
                    type="number"
                    min={0}
                    disabled={!formatCaps.allowEbook}
                    value={formatCaps.allowEbook ? fEbQty : '0'}
                    onChange={(e) => setFEbQty(e.target.value)}
                  />
                  <Input
                    label="eBook ₹ / Copy"
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={!formatCaps.allowEbook}
                    value={formatCaps.allowEbook ? fEbRate : '0'}
                    onChange={(e) => setFEbRate(e.target.value)}
                  />
                  <div className="sm:col-span-2">
                    <Input
                      label={editingStmt ? 'Edit Reason' : 'Internal Note (Optional)'}
                      value={editingStmt ? fEditReason : fNotes}
                      onChange={(e) =>
                        editingStmt ? setFEditReason(e.target.value) : setFNotes(e.target.value)
                      }
                      placeholder={editingStmt ? 'Reason for updating figures' : 'Optional staff note'}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] px-4 py-3">
                  <div className="flex flex-wrap items-center gap-4 text-sm tabular-nums">
                    <span>
                      Copies: <strong className="text-[#0F172A]">{liveCalc?.totalUnits ?? 0}</strong>
                    </span>
                    <span>
                      Auto Total:{' '}
                      <strong className="text-lg text-[#0A2A66]">
                        {money(liveCalc?.totalAmount ?? 0)}
                      </strong>
                    </span>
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
                      Save &amp; Publish to Author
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
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#0F172A]">Sales &amp; Royalty Statements</h2>
              <InfoTip text="Draft statements stay private until published. Published unpaid statements appear immediately in the Author Portal and Payouts tab." />
            </div>
            <div className="flex items-center gap-2">
              {deepLinkedStatementId && (
                <Button type="button" size="sm" variant="ghost" onClick={() => navigate('')}>
                  Show All Statements
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<Download className="size-3.5" />}
                onClick={handleExportCsv}
              >
                Export CSV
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
              <EmptyState
                icon={<Wallet className="size-4" />}
                title="No statements yet"
                description="Click Add Royalty only for authors with sales in that month."
              />
            </div>
          ) : (
            <ul className="divide-y divide-[#EEF2F6]">
              {filteredStatements.map((s) => {
                const aName = authorMap.get(s.authorId)?.name ?? s.authorId;
                const isPaid = s.status === 'Paid';
                const isDraft = s.publishedToAuthor !== true;
                return (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-[#FAFBFD]"
                  >
                    <div className="min-w-0 flex-1 basis-60 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm font-bold text-[#0F172A]">{s.title}</strong>
                        <ChannelLabel channel={s.channel} compact />
                        <Status
                          tone={isPaid ? 'success' : isDraft ? 'neutral' : 'warning'}
                          label={isPaid ? 'Paid' : isDraft ? 'Draft' : 'Pending'}
                        />
                      </div>
                      <p className="text-xs text-[#64748B] tabular-nums">
                        {aName} ({s.authorId}) · {formatPeriodLabel(s.period)} · {s.units} copies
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
                        onClick={() => void downloadStatementVoucherFromRecord(s, aName)}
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
            <div className="flex items-center justify-between border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
              <div className="flex items-center gap-2">
                <Landmark className="size-4 text-[#0A2A66]" />
                <h2 className="text-sm font-semibold text-[#0F172A]">Pending Author Payouts</h2>
                <InfoTip text="Only published unpaid statements appear here. Verify bank details on the author profile before recording UTR settlement." />
              </div>
            </div>

            {pendingGroups.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  icon={<CheckCircle2 className="size-4" />}
                  title="No pending payouts"
                  description="Published unpaid royalty statements show up here grouped by author."
                />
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
                        onClick={() => void downloadBatchSettlementVoucherPdf(batch)}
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
              <p role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B]">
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
                I confirm {money(selectedPayoutTotal)} has already been transferred to the author&apos;s verified bank/UPI account.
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

      {/* ADD OLD BOOK (ROYALTY-ONLY MANUAL PUBLICATION) DIALOG */}
      <Dialog
        open={oldBookOpen}
        onOpenChange={setOldBookOpen}
        title="Add Previously Published Book"
        maxWidth="sm"
      >
        <form onSubmit={(e) => void handleCreateOldBook(e)} className="space-y-3.5">
          {obError && (
            <p role="alert" className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B]">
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
          <Select
            label="Original Plan"
            value={obPlan}
            onValueChange={setObPlan}
            options={['Orbit', 'Galaxy', 'Infinity', 'Elite'].map((p) => ({
              value: p,
              label: p,
            }))}
          />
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
