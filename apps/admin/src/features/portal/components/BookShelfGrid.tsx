import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import PortalBookCover from './PortalBookCover';

export interface BookShelfItem {
  id: string;
  title: string;
  authorName: string;
  planLabel?: string;
  coverUrl?: string | null;
  /** 0 = Step 1 active, 1 = Step 2 active, 2 = Step 3 active, 3 = All 3 steps complete */
  stepIndex: 0 | 1 | 2 | 3;
  /** Three short labels shown on desktop tooltips and below the cover */
  stepLabels: readonly [string, string, string];
  statusLabel: string;
  statusTone: 'action' | 'progress' | 'done' | 'muted';
  badgeLabel?: string;
  dueLabel?: string;
  onOpen: () => void;
}

const STATUS_TEXT: Record<BookShelfItem['statusTone'], string> = {
  action: 'text-[#B25420]',
  progress: 'text-[#0A2A66]',
  done: 'text-[#15803D]',
  muted: 'text-[#64748B]',
};

export interface BookShelfGridProps {
  items: readonly BookShelfItem[];
  onNewBook?: () => void;
  showNewBookTile?: boolean;
  newBookLabel?: string;
  newBookSubtitle?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Apple Books–style responsive 2:3 hardcover shelf grid.
 * Mobile: 2 columns · Tablet: 3 columns · Desktop: 4 columns.
 * Always finishes with an empty dashed "+ New Book" slot in the same book shape when enabled.
 */
export default function BookShelfGrid({
  items,
  onNewBook,
  showNewBookTile = true,
  newBookLabel = 'New Book',
  newBookSubtitle = 'Start publishing',
  ariaLabel = 'Your books',
  className,
}: BookShelfGridProps) {
  return (
    <div
      role="region"
      aria-label={ariaLabel}
      className={cn(
        'grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-7',
        className,
      )}
    >
      {items.map((item) => {
        const activeStepName =
          item.stepIndex === 3 ? item.stepLabels[2] : item.stepLabels[item.stepIndex];
        const barAriaLabel =
          item.stepIndex === 3
            ? `${item.title}: all 3 steps complete`
            : `${item.title}: step ${item.stepIndex + 1} of 3, ${activeStepName}`;
        return (
          <button
            key={item.id}
            type="button"
            onClick={item.onOpen}
            aria-label={`Open ${item.title} — ${item.statusLabel}`}
            className="group flex flex-col gap-2.5 rounded-xl text-left transition-transform duration-150 ease-out active:scale-[0.98] sm:hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] focus-visible:ring-offset-4 cursor-pointer"
          >
            <PortalBookCover
              title={item.title}
              authorName={item.authorName}
              coverUrl={item.coverUrl}
              planLabel={item.planLabel}
              badgeLabel={item.badgeLabel}
              badgeTone={item.statusTone}
              size="shelf"
            />

            {/* 3-Step minimal progress indicator + single-line status */}
            <div className="w-full space-y-1.5 px-0.5">
              <div
                role="img"
                aria-label={barAriaLabel}
                className="grid grid-cols-3 gap-1.5"
              >
                {item.stepLabels.map((label, idx) => {
                  const isDone = item.stepIndex >= 3 || idx < item.stepIndex;
                  const isCurrent = item.stepIndex < 3 && idx === item.stepIndex;
                  return (
                    <span
                      key={`${item.id}-step-${idx}`}
                      title={label}
                      className={cn(
                        'h-[4.5px] rounded-full transition-colors',
                        isDone
                          ? 'bg-[#0A2A66]'
                          : isCurrent
                            ? item.statusTone === 'action'
                              ? 'bg-[#CE6C2F]'
                              : item.statusTone === 'done'
                                ? 'bg-[#15803D]'
                                : 'bg-[#3B64B0]'
                            : 'bg-[#E2E8F0]',
                      )}
                    />
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span
                  className={cn(
                    'truncate text-[12.5px] font-semibold leading-tight',
                    STATUS_TEXT[item.statusTone],
                  )}
                >
                  {item.statusLabel}
                </span>
                {item.dueLabel && (
                  <span className="shrink-0 rounded-full bg-[#FFF4EC] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#9A4B1A]">
                    {item.dueLabel}
                  </span>
                )}
              </div>

              <div className="hidden items-center justify-between text-[10.5px] text-[#64748B] sm:flex">
                {item.stepLabels.map((label, idx) => {
                  const isHighlighted = item.stepIndex >= 3 ? idx === 2 : idx === item.stepIndex;
                  return (
                    <span
                      key={`${item.id}-label-${idx}`}
                      className={cn(
                        'truncate',
                        isHighlighted && 'font-medium text-[#334155]',
                      )}
                    >
                      {label}
                    </span>
                  );
                })}
              </div>
            </div>
          </button>
        );
      })}

      {showNewBookTile && onNewBook && (
        <button
          type="button"
          onClick={onNewBook}
          aria-label={`${newBookLabel} — ${newBookSubtitle}`}
          className="group flex flex-col gap-2.5 rounded-xl text-left transition-transform duration-150 ease-out active:scale-[0.98] sm:hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] focus-visible:ring-offset-4 cursor-pointer"
        >
          <div className="relative flex aspect-[2/3] w-full flex-col items-center justify-center gap-2.5 overflow-hidden rounded-[12px] border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-4 text-center transition-colors group-hover:border-[#0A2A66]/55 group-hover:bg-[#F5F8FC]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-3 left-[10px] w-px border-l border-dashed border-[#CBD5E1]/80"
            />
            <span className="grid size-11 place-items-center rounded-full bg-[#EEF3FB] text-[#0A2A66] transition-transform duration-150 group-hover:scale-105 group-hover:bg-[#0A2A66] group-hover:text-white">
              <Plus className="size-5" strokeWidth={2.2} aria-hidden="true" />
            </span>
            <div className="space-y-0.5 px-2">
              <span className="block font-serif text-[15px] font-semibold text-[#0A2A66]">
                {newBookLabel}
              </span>
              <span className="block text-[11.5px] text-[#64748B]">
                {newBookSubtitle}
              </span>
            </div>
          </div>

          {/* Invisible spacer aligning row baselines cleanly with filled book cards */}
          <div aria-hidden="true" className="w-full space-y-1.5 px-0.5 opacity-0 select-none">
            <div className="h-[4.5px]" />
            <div className="text-[12.5px] leading-tight">&nbsp;</div>
            <div className="hidden text-[10.5px] sm:block">&nbsp;</div>
          </div>
        </button>
      )}
    </div>
  );
}
