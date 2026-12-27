import React, { useState } from 'react';
import { Check, X, ChevronDown } from 'lucide-react';
import { PlanPackageIcon } from './PlanPackageIcon';
import type { PublishingPlan } from '../../data/publishingData';

export type PlanSelectionIntent = 'buy' | 'enquire';

interface PlanCardProps {
  plan: PublishingPlan;
  onSelectPlan: (planId: string, intent?: PlanSelectionIntent) => void;
}

export const PlanCard: React.FC<PlanCardProps> = ({ plan, onSelectPlan }) => {
  const [expanded, setExpanded] = useState(false);
  const primary = plan.features.slice(0, 4);
  const additional = plan.features.slice(4);
  const excluded = plan.excludedFeatures ?? [];
  const detailsId = `plan-details-${plan.id}`;
  return (
    <article className={`rounded-2xl bg-white border flex flex-col min-w-0 p-6 sm:p-7 ${plan.featured ? 'border-[#CE6C2F]/70' : 'border-[#E2EAF5]'}`}>
      <div className="flex items-start justify-between gap-3 min-h-10">
        <PlanPackageIcon planId={plan.id} size={44} />
        {plan.badgeText && <span className="rounded-full bg-[#FAF4EC] px-2.5 py-1 text-xs font-medium text-[#AD5528]">{plan.badgeText}</span>}
      </div>
      <h3 className="mt-4 font-serif text-[28px] font-semibold tracking-tight text-[#0A2A66]">{plan.name}</h3>
      <p className="mt-1 text-sm text-[#53647C] leading-relaxed">{plan.subtitle}</p>
      <p className="mt-2 text-xs leading-relaxed text-[#53647C]">{plan.bestFor}</p>

      <div className="mt-6">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-numeric tabular-nums">
          <span className="text-[34px] font-semibold leading-none tracking-tight text-[#0A2A66]">{plan.price}</span>
          {plan.originalPrice && <span className="text-sm text-[#53647C] line-through">{plan.originalPrice}</span>}
        </div>
        <p className="mt-2 text-xs text-[#53647C]">{plan.priceNote}</p>
        {plan.discountLabel && <p className="mt-1 text-xs font-medium text-[#AD5528]">{plan.discountLabel}</p>}
      </div>

      <div className="mt-5 space-y-1">
        <button type="button" onClick={() => onSelectPlan(plan.id, 'buy')}
          className="w-full min-h-11 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-4 py-3 text-sm font-semibold text-white transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] focus-visible:ring-offset-2 cursor-pointer">
          Start with {plan.name}
        </button>
        <button type="button" onClick={() => onSelectPlan(plan.id, 'enquire')}
          className="w-full min-h-11 rounded-xl px-3 py-2 text-sm font-medium text-[#0A2A66] hover:bg-[#F5F8FC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer">
          Ask about this plan
        </button>
      </div>

      <div className="mt-5 pt-5 border-t border-[#E2EAF5] flex-1">
        <p className="mb-4 text-sm text-[#0A2A66] font-semibold">Author royalty: {plan.royalty}</p>
        <p className="text-sm font-semibold text-[#1D1D1F] mb-3">What's included</p>
        <ul className="space-y-2.5">
          {primary.map((feature) => (
            <li key={feature} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-[#1D1D1F]">
              <Check className="w-4 h-4 shrink-0 mt-0.5 text-[#AD5528]" aria-hidden="true" />
              <span>{feature}</span>
            </li>
          ))}
        </ul>
        {(additional.length > 0 || excluded.length > 0) && (
          <>
            <div id={detailsId} hidden={!expanded} className="mt-3 space-y-4">
              <ul className="space-y-2.5">
                {additional.map((feature) => (
                  <li key={feature} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-[#1D1D1F]">
                    <Check className="w-4 h-4 shrink-0 mt-0.5 text-[#AD5528]" aria-hidden="true" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              {excluded.length > 0 && <div className="pt-3 border-t border-[#E2EAF5]">
                <p className="text-sm font-semibold text-[#53647C] mb-2">Not included</p>
                <ul className="space-y-2">
                  {excluded.map((feature) => <li key={feature} className="flex items-start gap-2 text-[13px] text-[#53647C]">
                    <X className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" /><span>{feature}</span>
                  </li>)}
                </ul>
              </div>}
            </div>
            <button type="button" aria-expanded={expanded} aria-controls={detailsId}
              onClick={() => setExpanded(!expanded)}
              className="mt-2 min-h-11 inline-flex items-center gap-2 text-sm font-medium text-[#0A2A66] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] rounded-md cursor-pointer">
              {expanded ? 'Show fewer details' : 'View full plan details'}
              <ChevronDown className={`w-4 h-4 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </article>
  );
};
