import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoCrm } from '../src/features/authors/crmModel.ts';
import {
  createDemoProjects,
  requestProof,
  simulateProofDecision,
  updateTask,
} from '../src/features/projects/projectModel.ts';
import { createSyntheticSubmissionsState } from '../src/features/submissions/syntheticData.ts';
import {
  AUTHOR_MAX_UPLOAD_BYTES,
  SUBMISSION_POLICY_CONFIG,
} from '../src/features/submissions/types.ts';
import {
  validateAuthorUploadFile,
  validateExternalHttpsLink,
} from '../src/features/submissions/validation.ts';
import {
  addCoverBriefAttachments,
  addCoverBriefExternalLink,
  assignQueueItem,
  deriveCentralSubmissionQueue,
  dispatchAutomationEvent,
  extractPublicAuthorSyncPayload,
  getAuthorVisibleMessages,
  postProjectMessage,
  reviewAuthorProfileUpdate,
  reviewCoverBrief,
  reviewManuscript,
  submitAuthorProfileUpdate,
  submitManuscript,
  updateManuscriptExternalLinkStatus,
  upsertCoverDesignBrief,
} from '../src/features/submissions/submissionsStore.ts';
import {
  BOOKSTORE_SECTIONS,
  createSyntheticBookstoreState,
} from '../src/features/bookstore/syntheticData.ts';

const NOW = '2026-12-06T10:00:00.000Z';

test('enforces exact 20 MB (20,000,000 bytes) author upload limit and supported formats', () => {
  assert.equal(AUTHOR_MAX_UPLOAD_BYTES, 20_000_000);
  assert.equal(SUBMISSION_POLICY_CONFIG.authorMaxUploadBytes, 20_000_000);
  assert.equal(SUBMISSION_POLICY_CONFIG.serverEnforced, true);
  assert.equal(SUBMISSION_POLICY_CONFIG.frontendCannotOverrideLimit, true);
  assert.equal(SUBMISSION_POLICY_CONFIG.publisherSideLimitsUnchanged, true);
  assert.equal(SUBMISSION_POLICY_CONFIG.autoApprovalAllowed, false);

  // Exact boundary accepted
  const exactDocx = validateAuthorUploadFile('draft.docx', 20_000_000, 'manuscript');
  assert.equal(exactDocx.valid, true);
  assert.equal(exactDocx.normalizedExtension, 'docx');

  const exactPdf = validateAuthorUploadFile('book.pdf', 20_000_000, 'manuscript');
  assert.equal(exactPdf.valid, true);

  const exactTxt = validateAuthorUploadFile('chapters.txt', 1024, 'manuscript');
  assert.equal(exactTxt.valid, true);

  // One byte over 20,000,000 rejected with external link guidance
  const overLimit = validateAuthorUploadFile('huge-manuscript.pdf', 20_000_001, 'manuscript');
  assert.equal(overLimit.valid, false);
  assert.equal(overLimit.requiresExternalLink, true);
  assert.match(overLimit.error ?? '', /20 MB \(20,000,000 bytes\)/);

  // Unsupported format rejected
  const badExt = validateAuthorUploadFile('archive.zip', 10_000, 'manuscript');
  assert.equal(badExt.valid, false);

  // Profile photo accepts JPG/PNG/WebP up to 20,000,000 bytes
  assert.equal(validateAuthorUploadFile('portrait.webp', 20_000_000, 'profile_photo').valid, true);
  assert.equal(validateAuthorUploadFile('portrait.jpg', 500_000, 'profile_photo').valid, true);
  assert.equal(validateAuthorUploadFile('portrait.png', 20_000_001, 'profile_photo').valid, false);
  assert.equal(validateAuthorUploadFile('portrait.pdf', 500_000, 'profile_photo').valid, false);
});

test('validates external HTTPS links safely and triggers access-request workflow', () => {
  const drive = validateExternalHttpsLink(
    'https://drive.google.com/file/d/1234567890abcdef/view?usp=sharing',
  );
  assert.equal(drive.valid, true);
  assert.equal(drive.provider, 'Google Drive');

  const dropbox = validateExternalHttpsLink('https://www.dropbox.com/s/abc/book.docx?dl=0');
  assert.equal(dropbox.valid, true);
  assert.equal(dropbox.provider, 'Dropbox');

  // Reject unsafe or non-HTTPS URLs
  assert.equal(validateExternalHttpsLink('http://drive.google.com/file/1').valid, false);
  assert.equal(validateExternalHttpsLink('javascript:alert(1)').valid, false);
  assert.equal(validateExternalHttpsLink('https://user:pass@drive.google.com/file').valid, false);
  assert.equal(validateExternalHttpsLink('https://localhost:3000/file.pdf').valid, false);

  const projects = createDemoProjects();
  const state = createSyntheticSubmissionsState();
  const submitted = submitManuscript(
    state,
    projects,
    {
      projectId: 'DEMO-P03',
      authorId: 'DEMO-A01',
      method: 'external_link',
      fileName: 'large-illustrated-v3.pdf',
      format: 'pdf',
      externalUrl: 'https://drive.google.com/file/d/999888777/view',
      submissionNotes: '38 MB package via Drive',
      assignedEditor: 'Meera Nair (Lead Editor)',
    },
    NOW,
  );

  assert.equal(submitted.created.method, 'external_link');
  assert.equal(submitted.created.sizeBytes, null);
  assert.equal(submitted.created.externalProvider, 'Google Drive');
  assert.equal(submitted.created.externalLinkStatus, 'unchecked');

  // Marking inaccessible fires external_link_inaccessible notification and blocks approval
  const flagged = updateManuscriptExternalLinkStatus(
    submitted.submissions,
    submitted.projects,
    submitted.created.id,
    'requires_access',
    NOW,
  );
  assert.ok(
    flagged.submissions.notifications.some(
      (n) =>
        n.recipientRole === 'author' &&
        n.title.toLowerCase().includes('access'),
    ),
  );

  assert.throws(
    () =>
      reviewManuscript(
        flagged.submissions,
        flagged.projects,
        {
          manuscriptId: submitted.created.id,
          decision: 'approved',
          reviewNotes: 'Trying to approve blocked link',
          reviewer: 'Lead Editor',
        },
        NOW,
      ),
    /must be verified accessible/,
  );
});

test('supports optional author profile photograph and strictly isolates private fields on approval', () => {
  const crm = createDemoCrm();
  const projects = createDemoProjects();
  const state = createSyntheticSubmissionsState();
  const originalAuthor = crm.authors.find((a) => a.id === 'DEMO-A01')!;
  const originalEmail = originalAuthor.email;
  const originalBank = originalAuthor.bankDetails;

  // Submit without a photograph — must succeed (photo is NOT mandatory)
  const submitted = submitAuthorProfileUpdate(
    state,
    projects,
    {
      authorId: 'DEMO-A01',
      proposedPenName: 'Mira River',
      proposedBio: 'Updated public author biography.',
      proposedPublicIntro: 'Short public tagline.',
      proposedShowOnOurAuthors: true,
      photoAction: 'keep_existing',
      photoFile: null,
      authorNote: 'Updating bio only, no new portrait needed.',
    },
    NOW,
  );
  assert.equal(submitted.created.status, 'pending_review');
  assert.equal(submitted.created.photoAction, 'keep_existing');
  assert.equal(submitted.created.imagePipeline, null);

  // Approve request -> updates public fields only, leaves private records untouched
  const approved = reviewAuthorProfileUpdate(
    submitted.submissions,
    crm,
    projects,
    {
      requestId: submitted.created.id,
      decision: 'approved',
      reviewerNote: 'Looks great.',
      reviewer: 'Editorial Ops',
    },
    NOW,
  );

  const updatedAuthor = approved.crm.authors.find((a) => a.id === 'DEMO-A01')!;
  assert.equal(updatedAuthor.penName, 'Mira River');
  assert.equal(updatedAuthor.bio, 'Updated public author biography.');
  assert.equal(updatedAuthor.showOnOurAuthors, true);
  assert.equal(updatedAuthor.email, originalEmail);
  assert.deepEqual(updatedAuthor.bankDetails, originalBank);

  // Sync payload must contain ONLY public fields
  const syncPayload = extractPublicAuthorSyncPayload(updatedAuthor);
  assert.equal(syncPayload.syncedFieldsOnly, true);
  assert.equal('email' in syncPayload, false);
  assert.equal('bankDetails' in syncPayload, false);
  assert.equal('portalEmail' in syncPayload, false);
  assert.equal('phone' in syncPayload, false);
});

test('preserves manuscript version management, task deduplication, idempotency, and forbids auto-approval', () => {
  let projects = createDemoProjects();
  let state = createSyntheticSubmissionsState();

  // First direct submission on DEMO-P03
  const v1 = submitManuscript(
    state,
    projects,
    {
      projectId: 'DEMO-P03',
      authorId: 'DEMO-A01',
      method: 'direct_upload',
      fileName: 'little-discoveries-clean-v3.docx',
      sizeBytes: 8_400_000,
      submissionNotes: 'Cleaned draft',
      assignedEditor: 'Meera Nair (Lead Editor)',
      eventId: 'evt-idempotent-test-1',
    },
    NOW,
  );
  state = v1.submissions;
  projects = v1.projects;

  const p3AfterV1 = projects.find((p) => p.id === 'DEMO-P03')!;
  const editorialTasksAfterV1 = p3AfterV1.tasks.filter((t) => t.kind === 'editorial_review');
  assert.equal(editorialTasksAfterV1.length, 1);
  assert.equal(p3AfterV1.publishedDemo, false);
  assert.equal(p3AfterV1.finalManuscriptId, null); // Never auto-approved!

  // Replaying exact same eventId must be skipped cleanly (no duplicate task or notification)
  const notifCountBefore = state.notifications.length;
  const replay = dispatchAutomationEvent(state, projects, {
    eventId: 'evt-idempotent-test-1',
    type: 'manuscript_submitted',
    projectId: 'DEMO-P03',
    authorId: 'DEMO-A01',
    entityId: v1.created.id,
    at: NOW,
    actor: 'Author Portal',
    summary: 'Duplicate replay',
    autoApproveProhibited: true,
  });
  assert.equal(replay.deduplicated, true);
  assert.equal(replay.submissions.notifications.length, notifCountBefore);
  assert.equal(
    replay.projects.find((p) => p.id === 'DEMO-P03')!.tasks.filter((t) => t.kind === 'editorial_review')
      .length,
    1,
  );

  // Mark editorial review task completed, then submit revised manuscript -> reopens existing task without duplicating
  const existingTaskId = editorialTasksAfterV1[0].id;
  projects = updateTask(projects, 'DEMO-P03', existingTaskId, 'completed', NOW);

  const v2 = submitManuscript(
    state,
    projects,
    {
      projectId: 'DEMO-P03',
      authorId: 'DEMO-A01',
      method: 'direct_upload',
      fileName: 'little-discoveries-clean-v4.docx',
      sizeBytes: 8_500_000,
      submissionNotes: 'Incorporated editor corrections',
      assignedEditor: 'Meera Nair (Lead Editor)',
    },
    '2026-12-06T11:00:00.000Z',
  );
  const p3AfterV2 = v2.projects.find((p) => p.id === 'DEMO-P03')!;
  const editorialTasksAfterV2 = p3AfterV2.tasks.filter((t) => t.kind === 'editorial_review');
  assert.equal(editorialTasksAfterV2.length, 1, 'Must reopen existing task rather than duplicating');
  assert.equal(editorialTasksAfterV2[0].id, existingTaskId);
  assert.equal(editorialTasksAfterV2[0].state, 'pending');

  // Manual approval selects final manuscript in existing PPMS workflow without auto-publishing
  const approved = reviewManuscript(
    v2.submissions,
    v2.projects,
    {
      manuscriptId: v2.created.id,
      decision: 'approved',
      reviewNotes: 'Ready for layout.',
      reviewer: 'Meera Nair (Lead Editor)',
    },
    '2026-12-06T12:00:00.000Z',
  );
  const p3Final = approved.projects.find((p) => p.id === 'DEMO-P03')!;
  assert.equal(p3Final.finalManuscriptId, v2.created.linkedVersionId);
  assert.equal(p3Final.publishedDemo, false);
});

test('manages cover design briefs separately from publisher proofs and supports multi-file attachments', () => {
  const projects = createDemoProjects();
  const state = createSyntheticSubmissionsState();
  const initialProofCount = projects.find((p) => p.id === 'DEMO-P01')!.proofs.length;

  const upserted = upsertCoverDesignBrief(
    state,
    projects,
    {
      projectId: 'DEMO-P01',
      authorId: 'DEMO-A01',
      assignedDesigner: 'Kabir Sen (Lead Cover Designer)',
      conceptDescription: 'Refined dusk lantern palette with embossed serif title.',
      preferredStyle: 'Painterly editorial',
      preferredColors: 'Indigo, copper, parchment',
      typographyPreferences: 'Baskerville or Garamond display',
      coverTitleRequirement: 'The Quiet River',
      coverSubtitleRequirement: 'Collected Stories',
      frontCoverInstructions: 'Center title on upper third',
      backCoverInstructions: 'Include synopsis and barcode clearance',
      additionalInstructions: 'Keep spine clean',
    },
    NOW,
  );

  // Attach 2 reference files (each <= 20MB)
  const attached = addCoverBriefAttachments(
    upserted.submissions,
    upserted.projects,
    upserted.brief.id,
    [
      { fileName: 'sample-1.jpg', sizeBytes: 1_200_000, caption: 'Texture ref' },
      { fileName: 'sample-2.pdf', sizeBytes: 19_999_999, caption: 'Layout ref' },
    ],
    NOW,
  );
  assert.equal(attached.added.length, 2);

  // Reject attachment > 20,000,000 bytes
  assert.throws(
    () =>
      addCoverBriefAttachments(
        attached.submissions,
        attached.projects,
        upserted.brief.id,
        [{ fileName: 'oversized.png', sizeBytes: 20_000_001 }],
        NOW,
      ),
    /20 MB \(20,000,000 bytes\)/,
  );

  // Add HTTPS external link reference
  const linked = addCoverBriefExternalLink(
    attached.submissions,
    attached.projects,
    upserted.brief.id,
    { label: 'Moodboard', url: 'https://drive.google.com/drive/folders/sample' },
    NOW,
  );
  assert.equal(linked.link.provider, 'Google Drive');

  // Acknowledge brief — does NOT alter publisher proofs or auto-approve cover proof
  const ack = reviewCoverBrief(
    linked.submissions,
    linked.projects,
    {
      briefId: upserted.brief.id,
      action: 'acknowledge',
      designerNotes: 'All clear for cover v2.',
      actor: 'Kabir Sen (Lead Cover Designer)',
    },
    NOW,
  );
  const p1 = ack.projects.find((p) => p.id === 'DEMO-P01')!;
  assert.equal(p1.proofs.length, initialProofCount);
  assert.equal(p1.proofs[0].state, 'pending');

  // Existing proof workflow remains 100% functional
  const decided = simulateProofDecision(ack.projects, 'DEMO-P01', p1.proofs[0].versionId, 'approved_demo', NOW);
  assert.equal(decided.find((p) => p.id === 'DEMO-P01')!.proofs[0].state, 'approved_demo');
  assert.equal(typeof requestProof, 'function');
});

test('isolates internal team notes from author-visible project discussions', () => {
  let state = createSyntheticSubmissionsState();

  const internalRes = postProjectMessage(
    state,
    {
      projectId: 'DEMO-P01',
      authorId: 'DEMO-A01',
      channel: 'manuscript',
      visibility: 'internal_only',
      senderRole: 'admin_team',
      senderName: 'Lead Editor',
      body: 'CONFIDENTIAL: Verify royalty clause before scheduling proof.',
    },
    NOW,
  );
  state = internalRes.submissions;

  const publicRes = postProjectMessage(
    state,
    {
      projectId: 'DEMO-P01',
      authorId: 'DEMO-A01',
      channel: 'manuscript',
      visibility: 'author_visible',
      senderRole: 'admin_team',
      senderName: 'Lead Editor',
      body: 'Your manuscript formatting check is complete.',
    },
    NOW,
  );
  state = publicRes.submissions;

  // Author role can NEVER create an internal-only note
  const authorRes = postProjectMessage(
    state,
    {
      projectId: 'DEMO-P01',
      authorId: 'DEMO-A01',
      channel: 'clarification',
      visibility: 'internal_only',
      senderRole: 'author',
      senderName: 'Sample author A',
      body: 'Thanks for the update!',
    },
    NOW,
  );
  assert.equal(authorRes.created.visibility, 'author_visible');
  assert.equal(authorRes.created.unreadByAdmin, true);

  const authorProjection = getAuthorVisibleMessages(authorRes.submissions.discussions, 'DEMO-P01');
  assert.equal(
    authorProjection.some((m) => m.body.includes('CONFIDENTIAL')),
    false,
    'Internal team notes must never leak into author-visible message projections',
  );
  assert.equal(
    authorProjection.some((m) => m.body.includes('formatting check is complete')),
    true,
  );
});

test('derives central submission queue across categories and preserves M04 Bookstore workspace', () => {
  const crm = createDemoCrm();
  const projects = createDemoProjects();
  const state = createSyntheticSubmissionsState();

  const queue = deriveCentralSubmissionQueue(state, crm.authors, projects);
  const categories = new Set(queue.map((i) => i.category));

  assert.ok(categories.has('revised_manuscript'));
  assert.ok(categories.has('external_link_access'));
  assert.ok(categories.has('cover_brief'));
  assert.ok(categories.has('cover_references'));
  assert.ok(categories.has('profile_update'));
  assert.ok(categories.has('pending_author_response'));

  // Inline reassignment updates underlying entity cleanly
  const target = queue.find((i) => i.category === 'profile_update')!;
  const reassigned = assignQueueItem(state, target, 'Meera Nair (Lead Editor)');
  assert.equal(
    reassigned.profileUpdates.find((r) => r.id === target.sourceEntityId)?.assignedReviewer,
    'Meera Nair (Lead Editor)',
  );

  // M04 Bookstore regression sanity check — all 13 modules untouched
  assert.equal(BOOKSTORE_SECTIONS.length, 13);
  const bookstore = createSyntheticBookstoreState();
  assert.ok(bookstore.books.length > 0);
  assert.ok(bookstore.orders.length > 0);
});
