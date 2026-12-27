import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustInventoryStock,
  advanceOrderFulfillment,
  buildBookstoreHash,
  buildCsvPreview,
  evaluatePublicationReadiness,
  getPermissionsForRole,
  isBookstoreHash,
  parseBookstoreRoute,
  reconcileRevisionConflict,
  removeHomepageFlyer,
  simulateRevisionConflict,
  transitionBookPublication,
  updateDispatchSettings,
  updateStoreSettings,
  upsertAuthor,
  upsertBook,
  upsertCategory,
  upsertCollection,
  upsertDiscount,
  upsertHomepageFlyer,
  upsertShippingZone,
} from '../src/features/bookstore/bookstoreStore.ts';
import {
  BOOKSTORE_SECTIONS,
  MAX_HOMEPAGE_FLYERS,
  createSyntheticBookstoreState,
} from '../src/features/bookstore/syntheticData.ts';

test('bookstore hash routing resolves all 13 modules and falls back safely', () => {
  assert.equal(BOOKSTORE_SECTIONS.length, 13);
  assert.equal(isBookstoreHash('#/bookstore/overview'), true);
  assert.equal(isBookstoreHash('#/dashboard'), false);

  for (const sec of BOOKSTORE_SECTIONS) {
    const hash = buildBookstoreHash(sec.id, 'REC-1');
    const parsed = parseBookstoreRoute(hash);
    assert.equal(parsed.section, sec.id);
    assert.equal(parsed.recordId, 'REC-1');
  }

  assert.equal(parseBookstoreRoute('#/bookstore/unknown-module').section, 'overview');
});

test('books & editions CRUD validates ISBN-13, pricing, slug uniqueness, and syncs author/inventory', () => {
  const initial = createSyntheticBookstoreState();
  const invalid = upsertBook(initial, {
    slug: 'bad-isbn-book',
    title: 'Bad ISBN Test',
    subtitle: '',
    description: 'A long enough public description for testing book validation.',
    authorIds: ['SYN-AU-001'],
    categoryId: 'SYN-CAT-001',
    collectionIds: [],
    language: 'English',
    genre: 'Fiction',
    imprint: 'Astralink',
    coverPalette: 'navy',
    coverTagline: 'TEST',
    publishingProjectId: 'DEMO-P01',
    publicationState: 'Draft',
    featured: false,
    newArrival: true,
    bestseller: false,
    editions: [
      {
        id: 'ED-BAD',
        format: 'Paperback',
        isbn13: '12345',
        sku: 'AST-BAD-01',
        mrpPaise: 49900,
        salePricePaise: 39900,
        stockOnHand: 20,
        reservedQty: 0,
        reorderPoint: 10,
        weightGrams: 250,
        pages: 200,
        medusaVariantId: 'var_bad',
        active: true,
      },
    ],
  });
  assert.equal(invalid.result.ok, false);
  assert.equal(invalid.result.code, 'VALIDATION_ERROR');

  const valid = upsertBook(initial, {
    slug: 'river-chronicles',
    title: 'River Chronicles',
    subtitle: 'Essays from Central India',
    description: 'A verified synthetic book entry testing edition creation and inventory sync.',
    authorIds: ['SYN-AU-002'],
    categoryId: 'SYN-CAT-002',
    collectionIds: ['SYN-COL-001'],
    language: 'English',
    genre: 'Literary Fiction',
    imprint: 'Astralink Literary',
    coverPalette: 'copper',
    coverTagline: 'NEW EDITION',
    publishingProjectId: 'DEMO-P02',
    publicationState: 'Draft',
    featured: false,
    newArrival: true,
    bestseller: false,
    editions: [
      {
        id: 'SYN-ED-TEST-PB',
        format: 'Paperback',
        isbn13: '9789391049111',
        sku: 'AST-RCH-PB-01',
        mrpPaise: 59900,
        salePricePaise: 49900,
        stockOnHand: 40,
        reservedQty: 0,
        reorderPoint: 15,
        weightGrams: 300,
        pages: 250,
        medusaVariantId: 'var_syn_rch_pb',
        active: true,
      },
    ],
  });
  assert.equal(valid.result.ok, true);
  assert.ok(valid.result.data);
  assert.equal(valid.state.books.length, initial.books.length + 1);
  assert.ok(
    valid.state.inventory.some((i) => i.editionId === 'SYN-ED-TEST-PB' && i.available === 40),
  );
  assert.ok(
    valid.state.authors
      .find((a) => a.id === 'SYN-AU-002')
      ?.linkedBookIds.includes(valid.result.data.id),
  );
});

test('author catalogue enforces canonical slug uniqueness and categories reject self-parenting', () => {
  const s0 = createSyntheticBookstoreState();
  const dupSlug = upsertAuthor(s0, {
    name: 'Duplicate Slug Author',
    slug: 'meera-deshmukh',
    roleTitle: 'Author',
    city: 'Mumbai',
    biography: 'Bio text',
    photoPalette: 'navy',
    initials: 'DS',
    awards: '',
    publicVisible: true,
    featured: false,
    linkedBookIds: [],
  });
  assert.equal(dupSlug.result.ok, false);

  const createdAuthor = upsertAuthor(s0, {
    name: 'Aarav Sen',
    slug: 'aarav-sen',
    roleTitle: 'Historian',
    city: 'Jaipur',
    biography: 'Writes about Indian urban history.',
    photoPalette: 'forest',
    initials: 'AS',
    awards: 'Preview Fellow',
    publicVisible: true,
    featured: false,
    linkedBookIds: ['SYN-BK-001'],
  });
  assert.equal(createdAuthor.result.ok, true);

  const selfParent = upsertCategory(createdAuthor.state, {
    id: 'SYN-CAT-001',
    name: 'Fiction & Poetry',
    slug: 'fiction-poetry',
    parentId: 'SYN-CAT-001',
    description: 'Invalid self-parent',
    visible: true,
    order: 1,
  });
  assert.equal(selfParent.result.ok, false);

  const colRes = upsertCollection(createdAuthor.state, {
    title: 'Monsoon Reads',
    slug: 'monsoon-reads',
    description: 'Seasonal reading shelf',
    bookIds: ['SYN-BK-001', 'SYN-BK-002'],
    featured: true,
    visible: true,
    order: 5,
  });
  assert.equal(colRes.result.ok, true);
});

test('inventory adjustments update available/reserved counts, reject negative stock, and log movements', () => {
  const s0 = createSyntheticBookstoreState();
  const target = s0.inventory[0];

  const reserve = adjustInventoryStock(s0, {
    allocationId: target.id,
    type: 'Reservation',
    delta: 5,
    reference: 'ORD-HOLD-1',
    note: 'Hold for institutional quote',
  });
  assert.equal(reserve.result.ok, true);
  const afterReserve = reserve.state.inventory.find((i) => i.id === target.id)!;
  assert.equal(afterReserve.available, target.available - 5);
  assert.equal(afterReserve.reserved, target.reserved + 5);

  const negativeAttempt = adjustInventoryStock(reserve.state, {
    allocationId: target.id,
    type: 'Damage Write-Off',
    delta: -9999,
    reference: 'ERR-NEG',
    note: 'Too large',
  });
  assert.equal(negativeAttempt.result.ok, false);
  assert.equal(negativeAttempt.result.code, 'VALIDATION_ERROR');
  assert.equal(reserve.state.movements.length, s0.movements.length + 1);
});

test('orders support separate physical and digital fulfillment plus refunds', () => {
  const s0 = createSyntheticBookstoreState();
  // SYN-ORD-001 has both physical (Unfulfilled) and digital (Pending Issue)
  const packed = advanceOrderFulfillment(s0, { orderId: 'SYN-ORD-001', action: 'pack' });
  assert.equal(packed.result.ok, true);
  assert.equal(packed.result.data?.physicalStatus, 'Packed');
  assert.equal(packed.result.data?.digitalStatus, 'Pending Issue');

  const digitalIssued = advanceOrderFulfillment(packed.state, {
    orderId: 'SYN-ORD-001',
    action: 'issue_digital',
  });
  assert.equal(digitalIssued.result.ok, true);
  assert.equal(digitalIssued.result.data?.digitalStatus, 'Access Issued');
  assert.ok(digitalIssued.result.data?.digitalLicenseKey);

  const dispatched = advanceOrderFulfillment(digitalIssued.state, {
    orderId: 'SYN-ORD-001',
    action: 'dispatch',
    courierName: 'BlueDart Express',
    trackingNumber: 'BD123456789IN',
  });
  assert.equal(dispatched.result.ok, true);
  assert.equal(dispatched.result.data?.physicalStatus, 'Dispatched');

  const refundApproved = advanceOrderFulfillment(dispatched.state, {
    orderId: 'SYN-ORD-005',
    action: 'resolve_refund',
    approve: true,
  });
  assert.equal(refundApproved.result.ok, true);
  assert.equal(refundApproved.result.data?.paymentStatus, 'Partially Refunded');
});

test('storefront enforces strict maximum of three homepage flyers', () => {
  const s0 = createSyntheticBookstoreState();
  assert.equal(s0.storefront.flyers.length, MAX_HOMEPAGE_FLYERS);

  const fourth = upsertHomepageFlyer(s0, {
    title: 'Fourth Flyer Should Fail',
    kicker: 'EXTRA',
    subtitle: 'Must be blocked by 3-flyer cap',
    ctaLabel: 'Shop',
    targetSlug: '/catalogue',
    palette: 'navy',
    active: true,
    order: 4,
  });
  assert.equal(fourth.result.ok, false);
  assert.equal(fourth.result.code, 'LIMIT_EXCEEDED');

  const removed = removeHomepageFlyer(s0, s0.storefront.flyers[2].id);
  assert.equal(removed.result.ok, true);
  assert.equal(removed.state.storefront.flyers.length, 2);

  const replacement = upsertHomepageFlyer(removed.state, {
    title: 'Replacement Third Flyer',
    kicker: 'NEW',
    subtitle: 'Allowed once a slot is freed',
    ctaLabel: 'Browse',
    targetSlug: '/collections/reader-bestsellers',
    palette: 'copper',
    active: true,
    order: 3,
  });
  assert.equal(replacement.result.ok, true);
  assert.equal(replacement.state.storefront.flyers.length, 3);
});

test('draft & publication workflow enforces readiness, RBAC permissions, and exact digest + guardRevision conflict handling', () => {
  const s0 = createSyntheticBookstoreState();
  const reviewBook = s0.books.find((b) => b.id === 'SYN-BK-003')!;
  assert.equal(reviewBook.publicationState, 'In Review');
  assert.equal(evaluatePublicationReadiness(reviewBook, s0).every((c) => c.passed), true);

  // Manager cannot approve
  const asManager = { ...s0, role: 'catalogue_manager' as const };
  assert.equal(getPermissionsForRole(asManager.role).canApprovePublication, false);
  const denied = transitionBookPublication(asManager, {
    bookId: reviewBook.id,
    targetState: 'Approved',
    expectedRevision: reviewBook.revision,
    expectedDigest: reviewBook.digest,
    note: 'Attempting approval as manager',
  });
  assert.equal(denied.result.ok, false);
  assert.equal(denied.result.code, 'PERMISSION_DENIED');

  // Simulate stale revision conflict as publisher -> rejected with CONFLICT
  const conflicted = simulateRevisionConflict(s0, reviewBook.id);
  const conflictRes = transitionBookPublication(conflicted, {
    bookId: reviewBook.id,
    targetState: 'Approved',
    expectedRevision: reviewBook.revision,
    expectedDigest: reviewBook.digest,
    note: 'Stale preview submission',
  });
  assert.equal(conflictRes.result.ok, false);
  assert.equal(conflictRes.result.code, 'CONFLICT');

  // Reconcile conflict -> reload latest revision -> approve & publish cleanly
  const reconciled = reconcileRevisionConflict(conflicted, reviewBook.id);
  const refreshedBook = reconciled.books.find((b) => b.id === reviewBook.id)!;
  const approved = transitionBookPublication(reconciled, {
    bookId: refreshedBook.id,
    targetState: 'Approved',
    expectedRevision: refreshedBook.revision,
    expectedDigest: refreshedBook.digest,
    note: 'Approved after reloading exact revision',
  });
  assert.equal(approved.result.ok, true);
  assert.equal(approved.result.data?.publicationState, 'Approved');

  const published = transitionBookPublication(approved.state, {
    bookId: refreshedBook.id,
    targetState: 'Published',
    expectedRevision: approved.result.data!.revision,
    expectedDigest: approved.result.data!.digest,
    note: 'Published to public catalogue',
  });
  assert.equal(published.result.ok, true);
  assert.equal(published.result.data?.publicationState, 'Published');
});

test('discounts, shipping, store settings, and CSV export preview validate inputs cleanly', () => {
  const s0 = createSyntheticBookstoreState();

  const badCoupon = upsertDiscount(s0, {
    code: 'OVER99',
    title: 'Invalid percent',
    type: 'percentage',
    value: 95,
    minOrderPaise: 0,
    startsAt: '2026-12-01',
    endsAt: '2026-12-31',
    usageLimit: 10,
    eligibility: 'all',
    eligibleIds: [],
    active: true,
  });
  assert.equal(badCoupon.result.ok, false);

  const okZone = upsertShippingZone(s0, {
    name: 'Islands Express',
    regions: ['Andaman & Nicobar'],
    pincodePrefixes: ['744'],
    serviceable: true,
    methods: [
      {
        id: 'SM-ISL',
        name: 'Air Parcel',
        carrier: 'India Post',
        estimatedDays: '6–9 days',
        flatRatePaise: 14000,
        freeThresholdPaise: 199900,
        codAvailable: false,
        active: true,
      },
    ],
  });
  assert.equal(okZone.result.ok, true);

  const badPin = updateDispatchSettings(s0, { ...s0.dispatchSettings, originPincode: '123' });
  assert.equal(badPin.result.ok, false);

  const viewerSettings = updateStoreSettings(
    { ...s0, role: 'read_only_viewer' },
    s0.preferences,
    s0.catalogueConfig,
  );
  assert.equal(viewerSettings.result.ok, false);
  assert.equal(viewerSettings.result.code, 'PERMISSION_DENIED');

  const csv = buildCsvPreview(['Title', 'Note'], [['The Quiet River', 'Quoted, "edition"']]);
  assert.equal(csv, 'Title,Note\nThe Quiet River,"Quoted, ""edition"""');
});
