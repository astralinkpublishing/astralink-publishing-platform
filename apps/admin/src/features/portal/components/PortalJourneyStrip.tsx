import {
  BookOpen,
  Check,
  FileSignature,
  Layers,
  ReceiptIndianRupee,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type PortalJourneyStepId = 'plan' | 'agreement' | 'payment' | 'project';
export type PortalJourneyStepState = 'done' | 'active' | 'warning' | 'upcoming';

export interface PortalJourneyStepItem {
  id: PortalJourneyStepId;
  number: number;
  label: string;
  sublabel?: string;
  state: PortalJourneyStepState;
  testId?: string;
}

export interface PortalJourneyStripProps {
  activeTab: PortalJourneyStepId;
  steps: readonly PortalJourneyStepItem[];
  onSelectTab: (id: PortalJourneyStepId) => void;
}

const STEP_ICONS = {
  plan: Layers,
  agreement: FileSignature,
  payment: ReceiptIndianRupee,
  project: BookOpen,
} as const;

export default function PortalJourneyStrip({
  activeTab,
  steps,
  onSelectTab,
}: PortalJourneyStripProps) {
  return (
    <nav
      aria-label="Publishing workflow steps"
      className="rounded-2xl border border-[#DCE4EF] bg-[#F1F5F9] p-1.5"
    >
      <div role="tablist" className="grid grid-cols-2 gap-1.5 lg:grid-cols-4">
        {steps.map((step) => {
          const isSelected = activeTab === step.id;
          const Icon = STEP_ICONS[step.id];
          return (
            <button
              key={step.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              data-testid={step.testId ?? `tracker-step-${step.id}`}
              onClick={() => onSelectTab(step.id)}
              className={cn(
                'flex min-h-[54px] items-center gap-2.5 rounded-xl px-3 py-2 text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66]',
                isSelected
                  ? 'bg-[#0A2A66] text-white shadow-xs'
                  : step.state === 'done'
                    ? 'bg-white text-[#0F172A] hover:bg-[#FAFBFD]'
                    : step.state === 'warning'
                      ? 'bg-[#FFF4EC] text-[#9A3412] ring-1 ring-[#FDBA74]/60'
                      : 'text-[#475569] hover:bg-white/80',
              )}
            >
              <span
                className={cn(
                  'grid size-7 shrink-0 place-items-center rounded-lg text-xs font-bold',
                  isSelected
                    ? 'bg-white/18 text-white'
                    : step.state === 'done'
                      ? 'bg-[#DCFCE7] text-[#166534]'
                      : step.state === 'warning'
                        ? 'bg-[#FFEDD5] text-[#C2410C]'
                        : 'bg-[#E2E8F0] text-[#334155]',
                )}
              >
                {step.state === 'done' ? (
                  <Check className="size-3.5" strokeWidth={2.6} aria-hidden="true" />
                ) : (
                  <Icon className="size-3.5" aria-hidden="true" />
                )}
              </span>

              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold sm:text-[13px]">
                  {step.number}. {step.label}
                </span>
                {step.sublabel && (
                  <span
                    className={cn(
                      'block truncate text-[11px]',
                      isSelected
                        ? 'text-white/80'
                        : step.state === 'done'
                          ? 'font-medium text-[#166534]'
                          : 'text-[#64748B]',
                    )}
                  >
                    {step.sublabel}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
