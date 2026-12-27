import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

export interface JourneyStepItem {
  id: string;
  label: string;
  shortLabel?: string;
}

interface PublishingJourneyLayoutProps {
  title: string;
  subtitle?: string;
  backLabel?: string;
  onBack: () => void;
  steps?: readonly JourneyStepItem[];
  currentStepIndex?: number;
  maxReachedStepIndex?: number;
  onSelectStep?: (stepId: string, index: number) => void;
  headerRight?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  maxWidthClass?: string;
}

/**
 * Focused, minimalist shell for the Astralink publishing journey.
 * Follows Apple Store checkout clarity and Claude document simplicity:
 * one clear objective per screen, quiet progress bar, generous whitespace,
 * and zero marketing clutter.
 */
export function PublishingJourneyLayout({
  title,
  subtitle,
  backLabel = 'Publishing plans',
  onBack,
  steps,
  currentStepIndex = 0,
  maxReachedStepIndex = currentStepIndex,
  onSelectStep,
  headerRight,
  aside,
  children,
  maxWidthClass,
}: PublishingJourneyLayoutProps) {
  const hasSteps = Boolean(steps && steps.length > 1);
  const safeIndex = hasSteps ? Math.min(Math.max(currentStepIndex, 0), steps!.length - 1) : 0;
  const progressPct = hasSteps ? ((safeIndex + 1) / steps!.length) * 100 : 0;
  const containerWidth = maxWidthClass || (aside ? 'max-w-[1120px]' : 'max-w-[740px]');

  return (
    <div className="min-h-[calc(100vh-4.5rem)] bg-[#F5F6F8] text-[#111827]">
      <div className={`mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 pb-16 sm:pt-10 sm:pb-24 ${containerWidth}`}>
        {/* Top bar: subtle back navigation + optional right action */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5 sm:mb-7">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-medium text-[#53647C] hover:text-[#0A2A66] transition-colors duration-150 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{backLabel}</span>
          </button>
          {headerRight && <div className="shrink-0">{headerRight}</div>}
        </div>

        {/* Focused heading */}
        <header className="mb-7 sm:mb-9">
          <h1 className="font-sans text-[28px] sm:text-[32px] font-semibold tracking-[-0.02em] leading-[1.15] text-[#0A2A66]">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-2 text-[15px] leading-[1.6] text-[#53647C] max-w-[58ch]">
              {subtitle}
            </p>
          )}

          {/* Minimalist step indicator */}
          {hasSteps && steps && (
            <nav aria-label="Publishing progress" className="mt-6">
              <div className="flex items-center justify-between gap-2 text-[13px] mb-2.5 sm:hidden">
                <span className="font-medium text-[#0A2A66]">
                  {steps[safeIndex]?.label}
                </span>
                <span className="text-[#53647C] tabular-nums">
                  {safeIndex + 1} of {steps.length}
                </span>
              </div>

              <div className="h-[3px] w-full rounded-full bg-[#E2E6EC] overflow-hidden">
                <div
                  className="h-full bg-[#0A2A66] rounded-full transition-[width] duration-200 ease-out motion-reduce:transition-none"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <ol className="hidden sm:flex items-center justify-between gap-3 mt-3">
                {steps.map((step, idx) => {
                  const isCurrent = idx === safeIndex;
                  const isDone = idx < safeIndex;
                  const canClick = Boolean(onSelectStep && idx <= maxReachedStepIndex && !isCurrent);

                  return (
                    <li key={step.id} className="min-w-0">
                      {canClick ? (
                        <button
                          type="button"
                          onClick={() => onSelectStep?.(step.id, idx)}
                          className="min-h-[36px] text-[13px] font-medium text-[#53647C] hover:text-[#0A2A66] transition-colors duration-150 cursor-pointer truncate"
                        >
                          {step.shortLabel || step.label}
                        </button>
                      ) : (
                        <span
                          aria-current={isCurrent ? 'step' : undefined}
                          className={`inline-flex min-h-[36px] items-center text-[13px] truncate ${
                            isCurrent
                              ? 'font-semibold text-[#0A2A66]'
                              : isDone
                                ? 'font-medium text-[#475569]'
                                : 'font-normal text-[#94A3B8]'
                          }`}
                        >
                          {step.shortLabel || step.label}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </nav>
          )}
        </header>

        {/* Main workspace content */}
        {aside ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            <div className="lg:col-span-8 min-w-0">{children}</div>
            <aside className="lg:col-span-4 lg:sticky lg:top-24 min-w-0">{aside}</aside>
          </div>
        ) : (
          <div className="min-w-0">{children}</div>
        )}
      </div>
    </div>
  );
}
