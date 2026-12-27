import {randomUUID} from 'node:crypto';
import {assertAuthorized, BackendHttpError, hasCapability} from '../foundation/auth.mjs';
import {appendAuditEventInTransaction, assertExpectedRevision, executeIdempotentInTransaction, hashPayloadCanonical} from '../foundation/transactions.mjs';
import {boundedText, denyAccess, documentId, projectScope, staffOnly} from '../submissions/access.mjs';
import {financeContract} from '../commercial/agreement-binding.mjs';
import {INTERNAL_TEST_PLAN_ID, INTERNAL_TEST_PLAN_CONFIG_PATH, isInternalTestEnvironmentAllowed, isInternalTestRecord} from '../publishing-requests/internal-test-plan.mjs';
import {hasCommercialReadiness} from '../commercial/readiness.mjs';
import {readProductionApproval,assertCurrentFinalProof} from './productionApproval.mjs';

const workflowSteps = Object.freeze({
  manuscript_review:{needs:[],department:'editorial',stage:'editorial_review'},
  editing:{needs:['manuscript_review'],department:'editorial',stage:'editorial_review'},
  proofreading:{needs:['editing'],department:'editorial',stage:'editorial_review'},
  interior_layout:{needs:['proofreading'],department:'design',stage:'design_in_progress'},
  cover_design:{needs:['manuscript_review'],department:'design',stage:'design_in_progress'},
  author_proof:{needs:['interior_layout','cover_design'],department:'design',stage:'author_review'},
  final_files:{needs:['author_proof'],department:'design',stage:'quality_control'},
  print_readiness:{needs:['final_files'],department:'production',stage:'quality_control'},
  publication_readiness:{needs:['final_files'],department:'production',stage:'quality_control'},
});
const kinds = Object.keys(workflowSteps);
const dueFrom = (at, days) => new Date(Date.parse(at) + days * 86_400_000).toISOString();
const missingEvidence = message => new BackendHttpError(409,'EVIDENCE_REQUIRED',message);
const invalid = message => new BackendHttpError(400,'INVALID_WORKFLOW_INPUT',message);

export function initializeWorkflow() {
  return Object.fromEntries(kinds.map(kind=>[kind,{state:'pending',at:null,fileId:null}]));
}

function stepCapability(step) {
  const department = workflowSteps[step].department;
  return department === 'design' ? 'design:manage_proofs' :
    department === 'editorial' ? 'manuscript:review' : 'publishing_request:assign';
}

function frontiers(milestones) {
  return kinds.filter(kind => ['pending','changes_requested'].includes(milestones[kind].state) &&
    workflowSteps[kind].needs.every(dep => milestones[dep].state === 'approved'));
}

function writeMilestoneTask(tx, project, kind, nowIso, {completed = false, waiting = false, due, priority} = {}) {
  const spec = workflowSteps[kind];
  const id = 'milestone-' + hashPayloadCanonical([project.id, kind]);
  tx.set('publishing_tasks/'+id,{
    id, projectId:project.id, authorId:project.authorId, sourceKind:'milestone', sourceId:kind,
    kind, department:spec.department,
    assignee:project.departmentAssignments?.[spec.department] ?? project.coordinatorUid ?? null,
    state:completed ? 'completed' : waiting ? 'awaiting_author' : 'pending',
    due:due ?? project.milestones[kind].due ?? dueFrom(nowIso, 5),
    priority:priority ?? project.milestones[kind].priority ?? (kind === 'author_proof' ? 'high' : 'normal'),
    updatedAt:nowIso,
  });
}

function record(tx, actor, project, action, at, metadata={}) {
  const eventId = hashPayloadCanonical([project.id,project.workflowRevision,action]);
  tx.create('automationEvents/'+eventId,{
    id:eventId,eventId,type:action,projectId:project.id,authorId:project.authorId,entityId:project.id,at,
    actor:actor.uid,autoApproveProhibited:true,
  });
  tx.create('publishing_notifications/'+eventId,{
    id:eventId,eventId,projectId:project.id,authorId:project.authorId,at,read:false,
    recipientUid:project.coordinatorUid ?? null,action,deliveryMode:'internal_record',
  });
  appendAuditEventInTransaction(tx,{
    collection:'publishing_operations_audit',entityType:'project',entityId:project.id,action,actor,occurredAt:at,
    metadata:{projectId:project.id,revision:project.workflowRevision,...metadata},
  });
}

function setProject(tx, project, actor, nowIso, action, metadata) {
  tx.set('projects/'+project.id,project);
  record(tx,actor,project,action,nowIso,metadata);
}

async function verifiedProjectAuthor(tx, authorId) {
  const [profile, mapping] = await Promise.all([
    tx.get('crm_authors/'+authorId).then(s=>s.data()),
    tx.get('author_identity_mappings/'+authorId).then(s=>s.data()),
  ]);
  if (!profile || mapping?.firebaseUidVerified !== true || !mapping.firebaseUid) denyAccess();
  const uid = documentId(mapping.firebaseUid);
  const [account, link] = await Promise.all([
    tx.get('author_accounts/'+uid).then(s=>s.data()),
    tx.get('author_uid_links/'+uid).then(s=>s.data()),
  ]);
  if (!account || account.authorId !== authorId || account.firebaseUid !== uid || link?.authorId !== authorId ||
      account.status !== 'active' || account.authorWorkspaceEligible !== true || !account.roles?.includes('author')) denyAccess();
  const projection = (await tx.get('approved_authors/'+authorId)).data();
  return {profile,account,uid,projection};
}

async function validStaff(tx, uid, roles) {
  const entry = (await tx.get('admins/'+documentId(uid))).data();
  if (!entry?.active || entry.revoked || entry.suspended || !roles.includes(entry.role)) {
    throw invalid('The assignee must be active staff in the selected department.');
  }
}

function newProjectState(project, milestones, nowIso, {stage, intervention} = {}) {
  const required = kinds.filter(kind=>milestones[kind].state !== 'not_required');
  return {
    ...project, milestones, workflowRevision:(project.workflowRevision ?? 0) + 1,
    workflowUpdatedAt:nowIso, stage:stage ?? project.stage, needsIntervention:intervention ?? project.needsIntervention ?? false,
    progress:Math.round(100 * required.filter(kind=>milestones[kind].state === 'approved').length / required.length),
  };
}

async function approvedFile(tx, project, id, category) {
  const file = (await tx.get('private_publishing_files/'+documentId(id))).data();
  if (!file || file.projectId !== project.id || file.authorId !== project.authorId ||
      file.category !== category || file.status !== 'approved' || !file.sha256) {
    throw missingEvidence('Select a cleared private file for this project.');
  }
  return file;
}

// A test settlement is evidence only for the isolated PPMS checklist. Never
// treat it as a commercial receipt, invoice, payout or store release.
async function verifiedTestProduction(tx, project, evidence, options) {
  const env = options.env ?? process.env;
  const contract = evidence.contract;
  if (!isInternalTestEnvironmentAllowed(env, options) ||
      !(env.ASTRALINK_BACKEND_MODE === 'emulator' || env.ASTRALINK_STAGING_ENV === 'staging' ||
        ['test','development','emulator','staging'].includes(options.environment)) ||
      project.plan?.planId !== INTERNAL_TEST_PLAN_ID || project.plan.source !== 'zero_due_test_settlement' ||
      project.financeAgreementId !== contract.id || contract.payment !== 'zero_due_test' ||
      contract.paymentSource !== 'internal_zero_due_test' || contract.amountMinor !== 0 || contract.currency !== 'INR' ||
      ![contract,evidence,project].every(row => row.isInternalTestRecord === true && row.excludeFromCommercialReporting === true) ||
      project.testEnvironmentOnly !== true || !/^ZDS-[a-f0-9]{28}$/.test(project.zeroDueTestSettlementId)) return false;

  const [config, binding, plan, receipt] = await Promise.all([
    tx.get(INTERNAL_TEST_PLAN_CONFIG_PATH).then(s => s.data()),
    financeContract(tx.get, project),
    tx.get('project_payment_plans/'+project.id).then(s => s.data()),
    tx.get('zero_due_test_settlements/'+project.zeroDueTestSettlementId).then(s => s.data()),
  ]);
  if (config?.enabled === false || binding?.payment !== 'zero_due_test' ||
      binding.id !== contract.id || binding.revision !== contract.revision ||
      binding.archiveId !== contract.archiveId || binding.testEnvironmentOnly !== true ||
      ![plan,receipt].every(row => row?.paymentEnvironment === 'internal_test' &&
        row.isInternalTestRecord === true && row.testEnvironmentOnly === true && row.excludeFromCommercialReporting === true &&
        row.settlementType === 'zero_due_test' && row.currency === 'INR' && row.projectId === project.id &&
        row.authorId === project.authorId && row.agreementId === contract.id && row.agreementRevision === contract.revision)) return false;
  return plan.id === project.id && plan.status === 'settled' && plan.reconciliationStatus === 'balanced' &&
    plan.agreedTotalPaise === 0 && plan.outstandingPaise === 0 && plan.gatewayPaidPaise === 0 && plan.paidPaise === 0 &&
    receipt.id === project.zeroDueTestSettlementId && receipt.bookId === project.bookId && receipt.archiveId === contract.archiveId &&
    receipt.amountPaise === 0 && receipt.planId === INTERNAL_TEST_PLAN_ID && receipt.gatewayCalled === false && receipt.gstInvoiceIssued === false;
}

export async function checkReadiness(tx, project, kind, internalTestPlan = {}) {
  const evidence = (await tx.get('ppms_trusted_completion_evidence/'+project.id)).data();
  const contract = evidence?.contract;
  if (!contract || contract.executed !== true || contract.projectId !== project.id ||
      contract.authorId !== project.authorId || contract.bookId !== project.bookId) {
    throw missingEvidence('An executed, trusted project contract is required.');
  }
  const scope = kind === 'print_readiness' ? 'print' : 'publish';
  if (!Array.isArray(contract.editions) || !contract.editions.some(edition=>edition?.[scope] === true)) throw missingEvidence('The agreement does not authorize this milestone.');
  const test = [project,evidence,contract].some(isInternalTestRecord) || contract.payment === 'zero_due_test';
  const ready = test ? await verifiedTestProduction(tx, project, evidence, internalTestPlan)
    : await hasCommercialReadiness(tx.get,project.id,evidence);
  if (!ready) {
    throw missingEvidence('Trusted payment evidence is required for this milestone.');
  }
  return {
    print_readiness:contract.editions.some(edition=>edition?.print === true),
    publication_readiness:contract.editions.some(edition=>edition?.publish === true),
  };
}

export function authorMilestones(project) {
  return kinds.flatMap(kind=>{
    const step = project.milestones?.[kind];
    if (!step) return [];
    return [{id:kind,state:step.state,at:step.at ?? null,
      fileId:(kind === 'author_proof' && ['awaiting_author','approved','changes_requested'].includes(step.state) ||
        ['interior_layout','cover_design'].includes(kind) && step.state === 'approved') ? step.fileId ?? null : null,
      feedback:kind === 'author_proof' ? step.authorFeedback ?? '' : '',
      actionRequired:kind === 'author_proof' && step.state === 'awaiting_author'}];
  });
}

export function createProjectWorkflow({db, internalTestPlan = {}, clock = () => new Date()}) {
  const now = () => new Date(clock()).toISOString();
  const staffManager = actor => {
    staffOnly(actor);
    assertAuthorized(actor, 'publishing_request:assign');
  };

  async function createProject(actor, input, idempotencyKey) {
    staffManager(actor);
    const authorId = documentId(input.authorId);
    const title = boundedText(input.title, 180, true);
    const plan = input.plan;
    if (!['Orbit','Galaxy','Infinity','Elite'].includes(plan)) throw invalid('Choose a PPMS plan.');
    // A manually registered published edition is private royalty metadata only.
    // It grants no publication, payment, workflow approval or account privileges.
    const publication = input.manualPublication;
    let manualPublication;
    if (publication !== undefined) {
      if (!publication || !['paperback','ebook','both'].includes(publication.format) || input.target) {
        throw invalid('Choose the published format without a completion target.');
      }
      manualPublication = {format:publication.format,language:boundedText(publication.language,60,true)};
    }
    const target = boundedText(input.target, 10);
    if (target && (!/^\d{4}-\d{2}-\d{2}$/.test(target) || !Number.isFinite(Date.parse(target)) ||
        new Date(target).toISOString().slice(0,10) !== target)) throw invalid('Choose a valid target date.');
    const id = 'PROJ-'+randomUUID();
    const bookId = 'BOOK-'+randomUUID();
    const nowIso = now();
    return db.runTransaction(async tx => {
      // A legacy ledger book must never expand a publishing workspace.
      const legacy = manualPublication && input.royaltyOnly===true;
      if (legacy) {
        assertAuthorized(actor,'finance:manage');
        const grant=(await tx.get('royalty_access/'+authorId)).data();
        if (!grant?.active || grant.authorId!==authorId ||
            (!(await tx.get('authors/'+authorId)).exists && !(await tx.get('crm_authors/'+authorId)).exists)) denyAccess();
      }
      const binding = legacy ? null : await verifiedProjectAuthor(tx,authorId);
      const {result} = await executeIdempotentInTransaction({
        tx,scope:'project:create:'+authorId,idempotencyKey,actorUid:actor.uid,nowIso,
        payloadHash:hashPayloadCanonical({authorId,title,plan,target,...(manualPublication ? {manualPublication, ...(legacy ? {royaltyOnly:true} : {})} : {})}),
        execute:async()=>{
          if ((binding?.account.authorizedProjectIds?.length ?? 0) >= 200) throw invalid('The author has reached the project entitlement limit.');
          const project = {
            id,authorId,bookId,title, target, state:'active', stage:'initiated', publishedDemo:false,
            plan:{name:plan,capturedAt:nowIso,source:'authorized_activation'},
            versions:[],tasks:[],proofs:[],events:[],finalManuscriptId:null,
            ...(manualPublication ? {manualPublication:true} : {}),
            editions:manualPublication ? (manualPublication.format==='both'?['paperback','ebook']:[manualPublication.format])
              .map((format,index)=>({id:id+'-E0'+(index+1),format,language:manualPublication.language,isbnStatus:'not_recorded'})) : [],
            milestones:initializeWorkflow(),workflowRevision:1,workflowUpdatedAt:nowIso, progress:0,
            coordinatorUid:actor.uid,staffUids:[actor.uid],departmentAssignments:{},needsIntervention:false,
            createdAt:nowIso,updatedAt:nowIso,updatedByUid:actor.uid,
          };
          tx.create('projects/'+id,project);
          if (!binding) {
            record(tx,actor,project,'project.created',nowIso);
            return project;
          }
          const {profile,account,uid,projection}=binding;
          if (projection) tx.set('approved_authors/'+authorId,{...projection,
            authorizedProjectIds:[...(account.authorizedProjectIds ?? []),id],updatedAt:nowIso,updatedByUid:actor.uid});
          tx.set('author_accounts/'+uid,{...account,authorizedProjectIds:[...(account.authorizedProjectIds ?? []),id],
            revision:(account.revision ?? 1)+1,updatedAt:nowIso,updatedByUid:actor.uid});
          tx.set('crm_authors/'+authorId,{...profile,linkedProjectIds:[...new Set([...(profile.linkedProjectIds ?? []),id])],
            revision:(profile.revision ?? 1)+1,updatedAt:nowIso,updatedByUid:actor.uid});
          record(tx,actor,project,'project.created',nowIso);
          return project;
        },
      });
      return result;
    });
  }

  async function update(actor, projectId, action, input, idempotencyKey) {
    const nowIso = now();
    const kind = input.milestone;
    if (action !== 'assign' && (typeof kind !== 'string' || !Object.hasOwn(workflowSteps, kind))) throw invalid('Choose a valid milestone.');
    const capability = action === 'assign' ? 'publishing_request:assign' : stepCapability(kind);
    if (action === 'assign') staffManager(actor);
    if (actor.role === 'author' && (action !== 'advance' || kind !== 'author_proof')) denyAccess();
    return db.runTransaction(async tx => {
      const project = await projectScope(tx.get,actor,projectId,capability);
      if (project.state !== 'active' || project.publishedDemo) denyAccess();
      const {result} = await executeIdempotentInTransaction({
        tx,scope:'project:'+project.id+':'+action,idempotencyKey,actorUid:actor.uid,nowIso,
        payloadHash:hashPayloadCanonical(input),
        execute:async()=>{
          assertExpectedRevision(project.workflowRevision ?? 1,input.expectedRevision,'Project workflow');
          const milestones = {...initializeWorkflow(),...project.milestones};
          if (action === 'assign') {
            const coordinatorUid = documentId(input.coordinatorUid);
            await validStaff(tx,coordinatorUid,['owner_super_admin','admin','publishing_ops']);
            const departmentAssignments = {};
            const byDepartment = {editorial:['owner_super_admin','admin','publishing_ops','editorial'],
              design:['owner_super_admin','admin','design'],production:['owner_super_admin','admin','publishing_ops']};
            for (const department of Object.keys(byDepartment)) {
              const uid = input.departmentAssignments?.[department];
              if (!uid) continue;
              await validStaff(tx,uid,byDepartment[department]);
              departmentAssignments[department]=uid;
            }
            const next = newProjectState({...project,coordinatorUid,departmentAssignments,
              staffUids:[...new Set([coordinatorUid,...Object.values(departmentAssignments)])]},milestones,nowIso);
            for (const step of frontiers(milestones).filter(step=>step!=='manuscript_review')) writeMilestoneTask(tx,next,step,nowIso);
            if (milestones.author_proof.state === 'awaiting_author') writeMilestoneTask(tx,next,'author_proof',nowIso,{waiting:true});
            setProject(tx,next,actor,nowIso,'project.assigned');
            return next;
          }

          const step = milestones[kind];
          const proofAuthor = actor.role === 'author';
          const productionApproval = action === 'advance' && ['author_proof','final_files','print_readiness','publication_readiness'].includes(kind)
            ? await readProductionApproval(tx.get,project) : null;
          const changedProductionProof = Boolean(productionApproval && step.productionSource !== productionApproval.source);
          const useProductionPrerequisites = Boolean(productionApproval && kind === 'author_proof');
          if (kind === 'manuscript_review' || (!useProductionPrerequisites && !workflowSteps[kind].needs.every(dep=>milestones[dep].state === 'approved'))) {
            throw missingEvidence('Complete the prerequisite milestones first.');
          }
          if (action === 'schedule') {
            if (['approved','not_required'].includes(step.state)) throw invalid('This milestone is closed.');
            const due = boundedText(input.due,32,true);
            if (!/T/.test(due) || !Number.isFinite(Date.parse(due)) || !['high','normal'].includes(input.priority)) throw invalid('Set a due date and priority.');
            const next = newProjectState(project,{...milestones,[kind]:{...step,due:new Date(due).toISOString(),priority:input.priority}},nowIso);
            writeMilestoneTask(tx,next,kind,nowIso,{waiting:step.state==='awaiting_author'});
            setProject(tx,next,actor,nowIso,'milestone.scheduled',{kind});
            return next;
          }
          const decision = input.decision;
          let file = null;
          let readiness = null;
          if (kind === 'author_proof') {
            if (proofAuthor) {
              if (step.state !== 'awaiting_author' || !['approved','changes_requested'].includes(decision) || input.fileId !== step.fileId || changedProductionProof) throw missingEvidence('Only the current requested proof can be decided.');
            } else {
              if (decision !== 'awaiting_author' || (!['pending','changes_requested'].includes(step.state) && !changedProductionProof)) throw missingEvidence('Only the author can decide a requested proof.');
              file = await approvedFile(tx,project,input.fileId,'proof');
              if ((step.state==='changes_requested'||changedProductionProof) && file.id===step.fileId) throw missingEvidence('Attach a revised proof.');
            }
          } else {
            if (step.state === 'not_required') throw missingEvidence('The agreement does not authorize this milestone.');
            if (step.state !== 'pending' || decision !== 'approved') throw invalid('Use an explicit approval for a pending milestone.');
            if (['interior_layout','cover_design'].includes(kind)) file = await approvedFile(tx,project,input.fileId,'design');
            if (['final_files','print_readiness','publication_readiness'].includes(kind)) assertCurrentFinalProof(project,productionApproval);
            if (kind === 'final_files') file = await approvedFile(tx,project,input.fileId,'production');
            if (['print_readiness','publication_readiness'].includes(kind)) readiness = await checkReadiness(tx,project,kind,internalTestPlan);
          }
          const feedback = proofAuthor ? boundedText(input.authorFeedback,4000,decision==='changes_requested') : '';
          const changed = {...milestones,[kind]:{...step,state:decision,fileId:file?.id ?? step.fileId,at:nowIso,
            authorFeedback:feedback,reviewedByUid:actor.uid,
            ...(kind==='author_proof'&&productionApproval?{productionSource:productionApproval.source}:{})}};
          const resetFinalSteps = kind==='author_proof' && !proofAuthor && changedProductionProof
            ? ['final_files','print_readiness','publication_readiness'] : [];
          for (const id of resetFinalSteps) changed[id]={...initializeWorkflow()[id]};
          const omitted = Object.keys(readiness ?? {}).filter(candidate=>!readiness[candidate] &&
            changed[candidate].state === 'pending');
          for (const candidate of omitted) {
            changed[candidate] = {...changed[candidate],state:'not_required',at:nowIso};
          }
          const next = newProjectState(project,changed,nowIso,{stage:workflowSteps[kind].stage,
            ...(kind==='author_proof' ? {intervention:decision==='changes_requested'} : {}),
          });
          if (['author_proof','interior_layout','cover_design'].includes(kind) && file) tx.set('private_publishing_files/'+file.id,{...file,sharedWithAuthor:true,revision:file.revision+1});
          writeMilestoneTask(tx,next,kind,nowIso,{completed:decision==='approved',waiting:decision==='awaiting_author'});
          for(const id of resetFinalSteps) writeMilestoneTask(tx,next,id,nowIso,{completed:true});
          for (const candidate of omitted) writeMilestoneTask(tx,next,candidate,nowIso,{completed:true});
          const newFrontiers=frontiers(changed).filter(candidate=>!frontiers(milestones).includes(candidate));
          for (const candidate of newFrontiers.filter(candidate=>candidate!==kind)) writeMilestoneTask(tx,next,candidate,nowIso);
          setProject(tx,next,actor,nowIso,'milestone.'+decision,{kind});
          if (kind === 'author_proof') {
            const eventType = proofAuthor ? (decision === 'approved' ? 'final_book_approved' : 'final_book_changes_requested') : 'final_book_ready_for_review';
            const noticeId = 'final-proof-' + hashPayloadCanonical([project.id,next.workflowRevision,eventType]);
            tx.create('publishing_notifications/'+noticeId,{
              id:noticeId,dedupeKey:noticeId,eventType,recipientRole:proofAuthor?'admin':'author',
              recipientAuthorId:project.authorId,authorId:project.authorId,projectId:project.id,
              bookTitle:project.title,targetStage:'final-approval',targetItemId:changed.author_proof.fileId,
              title:proofAuthor?(decision==='approved'?'Final book approved':'Final book changes requested'):'Final book ready for your review',
              message:proofAuthor?(decision==='approved'?'The author approved the final book.':feedback):'Your complete book PDF is ready to review.',
              read:false,readAt:null,createdAt:nowIso,
            });
          }
          return proofAuthor ? {id:project.id,workflowRevision:next.workflowRevision,milestones:authorMilestones(next)} : next;
        },
      });
      return result;
    });
  }

  async function onApproved(tx, {project, record:submission, actor, nowIso}) {
    if (submission.kind !== 'manuscript') return;
    const milestones = project.milestones ?? initializeWorkflow();
    const reset = milestones.manuscript_review.state === 'approved';
    const base = reset ? initializeWorkflow() : milestones;
    const version = {id:submission.id,kind:'manuscript',editionId:null,number:submission.versionNumber,
      name:submission.payload.fileName,at:submission.submittedAt};
    const next = newProjectState({...project,versions:[...(project.versions ?? []),version],
      finalManuscriptId:version.id},
      {...base,manuscript_review:{...base.manuscript_review,state:'approved',at:nowIso,
        fileId:submission.payload.fileId,reviewedByUid:actor.uid}},nowIso,{stage:'editorial_review',intervention:false});
    if (reset) {
      for (const kind of kinds.filter(kind=>kind!=='manuscript_review' && !frontiers(next.milestones).includes(kind))) {
        writeMilestoneTask(tx,next,kind,nowIso,{completed:true});
      }
    }
    for (const kind of frontiers(next.milestones)) writeMilestoneTask(tx,next,kind,nowIso);
    setProject(tx,next,actor,nowIso,'project.manuscript_selected',{versionId:version.id});
  }

  async function history(actor, projectId, page) {
    staffOnly(actor);
    const capability=hasCapability(actor,'manuscript:review') ? 'manuscript:review' : 'design:manage_proofs';
    const project=await projectScope(db.getDoc,actor,projectId,capability);
    const row = page.after && (await db.getDoc('automationEvents/'+page.after[0])).data();
    if (page.after && row?.projectId !== project.id) throw invalid('Invalid history cursor.');
    const result = await db.query('automationEvents',{filters:{projectId:project.id},limit:page.limit+1,
      sort:'at',direction:'desc',after:row ? [row.at,row.id] : null});
    const items = result.slice(0,page.limit);
    return {items,nextCursor:result.length>page.limit ? items.at(-1).id : null};
  }

  return {createProject,update,onApproved,history};
}
