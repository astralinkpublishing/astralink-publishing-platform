import { describe, expect, it, vi } from 'vitest';
import { PUBLISHING_PLANS } from '../../src/data/publishingData';
import {
  FORBIDDEN_PERSISTENCE_KEYS,
  SAFE_DRAFT_STORAGE_KEY,
  applyConsentedProfilePrefill,
  buildSafePublishSearchParams,
  clearSafePurchaseDraft,
  canResumePurchaseDraft,
  computeEnquiryFingerprint,
  createInitialSafeDraft,
  evaluatePurchasePaymentGate,
  loadSafePurchaseDraft,
  normalizeSafePlanId,
  resolvePurchasePlanId,
  sanitizeDraftForStorage,
  saveSafePurchaseDraft,
  validateAuthorAndBriefFields,
  validatePurchaseStep,
  type StorageLike,
} from '../../src/lib/publishOnboarding';
import { submitPublicForm } from '../../src/services/publicSubmissionService';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe('Phase 02: Separated Free Enquiry & Deep Links', () => {
  it('normalizes deep-link plan IDs safely for enquiry vs purchase mode', () => {
    expect(normalizeSafePlanId('galaxy', PUBLISHING_PLANS, false)).toBe('galaxy');
    expect(normalizeSafePlanId('unsure', PUBLISHING_PLANS, true)).toBe('unsure');
    expect(normalizeSafePlanId('unsure', PUBLISHING_PLANS, false)).not.toBe('unsure');
    expect(normalizeSafePlanId('invalid-plan', PUBLISHING_PLANS, true)).toBe('unsure');

    expect(buildSafePublishSearchParams('orbit', 'buy')).toBe('plan=orbit&mode=buy');
    expect(buildSafePublishSearchParams('unsure', 'enquire')).toBe('plan=unsure&mode=enquire');
    // Malicious/oversized query inputs must never enter URL params
    expect(buildSafePublishSearchParams('orbit&gstin=08AAAAA0000A1Z5', 'buy')).toBe('mode=buy');
  });

  it('detects duplicate enquiry submissions via stable fingerprint', () => {
    const first = computeEnquiryFingerprint({
      fullName: 'Aarav Sharma',
      email: 'aarav@example.com',
      phone: '+91 98765 43210',
      bookTitle: 'Echoes of Dawn',
      selectedPlanId: 'galaxy',
      manuscriptStatus: 'Completed (Ready to Publish)',
    });
    const duplicate = computeEnquiryFingerprint({
      fullName: '  aarav sharma ',
      email: 'AARAV@EXAMPLE.COM',
      phone: '919876543210',
      bookTitle: 'Echoes of Dawn',
      selectedPlanId: 'GALAXY',
      manuscriptStatus: 'Completed (Ready to Publish)',
    });
    const differentBook = computeEnquiryFingerprint({
      fullName: 'Aarav Sharma',
      email: 'aarav@example.com',
      phone: '+91 98765 43210',
      bookTitle: 'Second Draft',
      selectedPlanId: 'galaxy',
      manuscriptStatus: 'Completed (Ready to Publish)',
    });

    expect(first).toBe(duplicate);
    expect(first).not.toBe(differentBook);
  });

  it('submits synthetic free enquiry honestly and preserves source attribution', async () => {
    const savedDocs: Array<{ id: string; payload: Record<string, unknown> }> = [];
    const saveToFirestore = vi.fn(async (id: string, payload: Record<string, unknown>) => {
      savedDocs.push({ id, payload });
    });
    const sendToWeb3Forms = vi.fn(async () => true);

    const res = await submitPublicForm(
      {
        submissionId: 'APP-SYNTH-001',
        emailSubject: 'New Publishing Application (APP-SYNTH-001)',
        fromName: 'Astralink Publishing Desk',
        replyTo: 'author.synth@example.com',
        firestorePayload: {
          applicationId: 'APP-SYNTH-001',
          type: 'Book Publishing Application',
          source: 'publish-with-us',
          status: 'New Application',
          name: 'Meera Nair',
          bookTitle: 'Monsoon Letters',
        },
      },
      { saveToFirestore, sendToWeb3Forms },
    );

    expect(res.ok).toBe(true);
    expect(res.firestoreSaved).toBe(true);
    expect(res.emailDelivered).toBe(true);
    expect(savedDocs[0]?.payload.source).toBe('publish-with-us');
  });
});

describe('Phase 02: Consented Prefill, Validation, Back/Edit & Resume', () => {
  const syntheticProfile = {
    displayName: 'Kavya Rao',
    email: 'kavya.rao@example.com',
    phone: '+91 98290 11223',
    whatsapp: '+91 98290 11223',
    penName: 'K. Rao',
  };

  it('only prefills saved profile fields with explicit consent and never overwrites user edits', () => {
    const draft = createInitialSafeDraft('galaxy', 'uid_synth_01');
    draft.fullName = 'Custom Typed Name';

    const withoutConsent = applyConsentedProfilePrefill(draft, syntheticProfile, false);
    expect(withoutConsent.email).toBe('');
    expect(withoutConsent.fullName).toBe('Custom Typed Name');

    const withConsent = applyConsentedProfilePrefill(draft, syntheticProfile, true);
    expect(withConsent.profilePrefillConsented).toBe(true);
    expect(withConsent.fullName).toBe('Custom Typed Name'); // User value preserved
    expect(withConsent.email).toBe('kavya.rao@example.com');
    expect(withConsent.phone).toBe('+91 98290 11223');
    expect(withConsent.penName).toBe('K. Rao');
  });

  it('validates each onboarding step and optional GSTIN accurately', () => {
    const draft = createInitialSafeDraft('nova', null);

    expect(validatePurchaseStep('plan', draft, PUBLISHING_PLANS).valid).toBe(true);
    expect(validatePurchaseStep('signin', draft, PUBLISHING_PLANS).valid).toBe(false);

    draft.authorUid = 'uid_synth_02';
    expect(validatePurchaseStep('signin', draft, PUBLISHING_PLANS).valid).toBe(true);

    const invalidBrief = validatePurchaseStep('brief', draft, PUBLISHING_PLANS);
    expect(invalidBrief.valid).toBe(false);
    expect(invalidBrief.errors.fullName).toBeTruthy();
    expect(invalidBrief.errors.email).toBeTruthy();
    expect(invalidBrief.errors.phone).toBeTruthy();
    expect(invalidBrief.errors.bookTitle).toBeTruthy();
    expect(invalidBrief.errors.manuscriptStatus).toBeTruthy();

    draft.fullName = 'Rohan Verma';
    draft.email = 'rohan@example.com';
    draft.phone = '+91 9876543210';
    draft.bookTitle = 'The Copper Compass';
    draft.manuscriptStatus = 'Completed (Ready to Publish)';

    const badGstin = validateAuthorAndBriefFields(draft, {
      billingAddress: 'Jaipur, RJ',
      gstin: 'INVALID-GST',
    });
    expect(badGstin.valid).toBe(false);
    expect(badGstin.errors.gstin).toBeTruthy();

    const validBrief = validateAuthorAndBriefFields(draft, {
      billingAddress: 'Jaipur, RJ',
      gstin: '08AAAAA0000A1Z5',
    });
    expect(validBrief.valid).toBe(true);
  });

  it('resumes safe draft across reload while strictly stripping all sensitive keys from storage', () => {
    const storage = createMemoryStorage();
    const draft = createInitialSafeDraft('infinity', 'uid_synth_03');
    draft.step = 'review';
    draft.fullName = 'Ananya Joshi';
    draft.email = 'ananya@example.com';
    draft.phone = '+91 9988776655';
    draft.bookTitle = 'Starlight Trails';
    draft.manuscriptStatus = 'In Final Editing (Ready Soon)';

    // Simulate accidental sensitive fields attached to draft object
    const tainted = {
      ...draft,
      gstin: '08AAAAA0000A1Z5',
      billingAddress: '42 Secret Lane, Jaipur',
      aadhaar: '1234-5678-9012',
      pan: 'ABCDE1234F',
      signatureDataUrl: 'data:image/png;base64,SENSITIVE',
      paymentId: 'pay_secret_123',
    };

    const sanitized = sanitizeDraftForStorage(tainted);
    for (const forbidden of FORBIDDEN_PERSISTENCE_KEYS) {
      expect(Object.prototype.hasOwnProperty.call(sanitized, forbidden)).toBe(false);
    }

    expect(saveSafePurchaseDraft(tainted, storage)).toBe(true);
    const rawStored = storage.store.get(SAFE_DRAFT_STORAGE_KEY) || '';
    expect(rawStored).not.toContain('08AAAAA0000A1Z5');
    expect(rawStored).not.toContain('42 Secret Lane');
    expect(rawStored).not.toContain('1234-5678-9012');
    expect(rawStored).not.toContain('ABCDE1234F');
    expect(rawStored).not.toContain('SENSITIVE');
    expect(rawStored).not.toContain('pay_secret_123');

    const resumed = loadSafePurchaseDraft(storage);
    expect(resumed).not.toBeNull();
    expect(resumed?.intentRef).toBe(draft.intentRef);
    expect(resumed?.planId).toBe('infinity');
    expect(resumed?.authorUid).toBe('uid_synth_03');
    expect(resumed?.step).toBe('review');
    expect(resumed?.bookTitle).toBe('Starlight Trails');

    clearSafePurchaseDraft(storage);
    expect(loadSafePurchaseDraft(storage)).toBeNull();
  });
});

describe('Phase 02: Non-Negotiable Unsigned Purchase Agreement Gate', () => {
  it('blocks payment whenever agreement is unsigned or identity/intent is incomplete', () => {
    const unsignedDecision = evaluatePurchasePaymentGate({
      planId: 'galaxy',
      authorUid: 'uid_synth_04',
      intentRef: 'INT-SYNTH-004',
      agreementStatus: 'unsigned_pending',
    });
    expect(unsignedDecision.allowed).toBe(false);
    expect(unsignedDecision.reason.toLowerCase()).toContain('agreement');

    const noUserDecision = evaluatePurchasePaymentGate({
      planId: 'galaxy',
      authorUid: null,
      intentRef: 'INT-SYNTH-004',
      agreementStatus: 'verified_executed',
    });
    expect(noUserDecision.allowed).toBe(false);

    const noPlanDecision = evaluatePurchasePaymentGate({
      planId: '',
      authorUid: 'uid_synth_04',
      intentRef: 'INT-SYNTH-004',
      agreementStatus: 'verified_executed',
    });
    expect(noPlanDecision.allowed).toBe(false);
  });
});


describe('Publishing journey account isolation', () => {
  it('resumes an owned draft only for its owner', () => {
    const draft = createInitialSafeDraft('orbit', 'author-a');
    expect(canResumePurchaseDraft(draft, 'author-a')).toBe(true);
    expect(canResumePurchaseDraft(draft, 'author-b')).toBe(false);
    expect(canResumePurchaseDraft(draft, null)).toBe(false);
  });
  it('allows a guest draft but not an unrelated explicit plan', () => {
    const draft = createInitialSafeDraft('orbit', null);
    expect(canResumePurchaseDraft(draft, null)).toBe(true);
    expect(canResumePurchaseDraft(draft, 'author-a', 'orbit')).toBe(true);
    expect(canResumePurchaseDraft(draft, 'author-a', 'nova')).toBe(false);
    expect(canResumePurchaseDraft(null, 'author-a')).toBe(false);
  });
});

it('preserves an unavailable purchase plan instead of substituting a different plan',()=>{
 const available=PUBLISHING_PLANS.filter(plan=>plan.id!=='orbit');
 expect(resolvePurchasePlanId('orbit',available)).toBe('orbit');
 expect(resolvePurchasePlanId('orbit',[])).toBe('orbit');
 expect(resolvePurchasePlanId('ORBIT',available)).toBe('orbit');
 expect(resolvePurchasePlanId('orbit&gstin=private',available)).toBe('');
 const draft=createInitialSafeDraft('orbit','owner');
 expect(validatePurchaseStep('plan',draft,available).valid).toBe(false);
});
