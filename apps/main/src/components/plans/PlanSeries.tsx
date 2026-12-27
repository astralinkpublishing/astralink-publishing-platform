import React from 'react';
import { PublishingPlan } from '../../data/publishingData';
import { PlanCard, type PlanSelectionIntent } from './PlanCard';

interface PlanSeriesProps {
  id: string;
  eyebrow: string;
  title: string;
  description?: string;
  plans: PublishingPlan[];
  columns: 2 | 3;
  withTopDivider?: boolean;
  onSelectPlan: (planId: string, intent?: PlanSelectionIntent) => void;
}

export const PlanSeries: React.FC<PlanSeriesProps> = ({
  id,
  eyebrow,
  title,
  description,
  plans,
  columns,
  withTopDivider = false,
  onSelectPlan,
}) => {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className={`pt-5 pb-10 sm:pt-7 sm:pb-14 scroll-mt-24 ${
        withTopDivider ? 'border-t border-[#E2E6EC]' : ''
      }`}
    >
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
        <header className="max-w-2xl mx-auto mb-7 text-center">
          <p className="text-xs font-medium text-[#53647C] mb-1.5">{eyebrow}</p>
          <h2
            id={`${id}-heading`}
            className="font-serif text-xl sm:text-2xl font-semibold text-[#0A2A66] tracking-[-0.015em] leading-[1.18]"
          >
            {title}
          </h2>
          {description && <p className="mt-2.5 text-[15px] text-[#53647C] leading-[1.6]">{description}</p>}
        </header>

        {plans.length === 0 ? (
          <div className="rounded-2xl bg-white border border-[#E2E6EC] p-6 text-sm text-[#53647C]">
            No publishing packages are currently listed in this category.
          </div>
        ) : (
          <div
            className={
              columns === 3
                ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch'
                : 'grid grid-cols-1 md:grid-cols-2 gap-5 max-w-[820px] mx-auto items-stretch'
            }
          >
            {plans.map((plan) => (
              <PlanCard key={plan.id} plan={plan} onSelectPlan={onSelectPlan} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
