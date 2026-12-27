import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_PLAN_CATALOG,
  createSyntheticCommercialState,
} from '../src/features/commercial/syntheticData.ts';
import {
  addConsultationRecord,
  addReceivableFollowUp,
  addRequestChangeDecision,
  advancePublishingRequestStage,
  createAuthorCopyOrder,
  createPublishingRequest,
  customizePublishingPlan,
  deriveReceivablesSummary,
  getAuthorVisibleProgressUpdates,
  netPlanTotal,
  openNewAgreementRevision,
  postRequestMessage,
  recordFlexiblePayment,
  registerOfflineOrCentralAuthor,
  remainingComplimentaryCopies,
  resolveAuthorUnitPrice,
  saveProjectPaymentPlan,
  updateAuthorActivation,
  updateAuthorCopyOrderStatus,
  updatePaymentRecordStatus,
  updateProjectProgressExtension,
  updateReminderPolicy,
  upsertAuthorCopyPricing,
} from '../src/features/commercial/commercialStore.ts';
import { createDemoProjects } from '../src/features/projects/projectModel.ts';
import { createStarterDemoAgreements } from '../src/features/agreements/agreementModel.ts';
import { createDemoOps } from '../src/features/books/distributionModel.ts';
import { summarizePublishingJourney } from '../src/features/projects/publishingJourney.ts';
import {
  BOOKSTORE_SECTIONS,
  createSyntheticBookstoreState,
} from '../src/features/bookstore/syntheticData.ts';
import { AUTHOR_MAX_UPLOAD_BYTES } from '../src/features/submissions/types.ts';
import { validateAuthorUploadFile } from '../src/features/submissions/validation.ts';

const NOW = '2026-12-06T10:00:00.000Z';
const TODAY = '2026-12-06';

test('1. Publishing request lifecycle, consultations, and author-visible vs internal notes', () => {
  let state = createSyntheticCommercialState();
  const created = createPublishingRequest(
    state,
    {
      source: 'online_request',
      authorName: 'Ananya Rao',
      authorEmail: 'ananya@example.com',
      authorPhone: '+91 98290 77889',
      bookTitle: 'Monsoon Letters',
      manuscriptSummary: '180-page memoir',
      planName: 'Infinity',
      coordinator: 'Meera Nair',
      customRequirements: 'Need 2 installments',
    },
    NOW,
  );
  state = created.state;
  assert.equal(created.created.stage, 'request_received');
  assert.equal(created.created.paymentReady, false);

  state = addConsultationRecord(
    state,
    created.created.id,
    {
      coordinator: 'Meera Nair',
      channel: 'Phone',
      summary: 'Discussed paperback trim size and timeline.',
      followUpDate: '2026-12-10',
    },
    NOW,
  );
  let req = state.requests.find((r) => r.id === created.created.id)!;
  assert.equal(req.stage, 'consultation');
  assert.equal(req.consultations.length, 1);

  state = addRequestChangeDecision(
    state,
    req.id,
    { summary: 'Add 5 extra complimentary copies', status: 'accepted', decisionNote: 'Approved' },
    NOW,
  );
  state = postRequestMessage(
    state,
    req.id,
    { visibility: 'author_visible', sender: 'Meera Nair', body: 'Updated draft sent.' },
    NOW,
  );
  state = postRequestMessage(
    state,
    req.id,
    { visibility: 'internal_only', sender: 'Meera Nair', body: 'Internal margin check passed.' },
    NOW,
  );
  req = state.requests.find((r) => r.id === created.created.id)!;
  assert.equal(req.requestedChanges[0].status, 'accepted');
  assert.equal(req.messages.filter((m) => m.visibility === 'author_visible').length, 1);
  assert.equal(req.messages.filter((m) => m.visibility === 'internal_only').length, 1);
});

test('2 & 3. Agreement immutability, revision cycle, and final signature prerequisite before payment', () => {
  let state = createSyntheticCommercialState();
  const reqId = 'REQ-01';

  // Payment is blocked before final signature
  assert.throws(
    () => advancePublishingRequestStage(state, reqId, 'awaiting_payment', 'Meera Nair', NOW),
    /until the final agreement is executed/i,
  );

  // Move to awaiting_signature -> signed -> awaiting_payment -> author_activation
  state = advancePublishingRequestStage(state, reqId, 'awaiting_signature', 'Meera Nair', NOW);
  state = advancePublishingRequestStage(state, reqId, 'signed', 'Meera Nair', NOW);
  let signedReq = state.requests.find((r) => r.id === reqId)!;
  assert.equal(signedReq.agreementExecuted, true);
  assert.equal(signedReq.paymentReady, true);

  // Executed agreement is immutable directly
  assert.throws(
    () =>
      customizePublishingPlan(
        state,
        reqId,
        {
          additionalServices: [],
          negotiatedDiscountInr: 1000,
          customizedDeliverables: ['Paperback'],
          includedAuthorCopies: 20,
          royaltyTerms: '100% net profit',
          publishingTimeline: '40 days',
          paymentScheduleSummary: 'Full',
          specialConditions: '',
          actor: 'Meera Nair',
          revisionSummary: 'Should fail',
        },
        NOW,
      ),
    /immutable/i,
  );

  // Material change requires opening a new revision, clearing executed/paymentReady until re-signed
  state = openNewAgreementRevision(state, reqId, 'Added hardcover jacket add-on', 'Meera Nair', NOW);
  signedReq = state.requests.find((r) => r.id === reqId)!;
  assert.equal(signedReq.agreementExecuted, false);
  assert.equal(signedReq.paymentReady, false);
  assert.equal(signedReq.stage, 'revised_agreement');
  assert.equal(signedReq.currentRevision, 3);
});

test('4. Plan customization preserves original package catalog snapshot unchanged', () => {
  let state = createSyntheticCommercialState();
  const catalogBefore = structuredClone(BASE_PLAN_CATALOG);

  state = customizePublishingPlan(
    state,
    'REQ-01',
    {
      additionalServices: [
        { id: 'A1', name: 'Hardcover jacket', priceInr: 6000 },
        { id: 'A2', name: 'Launch kit', priceInr: 2500 },
      ],
      negotiatedDiscountInr: 3000,
      customizedDeliverables: ['Paperback', 'Hardcover', 'eBook'],
      includedAuthorCopies: 30,
      royaltyTerms: '100% net profit royalty',
      publishingTimeline: '50 working days',
      paymentScheduleSummary: '3 installments',
      specialConditions: 'Expedited ISBN',
      actor: 'Meera Nair',
      revisionSummary: 'Custom Elite bundle',
    },
    NOW,
  );

  const req = state.requests.find((r) => r.id === 'REQ-01')!;
  assert.equal(req.planTerms.originalSnapshot.basePriceInr, 34500);
  assert.equal(req.planTerms.agreedTotalInr, 34500 + 6000 + 2500 - 3000);
  assert.deepEqual(BASE_PLAN_CATALOG, catalogBefore);
});

test('5, 6 & 7. Offline registration, customer + author coexistence, duplicate UID/email guard, and payment-independent access', () => {
  let state = createSyntheticCommercialState();

  const reg = registerOfflineOrCentralAuthor(
    state,
    {
      authorId: 'DEMO-A03',
      email: 'reader.author@example.com',
      phone: '+91 98290 99001',
      registrationSource: 'whatsapp',
      existingFirebaseUid: 'uid-reader-03',
      existingMedusaCustomerId: 'cus_01J_READER_03',
      isExistingBookstoreCustomer: true,
      packageName: 'Infinity',
      agreementStatus: 'Draft',
      dealAmountInr: 18500,
      advanceReceivedInr: 0,
      coordinator: 'Meera Nair',
    },
    NOW,
  );
  state = reg.state;
  assert.equal(reg.record.authorWorkspaceEligible, true);
  assert.equal(reg.record.paymentStatus, 'not_started');
  assert.ok(reg.record.capabilities.includes('bookstore_customer'));
  assert.ok(reg.record.capabilities.includes('approved_author'));
  assert.ok(reg.record.capabilities.includes('customer_and_author'));

  // Duplicate Firebase UID linking to a different author is blocked
  assert.throws(
    () =>
      registerOfflineOrCentralAuthor(
        state,
        {
          authorId: 'DEMO-A04',
          email: 'other@example.com',
          phone: '',
          registrationSource: 'offline',
          existingFirebaseUid: 'uid-reader-03',
          packageName: 'Infinity',
          agreementStatus: 'Draft',
          dealAmountInr: 18500,
          advanceReceivedInr: 0,
          coordinator: 'Meera Nair',
        },
        NOW,
      ),
    /already linked/i,
  );

  // Duplicate email linking to a different author is blocked
  assert.throws(
    () =>
      registerOfflineOrCentralAuthor(
        state,
        {
          authorId: 'DEMO-A04',
          email: 'reader.author@example.com',
          phone: '',
          registrationSource: 'office',
          packageName: 'Infinity',
          agreementStatus: 'Draft',
          dealAmountInr: 18500,
          advanceReceivedInr: 0,
          coordinator: 'Meera Nair',
        },
        NOW,
      ),
    /already linked/i,
  );

  // Suspension revokes author workspace eligibility without breaking bookstore capability
  state = updateAuthorActivation(state, reg.record.id, 'suspended', NOW);
  const suspended = state.accounts.find((a) => a.id === reg.record.id)!;
  assert.equal(suspended.authorWorkspaceEligible, false);
  assert.ok(suspended.capabilities.includes('suspended_author_access'));
  assert.ok(suspended.capabilities.includes('bookstore_customer'));
});

test('8, 9, 10 & 11. Private author copy pricing, bulk tiers, complimentary balance, and order lifecycle', () => {
  let state = createSyntheticCommercialState();
  const rule = state.copyPricing.find((r) => r.id === 'CPRICE-01')!;
  assert.equal(rule.privateToAuthorOnly, true);

  // Unauthorized author cannot resolve special pricing
  assert.throws(
    () => resolveAuthorUnitPrice(rule, 10, 'DEMO-A02'),
    /not eligible/i,
  );

  // Bulk tiers resolve accurately
  assert.equal(resolveAuthorUnitPrice(rule, 10, 'DEMO-A01'), 145);
  assert.equal(resolveAuthorUnitPrice(rule, 25, 'DEMO-A01'), 130);
  assert.equal(resolveAuthorUnitPrice(rule, 60, 'DEMO-A01'), 118);

  // Update pricing records revision history
  state = upsertAuthorCopyPricing(
    state,
    {
      ...rule,
      authorUnitPriceInr: 140,
      actor: 'Rohan Kulkarni',
      revisionNote: 'Paper cost revision',
    },
    NOW,
  );
  const updatedRule = state.copyPricing.find((r) => r.id === 'CPRICE-01')!;
  assert.equal(updatedRule.revisions[0].newUnitPriceInr, 140);

  // Negative complimentary balance is prevented (6 left out of 10)
  assert.equal(remainingComplimentaryCopies(updatedRule), 6);
  assert.throws(
    () =>
      createAuthorCopyOrder(
        state,
        {
          authorId: 'DEMO-A01',
          projectId: 'DEMO-P01',
          editionId: 'DEMO-P01-E01',
          complimentaryQuantity: 7,
          paidQuantity: 0,
          shippingInr: 0,
          deliveryAddress: 'Jaipur',
          printingRequirement: 'from_stock',
          actor: 'Rohan Kulkarni',
        },
        NOW,
      ),
    /Only 6 complimentary copies remain/i,
  );

  // Create valid mixed complimentary + bulk paid order
  const created = createAuthorCopyOrder(
    state,
    {
      authorId: 'DEMO-A01',
      projectId: 'DEMO-P01',
      editionId: 'DEMO-P01-E01',
      complimentaryQuantity: 3,
      paidQuantity: 25,
      shippingInr: 250,
      deliveryAddress: '14 Civil Lines, Jaipur',
      printingRequirement: 'from_stock',
      actor: 'Rohan Kulkarni',
    },
    NOW,
  );
  state = created.state;
  assert.equal(created.order.orderKind, 'author_copy');
  assert.equal(created.order.approvedUnitPriceInr, 130);
  assert.equal(created.order.finalTotalInr, 25 * 130 + 250);
  assert.equal(remainingComplimentaryCopies(state.copyPricing.find((r) => r.id === 'CPRICE-01')!), 3);

  // Dispatch requires courier; cancel restores complimentary copies
  assert.throws(
    () =>
      updateAuthorCopyOrderStatus(
        state,
        created.order.id,
        { status: 'dispatched', actor: 'Rohan Kulkarni' },
        NOW,
      ),
    /courier/i,
  );
  state = updateAuthorCopyOrderStatus(
    state,
    created.order.id,
    { status: 'cancelled', actor: 'Rohan Kulkarni', note: 'Author rescheduled launch' },
    NOW,
  );
  assert.equal(remainingComplimentaryCopies(state.copyPricing.find((r) => r.id === 'CPRICE-01')!), 6);
});

test('12, 13 & 14. Flexible payment reconciliation, duplicate ref prevention, receivables aging, and auto-stopping synthetic reminders', () => {
  let state = createSyntheticCommercialState();

  // Mismatched installment sum is rejected
  assert.throws(
    () =>
      saveProjectPaymentPlan(
        state,
        {
          projectId: 'DEMO-P02',
          authorId: 'DEMO-A02',
          mode: 'installments',
          agreedDealInr: 20000,
          additionalChargesInr: 1000,
          approvedDiscountInr: 500,
          installments: [
            { label: 'Part 1', milestone: 'Sign', amountInr: 10000, dueDate: '2026-12-01' },
            { label: 'Part 2', milestone: 'Proof', amountInr: 9000, dueDate: '2026-12-20' },
          ],
          coordinator: 'Rohan Kulkarni',
        },
        NOW,
        TODAY,
      ),
    /must match net agreed amount/i,
  );

  assert.equal(
    netPlanTotal({ agreedDealInr: 20000, additionalChargesInr: 1000, approvedDiscountInr: 500 }),
    20500,
  );

  // Duplicate reference prevention
  assert.throws(
    () =>
      recordFlexiblePayment(
        state,
        {
          planId: 'PAYPLAN-01',
          installmentId: 'INST-02',
          amountInr: 8500,
          method: 'upi',
          referenceNumber: 'UPI-63350192841',
          recordedBy: 'Rohan Kulkarni',
        },
        NOW,
        TODAY,
      ),
    /Duplicate payment reference/i,
  );

  // Manual references are NEVER gateway-verified even if caller passes 'verified'
  const rec = recordFlexiblePayment(
    state,
    {
      planId: 'PAYPLAN-01',
      installmentId: 'INST-02',
      amountInr: 8500,
      method: 'bank_transfer',
      status: 'verified',
      referenceNumber: 'NEFT-20261206-991',
      recordedBy: 'Rohan Kulkarni',
    },
    NOW,
    TODAY,
  );
  state = rec.state;
  assert.equal(rec.payment.isGatewayVerified, false);
  assert.equal(rec.payment.status, 'recorded');

  // Once DEMO-P01 balance reaches 0, overdue receivables & synthetic reminders for DEMO-P01 stop automatically
  const summary = deriveReceivablesSummary(state, TODAY);
  assert.equal(summary.overdueInr, 0);
  assert.equal(
    summary.activeSyntheticReminders.filter((r) => r.projectId === 'DEMO-P01').length,
    0,
  );

  // Reversing payment re-opens overdue balance cleanly
  state = updatePaymentRecordStatus(state, rec.payment.id, 'reversed', TODAY);
  const afterReverse = deriveReceivablesSummary(state, TODAY);
  assert.equal(afterReverse.overdueInr, 8500);
  assert.equal(afterReverse.aging.days1To30Inr, 8500);

  // Follow-ups & reminder policy stay synthetic-only
  state = addReceivableFollowUp(
    state,
    {
      projectId: 'DEMO-P01',
      authorId: 'DEMO-A01',
      coordinator: 'Rohan Kulkarni',
      channel: 'WhatsApp',
      note: 'Shared bank details',
      nextFollowUpDate: '2026-12-09',
    },
    NOW,
  );
  state = updateReminderPolicy(state, { enabled: true, daysBeforeDue: 4, overdueRepeatDays: 7 });
  assert.equal(state.reminderPolicy.syntheticOnly, true);
  assert.equal(state.reminderPolicy.stopWhenCleared, true);
});

test('15. PPMS publishing journey remains canonical while progress controls isolate author-visible vs internal updates', () => {
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  const ops = createDemoOps();
  const journey = summarizePublishingJourney(projects[0], agreements, ops, true);
  assert.ok(journey.milestones.length > 0);
  assert.ok(journey.progress.total > 0);

  let state = createSyntheticCommercialState();
  state = updateProjectProgressExtension(state, 'DEMO-P01', {
    paymentHold: true,
    paymentHoldReason: 'Awaiting second installment',
    milestoneEstimate: { milestoneId: 'distribution', date: '2026-12-28' },
    newNote: {
      milestoneId: 'design',
      visibility: 'internal_only',
      author: 'Meera Nair',
      body: 'Private printer quote check',
      at: NOW,
    },
  });

  const visibleOnly = getAuthorVisibleProgressUpdates(state, 'DEMO-P01');
  assert.ok(visibleOnly.every((u) => u.visibility === 'author_visible'));
  assert.equal(
    visibleOnly.some((u) => u.body.includes('Private printer quote check')),
    false,
  );
});

test('16 & 17. Existing M04 Bookstore (13 modules) and Batch 2 Author Submission (20,000,000 byte limit) remain intact', () => {
  assert.equal(BOOKSTORE_SECTIONS.length, 13);
  const bookstore = createSyntheticBookstoreState();
  assert.ok(bookstore.books.length > 0);

  assert.equal(AUTHOR_MAX_UPLOAD_BYTES, 20_000_000);
  const atLimit = validateAuthorUploadFile('manuscript.docx', 20_000_000, 'manuscript');
  const overLimit = validateAuthorUploadFile('manuscript.docx', 20_000_001, 'manuscript');
  assert.equal(atLimit.valid, true);
  assert.equal(overLimit.valid, false);
  assert.equal(overLimit.requiresExternalLink, true);
});
