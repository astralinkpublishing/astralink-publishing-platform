import { describe, expect, it } from 'vitest';
import { PUBLISHING_PLANS, PLAN_COMPARISON_ROWS } from '../../src/data/publishingData';
import {
  filterPlansBySeries,
  resolvePlansCatalogNotice,
} from '../../src/hooks/usePublishingPlans';
import { calculateRoyaltyEstimate } from '../../src/components/plans/RoyaltyCalculator';

describe('Phase 01: Real Publishing Plans Catalogue Integrity', () => {
  it('preserves all 5 real package IDs, series, prices and recommendations', () => {
    expect(PUBLISHING_PLANS.map((p) => p.id)).toEqual([
      'starlite',
      'nova',
      'orbit',
      'galaxy',
      'infinity',
    ]);

    const byId = Object.fromEntries(PUBLISHING_PLANS.map((p) => [p.id, p]));

    expect(byId.starlite.priceNumeric).toBe(999);
    expect(byId.starlite.series).toBe('ebook');
    expect(byId.starlite.ctaLabel).toBe('Choose Starlite');

    expect(byId.nova.priceNumeric).toBe(1499);
    expect(byId.nova.series).toBe('ebook');
    expect(byId.nova.featured).toBe(true);
    expect(byId.nova.badgeText).toBe('Recommended');

    expect(byId.orbit.priceNumeric).toBe(2499);
    expect(byId.orbit.series).toBe('print');
    expect(byId.orbit.excludedFeatures?.length).toBeGreaterThan(0);

    expect(byId.galaxy.priceNumeric).toBe(3999);
    expect(byId.galaxy.series).toBe('print');
    expect(byId.galaxy.featured).toBe(true);
    expect(byId.galaxy.badgeText).toBe('Recommended');

    expect(byId.infinity.priceNumeric).toBe(9999);
    expect(byId.infinity.series).toBe('print');
    expect(byId.infinity.ctaLabel).toBe('Choose Infinity');

    for (const plan of PUBLISHING_PLANS) {
      expect(plan.priceNote.toLowerCase()).toContain('gst');
      for (const row of PLAN_COMPARISON_ROWS) {
        expect(typeof plan.comparison[row.key]).toBe('string');
        expect(plan.comparison[row.key].length).toBeGreaterThan(0);
      }
    }
  });

  it('filters plans cleanly across all, print and ebook categories', () => {
    expect(filterPlansBySeries(PUBLISHING_PLANS, 'all')).toHaveLength(5);
    expect(filterPlansBySeries(PUBLISHING_PLANS, 'print').map((p) => p.id)).toEqual([
      'orbit',
      'galaxy',
      'infinity',
    ]);
    expect(filterPlansBySeries(PUBLISHING_PLANS, 'ebook').map((p) => p.id)).toEqual([
      'starlite',
      'nova',
    ]);
  });
});

describe('Phase 01: Honest Catalogue Loading & Fallback States', () => {
  it('returns loading state while catalogue request is in flight', () => {
    const notice = resolvePlansCatalogNotice({
      loading: true,
      configured: true,
      source: 'fallback',
      planCount: 5,
    });
    expect(notice).toEqual({
      tone: 'loading',
      message: 'Checking current publishing catalogue…',
      canRetry: false,
    });
  });

  it('returns null when live Medusa store sync succeeds cleanly', () => {
    const notice = resolvePlansCatalogNotice({
      loading: false,
      configured: true,
      source: 'medusa',
      planCount: 5,
    });
    expect(notice).toBeNull();
  });

  it('returns retryable warning notice when fetch fails', () => {
    const notice = resolvePlansCatalogNotice({
      loading: false,
      configured: true,
      source: 'fallback',
      fetchError: 'Network error',
      planCount: 5,
    });
    expect(notice?.tone).toBe('warning');
    expect(notice?.canRetry).toBe(true);
    expect(notice?.message).toContain('temporarily unreachable');
  });

  it('returns retryable warning notice when backend reports syncWarning', () => {
    const notice = resolvePlansCatalogNotice({
      loading: false,
      configured: true,
      source: 'fallback',
      syncWarning: 'Medusa upstream timeout',
      planCount: 5,
    });
    expect(notice?.tone).toBe('warning');
    expect(notice?.canRetry).toBe(true);
  });

  it('returns honest non-noisy info notice when using standard published catalogue without Medusa configured', () => {
    const notice = resolvePlansCatalogNotice({
      loading: false,
      configured: false,
      source: 'fallback',
      planCount: 5,
    });
    expect(notice?.tone).toBe('info');
    expect(notice?.canRetry).toBe(false);
    expect(notice?.message).not.toContain('MEDUSA_');
  });

  it('returns retryable unavailable notice when catalogue list is empty', () => {
    const notice = resolvePlansCatalogNotice({
      loading: false,
      configured: true,
      source: 'fallback',
      planCount: 0,
    });
    expect(notice?.tone).toBe('warning');
    expect(notice?.canRetry).toBe(true);
    expect(notice?.message).toContain('temporarily unavailable');
  });
});

describe('Royalty Calculator Math: current paperback cost model', () => {
  it('computes 100% and 75% of net profit', () => {
    const full = calculateRoyaltyEstimate(299, 160, 50, 100);
    expect(full.printCost).toBe(113);
    expect(full.authorRoyaltyPerBook).toBe(91.34);
    expect(full.monthlyRoyalty).toBe(4567);
    expect(full.annualRoyalty).toBe(54804);
    expect(full.isBelowBreakEven).toBe(false);
    const orbit = calculateRoyaltyEstimate(299, 160, 50, 75);
    expect(orbit.authorRoyaltyPerBook).toBe(68.51);
    expect(orbit.monthlyRoyalty).toBe(3425.5);
    expect(orbit.annualRoyalty).toBe(41106);
  });
  it('flags below-break-even pricing and recommends a viable minimum MRP', () => {
    const low = calculateRoyaltyEstimate(150, 400, 20, 100);
    expect(low.isBelowBreakEven).toBe(true);
    expect(low.authorRoyaltyPerBook).toBe(0);
    expect(low.recommendedMinMrp).toBeGreaterThan(150);
    expect(calculateRoyaltyEstimate(low.recommendedMinMrp, 400, 20, 100).isBelowBreakEven).toBe(false);
  });
});
