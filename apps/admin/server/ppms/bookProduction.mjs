import {createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {BackendHttpError, hasCapability} from '../foundation/auth.mjs';
import {
  appendAuditEventInTransaction,
  executeIdempotentInTransaction,
  hashPayloadCanonical,
} from '../foundation/transactions.mjs';
import {
  authorEntitlement,
  boundedText,
  denyAccess,
  documentId,
  projectScope,
  readPage,
  staffOnly,
} from '../submissions/access.mjs';
import {MAX_COVER_REFERENCE_BYTES} from '../submissions/file-validation.mjs';
import {checkReadiness} from './workflow.mjs';
import {readProductionApproval,assertCurrentFinalProof} from './productionApproval.mjs';

const STATE_COLLECTION = 'book_production_states';
const FILES_COLLECTION = 'private_publishing_files';
const NOTIFICATIONS_COLLECTION = 'publishing_notifications';
const AUDIT_COLLECTION = 'publishing_operations_audit';

const COVER_SLOTS = ['option_1', 'option_2', 'option_3'];
const COVER_SLOT_LABELS = {
  option_1: 'Cover Option 1',
  option_2: 'Cover Option 2',
  option_3: 'Cover Option 3',
};
const PLATFORMS = {
  flipkart: 'Flipkart',
  amazon: 'Amazon',
  google_play_books: 'Google Play Books',
  kindle_kdp: 'Kindle / KDP',
  astralink_store: 'Astralink Store',
};

const PRIVATE_PUBLISHER_HOSTS = [
  /^kdp\.amazon\./i,
  /^kdpreports\.amazon\./i,
  /^author\.amazon\./i,
  /^authorcentral\.amazon\./i,
  /^sellercentral\./i,
  /^partner\.flipkart\./i,
];

const PRIVATE_PUBLISHER_PATHS = [
  /\/bookshelf(\/|$)/i,
  /\/title-setup(\/|$)/i,
  /\/reports-new(\/|$)/i,
  /\/books\/publish(\/|$)/i,
];

const invalid = (code, message) => new BackendHttpError(400, code, message);
const conflict = (message) => new BackendHttpError(409, 'PRODUCTION_CONFLICT', message);
const digest = (value) => createHash('sha256').update(value).digest('hex').slice(0, 32);

export function validateIsbn13Server(raw) {
  if (typeof raw !== 'string') {
    throw invalid('INVALID_ISBN', 'Enter a valid 13-digit ISBN.');
  }
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length !== 13) {
    throw invalid('INVALID_ISBN', 'Enter a valid 13-digit ISBN.');
  }
  if (!digits.startsWith('978') && !digits.startsWith('979')) {
    throw invalid('INVALID_ISBN', 'ISBN-13 must start with 978 or 979.');
  }
  let sum = 0;
  for (let i = 0; i < 13; i += 1) {
    const d = Number(digits[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  if (sum % 10 !== 0) {
    throw invalid('INVALID_ISBN_CHECKSUM', 'This ISBN-13 check digit is invalid.');
  }
  return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits.slice(12)}`;
}

export function validatePlatformUrlServer(platform, rawUrl) {
  if (!Object.hasOwn(PLATFORMS, platform)) {
    throw invalid('INVALID_PLATFORM', 'Select a supported publication platform.');
  }
  if (rawUrl == null || String(rawUrl).trim() === '') {
    return '';
  }
  const trimmed = String(rawUrl).trim();
  if (trimmed.length > 2048 || /[\s\\]/u.test(trimmed)) {
    throw invalid('INVALID_PUBLICATION_URL', 'Enter a valid public bookstore web address.');
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw invalid('INVALID_PUBLICATION_URL', 'Enter a valid web address starting with https://');
  }
  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    parsed.port ||
    !hostname.includes('.') ||
    isIP(hostname) ||
    hostname === 'localhost' ||
    /\.(localhost|local|internal|test|invalid|example)$/.test(hostname)
  ) {
    throw invalid('INVALID_PUBLICATION_URL', 'Enter a valid public HTTPS bookstore link.');
  }
  if (
    PRIVATE_PUBLISHER_HOSTS.some((re) => re.test(hostname)) ||
    PRIVATE_PUBLISHER_PATHS.some((re) => re.test(parsed.pathname))
  ) {
    throw invalid(
      'PRIVATE_PUBLISHER_URL_BLOCKED',
      platform === 'kindle_kdp'
        ? 'Enter the public Kindle store link where readers can view or buy the book, not a private KDP dashboard link.'
        : 'Enter the public bookstore product page link, not a private publisher dashboard link.',
    );
  }
  return parsed.toString();
}

function defaultState(project) {
  const isbnByEdition = {};
  for (const edition of project.editions ?? []) {
    isbnByEdition[edition.id] = {
      editionId: edition.id,
      format: String(edition.format || 'paperback').toLowerCase(),
      language: edition.language || 'English',
      bookInfoPrepared: false,
      status: 'not_applied',
      applicationStatus: 'not_started',
      applicationDate: null,
      applicationRef: '',
      isbnNumber: '',
      allotmentFileId: null,
      allotmentFileName: '',
      allotmentMime: '',
      allotmentPreviewUrl: null,
      allotmentUploadedAt: null,
      authorNotified: false,
      authorNotifiedAt: null,
      updatedAt: null,
    };
  }
  return {
    projectId: project.id,
    authorId: project.authorId,
    draftParts: [
      {
        id: `${project.id}-part-1`,
        projectId: project.id,
        authorId: project.authorId,
        label: 'Formatted Proof',
        pageRange: 'Full manuscript',
        fileId: null,
        fileName: '',
        fileUrl: null,
        version: 0,
        round: 0,
        correctionAttemptsUsed: 0,
        correctionFileId: null,
        correctionFileName: '',
        workStatus: 'not_started',
        status: 'not_started',
        feedback: '',
        sentAt: null,
        respondedAt: null,
        updatedAt: null,
        history: [],
      },
    ],
    cover: {
      preferences: {
        concept: '',
        style: '',
        colors: '',
        suggestions: '',
        backCoverBlurb: '',
        authorBio: '',
        referenceImages: [],
        updatedAt: null,
      },
      samples: {
        option_1: {slot: 'option_1', label: COVER_SLOT_LABELS.option_1, fileId: null, fileName: '', previewUrl: null, version: 0, uploadedAt: null},
        option_2: {slot: 'option_2', label: COVER_SLOT_LABELS.option_2, fileId: null, fileName: '', previewUrl: null, version: 0, uploadedAt: null},
        option_3: {slot: 'option_3', label: COVER_SLOT_LABELS.option_3, fileId: null, fileName: '', previewUrl: null, version: 0, uploadedAt: null},
      },
      workStatus: 'not_started',
      samplesSentAt: null,
      selectedSlot: null,
      authorFeedback: '',
      approvalStatus: 'not_started',
      approvedSlot: null,
      approvedFileId: null,
      approvedVersion: null,
      respondedAt: null,
      history: [],
    },
    isbnByEdition,
    publishing: {
      readyForPrintingAt: null,
      printingCompletedAt: null,
      publishedAt: null,
      availableOnlineAt: null,
      authorCopiesDispatch: {
        count: 0,
        courier: '',
        trackingId: '',
        dispatchedAt: null,
        status: 'pending',
      },
      platformLinks: {
        flipkart: {platform: 'flipkart', label: 'Flipkart', url: '', status: 'not_listed', updatedAt: null},
        amazon: {platform: 'amazon', label: 'Amazon', url: '', status: 'not_listed', updatedAt: null},
        google_play_books: {platform: 'google_play_books', label: 'Google Play Books', url: '', status: 'not_listed', updatedAt: null},
        kindle_kdp: {platform: 'kindle_kdp', label: 'Kindle / KDP', url: '', status: 'not_listed', updatedAt: null},
        astralink_store: {platform: 'astralink_store', label: 'Astralink Store', url: '', status: 'not_listed', updatedAt: null},
      },
    },
    revision: 1,
    updatedAt: null,
  };
}

async function readOrDefaultState(read, project) {
  const existing = (await read(`${STATE_COLLECTION}/${project.id}`)).data();
  const base = defaultState(project);
  if (!existing) return base;
  const isbnByEdition = {...base.isbnByEdition, ...(existing.isbnByEdition ?? {})};
  const cover = {
    ...base.cover,
    ...(existing.cover ?? {}),
    preferences: {
      ...base.cover.preferences,
      ...(existing.cover?.preferences ?? {}),
    },
  };
  const publishing = {
    ...base.publishing,
    ...(existing.publishing ?? {}),
    authorCopiesDispatch: {
      ...base.publishing.authorCopiesDispatch,
      ...(existing.publishing?.authorCopiesDispatch ?? {}),
    },
    platformLinks: {
      ...base.publishing.platformLinks,
      ...(existing.publishing?.platformLinks ?? {}),
    },
  };
  return {...existing, isbnByEdition, cover, publishing};
}

function sanitizeForAuthor(state) {
  // Never expose unshared draft file IDs or unsafe store links to authors.
  const draftParts = (state.draftParts ?? []).map((part) => {
    const canSeeFile =
      part.status === 'awaiting_approval' ||
      part.status === 'approved' ||
      part.status === 'changes_requested';
    return {
      ...part,
      fileId: canSeeFile ? part.fileId : null,
      fileName: canSeeFile ? part.fileName : '',
      fileUrl: null,
      // Prior uploads may never have been sent. Return review details only.
      history: (part.history ?? [])
        .filter(entry => ['awaiting_approval', 'approved', 'changes_requested'].includes(entry.status))
        .map(({version, round, status, feedback, correctionFileId, correctionFileName, at, respondedAt}) => ({
          version,
          round: round ?? version,
          status,
          feedback: feedback ?? '',
          correctionFileId: correctionFileId ?? null,
          correctionFileName: correctionFileName ?? '',
          at: at ?? null,
          respondedAt: respondedAt ?? null,
        })),
    };
  });

  const canSeeSamples =
    state.cover?.approvalStatus === 'awaiting_selection' ||
    state.cover?.approvalStatus === 'concept_selected' ||
    state.cover?.approvalStatus === 'changes_requested' ||
    state.cover?.approvalStatus === 'approved';

  const samples = Object.fromEntries(
    COVER_SLOTS.map((slot) => {
      const item = state.cover?.samples?.[slot];
      return [
        slot,
        canSeeSamples && item
          ? item
          : {
              slot,
              label: COVER_SLOT_LABELS[slot],
              fileId: null,
              fileName: '',
              previewUrl: null,
              version: 0,
              uploadedAt: null,
            },
      ];
    }),
  );

  const platformLinks = Object.fromEntries(
    Object.entries(state.publishing?.platformLinks ?? {}).map(([key, item]) => {
      let safeUrl = '';
      if (item?.url) {
        try {
          safeUrl = validatePlatformUrlServer(key, item.url);
        } catch {
          safeUrl = '';
        }
      }
      return [
        key,
        {
          platform: key,
          label: PLATFORMS[key] ?? item?.label ?? key,
          url: safeUrl,
          status: safeUrl ? 'live' : 'not_listed',
          updatedAt: item?.updatedAt ?? null,
        },
      ];
    }),
  );

  return {
    ...state,
    draftParts,
    cover: {
      ...state.cover,
      samples,
    },
    publishing: {
      ...state.publishing,
      platformLinks,
    },
  };
}

async function verifyClearedProjectFile(tx, project, fileId, allowedCategories, options = {}) {
  const id = documentId(fileId);
  const path = `${FILES_COLLECTION}/${id}`;
  const file = (await tx.get(path)).data();
  if (!file || file.projectId !== project.id || file.authorId !== project.authorId) {
    throw invalid('INVALID_FILE_REFERENCE', 'Referenced file does not belong to this book.');
  }
  if (!allowedCategories.includes(file.category)) {
    throw invalid('INVALID_FILE_CATEGORY', 'Referenced file category is not permitted for this step.');
  }
  if (options.maxBytes && file.size > options.maxBytes) {
    throw invalid('INVALID_FILE_SIZE', `Referenced file exceeds the ${options.maxBytes} byte limit.`);
  }
  if (options.requireUploaderUid && file.uploaderUid !== options.requireUploaderUid) {
    denyAccess();
  }
  if (!options.allowQuarantined && file.status !== 'approved') {
    throw conflict('File must be verified and cleared before attaching to production.');
  }
  if (options.allowQuarantined && !['quarantined', 'approved'].includes(file.status)) {
    throw conflict('Upload the file before attaching it.');
  }
  return {file, path};
}

// Firestore requires all reads to finish before the first transaction write.
// Defer the writes in this service only; no operation depends on reading its own writes.
function runProductionTransaction(db, operation) {
  return db.runTransaction(async (native) => {
    const writes = [];
    const tx = {
      get: path => native.get(path),
      set: (path, data) => writes.push(() => native.set(path, data)),
      create: (path, data) => writes.push(() => native.create(path, data)),
    };
    const result = await operation(tx);
    for (const write of writes) write();
    return result;
  });
}

async function shareFileWithAuthor(tx, fileRef, at) {
  if (fileRef.file.sharedWithAuthor === true) return;
  tx.set(fileRef.path, {
    ...fileRef.file,
    sharedWithAuthor: true,
    updatedAt: at,
    revision: (fileRef.file.revision ?? 1) + 1,
  });
}

async function approveAuthorUploadedFileInTx(tx, fileRef, at) {
  if (fileRef.file.status === 'approved' && fileRef.file.sharedWithAuthor === true) return;
  if (!fileRef.file.sha256 || !fileRef.file.generation) {
    throw conflict('Upload the file completely before submitting.');
  }
  tx.set(fileRef.path, {
    ...fileRef.file,
    status: 'approved',
    sharedWithAuthor: true,
    reviewedAt: fileRef.file.reviewedAt ?? at,
    updatedAt: at,
    revision: (fileRef.file.revision ?? 1) + 1,
  });
}

async function writeDedupedNotification(tx, payload) {
  const docId = `ntf_${digest(payload.dedupeKey)}`;
  const path = `${NOTIFICATIONS_COLLECTION}/${docId}`;
  const existing = (await tx.get(path)).data();
  if (existing) return existing;
  const record = {
    id: docId,
    dedupeKey: payload.dedupeKey,
    eventType: payload.eventType,
    recipientRole: payload.recipientRole,
    recipientAuthorId: payload.authorId,
    projectId: payload.projectId,
    authorId: payload.authorId,
    bookTitle: payload.bookTitle,
    targetStage: payload.targetStage,
    targetItemId: payload.targetItemId ?? null,
    title: payload.title,
    message: payload.message,
    read: false,
    readAt: null,
    createdAt: payload.at,
  };
  tx.create(path, record);
  return record;
}

export function createBookProductionService({db, internalTestPlan = {}, clock = () => new Date()}) {
  const now = () => new Date(clock()).toISOString();

  async function resolveActorProject(read, actor, projectId) {
    const cap = hasCapability(actor, 'design:manage_proofs') ? 'design:manage_proofs' : 'manuscript:review';
    return projectScope(read, actor, documentId(projectId), cap);
  }

  function assertActiveProject(project) {
    if (project.state !== 'active' || project.publishedDemo) denyAccess();
  }

  async function getState(actor, projectId) {
    const project = await resolveActorProject(db.getDoc, actor, projectId);
    const state = await readOrDefaultState(db.getDoc, project);
    return actor.role === 'author' ? sanitizeForAuthor(state) : state;
  }

  async function updateDraftParts(actor, projectId, input, idempotencyKey) {
    staffOnly(actor);
    const pid = documentId(projectId);
    const action = input?.action;
    if (!['add_part', 'update_meta', 'remove_part', 'attach_file', 'send_for_approval', 'set_work_status'].includes(action)) {
      throw invalid('INVALID_ACTION', 'Choose a valid book draft action.');
    }
    const at = now();
    return runProductionTransaction(db, async (tx) => {
      const project = await resolveActorProject(tx.get, actor, pid);
      assertActiveProject(project);
      const {result} = await executeIdempotentInTransaction({
        tx,
        scope: `book_production:draft:${pid}`,
        actorUid: actor.uid,
        idempotencyKey,
        nowIso: at,
        payloadHash: hashPayloadCanonical(input),
        execute: async () => {
          const state = await readOrDefaultState(tx.get, project);
          let parts = [...(state.draftParts ?? [])];

          if (action === 'set_work_status') {
            const ws = input?.workStatus === 'working' ? 'working' : 'not_started';
            if (parts.length === 0) {
              parts = defaultState(project).draftParts;
            }
            const targetId = input?.partId ? documentId(input.partId) : parts[0].id;
            parts = parts.map((p, idx) =>
              p.id === targetId || idx === 0
                ? {...p, workStatus: ws, updatedAt: at}
                : p,
            );
            if (ws === 'working') {
              await writeDedupedNotification(tx, {
                dedupeKey: `manuscript_working:${pid}:v${parts[0]?.version ?? 0}`,
                eventType: 'draft_sent_for_approval',
                recipientRole: 'author',
                projectId: pid,
                authorId: project.authorId,
                bookTitle: project.title,
                targetStage: 'manuscript',
                title: 'Work started on your manuscript',
                message: `Our editorial team has started working on "${project.title}".`,
                at,
              });
            }
          } else if (action === 'add_part') {
            const label = boundedText(input.label, 80, true);
            const pageRange = boundedText(input.pageRange ?? 'Custom pages', 80, true);
            let idx = parts.length + 1;
            let partId = `${pid}-part-${idx}`;
            while (parts.some((p) => p.id === partId)) {
              idx += 1;
              partId = `${pid}-part-${idx}`;
            }
            parts.push({
              id: partId,
              projectId: pid,
              authorId: project.authorId,
              label,
              pageRange,
              fileId: null,
              fileName: '',
              fileUrl: null,
              version: 0,
              status: 'not_started',
              feedback: '',
              sentAt: null,
              respondedAt: null,
              updatedAt: at,
              history: [],
            });
          } else if (action === 'update_meta') {
            const partId = documentId(input.partId);
            const label = boundedText(input.label, 80, true);
            const pageRange = boundedText(input.pageRange ?? '', 80);
            if (!parts.some((p) => p.id === partId)) throw invalid('PART_NOT_FOUND', 'Draft part not found.');
            parts = parts.map((p) =>
              p.id === partId ? {...p, label, pageRange: pageRange || p.pageRange, updatedAt: at} : p,
            );
          } else if (action === 'remove_part') {
            const partId = documentId(input.partId);
            if (parts.some((p) => p.id === partId)) {
              if (parts.length <= 1) throw conflict('At least one book draft part is required.');
              parts = parts.filter((p) => p.id !== partId);
            }
          } else if (action === 'attach_file') {
            const partId = documentId(input.partId);
            const target = parts.find((p) => p.id === partId);
            if (!target) throw invalid('PART_NOT_FOUND', 'Draft part not found.');
            const fileRef = await verifyClearedProjectFile(tx, project, input.fileId, ['book_draft', 'proof']);
            const sendImmediately = Boolean(input.sendImmediately);
            const hadPriorDecisionOrSend =
              Boolean(target.fileName) &&
              ['approved', 'changes_requested', 'awaiting_approval', 'approval_needed_again'].includes(target.status);
            const nextVersion = (target.version ?? 0) + 1;
            const attemptsUsed = target.correctionAttemptsUsed ?? 0;
            const nextRound = Math.min(3, attemptsUsed + 1);
            const history = target.fileName
              ? [
                  ...(target.history ?? []),
                  {
                    version: target.version || 1,
                    round: target.round || Math.min(3, attemptsUsed + 1),
                    fileId: target.fileId,
                    fileName: target.fileName,
                    at: target.updatedAt ?? at,
                    status: target.status,
                    feedback: target.feedback || '',
                    correctionFileId: target.correctionFileId ?? null,
                    correctionFileName: target.correctionFileName ?? '',
                    respondedAt: target.respondedAt ?? null,
                  },
                ]
              : target.history ?? [];
            const nextStatus = sendImmediately
              ? 'awaiting_approval'
              : hadPriorDecisionOrSend
                ? 'approval_needed_again'
                : 'ready_to_send';
            if (sendImmediately) {
              await shareFileWithAuthor(tx, fileRef, at);
            }
            parts = parts.map((p) =>
              p.id === partId
                ? {
                    ...p,
                    fileId: fileRef.file.id,
                    fileName: fileRef.file.name,
                    version: nextVersion,
                    round: nextRound,
                    correctionAttemptsUsed: attemptsUsed,
                    correctionFileId: null,
                    correctionFileName: '',
                    status: nextStatus,
                    feedback: '',
                    sentAt: sendImmediately ? at : null,
                    respondedAt: null,
                    updatedAt: at,
                    history,
                  }
                : p,
            );
            if (sendImmediately) {
              await writeDedupedNotification(tx, {
                dedupeKey: `draft_sent:${pid}:${partId}:v${nextVersion}`,
                eventType: 'draft_sent_for_approval',
                recipientRole: 'author',
                projectId: pid,
                authorId: project.authorId,
                bookTitle: project.title,
                targetStage: 'draft',
                targetItemId: partId,
                title: `${target.label} is ready for your review`,
                message: `${target.label} (${target.pageRange}) of "${project.title}" has been sent for your approval.`,
                at,
              });
            }
          } else if (action === 'send_for_approval') {
            const partId = documentId(input.partId);
            const target = parts.find((p) => p.id === partId);
            if (!target || !target.fileId) {
              throw conflict('Upload a formatted draft PDF before sending this part for approval.');
            }
            const fileRef = await verifyClearedProjectFile(tx, project, target.fileId, ['book_draft', 'proof']);
            await shareFileWithAuthor(tx, fileRef, at);
            parts = parts.map((p) =>
              p.id === partId
                ? {...p, status: 'awaiting_approval', sentAt: at, respondedAt: null, updatedAt: at}
                : p,
            );
            await writeDedupedNotification(tx, {
              dedupeKey: `draft_sent:${pid}:${partId}:v${target.version}`,
              eventType: 'draft_sent_for_approval',
              recipientRole: 'author',
              projectId: pid,
              authorId: project.authorId,
              bookTitle: project.title,
              targetStage: 'draft',
              targetItemId: partId,
              title: `${target.label} is ready for your review`,
              message: `${target.label} (${target.pageRange}) of "${project.title}" has been sent for your approval.`,
              at,
            });
          }

          const next = {...state, draftParts: parts, revision: (state.revision ?? 1) + 1, updatedAt: at};
          tx.set(`${STATE_COLLECTION}/${pid}`, next);
          appendAuditEventInTransaction(tx, {
            collection: AUDIT_COLLECTION,
            entityType: 'book_production',
            entityId: pid,
            action: `book_draft.${action}`,
            actor,
            occurredAt: at,
            metadata: {projectId: pid, revision: next.revision},
          });
          return next;
        },
      });
      return result;
    });
  }

  async function decideDraftPart(actor, projectId, partIdRaw, input, idempotencyKey) {
    // STRICT SECURITY BOUNDARY: Only the authenticated Author can approve or request changes.
    if (actor.role !== 'author') denyAccess();
    const pid = documentId(projectId);
    const partId = documentId(partIdRaw);
    const decision = input?.decision;
    if (!['approved', 'changes_requested'].includes(decision)) {
      throw invalid('INVALID_DECISION', 'Choose Approve or Not approved.');
    }
    const hasCorrectionFile = Boolean(input?.correctionFileId);
    const rawFeedback = boundedText(input?.feedback ?? '', 2000, false);
    if (decision === 'changes_requested' && rawFeedback.trim().length < 5 && !hasCorrectionFile) {
      throw invalid('FEEDBACK_REQUIRED', 'Enter your suggestions (at least 5 characters) or upload a correction file.');
    }
    const feedback =
      decision === 'changes_requested'
        ? rawFeedback.trim() || 'Correction file uploaded by author.'
        : '';
    const at = now();
    return runProductionTransaction(db, async (tx) => {
      const project = await resolveActorProject(tx.get, actor, pid);
      assertActiveProject(project);
      const {result} = await executeIdempotentInTransaction({
        tx,
        scope: `book_production:draft_decision:${pid}:${partId}`,
        actorUid: actor.uid,
        idempotencyKey,
        nowIso: at,
        payloadHash: hashPayloadCanonical({
          partId,
          decision,
          feedback,
          version: input?.version,
          fileId: input?.fileId,
          correctionFileId: input?.correctionFileId ?? null,
        }),
        execute: async () => {
          const state = await readOrDefaultState(tx.get, project);
          const target = (state.draftParts ?? []).find((p) => p.id === partId);
          if (!target) throw invalid('PART_NOT_FOUND', 'Draft part not found.');
          if (target.status !== 'awaiting_approval') {
            throw conflict('This proof is not currently awaiting approval.');
          }
          if (!Number.isSafeInteger(input?.version) || input.version !== target.version) {
            throw conflict('A newer proof version was uploaded. Please refresh before responding.');
          }
          if (!input?.fileId || input.fileId !== target.fileId) {
            throw conflict('The proof file changed. Please download the latest file before responding.');
          }
          const attemptsUsed = target.correctionAttemptsUsed ?? 0;
          if (decision === 'changes_requested' && attemptsUsed >= 2) {
            throw conflict(
              'Both correction attempts have been used. Please approve the final proof or call your publishing coordinator to confirm.',
            );
          }
          await verifyClearedProjectFile(tx, project, target.fileId, ['book_draft', 'proof']);
          let correctionFileId = null;
          let correctionFileName = '';
          if (decision === 'changes_requested' && input?.correctionFileId) {
            const corrRef = await verifyClearedProjectFile(
              tx,
              project,
              input.correctionFileId,
              ['supporting_document', 'manuscript'],
              {requireUploaderUid: actor.uid, allowQuarantined: true},
            );
            await approveAuthorUploadedFileInTx(tx, corrRef, at);
            correctionFileId = corrRef.file.id;
            correctionFileName = corrRef.file.name;
          }
          const parts = state.draftParts.map((p) =>
            p.id === partId
              ? {
                  ...p,
                  status: decision,
                  feedback,
                  correctionAttemptsUsed:
                    decision === 'changes_requested' ? attemptsUsed + 1 : attemptsUsed,
                  correctionFileId,
                  correctionFileName,
                  respondedAt: at,
                  updatedAt: at,
                }
              : p,
          );
          const next = {...state, draftParts: parts, revision: (state.revision ?? 1) + 1, updatedAt: at};
          tx.set(`${STATE_COLLECTION}/${pid}`, next);

          const eventType = decision === 'approved' ? 'draft_approved' : 'draft_changes_requested';
          await writeDedupedNotification(tx, {
            dedupeKey: `${eventType}:${pid}:${partId}:v${target.version}`,
            eventType,
            recipientRole: 'admin',
            projectId: pid,
            authorId: project.authorId,
            bookTitle: project.title,
            targetStage: 'draft',
            targetItemId: partId,
            title:
              decision === 'approved'
                ? `${target.label} approved by author`
                : `Changes requested on ${target.label}`,
            message:
              decision === 'approved'
                ? `Author approved ${target.label} (${target.pageRange}) for "${project.title}".`
                : `Author requested changes on ${target.label} for "${project.title}": "${feedback}"`,
            at,
          });
          appendAuditEventInTransaction(tx, {
            collection: AUDIT_COLLECTION,
            entityType: 'book_production',
            entityId: pid,
            action: `book_draft.${decision}`,
            actor,
            occurredAt: at,
            metadata: {projectId: pid, partId, version: target.version},
          });
          return sanitizeForAuthor(next);
        },
      });
      return result;
    });
  }

  async function updateCover(actor, projectId, input, idempotencyKey) {
    const pid = documentId(projectId);
    const action = input?.action;
    if (!['save_preferences', 'upload_sample', 'send_samples', 'author_response', 'set_work_status'].includes(action)) {
      throw invalid('INVALID_ACTION', 'Choose a valid book cover action.');
    }
    if (['upload_sample', 'send_samples', 'set_work_status'].includes(action)) {
      staffOnly(actor);
    } else if (actor.role !== 'author') {
      denyAccess();
    }

    const at = now();
    return runProductionTransaction(db, async (tx) => {
      const project = await resolveActorProject(tx.get, actor, pid);
      assertActiveProject(project);
      const {result} = await executeIdempotentInTransaction({
        tx,
        scope: `book_production:cover:${pid}:${action}`,
        actorUid: actor.uid,
        idempotencyKey,
        nowIso: at,
        payloadHash: hashPayloadCanonical(input),
        execute: async () => {
          const state = await readOrDefaultState(tx.get, project);
          let cover = {...state.cover};

          if (action === 'set_work_status') {
            const ws = input?.workStatus === 'working' ? 'working' : 'not_started';
            cover = {
              ...cover,
              workStatus: ws,
            };
            if (ws === 'working') {
              await writeDedupedNotification(tx, {
                dedupeKey: `cover_working:${pid}`,
                eventType: 'cover_samples_ready',
                recipientRole: 'author',
                projectId: pid,
                authorId: project.authorId,
                bookTitle: project.title,
                targetStage: 'cover',
                title: 'Cover design work has started',
                message: `Our design team is now working on the cover for "${project.title}".`,
                at,
              });
            }
          } else if (action === 'save_preferences') {
            const refIds = Array.isArray(input.referenceFileIds) ? input.referenceFileIds.slice(0, 6) : [];
            const referenceImages = [];
            for (const fid of refIds) {
              const ref = await verifyClearedProjectFile(
                tx,
                project,
                fid,
                ['cover_reference_image', 'cover_reference'],
                {maxBytes: MAX_COVER_REFERENCE_BYTES, requireUploaderUid: actor.uid, allowQuarantined: true},
              );
              await approveAuthorUploadedFileInTx(tx, ref, at);
              referenceImages.push({
                id: ref.file.id,
                fileId: ref.file.id,
                fileName: ref.file.name,
                sizeBytes: ref.file.size,
                mimeType: ref.file.mime,
                previewUrl: null,
                uploadedAt: ref.file.createdAt,
              });
            }
            cover = {
              ...cover,
              preferences: {
                concept: boundedText(input.concept ?? '', 1500),
                style: boundedText(input.style ?? '', 300),
                colors: boundedText(input.colors ?? '', 300),
                suggestions: boundedText(input.suggestions ?? '', 1500),
                backCoverBlurb: boundedText(input.backCoverBlurb ?? '', 2000),
                authorBio: boundedText(input.authorBio ?? '', 1500),
                referenceImages,
                updatedAt: at,
              },
            };
          } else if (action === 'upload_sample') {
            const slot = input.slot;
            if (!COVER_SLOTS.includes(slot)) {
              throw invalid('INVALID_COVER_SLOT', 'Choose Cover Option 1, 2, or 3.');
            }
            const fileRef = await verifyClearedProjectFile(tx, project, input.fileId, [
              'cover_sample',
              'design',
              'proof',
            ]);
            const existing = cover.samples[slot];
            const history = existing?.fileName
              ? [
                  ...(cover.history ?? []),
                  {
                    slot,
                    fileId: existing.fileId,
                    fileName: existing.fileName,
                    version: existing.version || 1,
                    status: cover.approvalStatus,
                    feedback: cover.selectedSlot === slot ? cover.authorFeedback || '' : '',
                    at: existing.uploadedAt ?? at,
                  },
                ]
              : cover.history ?? [];
            const wasReviewed = [
              'approved',
              'changes_requested',
              'awaiting_selection',
              'concept_selected',
              'approval_needed_again',
            ].includes(cover.approvalStatus);

            cover = {
              ...cover,
              samples: {
                ...cover.samples,
                [slot]: {
                  slot,
                  label: COVER_SLOT_LABELS[slot],
                  fileId: fileRef.file.id,
                  fileName: fileRef.file.name,
                  previewUrl: null,
                  version: (existing?.version ?? 0) + 1,
                  uploadedAt: at,
                },
              },
              approvalStatus: wasReviewed ? 'approval_needed_again' : 'samples_uploaded',
              approvedSlot: null,
              approvedFileId: null,
              approvedVersion: null,
              history,
            };
          } else if (action === 'send_samples') {
            const available = COVER_SLOTS.map((s) => cover.samples[s]).filter((item) => Boolean(item?.fileId));
            if (available.length === 0) {
              throw conflict('Upload at least one cover option before sending to the author.');
            }
            for (const item of available) {
              const fileRef = await verifyClearedProjectFile(tx, project, item.fileId, [
                'cover_sample',
                'design',
                'proof',
              ]);
              await shareFileWithAuthor(tx, fileRef, at);
            }
            cover = {
              ...cover,
              samplesSentAt: at,
              approvalStatus: 'awaiting_selection',
              respondedAt: null,
            };
            const versionSig = available.map((a) => `${a.slot}:v${a.version}`).join(',');
            await writeDedupedNotification(tx, {
              dedupeKey: `cover_samples_ready:${pid}:${versionSig}`,
              eventType: 'cover_samples_ready',
              recipientRole: 'author',
              projectId: pid,
              authorId: project.authorId,
              bookTitle: project.title,
              targetStage: 'cover',
              title: 'Cover options are ready for your review',
              message: `${available.length} cover design option${available.length === 1 ? '' : 's'} for "${project.title}" are ready to review.`,
              at,
            });
          } else if (action === 'author_response') {
            if (!['awaiting_selection', 'concept_selected'].includes(cover.approvalStatus)) {
              throw conflict('Cover options are not currently awaiting your review.');
            }
            const responseAction = input.responseAction;
            if (!['select_concept', 'approve', 'request_changes'].includes(responseAction)) {
              throw invalid('INVALID_COVER_ACTION', 'Choose a valid cover review action.');
            }
            const slot = input.selectedSlot;
            if (!COVER_SLOTS.includes(slot) || !cover.samples[slot]?.fileId) {
              throw invalid('INVALID_COVER_SLOT', 'Select one of the available cover options.');
            }
            const feedback = boundedText(input.feedback ?? '', 1500, responseAction === 'request_changes');
            if (responseAction === 'request_changes' && feedback.trim().length < 5) {
              throw invalid('FEEDBACK_REQUIRED', 'Please describe the cover changes you would like.');
            }
            const chosen = cover.samples[slot];
            if (!Number.isSafeInteger(input.version) || input.version !== chosen.version ||
                !input.fileId || input.fileId !== chosen.fileId) {
              throw conflict('The cover has changed. Review the latest cover before responding.');
            }
            await verifyClearedProjectFile(tx, project, chosen.fileId, ['cover_sample','design','proof']);
            if (responseAction === 'approve') {
              cover = {
                ...cover,
                selectedSlot: slot,
                authorFeedback: feedback,
                approvalStatus: 'approved',
                approvedSlot: slot,
                approvedFileId: chosen.fileId,
                approvedVersion: chosen.version,
                respondedAt: at,
              };
              await writeDedupedNotification(tx, {
                dedupeKey: `cover_approved:${pid}:${slot}:v${chosen.version}`,
                eventType: 'cover_approved',
                recipientRole: 'admin',
                projectId: pid,
                authorId: project.authorId,
                bookTitle: project.title,
                targetStage: 'cover',
                targetItemId: slot,
                title: 'Book cover approved by author',
                message: `Author approved ${COVER_SLOT_LABELS[slot]} for "${project.title}".`,
                at,
              });
            } else if (responseAction === 'request_changes') {
              cover = {
                ...cover,
                selectedSlot: slot,
                authorFeedback: feedback,
                approvalStatus: 'changes_requested',
                approvedSlot: null,
                approvedFileId: null,
                approvedVersion: null,
                respondedAt: at,
              };
              await writeDedupedNotification(tx, {
                dedupeKey: `cover_changes:${pid}:${slot}:v${chosen.version}:${digest(feedback)}`,
                eventType: 'cover_selected',
                recipientRole: 'admin',
                projectId: pid,
                authorId: project.authorId,
                bookTitle: project.title,
                targetStage: 'cover',
                targetItemId: slot,
                title: 'Author requested cover changes',
                message: `Author requested changes on ${COVER_SLOT_LABELS[slot]} for "${project.title}": "${feedback}"`,
                at,
              });
            } else {
              cover = {
                ...cover,
                selectedSlot: slot,
                authorFeedback: feedback,
                approvalStatus: 'concept_selected',
                approvedSlot: null,
                approvedFileId: null,
                approvedVersion: null,
                respondedAt: at,
              };
              await writeDedupedNotification(tx, {
                dedupeKey: `cover_selected:${pid}:${slot}:v${chosen.version}`,
                eventType: 'cover_selected',
                recipientRole: 'admin',
                projectId: pid,
                authorId: project.authorId,
                bookTitle: project.title,
                targetStage: 'cover',
                targetItemId: slot,
                title: 'Author selected a preferred cover option',
                message: `Author preferred ${COVER_SLOT_LABELS[slot]} for "${project.title}"${feedback ? `: "${feedback}"` : '.'}`,
                at,
              });
            }
          }

          const next = {...state, cover, revision: (state.revision ?? 1) + 1, updatedAt: at};
          tx.set(`${STATE_COLLECTION}/${pid}`, next);
          appendAuditEventInTransaction(tx, {
            collection: AUDIT_COLLECTION,
            entityType: 'book_production',
            entityId: pid,
            action: `book_cover.${action}`,
            actor,
            occurredAt: at,
            metadata: {projectId: pid, status: cover.approvalStatus},
          });
          return actor.role === 'author' ? sanitizeForAuthor(next) : next;
        },
      });
      return result;
    });
  }

  async function updateIsbn(actor, projectId, input, idempotencyKey, mounted = false) {
    staffOnly(actor);
    const pid = documentId(projectId);
    const action = input?.action;
    if (
      ![
        'mark_applied',
        'record_received',
        'mark_not_required',
        'set_availability',
        'configure_formats',
        'admin_update_isbn',
      ].includes(action)
    ) {
      throw invalid('INVALID_ACTION', 'Choose a valid ISBN tracking action.');
    }
    const at = now();

    if (action === 'admin_update_isbn') {
      if (mounted && !['admin', 'owner_super_admin', 'publishing_ops'].includes(actor.role)) denyAccess();
      const targetStatus = input?.status;
      if (!['not_applied', 'awaiting_allotment', 'isbn_received', 'not_required'].includes(targetStatus)) {
        throw invalid('INVALID_ISBN_STATUS', 'Choose Awaiting Apply, Applied, Allotted, or Not Applicable.');
      }
      return runProductionTransaction(db, async (tx) => {
        const project = await resolveActorProject(tx.get, actor, pid);
        assertActiveProject(project);
        const {result} = await executeIdempotentInTransaction({
          tx,
          scope: `book_production:isbn_admin:${pid}`,
          actorUid: actor.uid,
          idempotencyKey,
          nowIso: at,
          payloadHash: hashPayloadCanonical(input),
          execute: async () => {
            let editions = [...(project.editions ?? [])];
            const rawFmt = String(input?.format || 'paperback').toLowerCase();
            const fmt = ['paperback', 'ebook', 'hardcover'].includes(rawFmt) ? rawFmt : 'paperback';
            const lang = boundedText(input?.language || editions[0]?.language || 'English', 60) || 'English';
            let edId = input?.editionId ? documentId(input.editionId) : `${pid}-ed-${fmt}`;
            let matched = editions.find((e) => e.id === edId) || editions.find((e) => String(e.format).toLowerCase() === fmt);
            let projectChanged = false;
            if (matched) {
              edId = matched.id;
            } else {
              matched = {id: edId, format: fmt, language: lang, isbnStatus: 'not_recorded'};
              editions.push(matched);
              projectChanged = true;
            }
            if (projectChanged) {
              tx.set(`projects/${pid}`, {...project, editions, updatedAt: at});
            }
            const updatedProject = projectChanged ? {...project, editions} : project;
            const state = await readOrDefaultState(tx.get, updatedProject);
            const prevRec = state.isbnByEdition[edId] ?? defaultState(updatedProject).isbnByEdition[edId] ?? {
              editionId: edId,
              format: fmt,
              language: lang,
              bookInfoPrepared: false,
              status: 'not_applied',
              applicationStatus: 'not_started',
              applicationDate: null,
              applicationRef: '',
              isbnNumber: '',
              allotmentFileId: null,
              allotmentFileName: '',
              allotmentMime: '',
              allotmentPreviewUrl: null,
              allotmentUploadedAt: null,
              authorNotified: false,
              authorNotifiedAt: null,
              updatedAt: null,
            };

            let allotmentFileId = prevRec.allotmentFileId ?? null;
            let allotmentFileName = prevRec.allotmentFileName ?? '';
            let allotmentMime = prevRec.allotmentMime ?? '';
            let allotmentUploadedAt = prevRec.allotmentUploadedAt ?? null;

            if (input?.allotmentFileId) {
              const fileRef = await verifyClearedProjectFile(tx, project, input.allotmentFileId, ['isbn_allotment']);
              await shareFileWithAuthor(tx, fileRef, at);
              allotmentFileId = fileRef.file.id;
              allotmentFileName = fileRef.file.name;
              allotmentMime = fileRef.file.mime;
              allotmentUploadedAt = at;
            }

            let isbnNumber = prevRec.isbnNumber ?? '';
            if (typeof input?.isbnNumber === 'string') {
              const rawDigits = input.isbnNumber.replace(/[^0-9]/g, '');
              if (rawDigits.length === 13) {
                isbnNumber = `${rawDigits.slice(0, 3)}-${rawDigits.slice(3, 5)}-${rawDigits.slice(5, 10)}-${rawDigits.slice(10, 12)}-${rawDigits.slice(12)}`;
              } else {
                isbnNumber = boundedText(input.isbnNumber.trim(), 40);
              }
            }

            const appStatus =
              targetStatus === 'isbn_received'
                ? 'received'
                : targetStatus === 'awaiting_allotment'
                  ? 'submitted'
                  : 'not_started';

            const updatedRecord = {
              ...prevRec,
              editionId: edId,
              format: String(matched.format || fmt).toLowerCase(),
              language: matched.language || lang,
              bookInfoPrepared: targetStatus === 'awaiting_allotment' || targetStatus === 'isbn_received',
              status: targetStatus,
              applicationStatus: appStatus,
              applicationDate:
                targetStatus === 'awaiting_allotment'
                  ? boundedText(input?.applicationDate || prevRec.applicationDate || at.slice(0, 10), 20)
                  : prevRec.applicationDate,
              applicationRef:
                typeof input?.applicationRef === 'string'
                  ? boundedText(input.applicationRef, 120)
                  : prevRec.applicationRef ?? '',
              isbnNumber: targetStatus === 'not_required' ? '' : isbnNumber,
              allotmentFileId: targetStatus === 'not_required' ? null : allotmentFileId,
              allotmentFileName: targetStatus === 'not_required' ? '' : allotmentFileName,
              allotmentMime: targetStatus === 'not_required' ? '' : allotmentMime,
              allotmentUploadedAt: targetStatus === 'not_required' ? null : allotmentUploadedAt,
              authorNotified: targetStatus === 'isbn_received' ? true : prevRec.authorNotified,
              authorNotifiedAt:
                targetStatus === 'isbn_received' ? prevRec.authorNotifiedAt ?? at : prevRec.authorNotifiedAt,
              updatedAt: at,
            };

            if (targetStatus === 'isbn_received' && prevRec.status !== 'isbn_received') {
              await writeDedupedNotification(tx, {
                dedupeKey: `isbn_received:${pid}:${edId}:${isbnNumber || at.slice(0, 10)}`,
                eventType: 'isbn_received',
                recipientRole: 'author',
                projectId: pid,
                authorId: project.authorId,
                bookTitle: project.title,
                targetStage: 'isbn',
                targetItemId: edId,
                title: 'Your book’s ISBN has been allotted',
                message: "Your book's ISBN has been allotted. You can view it in your publishing workspace.",
                at,
              });
            }

            const next = {
              ...state,
              isbnByEdition: {...state.isbnByEdition, [edId]: updatedRecord},
              revision: (state.revision ?? 1) + 1,
              updatedAt: at,
            };
            tx.set(`${STATE_COLLECTION}/${pid}`, next);
            appendAuditEventInTransaction(tx, {
              collection: AUDIT_COLLECTION,
              entityType: 'book_production',
              entityId: pid,
              action: 'isbn.admin_update_isbn',
              actor,
              occurredAt: at,
              metadata: {projectId: pid, editionId: edId, status: targetStatus},
            });
            return next;
          },
        });
        return result;
      });
    }

    if (action === 'set_availability' || action === 'configure_formats') {
      if (mounted && !['admin', 'owner_super_admin', 'publishing_ops'].includes(actor.role)) denyAccess();
      return runProductionTransaction(db, async (tx) => {
        const project = await resolveActorProject(tx.get, actor, pid);
        assertActiveProject(project);
        const {result} = await executeIdempotentInTransaction({
          tx,
          scope: `book_production:isbn_availability:${pid}`,
          actorUid: actor.uid,
          idempotencyKey,
          nowIso: at,
          payloadHash: hashPayloadCanonical(input),
          execute: async () => {
            let editions = [...(project.editions ?? [])];
            const defaultLang = editions[0]?.language || 'English';
            let projectChanged = false;

            if (action === 'configure_formats') {
              const mode = input?.mode;
              if (!['both', 'paperback_only', 'ebook_only', 'none'].includes(mode)) {
                throw invalid('INVALID_ISBN_MODE', 'Choose Paperback, eBook, Both, or Not Applicable.');
              }
              const wantPaperback = mode === 'both' || mode === 'paperback_only';
              const wantEbook = mode === 'both' || mode === 'ebook_only';
              if (wantPaperback && !editions.some((e) => String(e.format).toLowerCase() === 'paperback')) {
                editions.push({
                  id: `${pid}-ed-paperback`,
                  format: 'paperback',
                  language: defaultLang,
                  isbnStatus: 'not_recorded',
                });
                projectChanged = true;
              }
              if (wantEbook && !editions.some((e) => String(e.format).toLowerCase() === 'ebook')) {
                editions.push({
                  id: `${pid}-ed-ebook`,
                  format: 'ebook',
                  language: defaultLang,
                  isbnStatus: 'not_recorded',
                });
                projectChanged = true;
              }
              if (projectChanged) {
                tx.set(`projects/${pid}`, {...project, editions, updatedAt: at});
              }
            }

            const updatedProject = projectChanged ? {...project, editions} : project;
            const state = await readOrDefaultState(tx.get, updatedProject);
            const nextIsbnByEdition = {...state.isbnByEdition};

            if (action === 'set_availability') {
              const edId = documentId(input?.editionId);
              const ed = editions.find((e) => e.id === edId);
              if (!ed) throw invalid('EDITION_NOT_FOUND', 'Edition not found for this book.');
              const available = Boolean(input?.available);
              const cur = nextIsbnByEdition[edId] ?? defaultState(updatedProject).isbnByEdition[edId];
              if (!available && cur.status === 'isbn_received') {
                throw conflict('An ISBN is already allotted for this format.');
              }
              nextIsbnByEdition[edId] = {
                ...cur,
                editionId: edId,
                format: String(ed.format || 'paperback').toLowerCase(),
                language: ed.language || 'English',
                status: available
                  ? cur.status === 'not_required'
                    ? 'not_applied'
                    : cur.status
                  : 'not_required',
                applicationStatus: available
                  ? cur.status === 'not_required'
                    ? 'not_started'
                    : cur.applicationStatus
                  : 'not_started',
                updatedAt: at,
              };
            } else {
              const mode = input.mode;
              for (const ed of editions) {
                const fmt = String(ed.format).toLowerCase();
                const cur = nextIsbnByEdition[ed.id] ?? defaultState(updatedProject).isbnByEdition[ed.id];
                const shouldEnable =
                  mode === 'both'
                    ? fmt === 'paperback' || fmt === 'ebook' || cur.status !== 'not_required'
                    : mode === 'paperback_only'
                      ? fmt === 'paperback'
                      : mode === 'ebook_only'
                        ? fmt === 'ebook'
                        : false;
                if (!shouldEnable && cur.status === 'isbn_received') {
                  continue;
                }
                nextIsbnByEdition[ed.id] = {
                  ...cur,
                  editionId: ed.id,
                  format: fmt,
                  language: ed.language || defaultLang,
                  status: shouldEnable
                    ? cur.status === 'not_required'
                      ? 'not_applied'
                      : cur.status
                    : 'not_required',
                  applicationStatus: shouldEnable
                    ? cur.status === 'not_required'
                      ? 'not_started'
                      : cur.applicationStatus
                    : 'not_started',
                  updatedAt: at,
                };
              }
            }

            const next = {
              ...state,
              isbnByEdition: nextIsbnByEdition,
              revision: (state.revision ?? 1) + 1,
              updatedAt: at,
            };
            tx.set(`${STATE_COLLECTION}/${pid}`, next);
            appendAuditEventInTransaction(tx, {
              collection: AUDIT_COLLECTION,
              entityType: 'book_production',
              entityId: pid,
              action: `isbn.${action}`,
              actor,
              occurredAt: at,
              metadata: {projectId: pid},
            });
            return next;
          },
        });
        return result;
      });
    }

    const editionId = documentId(input?.editionId);
    return runProductionTransaction(db, async (tx) => {
      const project = await resolveActorProject(tx.get, actor, pid);
      assertActiveProject(project);
      // Only the named non-commercial redemption can use the mounted exception.
      // Verify the project and settlement in the same transaction as the edition change.
      if (mounted && !['admin','owner_super_admin'].includes(actor.role)) denyAccess();
      const mountedTestOnly = mounted && action === 'mark_not_required';
      if (mounted && !mountedTestOnly && (project.isInternalTestRecord || project.testEnvironmentOnly ||
          project.excludeFromCommercialReporting || project.zeroDueTestSettlementId || project.manualPublication ||
          project.plan?.source === 'zero_due_test_settlement')) denyAccess();
      if (mountedTestOnly) {
        if (!['admin','owner_super_admin'].includes(actor.role) || action !== 'mark_not_required' ||
            pid !== 'TEST-722c4164a278707547d909088276' || project.isInternalTestRecord !== true ||
            project.testEnvironmentOnly !== true || project.excludeFromCommercialReporting !== true ||
            project.plan?.source !== 'zero_due_test_settlement' || project.plan.planId !== 'infinity' ||
            !project.financeAgreementId || !project.zeroDueTestSettlementId) denyAccess();
        const receipt = (await tx.get('zero_due_test_settlements/' + project.zeroDueTestSettlementId)).data();
        if (receipt?.projectId !== pid || receipt.authorId !== project.authorId ||
            receipt.agreementId !== project.financeAgreementId || receipt.amountPaise !== 0 ||
            receipt.paymentEnvironment !== 'internal_test' || receipt.gatewayCalled !== false) denyAccess();
      }
      const edition = (project.editions ?? []).find((e) => e.id === editionId);
      if (!edition) throw invalid('EDITION_NOT_FOUND', 'Edition not found for this book.');

      const {result} = await executeIdempotentInTransaction({
        tx,
        scope: `book_production:isbn:${pid}:${editionId}`,
        actorUid: actor.uid,
        idempotencyKey,
        nowIso: at,
        payloadHash: hashPayloadCanonical(input),
        execute: async () => {
          const state = await readOrDefaultState(tx.get, project);
          const current = state.isbnByEdition[editionId] ?? defaultState(project).isbnByEdition[editionId];
          if (mounted && !mountedTestOnly && (current.isbnNumber || current.allotmentFileId ||
              current.status !== (action === 'mark_applied' ? 'not_applied' : 'awaiting_allotment'))) {
            throw conflict('Refresh the edition before updating the ISBN.');
          }
          if (mountedTestOnly && (current.status !== 'not_applied' || current.isbnNumber || current.allotmentFileId)) {
            throw invalid('ISBN_ALREADY_RECORDED', 'Only untouched test editions are eligible.');
          }
          let updatedRecord = {...current};

          if (action === 'mark_applied') {
            const appDate = boundedText(input.applicationDate ?? at.slice(0, 10), 20, true);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(appDate)) {
              throw invalid('INVALID_DATE', 'Enter a valid ISBN application date (YYYY-MM-DD).');
            }
            updatedRecord = {
              ...current,
              bookInfoPrepared: true,
              status: 'awaiting_allotment',
              applicationStatus: 'submitted',
              applicationDate: appDate,
              applicationRef: boundedText(input.applicationRef ?? '', 120),
              updatedAt: at,
            };
          } else if (action === 'mark_not_required') {
            updatedRecord = {
              ...current,
              status: 'not_required',
              applicationStatus: 'not_started',
              updatedAt: at,
            };
          } else if (action === 'record_received') {
            const normalizedIsbn = validateIsbn13Server(input.isbnNumber);
            if (!input.allotmentFileId) {
              throw invalid(
                'ALLOTMENT_LETTER_REQUIRED',
                'Upload the official ISBN allotment letter before saving the received ISBN.',
              );
            }
            if (mounted && Object.values(state.isbnByEdition).some(r => r.isbnNumber === normalizedIsbn)) {
              throw conflict('This ISBN already belongs to another edition.');
            }
            const fileRef = await verifyClearedProjectFile(tx, project, input.allotmentFileId, ['isbn_allotment']);
            await shareFileWithAuthor(tx, fileRef, at);

            updatedRecord = {
              ...current,
              bookInfoPrepared: true,
              status: 'isbn_received',
              applicationStatus: 'received',
              isbnNumber: normalizedIsbn,
              allotmentFileId: fileRef.file.id,
              allotmentFileName: fileRef.file.name,
              allotmentMime: fileRef.file.mime,
              allotmentUploadedAt: at,
              authorNotified: true,
              authorNotifiedAt: at,
              updatedAt: at,
            };

            await writeDedupedNotification(tx, {
              dedupeKey: `isbn_received:${pid}:${editionId}:${normalizedIsbn}`,
              eventType: 'isbn_received',
              recipientRole: 'author',
              projectId: pid,
              authorId: project.authorId,
              bookTitle: project.title,
              targetStage: 'isbn',
              targetItemId: editionId,
              title: 'Your book’s ISBN has been received',
              message: "Your book's ISBN has been received. You can view it in your publishing workspace.",
              at,
            });
          }

          const next = {
            ...state,
            isbnByEdition: {...state.isbnByEdition, [editionId]: updatedRecord},
            revision: (state.revision ?? 1) + 1,
            updatedAt: at,
          };
          tx.set(`${STATE_COLLECTION}/${pid}`, next);
          appendAuditEventInTransaction(tx, {
            collection: AUDIT_COLLECTION,
            entityType: 'book_production',
            entityId: pid,
            action: `isbn.${action}`,
            actor,
            occurredAt: at,
            metadata: {projectId: pid, editionId, status: updatedRecord.status},
          });
          return next;
        },
      });
      return result;
    });
  }

  async function updatePublishing(actor, projectId, input, idempotencyKey) {
    staffOnly(actor);
    const pid = documentId(projectId);
    const action = input?.action;
    if (!['update_step', 'save_platform_link', 'save_author_copies'].includes(action)) {
      throw invalid('INVALID_ACTION', 'Choose a valid publishing action.');
    }
    const at = now();
    return runProductionTransaction(db, async (tx) => {
      const project = await resolveActorProject(tx.get, actor, pid);
      assertActiveProject(project);
      const {result} = await executeIdempotentInTransaction({
        tx,
        scope: `book_production:publishing:${pid}`,
        actorUid: actor.uid,
        idempotencyKey,
        nowIso: at,
        payloadHash: hashPayloadCanonical(input),
        execute: async () => {
          const state = await readOrDefaultState(tx.get, project);
          const testProject = project.isInternalTestRecord === true;
          const publishing = {
            ...(testProject ? {isInternalTestRecord:true, excludeFromCommercialReporting:true} : {}),
            ...state.publishing,
            platformLinks: {...state.publishing.platformLinks},
          };

          const markProjectPublished = () => {
            const publishedAt = project.publishedAt ?? publishing.publishedAt ?? at;
            publishing.publishedAt = publishing.publishedAt ?? publishedAt;
            let nextEditions = Array.isArray(project.editions) ? project.editions : [];
            if (nextEditions.length === 0) {
              const derived = Object.values(state.isbnByEdition ?? {})
                .filter((rec) => rec && rec.status !== 'not_required')
                .map((rec) => ({
                  id: rec.editionId,
                  format: ['paperback', 'ebook', 'hardcover'].includes(String(rec.format || '').toLowerCase())
                    ? String(rec.format).toLowerCase()
                    : 'paperback',
                  language: rec.language || 'English',
                  isbnStatus: rec.status === 'isbn_received' ? 'reviewed_demo' : 'not_recorded',
                }));
              nextEditions = derived.length > 0
                ? derived
                : [{
                    id: `${pid}-ed-paperback`,
                    format: 'paperback',
                    language: 'English',
                    isbnStatus: 'not_recorded',
                  }];
            }
            const nextProgress = Math.max(Number(project.progress ?? 0), 100);
            const editionsChanged = nextEditions !== project.editions;
            if (!project.publishedAt || editionsChanged || Number(project.progress ?? 0) < nextProgress) {
              tx.set(`projects/${pid}`, {
                ...project,
                editions: nextEditions,
                publishedAt,
                progress: nextProgress,
                updatedAt: at,
              });
            }
          };

          if (action === 'update_step') {
            const step = input.step;
            if (!['ready_for_printing', 'printing_completed', 'published'].includes(step)) {
              throw invalid('INVALID_STEP', 'Select a valid publishing step.');
            }
            if (typeof input.completed !== 'boolean') throw invalid('INVALID_STEP_STATE','Choose a valid completion status.');
            const completed = input.completed;

            if (completed) {
              // Enforce mandatory safeguards so checkboxes NEVER bypass approvals, ISBN, or payment
              const approvedCover = state.cover?.samples?.[state.cover?.approvedSlot];
              const coverApproved = state.cover?.approvalStatus === 'approved' &&
                approvedCover?.fileId && approvedCover.fileId === state.cover.approvedFileId &&
                approvedCover.version === state.cover.approvedVersion;
              const parts = state.draftParts ?? [];
              const draftApproved =
                parts.length > 0
                  ? parts.every((p) => p.status === 'approved')
                  : project.milestones?.interior_layout?.state === 'approved';
              const requiredEditions = Object.values(state.isbnByEdition ?? {}).filter(
                (rec) => rec.status !== 'not_required',
              );
              const isbnComplete =
                requiredEditions.length === 0 ||
                requiredEditions.every((rec) => rec.status === 'isbn_received');
              const finalFilesApproved =
                project.milestones?.author_proof?.state === 'approved' &&
                project.milestones?.final_files?.state === 'approved';

              if (!coverApproved) {
                throw conflict('Book cover must be approved by the author before moving to publishing.');
              }
              if (!draftApproved) {
                throw conflict('All book draft parts must be approved before moving to publishing.');
              }
              if (!isbnComplete) {
                throw conflict('Receive and record the ISBN and allotment letter for each edition first.');
              }
              if (!finalFilesApproved || project.milestones?.manuscript_review?.state !== 'approved') {
                throw conflict('Complete manuscript and final book approval before publishing.');
              }
              const currentApproval = await readProductionApproval(tx.get,project);
              assertCurrentFinalProof(project,currentApproval);
              await checkReadiness(tx, project, step === 'published' ? 'publication_readiness' : 'print_readiness', internalTestPlan);
              await verifyClearedProjectFile(tx, project, approvedCover.fileId, ['cover_sample','design','proof']);
              for (const part of parts) {
                await verifyClearedProjectFile(tx, project, part.fileId, ['book_draft','proof']);
              }
            }

            if (step === 'ready_for_printing') {
              if (!completed && (publishing.printingCompletedAt || publishing.publishedAt)) throw conflict('Clear later publishing steps first.');
              publishing.readyForPrintingAt = completed ? publishing.readyForPrintingAt ?? at : null;
            } else if (step === 'printing_completed') {
              if (completed && !publishing.readyForPrintingAt) {
                throw conflict('Mark Ready for printing before marking Printing completed.');
              }
              if (!completed && publishing.publishedAt) throw conflict('Clear publication before changing printing status.');
              publishing.printingCompletedAt = completed ? publishing.printingCompletedAt ?? at : null;
            } else if (step === 'published') {
              if (completed && !publishing.printingCompletedAt) {
                throw conflict('Mark Printing completed before marking the book as Published.');
              }
              publishing.publishedAt = completed ? publishing.publishedAt ?? at : null;
              if (completed) {
                markProjectPublished();
                await writeDedupedNotification(tx, {
                  dedupeKey: `book_published:${pid}`,
                  eventType: 'book_published',
                  recipientRole: 'author',
                  projectId: pid,
                  authorId: project.authorId,
                  bookTitle: project.title,
                  targetStage: 'publishing',
                  title: testProject ? 'Test publication complete' : 'Your book has been published',
                  message: testProject ? `"${project.title}" completed the internal test. Store links and royalty testing are now unlocked.` : `"${project.title}" has been marked as published.`,
                  at,
                });
              }
            }
          } else if (action === 'save_platform_link') {
            const platform = input.platform;
            const normalizedUrl = validatePlatformUrlServer(platform, input.url);
            const prev = publishing.platformLinks[platform];
            const isNowLive = Boolean(normalizedUrl);
            publishing.platformLinks[platform] = {
              platform,
              label: PLATFORMS[platform],
              url: normalizedUrl,
              status: isNowLive ? 'live' : 'not_listed',
              updatedAt: at,
            };
            const anyLive = Object.values(publishing.platformLinks).some((l) => l.status === 'live');
            publishing.availableOnlineAt = anyLive ? publishing.availableOnlineAt ?? at : null;
            if (anyLive) {
              markProjectPublished();
            }

            if (isNowLive && prev?.url !== normalizedUrl) {
              await writeDedupedNotification(tx, {
                dedupeKey: `purchase_link:${pid}:${platform}:${digest(normalizedUrl)}`,
                eventType: 'new_purchase_link_available',
                recipientRole: 'author',
                projectId: pid,
                authorId: project.authorId,
                bookTitle: project.title,
                targetStage: 'publishing',
                targetItemId: platform,
                title: `Your book is now listed on ${PLATFORMS[platform]}`,
                message: `"${project.title}" is now available on ${PLATFORMS[platform]}. You can open the store link from your workspace.`,
                at,
              });
            }
          } else if (action === 'save_author_copies') {
            const allowedStatuses = [
              'not_applicable',
              'preparing',
              'prepared',
              'awaiting',
              'pending',
              'ready',
              'packing',
              'dispatched',
              'delivered',
            ];
            const status = allowedStatuses.includes(input.status) ? input.status : 'preparing';
            const rawCount = input.count === undefined || input.count === null || input.count === '' ? 0 : Number(input.count);
            if (!Number.isInteger(rawCount) || rawCount < 0 || rawCount > 100000) {
              throw invalid('INVALID_COPY_COUNT', 'Author copy count must be a non-negative integer.');
            }
            const courier = boundedText(input.courier ?? '', 120);
            const trackingId = boundedText(input.trackingId ?? '', 120);
            const prevDispatch = publishing.authorCopiesDispatch ?? {};
            const dispatchedAt =
              status === 'dispatched' || status === 'delivered'
                ? (typeof input.dispatchedAt === 'string' && input.dispatchedAt.trim()
                    ? input.dispatchedAt.trim().slice(0, 40)
                    : prevDispatch.dispatchedAt ?? at)
                : null;
            publishing.authorCopiesDispatch = {
              count: rawCount,
              courier,
              trackingId,
              dispatchedAt,
              status,
            };
            if (status === 'dispatched' && prevDispatch.status !== 'dispatched') {
              await writeDedupedNotification(tx, {
                dedupeKey: `author_copies_dispatched:${pid}:${digest(`${courier}:${trackingId}:${rawCount}`)}`,
                eventType: 'book_published',
                recipientRole: 'author',
                projectId: pid,
                authorId: project.authorId,
                bookTitle: project.title,
                targetStage: 'publishing',
                targetItemId: 'author_copies',
                title: 'Your author copies have been dispatched',
                message: `${rawCount || 'Your'} author copies of "${project.title}"${courier ? ` via ${courier}` : ''}${trackingId ? ` (Tracking: ${trackingId})` : ''} are on the way.`,
                at,
              });
            }
          }

          const next = {...state, publishing, revision: (state.revision ?? 1) + 1, updatedAt: at};
          tx.set(`${STATE_COLLECTION}/${pid}`, next);
          appendAuditEventInTransaction(tx, {
            collection: AUDIT_COLLECTION,
            entityType: 'book_production',
            entityId: pid,
            action: `publishing.${action}`,
            actor,
            occurredAt: at,
            metadata: {projectId: pid, revision: next.revision},
          });
          return next;
        },
      });
      return result;
    });
  }

  async function listNotifications(actor, page = {limit: 50, after: null}) {
    if (actor.role === 'author') {
      const entitlement = await authorEntitlement(db.getDoc, actor);
      const res = await readPage(
        db,
        NOTIFICATIONS_COLLECTION,
        {recipientRole: 'author', recipientAuthorId: entitlement.authorId},
        page,
      );
      return res;
    }
    staffOnly(actor);
    return readPage(db, NOTIFICATIONS_COLLECTION, {recipientRole: 'admin'}, page);
  }

  async function markNotificationRead(actor, notificationIdRaw) {
    const id = documentId(notificationIdRaw);
    const path = `${NOTIFICATIONS_COLLECTION}/${id}`;
    const at = now();
    return runProductionTransaction(db, async (tx) => {
      const existing = (await tx.get(path)).data();
      if (!existing) throw new BackendHttpError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
      if (actor.role === 'author') {
        const entitlement = await authorEntitlement(tx.get, actor);
        if (existing.recipientRole !== 'author' || existing.recipientAuthorId !== entitlement.authorId) {
          denyAccess();
        }
      } else {
        staffOnly(actor);
        if (existing.recipientRole !== 'admin') denyAccess();
      }
      if (existing.read) return existing;
      const next = {...existing, read: true, readAt: at};
      tx.set(path, next);
      return next;
    });
  }

  return {
    getState,
    updateDraftParts,
    decideDraftPart,
    updateCover,
    updateIsbn,
    updatePublishing,
    listNotifications,
    markNotificationRead,
  };
}
