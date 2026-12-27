import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { User } from 'firebase/auth';
import { describe, expect, it } from 'vitest';
import { BOOK_WORKSPACE_SECTIONS } from '../../src/lib/bookWorkspaceSections';
import { AuthorProjectWorkspace } from '../../src/components/account/AuthorProjectWorkspace';
import { buildProjectJourneyCards } from '../../src/components/account/PublishingJourney';
import { PUBLISHING_PLANS } from '../../src/data/publishingData';
import {
  deriveProjectStageSummary,
  evaluateProjectModules,
  extractLiveDistributionLinks,
  type AuthorPortalWorkspaceSnapshot,
  type ProjectWorkspaceDetails,
  type WorkspaceProject,
} from '../../src/features/account/authorProjectWorkspaceClient';
import type { CanonicalRequestStatus } from '../../src/features/agreements/canonicalRequestClient';
import type { AccountOrderSummary } from '../../src/services/zohoPaymentsClient';

const mockUser = { uid: 'author-u1', emailVerified: true } as User;

const orbitPlan = PUBLISHING_PLANS.find((p) => p.id === 'orbit')!;
const starlitePlan = PUBLISHING_PLANS.find((p) => p.id === 'starlite')!;

function makeProject(overrides: Partial<WorkspaceProject> = {}): WorkspaceProject {
  return {
    id: 'proj-orbit-1',
    title: 'Shadows of Jaipur',
    stage: 'cover_design',
    state: 'active',
    plan: { name: 'Orbit' },
    versions: [],
    editions: [
      { id: 'ed-pb', format: 'Paperback', language: 'English', isbnStatus: 'applied' },
      { id: 'ed-eb', format: 'eBook', language: 'English', isbnStatus: 'not_started' },
    ],
    milestones: [
      { id: 'manuscript', label: 'Manuscript review', state: 'approved' },
      { id: 'cover', label: 'Cover design', state: 'in_progress', actionRequired: true },
    ],
    actionRequired: ['cover'],
    ...overrides,
  };
}

describe('U01 unified author project card — activation & multi-book isolation', () => {
  it('keeps workspace locked until both verified agreement execution and server entitlement match', () => {
    const req: CanonicalRequestStatus = {
      agreementId: 'ag-101',
      bookTitle: 'Shadows of Jaipur',
      planName: 'Orbit',
      status: 'completed',
      progress: { milestone: 'signed', executionVerified: true },
    };

    // Executed agreement but NO server entitlement yet -> workspace must stay locked
    const withoutEntitlement = buildProjectJourneyCards({
      plans: PUBLISHING_PLANS,
      orders: [],
      requests: [req],
      intent: null,
      entitlement: null,
      workspace: null,
      balances: {},
    });
    expect(withoutEntitlement).toHaveLength(1);
    expect(withoutEntitlement[0].workspaceActivated).toBe(false);

    // Entitlement exists for a DIFFERENT agreement -> workspace must stay locked
    const wrongAgreementEntitlement = buildProjectJourneyCards({
      plans: PUBLISHING_PLANS,
      orders: [],
      requests: [req],
      intent: null,
      entitlement: { agreementIds: ['ag-other'], planName: 'Orbit' },
      workspace: null,
      balances: {},
    });
    expect(wrongAgreementEntitlement[0].workspaceActivated).toBe(false);

    // Matching entitlement + verified execution -> workspace unlocks
    const authorized = buildProjectJourneyCards({
      plans: PUBLISHING_PLANS,
      orders: [],
      requests: [req],
      intent: null,
      entitlement: { agreementIds: ['ag-101'], planName: 'Orbit' },
      workspace: null,
      balances: {},
    });
    expect(authorized[0].workspaceActivated).toBe(true);
  });

  it('keeps project cards scoped to the book and excludes provider invoice data', () => {
    const reqOrbit: CanonicalRequestStatus = {
      agreementId: 'ag-orbit',
      bookTitle: 'Shadows of Jaipur',
      planName: 'Orbit',
      status: 'completed',
      progress: { milestone: 'signed', executionVerified: true },
    };
    const reqStarlite: CanonicalRequestStatus = {
      agreementId: 'ag-starlite',
      bookTitle: 'Monsoon Notes',
      planName: 'Starlite',
      status: 'completed',
      progress: { milestone: 'signed', executionVerified: true },
    };
    const workspace: AuthorPortalWorkspaceSnapshot = {
      authorId: 'auth-1',
      accountStatus: 'active',
      author: { id: 'auth-1', name: 'Meera Rao', executedAgreementIds: ['ag-orbit', 'ag-starlite'] },
      projects: [
        makeProject({ id: 'proj-orbit', title: 'Shadows of Jaipur', plan: { name: 'Orbit' } }),
        makeProject({
          id: 'proj-starlite',
          title: 'Monsoon Notes',
          plan: { name: 'Starlite' },
          editions: [{ id: 'ed-eb', format: 'eBook', language: 'English' }],
        }),
        makeProject({ id: 'proj-legacy', title: 'Desert Verses', plan: { name: 'Galaxy' } }),
      ],
      agreements: [
        { id: 'ag-orbit', projectId: 'proj-orbit', status: 'signed_and_executed' },
        { id: 'ag-starlite', projectId: 'proj-starlite', status: 'signed_and_executed' },
        { id: 'ag-legacy', projectId: 'proj-legacy', status: 'signed_and_executed' },
      ],
      publishingRequests: [
        { id: 'ag-orbit', projectId: 'proj-orbit', bookTitle: 'Shadows of Jaipur' },
        { id: 'ag-starlite', projectId: 'proj-starlite', bookTitle: 'Monsoon Notes' },
      ],
      royalties: [],
      actionRequired: [],
    };
    const orders = [
      {
        orderId: 'ord-1',
        orderType: 'plan',
        verified: true,
        status: 'paid',
        env: 'live',
        agreementId: 'ag-orbit',
        invoiceReady: true,
        zohoBooksInvoiceId: 'inv-orbit',
        zohoBooksInvoiceNumber: 'INV-001',
        totalAmount: 4719,
      },
    ] as AccountOrderSummary[];

    const cards = buildProjectJourneyCards({
      plans: PUBLISHING_PLANS,
      orders,
      requests: [reqOrbit, reqStarlite],
      intent: null,
      entitlement: { agreementIds: ['ag-orbit', 'ag-starlite'] },
      workspace,
      balances: {},
    });

    expect(cards).toHaveLength(3);
    expect(cards.map((c) => c.bookTitle)).toEqual([
      'Shadows of Jaipur',
      'Monsoon Notes',
      'Desert Verses',
    ]);
    expect(cards.map(c => c.project?.id)).toEqual(['proj-orbit','proj-starlite','proj-legacy']);
    for (const card of cards) expect(card).not.toHaveProperty('verifiedInvoices');
    expect(JSON.stringify(cards.slice(1))).not.toContain('inv-orbit');
    expect(cards.every((c) => c.workspaceActivated)).toBe(true);
  });
});

describe('U01 module capabilities, stage derivation & UI rendering', () => {
  it('excludes copy ordering for print and eBook plans while preserving manuscript access', () => {
    const ebookModules = evaluateProjectModules({
      activated: true,
      hasConnectedProject: true,
      plan: starlitePlan,
      planName: 'Starlite',
      project: makeProject({
        id: 'proj-eb',
        plan: { name: 'Starlite' },
        editions: [{ id: 'ed-eb', format: 'eBook', language: 'English' }],
      }),
    });
    expect(ebookModules.map(m => m.id)).not.toContain('copies');
    expect(ebookModules.find((m) => m.id === 'manuscript')?.availability).toBe('enabled');

    const printModules = evaluateProjectModules({
      activated: true,
      hasConnectedProject: true,
      plan: orbitPlan,
      planName: 'Orbit',
      project: makeProject(),
    });
    expect(printModules.map(m => m.id)).not.toContain('copies');
    expect(printModules.every((m) => m.availability === 'enabled')).toBe(true);

    const lockedModules = evaluateProjectModules({
      activated: false,
      hasConnectedProject: false,
      plan: orbitPlan,
    });
    expect(lockedModules.every((m) => m.availability === 'locked')).toBe(true);
  });

  it('derives real stage and next action from production draft approvals and validates HTTPS distribution links', () => {
    const details: ProjectWorkspaceDetails = {
      production: {
        draftParts: [
          { id: 'part-1', title: 'Chapters 1–5', status: 'approved' },
          { id: 'part-2', title: 'Chapters 6–10', status: 'awaiting_approval' },
        ],
        cover: { approvalStatus: 'approved' },
        isbnByEdition: {},
        publishing: {
          platformLinks: {
            amazon: { url: 'https://www.amazon.in/dp/B0EXAMPLE' },
            unsafe: { url: 'javascript:alert(1)' },
            httpOnly: { url: 'http://insecure.example.com' },
          },
        },
      },
      productionError: false,
      manuscripts: [],
      coverBriefs: [],
      corrections: [],
      submissionsError: false,
      files: [],
      filesError: false,
      copyEditions: [],
      copyOrders: [],
      signedTerms: null,
      commercialError: false,
      paymentAcknowledgments: [],
      agreementPdfRevision: null,
    };

    const links = extractLiveDistributionLinks(details.production);
    expect(links).toHaveLength(1);
    expect(links[0].label).toBe('Amazon India');

    const awaitingSummary = deriveProjectStageSummary({
      project: makeProject(),
      details: {
        ...details,
        production: {
          ...details.production!,
          publishing: { platformLinks: {} },
        },
      },
    });
    expect(awaitingSummary.actionRequired).toBe(true);
    expect(awaitingSummary.nextActionTab).toBe('editing');
    expect(awaitingSummary.nextActionLabel).toContain('1 formatted draft part');
  });

  it('groups all eight modules into five book sections and collapses cleanly', () => {
    const collapsedMarkup = renderToStaticMarkup(
      createElement(AuthorProjectWorkspace, {
        user: mockUser,
        apiOrigin: 'https://api.example.com',
        portalUrl: '/portal/',
        bookTitle: 'Shadows of Jaipur',
        plan: orbitPlan,
        planName: 'Orbit',
        agreementId: 'ag-orbit',
        project: makeProject(),
        royalties: [],
        workspaceActions: [],
        defaultExpanded: false,
      }),
    );
    expect(collapsedMarkup).toContain('Open project workspace');
    expect(collapsedMarkup).not.toContain('role="tablist"');

    const expandedMarkup = renderToStaticMarkup(
      createElement(AuthorProjectWorkspace, {
        user: mockUser,
        apiOrigin: 'https://api.example.com',
        portalUrl: '/portal/',
        bookTitle: 'Shadows of Jaipur',
        plan: orbitPlan,
        planName: 'Orbit',
        agreementId: 'ag-orbit',
        project: makeProject(),
        royalties: [],
        workspaceActions: [],
        defaultExpanded: true,
      }),
    );
    expect(expandedMarkup).toContain('Collapse workspace');
    expect(expandedMarkup).toContain('role="tablist"');
    const tabs = [...expandedMarkup.matchAll(/<button[^>]*role="tab"[^>]*>(.*?)<\/button>/gs)];
    expect(tabs.map(match => match[1].match(/<span>([^<]+)<\/span>/)?.[1])).toEqual([
      'Progress', 'Proofs', 'Agreement', 'Files', 'Listings',
    ]);
    expect(BOOK_WORKSPACE_SECTIONS.map(section => section.modules)).toEqual([
      ['overview', 'royalties'], ['cover', 'editing', 'production'], ['documents'],
      ['manuscript'], ['distribution'],
    ]);
    expect(expandedMarkup).not.toContain('Loading...');
  });
});

import {
  buildDistributionChannelList,
  canSubmitNewManuscript,
  createEmptyProjectDetails,
  validateClientUploadFile,
  validateExternalManuscriptUrl,
} from '../../src/features/account/authorProjectWorkspaceClient';

describe('U02 inline workspace validation, zero-due test settlement & production integrity', () => {
  it('never marks a project Published based on publishedDemo alone without verified live links or publishedAt', () => {
    const demoOnlyProject = makeProject({
      stage: 'formatting',
      publishedDemo: true,
      milestones: [{ id: 'manuscript', label: 'Manuscript review', state: 'approved' }],
      actionRequired: [],
    });
    const summary = deriveProjectStageSummary({
      project: demoOnlyProject,
      details: createEmptyProjectDetails(),
    });
    expect(summary.currentStageLabel).not.toBe('Published');
    expect(summary.currentStageLabel).toBe('Formatting');
  });

  it('enforces client-side upload limits, external link HTTPS validation, and manuscript resubmission gating', () => {
    const validDocx = { name: 'novel.docx', size: 500_000 } as File;
    expect(validateClientUploadFile(validDocx, 'manuscript')).toBeNull();

    const oversizedDocx = { name: 'huge.docx', size: 25_000_000 } as File;
    expect(validateClientUploadFile(oversizedDocx, 'manuscript')).toContain('20 MB');

    const badExt = { name: 'script.exe', size: 1024 } as File;
    expect(validateClientUploadFile(badExt, 'manuscript')).toContain('.docx');

    const oversizedRef = { name: 'ref.png', size: 300_000 } as File;
    expect(validateClientUploadFile(oversizedRef, 'cover_reference_image')).toContain('200 KB');

    expect(validateExternalManuscriptUrl('https://docs.google.com/document/d/abc123')).toBeNull();
    expect(validateExternalManuscriptUrl('http://insecure.example.com/file.docx')).toContain('HTTPS');
    expect(validateExternalManuscriptUrl('javascript:alert(1)')).not.toBeNull();

    expect(canSubmitNewManuscript(null)).toEqual({ allowed: true, isResubmission: false });
    const baseSub = {
      id: 'sub-1',
      kind: 'manuscript' as const,
      projectId: 'proj-1',
      versionNumber: 1,
      revision: 1,
      workflowStatus: 'pending_review' as const,
      submittedAt: '2026-12-10T00:00:00Z',
      notes: '',
      authorFeedback: '',
      supportingFileIds: [],
      externalLinks: [],
    };
    expect(canSubmitNewManuscript({ ...baseSub, workflowStatus: 'pending_review' }).allowed).toBe(false);
    expect(canSubmitNewManuscript({ ...baseSub, workflowStatus: 'corrections_requested' }).allowed).toBe(true);
    expect(canSubmitNewManuscript({ ...baseSub, workflowStatus: 'approved' }).allowed).toBe(true);
  });

  it('builds platform-wise distribution channel status and filters non-HTTPS links', () => {
    const channels = buildDistributionChannelList(
      {
        draftParts: [],
        cover: {},
        isbnByEdition: {},
        publishing: {
          platformLinks: {
            astralink: { url: 'https://bookstore.astralink.in/books/shadows' },
            amazon: { url: 'http://insecure.amazon.in/dp/123' },
          },
        },
      },
      false,
    );
    const astralink = channels.find((c) => c.key === 'astralink');
    const amazon = channels.find((c) => c.key === 'amazon');
    expect(astralink?.status).toBe('live');
    expect(astralink?.url).toBe('https://bookstore.astralink.in/books/shadows');
    expect(amazon?.url).toBeNull();
    expect(amazon?.status).not.toBe('live');
  });

  it('exposes zero-due test settlement CTA for verified executed ₹0 test agreements while keeping workspace locked until activated', () => {
    const testReq: CanonicalRequestStatus = {
      agreementId: 'ag-test-1',
      bookTitle: 'Zero Cost Test Novel',
      planId: 'internal_test_v1',
      planName: 'Internal Test Plan',
      isInternalTestRecord: true,
      status: 'completed',
      progress: { milestone: 'signed', executionVerified: true },
    };

    const cards = buildProjectJourneyCards({
      plans: PUBLISHING_PLANS,
      orders: [],
      requests: [testReq],
      intent: null,
      entitlement: null,
      workspace: null,
      balances: {
        'ag-test-1': {
          projectId: null,
          agreedTotalPaise: 0,
          paidPaise: null,
          outstandingPaise: 0,
          paymentMode: 'zero_due_test',
          isInternalTestRecord: true,
          canSettleZeroDueTest: true,
        },
      },
    });

    expect(cards).toHaveLength(1);
    expect(cards[0].isInternalTestRecord).toBe(true);
    expect(cards[0].canSettleZeroDueTest).toBe(true);
    expect(cards[0].workspaceActivated).toBe(false);
    expect(cards[0]).not.toHaveProperty('verifiedInvoices');

    const testWorkspaceMarkup = renderToStaticMarkup(
      createElement(AuthorProjectWorkspace, {
        user: mockUser,
        apiOrigin: 'https://api.example.com',
        portalUrl: '/portal/',
        bookTitle: 'Zero Cost Test Novel',
        planName: 'Internal Test Plan',
        agreementId: 'ag-test-1',
        project: makeProject({ id: 'TEST-123', isInternalTestRecord: true }),
        royalties: [],
        workspaceActions: [],
        isInternalTestRecord: true,
        defaultExpanded: true,
      }),
    );
    expect(testWorkspaceMarkup).toContain('Internal Test Plan (₹0)');
    expect(testWorkspaceMarkup).toContain('Excluded from commercial billing');
  });
});

