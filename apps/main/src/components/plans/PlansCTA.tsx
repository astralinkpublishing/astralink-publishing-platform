import React from 'react';
import { PageId } from '../../data/publishingData';
import type { PlanSelectionIntent } from './PlanCard';

interface PlansCTAProps {
  onSelectPlan: (planId: string, intent?: PlanSelectionIntent) => void;
  onNavigate: (page: PageId) => void;
}

export const PlansCTA: React.FC<PlansCTAProps> = ({
  onSelectPlan,
  onNavigate,
}) => {
  return (
    <section
      aria-labelledby="plans-assistance-heading"
      className="py-12 sm:py-16 border-t border-[#E2E6EC] bg-[#F5F6F8]"
    >
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-center text-center gap-5 max-w-2xl mx-auto">
          <div className="max-w-xl">
            <h2
              id="plans-assistance-heading"
              className="font-serif text-2xl sm:text-[28px] font-bold text-[#0A2A66] tracking-[-0.015em] leading-snug"
            >
              Not sure which plan to choose?
            </h2>
            <p className="mt-2 text-[15px] text-[#53647C] leading-[1.6]">
              Share a few details about your manuscript for a free, no-obligation publishing
              recommendation from our team.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onSelectPlan('unsure', 'enquire')}
              className="px-6 py-3 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] text-white text-sm font-semibold cursor-pointer inline-flex items-center gap-2 transition-colors duration-150 motion-reduce:transition-none whitespace-nowrap"
            >
              <span>Start a Free Enquiry</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('faq')}
              className="px-5 py-3 rounded-xl border border-[#E2E6EC] bg-white hover:border-[#0A2A66]/35 hover:text-[#0A2A66] text-[#1D1D1F] text-sm font-semibold cursor-pointer transition-colors duration-150 motion-reduce:transition-none whitespace-nowrap"
            >
              More FAQs
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
