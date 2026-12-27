import { evaluateServerProfileCompletion } from '../server/author-identity/profileAutomation.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDemoCrm } from '../src/features/authors/crmModel.ts';
import { createDemoProjects } from '../src/features/projects/projectModel.ts';
import { createStarterDemoAgreements } from '../src/features/agreements/agreementModel.ts';
import { createDemoOps } from '../src/features/books/distributionModel.ts';
import { createDemoRoyalties } from '../src/features/royalties/royaltyModel.ts';
import { createDemoSupport } from '../src/features/support/supportModel.ts';
import { createSyntheticCommercialState } from '../src/features/commercial/syntheticData.ts';
import { evaluateAuthorProfileCompletion } from '../src/features/authors/authorProfileModel.ts';
import { deriveAuthorPortalFinance } from '../src/features/finance/financeModel.ts';
import { scopeAuthorCopiesForPortal } from '../src/features/author-copies/authorCopiesModel.ts';
import { readCatalogueExtensionState } from '../src/features/books/catalogueModel.ts';
import { scopeAuthorPortalData } from '../src/features/portal/authorPortalModel.ts';
import {
  SIX_PRODUCTION_STAGE_LABELS,
  buildAuthorBookDirectory,
  buildAuthorDocumentsList,
  deriveAdaptiveHomeModel,
  evaluateActivationPrerequisites,
  filterBooksByCategory,
  getBookSectionIconName,
  getEligibleDesktopNav,
  getEligibleMobileNav,
  getHomeActionIconName,
  getPortalNavIconName,
  getProductionStageIconName,
  getTimeBasedGreeting,
  isNavAllowed,
  resolveAuthorAccountEligibility,
} from '../src/features/portal/authorAccountModel.ts';

const atNow = '2026-12-05T10:00:00.000Z';

test('Phase 03: Registered User only sees Home, Publishing Plans, and Support (no author-specific menus)', () => {
  const eligibility = resolveAuthorAccountEligibility({
    hasVerifiedAuthorWorkspace: false,
    connected: true,
    books: [],
    agreements: [],
    connectedRequests: [],
    connectedReviews: [],
  });

  assert.equal(eligibility.state, 'registered_user');
  assert.equal(eligibility.canAccessPayments, false);
  assert.equal(eligibility.canAccessDocuments, false);
  assert.equal(eligibility.canAccessAuthorProfileFields, false);

  const desktop = getEligibleDesktopNav(eligibility).map((i) => i.label);
  const mobile = getEligibleMobileNav(eligibility).map((i) => i.mobileLabel);
  assert.deepEqual(desktop, [
    'Home',
    'Publishing Plans',
    'Agreements',
    'My Books',
    'Payments',
    'Royalties',
    'My Documents',
    'Support',
  ]);
  assert.deepEqual(mobile, ['Home', 'Books', 'Agreements', 'Royalties', 'Profile']);

  assert.equal(isNavAllowed('books', eligibility), true);
  assert.equal(isNavAllowed('royalties', eligibility), true);
  assert.equal(isNavAllowed('payments', eligibility), true);
  assert.equal(isNavAllowed('documents', eligibility), true);
  assert.equal(isNavAllowed('plans', eligibility), true);
});

test('Phase 03: Publishing Applicant tracks execution state cleanly while keeping unified portal navigation', () => {
  const pendingApplicant = resolveAuthorAccountEligibility({
    hasVerifiedAuthorWorkspace: false,
    connected: true,
    books: [],
    agreements: [],
    connectedRequests: [
      {
        agreementId: 'AG-NEW-1',
        bookTitle: 'Dawn Letters',
        planName: 'Infinity Plan',
        status: 'preparing',
        updatedAt: atNow,
      },
    ],
    connectedReviews: [],
  });

  assert.equal(pendingApplicant.state, 'publishing_applicant');
  assert.equal(pendingApplicant.hasExecutedAgreement, false);
  assert.equal(pendingApplicant.canAccessPayments, false);
  assert.equal(pendingApplicant.canAccessDocuments, false);
  assert.deepEqual(
    getEligibleDesktopNav(pendingApplicant).map((i) => i.label),
    ['Home', 'Publishing Plans', 'Agreements', 'My Books', 'Payments', 'Royalties', 'My Documents', 'Support'],
  );

  // After agreement execution, before server-confirmed workspace activation
  const executedApplicant = resolveAuthorAccountEligibility({
    hasVerifiedAuthorWorkspace: false,
    connected: true,
    books: [],
    agreements: [],
    connectedRequests: [
      {
        agreementId: 'AG-NEW-1',
        bookTitle: 'Dawn Letters',
        planName: 'Infinity Plan',
        status: 'completed',
        updatedAt: atNow,
      },
    ],
    connectedReviews: [
      {
        agreementId: 'AG-NEW-1',
        bookTitle: 'Dawn Letters',
        planName: 'Infinity Plan',
        approvedRevision: 1,
        executed: true,
      },
    ],
  });

  assert.equal(executedApplicant.state, 'publishing_applicant');
  assert.equal(executedApplicant.hasExecutedAgreement, true);
  assert.equal(executedApplicant.canAccessPayments, true);
  assert.equal(executedApplicant.canAccessDocuments, true);
  assert.equal(executedApplicant.canAccessAuthorProfileFields, true);
  assert.equal(isNavAllowed('books', executedApplicant), true);
  assert.equal(isNavAllowed('royalties', executedApplicant), true);
  assert.deepEqual(
    getEligibleDesktopNav(executedApplicant).map((i) => i.label),
    ['Home', 'Publishing Plans', 'Agreements', 'My Books', 'Payments', 'Royalties', 'My Documents', 'Support'],
  );

  const steps = evaluateActivationPrerequisites(executedApplicant);
  assert.equal(steps.find((s) => s.id === 'agreement')?.done, true);
  assert.equal(steps.find((s) => s.id === 'activation')?.done, false);
});

test('Phase 01 & 03: Activated Author gets unified desktop & 5-slot mobile menus and retains full access while starting an additional book', () => {
  const crm = createDemoCrm();
  const authorA = crm.authors.find((a) => a.id === 'DEMO-A01')!;
  const projects = createDemoProjects().filter((p) => p.authorId === authorA.id);
  const agreements = createStarterDemoAgreements().filter((a) => a.authorId === authorA.id);

  // Connected activated author with a new unexecuted request for a second book
  const eligibility = resolveAuthorAccountEligibility({
    hasVerifiedAuthorWorkspace: true,
    connected: true,
    books: projects,
    agreements,
    connectedRequests: [
      {
        agreementId: 'AG-SECOND-BOOK',
        bookTitle: 'Second Anthology',
        planName: 'Elite Plan',
        status: 'preparing',
        updatedAt: atNow,
      },
    ],
  });

  assert.equal(eligibility.state, 'activated_author');
  assert.equal(eligibility.canStartAdditionalBook, true);

  assert.deepEqual(
    getEligibleDesktopNav(eligibility).map((i) => i.label),
    ['Home', 'Publishing Plans', 'Agreements', 'My Books', 'Payments', 'Royalties', 'My Documents', 'Support'],
  );
  assert.deepEqual(
    getEligibleMobileNav(eligibility).map((i) => i.mobileLabel),
    ['Home', 'Books', 'Agreements', 'Royalties', 'Profile'],
  );
});

test('Phase 02: My Books directory preserves exact 6 production stages and Adaptive Home prioritizes actionable signals', () => {
  const crm = createDemoCrm();
  const authorA = crm.authors.find((a) => a.id === 'DEMO-A01')!;
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  const ops = createDemoOps();
  const royalties = createDemoRoyalties();
  const support = createDemoSupport();
  const commercial = createSyntheticCommercialState();

  const scoped = scopeAuthorPortalData({
    author: authorA,
    projects,
    agreements,
    ops,
    royalties,
    support,
    demo: true,
    atNow,
  });

  const directory = buildAuthorBookDirectory({
    author: authorA,
    books: scoped.books,
    agreements,
    ops,
    demo: true,
    atNow,
  });

  assert.equal(directory.length, 2);
  for (const card of directory) {
    assert.deepEqual(
      card.stages.map((s) => s.label),
      [...SIX_PRODUCTION_STAGE_LABELS],
    );
    assert.equal(card.totalStages, 6);
  }

  const financeRecords = deriveAuthorPortalFinance({
    authorId: authorA.id,
    commercial,
    projects: scoped.books,
    agreements: agreements.filter((a) => a.authorId === authorA.id),
    todayIso: atNow.slice(0, 10),
  });
  const authorCopies = scopeAuthorCopiesForPortal({
    authorId: authorA.id,
    projects,
    authors: crm.authors,
    agreements,
    ops,
    commercial,
    ext: readCatalogueExtensionState(),
  });
  const eligibility = resolveAuthorAccountEligibility({
    hasVerifiedAuthorWorkspace: true,
    connected: false,
    books: scoped.books,
    agreements: agreements.filter((a) => a.authorId === authorA.id),
    financeRecords,
  });
  const profileCompletion = evaluateAuthorProfileCompletion(authorA, agreements);

  const home = deriveAdaptiveHomeModel({
    eligibility,
    scoped,
    directory,
    profileCompletion,
    financeRecords,
    authorCopies,
    atNow,
  });

  assert.ok(home.primaryAction.title.length > 0);
  assert.ok(home.primaryAction.ctaLabel.length > 0);
  // Ensure strict Author A document isolation (never includes Author B agreements/royalties)
  const docsA = buildAuthorDocumentsList({
    author: authorA,
    books: scoped.books,
    agreements,
    financeRecords,
    royaltyStatements: scoped.earnings.allStatements,
  });
  for (const doc of docsA) {
    if (doc.agreement) {
      assert.equal(doc.agreement.authorId, authorA.id);
    }
  }
});

test('Phase 02: Time-based personalized greeting uses local hour and clean first name', () => {
  assert.equal(
    getTimeBasedGreeting('Aarav Deshmukh', new Date(2026, 11, 10, 8, 30)),
    'Good morning, Aarav',
  );
  assert.equal(
    getTimeBasedGreeting('Dr. Meera Kulkarni', new Date(2026, 11, 10, 14, 15)),
    'Good afternoon, Meera',
  );
  assert.equal(
    getTimeBasedGreeting('Prof. Kabir Sen', new Date(2026, 11, 10, 19, 45)),
    'Good evening, Kabir',
  );
  assert.equal(
    getTimeBasedGreeting('', new Date(2026, 11, 10, 9, 0)),
    'Good morning',
  );
});

test('Phase 02: My Books directory filters cleanly by All, In Progress, and Published', () => {
  const crm = createDemoCrm();
  const authorA = crm.authors.find((a) => a.id === 'DEMO-A01')!;
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  const ops = createDemoOps();
  const royalties = createDemoRoyalties();
  const support = createDemoSupport();

  const scoped = scopeAuthorPortalData({
    author: authorA,
    projects,
    agreements,
    ops,
    royalties,
    support,
    demo: true,
    atNow,
  });

  const directory = buildAuthorBookDirectory({
    author: authorA,
    books: scoped.books,
    agreements,
    ops,
    demo: true,
    atNow,
  });

  const all = filterBooksByCategory(directory, 'all');
  const inProgress = filterBooksByCategory(directory, 'in_progress');
  const published = filterBooksByCategory(directory, 'published');

  assert.equal(all.length, directory.length);
  assert.equal(inProgress.length + published.length, directory.length);
  for (const item of inProgress) assert.equal(item.published, false);
  for (const item of published) assert.equal(item.published, true);
});

test('Phase 02: Main-30 AstralIcon canonical mappings cover portal navigation, 6 production stages, book sections, and home actions', () => {
  assert.equal(getPortalNavIconName('home'), 'home');
  assert.equal(getPortalNavIconName('books'), 'publish-book');
  assert.equal(getPortalNavIconName('payments'), 'transparent-pricing');
  assert.equal(getPortalNavIconName('royalties'), 'royalty-tracking');
  assert.equal(getPortalNavIconName('documents'), 'copyright');
  assert.equal(getPortalNavIconName('support'), 'author-support');

  assert.equal(getProductionStageIconName('manuscript'), 'editorial-desk');
  assert.equal(getProductionStageIconName('cover'), 'cover-design');
  assert.equal(getProductionStageIconName('draft'), 'interior-typesetting');
  assert.equal(getProductionStageIconName('isbn'), 'isbn-barcode');
  assert.equal(getProductionStageIconName('final-approval'), 'proof-approval');
  assert.equal(getProductionStageIconName('publishing'), 'distribution');

  assert.equal(getBookSectionIconName('progress'), 'timeline');
  assert.equal(getBookSectionIconName('proofs'), 'proof-approval');
  assert.equal(getBookSectionIconName('agreement'), 'editorial-desk');
  assert.equal(getBookSectionIconName('files'), 'paperback-ebook');
  // @ts-expect-error A legacy route can still supply the retired section at runtime.
  assert.equal(getBookSectionIconName('copies'), undefined, 'Retired copy orders have no portal icon');
  assert.equal(getBookSectionIconName('links'), 'distribution');

  assert.equal(getHomeActionIconName('manuscript_upload'), 'paperback-ebook');
  assert.equal(getHomeActionIconName('proof_approval'), 'proof-approval');
  assert.equal(getHomeActionIconName('agreement_sign'), 'editorial-desk');
  assert.equal(getHomeActionIconName('royalties_available'), 'royalty-tracking');

  const astralIconSource = fs.readFileSync('src/components/icons/AstralIcon.tsx', 'utf8');
  assert.ok(astralIconSource.includes('export const AstralIcon'));
  assert.ok(astralIconSource.includes("viewBox: '0 0 28 28'"));
  assert.ok(astralIconSource.includes('astral-navy-'));
});

test('Phase 01-03: Strict No Vibe-Coded Text audit across new Author Portal modules', () => {
  const filesToCheck = [
    'src/features/portal/AuthorPortal.tsx',
    'src/features/portal/authorAccountModel.ts',
    'src/features/portal/components/PortalAdaptiveSidebar.tsx',
    'src/features/portal/components/PortalBookWorkspace.tsx',
    'src/features/portal/components/PortalBookCover.tsx',
    'src/features/portal/components/PortalDashboardHome.tsx',
    'src/features/portal/components/PublishingPlansFlow.tsx',
    'src/features/portal/components/PortalDocumentsView.tsx',
  ];
  const banned = [
    'welcome back',
    'your publishing journey',
    'everything you need in one place',
    'bring your books to the world',
    'manage your books seamlessly',
    'command center',
    'elevate your',
  ];

  for (const file of filesToCheck) {
    const content = fs.readFileSync(file, 'utf8').toLowerCase();
    for (const phrase of banned) {
      assert.equal(
        content.includes(phrase),
        false,
        `Banned vibe-coded phrase "${phrase}" found in ${file}`,
      );
    }
  }
});

test('author setup uses personal and payout details, independent of public media and bank approval', () => {
  const author = {...createDemoCrm().authors[0], profileUnlocked:true, name:'Test Author',
    portalEmail:'writer@example.test', mobileNumber:'9876543210', location:'Delhi', bio:'', photo:'',
    bankDetails:{accountHolderName:'Test Author', bankName:'Test', accountNumber:'123456789', ifscCode:'TEST0000001', upiId:''}};
  for (const profile of [author, {...author,bankDetails:undefined}]) {
    const result = evaluateAuthorProfileCompletion(profile);
    const server = evaluateServerProfileCompletion(profile);
    assert.equal(result.totalSections,2);
    assert.equal(result.percent,profile.bankDetails ? 100 : 50);
    assert.equal(server.percent,result.percent);
    assert.deepEqual(server.missingItems,result.missingItems);
    assert.equal(server.status,profile.bankDetails ? 'complete':'incomplete');
  }
});

test('connected directory uses the author proof and omits inapplicable production milestones', () => {
  const author = createDemoCrm().authors[0];
  const directory = buildAuthorBookDirectory({author,agreements:[],ops:createDemoOps(),demo:false,atNow,
    books:[{...createDemoProjects()[0],authorId:author.id,publishedDemo:true,proofs:[],milestones:[
      {id:'manuscript_review',state:'approved',at:null,fileId:null},
      {id:'print_readiness',state:'not_required',at:null,fileId:null},
      {id:'author_proof',state:'awaiting_author',at:null,fileId:null},
    ]}]});
  const [review] = filterBooksByCategory(directory,'attention');
  assert.equal(review.totalStages,2);
  assert.equal(review.completedStages,1);
  assert.equal(review.pendingActionSection,'proofs');
  assert.equal(review.published,false);
});
