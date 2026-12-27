import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTransactionalFirestoreAdapter } from '../server/foundation/transactions.mjs';
import { createPublishingRequestService } from '../server/publishing-requests/repository.mjs';
import { createAgreementPaymentService } from '../server/commercial/agreement-payments.mjs';
import { createFinanceService } from '../server/commercial/finance.mjs';
import { createCommercialRoutes } from '../server/commercial/apiHandler.mjs';
import {
  INTERNAL_TEST_PLAN_ID,
  INTERNAL_TEST_PLAN_VERSION,
  isInternalTestEnvironmentAllowed,
} from '../server/publishing-requests/internal-test-plan.mjs';
import { TEST_AUTHORITATIVE_PLAN_CATALOG as planCatalog } from './fixtures/publishing-plan-catalog.mjs';

const NOW = '2026-12-10T10:00:00.000Z';
const admin = {
  uid: 'admin-1',
  role: 'admin',
  email: 'admin@astralink.test',
  emailVerified: true,
  tokenExpiresAtMs: Date.now() + 3600_000,
};
const allowedTester = {
  uid: 'tester-uid-1',
  role: 'customer',
  email: 'qa.author@astralink.test',
  emailVerified: true,
  tokenExpiresAtMs: Date.now() + 3600_000,
};
const regularCustomer = {
  uid: 'normal-uid-2',
  role: 'customer',
  email: 'regular.writer@example.test',
  emailVerified: true,
  tokenExpiresAtMs: Date.now() + 3600_000,
};
const code = (expected: string) => (err: { code?: string }) => err?.code === expected;

function createPrivateStorage() {
  const objects = new Map<string, Buffer>();
  return {
    objects,
    async putImmutable(key: string, bytes: Buffer) {
      const old = objects.get(key);
      if (old && !old.equals(bytes)) throw new Error('immutable');
      objects.set(key, Buffer.from(bytes));
      return '1';
    },
    async get(key: string) {
      const bytes = objects.get(key);
      if (!bytes) throw new Error('missing');
      return Buffer.from(bytes);
    },
  };
}

async function linkVerifiedAuthorIdentity(
  db: ReturnType<typeof createTransactionalFirestoreAdapter>,
  actor: { uid: string; email: string },
  authorId: string,
  requestId: string,
) {
  await db.runTransaction(async (tx) => {
    tx.set('crm_authors/' + authorId, {
      id: authorId,
      fullName: 'QA Test Author',
      email: actor.email,
      status: 'active',
      linkedProjectIds: [],
      linkedPublishingRequestIds: [requestId],
      createdAt: NOW,
      updatedAt: NOW,
    });
    tx.set('author_identity_mappings/' + authorId, {
      authorId,
      firebaseUid: actor.uid,
      firebaseUidVerified: true,
      verifiedEmail: actor.email,
      status: 'linked',
      updatedAt: NOW,
    });
    tx.set('author_uid_links/' + actor.uid, {
      firebaseUid: actor.uid,
      authorId,
      status: 'linked',
      updatedAt: NOW,
    });
    tx.set('author_accounts/' + actor.uid, {
      firebaseUid: actor.uid,
      authorId,
      verifiedEmail: actor.email,
      status: 'linked',
      roles: ['customer'],
      identityProofMethod: 'invitation_acceptance',
      identityVerifiedAt: NOW,
      linkedPublishingRequestIds: [requestId],
      authorizedProjectIds: [],
      authorWorkspaceEligible: false,
    });
    const reqSnap = await tx.get('publishing_requests/' + requestId);
    const req = reqSnap.data();
    tx.set('publishing_requests/' + requestId, {
      ...req,
      authorId,
      authorUid: actor.uid,
    });
  });
}

test('internal test plan environment gate fails closed in production and defaults off', () => {
  assert.equal(isInternalTestEnvironmentAllowed({ NODE_ENV: 'production', ASTRALINK_INTERNAL_TEST_PLAN_ENABLED: 'true' }), false);
  assert.equal(isInternalTestEnvironmentAllowed({ ASTRALINK_ENV: 'production', ASTRALINK_INTERNAL_TEST_PLAN_ENABLED: 'true' }), false);
  assert.equal(isInternalTestEnvironmentAllowed({ ASTRALINK_RELEASE_CHANNEL: 'production', ASTRALINK_INTERNAL_TEST_PLAN_ENABLED: 'true' }), false);
  assert.equal(isInternalTestEnvironmentAllowed({ NODE_ENV: 'development' }), false);
  assert.equal(isInternalTestEnvironmentAllowed({ NODE_ENV: 'development', ASTRALINK_INTERNAL_TEST_PLAN_ENABLED: 'true' }), true);
  assert.equal(isInternalTestEnvironmentAllowed({ NODE_ENV: 'test' }, { environment: 'test', enabled: true }), true);
  assert.equal(isInternalTestEnvironmentAllowed({ NODE_ENV: 'test' }, { environment: 'production', enabled: true }), false);
});

test('internal_test_v1 is hidden from unauthorized users, configurable by admin, and executes full ₹0 zero-due activation with strict commercial isolation', async () => {
  const db = createTransactionalFirestoreAdapter();
  const privateStorage = createPrivateStorage();
  const internalTestPlan = {
    environment: 'staging',
    enabled: true,
    env: { NODE_ENV: 'development', ASTRALINK_INTERNAL_TEST_PLAN_ENABLED: 'true' },
  };

  const publishingService = createPublishingRequestService({
    db,
    planCatalog,
    clock: () => NOW,
    firstPartySigningEnabled: true,
    privateStorage,
    internalTestPlan,
  });
  const financeService = createFinanceService({ db, clock: () => new Date(NOW) });
  const agreementPayments = createAgreementPaymentService({
    db,
    finance: financeService,
    clock: () => new Date(NOW),
    internalTestPlan,
  });
  await db.runTransaction(async (tx) => {
    tx.set('admins/' + admin.uid, { active: true, role: 'admin', email: admin.email });
  });
  const commercialRoutes = createCommercialRoutes({
    db,
    clock: () => new Date(NOW),
    internalTestPlan,
    ownerUid: admin.uid,
    auth: {
      verifyIdToken: async (token: string) =>
        token === 'admin-tok'
          ? {
              uid: admin.uid,
              email: admin.email,
              email_verified: true,
              role: 'admin',
              exp: Math.floor(Date.now() / 1000) + 3600,
            }
          : {
              uid: allowedTester.uid,
              email: allowedTester.email,
              email_verified: true,
              role: 'customer',
              exp: Math.floor(Date.now() / 1000) + 3600,
            },
    },
  });

  // 1. Regular and non-allowlisted users do NOT see internal_test_v1
  const beforeRegular = await publishingService.listWebsitePublishingPlans(regularCustomer);
  assert.equal(beforeRegular.plans.some((p: { planId: string }) => p.planId === INTERNAL_TEST_PLAN_ID), false);
  const beforeTester = await publishingService.listWebsitePublishingPlans(allowedTester);
  assert.equal(beforeTester.plans.some((p: { planId: string }) => p.planId === INTERNAL_TEST_PLAN_ID), false);

  // Regular customer cannot configure allowlist
  await assert.rejects(
    () => publishingService.updateInternalTestPlanConfig(regularCustomer, { enabled: true, allowedEmails: [regularCustomer.email] }),
    code('FORBIDDEN'),
  );

  // 2. Admin allowlists QA tester email
  const updatedConfig = await publishingService.updateInternalTestPlanConfig(admin, {
    enabled: true,
    allowedEmails: [allowedTester.email],
  });
  assert.equal(updatedConfig.environmentAllowed, true);
  assert.equal(updatedConfig.enabled, true);
  assert.deepEqual(updatedConfig.allowedEmails, [allowedTester.email]);

  // Regular customer STILL cannot see or submit internal_test_v1
  const stillHidden = await publishingService.listWebsitePublishingPlans(regularCustomer);
  assert.equal(stillHidden.plans.some((p: { planId: string }) => p.planId === INTERNAL_TEST_PLAN_ID), false);
  await assert.rejects(
    () =>
      publishingService.createWebsitePublishingRequest(
        regularCustomer,
        {
          planId: INTERNAL_TEST_PLAN_ID,
          planVersion: INTERNAL_TEST_PLAN_VERSION,
          authorName: 'Regular',
          authorPhone: '9999999999',
          bookTitle: 'Unauthorized Test Book',
        },
        { idempotencyKey: 'unauth-test-plan' },
      ),
    code('VALIDATION_ERROR'),
  );

  // 3. Allowlisted tester sees internal_test_v1 at ₹0 and submits request
  const testerPlans = await publishingService.listWebsitePublishingPlans(allowedTester);
  const testPlan = testerPlans.plans.find((p: { planId: string }) => p.planId === INTERNAL_TEST_PLAN_ID);
  assert.ok(testPlan);
  assert.equal(testPlan.basePricePaise, 0);
  assert.equal(testPlan.isInternalTestPlan, true);
  assert.equal(testPlan.excludeFromCommercialReporting, true);

  const created = await publishingService.createWebsitePublishingRequest(
    allowedTester,
    {
      planId: INTERNAL_TEST_PLAN_ID,
      planVersion: INTERNAL_TEST_PLAN_VERSION,
      authorName: 'QA Test Author',
      authorPhone: '9876543210',
      bookTitle: 'Zero Cost Test Novel',
      language: 'English',
      pageCount: 160,
    },
    { idempotencyKey: 'qa-test-book-1' },
  );
  const reqId = created.request.id;
  const storedReq = (await db.getDoc('publishing_requests/' + reqId)).data();
  assert.equal(storedReq.agreedTotalPaise, 0);
  assert.equal(storedReq.isInternalTestRecord, true);
  assert.equal(storedReq.testEnvironmentOnly, true);
  assert.equal(storedReq.excludeFromCommercialReporting, true);
  assert.equal(storedReq.agreementExecuted, false);

  // Cannot customize internal_test_v1 to a non-zero commercial amount
  await assert.rejects(
    () =>
      publishingService.customizeAgreementTerms(admin, reqId, {
        expectedRevision: storedReq.revision,
        agreedAmountPaise: 50000,
      }),
    code('VALIDATION_ERROR'),
  );

  // 4. Advance review, link verified identity, save legal draft, publisher-first approve + author sign
  const reviewed = await publishingService.updatePublishingRequestReview(admin, reqId, {
    expectedRevision: storedReq.revision,
    stage: 'consultation',
  });
  await linkVerifiedAuthorIdentity(db, allowedTester, 'AUTH-QA-1', reqId);

  const legalText =
    'Internal Test Plan Agreement (INR 0). This non-commercial test agreement covers Paperback and eBook test workflows and is excluded from commercial billing and GST invoicing.';
  const draft = await publishingService.saveLegalDraft(admin, reqId, {
    text: legalText,
    expectedRevision: reviewed.revision,
    expectedDraftVersion: 0,
  });
  const approved = await publishingService.approveAgreementRevision(admin, reqId, {
    expectedRevision: reviewed.revision,
    expectedDraftVersion: draft.legalDraft.version,
    sendForSignature: true,
    executionMode: 'first_party',
    legalText,
    publisherSignature: { typedName: 'Publisher Admin', consent: true, consentVersion: '1.0.0' },
  });
  assert.equal(approved.agreementExecuted, false);

  const reviewView = await publishingService.getAgreementReview(allowedTester, reqId);
  const signed = await publishingService.recordAuthorSignature(allowedTester, reqId, {
    expectedRevision: reviewView.requestRevision,
    approvedRevision: reviewView.approvedRevision,
    approvedCanonicalSha256: reviewView.approvedCanonicalSha256,
    typedName: 'QA Test Author',
    consent: true,
    consentVersion: '1.0.0',
    acceptReview: true,
  });
  assert.equal(signed.executed, true);

  // 5. Payment summary exposes zero-due test settlement without Zoho checkout or invoices
  const beforeSettleSummary = await agreementPayments.summary(allowedTester, reqId);
  assert.equal(beforeSettleSummary.paymentMode, 'zero_due_test');
  assert.equal(beforeSettleSummary.agreedTotalPaise, 0);
  assert.equal(beforeSettleSummary.outstandingPaise, 0);
  assert.equal(beforeSettleSummary.isInternalTestRecord, true);
  assert.equal(beforeSettleSummary.excludeFromCommercialReporting, true);
  assert.equal(beforeSettleSummary.canSettleZeroDueTest, true);
  assert.deepEqual(beforeSettleSummary.invoiceReferences, []);

  // 6. Execute atomic zero-due test settlement -> activates active TEST-* project and author workspace
  const settled = await agreementPayments.settleZeroDueTest(allowedTester, reqId);
  assert.equal(settled.settled, true);
  assert.equal(settled.replayed, false);
  assert.equal(settled.paymentMode, 'zero_due_test');
  assert.equal(settled.isInternalTestRecord, true);
  assert.equal(settled.excludeFromCommercialReporting, true);
  assert.ok(settled.projectId.startsWith('TEST-'));

  // Replay is strictly idempotent and never duplicates the project
  const replayed = await agreementPayments.settleZeroDueTest(allowedTester, reqId);
  assert.equal(replayed.replayed, true);
  assert.equal(replayed.projectId, settled.projectId);
  assert.equal((await db.listCollection('projects')).length, 1);

  // Verify author account & project activation state
  const accountAfter = (await db.getDoc('author_accounts/' + allowedTester.uid)).data();
  assert.equal(accountAfter.status, 'active');
  assert.equal(accountAfter.authorWorkspaceEligible, true);
  assert.ok(accountAfter.roles.includes('author'));
  assert.ok(accountAfter.authorizedProjectIds.includes(settled.projectId));

  const projectAfter = (await db.getDoc('projects/' + settled.projectId)).data();
  assert.equal(projectAfter.state, 'active');
  assert.equal(projectAfter.publishedDemo, false);
  assert.equal(projectAfter.isInternalTestRecord, true);
  assert.equal(projectAfter.excludeFromCommercialReporting, true);
  assert.equal(projectAfter.editions.length, 2);

  // Separate zero_due_test_settlements record created; ZERO commercial payment_records or GST invoices
  const testSettlements = await db.listCollection('zero_due_test_settlements');
  assert.equal(testSettlements.length, 1);
  assert.equal(testSettlements[0].data.gatewayCalled, false);
  assert.equal(testSettlements[0].data.gstInvoiceIssued, false);
  assert.equal((await db.listCollection('payment_records')).length, 0);

  // Summary after settlement shows settled, ₹0, no invoices, and no longer needs settle CTA
  const afterSettleSummary = await agreementPayments.summary(allowedTester, reqId);
  assert.equal(afterSettleSummary.status, 'settled');
  assert.equal(afterSettleSummary.projectId, settled.projectId);
  assert.equal(afterSettleSummary.canSettleZeroDueTest, false);
  assert.deepEqual(afterSettleSummary.invoiceReferences, []);

  // 7. Commercial isolation checks:
  // Finance payment recording & GST invoice preview MUST reject internal_test projects
  await assert.rejects(
    () =>
      financeService.record(
        admin,
        settled.projectId,
        {
          expectedPlanRevision: 1,
          amountPaise: 1000,
          method: 'bank_transfer',
          reference: 'FAKE-1',
          paidAt: NOW,
        },
        'rec-key-1',
      ),
    code('COMMERCIAL_CONFLICT'),
  );
  await assert.rejects(
    () => financeService.invoicePreview(admin, settled.projectId, 'rec-1'),
    code('COMMERCIAL_CONFLICT'),
  );

  // Commercial dashboard excludes all internal_test records (even if an internal_test copy order exists)
  await db.runTransaction(async (tx) => {
    tx.set('author_copy_orders/TEST-ORDER-1', {
      id: 'TEST-ORDER-1',
      projectId: settled.projectId,
      status: 'received',
      totalQuantity: 5,
      dispatched: 0,
      isInternalTestRecord: true,
      excludeFromCommercialReporting: true,
    });
  });

  let dashboardStatus = 0;
  let dashboardBody: any = null;
  const handled = await commercialRoutes(
    { method: 'GET', headers: { authorization: 'Bearer admin-tok' } },
    new URL('http://localhost/api/v1/commercial/dashboard'),
    (status: number, body: any) => {
      dashboardStatus = status;
      dashboardBody = body;
    },
  );
  assert.equal(handled, true);
  assert.equal(dashboardStatus, 200);
  assert.equal(dashboardBody.dues.length, 0);
  assert.equal(dashboardBody.pendingCopyRequests.length, 0);
  assert.equal(dashboardBody.commercialApprovals.length, 0);
});

test('commercial paid plans cannot bypass payment via zero-due test settlement', async () => {
  const db = createTransactionalFirestoreAdapter();
  const privateStorage = createPrivateStorage();
  const internalTestPlan = {
    environment: 'staging',
    enabled: true,
    allowedEmails: [allowedTester.email],
    env: { NODE_ENV: 'development', ASTRALINK_INTERNAL_TEST_PLAN_ENABLED: 'true' },
  };

  const publishingService = createPublishingRequestService({
    db,
    planCatalog,
    clock: () => NOW,
    firstPartySigningEnabled: true,
    privateStorage,
    internalTestPlan,
  });
  const financeService = createFinanceService({ db, clock: () => new Date(NOW) });
  const agreementPayments = createAgreementPaymentService({
    db,
    finance: financeService,
    clock: () => new Date(NOW),
    internalTestPlan,
  });

  // Create a normal paid plan request (elite_v1) for the allowlisted tester
  const created = await publishingService.createWebsitePublishingRequest(
    allowedTester,
    {
      planId: 'elite_v1',
      planVersion: '1',
      authorName: 'QA Test Author',
      authorPhone: '9876543210',
      bookTitle: 'Paid Commercial Novel',
    },
    { idempotencyKey: 'paid-book-1' },
  );
  const reqId = created.request.id;
  const reviewed = await publishingService.updatePublishingRequestReview(admin, reqId, {
    expectedRevision: created.request.revision,
    stage: 'consultation',
  });
  await linkVerifiedAuthorIdentity(db, allowedTester, 'AUTH-PAID-1', reqId);

  const legalText = 'Commercial paid publishing agreement for Elite plan. Full payment is required prior to workspace activation.';
  const draft = await publishingService.saveLegalDraft(admin, reqId, {
    text: legalText,
    expectedRevision: reviewed.revision,
    expectedDraftVersion: 0,
  });
  await publishingService.approveAgreementRevision(admin, reqId, {
    expectedRevision: reviewed.revision,
    expectedDraftVersion: draft.legalDraft.version,
    sendForSignature: true,
    executionMode: 'first_party',
    legalText,
    publisherSignature: { typedName: 'Publisher Admin', consent: true, consentVersion: '1.0.0' },
  });
  const reviewView = await publishingService.getAgreementReview(allowedTester, reqId);
  await publishingService.recordAuthorSignature(allowedTester, reqId, {
    expectedRevision: reviewView.requestRevision,
    approvedRevision: reviewView.approvedRevision,
    approvedCanonicalSha256: reviewView.approvedCanonicalSha256,
    typedName: 'QA Test Author',
    consent: true,
    consentVersion: '1.0.0',
    acceptReview: true,
  });

  // Paid agreement must NEVER be eligible for zero-due test settlement
  const paidSummary = await agreementPayments.summary(allowedTester, reqId);
  assert.equal(paidSummary.isInternalTestRecord, false);
  assert.equal(paidSummary.canSettleZeroDueTest, false);
  assert.notEqual(paidSummary.paymentMode, 'zero_due_test');

  await assert.rejects(
    () => agreementPayments.settleZeroDueTest(allowedTester, reqId),
    code('ZERO_DUE_TEST_NOT_ELIGIBLE'),
  );
  assert.equal((await db.listCollection('projects')).length, 0);
  assert.equal((await db.listCollection('zero_due_test_settlements')).length, 0);
});
