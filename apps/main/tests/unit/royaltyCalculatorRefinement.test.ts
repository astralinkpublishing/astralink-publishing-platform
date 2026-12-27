import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RoyaltyCalculator, normalizeRoyaltyInput } from '../../src/components/plans/RoyaltyCalculator';
import { calculateRoyaltyEstimate, calculateEbookRoyaltyEstimate, amazonBookReferralRate, PAPERBACK_SIZE_RATES, PAPERBACK_COST_DEFAULTS, type PaperbackSize } from '../../src/components/plans/royaltyEstimate';

describe('separate paperback and ebook royalty estimators', () => {
  it('applies 55 paise per page, 25 rupees cover and distinct costs', () => {
    const r = calculateRoyaltyEstimate(299, 160, 50, 100);
    expect(r.interiorCost).toBe(88);
    expect(r.coverCost).toBe(25);
    expect(r.printCost).toBe(113);
    expect(r.shipping).toBe(55);
    expect(r.referralFee).toBe(5.98);
    expect(r.closingFee).toBe(15);
    expect(r.feeGst).toBe(13.68);
    expect(r.totalCost).toBe(207.66);
    expect(r.authorRoyaltyPerBook).toBe(91.34);
    expect(r.monthlyRoyalty).toBe(4567);
  });
  it('applies the selected trim size to printing, total costs and minimum MRP', () => {
    const expected: [PaperbackSize, number, number, number][] = [
      ['a5', 110, 25, 135],
      ['trade', 120, 35, 155],
      ['b5', 140, 40, 180],
      ['a4', 180, 55, 235],
    ];
    for (const [size, interior, cover, total] of expected) {
      const result = calculateRoyaltyEstimate(499, 200, 50, 100, PAPERBACK_COST_DEFAULTS, size);
      expect(result.pageRate).toBe(PAPERBACK_SIZE_RATES[size].pageRate);
      expect(result.interiorCost).toBe(interior);
      expect(result.coverCost).toBe(cover);
      expect(result.printCost).toBe(total);
      expect(calculateRoyaltyEstimate(result.recommendedMinMrp, 200, 50, 100, PAPERBACK_COST_DEFAULTS, size).isBelowBreakEven).toBe(false);
    }
    const small = calculateRoyaltyEstimate(299, 200, 50, 100, PAPERBACK_COST_DEFAULTS, 'a5');
    const large = calculateRoyaltyEstimate(299, 200, 50, 100, PAPERBACK_COST_DEFAULTS, 'a4');
    expect(large.recommendedMinMrp).toBeGreaterThan(small.recommendedMinMrp);
    expect(large.authorRoyaltyPerBook).toBeLessThan(small.authorRoyaltyPerBook);
  });
  it('uses marketplace price brackets and independent editable costs', () => {
    expect([250, 251, 500, 501, 1000, 1001].map(amazonBookReferralRate)).toEqual([0, .02, .02, .04, .04, .135]);
    const r = calculateRoyaltyEstimate(299, 160, 0, 75, { shipping: 0, packaging: 0, closing: 0, other: 0 });
    expect(r.shipping).toBe(0);
    expect(r.monthlyRoyalty).toBe(0);
  });
  it('does not deduct printing or physical shipping from ebook royalties', () => {
    expect(calculateEbookRoyaltyEstimate(100, 50, 35).monthlyRoyalty).toBe(1750);
    expect(calculateEbookRoyaltyEstimate(100, 50, 52).monthlyRoyalty).toBe(2600);
    expect(calculateEbookRoyaltyEstimate(100, 50, 70, 2).authorRoyaltyPerBook).toBe(68);
  });
  it('clamps numeric inputs', () => {
    expect(normalizeRoyaltyInput('299', 300, 150, 999)).toBe(299);
    expect(normalizeRoyaltyInput('2000', 300, 150, 999)).toBe(999);
    expect(normalizeRoyaltyInput('', 299, 150, 999)).toBe(299);
  });
  it('renders both formats with separate controls and breakdowns', () => {
    const print = renderToStaticMarkup(React.createElement(RoyaltyCalculator, { initialFormat: 'print' }));
    const ebook = renderToStaticMarkup(React.createElement(RoyaltyCalculator, { initialFormat: 'ebook' }));
    expect(print.match(/type="range"/g)).toHaveLength(3);
    expect(ebook.match(/type="range"/g)).toHaveLength(2);
    expect(print).toContain('Interior printing');
    expect(print).toContain('Delivery estimate');
    expect(ebook).toContain('Google Play Books');
    expect(ebook).toContain('100% of net revenue');
    expect(ebook).not.toContain('Number of pages');
    expect(ebook).not.toContain('paperback-book-size');
    expect(print).toContain('paperback-book-size');
    for (const key of Object.keys(PAPERBACK_SIZE_RATES)) expect(print).toContain('value="' + key + '"');
    expect(print).toContain('Printing subtotal');
    expect(print).toContain('paper quality');
    expect(print).toContain('lamination');
    expect(print).not.toContain('₹0.55 / page');
    expect(print).not.toContain('Estimated black-and-white interior printing.');
    expect(ebook).not.toContain('paper quality');
    expect(print).not.toContain('Choose Galaxy');
  });
});
