import React from 'react';
import { AstralIcon, AstralIconName } from '../icons';

const CONFIDENCE_PILLARS: {
  icon: AstralIconName;
  title: string;
  description: string;
}[] = [
  {
    icon: 'copyright',
    title: 'You Own Your Work',
    description: 'Retain full copyright ownership of your manuscript.',
  },
  {
    icon: 'proof-approval',
    title: 'Approval Before Publishing',
    description: 'Review and approve your book before its release.',
  },
  {
    icon: 'transparent-pricing',
    title: 'Transparent Pricing',
    description: 'Clear plan inclusions, applicable taxes and optional service charges.',
  },
  {
    icon: 'royalty-tracking',
    title: 'Royalty Transparency',
    description: 'Access your sales and royalty statements.',
  },
];

export const PublishingConfidence: React.FC = () => {
  return (
    <section
      aria-labelledby="publishing-confidence-heading"
      className="py-10 sm:py-12 border-t border-[#E2EAF5] bg-white"
    >
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
        <header className="max-w-2xl mx-auto text-center mb-7">
          <h2
            id="publishing-confidence-heading"
            className="font-serif text-2xl sm:text-[28px] font-bold text-[#0A2A66] tracking-[-0.015em] leading-snug"
          >
            Publishing with Confidence
          </h2>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-6">
          {CONFIDENCE_PILLARS.map((item) => (
            <div
              key={item.title}
              className="px-2 py-3"
            >
              <AstralIcon name={item.icon} size={28} className="mb-3" />
              <h3 className="text-[15px] font-semibold text-[#0A2A66] leading-snug">
                {item.title}
              </h3>
              <p className="mt-1.5 text-[13.5px] text-[#53647C] leading-[1.6]">
                {item.description}
              </p>
            </div>
          ))}
        </div>

      </div>
    </section>
  );
};
