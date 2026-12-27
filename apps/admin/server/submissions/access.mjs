import {assertAuthenticatedHolder, BackendHttpError, hasCapability} from '../foundation/auth.mjs';

export function documentId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    throw new BackendHttpError(400, 'INVALID_ID', 'Invalid record ID.');
  }
  return value;
}

export function boundedText(value, max, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) {
    throw new BackendHttpError(400, 'INVALID_TEXT', 'Invalid text field.');
  }
  return value.trim();
}

export function denyAccess() {
  throw new BackendHttpError(403, 'FORBIDDEN', 'You do not have access to this record.');
}

export async function authorEntitlement(read, actor) {
  assertAuthenticatedHolder(actor);
  const uid = documentId(actor.uid);
  const [account, link] = await Promise.all([
    read('author_accounts/' + uid).then(s => s.data()),
    read('author_uid_links/' + uid).then(s => s.data()),
  ]);
  if (actor.role !== 'author' || account?.firebaseUid !== uid || account.status !== 'active' ||
      account.authorWorkspaceEligible !== true || !account.roles?.includes('author') ||
      !account.authorId || account.authorId !== actor.authorId || account.authorId !== link?.authorId ||
      link.status === 'revoked') denyAccess();
  return account;
}

export async function projectScope(read, actor, projectId, capability = 'manuscript:review') {
  assertAuthenticatedHolder(actor);
  const id = documentId(projectId);
  const account = actor.role === 'author' ? await authorEntitlement(read, actor) : null;
  if (account && !account.authorizedProjectIds?.includes(id)) denyAccess();
  if (!account && !hasCapability(actor, capability)) denyAccess();
  const project = (await read('projects/' + id)).data();
  if (!project || project.state==='pending_payment' || project.financeOnly===true || (account && project.authorId !== account.authorId)) denyAccess();
  if (!account && !hasCapability(actor, 'publishing_request:assign') &&
      project.coordinatorUid !== actor.uid && !project.staffUids?.includes(actor.uid)) denyAccess();
  return {...project, id, authorId: documentId(project.authorId)};
}

export function staffOnly(actor) {
  if (actor.role === 'author') denyAccess();
}

export function boundedPage(limitValue, cursorValue) {
  const limit = limitValue == null ? 25 : Number(limitValue);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new BackendHttpError(400, 'INVALID_LIMIT', 'Limit must be between 1 and 50.');
  }
  return {limit, after: cursorValue ? [documentId(cursorValue)] : null};
}

export async function readPage(db, collection, filters, {limit, after}) {
  const rows = await db.query(collection, {filters, sort:'__name__', direction:'asc', after, limit:limit + 1});
  const items = rows.slice(0, limit);
  return {items, nextCursor: rows.length > limit ? items.at(-1).id : null};
}
