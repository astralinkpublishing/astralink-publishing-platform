import type { AgreementState } from '../agreements/agreementModel.ts';
import { currentAgreement } from '../agreements/agreementModel.ts';
import type { AuthorRef, Edition, Format, Project, ProjectState } from '../projects/projectModel.ts';
import { currentProofs, currentVersion, formats } from '../projects/projectModel.ts';
import type { BookProductionState } from '../projects/bookProductionModel.ts';
import { summarizeDraftParts } from '../projects/bookProductionModel.ts';
import {
  availableStock,
  evidence,
  releaseCatalogue,
  saveCatalogue,
  withdrawCatalogue,
} from './distributionModel.ts';
import type { OpsState } from './distributionModel.ts';

export type CatalogueStage = 'ready_to_list' | 'new_listings' | 'live' | 'archived';

export type DistributionChannelId =
  | 'astralink_bookstore'
  | 'amazon'
  | 'flipkart'
  | 'amazon_kindle'
  | 'google_play_books'
  | 'other';

export interface DistributionChannelRecord {
  id: DistributionChannelId;
  label: string;
  supportedFormats: readonly Format[];
  status: 'live' | 'not_listed' | 'unavailable';
  url: string;
  verifiedAt?: string | null;
}

export interface EditionListingDraft {
  editionId: string;
  mrpPaise: number;
  sellingPricePaise: number;
  available: boolean;
  isbnOverride?: string;
  medusaVariantId?: string;
}

export interface BookListingDraft {
  bookId: string;
  projectId: string;
  subtitle: string;
  description: string;
  categories: string[];
  keywords: string[];
  galleryUrls: string[];
  seoTitle: string;
  seoDescription: string;
  storefrontVisible: boolean;
  shippingWeightGrams: number | null;
  shippingClass: 'standard' | 'express' | 'digital_only';
  publisher: string;
  pageCount: number | null;
  dimensions: string;
  editions: Record<string, EditionListingDraft>;
  channels: Partial<Record<DistributionChannelId, { url: string; status: 'live' | 'not_listed' }>>;
  archived: boolean;
  archivedAt: string | null;
  archivedReason: string;
  publishedLive: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StockAdjustment {
  id: string;
  projectId: string;
  editionId: string;
  delta: number;
  reason: string;
  actor: string;
  at: string;
}

export interface StockMovement {
  id: string;
  projectId: string;
  editionId: string;
  kind: 'print_completed' | 'adjustment' | 'shipment_allocated' | 'reprint_ordered';
  delta: number;
  label: string;
  reference: string;
  at: string;
}

export interface MedusaSyncEvent {
  id: string;
  bookId: string;
  projectId: string;
  editionId: string;
  scope: 'product' | 'variant' | 'pricing' | 'inventory';
  status: 'synced' | 'pending' | 'failed' | 'unconfigured';
  message: string;
  at: string;
}

export interface BooksCatalogueExtensionState {
  drafts: Record<string, BookListingDraft>;
  adjustments: StockAdjustment[];
  medusaEvents: MedusaSyncEvent[];
  lowStockThreshold: number;
}

export interface CatalogueEditionView {
  editionId: string;
  format: Format;
  formatLabel: string;
  language: string;
  isbn: string | null;
  isbnStatus: Edition['isbnStatus'];
  mrpPaise: number;
  sellingPricePaise: number;
  discountPercent: number;
  available: boolean;
  medusaVariantId: string | null;
  isPhysical: boolean;
  physicalStock: number;
  reservedQuantity: number;
  availableQuantity: number;
  evidenceValid: boolean;
}

export interface CatalogueValidationIssue {
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface CatalogueBookRecord {
  bookId: string;
  projectId: string;
  authorId: string;
  authorName: string;
  title: string;
  subtitle: string;
  coverUrl: string | null;
  coverFileName: string | null;
  description: string;
  language: string;
  pageCount: number | null;
  dimensions: string;
  publisher: string;
  completionDate: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  stage: CatalogueStage;
  editions: CatalogueEditionView[];
  categories: string[];
  keywords: string[];
  galleryUrls: string[];
  seoTitle: string;
  seoDescription: string;
  storefrontVisible: boolean;
  shippingWeightGrams: number | null;
  shippingClass: 'standard' | 'express' | 'digital_only';
  channels: DistributionChannelRecord[];
  approvedAssets: Array<{ id: string; label: string; fileName: string; editionId: string | null }>;
  validationIssues: CatalogueValidationIssue[];
  draft: BookListingDraft | null;
  hasPublishedCatalogueEntry: boolean;
  totalPhysicalStock: number;
  totalAvailableStock: number;
}

export interface EditionInventorySnapshot {
  projectId: string;
  bookId: string;
  bookTitle: string;
  authorId: string;
  authorName: string;
  editionId: string;
  format: Exclude<Format, 'ebook'>;
  formatLabel: string;
  language: string;
  isbn: string | null;
  evidenceValid: boolean;
  physicalStock: number;
  reservedQuantity: number;
  availableQuantity: number;
  incomingPrintQuantity: number;
  lowStock: boolean;
  lowStockThreshold: number;
  runsCount: number;
  completedRunsCount: number;
  movements: StockMovement[];
}

export const CATALOGUE_STORAGE_KEY = 'astralink.books.catalogue.ext.v1';

export const DISTRIBUTION_CHANNEL_DEFS: ReadonlyArray<{
  id: DistributionChannelId;
  label: string;
  supportedFormats: readonly Format[];
}> = [
  { id: 'astralink_bookstore', label: 'Astralink Bookstore', supportedFormats: ['paperback', 'hardcover', 'ebook'] },
  { id: 'amazon', label: 'Amazon', supportedFormats: ['paperback', 'hardcover'] },
  { id: 'flipkart', label: 'Flipkart', supportedFormats: ['paperback', 'hardcover'] },
  { id: 'amazon_kindle', label: 'Amazon Kindle', supportedFormats: ['ebook'] },
  { id: 'google_play_books', label: 'Google Play Books', supportedFormats: ['ebook'] },
  { id: 'other', label: 'Other channel', supportedFormats: ['paperback', 'hardcover', 'ebook'] },
];

export function createEmptyCatalogueExtensionState(): BooksCatalogueExtensionState {
  return {
    drafts: {},
    adjustments: [],
    medusaEvents: [],
    lowStockThreshold: 25,
  };
}

export function readCatalogueExtensionState(): BooksCatalogueExtensionState {
  try {
    if (typeof localStorage === 'undefined') return createEmptyCatalogueExtensionState();
    const raw = localStorage.getItem(CATALOGUE_STORAGE_KEY);
    if (!raw) return createEmptyCatalogueExtensionState();
    const parsed = JSON.parse(raw) as Partial<BooksCatalogueExtensionState>;
    return {
      drafts: parsed.drafts && typeof parsed.drafts === 'object' ? parsed.drafts : {},
      adjustments: Array.isArray(parsed.adjustments) ? parsed.adjustments : [],
      medusaEvents: Array.isArray(parsed.medusaEvents) ? parsed.medusaEvents : [],
      lowStockThreshold:
        typeof parsed.lowStockThreshold === 'number' && parsed.lowStockThreshold >= 0
          ? parsed.lowStockThreshold
          : 25,
    };
  } catch {
    return createEmptyCatalogueExtensionState();
  }
}

export function saveCatalogueExtensionState(state: BooksCatalogueExtensionState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CATALOGUE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted preview sessions
  }
}

export function formatRupeesFromPaise(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.max(0, paise) : 0;
  return `₹${(safe / 100).toLocaleString('en-IN', {
    minimumFractionDigits: safe % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function computeDiscountPercent(mrpPaise: number, sellingPricePaise: number): number {
  if (mrpPaise <= 0 || sellingPricePaise <= 0 || sellingPricePaise >= mrpPaise) return 0;
  return Math.round(((mrpPaise - sellingPricePaise) / mrpPaise) * 100);
}

/**
 * Verifies whether a project has genuinely completed Projects production workflow
 * and required final approvals. Incomplete projects are never eligible for Catalogue.
 */
export function isProjectProductionCompleted(
  project: Project,
  productionState?: BookProductionState | null,
): boolean {
  if (!project.bookId?.trim() || project.editions.length === 0) return false;
  if (project.publishedDemo) return true;

  // Check connected publication_readiness milestone
  const milestones = project.milestones;
  if (milestones && !Array.isArray(milestones)) {
    if (milestones.publication_readiness?.state === 'approved') return true;
  } else if (Array.isArray(milestones)) {
    if (milestones.some((m) => m.id === 'publication_readiness' && m.state === 'approved')) {
      return true;
    }
  }

  // Check canonical proof & ISBN evidence gate on at least one edition
  if (project.editions.some((ed) => Boolean(evidence(project, ed.id)))) {
    return true;
  }

  // Check production workspace completion (manuscript + draft parts + approved cover + ISBN recorded)
  if (productionState) {
    const parts = summarizeDraftParts(productionState.draftParts);
    const coverOk = productionState.cover.approvalStatus === 'approved';
    const hasIsbn = project.editions.some((ed) => {
      const rec = productionState.isbnByEdition[ed.id];
      return Boolean(rec && rec.isbnNumber && rec.status === 'isbn_received');
    });
    const manuscriptOk = Boolean(project.finalManuscriptId);
    if (manuscriptOk && parts.allApproved && coverOk && hasIsbn) {
      return true;
    }
  }

  return false;
}

/**
 * Resolves the authoritative ISBN for an edition without ever generating fake placeholder ISBNs.
 */
export function resolveAuthoritativeIsbn(
  project: Project,
  ed: Edition,
  productionState?: BookProductionState | null,
  draft?: BookListingDraft | null,
): string | null {
  const fromProd = productionState?.isbnByEdition?.[ed.id]?.isbnNumber?.trim();
  if (fromProd) return fromProd;
  const fromDraft = draft?.editions?.[ed.id]?.isbnOverride?.trim();
  if (fromDraft) return fromDraft;
  const rawRecord = ed as Edition & { isbn?: string; isbn13?: string };
  if (typeof rawRecord.isbn13 === 'string' && rawRecord.isbn13.trim()) return rawRecord.isbn13.trim();
  if (typeof rawRecord.isbn === 'string' && rawRecord.isbn.trim()) return rawRecord.isbn.trim();
  return null;
}

/**
 * Resolves the original approved cover asset from production state or project versions.
 * Never fabricates stock or placeholder cover images.
 */
export function resolveApprovedCover(
  project: Project,
  productionState?: BookProductionState | null,
): { url: string | null; fileName: string | null } {
  if (productionState?.cover) {
    const selectedId = productionState.cover.approvedSlot ?? productionState.cover.selectedSlot;
    const slot = selectedId ? productionState.cover.samples[selectedId] : null;
    if (slot?.previewUrl) {
      return { url: slot.previewUrl, fileName: slot.fileName || null };
    }
    if (slot?.fileName) {
      return { url: null, fileName: slot.fileName };
    }
  }
  const coverVersions = project.versions.filter(
    (v) => v.kind === 'front_cover' || v.kind === 'print_cover',
  );
  const latestCover = coverVersions.at(-1);
  if (latestCover) {
    return { url: null, fileName: latestCover.name };
  }
  return { url: null, fileName: null };
}

/**
 * Classifies a canonical book into its exact Catalogue stage.
 * Returns null if production is not completed and no existing listing exists.
 */
export function classifyBookCatalogueStage(
  project: Project,
  ops: OpsState,
  draft?: BookListingDraft | null,
  productionState?: BookProductionState | null,
): CatalogueStage | null {
  const opsEntries = ops.catalogue.filter((c) => c.projectId === project.id);

  // 1. Archived / withdrawn takes precedence
  if (
    draft?.archived === true ||
    (opsEntries.length > 0 && opsEntries.every((c) => c.state === 'withdrawn')) ||
    (project.state === 'archived' && !project.publishedDemo)
  ) {
    return 'archived';
  }

  // 2. Live — requires authoritative live publication record
  const hasPublishedOps = opsEntries.some((c) => c.state === 'published_demo');
  if (hasPublishedOps || (project.publishedDemo && !draft?.archived)) {
    return 'live';
  }

  // 3. New Listings — listing preparation has started (draft exists), NOT yet published Live
  const hasDraftOps = opsEntries.some((c) => c.state === 'draft');
  if (hasDraftOps || (draft && !draft.archived && !draft.publishedLive)) {
    return 'new_listings';
  }

  // 4. Ready to List — production completed & verified, awaiting listing preparation
  if (isProjectProductionCompleted(project, productionState)) {
    return 'ready_to_list';
  }

  return null;
}

/**
 * Computes shared physical inventory for a single print edition across Books and Author Copies.
 * eBooks are strictly excluded from physical stock.
 */
export function computeEditionPhysicalInventory(
  project: Project,
  ed: Edition,
  ops: OpsState,
  adjustments: readonly StockAdjustment[],
  authorName: string,
  lowStockThreshold = 25,
  additionalReservedQty = 0,
): EditionInventorySnapshot | null {
  if (ed.format === 'ebook') return null;

  const editionRuns = ops.runs.filter(
    (r) => r.projectId === project.id && r.editionId === ed.id,
  );
  const completedRuns = editionRuns.filter((r) => r.state === 'completed');
  const incomingPrintQuantity = editionRuns
    .filter((r) => r.state !== 'completed')
    .reduce((sum, r) => sum + r.quantity, 0);

  const completedStockGross = completedRuns.reduce((sum, r) => sum + r.quantity, 0);
  const editionAdjustments = adjustments.filter(
    (a) => a.projectId === project.id && a.editionId === ed.id,
  );
  const adjustmentDelta = editionAdjustments.reduce((sum, a) => sum + a.delta, 0);

  const editionShipments = ops.shipments.filter(
    (s) => s.projectId === project.id && s.editionId === ed.id,
  );
  const dispatchedOrDelivered = editionShipments
    .filter((s) => s.state !== 'packed')
    .reduce((sum, s) => sum + s.quantity, 0);
  const packedReserved = editionShipments
    .filter((s) => s.state === 'packed')
    .reduce((sum, s) => sum + s.quantity, 0);

  const physicalStock = Math.max(0, completedStockGross + adjustmentDelta - dispatchedOrDelivered);
  const reservedQuantity = Math.max(0, packedReserved + Math.max(0, additionalReservedQty));
  const availableQuantity = Math.max(0, physicalStock - reservedQuantity);

  const movements: StockMovement[] = [
    ...editionRuns.map((r) => ({
      id: `run:${r.id}`,
      projectId: project.id,
      editionId: ed.id,
      kind: (r.state === 'completed' ? 'print_completed' : 'reprint_ordered') as StockMovement['kind'],
      delta: r.state === 'completed' ? r.quantity : 0,
      label: r.state === 'completed' ? `Print run completed (${r.id})` : `Print run ${r.state.replace(/_/g, ' ')} (${r.id})`,
      reference: r.id,
      at: r.at,
    })),
    ...editionAdjustments.map((a) => ({
      id: `adj:${a.id}`,
      projectId: project.id,
      editionId: ed.id,
      kind: 'adjustment' as const,
      delta: a.delta,
      label: a.reason,
      reference: a.actor,
      at: a.at,
    })),
    ...editionShipments.map((s) => ({
      id: `ship:${s.id}`,
      projectId: project.id,
      editionId: ed.id,
      kind: 'shipment_allocated' as const,
      delta: -s.quantity,
      label: `Author copies ${s.state.replace(/_/g, ' ')} (${s.orderId})`,
      reference: s.tracking || s.id,
      at: s.at,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const runAvailableViaOps = completedRuns.reduce((sum, r) => sum + availableStock(ops, r), 0);
  const reconciledAvailable = Math.max(
    0,
    Math.min(availableQuantity, Math.max(0, runAvailableViaOps + adjustmentDelta - Math.max(0, additionalReservedQty))),
  );

  return {
    projectId: project.id,
    bookId: project.bookId,
    bookTitle: project.title,
    authorId: project.authorId,
    authorName,
    editionId: ed.id,
    format: ed.format,
    formatLabel: formats[ed.format],
    language: ed.language,
    isbn: resolveAuthoritativeIsbn(project, ed),
    evidenceValid: Boolean(evidence(project, ed.id)),
    physicalStock,
    reservedQuantity,
    availableQuantity: reconciledAvailable,
    incomingPrintQuantity,
    lowStock: physicalStock <= lowStockThreshold,
    lowStockThreshold,
    runsCount: editionRuns.length,
    completedRunsCount: completedRuns.length,
    movements,
  };
}

/**
 * Validates and applies a manual stock adjustment, strictly preventing negative stock.
 */
export function recordStockAdjustment(
  ext: BooksCatalogueExtensionState,
  currentPhysicalStock: number,
  input: {
    projectId: string;
    editionId: string;
    delta: number;
    reason: string;
    actor: string;
    at: string;
  },
): BooksCatalogueExtensionState {
  if (!Number.isSafeInteger(input.delta) || input.delta === 0) {
    throw new Error('Enter a non-zero whole number adjustment.');
  }
  const cleanReason = input.reason.trim();
  if (cleanReason.length < 3) {
    throw new Error('Enter a brief reason for this stock adjustment.');
  }
  if (currentPhysicalStock + input.delta < 0) {
    throw new Error(
      `Stock cannot become negative. Current physical stock is ${currentPhysicalStock}.`,
    );
  }
  const id = `ADJ-${String(ext.adjustments.length + 1).padStart(4, '0')}`;
  return {
    ...ext,
    adjustments: [
      {
        id,
        projectId: input.projectId,
        editionId: input.editionId,
        delta: input.delta,
        reason: cleanReason,
        actor: input.actor.trim() || 'Admin',
        at: input.at,
      },
      ...ext.adjustments,
    ],
  };
}

/**
 * Derives all eligible Catalogue books idempotently from canonical Projects, Authors,
 * Agreements, OpsState, and listing drafts — never creating duplicate books or authors.
 */
export function deriveCatalogueBooks(input: {
  projects: ProjectState;
  authors: readonly AuthorRef[];
  ops: OpsState;
  agreements?: AgreementState;
  ext: BooksCatalogueExtensionState;
  productionByProject?: Record<string, BookProductionState | null>;
}): CatalogueBookRecord[] {
  const { projects, authors, ops, agreements = [], ext, productionByProject = {} } = input;
  const seenBookIds = new Set<string>();
  const records: CatalogueBookRecord[] = [];

  for (const project of projects) {
    if (!project.bookId?.trim() || seenBookIds.has(project.bookId)) continue;
    const prod = productionByProject[project.id] ?? null;
    const draft = ext.drafts[project.bookId] ?? null;
    const stage = classifyBookCatalogueStage(project, ops, draft, prod);
    if (!stage) continue;

    seenBookIds.add(project.bookId);

    const author = authors.find((a) => a.id === project.authorId);
    const authorName = author?.name ?? project.authorId;
    const agreement = currentAgreement(agreements, project.id);
    const opsEntries = ops.catalogue.filter((c) => c.projectId === project.id);
    const primaryOps = opsEntries[0] ?? null;

    const cover = resolveApprovedCover(project, prod);
    const description =
      draft?.description?.trim() ||
      primaryOps?.description?.trim() ||
      '';

    const editions: CatalogueEditionView[] = project.editions.map((ed) => {
      const edDraft = draft?.editions?.[ed.id];
      const mrpPaise = edDraft?.mrpPaise ?? 0;
      const sellingPricePaise = edDraft?.sellingPricePaise ?? mrpPaise;
      const inv = computeEditionPhysicalInventory(
        project,
        ed,
        ops,
        ext.adjustments,
        authorName,
        ext.lowStockThreshold,
      );
      return {
        editionId: ed.id,
        format: ed.format,
        formatLabel: formats[ed.format],
        language: ed.language,
        isbn: resolveAuthoritativeIsbn(project, ed, prod, draft),
        isbnStatus: ed.isbnStatus,
        mrpPaise,
        sellingPricePaise,
        discountPercent: computeDiscountPercent(mrpPaise, sellingPricePaise),
        available: edDraft ? edDraft.available : true,
        medusaVariantId: edDraft?.medusaVariantId ?? null,
        isPhysical: ed.format !== 'ebook',
        physicalStock: inv?.physicalStock ?? 0,
        reservedQuantity: inv?.reservedQuantity ?? 0,
        availableQuantity: inv?.availableQuantity ?? 0,
        evidenceValid: Boolean(evidence(project, ed.id)),
      };
    });

    const projectFormats = new Set(editions.map((e) => e.format));
    const prodPlatforms = prod?.publishing?.platformLinks;

    const channels: DistributionChannelRecord[] = DISTRIBUTION_CHANNEL_DEFS.filter((def) =>
      def.supportedFormats.some((fmt) => projectFormats.has(fmt)),
    ).map((def) => {
      const draftCh = draft?.channels?.[def.id];
      let url = draftCh?.url?.trim() ?? '';
      let status: DistributionChannelRecord['status'] = draftCh?.status ?? 'not_listed';

      // Inherit verified URLs from OpsState or BookProduction publishing platformLinks
      if (!url && def.id === 'astralink_bookstore') {
        url = primaryOps?.purchaseUrl?.trim() || '';
        if (stage === 'live' && url) status = 'live';
      } else if (!url && def.id === 'amazon') {
        url = prodPlatforms?.amazon?.url?.trim() || '';
        if (prodPlatforms?.amazon?.status === 'live' && url) status = 'live';
      } else if (!url && def.id === 'flipkart') {
        url = prodPlatforms?.flipkart?.url?.trim() || '';
        if (prodPlatforms?.flipkart?.status === 'live' && url) status = 'live';
      } else if (!url && def.id === 'amazon_kindle') {
        url = prodPlatforms?.kindle_kdp?.url?.trim() || '';
        if (prodPlatforms?.kindle_kdp?.status === 'live' && url) status = 'live';
      } else if (!url && def.id === 'google_play_books') {
        url = prodPlatforms?.google_play_books?.url?.trim() || '';
        if (prodPlatforms?.google_play_books?.status === 'live' && url) status = 'live';
      }

      if (stage !== 'live' && status === 'live') {
        status = 'not_listed';
      }
      if (status === 'live' && !url) {
        status = 'not_listed';
      }

      return {
        id: def.id,
        label: def.label,
        supportedFormats: def.supportedFormats,
        status,
        url,
      };
    });

    const approvedAssets: CatalogueBookRecord['approvedAssets'] = [];
    const proofs = currentProofs(project);
    const finalMs = currentVersion(project, 'manuscript', null);
    if (finalMs && project.finalManuscriptId === finalMs.id) {
      approvedAssets.push({
        id: finalMs.id,
        label: 'Final manuscript',
        fileName: finalMs.name,
        editionId: null,
      });
    }
    for (const v of project.versions) {
      if (v.kind === 'manuscript') continue;
      if (
        project.publishedDemo ||
        proofs.some((pr) => pr.versionId === v.id && pr.state === 'approved_demo')
      ) {
        approvedAssets.push({
          id: v.id,
          label: v.kind.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()),
          fileName: v.name,
          editionId: v.editionId,
        });
      }
    }

    // Actionable metadata validation — never fabricates missing fields
    const validationIssues: CatalogueValidationIssue[] = [];
    if (!cover.url && !cover.fileName) {
      validationIssues.push({
        field: 'cover',
        message: 'Approved cover asset is missing from Projects.',
        severity: 'warning',
      });
    }
    if (!description) {
      validationIssues.push({
        field: 'description',
        message: 'Book description is required before publishing.',
        severity: 'error',
      });
    }
    for (const ed of editions) {
      if (!ed.isbn && ed.isbnStatus !== 'reviewed_demo') {
        validationIssues.push({
          field: `isbn:${ed.editionId}`,
          message: `ISBN not recorded for ${ed.formatLabel} (${ed.language}).`,
          severity: 'error',
        });
      }
      if (ed.available && ed.sellingPricePaise <= 0) {
        validationIssues.push({
          field: `price:${ed.editionId}`,
          message: `Set selling price for ${ed.formatLabel} before publishing.`,
          severity: 'error',
        });
      }
      if (ed.mrpPaise > 0 && ed.sellingPricePaise > ed.mrpPaise) {
        validationIssues.push({
          field: `discount:${ed.editionId}`,
          message: `Selling price exceeds MRP for ${ed.formatLabel}.`,
          severity: 'error',
        });
      }
    }

    const latestVersionAt = project.versions.at(-1)?.at ?? null;
    const completionDate =
      prod?.updatedAt ??
      agreement?.execution?.authorSignedAt ??
      latestVersionAt ??
      null;

    const totalPhysicalStock = editions.reduce((sum, e) => sum + (e.isPhysical ? e.physicalStock : 0), 0);
    const totalAvailableStock = editions.reduce(
      (sum, e) => sum + (e.isPhysical ? e.availableQuantity : 0),
      0,
    );

    records.push({
      bookId: project.bookId,
      projectId: project.id,
      authorId: project.authorId,
      authorName,
      title: project.title,
      subtitle: draft?.subtitle ?? '',
      coverUrl: cover.url,
      coverFileName: cover.fileName,
      description,
      language: editions[0]?.language ?? 'English',
      pageCount: draft?.pageCount ?? null,
      dimensions: draft?.dimensions ?? '',
      publisher: draft?.publisher || 'Astralink Publishing',
      completionDate,
      publishedAt:
        draft?.publishedAt ??
        opsEntries.find((c) => c.state === 'published_demo')?.at ??
        (project.publishedDemo ? latestVersionAt : null),
      archivedAt:
        draft?.archivedAt ??
        opsEntries.find((c) => c.state === 'withdrawn')?.at ??
        null,
      stage,
      editions,
      categories: draft?.categories ?? [],
      keywords: draft?.keywords ?? [],
      galleryUrls: draft?.galleryUrls ?? [],
      seoTitle: draft?.seoTitle || project.title,
      seoDescription: draft?.seoDescription || description.slice(0, 160),
      storefrontVisible: draft?.storefrontVisible ?? true,
      shippingWeightGrams: draft?.shippingWeightGrams ?? null,
      shippingClass:
        draft?.shippingClass ??
        (editions.every((e) => !e.isPhysical) ? 'digital_only' : 'standard'),
      channels,
      approvedAssets,
      validationIssues,
      draft,
      hasPublishedCatalogueEntry: opsEntries.some((c) => c.state === 'published_demo'),
      totalPhysicalStock,
      totalAvailableStock,
    });
  }

  return records;
}

/**
 * Creates or resumes a listing draft for a canonical book without duplicating its Book ID.
 * Moves a Ready to List book into New Listings.
 */
export function prepareListingDraft(
  ext: BooksCatalogueExtensionState,
  book: CatalogueBookRecord,
  at: string,
): { ext: BooksCatalogueExtensionState; draft: BookListingDraft } {
  const existing = ext.drafts[book.bookId];
  if (existing && !existing.archived) {
    return { ext, draft: existing };
  }

  const editionsMap: Record<string, EditionListingDraft> = {};
  for (const ed of book.editions) {
    editionsMap[ed.editionId] = {
      editionId: ed.editionId,
      mrpPaise: existing?.editions?.[ed.editionId]?.mrpPaise ?? ed.mrpPaise,
      sellingPricePaise: existing?.editions?.[ed.editionId]?.sellingPricePaise ?? ed.sellingPricePaise,
      available: existing?.editions?.[ed.editionId]?.available ?? true,
      isbnOverride: existing?.editions?.[ed.editionId]?.isbnOverride ?? ed.isbn ?? undefined,
      medusaVariantId: existing?.editions?.[ed.editionId]?.medusaVariantId ?? undefined,
    };
  }

  const draft: BookListingDraft = {
    bookId: book.bookId,
    projectId: book.projectId,
    subtitle: existing?.subtitle ?? book.subtitle,
    description: existing?.description ?? book.description,
    categories: existing?.categories ?? [],
    keywords: existing?.keywords ?? [],
    galleryUrls: existing?.galleryUrls ?? [],
    seoTitle: existing?.seoTitle ?? book.title,
    seoDescription: existing?.seoDescription ?? '',
    storefrontVisible: existing?.storefrontVisible ?? true,
    shippingWeightGrams: existing?.shippingWeightGrams ?? null,
    shippingClass: book.editions.every((e) => !e.isPhysical) ? 'digital_only' : 'standard',
    publisher: existing?.publisher ?? book.publisher,
    pageCount: existing?.pageCount ?? book.pageCount,
    dimensions: existing?.dimensions ?? book.dimensions,
    editions: editionsMap,
    channels: existing?.channels ?? {},
    archived: false,
    archivedAt: null,
    archivedReason: '',
    publishedLive: false,
    publishedAt: null,
    createdAt: existing?.createdAt ?? at,
    updatedAt: at,
  };

  return {
    ext: {
      ...ext,
      drafts: {
        ...ext.drafts,
        [book.bookId]: draft,
      },
    },
    draft,
  };
}

export function saveListingDraftChanges(
  ext: BooksCatalogueExtensionState,
  draft: BookListingDraft,
  at: string,
): BooksCatalogueExtensionState {
  const updated: BookListingDraft = {
    ...draft,
    updatedAt: at,
  };
  return {
    ...ext,
    drafts: {
      ...ext.drafts,
      [draft.bookId]: updated,
    },
  };
}

export function validateDraftForPublish(
  book: CatalogueBookRecord,
  draft: BookListingDraft,
): CatalogueValidationIssue[] {
  const issues: CatalogueValidationIssue[] = [];
  if (!draft.description.trim()) {
    issues.push({
      field: 'description',
      message: 'Enter a book description before publishing.',
      severity: 'error',
    });
  }
  const activeEditions = book.editions.filter((ed) => draft.editions[ed.editionId]?.available !== false);
  if (activeEditions.length === 0) {
    issues.push({
      field: 'editions',
      message: 'Enable at least one edition before publishing.',
      severity: 'error',
    });
  }
  for (const ed of activeEditions) {
    const edDraft = draft.editions[ed.editionId];
    const mrp = edDraft?.mrpPaise ?? 0;
    const selling = edDraft?.sellingPricePaise ?? 0;
    if (selling <= 0) {
      issues.push({
        field: `price:${ed.editionId}`,
        message: `Set a selling price for ${ed.formatLabel}.`,
        severity: 'error',
      });
    }
    if (mrp > 0 && selling > mrp) {
      issues.push({
        field: `discount:${ed.editionId}`,
        message: `Selling price cannot exceed MRP for ${ed.formatLabel}.`,
        severity: 'error',
      });
    }
    if (!ed.evidenceValid) {
      issues.push({
        field: `evidence:${ed.editionId}`,
        message: `${ed.formatLabel} requires verified proofs and ISBN before publishing.`,
        severity: 'error',
      });
    }
  }
  return issues;
}

/**
 * Publishes an eligible listing draft into OpsState.catalogue (for preview/verified release)
 * while updating the canonical draft record without creating duplicate book entries.
 */
export function publishListingDraftToOps(input: {
  ops: OpsState;
  ext: BooksCatalogueExtensionState;
  project: Project;
  author: AuthorRef;
  book: CatalogueBookRecord;
  draft: BookListingDraft;
  at: string;
}): { ops: OpsState; ext: BooksCatalogueExtensionState } {
  const { project, author, book, draft, at } = input;
  const errors = validateDraftForPublish(book, draft).filter((i) => i.severity === 'error');
  if (errors.length > 0) {
    throw new Error(errors[0].message);
  }

  let nextOps = input.ops;
  const purchaseUrl = draft.channels.astralink_bookstore?.url?.trim() || '';

  for (const ed of book.editions) {
    const edDraft = draft.editions[ed.editionId];
    if (edDraft && !edDraft.available) continue;
    nextOps = saveCatalogue(
      nextOps,
      project,
      author,
      ed.editionId,
      draft.description.trim(),
      purchaseUrl,
      at,
    );
    nextOps = releaseCatalogue(nextOps, project, ed.editionId, true, at);
  }

  const nextDraft: BookListingDraft = {
    ...draft,
    archived: false,
    archivedAt: null,
    publishedLive: true,
    publishedAt: at,
    updatedAt: at,
  };

  return {
    ops: nextOps,
    ext: {
      ...input.ext,
      drafts: {
        ...input.ext.drafts,
        [book.bookId]: nextDraft,
      },
    },
  };
}

/**
 * Archives a book listing without deleting historical sales, royalties, orders, or inventory records.
 */
export function archiveBookListing(input: {
  ops: OpsState;
  ext: BooksCatalogueExtensionState;
  project: Project;
  book: CatalogueBookRecord;
  reason: string;
  at: string;
}): { ops: OpsState; ext: BooksCatalogueExtensionState } {
  let nextOps = input.ops;
  for (const ed of input.project.editions) {
    if (nextOps.catalogue.some((c) => c.projectId === input.project.id && c.editionId === ed.id)) {
      nextOps = withdrawCatalogue(nextOps, input.project, ed.id, input.at);
    }
  }
  const { ext: preparedExt, draft } = prepareListingDraft(input.ext, input.book, input.at);
  const archivedDraft: BookListingDraft = {
    ...draft,
    archived: true,
    archivedAt: input.at,
    archivedReason: input.reason.trim(),
    publishedLive: false,
    updatedAt: input.at,
  };
  return {
    ops: nextOps,
    ext: {
      ...preparedExt,
      drafts: {
        ...preparedExt.drafts,
        [input.book.bookId]: archivedDraft,
      },
    },
  };
}

/**
 * Restores an archived listing back into New Listings for review before re-publishing.
 */
export function restoreArchivedListing(input: {
  ops: OpsState;
  ext: BooksCatalogueExtensionState;
  project: Project;
  book: CatalogueBookRecord;
  at: string;
}): { ops: OpsState; ext: BooksCatalogueExtensionState } {
  const existing = input.ext.drafts[input.book.bookId];
  const nextOps: OpsState = {
    ...input.ops,
    catalogue: input.ops.catalogue.map((c) =>
      c.projectId === input.project.id && c.state === 'withdrawn'
        ? { ...c, state: 'draft' as const, at: input.at }
        : c,
    ),
  };
  const { ext: preparedExt, draft } = prepareListingDraft(input.ext, input.book, input.at);
  const restored: BookListingDraft = {
    ...(existing ?? draft),
    archived: false,
    archivedAt: null,
    archivedReason: '',
    publishedLive: false,
    updatedAt: input.at,
  };
  return {
    ops: nextOps,
    ext: {
      ...preparedExt,
      drafts: {
        ...preparedExt.drafts,
        [input.book.bookId]: restored,
      },
    },
  };
}
