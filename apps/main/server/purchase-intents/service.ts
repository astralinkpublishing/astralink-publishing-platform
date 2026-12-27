import crypto from 'node:crypto';
import type { MedusaPlanCartSummary } from '../../src/lib/medusaPlans';
import {
  calculatePlanCheckoutBreakdown,
  getCheckoutPlanById,
} from '../../src/lib/planCheckout';
import type {
  AgreementGateResult,
  CanonicalAgreementRecord,
  CanonicalAgreementVerifier,
  PurchaseIntentCartSnapshot,
  PurchaseIntentRecord,
} from './types';

export const DEFAULT_CURRENT_AGREEMENT_VERSION = '2026.1';

/**
 * Computes a deterministic SHA-256 hash of the contractual scope bound to a
 * purchase intent. Any change to package, book title, author identity, pricing,
 * or applied promotions produces a new hash and triggers agreement revalidation.
 */
export function computeContractualTermsHash(input: {
  planId: string;
  planPriceNumeric: number;
  currencyCode: string;
  bookTitle: string;
  authorName: string;
  promoCodes?: string[];
  netTotal?: number;
}): string {
  const normalizedPromos = [...(input.promoCodes || [])]
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean)
    .sort();

  const canonical = JSON.stringify({
    planId: input.planId.trim().toLowerCase(),
    planPriceNumeric: Number(input.planPriceNumeric.toFixed(2)),
    currencyCode: input.currencyCode.trim().toUpperCase(),
    bookTitle: input.bookTitle.trim(),
    authorName: input.authorName.trim(),
    promoCodes: normalizedPromos,
    netTotal:
      typeof input.netTotal === 'number' && Number.isFinite(input.netTotal)
        ? Number(input.netTotal.toFixed(2))
        : null,
  });

  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 32);
}

/**
 * Validates that an outbound canonical PPMS agreement service URL is strictly
 * HTTPS and does not target private/link-local/loopback metadata hosts (SSRF guard).
 */
export function normalizeTrustedAgreementVerifyUrl(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.hostname.endsWith('.') || (parsed.port && parsed.port !== '443')) return '';
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('[') ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      !host.includes('.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.internal') ||
      host.endsWith('.local')
    ) {
      return '';
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function getRequiredAgreementVersion(): string {
  return (process.env.PPMS_AGREEMENT_CURRENT_VERSION || DEFAULT_CURRENT_AGREEMENT_VERSION).trim();
}

/**
 * Default HTTP verifier for the canonical cross-app PPMS / Author Portal
 * agreement service. Remains fail-closed (`isConfigured() === false`) until
 * `PPMS_AGREEMENT_VERIFY_URL` and `PPMS_AGREEMENT_SERVICE_TOKEN` are provisioned.
 */
export function createHttpCanonicalAgreementVerifier(): CanonicalAgreementVerifier {
  return {
    isConfigured(): boolean {
      const url = normalizeTrustedAgreementVerifyUrl(process.env.PPMS_AGREEMENT_VERIFY_URL);
      const token = (process.env.PPMS_AGREEMENT_SERVICE_TOKEN || '').trim();
      return Boolean(url && token);
    },

    async verifyAgreement(params): Promise<CanonicalAgreementRecord | null> {
      const baseUrl = normalizeTrustedAgreementVerifyUrl(process.env.PPMS_AGREEMENT_VERIFY_URL);
      const token = (process.env.PPMS_AGREEMENT_SERVICE_TOKEN || '').trim();
      if (!baseUrl || !token) {
        return null;
      }

      const url = new URL(
        `${baseUrl}/verify?agreementId=${encodeURIComponent(params.agreementId)}&intentRef=${encodeURIComponent(params.intentRef)}`,
      );
      const response = await fetch(url.toString(), {
        method: 'GET',
        redirect: 'error',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Astralink-Owner-Uid': params.ownerUid,
        },
        signal: AbortSignal.timeout(8000),
      });

      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error(`Canonical agreement verification failed (HTTP ${response.status}).`);
      }

      const data = (await response.json()) as Partial<CanonicalAgreementRecord> | null;
      const states=new Set(['missing','draft','pending_signature','executed','expired','revoked']);
      const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&v===v.trim();
      const date=(v:unknown)=>text(v,64)&&Number.isFinite(Date.parse(v));
      if(!data || typeof data!=='object' || Array.isArray(data) ||
        data.agreementId!==params.agreementId || data.intentRef!==params.intentRef ||
        data.ownerUid!==params.ownerUid || !text(data.planId,96) || !text(data.version,64) ||
        !text(data.status,32) || !states.has(data.status) ||
        (data.status==='executed' && (!text(data.termsHash,64)||!(/^[a-f0-9]{32}$/.test(data.termsHash))||
          !date(data.signedAt)||Date.parse(data.signedAt!)>Date.now())) ||
        (data.expiresAt!==undefined&&!date(data.expiresAt)) ||
        (data.revokedAt!==undefined&&!date(data.revokedAt))) {
        return null;
      }
      return {
        agreementId:data.agreementId,ownerUid:data.ownerUid,intentRef:data.intentRef,
        planId:data.planId.toLowerCase(),version:data.version,status:data.status,
        termsHash:typeof data.termsHash==='string'?data.termsHash:'',
        signedAt:data.signedAt,expiresAt:data.expiresAt,revokedAt:data.revokedAt,
        // Provider document URLs are not needed to authorize checkout.
      };
    },
  };
}

/**
 * Pure server-side evaluation of a canonical agreement against the bound
 * purchase intent and authenticated caller. Never trusts client flags.
 */
export function evaluateCanonicalAgreementRecord(params: {
  callerUid: string;
  intent: PurchaseIntentRecord;
  agreement: CanonicalAgreementRecord | null;
  now?: Date;
}): AgreementGateResult {
  const { callerUid, intent, agreement } = params;
  const now = params.now ?? new Date();

  if (!callerUid) {
    return {
      allowed: false,
      code: 'UNAUTHENTICATED',
      statusCode: 401,
      message: 'Authentication is required to verify your publishing agreement.',
      requiresResigning: false,
    };
  }

  if (intent.ownerUid !== callerUid) {
    return {
      allowed: false,
      code: 'WRONG_OWNER',
      statusCode: 403,
      message: 'This purchase intent belongs to a different author account.',
      requiresResigning: false,
    };
  }

  if (!agreement) {
    return {
      allowed: false,
      code: 'AGREEMENT_MISSING',
      statusCode: 403,
      message: 'No canonical publishing agreement record was found for this purchase intent.',
      requiresResigning: true,
    };
  }

  if (agreement.ownerUid !== callerUid) {
    return {
      allowed: false,
      code: 'WRONG_OWNER',
      statusCode: 403,
      message: 'The publishing agreement does not belong to the authenticated author account.',
      requiresResigning: false,
    };
  }

  if (agreement.status === 'revoked' || agreement.revokedAt) {
    return {
      allowed: false,
      code: 'AGREEMENT_REVOKED',
      statusCode: 403,
      message: 'This publishing agreement has been revoked and cannot be used for purchase.',
      requiresResigning: true,
    };
  }

  if (agreement.status === 'expired') {
    return {
      allowed: false,
      code: 'AGREEMENT_EXPIRED',
      statusCode: 403,
      message: 'This publishing agreement has expired. Please review and sign a current agreement.',
      requiresResigning: true,
    };
  }

  if (agreement.expiresAt) {
    const expiryMs = Date.parse(agreement.expiresAt);
    if (!Number.isFinite(expiryMs) || expiryMs <= now.getTime()) {
      return {
        allowed: false,
        code: 'AGREEMENT_EXPIRED',
        statusCode: 403,
        message: 'This publishing agreement has expired. Please sign an updated agreement.',
        requiresResigning: true,
      };
    }
  }

  if (agreement.status !== 'executed') {
    return {
      allowed: false,
      code: 'AGREEMENT_UNSIGNED',
      statusCode: 403,
      message:
        'Your Digital Publishing Agreement has not been executed yet. Complete signing before checkout.',
      requiresResigning: true,
    };
  }

  if (agreement.version !== intent.requiredAgreementVersion) {
    return {
      allowed: false,
      code: 'AGREEMENT_STALE_VERSION',
      statusCode: 409,
      message: `Agreement version ${agreement.version || 'unknown'} is outdated. Current required version is ${intent.requiredAgreementVersion}.`,
      requiresResigning: true,
    };
  }

  if (
    agreement.intentRef !== intent.intentRef ||
    agreement.planId.toLowerCase() !== intent.planId.toLowerCase()
  ) {
    return {
      allowed: false,
      code: 'AGREEMENT_SCOPE_MISMATCH',
      statusCode: 409,
      message:
        'The signed agreement does not match the selected publishing package or purchase intent. Re-signing is required.',
      requiresResigning: true,
    };
  }

  if (!agreement.termsHash || agreement.termsHash !== intent.termsHash) {
    return {
      allowed: false,
      code: 'TERMS_CHANGED_RESIGN_REQUIRED',
      statusCode: 409,
      message:
        'Package pricing, promotions, or manuscript terms changed after signing. Please re-sign the updated agreement.',
      requiresResigning: true,
    };
  }

  return {
    allowed: true,
    code: 'OK',
    statusCode: 200,
    message: 'Publishing agreement verified for this purchase intent.',
    requiresResigning: false,
  };
}

/**
 * Checks whether a client request attempted to inject or tamper with
 * server-authoritative pricing/agreement fields.
 */
export function detectClientPriceOrGateTampering(
  body: Record<string, unknown>,
): string | null {
  const forbiddenBodyFields = [
    'baseAmount',
    'gstAmount',
    'totalAmount',
    'priceNumeric',
    'discountAmount',
    'agreementAccepted',
    'agreementBypass',
    'skipAgreement',
  ];
  for (const field of forbiddenBodyFields) {
    if (body[field] !== undefined) {
      return `Client-supplied '${field}' is not permitted; totals and agreement verification are strictly server-authoritative.`;
    }
  }
  return null;
}

export function buildEstimateCartSnapshot(planId: string): PurchaseIntentCartSnapshot | null {
  const breakdown = calculatePlanCheckoutBreakdown(planId);
  if (!breakdown) return null;
  return {
    source: 'estimate_only',
    authoritative: false,
    planId: breakdown.plan.id,
    planName: breakdown.plan.name,
    currencyCode: breakdown.currency,
    subtotal: breakdown.baseAmount,
    discountTotal: 0,
    taxTotal: breakdown.gstAmount,
    taxIsEstimate: true,
    total: breakdown.totalAmount,
    promotions: [],
  };
}

export function buildMedusaCartSnapshot(cart: MedusaPlanCartSummary): PurchaseIntentCartSnapshot {
  return {
    source: 'medusa',
    authoritative: !cart.gstEstimated,
    cartId: cart.cartId,
    planId: cart.planId,
    planName: cart.planName,
    currencyCode: cart.currencyCode,
    subtotal: cart.subtotal,
    discountTotal: cart.discountTotal,
    taxTotal: cart.effectiveTaxAmount,
    taxIsEstimate: cart.gstEstimated,
    total: cart.effectiveTotalAmount,
    promotions: (cart.promotions || []).map((p) => ({
      code: p.code,
      isAutomatic: Boolean(p.isAutomatic),
    })),
    reconciledAt: new Date().toISOString(),
  };
}

/**
 * In-memory purchase intent registry keyed by `intentRef`, supporting clean
 * server-side verification, cart binding, and automated unit tests without
 * touching deployed Firestore rules or issuing real agreements.
 */
export class PurchaseIntentStore {
  private readonly intents = new Map<string, PurchaseIntentRecord>();
  private readonly intentRefByCartId = new Map<string, string>();
  private verifier: CanonicalAgreementVerifier;

  constructor(verifier?: CanonicalAgreementVerifier, record?: PurchaseIntentRecord) {
    if (record) {
      this.intents.set(record.intentRef, record);
      if (record.cart.cartId) this.intentRefByCartId.set(record.cart.cartId, record.intentRef);
    }
    this.verifier = verifier ?? createHttpCanonicalAgreementVerifier();
  }

  setVerifier(verifier: CanonicalAgreementVerifier): void {
    this.verifier = verifier;
  }

  getVerifier(): CanonicalAgreementVerifier {
    return this.verifier;
  }

  clear(): void {
    this.intents.clear();
    this.intentRefByCartId.clear();
  }

  getByIntentRef(intentRef: string): PurchaseIntentRecord | null {
    return this.intents.get(intentRef) ?? null;
  }

  getByCartId(cartId: string): PurchaseIntentRecord | null {
    const ref = this.intentRefByCartId.get(cartId);
    return ref ? (this.intents.get(ref) ?? null) : null;
  }

  upsertIntent(params: {
    intentRef: string;
    ownerUid: string;
    planId: string;
    bookTitle: string;
    authorName: string;
    authorEmail: string;
    authoritativePrice?: number;
  }): { record?: PurchaseIntentRecord; error?: string; statusCode?: number } {
    const existing = this.intents.get(params.intentRef);
    if (existing && existing.ownerUid !== params.ownerUid) {
      return {
        error: 'This purchase intent belongs to another author account.',
        statusCode: 403,
      };
    }

    const planDef = getCheckoutPlanById(params.planId);
    if (!planDef) {
      return { error: 'Please select a valid Astralink publishing plan.', statusCode: 400 };
    }

    const priceNumeric =
      typeof params.authoritativePrice === 'number' && params.authoritativePrice > 0
        ? params.authoritativePrice
        : planDef.priceNumeric;

    const estimateCart = buildEstimateCartSnapshot(planDef.id);
    if (!estimateCart) {
      return { error: 'Could not prepare publishing package summary.', statusCode: 400 };
    }

    const planChanged = Boolean(existing && existing.planId !== planDef.id);
    const activeCart =
      existing && !planChanged && existing.cart.source === 'medusa'
        ? existing.cart
        : estimateCart;

    if (planChanged && existing?.cart.cartId) {
      this.intentRefByCartId.delete(existing.cart.cartId);
    }

    const nextTermsHash = computeContractualTermsHash({
      planId: planDef.id,
      planPriceNumeric: priceNumeric,
      currencyCode: activeCart.currencyCode,
      bookTitle: params.bookTitle,
      authorName: params.authorName,
      promoCodes: activeCart.promotions.map((p) => p.code),
      netTotal: activeCart.source === 'medusa' ? activeCart.total : undefined,
    });

    const termsChanged = Boolean(existing && existing.termsHash !== nextTermsHash);
    const now = new Date().toISOString();

    const record: PurchaseIntentRecord = {
      intentRef: params.intentRef,
      ownerUid: params.ownerUid,
      planId: planDef.id,
      planName: planDef.name,
      planPriceNumeric: priceNumeric,
      currencyCode: activeCart.currencyCode,
      bookTitle: params.bookTitle.trim(),
      authorName: params.authorName.trim(),
      authorEmail: params.authorEmail.trim(),
      termsHash: nextTermsHash,
      requiredAgreementVersion: getRequiredAgreementVersion(),
      agreementId: existing?.agreementId,
      agreementStatus: existing?.agreementStatus || 'missing',
      agreementVersion: existing?.agreementVersion,
      agreementSignedAt: existing?.agreementSignedAt,
      agreementExpiresAt: existing?.agreementExpiresAt,
      agreementTermsHash: existing?.agreementTermsHash,
      agreementVerifiedAt: termsChanged ? undefined : existing?.agreementVerifiedAt,
      revalidationRequired:
        termsChanged || Boolean(existing?.revalidationRequired),
      cart: activeCart,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    if (this.intents.size >= 1000 && !existing) {
      const oldest = this.intents.keys().next().value;
      if (oldest) this.intents.delete(oldest);
    }
    this.intents.set(record.intentRef, record);
    return { record };
  }

  bindMedusaCart(
    intentRef: string,
    ownerUid: string,
    cart: MedusaPlanCartSummary,
  ): { record?: PurchaseIntentRecord; error?: string; statusCode?: number } {
    const existing = this.intents.get(intentRef);
    if (!existing) {
      return { error: 'Purchase intent was not found.', statusCode: 404 };
    }
    if (existing.ownerUid !== ownerUid) {
      return { error: 'This purchase intent belongs to another author account.', statusCode: 403 };
    }
    if (cart.planId && cart.planId.toLowerCase() !== existing.planId.toLowerCase()) {
      return {
        error: 'Cart package does not match the bound purchase intent plan.',
        statusCode: 409,
      };
    }

    const currentBinding = this.intentRefByCartId.get(cart.cartId);
    if (!cart.cartId || (currentBinding && currentBinding !== intentRef)) {
      return { error: 'Cart is already bound to another purchase intent or invalid.', statusCode: 409 };
    }

    if (existing.cart.cartId && existing.cart.cartId !== cart.cartId) {
      this.intentRefByCartId.delete(existing.cart.cartId);
    }

    const nextCart = buildMedusaCartSnapshot(cart);
    const nextTermsHash = computeContractualTermsHash({
      planId: existing.planId,
      planPriceNumeric: nextCart.subtotal,
      currencyCode: nextCart.currencyCode,
      bookTitle: existing.bookTitle,
      authorName: existing.authorName,
      promoCodes: nextCart.promotions.map((p) => p.code),
      netTotal: nextCart.total,
    });

    const termsChanged = nextTermsHash !== existing.termsHash;
    const updated: PurchaseIntentRecord = {
      ...existing,
      planPriceNumeric: nextCart.subtotal,
      currencyCode: nextCart.currencyCode,
      termsHash: nextTermsHash,
      cart: nextCart,
      revalidationRequired:
        termsChanged ||
        (Boolean(existing.agreementTermsHash) && existing.agreementTermsHash !== nextTermsHash),
      agreementVerifiedAt: termsChanged ? undefined : existing.agreementVerifiedAt,
      updatedAt: new Date().toISOString(),
    };

    this.intents.set(intentRef, updated);
    this.intentRefByCartId.set(cart.cartId, intentRef);
    return { record: updated };
  }

  async verifyIntentAgreement(params: {
    intentRef: string;
    callerUid: string;
    agreementId?: string;
    now?: Date;
  }): Promise<{ gate: AgreementGateResult; record?: PurchaseIntentRecord }> {
    const intent = this.intents.get(params.intentRef);
    if (!intent) {
      return {
        gate: {
          allowed: false,
          code: 'INTENT_NOT_FOUND',
          statusCode: 404,
          message: 'No purchase intent found for this reference.',
          requiresResigning: false,
        },
      };
    }

    if (intent.ownerUid !== params.callerUid) {
      return {
        gate: {
          allowed: false,
          code: 'WRONG_OWNER',
          statusCode: 403,
          message: 'This purchase intent belongs to a different author account.',
          requiresResigning: false,
        },
      };
    }

    if (!this.verifier.isConfigured()) {
      return {
        record: intent,
        gate: {
          allowed: false,
          code: 'SERVICE_UNAVAILABLE',
          statusCode: 503,
          message:
            'Canonical PPMS agreement verification service is not configured yet. Purchase remains disabled until connected.',
          requiresResigning: false,
        },
      };
    }

    const resolvedAgreementId = (params.agreementId || intent.agreementId || '').trim();
    if (!resolvedAgreementId) {
      return {
        record: intent,
        gate: {
          allowed: false,
          code: 'AGREEMENT_MISSING',
          statusCode: 403,
          message: 'A signed canonical agreement reference is required before checkout.',
          requiresResigning: true,
        },
      };
    }

    const agreement = await this.verifier.verifyAgreement({
      agreementId: resolvedAgreementId,
      intentRef: intent.intentRef,
      ownerUid: params.callerUid,
    });

    const gate = evaluateCanonicalAgreementRecord({
      callerUid: params.callerUid,
      intent,
      agreement: agreement?.agreementId === resolvedAgreementId ? agreement : null,
      now: params.now,
    });

    const nowIso = (params.now ?? new Date()).toISOString();
    // Never copy another owner's or another intent's agreement metadata into
    // the caller-visible purchase record, even when the gate correctly denies it.
    const scopedAgreement=agreement?.agreementId===resolvedAgreementId &&
      agreement.ownerUid===params.callerUid && agreement.intentRef===intent.intentRef ? agreement : null;
    const updated: PurchaseIntentRecord = {
      ...intent,
      agreementId: scopedAgreement?.agreementId ?? resolvedAgreementId,
      agreementStatus: scopedAgreement?.status ?? 'missing',
      agreementVersion: scopedAgreement?.version,
      agreementSignedAt: scopedAgreement?.signedAt,
      agreementExpiresAt: scopedAgreement?.expiresAt,
      agreementTermsHash: scopedAgreement?.termsHash,
      agreementVerifiedAt: gate.allowed ? nowIso : undefined,
      revalidationRequired: !gate.allowed && gate.requiresResigning,
      updatedAt: nowIso,
    };

    this.intents.set(intent.intentRef, updated);
    return { gate, record: updated };
  }

  /**
   * Authoritative server gate enforced by payment session creation and Medusa
   * cart completion endpoints so direct API calls can NEVER bypass an executed,
   * matching, current publishing agreement.
   */
  async assertPayableGate(params: {
    callerUid: string | null;
    intentRef?: string;
    agreementId?: string;
    planId?: string;
    medusaCartId?: string;
    now?: Date;
  }): Promise<{ gate: AgreementGateResult; record?: PurchaseIntentRecord }> {
    if (!params.callerUid) {
      return {
        gate: {
          allowed: false,
          code: 'UNAUTHENTICATED',
          statusCode: 401,
          message: 'Sign in with a verified Firebase account before creating a publishing payment session.',
          requiresResigning: false,
        },
      };
    }

    let intent: PurchaseIntentRecord | null = null;
    if (params.intentRef) {
      intent = this.intents.get(params.intentRef) ?? null;
    } else if (params.medusaCartId) {
      intent = this.getByCartId(params.medusaCartId);
    }

    if (!intent) {
      return {
        gate: {
          allowed: false,
          code: 'INTENT_NOT_FOUND',
          statusCode: 403,
          message:
            'A server-registered purchase intent with an executed publishing agreement is required before payment.',
          requiresResigning: true,
        },
      };
    }

    if (intent.ownerUid !== params.callerUid) {
      return {
        gate: {
          allowed: false,
          code: 'WRONG_OWNER',
          statusCode: 403,
          message: 'This purchase intent belongs to a different author account.',
          requiresResigning: false,
        },
      };
    }

    if (params.planId && intent.planId.toLowerCase() !== params.planId.toLowerCase()) {
      return {
        record: intent,
        gate: {
          allowed: false,
          code: 'AGREEMENT_SCOPE_MISMATCH',
          statusCode: 409,
          message: 'Requested plan does not match the purchase intent bound to your agreement.',
          requiresResigning: true,
        },
      };
    }

    if (
      params.medusaCartId &&
      intent.cart.cartId &&
      intent.cart.cartId !== params.medusaCartId
    ) {
      return {
        record: intent,
        gate: {
          allowed: false,
          code: 'CART_PLAN_MISMATCH',
          statusCode: 409,
          message: 'Medusa cart does not match the reconciled publishing cart for this purchase intent.',
          requiresResigning: true,
        },
      };
    }

    return this.verifyIntentAgreement({
      intentRef: intent.intentRef,
      callerUid: params.callerUid,
      agreementId: params.agreementId,
      now: params.now,
    });
  }
}

export const defaultPurchaseIntentStore = new PurchaseIntentStore();
