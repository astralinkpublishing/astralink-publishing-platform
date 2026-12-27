import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  ASTRALINK_BOOKSTORE_TITLES,
  ASTRALINK_PUBLISHING_PLANS,
  CATEGORY_HANDLES,
  DEFAULT_PROMOTIONS_SEED,
  COLLECTION_HANDLES,
  INDIA_REGION_CONFIG,
  SALES_CHANNEL_NAMES,
  ZOHO_PAYMENT_PROVIDER_ID,
} from '../../src/data/astralink-catalog'
import {
  cartRequiresPublishingAgreement,
  evaluatePublishingAgreementCompliance,
} from '../../src/lib/agreement-guard'
import {
  extractBearerToken,
  extractMobileFromSyntheticEmail,
  isSyntheticMobileEmail,
} from '../../src/lib/firebase-auth'
import {
  buildZohoBooksLineItems,
  createVerifiedZohoBooksInvoice,
  isZohoBooksConfigured,
  type ZohoBooksConfig,
} from '../../src/lib/zoho-books'
import {
  assertSafeZohoPaymentsMode,
  validateVerifiedPaymentAgainstExpected,
  verifyZohoWebhookSignature,
  verifyZohoWidgetSignature,
} from '../../src/lib/zoho-payments'

describe('Astralink-Commerce catalog & region configuration', () => {
  it('defines two distinct sales channels and India/INR defaults', () => {
    expect(SALES_CHANNEL_NAMES.PUBLISHING_SERVICES).toBe('Astralink Publishing Services')
    expect(SALES_CHANNEL_NAMES.BOOKSTORE).toBe('Astralink Bookstore')
    expect(INDIA_REGION_CONFIG.name).toBe('India')
    expect(INDIA_REGION_CONFIG.currency_code).toBe('inr')
    expect(INDIA_REGION_CONFIG.countries).toEqual(['in'])
    expect(ZOHO_PAYMENT_PROVIDER_ID).toBe('pp_zoho-payments_zoho-payments')
    expect(CATEGORY_HANDLES.PUBLISHING_PLANS).toBe('publishing-plans')
    expect(COLLECTION_HANDLES.PUBLISHING_PLANS).toBe('astralink-publishing-plans')
  })

  it('imports all 5 Astralink publishing plans with exact original and current INR prices', () => {
    expect(ASTRALINK_PUBLISHING_PLANS.map((p) => [p.id, p.originalPriceNumeric, p.priceNumeric])).toEqual([
      ['starlite', 1450, 999],
      ['nova', 2150, 1499],
      ['orbit', 3600, 2499],
      ['galaxy', 5750, 3999],
      ['infinity', 14300, 9999],
    ])
    for (const plan of ASTRALINK_PUBLISHING_PLANS) {
      expect(plan.features.length).toBeGreaterThanOrEqual(5)
      expect(plan.subtitle.length).toBeGreaterThan(0)
      expect(plan.handle).toBe(plan.id)
    }
  })

  it('imports all 6 Astralink bookstore titles with Paperback and eBook INR pricing', () => {
    expect(ASTRALINK_BOOKSTORE_TITLES).toHaveLength(6)
    for (const book of ASTRALINK_BOOKSTORE_TITLES) {
      expect(book.paperbackPrice).toBeGreaterThan(0)
      expect(book.ebookPrice).toBeGreaterThan(0)
      expect(book.isbnPaperback).toMatch(/^978-/)
      expect(book.isbnEbook).toMatch(/^978-/)
    }
  })
})

describe('Sandbox promotion configuration', () => {
  it('preserves the existing discounts and caps the introductory plan discount at one item', () => {
    const welcome = DEFAULT_PROMOTIONS_SEED.find(p => p.code === 'WELCOME10')
    const author = DEFAULT_PROMOTIONS_SEED.find(p => p.code === 'AUTHOR500')
    expect(welcome?.application_method).toMatchObject({type:'percentage',target_type:'items',allocation:'each',max_quantity:1,value:10,currency_code:'inr'})
    expect(author?.application_method).toMatchObject({type:'fixed',target_type:'order',value:500,currency_code:'inr'})
  })
})

describe('Publishing Agreement acceptance guard', () => {
  it('blocks payment or completion when a publishing plan cart has no agreement acceptance', () => {
    const cart = {
      id: 'cart_01TEST',
      metadata: { plan_id: 'galaxy' },
      items: [{ product_handle: 'galaxy', metadata: { agreement_required: true } }],
    }

    expect(cartRequiresPublishingAgreement(cart)).toBe(true)
    const result = evaluatePublishingAgreementCompliance(cart)
    expect(result.requiresAgreement).toBe(true)
    expect(result.accepted).toBe(false)
    expect(result.reason).toContain('Publishing Agreement acceptance is required')
  })

  it('blocks carts claiming accepted=true without a valid agreement ID or timestamp', () => {
    const result = evaluatePublishingAgreementCompliance({
      id: 'cart_02TEST',
      metadata: {
        plan_id: 'infinity',
        agreement_accepted: 'true',
        agreement_id: 'bad',
      },
      items: [{ product_handle: 'infinity' }],
    })
    expect(result.accepted).toBe(false)
  })

  it('allows publishing plan checkout once signed agreement metadata is recorded', () => {
    const acceptedAt = new Date().toISOString()
    const result = evaluatePublishingAgreementCompliance({
      id: 'cart_03TEST',
      metadata: {
        plan_id: 'nova',
        agreement_accepted: 'true',
        agreement_id: 'AGR-2026-88421',
        agreement_version: 'v2.1',
        agreement_accepted_at: acceptedAt,
      },
      items: [{ product_handle: 'nova' }],
    })
    expect(result).toEqual({
      requiresAgreement: true,
      accepted: true,
      agreementId: 'AGR-2026-88421',
      agreementVersion: 'v2.1',
      acceptedAt,
    })
  })

  it('does not require a publishing agreement for bookstore-only book orders', () => {
    const cart = {
      id: 'cart_04BOOK',
      metadata: {},
      items: [
        {
          product_handle: 'the-alchemy-of-words',
          product: {
            handle: 'the-alchemy-of-words',
            categories: [{ handle: 'printed-books' }],
          },
        },
      ],
    }

    expect(cartRequiresPublishingAgreement(cart)).toBe(false)
    expect(evaluatePublishingAgreementCompliance(cart)).toEqual({
      requiresAgreement: false,
      accepted: true,
    })
  })
})

describe('Zoho Payments security & unpaid-order prevention guards', () => {
  it('blocks live payments mode unless ALLOW_LIVE_PAYMENTS=true is explicitly set', () => {
    expect(() =>
      assertSafeZohoPaymentsMode({
        accountId: 'acc_1',
        apiKey: 'key_1',
        signingKey: 'sig_1',
        env: 'live',
        allowLivePayments: false,
      }),
    ).toThrow(/Live Zoho Payments mode is blocked/)

    expect(
      assertSafeZohoPaymentsMode({
        accountId: 'acc_1',
        apiKey: 'key_1',
        signingKey: 'sig_1',
        env: 'sandbox',
        allowLivePayments: false,
      }),
    ).toBe('sandbox')
  })

  it('verifies valid HMAC-SHA256 widget & webhook signatures and rejects tampered values', () => {
    const signingKey = 'test_zoho_signing_key_secret_12345'
    const paymentId = 'zpay_99887766'
    const sessionId = 'zpsess_11223344'
    const validSig = crypto
      .createHmac('sha256', signingKey)
      .update(`${paymentId}|${sessionId}`)
      .digest('hex')

    expect(
      verifyZohoWidgetSignature({
        paymentId,
        paymentsSessionId: sessionId,
        signature: validSig,
        signingKey,
      }),
    ).toBe(true)

    expect(
      verifyZohoWidgetSignature({
        paymentId,
        paymentsSessionId: sessionId,
        signature: `${validSig.slice(0, -2)}ff`,
        signingKey,
      }),
    ).toBe(false)

    const rawWebhook = JSON.stringify({ event_type: 'payment.succeeded', amount: 4718.82 })
    const timestamp = '1733400000'
    const validWebhookSig = crypto
      .createHmac('sha256', signingKey)
      .update(`${timestamp}.${rawWebhook}`)
      .digest('hex')

    expect(
      verifyZohoWebhookSignature({
        rawBody: rawWebhook,
        signatureHeader: `t=${timestamp},v=${validWebhookSig}`,
        webhookSigningKey: signingKey,
      }),
    ).toBe(true)

    expect(
      verifyZohoWebhookSignature({
        rawBody: rawWebhook,
        signatureHeader: `t=${timestamp},v=deadbeef`,
        webhookSigningKey: signingKey,
      }),
    ).toBe(false)
  })

  it('rejects unpaid, underpaid, or currency-mismatched Zoho payments', () => {
    expect(
      validateVerifiedPaymentAgainstExpected({
        payment: {
          verified: false,
          paymentId: 'zpay_1',
          status: 'pending',
          amount: 4718.82,
          currency: 'INR',
        },
        expectedAmount: 4718.82,
        expectedCurrency: 'INR',
      }).ok,
    ).toBe(false)

    expect(
      validateVerifiedPaymentAgainstExpected({
        payment: {
          verified: true,
          paymentId: 'zpay_2',
          status: 'succeeded',
          amount: 100,
          currency: 'INR',
        },
        expectedAmount: 4718.82,
        expectedCurrency: 'INR',
      }).ok,
    ).toBe(false)

    expect(
      validateVerifiedPaymentAgainstExpected({
        payment: {
          verified: true,
          paymentId: 'zpay_3',
          status: 'succeeded',
          amount: 4718.82,
          currency: 'USD',
        },
        expectedAmount: 4718.82,
        expectedCurrency: 'INR',
      }).ok,
    ).toBe(false)

    expect(
      validateVerifiedPaymentAgainstExpected({
        payment: {
          verified: true,
          paymentId: 'zpay_4',
          status: 'succeeded',
          amount: 4718.82,
          currency: 'INR',
        },
        expectedAmount: 4718.82,
        expectedCurrency: 'INR',
      }).ok,
    ).toBe(true)
  })
})

describe('Firebase Auth helpers & Zoho Books GST invoice builder', () => {
  it('extracts Bearer JWTs and recognizes synthetic mobile auth emails', () => {
    expect(extractBearerToken('Bearer aaa.bbb.ccc')).toBe('aaa.bbb.ccc')
    expect(extractBearerToken('Basic abc')).toBeNull()
    expect(isSyntheticMobileEmail('mobile.919876543210@phone.astralink.in')).toBe(true)
    expect(extractMobileFromSyntheticEmail('mobile.919876543210@phone.astralink.in')).toBe(
      '+919876543210',
    )
    expect(isSyntheticMobileEmail('author@example.com')).toBe(false)
  })

  it('assigns HSN 4901 (0% book tax) vs SAC 998912 (18% GST) and blocks paid invoices without payment ID', async () => {
    const cfg: ZohoBooksConfig = {
      orgId: 'org_test_1',
      clientId: 'cid',
      clientSecret: 'csec',
      refreshToken: 'rtok',
      accessToken: '',
      domain: 'IN',
      gstTaxId: 'tax_gst_18',
      bookTaxId: 'tax_exempt_0',
    }
    expect(isZohoBooksConfigured(cfg)).toBe(true)

    const items = buildZohoBooksLineItems(cfg, [
      { title: 'Galaxy Plan', sku: 'AST-PLAN-GALAXY', quantity: 1, unitPrice: 3999, isPrintedBook: false },
      { title: 'The Alchemy of Words (Paperback)', sku: 'AST-PB-1', quantity: 2, unitPrice: 399, isPrintedBook: true },
    ])
    expect(items[0]).toMatchObject({ hsn_or_sac: '998912', tax_id: 'tax_gst_18', rate: 3999 })
    expect(items[1]).toMatchObject({ hsn_or_sac: '4901', tax_id: 'tax_exempt_0', rate: 399, quantity: 2 })

    await expect(
      createVerifiedZohoBooksInvoice(cfg, {
        referenceNumber: 'ORD-UNPAID-1',
        customerName: 'Test Author',
        paymentVerified: true,
        paymentId: '',
        items: [{ title: 'Galaxy Plan', quantity: 1, unitPrice: 3999, isPrintedBook: false }],
      }),
    ).rejects.toThrow(/without a verified Zoho Payment ID/)
  })
})
