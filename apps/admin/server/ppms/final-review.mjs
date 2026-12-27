import { createHash } from 'node:crypto';
import {commercialPaymentAllowsReadiness} from '../commercial/readiness.mjs';

export const collections = Object.freeze({
  evidence: 'ppms_trusted_completion_evidence',
  reviews: 'ppms_final_reviews',
  history: 'ppms_final_review_history',
});

const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const validRevision = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const validTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

function normalized(value) {
  if (Array.isArray(value)) return value.map(normalized);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, normalized(value[key])]));
  }
  return value;
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(normalized(value))).digest('hex');
}

const usableReceipt = (receipt, revision) => receipt?.approved === true &&
  receipt.revision === revision && validId(receipt.recordId) && validTime(receipt.approvedAt);

export function reviewStatus(projectId, evidence, review, commercialPlan = null) {
  const contract = evidence?.contract;
  if (!validId(projectId) || !contract || contract.projectId !== projectId || !validId(contract.authorId) ||
      !validId(contract.bookId) || !validId(contract.id) || !validRevision(contract.revision) ||
      !Array.isArray(contract.manuscriptChecks) || !Array.isArray(contract.editions) ||
      !Array.isArray(evidence.editions)) return { blockers: ['trusted-scope'], fingerprint: null, approved: false };

  const blockers = [];
  if (evidence.state !== 'active') blockers.push('project-state');
  if (contract.executed !== true || !validTime(contract.executedAt)) blockers.push('agreement');
  if (!commercialPaymentAllowsReadiness(evidence,commercialPlan)) blockers.push('payment:reconciliation_required');

  const manuscript = evidence.manuscript;
  if (!validRevision(manuscript?.revision) || !usableReceipt(manuscript.finalApproval, manuscript.revision)) {
    blockers.push('current-manuscript');
  }
  for (const check of contract.manuscriptChecks) {
    if (!['editorial_review', 'editing', 'proofreading'].includes(check) ||
        !usableReceipt(manuscript?.checks?.[check], manuscript?.revision)) blockers.push('manuscript:' + check);
  }

  if (new Set(contract.editions.map(spec => spec?.id)).size !== contract.editions.length) blockers.push('duplicate-editions');
  for (const spec of contract.editions) {
    if (!spec || !validId(spec.id) || !['ebook', 'paperback', 'hardcover'].includes(spec.format) ||
        ![spec.isbn, spec.print, spec.publish, spec.distribute].every(value => typeof value === 'boolean') ||
        !Number.isSafeInteger(spec.authorCopies) || spec.authorCopies < 0 ||
        (spec.format === 'ebook' && (spec.print || spec.authorCopies)) || (spec.authorCopies && !spec.print)) {
      blockers.push('edition-scope');
      continue;
    }
    const current = evidence.editions.find(edition => edition?.id === spec.id);
    const revision = current?.revision;
    if (!validRevision(revision) || current.format !== spec.format || current.manuscriptRevision !== manuscript?.revision) {
      blockers.push(spec.id + ':current-files');
      continue;
    }
    const design = spec.format === 'ebook' ? ['front_cover', 'ebook_asset'] : ['print_cover', 'interior'];
    for (const kind of design) {
      const file = current.files?.[kind];
      if (!validRevision(file?.revision) || !usableReceipt(file.approval, file.revision)) blockers.push(spec.id + ':' + kind);
    }
    if (spec.isbn && (!/^\d{13}$/.test(current.isbn?.number ?? '') || !usableReceipt(current.isbn, revision))) blockers.push(spec.id + ':isbn');
    if (!usableReceipt(current.finalApproval, revision)) blockers.push(spec.id + ':final-approval');
    if (spec.print && !usableReceipt(current.inspection, revision)) blockers.push(spec.id + ':inspection');
    if (spec.publish && !usableReceipt(current.publication, revision)) blockers.push(spec.id + ':publication');
    if (spec.distribute && !usableReceipt(current.distribution, revision)) blockers.push(spec.id + ':distribution');
    if (spec.authorCopies && (!usableReceipt(current.delivery, revision) ||
        !Number.isSafeInteger(current.delivery.quantity) || current.delivery.quantity < spec.authorCopies)) blockers.push(spec.id + ':delivery');
  }
  const fingerprint = digest(commercialPlan ? [evidence,commercialPlan.revision,commercialPlan.agreementRevision] : evidence);
  return { blockers, fingerprint, approved: blockers.length === 0 && review?.fingerprint === fingerprint };
}

export class FinalReviewError extends Error {
  constructor(code, blockers = []) {
    super(code);
    this.code = code;
    this.blockers = blockers;
  }
}

// Supply Firebase Admin Auth/Firestore instances for the single reviewed project and named database.
// The handler accepts a project ID, review nonce and expected fingerprint only. Evidence is read in the write transaction.
export function createFinalReviewer({ auth, db, clock = () => new Date() }) {
  const document = (name, id) => db.collection(collections[name]).doc(id);
  return async function approve({ idToken, projectId, requestId, expectedFingerprint }) {
    if (!validId(projectId) || !validId(requestId) || !validRevision(expectedFingerprint)) throw new FinalReviewError('invalid-request');
    if (typeof idToken !== 'string' || !idToken || idToken.length > 8192) throw new FinalReviewError('unauthenticated');
    const actor = await auth.verifyIdToken(idToken, true).catch(() => { throw new FinalReviewError('unauthenticated'); });
    if (!validId(actor.uid) || actor.email_verified !== true || actor.ppmsFinalReviewer !== true) {
      throw new FinalReviewError('forbidden');
    }
    const staffRef = db.collection('admins').doc(actor.uid);
    const evidenceRef = document('evidence', projectId);
    const reviewRef = document('reviews', projectId);
    const planRef = db.collection('project_payment_plans').doc(projectId);
    const eventRef = document('history', digest([projectId, requestId]));
    return db.runTransaction(async tx => {
      const [staff, evidence, prior, event, plan] = await Promise.all([
        tx.get(staffRef), tx.get(evidenceRef), tx.get(reviewRef), tx.get(eventRef), tx.get(planRef),
      ]);
      const role = staff.data();
      if (role?.active !== true || role.role !== 'admin') throw new FinalReviewError('forbidden');
      const result = reviewStatus(projectId, evidence.data(), prior.data(),plan.data());
      if (result.blockers.length) throw new FinalReviewError('blocked', result.blockers);
      if (result.fingerprint !== expectedFingerprint) throw new FinalReviewError('evidence-changed');
      if (event.exists) {
        const previous = event.data();
        if (previous.reviewerUid !== actor.uid || previous.fingerprint !== result.fingerprint || !result.approved) {
          throw new FinalReviewError('request-conflict');
        }
        return previous;
      }
      const decision = { projectId, fingerprint: result.fingerprint, reviewerUid: actor.uid, approvedAt: clock().toISOString() };
      tx.create(eventRef, decision);
      tx.set(reviewRef, decision);
      return decision;
    });
  };
}
