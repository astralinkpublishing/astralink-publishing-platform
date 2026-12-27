import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PUBLISHING_SUBMENUS } from '../src/app/navigationCatalog.ts';
import { BASE_PLAN_CATALOG } from '../src/features/commercial/syntheticData.ts';
import { createDemoProjects } from '../src/features/projects/projectModel.ts';
import {
  AGREEMENT_CUSTOMIZATION_PLACEHOLDER,
  AUTHORITATIVE_PUBLISHING_PLANS,
  DEFAULT_AGREEMENT_SETTINGS,
  PLAN_CUSTOMIZATION_PLACEHOLDER,
  addAgreementComment,
  applyAgreementSettingsUpdate,
  authorRequestAgreementChanges,
  authorSignAgreement,
  authorStartAgreement,
  authorSubmitFourSectionReview,
  classifyAgreementFolder,
  publisherSignAndShare,
  resolveAgreementClauses,
  resolveTerms,
  transitionAgreement,
  updateDefaultPublishingTerms,
} from '../src/features/agreements/agreementModel.ts';
import { resolveAgreementPdfStatus } from '../src/features/agreements/agreementPdf.ts';
import { buildUnicodeAgreementHtml } from '../server/publishing-requests/unicode-agreement-pdf.mjs';

const AT = '2026-12-09T10:00:00.000Z';
const project = createDemoProjects()[0];

test('Agreements navigation exposes publishing plans and three request folders and Commercial has no duplicate Publishing requests menu', () => {
  const agreementFolders = PUBLISHING_SUBMENUS.agreements.map((item) => item.label);
  assert.deepEqual(agreementFolders, ['Requests', 'Publishing plans', 'In Progress', 'Completed']);

  const commercialSlugs = PUBLISHING_SUBMENUS.commercial.map((item) => item.slug);
  assert.equal(commercialSlugs.includes('requests'), false);
});

test('Authoritative publishing plan catalogue stays synced with BASE_PLAN_CATALOG pricing and deliverables', () => {
  const infinity = AUTHORITATIVE_PUBLISHING_PLANS.find((p) => p.id === 'Infinity');
  const elite = AUTHORITATIVE_PUBLISHING_PLANS.find((p) => p.id === 'Elite');
  assert.ok(infinity && elite);
  assert.equal(infinity.basePriceInr, BASE_PLAN_CATALOG.Infinity.basePriceInr);
  assert.equal(elite.basePriceInr, BASE_PLAN_CATALOG.Elite.basePriceInr);
  assert.equal(infinity.includedAuthorCopies, BASE_PLAN_CATALOG.Infinity.includedAuthorCopies);
  assert.equal(elite.includedAuthorCopies, BASE_PLAN_CATALOG.Elite.includedAuthorCopies);
});

test('Exact required placeholders for Section 03 Plan Customization and Section 04 Agreement Customization', () => {
  assert.equal(
    PLAN_CUSTOMIZATION_PLACEHOLDER,
    'Let us know if you would like any changes or additions to your publishing plan.',
  );
  assert.equal(
    AGREEMENT_CUSTOMIZATION_PLACEHOLDER,
    'Share any changes or special terms you would like us to consider.',
  );
});

test('Author onboarding starts agreement from authoritative plan without creating duplicates', () => {
  const started = authorStartAgreement(
    [],
    project,
    {
      planId: 'Elite',
      authorName: 'Aarav Mehta',
      authorEmail: 'aarav@example.com',
      bookTitle: project.title,
    },
    AT,
  );
  assert.equal(started.created, true);
  assert.equal(started.agreement.snapshot.plan, 'Elite');
  assert.equal(started.agreement.agreedTotalInr, 34500);
  assert.equal(started.agreement.signatureOrder, 'publisher_first');
  assert.equal(classifyAgreementFolder(started.agreement), 'requests');

  // Re-invoking for the same project must reuse the existing agreement (zero duplicates)
  const duplicate = authorStartAgreement(
    started.state,
    project,
    { planId: 'Infinity', authorName: 'Aarav Mehta' },
    AT,
  );
  assert.equal(duplicate.created, false);
  assert.equal(duplicate.state.length, 1);
  assert.equal(duplicate.agreement.id, started.agreement.id);
});

test('Four-section optional comments, two-way threads, publisher-first Sign & Share, revision invalidation, and execution', () => {
  const { state: s0, agreement } = authorStartAgreement(
    [],
    project,
    { planId: 'Infinity', authorName: 'Aarav Mehta', authorEmail: 'aarav@example.com' },
    AT,
  );

  // Author submits for review with optional comments in both Section 03 and Section 04
  let state = authorSubmitFourSectionReview(
    s0,
    agreement.id,
    project.authorId,
    {
      authorName: 'Aarav Mehta',
      planCustomizationComment: 'Can we add 5 extra paperback copies?',
      agreementCustomizationComment: 'Please confirm 30-day termination notice remains unchanged.',
    },
    '2026-12-09T10:15:00.000Z',
  );
  let current = state[0];
  assert.equal(current.status, 'submitted_by_author');
  assert.equal(current.planCustomizationThread?.length, 1);
  assert.equal(current.agreementCustomizationThread?.length, 1);
  // Comments NEVER silently modify contractual terms
  assert.equal(resolveTerms(current).authorCopiesIncluded, 10);

  // Publisher replies and logs a phone consultation summary
  state = addAgreementComment(
    state,
    agreement.id,
    'plan',
    {
      authorRole: 'publisher',
      authorName: 'Astralink Publishing Desk',
      body: 'Discussed over phone: we will include 15 complimentary copies at no extra charge.',
      kind: 'consultation_summary',
      channel: 'Phone',
    },
    '2026-12-09T11:00:00.000Z',
  );
  assert.equal(state[0].planCustomizationThread?.length, 2);
  assert.equal(state[0].planCustomizationThread?.[1].channel, 'Phone');

  // Publisher incorporates the agreed change via Agreement Settings -> creates Revision 2
  state = applyAgreementSettingsUpdate(
    state,
    agreement.id,
    {
      authorCopiesIncluded: 15,
      approvedAddendumPoints: 'Includes 5 bonus complimentary copies (15 total).',
      revisionReason: 'Added 5 bonus complimentary copies per phone consultation',
    },
    '2026-12-09T11:10:00.000Z',
  );
  assert.equal(state[0].snapshot.revision, 2);
  assert.equal(resolveTerms(state[0]).authorCopiesIncluded, 15);
  assert.equal(resolveAgreementPdfStatus(state[0]).code, 'DRAFT');

  // Publisher-first Sign & Share requires explicit consent
  assert.throws(() =>
    publisherSignAndShare(
      state,
      agreement.id,
      { publisherSignerName: 'Mayank Sharma', consentConfirmed: false },
      '2026-12-09T11:20:00.000Z',
    ),
  );

  state = publisherSignAndShare(
    state,
    agreement.id,
    {
      publisherSignerName: 'Mayank Sharma',
      publisherSignatoryDesignation: 'Founder · Astralink Publishing',
      consentConfirmed: true,
      signingWindowDays: 14,
    },
    '2026-12-09T11:25:00.000Z',
  );
  assert.equal(state[0].status, 'approved_by_admin');
  assert.equal(classifyAgreementFolder(state[0]), 'in_progress');
  assert.equal(resolveAgreementPdfStatus(state[0]).code, 'PUBLISHER_SIGNED');

  // Author requests changes -> returns to review & invalidates superseded publisher signature
  state = authorRequestAgreementChanges(
    state,
    agreement.id,
    project.authorId,
    { authorName: 'Aarav Mehta', note: 'Please adjust payment schedule to 50/50 installments.' },
    '2026-12-09T12:00:00.000Z',
  );
  assert.equal(state[0].status, 'submitted_by_author');
  assert.equal(state[0].execution, null);

  // Publisher updates schedule (Revision 3) and signs & shares again
  state = applyAgreementSettingsUpdate(
    state,
    agreement.id,
    { paymentScheduleNote: '50% advance · 50% on proof approval' },
    '2026-12-09T12:15:00.000Z',
  );
  assert.equal(state[0].snapshot.revision, 3);
  state = publisherSignAndShare(
    state,
    agreement.id,
    { publisherSignerName: 'Mayank Sharma', consentConfirmed: true },
    '2026-12-09T12:20:00.000Z',
  );

  // Author completes electronic acceptance -> Executed & immutable
  state = authorSignAgreement(
    state,
    agreement.id,
    project.authorId,
    { signerName: 'Aarav Mehta', signerEmail: 'aarav@example.com', consent: true },
    '2026-12-09T13:00:00.000Z',
  );
  assert.equal(state[0].status, 'signed_and_executed');
  assert.equal(classifyAgreementFolder(state[0]), 'completed');
  assert.equal(resolveAgreementPdfStatus(state[0]).code, 'EXECUTED');

  // Executed agreements cannot be modified via Agreement Settings
  assert.throws(
    () => applyAgreementSettingsUpdate(state, agreement.id, { agreedTotalInr: 99999 }, '2026-12-09T14:00:00.000Z'),
    /permanently locked/i,
  );
});

test('Master Default Publishing Terms require confirmation and apply to future agreements only', () => {
  const { state: s0, agreement } = authorStartAgreement(
    [],
    project,
    { planId: 'Infinity', authorName: 'Aarav Mehta' },
    AT,
  );
  const originalClause1 = resolveAgreementClauses(s0[0], DEFAULT_AGREEMENT_SETTINGS)[0].heading;

  // Unconfirmed master update must fail
  assert.throws(() =>
    updateDefaultPublishingTerms(
      DEFAULT_AGREEMENT_SETTINGS,
      DEFAULT_AGREEMENT_SETTINGS.defaultTermsSections,
      false,
      AT,
    ),
  );

  const updatedClauses = DEFAULT_AGREEMENT_SETTINGS.defaultTermsSections.map((c, idx) =>
    idx === 0 ? { ...c, heading: '1. Updated Future Grant Clause' } : c,
  );
  const nextSettings = updateDefaultPublishingTerms(
    DEFAULT_AGREEMENT_SETTINGS,
    updatedClauses,
    true,
    '2026-12-10T09:00:00.000Z',
  );
  assert.equal(nextSettings.defaultTermsVersion, 2);

  // Existing agreement keeps its own captured clauses unchanged
  assert.equal(resolveAgreementClauses(s0[0], nextSettings)[0].heading, originalClause1);

  // New future agreement receives the updated master clauses
  const otherProject = { ...createDemoProjects()[1], state: 'active' as const, publishedDemo: false };
  const future = authorStartAgreement(
    s0,
    otherProject,
    { planId: 'Elite', authorName: 'Meera Kapoor', settings: nextSettings },
    '2026-12-10T10:00:00.000Z',
  );
  assert.equal(future.agreement.defaultTermsVersionApplied, 2);
  assert.equal(
    resolveAgreementClauses(future.agreement, nextSettings)[0].heading,
    '1. Updated Future Grant Clause',
  );

  // Cancelled agreement is classified into archived folder
  const cancelled = transitionAgreement(s0, project, agreement.id, 'cancel', '2026-12-10T11:00:00.000Z');
  assert.equal(classifyAgreementFolder(cancelled[0]), 'archived');
  assert.equal(resolveAgreementPdfStatus(cancelled[0]).code, 'ARCHIVED');
});

test('Unicode Agreement PDF HTML renders editorial brand colors, escapes XSS, distinguishes status, and never fakes certified digital signatures', () => {
  const html = buildUnicodeAgreementHtml(
    {
      payload: {
        bookTitle: 'The <script>alert(1)</script> Book',
        authorName: 'Author & Co.',
        approvedRevision: 2,
        agreedTotalPaise: 1850000,
        selectedPlanSnapshot: {
          planName: 'Infinity',
          royaltyTerms: '100% net profit royalty',
          includedServices: ['Formatting', 'ISBN'],
          deliverables: ['Paperback', 'eBook'],
        },
        legalDocument: { text: 'Clause 1: Author retains 100% copyright.' },
      },
      authorSignature: {
        typedName: 'Author Name',
        verifiedEmail: 'author@example.com',
        signedAt: AT,
        approvedCanonicalSha256: 'sha256:abc',
      },
      publisherSignature: {
        typedName: 'Publisher Name',
        verifiedEmail: 'publisher@example.com',
        signedAt: AT,
        approvedCanonicalSha256: 'sha256:abc',
      },
      executionRef: 'AST-EXEC-001',
      evidenceSha256: 'sha256:def',
    },
    { latinFontUri: 'data:font/ttf;base64,AA==', devanagariFontUri: 'data:font/ttf;base64,AA==' },
  );

  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assert.equal(html.includes('#0A2A66'), true);
  assert.equal(html.includes('#CE6C2F'), true);
  assert.equal(html.includes('EXECUTED AGREEMENT'), true);
  assert.equal(html.includes('not a certified digital signature or Aadhaar eSign'), true);
});
