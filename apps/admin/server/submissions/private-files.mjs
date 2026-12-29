import {createHash, createHmac, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {BackendHttpError, hasCapability} from '../foundation/auth.mjs';
import {appendAuditEventInTransaction, assertExpectedRevision, executeIdempotentInTransaction, hashPayloadCanonical} from '../foundation/transactions.mjs';
import {boundedText, denyAccess, documentId, projectScope, readPage, staffOnly} from './access.mjs';
import {fileDeclaration, validateFileBytes} from './file-validation.mjs';

import {executedContract} from '../commercial/core.mjs';
import {isInternalTestRecord} from '../publishing-requests/internal-test-plan.mjs';

// An invoice is evidence only. Never create a payment or change an entitlement here.
const invoice = 'publishing_invoice';
async function invoiceBinding(read, project) {
  const plan = (await read('project_payment_plans/' + project.id)).data();
  if (!plan || plan.projectId !== project.id || plan.authorId !== project.authorId ||
      !Number.isSafeInteger(plan.agreedTotalPaise) || plan.agreedTotalPaise <= 0) denyAccess();
  const contract = await executedContract(read, project);
  if (plan.agreementId !== contract.id || plan.agreementRevision !== contract.revision ||
      plan.agreedTotalPaise !== contract.amountMinor || contract.currency !== 'INR' ||
      [project, plan, contract].some(row => isInternalTestRecord(row) || row.paymentEnvironment === 'sandbox' ||
        row.zohoEnvironment === 'sandbox' || row.paymentSource === 'razorpay_test' || row.plan?.source === 'razorpay_test')) denyAccess();
  return {invoiceAgreementId:contract.id, invoiceRevision:contract.revision};
}

const collection = 'private_publishing_files';
const audit = 'publishing_operations_audit';
const capability = category => category === invoice ? 'finance:manage' : ['cover_reference','cover_reference_image','cover_sample','book_draft','design','proof','production'].includes(category) ? 'design:manage_proofs' : 'manuscript:review';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const notFound = () => new BackendHttpError(404, 'FILE_NOT_FOUND', 'File record not found.');
const conflict = () => new BackendHttpError(409, 'FILE_CONFLICT', 'This file version already contains different bytes.');

export function projectFileMetadata(file) {
  const {id, name, size, category, format, mime, status, seriesId, version, previousFileId, createdAt, revision} = file;
  return {id, name, size, category, format, mime, status, seriesId, version, previousFileId, createdAt, revision};
}

export function createPrivateFileService({db, privateStorage, clock = () => new Date(), invoiceReviewOnly = false, allowManuscriptReview = false, allowEditorialReview = false}) {
  const signingKey = randomBytes(32);
  const currentTime = () => new Date(clock()).getTime();
  function storage() {
    if (!privateStorage) throw new BackendHttpError(503, 'STORAGE_UNAVAILABLE', 'Private file storage is unavailable.');
    return privateStorage;
  }

  async function getFile(read, actor, projectId, fileId) {
    const file = (await read(collection + '/' + documentId(fileId))).data();
    if (!file || file.projectId !== projectId) throw notFound();
    const project = await projectScope(read, actor, projectId, capability(file.category));
    if (file.authorId !== project.authorId) denyAccess();
    if (file.category === invoice) {
      const binding = await invoiceBinding(read, project);
      if (file.invoiceAgreementId !== binding.invoiceAgreementId || file.invoiceRevision !== binding.invoiceRevision) denyAccess();
      if (actor.role === 'author' && (file.status !== 'approved' || file.sharedWithAuthor !== true)) denyAccess();
    }
    if (actor.role === 'author' && file.uploaderUid !== actor.uid && file.sharedWithAuthor !== true) denyAccess();
    return file;
  }

  function record(tx, actor, file, action, occurredAt) {
    appendAuditEventInTransaction(tx, {
      collection:audit, entityType:'private_file', entityId:file.id, action, actor, occurredAt,
      metadata:{projectId:file.projectId, authorId:file.authorId, revision:file.revision, status:file.status},
    });
  }

  async function reserve(actor, projectId, input, idempotencyKey) {
    storage();
    const declaration = fileDeclaration(input);
    if (declaration.category === invoice) staffOnly(actor);
    if (invoiceReviewOnly && declaration.category === 'isbn_allotment' &&
        (!allowEditorialReview || !['admin','owner_super_admin','publishing_ops'].includes(actor.role))) denyAccess();
    if (actor.role === 'author' && ['design','proof','production','book_draft','cover_sample','isbn_allotment'].includes(declaration.category)) denyAccess();
    const previousFileId = input.previousFileId ? documentId(input.previousFileId) : null;
    const nowIso = new Date(currentTime()).toISOString();
    const id = randomUUID();
    return db.runTransaction(async tx => {
      const project = await projectScope(tx.get, actor, projectId, capability(declaration.category));
      const binding = declaration.category === invoice ? await invoiceBinding(tx.get, project) : {};
      const {result} = await executeIdempotentInTransaction({
        tx, scope:'private_file:reserve:' + projectId, actorUid:actor.uid, idempotencyKey, nowIso,
        payloadHash:hashPayloadCanonical({declaration, previousFileId}),
        execute:async () => {
          const previous = previousFileId ? await getFile(tx.get, actor, projectId, previousFileId) : null;
          if (previous && (previous.category !== declaration.category || previous.status === 'awaiting_upload')) throw conflict();
          const seriesId = previous?.seriesId ?? id;
          const headPath = 'private_publishing_file_heads/' + seriesId;
          if (previous) {
            const head = (await tx.get(headPath)).data();
            if (head?.fileId !== previous.id) {
              if (!head?.fileId) throw conflict();
              const pending = await getFile(tx.get, actor, projectId, head.fileId);
              if (pending.previousFileId !== previous.id || pending.uploaderUid !== actor.uid ||
                  pending.status !== 'awaiting_upload' || pending.name !== declaration.name ||
                  pending.size !== declaration.size || pending.category !== declaration.category) throw conflict();
              return projectFileMetadata(pending);
            }
          }
          const file = {
            ...declaration, ...binding, id, projectId, authorId:project.authorId, seriesId,
            version:(previous?.version ?? 0) + 1, previousFileId,
            objectKey:`private/publishing/${project.authorId}/${projectId}/${id}`,
            uploaderUid:actor.uid, sharedWithAuthor:false, status:'awaiting_upload',
            revision:1, createdAt:nowIso, updatedAt:nowIso,
          };
          tx.create(collection + '/' + id, file);
          tx.set(headPath, {fileId:id});
          record(tx, actor, file, 'private_file.reserved', nowIso);
          return projectFileMetadata(file);
        },
      });
      return result;
    });
  }

  async function prepareUpload(actor, projectId, fileId) {
    storage();
    const file = await getFile(db.getDoc, actor, projectId, fileId);
    if (file.uploaderUid !== actor.uid) denyAccess();
    return file.size;
  }

  async function upload(actor, projectId, fileId, bytes) {
    const adapter = storage();
    const file = await getFile(db.getDoc, actor, projectId, fileId);
    if (file.uploaderUid !== actor.uid) denyAccess();
    validateFileBytes(file, bytes);
    const digest = sha256(bytes);
    if (file.status !== 'awaiting_upload') {
      if (file.sha256 !== digest) throw conflict();
      return projectFileMetadata(file);
    }

    // An immutable object plus digest verification makes retries safe after a failed metadata commit.
    const generation = await adapter.putImmutable(file.objectKey, bytes, file.mime, digest);
    const occurredAt = new Date(currentTime()).toISOString();
    return db.runTransaction(async tx => {
      const current = await getFile(tx.get, actor, projectId, fileId);
      if (current.status !== 'awaiting_upload') {
        if (current.sha256 !== digest) throw conflict();
        return projectFileMetadata(current);
      }
      const next = {...current, status:'quarantined', sha256:digest, generation, updatedAt:occurredAt,
        revision:current.revision + 1};
      tx.set(collection + '/' + current.id, next);
      record(tx, actor, next, 'private_file.quarantined', occurredAt);
      return projectFileMetadata(next);
    });
  }

  async function verifiedBytes(file) {
    const bytes = await storage().get(file.objectKey, file.generation);
    validateFileBytes(file, bytes);
    if (sha256(bytes) !== file.sha256) throw conflict();
    return bytes;
  }

  async function review(actor, projectId, fileId, input, idempotencyKey) {
    staffOnly(actor);
    const file = await getFile(db.getDoc, actor, projectId, fileId);
    if (invoiceReviewOnly) {
      const sharingInvoice = file.category === invoice && input.status === 'approved' && input.shareInvoiceWithAuthor === true;
      const reviewingManuscript = allowManuscriptReview && ['manuscript','supporting_document'].includes(file.category) && input.shareInvoiceWithAuthor !== true;
      const editorial = allowEditorialReview && ['book_draft','cover_sample','cover_reference','cover_reference_image','design','proof'].includes(file.category)
        && input.shareInvoiceWithAuthor !== true;
      const clearingIsbn = allowEditorialReview && file.category === 'isbn_allotment' &&
        ['admin','owner_super_admin','publishing_ops'].includes(actor.role) && input.shareInvoiceWithAuthor !== true;
      if (!sharingInvoice && !reviewingManuscript && !editorial && !clearingIsbn) denyAccess();
    }
    if (!['approved','rejected'].includes(input.status)) {
      throw new BackendHttpError(400, 'INVALID_REVIEW', 'Choose approve or reject.');
    }
    const reason = boundedText(input.reason, 600, input.status === 'rejected');
    if (file.category === invoice && input.status === 'approved' && input.shareInvoiceWithAuthor !== true) denyAccess();
    if (input.status === 'approved') await verifiedBytes(file);
    const nowIso = new Date(currentTime()).toISOString();
    return db.runTransaction(async tx => {
      const current = await getFile(tx.get, actor, projectId, fileId);
      const {result} = await executeIdempotentInTransaction({
        tx, scope:'private_file:review:' + fileId, actorUid:actor.uid, idempotencyKey, nowIso,
        payloadHash:hashPayloadCanonical({status:input.status, reason, revision:input.expectedRevision}),
        execute:async () => {
          assertExpectedRevision(current.revision, input.expectedRevision, 'File');
          if (current.status !== 'quarantined' || current.generation !== file.generation) throw conflict();
          const next = {...current, status:input.status, reviewReason:reason, reviewedByUid:actor.uid,
            ...(current.category === invoice ? {sharedWithAuthor: input.status === 'approved'} : {}),
            reviewedAt:nowIso, updatedAt:nowIso, revision:current.revision + 1};
          tx.set(collection + '/' + fileId, next);
          record(tx, actor, next, 'private_file.' + input.status, nowIso);
          return projectFileMetadata(next);
        },
      });
      return result;
    });
  }

  async function list(actor, projectId, page, seriesId, category) {
    if (!category && !['author','owner_super_admin','admin'].includes(actor.role)) {
      throw new BackendHttpError(400,'FILE_CATEGORY_REQUIRED','Choose a category for scoped file listing.');
    }
    const project = await projectScope(db.getDoc, actor, projectId, capability(category));
    if (category && actor.role !== 'author' && !hasCapability(actor,capability(category))) denyAccess();
    const filters = {projectId, authorId:project.authorId};
    if (category === invoice) {
      Object.assign(filters, await invoiceBinding(db.getDoc, project), {status:'approved', sharedWithAuthor:true});
    } else if (actor.role === 'author') filters.uploaderUid = actor.uid;
    if (seriesId) filters.seriesId = documentId(seriesId);
    if (category) filters.category = category;
    const result = await readPage(db, collection, filters, page);
    return {...result, items:result.items.map(projectFileMetadata)};
  }

  function signature(uid, file, expiry) {
    return createHmac('sha256', signingKey).update(JSON.stringify([uid,file.id,file.revision,expiry])).digest('base64url');
  }

  async function downloadGrant(actor, projectId, fileId) {
    storage();
    const file = await getFile(db.getDoc, actor, projectId, fileId);
    if (file.status !== 'approved') denyAccess();
    const expiresAtMs = currentTime() + 120_000;
    const grant = expiresAtMs + '.' + signature(actor.uid, file, expiresAtMs);
    return {grant, expiresAt:new Date(expiresAtMs).toISOString()};
  }

  async function download(actor, projectId, fileId, grant) {
    const file = await getFile(db.getDoc, actor, projectId, fileId);
    const match = typeof grant === 'string' && /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(grant);
    if (!match || file.status !== 'approved' || Number(match[1]) <= currentTime() ||
        !timingSafeEqual(Buffer.from(match[2]), Buffer.from(signature(actor.uid, file, Number(match[1]))))) denyAccess();
    return {name:file.name, bytes:await verifiedBytes(file)};
  }

  return {reserve, prepareUpload, upload, review, downloadGrant, download, list};
}

/** All objects are private and immutable. No Firebase download tokens are written. */
export function createBucketFileAdapter(bucket) {
  const unavailable = () => new BackendHttpError(503, 'STORAGE_UNAVAILABLE', 'Private file storage is unavailable.');
  return {
    async putImmutable(key, bytes, mime, digest) {
      const object = bucket.file(key);
      try {
        await object.save(bytes, {
          resumable:false, preconditionOpts:{ifGenerationMatch:0},
          metadata:{contentType:mime, cacheControl:'private, no-store', metadata:{sha256:digest}},
        });
      } catch (error) {
        if (Number(error.code) !== 412) throw unavailable();
      }
      const [metadata] = await object.getMetadata().catch(() => {throw unavailable();});
      if (!metadata.generation || Number(metadata.size) !== bytes.length ||
          metadata.contentType !== mime || metadata.metadata?.sha256 !== digest) throw conflict();
      return String(metadata.generation);
    },
    async get(key, generation) {
      try {
        const object = bucket.file(key, {generation});
        const [metadata] = await object.getMetadata();
        if (String(metadata.generation) !== generation || !Number.isSafeInteger(Number(metadata.size)) ||
            Number(metadata.size) < 1 || Number(metadata.size) > 20_000_000 || metadata.contentEncoding) throw conflict();
        const [bytes] = await object.download({decompress:false});
        return bytes;
      } catch (error) {
        if (error instanceof BackendHttpError) throw error;
        throw unavailable();
      }
    },
  };
}
