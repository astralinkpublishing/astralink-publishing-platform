import {authorMilestones} from '../ppms/workflow.mjs';

export function fields(record, allowed) {
  return Object.fromEntries(allowed.filter(key=>Object.hasOwn(record ?? {},key)).map(key=>[key,record[key]]));
}

const rows = (records, allowed) => (Array.isArray(records) ? records : [])
  .filter(record=>record && typeof record === 'object').map(record=>fields(record,allowed));

export function projectForAuthor(project) {
  const milestones = authorMilestones(project);
  return {
    ...fields(project,['id','authorId','bookId','title','target','stage','state','publishedDemo','manualPublication','publishedAt','finalManuscriptId','workflowRevision','progress','isInternalTestRecord']),
    plan:fields(project.plan,['planId','name','capturedAt','source']),
    versions:rows(project.versions?.filter(version=>version.kind==='manuscript'),['id','kind','editionId','number','name','at']),
    tasks:[],events:[],proofs:[],
    editions:rows(project.editions,['id','format','language','isbnStatus']),
    milestones,
    actionRequired:milestones.filter(step=>step.actionRequired).map(step=>step.id),
  };
}

// Author-facing progress only. Staff production gates still read the original workflow.
export async function projectWithCoverProgress(db, project) {
  const view = projectForAuthor(project);
  const step = view.milestones.find(item => item.id === 'cover_design');
  if (step?.state !== 'pending') return view;

  const state = (await db.getDoc('book_production_states/' + project.id)).data();
  if (!state || state.projectId !== project.id || state.authorId !== project.authorId) return view;
  const cover = state.cover;
  const sample = cover?.samples?.[cover.approvedSlot];
  if (cover?.approvalStatus === 'approved' && sample?.fileId &&
      sample.fileId === cover.approvedFileId && Number.isSafeInteger(sample.version) &&
      sample.version > 0 && sample.version === cover.approvedVersion) {
    step.state = 'approved';
    step.at = cover.respondedAt ?? null;
  }
  return view;
}

export function agreementForAuthor(agreement) {
  const snapshot = fields(agreement.snapshot,['title','plan','scope','revision','capturedAt']);
  if (agreement.snapshot?.terms) snapshot.terms = fields(agreement.snapshot.terms,
    ['templateName','royaltyPrintPct','royaltyEbookPct','authorCopiesIncluded','rightsType','territory','termYears','deliverables','specialClauses']);
  return {
    ...fields(agreement,['id','projectId','authorId','bookId','status','allowAuthorPlanSelection','planPrice','royaltyRateLabel',
      'paymentScheduleNote','authorSuggestedPoints','approvedAddendumPoints','linkDeactivated']),
    snapshot,
    invitation:agreement.invitation ? fields(agreement.invitation,['issuedAt','expiresAt','revoked','days']) : null,
    execution:agreement.execution ? fields(agreement.execution,['authorSignerName','authorSignerEmail','authorSignedAt',
      'authorConsent','publisherSignerName','publisherApprovedAt','verificationCode','certificateHash',
      'publisherSignatoryDesignation','publisherSignatureDataUrl','authorSignatureDataUrl']) : null,
    authorDetails:fields(agreement.authorDetails,['fullName','penName','phone','address','language','genre','selectedPlan']),
    termsSections:rows(agreement.termsSections,['id','heading','body']),
    events:[],
  };
}

export function requestForAuthor(request) {
  const messages = Array.isArray(request.messages) ? request.messages.filter(message=>
    message && ['author','author_visible'].includes(message.visibility) && message.internal !== true) : [];
  return {...fields(request,['id','authorId','projectId','bookTitle','stage','status','createdAt','updatedAt']),
    messages:rows(messages,['id','visibility','body','message','text','at','createdAt'])};
}

export function royaltyForAuthor(row) {
  return fields(row,['id','projectId','authorId','bookId','editionId','title','format','period','channel','units',
    'netRate','amount','plan','at','status','paperbackQty','paperbackRate','ebookQty','ebookRate','royaltyRateLabel','publishedAt','publishedToAuthor','contractualRoyaltyTerms','editionLabel','isbn','isInternalTestRecord',
    ...(row.status==='Paid' ? ['utrReference','paymentDate'] : [])]);
}

export function ticketForAuthor(ticket) {
  const messages = Array.isArray(ticket.messages) ? ticket.messages.filter(message=>message?.internal===false) : [];
  return {...fields(ticket,['id','authorId','projectId','subject','category','priority','state','source','revision']),
    createdAt:ticket.ticketCreatedAt ?? ticket.createdAt,updatedAt:ticket.ticketUpdatedAt ?? ticket.updatedAt,
    messages:rows(messages,['id','from','text','at','internal']),events:[]};
}
