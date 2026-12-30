import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, IndianRupee, Search, TrendingUp } from 'lucide-react';
import { money } from '../../domain/workspace';
import { CHANNEL_DISPLAY_NAMES, MONTH_OPTIONS, formatPeriodLabel } from '../royalties/royaltyModel';
import type { RoyaltyState } from '../royalties/royaltyModel';
import type { Author } from '../authors/crmModel';
import {
  deriveStatementFinancialSplit,
  exportAdminRoyaltyStatements,
  resolveBookDisplayPlan,
} from '../royalties/royaltySplitAndExport';
import type { BookRoyaltyConfigMap } from '../royalties/royaltySplitAndExport';
import { ChannelLabel } from '../royalties/ChannelBrandMark';
import { Button, EmptyState, Input, Select, Status } from '@/design-system';

export interface FinanceRoyaltyIncomePanelProps {
  royalties: RoyaltyState;
  authors: readonly Author[];
  bookConfigs?: BookRoyaltyConfigMap;
}

export default function FinanceRoyaltyIncomePanel({
  royalties,
  authors,
  bookConfigs = {},
}: FinanceRoyaltyIncomePanelProps) {
  const [query, setQuery] = useState('');
  const [yearFilter, setYearFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState('all');

  const authorNameById = useMemo(
    () => new Map(authors.map((a) => [a.id, a.name || a.id])),
    [authors],
  );

  // Only published statements count toward confirmed Finance Royalty Income
  const publishedStatements = useMemo(
    () => royalties.statements.filter((s) => s.publishedToAuthor === true),
    [royalties.statements],
  );

  const draftCount = royalties.statements.length - publishedStatements.length;

  const years = useMemo(
    () =>
      Array.from(new Set(publishedStatements.map((s) => s.period.slice(0, 4))))
        .sort()
        .reverse(),
    [publishedStatements],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return publishedStatements
      .filter((s) => {
        if (yearFilter !== 'all' && !s.period.startsWith(`${yearFilter}-`)) return false;
        if (monthFilter !== 'all' && s.period.slice(5, 7) !== monthFilter) return false;
        if (!q) return true;
        const aName = authorNameById.get(s.authorId) ?? s.authorId;
        return `${s.id} ${s.title} ${aName} ${s.authorId} ${CHANNEL_DISPLAY_NAMES[s.channel] ?? s.channel}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.period.localeCompare(a.period) || b.id.localeCompare(a.id));
  }, [publishedStatements, yearFilter, monthFilter, query, authorNameById]);

  const summary = useMemo(() => {
    return filtered.reduce(
      (acc, s) => {
        const split = deriveStatementFinancialSplit(s, bookConfigs);
        return {
          copies: acc.copies + s.units,
          grossPoolPaise: acc.grossPoolPaise + split.grossPoolPaise,
          authorSharePaise: acc.authorSharePaise + split.authorSharePaise,
          astralinkIncomePaise: acc.astralinkIncomePaise + split.publisherIncomePaise,
          revenueSharingCount:
            acc.revenueSharingCount + (split.publisherIncomePaise > 0 ? 1 : 0),
        };
      },
      {
        copies: 0,
        grossPoolPaise: 0,
        authorSharePaise: 0,
        astralinkIncomePaise: 0,
        revenueSharingCount: 0,
      },
    );
  }, [filtered, bookConfigs]);

  const dateTag = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);

  return (
    <div className="space-y-5">
      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: 'Total Royalty Pool (100%)',
            value: money(summary.grossPoolPaise),
            sub: `${summary.copies.toLocaleString('en-IN')} copies across ${filtered.length} statements`,
            accent: 'text-[#0F172A]',
          },
          {
            label: 'Author Share Payable',
            value: money(summary.authorSharePaise),
            sub: 'Credited to Author Royalties',
            accent: 'text-[#0A2A66]',
          },
          {
            label: 'Astralink Royalty Income',
            value: money(summary.astralinkIncomePaise),
            sub: `${summary.revenueSharingCount} revenue-sharing records`,
            accent: 'text-[#166534]',
          },
          {
            label: 'Drafts Excluded',
            value: String(draftCount),
            sub: 'Unpublished drafts excluded until published',
            accent: 'text-[#64748B]',
          },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-[#DCE4EF] bg-white px-4 py-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]"
          >
            <div className="text-xs font-medium text-[#64748B]">{card.label}</div>
            <div className={`mt-1 text-2xl font-bold tracking-tight tabular-nums ${card.accent}`}>
              {card.value}
            </div>
            <div className="mt-1 text-[11.5px] text-[#64748B]">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Main Ledger Card */}
      <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <TrendingUp className="size-4" />
            </span>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Astralink Publisher Share from Book Royalties
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              leadingIcon={<FileSpreadsheet className="size-3.5" />}
              onClick={() =>
                exportAdminRoyaltyStatements({
                  statements: filtered,
                  scope: 'all',
                  format: 'xlsx',
                  authorNameById,
                  bookConfigs,
                  dateTag: `finance-income-${dateTag}`,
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
                  statements: filtered,
                  scope: 'all',
                  format: 'csv',
                  authorNameById,
                  bookConfigs,
                  dateTag: `finance-income-${dateTag}`,
                })
              }
            >
              CSV
            </Button>
            <a
              href="#/royalties"
              className="inline-flex min-h-8 items-center rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0A2A66] hover:bg-[#F8FAFC]"
            >
              Open Royalties →
            </a>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3">
          <div className="min-w-[220px] flex-1">
            <Input
              aria-label="Search royalty income"
              placeholder="Search book, author, or statement ID…"
              leadingIcon={<Search className="size-3.5" />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="w-28">
            <Select
              aria-label="Filter income by year"
              value={yearFilter}
              onValueChange={setYearFilter}
              options={[
                { value: 'all', label: 'All Years' },
                ...years.map((y) => ({ value: y, label: y })),
              ]}
            />
          </div>
          <div className="w-36">
            <Select
              aria-label="Filter income by month"
              value={monthFilter}
              onValueChange={setMonthFilter}
              options={[
                { value: 'all', label: 'All Months' },
                ...MONTH_OPTIONS.map((m) => ({ value: m.value, label: m.label })),
              ]}
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={<IndianRupee className="size-4" />}
              title="No published royalty income records yet"
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#EEF2F6] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                  <th className="py-2.5 pl-5 pr-3">Period</th>
                  <th className="px-3 py-2.5">Book &amp; Author</th>
                  <th className="px-3 py-2.5">Platform</th>
                  <th className="px-3 py-2.5 text-right">Total 100%</th>
                  <th className="px-3 py-2.5 text-right">Author Share</th>
                  <th className="px-3 py-2.5 text-right">Astralink Income</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Author Payout</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F6] tabular-nums">
                {filtered.map((s) => {
                  const split = deriveStatementFinancialSplit(s, bookConfigs);
                  const authorName = authorNameById.get(s.authorId) ?? s.authorId;
                  const planLabel = resolveBookDisplayPlan({
                    projectId: s.projectId,
                    fallbackPlan: s.plan,
                    bookConfigs,
                  });
                  return (
                    <tr key={s.id} className="hover:bg-[#FAFBFD]">
                      <td className="py-3 pl-5 pr-3 whitespace-nowrap font-medium text-[#0F172A]">
                        {formatPeriodLabel(s.period)}
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-semibold text-[#0F172A]">{s.title}</div>
                        <div className="text-xs text-[#64748B]">
                          {authorName} ({s.authorId}) · {planLabel} · {s.units} copies
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <ChannelLabel channel={s.channel} compact />
                      </td>
                      <td className="px-3 py-3 text-right font-medium text-[#0F172A]">
                        {money(split.grossPoolPaise)}
                      </td>
                      <td className="px-3 py-3 text-right text-[#0A2A66]">
                        <div className="font-semibold">{money(split.authorSharePaise)}</div>
                        <div className="text-[11px] text-[#64748B]">{split.royaltyPct}%</div>
                      </td>
                      <td className="px-3 py-3 text-right text-[#166534]">
                        <div className="font-bold">{money(split.publisherIncomePaise)}</div>
                        <div className="text-[11px] text-[#64748B]">{split.publisherPct}%</div>
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        <Status
                          tone={s.status === 'Paid' ? 'success' : 'warning'}
                          label={s.status}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
