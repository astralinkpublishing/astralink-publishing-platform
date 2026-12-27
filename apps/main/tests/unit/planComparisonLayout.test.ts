import { describe, expect, it } from 'vitest';
import { PUBLISHING_PLANS } from '../../src/data/publishingData';
import { comparisonPlans, getPinnedHeaderGeometry, getComparisonHeaderOffset } from '../../src/components/plans/comparisonLayout';

describe('pricing comparison family and pinned header geometry', () => {
  it('compares only the chosen publishing family', () => {
    expect(comparisonPlans(PUBLISHING_PLANS, 'print').map(p => p.id)).toEqual(['orbit', 'galaxy', 'infinity']);
    expect(comparisonPlans(PUBLISHING_PLANS, 'ebook').map(p => p.id)).toEqual(['starlite', 'nova']);
    expect(comparisonPlans([], 'print')).toEqual([]);
  });
  it('pins below the actual navigation and releases at the end of the section', () => {
    const bounds = { top: 100, bottom: 900, left: 40, width: 900 };
    expect(getPinnedHeaderGeometry(bounds, 120, 70)).toBeNull();
    expect(getPinnedHeaderGeometry({ ...bounds, top: 10 }, 120, 70)).toEqual({ top: 70, left: 40, width: 900 });
    expect(getPinnedHeaderGeometry({ ...bounds, top: -200, bottom: 130 }, 120, 70)).toEqual({ top: 10, left: 40, width: 900 });
    expect(getPinnedHeaderGeometry({ ...bounds, top: -300, bottom: 70 }, 120, 70)).toBeNull();
  });
  it('uses the mobile navigation height rather than hardcoded desktop spacing', () => {
    expect(getPinnedHeaderGeometry({ top: 0, bottom: 800, left: 16, width: 328 }, 152, 64)).toEqual({ top: 64, left: 16, width: 328 });
  });
});

describe('visible in-flow comparison header', () => {
  it('never translates the header before the table enters the sticky region', () => {
    expect(getComparisonHeaderOffset({ top: 200, bottom: 800 }, 200, 120, 70)).toBe(0);
  });
  it('does not translate twice if native sticky already works', () => {
    expect(getComparisonHeaderOffset({ top: -100, bottom: 800 }, 70, 120, 70)).toBe(0);
  });
  it('compensates for a failed native sticky and stops at the comparison end', () => {
    expect(getComparisonHeaderOffset({ top: -100, bottom: 800 }, -100, 120, 70)).toBe(170);
    expect(getComparisonHeaderOffset({ top: -400, bottom: 150 }, -400, 120, 70)).toBe(430);
    expect(getComparisonHeaderOffset({ top: -600, bottom: 60 }, -600, 120, 70)).toBe(0);
  });
});
