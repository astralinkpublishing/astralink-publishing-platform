import test from 'node:test';
import assert from 'node:assert/strict';
import { createTransactionalFirestoreAdapter } from '../server/foundation/transactions.mjs';
import { createPublishingRequestApiHandler } from '../server/publishing-requests/apiHandler.mjs';
import { TEST_AUTHORITATIVE_PLAN_CATALOG as planCatalog } from './fixtures/publishing-plan-catalog.mjs';

function makeAuthVerifier() {
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const users: Record<string, { uid: string; email: string; email_verified: boolean; exp: number }> = {
    'tok-admin': { uid: 'uid-admin', email: 'admin@astralink.invalid', email_verified: true, exp: futureExp },
    'tok-author': { uid: 'uid-author-1', email: 'ananya@example.com', email_verified: true, exp: futureExp },
    'tok-other': { uid: 'uid-author-2', email: 'other@example.com', email_verified: true, exp: futureExp },
  };
  return {
    async verifyIdToken(token: string) {
      const hit = users[token];
      if (!hit) throw new Error('Invalid token');
      return hit;
    },
  };
}

function makePrivateStorage() {
  const objects = new Map<string, Buffer>();
  return {
    async putImmutable(key: string, bytes: Buffer) {
      const existing = objects.get(key);
      if (existing && !existing.equals(bytes)) {
        throw new Error('Immutable storage conflict');
      }
      objects.set(key, Buffer.from(bytes));
      return '1';
    },
    async get(key: string) {
      const bytes = objects.get(key);
      if (!bytes) throw new Error('Missing object');
      return Buffer.from(bytes);
    },
  };
}

async function callApi(
  handler: ReturnType<typeof createPublishingRequestApiHandler>,
  method: string,
  url: string,
  token: string,
  body?: unknown,
  idempotencyKey?: string,
) {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
  return handler({ method, url, headers, body });
}

test('Connected backend synchronizes independent Plan & Agreement customization threads, hides internal notes, and unlocks canonical author profile on execution', async () => {
  const db = createTransactionalFirestoreAdapter();
  const privateStorage = makePrivateStorage();
  const now = '2026-12-09T10:00:00.000Z';

  // Seed authorized admin staff, CRM author, and linked author entitlement account
  await db.runTransaction(async (tx) => {
    tx.set('admins/uid-admin', {
      uid: 'uid-admin',
      email: 'admin@astralink.invalid',
      role: 'admin',
      active: true,
    });
    tx.set('crm_authors/AUTH-SYNC-1', {
      id: 'AUTH-SYNC-1',
      name: 'Ananya Verma',
      email: 'ananya@example.com',
      phone: '+919876543210',
      registrationSource: 'online_request',
      linkedPublishingRequestIds: [],
      linkedProjectIds: [],
      status: 'onboarding',
      revision: 1,
    });
    tx.set('author_accounts/uid-author-1', {
      authorId: 'AUTH-SYNC-1',
      firebaseUid: 'uid-author-1',
      verifiedEmail: 'ananya@example.com',
      status: 'linked',
      roles: ['customer'],
      authorWorkspaceEligible: false,
      identityProofMethod: 'invitation_acceptance',
      identityVerifiedAt: now,
      linkedPublishingRequestIds: [],
      authorizedProjectIds: [],
      revision: 1,
    });
  });

  const handler = createPublishingRequestApiHandler({
    db,
    auth: makeAuthVerifier(),
    planCatalog,
    privateStorage,
    firstPartySigningEnabled: true,
    clock: () => now,
  });

  // 1. Author initiates website request with empty customization comments (allowed)
  const emptyRes = await callApi(
    handler,
    'POST',
    '/api/v1/website-publishing-requests',
    'tok-author',
    {
      planId: 'elite_v1',
      planVersion: '1',
      authorName: 'Ananya Verma',
      authorPhone: '+919876543210',
      penName: 'Ananya V.',
      bookTitle: 'Silent Horizon',
      language: 'English',
      pageCount: 210,
      requirements: '',
    },
    'idem-empty-1',
  );
  assert.equal(emptyRes.status, 201);
  const reqId = (emptyRes.body as { request: { id: string } }).request.id;

  // Bind request to CRM author, internal staff note, and linked author account
  await db.runTransaction(async (tx) => {
    const seededReq = (await tx.get(`publishing_requests/${reqId}`)).data()!;
    tx.set(`publishing_requests/${reqId}`, {
      ...seededReq,
      authorId: 'AUTH-SYNC-1',
      internalNotes: 'STRICTLY INTERNAL STAFF NOTE — MUST NEVER REACH AUTHOR',
    });
    const acct = (await tx.get('author_accounts/uid-author-1')).data()!;
    tx.set('author_accounts/uid-author-1', {
      ...acct,
      linkedPublishingRequestIds: [reqId],
    });
  });

  // 2. Author adds independent comment to Plan Customization thread
  const authorPlanComment = await callApi(
    handler,
    'POST',
    `/api/v1/publishing-requests/${reqId}/customization-comments`,
    'tok-author',
    {
      expectedRevision: 1,
      thread: 'plan',
      body: 'Please include 15 complimentary copies and a hardcover edition.',
    },
  );
  assert.equal(authorPlanComment.status, 200);
  const afterPlanReq = (authorPlanComment.body as { request: any }).request;
  assert.equal(afterPlanReq.planCustomizationThread.length, 1);
  assert.equal(afterPlanReq.agreementCustomizationThread.length, 0);
  assert.equal(afterPlanReq.planCustomizationThread[0].thread, 'plan');
  assert.equal(afterPlanReq.planCustomizationThread[0].authorRole, 'author');
  assert.equal(afterPlanReq.planCustomizationThread[0].revision, 1);

  // 3. Author adds independent comment to Agreement Customization thread
  const authorAgrComment = await callApi(
    handler,
    'POST',
    `/api/v1/publishing-requests/${reqId}/customization-comments`,
    'tok-author',
    {
      expectedRevision: afterPlanReq.revision,
      thread: 'agreement',
      body: 'Please clarify monthly royalty settlement timelines.',
    },
  );
  assert.equal(authorAgrComment.status, 200);
  const afterAgrReq = (authorAgrComment.body as { request: any }).request;
  assert.equal(afterAgrReq.planCustomizationThread.length, 1);
  assert.equal(afterAgrReq.agreementCustomizationThread.length, 1);
  assert.equal(afterAgrReq.agreementCustomizationThread[0].thread, 'agreement');

  // 4. Unauthorized other user cannot post to this agreement, and author cannot forge consultation summary
  const otherDenied = await callApi(
    handler,
    'POST',
    `/api/v1/publishing-requests/${reqId}/customization-comments`,
    'tok-other',
    { expectedRevision: afterAgrReq.revision, thread: 'plan', body: 'Unauthorized attempt' },
  );
  assert.equal(otherDenied.status, 403);

  const authorKindDenied = await callApi(
    handler,
    'POST',
    `/api/v1/publishing-requests/${reqId}/customization-comments`,
    'tok-author',
    {
      expectedRevision: afterAgrReq.revision,
      thread: 'plan',
      body: 'Attempted forged outcome',
      kind: 'consultation_summary',
    },
  );
  assert.equal(authorKindDenied.status, 403);

  // 5. Admin replies independently to Plan thread (consultation outcome) & Agreement thread (mutually agreed note)
  const adminPlanReply = await callApi(
    handler,
    'POST',
    `/api/v1/publishing-requests/${reqId}/customization-comments`,
    'tok-admin',
    {
      expectedRevision: afterAgrReq.revision,
      thread: 'plan',
      body: 'Discussed over phone: agreed to include 15 copies under updated schedule.',
      kind: 'consultation_summary',
      channel: 'Phone',
      actorName: 'Priya Coordinator',
    },
  );
  assert.equal(adminPlanReply.status, 200);
  const afterAdminPlan = (adminPlanReply.body as { request: any }).request;
  assert.equal(afterAdminPlan.planCustomizationThread.length, 2);
  assert.equal(afterAdminPlan.planCustomizationThread[1].authorRole, 'publisher');
  assert.equal(afterAdminPlan.planCustomizationThread[1].kind, 'consultation_summary');
  assert.equal(afterAdminPlan.planCustomizationThread[1].channel, 'Phone');

  const adminAgrReply = await callApi(
    handler,
    'POST',
    `/api/v1/publishing-requests/${reqId}/customization-comments`,
    'tok-admin',
    {
      expectedRevision: afterAdminPlan.revision,
      thread: 'agreement',
      body: 'Clause 6 updated to specify payout within 15 business days of statement publication.',
      kind: 'mutually_agreed_note',
      channel: 'Portal',
      actorName: 'Priya Coordinator',
    },
  );
  assert.equal(adminAgrReply.status, 200);
  const afterAdminAgr = (adminAgrReply.body as { request: any }).request;

  // Comments must NEVER silently mutate contractual total or terms
  const afterComments = (await db.getDoc(`publishing_requests/${reqId}`)).data()!;
  assert.equal(afterComments.agreedTotalPaise, planCatalog.elite_v1.basePricePaise);
  assert.equal(afterComments.planCustomizationThread.length, 2);
  assert.equal(afterComments.agreementCustomizationThread.length, 2);

  // 6. Admin moves to consultation, saves legal draft, and executes publisher-first Sign & Share
  const toConsult = await callApi(
    handler,
    'PATCH',
    `/api/v1/publishing-requests/${reqId}/review`,
    'tok-admin',
    { expectedRevision: afterAdminAgr.revision, stage: 'consultation' },
  );
  assert.equal(toConsult.status, 200);
  const afterConsult = (toConsult.body as { request: any }).request;

  const legalDocText =
    'ASTRALINK PUBLISHING AGREEMENT\n\nClause 1: Author retains 100% copyright of Silent Horizon. ' +
    'Clause 6: Monthly royalty statements are published and settled within 15 business days. ' +
    'Both parties agree to authenticated electronic acceptance under IT Act Section 10A.';

  const savedDraft = await callApi(
    handler,
    'PATCH',
    `/api/v1/publishing-requests/${reqId}/legal-draft`,
    'tok-admin',
    { expectedRevision: afterConsult.revision, expectedDraftVersion: 0, text: legalDocText },
  );
  assert.equal(savedDraft.status, 200);
  const afterDraft = (savedDraft.body as { request: any }).request;

  const approved = await callApi(
    handler,
    'POST',
    `/api/v1/publishing-requests/${reqId}/approve`,
    'tok-admin',
    {
      expectedRevision: afterDraft.revision,
      sendForSignature: true,
      executionMode: 'first_party',
      legalText: legalDocText,
      expectedDraftVersion: afterDraft.legalDraft?.version ?? 1,
      publisherSignature: {
        typedName: 'Authorized Publisher',
        consent: true,
        consentVersion: '1.0.0',
      },
    },
  );
  assert.equal(approved.status, 200);
  assert.equal((approved.body as { request: any }).request.approvedSignatureOrder, 'publisher_first');

  // 7. Author reads agreement review: both independent threads synced, internalNotes stripped!
  const reviewRes = await callApi(
    handler,
    'GET',
    `/api/v1/publishing-requests/${reqId}/agreement-review`,
    'tok-author',
  );
  assert.equal(reviewRes.status, 200);
  const review = (reviewRes.body as { agreement: any }).agreement;
  assert.equal(review.planCustomizationThread.length, 2);
  assert.equal(review.agreementCustomizationThread.length, 2);
  assert.equal(review.planCustomizationThread[0].authorRole, 'author');
  assert.equal(review.planCustomizationThread[1].authorRole, 'publisher');
  assert.equal(review.planCustomizationThread[1].kind, 'consultation_summary');
  assert.equal(review.agreementCustomizationThread[1].kind, 'mutually_agreed_note');
  assert.equal(JSON.stringify(review).includes('STRICTLY INTERNAL STAFF NOTE'), false);

  // 8. Author requests changes with independent plan + agreement notes (NOT concatenated)
  const changeReq = await callApi(
    handler,
    'POST',
    `/api/v1/publishing-requests/${reqId}/agreement-review`,
    'tok-author',
    {
      expectedRevision: review.requestRevision,
      approvedRevision: review.approvedRevision,
      approvedCanonicalSha256: review.approvedCanonicalSha256,
      decision: 'changes_requested',
      note: 'Please adjust cover revision count.',
      planCustomizationComment: 'Confirm 20 copies instead of 15.',
      agreementCustomizationComment: 'Allow 3 cover design revision rounds.',
    },
  );
  assert.equal(changeReq.status, 200);
  const afterChangeAgr = (changeReq.body as { agreement: any }).agreement;
  assert.equal(afterChangeAgr.planCustomizationThread.length, 3);
  assert.equal(afterChangeAgr.agreementCustomizationThread.length, 3);
  assert.equal(afterChangeAgr.planCustomizationThread[2].body, 'Confirm 20 copies instead of 15.');
  assert.equal(afterChangeAgr.agreementCustomizationThread[2].body, 'Allow 3 cover design revision rounds.');

  // 9. Admin opens new revision (invalidates prior publisher signature), re-signs & shares
  const reopened = await callApi(
    handler,
    'POST',
    `/api/v1/publishing-requests/${reqId}/revisions`,
    'tok-admin',
    { expectedRevision: afterChangeAgr.requestRevision, reason: 'Incorporate author changes' },
  );
  assert.equal(reopened.status, 200);
  const afterReopen = (reopened.body as { request: any }).request;
  assert.equal(afterReopen.firstPartyPublisherSignature, null);

  const revisedLegalDocText =
    legalDocText + '\nClause 7: Up to 3 cover design revisions included.';
  const resavedDraft = await callApi(
    handler,
    'PATCH',
    `/api/v1/publishing-requests/${reqId}/legal-draft`,
    'tok-admin',
    {
      expectedRevision: afterReopen.revision,
      expectedDraftVersion: afterReopen.legalDraft?.version ?? 1,
      text: revisedLegalDocText,
    },
  );
  assert.equal(resavedDraft.status, 200);
  const afterResavedDraft = (resavedDraft.body as { request: any }).request;

  const reApproved = await callApi(
    handler,
    'POST',
    `/api/v1/publishing-requests/${reqId}/approve`,
    'tok-admin',
    {
      expectedRevision: afterResavedDraft.revision,
      sendForSignature: true,
      executionMode: 'first_party',
      legalText: revisedLegalDocText,
      expectedDraftVersion: afterResavedDraft.legalDraft?.version ?? 2,
      publisherSignature: {
        typedName: 'Authorized Publisher',
        consent: true,
        consentVersion: '1.0.0',
      },
    },
  );
  assert.equal(reApproved.status, 200);

  // 10. Author accepts & signs -> executes agreement, archives PDF, unlocks canonical Author Profile
  const freshReview = (
    (await callApi(handler, 'GET', `/api/v1/publishing-requests/${reqId}/agreement-review`, 'tok-author'))
      .body as { agreement: any }
  ).agreement;

  const signed = await callApi(
    handler,
    'POST',
    `/api/v1/publishing-requests/${reqId}/author-signature`,
    'tok-author',
    {
      expectedRevision: freshReview.requestRevision,
      approvedRevision: freshReview.approvedRevision,
      approvedCanonicalSha256: freshReview.approvedCanonicalSha256,
      typedName: 'Ananya Verma',
      consent: true,
      consentVersion: '1.0.0',
      acceptReview: true,
    },
  );
  assert.equal(signed.status, 200);
  const executedAgr = (signed.body as { agreement: any }).agreement;
  assert.equal(executedAgr.executed, true);
  assert.equal(executedAgr.pdfAvailable, true);

  // Verify canonical author profile was unlocked atomically in transaction
  const updatedAuthor = (await db.getDoc('crm_authors/AUTH-SYNC-1')).data()!;
  assert.equal(updatedAuthor.profileUnlocked, true);
  assert.equal(updatedAuthor.penName, 'Ananya V.');
  // Profile completion is not workspace activation: payment remains a separate gate.
  const accountAfterSigning = (await db.getDoc('author_accounts/uid-author-1')).data()!;
  assert.equal(accountAfterSigning.authorWorkspaceEligible, false);
  assert.equal(accountAfterSigning.status, 'linked');
  assert.ok(String(updatedAuthor.profileUnlockedByAgreementId).includes(reqId));
  assert.ok(
    Array.isArray(updatedAuthor.executedAgreementIds) &&
      updatedAuthor.executedAgreementIds.some((id: string) => String(id).includes(reqId)),
  );

  // Verify immutable archive exists and reopening is blocked
  const blockedReopen = await callApi(
    handler,
    'POST',
    `/api/v1/publishing-requests/${reqId}/revisions`,
    'tok-admin',
    { expectedRevision: executedAgr.requestRevision, reason: 'Attempt post-exec edit' },
  );
  assert.equal(blockedReopen.status, 409);
  assert.equal((blockedReopen.body as { code: string }).code, 'AGREEMENT_IMMUTABLE');
});
