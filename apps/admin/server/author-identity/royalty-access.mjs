import {randomUUID,createHash} from 'node:crypto';
import {assertAuthorized,assertAuthenticatedHolder,BackendHttpError} from '../foundation/auth.mjs';
import {documentId} from '../submissions/access.mjs';
import {buildAuthorEmailKeyPath} from '../crm/repository.mjs';
import {royaltyForAuthor} from './portal-projections.mjs';

function fail() {
  throw new BackendHttpError(409,'ACCESS_CONFLICT','Check the author, verified email and existing access.');
}
function key(email) {
  return 'royalty_emails/'+createHash('sha256').update(email).digest('hex');
}
const clean = value => typeof value==='string' ? value.trim().toLowerCase() : '';
const get = async (tx,path) => (await tx.get(path)).data();

export async function manageRoyaltyAccess(db,actor,input) {
  assertAuthorized(actor,'author_account:manage');
  assertAuthorized(actor,'finance:manage');
  const email=clean(input?.email);
  if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email) || email.length>160) fail();
  const {action}=input;
  const name=typeof input.name==='string'?input.name.trim():'';
  const id=input.authorId ? documentId(input.authorId) : null;
  const at=new Date().toISOString();
  return db.runTransaction(async tx=>{
    const existing=await get(tx,key(email));
    const owner=existing?.active ? existing.authorId : null;
    if (action==='lookup' && !owner) return {active:false};
    const authorId=owner || id || 'RA-'+randomUUID();
    const path='royalty_access/'+authorId;
    const [profile,crm,grant,mapping,emailKey]=await Promise.all([
      get(tx,'authors/'+authorId),get(tx,'crm_authors/'+authorId),get(tx,path),
      get(tx,'author_identity_mappings/'+authorId),get(tx,buildAuthorEmailKeyPath(email)),
    ]);
    const authorName=profile?.name || crm?.name || name;
    if (action==='lookup') return {active:true,authorId,name:authorName,linked:Boolean(grant?.uid)};
    if (action==='revoke') {
      if (!owner || id!==owner || !grant?.active || grant.email!==email) fail();
      tx.set(path,{...grant,active:false,updatedAt:at,updatedByUid:actor.uid});
      tx.set(key(email),{authorId,active:false});
    } else if (action==='grant') {
      if (owner || grant?.active || (id && !profile && !crm) || !authorName || authorName.length>100 ||
        (emailKey && emailKey.authorId!==authorId) ||
        [profile?.portalEmail,crm?.portalEmail,crm?.email,mapping?.verifiedEmail].some(v=>clean(v)&&clean(v)!==email) ||
        ['suspended','revoked'].includes(mapping?.entitlementStatus)) fail();
      if (!id) tx.create('authors/'+authorId,{id:authorId,name,title:'',status:'Existing author',
        showOnOurAuthors:false,createdAt:at,updatedAt:at,updatedByUid:actor.uid});
      tx.set(path,{authorId,email,uid:mapping?.firebaseUidVerified ? documentId(mapping.firebaseUid) : null,
        active:true,updatedAt:at,updatedByUid:actor.uid});
      tx.set(key(email),{authorId,active:true});
    } else fail();
    tx.create('royalty_access_audit/'+randomUUID(),{authorId,action,at,actorUid:actor.uid});
    return {active:action==='grant',authorId,name:authorName};
  });
}

// Separate from author_accounts: no invitation, publishing entitlement, or payment is created.
export async function readExistingRoyalties(db,actor) {
  assertAuthenticatedHolder(actor);
  const email=clean(actor.email);
  const none={active:false};
  if (!email || !['customer','author'].includes(actor.role)) return none;
  const scope=await db.runTransaction(async tx=>{
    const index=await get(tx,key(email));
    if (!index?.active) return null;
    const id=documentId(index.authorId);
    const path='royalty_access/'+id;
    const [grant,mapping,profile,crm]=await Promise.all([get(tx,path),get(tx,'author_identity_mappings/'+id),
      get(tx,'authors/'+id),get(tx,'crm_authors/'+id)]);
    if (!grant?.active || grant.email!==email || grant.authorId!==id || (!profile&&!crm) ||
      (grant.uid && grant.uid!==actor.uid) || (mapping?.firebaseUidVerified && mapping.firebaseUid!==actor.uid) ||
      ['suspended','revoked'].includes(mapping?.entitlementStatus) ||
      [profile?.portalEmail,crm?.portalEmail,crm?.email,mapping?.verifiedEmail].some(v=>clean(v)&&clean(v)!==email)) return null;
    if (!grant.uid) tx.set(path,{...grant,uid:actor.uid,linkedAt:new Date().toISOString()});
    return id;
  });
  if (!scope) return none;
  const statements=[], books=new Map();
  let after=null;
  for (let page=0;page<100;page++) {
    const batch=await db.query('royalty_statements',{filters:{authorId:scope},sort:'__name__',direction:'asc',limit:51,after});
    for (const row of batch.slice(0,50)) {
      if (row.publishedToAuthor!==true || row.authorId!==scope || !row.projectId) continue;
      if (!books.has(row.projectId)) books.set(row.projectId,(await db.getDoc('projects/'+documentId(row.projectId))).data());
      const project=books.get(row.projectId);
      if (project?.authorId===scope && (!row.bookId || row.bookId===project.bookId)) {
        const projected = royaltyForAuthor(row);
        statements.push({
          ...projected,
          projectId: projected.projectId ?? row.projectId,
          title: projected.title || project.title || '',
          bookTitle: projected.title || project.title || '',
        });
      }
    }
    if (batch.length<=50) return {active:true,statements};
    after=[documentId(batch[49].id)];
  }
  throw new BackendHttpError(503,'HISTORY_LIMIT','Could not load full royalty history.');
}

const ROYALTY_BOOK_CONFIGS = 'royalty_book_configs';

export async function listStaffRoyaltyBookConfigs(db, actor) {
  assertAuthenticatedHolder(actor);
  const items = [];
  let after = null;
  for (let page = 0; page < 20; page += 1) {
    const batch = await db.query(ROYALTY_BOOK_CONFIGS, {
      filters: {},
      sort: '__name__',
      direction: 'asc',
      limit: 51,
      after,
    });
    items.push(...batch.slice(0, 50));
    if (batch.length <= 50) break;
    after = [documentId(batch[49].id)];
  }
  return { items };
}

export async function saveStaffRoyaltyBookConfig(db, actor, projectIdRaw, input) {
  assertAuthorized(actor, 'finance:manage');
  const projectId = documentId(projectIdRaw);
  const authorId = documentId(input?.authorId);
  const pct = Number(input?.royaltyPct);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    throw new BackendHttpError(400, 'INVALID_PCT', 'Royalty percentage must be between 0 and 100.');
  }
  const cleanPct = Math.round(pct * 100) / 100;
  const planType = typeof input?.planType === 'string' ? input.planType.trim().slice(0, 40) : undefined;
  const customPlanName =
    typeof input?.customPlanName === 'string' ? input.customPlanName.trim().slice(0, 60) : undefined;
  const customPlanDetails =
    typeof input?.customPlanDetails === 'string'
      ? input.customPlanDetails.trim().slice(0, 240)
      : undefined;
  const at = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const projPath = `projects/${projectId}`;
    const projSnap = await tx.get(projPath);
    const config = {
      id: projectId,
      projectId,
      authorId,
      royaltyPct: cleanPct,
      ...(planType ? { planType } : {}),
      ...(customPlanName ? { customPlanName } : {}),
      ...(customPlanDetails ? { customPlanDetails } : {}),
      updatedAt: at,
      updatedByUid: actor.uid,
    };
    tx.set(`${ROYALTY_BOOK_CONFIGS}/${projectId}`, config);
    if (projSnap.exists && customPlanName) {
      const projData = projSnap.data();
      tx.set(projPath, {
        ...projData,
        plan: { ...(projData.plan ?? {}), name: customPlanName },
        updatedAt: at,
      });
    }
    return { config };
  });
}

export async function listAuthorRoyaltyBookConfigs(db, actor) {
  assertAuthenticatedHolder(actor);
  const uid = documentId(actor.uid);
  const cleanEmail = clean(actor.email);
  const [accSnap, linkSnap, emailSnap, grantSnap] = await Promise.all([
    db.getDoc(`author_accounts/${uid}`),
    db.getDoc(`author_uid_links/${uid}`),
    cleanEmail ? db.getDoc(buildAuthorEmailKeyPath(cleanEmail)) : Promise.resolve(null),
    cleanEmail ? db.getDoc(key(cleanEmail)) : Promise.resolve(null),
  ]);
  const authorIds = Array.from(
    new Set(
      [
        accSnap?.exists ? accSnap.data()?.authorId : null,
        linkSnap?.exists ? linkSnap.data()?.authorId : null,
        emailSnap?.exists ? emailSnap.data()?.authorId : null,
        grantSnap?.exists && grantSnap.data()?.active ? grantSnap.data()?.authorId : null,
        actor.authorId,
      ].filter(Boolean),
    ),
  );
  if (authorIds.length === 0) return { items: [] };
  const results = [];
  for (const aid of authorIds) {
    const batch = await db.query(ROYALTY_BOOK_CONFIGS, {
      filters: { authorId: aid },
      sort: '__name__',
      direction: 'asc',
      limit: 50,
    });
    for (const row of batch) {
      results.push({
        projectId: row.projectId,
        authorId: row.authorId,
        royaltyPct: row.royaltyPct,
        planType: row.planType,
        customPlanName: row.customPlanName,
      });
    }
  }
  return { items: results };
}
