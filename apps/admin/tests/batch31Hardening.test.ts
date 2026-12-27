import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  assertPreviewOnlyMutation,
  canMutateSyntheticModule,
  canSyntheticModuleWriteWorkspace,
  createEmptyCommercialState,
  createEmptyCrmState,
  createEmptySubmissionsState,
  createGuardedWorkspaceAdapter,
  isSyntheticPreviewAuthorized,
  resolveAppRuntimeMode,
  resolveBookstorePublishingProjects,
} from '../src/domain/appMode.ts';
import { modules } from '../src/domain/workspace.ts';
import { BOOKSTORE_SECTIONS } from '../src/features/bookstore/syntheticData.ts';
import {
  COPY_ORDER_TRANSITIONS,
  PUBLISHING_REQUEST_TRANSITIONS,
  advancePublishingRequestStage,
  computeAgreementSnapshotDigest,
  createAuthorCopyOrder,
  createPublishingRequest,
  customizePublishingPlan,
  deriveReceivablesSummary,
  getAuthorVisibleProgressUpdates,
  openNewAgreementRevision,
  recordFlexiblePayment,
  registerOfflineOrCentralAuthor,
  remainingComplimentaryCopies,
  resolveAuthorUnitPrice,
  saveProjectPaymentPlan,
  updateAuthorActivation,
  updateAuthorCopyOrderStatus,
  updatePaymentRecordStatus,
  updateProjectProgressExtension,
  upsertAuthorCopyPricing,
  validateAuthorCopyPricingInput,
  validateOfflineAuthorRegistration,
} from '../src/features/commercial/commercialStore.ts';
import { inrToPaise, paiseToInr } from '../src/features/commercial/money.ts';
import { createSyntheticCommercialState } from '../src/features/commercial/syntheticData.ts';
import {
  dispatchAutomationEvent,
  reviewAuthorProfileUpdate,
  reviewManuscript,
  submitManuscript,
} from '../src/features/submissions/submissionsStore.ts';
import { createSyntheticSubmissionsState } from '../src/features/submissions/syntheticData.ts';
import { AUTHOR_MAX_UPLOAD_BYTES } from '../src/features/submissions/types.ts';
import { validateAuthorUploadFile, validateExternalHttpsLink } from '../src/features/submissions/validation.ts';
import { summarizePublishingJourney } from '../src/features/projects/publishingJourney.ts';
import { createDemoProjects } from '../src/features/projects/projectModel.ts';
import { createDemoCrm } from '../src/features/authors/crmModel.ts';
import { createStarterDemoAgreements } from '../src/features/agreements/agreementModel.ts';
import { createDemoOps } from '../src/features/books/distributionModel.ts';

const NOW = '2026-12-06T12:00:00.000Z';
const TODAY = '2026-12-06';

describe('Batch 3.1 P0 — Strict Synthetic Data & Runtime Mode Isolation', () => {
  it('separates preview, connected, and disconnected modes deterministically', () => {
    // Production build (non-DEV, non-isolatedPreview) can never authorize synthetic preview
    assert.equal(
      isSyntheticPreviewAuthorized({
        isDevBuild: false,
        isolatedPreview: false,
      }),
      false,
    );

    // Connected admin always resolves to connected even if demoMode flag is true
    assert.equal(
      resolveAppRuntimeMode({
        isDevBuild: true,
        isolatedPreview: true,
        demoMode: true,
        isConnectedAdmin: true,
        isConnectedAuthor: false,
      }),
      'connected',
    );

    // Connected author always resolves to connected
    assert.equal(
      resolveAppRuntimeMode({
        isDevBuild: true,
        isolatedPreview: false,
        demoMode: true,
        isConnectedAdmin: false,
        isConnectedAuthor: true,
      }),
      'connected',
    );

    // Unauthenticated without demoMode resolves to disconnected
    assert.equal(
      resolveAppRuntimeMode({
        isDevBuild: true,
        isolatedPreview: false,
        demoMode: false,
        isConnectedAdmin: false,
        isConnectedAuthor: false,
      }),
      'disconnected',
    );

    // Production build with demoMode=true still resolves to disconnected
    assert.equal(
      resolveAppRuntimeMode({
        isDevBuild: false,
        isolatedPreview: false,
        demoMode: true,
        isConnectedAdmin: false,
        isConnectedAuthor: false,
      }),
      'disconnected',
    );

    // Authorized preview in isolated preview resolves to preview
    assert.equal(
      resolveAppRuntimeMode({
        isDevBuild: false,
        isolatedPreview: true,
        demoMode: true,
        isConnectedAdmin: false,
        isConnectedAuthor: false,
      }),
      'preview',
    );
  });

  it('never passes live connected projects into synthetic Bookstore workspace', () => {
    const liveProjects = createDemoProjects();
    assert.deepEqual(resolveBookstorePublishingProjects('connected', liveProjects), []);
    assert.deepEqual(resolveBookstorePublishingProjects('disconnected', liveProjects), []);
    assert.equal(resolveBookstorePublishingProjects('preview', liveProjects).length, liveProjects.length);
  });

  it('prevents synthetic modules from invoking connected Firestore persistence adapters', () => {
    let connectedWriteCalls = 0;
    const connectedAdapter = createGuardedWorkspaceAdapter<string>('connected', () => {
      connectedWriteCalls += 1;
    });
    const disconnectedAdapter = createGuardedWorkspaceAdapter<string>('disconnected', () => {
      connectedWriteCalls += 1;
    });

    assert.equal(canMutateSyntheticModule('connected'), false);
    assert.equal(canSyntheticModuleWriteWorkspace('connected'), false);
    assert.throws(() => assertPreviewOnlyMutation('connected', 'Test action'), /preview mode/i);
    assert.equal(connectedAdapter('mutated'), false);
    assert.equal(disconnectedAdapter('mutated'), false);
    assert.equal(connectedWriteCalls, 0);

    let previewWrites = 0;
    const previewAdapter = createGuardedWorkspaceAdapter<string>('preview', () => {
      previewWrites += 1;
    });
    assert.equal(previewAdapter('ok'), true);
    assert.equal(previewWrites, 1);
  });

  it('provides clean empty states on disconnect/auth changes', () => {
    const emptyCrm = createEmptyCrmState();
    const emptySub = createEmptySubmissionsState();
    const emptyCom = createEmptyCommercialState();
    assert.equal(emptyCrm.authors.length, 0);
    assert.equal(emptySub.manuscripts.length, 0);
    assert.equal(emptyCom.requests.length, 0);
    assert.equal(emptyCom.payments.length, 0);
  });
});

describe('Batch 3.1 P0 — Atomic Offline Registration & Identity Safeguards', () => {
  it('validates invalid email, duplicates, and financial errors BEFORE any CRM mutation', () => {
    const state = createSyntheticCommercialState();
    const crm = createDemoCrm();
    let crmMutated = false;

    const tryRegister = (overrides: Record<string, unknown>) => {
      const payload = {
        authorId: 'A99',
        email: 'fresh.author@example.com',
        existingFirebaseUid: null as string | null,
        existingMedusaCustomerId: null as string | null,
        dealAmountInr: 18500,
        advanceReceivedInr: 5000,
        ...overrides,
      };
      validateOfflineAuthorRegistration(state, payload, crm.authors);
      crmMutated = true;
    };

    // Invalid email
    assert.throws(() => tryRegister({ email: 'not-an-email' }), /valid.*email/i);
    // Duplicate email in commercial accounts
    assert.throws(() => tryRegister({ email: state.accounts[0].email }), /already linked|already exists/i);
    // Duplicate email in CRM authors
    const crmAuthorWithEmail = crm.authors.find((a) => Boolean(a.portalEmail));
    if (crmAuthorWithEmail?.portalEmail) {
      assert.throws(() => tryRegister({ email: crmAuthorWithEmail.portalEmail }), /already exists|already linked/i);
    }
    // Duplicate Firebase UID
    const linkedUid = state.accounts.find((a) => a.firebaseUid)?.firebaseUid;
    if (linkedUid) {
      assert.throws(() => tryRegister({ existingFirebaseUid: linkedUid }), /Firebase UID/i);
    }
    // Duplicate Medusa customer ID
    const linkedMedusa = state.accounts.find((a) => a.medusaCustomerId)?.medusaCustomerId;
    if (linkedMedusa) {
      assert.throws(() => tryRegister({ existingMedusaCustomerId: linkedMedusa }), /Medusa/i);
    }
    // Advance > deal
    assert.throws(() => tryRegister({ dealAmountInr: 10000, advanceReceivedInr: 12000 }), /exceed/i);
    // Negative / NaN deal
    assert.throws(() => tryRegister({ dealAmountInr: -500 }), /non-negative|cannot be negative/i);
    assert.throws(() => tryRegister({ dealAmountInr: Number.NaN }), /finite/i);
    assert.equal(crmMutated, false);
  });

  it('blocks registration and local activation in connected mode and marks manual UIDs unverified', () => {
    const state = createSyntheticCommercialState();
    assert.throws(
      () =>
        registerOfflineOrCentralAuthor(
          state,
          {
            authorId: 'A88',
            email: 'new88@example.com',
            phone: '',
            registrationSource: 'offline',
            packageName: 'Infinity',
            agreementStatus: 'Draft',
            dealAmountInr: 18500,
            advanceReceivedInr: 0,
            coordinator: 'Meera Nair',
          },
          NOW,
          { mode: 'connected' },
        ),
      /preview mode/i,
    );

    // Manual UID entry in preview does NOT verify identity or auto-activate
    const { state: next, record: account } = registerOfflineOrCentralAuthor(
      state,
      {
        authorId: 'A88',
        email: 'manual.uid@example.com',
        phone: '',
        registrationSource: 'offline',
        existingFirebaseUid: 'uid_manual_unverified_88',
        packageName: 'Infinity',
        agreementStatus: 'Draft',
        dealAmountInr: 18500,
        advanceReceivedInr: 0,
        coordinator: 'Meera Nair',
      },
      NOW,
      { mode: 'preview' },
    );

    assert.equal(account.identityVerificationStatus, 'unverified_manual_entry');
    assert.equal(account.activationState, 'verification_pending');

    // Connected mode cannot locally activate author workspace
    assert.throws(
      () => updateAuthorActivation(next, account.id, 'author_workspace_active', NOW, null, { mode: 'connected' }),
      /preview mode/i,
    );
  });

  it('enforces online payment prerequisite while keeping offline/overdue access independent', () => {
    let state = createSyntheticCommercialState();

    // Online request account with paymentStatus = 'not_started' cannot activate workspace directly
    const onlineReg = registerOfflineOrCentralAuthor(
      state,
      {
        authorId: 'A91',
        email: 'online.unpaid@example.com',
        phone: '',
        registrationSource: 'online_request',
        packageName: 'Elite',
        agreementStatus: 'Signed',
        dealAmountInr: 34500,
        advanceReceivedInr: 0,
        coordinator: 'Meera Nair',
      },
      NOW,
      { mode: 'preview' },
    );
    state = onlineReg.state;
    assert.throws(
      () =>
        updateAuthorActivation(
          state,
          onlineReg.record.id,
          'author_workspace_active',
          NOW,
          'uid_online_91',
          { mode: 'preview' },
        ),
      /require verified payment/i,
    );

    // Offline author with zero advance CAN activate workspace independently
    const offlineReg = registerOfflineOrCentralAuthor(
      state,
      {
        authorId: 'A92',
        email: 'offline.zero@example.com',
        phone: '',
        registrationSource: 'offline',
        packageName: 'Infinity',
        agreementStatus: 'Draft',
        dealAmountInr: 18500,
        advanceReceivedInr: 0,
        coordinator: 'Meera Nair',
      },
      NOW,
      { mode: 'preview' },
    );
    const activatedOffline = updateAuthorActivation(
      offlineReg.state,
      offlineReg.record.id,
      'author_workspace_active',
      NOW,
      'uid_offline_92',
      { mode: 'preview' },
    );
    const offlineAccount = activatedOffline.accounts.find((a) => a.id === offlineReg.record.id)!;
    assert.equal(offlineAccount.activationState, 'author_workspace_active');
    assert.equal(offlineAccount.authorWorkspaceEligible, true);

    // Suspension revokes author workspace access while preserving bookstore customer capability
    const accWithBookstore = activatedOffline.accounts.find((a) => a.bookstoreEligible)!;
    const suspended = updateAuthorActivation(
      activatedOffline,
      accWithBookstore.id,
      'suspended',
      NOW,
      undefined,
      { mode: 'preview' },
    );
    const updated = suspended.accounts.find((a) => a.id === accWithBookstore.id)!;
    assert.equal(updated.authorWorkspaceEligible, false);
    assert.equal(updated.bookstoreEligible, true);
  });
});

describe('Batch 3.1 P0 — Canonical Agreement Transition & Verification Safety', () => {
  it('enforces explicit transition matrix and rejects skipped transitions', () => {
    const state = createSyntheticCommercialState();
    const { state: s1, created } = createPublishingRequest(
      state,
      {
        source: 'online_request',
        authorName: 'Neha Rao',
        authorEmail: 'neha.rao@example.com',
        authorPhone: '+91 98111 00001',
        bookTitle: 'Silent Currents',
        manuscriptSummary: '60k words',
        planName: 'Infinity',
        coordinator: 'Meera Nair',
      },
      NOW,
      { mode: 'preview' },
    );

    // Cannot jump from request_received directly to signed or awaiting_payment
    assert.equal(PUBLISHING_REQUEST_TRANSITIONS.request_received.includes('signed'), false);
    assert.throws(
      () => advancePublishingRequestStage(s1, created.id, 'signed', 'Meera Nair', NOW, { mode: 'preview' }),
      /Invalid agreement stage transition/i,
    );
    assert.throws(
      () => advancePublishingRequestStage(s1, created.id, 'awaiting_payment', 'Meera Nair', NOW, { mode: 'preview' }),
      /final agreement is executed|Invalid agreement stage transition/i,
    );
  });

  it('fails closed on connected signature without authoritative digest-matched verification contract', () => {
    let state = createSyntheticCommercialState();
    const { state: s1, created } = createPublishingRequest(
      state,
      {
        source: 'online_request',
        authorName: 'Kabir Joshi',
        authorEmail: 'kabir@example.com',
        authorPhone: '',
        bookTitle: 'Northern Lights',
        manuscriptSummary: '55k words',
        planName: 'Elite',
        coordinator: 'Meera Nair',
      },
      NOW,
      { mode: 'preview' },
    );
    state = advancePublishingRequestStage(s1, created.id, 'under_review', 'Meera Nair', NOW, { mode: 'preview' });
    state = advancePublishingRequestStage(state, created.id, 'revised_agreement', 'Meera Nair', NOW, { mode: 'preview' });
    state = advancePublishingRequestStage(state, created.id, 'awaiting_signature', 'Meera Nair', NOW, { mode: 'preview' });

    // Connected mode rejects signing without authoritative verification service & contract
    assert.throws(
      () => advancePublishingRequestStage(state, created.id, 'signed', 'Meera Nair', NOW, { mode: 'connected' }),
      /verification service is unavailable|authoritative agreement/i,
    );

    const trustedVerifier = {
      verifyContract: (
        c: { serverVerificationId: string | null; executionSnapshotDigest: string },
        expectedDigest: string,
      ) => ({
        verified: c.serverVerificationId === 'SRV-VER-01' && c.executionSnapshotDigest === expectedDigest,
      }),
    };

    // Connected mode rejects mismatched/non-SHA-256 digest
    const req = state.requests.find((r) => r.id === created.id)!;
    const binding = {
      authorId: 'A-KABIR',
      accountId: 'ACC-KABIR',
      purchaseIntentId: 'PI-KABIR-01',
      executedAgreementRef: 'AGR-EXEC-01',
    };
    const validDigest = computeAgreementSnapshotDigest(req, binding);
    const agreedPaise = inrToPaise(req.planTerms.agreedTotalInr);
    assert.throws(
      () =>
        advancePublishingRequestStage(state, created.id, 'signed', 'Meera Nair', NOW, {
          mode: 'connected',
          trustedVerifier,
          verificationContract: {
            agreementId: req.id,
            authorId: binding.authorId,
            accountId: binding.accountId,
            purchaseIntentId: binding.purchaseIntentId,
            executedAgreementRef: binding.executedAgreementRef,
            planOrPackageId: req.planTerms.originalSnapshot.planName,
            approvedRevision: req.currentRevision,
            digestAlgorithm: 'SHA-256',
            executionSnapshotDigest: 'tampered_digest',
            verificationSource: 'trusted_server',
            serverVerificationId: 'SRV-VER-01',
            verifiedSignatureStatus: 'authoritative_verified',
            agreedAmountPaise: agreedPaise,
            currency: 'INR',
            verifiedAt: NOW,
          },
        }),
      /digest/i,
    );

    // Connected mode succeeds ONLY with trusted server verifier + authoritative_verified + matching SHA-256 digest & bindings
    const signedConnected = advancePublishingRequestStage(state, created.id, 'signed', 'Meera Nair', NOW, {
      mode: 'connected',
      trustedVerifier,
      verificationContract: {
        agreementId: req.id,
        authorId: binding.authorId,
        accountId: binding.accountId,
        purchaseIntentId: binding.purchaseIntentId,
        executedAgreementRef: binding.executedAgreementRef,
        planOrPackageId: req.planTerms.originalSnapshot.planName,
        approvedRevision: req.currentRevision,
        digestAlgorithm: 'SHA-256',
        executionSnapshotDigest: validDigest,
        verificationSource: 'trusted_server',
        serverVerificationId: 'SRV-VER-01',
        verifiedSignatureStatus: 'authoritative_verified',
        agreedAmountPaise: agreedPaise,
        currency: 'INR',
        verifiedAt: NOW,
      },
    });
    const signedReq = signedConnected.requests.find((r) => r.id === created.id)!;
    assert.equal(signedReq.agreementExecuted, true);
    assert.equal(signedReq.paymentReady, true);
    assert.equal(signedReq.historicalSignedSnapshots?.length, 1);
  });

  it('invalidates payment readiness on material edits and preserves historical signed snapshots across revisions', () => {
    let state = createSyntheticCommercialState();
    const req1 = state.requests.find((r) => r.id === 'REQ-01')!;
    const originalBasePrice = req1.planTerms.originalSnapshot.basePriceInr;

    state = advancePublishingRequestStage(state, 'REQ-01', 'revised_agreement', 'Meera Nair', NOW, { mode: 'preview' });
    state = advancePublishingRequestStage(state, 'REQ-01', 'awaiting_signature', 'Meera Nair', NOW, { mode: 'preview' });
    state = customizePublishingPlan(
      state,
      'REQ-01',
      {
        additionalServices: req1.planTerms.additionalServices,
        negotiatedDiscountInr: 1500,
        customizedDeliverables: req1.planTerms.customizedDeliverables,
        includedAuthorCopies: req1.planTerms.includedAuthorCopies,
        royaltyTerms: req1.planTerms.royaltyTerms,
        publishingTimeline: req1.planTerms.publishingTimeline,
        paymentScheduleSummary: req1.planTerms.paymentScheduleSummary,
        specialConditions: req1.planTerms.specialConditions,
        actor: 'Meera Nair',
        revisionSummary: 'Material discount update before signature',
      },
      NOW,
      { mode: 'preview' },
    );
    const r1 = state.requests.find((r) => r.id === 'REQ-01')!;
    assert.equal(r1.stage, 'revised_agreement');
    assert.equal(r1.paymentReady, false);
    assert.equal(r1.planTerms.originalSnapshot.basePriceInr, originalBasePrice);

    // Open new revision on already-signed REQ-02 -> historicalSignedSnapshots preserved
    const beforeSnaps = state.requests.find((r) => r.id === 'REQ-02')!.historicalSignedSnapshots?.length ?? 0;
    state = openNewAgreementRevision(state, 'REQ-02', 'Author requested hardcover upgrade', 'Meera Nair', NOW, {
      mode: 'preview',
    });
    const r2 = state.requests.find((r) => r.id === 'REQ-02')!;
    assert.equal(r2.agreementExecuted, false);
    assert.equal(r2.paymentReady, false);
    assert.equal(r2.stage, 'revised_agreement');
    assert.ok((r2.historicalSignedSnapshots?.length ?? 0) >= Math.max(1, beforeSnaps));
  });
});

describe('Batch 3.1 P1 — Author Copy Pricing Validation & Deterministic Precedence', () => {
  it('rejects invalid dates, negative/NaN prices, override > MRP, bad tiers, unsupported formats, and duplicates', () => {
    const state = createSyntheticCommercialState();
    const baseRule = state.copyPricing[0];

    // Expired & not-yet-effective pricing rules rejected during price resolution
    assert.throws(
      () => resolveAuthorUnitPrice({ ...baseRule, validTo: '2026-12-01' }, 10, baseRule.authorId, '2026-12-06'),
      /expired/i,
    );
    assert.throws(
      () => resolveAuthorUnitPrice({ ...baseRule, validFrom: '2027-01-01' }, 10, baseRule.authorId, '2026-12-06'),
      /not effective until/i,
    );

    // Unauthorized author rejected
    assert.throws(() => resolveAuthorUnitPrice(baseRule, 10, 'A99', TODAY), /not eligible|not authorized|belongs to/i);

    // Deterministic precedence: min(authorOverride ?? authorUnitPrice, lowest matching bulk tier)
    const precedenceRule = {
      ...baseRule,
      authorUnitPriceInr: 160,
      authorOverridePriceInr: 140,
      bulkTiers: [
        { minQty: 25, unitPriceInr: 145 },
        { minQty: 50, unitPriceInr: 120 },
      ],
    };
    assert.equal(resolveAuthorUnitPrice(precedenceRule, 10, baseRule.authorId, TODAY), 140);
    assert.equal(resolveAuthorUnitPrice(precedenceRule, 25, baseRule.authorId, TODAY), 140);
    assert.equal(resolveAuthorUnitPrice(precedenceRule, 50, baseRule.authorId, TODAY), 120);

    const makeInput = (overrides: Record<string, unknown>) => ({
      projectId: 'P02',
      bookId: 'B02',
      editionId: 'P02-E99',
      authorId: 'A02',
      format: 'paperback' as const,
      retailMrpInr: 399,
      authorUnitPriceInr: 150,
      minOrderQty: 5,
      bulkTiers: [{ minQty: 25, unitPriceInr: 130 }],
      authorOverridePriceInr: null,
      complimentaryIncluded: 10,
      validFrom: '2026-12-01',
      validTo: '2027-12-01',
      stockAvailable: 20,
      podAvailable: true,
      shippingPolicy: 'Actual',
      taxPercent: 0,
      actor: 'Rohan Kulkarni',
      ...overrides,
    });

    // Invalid date range
    assert.throws(
      () => validateAuthorCopyPricingInput(state, makeInput({ validFrom: '2027-12-02', validTo: '2027-12-01' })),
      /before|after|range|on or before/i,
    );
    // Negative / NaN prices
    assert.throws(() => validateAuthorCopyPricingInput(state, makeInput({ authorUnitPriceInr: -10 })), /positive|greater than zero/i);
    assert.throws(() => validateAuthorCopyPricingInput(state, makeInput({ retailMrpInr: Number.NaN })), /finite/i);
    // Override > MRP or <= 0
    assert.throws(() => validateAuthorCopyPricingInput(state, makeInput({ authorOverridePriceInr: 500 })), /Retail MRP/i);
    assert.throws(() => validateAuthorCopyPricingInput(state, makeInput({ authorOverridePriceInr: 0 })), /positive|greater than zero/i);
    // Duplicate bulk tier
    assert.throws(
      () =>
        validateAuthorCopyPricingInput(
          state,
          makeInput({
            bulkTiers: [
              { minQty: 25, unitPriceInr: 130 },
              { minQty: 25, unitPriceInr: 120 },
            ],
          }),
        ),
      /duplicate/i,
    );
    // Unsupported format (eBook)
    assert.throws(
      () => validateAuthorCopyPricingInput(state, makeInput({ format: 'ebook' })),
      /paperback|hardcover/i,
    );
    // Duplicate (projectId, editionId) when creating without id
    assert.throws(
      () =>
        validateAuthorCopyPricingInput(
          state,
          makeInput({ projectId: baseRule.projectId, editionId: baseRule.editionId, authorId: baseRule.authorId }),
        ),
      /already exists/i,
    );
    // Stale expectedRevision rejected
    assert.throws(
      () =>
        upsertAuthorCopyPricing(
          state,
          {
            ...baseRule,
            expectedRevision: 99,
            actor: 'Rohan Kulkarni',
          },
          NOW,
          { mode: 'preview' },
        ),
      /stale|revision|updated/i,
    );
  });
});

describe('Batch 3.1 P1 — Author Copy Orders, Inventory & Transition Safety', () => {
  it('blocks insufficient stock with zero partial allocation and blocks disabled POD', () => {
    let state = createSyntheticCommercialState();
    const rule = state.copyPricing[0];
    const stockBefore = rule.stockAvailable;

    // Requesting more than stockAvailable from stock fails completely
    assert.throws(
      () =>
        createAuthorCopyOrder(
          state,
          {
            authorId: rule.authorId,
            projectId: rule.projectId,
            editionId: rule.editionId,
            complimentaryQuantity: 0,
            paidQuantity: stockBefore + 5,
            shippingInr: 150,
            deliveryAddress: '12 MG Road, Bengaluru',
            printingRequirement: 'from_stock',
            actor: 'Rohan Kulkarni',
          },
          NOW,
          { mode: 'preview' },
        ),
      /Insufficient stock/i,
    );

    // Disable POD and verify POD order is rejected
    state = upsertAuthorCopyPricing(
      state,
      {
        ...rule,
        podAvailable: false,
        actor: 'Rohan Kulkarni',
      },
      NOW,
      { mode: 'preview' },
    );

    assert.throws(
      () =>
        createAuthorCopyOrder(
          state,
          {
            authorId: rule.authorId,
            projectId: rule.projectId,
            editionId: rule.editionId,
            complimentaryQuantity: 0,
            paidQuantity: 10,
            shippingInr: 150,
            deliveryAddress: '12 MG Road, Bengaluru',
            printingRequirement: 'print_on_demand',
            actor: 'Rohan Kulkarni',
          },
          NOW,
          { mode: 'preview' },
        ),
      /Print-on-demand is disabled/i,
    );
  });

  it('restores stock and complimentary copies once on cancel, requires courier+tracking, and does NOT restore delivered comp copies on refund', () => {
    const initial = createSyntheticCommercialState();
    const ruleBefore = initial.copyPricing[0];
    const ruleId = ruleBefore.id;
    const compBefore = remainingComplimentaryCopies(ruleBefore);
    const stockBefore = ruleBefore.stockAvailable;
    const paidQty = Math.max(ruleBefore.minOrderQty, 5);
    const compQty = Math.min(2, compBefore);

    const created1 = createAuthorCopyOrder(
      initial,
      {
        authorId: ruleBefore.authorId,
        projectId: ruleBefore.projectId,
        editionId: ruleBefore.editionId,
        complimentaryQuantity: compQty,
        paidQuantity: paidQty,
        shippingInr: 100,
        deliveryAddress: '12 MG Road, Bengaluru',
        printingRequirement: 'from_stock',
        actor: 'Rohan Kulkarni',
      },
      NOW,
      { mode: 'preview' },
    );

    const ruleAfterCreate = created1.state.copyPricing.find((r) => r.id === ruleId)!;
    assert.equal(ruleAfterCreate.stockAvailable, stockBefore - (compQty + paidQty));
    assert.equal(remainingComplimentaryCopies(ruleAfterCreate), compBefore - compQty);

    // Cancel restores stock and complimentary copies exactly once
    const cancelled = updateAuthorCopyOrderStatus(
      created1.state,
      created1.order.id,
      { status: 'cancelled', actor: 'Rohan Kulkarni' },
      NOW,
      { mode: 'preview' },
    );
    const ruleAfterCancel = cancelled.copyPricing.find((r) => r.id === ruleId)!;
    assert.equal(ruleAfterCancel.stockAvailable, stockBefore);
    assert.equal(remainingComplimentaryCopies(ruleAfterCancel), compBefore);

    // Terminal state cannot transition again (prevents double restoration)
    assert.deepEqual(COPY_ORDER_TRANSITIONS.cancelled, []);
    assert.throws(
      () =>
        updateAuthorCopyOrderStatus(
          cancelled,
          created1.order.id,
          { status: 'cancelled', actor: 'Rohan Kulkarni' },
          NOW,
          { mode: 'preview' },
        ),
      /Invalid.*transition/i,
    );

    // Advance order through full lifecycle to delivered, then refund
    let s = created1.state;
    const ordId = created1.order.id;
    s = updateAuthorCopyOrderStatus(s, ordId, { status: 'confirmed', paymentStatus: 'recorded', actor: 'Rohan' }, NOW, { mode: 'preview' });
    s = updateAuthorCopyOrderStatus(s, ordId, { status: 'printing_or_allocation', actor: 'Rohan' }, NOW, { mode: 'preview' });
    s = updateAuthorCopyOrderStatus(s, ordId, { status: 'packed', actor: 'Rohan' }, NOW, { mode: 'preview' });

    // Dispatch requires BOTH courier AND tracking number
    assert.throws(
      () =>
        updateAuthorCopyOrderStatus(
          s,
          ordId,
          { status: 'dispatched', courier: 'BlueDart', trackingNumber: '', actor: 'Rohan' },
          NOW,
          { mode: 'preview' },
        ),
      /courier|tracking/i,
    );

    s = updateAuthorCopyOrderStatus(
      s,
      ordId,
      { status: 'dispatched', courier: 'BlueDart', trackingNumber: 'BD-991002', actor: 'Rohan' },
      NOW,
      { mode: 'preview' },
    );
    s = updateAuthorCopyOrderStatus(s, ordId, { status: 'delivered', actor: 'Rohan' }, NOW, { mode: 'preview' });

    // Refunding a delivered order MUST NOT restore delivered complimentary copies or stock
    const compBeforeRefund = remainingComplimentaryCopies(s.copyPricing.find((r) => r.id === ruleId)!);
    const stockBeforeRefund = s.copyPricing.find((r) => r.id === ruleId)!.stockAvailable;
    const refunded = updateAuthorCopyOrderStatus(s, ordId, { status: 'refunded', actor: 'Rohan' }, NOW, {
      mode: 'preview',
    });
    const ruleAfterRefund = refunded.copyPricing.find((r) => r.id === ruleId)!;
    assert.equal(remainingComplimentaryCopies(ruleAfterRefund), compBeforeRefund);
    assert.equal(ruleAfterRefund.stockAvailable, stockBeforeRefund);

    // Connected mode blocks moving paid order into fulfillment without verified payment
    assert.throws(
      () =>
        updateAuthorCopyOrderStatus(
          created1.state,
          created1.order.id,
          { status: 'confirmed', paymentStatus: 'recorded', actor: 'Rohan' },
          NOW,
          { mode: 'connected' },
        ),
      /preview mode|verified payment/i,
    );
  });
});

describe('Batch 3.1 P1 — Paise-Exact Installment & Payment Accounting Safety', () => {
  it('handles fractional INR cleanly in paise and preserves explicit per-installment allocations on reversal/refund (no re-pooling)', () => {
    assert.equal(inrToPaise(100.33) + inrToPaise(100.33) + inrToPaise(100.34), 30100);
    assert.equal(paiseToInr(30100), 301);

    let state = createSyntheticCommercialState();
    state = saveProjectPaymentPlan(
      state,
      {
        projectId: 'P03',
        authorId: 'A03',
        mode: 'installments',
        agreedDealInr: 301,
        additionalChargesInr: 0,
        approvedDiscountInr: 0,
        installments: [
          { id: 'I1', label: 'First', milestone: 'M1', amountInr: 100.33, dueDate: '2026-12-10' },
          { id: 'I2', label: 'Second', milestone: 'M2', amountInr: 100.33, dueDate: '2026-12-20' },
          { id: 'I3', label: 'Third', milestone: 'M3', amountInr: 100.34, dueDate: '2026-12-30' },
        ],
        coordinator: 'Rohan Kulkarni',
      },
      NOW,
      TODAY,
      { mode: 'preview' },
    );

    const plan = state.paymentPlans.find((p) => p.projectId === 'P03')!;
    const pay1 = recordFlexiblePayment(
      state,
      {
        planId: plan.id,
        installmentId: 'I1',
        amountInr: 100.33,
        method: 'upi',
        status: 'recorded',
        referenceNumber: 'UTR-PAISE-1',
        recordedBy: 'Rohan Kulkarni',
      },
      NOW,
      TODAY,
      { mode: 'preview' },
    );
    const pay2 = recordFlexiblePayment(
      pay1.state,
      {
        planId: plan.id,
        installmentId: 'I2',
        amountInr: 100.33,
        method: 'upi',
        status: 'recorded',
        referenceNumber: 'UTR-PAISE-2',
        recordedBy: 'Rohan Kulkarni',
      },
      NOW,
      TODAY,
      { mode: 'preview' },
    );

    // Reverse pay1 (I1). I2 MUST remain paid (100.33) and I1 MUST return to 0 — NO re-pooling!
    const afterReverse = updatePaymentRecordStatus(pay2.state, pay1.payment.id, 'reversed', TODAY, {
      mode: 'preview',
    });
    const updatedPlan = afterReverse.paymentPlans.find((p) => p.id === plan.id)!;
    assert.equal(updatedPlan.installments.find((i) => i.id === 'I1')!.paidInr, 0);
    assert.equal(updatedPlan.installments.find((i) => i.id === 'I2')!.paidInr, 100.33);
    assert.equal(updatedPlan.installments.find((i) => i.id === 'I3')!.paidInr, 0);
  });

  it('rejects nonexistent installmentId, overpayment, non-INR currency, duplicate refs, and manual promotion to verified', () => {
    const state = createSyntheticCommercialState();
    const plan = state.paymentPlans[0];

    // Nonexistent installmentId
    assert.throws(
      () =>
        recordFlexiblePayment(
          state,
          {
            planId: plan.id,
            installmentId: 'DOES-NOT-EXIST',
            amountInr: 1000,
            method: 'upi',
            status: 'recorded',
            referenceNumber: 'UTR-BAD-INST',
            recordedBy: 'Rohan',
          },
          NOW,
          TODAY,
          { mode: 'preview' },
        ),
      /does not exist/i,
    );

    // Overpayment above total remaining plan balance
    assert.throws(
      () =>
        recordFlexiblePayment(
          state,
          {
            planId: plan.id,
            installmentId: null,
            amountInr: 999999,
            method: 'bank_transfer',
            status: 'recorded',
            referenceNumber: 'UTR-OVERPAY',
            recordedBy: 'Rohan',
          },
          NOW,
          TODAY,
          { mode: 'preview' },
        ),
      /exceeds total remaining/i,
    );

    // Non-INR currency rejected
    assert.throws(
      () =>
        recordFlexiblePayment(
          state,
          {
            planId: plan.id,
            installmentId: null,
            amountInr: 500,
            currency: 'USD',
            method: 'upi',
            status: 'recorded',
            referenceNumber: 'UTR-USD-1',
            recordedBy: 'Rohan',
          },
          NOW,
          TODAY,
          { mode: 'preview' },
        ),
      /INR/i,
    );

    // Duplicate reference rejected
    assert.throws(
      () =>
        recordFlexiblePayment(
          state,
          {
            planId: plan.id,
            installmentId: null,
            amountInr: 500,
            method: 'upi',
            status: 'recorded',
            referenceNumber: state.payments[0].referenceNumber,
            recordedBy: 'Rohan',
          },
          NOW,
          TODAY,
          { mode: 'preview' },
        ),
      /already recorded/i,
    );

    // Manual promotion to verified rejected
    assert.throws(
      () => updatePaymentRecordStatus(state, state.payments[0].id, 'verified', TODAY, { mode: 'preview' }),
      /gateway|verified/i,
    );

    const rec = deriveReceivablesSummary(state, TODAY);
    assert.ok(rec.totalOutstandingInr >= 0);
  });
});

describe('Batch 3.1 P1 — Submission Policy, Deduplication & PPMS Integrity', () => {
  it('enforces exact 20,000,000-byte cap, rejects duplicate pending submissions and duplicate event IDs, and blocks connected mutations', () => {
    assert.equal(AUTHOR_MAX_UPLOAD_BYTES, 20_000_000);
    assert.equal(validateAuthorUploadFile('draft.docx', 20_000_000, 'manuscript').valid, true);
    const overCap = validateAuthorUploadFile('draft.docx', 20_000_001, 'manuscript');
    assert.equal(overCap.valid, false);
    assert.equal(overCap.requiresExternalLink, true);
    assert.equal(validateExternalHttpsLink('http://drive.google.com/file/1').valid, false);
    assert.equal(validateExternalHttpsLink('https://drive.google.com/file/1').valid, true);

    const submissions = createSyntheticSubmissionsState();
    const projects = createDemoProjects();
    const crm = createDemoCrm();
    const targetProject = projects[0];

    // Valid direct upload in preview marks honest simulated_local_metadata storageState and never auto-approves
    const freshSub = { ...submissions, manuscripts: [] };
    const submitted = submitManuscript(
      freshSub,
      projects,
      {
        projectId: targetProject.id,
        authorId: targetProject.authorId,
        method: 'direct_upload',
        fileName: 'chapter1.docx',
        sizeBytes: 250_000,
        submissionNotes: 'First upload',
        assignedEditor: 'Dr. Kavita Rao',
      },
      NOW,
      { mode: 'preview' },
    );
    assert.equal(submitted.created.storageState, 'simulated_local_metadata');
    assert.equal(submitted.created.reviewStatus, 'submitted');

    // Duplicate pending manuscript on same project with same filename rejected
    assert.throws(
      () =>
        submitManuscript(
          submitted.submissions,
          submitted.projects,
          {
            projectId: targetProject.id,
            authorId: targetProject.authorId,
            method: 'direct_upload',
            fileName: 'chapter1.docx',
            sizeBytes: 250_000,
            submissionNotes: 'Duplicate attempt',
            assignedEditor: 'Dr. Kavita Rao',
          },
          NOW,
          { mode: 'preview' },
        ),
      /pending review|already/i,
    );

    // Connected mode blocks submission mutation
    assert.throws(
      () =>
        submitManuscript(
          freshSub,
          projects,
          {
            projectId: targetProject.id,
            authorId: targetProject.authorId,
            method: 'direct_upload',
            fileName: 'connected-block.docx',
            sizeBytes: 50_000,
            submissionNotes: '',
            assignedEditor: 'Dr. Kavita Rao',
          },
          NOW,
          { mode: 'connected' },
        ),
      /preview mode/i,
    );

    // Duplicate eventId is strictly deduplicated
    const ev = {
      eventId: 'EVT-DUP-999',
      type: 'manuscript_submitted' as const,
      projectId: targetProject.id,
      authorId: targetProject.authorId,
      entityId: submitted.created.id,
      actor: 'Author Portal (Preview)',
      summary: 'Duplicate event test',
      at: NOW,
      autoApproveProhibited: true as const,
    };
    const firstDispatch = dispatchAutomationEvent(submitted.submissions, submitted.projects, ev);
    const secondDispatch = dispatchAutomationEvent(firstDispatch.submissions, firstDispatch.projects, ev);
    assert.equal(firstDispatch.deduplicated, false);
    assert.equal(secondDispatch.deduplicated, true);
    assert.equal(secondDispatch.submissions.notifications.length, firstDispatch.submissions.notifications.length);

    // Connected mode blocks review decisions
    assert.throws(
      () =>
        reviewManuscript(
          submitted.submissions,
          submitted.projects,
          { manuscriptId: submitted.created.id, decision: 'approved', reviewNotes: 'ok', reviewer: 'Lead' },
          NOW,
          { mode: 'connected' },
        ),
      /preview mode/i,
    );
    if (submissions.profileUpdates[0]) {
      assert.throws(
        () =>
          reviewAuthorProfileUpdate(
            submissions,
            crm,
            projects,
            {
              requestId: submissions.profileUpdates[0].id,
              decision: 'approved',
              reviewerNote: 'ok',
              reviewer: 'Lead',
            },
            NOW,
            { mode: 'connected' },
          ),
        /preview mode/i,
      );
    }
  });

  it('preserves PPMS evidence-derived progress, internal note privacy, 8-module navigation, and 13 Bookstore sections', () => {
    const projects = createDemoProjects();
    const agreements = createStarterDemoAgreements();
    const ops = createDemoOps();
    const beforeJourney = summarizePublishingJourney(projects[0], agreements, ops, true);

    let commercial = createSyntheticCommercialState();
    commercial = updateProjectProgressExtension(
      commercial,
      projects[0].id,
      {
        paymentHold: true,
        paymentHoldReason: 'Installment overdue',
        milestoneEstimate: { milestoneId: 'design', date: '2026-12-28' },
        newNote: {
          milestoneId: 'design',
          visibility: 'internal_only',
          author: 'Rohan',
          body: 'SECRET_INTERNAL_PRODUCTION_NOTE',
          at: NOW,
        },
      },
      { mode: 'preview' },
    );

    // Manual estimates, notes, and payment hold do NOT alter canonical PPMS progress
    const afterJourney = summarizePublishingJourney(projects[0], agreements, ops, true);
    assert.equal(afterJourney.progress.percent, beforeJourney.progress.percent);
    assert.equal(afterJourney.progress.completed, beforeJourney.progress.completed);

    // Author projection strictly excludes internal_only notes
    const visibleUpdates = getAuthorVisibleProgressUpdates(commercial, projects[0].id);
    assert.equal(JSON.stringify(visibleUpdates).includes('SECRET_INTERNAL_PRODUCTION_NOTE'), false);

    // Structural non-regression: 8 top-level workspace modules & 13 Bookstore sections preserved
    assert.equal(modules.length, 8);
    assert.equal(BOOKSTORE_SECTIONS.length, 13);
  });
});
