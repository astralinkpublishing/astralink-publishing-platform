import type { PublishingPlan, PlanComparisonData } from '../../data/publishingData';

export type ComparisonCell = { kind: 'included' | 'excluded' | 'unknown' } | { kind: 'text'; text: string };
export type ComparisonKey = keyof PlanComparisonData | 'paperback' | 'ebook';

export function getComparisonCell(plan: PublishingPlan, key: ComparisonKey): ComparisonCell {
  if (key === 'paperback' || key === 'ebook') {
    const format = plan.comparison?.format?.trim().toLowerCase();
    if (format === 'paperback + ebook') return { kind: 'included' };
    if (format === 'ebook only') return { kind: key === 'ebook' ? 'included' : 'excluded' };
    return { kind: 'unknown' };
  }
  const value = plan.comparison?.[key];
  if (typeof value !== 'string' || !value.trim()) return { kind: 'unknown' };
  const text = value.trim();
  const normalized = text.toLowerCase();
  if (['—', '–', '-', 'not included', 'no'].includes(normalized)) return { kind: 'excluded' };
  if (['included', 'yes'].includes(normalized)) return { kind: 'included' };
  return { kind: 'text', text: key === 'interiorFormatting' && normalized === 'print-ready pdf' ? 'Print-ready PDF required' : text };
}
