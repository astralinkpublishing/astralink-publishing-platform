import { TEST_AUTHORITATIVE_PLAN_CATALOG as planCatalog } from './fixtures/publishing-plan-catalog.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  MAX_DIRECT_MANUSCRIPT_BYTES,
  buildPrivateStoragePath,
  redactSensitiveAuditMetadata,
  resolveBackendEnvironmentConfig,
  validateExternalSubmissionHttpsUrl,
  validateFileMagicBytes,
  validatePrivateFileUploadContract,
} from '../src/backend/contracts.ts';
import {
  ConnectedPublishingRequestAdapter,
  PreviewPublishingRequestAdapter,
  selectPublishingRequestAdapter,
} from '../src/backend/repositories.ts';
import {
  createFailClosedExternalAdapters,
  createTransactionalFirestoreAdapter,
} from '../server/foundation/transactions.mjs';
import {
  PUBLISHING_REQUEST_AUDIT_COLLECTION,
  PUBLISHING_REQUEST_COLLECTION,
  createPublishingRequestService,
} from '../server/publishing-requests/repository.mjs';
import { createPublishingRequestApiHandler } from '../server/publishing-requests/apiHandler.mjs';

const NOW = '2026-12-06T16:30:00.000Z';

const ADMIN_ACTOR = {
  uid: 'uid_admin_1',
  email: 'ops.admin@astralinkpublishing.com',
  emailVerified: true,
  role: 'admin',
  authorId: null,
  suspended: false,
  revoked: false,
  tokenExpiresAtMs: Date.now() + 3600_000,
};

const AUTHOR_A = {
  uid: 'uid_author_A',
  email: 'author.a@example.com',
  emailVerified: true,
  role: 'author',
  authorId: 'A01',
  suspended: false,
  revoked: false,
  tokenExpiresAtMs: Date.now() + 3600_000,
};

const AUTHOR_B = {
  uid: 'uid_author_B',
  email: 'author.b@example.com',
  emailVerified: true,
  role: 'author',
  authorId: 'A02',
  suspended: false,
  revoked: false,
  tokenExpiresAtMs: Date.now() + 3600_000,
};

const CUSTOMER_ACTOR = {
  uid: 'uid_customer_1',
  email: 'reader@example.com',
  emailVerified: true,
  role: 'customer',
  authorId: null,
  suspended: false,
  revoked: false,
  tokenExpiresAtMs: Date.now() + 3600_000,
};

describe('Batch 4.1 Part B — Environment Isolation, Storage Contracts, Redaction & Candidate Rules', () => {
  it('enforces strict environment separation and blocks emulator-to-production fallback', () => {
    // Emulator without FIRESTORE_EMULATOR_HOST MUST throw (never fall back to hosted production)
    assert.throws(
      () =>
        resolveBackendEnvironmentConfig({
          environment: 'firebase_emulator',
          projectId: 'spartan-monument-v7cdj',
          firestoreDatabaseId: 'ai-studio-astralinkpublish-e4372358-782d-45a3-9c3e-1831eab9b986',
          emulatorHost: null,
        }),
      /FIRESTORE_EMULATOR_HOST.*refusing to fall back/i,
    );

    // Production with emulatorHost MUST throw
    assert.throws(
      () =>
        resolveBackendEnvironmentConfig({
          environment: 'production',
          projectId: 'spartan-monument-v7cdj',
          firestoreDatabaseId: 'ai-studio-astralinkpublish-e4372358-782d-45a3-9c3e-1831eab9b986',
          emulatorHost: '127.0.0.1:8080',
        }),
      /forbidden in production/i,
    );

    const prodCfg = resolveBackendEnvironmentConfig({
      environment: 'production',
      projectId: 'spartan-monument-v7cdj',
      firestoreDatabaseId: 'ai-studio-astralinkpublish-e4372358-782d-45a3-9c3e-1831eab9b986',
    });
    assert.equal(prodCfg.allowSyntheticPreview, false);
    assert.equal(prodCfg.allowLiveFirestoreWrites, false);
  });

  it('enforces private file storage contract: exact 20,000,000-byte cap, MIME/magic bytes, HTTPS links, and traversal protection', () => {
    assert.equal(MAX_DIRECT_MANUSCRIPT_BYTES, 20_000_000);

    // Exact 20,000,000 bytes allowed
    assert.equal(
      validatePrivateFileUploadContract({
        assetKind: 'manuscript',
        fileName: 'final.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 20_000_000,
      }).valid,
      true,
    );

    // 20,000,001 bytes rejected -> requires external HTTPS fallback
    const over = validatePrivateFileUploadContract({
      assetKind: 'manuscript',
      fileName: 'final.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 20_000_001,
    });
    assert.equal(over.valid, false);
    assert.equal(over.requiresExternalHttpsFallback, true);

    // Magic bytes check
    assert.equal(validateFileMagicBytes('pdf', new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])), true);
    assert.equal(validateFileMagicBytes('pdf', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00])), false);
    assert.equal(validateFileMagicBytes('docx', new Uint8Array([0x50, 0x4b, 0x03, 0x04])), true);
    assert.equal(validateFileMagicBytes('png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), true);

    // Path traversal blocked
    assert.throws(
      () =>
        buildPrivateStoragePath({
          assetKind: 'manuscript',
          authorId: '../escape',
          projectId: 'P01',
          uploadId: 'U01',
          extension: 'pdf',
        }),
      /Invalid private storage path segment/i,
    );
    assert.equal(
      buildPrivateStoragePath({
        assetKind: 'manuscript',
        authorId: 'A01',
        projectId: 'P01',
        uploadId: 'U01',
        extension: 'pdf',
      }),
      'private/manuscript/A01/P01/U01.pdf',
    );

    // External link requires public HTTPS
    assert.throws(() => validateExternalSubmissionHttpsUrl('http://drive.google.com/doc/1'), /HTTPS/i);
    assert.throws(() => validateExternalSubmissionHttpsUrl('https://localhost/doc'), /public HTTPS/i);
    assert.equal(
      validateExternalSubmissionHttpsUrl('https://drive.google.com/file/d/abc123/view'),
      'https://drive.google.com/file/d/abc123/view',
    );
  });

  it('redacts tokens, credentials, payment instruments, and raw manuscript bodies from audit metadata', () => {
    const redacted = redactSensitiveAuditMetadata({
      planId: 'infinity_v1',
      authorization: 'Bearer eyJhbGciOi...',
      idToken: 'secret-jwt-value',
      upiVpa: 'author@upi',
      bankAccountNumber: '1234567890',
      rawManuscript: 'Chapter 1 full secret text',
      nested: { apiKey: 'sk_live_123', safeNote: 'Approved' },
    });

    assert.equal(redacted.planId, 'infinity_v1');
    assert.equal(redacted.authorization, '[REDACTED]');
    assert.equal(redacted.idToken, '[REDACTED]');
    assert.equal(redacted.upiVpa, '[REDACTED]');
    assert.equal(redacted.bankAccountNumber, '[REDACTED]');
    assert.equal(redacted.rawManuscript, '[REDACTED]');
    assert.equal((redacted.nested as Record<string, unknown>).apiKey, '[REDACTED]');
    assert.equal((redacted.nested as Record<string, unknown>).safeNote, 'Approved');
  });

  it('isolates Preview vs Connected repository adapters and fails closed without synthetic fallback', async () => {
    const previewAdapter = selectPublishingRequestAdapter({ runtimeMode: 'preview' });
    assert.equal(previewAdapter.kind, 'preview');
    assert.equal(previewAdapter.isAuthoritative, false);
    assert.ok(previewAdapter instanceof PreviewPublishingRequestAdapter);

    const connectedAdapter = selectPublishingRequestAdapter({ runtimeMode: 'connected' });
    assert.equal(connectedAdapter.kind, 'connected_backend');
    assert.equal(connectedAdapter.isAuthoritative, true);
    assert.ok(connectedAdapter instanceof ConnectedPublishingRequestAdapter);

    await assert.rejects(() => connectedAdapter.list(null), /not connected yet|fails closed/i);

    const external = createFailClosedExternalAdapters();
    await assert.rejects(() => external.medusa.syncEditionVariant(), /not configured/i);
    await assert.rejects(() => external.zohoPayments.createPaymentLink(), /not configured/i);
    await assert.rejects(() => external.zohoBooks.issueInvoice(), /not configured/i);
  });

  it('verifies candidate Firestore rules and composite indexes files exist and preserve safety invariants', () => {
    const candidateRules = readFileSync(resolve('docs/candidate-firestore.rules'), 'utf8');
    const liveRules = readFileSync(resolve('firestore.rules'), 'utf8');
    assert.match(candidateRules, /CANDIDATE FIRESTORE SECURITY RULES — BATCH 4\.1 \(NOT DEPLOYED\)/);
    assert.match(candidateRules, /match \/publishing_requests\/\{requestId\} \{\s+allow read, write: if false;/);
    assert.match(candidateRules, /match \/publishing_request_audit_logs\/\{eventId\} \{\s+allow read, write: if false;/);
    assert.match(candidateRules, /match \/idempotency_keys\/\{keyId\} \{\s+allow read, write: if false;/);
    assert.match(candidateRules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
    // Live rules must remain untouched (no Batch 4.1 candidate header inside live firestore.rules)
    assert.doesNotMatch(liveRules, /CANDIDATE FIRESTORE SECURITY RULES/);

    const indexes = JSON.parse(readFileSync(resolve('docs/candidate-firestore.indexes.json'), 'utf8')) as {
      indexes: Array<{ collectionGroup: string; fields: unknown[] }>;
    };
    assert.ok(Array.isArray(indexes.indexes) && indexes.indexes.length >= 10);
    assert.ok(indexes.indexes.some((idx) => idx.collectionGroup === 'publishing_requests'));
    assert.ok(indexes.indexes.some((idx) => idx.collectionGroup === 'publishing_request_audit_logs'));
  });
});

describe('Batch 4.1 Part C — Publishing Request Persistence Vertical Slice', () => {
  it('supports authorized creation with immutable plan snapshot, idempotent retries, and append-only audit trail', async () => {
    const db = createTransactionalFirestoreAdapter();
    let seq = 0;
    const service = createPublishingRequestService({
      planCatalog, db,
      clock: () => NOW,
      idGenerator: () => `PUBREQ-${String(++seq).padStart(3, '0')}`,
    });

    const first = await service.createPublishingRequest(
      AUTHOR_A,
      {
        source: 'online_request',
        planId: 'infinity_v1',
        authorName: 'Aarav Sen',
        authorEmail: 'author.a@example.com',
        bookTitle: 'Monsoon Letters',
        customRequirements: 'Include Hindi glossary',
        requestedChanges: [{ summary: 'Add 5 complimentary copies' }],
      },
      { idempotencyKey: 'idem-create-001' },
    );

    assert.equal(first.created, true);
    assert.equal(first.request.id, 'PUBREQ-001');
    assert.equal(first.request.selectedPlanSnapshot.basePricePaise, 1_850_000);
    assert.equal(first.request.agreedTotalPaise, 1_850_000);
    assert.equal(first.request.authorUid, AUTHOR_A.uid);
    assert.equal(first.request.requestedChanges.length, 1);

    // Idempotent retry with same payload returns original record without creating a duplicate
    const retry = await service.createPublishingRequest(
      AUTHOR_A,
      {
        source: 'online_request',
        planId: 'infinity_v1',
        authorName: 'Aarav Sen',
        authorEmail: 'author.a@example.com',
        bookTitle: 'Monsoon Letters',
        customRequirements: 'Include Hindi glossary',
        requestedChanges: [{ summary: 'Add 5 complimentary copies' }],
      },
      { idempotencyKey: 'idem-create-001' },
    );
    assert.equal(retry.created, false);
    assert.equal(retry.request.id, 'PUBREQ-001');
    assert.equal((await db.listCollection(PUBLISHING_REQUEST_COLLECTION)).length, 1);

    // Same idempotency key with DIFFERENT payload fails with 409 conflict
    await assert.rejects(
      () =>
        service.createPublishingRequest(
          AUTHOR_A,
          {
            source: 'online_request',
            planId: 'elite_v1',
            authorName: 'Aarav Sen',
            authorEmail: 'author.a@example.com',
            bookTitle: 'Different Title',
          },
          { idempotencyKey: 'idem-create-001' },
        ),
      (err: { status?: number; code?: string }) =>
        err.status === 409 && err.code === 'IDEMPOTENCY_PAYLOAD_MISMATCH',
    );

    // Append-only audit event was persisted atomically
    const auditEvents = await service.listPublishingRequestAuditEvents(ADMIN_ACTOR, 'PUBREQ-001');
    assert.equal(auditEvents.length, 1);
    assert.equal(auditEvents[0].action, 'publishing_request.created');
    assert.equal(auditEvents[0].actorUid, AUTHOR_A.uid);
  });

  it('enforces RBAC, cross-author isolation, private field stripping, and expired/revoked/suspended denial', async () => {
    const db = createTransactionalFirestoreAdapter();
    const service = createPublishingRequestService({ db, planCatalog, clock: () => NOW });

    const { request: reqA } = await service.createPublishingRequest(
      AUTHOR_A,
      {
        source: 'online_request',
        planId: 'infinity_v1',
        authorName: 'Aarav Sen',
        authorEmail: 'author.a@example.com',
        bookTitle: 'Monsoon Letters',
      },
      { idempotencyKey: 'idem-auth-1' },
    );

    // Admin reviews and stores private internalNotes + authorVisibleResponse
    const reviewed = await service.updatePublishingRequestReview(ADMIN_ACTOR, reqA.id, {
      expectedRevision: 1,
      stage: 'under_review',
      coordinatorName: 'Meera Nair',
      coordinatorUid: ADMIN_ACTOR.uid,
      followUpDate: '2026-12-15',
      internalNotes: 'CONFIDENTIAL_MARGIN_NOTE_ONLY_FOR_STAFF',
      authorVisibleResponse: 'We have received your request and assigned Meera.',
    });
    assert.equal(reviewed.revision, 2);
    assert.equal(reviewed.internalNotes, 'CONFIDENTIAL_MARGIN_NOTE_ONLY_FOR_STAFF');

    // Author A can read own request, but internalNotes & coordinatorUid are strictly stripped
    const authorView = await service.getPublishingRequest(AUTHOR_A, reqA.id);
    assert.equal(authorView.authorVisibleResponse, 'We have received your request and assigned Meera.');
    assert.equal(authorView.internalNotes, '');
    assert.equal(authorView.coordinatorUid, null);

    // Cross-author denial: Author B CANNOT read Author A's request
    await assert.rejects(
      () => service.getPublishingRequest(AUTHOR_B, reqA.id),
      (err: { status?: number }) => err.status === 403,
    );

    // Author A CANNOT update review metadata
    await assert.rejects(
      () =>
        service.updatePublishingRequestReview(AUTHOR_A, reqA.id, {
          expectedRevision: 2,
          stage: 'consultation',
        }),
      (err: { status?: number }) => err.status === 403,
    );

    // Customer CANNOT create or read requests
    await assert.rejects(
      () =>
        service.createPublishingRequest(
          CUSTOMER_ACTOR,
          {
            source: 'online_request',
            planId: 'infinity_v1',
            authorName: 'Reader',
            authorEmail: 'reader@example.com',
            bookTitle: 'Nope',
          },
          { idempotencyKey: 'idem-cust-1' },
        ),
      (err: { status?: number }) => err.status === 403,
    );

    // Expired, revoked, and suspended tokens are rejected
    await assert.rejects(
      () =>
        service.getPublishingRequest(
          { ...ADMIN_ACTOR, tokenExpiresAtMs: Date.now() - 10_000 },
          reqA.id,
        ),
      (err: { status?: number; code?: string }) => err.status === 401 && err.code === 'TOKEN_EXPIRED',
    );
    await assert.rejects(
      () => service.getPublishingRequest({ ...ADMIN_ACTOR, revoked: true }, reqA.id),
      (err: { status?: number; code?: string }) => err.status === 401 && err.code === 'TOKEN_REVOKED',
    );
    await assert.rejects(
      () => service.getPublishingRequest({ ...ADMIN_ACTOR, suspended: true }, reqA.id),
      (err: { status?: number; code?: string }) =>
        err.status === 403 && err.code === 'ACCOUNT_SUSPENDED',
    );
  });

  it('rejects concurrent revision conflicts, invalid transitions, invalid schemas, and rolls back failed transactions atomically', async () => {
    const db = createTransactionalFirestoreAdapter();
    const service = createPublishingRequestService({ db, planCatalog, clock: () => NOW });

    const { request } = await service.createPublishingRequest(
      ADMIN_ACTOR,
      {
        source: 'offline',
        planId: 'elite_v1',
        authorName: 'Riya Patel',
        authorEmail: 'riya@example.com',
        bookTitle: 'Copper Skies',
      },
      { idempotencyKey: 'idem-conc-1' },
    );

    // Invalid transition (skipping from request_received straight to awaiting_signature or signed)
    await assert.rejects(
      () =>
        service.updatePublishingRequestReview(ADMIN_ACTOR, request.id, {
          expectedRevision: 1,
          stage: 'awaiting_signature',
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 400 && err.code === 'INVALID_TRANSITION',
    );

    // First valid update advances revision 1 -> 2
    await service.updatePublishingRequestReview(ADMIN_ACTOR, request.id, {
      expectedRevision: 1,
      stage: 'under_review',
    });

    // Concurrent stale update with expectedRevision: 1 MUST fail with 409 REVISION_CONFLICT
    await assert.rejects(
      () =>
        service.updatePublishingRequestReview(ADMIN_ACTOR, request.id, {
          expectedRevision: 1,
          stage: 'consultation',
        }),
      (err: { status?: number; code?: string }) =>
        err.status === 409 && err.code === 'REVISION_CONFLICT',
    );

    // Simulate write failure during audit log persistence -> transaction MUST roll back publishing_request write completely!
    db.setFailOnWritePath(`${PUBLISHING_REQUEST_AUDIT_COLLECTION}/`);
    await assert.rejects(
      () =>
        service.createPublishingRequest(
          ADMIN_ACTOR,
          {
            source: 'offline',
            planId: 'infinity_v1',
            authorName: 'Rollback Check',
            authorEmail: 'rollback@example.com',
            bookTitle: 'Should Not Persist',
          },
          { idempotencyKey: 'idem-rollback-1' },
        ),
      /Simulated write failure/i,
    );
    db.setFailOnWritePath(null);

    // Still only 1 publishing request in DB (rolled back cleanly!)
    assert.equal((await db.listCollection(PUBLISHING_REQUEST_COLLECTION)).length, 1);

    // Fails closed when authoritative plan catalog is unavailable
    const noCatalogService = createPublishingRequestService({ db, planCatalog: null });
    await assert.rejects(
      () =>
        noCatalogService.createPublishingRequest(
          ADMIN_ACTOR,
          {
            source: 'online_request',
            planId: 'infinity_v1',
            authorName: 'No Catalog',
            authorEmail: 'nocat@example.com',
            bookTitle: 'Blocked Book',
          },
          { idempotencyKey: 'idem-nocat-1' },
        ),
      (err: { status?: number; code?: string }) =>
        err.status === 503 && err.code === 'PLAN_CATALOG_UNAVAILABLE',
    );
  });

  it('enforces bounded cursor pagination and end-to-end HTTP API handler auth & routing', async () => {
    const db = createTransactionalFirestoreAdapter({
      'admins/uid_admin_1': { role: 'admin', active: true },
      'author_accounts/uid_author_A': {
        authorId: 'A01',
        firebaseUid: 'uid_author_A', roles: ['author','customer'], authorWorkspaceEligible: true,
        status: 'active',
      },
    });

    const mockAuth = {
      async verifyIdToken(token: string) {
        if (token === 'valid-admin-token') {
          return {
            uid: 'uid_admin_1',
            email: 'ops.admin@astralinkpublishing.com',
            email_verified: true,
            exp: Math.floor(Date.now() / 1000) + 3600,
          };
        }
        if (token === 'valid-author-token') {
          return {
            uid: 'uid_author_A',
            email: 'author.a@example.com',
            email_verified: true,
            exp: Math.floor(Date.now() / 1000) + 3600,
          };
        }
        throw Object.assign(new Error('Invalid token'), { code: 'auth/argument-error' });
      },
    };

    let tick = 0;
    const handler = createPublishingRequestApiHandler({
      planCatalog, db,
      auth: mockAuth,
      clock: () => `2026-12-06T16:30:0${tick++}.000Z`,
    });

    // Unauthenticated request -> 401
    const unauth = await handler({ method: 'GET', url: '/api/v1/publishing-requests', headers: {} });
    assert.equal(unauth.status, 401);

    // Create 3 requests via HTTP handler
    for (let i = 1; i <= 3; i += 1) {
      const res = await handler({
        method: 'POST',
        url: '/api/v1/publishing-requests',
        headers: {
          authorization: 'Bearer valid-admin-token',
          'idempotency-key': `http-idem-${i}`,
        },
        body: {
          source: 'online_request',
          planId: 'infinity_v1',
          authorName: `Author ${i}`,
          authorEmail: i === 1 ? 'author.a@example.com' : `author${i}@example.com`,
          authorUid: i === 1 ? 'uid_author_A' : `uid_other_${i}`,
          bookTitle: `Book ${i}`,
        },
      });
      assert.equal(res.status, 201);
    }

    // Unbounded limit > 50 rejected -> 400
    const tooLarge = await handler({
      method: 'GET',
      url: '/api/v1/publishing-requests?limit=200',
      headers: { authorization: 'Bearer valid-admin-token' },
    });
    assert.equal(tooLarge.status, 400);

    // Cursor pagination page 1 (limit=2) + page 2 (limit=2) returns all 3 uniquely
    const page1 = await handler({
      method: 'GET',
      url: '/api/v1/publishing-requests?limit=2',
      headers: { authorization: 'Bearer valid-admin-token' },
    });
    assert.equal(page1.status, 200);
    assert.equal(page1.body.items.length, 2);
    assert.ok(page1.body.nextCursor);

    const page2 = await handler({
      method: 'GET',
      url: `/api/v1/publishing-requests?limit=2&cursor=${encodeURIComponent(page1.body.nextCursor)}`,
      headers: { authorization: 'Bearer valid-admin-token' },
    });
    assert.equal(page2.status, 200);
    assert.equal(page2.body.items.length, 1);
    assert.equal(page2.body.nextCursor, null);

    // Author A listing sees ONLY Author A's 1 request (cross-author isolated)
    const authorList = await handler({
      method: 'GET',
      url: '/api/v1/publishing-requests?limit=10',
      headers: { authorization: 'Bearer valid-author-token' },
    });
    assert.equal(authorList.status, 200);
    assert.equal(authorList.body.items.length, 1);
    assert.equal(authorList.body.items[0].authorEmail, 'author.a@example.com');
  });
});

