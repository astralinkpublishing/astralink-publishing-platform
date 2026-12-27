import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertNoPrivateFields,
  isNonBookstoreProduct,
  isStaticDemoRecord,
  isValidIsbn13,
  normalizeIsbn13,
  projectPublicAuthorProfile,
  projectPublicBook,
  projectPublicEdition,
  validatePublicHttpsUrl,
  validateUniquenessAcrossCatalogue,
} from '../../../server/catalogue/contract.mjs';

test('M03.1: ISBN-13 checksum validation accepts real checksums and rejects invalid ones', () => {
  assert.equal(isValidIsbn13('978-0-306-40615-7'), true);
  assert.equal(normalizeIsbn13('978-0-306-40615-7'), '9780306406157');
  assert.equal(isValidIsbn13('9788196001018'), true);
  assert.equal(isValidIsbn13('978-0-306-40615-8'), false);
  assert.equal(isValidIsbn13('1234567890123'), false);
  assert.equal(isValidIsbn13('not-an-isbn'), false);
});

test('M03.1: public URL validator enforces public HTTPS and blocks XSS, credentials, and SSRF targets', () => {
  assert.equal(
    validatePublicHttpsUrl('https://cdn.astralink.in/covers/river.webp'),
    'https://cdn.astralink.in/covers/river.webp',
  );
  assert.throws(() => validatePublicHttpsUrl('javascript:alert(1)'), /public HTTPS/i);
  assert.throws(() => validatePublicHttpsUrl('data:image/svg+xml;base64,PHN2Zz4='), /public HTTPS/i);
  assert.throws(() => validatePublicHttpsUrl('https://user:pass@cdn.astralink.in/a.jpg'), /public HTTPS/i);
  assert.throws(() => validatePublicHttpsUrl('https://169.254.169.254/latest/meta-data'), /public HTTPS/i);
  assert.throws(() => validatePublicHttpsUrl('https://127.0.0.1/internal.jpg'), /public HTTPS/i);
  assert.throws(() => validatePublicHttpsUrl('http://cdn.astralink.in/cover.jpg'), /public HTTPS/i);
});

test('M03.1: public projections strictly allowlist fields and reject any private/PII leakage', () => {
  const rawAuthor = {
    authorId: 'AST-A101',
    slug: 'ananya-sharma',
    displayName: 'Ananya Sharma',
    penName: 'A. Sharma',
    photoUrl: 'https://cdn.astralink.in/authors/ananya.jpg',
    role: 'Novelist',
    category: 'Fiction',
    location: 'Jaipur, India',
    bio: 'Author of contemporary Indian fiction.',
    testimonial: 'Publishing with Astralink was seamless.',
    displayOrder: 1,
    publishedRevision: 2,
    publishedAt: '2026-12-06T00:00:00.000Z',
    // Private fields that MUST be stripped by projection:
    portalEmail: 'ananya.private@example.com',
    mobileNumber: '+91-9999999999',
    bankDetails: { accountNumber: '123456789012', ifscCode: 'HDFC0001234', upiId: 'ananya@okhdfc' },
    royaltyRateLabel: '100% Net Profit',
    authorSignatureDataUrl: 'data:image/png;base64,SECRET',
  };

  const edition = projectPublicEdition(
    {
      editionId: 'AST-B101-PB',
      format: 'paperback',
      language: 'English',
      isbn13: '978-0-306-40615-7',
    },
    {
      sku: 'AST-B101-PB-EN',
      medusaProductId: 'prod_01AST101',
      medusaVariantId: 'variant_01AST101PB',
      currency: 'INR',
      priceMinor: 39900,
      mrpMinor: 49900,
      manageInventory: true,
      allowBackorder: false,
      inventoryQuantity: 24,
      active: true,
    },
    'monsoon-letters',
  );

  const publicBook = projectPublicBook(
    {
      bookId: 'AST-B101',
      slug: 'monsoon-letters',
      title: 'Monsoon Letters',
      subtitle: 'Stories from Rajasthan',
      synopsis: 'An evocative collection of interlinked stories set across Jaipur and Udaipur.',
      language: 'English',
      pageCount: 248,
      publicationDate: '2026-11-15',
      coverImageUrl: 'https://cdn.astralink.in/books/monsoon-letters.webp',
      categorySlugs: ['fiction'],
      collectionSlugs: ['new-releases'],
      featured: true,
      displayOrder: 1,
      status: 'published',
      publishedRevision: 3,
      publishedAt: '2026-12-06T00:00:00.000Z',
      adminReviewNotes: 'INTERNAL STAFF NOTE',
      planPrice: 'INR 25000',
    },
    [rawAuthor],
    [edition],
  );

  const publicAuthor = projectPublicAuthorProfile(rawAuthor, [publicBook]);

  assert.equal('portalEmail' in publicAuthor, false);
  assert.equal('bankDetails' in publicAuthor, false);
  assert.equal('mobileNumber' in publicAuthor, false);
  assert.equal('adminReviewNotes' in publicBook, false);
  assert.equal('planPrice' in publicBook, false);
  assert.equal(publicBook.editions[0].currency, 'INR');
  assert.equal(publicBook.editions[0].priceMinor, 39900);
  assert.equal(publicBook.editions[0].stockStatus, 'in_stock');

  assert.throws(
    () => assertNoPrivateFields({ ok: true, nested: { bankDetails: { accountNumber: '123' } } }),
    /Forbidden private field/,
  );
  assert.throws(
    () => assertNoPrivateFields({ items: [{ royaltyPrintPct: 80 }] }),
    /Forbidden private field/,
  );
});

test('M03.1: duplicate IDs, slugs, ISBNs, SKUs, and Medusa variants are rejected for active records', () => {
  const baseBook = {
    bookId: 'AST-B201',
    slug: 'desert-wind',
    status: 'draft',
    editions: [
      { editionId: 'AST-B201-PB', isbn13: '9780306406157', sku: 'AST-DW-PB', medusaVariantId: 'var_dw_pb' },
    ],
  };

  assert.throws(
    () =>
      validateUniquenessAcrossCatalogue({
        books: [
          baseBook,
          { ...baseBook, bookId: 'AST-B202', slug: 'desert-wind', editions: [] },
        ],
      }),
    /Duplicate book slug/,
  );

  assert.throws(
    () =>
      validateUniquenessAcrossCatalogue({
        books: [
          baseBook,
          {
            bookId: 'AST-B202',
            slug: 'other-wind',
            status: 'draft',
            editions: [
              { editionId: 'AST-B202-PB', isbn13: '9780306406157', sku: 'AST-OW-PB', medusaVariantId: 'var_ow_pb' },
            ],
          },
        ],
      }),
    /Duplicate ISBN-13/,
  );

  // Archived record does not collide with active replacement
  assert.doesNotThrow(() =>
    validateUniquenessAcrossCatalogue({
      books: [
        { ...baseBook, status: 'archived' },
        { ...baseBook, bookId: 'AST-B202', status: 'draft' },
      ],
    }),
  );
});

test('M03.1: publishing plans and static demo products are isolated from bookstore catalogue', () => {
  assert.equal(isNonBookstoreProduct({ productClass: 'publishing_plan' }), true);
  assert.equal(isNonBookstoreProduct({ sku: 'PLAN-INFINITY-2026' }), true);
  assert.equal(isNonBookstoreProduct({ handle: 'elite-publishing-plan' }), true);
  assert.equal(isNonBookstoreProduct({ productClass: 'bookstore_edition', sku: 'AST-B101-PB' }), false);

  assert.equal(isStaticDemoRecord({ id: 'DEMO-B01' }), true);
  assert.equal(isStaticDemoRecord({ handle: 'demo-the-quiet-river' }), true);
  assert.equal(isStaticDemoRecord({ source: 'demo_reference' }), true);
  assert.equal(isStaticDemoRecord({ metadata: { staticDemo: true } }), true);
  assert.equal(isStaticDemoRecord({ id: 'AST-B101', slug: 'monsoon-letters' }), false);
});
