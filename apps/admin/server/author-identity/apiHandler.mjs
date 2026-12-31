import {listingDraft} from './listing-drafts.mjs';
import {saveRoyalty} from './royalty-writes.mjs';
import {
  listAuthorRoyaltyBookConfigs,
  listStaffRoyaltyBookConfigs,
  saveStaffRoyaltyBookConfig,
} from './royalty-access.mjs';
import {
  BackendHttpError,
  resolveVerifiedActorFromRequest,
} from '../foundation/auth.mjs';
import { documentId } from '../submissions/access.mjs';
import { createCentralIdentityService } from './repository.mjs';
import { createSupportService } from '../support/supportService.mjs';
import { createCertificateService } from '../certificates/certificateService.mjs';
import {createAgreementInvitationDelivery} from './agreement-email.mjs';

/**
 * Trusted HTTP API Handler for Fast Track 1C:
 * - Central Identity & Secure Author Invitation Lifecycle (`/api/v1/author-invitations*`)
 * - Author Workspace Activation, Suspension, Revocation & Reactivation (`/api/v1/author-accounts*`)
 * - UID-Based Author Portal Access (`/api/v1/author-portal*`)
 */

function normalizeHeaders(headers = {}) {
  const out = {};
  for (const [k, v] of Object.entries(headers)) {
    out[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
  }
  return out;
}

function getIdempotencyKey(headers) {
  const raw = headers['idempotency-key'] ?? headers['x-idempotency-key'] ?? '';
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

function toHttpResponse(error) {
  if (error instanceof BackendHttpError) {
    return {
      status: error.status,
      body: {
        error: error.message,
        code: error.code,
        ...(error.details ? { details: error.details } : {}),
      },
    };
  }
  return {
    status: 500,
    body: {
      error: 'Internal server error.',
      code: 'INTERNAL_ERROR',
    },
  };
}

export function createAuthorIdentityApiHandler({
  db,
  auth,
  customerVerifier = null,
  paymentVerifier = null,
  ownerUid,
  projectId,
  clock = () => new Date(),
  idGenerator,
  agreementEmailDelivery=null,
}) {
  const service = createCentralIdentityService({
    db,
    customerVerifier,
    paymentVerifier,
    clock,
    idGenerator,
  });
  const supportService = createSupportService({ db, clock });
  const certificateService = createCertificateService({ db, clock });

  const emailDelivery=createAgreementInvitationDelivery({db,identity:service,delivery:agreementEmailDelivery,clock});
  return async function handleAuthorIdentityRequest({ method, url, headers = {}, body = null }) {
    try {
      const normHeaders = normalizeHeaders(headers);
      const parsedUrl = new URL(url, 'https://admin.astralink.local');
      const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';
      const httpMethod = String(method ?? 'GET').toUpperCase();

      const ifscMatch = pathname.match(/^\/api\/v1\/ifsc\/([A-Za-z0-9]{11})$/);
      if (ifscMatch && httpMethod === 'GET') {
        const code = ifscMatch[1].toUpperCase();
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) {
          return { status: 400, body: { error: 'Invalid IFSC format.', code: 'INVALID_IFSC' } };
        }
        try {
          const upstream = await fetch(`https://ifsc.razorpay.com/${code}`, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(4000),
          });
          if (!upstream.ok) {
            return { status: 404, body: { error: 'IFSC code not found.', code: 'IFSC_NOT_FOUND' } };
          }
          const info = await upstream.json();
          return {
            status: 200,
            body: {
              ifsc: code,
              bankName: String(info.BANK ?? '').trim(),
              branchName: String(info.BRANCH ?? '').trim(),
              city: String(info.CITY ?? '').trim(),
              state: String(info.STATE ?? '').trim(),
            },
          };
        } catch {
          return { status: 503, body: { error: 'IFSC lookup unavailable.', code: 'IFSC_UNAVAILABLE' } };
        }
      }

      const publicCertMatch = pathname.match(/^\/api\/v1\/public\/certificates\/([A-Za-z0-9-]+)$/);
      if (publicCertMatch && httpMethod === 'GET') {
        const result = await certificateService.verifyPublicCertificate(
          decodeURIComponent(publicCertMatch[1]),
        );
        return { status: 200, body: result };
      }

      const clockVal = clock();
      const nowMs = (clockVal instanceof Date ? clockVal : new Date(clockVal)).getTime();
      const actor = await resolveVerifiedActorFromRequest({
        headers: normHeaders,
        auth,
        db,
        ownerUid,
        projectId,
        nowMs,
      });

      const idempotencyKey = getIdempotencyKey(normHeaders);

      const emailMatch=pathname.match(/^\/api\/v1\/author-invitations\/agreement\/([^/]+)\/email$/);
      if(emailMatch&&['GET','POST'].includes(httpMethod)){
        const id=documentId(decodeURIComponent(emailMatch[1]));
        const result=httpMethod==='GET'?await emailDelivery.status(actor,id):await emailDelivery.send(actor,id,body);
        return {status:200,body:result};
      }

      // 0b. Independent Publishing Certificate Studio Endpoints
      if (pathname === '/api/v1/certificate-settings' && httpMethod === 'GET') {
        return { status: 200, body: await certificateService.getMasterSettings(actor) };
      }
      if (pathname === '/api/v1/certificate-settings' && httpMethod === 'PUT') {
        return { status: 200, body: await certificateService.saveMasterSettings(actor, body ?? {}) };
      }
      if (pathname === '/api/v1/publishing-certificates' && httpMethod === 'GET') {
        return { status: 200, body: await certificateService.listStaffCertificates(actor) };
      }
      const saveCertMatch = pathname.match(/^\/api\/v1\/publishing-certificates\/([^/]+)$/);
      if (saveCertMatch && httpMethod === 'PUT') {
        const pid = decodeURIComponent(saveCertMatch[1]);
        return {
          status: 200,
          body: await certificateService.saveBookCertificate(actor, pid, body ?? {}),
        };
      }
      if (pathname === '/api/v1/author-portal/certificates' && httpMethod === 'GET') {
        return { status: 200, body: await certificateService.listAuthorCertificates(actor) };
      }

      // 0a. Book-Wise Royalty % Configuration Endpoints
      if (pathname === '/api/v1/royalty-book-configs' && httpMethod === 'GET') {
        return { status: 200, body: await listStaffRoyaltyBookConfigs(db, actor) };
      }
      const bookCfgMatch = pathname.match(/^\/api\/v1\/royalty-book-configs\/([^/]+)$/);
      if (bookCfgMatch && httpMethod === 'PUT') {
        const pid = decodeURIComponent(bookCfgMatch[1]);
        return { status: 200, body: await saveStaffRoyaltyBookConfig(db, actor, pid, body ?? {}) };
      }
      if (pathname === '/api/v1/author-portal/royalty-book-configs' && httpMethod === 'GET') {
        return { status: 200, body: await listAuthorRoyaltyBookConfigs(db, actor) };
      }

      // 0. Support Endpoints — Author Portal & Staff
      if (pathname === '/api/v1/author-portal/support-tickets' && httpMethod === 'GET') {
        const result = await supportService.listAuthorTickets(actor, nowMs);
        return { status: 200, body: result };
      }
      if (pathname === '/api/v1/author-portal/support-tickets' && httpMethod === 'POST') {
        const result = await supportService.createAuthorTicket(actor, body ?? {}, nowMs);
        return { status: 201, body: result };
      }
      const authorSupportReplyMatch = pathname.match(
        /^\/api\/v1\/author-portal\/support-tickets\/([^/]+)\/replies$/,
      );
      if (authorSupportReplyMatch && httpMethod === 'POST') {
        const ticketId = decodeURIComponent(authorSupportReplyMatch[1]);
        const result = await supportService.replyAuthorTicket(actor, ticketId, body ?? {}, nowMs);
        return { status: 200, body: result };
      }
      if (pathname === '/api/v1/support-tickets' && httpMethod === 'GET') {
        const result = await supportService.listStaffTickets(actor, nowMs);
        return { status: 200, body: result };
      }
      if (pathname === '/api/v1/support-tickets' && httpMethod === 'POST') {
        const result = await supportService.createStaffTicket(actor, body ?? {}, nowMs);
        return { status: 201, body: result };
      }
      const staffSupportPatchMatch = pathname.match(/^\/api\/v1\/support-tickets\/([^/]+)$/);
      if (staffSupportPatchMatch && httpMethod === 'PATCH') {
        const ticketId = decodeURIComponent(staffSupportPatchMatch[1]);
        const result = await supportService.updateStaffTicket(actor, ticketId, body ?? {}, nowMs);
        return { status: 200, body: result };
      }

      // 1. UID-Based Author Portal Endpoints
      if (httpMethod === 'GET' && pathname === '/api/v1/author-portal/workspace') {
        const cursor = parsedUrl.searchParams.get('cursor');
        const workspace = await service.getAuthorPortalWorkspace(actor, cursor ? documentId(cursor) : null);
        return { status: 200, body: workspace };
      }

      if (httpMethod === 'GET' && pathname === '/api/v1/author-portal/profile') {
        if (parsedUrl.searchParams.get('view') === 'access') {
          const author = await service.getAuthorPortalAccess(actor);
          const { id, planName, executedAgreementIds, profileUnlockedByAgreementId } = author;
          return {status:200,body:{author:{id,planName,executedAgreementIds,profileUnlockedByAgreementId}}};
        }
        const author = await service.getAuthorPortalProfile(actor);
        return {status:200,body:{author}};
      }

      if (httpMethod === 'PATCH' && pathname === '/api/v1/author-portal/profile') {
        const result = await service.updateAuthorPortalProfile(actor, body ?? {});
        return { status: 200, body: result };
      }

      // 1b. Admin Canonical Authors Directory & Single-Page Profile Endpoints
      if (httpMethod === 'GET' && pathname === '/api/v1/authors') {
        const search = parsedUrl.searchParams.get('search') ?? '';
        const completion = parsedUrl.searchParams.get('completion') ?? 'all';
        const result = await service.listAuthorDirectory(actor, { search, completion });
        return { status: 200, body: result };
      }

      const listingRoute = pathname.match(/^\/api\/v1\/authors\/([^/]+)\/listing-drafts\/([^/]+)$/);
      if (listingRoute && ['GET','POST'].includes(httpMethod)) {
        const [, authorId, projectId] = listingRoute.map((v,i)=>i ? documentId(decodeURIComponent(v)) : v);
        return {status:200,body:await listingDraft({db,actor,authorId,projectId,nowMs,method:httpMethod,body})};
      }

      const royaltyRoute = pathname.match(/^\/api\/v1\/authors\/([^/]+)\/royalties$/);
      if (royaltyRoute && httpMethod === 'POST') {
        const authorId = documentId(decodeURIComponent(royaltyRoute[1]));
        return {status:200, body:await saveRoyalty({db,actor,authorId,body,nowMs})};
      }

      const adminAuthorProfileMatch = pathname.match(/^\/api\/v1\/authors\/([^/]+)\/profile$/);
      if (adminAuthorProfileMatch && httpMethod === 'GET') {
        const authorId = decodeURIComponent(adminAuthorProfileMatch[1]);
        const result = await service.getAdminAuthorProfile(actor, authorId);
        return { status: 200, body: result };
      }
      if (adminAuthorProfileMatch && httpMethod === 'PATCH') {
        const authorId = decodeURIComponent(adminAuthorProfileMatch[1]);
        const result = await service.updateAdminAuthorProfile(actor, authorId, body ?? {});
        return { status: 200, body: result };
      }

      const adminPublicVisibilityMatch = pathname.match(
        /^\/api\/v1\/authors\/([^/]+)\/public-visibility$/,
      );
      if (adminPublicVisibilityMatch && httpMethod === 'PATCH') {
        const authorId = decodeURIComponent(adminPublicVisibilityMatch[1]);
        const result = await service.setAdminAuthorPublicVisibility(actor, authorId, body ?? {});
        return { status: 200, body: result };
      }

      const adminAuthorBioMatch = pathname.match(/^\/api\/v1\/authors\/([^/]+)\/bio$/);
      if (adminAuthorBioMatch && httpMethod === 'PATCH') {
        const authorId = decodeURIComponent(adminAuthorBioMatch[1]);
        const result = await service.updateAdminAuthorBio(actor, authorId, body ?? {});
        return { status: 200, body: result };
      }

      const adminBankVerifyMatch = pathname.match(
        /^\/api\/v1\/authors\/([^/]+)\/bank-verification$/,
      );
      if (adminBankVerifyMatch && httpMethod === 'POST') {
        const authorId = decodeURIComponent(adminBankVerifyMatch[1]);
        const result = await service.setAdminBankVerification(actor, authorId, body ?? {});
        return { status: 200, body: result };
      }

      const adminRoyaltyAccessMatch = pathname.match(
        /^\/api\/v1\/authors\/([^/]+)\/royalty-access$/,
      );
      if (adminRoyaltyAccessMatch && httpMethod === 'POST') {
        const authorId = decodeURIComponent(adminRoyaltyAccessMatch[1]);
        const result = await service.setAdminRoyaltyPortalAccess(actor, authorId, body ?? {});
        return { status: 200, body: result };
      }

      const activateFromAgreementMatch = pathname.match(
        /^\/api\/v1\/authors\/([^/]+)\/activate-profile-from-agreement$/,
      );
      if (activateFromAgreementMatch && httpMethod === 'POST') {
        const authorId = decodeURIComponent(activateFromAgreementMatch[1]);
        const result = await service.activateProfileFromVerifiedAgreement(
          actor,
          authorId,
          body ?? {},
        );
        return { status: 200, body: result };
      }

      const portalProjectMatch = pathname.match(/^\/api\/v1\/author-portal\/projects\/([^/]+)$/);
      if (portalProjectMatch && httpMethod === 'GET') {
        const projectIdParam = decodeURIComponent(portalProjectMatch[1]);
        const result = await service.getAuthorPortalProject(actor, projectIdParam);
        return { status: 200, body: result };
      }

      // 2. Invitation Acceptance & Revocation
      if (httpMethod === 'POST' && pathname === '/api/v1/author-invitations/accept') {
        const result = await service.acceptAuthorInvitation(actor, body ?? {}, { idempotencyKey });
        return { status: 200, body: result };
      }

      const revokeInviteMatch = pathname.match(/^\/api\/v1\/author-invitations\/([^/]+)\/revoke$/);
      if (revokeInviteMatch && httpMethod === 'POST') {
        const invitationId = decodeURIComponent(revokeInviteMatch[1]);
        const result = await service.revokeAuthorInvitation(actor, invitationId, body ?? {});
        return { status: 200, body: result };
      }

      // 3. Author Account Overview, Audit & Lifecycle Management
      const accountOverviewMatch = pathname.match(/^\/api\/v1\/author-accounts\/([^/]+)$/);
      if (accountOverviewMatch && httpMethod === 'GET') {
        const authorId = decodeURIComponent(accountOverviewMatch[1]);
        const overview = await service.getAuthorAccountOverview(actor, authorId);
        return { status: 200, body: overview };
      }

      const accountAuditMatch = pathname.match(/^\/api\/v1\/author-accounts\/([^/]+)\/audit$/);
      if (accountAuditMatch && httpMethod === 'GET') {
        const authorId = decodeURIComponent(accountAuditMatch[1]);
        const events = await service.listAuthorAccountAuditEvents(actor, authorId);
        return { status: 200, body: { events } };
      }

      const issueInviteMatch = pathname.match(/^\/api\/v1\/author-accounts\/([^/]+)\/invitations$/);
      if (issueInviteMatch && httpMethod === 'POST') {
        const authorId = decodeURIComponent(issueInviteMatch[1]);
        const result = await service.issueAuthorInvitation(actor, authorId, body ?? {}, {
          idempotencyKey,
        });
        return { status: result.created ? 201 : 200, body: result };
      }

      const directUidLinkMatch = pathname.match(/^\/api\/v1\/author-accounts\/([^/]+)\/link-uid$/);
      if (directUidLinkMatch && httpMethod === 'POST') {
        await service.rejectStaffDirectUidLink(actor);
      }

      const linkCustomerMatch = pathname.match(
        /^\/api\/v1\/author-accounts\/([^/]+)\/link-customer$/,
      );
      if (linkCustomerMatch && httpMethod === 'POST') {
        const authorId = decodeURIComponent(linkCustomerMatch[1]);
        const result = await service.linkVerifiedCustomerAccount(actor, authorId, body ?? {}, {
          idempotencyKey,
        });
        return { status: 200, body: result };
      }

      const activateMatch = pathname.match(/^\/api\/v1\/author-accounts\/([^/]+)\/activate$/);
      if (activateMatch && httpMethod === 'POST') {
        const authorId = decodeURIComponent(activateMatch[1]);
        const result = await service.activateAuthorWorkspace(actor, authorId, body ?? {}, {
          idempotencyKey,
        });
        return { status: 200, body: result };
      }

      const suspendMatch = pathname.match(/^\/api\/v1\/author-accounts\/([^/]+)\/suspend$/);
      if (suspendMatch && httpMethod === 'POST') {
        const authorId = decodeURIComponent(suspendMatch[1]);
        const result = await service.suspendAuthorWorkspace(actor, authorId, body ?? {}, {
          idempotencyKey,
        });
        return { status: 200, body: result };
      }

      const revokeMatch = pathname.match(/^\/api\/v1\/author-accounts\/([^/]+)\/revoke$/);
      if (revokeMatch && httpMethod === 'POST') {
        const authorId = decodeURIComponent(revokeMatch[1]);
        const result = await service.revokeAuthorWorkspace(actor, authorId, body ?? {}, {
          idempotencyKey,
        });
        return { status: 200, body: result };
      }

      const reactivateMatch = pathname.match(/^\/api\/v1\/author-accounts\/([^/]+)\/reactivate$/);
      if (reactivateMatch && httpMethod === 'POST') {
        const authorId = decodeURIComponent(reactivateMatch[1]);
        const result = await service.reactivateAuthorWorkspace(actor, authorId, body ?? {}, {
          idempotencyKey,
        });
        return { status: 200, body: result };
      }

      return {
        status: 404,
        body: { error: 'Not found.', code: 'NOT_FOUND' },
      };
    } catch (error) {
      return toHttpResponse(error);
    }
  };
}
