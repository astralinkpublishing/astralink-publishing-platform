import test from 'node:test';
import assert from 'node:assert/strict';
import { mapLiveCommerceToBookstoreState } from '../src/integration/commerceAdminClient.ts';

test('mapLiveCommerceToBookstoreState maps Medusa Bookstore books, physical inventory, categories, and collections into non-synthetic Admin state', () => {
  const state = mapLiveCommerceToBookstoreState({
    status: {
      configured: true,
      reachable: true,
      indiaRegion: { id: 'reg_in', name: 'India', currency_code: 'inr' },
      publishingChannel: { id: 'sc_pub', name: 'Astralink Publishing Services' },
      bookstoreChannel: { id: 'sc_store', name: 'Astralink Bookstore' },
      primaryStockLocation: {
        id: 'sloc_jpr',
        name: 'Astralink Jaipur Press & Warehouse',
        address: { city: 'Jaipur', province: 'Rajasthan', country_code: 'in' },
      },
      stockLocations: [
        {
          id: 'sloc_jpr',
          name: 'Astralink Jaipur Press & Warehouse',
          address: { city: 'Jaipur', province: 'Rajasthan', country_code: 'in' },
        },
      ],
      missingVars: [],
      capabilities: {
        catalogueManager: true,
        cataloguePublisher: true,
        publicationApprover: true,
        storefrontPreview: true,
        isAdmin: true,
      },
    },
    products: [
      {
        id: 'prod_book_1',
        title: 'Monsoon Letters',
        subtitle: 'Selected Poems',
        handle: 'monsoon-letters',
        description: 'Collected poetry.',
        status: 'published',
        categories: [{ id: 'cat_poetry', name: 'Poetry', handle: 'poetry' }],
        collection_id: 'col_featured',
        metadata: {
          language: 'English',
          genre: 'Poetry',
          featured: true,
          publishing_project_id: 'PROJ-101',
        },
        variants: [
          {
            id: 'variant_pb_1',
            title: 'Paperback',
            sku: 'AST-ML-PB',
            ean: '9789391049555',
            manage_inventory: true,
            weight: 260,
            prices: [{ amount: 349, currency_code: 'inr' }],
            metadata: { format: 'paperback', isbn13: '9789391049555', mrp_inr: 399, reorder_point: 8 },
            inventory_items: [
              {
                inventory_item_id: 'iitem_pb_1',
                inventory: {
                  id: 'iitem_pb_1',
                  location_levels: [
                    {
                      location_id: 'sloc_jpr',
                      stocked_quantity: 45,
                      reserved_quantity: 5,
                      available_quantity: 40,
                    },
                  ],
                },
              },
            ],
          },
          {
            id: 'variant_eb_1',
            title: 'eBook',
            sku: 'AST-ML-EB',
            manage_inventory: false,
            prices: [{ amount: 149, currency_code: 'inr' }],
            metadata: { format: 'ebook', mrp_inr: 199 },
          },
        ],
      },
    ],
    categories: [{ id: 'cat_poetry', name: 'Poetry', handle: 'poetry', is_active: true, rank: 0 }],
    collections: [
      {
        id: 'col_featured',
        title: 'Featured Reads',
        handle: 'featured-reads',
        metadata: { featured: true, description: 'Homepage shelf' },
      },
    ],
  });

  assert.equal(state.isSynthetic, false);
  assert.equal(state.role, 'catalogue_publisher');
  assert.equal(state.books.length, 1);
  assert.equal(state.books[0].publicationState, 'Published');
  assert.equal(state.books[0].editions.length, 2);
  assert.equal(state.books[0].editions[0].salePricePaise, 34900);
  assert.equal(state.books[0].editions[0].mrpPaise, 39900);
  assert.equal(state.books[0].editions[0].inventoryItemId, 'iitem_pb_1');
  // Physical edition creates warehouse inventory allocation; eBook does not
  assert.equal(state.inventory.length, 1);
  assert.equal(state.inventory[0].available, 40);
  assert.equal(state.inventory[0].reserved, 5);
  assert.equal(state.inventory[0].medusaInventoryItemId, 'iitem_pb_1');
  assert.equal(state.collections[0].bookIds.includes('prod_book_1'), true);
});

test('mapLiveCommerceToBookstoreState maps M04 promotions/shipping and M05 orders with separate payment, physical, and digital fulfilment states', () => {
  const state = mapLiveCommerceToBookstoreState({
    status: {
      configured: true,
      reachable: true,
      indiaRegion: { id: 'reg_in', name: 'India', currency_code: 'inr' },
      publishingChannel: { id: 'sc_pub', name: 'Astralink Publishing Services' },
      bookstoreChannel: { id: 'sc_store', name: 'Astralink Bookstore' },
      primaryStockLocation: null,
      stockLocations: [],
      missingVars: [],
      capabilities: {
        catalogueManager: true,
        cataloguePublisher: true,
        publicationApprover: true,
        storefrontPreview: true,
        isAdmin: true,
      },
    },
    products: [],
    categories: [],
    collections: [],
    promotions: [
      {
        id: 'promo_launch15',
        code: 'LAUNCH15',
        status: 'active',
        application_method: { type: 'percentage', value: 15, currency_code: 'inr' },
        rules: [{ attribute: 'subtotal', operator: 'gte', values: [{ value: '500' }] }],
        campaign: { name: 'Launch Offer', starts_at: '2026-01-01', ends_at: '2026-12-31' },
      },
    ],
    shippingZones: [
      {
        id: 'zone_raj',
        name: 'Rajasthan & NCR',
        regions: ['Rajasthan', 'Delhi'],
        pincodePrefixes: ['30', '11'],
        serviceable: true,
        methods: [
          {
            id: 'sm_1',
            name: 'Standard Courier',
            carrier: 'Delhivery',
            estimatedDays: '2-4 days',
            flatRateInr: 49,
            freeThresholdInr: 799,
            codAvailable: false,
            active: true,
          },
        ],
      },
    ],
    dispatchSettings: {
      originWarehouseName: 'Astralink Jaipur Hub',
      originPincode: '302001',
      handlingHours: 18,
      cutoffTimeIst: '15:30',
      autoAssignAwb: false,
      enableCod: false,
      maxCodOrderInr: 0,
    },
    orders: [
      {
        id: 'order_m05_1',
        orderNumber: 'AST-8001',
        classification: 'bookstore',
        ownerUid: 'uid-reader-1',
        customerId: 'cus_1',
        customerName: 'Rohan Verma',
        customerEmail: 'rohan@example.com',
        currencyCode: 'INR',
        items: [
          {
            id: 'li_1',
            title: 'Monsoon Letters',
            variantId: 'variant_pb_1',
            sku: 'AST-ML-PB',
            format: 'paperback',
            quantity: 1,
            unitPriceInr: 349,
            lineTotalInr: 349,
          },
          {
            id: 'li_2',
            title: 'Monsoon Letters (eBook)',
            variantId: 'variant_eb_1',
            sku: 'AST-ML-EB',
            format: 'ebook',
            quantity: 1,
            unitPriceInr: 149,
            lineTotalInr: 149,
          },
        ],
        subtotalInr: 498,
        discountInr: 50,
        shippingInr: 49,
        taxInr: 27,
        totalInr: 524,
        paidAmountInr: 524,
        outstandingBalanceInr: 0,
        couponCode: 'LAUNCH15',
        paymentStatus: 'paid',
        fulfilmentStatus: 'shipped',
        shippingAddressSummary: 'Jaipur, Rajasthan, 302001',
        courierName: 'Delhivery',
        trackingNumber: 'DLV-777',
        digitalEntitlements: [
          { id: 'ent_1', status: 'issued', issuedAt: '2026-12-10T11:00:00Z', accessCodeRef: 'ENT-AST-8001-1' },
        ],
        createdAt: '2026-12-10T10:00:00Z',
        updatedAt: '2026-12-10T11:00:00Z',
      },
    ],
  });

  assert.equal(state.discounts.length, 1);
  assert.equal(state.discounts[0].code, 'LAUNCH15');
  assert.equal(state.discounts[0].minOrderPaise, 50000);
  assert.equal(state.shippingZones.length, 1);
  assert.equal(state.shippingZones[0].methods[0].flatRatePaise, 4900);
  assert.equal(state.dispatchSettings.originWarehouseName, 'Astralink Jaipur Hub');
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].paymentStatus, 'Paid');
  assert.equal(state.orders[0].physicalStatus, 'Dispatched');
  assert.equal(state.orders[0].digitalStatus, 'Access Issued');
  assert.equal(state.orders[0].trackingNumber, 'DLV-777');
});

