import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Edit3,
  Eye,
  LayoutGrid,
  Link2,
  List,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  Button as DsButton,
  Dialog as DsDialog,
  EmptyState as DsEmptyState,
  Input as DsInput,
  PageHeader as DsPageHeader,
  Section as DsSection,
  Select as DsSelect,
  Status as DsStatus,
} from '../../../design-system';
import type { StatusTone } from '../../../design-system';
import {
  formatDateTimeShort,
  formatInr,
  getPermissionsForRole,
  slugify,
} from '../bookstoreStore';
import { BookCoverArt } from '../components/BookCoverArt';
import type {
  ActionResult,
  BookEdition,
  BookstoreState,
  CoverPalette,
  EditionFormat,
  PublicationState,
  PublishingProjectSummary,
  StoreBook,
} from '../types';

const publicationTone: Record<PublicationState, StatusTone> = {
  Published: 'success',
  Approved: 'info',
  'In Review': 'warning',
  Draft: 'neutral',
  Withdrawn: 'danger',
  Archived: 'neutral',
};

const PALETTE_OPTIONS: { value: CoverPalette; label: string }[] = [
  { value: 'navy', label: 'Astralink Navy (#0A2A66)' },
  { value: 'copper', label: 'Signature Copper (#CE6C2F)' },
  { value: 'slate', label: 'Deep Slate (#2A3A52)' },
  { value: 'forest', label: 'Archival Forest (#1D4639)' },
  { value: 'plum', label: 'Heritage Plum (#4A294E)' },
  { value: 'sand', label: 'Warm Parchment (#EFE6D8)' },
];

const FORMAT_OPTIONS: EditionFormat[] = ['Paperback', 'Hardcover', 'eBook'];

function createBlankEdition(format: EditionFormat = 'Paperback'): BookEdition {
  return {
    id: `SYN-ED-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
    format,
    isbn13: '9789391049999',
    sku: `AST-NEW-${format.slice(0, 2).toUpperCase()}-01`,
    mrpPaise: format === 'eBook' ? 24900 : format === 'Hardcover' ? 89900 : 49900,
    salePricePaise: format === 'eBook' ? 19900 : format === 'Hardcover' ? 79900 : 42500,
    stockOnHand: format === 'eBook' ? 9999 : 50,
    reservedQty: 0,
    reorderPoint: format === 'eBook' ? 0 : 15,
    weightGrams: format === 'eBook' ? 0 : format === 'Hardcover' ? 540 : 300,
    pages: 260,
    medusaVariantId: `var_syn_${Date.now().toString(36)}`,
    active: true,
  };
}

export default function BooksEditionsModule({
  state,
  publishingProjects,
  initialRecordId,
  loading,
  onSaveBook,
  onOpenPublication,
}: {
  state: BookstoreState;
  publishingProjects: PublishingProjectSummary[];
  initialRecordId: string;
  loading: boolean;
  onSaveBook: (
    book: Omit<StoreBook, 'id' | 'revision' | 'digest' | 'updatedAt' | 'unitsSold30d' | 'revenue30dPaise'> & {
      id?: string;
    },
  ) => ActionResult<StoreBook>;
  onOpenPublication: (bookId: string) => void;
}) {
  const perms = getPermissionsForRole(state.role);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [genreFilter, setGenreFilter] = useState<string>('all');
  const [formatFilter, setFormatFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'updated' | 'title' | 'revenue' | 'stock'>('updated');
  const [page, setPage] = useState(1);
  const pageSize = 5;

  const [detailBookId, setDetailBookId] = useState<string>('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingBookId, setEditingBookId] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState('');

  // Form fields
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState('English');
  const [genre, setGenre] = useState('Literary Fiction');
  const [imprint, setImprint] = useState('Astralink Literary');
  const [categoryId, setCategoryId] = useState(state.categories[0]?.id ?? '');
  const [authorIds, setAuthorIds] = useState<string[]>(state.authors[0] ? [state.authors[0].id] : []);
  const [collectionIds, setCollectionIds] = useState<string[]>([]);
  const [coverPalette, setCoverPalette] = useState<CoverPalette>('navy');
  const [coverTagline, setCoverTagline] = useState('ASTRALINK EDITION');
  const [publishingProjectId, setPublishingProjectId] = useState('');
  const [publicationState, setPublicationState] = useState<PublicationState>('Draft');
  const [featured, setFeatured] = useState(false);
  const [newArrival, setNewArrival] = useState(false);
  const [bestseller, setBestseller] = useState(false);
  const [editions, setEditions] = useState<BookEdition[]>([createBlankEdition('Paperback')]);

  const openCreateModal = () => {
    setEditingBookId(undefined);
    setTitle('');
    setSubtitle('');
    setSlug('');
    setDescription('');
    setLanguage('English');
    setGenre('Literary Fiction');
    setImprint('Astralink Literary');
    setCategoryId(state.categories[0]?.id ?? '');
    setAuthorIds(state.authors[0] ? [state.authors[0].id] : []);
    setCollectionIds([]);
    setCoverPalette('navy');
    setCoverTagline('ASTRALINK EDITION');
    setPublishingProjectId('');
    setPublicationState('Draft');
    setFeatured(false);
    setNewArrival(true);
    setBestseller(false);
    setEditions([createBlankEdition('Paperback'), createBlankEdition('eBook')]);
    setFormError('');
    setEditorOpen(true);
  };

  const openEditModal = (book: StoreBook) => {
    setEditingBookId(book.id);
    setTitle(book.title);
    setSubtitle(book.subtitle);
    setSlug(book.slug);
    setDescription(book.description);
    setLanguage(book.language);
    setGenre(book.genre);
    setImprint(book.imprint);
    setCategoryId(book.categoryId);
    setAuthorIds(book.authorIds);
    setCollectionIds(book.collectionIds);
    setCoverPalette(book.coverPalette);
    setCoverTagline(book.coverTagline);
    setPublishingProjectId(book.publishingProjectId);
    setPublicationState(book.publicationState);
    setFeatured(book.featured);
    setNewArrival(book.newArrival);
    setBestseller(book.bestseller);
    setEditions(book.editions.map((e) => ({ ...e })));
    setFormError('');
    setEditorOpen(true);
  };

  useEffect(() => {
    if (initialRecordId === 'new' && perms.canManageBooks) {
      openCreateModal();
    } else if (initialRecordId && state.books.some((b) => b.id === initialRecordId)) {
      setDetailBookId(initialRecordId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRecordId]);

  const genres = useMemo(
    () => Array.from(new Set(state.books.map((b) => b.genre))).sort(),
    [state.books],
  );

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.books
      .filter((b) => {
        if (statusFilter !== 'all' && b.publicationState !== statusFilter) return false;
        if (genreFilter !== 'all' && b.genre !== genreFilter) return false;
        if (formatFilter !== 'all' && !b.editions.some((e) => e.format === formatFilter)) {
          return false;
        }
        if (!q) return true;
        const authorNames = state.authors
          .filter((a) => b.authorIds.includes(a.id))
          .map((a) => a.name)
          .join(' ');
        const skus = b.editions.map((e) => `${e.sku} ${e.isbn13}`).join(' ');
        return `${b.title} ${b.subtitle} ${b.genre} ${b.language} ${b.publishingProjectId} ${authorNames} ${skus}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        if (sortBy === 'title') return a.title.localeCompare(b.title);
        if (sortBy === 'revenue') return b.revenue30dPaise - a.revenue30dPaise;
        if (sortBy === 'stock') {
          const sa = a.editions.filter((e) => e.format !== 'eBook').reduce((s, e) => s + e.stockOnHand, 0);
          const sb = b.editions.filter((e) => e.format !== 'eBook').reduce((s, e) => s + e.stockOnHand, 0);
          return sa - sb;
        }
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [state.books, state.authors, query, statusFilter, genreFilter, formatFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredBooks.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedBooks = filteredBooks.slice((safePage - 1) * pageSize, safePage * pageSize);
  const detailBook = state.books.find((b) => b.id === detailBookId);

  const authorMap = useMemo(
    () => new Map(state.authors.map((a) => [a.id, a.name])),
    [state.authors],
  );

  const handleSubmit = () => {
    const res = onSaveBook({
      id: editingBookId,
      slug: slug || slugify(title),
      title,
      subtitle,
      description,
      authorIds,
      categoryId,
      collectionIds,
      language,
      genre,
      imprint,
      coverPalette,
      coverTagline,
      publishingProjectId,
      publicationState,
      editions,
      featured,
      newArrival,
      bestseller,
    });
    if (!res.ok) {
      setFormError(res.message);
      return;
    }
    setEditorOpen(false);
    if (res.data) setDetailBookId(res.data.id);
  };

  return (
    <div className="space-y-5">
      <DsPageHeader
        kicker="CATALOGUE MANAGER"
        title="Books & Editions"
        subtitle="Authoritative storefront catalogue covering Paperback, Hardcover, and eBook variants, ISBN/SKU mappings, and PPMS project links."
        meta={[
          `${state.books.length} total titles`,
          `${state.books.reduce((s, b) => s + b.editions.length, 0)} editions`,
        ]}
        secondaryActions={
          <div className="inline-flex rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-pressed={viewMode === 'table'}
              className={
                'inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[12px] font-semibold ' +
                (viewMode === 'table'
                  ? 'bg-[var(--ds-navy)] text-white'
                  : 'text-[var(--ds-slate)] hover:text-[var(--ds-navy)]')
              }
            >
              <List size={14} /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-pressed={viewMode === 'grid'}
              className={
                'inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[12px] font-semibold ' +
                (viewMode === 'grid'
                  ? 'bg-[var(--ds-navy)] text-white'
                  : 'text-[var(--ds-slate)] hover:text-[var(--ds-navy)]')
              }
            >
              <LayoutGrid size={14} /> Grid
            </button>
          </div>
        }
        primaryAction={
          <DsButton
            variant="primary"
            size="sm"
            disabled={!perms.canManageBooks}
            leadingIcon={<Plus size={14} />}
            onClick={openCreateModal}
          >
            Add Book
          </DsButton>
        }
      />

      {/* Search & Filter Toolbar */}
      <div className="grid grid-cols-1 gap-3 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 sm:grid-cols-2 lg:grid-cols-5">
        <DsInput
          aria-label="Search books by title, author, ISBN, or SKU"
          placeholder="Search title, author, ISBN, SKU…"
          leadingIcon={<Search size={15} />}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
          wrapperClassName="lg:col-span-2"
        />
        <DsSelect
          aria-label="Filter by publication status"
          value={statusFilter}
          onValueChange={(v) => {
            setStatusFilter(v);
            setPage(1);
          }}
          options={[
            { value: 'all', label: 'All statuses' },
            { value: 'Published', label: 'Published' },
            { value: 'Approved', label: 'Approved' },
            { value: 'In Review', label: 'In Review' },
            { value: 'Draft', label: 'Draft' },
            { value: 'Withdrawn', label: 'Withdrawn' },
            { value: 'Archived', label: 'Archived' },
          ]}
        />
        <DsSelect
          aria-label="Filter by genre"
          value={genreFilter}
          onValueChange={(v) => {
            setGenreFilter(v);
            setPage(1);
          }}
          options={[
            { value: 'all', label: 'All genres' },
            ...genres.map((g) => ({ value: g, label: g })),
          ]}
        />
        <div className="grid grid-cols-2 gap-2">
          <DsSelect
            aria-label="Filter by edition format"
            value={formatFilter}
            onValueChange={(v) => {
              setFormatFilter(v);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All formats' },
              { value: 'Paperback', label: 'Paperback' },
              { value: 'Hardcover', label: 'Hardcover' },
              { value: 'eBook', label: 'eBook' },
            ]}
          />
          <DsSelect
            aria-label="Sort books"
            value={sortBy}
            onValueChange={(v) => setSortBy(v as typeof sortBy)}
            options={[
              { value: 'updated', label: 'Recently updated' },
              { value: 'title', label: 'Title A–Z' },
              { value: 'revenue', label: '30d Revenue' },
              { value: 'stock', label: 'Lowest Stock' },
            ]}
          />
        </div>
      </div>

      {/* Main List / Grid */}
      {filteredBooks.length === 0 ? (
        <DsEmptyState
          icon={<BookOpen size={18} />}
          title="No books match your filters"
          description="Try clearing search criteria or add a new book title with Paperback, Hardcover, or eBook editions."
          action={
            <div className="flex gap-2">
              <DsButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setQuery('');
                  setStatusFilter('all');
                  setGenreFilter('all');
                  setFormatFilter('all');
                }}
              >
                Reset filters
              </DsButton>
              {perms.canManageBooks && (
                <DsButton variant="primary" size="sm" onClick={openCreateModal}>
                  Add Book
                </DsButton>
              )}
            </div>
          }
        />
      ) : viewMode === 'table' ? (
        <DsSection
          title={`Catalogue Entries (${filteredBooks.length})`}
          loading={loading}
          bodyClassName="p-0"
        >
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-text-muted)]">
                  <th className="px-4 py-2.5">Book & Author</th>
                  <th className="px-4 py-2.5">Editions & Pricing</th>
                  <th className="px-4 py-2.5">Print Stock</th>
                  <th className="px-4 py-2.5">PPMS Link</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                {pagedBooks.map((book) => {
                  const physicalStock = book.editions
                    .filter((e) => e.format !== 'eBook')
                    .reduce((sum, e) => sum + e.stockOnHand, 0);
                  const minPrice = Math.min(...book.editions.map((e) => e.salePricePaise));
                  const maxPrice = Math.max(...book.editions.map((e) => e.salePricePaise));
                  return (
                    <tr key={book.id} className="hover:bg-[var(--ds-surface-hover)]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3 min-w-[220px]">
                          <BookCoverArt
                            title={book.title}
                            tagline={book.coverTagline}
                            palette={book.coverPalette}
                            size="xs"
                          />
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => setDetailBookId(book.id)}
                              className="truncate text-left font-semibold text-[var(--ds-navy)] hover:underline"
                            >
                              {book.title}
                            </button>
                            <p className="truncate text-[12px] text-[var(--ds-text-muted)]">
                              {book.authorIds.map((id) => authorMap.get(id) ?? id).join(', ')} ·{' '}
                              {book.language} · {book.genre}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold tabular-nums text-[var(--ds-text)]">
                          {minPrice === maxPrice
                            ? formatInr(minPrice)
                            : `${formatInr(minPrice)} – ${formatInr(maxPrice)}`}
                        </div>
                        <div className="text-[11px] text-[var(--ds-text-muted)]">
                          {book.editions.map((e) => e.format).join(' · ')}
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        <span className="font-semibold text-[var(--ds-text)]">{physicalStock}</span>
                        <span className="ml-1 text-[11px] text-[var(--ds-text-muted)]">units</span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[12px] text-[var(--ds-slate)]">
                        {book.publishingProjectId || 'Unlinked'}
                      </td>
                      <td className="px-4 py-3">
                        <DsStatus
                          tone={publicationTone[book.publicationState]}
                          label={book.publicationState}
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <DsButton
                            size="sm"
                            variant="ghost"
                            leadingIcon={<Eye size={13} />}
                            onClick={() => setDetailBookId(book.id)}
                          >
                            View
                          </DsButton>
                          <DsButton
                            size="sm"
                            variant="secondary"
                            disabled={!perms.canManageBooks}
                            leadingIcon={<Edit3 size={13} />}
                            onClick={() => openEditModal(book)}
                          >
                            Edit
                          </DsButton>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ds-border-subtle)] px-4 py-3 text-[12px] text-[var(--ds-text-muted)]">
            <span className="tabular-nums">
              Showing {(safePage - 1) * pageSize + 1}–
              {Math.min(safePage * pageSize, filteredBooks.length)} of {filteredBooks.length}
            </span>
            <div className="flex items-center gap-1.5">
              <DsButton
                size="sm"
                variant="secondary"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </DsButton>
              <span className="px-2 font-semibold tabular-nums text-[var(--ds-text)]">
                Page {safePage} / {totalPages}
              </span>
              <DsButton
                size="sm"
                variant="secondary"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </DsButton>
            </div>
          </div>
        </DsSection>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {pagedBooks.map((book) => (
              <article
                key={book.id}
                className="flex flex-col justify-between rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4"
              >
                <div className="flex gap-3.5">
                  <BookCoverArt
                    title={book.title}
                    tagline={book.coverTagline}
                    palette={book.coverPalette}
                    size="md"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <DsStatus
                      tone={publicationTone[book.publicationState]}
                      label={book.publicationState}
                    />
                    <h3 className="text-[15px] font-bold text-[var(--ds-text)] leading-snug">
                      {book.title}
                    </h3>
                    <p className="text-[12px] text-[var(--ds-text-muted)]">
                      {book.authorIds.map((id) => authorMap.get(id) ?? id).join(', ')}
                    </p>
                    <p className="text-[12px] text-[var(--ds-slate)]">
                      {book.genre} · {book.language}
                    </p>
                    <div className="pt-1 text-[12px] text-[var(--ds-text-muted)] tabular-nums">
                      {book.editions.map((ed) => (
                        <div key={ed.id} className="flex items-center justify-between">
                          <span>{ed.format}</span>
                          <span className="font-semibold text-[var(--ds-text)]">
                            {formatInr(ed.salePricePaise)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-[var(--ds-border-subtle)] pt-3">
                  <span className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                    {book.publishingProjectId ? `PPMS: ${book.publishingProjectId}` : 'Standalone'}
                  </span>
                  <div className="flex gap-1.5">
                    <DsButton size="sm" variant="ghost" onClick={() => setDetailBookId(book.id)}>
                      Details
                    </DsButton>
                    <DsButton
                      size="sm"
                      variant="secondary"
                      disabled={!perms.canManageBooks}
                      onClick={() => openEditModal(book)}
                    >
                      Edit
                    </DsButton>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <div className="flex items-center justify-end gap-2">
            <DsButton
              size="sm"
              variant="secondary"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </DsButton>
            <span className="text-[12px] font-semibold tabular-nums">
              Page {safePage} / {totalPages}
            </span>
            <DsButton
              size="sm"
              variant="secondary"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </DsButton>
          </div>
        </div>
      )}

      {/* Book Detail Inspector */}
      {detailBook && (
        <DsSection
          title={`Book Detail · ${detailBook.title}`}
          description={`${detailBook.subtitle || 'No subtitle'} · Canonical slug /books/${detailBook.slug}`}
          action={
            <div className="flex flex-wrap gap-2">
              <DsButton
                size="sm"
                variant="secondary"
                onClick={() => onOpenPublication(detailBook.id)}
              >
                Publication Control
              </DsButton>
              <DsButton
                size="sm"
                variant="primary"
                disabled={!perms.canManageBooks}
                onClick={() => openEditModal(detailBook)}
              >
                Edit Book & Editions
              </DsButton>
              <DsButton size="sm" variant="ghost" onClick={() => setDetailBookId('')}>
                Close
              </DsButton>
            </div>
          }
        >
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="flex gap-4 lg:col-span-5">
              <BookCoverArt
                title={detailBook.title}
                tagline={detailBook.coverTagline}
                palette={detailBook.coverPalette}
                size="lg"
              />
              <div className="min-w-0 space-y-2 text-[13px]">
                <DsStatus
                  tone={publicationTone[detailBook.publicationState]}
                  label={`${detailBook.publicationState} · Rev ${detailBook.revision}`}
                />
                <p className="text-[var(--ds-text)] leading-relaxed">{detailBook.description}</p>
                <dl className="space-y-1 text-[12px] text-[var(--ds-text-muted)]">
                  <div>
                    <dt className="inline font-semibold text-[var(--ds-slate)]">Author(s): </dt>
                    <dd className="inline">
                      {detailBook.authorIds.map((id) => authorMap.get(id) ?? id).join(', ')}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-[var(--ds-slate)]">Imprint & Genre: </dt>
                    <dd className="inline">
                      {detailBook.imprint} · {detailBook.genre} · {detailBook.language}
                    </dd>
                  </div>
                  <div className="flex items-center gap-1">
                    <Link2 size={12} />
                    <dt className="inline font-semibold text-[var(--ds-slate)]">Publishing Project: </dt>
                    <dd className="inline font-mono">
                      {detailBook.publishingProjectId || 'Not mapped'}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-[var(--ds-slate)]">Revision Digest: </dt>
                    <dd className="inline font-mono text-[11px]">{detailBook.digest.slice(0, 18)}…</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-[var(--ds-slate)]">Last Updated: </dt>
                    <dd className="inline">{formatDateTimeShort(detailBook.updatedAt)}</dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="lg:col-span-7">
              <h3 className="mb-2 text-[13px] font-bold text-[var(--ds-text)]">
                Editions, ISBN-13, SKUs & Medusa Variant Mappings
              </h3>
              <div className="overflow-x-auto rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[11px] uppercase text-[var(--ds-text-muted)]">
                      <th className="px-3 py-2">Format</th>
                      <th className="px-3 py-2">ISBN-13 / SKU</th>
                      <th className="px-3 py-2 text-right">MRP / Sale</th>
                      <th className="px-3 py-2 text-right">Stock</th>
                      <th className="px-3 py-2">Medusa Variant</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                    {detailBook.editions.map((ed) => (
                      <tr key={ed.id}>
                        <td className="px-3 py-2.5 font-semibold text-[var(--ds-text)]">
                          {ed.format}
                          <div className="text-[11px] font-normal text-[var(--ds-text-muted)]">
                            {ed.pages} pp{ed.weightGrams > 0 ? ` · ${ed.weightGrams}g` : ' · Digital'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono">
                          <div>{ed.isbn13}</div>
                          <div className="text-[11px] text-[var(--ds-text-muted)]">{ed.sku}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          <div className="font-semibold text-[var(--ds-text)]">
                            {formatInr(ed.salePricePaise)}
                          </div>
                          <div className="text-[11px] text-[var(--ds-text-muted)] line-through">
                            {formatInr(ed.mrpPaise)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {ed.format === 'eBook' ? (
                            <span className="text-[var(--ds-success-text)] font-semibold">Unlimited</span>
                          ) : (
                            <>
                              <span className="font-semibold text-[var(--ds-text)]">
                                {ed.stockOnHand}
                              </span>
                              <div className="text-[11px] text-[var(--ds-text-muted)]">
                                {ed.reservedQty} reserved
                              </div>
                            </>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--ds-slate)]">
                          {ed.medusaVariantId}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </DsSection>
      )}

      {/* Add / Edit Book Modal */}
      <DsDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        title={editingBookId ? 'Edit Book & Editions' : 'Add New Book to Catalogue'}
        description="Define editorial metadata, author mapping, publishing project link, and Paperback / Hardcover / eBook editions."
        maxWidth="lg"
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setEditorOpen(false)}>
              Cancel
            </DsButton>
            <DsButton variant="primary" onClick={handleSubmit}>
              {editingBookId ? 'Save Changes' : 'Create Book'}
            </DsButton>
          </>
        }
      >
        <div className="max-h-[68vh] space-y-4 overflow-y-auto pr-1">
          {formError && (
            <p
              role="alert"
              className="rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3 py-2 text-[12px] font-medium text-[var(--ds-danger-text)]"
            >
              {formError}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <DsInput
              label="Book Title"
              required
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (!editingBookId) setSlug(slugify(e.target.value));
              }}
              placeholder="e.g. The Quiet River"
            />
            <DsInput
              label="Subtitle"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Reflections Along the Narmada Valley"
            />
            <DsInput
              label="Canonical Slug"
              value={slug}
              onChange={(e) => setSlug(slugify(e.target.value))}
              placeholder="the-quiet-river"
            />
            <DsSelect
              label="Primary Category"
              value={categoryId}
              onValueChange={setCategoryId}
              options={state.categories.map((c) => ({ value: c.id, label: c.name }))}
            />
            <DsInput
              label="Genre"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
            />
            <DsInput
              label="Language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            />
            <DsInput
              label="Imprint"
              value={imprint}
              onChange={(e) => setImprint(e.target.value)}
            />
            <DsSelect
              label="Linked Publishing Project (PPMS)"
              value={publishingProjectId || '__none__'}
              onValueChange={(v) => setPublishingProjectId(v === '__none__' ? '' : v)}
              options={[
                { value: '__none__', label: 'Standalone (no PPMS project)' },
                ...publishingProjects.map((p) => ({
                  value: p.id,
                  label: `${p.id} · ${p.title} (${p.stage})`,
                })),
              ]}
            />
            <DsSelect
              label="Cover Artwork Palette"
              value={coverPalette}
              onValueChange={(v) => setCoverPalette(v as CoverPalette)}
              options={PALETTE_OPTIONS}
            />
            <DsInput
              label="Cover Tagline"
              value={coverTagline}
              onChange={(e) => setCoverTagline(e.target.value)}
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-slate)]">
              Public Description
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Public storefront synopsis (no private agreement or royalty notes)…"
              className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus-visible:outline-none focus-visible:border-[var(--ds-navy)]"
            />
          </div>

          {/* Author Mapping */}
          <div>
            <p className="mb-1.5 text-[12px] font-semibold text-[var(--ds-slate)]">
              Author Mapping
            </p>
            <div className="flex flex-wrap gap-2">
              {state.authors.map((a) => {
                const checked = authorIds.includes(a.id);
                return (
                  <label
                    key={a.id}
                    className={
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 py-1.5 text-[12px] font-medium ' +
                      (checked
                        ? 'border-[var(--ds-navy)] bg-[var(--ds-navy-tint)] text-[var(--ds-navy)]'
                        : 'border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-slate)]')
                    }
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setAuthorIds((prev) =>
                          prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id],
                        )
                      }
                    />
                    {a.name}
                  </label>
                );
              })}
            </div>
          </div>

          {/* Editions Builder */}
          <div className="space-y-2.5 border-t border-[var(--ds-border-subtle)] pt-3">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-bold text-[var(--ds-text)]">
                Editions ({editions.length})
              </p>
              <div className="flex gap-1.5">
                {FORMAT_OPTIONS.map((fmt) => (
                  <DsButton
                    key={fmt}
                    size="sm"
                    variant="secondary"
                    onClick={() => setEditions((prev) => [...prev, createBlankEdition(fmt)])}
                  >
                    + {fmt}
                  </DsButton>
                ))}
              </div>
            </div>

            {editions.map((ed, idx) => (
              <div
                key={ed.id}
                className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-bold text-[var(--ds-navy)]">
                    Edition #{idx + 1} · {ed.format}
                  </span>
                  {editions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setEditions((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ds-danger-text)] hover:underline"
                    >
                      <Trash2 size={12} /> Remove
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <DsSelect
                    label="Format"
                    value={ed.format}
                    onValueChange={(v) =>
                      setEditions((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, format: v as EditionFormat } : item,
                        ),
                      )
                    }
                    options={FORMAT_OPTIONS.map((f) => ({ value: f, label: f }))}
                  />
                  <DsInput
                    label="ISBN-13"
                    value={ed.isbn13}
                    onChange={(e) =>
                      setEditions((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, isbn13: e.target.value } : item)),
                      )
                    }
                  />
                  <DsInput
                    label="SKU"
                    value={ed.sku}
                    onChange={(e) =>
                      setEditions((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, sku: e.target.value } : item)),
                      )
                    }
                  />
                  <DsInput
                    label="MRP (₹)"
                    type="number"
                    min={1}
                    value={Math.round(ed.mrpPaise / 100)}
                    onChange={(e) =>
                      setEditions((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, mrpPaise: Math.max(0, Number(e.target.value) * 100) }
                            : item,
                        ),
                      )
                    }
                  />
                  <DsInput
                    label="Sale Price (₹)"
                    type="number"
                    min={1}
                    value={Math.round(ed.salePricePaise / 100)}
                    onChange={(e) =>
                      setEditions((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, salePricePaise: Math.max(0, Number(e.target.value) * 100) }
                            : item,
                        ),
                      )
                    }
                  />
                  <DsInput
                    label={ed.format === 'eBook' ? 'Stock (Digital)' : 'Initial Stock'}
                    type="number"
                    disabled={ed.format === 'eBook'}
                    value={ed.format === 'eBook' ? 9999 : ed.stockOnHand}
                    onChange={(e) =>
                      setEditions((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, stockOnHand: Math.max(0, Number(e.target.value)) }
                            : item,
                        ),
                      )
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </DsDialog>
    </div>
  );
}
