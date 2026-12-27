import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modules } from '../src/domain/workspace.ts';
import { PUBLISHING_SUBMENUS } from '../src/app/navigationCatalog.ts';
import { createDemoCrm } from '../src/features/authors/crmModel.ts';
import {
  addVersion,
  createDemoProjects,
  requestProof,
  reviewIsbn,
  selectFinal,
  simulateProofDecision,
} from '../src/features/projects/projectModel.ts';
import { createStarterDemoAgreements } from '../src/features/agreements/agreementModel.ts';
import {
  addPrintRun,
  advancePrint,
  createDemoOps,
} from '../src/features/books/distributionModel.ts';
import {
  archiveBookListing,
  computeEditionPhysicalInventory,
  createEmptyCatalogueExtensionState,
  deriveCatalogueBooks,
  prepareListingDraft,
  publishListingDraftToOps,
  recordStockAdjustment,
  restoreArchivedListing,
} from '../src/features/books/catalogueModel.ts';
import {
  AUTHOR_COPY_FULFILMENT_STAGES,
  deriveAuthorCopyEntitlements,
  deriveAuthorCopyFulfilment,
  scopeAuthorCopiesForPortal,
} from '../src/features/author-copies/authorCopiesModel.ts';
import { createSyntheticCommercialState } from '../src/features/commercial/syntheticData.ts';
import { upsertAuthorCopyPricing } from '../src/features/commercial/commercialStore.ts';
import { isProjectLiveForRoyalties } from '../src/features/royalties/royaltyModel.ts';

const NOW = '2026-12-10T10:00:00Z';

test('Books has exactly 3 submenus (Catalogue, Inventory, Storefront) and Author Copies ordering stays retired while preserving modules.length === 8', () => {
  assert.equal(modules.length, 8);
  assert.deepEqual(
    PUBLISHING_SUBMENUS.books.map((s) => ({ slug: s.slug, label: s.label })),
    [
      { slug: '', label: 'Catalogue' },
      { slug: 'inventory', label: 'Inventory' },
      { slug: 'storefront', label: 'Storefront' },
    ],
  );
  assert.equal(Object.hasOwn(PUBLISHING_SUBMENUS, 'author-copies'), false);
});

test('Automatic Project-to-Catalogue handoff excludes incomplete projects, separates Ready to List from New Listings, publishes Live, and preserves Archived history without duplicating Book IDs', () => {
  const crm = createDemoCrm();
  let projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  let ops = createDemoOps();
  let ext = createEmptyCatalogueExtensionState();

  // Initially DEMO-P01 is incomplete (not in Catalogue), DEMO-P02 is published fixture (Live)
  const initialBooks = deriveCatalogueBooks({
    projects,
    authors: crm.authors,
    ops,
    agreements,
    ext,
  });
  assert.equal(initialBooks.some((b) => b.projectId === 'DEMO-P01'), false);
  const p02 = initialBooks.find((b) => b.projectId === 'DEMO-P02');
  assert.ok(p02);
  assert.equal(p02.stage, 'live');
  // Never fabricates fake placeholder ISBN strings
  assert.equal(p02.editions[0].isbn, null);

  // Complete production for DEMO-P01 (manuscript + print cover + interior approved + ISBN reviewed)
  const p1 = projects.find((p) => p.id === 'DEMO-P01')!;
  const edId = p1.editions[0].id;
  projects = addVersion(
    projects,
    p1.id,
    { kind: 'manuscript', editionId: null, name: 'final-ms.docx' },
    NOW,
  );
  const msId = projects.find((p) => p.id === p1.id)!.versions.at(-1)!.id;
  projects = selectFinal(projects, p1.id, msId, NOW);

  projects = addVersion(
    projects,
    p1.id,
    { kind: 'print_cover', editionId: edId, name: 'cover-final.pdf' },
    NOW,
  );
  const coverId = projects.find((p) => p.id === p1.id)!.versions.at(-1)!.id;
  projects = requestProof(projects, p1.id, coverId, NOW);
  projects = simulateProofDecision(projects, p1.id, coverId, 'approved_demo', NOW);

  projects = addVersion(
    projects,
    p1.id,
    { kind: 'interior', editionId: edId, name: 'interior-final.pdf' },
    NOW,
  );
  const interiorId = projects.find((p) => p.id === p1.id)!.versions.at(-1)!.id;
  projects = requestProof(projects, p1.id, interiorId, NOW);
  projects = simulateProofDecision(projects, p1.id, interiorId, 'approved_demo', NOW);

  projects = reviewIsbn(projects, p1.id, edId, NOW);

  // Completed project automatically enters Ready to List (and is NOT live for royalties yet!)
  const afterComplete = deriveCatalogueBooks({
    projects,
    authors: crm.authors,
    ops,
    agreements,
    ext,
  });
  const readyBook = afterComplete.find((b) => b.projectId === 'DEMO-P01');
  assert.ok(readyBook);
  assert.equal(readyBook.stage, 'ready_to_list');
  assert.equal(
    isProjectLiveForRoyalties(projects.find((p) => p.id === 'DEMO-P01')!, ops),
    false,
  );

  // Prepare Listing moves book into New Listings without duplicating bookId
  const prepared = prepareListingDraft(ext, readyBook, NOW);
  ext = prepared.ext;
  const inDraft = deriveCatalogueBooks({
    projects,
    authors: crm.authors,
    ops,
    agreements,
    ext,
  });
  assert.equal(inDraft.filter((b) => b.bookId === readyBook.bookId).length, 1);
  assert.equal(inDraft.find((b) => b.projectId === 'DEMO-P01')?.stage, 'new_listings');
  // Unpublished New Listings draft MUST NOT qualify as live for Royalties
  assert.equal(
    isProjectLiveForRoyalties(projects.find((p) => p.id === 'DEMO-P01')!, ops),
    false,
  );

  // Publish Listing transitions to Live and enables Royalty eligibility
  const draftToPublish = {
    ...prepared.draft,
    description: 'Authoritative synopsis for verified listing publication.',
    editions: {
      ...prepared.draft.editions,
      [edId]: {
        editionId: edId,
        mrpPaise: 39900,
        sellingPricePaise: 34900,
        available: true,
      },
    },
  };
  const projectP1 = projects.find((p) => p.id === 'DEMO-P01')!;
  const authorA1 = crm.authors.find((a) => a.id === projectP1.authorId)!;
  const published = publishListingDraftToOps({
    ops,
    ext,
    project: projectP1,
    author: authorA1,
    book: inDraft.find((b) => b.projectId === 'DEMO-P01')!,
    draft: draftToPublish,
    at: NOW,
  });
  ops = published.ops;
  ext = published.ext;

  const liveBooks = deriveCatalogueBooks({
    projects,
    authors: crm.authors,
    ops,
    agreements,
    ext,
  });
  const liveP1 = liveBooks.find((b) => b.projectId === 'DEMO-P01')!;
  assert.equal(liveP1.stage, 'live');
  assert.equal(isProjectLiveForRoyalties(projectP1, ops), true);

  // Archive preserves record without permanent deletion; Restore returns to New Listings
  const archived = archiveBookListing({
    ops,
    ext,
    project: projectP1,
    book: liveP1,
    reason: 'Out of print',
    at: NOW,
  });
  ops = archived.ops;
  ext = archived.ext;
  const archivedBooks = deriveCatalogueBooks({
    projects,
    authors: crm.authors,
    ops,
    agreements,
    ext,
  });
  assert.equal(archivedBooks.find((b) => b.projectId === 'DEMO-P01')?.stage, 'archived');
  assert.equal(isProjectLiveForRoyalties(projectP1, ops), false);

  const restored = restoreArchivedListing({
    ops,
    ext,
    project: projectP1,
    book: archivedBooks.find((b) => b.projectId === 'DEMO-P01')!,
    at: NOW,
  });
  ops = restored.ops;
  ext = restored.ext;
  const restoredBooks = deriveCatalogueBooks({
    projects,
    authors: crm.authors,
    ops,
    agreements,
    ext,
  });
  assert.equal(restoredBooks.find((b) => b.projectId === 'DEMO-P01')?.stage, 'new_listings');
});

test('Shared physical inventory excludes eBooks, prevents negative stock, and lets Author Copies skip printing when verified stock is available', () => {
  const crm = createDemoCrm();
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  const commercial = createSyntheticCommercialState();
  let ops = createDemoOps();
  let ext = createEmptyCatalogueExtensionState();

  const p2 = projects.find((p) => p.id === 'DEMO-P02')!;
  const printEd = p2.editions[0];
  const fakeEbookEd = { ...printEd, id: 'DEMO-P02-EB', format: 'ebook' as const };

  // eBooks are strictly excluded from physical inventory
  assert.equal(
    computeEditionPhysicalInventory(p2, fakeEbookEd, ops, ext.adjustments, 'Author'),
    null,
  );

  // Complete a 50-copy print run
  ops = addPrintRun(ops, p2, printEd.id, 50, true, NOW);
  const runId = ops.runs[0].id;
  ops = advancePrint(ops, p2, runId, NOW); // in_production
  ops = advancePrint(ops, p2, runId, NOW); // inspection
  ops = advancePrint(ops, p2, runId, NOW); // completed

  const snap = computeEditionPhysicalInventory(p2, printEd, ops, ext.adjustments, 'Author')!;
  assert.equal(snap.physicalStock, 50);
  assert.equal(snap.availableQuantity, 50);

  // Negative physical stock adjustment is rejected
  assert.throws(
    () =>
      recordStockAdjustment(ext, snap.physicalStock, {
        projectId: p2.id,
        editionId: printEd.id,
        delta: -60,
        reason: 'Invalid deduction',
        actor: 'Admin',
        at: NOW,
      }),
    /negative/i,
  );

  // Valid adjustment updates physical & available stock
  ext = recordStockAdjustment(ext, snap.physicalStock, {
    projectId: p2.id,
    editionId: printEd.id,
    delta: -5,
    reason: 'Damaged copies',
    actor: 'Admin',
    at: NOW,
  });
  const afterAdj = computeEditionPhysicalInventory(p2, printEd, ops, ext.adjustments, 'Author')!;
  assert.equal(afterAdj.physicalStock, 45);
  assert.equal(afterAdj.availableQuantity, 45);

  // Fulfilment verifies 6 stages and skips printing when shared stock >= remaining copies
  assert.equal(AUTHOR_COPY_FULFILMENT_STAGES.length, 6);
  const fulfilment = deriveAuthorCopyFulfilment({
    projects,
    authors: crm.authors,
    agreements,
    ops,
    commercial,
    ext,
  });
  const p2Order = fulfilment.find((f) => f.order.projectId === 'DEMO-P02');
  assert.ok(p2Order);
  assert.equal(p2Order.stages.length, 6);
  assert.equal(p2Order.canSkipPrinting, true);
  assert.equal(p2Order.fulfilmentPath, 'stock_allocation');
});

test('Author Copies entitlements stay read-only when editing pricing and Author Portal strictly isolates author ownership', () => {
  const crm = createDemoCrm();
  const projects = createDemoProjects();
  const agreements = createStarterDemoAgreements();
  let commercial = createSyntheticCommercialState();
  const ops = createDemoOps();
  const ext = createEmptyCatalogueExtensionState();

  const before = deriveAuthorCopyEntitlements({
    projects,
    authors: crm.authors,
    agreements,
    ops,
    commercial,
  });
  const p2Ent = before.find((e) => e.projectId === 'DEMO-P02')!;
  assert.ok(p2Ent);
  const originalSignedCount = p2Ent.includedCopies;

  // Editing author-specific pricing must NOT alter signed complimentary entitlement count
  const existingRule = commercial.copyPricing.find(
    (r) => r.projectId === p2Ent.projectId && r.editionId === p2Ent.editionId,
  );
  commercial = upsertAuthorCopyPricing(
    commercial,
    {
      id: existingRule?.id,
      expectedRevision: existingRule?.revision,
      projectId: p2Ent.projectId,
      bookId: p2Ent.bookId,
      editionId: p2Ent.editionId,
      authorId: p2Ent.authorId,
      format: 'paperback',
      retailMrpInr: 399,
      authorUnitPriceInr: 145,
      minOrderQty: 1,
      bulkTiers: [],
      authorOverridePriceInr: null,
      complimentaryIncluded: p2Ent.includedCopies,
      validFrom: '2026-01-01',
      validTo: '2027-12-31',
      stockAvailable: 50,
      podAvailable: true,
      shippingPolicy: 'Private internal shipping note',
      taxPercent: 0,
      actor: 'Admin',
    },
    NOW,
  );
  const after = deriveAuthorCopyEntitlements({
    projects,
    authors: crm.authors,
    agreements,
    ops,
    commercial,
  });
  const updatedEnt = after.find((e) => e.projectId === 'DEMO-P02')!;
  assert.equal(updatedEnt.includedCopies, originalSignedCount);
  assert.equal(updatedEnt.unitPricePaise, 14500);

  // Author Portal scoping isolates strictly by authorId and strips internal pricing notes
  const portalA1 = scopeAuthorCopiesForPortal({
    authorId: p2Ent.authorId,
    projects,
    authors: crm.authors,
    agreements,
    ops,
    commercial,
    ext,
  });
  assert.ok(portalA1.entitlements.every((e) => e.authorId === p2Ent.authorId));
  assert.equal(
    portalA1.entitlements.find((e) => e.projectId === 'DEMO-P02')?.pricingNotes,
    '',
  );

  const otherAuthorId = crm.authors.find((a) => a.id !== p2Ent.authorId)!.id;
  const portalOther = scopeAuthorCopiesForPortal({
    authorId: otherAuthorId,
    projects,
    authors: crm.authors,
    agreements,
    ops,
    commercial,
    ext,
  });
  assert.equal(
    portalOther.entitlements.some((e) => e.projectId === 'DEMO-P02'),
    false,
  );
  assert.equal(
    portalOther.fulfilment.some((f) => f.order.projectId === 'DEMO-P02'),
    false,
  );
});
