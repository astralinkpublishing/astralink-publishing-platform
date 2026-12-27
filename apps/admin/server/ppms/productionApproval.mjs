import {BackendHttpError} from '../foundation/auth.mjs';

const missing = message => new BackendHttpError(409,'EVIDENCE_REQUIRED',message);

// Stable source identity for the exact manuscript, cover, draft parts and edition ISBNs
// reviewed in the final PDF. Changes in unrelated notifications/preferences do not reset it.
export function productionApprovalSource(project,state) {
  const cover = state.cover;
  const parts = state.draftParts ?? [];
  const isbn = state.isbnByEdition ?? {};
  return JSON.stringify([
    project.finalManuscriptId ?? null,project.milestones?.manuscript_review?.fileId ?? null,
    cover?.approvedFileId ?? null,cover?.approvedVersion ?? null,
    parts.map(p=>[p.id,p.fileId??null,p.version??null,p.label??'',p.pageRange??'']),
    (project.editions??[]).map(e=>[e.id,isbn[e.id]?.status??null,isbn[e.id]?.isbnNumber??'',isbn[e.id]?.allotmentFileId??null]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
  ]);
}

async function cleared(read, project, id, categories) {
  if (!id) throw missing('Choose a cleared file for this book.');
  const file = (await read('private_publishing_files/'+id)).data();
  if (!file || file.projectId!==project.id || file.authorId!==project.authorId ||
      file.status!=='approved' || !file.sha256 || !categories.includes(file.category)) {
    throw missing('One or more book files are no longer available for approval.');
  }
  return file;
}

export async function readProductionApproval(read,project) {
  const state = (await read('book_production_states/'+project.id)).data();
  if (!state) return null; // Existing legacy workflow remains supported.
  const cover = state.cover;
  const selected = cover?.samples?.[cover?.approvedSlot];
  if (project.milestones?.manuscript_review?.state!=='approved') throw missing('Approve the manuscript first.');
  if (cover?.approvalStatus!=='approved' || !selected?.fileId || selected.fileId!==cover.approvedFileId || selected.version!==cover.approvedVersion) {
    throw missing('Approve the current book cover first.');
  }
  await cleared(read,project,selected.fileId,['cover_sample','design','proof']);
  const parts = state.draftParts ?? [];
  if (!parts.length || !parts.every(part=>part.status==='approved' && part.fileId)) throw missing('Complete approval of all draft parts first.');
  for (const part of parts) await cleared(read,project,part.fileId,['book_draft','proof']);
  for (const edition of project.editions??[]) {
    const record = state.isbnByEdition?.[edition.id];
    if (record?.status==='not_required') continue;
    if (record?.status!=='isbn_received'||!record.isbnNumber) throw missing('Record the ISBN for each required edition first.');
    await cleared(read,project,record.allotmentFileId,['isbn_allotment']);
  }
  return {source:productionApprovalSource(project,state)};
}

export function assertCurrentFinalProof(project,approval) {
  if (!approval) return;
  const step = project.milestones?.author_proof;
  if (step?.state!=='approved'||step.productionSource!==approval.source) {
    throw missing('The latest book files need final author approval.');
  }
}
