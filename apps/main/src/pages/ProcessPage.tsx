import React, { useState } from 'react';
import { Check, ArrowRight } from 'lucide-react';
import { INFINITY_PROCESS_STEPS, ELITE_PROCESS_STEPS, type PageId, type ProcessStep } from '../data/publishingData';
import { AstralIcon, type AstralIconName } from '../components/icons';
import { PlanCategoryTabs, type PlanSeriesFilter } from '../components/plans/PlanCategoryTabs';

interface ProcessPageProps {
  onNavigate: (page: PageId) => void;
}

const container = 'mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8';
const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-astral-navy focus-visible:ring-offset-2';

const conciseTitles: Record<'print' | 'ebook', readonly string[]> = {
  print: ['Choose your plan', 'Submit your manuscript', 'Design, formatting & ISBN', 'Review & approve proofs', 'Print & distribution', 'Sales, royalties & support'],
  ebook: ['Choose your eBook plan', 'Submit your manuscript', 'eBook cover & formatting', 'Approve your digital proof', 'Publish on digital stores', 'Sales & royalties'],
};
const stepIcons: Record<'print' | 'ebook', readonly AstralIconName[]> = {
  print: ['plan-finder', 'editorial-desk', 'cover-design', 'proof-approval', 'distribution', 'royalty-tracking'],
  ebook: ['plan-finder', 'editorial-desk', 'ebook-publishing', 'proof-approval', 'distribution', 'royalty-tracking'],
};

function TimelineStep({ step, title, icon }: { step: ProcessStep; title: string; icon: AstralIconName }) {
  return (
    <li data-process-step={step.number} className="relative grid min-w-0 grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[3.5rem_minmax(0,1fr)] sm:gap-x-7">
      <div className="relative flex justify-center" aria-hidden="true">
        <span className="relative z-10 self-start bg-astral-mist pb-3 pt-1 font-numeric text-xl font-semibold tabular-nums leading-none text-astral-copper-ink sm:text-[30px]">{step.number}</span>
      </div>
      <div className="min-w-0 pb-8 sm:pb-10">
        <div className="flex items-start justify-between gap-3 sm:gap-6">
          <div className="min-w-0">
            <p className="text-xs font-medium text-astral-slate"><span className="sr-only">Step {step.number} · </span>{step.roleLabel}</p>
            <h3 className="mt-1 font-serif text-[24px] font-semibold leading-[1.18] tracking-[-0.02em] text-astral-navy sm:text-[32px]">{title}</h3>
          </div>
          <AstralIcon name={icon} size={56} className="h-10 w-10 shrink-0 sm:h-14 sm:w-14" />
        </div>
        <p className="mt-3 max-w-[72ch] text-[15px] leading-[1.7] text-astral-slate sm:text-base">{step.description}</p>
        {!!step.deliverables?.length && (
          <ul aria-label="What this step includes" className="mt-4 space-y-2">
            {step.deliverables.map(item => (
              <li key={item} className="flex items-start gap-2.5 text-sm leading-relaxed text-astral-slate">
                <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-astral-copper-ink" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        )}
        <div aria-hidden="true" className="mt-7 border-t border-astral-ice sm:mt-9" />
      </div>
    </li>
  );
}

export function JourneyCanvas({ format }: { format: 'print' | 'ebook' }) {
  const print = format === 'print';
  const steps = print ? INFINITY_PROCESS_STEPS : ELITE_PROCESS_STEPS;
  return (
    <section aria-labelledby="process-format-heading" className="pt-4 pb-5 sm:pt-6 sm:pb-8">
      <div className={container}>
        <header className="mx-auto mb-9 max-w-2xl text-center sm:mb-12">
          <p className="text-xs font-medium text-astral-copper-ink">{print ? 'Infinity Series' : 'Elite Series'}</p>
          <h2 id="process-format-heading" className="mt-1 font-serif text-xl font-semibold leading-snug text-astral-navy sm:text-2xl">{print ? 'Paperback & eBook publishing' : 'eBook publishing'}</h2>
          <p className="mt-2 text-sm leading-relaxed text-astral-slate">{print ? 'Orbit, Galaxy and Infinity' : 'Starlite and Nova'}</p>
          <p className="mt-3 text-sm font-medium text-astral-navy">6 steps · Typically {print ? '12–20' : '7–10'} working days</p>
          <p className="mt-1.5 text-xs leading-relaxed text-astral-slate">Timing depends on manuscript readiness, service scope and proof approval.</p>
        </header>
        <ol aria-label="Six publishing steps" className="relative mx-auto max-w-[900px] before:pointer-events-none before:absolute before:bottom-16 before:left-[1.125rem] before:top-3 before:w-px before:bg-astral-ice sm:before:left-7">
          {steps.map((step, index) => <TimelineStep key={step.number} step={step} title={conciseTitles[format][index]} icon={stepIcons[format][index]} />)}
        </ol>
      </div>
    </section>
  );
}

const comparisonRows = [
  ['Plans', 'Orbit, Galaxy, Infinity', 'Starlite, Nova'],
  ['Book preparation', 'Print and digital files', 'Digital files'],
  ['Proof review', 'Interior PDF and cover', 'Digital proof and cover'],
  ['Distribution', 'Paperback and digital stores', 'Digital stores'],
  ['Typical timeline', '12–20 working days', '7–10 working days'],
  ['After publication', 'Author Portal and royalty statements', 'Author Portal and royalty statements'],
] as const;

function FormatComparison() {
  return (
    <section aria-labelledby="process-comparison-heading" className="mx-auto mt-6 max-w-[900px] px-4 sm:px-6">
      <h2 id="process-comparison-heading" className="sr-only">Publishing format comparison</h2>
      <table className="w-full table-fixed border-collapse rounded-xl text-left text-xs sm:text-sm">
        <thead><tr className="border-b border-astral-ice text-astral-navy"><th scope="col" className="w-[27%] p-2 sm:p-3">Feature</th><th scope="col" className="p-2 sm:p-3">Paperback + eBook</th><th scope="col" className="p-2 sm:p-3">eBook only</th></tr></thead>
        <tbody>{comparisonRows.map(([label, print, digital]) => <tr key={label} className="border-b border-astral-ice align-top"><th scope="row" className="break-words p-2 font-medium text-astral-navy sm:p-3">{label}</th><td className="break-words p-2 text-astral-slate sm:p-3">{print}</td><td className="break-words p-2 text-astral-slate sm:p-3">{digital}</td></tr>)}</tbody>
      </table>
      <p className="mt-3 text-xs leading-relaxed text-astral-slate">Services, ISBN, author copies and royalties depend on your selected plan and publishing agreement.</p>
    </section>
  );
}

export const ProcessPage: React.FC<ProcessPageProps> = ({ onNavigate }) => {
  const [series, setSeries] = useState<PlanSeriesFilter>('print');
  const [compare, setCompare] = useState(false);
  const changeSeries = (next: PlanSeriesFilter) => { setSeries(next); setCompare(false); };
  return (
    <div className="bg-astral-mist text-astral-navy">
      <section className="pt-28 pb-7 text-center sm:pt-32 sm:pb-9">
        <div className={container}>
          <h1 className="font-serif text-[36px] font-semibold leading-[1.12] tracking-[-0.025em] text-astral-navy sm:text-[48px] lg:text-[52px]">Your publishing journey.</h1>
          <p className="mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-astral-slate sm:text-base">Six simple steps from manuscript to published book.</p>
        </div>
      </section>
      <PlanCategoryTabs activeView={series} onChangeView={changeSeries} />
      <div className="flex justify-center px-4">
        <button type="button" aria-expanded={compare} aria-controls="process-comparison" onClick={() => setCompare(value => !value)} className={`min-h-11 rounded-md px-3 text-sm font-medium text-astral-navy underline-offset-4 hover:underline ${focus} ${compare ? 'underline' : ''}`}>{compare ? 'Hide comparison' : 'Compare publishing formats'}</button>
      </div>
      <div id="process-comparison" hidden={!compare}>{compare && <FormatComparison />}</div>
      <JourneyCanvas format={series === 'ebook' ? 'ebook' : 'print'} />
      <section aria-labelledby="process-assurance" className="border-t border-astral-ice bg-astral-paper py-10 sm:py-12">
        <div className={container}>
          <h2 id="process-assurance" className="mb-7 text-center font-serif text-2xl font-semibold text-astral-navy sm:text-[28px]">Good to know</h2>
          <div className="mx-auto grid max-w-[1000px] gap-6 sm:grid-cols-2">
            {[
              { icon: 'proof-approval' as const, title: 'Your approval matters', description: 'Your book is released only after your final proof approval.' },
              { icon: 'royalty-tracking' as const, title: 'After publication', description: 'Access sales and royalty statements through the Author Portal when available.' },
            ].map(item => (
              <div key={item.title} className="flex items-start gap-3 sm:block">
                <AstralIcon name={item.icon} size={28} className="shrink-0 sm:mb-3" />
                <div>
                  <h3 className="font-sans text-[15px] font-semibold text-astral-navy">{item.title}</h3>
                  <p className="mt-1.5 text-[13.5px] leading-relaxed text-astral-slate">{item.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section aria-labelledby="process-cta-heading" className="border-t border-astral-ice bg-astral-mist py-12 text-center sm:py-16">
        <div className={container}>
          <h2 id="process-cta-heading" className="font-serif text-2xl font-semibold text-astral-navy sm:text-[28px]">Ready for your next chapter?</h2>
          <p className="mx-auto mt-2 max-w-xl text-[15px] leading-relaxed text-astral-slate">Explore the right publishing path for your manuscript.</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button type="button" onClick={() => onNavigate('plans')} className={`min-h-11 cursor-pointer rounded-xl bg-astral-navy px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-astral-matte-navy motion-reduce:transition-none ${focus}`}>Explore plans <ArrowRight size={16} aria-hidden="true" className="inline-block" /></button>
            <button type="button" onClick={() => onNavigate('publish')} className={`min-h-11 cursor-pointer rounded-xl border border-astral-ice bg-astral-paper px-5 py-3 text-sm font-semibold text-astral-navy transition-colors hover:border-astral-navy/35 motion-reduce:transition-none ${focus}`}>Publish with us</button>
          </div>
        </div>
      </section>
    </div>
  );
};
