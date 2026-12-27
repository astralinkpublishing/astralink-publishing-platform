import { BackendHttpError, resolveVerifiedActorFromRequest } from '../foundation/auth.mjs';
import { createPublishingRequestService } from './repository.mjs';
import {listAgreementProjects,bindAgreementFinance,reserveAgreementFinanceProject,readProductionScope,confirmProductionScope} from '../commercial/agreement-binding.mjs';

/**
 * Versioned HTTP API handler for Publishing Requests & Agreements (`/api/v1/publishing-requests`).
 * Follows the zero-dependency Node ESM handler pattern established in Batch 4.1.
 */
export function createPublishingRequestApiHandler({
  db,
  auth,
  planCatalog,
  paidTestUid,
  signatureVerifier,
  paymentProvider,
  privateStorage,
  firstPartySigningEnabled,
  agreementPdfRenderer,
  clock,
  idGenerator,
  ownerUid,
  projectId,
  canonicalSandboxGateway,
  internalTestPlan,
}) {
  const service = createPublishingRequestService({
    db,
    planCatalog,
    paidTestUid,
    signatureVerifier,
    paymentProvider,
    privateStorage,
    firstPartySigningEnabled,
    agreementPdfRenderer,
    internalTestPlan,
    clock,
    idGenerator,
  });

  return async function handleRequest({ method = 'GET', url = '/', headers = {}, body = null }) {
    try {
      const parsed = new URL(url, 'https://admin.astralink.local');
      const path = parsed.pathname.replace(/\/+$/, '');

      const actor = await resolveVerifiedActorFromRequest({
        headers,
        auth,
        db,
        ownerUid,
        projectId,
      });

      if (actor.suspended || actor.revoked) throw new BackendHttpError(403,'FORBIDDEN','Account unavailable.');
      if(path==='/api/v1/admin/promo-codes'&&(method==='GET'||method==='POST'))
        return {status:200,body:await service.promotions(actor,method==='GET'?undefined:body??{})};
      if(method==='POST'&&path==='/api/v1/website-promo-quote')
        return {status:200,body:await service.quotePromotion(actor,body)};
      const financeLink=path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/finance-link$/);
      if(financeLink&&method==='GET')return {status:200,body:await listAgreementProjects(db,actor,decodeURIComponent(financeLink[1]))};
      if(financeLink&&method==='POST')return {status:200,body:await bindAgreementFinance(db,actor,decodeURIComponent(financeLink[1]),body,clock)};
      const financeReserve=path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/reserve-finance-project$/);
      if(financeReserve&&method==='POST')return {status:200,body:await reserveAgreementFinanceProject(db,actor,decodeURIComponent(financeReserve[1]),body,clock,canonicalSandboxGateway)};

      const productionScope=path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/production-scope$/);
      if(productionScope&&method==='GET')return {status:200,body:await readProductionScope(db,actor,decodeURIComponent(productionScope[1]))};
      if(productionScope&&method==='POST')return {status:200,body:await confirmProductionScope(db,actor,decodeURIComponent(productionScope[1]),body,clock)};

      if(method==='GET'&&path==='/api/v1/admin/internal-test-plan')
        return {status:200,body:await service.getInternalTestPlanConfig(actor)};
      if(method==='PATCH'&&path==='/api/v1/admin/internal-test-plan')
        return {status:200,body:await service.updateInternalTestPlanConfig(actor,body)};

      if(method==='GET'&&path==='/api/v1/website-publishing-plans')
        return {status:200,body:await service.listWebsitePublishingPlans(actor)};
      if(method==='POST'&&path==='/api/v1/website-publishing-requests'){
        const result=await service.createWebsitePublishingRequest(actor,body,{idempotencyKey:headers['idempotency-key']??headers['Idempotency-Key']??''});
        return {status:result.created?201:200,body:result};
      }

      // POST /api/v1/publishing-requests
      if (method === 'POST' && path === '/api/v1/publishing-requests') {
        const idempotencyKey =
          headers['idempotency-key'] ?? headers['Idempotency-Key'] ?? '';
        const out = await service.createPublishingRequest(actor, body, { idempotencyKey });
        return {
          status: out.created ? 201 : 200,
          body: out,
        };
      }

      // GET /api/v1/publishing-requests
      if (method === 'GET' && path === '/api/v1/publishing-requests') {
        const limitParam = parsed.searchParams.get('limit');
        const out = await service.listPublishingRequests(actor, {
          limit: limitParam !== null ? Number(limitParam) : undefined,
          cursor: parsed.searchParams.get('cursor') || undefined,
          stage: parsed.searchParams.get('stage') || undefined,
          coordinatorName: parsed.searchParams.get('coordinatorName') || undefined,
          authorId: parsed.searchParams.get('authorId') || undefined,
          search: parsed.searchParams.get('search') || undefined,
        });
        return { status: 200, body: out };
      }

      // GET /api/v1/publishing-requests/:id
      const itemMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)$/);
      if (method === 'GET' && itemMatch) {
        const request = await service.getPublishingRequest(actor, decodeURIComponent(itemMatch[1]));
        return { status: 200, body: { request } };
      }

      // PATCH /api/v1/publishing-requests/:id (edit details / add requested change)
      if (method === 'PATCH' && itemMatch) {
        const request = await service.updatePublishingRequestDetails(
          actor,
          decodeURIComponent(itemMatch[1]),
          body,
        );
        return { status: 200, body: { request } };
      }

      // PATCH /api/v1/publishing-requests/:id/review
      const reviewMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/review$/);
      if (method === 'PATCH' && reviewMatch) {
        const request = await service.updatePublishingRequestReview(
          actor,
          decodeURIComponent(reviewMatch[1]),
          body,
        );
        return { status: 200, body: { request } };
      }

      // POST /api/v1/publishing-requests/:id/consultations
      const consultMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/consultations$/);
      if (method === 'POST' && consultMatch) {
        const request = await service.addConsultation(
          actor,
          decodeURIComponent(consultMatch[1]),
          body,
        );
        return { status: 200, body: { request } };
      }

      // POST /api/v1/publishing-requests/:id/messages
      const msgMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/messages$/);
      if (method === 'POST' && msgMatch) {
        const request = await service.addNegotiationMessage(
          actor,
          decodeURIComponent(msgMatch[1]),
          body,
        );
        return { status: 200, body: { request } };
      }

      // POST /api/v1/publishing-requests/:id/customization-comments
      const customCommentMatch = path.match(
        /^\/api\/v1\/publishing-requests\/([^/]+)\/customization-comments$/,
      );
      if (method === 'POST' && customCommentMatch) {
        const request = await service.addCustomizationComment(
          actor,
          decodeURIComponent(customCommentMatch[1]),
          body,
        );
        return { status: 200, body: { request } };
      }

      if(method==='GET'&&path==='/api/v1/my-agreement-requests')return {status:200,body:await service.listMyAgreementRequests(actor)};
      if (method === 'GET' && path === '/api/v1/agreement-reviews') {
        return { status: 200, body: await service.listAgreementReviews(actor) };
      }

      // Limited pre-contract review: UID + accepted invitation + explicit request binding.
      const authorReviewMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/agreement-review$/);
      if (authorReviewMatch && method === 'GET') {
        return { status: 200, body: { agreement: await service.getAgreementReview(actor, decodeURIComponent(authorReviewMatch[1])) } };
      }
      if (authorReviewMatch && method === 'POST') {
        return { status: 200, body: { agreement: await service.submitAgreementReview(actor, decodeURIComponent(authorReviewMatch[1]), body) } };
      }

      const clauseMatch=path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/clause-proposals$/);
      if(method==='POST'&&clauseMatch)return {status:200,body:{agreement:await service.proposeAgreementClause(actor,decodeURIComponent(clauseMatch[1]),body)}};
      const clauseDecisionMatch=path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/clause-decisions$/);
      if(method==='POST'&&clauseDecisionMatch)return {status:200,body:{request:await service.resolveAgreementClauses(actor,decodeURIComponent(clauseDecisionMatch[1]),body)}};
      const authorSignMatch=path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/author-signature$/);
      if(method==='POST'&&authorSignMatch)return {status:200,body:{agreement:await service.recordAuthorSignature(actor,decodeURIComponent(authorSignMatch[1]),body)}};
      const publisherSignMatch=path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/publisher-signature$/);
      if(method==='POST'&&publisherSignMatch)return {status:200,body:{request:await service.countersignAgreement(actor,decodeURIComponent(publisherSignMatch[1]),body)}};
      const pdfMatch=path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/agreement-pdf\/([1-9][0-9]*)$/);
      if(method==='GET'&&pdfMatch)return {status:200,body:await service.downloadAgreementPdf(actor,decodeURIComponent(pdfMatch[1]),Number(pdfMatch[2]))};

      if(method==='GET'&&path==='/api/v1/agreement-plans')return {status:200,body:await service.listAgreementPlans(actor)};
      const planSwitch=path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/agreement-plan$/);
      if(method==='POST'&&planSwitch)return {status:200,body:{request:await service.switchAgreementPlan(actor,decodeURIComponent(planSwitch[1]),body)}};
      const draftMatch=path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/legal-draft$/);
      if(method==='PATCH'&&draftMatch)return {status:200,body:{request:await service.saveLegalDraft(actor,decodeURIComponent(draftMatch[1]),body)}};

      // PATCH /api/v1/publishing-requests/:id/agreement
      const agreementMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/agreement$/);
      if (method === 'PATCH' && agreementMatch) {
        const request = await service.customizeAgreementTerms(
          actor,
          decodeURIComponent(agreementMatch[1]),
          body,
        );
        return { status: 200, body: { request } };
      }

      // POST /api/v1/publishing-requests/:id/approve
      const approveMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/approve$/);
      if (method === 'POST' && approveMatch) {
        const request = await service.approveAgreementRevision(
          actor,
          decodeURIComponent(approveMatch[1]),
          body,
        );
        return { status: 200, body: { request } };
      }

      // POST /api/v1/publishing-requests/:id/revisions
      const revisionMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/revisions$/);
      if (method === 'POST' && revisionMatch) {
        const request = await service.openNewAgreementRevision(
          actor,
          decodeURIComponent(revisionMatch[1]),
          body,
        );
        return { status: 200, body: { request } };
      }

      if (method === 'POST' && path === '/api/v1/agreement-migration/assess') {
        return {status:200,body:await service.assessAgreementMigration(actor,body)};
      }
      const archiveMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/execution-archive\/([1-9][0-9]*)$/);
      if (method === 'GET' && archiveMatch) {
        return {status:200,body:{archive:await service.getExecutionArchive(actor,decodeURIComponent(archiveMatch[1]),Number(archiveMatch[2]))}};
      }

      // POST /api/v1/publishing-requests/:id/verify-execution
      const verifyMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/verify-execution$/);
      if (method === 'POST' && verifyMatch) {
        const request = await service.verifyAgreementExecution(
          actor,
          decodeURIComponent(verifyMatch[1]),
          body,
        );
        return { status: 200, body: { request } };
      }

      // POST /api/v1/publishing-requests/:id/proceed-payment
      const paymentMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/proceed-payment$/);
      if (method === 'POST' && paymentMatch) {
        const request = await service.proceedToAgreedPayment(
          actor,
          decodeURIComponent(paymentMatch[1]),
          body,
        );
        return { status: 200, body: { request } };
      }

      // POST /api/v1/publishing-requests/:id/cancel | /reject
      const closeMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/(cancel|reject)$/);
      if (method === 'POST' && closeMatch) {
        const request = await service.cancelOrRejectPublishingRequest(
          actor,
          decodeURIComponent(closeMatch[1]),
          { ...(body && typeof body === 'object' ? body : {}), action: closeMatch[2] },
        );
        return { status: 200, body: { request } };
      }

      // POST /api/v1/publishing-requests/:id/return-to-author
      const returnMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/return-to-author$/);
      if (method === 'POST' && returnMatch) {
        const request = await service.returnRequestToAuthor(
          actor,
          decodeURIComponent(returnMatch[1]),
          body ?? {},
        );
        return { status: 200, body: { request } };
      }

      // POST /api/v1/publishing-requests/:id/author-resubmit
      const resubmitMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/author-resubmit$/);
      if (method === 'POST' && resubmitMatch) {
        const request = await service.resubmitReturnedRequest(
          actor,
          decodeURIComponent(resubmitMatch[1]),
          body ?? {},
        );
        return { status: 200, body: { request } };
      }

      // GET /api/v1/publishing-requests/:id/audit
      const auditMatch = path.match(/^\/api\/v1\/publishing-requests\/([^/]+)\/audit$/);
      if (method === 'GET' && auditMatch) {
        const events = await service.listPublishingRequestAuditEvents(
          actor,
          decodeURIComponent(auditMatch[1]),
        );
        return { status: 200, body: { events } };
      }

      return {
        status: 404,
        body: { code: 'NOT_FOUND', error: `Route ${method} ${path} not found.` },
      };
    } catch (err) {
      if (err instanceof BackendHttpError) {
        return {
          status: err.status,
          body: {
            code: err.code,
            error: err.message,
            ...(err.details ? { details: err.details } : {}),
          },
        };
      }
      return {
        status: 500,
        body: {
          code: 'INTERNAL_ERROR',
          error: 'Unexpected backend error.',
        },
      };
    }
  };
}
