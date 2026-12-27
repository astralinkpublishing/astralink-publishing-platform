import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  canAccessSyntheticBookstore,
  createEmptyOpsState,
  resolveBookstorePublishingProjects,
  resolveBookstoreWorkspaceAvailability,
} from '../src/domain/appMode.ts';
import { SessionTransitionController } from '../src/domain/sessionGuard.ts';
import {
  CANONICAL_SHA256_DIGEST_RE,
  canonicalizeJson,
  computeCanonicalAgreementSnapshotSha256,
  computePreviewAgreementFingerprint,
  sha256Hex,
  verifyAuthoritativeAgreementContract,
} from '../src/features/commercial/agreementVerification.ts';
import {
  advancePublishingRequestStage,
  createPublishingRequest,
  prepareAtomicPreviewOfflineRegistration,
} from '../src/features/commercial/commercialStore.ts';
import { inrToPaise } from '../src/features/commercial/money.ts';
import { createSyntheticCommercialState } from '../src/features/commercial/syntheticData.ts';
import { createDemoCrm } from '../src/features/authors/crmModel.ts';
import { BOOKSTORE_SECTIONS } from '../src/features/bookstore/syntheticData.ts';

const NOW = '2026-12-06T16:00:00.000Z';

describe('Batch 4.1 Part A — Strict Bookstore Preview Isolation', () => {
  it('blocks synthetic Bookstore access in connected and disconnected modes while preserving all 13 modules in preview', () => {
    assert.equal(canAccessSyntheticBookstore('preview'), true);
    assert.equal(canAccessSyntheticBookstore('connected'), false);
    assert.equal(canAccessSyntheticBookstore('disconnected'), false);

    const connectedView = resolveBookstoreWorkspaceAvailability('connected');
    assert.equal(connectedView.available, false);
    assert.equal(connectedView.reason, 'connected_backend_unavailable');
    assert.equal(connectedView.title, 'Not connected');

    const disconnectedView = resolveBookstoreWorkspaceAvailability('disconnected');
    assert.equal(disconnectedView.available, false);
    assert.equal(disconnectedView.reason, 'disconnected_auth_required');

    const previewView = resolveBookstoreWorkspaceAvailability('preview');
    assert.equal(previewView.available, true);
    assert.equal(previewView.reason, 'preview_authorized');

    assert.deepEqual(resolveBookstorePublishingProjects('connected', [{ id: 'P1' }]), []);
    assert.equal(BOOKSTORE_SECTIONS.length, 13);
  });

  it('verifies BookstoreWorkspaceApp and App.tsx enforce structural runtimeMode isolation', () => {
    const bookstoreSrc = readFileSync(
      resolve('src/features/bookstore/BookstoreWorkspaceApp.tsx'),
      'utf8',
    );
    const appSrc = readFileSync(resolve('src/app/App.tsx'), 'utf8');

    assert.match(bookstoreSrc, /canAccessSyntheticBookstore\(runtimeMode\)/);
    assert.match(bookstoreSrc, /previewAuthorized \? createSyntheticBookstoreState\(\) : null/);
    assert.match(appSrc, /if \(!canAccessSyntheticBookstore\(runtimeMode\)\)/);
  });
});

describe('Batch 4.1 Part A — Cryptographic SHA-256 Canonical Agreement Verification', () => {
  it('computes RFC-6234 SHA-256 matching Node crypto exactly and serializes keys canonically', () => {
    assert.equal(sha256Hex('abc'),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    assert.equal(sha256Hex(''),'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    const sample = 'Astralink Publishing Canonical Agreement v1.0.0 — ₹18,500';
    const expected = createHash('sha256').update(sample, 'utf8').digest('hex');
    assert.equal(sha256Hex(sample), expected);

    const a = canonicalizeJson({ b: 2, a: { y: 1, x: [3, 4] } });
    const b = canonicalizeJson({ a: { x: [3, 4], y: 1 }, b: 2 });
    assert.equal(a, b);
  });

  it('separates preview fingerprints from cryptographic SHA-256 digests and rejects client-fabricated proofs', () => {
    let state = createSyntheticCommercialState();
    const { state: s1, created } = createPublishingRequest(
      state,
      {
        source: 'online_request',
        authorName: 'Ananya Verma',
        authorEmail: 'ananya@example.com',
        authorPhone: '+91 98100 00001',
        bookTitle: 'Paper Lanterns',
        manuscriptSummary: '68k words literary fiction',
        planName: 'Infinity',
        coordinator: 'Meera Nair',
      },
      NOW,
      { mode: 'preview' },
    );
    state = advancePublishingRequestStage(s1, created.id, 'under_review', 'Meera Nair', NOW, { mode: 'preview' });
    state = advancePublishingRequestStage(state, created.id, 'revised_agreement', 'Meera Nair', NOW, { mode: 'preview' });
    state = advancePublishingRequestStage(state, created.id, 'awaiting_signature', 'Meera Nair', NOW, { mode: 'preview' });

    const req = state.requests.find((r) => r.id === created.id)!;
    const previewFp = computePreviewAgreementFingerprint(req);
    assert.match(previewFp, /^preview-[0-9a-f]{16}$/);

    const binding = {
      authorId: 'A-101',
      accountId: 'ACC-101',
      purchaseIntentId: 'PI-101',
      executedAgreementRef: 'AGR-2026-101',
    };
    const canonicalSha = computeCanonicalAgreementSnapshotSha256(req, binding);
    assert.match(canonicalSha, CANONICAL_SHA256_DIGEST_RE);

    // Changing any bound identity or commercial field MUST change the SHA-256 digest
    const changedPurchaseIntentSha = computeCanonicalAgreementSnapshotSha256(req, {
      ...binding,
      purchaseIntentId: 'PI-999',
    });
    assert.notEqual(canonicalSha, changedPurchaseIntentSha);

    const validContract = {
      agreementId: req.id,
      authorId: binding.authorId,
      accountId: binding.accountId,
      purchaseIntentId: binding.purchaseIntentId,
      executedAgreementRef: binding.executedAgreementRef,
      planOrPackageId: req.planTerms.originalSnapshot.planName,
      approvedRevision: req.currentRevision,
      digestAlgorithm: 'SHA-256' as const,
      executionSnapshotDigest: canonicalSha,
      verificationSource: 'trusted_server' as const,
      serverVerificationId: 'SRV-9988',
      verifiedSignatureStatus: 'authoritative_verified' as const,
      agreedAmountPaise: inrToPaise(req.planTerms.agreedTotalInr),
      currency: 'INR' as const,
      verifiedAt: NOW,
    };

    const verifier = {
      verifyContract: (
        c: typeof validContract,
        expectedDigest: string,
      ) => ({
        verified: c.serverVerificationId === 'SRV-9988' && c.executionSnapshotDigest === expectedDigest,
      }),
    };

    // 1. Fail closed when trusted server verifier is unavailable
    assert.throws(
      () => verifyAuthoritativeAgreementContract(req, validContract, null),
      /unavailable.*fails closed/i,
    );

    // 2. Reject browser-originated verificationSource even with valid SHA-256 & 'authoritative_verified'
    assert.throws(
      () =>
        verifyAuthoritativeAgreementContract(
          req,
          { ...validContract, verificationSource: 'preview_simulation' },
          verifier,
        ),
      /Client-originated.*rejected/i,
    );

    // 3. Reject FNV-1a or preview fingerprints
    assert.throws(
      () =>
        verifyAuthoritativeAgreementContract(
          req,
          { ...validContract, executionSnapshotDigest: 'fnv1a-deadbeef' },
          verifier,
        ),
      /non-cryptographic or preview fingerprints are rejected/i,
    );
    assert.throws(
      () =>
        verifyAuthoritativeAgreementContract(
          req,
          { ...validContract, executionSnapshotDigest: previewFp },
          verifier,
        ),
      /non-cryptographic or preview fingerprints are rejected/i,
    );

    // 4. Reject when server verifier itself declines the proof
    assert.throws(
      () =>
        verifyAuthoritativeAgreementContract(req, validContract, {
          verifyContract: () => ({ verified: false, reason: 'Signature revoked by server.' }),
        }),
      /Signature revoked by server/i,
    );

    // 5. Accept ONLY when all bindings, SHA-256 digest, and trusted server verifier match
    const verified = verifyAuthoritativeAgreementContract(req, validContract, verifier);
    assert.equal(verified.serverVerificationId, 'SRV-9988');
  });
});

describe('Batch 4.1 Part A — Session Transition & Stale Async Response Protection', () => {
  it('invalidates in-flight async requests immediately on logout, account switch, revocation, or mode change', () => {
    const ctrl = new SessionTransitionController();

    // User A signs in
    ctrl.transition('connected', 'uid_admin_A');
    const tokenUserA = ctrl.beginRequest();
    assert.equal(tokenUserA.isCurrent(), true);
    assert.equal(tokenUserA.uid, 'uid_admin_A');

    // User A signs out before async Firestore fetch completes
    ctrl.invalidate();
    assert.equal(tokenUserA.isCurrent(), false);
    assert.equal(ctrl.isStale(tokenUserA), true);

    // User B signs in
    ctrl.transition('connected', 'uid_author_B');
    const tokenUserB = ctrl.beginRequest();
    assert.equal(tokenUserB.isCurrent(), true);
    assert.equal(tokenUserA.isCurrent(), false);

    // Direct account switch User B -> User C without intermediate logout
    ctrl.transition('connected', 'uid_admin_C');
    assert.equal(tokenUserB.isCurrent(), false);

    // Transition connected -> preview -> disconnected invalidates every prior generation
    const tokenUserC = ctrl.beginRequest();
    ctrl.transition('preview', null);
    assert.equal(tokenUserC.isCurrent(), false);
    const tokenPreview = ctrl.beginRequest();
    assert.equal(tokenPreview.isCurrent(), true);
    ctrl.transition('disconnected', null);
    assert.equal(tokenPreview.isCurrent(), false);

    // Disconnected empty ops state has zero demo records
    const emptyOps = createEmptyOpsState();
    assert.deepEqual(emptyOps, { runs: [], included: [], shipments: [], catalogue: [] });
  });
});

describe('Batch 4.1 Part A — Atomic Offline Author Registration', () => {
  it('prepares CRM and commercial state atomically and leaves zero partial CRM author on any failure', () => {
    const crmBefore = createDemoCrm();
    const comBefore = createSyntheticCommercialState();
    const crmCountBefore = crmBefore.authors.length;
    const accCountBefore = comBefore.accounts.length;

    // Duplicate email fails cleanly with zero mutation to CRM or commercial state
    assert.throws(
      () =>
        prepareAtomicPreviewOfflineRegistration(
          crmBefore,
          comBefore,
          {
            name: 'Duplicate Author',
            email: comBefore.accounts[0].email,
            phone: '+91 90000 00001',
            title: 'Test Book',
            registrationSource: 'offline',
            packageName: 'Infinity',
            agreementStatus: 'Draft',
            dealAmountInr: 18500,
            advanceReceivedInr: 0,
            coordinator: 'Meera Nair',
          },
          NOW,
          { mode: 'preview' },
        ),
      /already linked|already exists/i,
    );
    assert.equal(crmBefore.authors.length, crmCountBefore);
    assert.equal(comBefore.accounts.length, accCountBefore);

    // Connected mode fails closed
    assert.throws(
      () =>
        prepareAtomicPreviewOfflineRegistration(
          crmBefore,
          comBefore,
          {
            name: 'Fresh Author',
            email: 'fresh.atomic@example.com',
            phone: '+91 90000 00002',
            title: 'Atomic Book',
            registrationSource: 'offline',
            packageName: 'Infinity',
            agreementStatus: 'Draft',
            dealAmountInr: 18500,
            advanceReceivedInr: 5000,
            coordinator: 'Meera Nair',
          },
          NOW,
          { mode: 'connected' },
        ),
      /preview mode/i,
    );

    // Valid preview registration returns both updated states atomically without activating real entitlement
    const result = prepareAtomicPreviewOfflineRegistration(
      crmBefore,
      comBefore,
      {
        name: 'Fresh Atomic Author',
        email: 'fresh.atomic@example.com',
        phone: '+91 90000 00002',
        title: 'Atomic Book',
        registrationSource: 'offline',
        packageName: 'Infinity',
        agreementStatus: 'Draft',
        dealAmountInr: 18500,
        advanceReceivedInr: 5000,
        coordinator: 'Meera Nair',
      },
      NOW,
      { mode: 'preview' },
    );

    assert.equal(result.nextCrm.authors.length, crmCountBefore + 1);
    assert.equal(result.nextCommercial.accounts.length, accCountBefore + 1);
    assert.equal(result.account.authorId, result.author.id);
    assert.equal(result.account.activationState, 'not_invited');
    assert.equal(result.account.backendAuthorizationRequired, true);
  });
});

describe('Batch 4.1 Part A — Internal AI Studio Assets Removed & Build-Excluded', () => {
  it('confirms public/assets/aistudio is removed, gitignored, and excluded by Vite builds', () => {
    assert.equal(existsSync(resolve('public/assets/aistudio')), false);
    assert.equal(existsSync(resolve('public/brand/astralink-horizontal.svg')), true);

    const gitignore = readFileSync(resolve('.gitignore'), 'utf8');
    assert.match(gitignore, /public\/assets\/aistudio\//);

    const viteConfig = readFileSync(resolve('vite.config.ts'), 'utf8');
    const authorViteConfig = readFileSync(resolve('vite.author.config.mjs'), 'utf8');
    assert.match(viteConfig, /excludeInternalAssets/);
    assert.match(authorViteConfig, /excludeInternalAssets/);
  });
});

