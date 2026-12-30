// Manual ledger entries only. Never initiates a payment or accepts a client-calculated total.
import {assertAuthorized, BackendHttpError} from '../foundation/auth.mjs';
import {resolveServerBankVerification} from './profileAutomation.mjs';
import {documentId} from '../submissions/access.mjs';

const conflict = () => new BackendHttpError(409,'STALE_LEDGER','Royalty records changed. Reload and review the latest figures.');
const invalid = () => new BackendHttpError(400,'INVALID_ROYALTY','Check the royalty details and try again.');
const revisionPath = 'royalty_control/current';
const clean = row => JSON.parse(JSON.stringify(row));

async function rows(db, collection) {
  const result = [];
  let after = null;
  for (let page=0; page<100; page++) {
    const batch = await db.query(collection,{filters:{},sort:'__name__',direction:'asc',limit:51,after});
    result.push(...batch.slice(0,50));
    if (batch.length <= 50) return result;
    after = [documentId(batch[49].id)];
  }
  throw new BackendHttpError(503,'LEDGER_LIMIT','Complete ledger history is required.');
}

export async function saveRoyalty({db,actor,authorId,body,nowMs}) {
  assertAuthorized(actor,'finance:manage',nowMs);
  if (!body || typeof body !== 'object' || JSON.stringify(body).length > 24000) throw invalid();
  const model = await import('../../src/features/royalties/royaltyModel.ts');
  const at = new Date(nowMs).toISOString();
  const {action, input={}, expected=[]} = body;
  if (!Array.isArray(expected) || expected.length>50 || !input || typeof input !== 'object') throw invalid();
  const version = (await db.getDoc(revisionPath)).data()?.version ?? 0;
  const [statements,events] = await Promise.all([rows(db,'royalty_statements'),rows(db,'royalty_settlements')]);
  events.sort((a,b)=>a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const state = {statements:statements.map(row=>({...row,publishedToAuthor:row.publishedToAuthor===true})),events,settlementBatches:events.flatMap(e=>e.batch ? [e.batch] : [])};
  const ids = expected.map(row=>documentId(row.id));
  if (new Set(ids).size!==ids.length || (action==='create' ? ids.length!==0 : action==='batch' ? !ids.length : ids.length!==1)) throw invalid();
  const id=ids[0];
  return db.runTransaction(async tx=>{
    if (((await tx.get(revisionPath)).data()?.version ?? 0)!==version) throw conflict();
    const author=(await tx.get('authors/'+authorId)).data() ??
      (await tx.get('crm_authors/'+authorId)).data();
    if (!author) throw invalid();
    const payout = action === 'settle' || action === 'batch';
    for (const hint of expected) {
      const saved=(await tx.get('royalty_statements/'+hint.id)).data();
      if (!saved || saved.authorId!==authorId || saved.status!==hint.status ||
          saved.amount!==hint.amount || (saved.revision??0)!==hint.revision) throw conflict();
      if (payout && saved.publishedToAuthor !== true)
        throw new BackendHttpError(409,'STATEMENT_NOT_SHARED','Share each statement before recording a payout.');
    }
    let project;
    let backfillProjectPath = null;
    if (action==='create') {
      const pid = documentId(input.projectId);
      project=(await tx.get('projects/'+pid)).data();
      if (!project || project.authorId!==authorId || project.state==='pending_payment') throw invalid();
      if (!Array.isArray(project.editions) || project.editions.length === 0) {
        const fallbackEditions = [
          {id:`${pid}-ed-paperback`,format:'paperback',language:'English',isbnStatus:'not_recorded'},
          {id:`${pid}-ed-ebook`,format:'ebook',language:'English',isbnStatus:'not_recorded'},
        ];
        if (input.editionId && !fallbackEditions.some(e=>e.id===input.editionId)) {
          fallbackEditions.unshift({
            id:documentId(input.editionId),
            format:input.ebookQty>0 && !(input.paperbackQty>0) ? 'ebook' : 'paperback',
            language:'English',
            isbnStatus:'not_recorded',
          });
        }
        project = {...project, id:pid, bookId:project.bookId?.trim() || pid, editions:fallbackEditions, updatedAt:at};
        backfillProjectPath = 'projects/'+pid;
      } else if (!project.editions.some(e=>e.id===input.editionId)) {
        throw invalid();
      }
      if (project.manualPublication === true &&
          ((input.ebookQty>0&&!project.editions.some(e=>e.format==='ebook'))||
           (input.paperbackQty>0&&!project.editions.some(e=>e.format==='paperback')))) throw invalid();
    }
    if (payout) {
      // Payouts are completed external transfers. Use the publisher's calendar day (IST).
      const today = new Date(nowMs + 330 * 60_000).toISOString().slice(0,10);
      if (typeof input.paymentDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.paymentDate) ||
          input.paymentDate > today) throw invalid();
      const profile=(await tx.get('crm_authors/'+authorId)).data();
      if (!resolveServerBankVerification({...author,...profile}).payoutReady || input.confirmed!==true)
        throw new BackendHttpError(409,'PAYOUT_REVIEW_REQUIRED','Verify payout details and confirm the manual transfer.');
    }
    if (['create','edit'].includes(action)) {
      if (typeof input.period!=='string' || typeof input.publishToAuthor!=='boolean' ||
          !['notes','reportRef','royaltyRateLabel'].every(key=>input[key]===undefined || typeof input[key]==='string')) throw invalid();
    }
    const staff=actor.uid;
    const fields={actor:staff,period:input.period,channel:input.channel,reportRef:input.reportRef,
      paperbackQty:input.paperbackQty,paperbackRate:input.paperbackRate,ebookQty:input.ebookQty,
      ebookRate:input.ebookRate,royaltyRateLabel:input.royaltyRateLabel,notes:input.notes,
      publishToAuthor:input.publishToAuthor===true};
    let next, batch;
    try {
      if (action==='create') next=model.createDetailedRoyaltyStatement(state,project,{
        ...fields,editionId:input.editionId ?? project.editions[0]?.id,reviewed:input.reviewed===true,status:'Pending',
      },at);
      else if (action==='edit') next=model.editRoyaltyStatement(state,id,{...fields,editReason:input.reason},at);
      else if (action==='publish') next=model.publishStatementToAuthor(state,id,staff,at);
      else if (action==='process') next=model.markProcessing(state,id);
      else if (action==='settle') next=model.settleRoyalty(state,id,input.reference,true,at,{paymentDate:input.paymentDate,actor:staff});
      else if (action==='reverse') next=model.reverseRoyalty(state,id,input.reason,at,staff);
      else if (action==='batch') ({state:next,batch}=model.settleAuthorRoyaltyBatch(state,{
        authorId,authorName:author.name,actor:staff,statementIds:ids,utrReference:input.reference,
        paymentDate:input.paymentDate,notes:input.notes,bankVerified:true,confirmed:true,
      },at));
      else throw invalid();
    } catch { throw invalid(); }
    const changed=next.statements.filter((row,index)=>row!==state.statements[index]);
    if (!changed.length) throw conflict();
    if ((action==="create" && changed[0].id!==input.proposedId) || (batch && batch.id!==input.batchId)) throw conflict();
    const isTestRoyalty = project?.isInternalTestRecord === true || changed.some(row => row.isInternalTestRecord === true);
    const testFlags = isTestRoyalty ? {isInternalTestRecord:true, excludeFromCommercialReporting:true} : {};
    const updates=changed.map(row=>({
      ...Object.fromEntries(Object.entries(row).filter(([,v])=>v!==undefined)),
      ...testFlags,
      revision:(row.revision??0)+1,updatedByUid:staff,updatedAt:at,createdAt:row.createdAt??at,
    }));
    const additions=next.events.slice(events.length).map((row,index)=>clean({...row,...testFlags,createdAt:at,updatedAt:at,updatedByUid:staff,
      ...(batch && index===0 ? {batch} : {})}));
    if (backfillProjectPath) tx.set(backfillProjectPath, project);
    for (const row of updates) {
      const path='royalty_statements/'+documentId(row.id);
      if (action==='create') tx.create(path,row);
      else tx.set(path,row);
    }
    for (const event of additions) tx.create('royalty_settlements/'+documentId(event.id),event);
    tx.set(revisionPath,{version:version+1,updatedByUid:staff,updatedAt:at});
    return {statements:updates,events:additions};
  });
}
