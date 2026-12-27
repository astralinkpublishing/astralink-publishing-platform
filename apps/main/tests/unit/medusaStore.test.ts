import { describe, expect, it } from 'vitest';
import {
  evaluateMedusaStoreConfig,
  normalizeMedusaBackendUrl,
  type MedusaStoreConfig,
} from '../../server/medusa/config';
import {
  mapMedusaCartToSummary,
  mergeMedusaProductsIntoPlans,
  resolvePlanIdFromMedusaProduct,
  type MedusaStoreCart,
  type MedusaStoreProduct,
} from '../../server/medusa/mapper';

describe('Astralink Medusa Store API Integration', () => {
  it('validates and normalizes Medusa backend URLs safely', () => {
    expect(normalizeMedusaBackendUrl('https://store.astralink.in///')).toBe(
      'https://store.astralink.in',
    );
    expect(normalizeMedusaBackendUrl('http://localhost:9000/')).toBe('http://localhost:9000');
    expect(normalizeMedusaBackendUrl('javascript:alert(1)')).toBe('');
    expect(normalizeMedusaBackendUrl('file:///etc/passwd')).toBe('');
    expect(normalizeMedusaBackendUrl('not-a-url')).toBe('');
  });

  it('detects missing Medusa Store API credentials accurately', () => {
    const emptyConfig: MedusaStoreConfig = {
      backendUrl: '',
      publishableKey: '',
      regionId: '',
      salesChannelId: '',
      currencyCode: 'inr',
      collectionHandle: '',
      categoryHandle: '',
      paymentProviderId: '',
    };

    const status = evaluateMedusaStoreConfig(emptyConfig);
    expect(status.configured).toBe(false);
    expect(status.missingVars).toEqual(['MEDUSA_BACKEND_URL', 'MEDUSA_PUBLISHABLE_KEY']);

    const configured = evaluateMedusaStoreConfig({
      ...emptyConfig,
      backendUrl: 'https://medusa.astralink.in',
      publishableKey: 'pk_test_example',
    });
    expect(configured.configured).toBe(true);
    expect(configured.missingVars).toEqual([]);
  });

  it('matches Medusa products to Astralink plans and skips unrelated bookstore books', () => {
    expect(
      resolvePlanIdFromMedusaProduct({ id: 'prod_1', handle: 'galaxy' }),
    ).toBe('galaxy');
    expect(
      resolvePlanIdFromMedusaProduct({ id: 'prod_2', handle: 'astralink-starlite-plan' }),
    ).toBe('starlite');
    expect(
      resolvePlanIdFromMedusaProduct({
        id: 'prod_3',
        handle: 'custom-handle',
        metadata: { plan_id: 'orbit' },
      }),
    ).toBe('orbit');
    expect(
      resolvePlanIdFromMedusaProduct({
        id: 'prod_4',
        handle: 'signature-hardcover',
        title: 'Signature Hardcover',
        metadata: { series: 'print' },
      }),
    ).toBe('signature-hardcover');
    expect(
      resolvePlanIdFromMedusaProduct({
        id: 'prod_book',
        handle: 'the-alchemy-of-words',
        title: 'The Alchemy of Words',
      }),
    ).toBeNull();
  });

  it('merges live Medusa product pricing, variants, and custom plans into publishing plans', () => {
    const medusaProducts: MedusaStoreProduct[] = [
      {
        id: 'prod_galaxy',
        handle: 'galaxy-plan',
        title: 'Galaxy Publishing Plan',
        subtitle: 'Full-Service Publishing Package',
        metadata: {
          royalty: '100% of Net Profit',
          discount_label: 'Launch Special',
        },
        variants: [
          {
            id: 'variant_galaxy',
            sku: 'AST-PLAN-GALAXY',
            calculated_price: {
              calculated_amount: 4299,
              original_amount: 6000,
              currency_code: 'inr',
            },
          },
        ],
      },
      {
        id: 'prod_hardcover',
        handle: 'sovereign',
        title: 'Sovereign Plan',
        subtitle: 'Collector Hardcover Edition',
        metadata: {
          series: 'print',
          royalty: '100% of Net Profit',
          features: ['Hardcover + Paperback + eBook', 'Official ISBN & Barcode', '30 Author Copies'],
        },
        variants: [
          {
            id: 'variant_sovereign',
            calculated_price: {
              calculated_amount: 14999,
              currency_code: 'inr',
            },
          },
        ],
      },
    ];

    const merged = mergeMedusaProductsIntoPlans(medusaProducts, 'inr');
    const galaxy = merged.find((p) => p.id === 'galaxy');
    const starlite = merged.find((p) => p.id === 'starlite');
    const sovereign = merged.find((p) => p.id === 'sovereign');

    expect(galaxy?.catalogSource).toBe('medusa');
    expect(galaxy?.medusaProductId).toBe('prod_galaxy');
    expect(galaxy?.medusaVariantId).toBe('variant_galaxy');
    expect(galaxy?.medusaSku).toBe('AST-PLAN-GALAXY');
    expect(galaxy?.priceNumeric).toBe(4299);
    expect(galaxy?.price).toBe('₹4,299');
    expect(galaxy?.originalPrice).toBe('₹6,000');
    expect(galaxy?.discountLabel).toBe('Launch Special');

    expect(starlite?.catalogSource).toBe('fallback');
    expect(starlite?.priceNumeric).toBe(999);

    expect(sovereign?.catalogSource).toBe('medusa');
    expect(sovereign?.series).toBe('print');
    expect(sovereign?.priceNumeric).toBe(14999);
    expect(sovereign?.features).toContain('30 Author Copies');
  });

  it('maps Medusa cart totals, promo discounts, and GST estimates accurately', () => {
    const cartWithoutTax: MedusaStoreCart = {
      id: 'cart_01ABC',
      region_id: 'reg_in',
      currency_code: 'inr',
      email: 'author@example.com',
      subtotal: 3999,
      discount_total: 500,
      tax_total: 0,
      total: 3499,
      promotions: [{ code: 'LAUNCH500', is_automatic: false }],
      items: [{ variant_id: 'variant_galaxy', title: 'Galaxy Plan', quantity: 1 }],
      metadata: { plan_id: 'galaxy', plan_name: 'Galaxy' },
    };

    const summary = mapMedusaCartToSummary(cartWithoutTax, {
      id: 'galaxy',
      name: 'Galaxy',
      variantId: 'variant_galaxy',
    });

    expect(summary.subtotal).toBe(3999);
    expect(summary.discountTotal).toBe(500);
    expect(summary.gstEstimated).toBe(true);
    expect(summary.effectiveTaxAmount).toBe(629.82); // 18% of 3499
    expect(summary.effectiveTotalAmount).toBe(4128.82);
    expect(summary.promotions).toEqual([{ code: 'LAUNCH500', isAutomatic: false }]);

    const cartWithMedusaTax: MedusaStoreCart = {
      ...cartWithoutTax,
      tax_total: 629.82,
      total: 4128.82,
    };

    const nativeTaxSummary = mapMedusaCartToSummary(cartWithMedusaTax, {
      id: 'galaxy',
      name: 'Galaxy',
      variantId: 'variant_galaxy',
    });
    expect(nativeTaxSummary.gstEstimated).toBe(false);
    expect(nativeTaxSummary.effectiveTaxAmount).toBe(629.82);
    expect(nativeTaxSummary.effectiveTotalAmount).toBe(4128.82);
  });
});
