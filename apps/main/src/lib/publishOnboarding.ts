import type { PublishingPlan } from '../data/publishingData';
import type { UserProfile } from '../services/userOrdersService';

export type PublishJourneyMode = 'enquire' | 'buy';

export type PurchaseStepId = 'plan' | 'signin' | 'brief' | 'review' | 'agreement';

export interface PurchaseStepMeta {
  id: PurchaseStepId;
  index: number;
  label: string;
  shortLabel: string;
}

export const PURCHASE_STEPS: readonly PurchaseStepMeta[] = [
  { id: 'plan', index: 1, label: 'Choose your plan', shortLabel: 'Plan' },
  { id: 'signin', index: 2, label: 'Sign in', shortLabel: 'Account' },
  { id: 'brief', index: 3, label: 'Book details', shortLabel: 'Details' },
  { id: 'review', index: 4, label: 'Review details', shortLabel: 'Review' },
  { id: 'agreement', index: 5, label: 'Agreement & payment', shortLabel: 'Agreement' },
] as const;

export const MANUSCRIPT_STAGES = [
  { value: 'Completed (Ready to Publish)', label: 'Complete and ready to publish' },
  { value: 'In Final Editing (Ready Soon)', label: 'In final editing' },
  { value: 'Handwritten Draft (Needs Typing)', label: 'Handwritten draft' },
  { value: 'Work in Progress (Planning Stage)', label: 'Still planning or writing' },
] as const;

export const BOOK_GENRES = [
  'Fiction',
  'Poetry / Shayari',
  'Non-Fiction / Academic',
  'Biography / Memoir',
  'Business & Entrepreneurship',
  'Self-Help / Spirituality',
  "Children's Book",
  'Other',
] as const;

export const PUBLISH_TIMELINES = [
  'As soon as possible',
  'Within 1–2 months',
  'Just exploring options',
] as const;

export const SAFE_DRAFT_STORAGE_KEY = 'astralink_publish_onboarding_safe_draft_v1';
export const SAFE_DRAFT_VERSION = 1;

/**
 * Keys that MUST NEVER be persisted to localStorage or URL parameters.
 * Billing details, government IDs, signatures, and payment credentials stay
 * strictly out of browser persistence and URL query strings.
 */
export const FORBIDDEN_PERSISTENCE_KEYS = new Set<string>([
  'gstin',
  'billingAddress',
  'pan',
  'panNumber',
  'aadhaar',
  'aadhaarNumber',
  'governmentId',
  'idNumber',
  'idDocument',
  'signature',
  'signatureDataUrl',
  'paymentId',
  'paymentsSessionId',
  'cardNumber',
  'cvv',
  'password',
  'token',
  'idToken',
]);

export interface SafePurchaseDraft {
  version: number;
  intentRef: string;
  planId: string;
  step: PurchaseStepId;
  authorUid: string | null;
  fullName: string;
  email: string;
  phone: string;
  whatsapp: string;
  useMobileForWhatsApp: boolean;
  bookTitle: string;
  manuscriptStatus: string;
  penName: string;
  language: string;
  genre: string;
  wordCount: string;
  publishTimeline: string;
  manuscriptNote: string;
  profilePrefillConsented: boolean;
  updatedAt: string;
}

/** Optional billing details kept strictly in React memory (never persisted). */
export interface EphemeralBillingDetails {
  billingAddress: string;
  gstin: string;
}

export type AgreementGateStatus = 'unsigned_pending' | 'verified_executed';

export interface PurchaseGateState {
  planId: string;
  authorUid: string | null;
  intentRef: string;
  agreementStatus: AgreementGateStatus;
}

export interface PaymentGateDecision {
  allowed: boolean;
  reason: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function generatePurchaseIntentRef(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? Array.from(crypto.getRandomValues(new Uint8Array(4)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase()
      : Math.floor(100000 + Math.random() * 900000).toString(16).toUpperCase();
  return `INT-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

export function isValidContactNumber(value: string): boolean {
  const trimmed = value.trim();
  return /^\+?[\d\s()-]+$/.test(trimmed) && /^\d{7,15}$/.test(trimmed.replace(/\D/g, ''));
}

export function isValidEmail(value: string): boolean {
  const trimmed = value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function isValidGstin(value: string): boolean {
  const trimmed = value.trim().toUpperCase();
  if (!trimmed) return true; // Optional field
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(trimmed);
}

export function normalizeSafePlanId(
  rawPlanId: string | undefined | null,
  plans: readonly PublishingPlan[],
  allowUnsure = false,
): string {
  const normalized = (rawPlanId || '').trim().toLowerCase();
  if (allowUnsure && (!normalized || normalized === 'unsure')) {
    return 'unsure';
  }
  const match = plans.find((plan) => plan.id === normalized);
  if (match) return match.id;
  if (allowUnsure) return 'unsure';
  return plans.find((plan) => plan.featured)?.id || plans[0]?.id || 'galaxy';
}

/** Preserve an unavailable explicitly selected package instead of silently choosing another. */
export function resolvePurchasePlanId(rawPlanId: string | undefined | null, plans: readonly PublishingPlan[]): string {
  const raw = (rawPlanId || '').trim().toLowerCase();
  if (raw && raw !== 'unsure') return /^[a-z0-9_-]{1,32}$/.test(raw) ? raw : '';
  return normalizeSafePlanId(undefined, plans, false);
}

export function buildSafePublishSearchParams(
  planId: string | undefined,
  mode: PublishJourneyMode,
): string {
  const params = new URLSearchParams();
  const cleanPlan = (planId || '').trim().toLowerCase();
  if (cleanPlan && /^[a-z0-9_-]{1,32}$/.test(cleanPlan)) {
    params.set('plan', cleanPlan);
  }
  params.set('mode', mode === 'buy' ? 'buy' : 'enquire');
  return params.toString();
}

export function createInitialSafeDraft(
  planId: string,
  authorUid: string | null = null,
): SafePurchaseDraft {
  return {
    version: SAFE_DRAFT_VERSION,
    intentRef: generatePurchaseIntentRef(),
    planId,
    step: 'plan',
    authorUid,
    fullName: '',
    email: '',
    phone: '',
    whatsapp: '',
    useMobileForWhatsApp: true,
    bookTitle: '',
    manuscriptStatus: '',
    penName: '',
    language: '',
    genre: '',
    wordCount: '',
    publishTimeline: '',
    manuscriptNote: '',
    profilePrefillConsented: false,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Strips any unknown or sensitive keys before saving to localStorage so
 * government IDs, GSTIN, billing addresses, signatures, or payment fields can
 * never leak into browser persistence.
 */
export function sanitizeDraftForStorage(
  input: SafePurchaseDraft & Record<string, unknown>,
): SafePurchaseDraft {
  const validSteps: PurchaseStepId[] = ['plan', 'signin', 'brief', 'review', 'agreement'];
  const step: PurchaseStepId = validSteps.includes(input.step) ? input.step : 'plan';

  const sanitized: SafePurchaseDraft = {
    version: SAFE_DRAFT_VERSION,
    intentRef: String(input.intentRef || generatePurchaseIntentRef()).slice(0, 64),
    planId: String(input.planId || '').trim().toLowerCase().slice(0, 32),
    step,
    authorUid: input.authorUid ? String(input.authorUid).slice(0, 128) : null,
    fullName: String(input.fullName || '').slice(0, 120),
    email: String(input.email || '').slice(0, 160),
    phone: String(input.phone || '').slice(0, 24),
    whatsapp: String(input.whatsapp || '').slice(0, 24),
    useMobileForWhatsApp: Boolean(input.useMobileForWhatsApp),
    bookTitle: String(input.bookTitle || '').slice(0, 180),
    manuscriptStatus: String(input.manuscriptStatus || '').slice(0, 80),
    penName: String(input.penName || '').slice(0, 120),
    language: String(input.language || '').slice(0, 60),
    genre: String(input.genre || '').slice(0, 80),
    wordCount: String(input.wordCount || '').slice(0, 40),
    publishTimeline: String(input.publishTimeline || '').slice(0, 60),
    manuscriptNote: String(input.manuscriptNote || '').slice(0, 1200),
    profilePrefillConsented: Boolean(input.profilePrefillConsented),
    updatedAt: new Date().toISOString(),
  };

  return sanitized;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function saveSafePurchaseDraft(
  draft: SafePurchaseDraft,
  storage: StorageLike | null = resolveDefaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    const clean = sanitizeDraftForStorage(draft as SafePurchaseDraft & Record<string, unknown>);
    storage.setItem(SAFE_DRAFT_STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

/** A saved signed-in draft must never be used by a different or signed-out account. */
export function canResumePurchaseDraft(draft: SafePurchaseDraft | null, uid: string | null, explicitPlanId?: string): draft is SafePurchaseDraft {
  return Boolean(draft && (!draft.authorUid || draft.authorUid === uid) && (!explicitPlanId || draft.planId === explicitPlanId));
}

export function loadSafePurchaseDraft(
  storage: StorageLike | null = resolveDefaultStorage(),
): SafePurchaseDraft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SAFE_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SafePurchaseDraft> | null;
    if (!parsed || parsed.version !== SAFE_DRAFT_VERSION || !parsed.intentRef) {
      return null;
    }
    return sanitizeDraftForStorage({
      ...createInitialSafeDraft(parsed.planId || ''),
      ...parsed,
    } as SafePurchaseDraft & Record<string, unknown>);
  } catch {
    return null;
  }
}

export function clearSafePurchaseDraft(
  storage: StorageLike | null = resolveDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(SAFE_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Applies saved Firebase profile fields ONLY when the user has explicitly
 * consented, and NEVER overwrites values the author has already typed.
 */
export function applyConsentedProfilePrefill(
  draft: SafePurchaseDraft,
  profile: Pick<UserProfile, 'displayName' | 'email' | 'phone' | 'whatsapp' | 'penName'> | null,
  consented: boolean,
): SafePurchaseDraft {
  if (!consented || !profile) {
    return draft;
  }
  return {
    ...draft,
    profilePrefillConsented: true,
    fullName: draft.fullName.trim() ? draft.fullName : (profile.displayName || '').trim(),
    email: draft.email.trim() ? draft.email : (profile.email || '').trim(),
    phone: draft.phone.trim() ? draft.phone : (profile.phone || '').trim(),
    whatsapp: draft.whatsapp.trim()
      ? draft.whatsapp
      : (profile.whatsapp || profile.phone || '').trim(),
    penName: draft.penName.trim() ? draft.penName : (profile.penName || '').trim(),
  };
}

export interface EnquiryInput {
  fullName: string;
  email: string;
  phone: string;
  whatsapp: string;
  useMobileForWhatsApp: boolean;
  bookTitle: string;
  manuscriptStatus: string;
}

export function validateAuthorAndBriefFields(
  input: EnquiryInput,
  billing?: EphemeralBillingDetails,
): ValidationResult {
  const errors: Record<string, string> = {};

  if (input.fullName.trim().length < 2) {
    errors.fullName = 'Enter your full name (at least 2 characters).';
  }
  if (!isValidEmail(input.email)) {
    errors.email = 'Enter a valid email address.';
  }
  if (!isValidContactNumber(input.phone)) {
    errors.phone = 'Enter 7 to 15 digits. You can include a country code.';
  }
  if (!input.useMobileForWhatsApp && !isValidContactNumber(input.whatsapp)) {
    errors.whatsapp = 'Enter a valid WhatsApp number (7 to 15 digits).';
  }
  if (input.bookTitle.trim().length < 2) {
    errors.bookTitle = 'Enter your working book title.';
  }
  if (!input.manuscriptStatus.trim()) {
    errors.manuscriptStatus = 'Select your current manuscript stage.';
  }
  if (billing?.gstin?.trim() && !isValidGstin(billing.gstin)) {
    errors.gstin = 'Enter a valid 15-character Indian GSTIN or leave this blank.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validatePurchaseStep(
  step: PurchaseStepId,
  draft: SafePurchaseDraft,
  plans: readonly PublishingPlan[],
  billing?: EphemeralBillingDetails,
): ValidationResult {
  if (step === 'plan') {
    const matched = plans.some((p) => p.id === draft.planId);
    return matched
      ? { valid: true, errors: {} }
      : { valid: false, errors: { planId: 'Select a publishing plan to continue.' } };
  }

  if (step === 'signin') {
    return draft.authorUid
      ? { valid: true, errors: {} }
      : { valid: false, errors: { auth: 'Sign in with your Astralink account to continue.' } };
  }

  if (step === 'brief') {
    return validateAuthorAndBriefFields(draft, billing);
  }

  if (step === 'review') {
    const planCheck = validatePurchaseStep('plan', draft, plans);
    const authCheck = validatePurchaseStep('signin', draft, plans);
    const briefCheck = validatePurchaseStep('brief', draft, plans, billing);
    const errors = { ...planCheck.errors, ...authCheck.errors, ...briefCheck.errors };
    return { valid: Object.keys(errors).length === 0, errors };
  }

  return { valid: true, errors: {} };
}

/**
 * Phase 02 non-negotiable release gate:
 * An unsigned purchase can NEVER bypass the required agreement step, and no
 * payment session may be created until the canonical agreement is executed
 * and verified server-side (implemented in Phase 03 / Phase 04).
 */
export function evaluatePurchasePaymentGate(state: PurchaseGateState): PaymentGateDecision {
  if (!state.planId) {
    return { allowed: false, reason: 'A valid publishing plan must be selected first.' };
  }
  if (!state.authorUid) {
    return { allowed: false, reason: 'Authenticated author identity is required.' };
  }
  if (!state.intentRef) {
    return { allowed: false, reason: 'Purchase intent reference is missing.' };
  }
  if (state.agreementStatus !== 'verified_executed') {
    return {
      allowed: false,
      reason:
        'Publishing agreement has not been executed and verified yet. Payment remains locked until agreement verification completes.',
    };
  }
  return { allowed: true, reason: 'Verified agreement allows proceeding to checkout.' };
}

export function computeEnquiryFingerprint(input: {
  fullName: string;
  email: string;
  phone: string;
  bookTitle: string;
  selectedPlanId: string;
  manuscriptStatus: string;
}): string {
  return [
    input.fullName.trim().toLowerCase(),
    input.email.trim().toLowerCase(),
    input.phone.replace(/\D/g, ''),
    input.bookTitle.trim().toLowerCase(),
    input.selectedPlanId.trim().toLowerCase(),
    input.manuscriptStatus.trim().toLowerCase(),
  ].join('|');
}
