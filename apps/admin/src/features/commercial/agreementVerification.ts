import { SUPPORTED_CURRENCY, inrToPaise } from './money.ts';
import type {
  AgreementVerificationContract,
  PublishingRequest,
} from './types.ts';

/**
 * Pure RFC-6234 SHA-256 implementation (UTF-8 input -> 64-char lowercase hex).
 * Works identically in browser and Node.js runtimes without external dependencies.
 */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Deterministic canonical JSON serialization with sorted keys.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('Cannot canonically serialize non-finite numeric value.');
    }
    return JSON.stringify(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalizeJson(v)}`)
      .join(',')}}`;
  }
  throw new Error(`Unsupported value in canonical agreement payload: ${typeof value}`);
}

export interface AgreementCanonicalBinding {
  authorId?: string | null;
  accountId?: string | null;
  purchaseIntentId?: string | null;
  executedAgreementRef?: string | null;
}

export const CANONICAL_SHA256_DIGEST_RE = /^sha256:[0-9a-f]{64}$/;

/**
 * Builds the deterministic canonical representation of all legally material
 * agreement terms plus author/account/purchase-intent bindings.
 */
export function buildCanonicalAgreementPayload(
  req: Pick<
    PublishingRequest,
    | 'id'
    | 'authorId'
    | 'authorName'
    | 'authorEmail'
    | 'bookTitle'
    | 'currentRevision'
    | 'planTerms'
    | 'standardTermsRef'
    | 'customRequirements'
    | 'requestedChanges'
  >,
  binding: AgreementCanonicalBinding = {},
): Record<string, unknown> {
  const original = req.planTerms.originalSnapshot;
  return {
    schemaVersion: '1.0.0',
    agreementId: req.id.trim(),
    approvedRevision: req.currentRevision,
    authorId: (binding.authorId ?? req.authorId ?? null)?.trim() || null,
    accountId: binding.accountId?.trim() || null,
    purchaseIntentId: binding.purchaseIntentId?.trim() || null,
    executedAgreementRef: binding.executedAgreementRef?.trim() || null,
    authorName: req.authorName.trim(),
    authorEmail: req.authorEmail.trim().toLowerCase(),
    bookTitle: req.bookTitle.trim(),
    standardTermsRef: req.standardTermsRef.trim(),
    customRequirements: req.customRequirements.trim(),
    originalPlanSnapshot: {
      planName: original.planName,
      basePricePaise: inrToPaise(original.basePriceInr, 'Base price'),
      includedServices: original.includedServices.map((s) => s.trim()),
      deliverables: original.deliverables.map((d) => d.trim()),
      includedAuthorCopies: original.includedAuthorCopies,
      royaltyTerms: original.royaltyTerms.trim(),
      publishingTimeline: original.publishingTimeline.trim(),
    },
    negotiatedTerms: {
      additionalServices: req.planTerms.additionalServices.map((s) => ({
        id: s.id.trim(),
        name: s.name.trim(),
        pricePaise: inrToPaise(s.priceInr, 'Service price'),
      })),
      negotiatedDiscountPaise: inrToPaise(req.planTerms.negotiatedDiscountInr, 'Discount'),
      agreedAmountPaise: inrToPaise(req.planTerms.agreedTotalInr, 'Agreed total'),
      currency: SUPPORTED_CURRENCY,
      customizedDeliverables: req.planTerms.customizedDeliverables.map((d) => d.trim()),
      includedAuthorCopies: req.planTerms.includedAuthorCopies,
      royaltyTerms: req.planTerms.royaltyTerms.trim(),
      publishingTimeline: req.planTerms.publishingTimeline.trim(),
      paymentScheduleSummary: req.planTerms.paymentScheduleSummary.trim(),
      specialConditions: req.planTerms.specialConditions.trim(),
    },
    acceptedRequestedChanges: req.requestedChanges
      .filter((c) => c.status === 'accepted')
      .map((c) => ({
        id: c.id.trim(),
        summary: c.summary.trim(),
        decisionNote: c.decisionNote.trim(),
      }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  };
}

/**
 * Cryptographic SHA-256 canonical agreement digest (`sha256:<64-hex>`).
 * Suitable for server-verified contractual binding checks.
 */
export function computeCanonicalAgreementSnapshotSha256(
  req: Pick<
    PublishingRequest,
    | 'id'
    | 'authorId'
    | 'authorName'
    | 'authorEmail'
    | 'bookTitle'
    | 'currentRevision'
    | 'planTerms'
    | 'standardTermsRef'
    | 'customRequirements'
    | 'requestedChanges'
  >,
  binding: AgreementCanonicalBinding = {},
): string {
  const canonical = canonicalizeJson(buildCanonicalAgreementPayload(req, binding));
  return `sha256:${sha256Hex(canonical)}`;
}

/**
 * Clearly marked non-authoritative preview fingerprint for isolated preview UI only.
 * NEVER accepted as contractual proof in connected mode.
 */
export function computePreviewAgreementFingerprint(
  req: Pick<
    PublishingRequest,
    | 'id'
    | 'authorId'
    | 'authorName'
    | 'authorEmail'
    | 'bookTitle'
    | 'currentRevision'
    | 'planTerms'
    | 'standardTermsRef'
    | 'customRequirements'
    | 'requestedChanges'
  >,
): string {
  const full = computeCanonicalAgreementSnapshotSha256(req);
  return `preview-${full.slice(7, 23)}`;
}

/**
 * Trusted server-side verifier interface.
 * Connected mode MUST pass a real trusted verifier backed by the canonical
 * agreement service. Browser-side callers cannot self-verify contractual proof.
 */
export interface TrustedAgreementVerifier {
  verifyContract(
    contract: AgreementVerificationContract,
    expectedCanonicalSha256: string,
  ): {
    verified: boolean;
    reason?: string;
  };
}

/**
 * Fail-closed authoritative verification check for connected mode.
 * Rejects:
 * - missing/unavailable server verifier
 * - FNV-1a or preview fingerprints
 * - client-generated digests or raw 'authoritative_verified' strings without server proof
 * - mismatched author, account, purchase intent, agreement ID, revision, amount, currency, or SHA-256 digest
 */
export function verifyAuthoritativeAgreementContract(
  req: PublishingRequest,
  contract: AgreementVerificationContract | null | undefined,
  verifier: TrustedAgreementVerifier | null | undefined,
): AgreementVerificationContract {
  if (!verifier) {
    throw new Error(
      'Authoritative agreement verification service is unavailable. Connected mode fails closed and cannot mark agreements signed or unlock payment.',
    );
  }

  if (!contract) {
    throw new Error(
      'Connected mode requires a server-verified agreement contract before marking signed or enabling payment.',
    );
  }

  if (contract.verifiedSignatureStatus !== 'authoritative_verified') {
    throw new Error(
      'Only server-verified agreement execution is accepted in connected mode; preview simulation cannot unlock payment.',
    );
  }

  if (contract.verificationSource !== 'trusted_server') {
    throw new Error(
      'Client-originated agreement verification proof is rejected. Trusted server verification is required.',
    );
  }

  if (!contract.serverVerificationId?.trim()) {
    throw new Error('Server verification reference ID is required.');
  }

  if (!contract.executedAgreementRef?.trim()) {
    throw new Error('Executed canonical agreement reference is required.');
  }

  if (!contract.authorId?.trim() || !contract.accountId?.trim()) {
    throw new Error('Agreement verification must be bound to verified author and account identifiers.');
  }

  if (req.authorId && contract.authorId !== req.authorId) {
    throw new Error('Agreement verification author binding does not match this publishing request.');
  }

  if (!contract.purchaseIntentId?.trim()) {
    throw new Error('Agreement verification must be bound to a purchase intent identifier.');
  }

  if (contract.digestAlgorithm !== 'SHA-256') {
    throw new Error('Canonical agreement verification requires SHA-256 cryptographic digests.');
  }

  if (!CANONICAL_SHA256_DIGEST_RE.test(contract.executionSnapshotDigest)) {
    throw new Error(
      'Invalid agreement snapshot digest format; non-cryptographic or preview fingerprints are rejected.',
    );
  }

  if (contract.agreementId !== req.id) {
    throw new Error('Agreement verification contract does not match this agreement.');
  }

  if (contract.approvedRevision !== req.currentRevision) {
    throw new Error('Agreement verification contract does not match the current approved revision.');
  }

  const expectedPaise = inrToPaise(req.planTerms.agreedTotalInr, 'Agreed total');
  if (contract.currency !== SUPPORTED_CURRENCY || contract.agreedAmountPaise !== expectedPaise) {
    throw new Error('Agreement verification contract amount or currency does not match approved terms.');
  }

  if (!contract.verifiedAt?.trim()) {
    throw new Error('Agreement verification timestamp is required.');
  }

  const expectedCanonicalDigest = computeCanonicalAgreementSnapshotSha256(req, {
    authorId: contract.authorId,
    accountId: contract.accountId,
    purchaseIntentId: contract.purchaseIntentId,
    executedAgreementRef: contract.executedAgreementRef,
  });

  if (contract.executionSnapshotDigest !== expectedCanonicalDigest) {
    throw new Error(
      'Agreement verification SHA-256 digest does not match current negotiated terms and bindings.',
    );
  }

  const serverCheck = verifier.verifyContract(contract, expectedCanonicalDigest);
  if (!serverCheck.verified) {
    throw new Error(
      serverCheck.reason || 'Trusted agreement verification service rejected the execution proof.',
    );
  }

  return contract;
}
