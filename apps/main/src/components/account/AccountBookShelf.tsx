import { useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';

export type AccountBookStatusTone = 'action' | 'progress' | 'done' | 'muted';

export interface AccountBookCardItem {
  id: string;
  title: string;
  subtitle?: string;
  coverUrl?: string | null;
  /** 0 = Step 1 active, 1 = Step 2 active, 2 = Step 3 active, 3 = All 3 steps complete */
  stepIndex: 0 | 1 | 2 | 3;
  stepLabels: readonly [string, string, string];
  statusLabel: string;
  statusTone: AccountBookStatusTone;
  badgeLabel?: string;
  dueLabel?: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  extraContent?: ReactNode;
}

type CoverPalette = {
  gradient: string;
  accent: string;
  subtleText: string;
};

const HARDCOVER_PALETTES: readonly CoverPalette[] = [
  {
    gradient: 'from-[#0A2A66] via-[#12367A] to-[#081C44]',
    accent: '#E99E65',
    subtleText: 'text-[#F5D5BC]/95',
  },
  {
    gradient: 'from-[#B85627] via-[#9E461E] to-[#6E2D10]',
    accent: '#F5D5BC',
    subtleText: 'text-[#FCE7D6]/95',
  },
  {
    gradient: 'from-[#1B4D3E] via-[#153F33] to-[#0D2820]',
    accent: '#E3C896',
    subtleText: 'text-[#EEDBB8]/95',
  },
  {
    gradient: 'from-[#6B2737] via-[#561E2C] to-[#38111B]',
    accent: '#F2C9B2',
    subtleText: 'text-[#F8DEC9]/95',
  },
  {
    gradient: 'from-[#2C3E66] via-[#223152] to-[#152038]',
    accent: '#B8D0F5',
    subtleText: 'text-[#D6E4FA]/95',
  },
  {
    gradient: 'from-[#7C4D25] via-[#633C1C] to-[#42260F]',
    accent: '#F1D6B8',
    subtleText: 'text-[#F8E4CC]/95',
  },
];

const BADGE_CLASSES: Record<AccountBookStatusTone, string> = {
  action: 'bg-[#FFF4EC] text-[#9A4B1A] border-[#F0C8A8]',
  progress: 'bg-white/95 text-[#0A2A66] border-white/60',
  done: 'bg-[#ECFDF5] text-[#15803D] border-[#BBF7D0]',
  muted: 'bg-white/90 text-[#475569] border-white/50',
};

const STATUS_TEXT: Record<AccountBookStatusTone, string> = {
  action: 'text-[#B25420]',
  progress: 'text-[#0A2A66]',
  done: 'text-[#15803D]',
  muted: 'text-[#64748B]',
};

function pickBookCoverPalette(seed: string): CoverPalette {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return HARDCOVER_PALETTES[hash % HARDCOVER_PALETTES.length];
}

export function AccountBookCover({
  title,
  subtitle,
  coverUrl,
  badgeLabel,
  badgeTone = 'progress',
}: {
  title: string;
  subtitle?: string;
  coverUrl?: string | null;
  badgeLabel?: string;
  badgeTone?: AccountBookStatusTone;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(coverUrl && !imgFailed);
  const palette = pickBookCoverPalette(title || subtitle || 'Astralink');

  if (showImage && coverUrl) {
    return (
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg border border-[#0A2A66]/10 bg-[#F3F4F6] shadow-[0_4px_12px_-6px_rgba(15,23,42,0.28)]">
        <img
          src={coverUrl}
          alt={`${title} cover`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-[6px] bg-gradient-to-r from-black/20 via-white/20 to-transparent"
        />
        {badgeLabel && (
          <span
            className={
              'pointer-events-none absolute right-2 top-2 inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-tight shadow-xs backdrop-blur-xs ' +
              BADGE_CLASSES[badgeTone]
            }
          >
            {badgeLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={
        'relative flex aspect-[2/3] w-full flex-col justify-between overflow-hidden rounded-lg bg-gradient-to-br p-3.5 text-white ring-1 ring-inset ring-white/12 shadow-[0_4px_12px_-6px_rgba(15,23,42,0.28)] ' +
        palette.gradient
      }
    >
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[6px] bg-gradient-to-r from-white/18 via-black/25 to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 left-[6px] w-px bg-black/15" />

      <div className="relative flex items-start justify-between gap-1.5 pl-1">
        <div
          className="mt-1 h-[2.5px] w-5 rounded-full"
          style={{ backgroundColor: palette.accent }}
        />
        {badgeLabel && (
          <span
            className={
              'inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-tight ' +
              BADGE_CLASSES[badgeTone]
            }
          >
            {badgeLabel}
          </span>
        )}
      </div>

      <div className="relative space-y-1 pl-1">
        <div className="line-clamp-3 text-[15px] font-semibold leading-[1.2] tracking-[-0.015em] text-white [overflow-wrap:anywhere] sm:text-[16px]">
          {title}
        </div>
        {subtitle && (
          <div className={'truncate text-[11px] font-medium ' + palette.subtleText}>
            {subtitle}
          </div>
        )}
      </div>

      <div className="relative pl-1">
        <span className="text-[8.5px] font-semibold tracking-[0.14em] text-white/60">
          ASTRALINK
        </span>
      </div>
    </div>
  );
}

export function AccountBookShelf({
  items,
  onNewBook,
  newBookHref,
  showNewBookTile = true,
  newBookLabel = 'New Book',
  ariaLabel = 'Your books',
  className = '',
}: {
  items: readonly AccountBookCardItem[];
  onNewBook?: () => void;
  newBookHref?: string;
  showNewBookTile?: boolean;
  newBookLabel?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const canShowNewBook = showNewBookTile && Boolean(onNewBook || newBookHref);

  const actionClasses = (tone: AccountBookStatusTone) =>
    tone === 'action'
      ? 'inline-flex min-h-9 w-full items-center justify-center rounded-lg bg-[#0A2A66] px-3 py-1.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#14377A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66] disabled:opacity-50 cursor-pointer'
      : 'inline-flex min-h-9 w-full items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-1.5 text-[12.5px] font-semibold text-[#0A2A66] transition-colors hover:border-[#0A2A66] hover:bg-[#EFF4FF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66] disabled:opacity-50 cursor-pointer';

  const newBookInner = (
    <>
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
        <div className="min-h-9" />
      </div>
    </>
  );

  const newBookCardClass =
    'group flex flex-col gap-2.5 rounded-xl border border-dashed border-[#CBD5E1] bg-white/75 p-3 text-left transition-all duration-150 hover:border-[#0A2A66] hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66] cursor-pointer';

  return (
    <div
      role="region"
      aria-label={ariaLabel}
      className={
        'grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 ' + className
      }
    >
      {items.map((item) => {
        const activeStepName =
          item.stepIndex === 3 ? item.stepLabels[2] : item.stepLabels[item.stepIndex];
        const barAriaLabel =
          item.stepIndex === 3
            ? `${item.title}: all 3 steps complete`
            : `${item.title}: step ${item.stepIndex + 1} of 3, ${activeStepName}`;

        return (
          <article
            key={item.id}
            className="flex flex-col gap-2.5 rounded-xl border border-[#E5E7EB] bg-white p-3 transition-all duration-150 hover:border-[#0A2A66]/35 hover:shadow-[0_6px_18px_-10px_rgba(15,23,42,0.12)]"
          >
            <AccountBookCover
              title={item.title}
              subtitle={item.subtitle}
              coverUrl={item.coverUrl}
              badgeLabel={item.badgeLabel}
              badgeTone={item.statusTone}
            />

            <div className="flex flex-1 flex-col gap-2 pt-0.5">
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
                      className={
                        'h-1 rounded-full transition-colors ' +
                        (isDone
                          ? 'bg-[#0A2A66]'
                          : isCurrent
                            ? item.statusTone === 'action'
                              ? 'bg-[#CE6C2F]'
                              : item.statusTone === 'done'
                                ? 'bg-[#15803D]'
                                : 'bg-[#3B64B0]'
                            : 'bg-[#E5E7EB]')
                      }
                    />
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-1.5">
                <span
                  className={
                    'truncate text-[12px] font-semibold leading-tight ' +
                    STATUS_TEXT[item.statusTone]
                  }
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
                  const isHighlighted =
                    item.stepIndex === 3 ? idx === 2 : idx === item.stepIndex;
                  return (
                    <span
                      key={`${item.id}-label-${idx}`}
                      className={'truncate ' + (isHighlighted ? 'font-semibold text-[#111827]' : '')}
                    >
                      {label}
                    </span>
                  );
                })}
              </div>

              {item.extraContent && (
                <div className="space-y-1.5 text-[12px] text-[#4B5563]">
                  {item.extraContent}
                </div>
              )}

              {(item.actionLabel && (item.actionHref || item.onAction)) && (
                <div className="mt-auto pt-1">
                  {item.actionHref ? (
                    <a
                      href={item.actionHref}
                      className={actionClasses(item.statusTone)}
                    >
                      {item.actionLabel}
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={item.actionDisabled}
                      onClick={item.onAction}
                      className={actionClasses(item.statusTone)}
                    >
                      {item.actionLabel}
                    </button>
                  )}
                </div>
              )}
            </div>
          </article>
        );
      })}

      {canShowNewBook &&
        (onNewBook ? (
          <button
            type="button"
            onClick={onNewBook}
            aria-label={newBookLabel}
            className={newBookCardClass}
          >
            {newBookInner}
          </button>
        ) : (
          <a
            href={newBookHref}
            aria-label={newBookLabel}
            className={newBookCardClass}
          >
            {newBookInner}
          </a>
        ))}
    </div>
  );
}
