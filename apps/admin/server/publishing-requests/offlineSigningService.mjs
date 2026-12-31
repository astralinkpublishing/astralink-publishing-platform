import { createHash, randomBytes } from 'node:crypto';
import { BackendHttpError, assertAuthorized } from '../foundation/auth.mjs';
import { buildServerCanonicalAgreementPayload } from '../foundation/canonicalVerification.mjs';
import { appendAuditEventInTransaction } from '../foundation/transactions.mjs';
import { activateCanonicalAuthorProfileInTransaction } from '../author-identity/profileAutomation.mjs';
import { renderElectronicAcceptancePdf } from './electronic-acceptance.mjs';

const REQUESTS_COL = 'publishing_requests';
const ARCHIVES_COL = 'agreement_execution_archives';
const TOKENS_COL = 'public_agreement_signing_tokens';
const AUDIT_COL = 'publishing_request_audit';

function sha256Hex(input) {
  return createHash('sha256').update(input).digest('hex');
}

function digestBytes(buf) {
  return 'sha256:' + createHash('sha256').update(buf).digest('hex');
}

function validateMonoAppearance(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new BackendHttpError(400, 'SIGNATURE_REQUIRED', 'Please draw your signature in the pad.');
  }
  const width = Number(raw.width);
  const height = Number(raw.height);
  if (
    raw.format !== 'mono_bitmap_v1' ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 40 ||
    width > 320 ||
    height < 20 ||
    height > 120 ||
    typeof raw.data !== 'string'
  ) {
    throw new BackendHttpError(400, 'INVALID_SIGNATURE', 'Invalid signature canvas data.');
  }
  const bytes = Buffer.from(raw.data, 'base64');
  const expectedLen = Math.ceil(width / 8) * height;
  if (bytes.length !== expectedLen) {
    throw new BackendHttpError(400, 'INVALID_SIGNATURE', 'Signature bitmap dimensions mismatch.');
  }
  let nonZero = 0;
  for (const b of bytes) if (b !== 0) nonZero++;
  if (nonZero < 4) {
    throw new BackendHttpError(400, 'SIGNATURE_EMPTY', 'Please draw your signature before submitting.');
  }
  return { format: 'mono_bitmap_v1', width, height, data: bytes.toString('base64') };
}

/**
 * @param {{
 *   db: any;
 *   privateStorage?: any;
 *   agreementPdfRenderer?: any;
 *   clock?: () => Date | string;
 * }} options
 */
export function createOfflineDirectSigningService({
  db,
  privateStorage,
  agreementPdfRenderer,
  clock = () => new Date(),
}) {
  const nowIso = () => {
    const c = clock();
    return (c instanceof Date ? c : new Date(c)).toISOString();
  };

  const renderPdf =
    typeof agreementPdfRenderer === 'function'
      ? agreementPdfRenderer
      : renderElectronicAcceptancePdf;

  async function resolveTokenDoc(rawToken) {
    const clean = typeof rawToken === 'string' ? rawToken.trim() : '';
    if (!/^[A-Za-z0-9_-]{20,120}$/.test(clean)) {
      throw new BackendHttpError(404, 'INVALID_LINK', 'This agreement signing link is invalid.');
    }
    const tokenHash = sha256Hex(clean);
    const tokSnap = await db.getDoc(`${TOKENS_COL}/${tokenHash}`);
    if (!tokSnap.exists) {
      throw new BackendHttpError(
        404,
        'LINK_NOT_FOUND',
        'This agreement signing link was not found or has been replaced.',
      );
    }
    const tokData = tokSnap.data();
    const reqSnap = await db.getDoc(`${REQUESTS_COL}/${tokData.requestId}`);
    if (!reqSnap.exists) {
      throw new BackendHttpError(404, 'AGREEMENT_NOT_FOUND', 'Agreement record not found.');
    }
    const doc = reqSnap.data();
    if (doc.directSigningTokenSha256 !== tokenHash) {
      throw new BackendHttpError(
        410,
        'LINK_SUPERSEDED',
        'A newer signing link was issued for this agreement.',
      );
    }
    return { tokenHash, doc };
  }

  return {
    async issueDirectSigningLink(actor, requestId) {
      assertAuthorized(actor, 'publishing_request:review');
      const cleanId = String(requestId ?? '').trim();
      if (!cleanId) throw new BackendHttpError(400, 'VALIDATION_ERROR', 'Request ID is required.');
      const ts = nowIso();
      const rawToken = randomBytes(24).toString('base64url');
      const tokenHash = sha256Hex(rawToken);

      const result = await db.runTransaction(async (tx) => {
        const reqPath = `${REQUESTS_COL}/${cleanId}`;
        const snap = await tx.get(reqPath);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'NOT_FOUND', 'Agreement not found.');
        }
        const current = snap.data();
        if (current.agreementExecuted) {
          throw new BackendHttpError(
            409,
            'ALREADY_SIGNED',
            'This agreement is already signed and completed.',
          );
        }
        if (
          current.stage !== 'awaiting_signature' ||
          current.approvedExecutionMode !== 'first_party' ||
          !current.firstPartyPublisherSignature
        ) {
          throw new BackendHttpError(
            409,
            'PUBLISHER_SIGNATURE_REQUIRED',
            'Use "Sign & Forward" to add the publisher signature before generating a direct signing link.',
          );
        }
        const expiresAt =
          current.signingWindowExpiresAt ||
          new Date(Date.parse(ts) + 14 * 86_400_000).toISOString();

        tx.set(`${TOKENS_COL}/${tokenHash}`, {
          tokenHash,
          requestId: cleanId,
          approvedRevision: current.approvedRevision,
          createdAt: ts,
          createdByUid: actor.uid,
          expiresAt,
        });
        tx.set(reqPath, {
          ...current,
          directSigningTokenSha256: tokenHash,
          directSigningLinkIssuedAt: ts,
          signingWindowExpiresAt: expiresAt,
          updatedAt: ts,
        });
        appendAuditEventInTransaction(tx, {
          collection: AUDIT_COL,
          entityType: 'publishing_request',
          entityId: cleanId,
          action: 'publishing_request.direct_signing_link_issued',
          actor,
          requestId: cleanId,
          occurredAt: ts,
          metadata: { approvedRevision: current.approvedRevision, expiresAt },
        });
        return { expiresAt, bookTitle: current.bookTitle, authorName: current.authorName };
      });

      return {
        token: rawToken,
        signingPath: `/agreement/${rawToken}`,
        ...result,
      };
    },

    async getPublicAgreementByToken(rawToken) {
      const { doc } = await resolveTokenDoc(rawToken);
      const ts = nowIso();

      if (doc.agreementExecuted) {
        let pdfBase64 = null;
        if (doc.executionArchiveId && privateStorage && typeof privateStorage.get === 'function') {
          const archSnap = await db.getDoc(`${ARCHIVES_COL}/${doc.executionArchiveId}`);
          const arch = archSnap.exists ? archSnap.data() : null;
          if (arch?.artifact?.objectKey && arch?.artifact?.generation) {
            const bytes = await privateStorage.get(
              arch.artifact.objectKey,
              arch.artifact.generation,
            );
            if (Buffer.isBuffer(bytes)) pdfBase64 = bytes.toString('base64');
          }
        }
        return {
          agreementId: doc.id,
          bookTitle: doc.bookTitle,
          authorName: doc.authorName,
          planName: doc.selectedPlanSnapshot?.planName || 'Publishing Plan',
          agreedTotalPaise: doc.agreedTotalPaise ?? 0,
          approvedRevision: doc.approvedRevision,
          executed: true,
          executedAt: doc.agreementExecutedAt,
          executedAgreementRef: doc.executedAgreementRef,
          pdfBase64,
        };
      }

      if (doc.stage !== 'awaiting_signature' || !doc.firstPartyPublisherSignature) {
        throw new BackendHttpError(
          409,
          'AGREEMENT_NOT_OPEN',
          'This agreement is currently being updated by the publisher.',
        );
      }
      if (doc.signingWindowExpiresAt && Date.parse(doc.signingWindowExpiresAt) <= Date.parse(ts)) {
        throw new BackendHttpError(
          410,
          'SIGNING_LINK_EXPIRED',
          'This signing link has expired. Please ask Astralink for a fresh link.',
        );
      }

      const approvedPayload = buildServerCanonicalAgreementPayload(doc, {
        approvedRevision: doc.approvedRevision,
      });
      const previewPdfBytes = await renderPdf({
        payload: approvedPayload,
        publisherSignature: doc.firstPartyPublisherSignature,
        authorSignature: null,
        executionRef: `AST-EXEC-${doc.id}-R${doc.approvedRevision}`,
      });

      return {
        agreementId: doc.id,
        bookTitle: doc.bookTitle,
        authorName: doc.authorName,
        planName: doc.selectedPlanSnapshot?.planName || 'Publishing Plan',
        agreedTotalPaise: doc.agreedTotalPaise ?? 0,
        approvedRevision: doc.approvedRevision,
        approvedCanonicalSha256: doc.approvedCanonicalSha256,
        executed: false,
        expiresAt: doc.signingWindowExpiresAt || null,
        pdfBase64: Buffer.from(previewPdfBytes).toString('base64'),
      };
    },

    async submitPublicAgreementSignature(rawToken, input = {}) {
      const { tokenHash, doc: preDoc } = await resolveTokenDoc(rawToken);
      const ts = nowIso();

      if (preDoc.agreementExecuted) {
        return this.getPublicAgreementByToken(rawToken);
      }
      if (preDoc.stage !== 'awaiting_signature' || !preDoc.firstPartyPublisherSignature) {
        throw new BackendHttpError(
          409,
          'AGREEMENT_NOT_OPEN',
          'This agreement is not open for signing.',
        );
      }
      if (
        preDoc.signingWindowExpiresAt &&
        Date.parse(preDoc.signingWindowExpiresAt) <= Date.parse(ts)
      ) {
        throw new BackendHttpError(410, 'SIGNING_LINK_EXPIRED', 'This signing link has expired.');
      }
      if (input.consent !== true) {
        throw new BackendHttpError(
          400,
          'CONSENT_REQUIRED',
          'Please check the agreement acceptance box before signing.',
        );
      }

      const appearance = validateMonoAppearance(input.appearance);
      const typedName =
        typeof input.typedName === 'string' && input.typedName.trim().length >= 2
          ? input.typedName.trim().slice(0, 120)
          : preDoc.authorName;

      if (!privateStorage || typeof privateStorage.putImmutable !== 'function') {
        throw new BackendHttpError(
          503,
          'STORAGE_UNAVAILABLE',
          'Agreement PDF archive storage is not configured.',
        );
      }

      const signerUid = preDoc.authorUid || `direct-link:${preDoc.id}`;
      const authorSig = {
        uid: signerUid,
        role: 'author',
        typedName,
        verifiedEmail: preDoc.authorEmail || '',
        signedAt: ts,
        approvedRevision: preDoc.approvedRevision,
        approvedCanonicalSha256: preDoc.approvedCanonicalSha256,
        consentVersion: '1.0.0',
        consentText:
          'I have reviewed the publishing agreement PDF and accept its terms electronically.',
        verificationMethod: 'direct_signing_link',
        appearance,
      };

      const approvedPayload = buildServerCanonicalAgreementPayload(preDoc, {
        approvedRevision: preDoc.approvedRevision,
      });
      const executionRef = `AST-EXEC-${preDoc.id}-R${preDoc.approvedRevision}`;
      const archiveId = `${preDoc.id}_rev_${preDoc.approvedRevision}`;
      const objectKey = `agreement-pdfs/${preDoc.id}/rev-${preDoc.approvedRevision}.pdf`;

      const pdfBytes = Buffer.from(
        await renderPdf({
          payload: approvedPayload,
          publisherSignature: preDoc.firstPartyPublisherSignature,
          authorSignature: authorSig,
          executionRef,
        }),
      );
      const pdfSha256 = digestBytes(pdfBytes);
      const generation = await privateStorage.putImmutable(
        objectKey,
        pdfBytes,
        'application/pdf',
        pdfSha256,
      );

      await db.runTransaction(async (tx) => {
        const reqPath = `${REQUESTS_COL}/${preDoc.id}`;
        const snap = await tx.get(reqPath);
        const current = snap.data();
        if (!current || current.directSigningTokenSha256 !== tokenHash) {
          throw new BackendHttpError(
            409,
            'LINK_SUPERSEDED',
            'Signing link was updated concurrently.',
          );
        }
        if (current.agreementExecuted) return;

        // Read profile docs BEFORE any writes (Firestore transaction requirement)
        if (current.authorId) {
          await activateCanonicalAuthorProfileInTransaction(tx, {
            authorId: current.authorId,
            agreementId: executionRef,
            agreementDetails: {
              fullName: current.authorName,
              penName: current.penName,
              email: current.authorEmail,
              phone: current.authorPhone,
              projectId: current.projectId ?? null,
            },
            actor: { uid: signerUid, role: 'author', email: current.authorEmail || '' },
            atIso: ts,
          });
        }

        const archiveDoc = {
          id: archiveId,
          agreementId: current.id,
          authorId: current.authorId ?? null,
          authorUid: signerUid,
          revision: current.approvedRevision,
          approvedCanonicalSha256: current.approvedCanonicalSha256,
          canonicalAgreementSha256: current.approvedCanonicalSha256,
          executedAgreementRef: executionRef,
          evidenceSha256: pdfSha256,
          executedAt: ts,
          agreedAmountPaise: current.agreedTotalPaise,
          currency: 'INR',
          verifiedSignatureStatus: 'first_party_electronic_acceptance',
          executionMethod: 'first_party_electronic_acceptance',
          artifactStatus: 'signed_pdf_archived',
          artifact: {
            objectKey,
            generation,
            mimeType: 'application/pdf',
            sizeBytes: pdfBytes.length,
            sha256: pdfSha256,
          },
          authorSignature: authorSig,
          publisherSignature: current.firstPartyPublisherSignature,
          approvedPayload,
          createdAt: ts,
          createdByUid: signerUid,
        };

        const executedRecord = {
          revision: current.approvedRevision,
          executedAt: ts,
          actorUid: signerUid,
          actorName: typedName,
          executedAgreementRef: executionRef,
          approvedCanonicalSha256: current.approvedCanonicalSha256,
          canonicalAgreementSha256: current.approvedCanonicalSha256,
          serverVerificationId: archiveId,
          accountId: signerUid,
          purchaseIntentId: null,
          agreedAmountPaise: current.agreedTotalPaise,
          currency: 'INR',
          verifiedSignatureStatus: 'first_party_electronic_acceptance',
          executionMethod: 'first_party_electronic_acceptance',
          executionArchiveId: archiveId,
          approvedPayload,
          terms: current.agreementTerms ? structuredClone(current.agreementTerms) : undefined,
        };

        tx.create(`${ARCHIVES_COL}/${archiveId}`, archiveDoc);
        tx.set(reqPath, {
          ...current,
          stage: 'verified_execution',
          authorAgreementReview: {
            decision: 'accepted',
            note: '',
            at: ts,
            approvedRevision: current.approvedRevision,
            approvedCanonicalSha256: current.approvedCanonicalSha256,
          },
          firstPartyAuthorSignature: authorSig,
          executionMethod: 'first_party_electronic_acceptance',
          executionArchiveId: archiveId,
          agreementExecuted: true,
          agreementExecutedAt: ts,
          executedAgreementRef: executionRef,
          canonicalAgreementSha256: current.approvedCanonicalSha256,
          executionVerificationId: archiveId,
          paymentReady: true,
          historicalExecutedSnapshots: [
            ...(Array.isArray(current.historicalExecutedSnapshots)
              ? current.historicalExecutedSnapshots
              : []),
            executedRecord,
          ],
          revision: current.revision + 1,
          updatedAt: ts,
        });
      });

      return {
        agreementId: preDoc.id,
        bookTitle: preDoc.bookTitle,
        authorName: preDoc.authorName,
        planName: preDoc.selectedPlanSnapshot?.planName || 'Publishing Plan',
        agreedTotalPaise: preDoc.agreedTotalPaise ?? 0,
        approvedRevision: preDoc.approvedRevision,
        executed: true,
        executedAt: ts,
        executedAgreementRef: executionRef,
        pdfBase64: pdfBytes.toString('base64'),
      };
    },
  };
}
