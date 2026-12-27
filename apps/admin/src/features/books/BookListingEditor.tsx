import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Eye,
  Plus,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import {
  Button,
  Dialog,
  InlineFeedback,
  Input,
  Section,
  Select,
  Status,
  Switch,
  Textarea,
} from '../../design-system';
import type { ButtonActionStatus } from '../../design-system';
import type {
  BookListingDraft,
  CatalogueBookRecord,
  DistributionChannelId,
} from './catalogueModel';
import {
  computeDiscountPercent,
  formatRupeesFromPaise,
  validateDraftForPublish,
} from './catalogueModel';
import { BookCoverThumbnail } from './BookCoverThumbnail';

export interface BookListingEditorProps {
  book: CatalogueBookRecord;
  initialDraft: BookListingDraft;
  previewMode: boolean;
  catalogueApiConfigured: boolean;
  onBack: () => void;
  onAutosaveDraft: (draft: BookListingDraft) => void | Promise<void>;
  onPublish: (draft: BookListingDraft) => Promise<void> | void;
}

export function BookListingEditor({
  book,
  initialDraft,
  previewMode,
  catalogueApiConfigured,
  onBack,
  onAutosaveDraft,
  onPublish,
}: BookListingEditorProps) {
  const [draft, setDraft] = useState<BookListingDraft>(initialDraft);
  const [categoriesInput, setCategoriesInput] = useState(initialDraft.categories.join(', '));
  const [keywordsInput, setKeywordsInput] = useState(initialDraft.keywords.join(', '));
  const [newGalleryUrl, setNewGalleryUrl] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [manualSaveStatus, setManualSaveStatus] = useState<ButtonActionStatus>('idle');
  const [publishStatus, setPublishStatus] = useState<ButtonActionStatus>('idle');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const saveSequence = useRef(0);
  const didMountRef = useRef(false);

  useEffect(() => {
    setDraft(initialDraft);
    setCategoriesInput(initialDraft.categories.join(', '));
    setKeywordsInput(initialDraft.keywords.join(', '));
    didMountRef.current = false;
  }, [initialDraft.bookId]);

  // Debounced autosave
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const sequence = ++saveSequence.current;
    setSaveState('saving');
    const timer = window.setTimeout(async () => {
      if (sequence !== saveSequence.current) return;
      try {
        await onAutosaveDraft(draft);
        if (sequence === saveSequence.current) setSaveState('saved');
      } catch (error) {
        if (sequence !== saveSequence.current) return;
        setSaveState('idle');
        setErrorMsg(error instanceof Error ? error.message : 'Unable to save listing.');
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [draft, onAutosaveDraft]);

  const publishIssues = useMemo(
    () => validateDraftForPublish(book, draft),
    [book, draft],
  );
  const blockingErrors = publishIssues.filter((i) => i.severity === 'error');
  const hasPhysicalEdition = book.editions.some((e) => e.isPhysical);

  const handleManualSave = async () => {
    const sequence = ++saveSequence.current;
    setErrorMsg('');
    setManualSaveStatus('loading');
    try {
      await onAutosaveDraft(draft);
    } catch (error) {
      setManualSaveStatus('idle');
      setSaveState('idle');
      setErrorMsg(error instanceof Error ? error.message : 'Unable to save listing.');
      return;
    }
    if (sequence !== saveSequence.current) { setManualSaveStatus('idle'); return; }
    setSaveState('saved');
    setManualSaveStatus('success');
    window.setTimeout(() => setManualSaveStatus('idle'), 1400);
  };

  const handleAddGalleryUrl = () => {
    const trimmed = newGalleryUrl.trim();
    if (!trimmed) return;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') {
        setErrorMsg('Use an HTTPS image URL.');
        return;
      }
    } catch {
      setErrorMsg('Enter a valid HTTPS image URL.');
      return;
    }
    setErrorMsg('');
    setDraft((prev) => ({
      ...prev,
      galleryUrls: prev.galleryUrls.includes(trimmed)
        ? prev.galleryUrls
        : [...prev.galleryUrls, trimmed],
    }));
    setNewGalleryUrl('');
  };

  const handleConfirmPublish = async () => {
    setErrorMsg('');
    if (!previewMode && !catalogueApiConfigured) {
      setErrorMsg(
        'Publishing is unavailable. Save this listing as a draft.',
      );
      setPublishConfirmOpen(false);
      return;
    }
    if (blockingErrors.length > 0) {
      setErrorMsg(blockingErrors[0].message);
      setPublishConfirmOpen(false);
      return;
    }
    setPublishStatus('loading');
    try {
      await onPublish(draft);
      setPublishStatus('success');
      setPublishConfirmOpen(false);
      window.setTimeout(() => setPublishStatus('idle'), 1400);
    } catch (err) {
      setPublishStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to publish listing.');
      setPublishConfirmOpen(false);
      window.setTimeout(() => setPublishStatus('idle'), 1800);
    }
  };

  return (
    <div className="space-y-6">
      {/* Focused editor header */}
      <header className="flex flex-col gap-4 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4 min-w-0">
          <BookCoverThumbnail
            title={book.title}
            coverUrl={book.coverUrl}
            coverFileName={book.coverFileName}
            size="md"
          />
          <div className="min-w-0 space-y-1">
            <button
              type="button"
              onClick={onBack}
              className="ds-focusable inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--ds-slate)] hover:text-[var(--ds-navy)]"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Back to Catalogue
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--ds-text)] truncate">
                {book.title}
              </h1>
              <Status
                label={book.stage === 'live' ? 'Live' : 'Draft'}
                tone={book.stage === 'live' ? 'success' : 'warning'}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--ds-text-muted)]">
              <span>{book.authorName}</span>
              <span className="tabular-nums">{book.bookId}</span>
              {saveState === 'saving' && <span>Saving draft…</span>}
              {saveState === 'saved' && (
                <span className="inline-flex items-center gap-1 text-[var(--ds-success-text)]">
                  <Check className="size-3" aria-hidden="true" />
                  Draft saved
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<Save className="size-3.5" />}
            status={manualSaveStatus}
            successLabel="Saved"
            onClick={handleManualSave}
          >
            Save Draft
          </Button>
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<Eye className="size-3.5" />}
            onClick={() => setPreviewOpen(true)}
          >
            Preview
          </Button>
          <Button
            size="sm"
            variant="primary"
            leadingIcon={<Send className="size-3.5" />}
            status={publishStatus}
            successLabel="Published"
            onClick={() => setPublishConfirmOpen(true)}
          >
            {book.stage === 'live' ? 'Update Live Listing' : 'Publish Listing'}
          </Button>
        </div>
      </header>

      {errorMsg && <InlineFeedback tone="danger" message={errorMsg} />}

      {blockingErrors.length > 0 && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-[var(--radius-control-lg)] border border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] px-4 py-3 text-[13px] text-[var(--ds-warning-text)]"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            {blockingErrors.map((issue) => (
              <div key={issue.field}>{issue.message}</div>
            ))}
          </div>
        </div>
      )}

      {/* 01. Catalogue Details */}
      <Section title="01. Catalogue Details">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Input
            label="Subtitle"
            placeholder="Optional subtitle"
            value={draft.subtitle}
            onChange={(e) => setDraft((prev) => ({ ...prev, subtitle: e.target.value }))}
          />
          <Input
            label="Publisher"
            value={draft.publisher}
            onChange={(e) => setDraft((prev) => ({ ...prev, publisher: e.target.value }))}
          />
          <div className="md:col-span-2">
            <Textarea
              label="Book description"
              rows={5}
              placeholder="Enter synopsis and reader overview"
              value={draft.description}
              onChange={(e) => setDraft((prev) => ({ ...prev, description: e.target.value }))}
            />
          </div>
          <Input
            label="Categories"
            hint="Comma-separated"
            placeholder="Fiction, Literary, Contemporary"
            value={categoriesInput}
            onChange={(e) => {
              setCategoriesInput(e.target.value);
              const parsed = e.target.value
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
              setDraft((prev) => ({ ...prev, categories: parsed }));
            }}
          />
          <Input
            label="Keywords"
            hint="Comma-separated"
            placeholder="Indian literature, debut novel"
            value={keywordsInput}
            onChange={(e) => {
              setKeywordsInput(e.target.value);
              const parsed = e.target.value
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
              setDraft((prev) => ({ ...prev, keywords: parsed }));
            }}
          />
          <Input
            label="Page count"
            type="number"
            min={1}
            placeholder="e.g. 248"
            value={draft.pageCount ? String(draft.pageCount) : ''}
            onChange={(e) => {
              const val = Number(e.target.value);
              setDraft((prev) => ({
                ...prev,
                pageCount: Number.isFinite(val) && val > 0 ? Math.round(val) : null,
              }));
            }}
          />
          <Input
            label="Trim dimensions"
            placeholder="e.g. 5.5 × 8.5 in"
            value={draft.dimensions}
            onChange={(e) => setDraft((prev) => ({ ...prev, dimensions: e.target.value }))}
          />
        </div>
      </Section>

      {/* 02. Editions & Pricing */}
      <Section title="02. Editions & Pricing">
        <div className="space-y-3">
          {book.editions.map((ed) => {
            const edDraft = draft.editions[ed.editionId] ?? {
              editionId: ed.editionId,
              mrpPaise: ed.mrpPaise,
              sellingPricePaise: ed.sellingPricePaise,
              available: true,
            };
            const discount = computeDiscountPercent(edDraft.mrpPaise, edDraft.sellingPricePaise);
            return (
              <div
                key={ed.editionId}
                className="grid grid-cols-1 items-end gap-4 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] p-4 md:grid-cols-[1.2fr_1fr_1fr_auto]"
              >
                <div className="space-y-1">
                  <div className="text-[14px] font-semibold text-[var(--ds-text)]">
                    {ed.formatLabel} · {ed.language}
                  </div>
                  <div className="text-[12px] tabular-nums text-[var(--ds-text-muted)]">
                    ISBN: {ed.isbn ?? (ed.isbnStatus === 'reviewed_demo' ? 'Verified' : 'Not recorded')}
                  </div>
                </div>
                <Input
                  label="MRP (₹)"
                  type="number"
                  min={0}
                  value={edDraft.mrpPaise > 0 ? String(edDraft.mrpPaise / 100) : ''}
                  placeholder="0"
                  onChange={(e) => {
                    const rupees = Math.max(0, Number(e.target.value) || 0);
                    setDraft((prev) => ({
                      ...prev,
                      editions: {
                        ...prev.editions,
                        [ed.editionId]: { ...edDraft, mrpPaise: Math.round(rupees * 100) },
                      },
                    }));
                  }}
                />
                <Input
                  label={discount > 0 ? `Selling price (₹) · ${discount}% off` : 'Selling price (₹)'}
                  type="number"
                  min={0}
                  value={edDraft.sellingPricePaise > 0 ? String(edDraft.sellingPricePaise / 100) : ''}
                  placeholder="0"
                  onChange={(e) => {
                    const rupees = Math.max(0, Number(e.target.value) || 0);
                    setDraft((prev) => ({
                      ...prev,
                      editions: {
                        ...prev.editions,
                        [ed.editionId]: {
                          ...edDraft,
                          sellingPricePaise: Math.round(rupees * 100),
                        },
                      },
                    }));
                  }}
                />
                <div className="pb-1">
                  <Switch
                    label="Available"
                    checked={edDraft.available}
                    onCheckedChange={(checked) =>
                      setDraft((prev) => ({
                        ...prev,
                        editions: {
                          ...prev.editions,
                          [ed.editionId]: { ...edDraft, available: checked },
                        },
                      }))
                    }
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      {/* 03. Media, Visibility & Shipping (Progressive Disclosure) */}
      <Section title="03. Media, Visibility & Shipping" collapsible defaultOpen={false}>
        <div className="space-y-5">
          <div className="flex items-center justify-between rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-4 py-3">
            <span className="text-[13px] font-medium text-[var(--ds-text)]">
              Visible on storefront upon publishing
            </span>
            <Switch
              label=""
              checked={draft.storefrontVisible}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({ ...prev, storefrontVisible: checked }))
              }
            />
          </div>

          {hasPhysicalEdition && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Shipping profile"
                value={draft.shippingClass}
                onValueChange={(v) =>
                  setDraft((prev) => ({
                    ...prev,
                    shippingClass: v as BookListingDraft['shippingClass'],
                  }))
                }
                options={[
                  { value: 'standard', label: 'Standard print shipping' },
                  { value: 'express', label: 'Express print shipping' },
                ]}
              />
              <Input
                label="Shipping weight (grams)"
                type="number"
                min={1}
                placeholder="e.g. 320"
                value={draft.shippingWeightGrams ? String(draft.shippingWeightGrams) : ''}
                onChange={(e) => {
                  const g = Number(e.target.value);
                  setDraft((prev) => ({
                    ...prev,
                    shippingWeightGrams: Number.isFinite(g) && g > 0 ? Math.round(g) : null,
                  }));
                }}
              />
            </div>
          )}

          <div className="space-y-2.5">
            <div className="text-[12px] font-semibold text-[var(--ds-text)]">
              Additional gallery images (original approved cover is preserved automatically)
            </div>
            <div className="flex gap-2">
              <Input
                aria-label="Additional image URL"
                placeholder="https://..."
                value={newGalleryUrl}
                onChange={(e) => setNewGalleryUrl(e.target.value)}
              />
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<Plus className="size-3.5" />}
                onClick={handleAddGalleryUrl}
              >
                Add
              </Button>
            </div>
            {draft.galleryUrls.length > 0 && (
              <div className="space-y-1.5">
                {draft.galleryUrls.map((url) => (
                  <div
                    key={url}
                    className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] px-3 py-2 text-[12px]"
                  >
                    <span className="truncate text-[var(--ds-text-secondary)]">{url}</span>
                    <button
                      type="button"
                      aria-label="Remove image URL"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          galleryUrls: prev.galleryUrls.filter((u) => u !== url),
                        }))
                      }
                      className="text-[var(--ds-slate)] hover:text-[var(--ds-danger-text)]"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Section>

      {/* 04. SEO & Channel URLs (Progressive Disclosure) */}
      <Section title="04. SEO & Channel Links" collapsible defaultOpen={false}>
        <div className="space-y-4">
          <Input
            label="SEO title"
            value={draft.seoTitle}
            onChange={(e) => setDraft((prev) => ({ ...prev, seoTitle: e.target.value }))}
          />
          <Textarea
            label="SEO description"
            rows={2}
            value={draft.seoDescription}
            onChange={(e) => setDraft((prev) => ({ ...prev, seoDescription: e.target.value }))}
          />
          <div className="space-y-3 border-t border-[var(--ds-border-subtle)] pt-4">
            {book.channels.map((ch) => (
              <Input
                key={ch.id}
                label={`${ch.label} URL`}
                type="url"
                placeholder="https://..."
                value={draft.channels[ch.id]?.url ?? ch.url ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraft((prev) => ({
                    ...prev,
                    channels: {
                      ...prev.channels,
                      [ch.id as DistributionChannelId]: {
                        url: val,
                        status: val.trim() ? 'live' : 'not_listed',
                      },
                    },
                  }));
                }}
              />
            ))}
          </div>
        </div>
      </Section>

      {/* Storefront Preview Dialog */}
      <Dialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title="Listing Preview"
        maxWidth="lg"
        footer={
          <Button size="sm" variant="secondary" onClick={() => setPreviewOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="flex flex-col gap-5 sm:flex-row">
          <BookCoverThumbnail
            title={book.title}
            coverUrl={book.coverUrl}
            coverFileName={book.coverFileName}
            size="lg"
          />
          <div className="min-w-0 flex-1 space-y-3">
            <div>
              <h3 className="text-[18px] font-bold text-[var(--ds-text)]">{book.title}</h3>
              {draft.subtitle && (
                <p className="text-[13px] text-[var(--ds-text-secondary)]">{draft.subtitle}</p>
              )}
              <p className="mt-1 text-[13px] text-[var(--ds-text-muted)]">
                By {book.authorName} · {draft.publisher}
              </p>
            </div>
            <p className="text-[13px] leading-relaxed text-[var(--ds-text-secondary)]">
              {draft.description || 'No description entered yet.'}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {book.editions.map((ed) => {
                const edDraft = draft.editions[ed.editionId];
                if (edDraft && !edDraft.available) return null;
                const selling = edDraft?.sellingPricePaise ?? ed.sellingPricePaise;
                const mrp = edDraft?.mrpPaise ?? ed.mrpPaise;
                return (
                  <div
                    key={ed.editionId}
                    className="rounded-[var(--radius-control)] border border-[var(--ds-border)] p-3"
                  >
                    <div className="text-[12px] font-semibold text-[var(--ds-text)]">
                      {ed.formatLabel} · {ed.language}
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-[15px] font-bold tabular-nums text-[var(--ds-navy)]">
                        {selling > 0 ? formatRupeesFromPaise(selling) : 'Price not set'}
                      </span>
                      {mrp > selling && selling > 0 && (
                        <span className="text-[12px] tabular-nums text-[var(--ds-text-muted)] line-through">
                          {formatRupeesFromPaise(mrp)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </Dialog>

      {/* Publish Confirmation Dialog */}
      <Dialog
        open={publishConfirmOpen}
        onOpenChange={setPublishConfirmOpen}
        title={book.stage === 'live' ? 'Update live listing' : 'Publish listing'}
        description={
          previewMode
            ? 'Confirm publication to move this book into Live and register it for Royalties.'
            : catalogueApiConfigured
              ? 'Publish this verified listing to the storefront catalogue.'
              : 'Publishing is unavailable. You can still save a draft.'
        }
        footer={
          <>
            <Button size="sm" variant="secondary" onClick={() => setPublishConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              status={publishStatus}
              disabled={blockingErrors.length > 0 || (!previewMode && !catalogueApiConfigured)}
              onClick={() => void handleConfirmPublish()}
            >
              Confirm publish
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-[13px] text-[var(--ds-text-secondary)]">
          <div>
            <strong>{book.title}</strong> · {book.authorName}
          </div>
          {blockingErrors.length > 0 && (
            <div className="text-[var(--ds-danger-text)]">{blockingErrors[0].message}</div>
          )}
        </div>
      </Dialog>
    </div>
  );
}
