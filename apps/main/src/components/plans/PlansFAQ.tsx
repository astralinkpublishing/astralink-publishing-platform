import React from 'react';
import { Plus, Minus } from 'lucide-react';
import { AstralIcon } from '../icons';
import { FAQ_CATEGORIES, type PageId } from '../../data/publishingData';

const QUESTION_IDS = ['Q08', 'Q22', 'Q10', 'Q13', 'Q14', 'Q18', 'Q23', 'Q24'];
const items = QUESTION_IDS.flatMap((id) => FAQ_CATEGORIES.flatMap((category) => category.items).filter((item) => item.qNum === id)).map((item) => {
  if (item.qNum === 'Q08') return {
    ...item,
    question: 'What does the plan price include? Are there any additional charges?',
    answer: 'All listed plan fees are one-time setup charges and exclude applicable GST (18%). Final GST is shown before checkout. Plan inclusions and exclusions are listed clearly; optional services, including typing beyond the included word limit, are quoted before work begins.',
  };
  if (item.qNum === 'Q22') return {
    ...item,
    question: 'Are author copies and delivery included?',
    answer: 'Galaxy includes 5 complimentary author copies, with delivery charges applicable. Infinity includes 20 complimentary author copies with free delivery. Orbit does not include complimentary copies; delivery charges apply to author copies ordered under Orbit. Additional copies may be ordered at the applicable print cost.',
  };
  return item;
});

export const PlansFAQ: React.FC<{ onNavigate: (page: PageId) => void }> = ({ onNavigate }) => (
  <section id="plans-faq" aria-labelledby="plans-faq-heading" className="bg-white py-14 sm:py-20 border-t border-[#E2EAF5] scroll-mt-24">
    <div className="max-w-[800px] mx-auto px-4 sm:px-6">
      <header className="flex flex-col items-center text-center mb-10">
        <AstralIcon name="faq" size={42} className="mb-4" />
        <h2 id="plans-faq-heading" className="font-serif text-3xl sm:text-4xl font-semibold text-[#0A2A66] tracking-tight">Frequently asked questions</h2>
        <p className="mt-3 text-sm sm:text-base text-[#53647C]">A few things you might want to know before publishing.</p>
      </header>
      <div className="border-t border-[#E2EAF5]">
        {items.map((item) => (
          <details key={item.qNum} className="group border-b border-[#E2EAF5]">
            <summary className="list-none [&::-webkit-details-marker]:hidden cursor-pointer flex min-h-16 items-center justify-between gap-5 py-5 sm:py-6 text-[15px] sm:text-base font-medium leading-relaxed text-[#0A2A66] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] rounded-sm">
              <span>{item.question}</span>
              <span className="shrink-0 flex items-center justify-center w-7 h-7 text-[#53647C]" aria-hidden="true">
                <Plus className="w-5 h-5 stroke-[1.5] group-open:hidden" />
                <Minus className="w-5 h-5 stroke-[1.5] hidden group-open:block" />
              </span>
            </summary>
            <p className="pb-6 pr-9 max-w-[68ch] text-sm sm:text-[15px] leading-[1.75] text-[#53647C]">{item.answer}</p>
          </details>
        ))}
      </div>
      <div className="mt-7 text-center">
        <button type="button" onClick={() => onNavigate('faq')} className="min-h-11 px-4 text-sm font-medium text-[#0A2A66] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] rounded-lg cursor-pointer">View all FAQs</button>
      </div>
    </div>
  </section>
);
