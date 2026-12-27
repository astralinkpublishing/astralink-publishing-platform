import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  createCatalogueRepository,
  createInMemoryFirestoreAdapter,
} from '../../../server/catalogue/repository.mjs';
import {
  createIsolatedMedusaTestServer,
  createMedusaCatalogueAdapter,
} from '../../../server/catalogue/medusaAdapter.mjs';
import { createCatalogueApiHandler } from '../../../server/catalogue/apiHandler.mjs';
import {
  createCentralCatalogueClient,
  selectBookEdition,
} from '../src/integration/catalogueClient.ts';
import {
  ADMIN_CATALOGUE_SECTIONS,
  canAccessAdminCatalogueSection,
  createAdminCatalogueClient,
} from '../src/features/catalogue/catalogueAdminFoundation.ts';
import {
  formatInrMinor,
  getAuthorProfileRoute,
  getBookDetailRoute,
} from '../src/domain/catalogueContract.ts';

async function startTestStack({ maxResponseBytes = 262144 } = {}) {
  const medusaServer = await createIsolatedMedusaTestServer({
    requiredPublishableKey: 'pk_test_stack',
    products: [
      {
        id: 'prod_01AST101',
        handle: 'monsoon-letters',
        status: 'published',
        metadata: { product_class: 'bookstore_edition' },
        variants: [
          {
            id: 'var_01AST101PB',
            title: 'Paperback',
            sku: 'AST-B101-PB',
            manage_inventory: true,
            inventory_quantity: 20,
            metadata: { format: 'paperback', isbn13: '9780306406157', mrp_minor: 49900 },
            calculated_price: { currency_code: 'inr', calculated_amount: 39900, original_amount: 49900 },
          },
          {
            id: 'var_01AST101EB',
            title: 'eBook',
            sku: 'AST-B101-EB',
            manage_inventory: false,
            metadata: { format: 'ebook', isbn13: '9780140449136' },
            calculated_price: { currency_code: 'inr', calculated_amount: 19900, original_amount: 24900 },
          },
        ],
      },
    ],
  });

  const db = createInMemoryFirestoreAdapter({
    admins: {
      'uid-pub': { uid: 'uid-pub', role: 'admin', active: true },
      'uid-mgr': { uid: 'uid-mgr', role: 'admin', active: true },
    },
    authors: {
      'AST-A101': {
        id: 'AST-A101',
        name: 'Ananya Sharma',
        portalEmail: 'private.ananya@example.com',
        bankDetails: { accountNumber: '111122223333', ifscCode: 'HDFC0000123' },
      },
    },
    projects: {
      'AST-P101': {
        id: 'AST-P101',
        authorId: 'AST-A101',
        bookId: 'AST-B101',
        title: 'Monsoon Letters',
      },
    },
  });

  const auth = {
    async verifyIdToken(token) {
      if (token === 'pub-token') {
        return { uid: 'uid-pub', email: 'pub@astralink.in', email_verified: true, cataloguePublisher: true };
      }
      if (token === 'mgr-token') {
        return { uid: 'uid-mgr', email: 'mgr@astralink.in', email_verified: true, catalogueManager: true };
      }
      throw new Error('Unauthorized');
    },
  };

  const repository = createCatalogueRepository({
    auth,
    db,
    clock: () => new Date('2026-12-06T12:00:00.000Z'),
  });

  const medusaAdapter = createMedusaCatalogueAdapter({
    baseUrl: medusaServer.baseUrl,
    publishableApiKey: 'pk_test_stack',
    allowLoopback: true,
  });

  const handler = createCatalogueApiHandler({
    repository,
    medusaAdapter,
    allowedPublicOrigins: ['https://astralink.in', 'https://bookstore.astralink.in'],
    allowedAdminOrigins: ['https://admin.astralink.in'],
    maxResponseBytes,
    clock: () => new Date('2026-12-06T12:00:00.000Z'),
  });

  const apiServer = http.createServer(handler);
  await new Promise((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const address = apiServer.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  return {
    apiOrigin: `http://127.0.0.1:${port}`,
    medusaServer,
    async close() {
      await new Promise((resolve, reject) => apiServer.close((e) => (e ? reject(e) : resolve())));
      await medusaServer.close();
    },
  };
}

test('M03.4–M03.6 end-to-end: Admin publication flow, Central Catalogue API, Bookstore & Our Authors clients, ETag caching, and withdrawal', async () => {
  const stack = await startTestStack();
  try {
    const pubAdmin = createAdminCatalogueClient({
      enabled: true,
      origin: stack.apiOrigin,
      allowLoopback: true,
      getIdToken: async () => 'pub-token',
    });
    const mgrAdmin = createAdminCatalogueClient({
      enabled: true,
      origin: stack.apiOrigin,
      allowLoopback: true,
      getIdToken: async () => 'mgr-token',
    });
    const consumer = createCentralCatalogueClient({
      enabled: true,
      origin: stack.apiOrigin,
      allowLoopback: true,
    });

    // M03.6 capability verification
    const mgrCaps = await mgrAdmin.getCapabilities();
    assert.equal(mgrCaps.kind, 'ok');
    if (mgrCaps.kind === 'ok') {
      assert.equal(canAccessAdminCatalogueSection(mgrCaps.data.capabilities, 'books_editions'), true);
      assert.equal(canAccessAdminCatalogueSection(mgrCaps.data.capabilities, 'draft_publication'), false);
    }
    assert.equal(ADMIN_CATALOGUE_SECTIONS.length, 7);

    // 1. Category & Collection setup
    const catRes = await mgrAdmin.saveCategory('req-cat-1', {
      categoryId: 'CAT-FIC',
      slug: 'fiction',
      name: 'Fiction',
      description: 'Literary and contemporary fiction',
      displayOrder: 1,
    });
    assert.equal(catRes.kind, 'ok');

    const colRes = await mgrAdmin.saveCollection('req-col-1', {
      collectionId: 'COL-NEW',
      slug: 'new-releases',
      name: 'New Releases',
      description: 'Newly released Astralink books',
      bookIds: ['AST-B101'],
      displayOrder: 1,
    });
    assert.equal(colRes.kind, 'ok');

    // 2. Author draft -> review -> approve -> publish
    const aDraft = await mgrAdmin.saveAuthorDraft('req-a1', {
      authorId: 'AST-A101',
      slug: 'ananya-sharma',
      displayName: 'Ananya Sharma',
      role: 'Author',
      category: 'Fiction',
      location: 'Jaipur, India',
      bio: 'Writes fiction inspired by Rajasthan.',
      showOnOurAuthors: true,
      displayOrder: 1,
    });
    assert.equal(aDraft.kind, 'ok');
    const authorDigest = aDraft.kind === 'ok' ? String(aDraft.data.revisionDigest) : '';

    await mgrAdmin.transitionAuthor('AST-A101', { requestId: 'req-a2', targetStatus: 'review' });
    // Manager cannot approve
    const deniedApprove = await mgrAdmin.transitionAuthor('AST-A101', {
      requestId: 'req-a3-deny',
      targetStatus: 'approved',
      expectedDigest: authorDigest,
    });
    assert.equal(deniedApprove.kind, 'denied');

    await pubAdmin.transitionAuthor('AST-A101', {
      requestId: 'req-a3',
      targetStatus: 'approved',
      expectedDigest: authorDigest,
    });
    await pubAdmin.transitionAuthor('AST-A101', {
      requestId: 'req-a4',
      targetStatus: 'published',
      expectedDigest: authorDigest,
    });

    // 3. Book draft + Medusa HTTP sync for both paperback & ebook editions
    const bDraft = await mgrAdmin.saveBookDraft('req-b1', {
      bookId: 'AST-B101',
      projectId: 'AST-P101',
      slug: 'monsoon-letters',
      title: 'Monsoon Letters',
      subtitle: 'Stories from Rajasthan',
      synopsis: 'An evocative collection of interlinked stories celebrating Indian monsoon memories.',
      language: 'English',
      pageCount: 248,
      publicationDate: '2026-11-15',
      coverImageUrl: 'https://cdn.astralink.in/books/monsoon-letters.webp',
      authorIds: ['AST-A101'],
      categorySlugs: ['fiction'],
      collectionSlugs: ['new-releases'],
      featured: true,
      displayOrder: 1,
      editions: [
        { editionId: 'AST-B101-PB', format: 'paperback', language: 'English', isbn13: '9780306406157' },
        { editionId: 'AST-B101-EB', format: 'ebook', language: 'English', isbn13: '9780140449136' },
      ],
    });
    assert.equal(bDraft.kind, 'ok');
    const bookDigest = bDraft.kind === 'ok' ? String(bDraft.data.revisionDigest) : '';

    const syncPb = await mgrAdmin.syncEditionFromMedusa('AST-B101-PB', {
      requestId: 'req-sync-pb',
      bookId: 'AST-B101',
      projectId: 'AST-P101',
      format: 'paperback',
      isbn13: '9780306406157',
      medusaProductId: 'prod_01AST101',
      medusaVariantId: 'var_01AST101PB',
    });
    assert.equal(syncPb.kind, 'ok');

    const syncEb = await mgrAdmin.syncEditionFromMedusa('AST-B101-EB', {
      requestId: 'req-sync-eb',
      bookId: 'AST-B101',
      projectId: 'AST-P101',
      format: 'ebook',
      isbn13: '9780140449136',
      medusaProductId: 'prod_01AST101',
      medusaVariantId: 'var_01AST101EB',
    });
    assert.equal(syncEb.kind, 'ok');

    // Storefront preview works BEFORE publishing while public API still returns 404
    const previewRes = await mgrAdmin.getStorefrontPreview('AST-B101');
    assert.equal(previewRes.kind, 'ok');
    if (previewRes.kind === 'ok') {
      assert.equal(previewRes.data.isPreview, true);
      assert.equal(previewRes.data.actualStatus, 'draft');
      assert.equal(previewRes.data.preview?.editions.length, 2);
    }
    assert.equal((await consumer.getBook('monsoon-letters')).kind, 'not_found');

    // 4. Approve & publish book
    await mgrAdmin.transitionBook('AST-B101', { requestId: 'req-b2', targetStatus: 'review' });
    await pubAdmin.transitionBook('AST-B101', {
      requestId: 'req-b3',
      targetStatus: 'approved',
      expectedDigest: bookDigest,
    });
    const pubBookRes = await pubAdmin.transitionBook('AST-B101', {
      requestId: 'req-b4',
      targetStatus: 'published',
      expectedDigest: bookDigest,
    });
    assert.equal(pubBookRes.kind, 'ok');

    // 5. M03.4 & M03.5 Bookstore consumer queries, filtering, edition selection, ETag/304
    const listRes = await consumer.listBooks({ category: 'fiction', format: 'paperback', limit: 10 });
    assert.equal(listRes.kind, 'ok');
    assert.ok(listRes.kind === 'ok' && listRes.etag);
    if (listRes.kind === 'ok') {
      assert.equal(listRes.data.items.length, 1);
      const book = listRes.data.items[0];
      assert.equal(book.bookId, 'AST-B101');
      assert.equal(book.editions.length, 2);
      const defaultEd = selectBookEdition(book);
      assert.equal(defaultEd?.format, 'paperback');
      assert.equal(formatInrMinor(defaultEd?.priceMinor ?? 0), '₹399');
      assert.equal(getBookDetailRoute(book.slug, defaultEd?.editionId), '/books/monsoon-letters?edition=AST-B101-PB');

      const ebookEd = selectBookEdition(book, { format: 'ebook' });
      assert.equal(ebookEd?.stockStatus, 'digital_available');

      // Conditional GET with matching ETag returns 304 Not Modified
      const notMod = await consumer.listBooks({ category: 'fiction', format: 'paperback', limit: 10 }, listRes.etag ?? undefined);
      assert.equal(notMod.kind, 'not_modified');
    }

    // Our Authors directory & profile consistency
    const authorsRes = await consumer.listOurAuthors({ category: 'Fiction' });
    assert.equal(authorsRes.kind, 'ok');
    if (authorsRes.kind === 'ok') {
      assert.equal(authorsRes.data.items.length, 1);
      const author = authorsRes.data.items[0];
      assert.equal(author.authorId, 'AST-A101');
      assert.deepEqual(author.publishedBookIds, ['AST-B101']);
      assert.equal(getAuthorProfileRoute(author.slug), '/authors/ananya-sharma');
      assert.equal('portalEmail' in (author as unknown as Record<string, unknown>), false);
      assert.equal('bankDetails' in (author as unknown as Record<string, unknown>), false);
    }

    // Categories & Collections report accurate published counts
    const catsRes = await consumer.listCategories();
    assert.equal(catsRes.kind, 'ok');
    if (catsRes.kind === 'ok') assert.equal(catsRes.data.items[0].publishedBookCount, 1);

    const colsRes = await consumer.listCollections();
    assert.equal(colsRes.kind, 'ok');
    if (colsRes.kind === 'ok') assert.equal(colsRes.data.items[0].publishedBookCount, 1);

    // 6. CORS boundary check: admin routes never return wildcard CORS
    const corsResp = await fetch(`${stack.apiOrigin}/api/admin/v1/catalogue/books`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(corsResp.headers.get('access-control-allow-origin'), null);

    // 7. Immediate safe withdrawal hides book from Bookstore & Our Authors
    const withdrawRes = await pubAdmin.transitionBook('AST-B101', {
      requestId: 'req-b5',
      targetStatus: 'archived',
      reason: 'Temporary catalogue recall',
    });
    assert.equal(withdrawRes.kind, 'ok');
    assert.equal((await consumer.getBook('monsoon-letters')).kind, 'not_found');

    const afterWithdraw = await consumer.listBooks();
    assert.equal(afterWithdraw.kind, 'ok');
    if (afterWithdraw.kind === 'ok') {
      assert.equal(afterWithdraw.data.items.length, 0);
    }

    // Audit trail & revision history accessible via M03.6 admin API
    const auditRes = await mgrAdmin.listAuditLogs('AST-B101');
    assert.equal(auditRes.kind, 'ok');
    if (auditRes.kind === 'ok') {
      assert.ok(auditRes.data.some((e) => e.action === 'publication_withdrawn'));
    }
    const revRes = await mgrAdmin.listRevisions('AST-B101');
    assert.equal(revRes.kind, 'ok');
    if (revRes.kind === 'ok') {
      assert.ok(revRes.data.length >= 4);
    }
  } finally {
    await stack.close();
  }
});

test('M03.4: public API enforces query validation and response size cap (HTTP 413)', async () => {
  const stack = await startTestStack({ maxResponseBytes: 64 });
  try {
    // Oversized response triggers HTTP 413 cleanly
    const tooBig = await fetch(`${stack.apiOrigin}/api/bookstore/v1/catalogue`);
    assert.equal(tooBig.status, 413);
    assert.equal(tooBig.headers.get('cache-control'), 'no-store');

    // Invalid filter parameters return HTTP 400
    const badFormat = await fetch(`${stack.apiOrigin}/api/bookstore/v1/catalogue?format=invalid`);
    assert.equal(badFormat.status, 400);
    const badLimit = await fetch(`${stack.apiOrigin}/api/bookstore/v1/catalogue?limit=999`);
    assert.equal(badLimit.status, 400);
    const badCursor = await fetch(`${stack.apiOrigin}/api/bookstore/v1/catalogue?cursor=not-valid!!!`);
    assert.equal(badCursor.status, 400);
  } finally {
    await stack.close();
  }
});
