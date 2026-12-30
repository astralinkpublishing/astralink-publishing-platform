import { useMemo, useState } from 'react';
import { Calendar, Download, FileText } from 'lucide-react';
import { downloadPublishedRoyaltyStatement } from '../../../../main/src/lib/accountDocumentPdf';
import { money } from '../../domain/workspace';
import { CHANNEL_DISPLAY_NAMES, formatPeriodLabel } from './royaltyModel';
import type { Channel } from './royaltyModel';
import type { AuthorEarningsRow } from '../portal/authorPortalModel';
import { buildAuthorEarningsCsv } from '../portal/authorPortalModel';
import { downloadRoyaltyVoucherPdf } from './royaltyVoucherPdf';
import { ChannelLabel } from './ChannelBrandMark';
import { Button, Select, Status } from '@/design-system';

export interface AuthorMyRoyaltiesViewProps {
  authorName: string;
  authorId?: string;
  statements: AuthorEarningsRow[];
  books: Array<{ id: string; title: string }>;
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
  asOfDate: string,
  provisional: boolean,
): string {
  const headers = ['Author', 'Book', 'Period', 'Status', 'Net Copies', 'Royalty (INR)', 'Note'];
  const note = `Nil Statement - No sales recorded based on records published as of ${asOfDate}${provisional ? ' (Provisional)' : ''}. Internal non-GST royalty record.`;
  const row = [
    authorName,
    bookLabel,
    periodLabel,
    provisional ? 'Nil (Provisional)' : 'Nil',
    0,
    '0.00',
    note,
  ];
  return [headers.map(csvSafeCell).join(','), row.map(csvSafeCell).join(',')].join('\n');
}

async function downloadNilStatementPdf(params: {
  authorName: string;
  authorId?: string;
  bookLabel: string;
  periodKey: string;
  periodLabel: string;
  asOfDate: string;
  provisional: boolean;
}) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const margin = 18;
  const width = 210 - margin * 2;

  doc.setDrawColor(10, 42, 102);
  doc.setLineWidth(1);
  doc.line(margin, 14, 210 - margin, 14);
  doc.setDrawColor(206, 108, 47);
  doc.setLineWidth(0.5);
  doc.line(margin, 15.5, margin + 45, 15.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(10, 42, 102);
  doc.text('Astralink Publishing', margin, 25);

  doc.setFontSize(10.5);
  doc.setTextColor(206, 108, 47);
  doc.text(
    params.provisional ? 'NIL ROYALTY STATEMENT (PROVISIONAL)' : 'NIL ROYALTY STATEMENT',
    210 - margin,
    25,
    { align: 'right' },
  );

  doc.setDrawColor(220, 228, 239);
  doc.setLineWidth(0.3);
  doc.line(margin, 31, 210 - margin, 31);

  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  const metaRows: Array<[string, string]> = [
    ['Author Name', params.authorName],
    ...(params.authorId ? [['Author ID', params.authorId] as [string, string]] : []),
    ['Title Scope', params.bookLabel],
    ['Reporting Period', `${params.periodLabel}${params.provisional ? ' (Provisional)' : ''}`],
    ['Records Published As Of', params.asOfDate],
  ];

  let y = 41;
  for (const [label, value] of metaRows) {
    doc.setFont('helvetica', 'bold');
    doc.text(`${label}:`, margin, y);
    doc.setFont('helvetica', 'normal');
    doc.text(String(value), margin + 48, y);
    y += 6.8;
  }

  y += 5;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(220, 228, 239);
  doc.rect(margin, y, width, 34, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(10, 42, 102);
  doc.text('Period Summary — No Sales Recorded', margin + 6, y + 10);

  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  doc.text('Net Copies Sold: 0', margin + 6, y + 20);
  doc.text('Total Royalty Earned: INR 0.00', margin + 68, y + 20);
  doc.text('Royalty Paid: INR 0.00', margin + 6, y + 28);
  doc.text('Pending Payout: INR 0.00', margin + 68, y + 28);

  y += 45;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  const noteLines = doc.splitTextToSize(
    `Nil Statement: No sales were recorded for "${params.bookLabel}" during ${params.periodLabel} based on records published as of ${params.asOfDate}.` +
      (params.provisional
        ? ' Because this reporting period is still ongoing, this statement is provisional and updates automatically if sales reports are published.'
        : ' If a distribution partner reports sales for this period later, an updated statement replaces this nil record automatically.'),
    width,
  );
  doc.text(noteLines, margin, y);

  doc.setDrawColor(220, 228, 239);
  doc.line(margin, 273, 210 - margin, 273);
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Internal royalty statement record only — not a GST tax invoice. No payout or UTR reference applies to a nil statement.',
    margin,
    279,
  );

  const safePeriod = params.periodKey.replace(/[^0-9A-Za-z-]/g, '');
  doc.save(`astralink-nil-royalty-${safePeriod}.pdf`);
}

async function downloadStatement(author: string, period: string, rows: AuthorEarningsRow[]) {
  return downloadPublishedRoyaltyStatement(author, period, rows, {
    money,
    period: formatPeriodLabel,
    channel: (value) => CHANNEL_DISPLAY_NAMES[value as Channel] ?? value,
  });
}

export default function AuthorMyRoyaltiesView({
  authorName,
  authorId,
  statements,
  books,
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

  const bookOptions = useMemo(() => {
    const titles = new Map(books.map((book) => [book.id, book.title]));
    for (const row of statements) {
      if (row.projectId && !titles.has(row.projectId)) {
        titles.set(row.projectId, row.bookTitle);
      }
    }
    const counts = new Map<string, number>();
    return Array.from(titles, ([value, title]) => {
      const index = (counts.get(title) ?? 0) + 1;
      counts.set(title, index);
      return { value, label: index === 1 ? title : `${title} (${index})` };
    });
  }, [books, statements]);

  const selectedBook = bookOptions.some((option) => option.value === bookFilter) ? bookFilter : '';
  const selectedBookLabel = selectedBook
    ? (bookOptions.find((o) => o.value === selectedBook)?.label ?? 'Selected book')
    : 'All titles';

  const rows = useMemo(
    () =>
      statements
        .filter((row) => !selectedBook || row.projectId === selectedBook)
        .sort((a, b) => b.period.localeCompare(a.period) || b.id.localeCompare(a.id)),
    [statements, selectedBook],
  );

  // Calendar years & months capped strictly at current IST month (future months blocked)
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
      await downloadRoyaltyVoucherPdf({
        ...row,
        authorName,
        authorId,
        utrReference: row.status === 'Paid' ? row.utrReference : undefined,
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
      if (isNilExport) {
        await downloadNilStatementPdf({
          authorName,
          authorId,
          bookLabel: selectedBookLabel,
          periodKey: selectedPeriodKey,
          periodLabel: selectedPeriodLabel,
          asOfDate: istNow.dateLabel,
          provisional: isProvisional,
        });
      } else {
        await downloadStatement(authorName, selectedPeriodKey, selectedRows);
      }
    } catch {
      setError('Unable to download statement PDF. Try again.');
    } finally {
      setBusy('');
    }
  }

  function exportCsv() {
    setError('');
    const csvContent = isNilExport
      ? buildNilCsv(
          authorName,
          selectedPeriodLabel,
          selectedBookLabel,
          istNow.dateLabel,
          isProvisional,
        )
      : buildAuthorEarningsCsv(authorName, selectedRows);
    const prefix = isNilExport ? 'astralink-nil-royalty-' : 'astralink-royalty-';
    const url = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${prefix}${selectedPeriodKey}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const cardClass =
    'overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]';

  return (
    <div className="space-y-4">
      {bookOptions.length > 1 && (
        <div className="max-w-xs">
          <Select
            className="min-h-11"
            aria-label="Filter royalty statements by title"
            value={selectedBook}
            onValueChange={(value) => {
              setBookFilter(value);
              setError('');
            }}
            options={[{ value: '', label: 'All titles' }, ...bookOptions]}
          />
        </div>
      )}

      {/* 1. Minimalist Earnings & Copies Summary Card */}
      <div className={`${cardClass} grid gap-5 p-5 sm:p-6 lg:grid-cols-2 lg:gap-6`}>
        <section aria-label="Royalty earnings" className="min-w-0 space-y-4 tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-[#53647C]">Total royalty earnings</span>
            <Status
              tone={rows.length === 0 ? 'warning' : total.pending > 0 ? 'warning' : 'success'}
              label={rows.length === 0 ? 'Pending' : total.pending > 0 ? 'Active' : 'All Paid'}
            />
          </div>
          <div className="break-words text-4xl font-semibold tracking-tight text-[#0A2A66]">
            {money(total.earned)}
          </div>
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
          {rows.length === 0 && (
            <p className="text-xs text-[#64748B]">
              Royalty Dashboard is active. You can download a monthly or yearly Nil statement below anytime.
            </p>
          )}
        </section>
      </div>

      {/* 2. Always-On Monthly / Yearly Statement Download (Active at Rs. 0 too) */}
      {!readOnlyPreview && (
        <section aria-label="Download royalty statement" className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
              <Calendar className="size-4 text-[#0A2A66]" aria-hidden="true" />
              <span>Download Statement (PDF / CSV)</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isProvisional && <Status tone="info" label="Provisional" />}
              {isNilExport && <Status tone="neutral" label="Nil Statement · ₹0" />}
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

            <div className={mode === 'month' ? 'sm:col-span-2' : 'sm:col-span-5'}>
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

            <div className="flex flex-wrap gap-2 sm:col-span-4 sm:justify-end">
              <Button
                className="min-h-10"
                disabled={busy === 'pdf'}
                leadingIcon={<Download className="size-4" />}
                onClick={() => void exportPdf()}
              >
                {busy === 'pdf' ? 'Preparing…' : isNilExport ? 'Download Nil PDF' : 'Download PDF'}
              </Button>
              <Button
                className="min-h-10"
                variant="secondary"
                disabled={Boolean(busy)}
                onClick={exportCsv}
              >
                CSV
              </Button>
            </div>
          </div>

          <p className="border-t border-[#EEF2F6] bg-[#FAFBFD] px-5 py-2.5 text-[11.5px] text-[#64748B]">
            {isNilExport
              ? `Nil Statement: No sales recorded for ${selectedBookLabel} in ${selectedPeriodLabel} based on records published as of ${istNow.dateLabel}.`
              : `${selectedRows.length} published ${selectedRows.length === 1 ? 'record' : 'records'} included for ${selectedPeriodLabel} (as of ${istNow.dateLabel}).`}{' '}
            Internal non-GST royalty record.
          </p>
        </section>
      )}

      {/* 3. Single Unified Statements & Payouts List */}
      <section aria-label="Statements and payouts" className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
          <h2 className="text-sm font-semibold text-[#0F172A]">Statements &amp; Payouts</h2>
          <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0A2A66] ring-1 ring-[#CBD5E1]">
            {rows.length}
          </span>
        </div>

        {rows.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#64748B]">
            {selectedBook
              ? 'No published statements for this title yet.'
              : 'Published sales statements and UTR payout records appear here when sales are reported.'}
          </div>
        ) : (
          <ul className="divide-y divide-[#EEF2F6]">
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
              >
                <div className="min-w-0 flex-1 basis-56 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[#0A2A66]">
                      {formatPeriodLabel(row.period)}
                    </span>
                    <ChannelLabel channel={row.channel} compact />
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
                        ? `${row.units} net copies`
                        : `Paperback: ${row.paperbackQty ?? 0} · eBook: ${row.ebookQty ?? 0}`}
                    </span>
                    {row.status === 'Paid' && (
                      <>
                        {row.paymentDate && <span>· Paid {row.paymentDate.slice(0, 10)}</span>}
                        {row.utrReference && (
                          <span className="font-mono">· UTR ••••{row.utrReference.slice(-4)}</span>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 text-right">
                  <strong className="text-base font-bold tabular-nums text-[#0F172A]">
                    {money(row.amount)}
                  </strong>
                  {!readOnlyPreview && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={Boolean(busy)}
                      loading={busy === row.id}
                      leadingIcon={<FileText className="size-3.5" />}
                      onClick={() => void voucher(row)}
                    >
                      {row.status === 'Paid' ? 'Voucher' : 'Statement'}
                    </Button>
                  )}
                </div>
              </li>
            ))}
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
