import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PUBLISHING_PLANS } from '../../src/data/publishingData';
import { PlanComparison } from '../../src/components/plans/PlanComparison';
import { getComparisonCell } from '../../src/components/plans/comparisonCells';

describe('comparison renders complete visible content', () => {
  const render = (initialSeries: 'print' | 'ebook') => renderToStaticMarkup(
    React.createElement(PlanComparison, { plans: PUBLISHING_PLANS, onSelectPlan: () => {}, initialSeries }),
  );
  it.each([
    ['print', ['orbit', 'galaxy', 'infinity']],
    ['ebook', ['starlite', 'nova']],
  ] as const)('renders a complete %s table with the selected packages', (series, ids) => {
    const html = render(series);
    expect(html).toContain('<table');
    expect(html).toContain('<thead');
    expect(html.match(/data-comparison-feature=/g)).toHaveLength(9);
    expect(html.match(/data-comparison-plan=/g)).toHaveLength(ids.length);
    for (const id of ids) expect(html).toContain('data-comparison-plan="' + id + '"');
    expect(html).toContain('aria-label="Included"');
    expect(html).toContain('aria-label="Not included"');
  });
  it('preserves quantitative and conditional details instead of inventing inclusion', () => {
    const orbit = PUBLISHING_PLANS.find(p => p.id === 'orbit')!;
    const infinity = PUBLISHING_PLANS.find(p => p.id === 'infinity')!;
    expect(getComparisonCell(orbit, 'isbn')).toEqual({ kind: 'included' });
    expect(getComparisonCell(orbit, 'manuscriptTyping')).toEqual({ kind: 'excluded' });
    expect(getComparisonCell(orbit, 'interiorFormatting')).toEqual({ kind: 'text', text: 'Print-ready PDF required' });
    expect(getComparisonCell(infinity, 'authorCopies')).toEqual({ kind: 'text', text: '20 Copies + Free Delivery' });
    expect(getComparisonCell(infinity, 'royalty')).toEqual({ kind: 'text', text: '100%' });
    expect(getComparisonCell({ ...orbit, comparison: { ...orbit.comparison, isbn: '' } }, 'isbn')).toEqual({ kind: 'unknown' });
  });
});
