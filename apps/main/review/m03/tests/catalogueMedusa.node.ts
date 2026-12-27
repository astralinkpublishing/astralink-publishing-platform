import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createIsolatedMedusaTestServer,
  createMedusaCatalogueAdapter,
  validateMedusaBaseUrl,
} from '../../../server/catalogue/medusaAdapter.mjs';

test('M03.3: Medusa URL validator blocks SSRF metadata/private hosts and requires explicit opt-in for loopback', () => {
  assert.equal(validateMedusaBaseUrl('https://commerce.astralink.in'), 'https://commerce.astralink.in');
  assert.throws(() => validateMedusaBaseUrl('http://127.0.0.1:9000'), /public HTTPS/i);
  assert.equal(validateMedusaBaseUrl('http://127.0.0.1:9000', { allowLoopback: true }), 'http://127.0.0.1:9000');
  assert.throws(() => validateMedusaBaseUrl('http://169.254.169.254/latest/meta-data', { allowLoopback: true }), /public HTTPS/i);
  assert.throws(() => validateMedusaBaseUrl('https://user:secret@commerce.astralink.in'), /credentials/i);
});

test('M03.3: isolated Medusa HTTP runtime syncs paperback, hardcover, and ebook INR variants and rejects plans/demos', async () => {
  const medusaServer = await createIsolatedMedusaTestServer({
    requiredPublishableKey: 'pk_test_astralink',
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
            allow_backorder: false,
            inventory_quantity: 42,
            metadata: { format: 'paperback', isbn13: '978-0-306-40615-7', mrp_minor: 49900 },
            calculated_price: { currency_code: 'inr', calculated_amount: 39900, original_amount: 49900 },
          },
          {
            id: 'var_01AST101HC',
            title: 'Hardcover',
            sku: 'AST-B101-HC',
            manage_inventory: true,
            allow_backorder: false,
            inventory_quantity: 3,
            metadata: { format: 'hardcover', isbn13: '9788196001018', mrp_minor: 79900 },
            prices: [{ currency_code: 'inr', amount: 69900 }],
          },
          {
            id: 'var_01AST101EB',
            title: 'eBook',
            sku: 'AST-B101-EB',
            manage_inventory: true,
            inventory_quantity: 0,
            metadata: { format: 'ebook', isbn13: '9780140449136' },
            calculated_price: { currency_code: 'inr', calculated_amount: 19900, original_amount: 24900 },
          },
        ],
      },
      {
        id: 'prod_PLAN_INFINITY',
        handle: 'infinity-publishing-plan',
        status: 'published',
        metadata: { product_class: 'publishing_plan' },
        variants: [
          {
            id: 'var_PLAN_INF',
            title: 'Infinity Plan',
            sku: 'PLAN-INFINITY-2026',
            metadata: { format: 'paperback', isbn13: '9780306406157' },
            prices: [{ currency_code: 'inr', amount: 2499900 }],
          },
        ],
      },
      {
        id: 'prod_STATIC_DEMO',
        handle: 'demo-quiet-river',
        status: 'published',
        metadata: { product_class: 'bookstore_edition', staticDemo: true },
        variants: [
          {
            id: 'var_DEMO_PB',
            title: 'Paperback',
            sku: 'AST-DEMO-PB',
            metadata: { format: 'paperback', isbn13: '9780306406157' },
            prices: [{ currency_code: 'inr', amount: 29900 }],
          },
        ],
      },
    ],
  });

  try {
    const adapter = createMedusaCatalogueAdapter({
      baseUrl: medusaServer.baseUrl,
      publishableApiKey: 'pk_test_astralink',
      allowLoopback: true,
      allowSyntheticRecords: false,
    });

    // Paperback sync
    const pb = await adapter.fetchAndNormalizeEdition({
      medusaProductId: 'prod_01AST101',
      medusaVariantId: 'var_01AST101PB',
      expectedBookId: 'AST-B101',
      expectedEditionId: 'AST-B101-PB',
      expectedProjectId: 'AST-P101',
      expectedFormat: 'paperback',
      expectedIsbn13: '9780306406157',
    });
    assert.equal(pb.currency, 'INR');
    assert.equal(pb.priceMinor, 39900);
    assert.equal(pb.mrpMinor, 49900);
    assert.equal(pb.inventoryQuantity, 42);
    assert.equal(pb.productClass, 'bookstore_edition');

    // Hardcover sync
    const hc = await adapter.fetchAndNormalizeEdition({
      medusaProductId: 'prod_01AST101',
      medusaVariantId: 'var_01AST101HC',
      expectedBookId: 'AST-B101',
      expectedEditionId: 'AST-B101-HC',
      expectedProjectId: 'AST-P101',
      expectedFormat: 'hardcover',
      expectedIsbn13: '9788196001018',
    });
    assert.equal(hc.priceMinor, 69900);
    assert.equal(hc.mrpMinor, 79900);
    assert.equal(hc.inventoryQuantity, 3);

    // eBook sync ignores physical stock depletion
    const eb = await adapter.fetchAndNormalizeEdition({
      medusaProductId: 'prod_01AST101',
      medusaVariantId: 'var_01AST101EB',
      expectedBookId: 'AST-B101',
      expectedEditionId: 'AST-B101-EB',
      expectedProjectId: 'AST-P101',
      expectedFormat: 'ebook',
      expectedIsbn13: '9780140449136',
    });
    assert.equal(eb.manageInventory, false);
    assert.equal(eb.inventoryQuantity, null);
    assert.equal(eb.priceMinor, 19900);

    // Rejects publishing plan product
    await assert.rejects(
      adapter.fetchAndNormalizeEdition({
        medusaProductId: 'prod_PLAN_INFINITY',
        medusaVariantId: 'var_PLAN_INF',
        expectedBookId: 'AST-B101',
        expectedEditionId: 'AST-B101-PB',
        expectedProjectId: 'AST-P101',
        expectedFormat: 'paperback',
        expectedIsbn13: '9780306406157',
      }),
      { code: 'publishing_plan_rejected' },
    );

    // Rejects static demo product
    await assert.rejects(
      adapter.fetchAndNormalizeEdition({
        medusaProductId: 'prod_STATIC_DEMO',
        medusaVariantId: 'var_DEMO_PB',
        expectedBookId: 'AST-B101',
        expectedEditionId: 'AST-B101-PB',
        expectedProjectId: 'AST-P101',
        expectedFormat: 'paperback',
        expectedIsbn13: '9780306406157',
      }),
      { code: 'static_demo_rejected' },
    );

    // Rejects ISBN mismatch
    await assert.rejects(
      adapter.fetchAndNormalizeEdition({
        medusaProductId: 'prod_01AST101',
        medusaVariantId: 'var_01AST101PB',
        expectedBookId: 'AST-B101',
        expectedEditionId: 'AST-B101-PB',
        expectedProjectId: 'AST-P101',
        expectedFormat: 'paperback',
        expectedIsbn13: '9788196001018',
      }),
      { code: 'isbn_mismatch' },
    );

    // Rejects bad publishable key
    const badKeyAdapter = createMedusaCatalogueAdapter({
      baseUrl: medusaServer.baseUrl,
      publishableApiKey: 'pk_wrong',
      allowLoopback: true,
    });
    await assert.rejects(badKeyAdapter.fetchProduct('prod_01AST101'), { code: 'medusa_auth_failed' });
  } finally {
    await medusaServer.close();
  }
});
