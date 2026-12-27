import { describe, expect, it, vi, afterEach } from 'vitest';
import express from 'express';
import {
  DEFAULT_SHIPPING_CONFIG,
  calculateShippingQuote,
  isValidIndianPincode,
} from '../../server/medusa/shippingEngine';
import {
  applyAdminFulfilmentAction,
  canCustomerRequestCancel,
  canCustomerRequestReturn,
  evaluateDigitalEntitlementEligibility,
  type CommerceOrderRecord,
} from '../../server/medusa/ordersService';
import { createMedusaStoreRouter } from '../../server/medusa/router';
import { createMedusaAdminRouter, type AdminActor } from '../../server/medusa/adminRouter';

async function invokeApp(
  app: express.Express,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  options?: { headers?: Record<string, string>; body?: Record<string, unknown> },
): Promise<{ status: number; json: Record<string, unknown> }> {
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Unable to bind test port');
    const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
      method,
      headers: {
        ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options?.headers || {}),
      },
      ...(options?.body ? { body: JSON.stringify(options.body) } : {}),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function makeOrder(overrides: Partial<CommerceOrderRecord> = {}): CommerceOrderRecord {
  const now = '2026-12-10T10:00:00.000Z';
  return {
    id: 'ord_test_1',
    orderNumber: 'AST-5001',
    classification: 'bookstore',
    ownerUid: 'uid-alice',
    customerId: 'cus_alice',
    customerName: 'Alice Sharma',
    customerEmail: 'alice@example.com',
    currencyCode: 'INR',
    items: [
      {
        id: 'item_pb_1',
        title: 'The Quiet River',
        variantId: 'variant_pb_1',
        sku: 'AST-QR-PB',
        format: 'paperback',
        quantity: 2,
        unitPriceInr: 399,
        lineTotalInr: 798,
      },
      {
        id: 'item_eb_1',
        title: 'The Quiet River (eBook)',
        variantId: 'variant_eb_1',
        sku: 'AST-QR-EB',
        format: 'ebook',
        quantity: 1,
        unitPriceInr: 199,
        lineTotalInr: 199,
      },
    ],
    subtotalInr: 997,
    discountInr: 0,
    shippingInr: 0,
    taxInr: 36,
    totalInr: 1033,
    paidAmountInr: 0,
    outstandingBalanceInr: 1033,
    paymentStatus: 'pending_payment',
    fulfilmentStatus: 'pending_payment',
    shippingAddressSummary: '42 MI Road, Jaipur, Rajasthan, 302001',
    shipmentUpdates: [],
    digitalEntitlements: [
      {
        id: 'ent_1',
        orderId: 'ord_test_1',
        ownerUid: 'uid-alice',
        bookId: 'variant_eb_1',
        editionId: 'item_eb_1',
        title: 'The Quiet River (eBook)',
        sku: 'AST-QR-EB',
        format: 'ebook',
        status: 'locked',
      },
    ],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('M04–M05 Cart, Promotions, Shipping, Orders, Fulfilment & Digital Entitlements', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('M04 Shipping Engine: separates digital eBooks, retail weight/free-shipping, and author copies', () => {
    expect(isValidIndianPincode('302001')).toBe(true);
    expect(isValidIndianPincode('002001')).toBe(false);
    expect(isValidIndianPincode('12345')).toBe(false);

    // 1. Digital-only eBook -> ₹0 instant delivery without PIN
    const ebookQuote = calculateShippingQuote({
      subtotalInr: 199,
      items: [{ format: 'ebook', quantity: 1 }],
    });
    expect(ebookQuote.serviceable).toBe(true);
    expect(ebookQuote.deliveryClass).toBe('digital_only');
    expect(ebookQuote.shippingInr).toBe(0);

    // 2. Retail physical in Jaipur (Rajasthan zone) under free-shipping threshold with weight slab (900g -> +1 slab of ₹20)
    const retailWeightQuote = calculateShippingQuote({
      pincode: '302001',
      subtotalInr: 500,
      items: [{ format: 'paperback', quantity: 3, weightGrams: 300 }],
    });
    expect(retailWeightQuote.serviceable).toBe(true);
    expect(retailWeightQuote.zoneId).toBe('zone_rajasthan_ncr');
    expect(retailWeightQuote.totalWeightGrams).toBe(900);
    expect(retailWeightQuote.shippingInr).toBe(49 + 20);
    expect(retailWeightQuote.freeShippingApplied).toBe(false);

    // 3. Retail physical qualifying for free shipping in Jaipur (>= ₹799)
    const freeQuote = calculateShippingQuote({
      pincode: '302001',
      subtotalInr: 850,
      items: [{ format: 'paperback', quantity: 2, weightGrams: 300 }],
    });
    expect(freeQuote.serviceable).toBe(true);
    expect(freeQuote.freeShippingApplied).toBe(true);
    expect(freeQuote.shippingInr).toBe(0);

    // 4. Author copies follow distinct author-copy flat + weight schedule and do not get retail free shipping
    const authorCopiesQuote = calculateShippingQuote({
      pincode: '400001',
      subtotalInr: 3000,
      items: [{ format: 'paperback', quantity: 5, weightGrams: 300, isAuthorCopy: true }],
    });
    expect(authorCopiesQuote.serviceable).toBe(true);
    expect(authorCopiesQuote.deliveryClass).toBe('author_copies');
    expect(authorCopiesQuote.freeShippingApplied).toBe(false);
    // 1500g = 3 slabs -> 2 extra slabs * ₹25 + ₹149 metro author flat = ₹199
    expect(authorCopiesQuote.shippingInr).toBe(149 + 50);

    // 5. Invalid PIN rejected cleanly
    const badPin = calculateShippingQuote({
      pincode: '99999',
      subtotalInr: 399,
      items: [{ format: 'paperback', quantity: 1 }],
    });
    expect(badPin.serviceable).toBe(false);
  });

  it('M05 Order State Machine: enforces separate payment/fulfilment, blocks unpaid ship/digital issue, tracks partial offline payments and non-live refunds', () => {
    const unpaid = makeOrder();

    // Cannot issue digital eBook entitlement before verified full payment
    const blockedDigital = applyAdminFulfilmentAction(unpaid, { action: 'issue_digital' }, 'admin@astralink.in');
    expect(blockedDigital.ok).toBe(false);
    expect(evaluateDigitalEntitlementEligibility(unpaid)).toBe(false);

    // Confirm -> Pack -> Attempt to ship while unpaid must fail
    const confirmed = applyAdminFulfilmentAction(unpaid, { action: 'confirm' }, 'admin@astralink.in');
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    const packed = applyAdminFulfilmentAction(confirmed.order, { action: 'pack' }, 'admin@astralink.in');
    expect(packed.ok).toBe(true);
    if (!packed.ok) return;
    const blockedShip = applyAdminFulfilmentAction(
      packed.order,
      { action: 'ship', courierName: 'Delhivery', trackingNumber: 'DLV123456' },
      'admin@astralink.in',
    );
    expect(blockedShip.ok).toBe(false);

    // Partial offline payment records outstanding balance without marking order paid
    const partialPay = applyAdminFulfilmentAction(
      packed.order,
      { action: 'record_offline_payment', amountInr: 500, reference: 'UPI-101' },
      'admin@astralink.in',
    );
    expect(partialPay.ok).toBe(true);
    if (!partialPay.ok) return;
    expect(partialPay.order.paymentStatus).toBe('partially_paid');
    expect(partialPay.order.outstandingBalanceInr).toBe(533);
    expect(evaluateDigitalEntitlementEligibility(partialPay.order)).toBe(false);

    // Completing remaining balance marks paid and unlocks digital eligibility
    const fullPay = applyAdminFulfilmentAction(
      partialPay.order,
      { action: 'record_offline_payment', amountInr: 533, reference: 'UPI-102' },
      'admin@astralink.in',
    );
    expect(fullPay.ok).toBe(true);
    if (!fullPay.ok) return;
    expect(fullPay.order.paymentStatus).toBe('paid');
    expect(fullPay.order.outstandingBalanceInr).toBe(0);
    expect(evaluateDigitalEntitlementEligibility(fullPay.order)).toBe(true);

    // Non-HTTPS tracking URL rejected
    const badTrack = applyAdminFulfilmentAction(
      fullPay.order,
      { action: 'ship', courierName: 'Delhivery', trackingNumber: 'DLV123', trackingUrl: 'http://insecure.example/t' },
      'admin@astralink.in',
    );
    expect(badTrack.ok).toBe(false);

    // Valid ship + deliver + issue digital (and prevent duplicate digital issue)
    const shipped = applyAdminFulfilmentAction(
      fullPay.order,
      { action: 'ship', courierName: 'Delhivery', trackingNumber: 'DLV123456', trackingUrl: 'https://track.delhivery.com/DLV123456' },
      'admin@astralink.in',
    );
    expect(shipped.ok).toBe(true);
    if (!shipped.ok) return;
    expect(shipped.order.fulfilmentStatus).toBe('shipped');
    expect(canCustomerRequestCancel(shipped.order)).toBe(false);

    const delivered = applyAdminFulfilmentAction(shipped.order, { action: 'deliver' }, 'admin@astralink.in');
    expect(delivered.ok).toBe(true);
    if (!delivered.ok) return;
    expect(delivered.order.fulfilmentStatus).toBe('delivered');
    expect(canCustomerRequestReturn(delivered.order)).toBe(true);

    const issued = applyAdminFulfilmentAction(delivered.order, { action: 'issue_digital' }, 'admin@astralink.in');
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    expect(issued.order.digitalEntitlements[0].status).toBe('issued');

    const duplicateIssue = applyAdminFulfilmentAction(issued.order, { action: 'issue_digital' }, 'admin@astralink.in');
    expect(duplicateIssue.ok).toBe(false);

    // Refund eligibility request records administrative intent only (financialSettlementExecuted: false)
    const refundReq = applyAdminFulfilmentAction(
      issued.order,
      { action: 'request_refund', amountInr: 399, reason: 'Damaged paperback cover' },
      'admin@astralink.in',
    );
    expect(refundReq.ok).toBe(true);
    if (!refundReq.ok) return;
    expect(refundReq.order.refundRequest?.financialSettlementExecuted).toBe(false);
    expect(refundReq.order.paymentStatus).toBe('refund_requested');
  });

  it('M04/M05 Customer Router: enforces shipping-quote anti-tampering, order ownership isolation, cancel/return eligibility, and digital entitlement gating', async () => {
    const ordersMemory = new Map<string, CommerceOrderRecord>();
    ordersMemory.set(
      'ord_alice_paid',
      makeOrder({
        id: 'ord_alice_paid',
        ownerUid: 'uid-alice',
        paymentStatus: 'paid',
        paidAmountInr: 1033,
        outstandingBalanceInr: 0,
        fulfilmentStatus: 'confirmed',
        digitalEntitlements: [
          {
            id: 'ent_alice_1',
            orderId: 'ord_alice_paid',
            ownerUid: 'uid-alice',
            bookId: 'variant_eb_1',
            editionId: 'item_eb_1',
            title: 'The Quiet River (eBook)',
            sku: 'AST-QR-EB',
            format: 'ebook',
            status: 'issued',
            accessCodeRef: 'ENT-AST-5001-1',
          },
        ],
      }),
    );
    ordersMemory.set(
      'ord_bob_unpaid',
      makeOrder({
        id: 'ord_bob_unpaid',
        orderNumber: 'AST-5002',
        ownerUid: 'uid-bob',
        customerEmail: 'bob@example.com',
        paymentStatus: 'pending_payment',
        fulfilmentStatus: 'pending_payment',
      }),
    );

    const app = express();
    app.use(
      '/api/medusa',
      createMedusaStoreRouter({
        commerceOrdersMemory: ordersMemory,
        tokenVerifier: async (token) => {
          if (token === 'alice-token') return { uid: 'uid-alice', email: 'alice@example.com' };
          if (token === 'bob-token') return { uid: 'uid-bob', email: 'bob@example.com' };
          return null;
        },
      }),
    );

    // Shipping quote rejects client shipping override
    const tamperedQuote = await invokeApp(app, 'POST', '/api/medusa/bookstore/shipping-quote', {
      body: { shippingInr: 0, subtotalInr: 300, items: [{ format: 'paperback', quantity: 1 }] },
    });
    expect(tamperedQuote.status).toBe(400);
    expect(tamperedQuote.json.code).toBe('PRICE_MANIPULATION_DETECTED');

    // Valid shipping quote works for Jaipur PIN
    const quoteRes = await invokeApp(app, 'POST', '/api/medusa/bookstore/shipping-quote', {
      body: { pincode: '302001', subtotalInr: 399, items: [{ format: 'paperback', quantity: 1 }] },
    });
    expect(quoteRes.status).toBe(200);
    expect((quoteRes.json.quote as Record<string, unknown>).serviceable).toBe(true);
    expect((quoteRes.json.quote as Record<string, unknown>).shippingInr).toBe(49);

    // Customer orders strictly isolated by ownerUid
    const aliceOrders = await invokeApp(app, 'GET', '/api/medusa/orders', {
      headers: { Authorization: 'Bearer alice-token' },
    });
    expect(aliceOrders.status).toBe(200);
    expect(aliceOrders.json.orders as unknown[]).toHaveLength(1);
    expect(((aliceOrders.json.orders as Array<Record<string, unknown>>)[0]).id).toBe('ord_alice_paid');

    // Bob cannot submit cancellation request on Alice's order (404)
    const crossUserReq = await invokeApp(app, 'POST', '/api/medusa/orders/ord_alice_paid/request', {
      headers: { Authorization: 'Bearer bob-token' },
      body: { type: 'cancel', reason: 'Trying to cancel another customer order' },
    });
    expect(crossUserReq.status).toBe(404);

    // Alice can submit eligible cancellation request once; duplicate blocked with 409
    const aliceCancel = await invokeApp(app, 'POST', '/api/medusa/orders/ord_alice_paid/request', {
      headers: { Authorization: 'Bearer alice-token' },
      body: { type: 'cancel', reason: 'Ordered wrong edition by mistake' },
    });
    expect(aliceCancel.status).toBe(200);
    const duplicateCancel = await invokeApp(app, 'POST', '/api/medusa/orders/ord_alice_paid/request', {
      headers: { Authorization: 'Bearer alice-token' },
      body: { type: 'cancel', reason: 'Duplicate cancel attempt' },
    });
    expect(duplicateCancel.status).toBe(409);

    // Digital entitlements: Bob (unpaid) receives 0; Alice (paid) receives 1 without raw URLs
    const bobDigital = await invokeApp(app, 'GET', '/api/medusa/digital-entitlements', {
      headers: { Authorization: 'Bearer bob-token' },
    });
    expect(bobDigital.status).toBe(200);
    expect(bobDigital.json.entitlements as unknown[]).toHaveLength(0);

    const aliceDigital = await invokeApp(app, 'GET', '/api/medusa/digital-entitlements', {
      headers: { Authorization: 'Bearer alice-token' },
    });
    expect(aliceDigital.status).toBe(200);
    expect(aliceDigital.json.entitlements as unknown[]).toHaveLength(1);
  });

  it('M04/M05 Admin Router: filters publishing vs bookstore orders, saves shipping zones, and enforces RBAC on fulfilment & cancellation', async () => {
    const ordersMemory = new Map<string, CommerceOrderRecord>();
    ordersMemory.set('ord_book_1', makeOrder({ id: 'ord_book_1', classification: 'bookstore', paymentStatus: 'paid', paidAmountInr: 1033, outstandingBalanceInr: 0, fulfilmentStatus: 'confirmed' }));
    ordersMemory.set('ord_pub_1', makeOrder({ id: 'ord_pub_1', orderNumber: 'AST-PUB-9', classification: 'publishing', paymentStatus: 'paid', paidAmountInr: 4299, outstandingBalanceInr: 0, fulfilmentStatus: 'confirmed' }));

    const managerActor: AdminActor = {
      uid: 'staff-mgr',
      email: 'mgr@astralink.in',
      capabilities: {
        catalogueManager: true,
        cataloguePublisher: false,
        publicationApprover: false,
        storefrontPreview: true,
        isAdmin: false,
      },
    };
    const adminActor: AdminActor = {
      uid: 'staff-admin',
      email: 'admin@astralink.in',
      capabilities: {
        catalogueManager: true,
        cataloguePublisher: true,
        publicationApprover: true,
        storefrontPreview: true,
        isAdmin: true,
      },
    };

    const shippingMemory = { state: structuredClone(DEFAULT_SHIPPING_CONFIG) };
    const app = express();
    app.use(
      '/api/admin/v1/commerce',
      createMedusaAdminRouter({
        auth: { verifyIdToken: vi.fn() },
        db: {} as never,
        commerceOrdersMemory: ordersMemory,
        shippingConfigMemory: shippingMemory,
        adminAuthorizer: async (token) => {
          if (token === 'mgr') return managerActor;
          if (token === 'admin') return adminActor;
          throw new Error('bad');
        },
      }),
    );

    // Filter orders by classification=publishing
    const pubOrders = await invokeApp(app, 'GET', '/api/admin/v1/commerce/orders?classification=publishing', {
      headers: { Authorization: 'Bearer mgr' },
    });
    expect(pubOrders.status).toBe(200);
    expect(pubOrders.json.orders as unknown[]).toHaveLength(1);
    expect(((pubOrders.json.orders as Array<Record<string, unknown>>)[0]).id).toBe('ord_pub_1');

    // Manager can pack order, but cannot cancel (403 senior admin approval required)
    const packRes = await invokeApp(app, 'POST', '/api/admin/v1/commerce/orders/ord_book_1/fulfilment', {
      headers: { Authorization: 'Bearer mgr' },
      body: { action: 'pack' },
    });
    expect(packRes.status).toBe(200);
    expect((packRes.json.order as Record<string, unknown>).fulfilmentStatus).toBe('packed');

    const forbiddenCancel = await invokeApp(app, 'POST', '/api/admin/v1/commerce/orders/ord_book_1/fulfilment', {
      headers: { Authorization: 'Bearer mgr' },
      body: { action: 'cancel', reason: 'Attempt by non-approver' },
    });
    expect(forbiddenCancel.status).toBe(403);

    // Senior admin can ship with courier + tracking
    const shipRes = await invokeApp(app, 'POST', '/api/admin/v1/commerce/orders/ord_book_1/fulfilment', {
      headers: { Authorization: 'Bearer admin' },
      body: {
        action: 'ship',
        courierName: 'BlueDart',
        trackingNumber: 'BD-987654',
        trackingUrl: 'https://bluedart.com/track/BD-987654',
      },
    });
    expect(shipRes.status).toBe(200);
    expect((shipRes.json.order as Record<string, unknown>).fulfilmentStatus).toBe('shipped');
    expect((shipRes.json.order as Record<string, unknown>).trackingNumber).toBe('BD-987654');

    // Shipping zone persistence works & validates input
    const saveZone = await invokeApp(app, 'POST', '/api/admin/v1/commerce/shipping/zones', {
      headers: { Authorization: 'Bearer mgr' },
      body: {
        id: 'zone_northeast',
        name: 'North East India',
        regions: ['Assam', 'Meghalaya'],
        pincodePrefixes: ['78', '79'],
        serviceable: true,
        methods: [
          {
            id: 'sm_ne_std',
            name: 'India Post Air',
            carrier: 'India Post',
            estimatedDays: '5–8 business days',
            flatRateInr: 95,
            weightRatePer500gInr: 35,
            freeThresholdInr: 1499,
            authorCopyFlatRateInr: 220,
            codAvailable: false,
            active: true,
          },
        ],
      },
    });
    expect(saveZone.status).toBe(200);
    expect(shippingMemory.state.zones.some((z) => z.id === 'zone_northeast')).toBe(true);
  });
});
