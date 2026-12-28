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
  /** Three short labels shown below the cover on tablet/desktop */
  stepLabels: readonly [string, string, string];
  statusLabel: string;
  statusTone: 'action' | 'progress' | 'done' | 'muted';
  badgeLabel?: string;
  dueLabel?: string;
  actionLabel?: string;
  onOpen: () => void;
}

const STATUS_TEXT: Record<BookShelfItem['statusTone'], string> = {
  action: 'text-[#B25420]',
  progress: 'text-[#0A2A66]',
  done: 'text-[#15803D]',
  muted: 'text-[#6B7280]',
};

export interface BookShelfGridProps {
  items: readonly BookShelfItem[];
  onNewBook?: () => void;
  showNewBookTile?: boolean;
  newBookLabel?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Hostinger-minimalist responsive 2:3 hardcover book card grid.
 * Mobile: 2 columns · Tablet: 3 columns · Desktop: 4 columns.
 */
export default function BookShelfGrid({
  items,
  onNewBook,
  showNewBookTile = true,
  newBookLabel = 'New Book',
  ariaLabel = 'Your books',
  className,
}: BookShelfGridProps) {
  return (
    <div
      role="region"
      aria-label={ariaLabel}
      className={cn(
        'grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4',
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
        const pillLabel =
          item.actionLabel ?? (item.statusTone === 'action' ? 'Review' : 'Open book');

        return (
          <button
            key={item.id}
            type="button"
            onClick={item.onOpen}
            aria-label={`Open ${item.title} — ${item.statusLabel}`}
            className="group flex flex-col gap-2.5 rounded-xl border border-[#E5E7EB] bg-white p-3 text-left transition-all duration-150 ease-out hover:border-[#0A2A66]/35 hover:shadow-[0_6px_18px_-10px_rgba(15,23,42,0.12)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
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

            <div className="flex w-full flex-1 flex-col gap-2 pt-0.5">
              <div
                role="img"
                aria-label={barAriaLabel}
                className="grid grid-cols-3 gap-1"
              >
                {item.stepLabels.map((label, idx) => {
                  const isDone = item.stepIndex === 3 || idx < item.stepIndex;
                  const isCurrent = item.stepIndex < 3 && idx === item.stepIndex;
                  return (
                    <span
                      key={`${item.id}-step-${idx}`}
                      title={label}
                      className={cn(
                        'h-1 rounded-full transition-colors',
                        isDone
                          ? 'bg-[#0A2A66]'
                          : isCurrent
                            ? item.statusTone === 'action'
                              ? 'bg-[#CE6C2F]'
                              : item.statusTone === 'done'
                                ? 'bg-[#15803D]'
                                : 'bg-[#3B64B0]'
                            : 'bg-[#E5E7EB]',
                      )}
                    />
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-1.5">
                <span
                  className={cn(
                    'truncate text-[12px] font-semibold leading-tight',
                    STATUS_TEXT[item.statusTone],
                  )}
                >
                  {item.statusLabel}
                </span>
                {item.dueLabel && (
                  <span className="shrink-0 rounded-md bg-[#FFF4EC] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#9A4B1A]">
                    {item.dueLabel}
                  </span>
                )}
              </div>

              <div className="hidden items-center justify-between gap-1 text-[10.5px] text-[#6B7280] sm:flex">
                {item.stepLabels.map((label, idx) => {
                  const isHighlighted = item.stepIndex === 3 ? idx === 2 : idx === item.stepIndex;
                  return (
                    <span
                      key={`${item.id}-label-${idx}`}
                      className={cn(
                        'truncate',
                        isHighlighted && 'font-semibold text-[#111827]',
                      )}
                    >
                      {label}
                    </span>
                  );
                })}
              </div>

              <span
                className={cn(
                  'mt-auto inline-flex min-h-9 w-full items-center justify-center rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition-colors',
                  item.statusTone === 'action'
                    ? 'bg-[#0A2A66] text-white group-hover:bg-[#14377A]'
                    : 'border border-[#E5E7EB] bg-[#F8FAFC] text-[#0A2A66] group-hover:border-[#0A2A66] group-hover:bg-[#EFF4FF]',
                )}
              >
                {pillLabel}
              </span>
            </div>
          </button>
        );
      })}

      {showNewBookTile && onNewBook && (
        <button
          type="button"
          onClick={onNewBook}
          aria-label={newBookLabel}
          className="group flex flex-col gap-2.5 rounded-xl border border-dashed border-[#CBD5E1] bg-white/75 p-3 text-left transition-all duration-150 ease-out hover:border-[#0A2A66] hover:bg-white active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
        >
          <div className="relative flex aspect-[2/3] w-full flex-col items-center justify-center gap-2.5 overflow-hidden rounded-lg border border-dashed border-[#CBD5E1] bg-[#F9FAFB] p-4 text-center transition-colors group-hover:border-[#0A2A66]/45 group-hover:bg-[#F3F6FB]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-3 left-[8px] w-px border-l border-dashed border-[#CBD5E1]/80"
            />
            <span className="grid size-10 place-items-center rounded-full bg-[#EEF2FF] text-[#0A2A66] transition-colors group-hover:bg-[#0A2A66] group-hover:text-white">
              <Plus className="size-5" strokeWidth={2.2} aria-hidden="true" />
            </span>
            <span className="text-[13.5px] font-semibold text-[#111827]">
              {newBookLabel}
            </span>
          </div>

          <div aria-hidden="true" className="w-full space-y-2 opacity-0 select-none">
            <div className="h-1" />
            <div className="text-[12px] leading-tight">&nbsp;</div>
            <div className="hidden text-[10.5px] sm:block">&nbsp;</div>
            <div className="min-h-9" />
          </div>
        </button>
      )}
    </div>
  );
}
