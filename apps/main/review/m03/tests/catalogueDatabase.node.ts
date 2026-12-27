import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATALOGUE_COLLECTIONS,
  createCatalogueRepository,
  createInMemoryFirestoreAdapter,
} from '../../../server/catalogue/repository.mjs';

const CLOCK_ISO = '2026-12-06T10:00:00.000Z';

function createFixtureHarness({ allowSyntheticRecords = false } = {}) {
  const db = createInMemoryFirestoreAdapter({
    admins: {
      'uid-publisher': { uid: 'uid-publisher', role: 'admin', active: true },
      'uid-manager': { uid: 'uid-manager', role: 'admin', active: true },
      'uid-inactive': { uid: 'uid-inactive', role: 'admin', active: false },
    },
    authors: {
      'AST-A101': {
        id: 'AST-A101',
        name: 'Ananya Sharma',
        title: 'Monsoon Letters',
        portalEmail: 'ananya.private@example.com',
        bankDetails: { accountNumber: '998877665544', ifscCode: 'SBIN0001234' },
      },
    },
    projects: {
      'AST-P101': {
        id: 'AST-P101',
        authorId: 'AST-A101',
        bookId: 'AST-B101',
        title: 'Monsoon Letters',
        state: 'active',
      },
    },
  });

  const auth = {
    async verifyIdToken(token, checkRevoked) {
      assert.equal(checkRevoked, true);
      if (token === 'revoked') throw new Error('Token revoked');
      if (token === 'publisher') {
        return { uid: 'uid-publisher', email: 'pub@astralink.in', email_verified: true, cataloguePublisher: true };
      }
      if (token === 'manager') {
        return { uid: 'uid-manager', email: 'mgr@astralink.in', email_verified: true, catalogueManager: true };
      }
      if (token === 'unverified') {
        return { uid: 'uid-publisher', email: 'pub@astralink.in', email_verified: false, cataloguePublisher: true };
      }
      if (token === 'inactive') {
        return { uid: 'uid-inactive', email: 'old@astralink.in', email_verified: true, cataloguePublisher: true };
      }
      return { uid: 'uid-author', email: 'author@example.com', email_verified: true };
    },
  };

  const repo = createCatalogueRepository({
    auth,
    db,
    clock: () => new Date(CLOCK_ISO),
    allowSyntheticRecords,
  });

  return { db, repo };
}

test('M03.2: enforces server-only role claims, revocation, lifecycle transitions, revisions, and audit trail', async () => {
  const { db, repo } = createFixtureHarness();

  // Unauthorized / revoked / unverified / inactive admins are rejected
  await assert.rejects(
    repo.upsertAuthorDraft({
      idToken: 'revoked',
      requestId: 'req-001',
      input: { authorId: 'AST-A101', slug: 'ananya-sharma', displayName: 'Ananya Sharma', showOnOurAuthors: true },
    }),
    { code: 'unauthenticated' },
  );
  for (const badToken of ['unverified', 'inactive', 'author']) {
    await assert.rejects(
      repo.upsertAuthorDraft({
        idToken: badToken,
        requestId: 'req-002',
        input: { authorId: 'AST-A101', slug: 'ananya-sharma', displayName: 'Ananya Sharma', showOnOurAuthors: true },
      }),
      { code: 'forbidden' },
    );
  }

  // Rejects static demo record when allowSyntheticRecords is false
  await assert.rejects(
    repo.upsertAuthorDraft({
      idToken: 'manager',
      requestId: 'req-demo',
      input: { authorId: 'DEMO-A01', slug: 'demo-author', displayName: 'Demo Author', showOnOurAuthors: true },
    }),
    { code: 'synthetic_record_rejected' },
  );

  // Manager creates author draft and submits for review
  const authorDraft = await repo.upsertAuthorDraft({
    idToken: 'manager',
    requestId: 'req-a1',
    input: {
      authorId: 'AST-A101',
      slug: 'ananya-sharma',
      displayName: 'Ananya Sharma',
      bio: 'Contemporary Indian novelist based in Jaipur.',
      category: 'Fiction',
      location: 'Jaipur, India',
      showOnOurAuthors: true,
      displayOrder: 1,
    },
  });
  assert.equal(authorDraft.status, 'draft');

  // Cannot skip review directly to published
  await assert.rejects(
    repo.transitionAuthorStatus({
      idToken: 'publisher',
      requestId: 'req-a-skip',
      authorId: 'AST-A101',
      targetStatus: 'published',
      expectedDigest: authorDraft.revisionDigest,
    }),
    { code: 'invalid_transition' },
  );

  await repo.transitionAuthorStatus({
    idToken: 'manager',
    requestId: 'req-a2',
    authorId: 'AST-A101',
    targetStatus: 'review',
  });

  // Manager CANNOT approve (requires cataloguePublisher claim)
  await assert.rejects(
    repo.transitionAuthorStatus({
      idToken: 'manager',
      requestId: 'req-a3-deny',
      authorId: 'AST-A101',
      targetStatus: 'approved',
      expectedDigest: authorDraft.revisionDigest,
    }),
    { code: 'forbidden' },
  );

  // Publisher approves & publishes author
  await repo.transitionAuthorStatus({
    idToken: 'publisher',
    requestId: 'req-a3',
    authorId: 'AST-A101',
    targetStatus: 'approved',
    expectedDigest: authorDraft.revisionDigest,
  });
  const pubAuthor = await repo.transitionAuthorStatus({
    idToken: 'publisher',
    requestId: 'req-a4',
    authorId: 'AST-A101',
    targetStatus: 'published',
    expectedDigest: authorDraft.revisionDigest,
  });
  assert.equal(pubAuthor.status, 'published');

  // Idempotent replay of req-a4 succeeds without duplicating state
  const replayed = await repo.transitionAuthorStatus({
    idToken: 'publisher',
    requestId: 'req-a4',
    authorId: 'AST-A101',
    targetStatus: 'published',
    expectedDigest: authorDraft.revisionDigest,
  });
  assert.equal(replayed.status, 'published');

  // Create book draft linked to existing Admin/PPMS project AST-P101
  const bookDraft = await repo.upsertBookDraft({
    idToken: 'manager',
    requestId: 'req-b1',
    input: {
      bookId: 'AST-B101',
      projectId: 'AST-P101',
      slug: 'monsoon-letters',
      title: 'Monsoon Letters',
      synopsis: 'Interlinked short fiction exploring family and memory during the Rajasthan monsoon.',
      language: 'English',
      pageCount: 224,
      publicationDate: '2026-11-20',
      coverImageUrl: 'https://cdn.astralink.in/covers/monsoon-letters.webp',
      authorIds: ['AST-A101'],
      categorySlugs: ['fiction'],
      collectionSlugs: ['new-releases'],
      featured: true,
      displayOrder: 1,
      editions: [
        { editionId: 'AST-B101-PB', format: 'paperback', language: 'English', isbn13: '978-0-306-40615-7' },
      ],
    },
  });

  // Draft book is NOT visible in public catalogue
  assert.equal((await repo.readPublishedBooks()).length, 0);

  // Move book to review -> approved
  await repo.transitionBookStatus({ idToken: 'manager', requestId: 'req-b2', bookId: 'AST-B101', targetStatus: 'review' });
  await repo.transitionBookStatus({
    idToken: 'publisher',
    requestId: 'req-b3',
    bookId: 'AST-B101',
    targetStatus: 'approved',
    expectedDigest: bookDraft.revisionDigest,
  });

  // Cannot publish without verified Medusa commerce link
  await assert.rejects(
    repo.transitionBookStatus({
      idToken: 'publisher',
      requestId: 'req-b4-nomedusa',
      bookId: 'AST-B101',
      targetStatus: 'published',
      expectedDigest: bookDraft.revisionDigest,
    }),
    { code: 'missing_medusa_binding' },
  );

  // Bind Medusa variant
  await repo.saveMedusaEditionLink({
    idToken: 'manager',
    requestId: 'req-m1',
    link: {
      bookId: 'AST-B101',
      editionId: 'AST-B101-PB',
      projectId: 'AST-P101',
      format: 'paperback',
      isbn13: '9780306406157',
      sku: 'AST-B101-PB-EN',
      medusaProductId: 'prod_01AST101',
      medusaVariantId: 'var_01AST101PB',
      productClass: 'bookstore_edition',
      currency: 'INR',
      priceMinor: 39900,
      mrpMinor: 49900,
      manageInventory: true,
      allowBackorder: false,
      inventoryQuantity: 18,
      active: true,
    },
  });

  // Publish book -> now materialized in catalogue_publications
  const { book: publishedBook, publication } = await repo.transitionBookStatus({
    idToken: 'publisher',
    requestId: 'req-b4',
    bookId: 'AST-B101',
    targetStatus: 'published',
    expectedDigest: bookDraft.revisionDigest,
  });
  assert.equal(publishedBook.status, 'published');
  assert.equal(publication.bookId, 'AST-B101');
  assert.equal((await repo.readPublishedBooks()).length, 1);

  // Withdraw / archive removes book from public reads immediately while retaining audit & revision history
  await repo.transitionBookStatus({
    idToken: 'publisher',
    requestId: 'req-b5',
    bookId: 'AST-B101',
    targetStatus: 'archived',
    reason: 'Withdrawn pending second edition reprint',
  });
  assert.equal((await repo.readPublishedBooks()).length, 0);

  const revisions = await repo.adminListRevisions('manager', 'AST-B101');
  assert.ok(revisions.length >= 4);
  const audits = await repo.adminListAuditLogs('manager', { entityId: 'AST-B101' });
  assert.ok(audits.some((e) => e.action === 'publication_withdrawn'));

  // Existing Admin/PPMS source records remain completely untouched
  const sourceAuthors = db._dump('authors');
  assert.equal(sourceAuthors['AST-A101'].bankDetails.accountNumber, '998877665544');
  assert.ok(db._dump(CATALOGUE_COLLECTIONS.publications)['AST-B101'].active === false);
});
