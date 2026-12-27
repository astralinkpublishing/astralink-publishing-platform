import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  assertDevPreviewAllowed,
  createDevPreviewPublishingServer,
} from './preview-publishing-api.mjs';

async function startTestServer(t) {
  const storageDir = mkdtempSync(join(tmpdir(), 'astralink-preview-api-test-'));
  t.after(() => {
    rmSync(storageDir, { recursive: true, force: true });
  });

  const projectId = 'spartan-monument-v7cdj';
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const baseClaims = {
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    exp,
  };

  const users = new Map([
    [
      'admin-token',
      {
        ...baseClaims,
        uid: 'admin-uid-1',
        email: 'astralinkpublishing@gmail.com',
        email_verified: true,
      },
    ],
    [
      'tester-token',
      {
        ...baseClaims,
        uid: 'tester-uid-1',
        email: 'tester@example.com',
        email_verified: true,
      },
    ],
    [
      'regular-token',
      {
        ...baseClaims,
        uid: 'regular-uid-1',
        email: 'reader@example.com',
        email_verified: true,
      },
    ],
  ]);

  let dbRef = null;
  let verifiedUsersRef = null;
  const auth = {
    async verifyIdToken(token) {
      const decoded = users.get(token);
      if (!decoded) throw new Error('Invalid token');
      if (verifiedUsersRef) {
        verifiedUsersRef.set(decoded.uid, {
          uid: decoded.uid,
          email: decoded.email,
          emailVerified: decoded.email_verified,
        });
      }
      if (dbRef && decoded.email === 'astralinkpublishing@gmail.com') {
        const existing = await dbRef.getDoc(`admins/${decoded.uid}`);
        if (!existing.exists) {
          await dbRef.runTransaction(async (tx) => {
            tx.set(`admins/${decoded.uid}`, {
              active: true,
              role: 'admin',
              email: decoded.email,
            });
          });
        }
      }
      return decoded;
    },
  };

  const { server, db, verifiedUsers } = await createDevPreviewPublishingServer({
    storageDir,
    projectId,
    auth,
    env: { NODE_ENV: 'development', ASTRALINK_INTERNAL_TEST_PLAN_ENABLED: 'true' },
  });
  dbRef = db;
  verifiedUsersRef = verifiedUsers;

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  async function api(method, path, { token, body, idempotencyKey } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await response.json().catch(() => null);
    return { status: response.status, body: json };
  }

  return { api, baseUrl };
}

test('assertDevPreviewAllowed fails closed in production environments', () => {
  assert.throws(() => assertDevPreviewAllowed({ NODE_ENV: 'production' }), /production/i);
  assert.throws(() => assertDevPreviewAllowed({ ASTRALINK_ENV: 'production' }), /production/i);
  assert.throws(
    () => assertDevPreviewAllowed({ ASTRALINK_RELEASE_CHANNEL: 'production' }),
    /production/i,
  );
  assert.doesNotThrow(() => assertDevPreviewAllowed({ NODE_ENV: 'development' }));
});

test('dev preview publishing API enforces authorization, Admin Settings control, and full ₹0 test journey', async (t) => {
  const { api } = await startTestServer(t);

  // 1. Health check
  const health = await api('GET', '/healthz');
  assert.equal(health.status, 200);
  assert.equal(health.body.internalTestPlanSupported, true);

  // 2. Unauthenticated plan request fails closed
  const unauthPlans = await api('GET', '/api/v1/website-publishing-plans');
  assert.equal(unauthPlans.status, 401);

  // 3. Regular unauthorized account only receives commercial plans (never internal_test_v1)
  const regularPlans = await api('GET', '/api/v1/website-publishing-plans', {
    token: 'regular-token',
  });
  assert.equal(regularPlans.status, 200);
  assert.equal(regularPlans.body.plans.length, 6);
  assert.equal(
    regularPlans.body.plans.some((p) => p.planId === 'internal_test_v1'),
    false,
  );

  // 4. Non-admin cannot read or mutate Admin Internal Test Plan settings
  const forbiddenConfig = await api('GET', '/api/v1/admin/internal-test-plan', {
    token: 'regular-token',
  });
  assert.equal(forbiddenConfig.status, 403);

  // 5. Bootstrapped admin reads initial config and authorizes tester@example.com
  const initialConfig = await api('GET', '/api/v1/admin/internal-test-plan', {
    token: 'admin-token',
  });
  assert.equal(initialConfig.status, 200);
  assert.equal(initialConfig.body.environmentAllowed, true);
  assert.equal(initialConfig.body.enabled, true);
  assert.ok(initialConfig.body.allowedEmails.includes('astralinkpublishing@gmail.com'));

  const updatedConfig = await api('PATCH', '/api/v1/admin/internal-test-plan', {
    token: 'admin-token',
    body: {
      enabled: true,
      allowedEmails: ['astralinkpublishing@gmail.com', 'tester@example.com'],
    },
  });
  assert.equal(updatedConfig.status, 200);
  assert.deepEqual(updatedConfig.body.allowedEmails, [
    'astralinkpublishing@gmail.com',
    'tester@example.com',
  ]);

  // 6. Authorized tester receives internal_test_v1 alongside commercial plans
  const testerPlans = await api('GET', '/api/v1/website-publishing-plans', {
    token: 'tester-token',
  });
  assert.equal(testerPlans.status, 200);
  const testPlan = testerPlans.body.plans.find((p) => p.planId === 'internal_test_v1');
  assert.ok(testPlan, 'Authorized tester must see internal_test_v1');
  assert.equal(testPlan.basePricePaise, 0);
  assert.equal(testPlan.isInternalTestPlan, true);
  assert.equal(testPlan.excludeFromCommercialReporting, true);

  // Regular user still does NOT see internal_test_v1
  const regularPlansAgain = await api('GET', '/api/v1/website-publishing-plans', {
    token: 'regular-token',
  });
  assert.equal(
    regularPlansAgain.body.plans.some((p) => p.planId === 'internal_test_v1'),
    false,
  );

  // 7. Complete ₹0 test journey: submit -> Admin review + link + draft + publisher-first approve -> author sign -> zero-due settlement -> workspace active
  const submitted = await api('POST', '/api/v1/website-publishing-requests', {
    token: 'tester-token',
    idempotencyKey: 'preview-submit-1',
    body: {
      planId: testPlan.planId,
      planVersion: testPlan.version,
      authorName: 'Preview Test Author',
      authorPhone: '+91 9876543210',
      bookTitle: 'Preview Orbit Verification Book',
      language: 'English',
      genre: 'Fiction',
      pageCount: 160,
      requirements: 'End-to-end preview verification',
    },
  });
  assert.equal(submitted.status, 201);
  const agreementId = submitted.body.request.id;
  assert.ok(agreementId);

  const reviewMove = await api('PATCH', `/api/v1/publishing-requests/${agreementId}/review`, {
    token: 'admin-token',
    idempotencyKey: 'preview-review-1',
    body: { expectedRevision: 1, stage: 'consultation' },
  });
  assert.equal(reviewMove.status, 200, JSON.stringify(reviewMove.body));

  // Link/create the canonical author record for this agreement via CRM route
  let reqDoc = reviewMove.body.request;
  let authorId = reqDoc.authorId;
  if (!authorId) {
    const createAuthor = await api('POST', `/api/v1/crm/agreement-authors/${agreementId}`, {
      token: 'admin-token',
      idempotencyKey: 'preview-crm-author-1',
      body: { expectedRevision: reqDoc.revision },
    });
    assert.ok([200, 201].includes(createAuthor.status), JSON.stringify(createAuthor.body));
    authorId = createAuthor.body.author?.id ?? createAuthor.body.request?.authorId;
    const refreshed = await api('GET', `/api/v1/publishing-requests/${agreementId}`, {
      token: 'admin-token',
    });
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
    reqDoc = refreshed.body.request;
  }

  // Issue invitation & have the verified tester accept it (real author-identity HTTP flow)
  const inviteRes = await api('POST', `/api/v1/author-accounts/${authorId}/invitations`, {
    token: 'admin-token',
    idempotencyKey: 'preview-invite-1',
    body: { email: 'tester@example.com' },
  });
  assert.ok([200, 201].includes(inviteRes.status), JSON.stringify(inviteRes.body));

  const acceptRes = await api('POST', '/api/v1/author-invitations/accept', {
    token: 'tester-token',
    idempotencyKey: 'preview-accept-1',
    body: {
      invitationId: inviteRes.body.invitation.id,
      invitationToken: inviteRes.body.invitationToken,
    },
  });
  assert.equal(acceptRes.status, 200, JSON.stringify(acceptRes.body));

  const legalText =
    'ASTRALINK PUBLISHING AGREEMENT (INTERNAL TEST INR 0). This non-production test agreement confirms zero-due settlement and Author Project Workspace activation.';
  const draftRes = await api('PATCH', `/api/v1/publishing-requests/${agreementId}/legal-draft`, {
    token: 'admin-token',
    idempotencyKey: 'preview-draft-1',
    body: {
      expectedRevision: reqDoc.revision,
      expectedDraftVersion: 0,
      text: legalText,
    },
  });
  assert.equal(draftRes.status, 200, JSON.stringify(draftRes.body));
  reqDoc = draftRes.body.request;

  const approveRes = await api('POST', `/api/v1/publishing-requests/${agreementId}/approve`, {
    token: 'admin-token',
    idempotencyKey: 'preview-approve-1',
    body: {
      expectedRevision: reqDoc.revision,
      expectedDraftVersion: reqDoc.legalDraft.version,
      sendForSignature: true,
      executionMode: 'first_party',
      legalText,
      publisherSignature: {
        typedName: 'Astralink Publisher',
        consent: true,
        consentVersion: '1.0.0',
      },
    },
  });
  assert.equal(approveRes.status, 200, JSON.stringify(approveRes.body));

  const reviewViewRes = await api(
    'GET',
    `/api/v1/publishing-requests/${agreementId}/agreement-review`,
    { token: 'tester-token' },
  );
  assert.equal(reviewViewRes.status, 200, JSON.stringify(reviewViewRes.body));
  const reviewView = reviewViewRes.body.agreement;

  // Author signs first-party agreement
  const signRes = await api('POST', `/api/v1/publishing-requests/${agreementId}/author-signature`, {
    token: 'tester-token',
    idempotencyKey: 'preview-sign-1',
    body: {
      expectedRevision: reviewView.requestRevision,
      approvedRevision: reviewView.approvedRevision,
      approvedCanonicalSha256: reviewView.approvedCanonicalSha256,
      typedName: 'Preview Test Author',
      consent: true,
      consentVersion: '1.0.0',
      acceptReview: true,
    },
  });
  assert.equal(signRes.status, 200, JSON.stringify(signRes.body));
  assert.equal(signRes.body.agreement.executed, true);

  // Payment summary reports zero_due_test and allows zero-due settlement without Zoho Payments
  const paymentSummary = await api(
    'GET',
    `/api/v1/publishing-requests/${agreementId}/payment-summary`,
    { token: 'tester-token' },
  );
  assert.equal(paymentSummary.status, 200, JSON.stringify(paymentSummary.body));
  assert.equal(paymentSummary.body.paymentMode, 'zero_due_test');
  assert.equal(paymentSummary.body.agreedTotalPaise, 0);
  assert.equal(paymentSummary.body.isInternalTestRecord, true);
  assert.equal(paymentSummary.body.canSettleZeroDueTest, true);
  assert.deepEqual(paymentSummary.body.invoiceReferences, []);

  // Zero-due test settlement activates isolated TEST-... project
  const settleRes = await api(
    'POST',
    `/api/v1/publishing-requests/${agreementId}/zero-due-test-settlement`,
    {
      token: 'tester-token',
      idempotencyKey: 'preview-settle-1',
      body: {},
    },
  );
  assert.equal(settleRes.status, 200, JSON.stringify(settleRes.body));
  assert.equal(settleRes.body.settled, true);
  assert.equal(settleRes.body.paymentMode, 'zero_due_test');
  assert.equal(settleRes.body.isInternalTestRecord, true);
  assert.match(settleRes.body.projectId, /^TEST-/);

  // Author Project Workspace is immediately accessible in My Account / Author Portal
  const workspaceRes = await api('GET', '/api/v1/author-portal/workspace', {
    token: 'tester-token',
  });
  assert.equal(workspaceRes.status, 200, JSON.stringify(workspaceRes.body));
  const testProject = workspaceRes.body.projects.find((p) => p.id === settleRes.body.projectId);
  assert.ok(testProject, 'Active TEST-... project must appear in Author Project Workspace');
  assert.equal(testProject.isInternalTestRecord, true);

  // Commercial dashboard strictly excludes internal test records
  const dashboardRes = await api('GET', '/api/v1/commercial/dashboard', {
    token: 'admin-token',
  });
  assert.equal(dashboardRes.status, 200, JSON.stringify(dashboardRes.body));
  assert.equal(dashboardRes.body.dues.length, 0);
  assert.equal(dashboardRes.body.pendingCopyRequests.length, 0);
  assert.equal(dashboardRes.body.commercialApprovals.length, 0);

  // 8. Admin disabling internal_test_v1 immediately hides it from testers
  const disableRes = await api('PATCH', '/api/v1/admin/internal-test-plan', {
    token: 'admin-token',
    body: {
      enabled: false,
      allowedEmails: ['astralinkpublishing@gmail.com', 'tester@example.com'],
    },
  });
  assert.equal(disableRes.status, 200);
  assert.equal(disableRes.body.enabled, false);

  const hiddenPlans = await api('GET', '/api/v1/website-publishing-plans', {
    token: 'tester-token',
  });
  assert.equal(hiddenPlans.status, 200);
  assert.equal(
    hiddenPlans.body.plans.some((p) => p.planId === 'internal_test_v1'),
    false,
  );
});
