import { assertAuthorized, BackendHttpError } from '../foundation/auth.mjs';
import { documentId } from '../submissions/access.mjs';

const invalid = () => new BackendHttpError(400,'INVALID_LISTING','Review the listing fields and prices.');
const https = value => {
  try { return typeof value==='string' && new URL(value).protocol==='https:'; } catch { return false; }
};

function validate(draft, project) {
  if (!draft || draft.projectId!==project.id || draft.bookId!==project.bookId ||
      JSON.stringify(draft).length>48000 || typeof draft.storefrontVisible!=='boolean' ||
      !['standard','express','digital_only'].includes(draft.shippingClass)) throw invalid();
  for (const name of ['subtitle','description','seoTitle','seoDescription','publisher','dimensions'])
    if (typeof draft[name]!=='string') throw invalid();
  for (const name of ['categories','keywords','galleryUrls'])
    if (!Array.isArray(draft[name]) || !draft[name].every(v=>typeof v==='string')) throw invalid();
  if (!draft.galleryUrls.every(https)) throw invalid();
  for (const number of [draft.pageCount,draft.shippingWeightGrams])
    if (number!==null && (!Number.isSafeInteger(number) || number<0)) throw invalid();
  for (const group of [draft.editions,draft.channels])
    if (!group || typeof group!=='object' || Array.isArray(group)) throw invalid();
  for (const [id,ed] of Object.entries(draft.editions)) {
    if (!ed || ed.editionId!==id || !project.editions.some(item=>item.id===id) ||
        typeof ed.available!=='boolean' || ![ed.mrpPaise,ed.sellingPricePaise].every(v=>Number.isSafeInteger(v)&&v>=0) ||
        (ed.mrpPaise>0 && ed.sellingPricePaise>ed.mrpPaise)) throw invalid();
  }
  for (const ch of Object.values(draft.channels)) {
    if (!ch || !['live','not_listed'].includes(ch.status) || (ch.url!=='' && !https(ch.url))) throw invalid();
  }
}

// Staff-only editing data. This endpoint cannot release a listing or update storefront inventory.
export async function listingDraft({db,actor,authorId,projectId,nowMs,method,body}) {
  assertAuthorized(actor,'bookstore:manage',nowMs);
  const path='admin_listing_drafts/'+documentId(projectId);
  return db.runTransaction(async tx=>{
    const project=(await tx.get('projects/'+projectId)).data();
    if (!project || project.authorId!==authorId || project.id!==projectId)
      throw new BackendHttpError(404,'PROJECT_NOT_FOUND','Project not found.');
    const saved=(await tx.get(path)).data();
    const revision=saved?.revision??0;
    if (method==='GET') return {revision,draft:saved?.draft??null};
    if (method!=='POST' || !body) throw invalid();
    if (body.revision!==revision) throw new BackendHttpError(409,'STALE_DRAFT','Listing changed. Reload before saving.');
    validate(body.draft,project);
    const at=new Date(nowMs).toISOString();
    const draft={...body.draft,createdAt:saved?.draft.createdAt??at,updatedAt:at,
      archived:false,archivedAt:null,archivedReason:'',publishedLive:false,publishedAt:null};
    tx.set(path,{revision:revision+1,draft,updatedByUid:actor.uid});
    return {revision:revision+1,draft};
  });
}
