import { createCommercialRoutes } from '../server/commercial/apiHandler.mjs';
import { createCentralIdentityService } from '../server/author-identity/repository.mjs';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTransactionalFirestoreAdapter } from '../server/foundation/transactions.mjs';
import { createAuthorIdentityApiHandler } from '../server/author-identity/apiHandler.mjs';
import { canonicalizeJson, sha256Hex } from '../server/foundation/canonicalVerification.mjs';
import { createOfflineAuthorRegistrationService } from '../server/author-registration/repository.mjs';
import {
  ConnectedAuthorIdentityAdapter,
  ConnectedAuthorPortalAdapter,
  RepositoryAdapterError,
} from '../src/backend/repositories.ts';
import { TEST_AUTHORITATIVE_PLAN_CATALOG } from './fixtures/publishing-plan-catalog.mjs';

function createAuthMock(tokens: Record<string, Record<string, unknown>>) {
  return {
    async verifyIdToken(token: string) {
      const payload = tokens[token];
      if (!payload) {
        const err = new Error('Invalid token') as Error & { code?: string };
        err.code = 'auth/argument-error';
        throw err;
      }
      return payload;
    },
  };
}

function createHarness(options: {
  nowIso?: string;
  initialDocs?: Record<string, Record<string, unknown>>;
  customerVerifier?: {
    configured: boolean;
    verifyCustomerAccount: (input: {
      customerAccountId: string;
      firebaseUid: string | null;
      verifiedEmail: string;
    }) => Promise<{
      verified: boolean;
      customerAccountId: string;
      verifiedEmail: string | null;
      reason?: string;
    }>;
  } | null;
  paymentVerifier?: {
    configured: boolean;
    verifyAgreedPayment: (input: {
      publishingRequestId: string;
      authorId: string;
      expectedAmountPaise: number;
      currency: string;
      paymentReference: string | null;
    }) => Promise<{
      verified: boolean;
      verificationSource: 'trusted_gateway' | 'manual' | 'unverified';
      paymentReference: string | null;
      verifiedAmountPaise: number;
      reason?: string;
    }>;
  } | null;
} = {}) {
  let currentNow = new Date(options.nowIso ?? '2026-12-07T10:00:00.000Z');
  const db = createTransactionalFirestoreAdapter({
    'admins/uid-admin': {
      uid: 'uid-admin',
      role: 'admin',
      active: true,
      suspended: false,
      revoked: false,
    },
    'admins/uid-editorial': {
      uid: 'uid-editorial',
      role: 'editorial',
      active: true,
      suspended: false,
      revoked: false,
    },
    ...(options.initialDocs ?? {}),
  });
  const exp = Math.floor(new Date('2027-01-01T00:00:00.000Z').getTime() / 1000);

  const auth = createAuthMock({
    'tok-admin': { uid: 'uid-admin', email: 'admin@astralink.in', email_verified: true, exp },
    'tok-editorial': { uid: 'uid-editorial', email: 'editor@astralink.in', email_verified: true, exp },
    'tok-author-a': { uid: 'uid-author-a', email: 'aanya@example.com', email_verified: true, exp },
    'tok-author-b': { uid: 'uid-author-b', email: 'rohan@example.com', email_verified: true, exp },
    'tok-unverified': { uid: 'uid-unverified', email: 'aanya@example.com', email_verified: false, exp },
  });

  const handler = createAuthorIdentityApiHandler({
    db,
    auth,
    customerVerifier: options.customerVerifier ?? null,
    paymentVerifier: options.paymentVerifier ?? null,
    clock: () => currentNow,
  });

  async function call(
    method: string,
    url: string,
    token: string | null,
    body?: Record<string, unknown>,
    idempotencyKey?: string,
  ) {
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
    return handler({ method, url, headers, body: body ?? null });
  }

  async function seed(path: string, data: Record<string, unknown>) {
    await db.runTransaction(async (tx) => {
      tx.set(path, data);
    });
  }

  async function read(path: string) {
    const snap = await db.getDoc(path);
    return snap.exists ? (snap.data() as Record<string, unknown>) : null;
  }

  function advanceHours(hours: number) {
    currentNow = new Date(currentNow.getTime() + hours * 3600 * 1000);
  }

  return { db, auth, handler, call, seed, read, advanceHours, getNow: () => currentNow };
}

describe('Fast Track 1C — Central Identity, Author Access, Activation & UID Portal', () => {
  for (const automatic of [true,false]) it((automatic?'Automatic':'Manual')+' promotion requires full live settlement of the exact project', async () => {
    const authorId='AUTH-PROMOTE',agreementId='AGR-PROMOTE',projectId='FIN-PROMOTE',bookId='BOOK-PROMOTE';
    const uid='uid-author-a',email='aanya@example.com',at='2026-12-07T10:00:00.000Z';
    const payload={agreementId,authorId,bookTitle:'Synthetic promotion',
      negotiatedTerms:{agreedAmountPaise:1000,currency:'INR',includedAuthorCopies:0,royaltyTerms:'Synthetic terms'}};
    const revision=sha256Hex(canonicalizeJson(payload)),hash='sha256:'+revision;
    const plan={id:projectId,projectId,authorId,agreementId,agreementRevision:revision,currency:'INR',agreedTotalPaise:1000,
      paidPaise:1000,gatewayPaidPaise:1000,outstandingPaise:0,reconciliationStatus:'balanced',status:'settled',paymentEnvironment:'live',
      installments:[{id:'I-1',amountPaise:1000,paidPaise:1000}]};
    const binding={id:agreementId,agreementId,projectId,bookId,authorId,revision,archiveId:'ARC-PROMOTE',executed:true,executedAt:at,
      amountMinor:1000,currency:'INR',payment:'required',financeOnly:true,paymentSource:'zoho_installments',zohoEnvironment:'live',zohoAccountId:'12345678'};
    const planPath='project_payment_plans/'+projectId,projectPath='projects/'+projectId;
    const h=createHarness({initialDocs:{
      ['crm_authors/'+authorId]:{id:authorId,email,registrationSource:'online_request',linkedPublishingRequestIds:[agreementId],linkedProjectIds:[]},
      ['author_identity_mappings/'+authorId]:{firebaseUid:uid,firebaseUidVerified:true,publishingRequestId:agreementId},
      ['author_accounts/'+uid]:{authorId,firebaseUid:uid,verifiedEmail:email,status:'linked',roles:['customer'],authorWorkspaceEligible:false,
        identityProofMethod:'invitation_acceptance',identityVerifiedAt:at,linkedPublishingRequestIds:[agreementId],authorizedProjectIds:[],revision:1},
      ['publishing_requests/'+agreementId]:{...payload,id:agreementId,authorEmail:email,source:'online_request',stage:'verified_execution',
        agreedTotalPaise:1000,currency:'INR',agreementExecuted:true,executionMethod:'first_party_electronic_acceptance',executionArchiveId:'ARC-PROMOTE',
        canonicalAgreementSha256:hash,executionVerificationId:'VER-PROMOTE',approvedRevision:4,revision:5},
      'agreement_execution_archives/ARC-PROMOTE':{id:'ARC-PROMOTE',agreementId,authorId,authorUid:uid,authorSignature:{uid},
        publisherSignature:{uid:'uid-admin'},approvedPayload:payload,approvedCanonicalSha256:hash,agreedAmountPaise:1000,revision:4,executedAt:at,
        artifact:{sha256:'fixture'},artifactStatus:'signed_pdf_archived',executionMethod:'first_party_electronic_acceptance'},
      ['agreement_finance_bindings/'+projectId]:binding,
      ['agreement_project_bindings/'+agreementId]:{projectId,agreementId,authorId,revision},
      [projectPath]:{id:projectId,bookId,authorId,title:payload.bookTitle,state:'pending_payment',financeOnly:true,financeAgreementId:agreementId,workflowRevision:1},
      [planPath]:plan,
    }});
    if (automatic) {
      const identity=createCentralIdentityService({db:h.db});
      const actor={uid:'uid-admin',role:'admin',emailVerified:true,tokenExpiresAtMs:Date.now()+60000};
      const activate=()=>identity.afterSettlement(actor,plan);
      assert.equal((await activate()).workspaceActivation,'review_required');
      await h.seed('author_uid_links/'+uid,{firebaseUid:uid,authorId});
      assert.deepEqual(await identity.afterSettlement(actor,{...plan,paymentEnvironment:'sandbox'}),{...plan,paymentEnvironment:'sandbox'});
      assert.equal((await identity.afterSettlement({...actor,role:'author'},plan)).workspaceActivation,'review_required');
      await h.seed(planPath,{...plan,paidPaise:500,outstandingPaise:500});
      assert.equal((await activate()).workspaceActivation,'review_required');
      assert.equal((await h.read(projectPath))?.state,'pending_payment');
      await h.seed(planPath,{...plan,revision:1,status:'outstanding',paidPaise:500,gatewayPaidPaise:500,outstandingPaise:500,
        installments:[{...plan.installments[0],paidPaise:500,dueDate:'2026-12-07',label:'Final'}]});
      const route=createCommercialRoutes({db:h.db,auth:h.auth,clock:h.getNow,financialProviders:{
        zohoPayments:{configured:true,getPayment:async()=>({provider:'zoho_payments',id:'pay-final',projectId,authorId,
          accountId:binding.zohoAccountId,environment:'live',currency:'INR',status:'captured',disputed:false,refundedMinor:0,capturedMinor:500})}
      }});
      const req={method:'POST',headers:{'content-type':'application/json',authorization:'Bearer tok-admin','idempotency-key':'payment-activation-1'},
        async *iterator(){yield Buffer.from(JSON.stringify({reference:'pay-final',expectedRevision:1}));}};
      const url=new URL('https://example.org/api/v1/publishing-projects/'+projectId+'/commercial/payments/zoho');
      const result:unknown[]=[];
      await route(req,url,(status:number,data:unknown)=>result.push(status,data));
      assert.equal(result[0],200,JSON.stringify(result));
      assert.equal((result[1] as {workspaceActivation:string}).workspaceActivation,'active');
      assert.equal((await h.read(planPath))?.paidPaise,1000);
      assert.equal((await activate()).workspaceActivation,'active');
      assert.equal((await h.read('author_accounts/'+uid))?.revision,2);
      assert.deepEqual((await h.read('author_accounts/'+uid))?.authorizedProjectIds,[projectId]);
      assert.equal((await h.read(projectPath))?.state,'active');
      return;
    }
    const url='/api/v1/author-accounts/'+authorId+'/activate';
    const input={publishingRequestId:agreementId,expectedRevision:1};
    assert.equal((await h.call('POST',url,'tok-author-a',input,'promotion-forbidden')).status,403);
    for(const change of [{paidPaise:500,gatewayPaidPaise:500,outstandingPaise:500},{paymentEnvironment:'sandbox'},{sandboxPaidPaise:1},
      {reconciliationStatus:'mismatch'},{agreementRevision:'0'.repeat(64)}]){
      await h.seed(planPath,{...plan,...change});
      assert.equal((await h.call('POST',url,'tok-admin',input,'promotion-invalid')).body.code,'FINANCE_PROJECT_NOT_PROMOTED');
    }
    await h.seed(planPath,plan);
    h.db.setFailOnWritePath(projectPath);
    assert.equal((await h.call('POST',url,'tok-admin',input,'promotion-write')).body.code,'TRANSACTION_WRITE_FAILED');
    assert.equal((await h.read('author_accounts/'+uid))?.status,'linked');
    assert.equal((await h.read(projectPath))?.state,'pending_payment');
    h.db.setFailOnWritePath(null);
    const responses=await Promise.all([h.call('POST',url,'tok-admin',input,'promotion-one'),h.call('POST',url,'tok-admin',input,'promotion-two')]);
    assert.deepEqual(responses.map(response=>response.status).sort(),[200,409]);
    const winner=responses[0].status===200?'promotion-one':'promotion-two';
    assert.equal((await h.call('POST',url,'tok-admin',input,winner)).status,200);
    assert.deepEqual((await h.read('author_accounts/'+uid))?.authorizedProjectIds,[projectId]);
    assert.equal((await h.read(projectPath))?.bookId,bookId);
    assert.equal((await h.read(projectPath))?.state,'active');
    assert.ok((await h.read(projectPath))?.milestones);
    assert.equal((await h.db.listCollection('projects')).length,1);
    assert.deepEqual(await h.read(planPath),plan);
  });

  it('rejects staff-entered UID + matching email without account-holder proof and requires invitation acceptance', async () => {
    const h = createHarness();
    await h.seed('crm_authors/AUTH-1', {
      id: 'AUTH-1',
      name: 'Aanya Sen',
      email: 'aanya@example.com',
      phone: '+919876543210',
      registrationSource: 'offline',
      linkedPublishingRequestIds: [],
      linkedProjectIds: [],
      status: 'onboarding',
      revision: 1,
    });

    // Staff cannot bypass holder proof via direct UID link
    const directRes = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-1/link-uid',
      'tok-admin',
      { firebaseUid: 'uid-author-a', email: 'aanya@example.com' },
    );
    assert.equal(directRes.status, 403);
    assert.equal(directRes.body.code, 'HOLDER_PROOF_REQUIRED');

    // Activation fails before verified holder linking
    const unlinkedAct = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-1/activate',
      'tok-admin',
      { expectedRevision: 1 },
      'act-unlinked',
    );
    assert.equal(unlinkedAct.status, 409);
    assert.equal(unlinkedAct.body.code, 'IDENTITY_NOT_VERIFIED');
  });

  it('enforces single-use hashed invitation acceptance, expiry, revocation, wrong-user denial, and zero raw token storage', async () => {
    const h = createHarness();
    await h.seed('crm_authors/AUTH-INV', {
      id: 'AUTH-INV',
      name: 'Aanya Sen',
      email: 'aanya@example.com',
      phone: '+919876543210',
      registrationSource: 'offline',
      linkedPublishingRequestIds: [],
      linkedProjectIds: [],
      status: 'onboarding',
      revision: 1,
    });

    // Editorial cannot issue invitations
    const deniedIssue = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-INV/invitations',
      'tok-editorial',
      { expiresInHours: 24 },
      'inv-denied',
    );
    assert.equal(deniedIssue.status, 403);

    // Admin issues invitation
    const issueRes = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-INV/invitations',
      'tok-admin',
      { expiresInHours: 24 },
      'inv-1',
    );
    assert.equal(issueRes.status, 201);
    const inviteId = issueRes.body.invitation.id as string;
    const rawToken = issueRes.body.invitationToken as string;
    assert.ok(rawToken && rawToken.length >= 32);

    // Raw token is NEVER stored in Firestore or audit logs
    const storedInvite = await h.read(`author_invitations/${inviteId}`);
    assert.ok(storedInvite && typeof storedInvite.tokenHashSha256 === 'string');
    assert.notEqual(storedInvite.tokenHashSha256, rawToken);
    const invRows = await h.db.listCollection('author_invitations');
    const auditRows = await h.db.listCollection('author_identity_audit_logs');
    const idempRows = await h.db.listCollection('idempotency_keys');
    for (const row of [...invRows, ...auditRows, ...idempRows]) {
      assert.equal(JSON.stringify(row).includes(rawToken), false);
    }

    // Idempotent replay does NOT leak raw token a second time
    const issueReplay = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-INV/invitations',
      'tok-admin',
      { expiresInHours: 24 },
      'inv-1',
    );
    assert.equal(issueReplay.status, 200);
    assert.equal(issueReplay.body.invitationToken, null);

    // Unverified email holder cannot accept
    const unverifiedRes = await h.call(
      'POST',
      '/api/v1/author-invitations/accept',
      'tok-unverified',
      { invitationId: inviteId, invitationToken: rawToken },
      'accept-unverified',
    );
    assert.equal(unverifiedRes.status, 403);
    assert.equal(unverifiedRes.body.code, 'EMAIL_NOT_VERIFIED');

    // Wrong email holder cannot accept
    const wrongUserRes = await h.call(
      'POST',
      '/api/v1/author-invitations/accept',
      'tok-author-b',
      { invitationId: inviteId, invitationToken: rawToken },
      'accept-wrong-user',
    );
    assert.equal(wrongUserRes.status, 403);
    assert.equal(wrongUserRes.body.code, 'INVITATION_EMAIL_MISMATCH');

    // Tampered token rejected
    const badTokenRes = await h.call(
      'POST',
      '/api/v1/author-invitations/accept',
      'tok-author-a',
      { invitationId: inviteId, invitationToken: 'tampered_invalid_token_value_123456' },
      'accept-bad-token',
    );
    assert.equal(badTokenRes.status, 403);
    assert.equal(badTokenRes.body.code, 'INVALID_INVITATION_TOKEN');

    // Expired invitation rejected (advance 25 hours past 24h TTL)
    h.advanceHours(25);
    const expiredRes = await h.call(
      'POST',
      '/api/v1/author-invitations/accept',
      'tok-author-a',
      { invitationId: inviteId, invitationToken: rawToken },
      'accept-expired',
    );
    assert.equal(expiredRes.status, 410);
    assert.equal(expiredRes.body.code, 'INVITATION_EXPIRED');

    // Issue fresh invite, revoke it, ensure revoked invite cannot be accepted
    const issue2 = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-INV/invitations',
      'tok-admin',
      { expiresInHours: 48 },
      'inv-2',
    );
    const inv2Id = issue2.body.invitation.id as string;
    const inv2Token = issue2.body.invitationToken as string;
    const revRes = await h.call(
      'POST',
      `/api/v1/author-invitations/${inv2Id}/revoke`,
      'tok-admin',
      { reason: 'Superseded by updated contact' },
    );
    assert.equal(revRes.status, 200);
    const acceptRevoked = await h.call(
      'POST',
      '/api/v1/author-invitations/accept',
      'tok-author-a',
      { invitationId: inv2Id, invitationToken: inv2Token },
      'accept-revoked',
    );
    assert.equal(acceptRevoked.status, 410);
    assert.equal(acceptRevoked.body.code, 'INVITATION_REVOKED');

    // Issue third invite, accept cleanly, then verify replay rejection
    const issue3 = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-INV/invitations',
      'tok-admin',
      { expiresInHours: 48 },
      'inv-3',
    );
    const inv3Id = issue3.body.invitation.id as string;
    const inv3Token = issue3.body.invitationToken as string;
    const acceptOk = await h.call(
      'POST',
      '/api/v1/author-invitations/accept',
      'tok-author-a',
      { invitationId: inv3Id, invitationToken: inv3Token },
      'accept-ok',
    );
    assert.equal(acceptOk.status, 200);
    assert.equal(acceptOk.body.account.status, 'linked');
    assert.equal(acceptOk.body.account.authorWorkspaceEligible, false);
    assert.equal(acceptOk.body.account.identityProofMethod, 'invitation_acceptance');

    // Replay with new idempotency key is rejected as already used
    const replayAccept = await h.call(
      'POST',
      '/api/v1/author-invitations/accept',
      'tok-author-a',
      { invitationId: inv3Id, invitationToken: inv3Token },
      'accept-replay-2',
    );
    assert.equal(replayAccept.status, 409);
    assert.equal(replayAccept.body.code, 'INVITATION_ALREADY_USED');
  });

  it('prevents duplicate Firebase UID bindings and detects conflicting crm_authors vs legacy authors profiles', async () => {
    const h = createHarness();
    await h.seed('crm_authors/AUTH-ONE', {
      id: 'AUTH-ONE',
      name: 'Aanya One',
      email: 'aanya@example.com',
      registrationSource: 'offline',
      linkedPublishingRequestIds: [],
      linkedProjectIds: [],
      status: 'onboarding',
      revision: 1,
    });
    await h.seed('crm_authors/AUTH-TWO', {
      id: 'AUTH-TWO',
      name: 'Aanya Duplicate',
      email: 'aanya@example.com',
      registrationSource: 'offline',
      linkedPublishingRequestIds: [],
      linkedProjectIds: [],
      status: 'onboarding',
      revision: 1,
    });
    await h.seed('crm_authors/AUTH-CONFLICT', {
      id: 'AUTH-CONFLICT',
      name: 'Conflict Author',
      email: 'new@example.com',
      registrationSource: 'offline',
      status: 'onboarding',
      revision: 1,
    });
    await h.seed('authors/AUTH-CONFLICT', {
      id: 'AUTH-CONFLICT',
      name: 'Conflict Author',
      portalEmail: 'legacy@example.com',
    });

    const conflictOverview = await h.call('GET', '/api/v1/author-accounts/AUTH-CONFLICT', 'tok-admin');
    assert.equal(conflictOverview.status, 409);
    assert.equal(conflictOverview.body.code, 'AUTHOR_PROFILE_CONFLICT');

    // Link uid-author-a to AUTH-ONE
    const inv1 = await h.call('POST', '/api/v1/author-accounts/AUTH-ONE/invitations', 'tok-admin', {}, 'dup-1');
    const acc1 = await h.call(
      'POST',
      '/api/v1/author-invitations/accept',
      'tok-author-a',
      { invitationId: inv1.body.invitation.id, invitationToken: inv1.body.invitationToken },
      'dup-acc-1',
    );
    assert.equal(acc1.status, 200);

    // Attempt to bind same uid-author-a to AUTH-TWO -> 409 DUPLICATE_IDENTITY
    const inv2 = await h.call('POST', '/api/v1/author-accounts/AUTH-TWO/invitations', 'tok-admin', {}, 'dup-2');
    const acc2 = await h.call(
      'POST',
      '/api/v1/author-invitations/accept',
      'tok-author-a',
      { invitationId: inv2.body.invitation.id, invitationToken: inv2.body.invitationToken },
      'dup-acc-2',
    );
    assert.equal(acc2.status, 409);
    assert.equal(acc2.body.code, 'DUPLICATE_IDENTITY');
  });

  it('enforces trusted customer verification, independent customer/author capabilities, and preserves active authors on additional offline registrations', async () => {
    // 1. Fail-closed when customer verifier is unconfigured
    const unconfigured = createHarness({ customerVerifier: null });
    await unconfigured.seed('crm_authors/AUTH-CUST', {
      id: 'AUTH-CUST',
      name: 'Aanya Sen',
      email: 'aanya@example.com',
      registrationSource: 'offline',
      status: 'onboarding',
      revision: 1,
    });
    const unconfRes = await unconfigured.call(
      'POST',
      '/api/v1/author-accounts/AUTH-CUST/link-customer',
      'tok-admin',
      { customerAccountId: 'cus_123' },
      'cust-unconf',
    );
    assert.equal(unconfRes.status, 503);
    assert.equal(unconfRes.body.code, 'CUSTOMER_VERIFIER_UNAVAILABLE');

    // 2. Trusted customer verifier rejects unverified customer IDs and accepts verified ones
    const h = createHarness({
      customerVerifier: {
        configured: true,
        async verifyCustomerAccount({ customerAccountId, verifiedEmail }) {
          if (customerAccountId === 'cus_verified_01' && verifiedEmail === 'aanya@example.com') {
            return { verified: true, customerAccountId, verifiedEmail };
          }
          return { verified: false, customerAccountId, verifiedEmail: null, reason: 'No matching customer.' };
        },
      },
    });
    await h.seed('crm_authors/AUTH-CUST', {
      id: 'AUTH-CUST',
      name: 'Aanya Sen',
      email: 'aanya@example.com',
      phone: '+919999999999',
      registrationSource: 'offline',
      linkedPublishingRequestIds: [],
      linkedProjectIds: [],
      status: 'onboarding',
      revision: 1,
    });
    await h.seed('authors/AUTH-CUST', {
      id: 'AUTH-CUST',
      name: 'Aanya Sen',
      portalEmail: 'aanya@example.com',
      legacyCustomField: 'PRESERVE_ME',
    });

    const badCust = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-CUST/link-customer',
      'tok-admin',
      { customerAccountId: 'cus_forged' },
      'cust-bad',
    );
    assert.equal(badCust.status, 403);
    assert.equal(badCust.body.code, 'UNVERIFIED_CUSTOMER_ACCOUNT');

    // Invite & accept to link Firebase UID
    const inv = await h.call('POST', '/api/v1/author-accounts/AUTH-CUST/invitations', 'tok-admin', {}, 'cust-inv');
    const acc = await h.call(
      'POST',
      '/api/v1/author-invitations/accept',
      'tok-author-a',
      { invitationId: inv.body.invitation.id, invitationToken: inv.body.invitationToken },
      'cust-acc',
    );
    assert.equal(acc.status, 200);

    // Link verified customer -> grants customer capability WITHOUT activating author workspace!
    const okCust = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-CUST/link-customer',
      'tok-admin',
      { customerAccountId: 'cus_verified_01', expectedRevision: acc.body.account.revision },
      'cust-ok',
    );
    assert.equal(okCust.status, 200);
    assert.equal(okCust.body.account.bookstoreCustomerEligible, true);
    assert.deepEqual(okCust.body.account.roles, ['customer']);
    assert.equal(okCust.body.account.authorWorkspaceEligible, false);

    // Activate offline author workspace (flexible installment arrangement — no full payment required!)
    const activated = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-CUST/activate',
      'tok-admin',
      { expectedRevision: okCust.body.account.revision },
      'cust-act',
    );
    assert.equal(activated.status, 200);
    assert.equal(activated.body.account.status, 'active');
    assert.equal(activated.body.account.authorWorkspaceEligible, true);
    assert.equal(activated.body.account.paymentPrerequisiteMode, 'offline_flexible_installment');
    assert.equal(activated.body.account.milestoneRestrictionsIndependent, true);
    assert.ok(activated.body.account.roles.includes('author'));
    assert.ok(activated.body.account.roles.includes('customer'));

    // Legacy authors doc is untouched, and approved_authors compatibility projection is created
    assert.equal((await h.read('authors/AUTH-CUST'))?.legacyCustomField, 'PRESERVE_ME');
    assert.equal((await h.read('approved_authors/AUTH-CUST'))?.status, 'active');

    // CRITICAL INVARIANT: Additional offline registration for an already-active author MUST preserve active author access!
    const regService = createOfflineAuthorRegistrationService({
      db: h.db,
      planCatalog: TEST_AUTHORITATIVE_PLAN_CATALOG,
      identityVerifier: {
        configured: true,
        async verifyUidOwnership({ firebaseUid, expectedEmail }) {
          return { verified: true, firebaseUid, verifiedEmail: expectedEmail };
        },
      },
      clock: () => h.getNow(),
    });
    await regService.registerOfflineAuthor(
      {
        uid: 'uid-admin',
        role: 'admin',
        email: 'admin@astralink.in',
        emailVerified: true,
        suspended: false,
        revoked: false,
        tokenExpiresAtMs: Date.now() + 60_000,
      },
      {
        registrationMode: 'existing_author',
        source: 'offline',
        existingAuthorId: 'AUTH-CUST',
        firebaseUid: 'uid-author-a',
        authorName: 'Aanya Sen',
        authorEmail: 'aanya@example.com',
        bookTitle: 'Second Book Offline',
        planId: 'elite_v1',
        negotiatedAmountPaise: 2000000,
        advanceAmountPaise: 500000,
        agreementRef: 'AGR-OFF-2',
        agreementStatus: 'draft',
        flexiblePaymentSchedule: {
          mode: 'installments',
          summary: '2 installments',
          installments: [
            { label: 'Advance', amountPaise: 500000 },
            { label: 'Balance', amountPaise: 1500000 },
          ],
        },
      },
      { idempotencyKey: 'second-book-preserve' },
    );

    const preservedAccount = await h.read('author_accounts/uid-author-a');
    assert.ok(preservedAccount);
    assert.equal(preservedAccount.status, 'active');
    assert.equal(preservedAccount.authorWorkspaceEligible, true);
    assert.ok((preservedAccount.roles as string[]).includes('author'));
    assert.ok((preservedAccount.roles as string[]).includes('customer'));

    // Suspending author workspace MUST preserve independent bookstore customer capability
    const suspended = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-CUST/suspend',
      'tok-admin',
      { expectedRevision: preservedAccount.revision, reason: 'Temporary review hold' },
      'cust-susp',
    );
    assert.equal(suspended.status, 200);
    assert.equal(suspended.body.account.status, 'suspended');
    assert.equal(suspended.body.account.authorWorkspaceEligible, false);
    assert.equal(suspended.body.account.bookstoreCustomerEligible, true);
    assert.ok(suspended.body.account.roles.includes('customer'));

    // Revoking removes 'author' role while preserving 'customer' role independently
    const revoked = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-CUST/revoke',
      'tok-admin',
      { expectedRevision: suspended.body.account.revision, reason: 'Contract terminated' },
      'cust-rev',
    );
    assert.equal(revoked.status, 200);
    assert.equal(revoked.body.account.status, 'revoked');
    assert.equal(revoked.body.account.authorWorkspaceEligible, false);
    assert.equal(revoked.body.account.bookstoreCustomerEligible, true);
    assert.deepEqual(revoked.body.account.roles, ['customer']);

    // Authorized reactivation restores author workspace + 'author' role
    const reactivated = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-CUST/reactivate',
      'tok-admin',
      { expectedRevision: revoked.body.account.revision, reason: 'Reinstated by publisher' },
      'cust-react',
    );
    assert.equal(reactivated.status, 200);
    assert.equal(reactivated.body.account.status, 'active');
    assert.equal(reactivated.body.account.authorWorkspaceEligible, true);
    assert.ok(reactivated.body.account.roles.includes('author'));
    assert.ok(reactivated.body.account.roles.includes('customer'));
  });

  it('enforces online payment prerequisites (executed agreement + gateway-verified payment + authorized project) and rejects manual payments or unavailable verifiers', async () => {
    const seedOnline = async (h: ReturnType<typeof createHarness>, { executed }: { executed: boolean }) => {
      await h.seed('crm_authors/AUTH-ONL', {
        id: 'AUTH-ONL',
        name: 'Aanya Online',
        email: 'aanya@example.com',
        registrationSource: 'online_request',
        linkedPublishingRequestIds: ['PREQ-ONL-1'],
        linkedProjectIds: ['PROJ-ONL-1'],
        status: 'onboarding',
        revision: 1,
      });
      await h.seed('publishing_requests/PREQ-ONL-1', {
        id: 'PREQ-ONL-1',
        source: 'online_website',
        authorId: 'AUTH-ONL',
        agreedTotalPaise: 2499900,
        currency: 'INR',
        agreementExecuted: executed,
        canonicalAgreementSha256: executed ? 'a'.repeat(64) : null,
        executionVerificationId: executed ? 'SIG-VER-1' : null,
      });
      await h.seed('projects/PROJ-ONL-1', {
        id: 'PROJ-ONL-1',
        authorId: 'AUTH-ONL',
        title: 'Online Book',
      });
      await h.seed('projects/PROJ-FOREIGN', {
        id: 'PROJ-FOREIGN',
        authorId: 'AUTH-OTHER',
        title: 'Foreign Book',
      });
    };

    const linkOnline = async (h: ReturnType<typeof createHarness>) => {
      const inv = await h.call('POST', '/api/v1/author-accounts/AUTH-ONL/invitations', 'tok-admin', {}, 'onl-inv');
      const acc = await h.call(
        'POST',
        '/api/v1/author-invitations/accept',
        'tok-author-a',
        { invitationId: inv.body.invitation.id, invitationToken: inv.body.invitationToken },
        'onl-acc',
      );
      return acc.body.account.revision as number;
    };

    // A. Unexecuted agreement rejected
    const hNoExec = createHarness({ paymentVerifier: null });
    await seedOnline(hNoExec, { executed: false });
    const revA = await linkOnline(hNoExec);
    const resNoExec = await hNoExec.call(
      'POST',
      '/api/v1/author-accounts/AUTH-ONL/activate',
      'tok-admin',
      { expectedRevision: revA, publishingRequestId: 'PREQ-ONL-1', authorizedProjectId: 'PROJ-ONL-1' },
      'onl-noexec',
    );
    assert.equal(resNoExec.status, 409);
    assert.equal(resNoExec.body.code, 'AGREEMENT_NOT_EXECUTED');

    // B. Payment verifier unconfigured -> fails closed 503
    const hNoPay = createHarness({ paymentVerifier: null });
    await seedOnline(hNoPay, { executed: true });
    const revB = await linkOnline(hNoPay);
    const resNoPay = await hNoPay.call(
      'POST',
      '/api/v1/author-accounts/AUTH-ONL/activate',
      'tok-admin',
      { expectedRevision: revB, publishingRequestId: 'PREQ-ONL-1', authorizedProjectId: 'PROJ-ONL-1' },
      'onl-nopay',
    );
    assert.equal(resNoPay.status, 503);
    assert.equal(resNoPay.body.code, 'PAYMENT_VERIFIER_UNAVAILABLE');

    // C. Manual payment rejected as gateway-verified (403 MANUAL_PAYMENT_NOT_VERIFIED)
    const hManual = createHarness({
      paymentVerifier: {
        configured: true,
        async verifyAgreedPayment() {
          return {
            verified: true,
            verificationSource: 'manual',
            paymentReference: 'CASH-001',
            verifiedAmountPaise: 2499900,
          };
        },
      },
    });
    await seedOnline(hManual, { executed: true });
    const revC = await linkOnline(hManual);
    const resManual = await hManual.call(
      'POST',
      '/api/v1/author-accounts/AUTH-ONL/activate',
      'tok-admin',
      { expectedRevision: revC, publishingRequestId: 'PREQ-ONL-1', authorizedProjectId: 'PROJ-ONL-1', paymentReference: 'CASH-001' },
      'onl-manual',
    );
    assert.equal(resManual.status, 403);
    assert.equal(resManual.body.code, 'MANUAL_PAYMENT_NOT_VERIFIED');

    // D. Foreign project rejected (403 UNAUTHORIZED_PROJECT) & Gateway verified succeeds (200)
    const hGateway = createHarness({
      paymentVerifier: {
        configured: true,
        async verifyAgreedPayment({ paymentReference, expectedAmountPaise }) {
          return {
            verified: paymentReference === 'pay_rzp_live_001',
            verificationSource: 'trusted_gateway',
            paymentReference,
            verifiedAmountPaise: expectedAmountPaise,
          };
        },
      },
    });
    await seedOnline(hGateway, { executed: true });
    const revD = await linkOnline(hGateway);

    const resForeignProj = await hGateway.call(
      'POST',
      '/api/v1/author-accounts/AUTH-ONL/activate',
      'tok-admin',
      { expectedRevision: revD, publishingRequestId: 'PREQ-ONL-1', authorizedProjectId: 'PROJ-FOREIGN', paymentReference: 'pay_rzp_live_001' },
      'onl-foreign',
    );
    assert.equal(resForeignProj.status, 403);
    assert.equal(resForeignProj.body.code, 'UNAUTHORIZED_PROJECT');

    const resOk = await hGateway.call(
      'POST',
      '/api/v1/author-accounts/AUTH-ONL/activate',
      'tok-admin',
      { expectedRevision: revD, publishingRequestId: 'PREQ-ONL-1', authorizedProjectId: 'PROJ-ONL-1', paymentReference: 'pay_rzp_live_001' },
      'onl-ok',
    );
    assert.equal(resOk.status, 200);
    assert.equal(resOk.body.account.status, 'active');
    assert.equal(resOk.body.account.paymentPrerequisiteMode, 'online_verified_required');
    assert.equal(resOk.body.account.paymentStatus, 'verified_gateway');
  });

  it('enforces UID-based Author Portal isolation, denies cross-author access, and strips internal notes', async () => {
    const h = createHarness();
    await h.seed('crm_authors/AUTH-A', {
      id: 'AUTH-A',
      name: 'Aanya Sen',
      email: 'aanya@example.com',
      registrationSource: 'offline',
      linkedProjectIds: ['PROJ-A'],
      status: 'onboarding',
      revision: 1,
    });
    await h.seed('projects/PROJ-A', {
      id: 'PROJ-A',
      authorId: 'AUTH-A',
      title: 'Aanya Book',
      internalNotes: 'CONFIDENTIAL_STAFF_NOTE',
      coordinatorUid: 'uid-admin',
    });
    await h.seed('projects/PROJ-B', {
      id: 'PROJ-B',
      authorId: 'AUTH-B',
      title: 'Rohan Book',
      internalNotes: 'ROHAN_SECRET',
    });
    await h.seed('agreements/AGR-A', {
      id: 'AGR-A',
      authorId: 'AUTH-A',
      adminReviewNotes: 'STAFF_ONLY_REVIEW',
      status: 'approved_by_admin',
    });
    await h.seed('agreements/AGR-B', {
      id: 'AGR-B',
      authorId: 'AUTH-B',
      status: 'approved_by_admin',
    });
    await h.seed('publishing_requests/PREQ-A', {
      id: 'PREQ-A',
      authorId: 'AUTH-A',
      internalNotes: 'NEGOTIATION_FLOOR_PRICE',
      messages: [
        { id: 'm1', visibility: 'internal', body: 'Do not share with author' },
        { id: 'm2', visibility: 'author', body: 'Welcome to Astralink!' },
      ],
    });

    // Invite + accept -> still inactive -> portal MUST deny 403
    const inv = await h.call('POST', '/api/v1/author-accounts/AUTH-A/invitations', 'tok-admin', {}, 'port-inv');
    const acc = await h.call(
      'POST',
      '/api/v1/author-invitations/accept',
      'tok-author-a',
      { invitationId: inv.body.invitation.id, invitationToken: inv.body.invitationToken },
      'port-acc',
    );
    const deniedBeforeAct = await h.call('GET', '/api/v1/author-portal/workspace', 'tok-author-a');
    assert.equal(deniedBeforeAct.status, 403);

    // Activate Author A
    const act = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-A/activate',
      'tok-admin',
      { expectedRevision: acc.body.account.revision, authorizedProjectId: 'PROJ-A' },
      'port-act',
    );
    assert.equal(act.status, 200);

    // Author A loads UID-based portal: strictly sees only own records, internal notes stripped!
    const ws = await h.call('GET', '/api/v1/author-portal/workspace', 'tok-author-a');
    assert.equal(ws.status, 200);
    assert.equal(ws.body.authMode, 'firebase_uid');
    assert.equal(ws.body.firebaseUid, 'uid-author-a');
    assert.equal(ws.body.authorId, 'AUTH-A');
    assert.equal(ws.body.projects.length, 1);
    assert.equal(ws.body.projects[0].id, 'PROJ-A');
    assert.equal(ws.body.projects[0].internalNotes, undefined);
    assert.equal(ws.body.projects[0].coordinatorUid, undefined);
    assert.equal(ws.body.agreements.length, 1);
    assert.equal(ws.body.agreements[0].adminReviewNotes, undefined);
    assert.equal(ws.body.publishingRequests[0].internalNotes, undefined);
    assert.equal(ws.body.publishingRequests[0].messages.length, 1);
    assert.equal(ws.body.publishingRequests[0].messages[0].visibility, 'author');

    // Cross-author single project read denied 403
    const crossProj = await h.call('GET', '/api/v1/author-portal/projects/PROJ-B', 'tok-author-a');
    assert.equal(crossProj.status, 403);
    assert.equal(crossProj.body.code, 'FORBIDDEN');

    // Own single project read succeeds
    const ownProj = await h.call('GET', '/api/v1/author-portal/projects/PROJ-A', 'tok-author-a');
    assert.equal(ownProj.status, 200);
    assert.equal(ownProj.body.project.id, 'PROJ-A');
    assert.equal(ownProj.body.project.internalNotes, undefined);

    // Suspend Author A -> portal immediately denied
    const susp = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-A/suspend',
      'tok-admin',
      { expectedRevision: act.body.account.revision, reason: 'Immediate hold' },
      'port-susp',
    );
    assert.equal(susp.status, 200);
    const deniedAfterSusp = await h.call('GET', '/api/v1/author-portal/workspace', 'tok-author-a');
    assert.equal(deniedAfterSusp.status, 403);
  });

  it('handles transaction rollback, concurrent revision conflicts, and idempotency payload mismatch', async () => {
    const h = createHarness();
    await h.seed('crm_authors/AUTH-TX', {
      id: 'AUTH-TX',
      name: 'Tx Author',
      email: 'aanya@example.com',
      registrationSource: 'offline',
      status: 'onboarding',
      revision: 1,
    });

    // Mid-transaction failure rolls back completely
    await assert.rejects(() =>
      h.db.runTransaction(async (tx) => {
        tx.create('author_invitations/ABORT-1', { id: 'ABORT-1' });
        tx.create('author_uid_links/uid-abort', { authorId: 'AUTH-TX' });
        throw new Error('simulated mid-tx abort');
      }),
    );
    assert.equal(await h.read('author_invitations/ABORT-1'), null);
    assert.equal(await h.read('author_uid_links/uid-abort'), null);

    // Idempotency key payload mismatch -> 409
    const inv1 = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-TX/invitations',
      'tok-admin',
      { expiresInHours: 24 },
      'idem-same-key',
    );
    assert.equal(inv1.status, 201);
    const invMismatch = await h.call(
      'POST',
      '/api/v1/author-accounts/AUTH-TX/invitations',
      'tok-admin',
      { expiresInHours: 72 },
      'idem-same-key',
    );
    assert.equal(invMismatch.status, 409);
    assert.equal(invMismatch.body.code, 'IDEMPOTENCY_PAYLOAD_MISMATCH');

    // Accept & test concurrent activation -> [200, 409]
    const acc = await h.call(
      'POST',
      '/api/v1/author-invitations/accept',
      'tok-author-a',
      { invitationId: inv1.body.invitation.id, invitationToken: inv1.body.invitationToken },
      'tx-acc',
    );
    const rev = acc.body.account.revision as number;
    const [r1, r2] = await Promise.all([
      h.call('POST', '/api/v1/author-accounts/AUTH-TX/activate', 'tok-admin', { expectedRevision: rev }, 'conc-1'),
      h.call('POST', '/api/v1/author-accounts/AUTH-TX/activate', 'tok-admin', { expectedRevision: rev }, 'conc-2'),
    ]);
    assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  });

  it('fails closed in ConnectedAuthorIdentityAdapter and ConnectedAuthorPortalAdapter when unconfigured or unauthenticated', async () => {
    const unconfiguredId = new ConnectedAuthorIdentityAdapter({ apiBaseUrl: null });
    assert.equal(unconfiguredId.isConfigured, false);
    await assert.rejects(
      () => unconfiguredId.getAuthorAccountOverview('AUTH-1'),
      (err: unknown) => err instanceof RepositoryAdapterError && err.status === 503,
    );

    const noTokenId = new ConnectedAuthorIdentityAdapter({
      apiBaseUrl: 'https://api.astralink.local',
      getBearerToken: async () => null,
    });
    await assert.rejects(
      () => noTokenId.getAuthorAccountOverview('AUTH-1'),
      (err: unknown) => err instanceof RepositoryAdapterError && err.status === 401,
    );

    const unconfiguredPortal = new ConnectedAuthorPortalAdapter({ apiBaseUrl: null });
    assert.equal(unconfiguredPortal.isConfigured, false);
    await assert.rejects(
      () => unconfiguredPortal.getWorkspace(),
      (err: unknown) => err instanceof RepositoryAdapterError && err.status === 503,
    );
  });
});
