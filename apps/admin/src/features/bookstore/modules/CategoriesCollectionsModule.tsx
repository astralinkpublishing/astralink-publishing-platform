import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  FolderTree,
  Layers,
  Plus,
  Star,
} from 'lucide-react';
import {
  Button as DsButton,
  Dialog as DsDialog,
  Input as DsInput,
  PageHeader as DsPageHeader,
  Section as DsSection,
  Select as DsSelect,
  Status as DsStatus,
  Tabs as DsTabs,
} from '../../../design-system';
import { getPermissionsForRole, slugify } from '../bookstoreStore';
import type {
  ActionResult,
  BookstoreState,
  StoreCategory,
  StoreCollection,
} from '../types';

export default function CategoriesCollectionsModule({
  state,
  loading,
  onSaveCategory,
  onSaveCollection,
}: {
  state: BookstoreState;
  loading: boolean;
  onSaveCategory: (
    cat: Omit<StoreCategory, 'id'> & { id?: string },
  ) => ActionResult<StoreCategory>;
  onSaveCollection: (
    col: Omit<StoreCollection, 'id'> & { id?: string },
  ) => ActionResult<StoreCollection>;
}) {
  const perms = getPermissionsForRole(state.role);

  // Category modal state
  const [catDialogOpen, setCatDialogOpen] = useState(false);
  const [catEditId, setCatEditId] = useState<string | undefined>(undefined);
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catParentId, setCatParentId] = useState<string>('__root__');
  const [catDesc, setCatDesc] = useState('');
  const [catVisible, setCatVisible] = useState(true);
  const [catOrder, setCatOrder] = useState(1);
  const [catErr, setCatErr] = useState('');

  // Collection modal state
  const [colDialogOpen, setColDialogOpen] = useState(false);
  const [colEditId, setColEditId] = useState<string | undefined>(undefined);
  const [colTitle, setColTitle] = useState('');
  const [colSlug, setColSlug] = useState('');
  const [colDesc, setColDesc] = useState('');
  const [colBookIds, setColBookIds] = useState<string[]>([]);
  const [colFeatured, setColFeatured] = useState(false);
  const [colVisible, setColVisible] = useState(true);
  const [colOrder, setColOrder] = useState(1);
  const [colErr, setColErr] = useState('');

  const sortedCategories = useMemo(
    () => [...state.categories].sort((a, b) => a.order - b.order),
    [state.categories],
  );
  const sortedCollections = useMemo(
    () => [...state.collections].sort((a, b) => a.order - b.order),
    [state.collections],
  );

  const openCategoryModal = (cat?: StoreCategory) => {
    setCatEditId(cat?.id);
    setCatName(cat?.name ?? '');
    setCatSlug(cat?.slug ?? '');
    setCatParentId(cat?.parentId ?? '__root__');
    setCatDesc(cat?.description ?? '');
    setCatVisible(cat?.visible ?? true);
    setCatOrder(cat?.order ?? state.categories.length + 1);
    setCatErr('');
    setCatDialogOpen(true);
  };

  const submitCategory = () => {
    const res = onSaveCategory({
      id: catEditId,
      name: catName,
      slug: catSlug || slugify(catName),
      parentId: catParentId === '__root__' ? null : catParentId,
      description: catDesc,
      visible: catVisible,
      order: catOrder,
    });
    if (!res.ok) {
      setCatErr(res.message);
      return;
    }
    setCatDialogOpen(false);
  };

  const openCollectionModal = (col?: StoreCollection) => {
    setColEditId(col?.id);
    setColTitle(col?.title ?? '');
    setColSlug(col?.slug ?? '');
    setColDesc(col?.description ?? '');
    setColBookIds(col?.bookIds ?? []);
    setColFeatured(col?.featured ?? false);
    setColVisible(col?.visible ?? true);
    setColOrder(col?.order ?? state.collections.length + 1);
    setColErr('');
    setColDialogOpen(true);
  };

  const submitCollection = () => {
    const res = onSaveCollection({
      id: colEditId,
      title: colTitle,
      slug: colSlug || slugify(colTitle),
      description: colDesc,
      bookIds: colBookIds,
      featured: colFeatured,
      visible: colVisible,
      order: colOrder,
    });
    if (!res.ok) {
      setColErr(res.message);
      return;
    }
    setColDialogOpen(false);
  };

  const nudgeCollectionOrder = (col: StoreCollection, delta: number) => {
    onSaveCollection({ ...col, order: Math.max(1, col.order + delta) });
  };

  const nudgeCategoryOrder = (cat: StoreCategory, delta: number) => {
    onSaveCategory({ ...cat, order: Math.max(1, cat.order + delta) });
  };

  return (
    <div className="space-y-5">
      <DsPageHeader
        kicker="TAXONOMY & MERCHANDISING"
        title="Categories & Collections"
        subtitle="Manage multi-level genre taxonomy, curated storefront collections, featured flags, book assignments, and display ordering."
        meta={[
          `${state.categories.length} categories`,
          `${state.collections.length} collections`,
          `${state.collections.filter((c) => c.featured).length} featured`,
        ]}
        secondaryActions={
          <DsButton
            variant="secondary"
            size="sm"
            disabled={!perms.canManageCategories}
            leadingIcon={<Plus size={14} />}
            onClick={() => openCategoryModal()}
          >
            New Category
          </DsButton>
        }
        primaryAction={
          <DsButton
            variant="primary"
            size="sm"
            disabled={!perms.canManageCategories}
            leadingIcon={<Plus size={14} />}
            onClick={() => openCollectionModal()}
          >
            New Collection
          </DsButton>
        }
      />

      <DsTabs
        variant="underline"
        items={[
          {
            value: 'categories',
            label: 'Category Hierarchy',
            count: state.categories.length,
            content: (
              <DsSection
                title="Storefront Category Tree"
                description="Parent categories and nested sub-genres controlling catalogue navigation and filters."
                icon={<FolderTree size={18} />}
                loading={loading}
                bodyClassName="p-0"
              >
                <div className="divide-y divide-[var(--ds-border-subtle)]">
                  {sortedCategories.map((cat) => {
                    const parent = cat.parentId
                      ? state.categories.find((c) => c.id === cat.parentId)
                      : null;
                    const bookCount = state.books.filter((b) => b.categoryId === cat.id).length;
                    return (
                      <div
                        key={cat.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-[var(--ds-surface-hover)]"
                      >
                        <div className={parent ? 'pl-6 min-w-0 flex-1' : 'min-w-0 flex-1'}>
                          <div className="flex flex-wrap items-center gap-2">
                            {parent && (
                              <span className="text-[11px] text-[var(--ds-text-muted)]">
                                {parent.name} /
                              </span>
                            )}
                            <span className="text-[14px] font-semibold text-[var(--ds-text)]">
                              {cat.name}
                            </span>
                            <code className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                              /{cat.slug}
                            </code>
                          </div>
                          <p className="mt-0.5 text-[12px] text-[var(--ds-text-muted)]">
                            {cat.description} ·{' '}
                            <strong className="tabular-nums text-[var(--ds-slate)]">
                              {bookCount} title(s)
                            </strong>
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-[11px] text-[var(--ds-text-muted)] tabular-nums">
                            #{cat.order}
                          </span>
                          <DsStatus
                            tone={cat.visible ? 'success' : 'neutral'}
                            label={cat.visible ? 'Visible' : 'Hidden'}
                          />
                          <button
                            type="button"
                            disabled={!perms.canManageCategories}
                            aria-label={`Move ${cat.name} up`}
                            onClick={() => nudgeCategoryOrder(cat, -1)}
                            className="rounded border border-[var(--ds-border)] p-1.5 text-[var(--ds-slate)] hover:bg-[var(--ds-surface-subtle)] disabled:opacity-40"
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={!perms.canManageCategories}
                            aria-label={`Move ${cat.name} down`}
                            onClick={() => nudgeCategoryOrder(cat, 1)}
                            className="rounded border border-[var(--ds-border)] p-1.5 text-[var(--ds-slate)] hover:bg-[var(--ds-surface-subtle)] disabled:opacity-40"
                          >
                            <ArrowDown size={13} />
                          </button>
                          <DsButton
                            size="sm"
                            variant="secondary"
                            disabled={!perms.canManageCategories}
                            leadingIcon={<Edit3 size={13} />}
                            onClick={() => openCategoryModal(cat)}
                          >
                            Edit
                          </DsButton>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </DsSection>
            ),
          },
          {
            value: 'collections',
            label: 'Curated Collections',
            count: state.collections.length,
            content: (
              <DsSection
                title="Storefront Collections"
                description="Merchandising shelves linked directly to homepage sections, banners, and promotional campaigns."
                icon={<Layers size={18} />}
                loading={loading}
              >
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {sortedCollections.map((col) => {
                    const assigned = state.books.filter((b) => col.bookIds.includes(b.id));
                    return (
                      <div
                        key={col.id}
                        className="flex flex-col justify-between rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-1.5">
                                <h3 className="text-[15px] font-bold text-[var(--ds-text)]">
                                  {col.title}
                                </h3>
                                {col.featured && (
                                  <Star
                                    size={14}
                                    className="fill-[var(--ds-copper)] text-[var(--ds-copper)]"
                                    aria-label="Featured collection"
                                  />
                                )}
                              </div>
                              <p className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                                /collections/{col.slug} · Order #{col.order}
                              </p>
                            </div>
                            <DsStatus
                              tone={col.visible ? 'success' : 'neutral'}
                              label={col.visible ? 'Visible' : 'Hidden'}
                            />
                          </div>
                          <p className="mt-2 text-[12px] text-[var(--ds-slate)]">
                            {col.description}
                          </p>
                          <div className="mt-3 text-[12px] text-[var(--ds-text-muted)]">
                            <span className="font-semibold text-[var(--ds-text)] tabular-nums">
                              {assigned.length} assigned book(s):{' '}
                            </span>
                            {assigned.length > 0
                              ? assigned.map((b) => b.title).join(', ')
                              : 'No books assigned'}
                          </div>
                        </div>
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ds-border-subtle)] pt-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!perms.canManageCategories}
                              onClick={() => nudgeCollectionOrder(col, -1)}
                              className="rounded border border-[var(--ds-border)] p-1.5 text-[var(--ds-slate)] hover:bg-[var(--ds-surface-subtle)] disabled:opacity-40"
                              aria-label="Move collection up"
                            >
                              <ArrowUp size={13} />
                            </button>
                            <button
                              type="button"
                              disabled={!perms.canManageCategories}
                              onClick={() => nudgeCollectionOrder(col, 1)}
                              className="rounded border border-[var(--ds-border)] p-1.5 text-[var(--ds-slate)] hover:bg-[var(--ds-surface-subtle)] disabled:opacity-40"
                              aria-label="Move collection down"
                            >
                              <ArrowDown size={13} />
                            </button>
                            <DsButton
                              size="sm"
                              variant="ghost"
                              disabled={!perms.canManageCategories}
                              onClick={() =>
                                onSaveCollection({ ...col, featured: !col.featured })
                              }
                            >
                              {col.featured ? 'Unfeature' : 'Feature'}
                            </DsButton>
                          </div>
                          <DsButton
                            size="sm"
                            variant="secondary"
                            disabled={!perms.canManageCategories}
                            onClick={() => openCollectionModal(col)}
                          >
                            Edit & Assign Books
                          </DsButton>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </DsSection>
            ),
          },
        ]}
      />

      {/* Category Modal */}
      <DsDialog
        open={catDialogOpen}
        onOpenChange={setCatDialogOpen}
        title={catEditId ? 'Edit Category' : 'Create Category'}
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setCatDialogOpen(false)}>
              Cancel
            </DsButton>
            <DsButton variant="primary" onClick={submitCategory}>
              Save Category
            </DsButton>
          </>
        }
      >
        <div className="space-y-3">
          {catErr && (
            <p role="alert" className="text-[12px] font-medium text-[var(--ds-danger-text)]">
              {catErr}
            </p>
          )}
          <DsInput
            label="Category Name"
            required
            value={catName}
            onChange={(e) => {
              setCatName(e.target.value);
              if (!catEditId) setCatSlug(slugify(e.target.value));
            }}
          />
          <DsInput
            label="URL Slug"
            value={catSlug}
            onChange={(e) => setCatSlug(slugify(e.target.value))}
          />
          <DsSelect
            label="Parent Category"
            value={catParentId}
            onValueChange={setCatParentId}
            options={[
              { value: '__root__', label: 'Top-level category' },
              ...state.categories
                .filter((c) => c.id !== catEditId)
                .map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
          <DsInput
            label="Description"
            value={catDesc}
            onChange={(e) => setCatDesc(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <DsInput
              label="Display Order"
              type="number"
              min={1}
              value={catOrder}
              onChange={(e) => setCatOrder(Math.max(1, Number(e.target.value)))}
            />
            <label className="mt-6 inline-flex items-center gap-2 text-[13px] font-semibold">
              <input
                type="checkbox"
                checked={catVisible}
                onChange={(e) => setCatVisible(e.target.checked)}
                className="size-4 accent-[var(--ds-navy)]"
              />
              Visible on Storefront
            </label>
          </div>
        </div>
      </DsDialog>

      {/* Collection Modal */}
      <DsDialog
        open={colDialogOpen}
        onOpenChange={setColDialogOpen}
        title={colEditId ? 'Edit Collection & Book Assignment' : 'Create Curated Collection'}
        maxWidth="lg"
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setColDialogOpen(false)}>
              Cancel
            </DsButton>
            <DsButton variant="primary" onClick={submitCollection}>
              Save Collection
            </DsButton>
          </>
        }
      >
        <div className="space-y-3">
          {colErr && (
            <p role="alert" className="text-[12px] font-medium text-[var(--ds-danger-text)]">
              {colErr}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <DsInput
              label="Collection Title"
              required
              value={colTitle}
              onChange={(e) => {
                setColTitle(e.target.value);
                if (!colEditId) setColSlug(slugify(e.target.value));
              }}
            />
            <DsInput
              label="Slug"
              value={colSlug}
              onChange={(e) => setColSlug(slugify(e.target.value))}
            />
          </div>
          <DsInput
            label="Merchandising Description"
            value={colDesc}
            onChange={(e) => setColDesc(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-5">
            <DsInput
              label="Order"
              type="number"
              min={1}
              value={colOrder}
              onChange={(e) => setColOrder(Math.max(1, Number(e.target.value)))}
              wrapperClassName="w-24"
            />
            <label className="mt-5 inline-flex items-center gap-2 text-[13px] font-semibold">
              <input
                type="checkbox"
                checked={colFeatured}
                onChange={(e) => setColFeatured(e.target.checked)}
                className="size-4 accent-[var(--ds-copper)]"
              />
              Featured Collection
            </label>
            <label className="mt-5 inline-flex items-center gap-2 text-[13px] font-semibold">
              <input
                type="checkbox"
                checked={colVisible}
                onChange={(e) => setColVisible(e.target.checked)}
                className="size-4 accent-[var(--ds-navy)]"
              />
              Visible on Storefront
            </label>
          </div>
          <div>
            <p className="mb-1.5 text-[12px] font-semibold text-[var(--ds-slate)]">
              Assigned Books ({colBookIds.length})
            </p>
            <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--ds-border)] p-2.5">
              {state.books.map((book) => {
                const checked = colBookIds.includes(book.id);
                return (
                  <label
                    key={book.id}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-[12px] hover:bg-[var(--ds-surface-hover)]"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setColBookIds((prev) =>
                            prev.includes(book.id)
                              ? prev.filter((id) => id !== book.id)
                              : [...prev, book.id],
                          )
                        }
                      />
                      <strong className="text-[var(--ds-text)]">{book.title}</strong>
                    </span>
                    <span className="text-[11px] text-[var(--ds-text-muted)]">
                      {book.publicationState}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </DsDialog>
    </div>
  );
}
