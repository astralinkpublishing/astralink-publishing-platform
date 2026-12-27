import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowUpRight,
  Eye,
  LayoutGrid,
  List,
  Pencil,
  Search,
  Send,
} from 'lucide-react';
import {
  Button,
  EmptyState,
  Input,
  Select,
  Status,
  Tabs,
} from '../../design-system';
import type { StatusTone, TabItem } from '../../design-system';
import type { Format } from '../projects/projectModel';
import type { CatalogueBookRecord, CatalogueStage } from './catalogueModel';
import { formatRupeesFromPaise } from './catalogueModel';
import { BookCoverThumbnail } from './BookCoverThumbnail';
import { cn } from '@/lib/utils';

export interface BookCatalogueDirectoryProps {
  books: CatalogueBookRecord[];
  activeTab: CatalogueStage;
  onTabChange: (tab: CatalogueStage) => void;
  onSelectBook: (bookId: string) => void;
  onPrepareListing: (book: CatalogueBookRecord) => void;
  onEditListing: (book: CatalogueBookRecord) => void;
  onPreviewListing: (book: CatalogueBookRecord) => void;
  onPublishListing: (book: CatalogueBookRecord) => void;
  onRestoreListing: (book: CatalogueBookRecord) => void;
}

type ViewMode = 'list' | 'grid';
type SortKey = 'updated' | 'title' | 'price_asc' | 'stock_desc';

function formatDateLabel(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function stageStatusTone(stage: CatalogueStage): { label: string; tone: StatusTone } {
  switch (stage) {
    case 'ready_to_list':
      return { label: 'Ready to list', tone: 'info' };
    case 'new_listings':
      return { label: 'Draft', tone: 'warning' };
    case 'live':
      return { label: 'Live', tone: 'success' };
    case 'archived':
      return { label: 'Archived', tone: 'neutral' };
  }
}

function primarySellingPrice(book: CatalogueBookRecord): number {
  const priced = book.editions.filter((e) => e.sellingPricePaise > 0);
  if (priced.length === 0) return 0;
  return Math.min(...priced.map((e) => e.sellingPricePaise));
}

function primaryIsbnLabel(book: CatalogueBookRecord): string {
  const recorded = book.editions.map((e) => e.isbn).filter(Boolean);
  if (recorded.length > 0) return recorded[0] as string;
  if (book.editions.some((e) => e.isbnStatus === 'reviewed_demo')) return 'Verified';
  return 'Pending ISBN';
}

function editionSummary(book: CatalogueBookRecord): string {
  return book.editions.map((e) => e.formatLabel).join(' · ') || '—';
}

export function BookCatalogueDirectory({
  books,
  activeTab,
  onTabChange,
  onSelectBook,
  onPrepareListing,
  onEditListing,
  onPreviewListing,
  onPublishListing,
  onRestoreListing,
}: BookCatalogueDirectoryProps) {
  const [query, setQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<'all' | Format>('all');
  const [sortBy, setSortBy] = useState<SortKey>('updated');
  const [viewMode, setViewMode] = useState<ViewMode>('list');

  const counts = useMemo(
    () => ({
      ready_to_list: books.filter((b) => b.stage === 'ready_to_list').length,
      new_listings: books.filter((b) => b.stage === 'new_listings').length,
      live: books.filter((b) => b.stage === 'live').length,
      archived: books.filter((b) => b.stage === 'archived').length,
    }),
    [books],
  );

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = books.filter((book) => {
      if (book.stage !== activeTab) return false;
      if (formatFilter !== 'all' && !book.editions.some((e) => e.format === formatFilter)) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        book.title,
        book.subtitle,
        book.authorName,
        book.bookId,
        ...book.editions.map((e) => `${e.formatLabel} ${e.isbn ?? ''} ${e.language}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'price_asc') return primarySellingPrice(a) - primarySellingPrice(b);
      if (sortBy === 'stock_desc') return b.totalAvailableStock - a.totalAvailableStock;
      const da = a.draft?.updatedAt ?? a.publishedAt ?? a.completionDate ?? '';
      const db = b.draft?.updatedAt ?? b.publishedAt ?? b.completionDate ?? '';
      return db.localeCompare(da) || a.title.localeCompare(b.title);
    });
    return sorted;
  }, [books, activeTab, formatFilter, query, sortBy]);

  const renderActions = (book: CatalogueBookRecord) => {
    if (book.stage === 'ready_to_list') {
      return (
        <Button
          size="sm"
          variant="primary"
          onClick={(e) => {
            e.stopPropagation();
            onPrepareListing(book);
          }}
        >
          Prepare Listing
        </Button>
      );
    }
    if (book.stage === 'new_listings') {
      return (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<Pencil className="size-3.5" />}
            onClick={(e) => {
              e.stopPropagation();
              onEditListing(book);
            }}
          >
            Edit Listing
          </Button>
          <Button
            size="sm"
            variant="ghost"
            leadingIcon={<Eye className="size-3.5" />}
            onClick={(e) => {
              e.stopPropagation();
              onPreviewListing(book);
            }}
          >
            Preview
          </Button>
          <Button
            size="sm"
            variant="primary"
            leadingIcon={<Send className="size-3.5" />}
            onClick={(e) => {
              e.stopPropagation();
              onPublishListing(book);
            }}
          >
            Publish
          </Button>
        </div>
      );
    }
    if (book.stage === 'live') {
      return (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<Pencil className="size-3.5" />}
            onClick={(e) => {
              e.stopPropagation();
              onEditListing(book);
            }}
          >
            Edit
          </Button>
          <Button
            size="sm"
            variant="ghost"
            trailingIcon={<ArrowUpRight className="size-3.5" />}
            onClick={(e) => {
              e.stopPropagation();
              onSelectBook(book.bookId);
            }}
          >
            View Listing
          </Button>
        </div>
      );
    }
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<ArchiveRestore className="size-3.5" />}
          onClick={(e) => {
            e.stopPropagation();
            onRestoreListing(book);
          }}
        >
          Restore
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={(e) => {
            e.stopPropagation();
            onSelectBook(book.bookId);
          }}
        >
          Open
        </Button>
      </div>
    );
  };

  const renderEmpty = () => {
    if (query.trim() || formatFilter !== 'all') {
      return (
        <EmptyState
          title="No matching books"
          description="Clear search or format filters to view books in this tab."
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setQuery('');
                setFormatFilter('all');
              }}
            >
              Reset filters
            </Button>
          }
        />
      );
    }
    const copyByTab: Record<CatalogueStage, { title: string; description: string }> = {
      ready_to_list: {
        title: 'No books ready to list',
        description:
          'Completed projects with approved proofs and verified ISBNs appear here automatically.',
      },
      new_listings: {
        title: 'No listing drafts',
        description: 'Select Prepare Listing on a completed book in Ready to List.',
      },
      live: {
        title: 'No live listings',
        description: 'Published listings appear here after confirmation.',
      },
      archived: {
        title: 'No archived listings',
        description: 'Withdrawn listings remain here with sales, royalty, and inventory history.',
      },
    };
    const msg = copyByTab[activeTab];
    return <EmptyState title={msg.title} description={msg.description} />;
  };

  const renderContent = () => {
    if (filteredBooks.length === 0) return renderEmpty();

    if (viewMode === 'grid') {
      return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredBooks.map((book) => {
            const st = stageStatusTone(book.stage);
            const price = primarySellingPrice(book);
            const errorCount = book.validationIssues.filter((i) => i.severity === 'error').length;
            const hasPhysical = book.editions.some((e) => e.isPhysical);
            return (
              <article
                key={book.bookId}
                onClick={() => onSelectBook(book.bookId)}
                className="group flex cursor-pointer flex-col justify-between gap-4 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 transition-colors duration-[var(--motion-fast)] hover:border-[var(--ds-border-strong)]"
              >
                <div className="flex items-start gap-3.5">
                  <BookCoverThumbnail
                    title={book.title}
                    coverUrl={book.coverUrl}
                    coverFileName={book.coverFileName}
                    size="md"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-[14px] font-semibold leading-snug text-[var(--ds-text)] group-hover:text-[var(--ds-navy)] line-clamp-2">
                        {book.title}
                      </h3>
                    </div>
                    <p className="text-[12px] text-[var(--ds-text-muted)] truncate">
                      {book.authorName}
                    </p>
                    <p className="text-[12px] text-[var(--ds-slate)]">{editionSummary(book)}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Status label={st.label} tone={st.tone} />
                      {errorCount > 0 && book.stage !== 'live' && book.stage !== 'archived' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ds-copper)]">
                          <AlertTriangle className="size-3" aria-hidden="true" />
                          {errorCount} required
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 border-t border-[var(--ds-border-subtle)] pt-3 text-[12px]">
                  <div>
                    <span className="block text-[11px] text-[var(--ds-text-muted)]">
                      {book.stage === 'ready_to_list' ? 'ISBN' : 'Selling price'}
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--ds-text)]">
                      {book.stage === 'ready_to_list'
                        ? primaryIsbnLabel(book)
                        : price > 0
                          ? formatRupeesFromPaise(price)
                          : 'Not set'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-[var(--ds-text-muted)]">
                      {book.stage === 'ready_to_list'
                        ? 'Completed'
                        : hasPhysical
                          ? 'Available stock'
                          : 'Format'}
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--ds-text)]">
                      {book.stage === 'ready_to_list'
                        ? formatDateLabel(book.completionDate)
                        : hasPhysical
                          ? `${book.totalAvailableStock} copies`
                          : 'Digital'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-end border-t border-[var(--ds-border-subtle)] pt-3">
                  {renderActions(book)}
                </div>
              </article>
            );
          })}
        </div>
      );
    }

    // Default compact list view
    return (
      <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]">
        <table className="w-full border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-slate)]">
              <th className="px-4 py-3">Book</th>
              <th className="px-4 py-3">Editions</th>
              {activeTab === 'ready_to_list' ? (
                <>
                  <th className="px-4 py-3">ISBN</th>
                  <th className="px-4 py-3">Completed</th>
                </>
              ) : (
                <>
                  <th className="px-4 py-3 text-right">Selling price</th>
                  <th className="px-4 py-3 text-right">Stock</th>
                  <th className="px-4 py-3">Status</th>
                </>
              )}
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--ds-border-subtle)]">
            {filteredBooks.map((book) => {
              const st = stageStatusTone(book.stage);
              const price = primarySellingPrice(book);
              const hasPhysical = book.editions.some((e) => e.isPhysical);
              const errorCount = book.validationIssues.filter((i) => i.severity === 'error').length;
              const liveChannelsCount = book.channels.filter((c) => c.status === 'live').length;

              return (
                <tr
                  key={book.bookId}
                  onClick={() => onSelectBook(book.bookId)}
                  className="cursor-pointer transition-colors duration-[var(--motion-fast)] hover:bg-[var(--ds-surface-hover)]"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3 min-w-[220px]">
                      <BookCoverThumbnail
                        title={book.title}
                        coverUrl={book.coverUrl}
                        coverFileName={book.coverFileName}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--ds-text)] truncate">
                          {book.title}
                        </div>
                        <div className="text-[12px] text-[var(--ds-text-muted)] truncate">
                          {book.authorName} · <span className="tabular-nums">{book.bookId}</span>
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className="px-4 py-3 text-[var(--ds-text-secondary)]">
                    <div>{editionSummary(book)}</div>
                    <div className="text-[11px] text-[var(--ds-text-muted)]">{book.language}</div>
                  </td>

                  {activeTab === 'ready_to_list' ? (
                    <>
                      <td className="px-4 py-3 tabular-nums text-[var(--ds-text)]">
                        {primaryIsbnLabel(book)}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-[var(--ds-text-muted)]">
                        {formatDateLabel(book.completionDate)}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-[var(--ds-text)]">
                        {price > 0 ? formatRupeesFromPaise(price) : 'Not set'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[var(--ds-text)]">
                        {hasPhysical ? (
                          <span>
                            {book.totalAvailableStock}
                            <span className="text-[11px] text-[var(--ds-text-muted)]">
                              {' '}
                              / {book.totalPhysicalStock}
                            </span>
                          </span>
                        ) : (
                          <span className="text-[var(--ds-text-muted)]">Digital</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-0.5">
                          <Status label={st.label} tone={st.tone} />
                          {activeTab === 'live' && (
                            <span className="text-[11px] text-[var(--ds-text-muted)]">
                              {book.storefrontVisible
                                ? liveChannelsCount > 0
                                  ? `${liveChannelsCount} channel${liveChannelsCount === 1 ? '' : 's'} linked`
                                  : 'Storefront enabled'
                                : 'Hidden on storefront'}
                            </span>
                          )}
                          {activeTab === 'new_listings' && errorCount > 0 && (
                            <span className="text-[11px] text-[var(--ds-copper)]">
                              {errorCount} item{errorCount === 1 ? '' : 's'} required
                            </span>
                          )}
                        </div>
                      </td>
                    </>
                  )}

                  <td className="px-4 py-3 text-right">{renderActions(book)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  const tabItems: TabItem[] = [
    { value: 'ready_to_list', label: 'Ready to List', count: counts.ready_to_list, content: null },
    { value: 'new_listings', label: 'New Listings', count: counts.new_listings, content: null },
    { value: 'live', label: 'Live', count: counts.live, content: null },
    { value: 'archived', label: 'Archived', count: counts.archived, content: null },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-[260px]">
          <div className="w-full max-w-[300px]">
            <Input
              aria-label="Search books"
              placeholder="Search title, author, ISBN, or ID"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              leadingIcon={<Search className="size-4" />}
            />
          </div>
          <div className="w-[155px]">
            <Select
              aria-label="Filter by format"
              value={formatFilter}
              onValueChange={(v) => setFormatFilter(v as 'all' | Format)}
              options={[
                { value: 'all', label: 'All formats' },
                { value: 'paperback', label: 'Paperback' },
                { value: 'hardcover', label: 'Hardcover' },
                { value: 'ebook', label: 'eBook' },
              ]}
            />
          </div>
          <div className="w-[175px]">
            <Select
              aria-label="Sort books"
              value={sortBy}
              onValueChange={(v) => setSortBy(v as SortKey)}
              options={[
                { value: 'updated', label: 'Recently updated' },
                { value: 'title', label: 'Title A–Z' },
                { value: 'price_asc', label: 'Price low–high' },
                { value: 'stock_desc', label: 'Stock high–low' },
              ]}
            />
          </div>
        </div>

        <div
          role="group"
          aria-label="Catalogue view mode"
          className="inline-flex items-center rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-0.5"
        >
          <button
            type="button"
            onClick={() => setViewMode('list')}
            aria-pressed={viewMode === 'list'}
            title="List view"
            className={cn(
              'ds-focusable inline-flex h-8 w-8 items-center justify-center rounded-[6px] transition-colors',
              viewMode === 'list'
                ? 'bg-[var(--ds-navy)] text-white'
                : 'text-[var(--ds-slate)] hover:text-[var(--ds-navy)]',
            )}
          >
            <List className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            aria-pressed={viewMode === 'grid'}
            title="Grid view"
            className={cn(
              'ds-focusable inline-flex h-8 w-8 items-center justify-center rounded-[6px] transition-colors',
              viewMode === 'grid'
                ? 'bg-[var(--ds-navy)] text-white'
                : 'text-[var(--ds-slate)] hover:text-[var(--ds-navy)]',
            )}
          >
            <LayoutGrid className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <Tabs
        variant="underline"
        value={activeTab}
        onValueChange={(next) => onTabChange(next as CatalogueStage)}
        items={tabItems}
      />

      {renderContent()}
    </div>
  );
}
