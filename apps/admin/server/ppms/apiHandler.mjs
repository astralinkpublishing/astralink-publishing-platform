import {BackendHttpError, hasCapability, resolveVerifiedActorFromRequest} from '../foundation/auth.mjs';
import {boundedPage, documentId, projectScope, staffOnly} from '../submissions/access.mjs';
import {readJson} from '../submissions/apiHandler.mjs';
import {createBookProductionService} from './bookProduction.mjs';
import {readOperationsDashboard} from './operations.mjs';

export function createWorkflowRoutes(dependencies, workflow) {
  const production = createBookProductionService(dependencies);

  return async function handle(req, url, reply) {
    const {pathname} = url;
    const match = /^\/api\/v1\/publishing-projects(?:\/([^/]+)(?:\/(assign|advance|schedule|history))?)?$/.exec(pathname);
    const prodMatch =
      /^\/api\/v1\/publishing-projects\/([^/]+)\/production(?:\/(draft-parts|cover|isbn|publishing)(?:\/([^/]+)\/(decision))?)?$/.exec(
        pathname,
      );
    const notifMatch = /^\/api\/v1\/publishing-notifications(?:\/([^/]+)\/(read))?$/.exec(pathname);
    const dashboard = pathname === '/api/v1/publishing-operations/dashboard';
    if (!match && !prodMatch && !notifMatch && !dashboard) return false;
    try {
      const actor = await resolveVerifiedActorFromRequest({...dependencies,headers:req.headers});
      const key = req.headers['idempotency-key'];
      if (dashboard && req.method === 'GET') {
        reply(200,await readOperationsDashboard(dependencies.db,actor,dependencies.clock));
      } else if (notifMatch && !notifMatch[1] && req.method === 'GET') {
        reply(200, await production.listNotifications(actor, boundedPage(url.searchParams.get('limit'), url.searchParams.get('cursor'))));
      } else if (notifMatch?.[1] && notifMatch[2] === 'read' && req.method === 'PATCH') {
        reply(200, await production.markNotificationRead(actor, notifMatch[1]));
      } else if (prodMatch) {
        const pid = documentId(prodMatch[1]);
        const section = prodMatch[2];
        const itemId = prodMatch[3];
        const leaf = prodMatch[4];
        if (!section && req.method === 'GET') {
          reply(200, await production.getState(actor, pid));
        } else if (section === 'draft-parts' && !itemId && req.method === 'POST') {
          reply(200, await production.updateDraftParts(actor, pid, await readJson(req), key));
        } else if (section === 'draft-parts' && itemId && leaf === 'decision' && req.method === 'POST') {
          reply(200, await production.decideDraftPart(actor, pid, itemId, await readJson(req), key));
        } else if (section === 'cover' && !itemId && req.method === 'POST') {
          reply(200, await production.updateCover(actor, pid, await readJson(req), key));
        } else if (section === 'isbn' && !itemId && req.method === 'POST') {
          reply(200, await production.updateIsbn(actor, pid, await readJson(req), key));
        } else if (section === 'publishing' && !itemId && req.method === 'POST') {
          reply(200, await production.updatePublishing(actor, pid, await readJson(req), key));
        } else {
          reply(404, {code: 'NOT_FOUND', error: 'Route not found.'});
        }
      } else if (match && !match[1] && req.method === 'POST') {
        reply(201,await workflow.createProject(actor,await readJson(req),key));
      } else if (match?.[1] && match[2] === 'history' && req.method === 'GET') {
        reply(200,await workflow.history(actor,documentId(match[1]),boundedPage(url.searchParams.get('limit'),url.searchParams.get('cursor'))));
      } else if (match?.[1] && !match[2] && req.method === 'GET') {
        staffOnly(actor);
        const capability = hasCapability(actor,'manuscript:review') ? 'manuscript:review' : 'design:manage_proofs';
        reply(200,await projectScope(dependencies.db.getDoc,actor,documentId(match[1]),capability));
      } else if (match?.[1] && ['assign','advance','schedule'].includes(match[2]) && req.method === 'PATCH') {
        reply(200,await workflow.update(actor,documentId(match[1]),match[2],await readJson(req),key));
      } else {
        reply(404,{code:'NOT_FOUND',error:'Route not found.'});
      }
    } catch (error) {
      if (error instanceof BackendHttpError) reply(error.status,{code:error.code,error:error.message});
      else reply(503,{code:'SERVICE_UNAVAILABLE',error:'Publishing service is unavailable.'});
    }
    return true;
  };
}
