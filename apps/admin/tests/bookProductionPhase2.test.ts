import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTransactionalFirestoreAdapter } from '../server/foundation/transactions.mjs';
import { createBookProductionService } from '../server/ppms/bookProduction.mjs';
import { createProjectWorkflow } from '../server/ppms/workflow.mjs';
import { createPrivateFileService } from '../server/submissions/private-files.mjs';
import {
  MAX_COVER_REFERENCE_BYTES,
  fileDeclaration,
} from '../server/submissions/file-validation.mjs';
import {
  MAX_AUTHOR_COVER_REF_BYTES,
  appendDeduplicatedNotification,
  computeAuthoritativeBalanceIndicator,
  computeBookProductionSummary,
  computeProjectHeaderIndicators,
  createDefaultDraftParts,
  createInitialBookCoverState,
  createInitialIsbnRecords,
  validateAuthorCoverReferenceImage,
  validateIsbn13,
  validatePlatformUrl,
} from '../src/features/projects/bookProductionModel.ts';
import { createDemoProjects } from '../src/features/projects/projectModel.ts';
import { createDemoAgreements } from '../src/features/agreements/agreementModel.ts';
import { createDemoOps } from '../src/features/books/distributionModel.ts';

const actor = (uid: string, role: string, authorId: string | null = null) => ({
  uid,
  role,
  authorId,
  emailVerified: true,
  tokenExpiresAtMs: Date.now() + 600_000,
});

const admin = actor('staff-1', 'admin');
const authorA = actor('author-a-uid', 'author', 'AUTH-A');
const authorB = actor('author-b-uid', 'author', 'AUTH-B');

const PDF_BYTES = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

function makeBackendFixtures() {
  const db = createTransactionalFirestoreAdapter({
    'admins/staff-1': { active: true, role: 'admin' },
    'author_accounts/author-a-uid': {
      firebaseUid: 'author-a-uid',
      authorId: 'AUTH-A',
      status: 'active',
      authorWorkspaceEligible: true,
      roles: ['author'],
      authorizedProjectIds: ['PROJ-1'],
    },
    'author_uid_links/author-a-uid': { authorId: 'AUTH-A' },
    'author_accounts/author-b-uid': {
      firebaseUid: 'author-b-uid',
      authorId: 'AUTH-B',
      status: 'active',
      authorWorkspaceEligible: true,
      roles: ['author'],
      authorizedProjectIds: ['PROJ-2'],
    },
    'author_uid_links/author-b-uid': { authorId: 'AUTH-B' },
    'projects/PROJ-1': {
      id: 'PROJ-1',
      authorId: 'AUTH-A',
      title: 'The Quiet Monsoon',
      bookId: 'BOOK-1',
      state: 'active',
      editions: [
        { id: 'ED-PB', format: 'Paperback', language: 'English', isbn: '' },
        { id: 'ED-EB', format: 'Ebook', language: 'English', isbn: '' },
      ],
    },
    'projects/PROJ-2': {
      id: 'PROJ-2',
      authorId: 'AUTH-B',
      title: 'Other Author Book',
      state: 'active',
      editions: [{ id: 'ED-2', format: 'Paperback', language: 'English', isbn: '' }],
    },
  });

  const objects = new Map<string, { digest: string; bytes: Buffer }>();
  const storage = {
    async putImmutable(key: string, bytes: Buffer, _mime: string, digest: string) {
      if (objects.has(key) && objects.get(key)?.digest !== digest) {
        throw Object.assign(new Error('conflict'), { code: 'FILE_CONFLICT' });
      }
      objects.set(key, { bytes: Buffer.from(bytes), digest });
      return '1';
    },
    async get(key: string) {
      return objects.get(key)!.bytes;
    },
  };

  let tick = Date.parse('2026-12-08T10:00:00.000Z');
  const clock = () => {
    tick += 1000;
    return new Date(tick);
  };

  const files = createPrivateFileService({ db, privateStorage: storage, clock });
  const production = createBookProductionService({ db, clock });
  const workflow = createProjectWorkflow({ db, clock });

  async function uploadAndClear(
    who: ReturnType<typeof actor>,
    category: string,
    name: string,
    bytes: Buffer,
    key: string,
    clearAsStaff = true,
  ) {
    const reserved = await files.reserve(
      who,
      'PROJ-1',
      { name, size: bytes.length, category },
      `${key}-reserve`,
    );
    const uploaded = await files.upload(who, 'PROJ-1', reserved.id, bytes);
    if (!clearAsStaff) return uploaded;
    return files.review(
      admin,
      'PROJ-1',
      uploaded.id,
      { status: 'approved', expectedRevision: uploaded.revision },
      `${key}-clear`,
    );
  }

  return { db, files, production, workflow, uploadAndClear };
}

test('enforces 5 MB (5,000,000 bytes) author cover reference limit on frontend and backend without limiting publisher covers', () => {
  assert.equal(MAX_AUTHOR_COVER_REF_BYTES, 5_000_000);
  assert.equal(MAX_COVER_REFERENCE_BYTES, 5_000_000);

  // Frontend validation
  assert.equal(validateAuthorCoverReferenceImage('idea.jpg', 5_000_000, 'image/jpeg').valid, true);
  assert.equal(validateAuthorCoverReferenceImage('idea.png', 5_000_001, 'image/png').valid, false);
  assert.equal(
    validateAuthorCoverReferenceImage('idea.pdf', 10_000, 'application/pdf').valid,
    false,
  );

  // Backend declaration validation
  assert.equal(
    fileDeclaration({
      name: 'ref.webp',
      size: 5_000_000,
      category: 'cover_reference_image',
    }).size,
    5_000_000,
  );
  assert.throws(
    () =>
      fileDeclaration({
        name: 'ref.jpg',
        size: 5_000_001,
        category: 'cover_reference_image',
      }),
    { code: 'INVALID_FILE_SIZE' },
  );
  assert.throws(
    () =>
      fileDeclaration({
        name: 'ref.pdf',
        size: 5_000,
        category: 'cover_reference_image',
      }),
    { code: 'INVALID_FILE' },
  );

  // Publisher cover sample is NOT restricted to 200 KB (supports print-quality covers up to 20 MB)
  assert.equal(
    fileDeclaration({
      name: 'publisher-option-1.png',
      size: 4_500_000,
      category: 'cover_sample',
    }).size,
    4_500_000,
  );
});

test('validates ISBN-13 checksum strictly and rejects private KDP dashboard URLs', () => {
  // Real mod-10 ISBN-13 checksums
  assert.equal(validateIsbn13('978-0-306-40615-7').valid, true);
  assert.equal(validateIsbn13('9789312345672').valid, true);
  assert.equal(validateIsbn13('978-0-306-40615-8').valid, false);
  assert.equal(validateIsbn13('9789312345670').valid, false);

  // Platform URL validation: blocks private KDP dashboards and unsafe schemes
  const blockedUrls = [
    'https://kdp.amazon.com/en_US/bookshelf',
    'https://kdp.amazon.com/en_US/title-setup/paperback/ABC/details',
    'https://kdpreports.amazon.com/orders',
    'http://www.amazon.in/dp/B0EXAMPLE',
    'javascript:alert(1)',
    'https://127.0.0.1/book',
  ];
  for (const url of blockedUrls) {
    assert.equal(validatePlatformUrl('kindle_kdp', url).valid, false, `Expected blocked URL: ${url}`);
  }

  // Accepts public store URLs
  assert.equal(validatePlatformUrl('amazon', 'https://www.amazon.in/dp/B0EXAMPLE1').valid, true);
  assert.equal(
    validatePlatformUrl('flipkart', 'https://www.flipkart.com/quiet-monsoon/p/itm123').valid,
    true,
  );
  assert.equal(
    validatePlatformUrl('google_play_books', 'https://play.google.com/store/books/details?id=abc123')
      .valid,
    true,
  );
  assert.equal(validatePlatformUrl('kindle_kdp', 'https://www.amazon.com/dp/B0KINDLE01').valid, true);
});

test('computes authoritative remaining balance indicator and never fabricates ₹0 when unavailable', () => {
  const unavailable = computeAuthoritativeBalanceIndicator({
    projectId: 'PROJ-1',
    connected: true,
    connectedError: true,
    connectedPlan: null,
  });
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.label, 'Balance unavailable');
  assert.equal(unavailable.amountPaise, null);

  const due = computeAuthoritativeBalanceIndicator({
    projectId: 'PROJ-1',
    connected: true,
    connectedPlan: {
      id: 'CP-1',
      projectId: 'PROJ-1',
      revision: 1,
      agreedTotalPaise: 2_500_000,
      paidPaise: 1_000_000,
      outstandingPaise: 1_500_000,
      status: 'partially_paid',
      installments: [],
    } as never,
  });
  assert.equal(due.available, true);
  assert.equal(due.amountPaise, 1_500_000);
  assert.match(due.label, /15,000/);

  const paid = computeAuthoritativeBalanceIndicator({
    projectId: 'PROJ-1',
    connected: true,
    connectedPlan: {
      id: 'CP-1',
      projectId: 'PROJ-1',
      revision: 2,
      agreedTotalPaise: 2_500_000,
      paidPaise: 2_500_000,
      outstandingPaise: 0,
      status: 'paid',
      installments: [],
    } as never,
  });
  assert.equal(paid.available, true);
  assert.equal(paid.label, 'Fully paid');

  // Header indicators reflect pending approvals and ISBN summary accurately
  const project = createDemoProjects()[0];
  const agreements = createDemoAgreements();
  const ops = createDemoOps();
  const draftParts = createDefaultDraftParts(project);
  const cover = createInitialBookCoverState(project);
  const isbnRecords = createInitialIsbnRecords(project);
  const summary = computeBookProductionSummary(
    project,
    agreements,
    ops,
    true,
    undefined,
    draftParts,
    isbnRecords,
    cover,
  );
  const indicators = computeProjectHeaderIndicators({
    project,
    summary,
    draftParts,
    cover,
    isbnRecords,
    connected: true,
    connectedError: true,
    connectedPlan: null,
  });
  assert.equal(indicators.isbn.label, 'Not applied');
  assert.equal(indicators.balance.label, 'Balance unavailable');
});

test('deduplicates notifications cleanly by dedupeKey', () => {
  const first = appendDeduplicatedNotification([], {
    id: 'n1',
    dedupeKey: 'isbn_received:P1:E1',
    eventType: 'isbn_received',
    recipientRole: 'author',
    projectId: 'P1',
    authorId: 'A1',
    bookTitle: 'Book',
    targetStage: 'isbn',
    title: 'ISBN received',
    message: "Your book's ISBN has been received. You can view it in your publishing workspace.",
    read: false,
    readAt: null,
    createdAt: '2026-12-08T10:00:00.000Z',
  });
  const duplicate = appendDeduplicatedNotification(first, {
    ...first[0],
    id: 'n2',
    createdAt: '2026-12-08T10:05:00.000Z',
  });
  assert.equal(duplicate.length, 1);
  assert.equal(duplicate[0].id, 'n1');
});

test('enforces end-to-end backend security: author-only draft approvals, 3-option cover flow, ISBN allotment sharing, publishing safeguards, and cross-author isolation', async () => {
  const { db, files, production, workflow, uploadAndClear } = makeBackendFixtures();

  // Cross-author isolation: Author B cannot read Author A's project production state
  await assert.rejects(production.getState(authorB, 'PROJ-1'), { code: 'FORBIDDEN' });

  // 1. Draft part upload & send by admin
  const draftV1 = await uploadAndClear(admin, 'book_draft', 'part-1-v1.pdf', PDF_BYTES, 'draft-v1');
  let state = await production.updateDraftParts(
    admin,
    'PROJ-1',
    {
      action: 'attach_file',
      partId: 'PROJ-1-part-1',
      fileId: draftV1.id,
      sendImmediately: true,
    },
    'upload-p1-v1',
  );
  assert.equal(state.draftParts[0].status, 'awaiting_approval');

  // Admin MUST NOT be allowed to impersonate author approval
  await assert.rejects(
    production.decideDraftPart(
      admin,
      'PROJ-1',
      'PROJ-1-part-1',
      { decision: 'approved', version: 1, fileId: draftV1.id },
      'admin-impersonation',
    ),
    { code: 'FORBIDDEN' },
  );

  // Missing review version/file identity must fail closed.
  await assert.rejects(production.decideDraftPart(authorA,'PROJ-1','PROJ-1-part-1',
    {decision:'approved'},'missing-draft-version'),{code:'PRODUCTION_CONFLICT'});

  // Author cannot reject without meaningful feedback
  await assert.rejects(
    production.decideDraftPart(
      authorA,
      'PROJ-1',
      'PROJ-1-part-1',
      { decision: 'changes_requested', feedback: 'no', version: 1, fileId: draftV1.id },
      'author-short-feedback',
    ),
    { code: 'FEEDBACK_REQUIRED' },
  );

  // Author rejects with clear feedback -> notifies admin
  state = await production.decideDraftPart(
    authorA,
    'PROJ-1',
    'PROJ-1-part-1',
    {
      decision: 'changes_requested',
      feedback: 'Page 14 has a spacing issue in the chapter heading.',
      version: 1,
      fileId: draftV1.id,
    },
    'author-reject-v1',
  );
  assert.equal(state.draftParts[0].status, 'changes_requested');

  // Admin uploads revised draft without sending -> status becomes approval_needed_again
  const draftV2 = await uploadAndClear(admin, 'book_draft', 'part-1-v2.pdf', PDF_BYTES, 'draft-v2');
  state = await production.updateDraftParts(
    admin,
    'PROJ-1',
    {
      action: 'attach_file',
      partId: 'PROJ-1-part-1',
      fileId: draftV2.id,
      sendImmediately: false,
    },
    'upload-p1-v2',
  );
  assert.equal(state.draftParts[0].status, 'approval_needed_again');
  assert.equal(state.draftParts[0].history.length, 1);

  // Admin sends v2 and author approves
  await production.updateDraftParts(
    admin,
    'PROJ-1',
    { action: 'send_for_approval', partId: 'PROJ-1-part-1' },
    'send-p1-v2',
  );
  state = await production.decideDraftPart(
    authorA,
    'PROJ-1',
    'PROJ-1-part-1',
    { decision: 'approved', version: 2, fileId: draftV2.id },
    'author-approve-v2',
  );
  assert.equal(state.draftParts[0].status, 'approved');

  // Remove remaining empty draft parts so 1/1 parts are approved for publishing test later
  await production.updateDraftParts(admin, 'PROJ-1', { action: 'remove_part', partId: 'PROJ-1-part-2' }, 'rm-p2');
  await production.updateDraftParts(admin, 'PROJ-1', { action: 'remove_part', partId: 'PROJ-1-part-3' }, 'rm-p3');

  // 2. Book Cover: Author saves optional preferences with <= 200 KB reference image
  const refImg = await uploadAndClear(
    authorA,
    'cover_reference_image',
    'mood.png',
    PNG_BYTES,
    'author-ref-1',
    false,
  );
  state = await production.updateCover(
    authorA,
    'PROJ-1',
    {
      action: 'save_preferences',
      concept: 'Warm monsoon evening skyline',
      colors: 'Navy and copper',
      referenceFileIds: [refImg.id],
    },
    'save-cover-prefs',
  );
  assert.equal(state.cover.preferences.referenceImages.length, 1);

  // Admin uploads 2 of 3 cover options and sends them together
  const cover1 = await uploadAndClear(admin, 'cover_sample', 'option-1.png', PNG_BYTES, 'cover-1');
  const cover2 = await uploadAndClear(admin, 'cover_sample', 'option-2.png', PNG_BYTES, 'cover-2');
  await production.updateCover(
    admin,
    'PROJ-1',
    { action: 'upload_sample', slot: 'option_1', fileId: cover1.id },
    'up-c1',
  );
  await production.updateCover(
    admin,
    'PROJ-1',
    { action: 'upload_sample', slot: 'option_2', fileId: cover2.id },
    'up-c2',
  );
  state = await production.updateCover(admin, 'PROJ-1', { action: 'send_samples' }, 'send-covers');
  assert.equal(state.cover.approvalStatus, 'awaiting_selection');

  // A response must identify the exact file and version that the author reviewed.
  await assert.rejects(production.updateCover(authorA,'PROJ-1',{
    action:'author_response',responseAction:'approve',selectedSlot:'option_2'
  },'missing-cover-version'),{code:'PRODUCTION_CONFLICT'});
  await assert.rejects(production.updateCover(authorA,'PROJ-1',{
    action:'author_response',responseAction:'approve',selectedSlot:'option_2',version:2,fileId:cover2.id
  },'wrong-cover-version'),{code:'PRODUCTION_CONFLICT'});

  // Author selects preferred option (concept_selected != approved!)
  state = await production.updateCover(
    authorA,
    'PROJ-1',
    {
      action: 'author_response',
      responseAction: 'select_concept',
      selectedSlot: 'option_2',
      version: 1,
      fileId: cover2.id,
      feedback: 'I like Option 2. Please make the title slightly larger.',
    },
    'select-c2',
  );
  assert.equal(state.cover.approvalStatus, 'concept_selected');
  assert.equal(state.cover.approvedSlot, null);

  // Publishing safeguard blocks ready_for_printing before final cover approval & ISBN
  await assert.rejects(
    production.updatePublishing(
      admin,
      'PROJ-1',
      { action: 'update_step', step: 'ready_for_printing', completed: true },
      'pub-blocked-early',
    ),
    { code: 'PRODUCTION_CONFLICT' },
  );

  // Author approves Option 2 as final artwork
  state = await production.updateCover(
    authorA,
    'PROJ-1',
    {
      action: 'author_response',
      responseAction: 'approve',
      selectedSlot: 'option_2',
      version: 1,
      fileId: cover2.id,
      feedback: 'Looks great now.',
    },
    'approve-c2',
  );
  assert.equal(state.cover.approvalStatus, 'approved');
  assert.equal(state.cover.approvedSlot, 'option_2');

  // 3. Government ISBN tracking: Not applied -> Awaiting allotment -> ISBN received
  await production.updateIsbn(
    admin,
    'PROJ-1',
    { action: 'mark_applied', editionId: 'ED-PB', referenceNumber: 'GOV-ISBN-2026-01' },
    'isbn-apply-pb',
  );
  await production.updateIsbn(
    admin,
    'PROJ-1',
    { action: 'mark_not_required', editionId: 'ED-EB' },
    'isbn-not-req-eb',
  );

  const allotmentPdf = await uploadAndClear(
    admin,
    'isbn_allotment',
    'isbn-allotment-letter.pdf',
    PDF_BYTES,
    'allot-1',
  );

  // Rejects invalid ISBN-13 check digit
  await assert.rejects(
    production.updateIsbn(
      admin,
      'PROJ-1',
      {
        action: 'record_received',
        editionId: 'ED-PB',
        isbnNumber: '9789312345670',
        allotmentFileId: allotmentPdf.id,
      },
      'isbn-bad-check',
    ),
    { code: 'INVALID_ISBN_CHECKSUM' },
  );

  // Accepts valid ISBN-13 + official allotment letter, shares file with Author A, and sends exact notification
  state = await production.updateIsbn(
    admin,
    'PROJ-1',
    {
      action: 'record_received',
      editionId: 'ED-PB',
      isbnNumber: '9789312345672',
      allotmentFileId: allotmentPdf.id,
    },
    'isbn-receive-pb',
  );
  assert.equal(state.isbnByEdition['ED-PB'].status, 'isbn_received');
  assert.equal(state.isbnByEdition['ED-PB'].isbnNumber, '978-93-12345-67-2');

  // Author A can now obtain a download grant for the shared official ISBN allotment letter!
  const grantRes = await files.downloadGrant(authorA, 'PROJ-1', allotmentPdf.id);
  assert.ok(grantRes.grant);
  // Author B is still strictly denied
  await assert.rejects(files.downloadGrant(authorB, 'PROJ-1', allotmentPdf.id), {
    code: 'FORBIDDEN',
  });

  // Verify author notifications include the exact ISBN message and are isolated per author
  const authorANotifs = await production.listNotifications(authorA);
  const isbnNotif = authorANotifs.items.find((n: { eventType: string }) => n.eventType === 'isbn_received');
  assert.ok(isbnNotif);
  assert.equal(
    isbnNotif.message,
    "Your book's ISBN has been received. You can view it in your publishing workspace.",
  );
  const authorBNotifs = await production.listNotifications(authorB);
  assert.equal(authorBNotifs.items.length, 0);

  // 4. Publishing must not bypass existing final-file and commercial gates.
  await assert.rejects(production.updatePublishing(admin,'PROJ-1',
    {action:'update_step',step:'ready_for_printing',completed:true},'missing-final-review'),{code:'PRODUCTION_CONFLICT'});
  await db.runTransaction(async (tx) => {
    const project = (await tx.get('projects/PROJ-1')).data();
    tx.set('projects/PROJ-1',{...project,workflowRevision:1,milestones:{
      manuscript_review:{state:'approved',fileId:null}
    }});
  });
  const finalProof=await uploadAndClear(admin,'proof','complete-book.pdf',PDF_BYTES,'final-proof');
  const requested=await workflow.update(admin,'PROJ-1','advance',{
    milestone:'author_proof',decision:'awaiting_author',fileId:finalProof.id,expectedRevision:1
  },'send-final-proof');
  assert.equal(requested.milestones.author_proof.state,'awaiting_author');
  assert.ok(requested.milestones.author_proof.productionSource);
  const finalResponse=await workflow.update(authorA,'PROJ-1','advance',{
    milestone:'author_proof',decision:'approved',fileId:finalProof.id,expectedRevision:requested.workflowRevision
  },'approve-final-proof');
  const finalFile=await uploadAndClear(admin,'production','complete-production.pdf',PDF_BYTES,'final-file');
  await workflow.update(admin,'PROJ-1','advance',{
    milestone:'final_files',decision:'approved',fileId:finalFile.id,expectedRevision:finalResponse.workflowRevision
  },'approve-final-file');
  await assert.rejects(production.updatePublishing(admin,'PROJ-1',
    {action:'update_step',step:'ready_for_printing',completed:true},'missing-contract'),{code:'EVIDENCE_REQUIRED'});
  await db.runTransaction(async (tx) => {
    tx.set('ppms_trusted_completion_evidence/PROJ-1',{contract:{
      id:'AGR-1',revision:1,projectId:'PROJ-1',authorId:'AUTH-A',bookId:'BOOK-1',
      executed:true,editions:[{print:true,publish:true}],payment:'required',
      paymentSource:'authorized_offline',currency:'INR',amountMinor:10000
    }});
  });
  await assert.rejects(production.updatePublishing(admin,'PROJ-1',
    {action:'update_step',step:'ready_for_printing',completed:true},'missing-payment'),{code:'EVIDENCE_REQUIRED'});
  await db.runTransaction(async (tx) => {
    tx.set('project_payment_plans/PROJ-1',{
      agreementId:'AGR-1',agreementRevision:1,authorId:'AUTH-A',
      reconciliationStatus:'balanced',outstandingPaise:0,agreedTotalPaise:10000,status:'settled',paidPaise:10000
    });
  });
  // Fixture-only trusted evidence; never written by the production endpoint.
  state = await production.updatePublishing(
    admin,
    'PROJ-1',
    { action: 'update_step', step: 'ready_for_printing', completed: true },
    'pub-ready',
  );
  assert.ok(state.publishing.readyForPrintingAt);

  // Rejects private KDP dashboard URL
  await assert.rejects(
    production.updatePublishing(
      admin,
      'PROJ-1',
      {
        action: 'save_platform_link',
        platform: 'kindle_kdp',
        url: 'https://kdp.amazon.com/en_US/bookshelf',
      },
      'kdp-private-reject',
    ),
    { code: 'PRIVATE_PUBLISHER_URL_BLOCKED' },
  );

  // Accepts public Amazon store URL and triggers deduplicated purchase link notification
  state = await production.updatePublishing(
    admin,
    'PROJ-1',
    {
      action: 'save_platform_link',
      platform: 'amazon',
      url: 'https://www.amazon.in/dp/B0MONSOON01',
    },
    'amazon-public-ok',
  );
  assert.equal(state.publishing.platformLinks.amazon.status, 'live');
  assert.ok(state.publishing.availableOnlineAt);

  const afterLinkNotifs = await production.listNotifications(authorA);
  assert.ok(
    afterLinkNotifs.items.some(
      (n: { eventType: string }) => n.eventType === 'new_purchase_link_available',
    ),
  );
});
