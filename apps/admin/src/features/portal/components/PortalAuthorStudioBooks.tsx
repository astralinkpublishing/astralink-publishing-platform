import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Check,
  ExternalLink,
  Plus,
  Search,
  Sparkles,
  Wallet,
} from 'lucide-react';
import PortalBookCover from './PortalBookCover';
import { formatInrPaise } from '../../finance/financeModel';
import type { BookCertificateRecord } from '../../certificates/certificateModel';
import { Button } from '@/design-system';
import { cn } from '@/lib/utils';

export interface AuthorStudioStoreLink {
  platform: string;
  label: string;
  url: string;
}

export interface AuthorStudioBookEntry {
  key: string;
  kind: 'project' | 'request';
  projectId?: string;
  agreementId?: string;
  title: string;
  planName: string;
  coverUrl: string | null;
  statusLabel: string;
  progressPercent: number;
  isDone: boolean;
  manualPublication?: boolean;
  outstandingPaise: number;
  paymentPartial: boolean;
  paymentDone: boolean;
  actionRequiredLabel?: string | null;
  isbn?: string;
  royaltyPct?: number;
  storeLinks: AuthorStudioStoreLink[];
  certificate?: BookCertificateRecord | null;
}

type StudioFilter = 'all' | 'in_production' | 'published';

const MILESTONE_LABELS = ['Agreement', 'Manuscript', 'Cover', 'ISBN', 'Live'] as const;

function resolveMilestoneIndex(entry: AuthorStudioBookEntry): number {
  if (entry.isDone || entry.manualPublication || entry.progressPercent >= 98) return 5;
  const s = entry.statusLabel.toLowerCase();
  if (s.includes('agreement') || s.includes('request') || s.includes('sign')) return 0;
  if (s.includes('payment')) return 0;
  if (s.includes('manuscript') || s.includes('draft') || s.includes('interior')) return 1;
  if (s.includes('cover')) return 2;
  if (s.includes('isbn')) return 3;
  if (
    s.includes('print') ||
    s.includes('publish') ||
    s.includes('release') ||
    entry.progressPercent >= 80
  ) {
    return 4;
  }
  return Math.min(4, Math.max(0, Math.floor((entry.progressPercent / 100) * 5)));
}

export interface PortalAuthorStudioBooksProps {
  entries: readonly AuthorStudioBookEntry[];
  authorDisplayName: string;
  bookSearch: string;
  onBookSearchChange: (val: string) => void;
  onStartNewBook: () => void;
  onOpenProject: (projectId: string) => void;
  onOpenRequest: (agreementId: string) => void;
  onOpenRoyalties: () => void;
  onDownloadCertificate?: (cert: BookCertificateRecord) => void;
  downloadingId?: string;
  isAdminPreview?: boolean;
}

export default function PortalAuthorStudioBooks({
  entries,
  authorDisplayName,
  bookSearch,
  onBookSearchChange,
  onStartNewBook,
  onOpenProject,
  onOpenRequest,
  onOpenRoyalties,
  onDownloadCertificate,
  downloadingId = '',
  isAdminPreview = false,
}: PortalAuthorStudioBooksProps) {
  const [filter, setFilter] = useState<StudioFilter>('all');

  const counts = useMemo(() => {
    const published = entries.filter((e) => e.isDone || e.manualPublication).length;
    return {
      all: entries.length,
      in_production: entries.length - published,
      published,
    };
  }, [entries]);

  const visibleEntries = useMemo(() => {
    const q = bookSearch.trim().toLowerCase();
    return entries.filter((entry) => {
      const isPub = entry.isDone || Boolean(entry.manualPublication);
      if (filter === 'published' && !isPub) return false;
      if (filter === 'in_production' && isPub) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        (entry.isbn ?? '').toLowerCase().includes(q) ||
        entry.planName.toLowerCase().includes(q)
      );
    });
  }, [entries, filter, bookSearch]);

  function openEntry(entry: AuthorStudioBookEntry) {
    if (entry.kind === 'project' && entry.projectId) {
      onOpenProject(entry.projectId);
    } else if (entry.agreementId) {
      onOpenRequest(entry.agreementId);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1040px] space-y-5" data-testid="portal-books-directory">
      {/* 1. Uniform Filled-Pill Strip (All Books | In Production | Published + New Book) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#DCE4EF] bg-[#F1F5F9] p-1.5">
        <div role="tablist" aria-label="Filter books" className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All Books', count: counts.all },
              { id: 'in_production', label: 'In Production', count: counts.in_production },
              { id: 'published', label: 'Published', count: counts.published },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={cn(
                  'inline-flex min-h-10 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer sm:text-sm',
                  active
                    ? 'bg-[#0A2A66] text-white shadow-xs'
                    : 'text-[#334155] hover:bg-white',
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-xs tabular-nums',
                    active ? 'bg-white/20 text-white' : 'bg-[#E2E8F0] text-[#475569]',
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {entries.length > 2 && (
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#64748B]"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search my books"
                placeholder="Search title or ISBN…"
                value={bookSearch}
                onChange={(e) => onBookSearchChange(e.target.value)}
                className="h-10 w-48 rounded-xl border border-[#CBD5E1] bg-white pl-8 pr-3 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0A2A66] focus:outline-none sm:w-56"
              />
            </div>
          )}

          <Button
            type="button"
            size="sm"
            variant="primary"
            className="min-h-10 rounded-xl"
            leadingIcon={<Plus className="size-4" />}
            onClick={onStartNewBook}
          >
            New Book
          </Button>
        </div>
      </div>

      {/* 2. Empty State or Rich Author Studio Book Cards */}
      {entries.length === 0 ? (
        <section className="flex flex-col items-center justify-center rounded-2xl border border-[#DCE4EF] bg-white px-6 py-12 text-center shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]">
          <span className="mb-3.5 grid size-12 place-items-center rounded-2xl bg-[#EEF3FB] text-[#0A2A66]">
            <BookOpen className="size-6" aria-hidden="true" />
          </span>
          <h2 className="text-lg font-semibold text-[#0F172A]">No books yet</h2>
          <Button
            type="button"
            variant="primary"
            className="mt-4 min-h-11 rounded-xl"
            leadingIcon={<Plus className="size-4" />}
            onClick={onStartNewBook}
          >
            Start New Book
          </Button>
        </section>
      ) : visibleEntries.length === 0 ? (
        <section className="rounded-2xl border border-[#DCE4EF] bg-white p-8 text-center text-sm text-[#64748B]">
          No books match this filter.
        </section>
      ) : (
        <div className="space-y-4">
          {visibleEntries.map((entry) => {
            const isPublished = entry.isDone || Boolean(entry.manualPublication);
            const activeIdx = resolveMilestoneIndex(entry);

            return (
              <article
                key={entry.key}
                className={cn(
                  'overflow-hidden rounded-2xl border bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] transition hover:border-[#0A2A66]/45',
                  entry.actionRequiredLabel ? 'border-[#CE6C2F]/55' : 'border-[#DCE4EF]',
                )}
              >
                <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:gap-5 sm:p-5">
                  {/* Larger 94px Studio Book Cover */}
                  <button
                    type="button"
                    onClick={() => openEntry(entry)}
                    aria-label={`Open ${entry.title}`}
                    className="shrink-0 self-start rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
                  >
                    <PortalBookCover
                      title={entry.title}
                      authorName={authorDisplayName}
                      coverUrl={entry.coverUrl}
                      size="md"
                      className="!w-[86px] sm:!w-[94px] shadow-[0_8px_18px_-8px_rgba(10,42,102,0.28)]"
                    />
                  </button>

                  {/* Center Metadata + Visual Milestone Track or Published Store Bar */}
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {entry.planName && (
                            <span className="rounded-full bg-[#EEF3FB] px-2.5 py-0.5 font-semibold text-[#0A2A66]">
                              {entry.planName}
                            </span>
                          )}
                          {isPublished ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#DCFCE7] px-2.5 py-0.5 font-semibold text-[#166534]">
                              <Check className="size-3" strokeWidth={2.6} />
                              <span>Published</span>
                            </span>
                          ) : entry.actionRequiredLabel ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF4EC] px-2.5 py-0.5 font-semibold text-[#B45309] ring-1 ring-[#FDBA74]/60">
                              <Sparkles className="size-3" />
                              <span>{entry.actionRequiredLabel}</span>
                            </span>
                          ) : null}

                          {entry.outstandingPaise > 0 && (
                            <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 font-semibold tabular-nums text-[#92400E]">
                              {formatInrPaise(entry.outstandingPaise)} due
                            </span>
                          )}

                          {entry.isbn && (
                            <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#334155]">
                              ISBN {entry.isbn}
                            </span>
                          )}

                          {isPublished && typeof entry.royaltyPct === 'number' && (
                            <span className="rounded-full border border-[#C7D7F5] bg-white px-2.5 py-0.5 font-semibold text-[#0A2A66] tabular-nums">
                              {entry.royaltyPct}% Royalty
                            </span>
                          )}
                        </div>

                        <h2 className="break-words text-lg font-bold tracking-tight text-[#0F172A] sm:text-[19px]">
                          <button
                            type="button"
                            onClick={() => openEntry(entry)}
                            className="text-left hover:text-[#0A2A66] focus-visible:outline-none cursor-pointer"
                          >
                            {entry.title}
                          </button>
                        </h2>
                      </div>

                      {/* Primary Open / Action CTA */}
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {isPublished &&
                          entry.certificate &&
                          onDownloadCertificate &&
                          !isAdminPreview && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              loading={downloadingId === entry.certificate.certificateId}
                              leadingIcon={<Award className="size-3.5" />}
                              onClick={() => onDownloadCertificate(entry.certificate!)}
                            >
                              Certificate PDF
                            </Button>
                          )}
                        {isPublished && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            leadingIcon={<Wallet className="size-3.5" />}
                            onClick={onOpenRoyalties}
                          >
                            Royalties
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant={entry.actionRequiredLabel ? 'primary' : 'secondary'}
                          trailingIcon={<ArrowRight className="size-3.5" />}
                          onClick={() => openEntry(entry)}
                        >
                          {entry.actionRequiredLabel || (isPublished ? 'Details' : 'Open')}
                        </Button>
                      </div>
                    </div>

                    {/* Bottom Strip: 5-Step Track for In-Production OR Live Store Links for Published */}
                    {isPublished ? (
                      <div className="flex flex-wrap items-center gap-2 border-t border-[#EEF2F6] pt-2.5 text-xs">
                        {entry.storeLinks.length > 0 ? (
                          <>
                            <span className="font-medium text-[#64748B]">Live on:</span>
                            {entry.storeLinks.map((link) => (
                              <a
                                key={link.platform + link.url}
                                href={link.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-[#DCE4EF] bg-[#FAFBFD] px-2.5 py-1 font-semibold text-[#0A2A66] transition hover:border-[#0A2A66] hover:bg-[#EEF3FB]"
                              >
                                <span>{link.label}</span>
                                <ExternalLink className="size-3" />
                              </a>
                            ))}
                          </>
                        ) : (
                          <span className="text-[#64748B]">{entry.statusLabel}</span>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2 border-t border-[#EEF2F6] pt-2.5">
                        <div
                          className="grid grid-cols-5 gap-1.5"
                          aria-label={`Progress ${entry.progressPercent}%`}
                        >
                          {MILESTONE_LABELS.map((step, idx) => {
                            const done = idx < activeIdx;
                            const current = idx === activeIdx;
                            return (
                              <div key={step} className="space-y-1">
                                <div
                                  className={cn(
                                    'h-1.5 rounded-full transition-colors',
                                    done
                                      ? 'bg-[#166534]'
                                      : current
                                        ? 'bg-[#0A2A66]'
                                        : 'bg-[#E2E8F0]',
                                  )}
                                />
                                <div
                                  className={cn(
                                    'flex items-center gap-1 truncate text-[11px]',
                                    done
                                      ? 'font-semibold text-[#166534]'
                                      : current
                                        ? 'font-bold text-[#0A2A66]'
                                        : 'font-medium text-[#94A3B8]',
                                  )}
                                >
                                  {done && <Check className="size-3 shrink-0" strokeWidth={2.5} />}
                                  <span className="truncate">{step}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#0A2A66]">{entry.statusLabel}</span>
                          <span className="font-semibold tabular-nums text-[#64748B]">
                            {entry.progressPercent}%
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
