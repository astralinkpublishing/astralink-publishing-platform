import React, { useState } from 'react';
import { PUBLISHING_PLANS, type PublishingPlan } from '../../data/publishingData';
import type { PlanSelectionIntent } from './PlanCard';
import { PlanCategoryTabs } from './PlanCategoryTabs';
import { PlanPackageIcon } from './PlanPackageIcon';
import { comparisonPlans, type ComparisonSeries } from './comparisonLayout';
import { getComparisonCell, type ComparisonCell, type ComparisonKey } from './comparisonCells';
import './plan-comparison.css';

interface PlanComparisonProps {
  plans?: PublishingPlan[];
  onSelectPlan: (planId: string, intent?: PlanSelectionIntent) => void;
  initialSeries?: ComparisonSeries;
}

const GROUPS: { title: string; rows: { key: ComparisonKey; label: string }[] }[] = [
  { title: 'Publishing & earnings', rows: [
    { key: 'paperback', label: 'Paperback publishing' },
    { key: 'ebook', label: 'eBook publishing' },
    { key: 'royalty', label: 'Author royalty' },
    { key: 'isbn', label: 'Official ISBN & barcode' },
  ] },
  { title: 'Book production', rows: [
    { key: 'coverDesign', label: 'Cover design' },
    { key: 'interiorFormatting', label: 'Interior formatting' },
    { key: 'manuscriptTyping', label: 'Manuscript typing' },
  ] },
  { title: 'Copies & promotion', rows: [
    { key: 'authorCopies', label: 'Author copies' },
    { key: 'socialMedia', label: 'Social media promotion' },
  ] },
];

function CellValue({ cell }: { cell: ComparisonCell }) {
  if (cell.kind === 'included') return (
    <svg viewBox="0 0 24 24" width="21" height="21" role="img" aria-label="Included" className="astral-comparison-mark">
      <circle cx="12" cy="12" r="10" fill="#0A2A66" />
      <path d="M7.7 12.1l2.8 2.8 5.8-6" fill="none" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  if (cell.kind === 'excluded') return (
    <svg viewBox="0 0 24 24" width="21" height="21" role="img" aria-label="Not included" className="astral-comparison-mark">
      <path d="M8 8l8 8m0-8l-8 8" stroke="#53647C" strokeWidth="1.7" strokeLinecap="round" fill="none" />
    </svg>
  );
  return cell.kind === 'text' ? <span>{cell.text}</span> : <span>Not specified</span>;
}

export const PlanComparison: React.FC<PlanComparisonProps> = ({ plans = PUBLISHING_PLANS, onSelectPlan, initialSeries = 'print' }) => {
  const [series, setSeries] = useState<ComparisonSeries>(initialSeries);
  const [differencesOnly, setDifferencesOnly] = useState(false);
  const family = comparisonPlans(plans, series);
  const groups = GROUPS.map(group => ({
    ...group,
    rows: group.rows.filter(row => !differencesOnly ||
      new Set(family.map(plan => JSON.stringify(getComparisonCell(plan, row.key)))).size > 1),
  })).filter(group => group.rows.length > 0);

  return (
    <section id="compare-plans" aria-labelledby="compare-plans-heading" className="py-14 sm:py-20 bg-white border-t border-[#E2EAF5] scroll-mt-24">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
        <header className="text-center max-w-xl mx-auto mb-6">
          <h2 id="compare-plans-heading" className="font-serif text-3xl sm:text-4xl font-semibold text-[#0A2A66] tracking-tight">Compare plans</h2>
          <p className="mt-3 text-sm sm:text-base text-[#53647C]">Find the right fit for your book.</p>
        </header>
        <PlanCategoryTabs context="comparison" activeView={series} onChangeView={value => { setSeries(value === 'ebook' ? 'ebook' : 'print'); setDifferencesOnly(false); }} />
        <div className="flex justify-end mb-3">
          <label className="inline-flex items-center gap-2 text-sm text-[#53647C] min-h-11 cursor-pointer">
            <input type="checkbox" checked={differencesOnly} onChange={event => setDifferencesOnly(event.target.checked)} className="w-4 h-4 accent-[#0A2A66]" />
            Show differences only
          </label>
        </div>
        {family.length === 0 ? (
          <p className="rounded-2xl border border-[#E2EAF5] p-6 text-center text-sm text-[#53647C]" role="status">No plans are currently listed in this category. Try the other publishing format.</p>
        ) : (
          <div className="astral-comparison" data-testid="comparison-boundary">
            <table className="astral-comparison-table" data-testid="comparison-table">
              <caption className="astral-comparison-caption">{series === 'print' ? 'Paperback and eBook' : 'eBook'} plan comparison</caption>
              <colgroup>
                <col style={{ width: '28%' }} />
                {family.map(plan => <col key={plan.id} style={{ width: (72 / family.length) + '%' }} />)}
              </colgroup>
              <thead data-testid="comparison-sticky-header">
                <tr>
                  <th scope="col" className="astral-comparison-feature-title">Features</th>
                  {family.map(plan => (
                    <th scope="col" key={plan.id} className="astral-comparison-plan" data-comparison-plan={plan.id}>
                      <div className="astral-comparison-plan-title">
                        <PlanPackageIcon planId={plan.id} size={32} />
                        <span>{plan.name}</span>
                      </div>
                      <p className="astral-comparison-price">{plan.price} <small>+ GST</small></p>
                      <button className="astral-comparison-choose" type="button" onClick={() => onSelectPlan(plan.id, 'buy')} aria-label={`Choose ${plan.name}`}>Choose</button>
                    </th>
                  ))}
                </tr>
              </thead>
              {groups.map(group => (
                <tbody key={group.title}>
                  <tr className="astral-comparison-group-title"><th scope="rowgroup" colSpan={family.length + 1}>{group.title}</th></tr>
                  {group.rows.map(row => (
                    <tr key={row.key} data-comparison-feature={row.key}>
                      <th scope="row" className="astral-comparison-label">{row.label}</th>
                      {family.map(plan => (
                        <td key={plan.id} className="astral-comparison-value"><CellValue cell={getComparisonCell(plan, row.key)} /></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              ))}
              {!groups.length && <tbody><tr><td colSpan={family.length + 1} className="astral-comparison-value">No differences in the listed features. Turn off the filter to view all specifications.</td></tr></tbody>}
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
