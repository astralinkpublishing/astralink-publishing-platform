import React, { useRef } from 'react';

export type PlanSeriesFilter = 'all' | 'print' | 'ebook';

interface PlanCategoryTabsProps {
  activeView: PlanSeriesFilter;
  onChangeView: (view: PlanSeriesFilter) => void;
  counts?: { all: number; print: number; ebook: number };
  context?: 'catalogue' | 'comparison';
}

const TABS = [
  { id: 'print', label: 'Paperback', accessibleLabel: 'Paperback and eBook publishing' },
  { id: 'ebook', label: 'eBook', accessibleLabel: 'eBook only publishing' },
] as const;

export const PlanCategoryTabs: React.FC<PlanCategoryTabsProps> = ({ activeView, onChangeView, context = 'catalogue' }) => {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = activeView === 'ebook' ? 'ebook' : 'print';
  return (
    <div className={`px-4 pb-3 flex justify-center ${context === 'catalogue' ? 'bg-[#F5F8FC]' : 'bg-transparent'}`}>
      <div role="group" aria-label={context === 'comparison' ? 'Comparison format' : 'Publishing format'} className="inline-flex items-center rounded-full bg-[#E2EAF5] p-1 gap-1">
        {TABS.map((tab, index) => (
          <button
            key={tab.id}
            ref={(node) => { refs.current[index] = node; }}
            type="button"
            aria-pressed={selected === tab.id}
            aria-label={tab.accessibleLabel}
            onClick={() => onChangeView(tab.id)}
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - index;
              onChangeView(TABS[next].id);
              refs.current[next]?.focus();
            }}
            className={`min-h-11 min-w-[116px] px-5 sm:px-7 rounded-full text-sm transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] focus-visible:ring-offset-2 cursor-pointer ${selected === tab.id ? 'bg-white text-[#0A2A66] font-semibold shadow-sm' : 'text-[#53647C] hover:text-[#0A2A66] font-medium'}`}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </div>
  );
};
