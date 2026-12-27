import { BackendHttpError, resolveVerifiedActorFromRequest } from '../foundation/auth.mjs';
import { createCrmService } from './repository.mjs';
import { createOfflineAuthorRegistrationService } from '../author-registration/repository.mjs';

/**
 * Versioned HTTP API handler for Fast Track 1B:
 * - `/api/v1/crm/leads` (create, list, get, update, consultations, link-request, convert)
 * - `/api/v1/crm/authors` (list, get)
 * - `/api/v1/crm/audit/:entityId`
 * - `/api/v1/author-registrations` (create, list, get)
 * - `/api/v1/author-identities/:authorId` (get prepared canonical identity mapping)
 */
export function createCrmAndRegistrationApiHandler({
  db,
  auth,
  planCatalog = null,
  identityVerifier = null,
  clock,
  idGenerator,
  ownerUid,
  projectId,
}) {
  const crmService = createCrmService({
    db,
    identityVerifier,
    clock,
    idGenerator,
  });

  const registrationService = createOfflineAuthorRegistrationService({
    db,
    planCatalog,
    identityVerifier,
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

      const idempotencyKey =
        headers['idempotency-key'] ?? headers['Idempotency-Key'] ?? '';

      // POST /api/v1/crm/leads
      if (method === 'POST' && path === '/api/v1/crm/leads') {
        const out = await crmService.createLead(actor, body, { idempotencyKey });
        return { status: out.created ? 201 : 200, body: out };
      }

      // GET /api/v1/crm/leads
      if (method === 'GET' && path === '/api/v1/crm/leads') {
        const limitParam = parsed.searchParams.get('limit');
        const out = await crmService.listLeads(actor, {
          limit: limitParam !== null ? Number(limitParam) : undefined,
          cursor: parsed.searchParams.get('cursor') || undefined,
          stage: parsed.searchParams.get('stage') || undefined,
          assignedCoordinatorName:
            parsed.searchParams.get('assignedCoordinatorName') || undefined,
          followUpDue: parsed.searchParams.get('followUpDue') || undefined,
          search: parsed.searchParams.get('search') || undefined,
        });
        return { status: 200, body: out };
      }

      // GET / PATCH /api/v1/crm/leads/:id
      const leadMatch = path.match(/^\/api\/v1\/crm\/leads\/([^/]+)$/);
      if (method === 'GET' && leadMatch) {
        const lead = await crmService.getLead(actor, decodeURIComponent(leadMatch[1]));
        return { status: 200, body: { lead } };
      }
      if (method === 'PATCH' && leadMatch) {
        const lead = await crmService.updateLead(actor, decodeURIComponent(leadMatch[1]), body);
        return { status: 200, body: { lead } };
      }

      // POST /api/v1/crm/leads/:id/consultations
      const consultMatch = path.match(/^\/api\/v1\/crm\/leads\/([^/]+)\/consultations$/);
      if (method === 'POST' && consultMatch) {
        const lead = await crmService.addLeadConsultation(
          actor,
          decodeURIComponent(consultMatch[1]),
          body,
        );
        return { status: 200, body: { lead } };
      }

      // POST /api/v1/crm/leads/:id/link-request
      const linkReqMatch = path.match(/^\/api\/v1\/crm\/leads\/([^/]+)\/link-request$/);
      if (method === 'POST' && linkReqMatch) {
        const lead = await crmService.linkPublishingRequest(
          actor,
          decodeURIComponent(linkReqMatch[1]),
          body,
        );
        return { status: 200, body: { lead } };
      }

      // POST /api/v1/crm/leads/:id/convert
      const convertMatch = path.match(/^\/api\/v1\/crm\/leads\/([^/]+)\/convert$/);
      if (method === 'POST' && convertMatch) {
        const result = await crmService.convertLeadToAuthor(
          actor,
          decodeURIComponent(convertMatch[1]),
          body,
          { idempotencyKey },
        );
        return { status: result.replayed ? 200 : 201, body: result };
      }

      const agreementAuthorMatch=path.match(/^\/api\/v1\/crm\/agreement-authors\/([^/]+)$/);
      if(method==='POST'&&agreementAuthorMatch){
        const request=await crmService.prepareAgreementAuthor(actor,decodeURIComponent(agreementAuthorMatch[1]),body??{});
        return {status:200,body:{request}};
      }

      // GET /api/v1/crm/authors
      if (method === 'GET' && path === '/api/v1/crm/authors') {
        const limitParam = parsed.searchParams.get('limit');
        const out = await crmService.listAuthors(actor, {
          limit: limitParam !== null ? Number(limitParam) : undefined,
          cursor: parsed.searchParams.get('cursor') || undefined,
          search: parsed.searchParams.get('search') || undefined,
        });
        return { status: 200, body: out };
      }

      // GET /api/v1/crm/authors/:id
      const authorMatch = path.match(/^\/api\/v1\/crm\/authors\/([^/]+)$/);
      if (method === 'GET' && authorMatch) {
        const author = await crmService.getAuthor(actor, decodeURIComponent(authorMatch[1]));
        return { status: 200, body: { author } };
      }

      // GET /api/v1/crm/audit/:entityId
      const auditMatch = path.match(/^\/api\/v1\/crm\/audit\/([^/]+)$/);
      if (method === 'GET' && auditMatch) {
        const events = await crmService.listCrmAuditEvents(
          actor,
          decodeURIComponent(auditMatch[1]),
        );
        return { status: 200, body: { events } };
      }

      // POST /api/v1/author-registrations
      if (method === 'POST' && path === '/api/v1/author-registrations') {
        const out = await registrationService.registerOfflineAuthor(actor, body, {
          idempotencyKey,
        });
        return { status: out.created ? 201 : 200, body: out };
      }

      // GET /api/v1/author-registrations
      if (method === 'GET' && path === '/api/v1/author-registrations') {
        const limitParam = parsed.searchParams.get('limit');
        const out = await registrationService.listRegistrations(actor, {
          limit: limitParam !== null ? Number(limitParam) : undefined,
          cursor: parsed.searchParams.get('cursor') || undefined,
        });
        return { status: 200, body: out };
      }

      // GET /api/v1/author-registrations/:id
      const regMatch = path.match(/^\/api\/v1\/author-registrations\/([^/]+)$/);
      if (method === 'GET' && regMatch) {
        const registration = await registrationService.getRegistration(
          actor,
          decodeURIComponent(regMatch[1]),
        );
        return { status: 200, body: { registration } };
      }

      // GET /api/v1/author-identities/:authorId
      const identityMatch = path.match(/^\/api\/v1\/author-identities\/([^/]+)$/);
      if (method === 'GET' && identityMatch) {
        const identityMapping = await crmService.getIdentityMapping(
          actor,
          decodeURIComponent(identityMatch[1]),
        );
        return { status: 200, body: { identityMapping } };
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
