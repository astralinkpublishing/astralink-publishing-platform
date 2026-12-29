import {randomUUID} from 'node:crypto';
import {BackendHttpError} from '../foundation/auth.mjs';
import {appendAuditEventInTransaction, assertExpectedRevision, executeIdempotentInTransaction, hashPayloadCanonical} from '../foundation/transactions.mjs';
import {boundedText, denyAccess, documentId, projectScope, readPage, staffOnly} from './access.mjs';
import {externalHttpsLink} from './file-validation.mjs';

const collection = 'author_submissions';
const submissionKinds = new Set(['manuscript','cover_brief','profile_update','author_correction']);

const capabilities = {cover_brief:'design:manage_proofs'};
const invalid = message => new BackendHttpError(400, 'INVALID_SUBMISSION', message);
const invalidTransition = () => new BackendHttpError(409, 'INVALID_SUBMISSION_TRANSITION', 'This action is unavailable at the current review stage.');

function validateKind(kind) {
  if (!submissionKinds.has(kind)) throw invalid('Choose a supported submission type.');
}

const coverFields = ['conceptDescription','preferredStyle','preferredColors','typographyPreferences',
  'coverTitleRequirement','coverSubtitleRequirement','frontCoverInstructions','backCoverInstructions','additionalInstructions'];

function normalizePayload(kind, input) {
  const ids = input.supportingFileIds ?? [];
  const links = input.externalLinks ?? [];
  if (!Array.isArray(ids) || ids.length > 8 || !Array.isArray(links) || links.length > 8) throw invalid('Use up to eight supporting files and eight links.');
  const body = {
    submissionNotes:boundedText(input.submissionNotes, 4000),
    supportingFileIds:[...new Set(ids.map(documentId))],
    externalLinks:[...new Set(links.map(externalHttpsLink))],
  };
  if (kind === 'manuscript') {
    const fileId = input.fileId ? documentId(input.fileId) : null;
    const externalUrl = input.externalUrl ? externalHttpsLink(input.externalUrl) : null;
    if (Boolean(fileId) === Boolean(externalUrl)) throw invalid('Provide either a private manuscript upload or an external HTTPS link.');
    const rawExternalName = externalUrl
      ? boundedText(input.fileName || 'Google-Drive-Manuscript.docx', 180, true)
      : null;
    const fileName = externalUrl && !rawExternalName.includes('.')
      ? `${rawExternalName}.docx`
      : rawExternalName;
    const format = fileName?.split('.').at(-1).toLowerCase() ?? null;
    if (externalUrl && (!fileName.includes('.') || !['docx','doc','pdf','txt'].includes(format))) {
      throw invalid('Name the manuscript with its DOCX, DOC, PDF or TXT extension.');
    }
    return {...body, fileId, externalUrl, fileName, format, method:fileId ? 'direct_upload' : 'external_link'};
  }
  if (kind === 'cover_brief') {
    return {...body, ...Object.fromEntries(coverFields.map(field =>
      [field,boundedText(input[field], 4000, field === 'conceptDescription')]))};
  }
  if (kind === 'profile_update') {
    const photoAction = input.photoAction ?? 'keep_existing';
    if (!['keep_existing','upload_replacement','remove_photo'].includes(photoAction) ||
        (photoAction === 'upload_replacement') !== Boolean(input.photoFileId)) throw invalid('Choose a valid photo action.');
    return {...body, proposedPenName:boundedText(input.proposedPenName, 180),
      proposedBio:boundedText(input.proposedBio, 12000, true), proposedPublicIntro:boundedText(input.proposedPublicIntro, 4000),
      proposedShowOnOurAuthors:input.proposedShowOnOurAuthors === true,
      photoAction, photoFileId:input.photoFileId ? documentId(input.photoFileId) : null};
  }
  return {...body, correctionText:boundedText(input.correctionText, 12000, true)};
}

export function authorSubmission(record) {
  const {id, kind, authorId, projectId, versionNumber, previousVersionId, workflowStatus, revision,
    submittedAt, approvedAt, authorFeedback, rejectionReason} = record;
  return {id, kind, authorId, projectId, versionNumber, previousVersionId, workflowStatus, revision,
    submittedAt, approvedAt, authorFeedback, rejectionReason, ...Object.fromEntries([
      'submissionNotes','supportingFileIds','externalLinks','fileId','externalUrl','fileName','format','method','sizeBytes',
      'storageState','externalLinkStatus','proposedPenName','proposedBio','proposedPublicIntro','proposedShowOnOurAuthors',
      'photoAction','photoFileId','correctionText',...coverFields,
    ].filter(key=>Object.hasOwn(record.payload ?? {},key)).map(key=>[key,record.payload[key]]))};
}

async function checkFiles(read, project, kind, payload, {uploaderUid, requireApproved = false} = {}) {
  const references = [
    ...payload.supportingFileIds.map(id => [id, kind === 'cover_brief' ? ['supporting_document','cover_reference'] : ['supporting_document']]),
    ...(payload.fileId ? [[payload.fileId,['manuscript']]] : []),
    ...(payload.photoFileId ? [[payload.photoFileId,['profile_photo']]] : []),
  ];
  const files = await Promise.all(references.map(([id]) => read('private_publishing_files/' + id).then(s=>s.data())));
  files.forEach((file, index) => {
    if (!file || file.authorId !== project.authorId || file.projectId !== project.id ||
        (uploaderUid && file.uploaderUid !== uploaderUid) || !references[index][1].includes(file.category)) denyAccess();
    if (!(requireApproved ? ['approved'] : ['quarantined','approved']).includes(file.status)) {
      throw new BackendHttpError(409, 'FILE_NOT_READY', 'A referenced file must be uploaded and cleared for this action.');
    }
  });
  return files.find(file => file.id === payload.fileId);
}

const staffTransitions = {
  pending_review:['under_review','rejected'],
  resubmitted:['under_review','rejected'],
  under_review:['corrections_requested','approved','rejected'],
};

export function createSubmissionService({db, clock = () => new Date(), onApproved = null}) {
  function writeEvent(tx, actor, record, action, nowIso, idempotencyKey) {
    const eventId = hashPayloadCanonical([record.kind, record.id, record.revision, action]);
    tx.create('automationEvents/' + eventId, {
      id:eventId, eventId, type:action, projectId:record.projectId, authorId:record.authorId,
      entityId:record.id, at:nowIso, actor:actor.uid, reviewerUid:record.reviewerUid, autoApproveProhibited:true,
    });
    tx.create('publishing_notifications/' + eventId, {
      id:eventId,eventId,projectId:record.projectId,authorId:record.authorId,at:nowIso,read:false,
      recipientUid:record.reviewerUid,action,deliveryMode:'internal_record',
    });
    appendAuditEventInTransaction(tx, {
      collection:'publishing_operations_audit', entityType:record.kind, entityId:record.id,
      actor, action, occurredAt:nowIso, idempotencyKey,
      metadata:{projectId:record.projectId, version:record.versionNumber, status:record.workflowStatus},
    });
  }

  function writeReviewTask(tx, record, nowIso, existing) {
    const id = 'submission-' + record.streamId;
    const status = record.workflowStatus;
    const state = ['approved','rejected'].includes(status) ? 'completed' :
      status === 'corrections_requested' ? 'awaiting_author' : status === 'under_review' ? 'in_progress' : 'pending';
    const next = {
      id, projectId:record.projectId, authorId:record.authorId,
      kind:record.kind === 'cover_brief' ? 'cover_design' : 'editorial_review',
      department:record.kind === 'cover_brief' ? 'design' : 'editorial',
      assignee:record.reviewerUid, due:existing?.due ?? new Date(Date.parse(nowIso) + 3 * 86_400_000).toISOString(),
      state, priority:record.kind === 'manuscript' ? 'high' : 'normal',
      sourceKind:record.kind, sourceId:record.id, versionId:record.id, updatedAt:nowIso,
    };
    tx.set('publishing_tasks/' + id, next);
  }

  async function submit(actor, projectId, kind, input, idempotencyKey) {
    validateKind(kind);
    const payload = normalizePayload(kind, input);
    const nowIso = new Date(clock()).toISOString();
    const id = randomUUID();
    return db.runTransaction(async tx => {
      const project = await projectScope(tx.get, actor, projectId, capabilities[kind]);
      if (project.state && project.state !== 'active') throw invalidTransition();
      const {result} = await executeIdempotentInTransaction({
        tx, scope:'submission:' + project.id + ':' + kind, idempotencyKey, actorUid:actor.uid, nowIso,
        payloadHash:hashPayloadCanonical({payload, previousVersionId:input.previousVersionId ?? null,
          expectedRevision:input.expectedRevision ?? null}),
        execute:async () => {
          const streamId = hashPayloadCanonical([project.id, project.authorId, kind]);
          const headPath = 'submission_heads/' + streamId;
          const head = (await tx.get(headPath)).data();
          const previous = head && (await tx.get(collection + '/' + head.fileId)).data();
          if (previous) {
            if (input.previousVersionId !== previous.id ||
                !['corrections_requested','approved','rejected'].includes(previous.workflowStatus)) throw invalidTransition();
            assertExpectedRevision(previous.revision, input.expectedRevision, 'Previous submission');
          } else if (input.previousVersionId) throw invalidTransition();
          const file = await checkFiles(tx.get, project, kind, payload, {uploaderUid:actor.role === 'author' ? actor.uid : null});
          const versionNumber = (previous?.versionNumber ?? 0) + 1;
          const workflowStatus = previous?.workflowStatus === 'corrections_requested' ? 'resubmitted' : 'pending_review';
          const data = file ? {...payload, fileName:file.name, format:file.format, sizeBytes:file.size,
            storageState:'backend_verified_storage', externalLinkStatus:'unchecked'} :
            payload.externalUrl ? {...payload, sizeBytes:null, storageState:'external_https_reference', externalLinkStatus:'unchecked'} : payload;
          const record = {
            ...data, payload:data, kind, id, streamId, projectId, authorId:project.authorId, previousVersionId:previous?.id ?? null,
            submittedAt:nowIso, updatedAt:nowIso, submittedBy:actor.role === 'author' ? 'author' : 'editorial_team',
            versionNumber, version:versionNumber, isRevision:versionNumber > 1, workflowStatus,
            reviewStatus:'submitted', status:'pending_review', reviewerUid:previous?.reviewerUid ?? project.departmentAssignments?.[kind==='cover_brief'?'design':'editorial'] ?? project.coordinatorUid ?? null,
            revision:1, authorFeedback:'', rejectionReason:null, internalNotes:'', approvedAt:null,
          };
          tx.create(collection + '/' + id, record);
          tx.set(headPath, {fileId:id, approvedVersionId:head?.approvedVersionId ?? null});
          writeReviewTask(tx, record, nowIso);
          writeEvent(tx, actor, record, versionNumber === 1 ? kind + '_submitted' : kind + '_resubmitted', nowIso, idempotencyKey);
          if (workflowStatus === 'pending_review') writeEvent(tx, actor, record, kind + '_pending_review', nowIso, idempotencyKey);
          return authorSubmission(record);
        },
      });
      return result;
    });
  }

  async function review(actor, projectId, kind, id, input, idempotencyKey) {
    staffOnly(actor);
    validateKind(kind);
    const status = input.status;
    const feedback = boundedText(input.authorFeedback, 4000, ['corrections_requested','rejected'].includes(status));
    const notes = boundedText(input.internalNotes, 6000);
    const newReviewerUid = input.reviewerUid ? documentId(input.reviewerUid) : null;
    const externalLinkVerified = input.externalLinkVerified === true;
    const assigning = status === 'assign_reviewer';
    const nowIso = new Date(clock()).toISOString();
    return db.runTransaction(async tx => {
      const project = await projectScope(tx.get, actor, projectId, capabilities[kind]);
      const {result} = await executeIdempotentInTransaction({
        tx, scope:'submission:review:' + documentId(id), idempotencyKey, actorUid:actor.uid, nowIso,
        payloadHash:hashPayloadCanonical({status, feedback, notes, newReviewerUid, externalLinkVerified, revision:input.expectedRevision}),
        execute:async () => {
          const path = collection + '/' + id;
          const current = (await tx.get(path)).data();
          if (!current || current.projectId !== project.id || current.authorId !== project.authorId || current.kind !== kind) denyAccess();
          const headPath = 'submission_heads/' + current.streamId;
          const [head, task] = await Promise.all([
            tx.get(headPath).then(s=>s.data()),
            tx.get('publishing_tasks/submission-' + current.streamId).then(s=>s.data()),
          ]);
          assertExpectedRevision(current.revision, input.expectedRevision, 'Submission');
          if (head?.fileId !== id || !staffTransitions[current.workflowStatus] ||
              (assigning ? !newReviewerUid : !staffTransitions[current.workflowStatus].includes(status))) throw invalidTransition();
          if (newReviewerUid) {
            const reviewer = (await tx.get('admins/' + newReviewerUid)).data();
            const roles = kind === 'cover_brief' ? ['owner_super_admin','admin','design'] :
              ['owner_super_admin','admin','publishing_ops','editorial'];
            if (reviewer?.active !== true || reviewer.suspended || reviewer.revoked || !roles.includes(reviewer.role)) throw invalid('Reviewer must be active staff with the relevant capability.');
            if (['editorial','design'].includes(reviewer.role) && !project.staffUids?.includes(newReviewerUid)) {
              throw invalid('Assign the reviewer to the project team first.');
            }
            if (!['owner_super_admin','admin','publishing_ops'].includes(actor.role) && newReviewerUid !== actor.uid) denyAccess();
          }
          if (!['owner_super_admin','admin','publishing_ops'].includes(actor.role) &&
              current.reviewerUid && current.reviewerUid !== actor.uid) denyAccess();
          let selectedFile;
          if (status === 'approved') {
            selectedFile = await checkFiles(tx.get, project, kind, current.payload, {requireApproved:true});
            if ((current.payload.externalUrl || current.payload.externalLinks.length) && !externalLinkVerified) {
              throw invalid('Verify external links manually before approving.');
            }
          }
          const record = assigning ? {...current,reviewerUid:newReviewerUid,revision:current.revision+1,updatedAt:nowIso} :
            {...current, workflowStatus:status, status, revision:current.revision + 1,
            reviewStatus:status === 'under_review' ? 'in_review' : status === 'corrections_requested' ? 'revision_requested' : status,
            reviewerUid:newReviewerUid ?? current.reviewerUid ?? actor.uid, authorFeedback:feedback || current.authorFeedback,
            rejectionReason:status === 'rejected' ? feedback : null, internalNotes:notes || current.internalNotes,
            approvedAt:status === 'approved' ? nowIso : null, approvedBy:status === 'approved' ? actor.uid : null, updatedAt:nowIso,
          };
          // Allow integration code to read workflow prerequisites before the first transaction write.
          if (status === 'approved' && onApproved) await onApproved(tx, {project, record, actor, nowIso});
          if (status === 'approved') {
            tx.set(headPath, {...head, approvedVersionId:id});
            if (selectedFile && !selectedFile.sharedWithAuthor) tx.set('private_publishing_files/'+selectedFile.id,
              {...selectedFile,sharedWithAuthor:true,revision:selectedFile.revision+1});
          }
          if (status === 'corrections_requested') tx.set('projects/'+project.id,{...project,needsIntervention:true});
          tx.set(path, record);
          writeReviewTask(tx, record, nowIso, task);
          writeEvent(tx, actor, record, kind + '_' + status, nowIso, idempotencyKey);
          return record;
        },
      });
      return result;
    });
  }

  async function list(actor, projectId, kind, page) {
    validateKind(kind);
    const project = await projectScope(db.getDoc, actor, projectId, capabilities[kind]);
    const streamId = hashPayloadCanonical([project.id,project.authorId,kind]);
    const [result, head] = await Promise.all([
      readPage(db,collection,{projectId:project.id,authorId:project.authorId,kind},page),
      db.getDoc('submission_heads/'+streamId).then(s=>s.data()),
    ]);
    const latest = head?.fileId ? (await db.getDoc(collection+'/'+documentId(head.fileId))).data() : null;
    const owned = latest?.projectId === project.id && latest.authorId === project.authorId && latest.kind === kind;
    const projectRecord = actor.role === 'author' ? authorSubmission : record=>record;
    return {...result,items:result.items.map(projectRecord), latest:owned ? projectRecord(latest) : null,
      approvedVersionId:head?.approvedVersionId ?? null};
  }

  return {submit, review, list};
}
