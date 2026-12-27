import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoCrm, upsertAuthorProfile } from '../src/features/authors/crmModel.ts';
import { createDemoProjects } from '../src/features/projects/projectModel.ts';
import { createStarterDemoAgreements } from '../src/features/agreements/agreementModel.ts';
import { createDemoOps } from '../src/features/books/distributionModel.ts';
import { createDemoRoyalties } from '../src/features/royalties/royaltyModel.ts';
import { createDemoSupport } from '../src/features/support/supportModel.ts';
import {
  sanitizeAuthorListPreview,
  scopeAuthorWorkspaceData,
} from '../src/features/authors/authorScope.ts';

test('one author with two projects switches safely and isolates agreements, files, proofs, ops, royalties and support', () => {
  const crm = createDemoCrm();
  const authorA = crm.authors.find((a) => a.id === 'DEMO-A01');
  assert.ok(authorA, 'Expected DEMO-A01 fixture');

  const projects = createDemoProjects();
  const baseAgreement = createStarterDemoAgreements()[0];
  const agreementP01 = {
    ...baseAgreement,
    id: 'AG-P01',
    authorId: 'DEMO-A01',
    projectId: 'DEMO-P01',
    bookId: 'DEMO-B01',
    snapshot: { ...baseAgreement.snapshot, title: 'The Quiet River' },
  };
  const agreementP03 = {
    ...baseAgreement,
    id: 'AG-P03',
    authorId: 'DEMO-A01',
    projectId: 'DEMO-P03',
    bookId: 'DEMO-B03',
    status: 'draft_link_created' as const,
    snapshot: { ...baseAgreement.snapshot, title: 'Little Discoveries' },
  };
  const agreementOtherAuthor = {
    ...baseAgreement,
    id: 'AG-P02',
    authorId: 'DEMO-A02',
    projectId: 'DEMO-P02',
    bookId: 'DEMO-B02',
  };

  const ops = {
    ...createDemoOps(),
    runs: [
      {
        id: 'RUN-P01',
        projectId: 'DEMO-P01',
        editionId: 'DEMO-P01-E01',
        quantity: 50,
        state: 'ordered' as const,
        evidence: 'ev-1',
        at: '2026-12-01T10:00:00Z',
      },
      {
        id: 'RUN-P03',
        projectId: 'DEMO-P03',
        editionId: 'DEMO-P03-E01',
        quantity: 25,
        state: 'completed' as const,
        evidence: 'ev-3',
        at: '2026-12-02T10:00:00Z',
      },
    ],
    shipments: [
      {
        id: 'SHIP-P03',
        orderId: 'ORD-3',
        projectId: 'DEMO-P03',
        editionId: 'DEMO-P03-E01',
        quantity: 10,
        runId: 'RUN-P03',
        tracking: 'TRK-P03',
        courier: 'BlueDart',
        state: 'shipped' as const,
        at: '2026-12-03T10:00:00Z',
      },
    ],
  };

  const baseRoyalties = createDemoRoyalties();
  const royalties = {
    ...baseRoyalties,
    statements: [
      ...baseRoyalties.statements,
      {
        ...baseRoyalties.statements[0],
        id: 'ROY-P01',
        authorId: 'DEMO-A01',
        projectId: 'DEMO-P01',
        title: 'The Quiet River',
        amount: 2400,
        status: 'Paid' as const,
      },
      {
        ...baseRoyalties.statements[0],
        id: 'ROY-P03',
        authorId: 'DEMO-A01',
        projectId: 'DEMO-P03',
        title: 'Little Discoveries',
        amount: 950,
        status: 'Processing' as const,
      },
    ],
  };

  const baseSupport = createDemoSupport();
  const support = [
    ...baseSupport,
    {
      ...baseSupport[0],
      id: 'SUP-P01',
      authorId: 'DEMO-A01',
      projectId: 'DEMO-P01',
      subject: 'Cover proof question',
    },
    {
      ...baseSupport[0],
      id: 'SUP-P03',
      authorId: 'DEMO-A01',
      projectId: 'DEMO-P03',
      subject: 'Editorial review question',
    },
  ];

  // Scope to DEMO-P01
  const p01Scope = scopeAuthorWorkspaceData({
    author: authorA,
    projects,
    agreements: [agreementP01, agreementP03, agreementOtherAuthor],
    ops,
    royalties,
    support,
    selectedProjectId: 'DEMO-P01',
  });

  assert.equal(p01Scope.authorProjects.length, 2);
  assert.equal(p01Scope.activeProject?.id, 'DEMO-P01');
  assert.deepEqual(
    p01Scope.projectAgreements.map((a) => a.id),
    ['AG-P01'],
  );
  assert.deepEqual(
    p01Scope.projectRuns.map((r) => r.id),
    ['RUN-P01'],
  );
  assert.equal(p01Scope.projectShipments.length, 0);
  assert.deepEqual(
    p01Scope.projectRoyalties.map((r) => r.id),
    ['ROY-P01'],
  );
  assert.deepEqual(
    p01Scope.projectSupport.map((t) => t.id),
    ['SUP-P01'],
  );
  assert.ok(p01Scope.projectFiles.length > 0);
  assert.ok(p01Scope.projectApprovals.length > 0);

  // Switch cleanly to DEMO-P03 under the same author
  const p03Scope = scopeAuthorWorkspaceData({
    author: authorA,
    projects,
    agreements: [agreementP01, agreementP03, agreementOtherAuthor],
    ops,
    royalties,
    support,
    selectedProjectId: 'DEMO-P03',
  });

  assert.equal(p03Scope.activeProject?.id, 'DEMO-P03');
  assert.deepEqual(
    p03Scope.projectAgreements.map((a) => a.id),
    ['AG-P03'],
  );
  assert.deepEqual(
    p03Scope.projectRuns.map((r) => r.id),
    ['RUN-P03'],
  );
  assert.deepEqual(
    p03Scope.projectShipments.map((s) => s.id),
    ['SHIP-P03'],
  );
  assert.deepEqual(
    p03Scope.projectRoyalties.map((r) => r.id),
    ['ROY-P03'],
  );
  assert.deepEqual(
    p03Scope.projectSupport.map((t) => t.id),
    ['SUP-P03'],
  );
  // Distinct author-level rollups stay separate and never include another author's agreement
  assert.deepEqual(
    p03Scope.authorAllAgreements.map((a) => a.id),
    ['AG-P01', 'AG-P03'],
  );
});

test('cross-author project selection cannot leak another author project or records', () => {
  const crm = createDemoCrm();
  const authorA = crm.authors.find((a) => a.id === 'DEMO-A01')!;
  const projects = createDemoProjects();

  // Attempt to select DEMO-P02 (which belongs to DEMO-A02) while viewing DEMO-A01
  const scoped = scopeAuthorWorkspaceData({
    author: authorA,
    projects,
    agreements: createStarterDemoAgreements(),
    ops: createDemoOps(),
    royalties: createDemoRoyalties(),
    support: createDemoSupport(),
    selectedProjectId: 'DEMO-P02',
  });

  assert.equal(scoped.activeProject?.authorId, 'DEMO-A01');
  assert.notEqual(scoped.activeProject?.id, 'DEMO-P02');
  assert.equal(scoped.projectRoyalties.length, 0);
  assert.equal(scoped.projectSupport.length, 0);
});

test('sanitizeAuthorListPreview strips bank, UPI, payoutInfo and government-ID fields', () => {
  const crm = createDemoCrm();
  const { author } = upsertAuthorProfile(crm, {
    name: 'Meera Nair',
    title: 'Monsoon Letters',
    penName: 'M. Nair',
    plan: 'Infinity',
    portalEmail: 'meera@example.com',
    bankDetails: {
      payoutMethod: 'both',
      accountHolderName: 'Meera Nair',
      bankName: 'HDFC Bank',
      accountNumber: '50100998877665',
      ifscCode: 'HDFC0001234',
      upiId: 'meera@okhdfcbank',
      upiVerified: true,
    },
  });

  // Simulate an extra runtime government-ID field on the raw object
  const rawWithPrivateFields = {
    ...author,
    panNumber: 'ABCDE1234F',
    aadhaarNumber: '1234-5678-9012',
    govIdNumber: 'GOV-9999',
  };

  const preview = sanitizeAuthorListPreview(rawWithPrivateFields);
  const serialized = JSON.stringify(preview);

  assert.equal(preview.id, author.id);
  assert.equal(preview.name, 'Meera Nair');
  assert.equal(preview.portalLinked, true);
  assert.equal('bankDetails' in preview, false);
  assert.equal('payoutInfo' in preview, false);
  assert.equal('panNumber' in preview, false);
  assert.equal('aadhaarNumber' in preview, false);
  assert.equal('govIdNumber' in preview, false);
  assert.ok(!serialized.includes('50100998877665'));
  assert.ok(!serialized.includes('HDFC0001234'));
  assert.ok(!serialized.includes('meera@okhdfcbank'));
  assert.ok(!serialized.includes('ABCDE1234F'));
});
