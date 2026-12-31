import { Fragment, useMemo, useState } from 'react';
import { BookOpen, Calendar, Download, Eye, EyeOff, FileText, X } from 'lucide-react';
import { money } from '../../domain/workspace';
import { CHANNEL_DISPLAY_NAMES, formatPeriodLabel } from './royaltyModel';
import type { Channel } from './royaltyModel';
import type { AuthorEarningsRow } from '../portal/authorPortalModel';
import { buildAuthorEarningsCsv } from '../portal/authorPortalModel';
import {
  downloadPremiumRoyaltyStatementPdf,
  downloadPremiumRoyaltyVoucherPdf,
} from './royaltyBrandedPdf';
import {
  resolveBookDisplayPlan,
  resolveBookRoyaltyPct,
} from './royaltySplitAndExport';
import type { BookRoyaltyConfigMap } from './royaltySplitAndExport';
import { ChannelLabel } from './ChannelBrandMark';
import { Button, Select, Status } from '@/design-system';
import { cn } from '@/lib/utils';

export interface AuthorMyRoyaltiesViewProps {
  authorName: string;
  authorId?: string;
  authorEmail?: string;
  authorPhone?: string;
  authorLocation?: string;
  statements: AuthorEarningsRow[];
  books: Array<{ id: string; title: string; planName?: string }>;
  bookConfigs?: BookRoyaltyConfigMap;
  accountStartPeriod?: string;
  readOnlyPreview?: boolean;
}

function getIstYearMonth(): { year: number; month: number; dateLabel: string } {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  const dateLabel = new Date().toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
  return { year, month, dateLabel };
}

function csvSafeCell(value: string | number): string {
  const str = String(value ?? '');
  const guarded = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${guarded.replaceAll('"', '""')}"`;
}

function buildNilCsv(
  authorName: string,
  periodLabel: string,
  bookLabel: string,
  royaltyPctLabel: string,
): string {
  const headers = ['Author', 'Book', 'Period', 'Royalty Share', 'Status', 'Net Copies', 'Royalty (INR)'];
  const row = [authorName, bookLabel, periodLabel, royaltyPctLabel, 'Nil', 0, '0.00'];
  return [headers.map(csvSafeCell).join(','), row.map(csvSafeCell).join(',')].join('\n');
}

export default function AuthorMyRoyaltiesView({
  authorName,
  authorId,
  authorEmail,
  authorPhone,
  authorLocation,
  statements,
  books,
  bookConfigs,
  accountStartPeriod,
  readOnlyPreview = false,
}: AuthorMyRoyaltiesViewProps) {
  const istNow = useMemo(() => getIstYearMonth(), []);
  const currentPeriodKey = `${istNow.year}-${String(istNow.month).padStart(2, '0')}`;

  const [mode, setMode] = useState<'month' | 'year'>('month');
  const [year, setYear] = useState(String(istNow.year));
  const [month, setMonth] = useState(currentPeriodKey);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [bookFilter, setBookFilter] = useState('');
  const [statementPreviewOpen, setStatementPreviewOpen] = useState(false);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  const bookCatalog = useMemo(() => {
    const map = new Map<
      string,
      { id: string; title: string; planName: string; royaltyPct: number }
    >();
    for (const b of books) {
      const pct = resolveBookRoyaltyPct({
        projectId: b.id,
        planName: b.planName,
        bookConfigs,
      });
      const planName = resolveBookDisplayPlan({
        projectId: b.id,
        fallbackPlan: b.planName,
        bookConfigs,
      });
      map.set(b.id, { id: b.id, title: b.title, planName, royaltyPct: pct });
    }
    for (const row of statements) {
      if (!row.projectId) continue;
      const existing = map.get(row.projectId);
      const pct = resolveBookRoyaltyPct({
        projectId: row.projectId,
        planName: row.plan ?? existing?.planName,
        contractualTerms: row.contractualRoyaltyTerms,
        royaltyRateLabel: row.royaltyRateLabel,
        bookConfigs,
      });
      const planName = resolveBookDisplayPlan({
        projectId: row.projectId,
        fallbackPlan: row.plan ?? existing?.planName,
        bookConfigs,
      });
      map.set(row.projectId, {
        id: row.projectId,
        title: existing?.title || row.bookTitle,
        planName,
        royaltyPct: pct,
      });
    }
    return Array.from(map.values());
  }, [books, statements, bookConfigs]);

  const selectedBook = bookCatalog.some((b) => b.id === bookFilter) ? bookFilter : '';
  const activeBookMeta = selectedBook
    ? (bookCatalog.find((b) => b.id === selectedBook) ?? null)
    : bookCatalog.length === 1
      ? bookCatalog[0]
      : null;

  const selectedBookLabel = activeBookMeta ? activeBookMeta.title : 'All Titles';
  const activeRoyaltyPctLabel = activeBookMeta
    ? `${activeBookMeta.royaltyPct}%`
    : bookCatalog.length > 0
      ? Array.from(new Set(bookCatalog.map((b) => `${b.royaltyPct}%`))).join(' / ')
      : 'As per plan';

  const rows = useMemo(
    () =>
      statements
        .filter((row) => !selectedBook || row.projectId === selectedBook)
        .sort((a, b) => b.period.localeCompare(a.period) || b.id.localeCompare(a.id)),
    [statements, selectedBook],
  );

  const years = useMemo(() => {
    let minYear = istNow.year - 1;
    if (accountStartPeriod && /^\d{4}-\d{2}$/.test(accountStartPeriod)) {
      minYear = Math.min(minYear, Number(accountStartPeriod.slice(0, 4)));
    }
    for (const r of rows) {
      const y = Number(r.period.slice(0, 4));
      if (Number.isFinite(y) && y >= 2015) minYear = Math.min(minYear, y);
    }
    const list: string[] = [];
    for (let y = istNow.year; y >= minYear; y -= 1) {
      list.push(String(y));
    }
    return list;
  }, [istNow.year, accountStartPeriod, rows]);

  const selectedYear = years.includes(year) ? year : years[0];

  const months = useMemo(() => {
    const yearNum = Number(selectedYear);
    const maxMonth = yearNum >= istNow.year ? istNow.month : 12;
    const list: string[] = [];
    for (let m = maxMonth; m >= 1; m -= 1) {
      list.push(`${selectedYear}-${String(m).padStart(2, '0')}`);
    }
    return list;
  }, [selectedYear, istNow.year, istNow.month]);

  const selectedMonth = months.includes(month) ? month : months[0];
  const selectedPeriodKey = mode === 'year' ? selectedYear : selectedMonth;
  const selectedPeriodLabel =
    mode === 'year' ? `Full Year ${selectedYear}` : formatPeriodLabel(selectedMonth);
  const isProvisional =
    mode === 'year'
      ? Number(selectedYear) === istNow.year
      : selectedMonth === currentPeriodKey;

  const selectedRows = useMemo(
    () =>
      rows.filter((r) =>
        mode === 'year' ? r.period.startsWith(`${selectedYear}-`) : r.period === selectedMonth,
      ),
    [rows, mode, selectedYear, selectedMonth],
  );
  const isNilExport = selectedRows.length === 0;

  const selectedTotals = useMemo(
    () =>
      selectedRows.reduce(
        (acc, r) => ({
          earned: acc.earned + r.amount,
          paid: acc.paid + (r.status === 'Paid' ? r.amount : 0),
          pending: acc.pending + (r.status === 'Paid' ? 0 : r.amount),
          units: acc.units + r.units,
        }),
        { earned: 0, paid: 0, pending: 0, units: 0 },
      ),
    [selectedRows],
  );

  const total = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          earned: acc.earned + r.amount,
          paid: acc.paid + (r.status === 'Paid' ? r.amount : 0),
          pending: acc.pending + (r.status === 'Paid' ? 0 : r.amount),
          units: acc.units + r.units,
        }),
        { earned: 0, paid: 0, pending: 0, units: 0 },
      ),
    [rows],
  );

  const split = (format: 'paperback' | 'ebook') => {
    if (rows.length === 0) return { count: 0, amount: 0 };
    const qty = (r: AuthorEarningsRow) => (format === 'paperback' ? r.paperbackQty : r.ebookQty);
    const rate = (r: AuthorEarningsRow) => (format === 'paperback' ? r.paperbackRate : r.ebookRate);
    const hasAll = rows.every(
      (r) =>
        r.units === 0 ||
        (r.paperbackQty !== undefined &&
          r.ebookQty !== undefined &&
          r.paperbackQty + r.ebookQty === r.units),
    );
    const exact =
      hasAll &&
      rows.every(
        (r) =>
          (!r.paperbackQty || r.paperbackRate !== undefined) &&
          (!r.ebookQty || r.ebookRate !== undefined) &&
          (r.paperbackQty ?? 0) * (r.paperbackRate ?? 0) +
            (r.ebookQty ?? 0) * (r.ebookRate ?? 0) ===
            r.amount,
      );
    return {
      count: hasAll ? rows.reduce((sum, r) => sum + (qty(r) ?? 0), 0) : null,
      amount: exact
        ? rows.reduce((sum, r) => sum + (qty(r) ?? 0) * (rate(r) ?? 0), 0)
        : null,
    };
  };

  async function voucher(row: AuthorEarningsRow) {
    setBusy(row.id);
    setError('');
    try {
      await downloadPremiumRoyaltyVoucherPdf({
        id: row.id,
        projectId: row.projectId,
        authorName,
        authorId,
        authorEmail,
        bookTitle: row.bookTitle,
        period: row.period,
        channel: row.channel,
        units: row.units,
        amount: row.amount,
        status: row.status,
        paperbackQty: row.paperbackQty,
        paperbackRate: row.paperbackRate,
        ebookQty: row.ebookQty,
        ebookRate: row.ebookRate,
        plan: row.plan,
        royaltyRateLabel: row.royaltyRateLabel,
        contractualRoyaltyTerms: row.contractualRoyaltyTerms,
        paymentDate: row.status === 'Paid' ? row.paymentDate : undefined,
        utrReference: row.status === 'Paid' ? row.utrReference : undefined,
        bookConfigs,
      });
    } catch {
      setError('Unable to download voucher. Try again.');
    } finally {
      setBusy('');
    }
  }

  async function exportPdf() {
    setBusy('pdf');
    setError('');
    try {
      await downloadPremiumRoyaltyStatementPdf({
        authorName,
        authorId,
        authorEmail,
        authorPhone,
        authorLocation,
        bookLabel: selectedBookLabel,
        planLabel: activeBookMeta?.planName,
        royaltyPctLabel: activeRoyaltyPctLabel,
        periodKey: selectedPeriodKey,
        periodLabel: selectedPeriodLabel,
        asOfDate: istNow.dateLabel,
        provisional: isProvisional,
        rows: selectedRows,
        bookConfigs,
      });
    } catch {
      setError('Unable to download statement PDF. Try again.');
    } finally {
      setBusy('');
    }
  }

  function exportCsv() {
    setError('');
    const csvContent = isNilExport
      ? buildNilCsv(authorName, selectedPeriodLabel, selectedBookLabel, activeRoyaltyPctLabel)
      : buildAuthorEarningsCsv(authorName, selectedRows);
    const prefix = isNilExport ? 'astralink-nil-royalty-' : 'astralink-royalty-';
    const url = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${prefix}${selectedPeriodKey}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const brandLogoSrc = `${import.meta.env.BASE_URL || '/'}brand/astralink-horizontal.svg`;
  const cardClass =
    'overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]';

  return (
    <div className="space-y-4">
      {/* Multi-Book Switcher: 2-4 Books -> Interactive Filled-Pill Bar | 5+ Books -> Rich Dropdown */}
      {bookCatalog.length >= 2 && bookCatalog.length <= 4 && (
        <div
          role="tablist"
          aria-label="Filter royalties by book"
          className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[#DCE4EF] bg-[#F1F5F9] p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!selectedBook}
            onClick={() => {
              setBookFilter('');
              setError('');
            }}
            className={cn(
              'inline-flex min-h-10 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer',
              !selectedBook
                ? 'bg-[#0A2A66] text-white shadow-xs'
                : 'text-[#334155] hover:bg-white',
            )}
          >
            <BookOpen className="size-3.5" aria-hidden="true" />
            <span>All Books ({bookCatalog.length})</span>
          </button>
          {bookCatalog.map((book) => {
            const active = selectedBook === book.id;
            return (
              <button
                key={book.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setBookFilter(book.id);
                  setError('');
                }}
                className={cn(
                  'inline-flex min-h-10 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer',
                  active
                    ? 'bg-[#0A2A66] text-white shadow-xs'
                    : 'text-[#334155] hover:bg-white',
                )}
              >
                <span className="max-w-[200px] truncate">{book.title}</span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[11px] tabular-nums',
                    active ? 'bg-white/20 text-white' : 'bg-[#E2E8F0] text-[#0A2A66]',
                  )}
                >
                  {book.royaltyPct}%
                </span>
              </button>
            );
          })}
        </div>
      )}

      {bookCatalog.length >= 5 && (
        <div className="max-w-md">
          <Select
            className="min-h-11"
            label="Book"
            aria-label="Filter royalty statements by title"
            value={selectedBook || '__all__'}
            onValueChange={(value) => {
              setBookFilter(value === '__all__' ? '' : value);
              setError('');
            }}
            options={[
              { value: '__all__', label: `All Books (${bookCatalog.length})` },
              ...bookCatalog.map((b) => ({
                value: b.id,
                label: `${b.title} · ${b.royaltyPct}% Royalty`,
              })),
            ]}
          />
        </div>
      )}

      {/* 1. Minimalist Earnings & Copies Summary Card */}
      <div className={`${cardClass} grid gap-5 p-5 sm:p-6 lg:grid-cols-2 lg:gap-6`}>
        <section aria-label="Royalty earnings" className="min-w-0 space-y-4 tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-[#53647C]">Total royalty earnings</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {activeBookMeta && (
                <span className="inline-flex items-center rounded-full border border-[#C7D7F5] bg-[#EEF3FB] px-2.5 py-0.5 text-xs font-semibold text-[#0A2A66]">
                  Royalty Share: {activeBookMeta.royaltyPct}%
                </span>
              )}
              <Status
                tone={rows.length === 0 ? 'warning' : total.pending > 0 ? 'warning' : 'success'}
                label={rows.length === 0 ? 'Pending' : total.pending > 0 ? 'Active' : 'All Paid'}
              />
            </div>
          </div>

          <div className="break-words text-4xl font-semibold tracking-tight text-[#0A2A66]">
            {money(total.earned)}
          </div>

          {activeBookMeta && bookCatalog.length === 1 && (
            <div className="text-xs font-medium text-[#64748B]">
              {activeBookMeta.title}
              {activeBookMeta.planName ? ` · ${activeBookMeta.planName}` : ''}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 border-t border-[#EEF2F6] pt-3.5">
            <div>
              <div className="text-xs text-[#64748B]">Paid</div>
              <div className="mt-1 text-xl font-semibold text-[#0A2A66]">{money(total.paid)}</div>
            </div>
            <div>
              <div className="text-xs text-[#64748B]">Pending payout</div>
              <div className="mt-1 text-xl font-semibold text-[#AD5528]">
                {money(total.pending)}
              </div>
            </div>
          </div>

          {total.earned > 0 && (
            <div
              role="img"
              aria-label={`Paid ${money(total.paid)}; pending ${money(total.pending)}`}
              className="flex h-2 overflow-hidden rounded-full bg-[#EEF2F6]"
            >
              <span
                className="bg-[#0A2A66]"
                style={{ width: `${Math.min(100, (total.paid / total.earned) * 100)}%` }}
              />
              <span className="flex-1 bg-[#E6B38F]" />
            </div>
          )}
        </section>

        <section className="min-w-0 space-y-4 border-t border-[#EEF2F6] pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-medium text-[#53647C]">Copies sold</h2>
            <strong className="text-2xl tabular-nums text-[#0A2A66]">{total.units}</strong>
          </div>
          {(['paperback', 'ebook'] as const).map((format) => {
            const s = split(format);
            return (
              <div key={format} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-[#0F172A]">
                    {format === 'paperback' ? 'Paperback' : 'eBook'}
                  </span>
                  <div className="text-right text-sm tabular-nums">
                    <strong>{s.count === null ? 'Not available' : `${s.count} copies`}</strong>
                    {s.amount !== null && (
                      <span className="ml-2 text-xs text-[#64748B]">{money(s.amount)}</span>
                    )}
                  </div>
                </div>
                {s.count !== null && s.count >= 0 && total.units > 0 && s.count <= total.units && (
                  <div className="h-1.5 overflow-hidden rounded-full bg-[#EEF2F6]">
                    <div
                      className={
                        format === 'paperback'
                          ? 'h-full rounded-full bg-[#0A2A66]'
                          : 'h-full rounded-full bg-[#CE6C2F]'
                      }
                      style={{ width: `${(s.count / total.units) * 100}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </div>

      {/* 2. Monthly / Yearly Statement Selector + In-App View Statement + PDF/CSV */}
      <section aria-label="Royalty statement viewer and download" className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
            <Calendar className="size-4 text-[#0A2A66]" aria-hidden="true" />
            <span>Royalty Statement</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isProvisional && <Status tone="info" label="Provisional" />}
            {isNilExport && <Status tone="neutral" label="Nil · ₹0" />}
          </div>
        </div>

        <div className="grid gap-3.5 p-5 sm:grid-cols-12 sm:items-end">
          <div
            className="flex gap-1 rounded-xl bg-[#F1F5F9] p-1 sm:col-span-3"
            role="group"
            aria-label="Statement period type"
          >
            {(['month', 'year'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={`min-h-10 flex-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  mode === m
                    ? 'bg-[#0A2A66] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {m === 'month' ? 'Monthly' : 'Yearly'}
              </button>
            ))}
          </div>

          <div className={mode === 'month' ? 'sm:col-span-2' : 'sm:col-span-4'}>
            <Select
              className="min-h-10"
              label="Year"
              aria-label="Statement year"
              value={selectedYear}
              onValueChange={(v) => {
                setYear(v);
                setMonth('');
              }}
              options={years.map((v) => ({ value: v, label: v }))}
            />
          </div>

          {mode === 'month' && (
            <div className="sm:col-span-3">
              <Select
                className="min-h-10"
                label="Month"
                aria-label="Statement month"
                value={selectedMonth}
                onValueChange={setMonth}
                options={months.map((v) => ({
                  value: v,
                  label:
                    v === currentPeriodKey
                      ? `${formatPeriodLabel(v)} (Current)`
                      : formatPeriodLabel(v),
                }))}
              />
            </div>
          )}

          <div
            className={cn(
              'flex flex-wrap gap-2 sm:justify-end',
              mode === 'month' ? 'sm:col-span-4' : 'sm:col-span-5',
            )}
          >
            <Button
              type="button"
              className="min-h-10"
              variant={statementPreviewOpen ? 'primary' : 'secondary'}
              aria-expanded={statementPreviewOpen}
              leadingIcon={
                statementPreviewOpen ? <EyeOff className="size-4" /> : <Eye className="size-4" />
              }
              onClick={() => setStatementPreviewOpen((v) => !v)}
            >
              {statementPreviewOpen ? 'Hide' : 'View Statement'}
            </Button>

            {!readOnlyPreview && (
              <>
                <Button
                  type="button"
                  className="min-h-10"
                  variant="primary"
                  disabled={busy === 'pdf'}
                  leadingIcon={<Download className="size-4" />}
                  onClick={() => void exportPdf()}
                >
                  {busy === 'pdf' ? 'Preparing…' : 'PDF'}
                </Button>
                <Button
                  type="button"
                  className="min-h-10"
                  variant="secondary"
                  disabled={Boolean(busy)}
                  onClick={exportCsv}
                >
                  CSV
                </Button>
              </>
            )}
          </div>
        </div>

        {/* IN-APP DIGITAL ROYALTY STATEMENT SHEET PREVIEW */}
        {statementPreviewOpen && (
          <div
            data-testid="portal-royalty-statement-preview"
            className="border-t border-[#DCE4EF] bg-[#F8FAFC] p-4 sm:p-6"
          >
            <div className="mx-auto max-w-4xl overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_12px_32px_-16px_rgba(10,42,102,0.22)]">
              <div className="h-1.5 w-full bg-gradient-to-r from-[#0A2A66] via-[#0A2A66] to-[#CE6C2F]" />

              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2E8F0] px-5 py-4 sm:px-6">
                <div className="space-y-1">
                  <img
                    src={brandLogoSrc}
                    alt="Astralink Publishing"
                    className="h-7 w-auto object-contain"
                  />
                  <p className="text-[11px] text-[#64748B]">
                    Jaipur, Rajasthan, India · astralink.in
                  </p>
                </div>

                <div className="text-left sm:text-right">
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
                      {isNilExport ? 'Nil Royalty Statement' : 'Royalty Statement'}
                    </span>
                    {isProvisional && <Status tone="info" label="Provisional" />}
                  </div>
                  <p className="mt-0.5 text-xs font-medium text-[#475569]">
                    {selectedPeriodLabel} · As of {istNow.dateLabel}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-4 text-xs sm:grid-cols-2 sm:px-6">
                <div className="space-y-1">
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#CE6C2F]">
                    Author Details
                  </div>
                  <div className="text-sm font-bold text-[#0F172A]">{authorName}</div>
                  <div className="text-[#475569]">
                    {[authorId ? `ID: ${authorId}` : '', authorEmail].filter(Boolean).join(' · ')}
                  </div>
                  {(authorPhone || authorLocation) && (
                    <div className="text-[#64748B]">
                      {[authorPhone, authorLocation].filter(Boolean).join(' · ')}
                    </div>
                  )}
                </div>

                <div className="space-y-1 sm:border-l sm:border-[#E2E8F0] sm:pl-5">
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#CE6C2F]">
                    Title &amp; Royalty Terms
                  </div>
                  <div className="text-sm font-bold text-[#0F172A]">{selectedBookLabel}</div>
                  <div className="text-[#475569]">
                    Plan: {activeBookMeta?.planName || 'Standard'} · Royalty Share:{' '}
                    <strong className="text-[#0A2A66]">{activeRoyaltyPctLabel}</strong>
                  </div>
                  <div className="text-[#64748B]">Period: {selectedPeriodLabel}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 border-b border-[#EEF2F6] px-5 py-4 tabular-nums sm:grid-cols-4 sm:px-6">
                {[
                  { label: 'Net Copies Sold', value: String(selectedTotals.units), tone: 'text-[#0F172A]' },
                  { label: 'Period Royalty', value: money(selectedTotals.earned), tone: 'text-[#0A2A66]' },
                  { label: 'Settled / Paid', value: money(selectedTotals.paid), tone: 'text-[#166534]' },
                  { label: 'Pending Payout', value: money(selectedTotals.pending), tone: 'text-[#AD5528]' },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5"
                  >
                    <div className="text-[11px] font-medium text-[#64748B]">{k.label}</div>
                    <div className={`mt-0.5 text-base font-bold ${k.tone}`}>{k.value}</div>
                  </div>
                ))}
              </div>

              {isNilExport ? (
                <div className="px-6 py-8 text-center space-y-1">
                  <div className="text-sm font-semibold text-[#0A2A66]">
                    Nil Statement — No sales recorded in {selectedPeriodLabel}
                  </div>
                  <div className="text-xs text-[#64748B] tabular-nums">
                    Scope: {selectedBookLabel} · Net Copies: 0 · Royalty Payable: ₹0.00
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] bg-[#EEF3FB] text-[11px] font-semibold uppercase tracking-wider text-[#334155]">
                        <th className="py-2.5 pl-5 pr-3">Period</th>
                        <th className="px-3 py-2.5">Title</th>
                        <th className="px-3 py-2.5">Platform</th>
                        <th className="px-3 py-2.5">Copies (PB / eB)</th>
                        <th className="px-3 py-2.5">Share</th>
                        <th className="px-3 py-2.5 text-right">Royalty</th>
                        <th className="py-2.5 pl-3 pr-5 text-right">Status / UTR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF2F6]">
                      {selectedRows.map((r) => {
                        const pct = resolveBookRoyaltyPct({
                          projectId: r.projectId,
                          planName: r.plan,
                          contractualTerms: r.contractualRoyaltyTerms,
                          royaltyRateLabel: r.royaltyRateLabel,
                          bookConfigs,
                        });
                        return (
                          <tr key={r.id} className="hover:bg-[#FAFBFD]">
                            <td className="py-3 pl-5 pr-3 font-semibold text-[#0A2A66] whitespace-nowrap">
                              {formatPeriodLabel(r.period)}
                            </td>
                            <td className="px-3 py-3 font-medium text-[#0F172A]">{r.bookTitle}</td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              {CHANNEL_DISPLAY_NAMES[r.channel as Channel] ?? r.channel}
                            </td>
                            <td className="px-3 py-3 text-[#475569] whitespace-nowrap">
                              {r.paperbackQty === undefined && r.ebookQty === undefined
                                ? `${r.units} copies`
                                : `${r.units} (${r.paperbackQty ?? 0} PB / ${r.ebookQty ?? 0} eB)`}
                            </td>
                            <td className="px-3 py-3 font-semibold text-[#334155]">{pct}%</td>
                            <td className="px-3 py-3 text-right font-bold text-[#0F172A] whitespace-nowrap">
                              {money(r.amount)}
                            </td>
                            <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                              <Status
                                tone={
                                  r.status === 'Paid'
                                    ? 'success'
                                    : r.status === 'Processing'
                                      ? 'info'
                                      : 'warning'
                                }
                                label={r.status}
                              />
                              {r.status === 'Paid' && r.utrReference && (
                                <div className="mt-0.5 font-mono text-[10.5px] text-[#64748B]">
                                  UTR {r.utrReference}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#FAFBFD] px-5 py-3 text-[11px] text-[#64748B] sm:px-6">
                <span>
                  This statement is computer-generated digitally and does not require a physical signature.
                </span>
                <div className="flex items-center gap-2">
                  {!readOnlyPreview && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={busy === 'pdf'}
                      leadingIcon={<Download className="size-3.5" />}
                      onClick={() => void exportPdf()}
                    >
                      Download PDF
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    leadingIcon={<X className="size-3.5" />}
                    onClick={() => setStatementPreviewOpen(false)}
                  >
                    Close
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 3. Single Unified Statements & Payouts List (With Inline Row View) */}
      <section aria-label="Statements and payouts" className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
          <h2 className="text-sm font-semibold text-[#0F172A]">Statements &amp; Payouts</h2>
          <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0A2A66] ring-1 ring-[#CBD5E1]">
            {rows.length}
          </span>
        </div>

        {rows.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#64748B]">No statements recorded yet.</div>
        ) : (
          <ul className="divide-y divide-[#EEF2F6]">
            {rows.map((row) => {
              const rowPct = resolveBookRoyaltyPct({
                projectId: row.projectId,
                planName: row.plan,
                contractualTerms: row.contractualRoyaltyTerms,
                royaltyRateLabel: row.royaltyRateLabel,
                bookConfigs,
              });
              const rowPlan = resolveBookDisplayPlan({
                projectId: row.projectId,
                fallbackPlan: row.plan,
                bookConfigs,
              });
              const isExpanded = expandedRowId === row.id;

              return (
                <li key={row.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 basis-56 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-[#0A2A66]">
                          {formatPeriodLabel(row.period)}
                        </span>
                        <ChannelLabel channel={row.channel} compact />
                        <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-semibold text-[#334155] tabular-nums">
                          {rowPct}% Share
                        </span>
                        <Status
                          tone={
                            row.status === 'Paid'
                              ? 'success'
                              : row.status === 'Processing'
                                ? 'info'
                                : 'warning'
                          }
                          label={row.status}
                        />
                      </div>
                      <div className="break-words text-sm font-semibold text-[#0F172A]">
                        {row.bookTitle}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[#64748B] tabular-nums">
                        <span>
                          {row.paperbackQty === undefined && row.ebookQty === undefined
                            ? `${row.units} copies`
                            : [
                                (row.paperbackQty ?? 0) > 0 ? `Paperback: ${row.paperbackQty}` : '',
                                (row.ebookQty ?? 0) > 0 ? `eBook: ${row.ebookQty}` : '',
                                (row.paperbackQty ?? 0) === 0 && (row.ebookQty ?? 0) === 0
                                  ? '0 copies'
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                        </span>
                        {row.status === 'Paid' && (
                          <Fragment>
                            {row.paymentDate && <span>· Paid {row.paymentDate.slice(0, 10)}</span>}
                            {row.utrReference && (
                              <span className="font-mono">· UTR ••••{row.utrReference.slice(-4)}</span>
                            )}
                          </Fragment>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-right">
                      <strong className="mr-1 text-base font-bold tabular-nums text-[#0F172A]">
                        {money(row.amount)}
                      </strong>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-expanded={isExpanded}
                        leadingIcon={
                          isExpanded ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />
                        }
                        onClick={() => setExpandedRowId(isExpanded ? null : row.id)}
                      >
                        {isExpanded ? 'Hide' : 'View'}
                      </Button>
                      {!readOnlyPreview && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={Boolean(busy)}
                          loading={busy === row.id}
                          leadingIcon={<FileText className="size-3.5" />}
                          onClick={() => void voucher(row)}
                        >
                          {row.status === 'Paid' ? 'Voucher' : 'PDF'}
                        </Button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-3.5 grid grid-cols-1 gap-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5 text-xs tabular-nums sm:grid-cols-3">
                      <div>
                        <span className="block text-[11px] text-[#64748B]">Format Breakdown</span>
                        <span className="mt-0.5 block font-semibold text-[#0F172A]">
                          Paperback: {row.paperbackQty ?? 0}
                          {row.paperbackRate !== undefined ? ` (${money(row.paperbackRate)}/copy)` : ''}
                        </span>
                        <span className="block font-semibold text-[#0F172A]">
                          eBook: {row.ebookQty ?? 0}
                          {row.ebookRate !== undefined ? ` (${money(row.ebookRate)}/copy)` : ''}
                        </span>
                      </div>

                      <div>
                        <span className="block text-[11px] text-[#64748B]">Plan &amp; Share</span>
                        <span className="mt-0.5 block font-semibold text-[#0F172A]">
                          {rowPlan} · {rowPct}% Author Royalty
                        </span>
                        <span className="block text-[#64748B]">Statement Ref: {row.id}</span>
                      </div>

                      <div>
                        <span className="block text-[11px] text-[#64748B]">Settlement Details</span>
                        {row.status === 'Paid' ? (
                          <>
                            <span className="mt-0.5 block font-semibold text-[#166534]">
                              Paid {row.paymentDate ? `on ${row.paymentDate.slice(0, 10)}` : ''}
                            </span>
                            {row.utrReference && (
                              <span className="block font-mono text-[#334155]">
                                UTR: {row.utrReference}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="mt-0.5 block font-semibold text-[#AD5528]">
                            Awaiting bank payout settlement
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-semibold text-[#991B1B]"
        >
          {error}
        </p>
      )}
    </div>
  );
}
