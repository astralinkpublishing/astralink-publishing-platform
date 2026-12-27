import { useId, useState } from 'react';
import { Check, X } from 'lucide-react';
import { PlanPackageIcon } from './PlanPackageIcon';
import { PUBLISHING_PLANS, PLAN_COMPARISON_ROWS } from './websitePlanData';

export default function PublishingPlanCatalogue() {
  const [series, setSeries] = useState<'all' | 'ebook' | 'print'>('all');
  const tabsId = useId();
  const plans = PUBLISHING_PLANS.filter(plan => series === 'all' || plan.series === series);
  return (
    <section className="space-y-5" aria-label="Publishing plans">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--ds-text)]">Publishing plans</h2>
          <p className="mt-1 text-[13px] text-[var(--ds-text-muted)]">Website plan catalogue · Reference pricing, excluding GST.</p>
        </div>
        <div role="group" aria-label="Publishing format" className="flex flex-wrap gap-1 rounded-xl border border-[var(--ds-border)] p-1">
          {([{id:'all', label:'All plans'}, {id:'ebook', label:'eBook'}, {id:'print', label:'Paperback + eBook'}] as const).map(tab => (
            <button key={tab.id} type="button" aria-pressed={series === tab.id} aria-controls={tabsId}
              onClick={() => setSeries(tab.id)} className={`min-h-9 rounded-lg px-3 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 ${series === tab.id ? 'bg-[#0A2A66] text-white' : 'text-[var(--ds-text)] hover:bg-[var(--ds-surface-subtle)]'}`}>
              {tab.label}
            </button>
          ))}
        </div>
      </div>
      <div id={tabsId} className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {plans.map(plan => (
          <article key={plan.id} className="space-y-4 rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5">
            <div className="flex items-start gap-3">
              <div className="shrink-0 rounded-xl bg-[#F5F8FC] p-2"><PlanPackageIcon planId={plan.id} size={40} /></div>
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-semibold text-[var(--ds-text)]">{plan.name}</h3>
                <p className="text-xs text-[var(--ds-text-muted)]">{plan.subtitle}</p>
                {plan.badgeText && <span className="mt-1 inline-block text-xs font-medium text-[var(--ds-text-muted)]">{plan.badgeText}</span>}
              </div>
            </div>
            <p className="text-xs text-[var(--ds-text-muted)]">{plan.bestFor}</p>
            <div className="border-y border-[var(--ds-border)] py-3">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-2xl font-semibold tabular-nums text-[var(--ds-text)]">{plan.price}</span>
                {plan.originalPrice && <span className="text-xs line-through text-[var(--ds-text-muted)]">{plan.originalPrice}</span>}
              </div>
              <p className="mt-1 text-xs text-[var(--ds-text-muted)]">{plan.priceNote}{plan.discountLabel ? ' · '+plan.discountLabel : ''}</p>
              <p className="mt-2 text-[13px] font-semibold text-[var(--ds-text)]">Author royalty: {plan.royalty}</p>
            </div>
            <div>
              <h4 className="mb-2 text-xs font-semibold text-[var(--ds-text)]">Included services</h4>
              <ul className="space-y-2">
                {plan.features.map(feature => <li key={feature} className="flex items-start gap-2 text-[13px] leading-relaxed text-[var(--ds-text)]"><Check className="mt-0.5 size-4 shrink-0 text-[#CE6C2F]" aria-hidden="true" />{feature}</li>)}
              </ul>
            </div>
            {!!plan.excludedFeatures?.length && <div>
              <h4 className="mb-2 text-xs font-semibold text-[var(--ds-text)]">Not included</h4>
              <ul className="space-y-2">{plan.excludedFeatures.map(feature => <li key={feature} className="flex items-start gap-2 text-[13px] text-[var(--ds-text-muted)]"><X className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{feature}</li>)}</ul>
            </div>}
          </article>
        ))}
      </div>
      <div className="overflow-x-auto rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface)]">
        <table className="w-full min-w-[520px] border-collapse text-left text-xs text-[var(--ds-text)]">
          <caption className="px-4 py-3 text-left text-sm font-semibold">Plan comparison</caption>
          <thead><tr className="border-y border-[var(--ds-border)] bg-[var(--ds-surface-subtle)]"><th scope="col" className="px-4 py-3">Feature</th>{plans.map(plan => <th scope="col" key={plan.id} className="px-3 py-3"><span className="flex items-center gap-2"><span className="rounded-lg bg-[#F5F8FC] p-1"><PlanPackageIcon planId={plan.id} size={28} /></span>{plan.name}</span></th>)}</tr></thead>
          <tbody>{PLAN_COMPARISON_ROWS.map(row => <tr key={row.key} className="border-b border-[var(--ds-border)] last:border-0"><th scope="row" className="px-4 py-3 font-medium">{row.label}</th>{plans.map(plan => <td key={plan.id} className="px-3 py-3">{plan.comparison[row.key]}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p className="text-xs text-[var(--ds-text-muted)]">Copied from the website's plan definitions. Agreement selection and checkout still use their existing validated catalogues.</p>
    </section>
  );
}
