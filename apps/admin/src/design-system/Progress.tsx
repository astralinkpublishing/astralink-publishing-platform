import * as React from 'react';
import {
  Progress as UiProgress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
} from '@/components/ui/progress';
import { cn } from '@/lib/utils';

export type ProgressTone = 'navy' | 'copper' | 'success' | 'danger';

export interface ProgressProps {
  value: number;
  max?: number;
  label: string;
  caption?: string;
  valueLabel?: string;
  tone?: ProgressTone;
  variant?: 'linear' | 'battery';
  className?: string;
}

const indicatorToneClasses: Record<ProgressTone, string> = {
  navy: 'bg-[var(--ds-navy)]',
  copper: 'bg-[var(--ds-copper)]',
  success: 'bg-[var(--ds-success-text)]',
  danger: 'bg-[var(--ds-danger-text)]',
};

const batteryFillToneClasses: Record<ProgressTone, string> = {
  navy: 'bg-[var(--ds-navy)]/18',
  copper: 'bg-[var(--ds-copper)]/26',
  success: 'bg-[var(--ds-success-bg)]',
  danger: 'bg-[var(--ds-danger-bg)]',
};

export function Progress({
  value,
  max = 100,
  label,
  caption,
  valueLabel,
  tone = 'navy',
  variant = 'linear',
  className,
}: ProgressProps) {
  const safeMax = max > 0 ? max : 100;
  const clamped = Math.min(safeMax, Math.max(0, Number.isFinite(value) ? value : 0));
  const percent = Math.round((clamped / safeMax) * 100);
  const displayValue = valueLabel ?? `${percent}%`;
  const effectiveTone: ProgressTone = percent >= 100 && tone === 'copper' ? 'navy' : tone;

  return (
    <UiProgress
      value={clamped}
      max={safeMax}
      aria-label={label}
      aria-valuetext={`${label}: ${displayValue}${caption ? ` — ${caption}` : ''}`}
      className={cn('ds-primitive flex w-full flex-col gap-1.5 min-w-0', className)}
    >
      <div className="flex items-baseline justify-between gap-3">
        <ProgressLabel className="text-[13px] font-semibold text-[var(--ds-text)] truncate">
          {label}
        </ProgressLabel>
        <span className="text-[12px] font-semibold tabular-nums text-[var(--ds-navy)] shrink-0">
          {displayValue}
        </span>
      </div>

      {variant === 'battery' ? (
        <div className="relative flex items-center pr-2">
          <ProgressTrack className="relative h-7 w-full overflow-hidden rounded-[var(--radius-control)] border border-[var(--ds-border-strong)] bg-[var(--ds-canvas)]">
            <ProgressIndicator
              className={cn(
                'h-full transition-all duration-[var(--motion-progress)] ease-[var(--ease-standard)]',
                batteryFillToneClasses[effectiveTone],
              )}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center text-[12px] font-semibold tabular-nums text-[var(--ds-navy)]"
            >
              {displayValue}
            </span>
          </ProgressTrack>
          <span
            aria-hidden="true"
            className="h-3.5 w-1.5 rounded-r-[3px] bg-[var(--ds-border-strong)] shrink-0"
          />
        </div>
      ) : (
        <ProgressTrack className="h-2 w-full overflow-hidden rounded-full bg-[var(--ds-neutral-bg)]">
          <ProgressIndicator
            className={cn(
              'h-full rounded-full transition-all duration-[var(--motion-progress)] ease-[var(--ease-standard)]',
              indicatorToneClasses[effectiveTone],
            )}
          />
        </ProgressTrack>
      )}

      {caption && (
        <p className="text-[12px] text-[var(--ds-text-muted)] leading-snug">{caption}</p>
      )}
    </UiProgress>
  );
}

/* -------------------------------------------------------------------------- */
/* Segmented Multi-Stage Progress (Linear-inspired completion precision)      */
/* -------------------------------------------------------------------------- */

export type SegmentedStageState = 'done' | 'current' | 'attention' | 'pending';

export interface SegmentedProgressStage {
  id: string;
  label: string;
  state: SegmentedStageState;
}

export interface SegmentedProgressProps {
  stages: SegmentedProgressStage[];
  ariaLabel: string;
  currentStageLabel?: string;
  completedSummary?: string;
  completionLabel?: string;
  showCheckmarks?: boolean;
  onSelectStage?: (stageId: string) => void;
  className?: string;
}

function AnimatedCheckIcon({ animate }: { animate: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={cn('size-3.5 shrink-0', animate && 'ds-check-animate')}
    >
      <path
        d="M3.25 8.5L6.5 11.75L12.75 4.75"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="ds-check-path"
      />
    </svg>
  );
}

export function SegmentedProgress({
  stages,
  ariaLabel,
  currentStageLabel,
  completedSummary,
  completionLabel = 'All stages complete',
  showCheckmarks = false,
  onSelectStage,
  className,
}: SegmentedProgressProps) {
  const total = stages.length;
  const completedCount = stages.filter((s) => s.state === 'done').length;
  const isAllComplete = total > 0 && completedCount === total;

  const prevDoneRef = React.useRef<Set<string>>(
    new Set(stages.filter((s) => s.state === 'done').map((s) => s.id)),
  );
  const [recentlyCompleted, setRecentlyCompleted] = React.useState<Set<string>>(new Set());
  const [recentNotice, setRecentNotice] = React.useState<string>('');

  React.useEffect(() => {
    const currentDone = new Set(stages.filter((s) => s.state === 'done').map((s) => s.id));
    const newlyDone = stages.filter(
      (s) => s.state === 'done' && !prevDoneRef.current.has(s.id),
    );
    prevDoneRef.current = currentDone;

    if (newlyDone.length > 0) {
      setRecentlyCompleted(new Set(newlyDone.map((s) => s.id)));
      const lastLabel = newlyDone[newlyDone.length - 1]?.label ?? '';
      setRecentNotice(
        currentDone.size === stages.length
          ? `${completionLabel}.`
          : `${lastLabel} completed.`,
      );
      const timer = window.setTimeout(() => {
        setRecentlyCompleted(new Set());
      }, 650);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [stages, completionLabel]);

  const summaryText =
    completedSummary ?? `${completedCount} of ${total} stages complete`;

  return (
    <div className={cn('ds-primitive grid gap-2 min-w-0', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[14px]">
        <div className="flex items-center gap-2 min-w-0">
          {isAllComplete ? (
            <span
              className="ds-milestone-complete inline-flex items-center gap-1.5 font-semibold text-[var(--ds-success-text)] tabular-nums"
              data-milestone="complete"
            >
              <AnimatedCheckIcon animate={recentlyCompleted.size > 0} />
              <span>{summaryText}</span>
            </span>
          ) : (
            <strong className="font-semibold text-[var(--ds-text)] tabular-nums">
              {summaryText}
            </strong>
          )}
        </div>
        <span
          className={cn(
            'text-[13px] transition-colors duration-[var(--motion-base)]',
            isAllComplete
              ? 'ds-milestone-complete font-medium text-[var(--ds-success-text)]'
              : 'text-[var(--ds-text-muted)]',
          )}
        >
          {isAllComplete
            ? completionLabel
            : currentStageLabel
              ? `Current stage: ${currentStageLabel}`
              : ''}
        </span>
      </div>

      <div
        className="flex w-full gap-1.5"
        role="meter"
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={completedCount}
        aria-valuetext={summaryText}
      >
        {stages.map((stage) => {
          const isJustCompleted = recentlyCompleted.has(stage.id);
          const barTone =
            stage.state === 'done'
              ? isAllComplete
                ? 'bg-[var(--ds-success-text)]'
                : 'bg-[var(--ds-navy)]'
              : stage.state === 'attention' || stage.state === 'current'
                ? 'bg-[var(--ds-copper)]'
                : 'bg-[var(--ds-border)]';

          return (
            <span
              key={stage.id}
              data-state={stage.state}
              title={`${stage.label}: ${stage.state === 'done' ? 'Complete' : stage.state === 'attention' ? 'Needs attention' : stage.state === 'current' ? 'Active' : 'Pending'}`}
              className={cn(
                'h-[6px] flex-1 rounded-[3px] transition-colors duration-[var(--motion-progress)] ease-[var(--ease-standard)]',
                barTone,
                isJustCompleted && 'ds-segment-just-completed',
              )}
            />
          );
        })}
      </div>

      {showCheckmarks && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {stages.map((stage, idx) => {
            const isJustCompleted = recentlyCompleted.has(stage.id);
            const isDone = stage.state === 'done';
            const isCurrent = stage.state === 'current' || stage.state === 'attention';
            const content = (
              <>
                <span
                  className={cn(
                    'inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold transition-colors duration-[var(--motion-progress)]',
                    isDone
                      ? isAllComplete
                        ? 'bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]'
                        : 'bg-[var(--ds-navy)]/12 text-[var(--ds-navy)]'
                      : stage.state === 'attention'
                        ? 'bg-[var(--ds-copper)] text-white'
                        : isCurrent
                          ? 'bg-[var(--ds-navy)] text-white'
                          : 'bg-[var(--ds-neutral-bg)] text-[var(--ds-text-muted)]',
                  )}
                >
                  {isDone ? <AnimatedCheckIcon animate={isJustCompleted} /> : idx + 1}
                </span>
                <span
                  className={cn(
                    'text-[13px] transition-colors duration-[var(--motion-fast)]',
                    isDone
                      ? 'font-normal text-[var(--ds-text-muted)]'
                      : isCurrent
                        ? 'font-semibold text-[var(--ds-text)]'
                        : 'font-medium text-[var(--ds-text-muted)]',
                  )}
                >
                  {stage.label}
                </span>
              </>
            );

            if (onSelectStage) {
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => onSelectStage(stage.id)}
                  className={cn(
                    'ds-focusable inline-flex min-h-[34px] items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-1 text-left transition-colors duration-[var(--motion-fast)]',
                    isCurrent
                      ? 'bg-[var(--ds-surface-subtle)]'
                      : 'hover:bg-[var(--ds-surface-hover)]',
                  )}
                >
                  {content}
                </button>
              );
            }

            return (
              <span
                key={stage.id}
                className={cn(
                  'inline-flex min-h-[32px] items-center gap-2 rounded-[var(--radius-control)] px-2 py-1',
                  isCurrent && 'bg-[var(--ds-surface-subtle)]',
                )}
              >
                {content}
              </span>
            );
          })}
        </div>
      )}

      <span className="sr-only" role="status" aria-live="polite">
        {recentNotice}
      </span>
    </div>
  );
}
