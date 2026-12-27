import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { TEST_AUTHORITATIVE_PLAN_CATALOG as planCatalog } from './fixtures/publishing-plan-catalog.mjs';
import { createTransactionalFirestoreAdapter } from '../server/foundation/transactions.mjs';
import {
  computeServerCanonicalAgreementSha256,
  createFailClosedCanonicalSignatureVerifier,
  createFailClosedPaymentProviderAdapter,
} from '../server/foundation/canonicalVerification.mjs';
import {
  PUBLISHING_REQUEST_ACTIVE_KEY_COLLECTION,
  PUBLISHING_REQUEST_AUDIT_COLLECTION,
  PUBLISHING_REQUEST_COLLECTION,
  createPublishingRequestService,
} from '../server/publishing-requests/repository.mjs';
import { createPublishingRequestApiHandler } from '../server/publishing-requests/apiHandler.mjs';
import { ConnectedPublishingRequestAdapter } from '../src/backend/repositories.ts';

const NOW = '2026-12-07T09:00:00.000Z';

const ADMIN_ACTOR = {
  uid: 'uid_admin_ft1a',
  email: 'ops.admin@astralinkpublishing.com',
  emailVerified: true,
  role: 'admin',
  authorId: null,
  suspended: false,
  revoked: false,
  tokenExpiresAtMs: Date.now() + 3600_000,
};

const AUTHOR_A = {
  uid: 'uid_author_ft1a_A',
  email: 'ananya.sharma@example.com',
  emailVerified: true,
  role: 'author',
  authorId: 'A101',
  suspended: false,
  revoked: false,
  tokenExpiresAtMs: Date.now() + 3600_000,
};

const AUTHOR_B = {
  uid: 'uid_author_ft1a_B',
  email: 'rohan.verma@example.com',
  emailVerified: true,
  role: 'author',
  authorId: 'A102',
  suspended: false,
  revoked: false,
  tokenExpiresAtMs: Date.now() + 3600_000,
};

const CUSTOMER_ACTOR = {
  uid: 'uid_customer_ft1a',
  email: 'customer@example.com',
  emailVerified: true,
  role: 'customer',
  authorId: null,
  suspended: false,
  revoked: false,
  tokenExpiresAtMs: Date.now() + 3600_000,
};

function createTrustedTestVerifier(mode: 'accept' | 'reject' = 'accept') {
  return {
    configured: true,
    provider: 'test_main30_canonical_verifier',
    async verifyExecution(req: {
      executedAgreementRef: string;
      expectedCanonicalSha256: string;
      verificationToken: string | null;
    }) {
      if (mode === 'reject' || req.verificationToken === 'bad-token') {
        return {
          verified: false,
          verificationSource: 'trusted_server',
          verifiedSignatureStatus: 'authoritative_verified',
          serverVerificationId: '',
          executedAgreementRef: req.executedAgreementRef,
          canonicalAgreementSha256: req.expectedCanonicalSha256,
          verifiedAt: NOW,
          reason: 'Signature record not confirmed by Main 30 canonical service.',
        };
      }
      return {
        verified: true,
        verificationSource: 'trusted_server',
        verifiedSignatureStatus: 'authoritative_verified',
        serverVerificationId: 'M30-VER-9901',
        executedAgreementRef: req.executedAgreementRef,
        canonicalAgreementSha256: req.expectedCanonicalSha256,
        verifiedAt: NOW,
      };
    },
  };
}

function createConfiguredTestPaymentProvider() {
  return {
    configured: true,
    provider: 'zoho_payments_test',
    async assertReadyForPayment() {
      return { provider: 'zoho_payments_test', ready: true as const };
    },
  };
}

describe('Fast Track 1A — Publishing Requests & Agreement Backend Integration', () => {
  it('supports persistent creation, editing, search, stage filtering, and bounded cursor pagination', async () => {
    const db = createTransactionalFirestoreAdapter();
    let tick = 0;
    const service = createPublishingRequestService({
      db,
      planCatalog,
      clock: () => `2026-12-07T09:00:0${tick++}.000Z`,
    });

    const created1 = await service.createPublishingRequest(
      AUTHOR_A,
      {
        source: 'online_request',
        planId: 'infinity_v1',
        authorName: 'Ananya Sharma',
        authorEmail: AUTHOR_A.email,
        authorPhone: '+91-9811111111',
        bookTitle: 'Monsoon Echoes',
        manuscriptSummary: '72,000 words literary fiction.',
        customRequirements: 'Include bilingual foreword.',
      },
      { idempotencyKey: 'ft1a-create-1' },
    );
    assert.equal(created1.created, true);
    assert.equal(created1.request.selectedPlanSnapshot.basePricePaise, 1_850_000);
    assert.equal(created1.request.agreementRevisions?.length, 1);

    await service.createPublishingRequest(
      AUTHOR_A,
      {
        source: 'online_request',
        planId: 'elite_v1',
        authorName: 'Ananya Sharma',
        authorEmail: AUTHOR_A.email,
        bookTitle: 'Desert Lanterns',
      },
      { idempotencyKey: 'ft1a-create-2' },
    );

    await service.createPublishingRequest(
      ADMIN_ACTOR,
      {
        source: 'offline',
        planId: 'infinity_v1',
        authorName: 'Rohan Verma',
        authorEmail: AUTHOR_B.email,
        bookTitle: 'Monsoon Bridges',
      },
      { idempotencyKey: 'ft1a-create-3' },
    );

    // Author edits own request details & adds a requested change; selectedPlanSnapshot stays immutable
    const edited = await service.updatePublishingRequestDetails(AUTHOR_A, created1.request.id, {
      expectedRevision: 1,
      bookTitle: 'Monsoon Echoes (Revised)',
      authorPhone: '+91-9822222222',
      addRequestedChange: { summary: 'Add hardcover proof copy' },
    });
    assert.equal(edited.revision, 2);
    assert.equal(edited.bookTitle, 'Monsoon Echoes (Revised)');
    assert.equal(edited.requestedChanges.length, 1);
    assert.equal(edited.selectedPlanSnapshot.basePricePaise, 1_850_000);

    // Search + bounded pagination (limit=1 across two "monsoon" matches)
    const searchPage1 = await service.listPublishingRequests(ADMIN_ACTOR, {
      search: 'monsoon',
      limit: 1,
    });
    assert.equal(searchPage1.items.length, 1);
    assert.ok(searchPage1.nextCursor);

    const searchPage2 = await service.listPublishingRequests(ADMIN_ACTOR, {
      search: 'monsoon',
      limit: 1,
      cursor: searchPage1.nextCursor,
    });
    assert.equal(searchPage2.items.length, 1);
    assert.notEqual(searchPage1.items[0].id, searchPage2.items[0].id);

    // Author search is strictly scoped to own records
    const authorSearch = await service.listPublishingRequests(AUTHOR_A, {
      search: 'monsoon',
      limit: 10,
    });
    assert.equal(authorSearch.items.length, 1);
    assert.equal(authorSearch.items[0].authorUid, AUTHOR_A.uid);
  });

  it('persists consultations, staff assignment, and strictly isolates internal notes/messages from authors', async () => {
    const db = createTransactionalFirestoreAdapter();
    const service = createPublishingRequestService({ db, planCatalog, clock: () => NOW });

    const { request } = await service.createPublishingRequest(
      AUTHOR_A,
      {
        source: 'online_request',
        planId: 'infinity_v1',
        authorName: 'Ananya Sharma',
        authorEmail: AUTHOR_A.email,
        bookTitle: 'River Song',
      },
      { idempotencyKey: 'ft1a-notes-1' },
    );

    const assigned = await service.updatePublishingRequestReview(ADMIN_ACTOR, request.id, {
      expectedRevision: 1,
      stage: 'under_review',
      coordinatorName: 'Meera Nair',
      coordinatorUid: ADMIN_ACTOR.uid,
      followUpDate: '2026-12-20',
      internalNotes: 'CONFIDENTIAL_DISCOUNT_FLOOR_15000',
    });
    assert.equal(assigned.stage, 'under_review');
    assert.equal(assigned.followUpDate, '2026-12-20');

    // Logging consultation auto-advances under_review -> consultation
    const consulted = await service.addConsultation(ADMIN_ACTOR, request.id, {
      expectedRevision: assigned.revision,
      channel: 'Video call',
      summary: 'Discussed hardcover add-on and 2-part installment schedule.',
      followUpDate: '2026-12-22',
    });
    assert.equal(consulted.stage, 'consultation');
    assert.equal(consulted.consultations?.length, 1);
    assert.equal(consulted.followUpDate, '2026-12-22');

    // Staff posts both an internal-only note and an author-visible reply
    const withInternal = await service.addNegotiationMessage(ADMIN_ACTOR, request.id, {
      expectedRevision: consulted.revision,
      visibility: 'internal_only',
      body: 'INTERNAL_MARGIN_CHECK_DO_NOT_SHARE',
    });
    const withPublic = await service.addNegotiationMessage(ADMIN_ACTOR, request.id, {
      expectedRevision: withInternal.revision,
      visibility: 'author_visible',
      body: 'Sharing revised quote with two installments.',
    });
    assert.equal(withPublic.messages?.length, 2);

    // Author CANNOT post internal_only messages
    await assert.rejects(
      () =>
        service.addNegotiationMessage(AUTHOR_A, request.id, {
          expectedRevision: withPublic.revision,
          visibility: 'internal_only',
          body: 'Trying to inject private note',
        }),
      (err: { status?: number; code?: string }) => err.status === 403 && err.code === 'FORBIDDEN',
    );

    // Author CAN read own request, but internalNotes, coordinatorUid, and internal_only messages are stripped
    const authorRead = await service.getPublishingRequest(AUTHOR_A, request.id);
    assert.equal(authorRead.internalNotes, '');
    assert.equal(authorRead.coordinatorUid, null);
    assert.equal(authorRead.messages?.length, 1);
    assert.equal(authorRead.messages?.[0].visibility, 'author_visible');
    assert.equal(authorRead.messages?.[0].body, 'Sharing revised quote with two installments.');

    // Author B cannot post messages or view Author A's request
    await assert.rejects(
      () =>
        service.addNegotiationMessage(AUTHOR_B, request.id, {
          expectedRevision: withPublic.revision,
          visibility: 'author_visible',
          body: 'Cross-author message',
        }),
      (err: { status?: number }) => err.status === 403,
    );
  });

  it('enforces integer-paise agreement customization, flexible payment schedule sums, revision history, approval, and immutable snapshot preservation', async () => {
    const db = createTransactionalFirestoreAdapter();
    const service = createPublishingRequestService({
      db,
      planCatalog,
      signatureVerifier: createTrustedTestVerifier('accept'),
      paymentProvider: createConfiguredTestPaymentProvider(),
      clock: () => NOW,
    });

    const { request } = await service.createPublishingRequest(
      AUTHOR_A,
      {
        source: 'online_request',
        planId: 'infinity_v1', // 1,850,000 paise (₹18,500)
        authorName: 'Ananya Sharma',
        authorEmail: AUTHOR_A.email,
        bookTitle: 'Silent Horizon',
      },
      { idempotencyKey: 'ft1a-agree-1' },
    );

    // Non-integer paise rejected
    await assert.rejects(
      () =>
        service.customizeAgreementTerms(ADMIN_ACTOR, request.id, {
          expectedRevision: 1,
          additionalServices: [{ name: 'Hardcover', pricePaise: 125.5 }],
          negotiatedDiscountPaise: 0,
          customizedDeliverables: ['Paperback', 'Hardcover'],
          includedAuthorCopies: 15,
          royaltyTerms: '100% net profit royalty',
          publishingTimeline: '40 days',
          flexiblePaymentSchedule: { mode: 'full', summary: '100% upfront', installments: [] },
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 400 && err.code === 'VALIDATION_ERROR',
    );

    // Discount exceeding gross rejected
    await assert.rejects(
      () =>
        service.customizeAgreementTerms(ADMIN_ACTOR, request.id, {
          expectedRevision: 1,
          additionalServices: [],
          negotiatedDiscountPaise: 2_000_000,
          customizedDeliverables: ['Paperback'],
          includedAuthorCopies: 10,
          royaltyTerms: '100% net profit royalty',
          publishingTimeline: '40 days',
          flexiblePaymentSchedule: { mode: 'full', summary: 'Full', installments: [] },
        }),
      (err: { status?: number }) => err.status === 400,
    );

    // Installments that do not sum to agreedTotalPaise rejected
    await assert.rejects(
      () =>
        service.customizeAgreementTerms(ADMIN_ACTOR, request.id, {
          expectedRevision: 1,
          additionalServices: [{ name: 'Editorial polish', pricePaise: 350_000 }],
          negotiatedDiscountPaise: 200_000, // agreed = 1,850,000 + 350,000 - 200,000 = 2,000,000
          customizedDeliverables: ['Paperback', 'eBook'],
          includedAuthorCopies: 15,
          royaltyTerms: '100% net profit royalty',
          publishingTimeline: '35 days',
          flexiblePaymentSchedule: {
            mode: 'installments',
            summary: '2 installments',
            installments: [
              { label: 'Advance', amountPaise: 1_000_000, dueDate: '2026-12-15', trigger: 'Signing' },
              { label: 'Balance', amountPaise: 900_000, dueDate: '2027-01-15', trigger: 'Proof' },
            ],
          },
        }),
      (err: { status?: number; message?: string }) =>
        err.status === 400 && /must equal agreed total/i.test(err.message ?? ''),
    );

    // Valid customization: 1,850,000 + 350,000 - 200,000 = 2,000,000 paise (₹20,000)
    const customized = await service.customizeAgreementTerms(ADMIN_ACTOR, request.id, {
      expectedRevision: 1,
      additionalServices: [{ name: 'Editorial polish', pricePaise: 350_000 }],
      negotiatedDiscountPaise: 200_000,
      customizedDeliverables: ['Paperback edition', 'eBook edition', '15 author copies'],
      includedAuthorCopies: 15,
      royaltyTerms: '100% net profit royalty',
      publishingTimeline: '35 days',
      specialConditions: 'Expedited ISBN assignment included.',
      flexiblePaymentSchedule: {
        mode: 'installments',
        summary: '50% on signing, 50% on proof approval',
        installments: [
          { label: 'Advance', amountPaise: 1_000_000, dueDate: '2026-12-15', trigger: 'Signing' },
          { label: 'Balance', amountPaise: 1_000_000, dueDate: '2027-01-15', trigger: 'Proof' },
        ],
      },
      revisionSummary: 'Added editorial polish and 2-part schedule.',
    });
    assert.equal(customized.stage, 'revised_agreement');
    assert.equal(customized.agreedTotalPaise, 2_000_000);
    // Original plan snapshot stays completely untouched
    assert.equal(customized.selectedPlanSnapshot.basePricePaise, 1_850_000);
    assert.equal(customized.selectedPlanSnapshot.includedAuthorCopies, 10);
    assert.equal(customized.agreementRevisions?.length, 2);

    // Approve revision -> computes canonical SHA-256 digest & preserves history
    const approved = await service.approveAgreementRevision(ADMIN_ACTOR, request.id, {
      expectedRevision: customized.revision,
      sendForSignature: false,
    });
    assert.equal(approved.stage, 'approved');
    assert.match(approved.approvedCanonicalSha256 ?? '', /^sha256:[0-9a-f]{64}$/);
    assert.equal(approved.agreementRevisions?.length, 3);

    // Send approved revision for signature
    const awaitingSig = await service.approveAgreementRevision(ADMIN_ACTOR, request.id, {
      expectedRevision: approved.revision,
      sendForSignature: true, legalText: 'This is a synthetic legal document for isolated regression tests only. The parties agree that the approved commercial schedule is part of the test contract.',
    });
    assert.equal(awaitingSig.stage, 'awaiting_signature');

    // Trusted verification executes the agreement & preserves executed snapshot
    const executed = await service.verifyAgreementExecution(ADMIN_ACTOR, request.id, {
      expectedRevision: awaitingSig.revision,
      executedAgreementRef: 'M30-AGR-2026-001',
      accountId: 'ACC-A101',
      purchaseIntentId: 'PI-2026-001',
    });
    assert.equal(executed.stage, 'verified_execution');
    assert.equal(executed.agreementExecuted, true);
    assert.equal(executed.historicalExecutedSnapshots?.length, 1);

    // Executed agreement cannot be modified directly
    await assert.rejects(
      () =>
        service.customizeAgreementTerms(ADMIN_ACTOR, request.id, {
          expectedRevision: executed.revision,
          additionalServices: [],
          negotiatedDiscountPaise: 0,
          customizedDeliverables: ['Paperback'],
          includedAuthorCopies: 10,
          royaltyTerms: '100% net profit royalty',
          publishingTimeline: '45 days',
          flexiblePaymentSchedule: { mode: 'full', summary: 'Full', installments: [] },
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 409 && err.code === 'AGREEMENT_IMMUTABLE',
    );

    // Opening a new revision preserves historicalExecutedSnapshots immutably
    const reopened = await service.openNewAgreementRevision(ADMIN_ACTOR, request.id, {
      expectedRevision: executed.revision,
      reason: 'Author requested hardcover edition addendum.',
    });
    assert.equal(reopened.stage, 'revised_agreement');
    assert.equal(reopened.agreementExecuted, false);
    assert.equal(reopened.paymentReady, false);
    assert.equal(reopened.historicalExecutedSnapshots?.length, 1);
    assert.equal(reopened.historicalExecutedSnapshots?.[0].executedAgreementRef, 'M30-AGR-2026-001');
  });

  it('enforces canonical execution verification boundaries and fails closed without Main 30 verifier or payment provider', async () => {
    const db = createTransactionalFirestoreAdapter();

    // Default service has fail-closed signatureVerifier & paymentProvider
    const failClosedService = createPublishingRequestService({
      db,
      planCatalog,
      clock: () => NOW,
    });

    const { request } = await failClosedService.createPublishingRequest(
      AUTHOR_A,
      {
        source: 'online_request',
        planId: 'elite_v1',
        authorName: 'Ananya Sharma',
        authorEmail: AUTHOR_A.email,
        bookTitle: 'Starlight Chronicles',
      },
      { idempotencyKey: 'ft1a-verify-1' },
    );

    const reviewed = await failClosedService.updatePublishingRequestReview(ADMIN_ACTOR, request.id, {
      expectedRevision: 1,
      stage: 'consultation',
    });
    const awaitingSig = await failClosedService.approveAgreementRevision(ADMIN_ACTOR, request.id, {
      expectedRevision: reviewed.revision,
      sendForSignature: true, legalText: 'This is a synthetic legal document for isolated regression tests only. The parties agree that the approved commercial schedule is part of the test contract.',
    });

    // Computing the matching SHA-256 hash on the client side MUST NOT bypass missing verifier!
    const forgedMatchingDigest = computeServerCanonicalAgreementSha256(awaitingSig, {
      approvedRevision: awaitingSig.approvedRevision,
      authorId: awaitingSig.authorId,
      authorUid: awaitingSig.authorUid,
      accountId: 'ACC-A101',
      purchaseIntentId: 'PI-999',
      executedAgreementRef: 'FORGED-REF',
    });

    await assert.rejects(
      () =>
        failClosedService.verifyAgreementExecution(ADMIN_ACTOR, request.id, {
          expectedRevision: awaitingSig.revision,
          executedAgreementRef: 'FORGED-REF',
          accountId: 'ACC-A101',
          purchaseIntentId: 'PI-999',
          canonicalAgreementSha256: forgedMatchingDigest,
          // Even attempting to pass client status fields cannot succeed
          verifiedSignatureStatus: 'authoritative_verified',
        } as never),
      (err: { status?: number; code?: string }) =>
        err.status === 503 && err.code === 'SIGNATURE_VERIFIER_UNAVAILABLE',
    );

    // Even when a verifier exists, if the trusted verifier rejects, matching hash alone is rejected (403)
    const rejectingService = createPublishingRequestService({
      db,
      planCatalog,
      signatureVerifier: createTrustedTestVerifier('reject'),
      paymentProvider: createFailClosedPaymentProviderAdapter(),
      clock: () => NOW,
    });
    await assert.rejects(
      () =>
        rejectingService.verifyAgreementExecution(ADMIN_ACTOR, request.id, {
          expectedRevision: awaitingSig.revision,
          executedAgreementRef: 'UNCONFIRMED-REF',
          accountId: 'ACC-A101',
          purchaseIntentId: 'PI-999',
          canonicalAgreementSha256: forgedMatchingDigest,
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 403 && err.code === 'EXECUTION_VERIFICATION_REJECTED',
    );

    // With trusted accepting verifier, execution succeeds — but payment provider is still unconfigured (503)
    const verifiedNoPaymentService = createPublishingRequestService({
      db,
      planCatalog,
      signatureVerifier: createTrustedTestVerifier('accept'),
      paymentProvider: createFailClosedPaymentProviderAdapter(),
      clock: () => NOW,
    });

    const verified = await verifiedNoPaymentService.verifyAgreementExecution(
      ADMIN_ACTOR,
      request.id,
      {
        expectedRevision: awaitingSig.revision,
        executedAgreementRef: 'M30-CONFIRMED-01',
        accountId: 'ACC-A101',
        purchaseIntentId: 'PI-999',
      },
    );
    assert.equal(verified.stage, 'verified_execution');
    assert.equal(verified.agreementExecuted, true);

    await assert.rejects(
      () =>
        verifiedNoPaymentService.proceedToAgreedPayment(ADMIN_ACTOR, request.id, {
          expectedRevision: verified.revision,
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 503 && err.code === 'PAYMENT_PROVIDER_NOT_CONFIGURED',
    );

    // Once payment provider is configured, transition to awaiting_payment succeeds
    const readyPaymentService = createPublishingRequestService({
      db,
      planCatalog,
      signatureVerifier: createTrustedTestVerifier('accept'),
      paymentProvider: createConfiguredTestPaymentProvider(),
      clock: () => NOW,
    });
    const awaitingPayment = await readyPaymentService.proceedToAgreedPayment(
      ADMIN_ACTOR,
      request.id,
      { expectedRevision: verified.revision },
    );
    assert.equal(awaitingPayment.stage, 'awaiting_payment');

    // Explicit fail-closed default verifier check
    const defaultVerifier = createFailClosedCanonicalSignatureVerifier();
    assert.equal(defaultVerifier.configured, false);
  });

  it('prevents duplicate active requests, rejects invalid transitions, rolls back failed transactions, and blocks unauthorized access', async () => {
    const db = createTransactionalFirestoreAdapter();
    const service = createPublishingRequestService({ db, planCatalog, clock: () => NOW });

    const { request } = await service.createPublishingRequest(
      AUTHOR_A,
      {
        source: 'online_request',
        planId: 'infinity_v1',
        authorName: 'Ananya Sharma',
        authorEmail: AUTHOR_A.email,
        bookTitle: 'Winter Gardens',
      },
      { idempotencyKey: 'ft1a-dup-1' },
    );

    // Different idempotency key for same author + same book title -> 409 DUPLICATE_ACTIVE_REQUEST
    await assert.rejects(
      () =>
        service.createPublishingRequest(
          AUTHOR_A,
          {
            source: 'online_request',
            planId: 'infinity_v1',
            authorName: 'Ananya Sharma',
            authorEmail: AUTHOR_A.email,
            bookTitle: '  winter   gardens ',
          },
          { idempotencyKey: 'ft1a-dup-2' },
        ),
      (err: { status?: number; code?: string }) =>
        err.status === 409 && err.code === 'DUPLICATE_ACTIVE_REQUEST',
    );

    // Invalid lifecycle jump: request_received -> approved is rejected
    await assert.rejects(
      () =>
        service.approveAgreementRevision(ADMIN_ACTOR, request.id, {
          expectedRevision: 1,
          sendForSignature: false,
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 400 && err.code === 'INVALID_TRANSITION',
    );

    // Direct review patch cannot spoof approved / verified_execution / awaiting_payment
    for (const forbiddenStage of ['approved', 'verified_execution', 'awaiting_payment', 'cancelled']) {
      await assert.rejects(
        () =>
          service.updatePublishingRequestReview(ADMIN_ACTOR, request.id, {
            expectedRevision: 1,
            stage: forbiddenStage,
          }),
        (err: { status?: number; code?: string }) =>
          err.status === 400 && err.code === 'INVALID_TRANSITION',
      );
    }

    // Customer & Author cannot approve or cancel
    await assert.rejects(
      () =>
        service.cancelOrRejectPublishingRequest(CUSTOMER_ACTOR, request.id, {
          expectedRevision: 1,
          action: 'cancel',
          reason: 'Unauthorized cancel',
        }),
      (err: { status?: number }) => err.status === 403,
    );
    await assert.rejects(
      () =>
        service.cancelOrRejectPublishingRequest(AUTHOR_A, request.id, {
          expectedRevision: 1,
          action: 'cancel',
          reason: 'Author cannot cancel directly',
        }),
      (err: { status?: number }) => err.status === 403,
    );

    // Staff cancels request -> releases active duplicate lock so author can submit again
    const cancelled = await service.cancelOrRejectPublishingRequest(ADMIN_ACTOR, request.id, {
      expectedRevision: 1,
      action: 'cancel',
      reason: 'Author postponed publication to next quarter.',
    });
    assert.equal(cancelled.stage, 'cancelled');
    assert.equal(cancelled.cancellationReason, 'Author postponed publication to next quarter.');

    // Re-submission now succeeds cleanly
    const resubmitted = await service.createPublishingRequest(
      AUTHOR_A,
      {
        source: 'online_request',
        planId: 'infinity_v1',
        authorName: 'Ananya Sharma',
        authorEmail: AUTHOR_A.email,
        bookTitle: 'Winter Gardens',
      },
      { idempotencyKey: 'ft1a-dup-3' },
    );
    assert.equal(resubmitted.created, true);

    // Transaction rollback check: failing audit log write rolls back request + active key lock
    const beforeCount = (await db.listCollection(PUBLISHING_REQUEST_COLLECTION)).length;
    const beforeKeys = (await db.listCollection(PUBLISHING_REQUEST_ACTIVE_KEY_COLLECTION)).length;
    db.setFailOnWritePath(`${PUBLISHING_REQUEST_AUDIT_COLLECTION}/`);
    await assert.rejects(
      () =>
        service.createPublishingRequest(
          AUTHOR_A,
          {
            source: 'online_request',
            planId: 'elite_v1',
            authorName: 'Ananya Sharma',
            authorEmail: AUTHOR_A.email,
            bookTitle: 'Atomic Rollback Book',
          },
          { idempotencyKey: 'ft1a-rollback-1' },
        ),
      /Simulated write failure/i,
    );
    db.setFailOnWritePath(null);
    assert.equal((await db.listCollection(PUBLISHING_REQUEST_COLLECTION)).length, beforeCount);
    assert.equal(
      (await db.listCollection(PUBLISHING_REQUEST_ACTIVE_KEY_COLLECTION)).length,
      beforeKeys,
    );
  });

  it('wires all Fast Track 1A HTTP API routes end-to-end and keeps ConnectedPublishingRequestAdapter fail-closed', async () => {
    const db = createTransactionalFirestoreAdapter({
      'admins/uid_admin_ft1a': { role: 'admin', active: true },
      'author_accounts/uid_author_ft1a_A': {
        authorId: 'A101',
        firebaseUid: 'uid_author_ft1a_A',
        roles: ['author', 'customer'],
        authorWorkspaceEligible: true,
        status: 'active',
      },
    });

    const mockAuth = {
      async verifyIdToken(token: string) {
        if (token === 'admin-token') {
          return {
            uid: 'uid_admin_ft1a',
            email: 'ops.admin@astralinkpublishing.com',
            email_verified: true,
            exp: Math.floor(Date.now() / 1000) + 3600,
          };
        }
        if (token === 'author-token') {
          return {
            uid: 'uid_author_ft1a_A',
            email: AUTHOR_A.email,
            email_verified: true,
            exp: Math.floor(Date.now() / 1000) + 3600,
          };
        }
        throw Object.assign(new Error('Invalid token'), { code: 'auth/argument-error' });
      },
    };

    const handler = createPublishingRequestApiHandler({
      db,
      auth: mockAuth,
      planCatalog,
      clock: () => NOW,
    });

    const adminHeaders = { authorization: 'Bearer admin-token' };

    const created = await handler({
      method: 'POST',
      url: '/api/v1/publishing-requests',
      headers: { ...adminHeaders, 'idempotency-key': 'http-ft1a-1' },
      body: {
        source: 'online_request',
        planId: 'infinity_v1',
        authorName: 'Ananya Sharma',
        authorEmail: AUTHOR_A.email,
        authorUid: AUTHOR_A.uid,
        bookTitle: 'HTTP Agreement Test',
      },
    });
    assert.equal(created.status, 201);
    const id = created.body.request.id;

    // PATCH details
    const edited = await handler({
      method: 'PATCH',
      url: `/api/v1/publishing-requests/${id}`,
      headers: adminHeaders,
      body: { expectedRevision: 1, customRequirements: 'Custom Hindi typesetting' },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.request.revision, 2);

    // POST consultation
    const consulted = await handler({
      method: 'POST',
      url: `/api/v1/publishing-requests/${id}/consultations`,
      headers: adminHeaders,
      body: { expectedRevision: 2, channel: 'Phone', summary: 'Aligned scope.' },
    });
    assert.equal(consulted.status, 200);
    assert.equal(consulted.body.request.stage, 'consultation');

    // PATCH agreement customization
    const customized = await handler({
      method: 'PATCH',
      url: `/api/v1/publishing-requests/${id}/agreement`,
      headers: adminHeaders,
      body: {
        expectedRevision: 3,
        additionalServices: [{ name: 'Priority ISBN', pricePaise: 150_000 }],
        negotiatedDiscountPaise: 50_000,
        customizedDeliverables: ['Paperback', 'eBook'],
        includedAuthorCopies: 12,
        royaltyTerms: '100% net profit royalty',
        publishingTimeline: '35 days',
        flexiblePaymentSchedule: { mode: 'full', summary: 'Full upon execution', installments: [] },
      },
    });
    assert.equal(customized.status, 200);
    assert.equal(customized.body.request.agreedTotalPaise, 1_950_000);

    // POST approve + sendForSignature
    const sent = await handler({
      method: 'POST',
      url: `/api/v1/publishing-requests/${id}/approve`,
      headers: adminHeaders,
      body: { expectedRevision: 4, sendForSignature: true, legalText: 'This is a synthetic legal document for isolated regression tests only. The parties agree that the approved commercial schedule is part of the test contract.' },
    });
    assert.equal(sent.status, 200);
    assert.equal(sent.body.request.stage, 'awaiting_signature');

    // POST verify-execution fails closed (503) because default verifier is unconfigured
    const verifyRes = await handler({
      method: 'POST',
      url: `/api/v1/publishing-requests/${id}/verify-execution`,
      headers: adminHeaders,
      body: {
        expectedRevision: 5,
        executedAgreementRef: 'REF-1',
        accountId: 'ACC-1',
        purchaseIntentId: 'PI-1',
      },
    });
    assert.equal(verifyRes.status, 503);
    assert.equal(verifyRes.body.code, 'SIGNATURE_VERIFIER_UNAVAILABLE');

    // GET search query
    const searched = await handler({
      method: 'GET',
      url: '/api/v1/publishing-requests?search=HTTP%20Agreement',
      headers: adminHeaders,
    });
    assert.equal(searched.status, 200);
    assert.equal(searched.body.items.length, 1);

    // GET audit trail reflects all persisted mutations
    const audit = await handler({
      method: 'GET',
      url: `/api/v1/publishing-requests/${id}/audit`,
      headers: adminHeaders,
    });
    assert.equal(audit.status, 200);
    assert.ok(audit.body.events.length >= 5);

    // ConnectedPublishingRequestAdapter fails closed without apiBaseUrl or token
    const unconfiguredAdapter = new ConnectedPublishingRequestAdapter({ apiBaseUrl: null });
    assert.equal(unconfiguredAdapter.isConfigured, false);
    await assert.rejects(
      () => unconfiguredAdapter.list(null),
      (err: { code?: string; status?: number }) =>
        err.code === 'BACKEND_UNAVAILABLE' && err.status === 503,
    );

    const noTokenAdapter = new ConnectedPublishingRequestAdapter({
      apiBaseUrl: 'https://api.example.test',
      getBearerToken: async () => null,
    });
    await assert.rejects(
      () => noTokenAdapter.list(null),
      (err: { code?: string; status?: number }) =>
        err.code === 'UNAUTHENTICATED' && err.status === 401,
    );
  });
});
