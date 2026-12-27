import {BackendHttpError, resolveVerifiedActorFromRequest} from '../foundation/auth.mjs';
import {boundedPage, documentId} from './access.mjs';
import {MAX_UPLOAD_BYTES} from './file-validation.mjs';
import {createPrivateFileService} from './private-files.mjs';
import {createSubmissionService} from './repository.mjs';

export async function readRequestBody(req, limit) {
  const declared = req.headers['content-length'];
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > limit)) {
    throw new BackendHttpError(413,'BODY_TOO_LARGE','Request body is too large.');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size += chunk.length;
    if (size > limit) {
      throw new BackendHttpError(413,'BODY_TOO_LARGE','Request body is too large.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

export async function readJson(req) {
  const bytes = await readRequestBody(req, 65_536);
  if (!bytes.length) return {};
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new BackendHttpError(415,'JSON_REQUIRED','Send an application/json request.');
  }
  try {
    const body = JSON.parse(bytes.toString());
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // Invalid JSON.
  }
  throw new BackendHttpError(400,'INVALID_JSON','Send a JSON object.');
}

export function createSubmissionRoutes(dependencies) {
  const files = createPrivateFileService(dependencies);
  const submissions = createSubmissionService(dependencies);
  let transfers = 0;

  return async function handle(req, res, url, reply) {
    const match = /^\/api\/v1\/publishing-projects\/([^/]+)\/(files|submissions)(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(url.pathname);
    if (!match) return false;
    try {
      const [,rawProjectId, group, target, action] = match;
      const projectId = documentId(rawProjectId);
      const method = req.method;
      const actor = await resolveVerifiedActorFromRequest({...dependencies, headers:req.headers});
      const key = req.headers['idempotency-key'];
      let output;
      let status = 200;
      if (group === 'submissions' && target && !action && method === 'GET') {
        output = await submissions.list(actor, projectId, target, boundedPage(url.searchParams.get('limit'), url.searchParams.get('cursor')));
      } else if (group === 'submissions' && target && !action && method === 'POST') {
        output = await submissions.submit(actor, projectId, target, await readJson(req), key);
        status = 201;
      } else if (group === 'submissions' && target && action && method === 'PATCH') {
        output = await submissions.review(actor, projectId, target, action, await readJson(req), key);
      } else if (group === 'files' && !target && method === 'GET') {
        output = await files.list(actor, projectId, boundedPage(url.searchParams.get('limit'), url.searchParams.get('cursor')),
          url.searchParams.get('seriesId'),url.searchParams.get('category'));
      } else if (group === 'files' && !target && method === 'POST') {
        output = await files.reserve(actor, projectId, await readJson(req), key);
        status = 201;
      } else if (group === 'files' && target && action === 'content' && method === 'PUT') {
        if (req.headers['content-type'] !== 'application/octet-stream' || req.headers['content-encoding']) {
          throw new BackendHttpError(415, 'BINARY_REQUIRED', 'Upload unencoded application/octet-stream bytes.');
        }
        const size = await files.prepareUpload(actor, projectId, target);
        if (transfers >= 4) throw new BackendHttpError(503,'TRANSFER_BUSY','Try the upload again shortly.');
        transfers++;
        try {
          output = await files.upload(actor, projectId, target, await readRequestBody(req, Math.min(size, MAX_UPLOAD_BYTES)));
        } finally {
          transfers--;
        }
      } else if (group === 'files' && target && action === 'review' && method === 'PATCH') {
        output = await files.review(actor, projectId, target, await readJson(req), key);
      } else if (group === 'files' && target && action === 'download-grant' && method === 'POST') {
        output = await files.downloadGrant(actor, projectId, target);
      } else if (group === 'files' && target && action === 'content' && method === 'GET') {
        if (transfers >= 4) throw new BackendHttpError(503,'TRANSFER_BUSY','Try the download again shortly.');
        transfers++;
        try {
          const {bytes, name} = await files.download(actor, projectId, target, req.headers['x-download-grant']);
          const displayName = Buffer.from(name).toString('utf8').toWellFormed();
          res.writeHead(200, {
            'Content-Type':'application/octet-stream', 'Content-Length':bytes.length,
            'Content-Disposition':"attachment; filename*=UTF-8''" + encodeURIComponent(displayName).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16)),
          });
          res.end(bytes);
          return true;
        } finally {
          transfers--;
        }
      } else {
        throw new BackendHttpError(404, 'NOT_FOUND', 'Route not found.');
      }
      reply(status, output);
    } catch (error) {
      if (error instanceof BackendHttpError) {
        if (error.status === 413) res.setHeader('Connection', 'close');
        reply(error.status, {code:error.code, error:error.message});
      } else {
        reply(503, {code:'SERVICE_UNAVAILABLE',error:'Publishing service is unavailable.'});
      }
    }
    return true;
  };
}
