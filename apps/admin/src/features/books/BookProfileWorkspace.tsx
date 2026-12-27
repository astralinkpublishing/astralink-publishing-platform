import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ExternalLink,
  FolderKanban,
  Pencil,
  Settings,
} from 'lucide-react';
import {
  Button,
  ContextMenu,
  Dialog,
  InlineFeedback,
  Input,
  Section,
  Status,
  Switch,
} from '../../design-system';
import type { ButtonActionStatus, StatusTone } from '../../design-system';
import type {
  BookListingDraft,
  CatalogueBookRecord,
  CatalogueStage,
  DistributionChannelId,
  EditionListingDraft,
} from './catalogueModel';
import {
  computeDiscountPercent,
  formatRupeesFromPaise,
} from './catalogueModel';
import { BookCoverThumbnail } from './BookCoverThumbnail';

export interface BookProfileWorkspaceProps {
  book: CatalogueBookRecord;
  onBack: () => void;
  onEditListing: () => void;
  onOpenProject: (projectId: string) => void;
  onSaveEditionsAndChannels: (patch: {
    editions: Record<string, EditionListingDraft>;
    channels: BookListingDraft['channels'];
    storefrontVisible: boolean;
  }) => void | Promise<void>;
  onArchive: (reason: string) => void | Promise<void>;
  onRestore: () => void;
}

function stageBadge(stage: CatalogueStage): { label: string; tone: StatusTone } {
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

function validateHttpsUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return 'Use an HTTPS URL without embedded credentials.';
    }
    return null;
  } catch {
    return 'Enter a valid HTTPS URL.';
  }
}

export function BookProfileWorkspace({
  book,
  onBack,
  onEditListing,
  onOpenProject,
  onSaveEditionsAndChannels,
  onArchive,
  onRestore,
}: BookProfileWorkspaceProps) {
  const [editionState, setEditionState] = useState<Record<string, EditionListingDraft>>({});
  const [channelUrls, setChannelUrls] = useState<Record<string, string>>({});
  const [channelStatus, setChannelStatus] = useState<Record<string, 'live' | 'not_listed'>>({});
  const [storefrontVisible, setStorefrontVisible] = useState(book.storefrontVisible);
  const [pricingStatus, setPricingStatus] = useState<ButtonActionStatus>('idle');
  const [channelSaveStatus, setChannelSaveStatus] = useState<ButtonActionStatus>('idle');
  const [formError, setFormError] = useState('');
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveReason, setArchiveReason] = useState('');

  useEffect(() => {
    const nextEditions: Record<string, EditionListingDraft> = {};
    for (const ed of book.editions) {
      nextEditions[ed.editionId] = {
        editionId: ed.editionId,
        mrpPaise: ed.mrpPaise,
        sellingPricePaise: ed.sellingPricePaise,
        available: ed.available,
        isbnOverride: ed.isbn ?? undefined,
        medusaVariantId: ed.medusaVariantId ?? undefined,
      };
    }
    setEditionState(nextEditions);

    const nextUrls: Record<string, string> = {};
    const nextStatuses: Record<string, 'live' | 'not_listed'> = {};
    for (const ch of book.channels) {
      nextUrls[ch.id] = ch.url;
      nextStatuses[ch.id] = ch.status === 'live' ? 'live' : 'not_listed';
    }
    setChannelUrls(nextUrls);
    setChannelStatus(nextStatuses);
    setStorefrontVisible(book.storefrontVisible);
    setFormError('');
  }, [book]);

  const badge = stageBadge(book.stage);

  const buildChannelPayload = (): BookListingDraft['channels'] => {
    const channelsPayload: BookListingDraft['channels'] = {};
    for (const ch of book.channels) {
      const url = (channelUrls[ch.id] ?? '').trim();
      const status = url && channelStatus[ch.id] === 'live' ? 'live' : 'not_listed';
      channelsPayload[ch.id as DistributionChannelId] = { url, status };
    }
    return channelsPayload;
  };

  const handleSavePricing = async () => {
    setFormError('');
    for (const ed of book.editions) {
      const current = editionState[ed.editionId];
      if (!current) continue;
      if (current.mrpPaise < 0 || current.sellingPricePaise < 0) {
        setFormError(`Enter valid pricing for ${ed.formatLabel}.`);
        return;
      }
      if (current.mrpPaise > 0 && current.sellingPricePaise > current.mrpPaise) {
        setFormError(`Selling price cannot exceed MRP for ${ed.formatLabel}.`);
        return;
      }
    }
    setPricingStatus('loading');
    try {
      await onSaveEditionsAndChannels({
        editions: editionState,
        channels: buildChannelPayload(),
        storefrontVisible,
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Save failed.');
      setPricingStatus('idle');
      return;
    }
    setPricingStatus('success');
    window.setTimeout(() => setPricingStatus('idle'), 1600);
  };

  const handleSaveChannels = async () => {
    setFormError('');
    for (const ch of book.channels) {
      const url = (channelUrls[ch.id] ?? '').trim();
      const err = validateHttpsUrl(url);
      if (err) {
        setFormError(`${ch.label}: ${err}`);
        return;
      }
    }
    setChannelSaveStatus('loading');
    try {
      await onSaveEditionsAndChannels({
        editions: editionState,
        channels: buildChannelPayload(),
        storefrontVisible,
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Save failed.');
      setChannelSaveStatus('idle');
      return;
    }
    setChannelSaveStatus('success');
    window.setTimeout(() => setChannelSaveStatus('idle'), 1600);
  };

  return (
    <div className="space-y-6">
      {/* Full-width workspace header */}
      <header className="flex flex-col gap-4 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4 min-w-0">
          <BookCoverThumbnail
            title={book.title}
            coverUrl={book.coverUrl}
            coverFileName={book.coverFileName}
            size="lg"
          />
          <div className="min-w-0 space-y-2">
            <div>
              <button
                type="button"
                onClick={onBack}
                className="ds-focusable inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--ds-slate)] hover:text-[var(--ds-navy)]"
              >
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                Catalogue
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--ds-text)]">
                {book.title}
              </h1>
              <Status label={badge.label} tone={badge.tone} />
            </div>
            {book.subtitle && (
              <p className="text-[13px] text-[var(--ds-text-secondary)]">{book.subtitle}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[var(--ds-text-muted)]">
              <span>{book.authorName}</span>
              <span className="tabular-nums">{book.bookId}</span>
              <span>{book.language}</span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            leadingIcon={<Pencil className="size-3.5" />}
            onClick={onEditListing}
          >
            {book.stage === 'ready_to_list' ? 'Prepare Listing' : 'Edit'}
          </Button>
          <ContextMenu
            trigger={
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<Settings className="size-3.5" />}
                aria-label="Book settings"
              >
                Settings
              </Button>
            }
            items={[
              {
                id: 'open-project',
                label: 'Open linked project',
                icon: <FolderKanban className="size-4" />,
                onSelect: () => onOpenProject(book.projectId),
              },
              ...(book.stage === 'archived'
                ? [
                    {
                      id: 'restore-listing',
                      label: 'Restore to New Listings',
                      icon: <ArchiveRestore className="size-4" />,
                      onSelect: onRestore,
                    },
                  ]
                : [
                    {
                      id: 'archive-listing',
                      label: 'Archive listing',
                      icon: <Archive className="size-4" />,
                      destructive: true,
                      onSelect: () => setArchiveOpen(true),
                    },
                  ]),
            ]}
          />
        </div>
      </header>

      {formError && <InlineFeedback tone="danger" message={formError} />}

      {book.validationIssues.length > 0 && book.stage !== 'live' && book.stage !== 'archived' && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-[var(--radius-control-lg)] border border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] px-4 py-3 text-[13px] text-[var(--ds-warning-text)]"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            {book.validationIssues.map((issue) => (
              <div key={issue.field}>{issue.message}</div>
            ))}
          </div>
        </div>
      )}

      {/* Section 01 — Book Information */}
      <Section
        title="01. Book Information"
        action={
          <Button
            size="sm"
            variant="ghost"
            leadingIcon={<FolderKanban className="size-3.5" />}
            onClick={() => onOpenProject(book.projectId)}
          >
            Project record
          </Button>
        }
      >
        <div className="space-y-5">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Title
              </dt>
              <dd className="mt-1 text-[14px] font-medium text-[var(--ds-text)]">{book.title}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Author
              </dt>
              <dd className="mt-1 text-[14px] font-medium text-[var(--ds-text)]">
                {book.authorName}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Language
              </dt>
              <dd className="mt-1 text-[14px] text-[var(--ds-text)]">{book.language}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Publisher
              </dt>
              <dd className="mt-1 text-[14px] text-[var(--ds-text)]">{book.publisher}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Formats
              </dt>
              <dd className="mt-1 text-[14px] text-[var(--ds-text)]">
                {book.editions.map((e) => e.formatLabel).join(', ')}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                ISBN
              </dt>
              <dd className="mt-1 text-[14px] tabular-nums text-[var(--ds-text)]">
                {book.editions
                  .map((e) => `${e.formatLabel}: ${e.isbn ?? (e.isbnStatus === 'reviewed_demo' ? 'Verified' : 'Not recorded')}`)
                  .join(' · ')}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Page count
              </dt>
              <dd className="mt-1 text-[14px] tabular-nums text-[var(--ds-text)]">
                {book.pageCount ? `${book.pageCount} pages` : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Dimensions
              </dt>
              <dd className="mt-1 text-[14px] text-[var(--ds-text)]">{book.dimensions || '—'}</dd>
            </div>
          </dl>

          <div className="border-t border-[var(--ds-border-subtle)] pt-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
              Description
            </div>
            <p className="mt-1.5 text-[14px] leading-relaxed text-[var(--ds-text-secondary)]">
              {book.description || 'No description recorded yet.'}
            </p>
          </div>

          {book.approvedAssets.length > 0 && (
            <div className="border-t border-[var(--ds-border-subtle)] pt-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                Approved production assets
              </div>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {book.approvedAssets.map((asset) => (
                  <div
                    key={asset.id}
                    className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-3 py-2 text-[12px]"
                  >
                    <span className="font-medium text-[var(--ds-text)]">{asset.label}</span>
                    <span className="truncate text-[var(--ds-text-muted)]">{asset.fileName}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Section>

      {/* Section 02 — Editions & Pricing */}
      <Section
        title="02. Editions & Pricing"
        action={
          <Button
            size="sm"
            variant="primary"
            status={pricingStatus}
            successLabel="Saved"
            onClick={handleSavePricing}
          >
            Save pricing
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--ds-border)] text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-slate)]">
                  <th className="py-2.5 pr-4">Edition</th>
                  <th className="py-2.5 px-3">ISBN</th>
                  <th className="py-2.5 px-3">MRP (₹)</th>
                  <th className="py-2.5 px-3">Selling price (₹)</th>
                  <th className="py-2.5 px-3 text-right">Discount</th>
                  <th className="py-2.5 px-3 text-right">Stock</th>
                  <th className="py-2.5 pl-3 text-right">Available</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                {book.editions.map((ed) => {
                  const row = editionState[ed.editionId] ?? {
                    editionId: ed.editionId,
                    mrpPaise: ed.mrpPaise,
                    sellingPricePaise: ed.sellingPricePaise,
                    available: ed.available,
                  };
                  const discount = computeDiscountPercent(row.mrpPaise, row.sellingPricePaise);
                  return (
                    <tr key={ed.editionId}>
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-[var(--ds-text)]">{ed.formatLabel}</div>
                        <div className="text-[11px] text-[var(--ds-text-muted)]">
                          {ed.language} · <span className="tabular-nums">{ed.editionId}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 tabular-nums text-[var(--ds-text-secondary)]">
                        {ed.isbn ?? (ed.isbnStatus === 'reviewed_demo' ? 'Verified' : 'Not recorded')}
                      </td>
                      <td className="py-3 px-3 w-[130px]">
                        <Input
                          aria-label={`${ed.formatLabel} MRP`}
                          type="number"
                          min={0}
                          step="1"
                          value={row.mrpPaise > 0 ? String(row.mrpPaise / 100) : ''}
                          placeholder="0"
                          onChange={(e) => {
                            const rupees = Math.max(0, Number(e.target.value) || 0);
                            setEditionState((prev) => ({
                              ...prev,
                              [ed.editionId]: {
                                ...row,
                                mrpPaise: Math.round(rupees * 100),
                              },
                            }));
                          }}
                        />
                      </td>
                      <td className="py-3 px-3 w-[140px]">
                        <Input
                          aria-label={`${ed.formatLabel} selling price`}
                          type="number"
                          min={0}
                          step="1"
                          value={row.sellingPricePaise > 0 ? String(row.sellingPricePaise / 100) : ''}
                          placeholder="0"
                          onChange={(e) => {
                            const rupees = Math.max(0, Number(e.target.value) || 0);
                            setEditionState((prev) => ({
                              ...prev,
                              [ed.editionId]: {
                                ...row,
                                sellingPricePaise: Math.round(rupees * 100),
                              },
                            }));
                          }}
                        />
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-[var(--ds-text)]">
                        {discount > 0 ? `${discount}%` : '—'}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[var(--ds-text)]">
                        {ed.isPhysical ? (
                          <span>
                            {ed.availableQuantity} avail
                            <span className="block text-[11px] text-[var(--ds-text-muted)]">
                              {ed.physicalStock} physical · {ed.reservedQuantity} res
                            </span>
                          </span>
                        ) : (
                          <span className="text-[var(--ds-text-muted)]">Digital</span>
                        )}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <div className="inline-flex justify-end">
                          <Switch
                            label=""
                            checked={row.available}
                            onCheckedChange={(checked) =>
                              setEditionState((prev) => ({
                                ...prev,
                                [ed.editionId]: { ...row, available: checked },
                              }))
                            }
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--ds-border-subtle)] pt-3 text-[12px] text-[var(--ds-text-muted)]">
            <span className="tabular-nums">
              Lowest listed price:{' '}
              {book.editions.some((e) => e.sellingPricePaise > 0)
                ? formatRupeesFromPaise(
                    Math.min(
                      ...book.editions
                        .filter((e) => e.sellingPricePaise > 0)
                        .map((e) => e.sellingPricePaise),
                    ),
                  )
                : 'Not set'}
            </span>
          </div>
        </div>
      </Section>

      {/* Section 03 — Availability */}
      <Section
        title="03. Availability"
        action={
          <Button
            size="sm"
            variant="primary"
            status={channelSaveStatus}
            successLabel="Saved"
            onClick={handleSaveChannels}
          >
            Save availability
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-4 py-3">
            <span className="text-[13px] font-medium text-[var(--ds-text)]">
              Storefront visibility
            </span>
            <Switch
              label=""
              checked={storefrontVisible}
              onCheckedChange={setStorefrontVisible}
            />
          </div>

          <div className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
            {book.channels.map((ch) => {
              const urlVal = channelUrls[ch.id] ?? '';
              const isLive = channelStatus[ch.id] === 'live' && Boolean(urlVal.trim());
              return (
                <div
                  key={ch.id}
                  className="grid grid-cols-1 items-center gap-3 p-4 md:grid-cols-[180px_1fr_auto]"
                >
                  <div className="space-y-1">
                    <div className="text-[13px] font-semibold text-[var(--ds-text)]">
                      {ch.label}
                    </div>
                    <Status
                      label={isLive ? 'Live' : 'Not listed'}
                      tone={isLive ? 'success' : 'neutral'}
                    />
                  </div>
                  <Input
                    aria-label={`${ch.label} URL`}
                    type="url"
                    placeholder="https://..."
                    value={urlVal}
                    onChange={(e) => {
                      const nextUrl = e.target.value;
                      setChannelUrls((prev) => ({ ...prev, [ch.id]: nextUrl }));
                      if (nextUrl.trim() && book.stage === 'live') {
                        setChannelStatus((prev) => ({ ...prev, [ch.id]: 'live' }));
                      } else if (!nextUrl.trim()) {
                        setChannelStatus((prev) => ({ ...prev, [ch.id]: 'not_listed' }));
                      }
                    }}
                  />
                  <div className="flex items-center justify-end gap-2">
                    {urlVal.trim() && !validateHttpsUrl(urlVal) && (
                      <a
                        href={urlVal.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ds-focusable inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--ds-border)] px-2.5 text-[12px] font-medium text-[var(--ds-navy)] hover:bg-[var(--ds-surface-hover)]"
                      >
                        Open
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Section>

      {/* Archive confirmation dialog */}
      <Dialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title="Archive listing"
        description="Withdrawing removes this book from active storefront listings while preserving sales, royalty statements, orders, and inventory history."
        footer={
          <>
            <Button size="sm" variant="secondary" onClick={() => setArchiveOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={async () => {
                try {
                  await onArchive(archiveReason.trim() || 'Archived by admin');
                  setArchiveOpen(false);
                } catch (error) {
                  setFormError(error instanceof Error ? error.message : 'Archive failed.');
                  setArchiveOpen(false);
                }
              }}
            >
              Archive listing
            </Button>
          </>
        }
      >
        <Input
          label="Reason (optional)"
          placeholder="Discontinued edition, out of print, or withdrawn"
          value={archiveReason}
          onChange={(e) => setArchiveReason(e.target.value)}
        />
      </Dialog>
    </div>
  );
}
