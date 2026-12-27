import { randomBytes } from 'node:crypto';
import { DurableIntentStore } from '../purchase-intents/durable';
import { PaymentLedger } from './ledger';
import type { Firestore } from 'firebase-admin/firestore';
import type { BookEdition } from '../../src/lib/bookstoreCatalog';
import type { MedusaCompletedOrderReceipt, MedusaPlanCartSummary } from '../../src/lib/medusaPlans';
import {
  completeMedusaPlanCart,
  retrieveMedusaPlanCart,
} from '../medusa/client';
import { evaluateMedusaStoreConfig, loadMedusaStoreConfig } from '../medusa/config';
import { normalizeTrustedAgreementVerifyUrl } from '../purchase-intents/service';
import { settleBooksInvoice, createZohoBooksInvoice, type ZohoBooksInvoiceSummary } from '../zoho-books/client';
import { evaluateZohoBooksConfig, loadZohoBooksConfig } from '../zoho-books/config';
import {
  createZohoPaymentSession,
  retrieveZohoPayment,
  type ZohoPaymentDetails,
  type ZohoPaymentSessionRequest,
  type ZohoPaymentSessionResult,
} from './client';
import type { ZohoPaymentsConfig } from './config';

export type PaymentOrderStatus =
  | 'session_created'
  | 'pending'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'refunded';

export type DownstreamStepStatus = 'not_started' | 'synced' | 'failed' | 'unconfigured';

export interface DownstreamStepRecord {
  status: DownstreamStepStatus;
  attempts: number;
  externalId?: string;
  reference?: string;
  url?: string;
  lastError?: string;
  updatedAt?: string;
}

export interface OrderDownstreamSyncState {
  medusaOrder: DownstreamStepRecord;
  zohoBooksInvoice: DownstreamStepRecord;
  ppmsOnboarding: DownstreamStepRecord;
}

export interface PlanCheckoutOrder {
  orderId: string;
  orderType: 'plan' | 'book';
  applicationId: string;
  intentRef?: string;
  agreementId?: string;
  termsHash?: string;
  idempotencyKey?: string;
  planId: string;
  planName: string;
  planSubtitle: string;
  edition?: BookEdition;
  quantity?: number;
  hsnOrSac?: string;
  baseAmount: number;
  gstRatePercent: number;
  gstAmount: number;
  totalAmount: number;
  currency: 'INR';
  paymentsSessionId: string;
  providerAccountId?: string;
  status: PaymentOrderStatus;
  paymentId?: string;
  paymentMethodType?: string;
  capturedAmount?: number;
  capturedCurrency?: string;
  lastFailureReason?: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerWhatsapp: string;
  billingAddress?: string;
  gstin?: string;
  userId?: string;
  bookTitle: string;
  manuscriptStatus: string;
  genre?: string;
  language?: string;
  penName?: string;
  wordCount?: string;
  publishTimeline?: string;
  message?: string;
  medusaCartId?: string;
  medusaOrderId?: string;
  medusaDisplayId?: number;
  discountAmount?: number;
  zohoBooksInvoiceId?: string;
  zohoBooksInvoiceNumber?: string;
  zohoBooksInvoiceUrl?: string;
  zohoBooksCustomerId?: string;
  zohoBooksStatus?: string;
  ppmsOnboardingId?: string;
  downstreamSync: OrderDownstreamSyncState;
  env: 'sandbox' | 'live';
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
}

export interface PpmsOnboardingResult {
  onboardingId: string;
  status: string;
}

export interface PaymentGatewayAdapters {
  loadZohoConfig?: () => ZohoPaymentsConfig;
  createPaymentSession?: (
    config: ZohoPaymentsConfig,
    input: ZohoPaymentSessionRequest,
  ) => Promise<ZohoPaymentSessionResult>;
  retrievePayment?: (
    config: ZohoPaymentsConfig,
    paymentId: string,
  ) => Promise<ZohoPaymentDetails>;
  isMedusaConfigured?: () => boolean;
  retrieveMedusaCart?: (cartId: string) => Promise<MedusaPlanCartSummary>;
  completeMedusaCart?: (
    cartId: string,
    input: { email: string; metadata?: Record<string, string> },
  ) => Promise<MedusaCompletedOrderReceipt>;
  isZohoBooksConfigured?: () => boolean;
  createZohoBooksInvoice?: (order: PlanCheckoutOrder) => Promise<ZohoBooksInvoiceSummary>;
  isPpmsOnboardingConfigured?: () => boolean;
  dispatchPpmsOnboarding?: (order: PlanCheckoutOrder) => Promise<PpmsOnboardingResult>;
}

export function createInitialDownstreamSyncState(): OrderDownstreamSyncState {
  return {
    medusaOrder: { status: 'not_started', attempts: 0 },
    zohoBooksInvoice: { status: 'not_started', attempts: 0 },
    ppmsOnboarding: { status: 'not_started', attempts: 0 },
  };
}

export function isPpmsOnboardingConfiguredEnv(): boolean {
  const url = normalizeTrustedAgreementVerifyUrl(process.env.PPMS_ONBOARDING_WEBHOOK_URL);
  const token = (process.env.PPMS_ONBOARDING_SERVICE_TOKEN || '').trim();
  return Boolean(url && token);
}

/**
 * Dispatches idempotent post-payment onboarding handoff to the canonical PPMS /
 * Author Portal service. Fails closed if URL is not strictly HTTPS / public.
 */
export async function dispatchPpmsOnboardingHttp(
  order: PlanCheckoutOrder,
): Promise<PpmsOnboardingResult> {
  const baseUrl = normalizeTrustedAgreementVerifyUrl(process.env.PPMS_ONBOARDING_WEBHOOK_URL);
  const token = (process.env.PPMS_ONBOARDING_SERVICE_TOKEN || '').trim();
  if (!baseUrl || !token) {
    throw new Error('PPMS onboarding webhook service is not configured.');
  }

  const response = await fetch(baseUrl, {
    method: 'POST',
    redirect:'error',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'Idempotency-Key': `ppms-onboard-${order.orderId}`,
    },
    body: JSON.stringify({
      orderId: order.orderId,
      intentRef: order.intentRef,
      agreementId: order.agreementId,
      ownerUid: order.userId,
      planId: order.planId,
      planName: order.planName,
      bookTitle: order.bookTitle,
      authorName: order.customerName,
      authorEmail: order.customerEmail,
      paymentId: order.paymentId,
      medusaOrderId: order.medusaOrderId,
      zohoBooksInvoiceId: order.zohoBooksInvoiceId,
      paidAmount: order.totalAmount,
      currency: order.currency,
      paidAt: order.paidAt,
    }),
    signal: AbortSignal.timeout(8000),
  });

  const payload = (await response.json().catch(() => null)) as {
    onboardingId?: string;
    orderId?: string;
    ownerUid?: string;
    agreementId?: string;
    status?: string;
    error?: string;
  } | null;

  if (!response.ok) {
    throw new Error(
      payload?.error || `PPMS onboarding handoff failed (HTTP ${response.status}).`,
    );
  }

  // A 2xx or generated fallback ID is not evidence that an author project
  // was created. The canonical service must acknowledge this exact order.
  if(!payload || typeof payload.onboardingId!=='string' ||
    !/^[A-Za-z0-9_-]{4,128}$/.test(payload.onboardingId) ||
    payload.orderId!==order.orderId || !order.userId || payload.ownerUid!==order.userId ||
    !order.agreementId || payload.agreementId!==order.agreementId ||
    payload.status!=='onboarded') {
    throw Error('PPMS onboarding acknowledgement requires reconciliation');
  }
  return {onboardingId:payload.onboardingId,status:payload.status};
}

export interface ProviderReconciliationOutcome {
  ok: boolean;
  code:
    | 'PAYMENT_VERIFIED'
    | 'PAYMENT_PENDING'
    | 'PAYMENT_FAILED'
    | 'PAYMENT_CANCELLED'
    | 'PAYMENT_EXPIRED'
    | 'PAYMENT_REFUNDED'
    | 'RECONCILIATION_MISMATCH';
  statusCode: number;
  message: string;
}

/**
 * Authoritative server reconciliation of a Zoho Payments provider status against
 * the durable order record. Never marks an order paid unless amount, currency,
 * session ID, and provider status all match strictly.
 */
export function reconcileProviderPaymentStatus(
  order: PlanCheckoutOrder,
  provider: {
    paymentId?: string;
    paymentsSessionId?: string;
    status?: string;
    amount?: string | number;
    currency?: string;
    paymentMethodType?: string;
  },
): ProviderReconciliationOutcome {
  const now = new Date().toISOString();
  const normalizedStatus = String(provider.status || '').trim().toLowerCase();

  if (
    provider.paymentsSessionId &&
    provider.paymentsSessionId !== order.paymentsSessionId
  ) {
    return {
      ok: false,
      code: 'RECONCILIATION_MISMATCH',
      statusCode: 409,
      message: 'Provider payment session does not match this checkout order.',
    };
  }

  if (normalizedStatus === 'refunded') {
    order.status = 'refunded';
    order.updatedAt = now;
    return {
      ok: true,
      code: 'PAYMENT_REFUNDED',
      statusCode: 200,
      message: 'Order payment has been recorded as refunded.',
    };
  }

  if (
    normalizedStatus === 'succeeded' ||
    normalizedStatus === 'paid' ||
    normalizedStatus === 'captured'
  ) {
    const capturedAmount = Number(provider.amount);
    const capturedCurrency = String(provider.currency || 'INR').trim().toUpperCase();
    const amountMatches =
      Number.isFinite(capturedAmount) && Math.abs(capturedAmount - order.totalAmount) < 0.01;
    const currencyMatches = capturedCurrency === order.currency.toUpperCase();

    if (!amountMatches || !currencyMatches) {
      order.lastFailureReason = `Provider capture (${capturedCurrency} ${provider.amount ?? 'unknown'}) did not match order total (${order.currency} ${order.totalAmount.toFixed(2)}).`;
      order.updatedAt = now;
      return {
        ok: false,
        code: 'RECONCILIATION_MISMATCH',
        statusCode: 409,
        message: order.lastFailureReason,
      };
    }

    order.status = 'paid';
    order.paymentId = provider.paymentId || order.paymentId;
    order.paymentMethodType = provider.paymentMethodType || order.paymentMethodType || 'online';
    order.capturedAmount = capturedAmount;
    order.capturedCurrency = capturedCurrency;
    order.lastFailureReason = undefined;
    order.paidAt = order.paidAt || now;
    order.updatedAt = now;

    return {
      ok: true,
      code: 'PAYMENT_VERIFIED',
      statusCode: 200,
      message: 'Payment verified and reconciled with Zoho Payments.',
    };
  }

  // Never downgrade an already verified paid order on stale out-of-order events
  if (order.status === 'paid') {
    return {
      ok: true,
      code: 'PAYMENT_VERIFIED',
      statusCode: 200,
      message: 'Order payment is already verified.',
    };
  }

  if (
    normalizedStatus === 'pending' ||
    normalizedStatus === 'processing' ||
    normalizedStatus === 'authorized' ||
    normalizedStatus === 'initiated'
  ) {
    order.status = 'pending';
    order.paymentId = provider.paymentId || order.paymentId;
    order.updatedAt = now;
    return {
      ok: false,
      code: 'PAYMENT_PENDING',
      statusCode: 202,
      message:
        'Payment is still pending confirmation from the provider. Please refresh status before retrying payment.',
    };
  }

  if (normalizedStatus === 'cancelled' || normalizedStatus === 'canceled') {
    order.status = 'cancelled';
    order.lastFailureReason = 'Payment attempt was cancelled before completion.';
    order.updatedAt = now;
    return {
      ok: false,
      code: 'PAYMENT_CANCELLED',
      statusCode: 409,
      message: order.lastFailureReason,
    };
  }

  if (normalizedStatus === 'expired') {
    order.status = 'expired';
    order.lastFailureReason = 'Payment session expired before confirmation.';
    order.updatedAt = now;
    return {
      ok: false,
      code: 'PAYMENT_EXPIRED',
      statusCode: 409,
      message: order.lastFailureReason,
    };
  }

  order.status = 'failed';
  order.paymentId = provider.paymentId || order.paymentId;
  order.lastFailureReason = `Payment was not completed (provider status: ${normalizedStatus || 'failed'}).`;
  order.updatedAt = now;
  return {
    ok: false,
    code: 'PAYMENT_FAILED',
    statusCode: 400,
    message: order.lastFailureReason,
  };
}

export class PaymentOrderStore {
  private readonly ordersById = new Map<string, PlanCheckoutOrder>();
  private readonly orderIdBySessionId = new Map<string, string>();
  private readonly orderIdByIdempotencyKey = new Map<string, string>();
  private readonly paidOrderIdByIntentRef = new Map<string, string>();
  private readonly paidOrderIdByMedusaCartId = new Map<string, string>();
  private readonly processedWebhookEvents = new Set<string>();
  private readonly inFlightSyncByOrderId = new Map<string, Promise<PlanCheckoutOrder>>();

  clear(): void {
    this.ordersById.clear();
    this.orderIdBySessionId.clear();
    this.orderIdByIdempotencyKey.clear();
    this.paidOrderIdByIntentRef.clear();
    this.paidOrderIdByMedusaCartId.clear();
    this.processedWebhookEvents.clear();
    this.inFlightSyncByOrderId.clear();
  }

  rememberOrder(order: PlanCheckoutOrder): void {
    if (!order.downstreamSync) {
      order.downstreamSync = createInitialDownstreamSyncState();
    }
    if (this.ordersById.size >= 500 && !this.ordersById.has(order.orderId)) {
      const oldestKey = this.ordersById.keys().next().value;
      if (oldestKey) this.ordersById.delete(oldestKey);
    }
    this.ordersById.set(order.orderId, order);
    if (order.paymentsSessionId) {
      this.orderIdBySessionId.set(order.paymentsSessionId, order.orderId);
    }
    if (order.userId && order.idempotencyKey) {
      this.orderIdByIdempotencyKey.set(`${order.userId}:${order.idempotencyKey}`, order.orderId);
    }
    if (order.status === 'paid') {
      if (order.intentRef) {
        this.paidOrderIdByIntentRef.set(order.intentRef, order.orderId);
      }
      if (order.medusaCartId) {
        this.paidOrderIdByMedusaCartId.set(order.medusaCartId, order.orderId);
      }
    }
  }

  persistOrderBestEffort(db: Firestore | undefined, order: PlanCheckoutOrder): void {
    if (!db) return;
    void db
      .collection('plan_payment_orders')
      .doc(order.orderId)
      .set(order, { merge: true })
      .catch((err) => {
        const code = (err as { code?: unknown })?.code;
        if (code !== 7 && code !== 'permission-denied') {
          console.warn(
            '[zoho-payments] Could not mirror order to Firestore:',
            (err as Error)?.message || err,
          );
        }
      });
  }

  async loadOrder(
    db: Firestore | undefined,
    orderId: string,
  ): Promise<PlanCheckoutOrder | null> {
    if (db) return (await db.collection('plan_payment_orders').doc(orderId).get()).data() as PlanCheckoutOrder ?? null;
    const inMemory = this.ordersById.get(orderId);
    if (inMemory) return inMemory;
    return null;
  }

  getOrderIdBySessionId(sessionId: string): string | undefined {
    return this.orderIdBySessionId.get(sessionId);
  }

  getPaidOrderByIntentRef(intentRef: string): PlanCheckoutOrder | null {
    const orderId = this.paidOrderIdByIntentRef.get(intentRef);
    return orderId ? (this.ordersById.get(orderId) ?? null) : null;
  }

  getPaidOrderByMedusaCartId(cartId: string): PlanCheckoutOrder | null {
    const orderId = this.paidOrderIdByMedusaCartId.get(cartId);
    return orderId ? (this.ordersById.get(orderId) ?? null) : null;
  }

  getOrderByIdSync(orderId: string): PlanCheckoutOrder | null {
    return this.ordersById.get(orderId) ?? null;
  }

  /**
   * Returns only orders explicitly owned by the authenticated `ownerUid`,
   * sorted newest-first. Never returns unowned orders or records belonging to
   * another user.
   */
  async listOrdersForOwner(
    db: Firestore | undefined,
    ownerUid: string,
    limitCount = 50,
  ): Promise<PlanCheckoutOrder[]> {
    const cleanUid = ownerUid.trim();
    if (!cleanUid) return [];
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limitCount)));

    const merged = new Map<string,PlanCheckoutOrder>();
    const records = db ? (await db.collection('plan_payment_orders').where('userId','==',cleanUid).orderBy('createdAt','desc').limit(safeLimit).get()).docs.map(doc=>doc.data() as PlanCheckoutOrder) : this.ordersById.values();
    for (const order of records) if(order.userId===cleanUid) merged.set(order.orderId,order);
    return Array.from(merged.values())
      .sort((a, b) => {
        const aTime = Date.parse(a.paidAt || a.updatedAt || a.createdAt || '') || 0;
        const bTime = Date.parse(b.paidAt || b.updatedAt || b.createdAt || '') || 0;
        return bTime - aTime;
      })
      .slice(0, safeLimit);
  }

  checkIdempotency(
    ownerUid: string,
    idempotencyKey: string,
    scope: { intentRef?: string; planId: string; medusaCartId?: string },
  ):
    | { kind: 'none' }
    | { kind: 'replay'; order: PlanCheckoutOrder }
    | { kind: 'conflict'; message: string } {
    if (!ownerUid || !idempotencyKey) return { kind: 'none' };
    const existingId = this.orderIdByIdempotencyKey.get(`${ownerUid}:${idempotencyKey}`);
    if (!existingId) return { kind: 'none' };
    const existing = this.ordersById.get(existingId);
    if (!existing) return { kind: 'none' };

    const sameIntent = !scope.intentRef || existing.intentRef === scope.intentRef;
    const samePlan = existing.planId.toLowerCase() === scope.planId.toLowerCase();
    const sameCart = !scope.medusaCartId || existing.medusaCartId === scope.medusaCartId;

    if (!sameIntent || !samePlan || !sameCart) {
      return {
        kind: 'conflict',
        message:
          'This Idempotency-Key was already used for a different publishing plan or purchase intent.',
      };
    }

    // Do not replay a cancelled/expired/failed session — caller should generate a fresh key for retry
    if (
      existing.status === 'cancelled' ||
      existing.status === 'expired' ||
      existing.status === 'failed'
    ) {
      return {
        kind: 'conflict',
        message: `The previous checkout attempt (${existing.status}) cannot be replayed. Start a fresh checkout attempt.`,
      };
    }

    return { kind: 'replay', order: existing };
  }

  isWebhookEventProcessed(eventId: string): boolean {
    return Boolean(eventId && this.processedWebhookEvents.has(eventId));
  }

  markWebhookEventProcessed(eventId: string): void {
    if (!eventId) return;
    if (this.processedWebhookEvents.size >= 2000) {
      const oldest = this.processedWebhookEvents.values().next().value;
      if (oldest) this.processedWebhookEvents.delete(oldest);
    }
    this.processedWebhookEvents.add(eventId);
  }

  /**
   * Coordinates Medusa order completion, Zoho Books invoicing, and PPMS
   * onboarding EXACTLY ONCE for a verified paid order. Concurrent invocations
   * coalesce on the same promise, and completed steps are never re-executed.
   */
  async runExactlyOnceDownstreamSync(
    order: PlanCheckoutOrder,
    db: Firestore | undefined,
    adapters: PaymentGatewayAdapters = {},
    settlement?:PaymentLedger,
  ): Promise<PlanCheckoutOrder> {
    if (db) return new PaymentLedger(db).sync(order.orderId, saved => {
      const complete = async (cartId:string, input:{email:string;metadata?:Record<string,string>}) => {
        const issue = async (action:'session'|'complete') => {
          const checked = await new DurableIntentStore(db).assertPayableGate({callerUid:saved.userId ?? null,intentRef:saved.intentRef,agreementId:saved.agreementId,medusaCartId:cartId});
          if (!checked.gate.allowed || checked.record?.termsHash !== saved.termsHash) throw Error('Agreement revalidation required');
          const token=randomBytes(32).toString('hex');
          await db.collection('plan_checkout_grants').doc(token).create({action,cartId,intentRef:saved.intentRef,orderId:saved.orderId,expiresAt:Date.now()+90000,consumed:false});
          return token;
        };
        return completeMedusaPlanCart(loadMedusaStoreConfig(),cartId,{...input,issue});
      };
      const ledger=new PaymentLedger(db);
      return new PaymentOrderStore().runExactlyOnceDownstreamSync(saved,undefined,{
        ...adapters,
        completeMedusaCart:(cart,input)=>ledger.effect(saved.orderId,'medusa',()=>(adapters.completeMedusaCart ?? complete)(cart,input)),
        dispatchPpmsOnboarding:ord=>ledger.effect(ord.orderId,'onboarding',()=>(adapters.dispatchPpmsOnboarding ?? dispatchPpmsOnboardingHttp)(ord)),
        ...(adapters.createZohoBooksInvoice ? {createZohoBooksInvoice:(ord:PlanCheckoutOrder)=>ledger.effect(ord.orderId,'invoice-adapter',()=>adapters.createZohoBooksInvoice!(ord))} : {})
      },ledger);
    });
    if (order.status !== 'paid') {
      return order;
    }

    const existingPromise = this.inFlightSyncByOrderId.get(order.orderId);
    if (existingPromise) {
      return existingPromise;
    }

    const runPromise = (async () => {
      if (!order.downstreamSync) {
        order.downstreamSync = createInitialDownstreamSyncState();
      }
      const now = () => new Date().toISOString();

      // 1. Finalize linked Medusa Store Order (exactly once)
      if (order.downstreamSync.medusaOrder.status !== 'synced') {
        const medusaConfig = loadMedusaStoreConfig();
        const medusaReady = adapters.isMedusaConfigured
          ? adapters.isMedusaConfigured()
          : evaluateMedusaStoreConfig(medusaConfig).configured;

        if (!order.medusaCartId || !medusaReady) {
          order.downstreamSync.medusaOrder = {
            ...order.downstreamSync.medusaOrder,
            status: 'unconfigured',
            lastError: order.medusaCartId
              ? 'Medusa commerce backend is not configured.'
              : 'No Medusa cart linked to this order.',
            updatedAt: now(),
          };
        } else {
          order.downstreamSync.medusaOrder.attempts += 1;
          try {
            const completeFn =
              adapters.completeMedusaCart ??
              ((cartId: string, input: { email: string; metadata?: Record<string, string> }) =>
                completeMedusaPlanCart(medusaConfig, cartId, input));

            const medusaOrder = await completeFn(order.medusaCartId, {
              email: order.customerEmail,
              metadata: {
                zoho_order_id: order.orderId,
                zoho_payment_id: order.paymentId || '',
                intent_ref: order.intentRef || '',
                agreement_id: order.agreementId || '',
                payment_gateway: 'zoho_payments',
                payment_status: 'paid',
                application_id: order.applicationId,
                book_title: order.bookTitle,
                author_name: order.customerName,
                author_phone: order.customerPhone,
              },
            });

            order.medusaOrderId = medusaOrder.orderId;
            order.medusaDisplayId = medusaOrder.displayId;
            order.downstreamSync.medusaOrder = {
              status: 'synced',
              attempts: order.downstreamSync.medusaOrder.attempts,
              externalId: medusaOrder.orderId,
              reference:
                typeof medusaOrder.displayId === 'number'
                  ? `#${medusaOrder.displayId}`
                  : medusaOrder.orderId,
              updatedAt: now(),
            };
          } catch (err) {
            order.downstreamSync.medusaOrder = {
              ...order.downstreamSync.medusaOrder,
              status: 'failed',
              lastError:
                err instanceof Error ? err.message : 'Medusa order finalization failed.',
              updatedAt: now(),
            };
          }
        }
      }

      // 2. Create Zoho Books GST Invoice (exactly once)
      if (order.downstreamSync.zohoBooksInvoice.status !== 'synced') {
        const booksConfig = loadZohoBooksConfig();
        const booksReady = adapters.isZohoBooksConfigured
          ? adapters.isZohoBooksConfigured()
          : evaluateZohoBooksConfig(booksConfig).configured;

        if (!booksReady) {
          order.downstreamSync.zohoBooksInvoice = {
            ...order.downstreamSync.zohoBooksInvoice,
            status: 'unconfigured',
            lastError: 'Zoho Books invoicing service is not configured yet.',
            updatedAt: now(),
          };
        } else {
          order.downstreamSync.zohoBooksInvoice.attempts += 1;
          try {
            const createInvoiceFn =
              adapters.createZohoBooksInvoice ??
              (async (ord: PlanCheckoutOrder) => {
                const qty = Math.max(1, ord.quantity ?? 1);
                const unitRate = Number((ord.baseAmount / qty).toFixed(2));
                const taxId =
                  ord.orderType === 'book' && ord.edition === 'paperback'
                    ? booksConfig.bookTaxId
                    : booksConfig.gstTaxId;

                const writeInvoice = settlement ? (config:typeof booksConfig,input:Parameters<typeof createZohoBooksInvoice>[1])=>settleBooksInvoice(config,input,settlement) : createZohoBooksInvoice;
                return writeInvoice(booksConfig, {
                  referenceNumber: ord.orderId,
                  customer: {
                    name: ord.customerName,
                    email: ord.customerEmail || undefined,
                    phone: ord.customerPhone || undefined,
                    billingAddress: ord.billingAddress,
                    gstin: ord.gstin,
                  },
                  lineItems: [
                    {
                      name:
                        ord.orderType === 'book'
                          ? ord.planName
                          : `Astralink ${ord.planName} Publishing Plan`,
                      description:
                        ord.orderType === 'book'
                          ? ord.planSubtitle
                          : `${ord.planSubtitle} | Manuscript: ${ord.bookTitle}`,
                      rate: unitRate,
                      quantity: qty,
                      hsnOrSac: ord.hsnOrSac || '998912',
                      taxId: taxId || undefined,
                    },
                  ],
                  discountAmount: ord.discountAmount,
                  notes: `Order Ref: ${ord.orderId} | Payment ID: ${ord.paymentId || 'verified'} | Agreement: ${ord.agreementId || 'verified'}`,
                  markSent: true,
                  markPaid: true,
                  paymentId: ord.paymentId,
                  paymentMode: ord.paymentMethodType,
                  paidAmount: ord.totalAmount,
                });
              });

            const booksInvoice = await createInvoiceFn(order);
            order.zohoBooksInvoiceId = booksInvoice.invoiceId;
            order.zohoBooksInvoiceNumber = booksInvoice.invoiceNumber;
            order.zohoBooksInvoiceUrl = booksInvoice.invoiceUrl;
            order.zohoBooksCustomerId = booksInvoice.customerId;
            order.zohoBooksStatus = booksInvoice.status;
            order.downstreamSync.zohoBooksInvoice = {
              status: 'synced',
              attempts: order.downstreamSync.zohoBooksInvoice.attempts,
              externalId: booksInvoice.invoiceId,
              reference: booksInvoice.invoiceNumber,
              url: booksInvoice.invoiceUrl,
              updatedAt: now(),
            };
          } catch (err) {
            order.downstreamSync.zohoBooksInvoice = {
              ...order.downstreamSync.zohoBooksInvoice,
              status: 'failed',
              lastError:
                err instanceof Error ? err.message : 'Zoho Books invoice sync failed.',
              updatedAt: now(),
            };
          }
        }
      }

      // 3. Coordinate PPMS Author Onboarding (exactly once, publishing plans only)
      if (order.orderType === 'plan' && order.downstreamSync.ppmsOnboarding.status !== 'synced') {
        const ppmsReady = adapters.isPpmsOnboardingConfigured
          ? adapters.isPpmsOnboardingConfigured()
          : isPpmsOnboardingConfiguredEnv();

        if (!ppmsReady) {
          order.downstreamSync.ppmsOnboarding = {
            ...order.downstreamSync.ppmsOnboarding,
            status: 'unconfigured',
            lastError: 'PPMS onboarding handoff endpoint is not configured yet.',
            updatedAt: now(),
          };
        } else {
          order.downstreamSync.ppmsOnboarding.attempts += 1;
          try {
            const dispatchFn = adapters.dispatchPpmsOnboarding ?? dispatchPpmsOnboardingHttp;
            const ppmsRes = await dispatchFn(order);
            order.ppmsOnboardingId = ppmsRes.onboardingId;
            order.downstreamSync.ppmsOnboarding = {
              status: 'synced',
              attempts: order.downstreamSync.ppmsOnboarding.attempts,
              externalId: ppmsRes.onboardingId,
              reference: ppmsRes.status,
              updatedAt: now(),
            };
          } catch (err) {
            order.downstreamSync.ppmsOnboarding = {
              ...order.downstreamSync.ppmsOnboarding,
              status: 'failed',
              lastError:
                err instanceof Error ? err.message : 'PPMS onboarding handoff failed.',
              updatedAt: now(),
            };
          }
        }
      }

      order.updatedAt = now();
      this.rememberOrder(order);
      this.persistOrderBestEffort(db, order);
      return order;
    })();

    this.inFlightSyncByOrderId.set(order.orderId, runPromise);
    try {
      return await runPromise;
    } finally {
      this.inFlightSyncByOrderId.delete(order.orderId);
    }
  }
}

export const defaultPaymentOrderStore = new PaymentOrderStore();

export { createZohoPaymentSession, retrieveMedusaPlanCart, retrieveZohoPayment };
