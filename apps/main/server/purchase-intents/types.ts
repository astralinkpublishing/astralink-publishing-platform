import type { MedusaPlanCartSummary } from '../../src/lib/medusaPlans';

export type CanonicalAgreementExecutionState =
  | 'missing'
  | 'draft'
  | 'pending_signature'
  | 'executed'
  | 'expired'
  | 'revoked';

export type AgreementVerificationReasonCode =
  | 'OK'
  | 'UNAUTHENTICATED'
  | 'WRONG_OWNER'
  | 'INTENT_NOT_FOUND'
  | 'SERVICE_UNAVAILABLE'
  | 'AGREEMENT_MISSING'
  | 'AGREEMENT_UNSIGNED'
  | 'AGREEMENT_EXPIRED'
  | 'AGREEMENT_REVOKED'
  | 'AGREEMENT_STALE_VERSION'
  | 'AGREEMENT_SCOPE_MISMATCH'
  | 'TERMS_CHANGED_RESIGN_REQUIRED'
  | 'CART_UNAVAILABLE'
  | 'CART_PLAN_MISMATCH'
  | 'PRICE_MANIPULATION_DETECTED';

/**
 * Canonical cross-app PPMS Agreement Verification Record returned by the
 * trusted Author Portal / PPMS agreement service (`PPMS_AGREEMENT_VERIFY_URL`).
 * Main never duplicates the agreement engine or rewrites approved clauses.
 */
export interface CanonicalAgreementRecord {
  agreementId: string;
  ownerUid: string;
  intentRef: string;
  planId: string;
  version: string;
  status: CanonicalAgreementExecutionState;
  termsHash: string;
  signedAt?: string;
  expiresAt?: string;
  revokedAt?: string;
  documentUrl?: string;
}

export interface PurchaseIntentCartSnapshot {
  source: 'medusa' | 'estimate_only';
  authoritative: boolean;
  cartId?: string;
  planId: string;
  planName: string;
  currencyCode: string;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  taxIsEstimate: boolean;
  total: number;
  promotions: Array<{ code: string; isAutomatic: boolean }>;
  reconciledAt?: string;
}

export interface PurchaseIntentRecord {
  intentRef: string;
  ownerUid: string;
  planId: string;
  planName: string;
  planPriceNumeric: number;
  currencyCode: string;
  bookTitle: string;
  authorName: string;
  authorEmail: string;
  termsHash: string;
  requiredAgreementVersion: string;
  agreementId?: string;
  agreementStatus: CanonicalAgreementExecutionState;
  agreementVersion?: string;
  agreementSignedAt?: string;
  agreementExpiresAt?: string;
  agreementTermsHash?: string;
  agreementVerifiedAt?: string;
  revalidationRequired: boolean;
  cart: PurchaseIntentCartSnapshot;
  createdAt: string;
  updatedAt: string;
}

export interface AgreementGateResult {
  allowed: boolean;
  code: AgreementVerificationReasonCode;
  statusCode: number;
  message: string;
  requiresResigning: boolean;
}

export interface CanonicalAgreementVerifier {
  isConfigured(): boolean;
  verifyAgreement(params: {
    agreementId: string;
    intentRef: string;
    ownerUid: string;
  }): Promise<CanonicalAgreementRecord | null>;
}

export interface AuthenticatedCaller {
  uid: string;
  email?: string;
  emailVerified?: boolean;
}

export type AuthTokenVerifier = (idToken: string) => Promise<AuthenticatedCaller | null>;
