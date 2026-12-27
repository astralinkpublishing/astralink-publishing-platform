export type CommerceOrderClassification = 'publishing' | 'bookstore';

export type CommercePaymentStatus =
  | 'pending_payment'
  | 'partially_paid'
  | 'paid'
  | 'refund_requested'
  | 'partially_refunded'
  | 'refunded'
  | 'cancelled';

export type CommerceFulfilmentStatus =
  | 'pending_payment'
  | 'confirmed'
  | 'processing'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'returned';

export interface ShipmentTrackingUpdate {
  status: CommerceFulfilmentStatus;
  note: string;
  courierName?: string;
  trackingNumber?: string;
  actor: string;
  timestamp: string;
}

export interface DigitalEntitlementRecord {
  id: string;
  orderId: string;
  ownerUid: string;
  bookId: string;
  editionId: string;
  title: string;
  sku: string;
  format: 'ebook';
  status: 'locked' | 'eligible' | 'issued' | 'revoked';
  issuedAt?: string;
  revokedAt?: string;
  /** Never holds raw private storage URLs or signed links; verified server route resolves download only when issued */
  accessCodeRef?: string;
}

export interface CustomerOrderRequestRecord {
  type: 'cancel' | 'return';
  reason: string;
  status: 'requested' | 'approved' | 'rejected';
  requestedByUid: string;
  requestedAt: string;
  resolvedAt?: string;
  resolutionNote?: string;
}

export interface RefundRequestRecord {
  amountInr: number;
  reason: string;
  status: 'requested' | 'approved' | 'rejected';
  requestedAt: string;
  resolvedAt?: string;
  /** Zoho Payments & Zoho Books are deferred; records administrative eligibility only */
  financialSettlementExecuted: false;
}

export interface CommerceOrderItem {
  id: string;
  title: string;
  variantId: string;
  sku: string;
  format: 'paperback' | 'hardcover' | 'ebook' | 'publishing_plan';
  quantity: number;
  unitPriceInr: number;
  lineTotalInr: number;
}

export interface CommerceOrderRecord {
  id: string;
  orderNumber: string;
  classification: CommerceOrderClassification;
  ownerUid: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  currencyCode: 'INR';
  items: CommerceOrderItem[];
  subtotalInr: number;
  discountInr: number;
  shippingInr: number;
  taxInr: number;
  totalInr: number;
  paidAmountInr: number;
  outstandingBalanceInr: number;
  couponCode?: string;
  paymentStatus: CommercePaymentStatus;
  paymentMethod?: string;
  fulfilmentStatus: CommerceFulfilmentStatus;
  shippingAddressSummary: string;
  courierName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  dispatchedAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  shipmentUpdates: ShipmentTrackingUpdate[];
  digitalEntitlements: DigitalEntitlementRecord[];
  customerRequest?: CustomerOrderRequestRecord;
  refundRequest?: RefundRequestRecord;
  agreementId?: string;
  createdAt: string;
  updatedAt: string;
}

export type AdminFulfilmentAction =
  | { action: 'confirm'; note?: string }
  | { action: 'process'; note?: string }
  | { action: 'pack'; note?: string }
  | { action: 'ship'; courierName: string; trackingNumber: string; trackingUrl?: string; note?: string }
  | { action: 'deliver'; note?: string }
  | { action: 'cancel'; reason: string }
  | { action: 'mark_returned'; reason: string }
  | { action: 'issue_digital' }
  | { action: 'revoke_digital'; reason?: string }
  | { action: 'record_offline_payment'; amountInr: number; reference: string }
  | { action: 'request_refund'; amountInr: number; reason: string }
  | { action: 'resolve_refund'; approve: boolean; note?: string };

const ALLOWED_FULFILMENT_TRANSITIONS: Record<CommerceFulfilmentStatus, CommerceFulfilmentStatus[]> = {
  pending_payment: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'packed', 'cancelled'],
  processing: ['packed', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['delivered', 'returned'],
  delivered: ['returned'],
  cancelled: [],
  returned: [],
};

export function isValidTrackingUrl(raw?: string): boolean {
  if (!raw) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function canCustomerRequestCancel(order: CommerceOrderRecord): boolean {
  return ['pending_payment', 'confirmed', 'processing', 'packed'].includes(order.fulfilmentStatus) &&
    !order.customerRequest;
}

export function canCustomerRequestReturn(order: CommerceOrderRecord): boolean {
  const hasPhysical = order.items.some(
    (item) => item.format === 'paperback' || item.format === 'hardcover',
  );
  return hasPhysical && order.fulfilmentStatus === 'delivered' && !order.customerRequest;
}

export function evaluateDigitalEntitlementEligibility(
  order: Pick<CommerceOrderRecord, 'paymentStatus' | 'fulfilmentStatus'>,
): boolean {
  // Never grant digital access before verified full payment or on cancelled/refunded orders
  return (
    order.paymentStatus === 'paid' &&
    order.fulfilmentStatus !== 'cancelled' &&
    order.fulfilmentStatus !== 'returned'
  );
}

export function applyAdminFulfilmentAction(
  order: CommerceOrderRecord,
  action: AdminFulfilmentAction,
  actorLabel: string,
): { ok: true; order: CommerceOrderRecord } | { ok: false; statusCode: number; error: string } {
  const now = new Date().toISOString();

  if (action.action === 'record_offline_payment') {
    if (!Number.isFinite(action.amountInr) || action.amountInr <= 0 || action.amountInr > order.totalInr) {
      return { ok: false, statusCode: 400, error: 'Offline payment amount must be positive and not exceed order total.' };
    }
    const nextPaid = Math.min(order.totalInr, Number((order.paidAmountInr + action.amountInr).toFixed(2)));
    const nextOutstanding = Math.max(0, Number((order.totalInr - nextPaid).toFixed(2)));
    // Preserve strict accounting invariant: offline/partial payment records outstanding balance accurately
    const nextPaymentStatus: CommercePaymentStatus = nextOutstanding === 0 ? 'paid' : 'partially_paid';
    const nextFulfilment: CommerceFulfilmentStatus =
      order.fulfilmentStatus === 'pending_payment' && nextPaymentStatus === 'paid'
        ? 'confirmed'
        : order.fulfilmentStatus;

    const updatedEntitlements = order.digitalEntitlements.map((ent) =>
      nextPaymentStatus === 'paid' && ent.status === 'locked'
        ? { ...ent, status: 'eligible' as const }
        : ent,
    );

    return {
      ok: true,
      order: {
        ...order,
        paidAmountInr: nextPaid,
        outstandingBalanceInr: nextOutstanding,
        paymentStatus: nextPaymentStatus,
        fulfilmentStatus: nextFulfilment,
        digitalEntitlements: updatedEntitlements,
        shipmentUpdates: [
          ...order.shipmentUpdates,
          {
            status: nextFulfilment,
            note: `Authorized offline payment recorded (₹${action.amountInr}, ref: ${action.reference.trim().slice(0, 64)}).`,
            actor: actorLabel,
            timestamp: now,
          },
        ],
        updatedAt: now,
      },
    };
  }

  if (action.action === 'issue_digital') {
    if (!evaluateDigitalEntitlementEligibility(order)) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Digital eBook entitlement cannot be issued until full payment is verified.',
      };
    }
    if (order.digitalEntitlements.length === 0) {
      return { ok: false, statusCode: 400, error: 'This order does not contain any eBook editions.' };
    }
    const alreadyIssued = order.digitalEntitlements.every((e) => e.status === 'issued');
    if (alreadyIssued) {
      return { ok: false, statusCode: 409, error: 'Digital access has already been issued for this order.' };
    }

    const updatedEntitlements = order.digitalEntitlements.map((ent, idx) => ({
      ...ent,
      status: 'issued' as const,
      issuedAt: ent.issuedAt || now,
      accessCodeRef: ent.accessCodeRef || `ENT-${order.orderNumber}-${idx + 1}`,
    }));

    return {
      ok: true,
      order: {
        ...order,
        digitalEntitlements: updatedEntitlements,
        shipmentUpdates: [
          ...order.shipmentUpdates,
          {
            status: order.fulfilmentStatus,
            note: 'Verified eBook library entitlement issued.',
            actor: actorLabel,
            timestamp: now,
          },
        ],
        updatedAt: now,
      },
    };
  }

  if (action.action === 'revoke_digital') {
    if (order.digitalEntitlements.length === 0) {
      return { ok: false, statusCode: 400, error: 'This order does not contain any eBook editions.' };
    }
    return {
      ok: true,
      order: {
        ...order,
        digitalEntitlements: order.digitalEntitlements.map((ent) => ({
          ...ent,
          status: 'revoked' as const,
          revokedAt: now,
        })),
        shipmentUpdates: [
          ...order.shipmentUpdates,
          {
            status: order.fulfilmentStatus,
            note: action.reason?.trim() || 'Digital entitlement revoked by administrator.',
            actor: actorLabel,
            timestamp: now,
          },
        ],
        updatedAt: now,
      },
    };
  }

  if (action.action === 'request_refund') {
    if (order.paidAmountInr <= 0) {
      return { ok: false, statusCode: 409, error: 'Refund requests require a paid or partially paid order.' };
    }
    if (!Number.isFinite(action.amountInr) || action.amountInr <= 0 || action.amountInr > order.paidAmountInr) {
      return { ok: false, statusCode: 400, error: 'Refund amount must be positive and cannot exceed paid amount.' };
    }
    if (!action.reason.trim()) {
      return { ok: false, statusCode: 400, error: 'Refund reason is required.' };
    }
    return {
      ok: true,
      order: {
        ...order,
        paymentStatus: 'refund_requested',
        refundRequest: {
          amountInr: Number(action.amountInr.toFixed(2)),
          reason: action.reason.trim().slice(0, 300),
          status: 'requested',
          requestedAt: now,
          financialSettlementExecuted: false,
        },
        updatedAt: now,
      },
    };
  }

  if (action.action === 'resolve_refund') {
    if (!order.refundRequest || order.refundRequest.status !== 'requested') {
      return { ok: false, statusCode: 409, error: 'No pending refund request exists on this order.' };
    }
    const approved = Boolean(action.approve);
    const fullRefund = approved && order.refundRequest.amountInr >= order.paidAmountInr;
    // Note: Zoho Payments financial refund is deferred; this records administrative refund approval only.
    return {
      ok: true,
      order: {
        ...order,
        paymentStatus: approved
          ? fullRefund
            ? 'refunded'
            : 'partially_refunded'
          : order.outstandingBalanceInr === 0
            ? 'paid'
            : 'partially_paid',
        refundRequest: {
          ...order.refundRequest,
          status: approved ? 'approved' : 'rejected',
          resolvedAt: now,
          financialSettlementExecuted: false,
        },
        shipmentUpdates: [
          ...order.shipmentUpdates,
          {
            status: order.fulfilmentStatus,
            note: approved
              ? 'Refund eligibility approved (manual/deferred financial settlement).'
              : action.note?.trim() || 'Refund request declined.',
            actor: actorLabel,
            timestamp: now,
          },
        ],
        updatedAt: now,
      },
    };
  }

  // Fulfilment status transitions
  const targetMap: Record<
    'confirm' | 'process' | 'pack' | 'ship' | 'deliver' | 'cancel' | 'mark_returned',
    CommerceFulfilmentStatus
  > = {
    confirm: 'confirmed',
    process: 'processing',
    pack: 'packed',
    ship: 'shipped',
    deliver: 'delivered',
    cancel: 'cancelled',
    mark_returned: 'returned',
  };

  const target = targetMap[action.action];
  const allowed = ALLOWED_FULFILMENT_TRANSITIONS[order.fulfilmentStatus] || [];
  if (!allowed.includes(target)) {
    return {
      ok: false,
      statusCode: 409,
      error: `Cannot transition order fulfilment from "${order.fulfilmentStatus}" to "${target}".`,
    };
  }

  // Prevent shipping/delivering an unpaid order (keeps payment and fulfilment guardrails intact)
  if ((target === 'shipped' || target === 'delivered') && order.paymentStatus === 'pending_payment') {
    return {
      ok: false,
      statusCode: 409,
      error: 'Cannot ship or deliver an order with pending payment.',
    };
  }

  if (action.action === 'ship') {
    if (!action.courierName.trim() || !action.trackingNumber.trim()) {
      return { ok: false, statusCode: 400, error: 'Courier name and tracking number are required to ship.' };
    }
    if (!isValidTrackingUrl(action.trackingUrl)) {
      return { ok: false, statusCode: 400, error: 'Tracking URL must use HTTPS.' };
    }
  }

  if ((action.action === 'cancel' || action.action === 'mark_returned') && !action.reason.trim()) {
    return { ok: false, statusCode: 400, error: 'A reason is required for cancellation or return.' };
  }

  const note =
    action.action === 'ship'
      ? action.note?.trim() || `Shipped via ${action.courierName.trim()} (${action.trackingNumber.trim()}).`
      : action.action === 'cancel'
        ? `Cancelled: ${action.reason.trim()}`
        : action.action === 'mark_returned'
          ? `Marked returned: ${action.reason.trim()}`
          : action.note?.trim() || `Fulfilment status updated to ${target}.`;

  return {
    ok: true,
    order: {
      ...order,
      fulfilmentStatus: target,
      ...(action.action === 'ship'
        ? {
            courierName: action.courierName.trim().slice(0, 80),
            trackingNumber: action.trackingNumber.trim().slice(0, 80),
            ...(action.trackingUrl ? { trackingUrl: action.trackingUrl.trim().slice(0, 300) } : {}),
            dispatchedAt: now,
          }
        : {}),
      ...(action.action === 'deliver' ? { deliveredAt: now } : {}),
      ...(action.action === 'cancel'
        ? {
            cancelledAt: now,
            cancelReason: action.reason.trim().slice(0, 300),
            digitalEntitlements: order.digitalEntitlements.map((e) => ({
              ...e,
              status: 'revoked' as const,
              revokedAt: now,
            })),
          }
        : {}),
      shipmentUpdates: [
        ...order.shipmentUpdates,
        {
          status: target,
          note,
          ...(action.action === 'ship'
            ? {
                courierName: action.courierName.trim().slice(0, 80),
                trackingNumber: action.trackingNumber.trim().slice(0, 80),
              }
            : {}),
          actor: actorLabel,
          timestamp: now,
        },
      ],
      updatedAt: now,
    },
  };
}
