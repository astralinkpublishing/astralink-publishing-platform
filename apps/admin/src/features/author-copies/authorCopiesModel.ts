import type { AgreementState } from '../agreements/agreementModel.ts';
import { currentAgreement, resolveTerms } from '../agreements/agreementModel.ts';
import type { AuthorRef, Project, ProjectState } from '../projects/projectModel.ts';
import { formats } from '../projects/projectModel.ts';
import type { CommercialState } from '../commercial/types.ts';
import type { OpsState, Shipment } from '../books/distributionModel.ts';
import { addIncluded, copyOrders, orderProgress } from '../books/distributionModel.ts';
import type {
  BooksCatalogueExtensionState,
  EditionInventorySnapshot,
} from '../books/catalogueModel.ts';
import { computeEditionPhysicalInventory } from '../books/catalogueModel.ts';
import type { SegmentedProgressStage } from '../../design-system';

export type AuthorCopySubmenu = 'entitlements' | 'orders' | 'fulfilment';

export type FulfilmentStageId =
  | 'order_confirmed'
  | 'printing_or_allocation'
  | 'quality_checked'
  | 'packed'
  | 'dispatched'
  | 'delivered';

export const AUTHOR_COPY_FULFILMENT_STAGES: ReadonlyArray<{
  id: FulfilmentStageId;
  label: string;
}> = [
  { id: 'order_confirmed', label: 'Order confirmed' },
  { id: 'printing_or_allocation', label: 'Printing or stock allocation' },
  { id: 'quality_checked', label: 'Quality checked' },
  { id: 'packed', label: 'Packed' },
  { id: 'dispatched', label: 'Dispatched' },
  { id: 'delivered', label: 'Delivered' },
];

export interface AuthorCopyEntitlementRecord {
  id: string;
  authorId: string;
  authorName: string;
  projectId: string;
  bookId: string;
  bookTitle: string;
  editionId: string;
  editionLabel: string;
  agreementId: string | null;
  agreementSignedAt: string | null;
  /** Signed complimentary count from executed agreement (immutable here). */
  includedCopies: number;
  allocatedCopies: number;
  dispatchedCopies: number;
  deliveredCopies: number;
  remainingCopies: number;
  /** Authorized author-specific additional copy pricing (INR paise). */
  unitPricePaise: number | null;
  deliveryChargePaise: number | null;
  pricingId: string | null;
  pricingConfigured: boolean;
  pricingNotes: string;
  opsIncludedId: string | null;
}

export interface UnifiedAuthorCopyOrder {
  id: string;
  kind: 'complimentary' | 'paid';
  source: 'agreement_entitlement' | 'author_portal' | 'admin_offline';
  authorId: string;
  authorName: string;
  projectId: string;
  bookId: string;
  bookTitle: string;
  editionId: string;
  editionLabel: string;
  quantity: number;
  deliveryAddress: string;
  unitPricePaise: number;
  deliveryChargePaise: number;
  totalPayablePaise: number;
  paymentStatus: 'complimentary' | 'paid' | 'pending_payment' | 'cancelled';
  invoiceRef: string | null;
  invoiceStatus: string;
  createdAt: string;
  updatedAt: string;
  paymentReady: boolean;
  allocated: number;
  dispatched: number;
  delivered: number;
  remaining: number;
  shipments: Shipment[];
}

export interface AuthorCopyFulfilmentRecord {
  order: UnifiedAuthorCopyOrder;
  inventory: EditionInventorySnapshot | null;
  canSkipPrinting: boolean;
  fulfilmentPath: 'stock_allocation' | 'print_run';
  currentStageId: FulfilmentStageId;
  currentStageLabel: string;
  stages: SegmentedProgressStage[];
  activePrintRunId: string | null;
  activePrintRunState: string | null;
  completedRunIdsWithStock: Array<{ runId: string; available: number }>;
  history: Array<{ id: string; label: string; detail: string; at: string }>;
}

/**
 * Derives canonical complimentary author copy entitlements from executed agreements,
 * OpsState.included allocations, and Commercial author-copy pricing — strictly deduplicated
 * by (projectId, editionId).
 */
export function deriveAuthorCopyEntitlements(input: {
  projects: ProjectState;
  authors: readonly AuthorRef[];
  agreements: AgreementState;
  ops: OpsState;
  commercial: CommercialState;
}): AuthorCopyEntitlementRecord[] {
  const { projects, authors, agreements, ops, commercial } = input;
  const rows: AuthorCopyEntitlementRecord[] = [];
  const seenKey = new Set<string>();

  for (const project of projects) {
    const printEditions = project.editions.filter((e) => e.format !== 'ebook');
    if (printEditions.length === 0) continue;

    const agreement = currentAgreement(agreements, project.id);
    const isExecuted = agreement?.status === 'signed_and_executed';
    const terms = agreement ? resolveTerms(agreement) : null;
    const agreedCopies = isExecuted ? Math.max(0, terms?.authorCopiesIncluded ?? 0) : 0;

    const author = authors.find((a) => a.id === project.authorId);
    const authorName = author?.name ?? project.authorId;

    const projectIncluded = ops.included.filter((i) => i.projectId === project.id);
    const projectPricing = commercial.copyPricing.filter((p) => p.projectId === project.id);

    for (let idx = 0; idx < printEditions.length; idx++) {
      const ed = printEditions[idx];
      const key = `${project.id}:${ed.id}`;
      if (seenKey.has(key)) continue;

      const opsInc = projectIncluded.find((i) => i.editionId === ed.id) ?? null;
      const pricing =
        projectPricing.find((p) => p.editionId === ed.id) ??
        (idx === 0 ? projectPricing[0] : undefined) ??
        null;

      // Primary print edition carries the agreement's complimentary entitlement if executed
      const signedEntitlement = idx === 0 ? agreedCopies : 0;
      const includedCopies =
        signedEntitlement > 0
          ? signedEntitlement
          : opsInc?.quantity ?? pricing?.complimentaryIncluded ?? 0;

      // Include row if agreement is executed with complimentary copies, an ops entitlement exists, or author-copy pricing is configured
      if (!isExecuted && !opsInc && !pricing) continue;
      seenKey.add(key);

      const relatedShipments = opsInc
        ? ops.shipments.filter((s) => s.orderId === opsInc.id)
        : [];
      const allocatedCopies = relatedShipments.reduce((sum, s) => sum + s.quantity, 0);
      const dispatchedCopies = relatedShipments
        .filter((s) => s.state !== 'packed')
        .reduce((sum, s) => sum + s.quantity, 0);
      const deliveredCopies = relatedShipments
        .filter((s) => s.state === 'delivered')
        .reduce((sum, s) => sum + s.quantity, 0);
      const remainingCopies = Math.max(0, includedCopies - allocatedCopies);

      const effectiveUnitInr = pricing
        ? pricing.authorOverridePriceInr ?? pricing.authorUnitPriceInr
        : null;

      rows.push({
        id: opsInc?.id ?? `ENT-${project.id}-${ed.id}`,
        authorId: project.authorId,
        authorName,
        projectId: project.id,
        bookId: project.bookId,
        bookTitle: project.title,
        editionId: ed.id,
        editionLabel: `${formats[ed.format]} · ${ed.language}`,
        agreementId: agreement?.id ?? null,
        agreementSignedAt: agreement?.execution?.authorSignedAt ?? null,
        includedCopies,
        allocatedCopies,
        dispatchedCopies,
        deliveredCopies,
        remainingCopies,
        unitPricePaise: effectiveUnitInr !== null ? Math.round(effectiveUnitInr * 100) : null,
        deliveryChargePaise: null,
        pricingId: pricing?.id ?? null,
        pricingConfigured: Boolean(pricing),
        pricingNotes: pricing?.shippingPolicy ?? '',
        opsIncludedId: opsInc?.id ?? null,
      });
    }
  }

  return rows;
}

/**
 * Ensures an executed agreement's complimentary entitlement has a corresponding OpsState.included
 * record so fulfilment can allocate stock and track shipments without duplicating entitlements.
 */
export function ensureEntitlementOpsOrder(
  ops: OpsState,
  project: Project,
  entitlement: AuthorCopyEntitlementRecord,
): { ops: OpsState; orderId: string } {
  const existing = ops.included.find(
    (i) => i.projectId === project.id && i.editionId === entitlement.editionId,
  );
  if (existing) {
    return { ops, orderId: existing.id };
  }
  const ref = entitlement.agreementId
    ? `Executed agreement ${entitlement.agreementId}`
    : `Entitlement ${entitlement.id}`;
  const nextOps = addIncluded(
    ops,
    project,
    entitlement.editionId,
    Math.max(1, entitlement.includedCopies),
    ref,
  );
  const created = nextOps.included[nextOps.included.length - 1];
  return { ops: nextOps, orderId: created.id };
}

/**
 * Derives the unified Author Copies order directory (both complimentary and paid orders),
 * combining canonical OpsState.included entitlements and Commercial author-copy orders.
 */
export function deriveAuthorCopyOrders(input: {
  projects: ProjectState;
  authors: readonly AuthorRef[];
  agreements: AgreementState;
  ops: OpsState;
  commercial: CommercialState;
}): UnifiedAuthorCopyOrder[] {
  const { projects, authors, agreements, ops, commercial } = input;
  const orders: UnifiedAuthorCopyOrder[] = [];
  const seenIds = new Set<string>();

  const entitlements = deriveAuthorCopyEntitlements({
    projects,
    authors,
    agreements,
    ops,
    commercial,
  });

  // 1. Complimentary entitlement orders (from OpsState.included or executed agreements with >0 included copies)
  const opsOrderMap = new Map(
    copyOrders(ops, { invoices: [], entries: [] }).map((o) => [o.id, o]),
  );

  for (const ent of entitlements) {
    if (ent.includedCopies <= 0) continue;
    const orderId = ent.opsIncludedId ?? ent.id;
    if (seenIds.has(orderId)) continue;
    seenIds.add(orderId);

    const opsOrder = ent.opsIncludedId ? opsOrderMap.get(ent.opsIncludedId) : undefined;
    const prog = opsOrder
      ? orderProgress(ops, opsOrder)
      : {
          allocated: ent.allocatedCopies,
          dispatched: ent.dispatchedCopies,
          delivered: ent.deliveredCopies,
          remaining: ent.remainingCopies,
        };
    const shipments = ops.shipments.filter((s) => s.orderId === orderId);

    orders.push({
      id: orderId,
      kind: 'complimentary',
      source: 'agreement_entitlement',
      authorId: ent.authorId,
      authorName: ent.authorName,
      projectId: ent.projectId,
      bookId: ent.bookId,
      bookTitle: ent.bookTitle,
      editionId: ent.editionId,
      editionLabel: ent.editionLabel,
      quantity: ent.includedCopies,
      deliveryAddress: '',
      unitPricePaise: 0,
      deliveryChargePaise: 0,
      totalPayablePaise: 0,
      paymentStatus: 'complimentary',
      invoiceRef: ent.agreementId,
      invoiceStatus: ent.agreementId ? 'Included in agreement' : 'Complimentary',
      createdAt: ent.agreementSignedAt ?? '',
      updatedAt: shipments.at(-1)?.at ?? ent.agreementSignedAt ?? '',
      paymentReady: true,
      allocated: prog.allocated,
      dispatched: prog.dispatched,
      delivered: prog.delivered,
      remaining: Math.max(0, prog.remaining),
      shipments,
    });
  }

  // 2. Paid author-copy orders from Commercial (Zoho Books / Payments / Offline / Author Portal)
  for (const co of commercial.copyOrders) {
    if (seenIds.has(co.id)) continue;
    seenIds.add(co.id);

    const project = projects.find((p) => p.id === co.projectId);
    const author = authors.find((a) => a.id === co.authorId);
    const ed =
      project?.editions.find((e) => e.id === co.editionId) ??
      project?.editions.find((e) => e.format !== 'ebook');

    const shipments = ops.shipments.filter((s) => s.orderId === co.id);
    const allocated = shipments.reduce((sum, s) => sum + s.quantity, 0);
    const dispatched = shipments
      .filter((s) => s.state !== 'packed')
      .reduce((sum, s) => sum + s.quantity, 0);
    const delivered = shipments
      .filter((s) => s.state === 'delivered')
      .reduce((sum, s) => sum + s.quantity, 0);

    const isComplimentaryOnly = co.paidQuantity === 0 && co.complimentaryQuantity > 0;
    const isPaid =
      isComplimentaryOnly ||
      co.paymentStatus === 'recorded' ||
      co.paymentStatus === 'verified' ||
      co.paymentStatus === 'not_applicable' ||
      co.status === 'confirmed' ||
      co.status === 'printing_or_allocation' ||
      co.status === 'packed' ||
      co.status === 'dispatched' ||
      co.status === 'delivered';

    const paymentStatus: UnifiedAuthorCopyOrder['paymentStatus'] =
      co.status === 'cancelled' || co.status === 'refunded'
        ? 'cancelled'
        : isComplimentaryOnly
          ? 'complimentary'
          : isPaid
            ? 'paid'
            : 'pending_payment';

    const lastHistoryNote = co.history.at(-1)?.note ?? '';
    const updatedAt = shipments.at(-1)?.at ?? co.history.at(-1)?.at ?? co.createdAt;

    orders.push({
      id: co.id,
      kind: isComplimentaryOnly ? 'complimentary' : 'paid',
      source: lastHistoryNote.toLowerCase().includes('portal')
        ? 'author_portal'
        : 'admin_offline',
      authorId: co.authorId,
      authorName: author?.name ?? co.authorId,
      projectId: co.projectId,
      bookId: project?.bookId ?? co.bookId ?? co.projectId,
      bookTitle: project?.title ?? co.projectId,
      editionId: ed?.id ?? co.editionId,
      editionLabel: ed ? `${formats[ed.format]} · ${ed.language}` : co.editionId,
      quantity: co.totalQuantity,
      deliveryAddress: co.deliveryAddress,
      unitPricePaise: Math.round(co.approvedUnitPriceInr * 100),
      deliveryChargePaise: Math.round(co.shippingInr * 100),
      totalPayablePaise: Math.round(co.finalTotalInr * 100),
      paymentStatus,
      invoiceRef: co.invoiceRef || null,
      invoiceStatus:
        co.status === 'cancelled'
          ? 'Cancelled'
          : isPaid
            ? 'Paid'
            : co.invoiceRef
              ? 'Invoice issued'
              : 'Payment pending',
      createdAt: co.createdAt,
      updatedAt,
      paymentReady: isPaid,
      allocated,
      dispatched,
      delivered,
      remaining: Math.max(0, co.totalQuantity - allocated),
      shipments,
    });
  }

  return orders.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
}

/**
 * Computes the 6-stage Fulfilment state for every active Author Copies order using shared inventory.
 * Automatically skips printing when verified available stock suffices for the remaining order.
 */
export function deriveAuthorCopyFulfilment(input: {
  projects: ProjectState;
  authors: readonly AuthorRef[];
  agreements: AgreementState;
  ops: OpsState;
  commercial: CommercialState;
  ext: BooksCatalogueExtensionState;
}): AuthorCopyFulfilmentRecord[] {
  const { projects, authors, agreements, ops, commercial, ext } = input;
  const orders = deriveAuthorCopyOrders({ projects, authors, agreements, ops, commercial }).filter(
    (o) => o.paymentStatus !== 'cancelled',
  );

  return orders.map((order) => {
    const project = projects.find((p) => p.id === order.projectId);
    const ed = project?.editions.find((e) => e.id === order.editionId);
    const inventory =
      project && ed
        ? computeEditionPhysicalInventory(
            project,
            ed,
            ops,
            ext.adjustments,
            order.authorName,
            ext.lowStockThreshold,
          )
        : null;

    const editionRuns = ops.runs.filter(
      (r) => r.projectId === order.projectId && r.editionId === order.editionId,
    );
    const completedRunIdsWithStock = editionRuns
      .filter((r) => r.state === 'completed')
      .map((r) => {
        const used = ops.shipments
          .filter((s) => s.runId === r.id)
          .reduce((sum, s) => sum + s.quantity, 0);
        return { runId: r.id, available: Math.max(0, r.quantity - used) };
      })
      .filter((r) => r.available > 0);

    const activeRun =
      editionRuns.find((r) => r.state !== 'completed') ??
      editionRuns.find((r) => r.state === 'completed') ??
      null;

    const availableQty = inventory?.availableQuantity ?? 0;
    const canSkipPrinting = order.remaining > 0 && availableQty >= order.remaining;
    const fulfilmentPath: AuthorCopyFulfilmentRecord['fulfilmentPath'] =
      canSkipPrinting || (order.allocated > 0 && completedRunIdsWithStock.length > 0)
        ? 'stock_allocation'
        : 'print_run';

    // Determine exact progress across the 6 stages
    const isConfirmed = order.paymentReady;
    const isDelivered = order.delivered >= order.quantity && order.quantity > 0;
    const isDispatched = order.dispatched >= order.quantity && order.quantity > 0;
    const isPacked = order.allocated >= order.quantity && order.quantity > 0;
    const hasCompletedStock = availableQty >= order.remaining || order.allocated > 0;
    const qualityChecked =
      isPacked ||
      isDispatched ||
      isDelivered ||
      hasCompletedStock ||
      activeRun?.state === 'completed';
    const printingOrAllocated =
      qualityChecked ||
      canSkipPrinting ||
      activeRun?.state === 'in_production' ||
      activeRun?.state === 'inspection' ||
      activeRun?.state === 'ordered';

    let currentStageId: FulfilmentStageId = 'order_confirmed';
    if (isDelivered) currentStageId = 'delivered';
    else if (isDispatched || order.dispatched > 0) currentStageId = 'dispatched';
    else if (isPacked || order.allocated > 0) currentStageId = 'packed';
    else if (qualityChecked) currentStageId = 'packed';
    else if (printingOrAllocated && isConfirmed) currentStageId = 'quality_checked';
    else if (isConfirmed) currentStageId = 'printing_or_allocation';

    const stages: SegmentedProgressStage[] = AUTHOR_COPY_FULFILMENT_STAGES.map((stage) => {
      let state: SegmentedProgressStage['state'] = 'pending';
      if (stage.id === 'order_confirmed') {
        state = isConfirmed ? 'done' : 'attention';
      } else if (stage.id === 'printing_or_allocation') {
        if (!isConfirmed) state = 'pending';
        else if (hasCompletedStock || isPacked || isDispatched || isDelivered) state = 'done';
        else if (activeRun) state = 'current';
        else state = 'current';
      } else if (stage.id === 'quality_checked') {
        if (!isConfirmed) state = 'pending';
        else if (qualityChecked) state = 'done';
        else if (activeRun?.state === 'inspection') state = 'current';
        else state = 'pending';
      } else if (stage.id === 'packed') {
        if (!isConfirmed) state = 'pending';
        else if (isPacked || isDispatched || isDelivered) state = 'done';
        else if (order.allocated > 0 || qualityChecked) state = 'current';
        else state = 'pending';
      } else if (stage.id === 'dispatched') {
        if (!isConfirmed) state = 'pending';
        else if (isDispatched || isDelivered) state = 'done';
        else if (order.dispatched > 0 || isPacked) state = 'current';
        else state = 'pending';
      } else if (stage.id === 'delivered') {
        if (isDelivered) state = 'done';
        else if (order.dispatched > 0) state = 'current';
        else state = 'pending';
      }
      return { id: stage.id, label: stage.label, state };
    });

    const currentStageLabel =
      AUTHOR_COPY_FULFILMENT_STAGES.find((s) => s.id === currentStageId)?.label ??
      'Order confirmed';

    const history: AuthorCopyFulfilmentRecord['history'] = [
      ...(order.createdAt
        ? [
            {
              id: `ord:${order.id}`,
              label: order.kind === 'complimentary' ? 'Complimentary entitlement confirmed' : 'Author copy order recorded',
              detail: `${order.quantity} copies · ${order.editionLabel}`,
              at: order.createdAt,
            },
          ]
        : []),
      ...order.shipments.map((s) => ({
        id: `ship:${s.id}`,
        label:
          s.state === 'delivered'
            ? 'Shipment delivered'
            : s.state === 'in_transit'
              ? 'Shipment in transit'
              : s.state === 'shipped'
                ? 'Shipment dispatched'
                : 'Copies packed',
        detail: `${s.quantity} copies${s.courier ? ` · ${s.courier}` : ''}${s.tracking ? ` · ${s.tracking}` : ''}`,
        at: s.at,
      })),
    ].sort((a, b) => b.at.localeCompare(a.at));

    return {
      order,
      inventory,
      canSkipPrinting,
      fulfilmentPath,
      currentStageId,
      currentStageLabel,
      stages,
      activePrintRunId: activeRun?.id ?? null,
      activePrintRunState: activeRun?.state ?? null,
      completedRunIdsWithStock,
      history,
    };
  });
}

/**
 * Author-scoped view of Author Copies for the Author Portal.
 * Strictly enforces author ownership (`authorId === author.id`) and strips staff-only notes.
 */
export function scopeAuthorCopiesForPortal(input: {
  authorId: string;
  projects: ProjectState;
  authors: readonly AuthorRef[];
  agreements: AgreementState;
  ops: OpsState;
  commercial: CommercialState;
  ext: BooksCatalogueExtensionState;
}) {
  const ownedProjects = input.projects.filter((p) => p.authorId === input.authorId);
  const ownedAgreements = input.agreements.filter((a) => a.authorId === input.authorId);
  const ownedCommercial: CommercialState = {
    ...input.commercial,
    copyPricing: input.commercial.copyPricing.filter((p) => p.authorId === input.authorId),
    copyOrders: input.commercial.copyOrders.filter((o) => o.authorId === input.authorId),
  };

  const entitlements = deriveAuthorCopyEntitlements({
    projects: ownedProjects,
    authors: input.authors,
    agreements: ownedAgreements,
    ops: input.ops,
    commercial: ownedCommercial,
  }).map((e) => ({
    ...e,
    pricingNotes: '',
  }));

  const fulfilment = deriveAuthorCopyFulfilment({
    projects: ownedProjects,
    authors: input.authors,
    agreements: ownedAgreements,
    ops: input.ops,
    commercial: ownedCommercial,
    ext: input.ext,
  });

  return {
    entitlements,
    fulfilment,
  };
}
