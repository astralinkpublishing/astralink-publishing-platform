import { useMemo, useState } from 'react';
import {
  BookOpen,
  Eye,
  EyeOff,
  Globe,
  Plus,
  Search,
  UserCheck,
} from 'lucide-react';
import {
  Button as DsButton,
  EmptyState as DsEmptyState,
  Input as DsInput,
  PageHeader as DsPageHeader,
  Section as DsSection,
  Select as DsSelect,
  Status as DsStatus,
} from '../../../design-system';
import {
  formatDateTimeShort,
  getPermissionsForRole,
  slugify,
} from '../bookstoreStore';
import { AuthorAvatar, BookCoverArt } from '../components/BookCoverArt';
import type {
  ActionResult,
  BookstoreState,
  CatalogueAuthor,
  CoverPalette,
} from '../types';

export default function AuthorCatalogueModule({
  state,
  loading,
  onSaveAuthor,
}: {
  state: BookstoreState;
  loading: boolean;
  onSaveAuthor: (
    author: Omit<CatalogueAuthor, 'id' | 'updatedAt'> & { id?: string },
  ) => ActionResult<CatalogueAuthor>;
}) {
  const perms = getPermissionsForRole(state.role);
  const [query, setQuery] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'public' | 'hidden'>('all');
  const [selectedId, setSelectedId] = useState<string>(state.authors[0]?.id ?? '');
  const [creatingNew, setCreatingNew] = useState(false);
  const [formError, setFormError] = useState('');

  const selectedAuthor = state.authors.find((a) => a.id === selectedId);

  const [name, setName] = useState(selectedAuthor?.name ?? '');
  const [slug, setSlug] = useState(selectedAuthor?.slug ?? '');
  const [roleTitle, setRoleTitle] = useState(selectedAuthor?.roleTitle ?? '');
  const [city, setCity] = useState(selectedAuthor?.city ?? '');
  const [awards, setAwards] = useState(selectedAuthor?.awards ?? '');
  const [biography, setBiography] = useState(selectedAuthor?.biography ?? '');
  const [photoPalette, setPhotoPalette] = useState<CoverPalette>(
    selectedAuthor?.photoPalette ?? 'navy',
  );
  const [initials, setInitials] = useState(selectedAuthor?.initials ?? '');
  const [publicVisible, setPublicVisible] = useState(selectedAuthor?.publicVisible ?? true);
  const [featured, setFeatured] = useState(selectedAuthor?.featured ?? false);
  const [linkedBookIds, setLinkedBookIds] = useState<string[]>(
    selectedAuthor?.linkedBookIds ?? [],
  );

  const loadAuthorIntoForm = (author: CatalogueAuthor) => {
    setCreatingNew(false);
    setSelectedId(author.id);
    setName(author.name);
    setSlug(author.slug);
    setRoleTitle(author.roleTitle);
    setCity(author.city);
    setAwards(author.awards);
    setBiography(author.biography);
    setPhotoPalette(author.photoPalette);
    setInitials(author.initials);
    setPublicVisible(author.publicVisible);
    setFeatured(author.featured);
    setLinkedBookIds(author.linkedBookIds);
    setFormError('');
  };

  const startNewAuthor = () => {
    setCreatingNew(true);
    setSelectedId('');
    setName('');
    setSlug('');
    setRoleTitle('Author');
    setCity('');
    setAwards('');
    setBiography('');
    setPhotoPalette('navy');
    setInitials('');
    setPublicVisible(true);
    setFeatured(false);
    setLinkedBookIds([]);
    setFormError('');
  };

  const filteredAuthors = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.authors.filter((a) => {
      if (visibilityFilter === 'public' && !a.publicVisible) return false;
      if (visibilityFilter === 'hidden' && a.publicVisible) return false;
      if (!q) return true;
      return `${a.name} ${a.slug} ${a.city} ${a.roleTitle}`.toLowerCase().includes(q);
    });
  }, [state.authors, query, visibilityFilter]);

  const handleSave = () => {
    const res = onSaveAuthor({
      id: creatingNew ? undefined : selectedId || undefined,
      name,
      slug: slug || slugify(name),
      roleTitle,
      city,
      awards,
      biography,
      photoPalette,
      initials,
      publicVisible,
      featured,
      linkedBookIds,
    });
    if (!res.ok) {
      setFormError(res.message);
      return;
    }
    setFormError('');
    if (res.data) {
      loadAuthorIntoForm(res.data);
    }
  };

  const linkedBooks = state.books.filter((b) => linkedBookIds.includes(b.id));

  return (
    <div className="space-y-5">
      <DsPageHeader
        kicker="OUR AUTHORS DIRECTORY"
        title="Author Catalogue"
        subtitle="Manage public author profiles, canonical slugs, biographies, and linked titles surfaced on Main 30 and Astralink Bookstore."
        meta={[
          `${state.authors.filter((a) => a.publicVisible).length} public profiles`,
          `${state.authors.filter((a) => !a.publicVisible).length} hidden`,
          'Private contact & royalty details excluded by contract',
        ]}
        primaryAction={
          <DsButton
            variant="primary"
            size="sm"
            disabled={!perms.canManageAuthors}
            leadingIcon={<Plus size={14} />}
            onClick={startNewAuthor}
          >
            Add Author Profile
          </DsButton>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Directory Column */}
        <DsSection
          title={`Directory (${filteredAuthors.length})`}
          loading={loading}
          className="lg:col-span-4"
        >
          <div className="space-y-3">
            <DsInput
              aria-label="Search authors"
              placeholder="Search name, slug, city…"
              leadingIcon={<Search size={14} />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="flex gap-1.5">
              {(['all', 'public', 'hidden'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setVisibilityFilter(f)}
                  className={
                    'rounded-[var(--radius-control)] border px-2.5 py-1 text-[12px] font-semibold capitalize ' +
                    (visibilityFilter === f
                      ? 'border-[var(--ds-navy)] bg-[var(--ds-navy)] text-white'
                      : 'border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-slate)]')
                  }
                >
                  {f}
                </button>
              ))}
            </div>

            {filteredAuthors.length === 0 ? (
              <DsEmptyState
                icon={<UserCheck size={16} />}
                title="No authors found"
                description="Adjust your search or create a new catalogue author."
              />
            ) : (
              <div className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
                {filteredAuthors.map((author) => {
                  const active = !creatingNew && author.id === selectedId;
                  return (
                    <button
                      key={author.id}
                      type="button"
                      onClick={() => loadAuthorIntoForm(author)}
                      className={
                        'flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors ' +
                        (active
                          ? 'bg-[var(--ds-navy-tint)]'
                          : 'hover:bg-[var(--ds-surface-hover)]')
                      }
                    >
                      <AuthorAvatar
                        initials={author.initials}
                        name={author.name}
                        palette={author.photoPalette}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-[var(--ds-text)]">
                          {author.name}
                        </p>
                        <p className="truncate font-mono text-[11px] text-[var(--ds-text-muted)]">
                          /authors/{author.slug}
                        </p>
                      </div>
                      <DsStatus
                        tone={author.publicVisible ? 'success' : 'neutral'}
                        label={author.publicVisible ? 'Public' : 'Hidden'}
                        inline
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </DsSection>

        {/* Editor + Live Public Profile Preview */}
        <div className="space-y-5 lg:col-span-8">
          <DsSection
            title={creatingNew ? 'New Author Profile' : `Edit Author · ${name || 'Select Author'}`}
            description="Only curated public fields are stored here. Banking, agreements, and royalties stay isolated in Publishing PPMS."
            action={
              <DsButton
                variant="primary"
                size="sm"
                disabled={!perms.canManageAuthors}
                onClick={handleSave}
              >
                {creatingNew ? 'Create Author' : 'Save Profile'}
              </DsButton>
            }
          >
            <div className="space-y-4">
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
                  label="Public Author Name"
                  required
                  disabled={!perms.canManageAuthors}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (creatingNew) setSlug(slugify(e.target.value));
                  }}
                />
                <DsInput
                  label="Canonical Author Slug"
                  required
                  disabled={!perms.canManageAuthors}
                  value={slug}
                  onChange={(e) => setSlug(slugify(e.target.value))}
                  hint={`Public URL: /authors/${slug || 'author-slug'}`}
                />
                <DsInput
                  label="Role / Literary Descriptor"
                  disabled={!perms.canManageAuthors}
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                />
                <DsInput
                  label="City / Region"
                  disabled={!perms.canManageAuthors}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
                <DsInput
                  label="Awards & Recognition"
                  disabled={!perms.canManageAuthors}
                  value={awards}
                  onChange={(e) => setAwards(e.target.value)}
                />
                <div className="grid grid-cols-2 gap-2">
                  <DsSelect
                    label="Portrait Tone"
                    disabled={!perms.canManageAuthors}
                    value={photoPalette}
                    onValueChange={(v) => setPhotoPalette(v as CoverPalette)}
                    options={[
                      { value: 'navy', label: 'Navy' },
                      { value: 'copper', label: 'Copper' },
                      { value: 'slate', label: 'Slate' },
                      { value: 'forest', label: 'Forest' },
                      { value: 'plum', label: 'Plum' },
                      { value: 'sand', label: 'Sand' },
                    ]}
                  />
                  <DsInput
                    label="Monogram"
                    maxLength={2}
                    disabled={!perms.canManageAuthors}
                    value={initials}
                    onChange={(e) => setInitials(e.target.value.toUpperCase())}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-slate)]">
                  Public Biography
                </label>
                <textarea
                  rows={3}
                  disabled={!perms.canManageAuthors}
                  value={biography}
                  onChange={(e) => setBiography(e.target.value)}
                  className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus-visible:outline-none focus-visible:border-[var(--ds-navy)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-5">
                <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-semibold text-[var(--ds-text)]">
                  <input
                    type="checkbox"
                    disabled={!perms.canManageAuthors}
                    checked={publicVisible}
                    onChange={(e) => setPublicVisible(e.target.checked)}
                    className="size-4 accent-[var(--ds-navy)]"
                  />
                  Public Profile Visible on Storefront
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-semibold text-[var(--ds-text)]">
                  <input
                    type="checkbox"
                    disabled={!perms.canManageAuthors}
                    checked={featured}
                    onChange={(e) => setFeatured(e.target.checked)}
                    className="size-4 accent-[var(--ds-copper)]"
                  />
                  Feature in Our Authors Spotlight
                </label>
              </div>

              <div>
                <p className="mb-1.5 text-[12px] font-semibold text-[var(--ds-slate)]">
                  Linked Books ({linkedBookIds.length})
                </p>
                <div className="flex flex-wrap gap-2">
                  {state.books.map((book) => {
                    const checked = linkedBookIds.includes(book.id);
                    return (
                      <label
                        key={book.id}
                        className={
                          'inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 py-1.5 text-[12px] ' +
                          (checked
                            ? 'border-[var(--ds-navy)] bg-[var(--ds-navy-tint)] text-[var(--ds-navy)] font-semibold'
                            : 'border-[var(--ds-border)] text-[var(--ds-slate)]')
                        }
                      >
                        <input
                          type="checkbox"
                          disabled={!perms.canManageAuthors}
                          checked={checked}
                          onChange={() =>
                            setLinkedBookIds((prev) =>
                              prev.includes(book.id)
                                ? prev.filter((id) => id !== book.id)
                                : [...prev, book.id],
                            )
                          }
                        />
                        {book.title}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </DsSection>

          {/* Public Profile Preview */}
          <DsSection
            title="Public Author Profile Preview"
            description="Live rendering of the public allowlisted card exposed on Main 30 (/authors/<slug>)."
            action={
              <DsStatus
                tone={publicVisible ? 'success' : 'warning'}
                label={publicVisible ? 'Visible in Public Feed' : 'Hidden from Public Feed'}
              />
            }
          >
            <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                <AuthorAvatar
                  initials={initials || name.slice(0, 2) || 'AU'}
                  name={name || 'Author'}
                  palette={photoPalette}
                  size="lg"
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[18px] font-bold text-[var(--ds-navy)]">
                      {name || 'Untitled Author'}
                    </h3>
                    {featured && (
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ds-copper)]">
                        · Featured Author
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] text-[var(--ds-slate)]">
                    {roleTitle || 'Author'} {city ? `· ${city}` : ''} ·{' '}
                    <span className="font-mono">/authors/{slug || 'slug'}</span>
                  </p>
                  <p className="text-[13px] leading-relaxed text-[var(--ds-text)]">
                    {biography || 'Add a biography to preview how readers will discover this author.'}
                  </p>
                  {awards && (
                    <p className="text-[12px] font-medium text-[var(--ds-copper-shadow)]">
                      Recognition: {awards}
                    </p>
                  )}
                  <div className="flex items-center gap-3 pt-1 text-[11px] text-[var(--ds-text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      {publicVisible ? <Eye size={12} /> : <EyeOff size={12} />}
                      {publicVisible ? 'Indexed in public catalogue' : 'Excluded from public API'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Globe size={12} />
                      Updated {selectedAuthor ? formatDateTimeShort(selectedAuthor.updatedAt) : 'Draft'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4 border-t border-[var(--ds-border)] pt-3">
                <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ds-slate)]">
                  <BookOpen size={13} /> Published & Linked Books ({linkedBooks.length})
                </p>
                {linkedBooks.length === 0 ? (
                  <p className="text-[12px] text-[var(--ds-text-muted)]">
                    No books linked yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {linkedBooks.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center gap-2.5 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-2"
                      >
                        <BookCoverArt title={b.title} palette={b.coverPalette} size="xs" />
                        <div className="min-w-0">
                          <p className="truncate text-[12px] font-semibold text-[var(--ds-text)]">
                            {b.title}
                          </p>
                          <p className="text-[11px] text-[var(--ds-text-muted)]">
                            {b.publicationState} · {b.editions.length} edition(s)
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </DsSection>
        </div>
      </div>
    </div>
  );
}
