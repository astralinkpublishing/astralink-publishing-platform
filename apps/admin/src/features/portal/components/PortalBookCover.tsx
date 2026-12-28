import { useState } from 'react';
import { cn } from '@/lib/utils';

type Size = 'sm' | 'md' | 'lg' | 'shelf';
type BadgeTone = 'action' | 'progress' | 'done' | 'muted';

const sizeClasses: Record<Size, string> = {
  sm: 'w-16 rounded-[8px]',
  md: 'w-[86px] sm:w-[104px] rounded-[10px]',
  lg: 'w-28 sm:w-36 rounded-[12px]',
  shelf: 'w-full rounded-[12px]',
};

type CoverPalette = {
  gradient: string;
  accent: string;
  subtleText: string;
  shadow: string;
};

const HARDCOVER_PALETTES: readonly CoverPalette[] = [
  {
    gradient: 'from-[#0A2A66] via-[#12367A] to-[#081C44]',
    accent: '#E99E65',
    subtleText: 'text-[#F5D5BC]/95',
    shadow: 'shadow-[0_14px_28px_-14px_rgba(10,42,102,0.48),0_3px_8px_-3px_rgba(10,42,102,0.2)]',
  },
  {
    gradient: 'from-[#B85627] via-[#9E461E] to-[#6E2D10]',
    accent: '#F5D5BC',
    subtleText: 'text-[#FCE7D6]/95',
    shadow: 'shadow-[0_14px_28px_-14px_rgba(110,45,16,0.46),0_3px_8px_-3px_rgba(110,45,16,0.18)]',
  },
  {
    gradient: 'from-[#1B4D3E] via-[#153F33] to-[#0D2820]',
    accent: '#E3C896',
    subtleText: 'text-[#EEDBB8]/95',
    shadow: 'shadow-[0_14px_28px_-14px_rgba(13,40,32,0.48),0_3px_8px_-3px_rgba(13,40,32,0.2)]',
  },
  {
    gradient: 'from-[#6B2737] via-[#561E2C] to-[#38111B]',
    accent: '#F2C9B2',
    subtleText: 'text-[#F8DEC9]/95',
    shadow: 'shadow-[0_14px_28px_-14px_rgba(56,17,27,0.48),0_3px_8px_-3px_rgba(56,17,27,0.2)]',
  },
  {
    gradient: 'from-[#2C3E66] via-[#223152] to-[#152038]',
    accent: '#B8D0F5',
    subtleText: 'text-[#D6E4FA]/95',
    shadow: 'shadow-[0_14px_28px_-14px_rgba(21,32,56,0.48),0_3px_8px_-3px_rgba(21,32,56,0.2)]',
  },
  {
    gradient: 'from-[#7C4D25] via-[#633C1C] to-[#42260F]',
    accent: '#F1D6B8',
    subtleText: 'text-[#F8E4CC]/95',
    shadow: 'shadow-[0_14px_28px_-14px_rgba(66,38,15,0.48),0_3px_8px_-3px_rgba(66,38,15,0.2)]',
  },
];

const BADGE_CLASSES: Record<BadgeTone, string> = {
  action: 'bg-[#FFF4EC] text-[#9A4B1A] border-[#F0C8A8]',
  progress: 'bg-white/95 text-[#0A2A66] border-white/60',
  done: 'bg-[#ECFDF5] text-[#15803D] border-[#BBF7D0]',
  muted: 'bg-white/90 text-[#475569] border-white/50',
};

function pickBookCoverPalette(seed: string): CoverPalette {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return HARDCOVER_PALETTES[hash % HARDCOVER_PALETTES.length];
}

/**
 * Renders the original persisted book cover when available.
 * Falls back to a tactile, colorful cloth-bound Astralink hardcover displaying the book title.
 */
export default function PortalBookCover({
  title,
  authorName,
  coverUrl,
  size = 'md',
  planLabel,
  badgeLabel,
  badgeTone = 'progress',
  className,
}: {
  title: string;
  authorName: string;
  coverUrl?: string | null;
  size?: Size;
  planLabel?: string;
  badgeLabel?: string;
  badgeTone?: BadgeTone;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(coverUrl && !imgFailed);
  const palette = pickBookCoverPalette(title || authorName || 'Astralink');
  const isShelf = size === 'shelf';

  if (showImage && coverUrl) {
    return (
      <div
        className={cn(
          'relative aspect-[2/3] shrink-0 overflow-hidden border border-[#0A2A66]/12 bg-[var(--ds-surface-subtle)] shadow-[0_14px_26px_-14px_rgba(10,42,102,0.38),0_2px_6px_-2px_rgba(10,42,102,0.14)]',
          sizeClasses[size],
          className,
        )}
      >
        <img
          src={coverUrl}
          alt={`${title} cover`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="size-full object-cover"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-[7px] bg-gradient-to-r from-black/20 via-white/22 to-transparent"
        />
        {badgeLabel && isShelf && (
          <span
            className={cn(
              'pointer-events-none absolute right-2 top-2 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-[0.01em] shadow-xs backdrop-blur-xs',
              BADGE_CLASSES[badgeTone],
            )}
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
      className={cn(
        'relative flex aspect-[2/3] shrink-0 flex-col justify-between overflow-hidden bg-gradient-to-br text-white ring-1 ring-inset ring-white/14',
        palette.gradient,
        palette.shadow,
        isShelf ? 'p-3.5 sm:p-4' : 'p-3',
        sizeClasses[size],
        className,
      )}
    >
      {/* Tactile hardcover spine groove & soft light sheen */}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[7px] bg-gradient-to-r from-white/20 via-black/28 to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 left-[7px] w-px bg-black/15" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-gradient-to-t from-black/25 to-transparent" />

      {/* Top decorative rule + optional corner status pill */}
      <div className="relative flex items-start justify-between gap-1.5 pl-1">
        <div
          className="mt-1 h-[2.5px] w-6 rounded-full"
          style={{ backgroundColor: palette.accent }}
        />
        {badgeLabel && isShelf && (
          <span
            className={cn(
              'inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-tight shadow-xs',
              BADGE_CLASSES[badgeTone],
            )}
          >
            {badgeLabel}
          </span>
        )}
      </div>

      {/* Book title centered-low in editorial serif */}
      <div className={cn('relative pl-1', isShelf ? 'space-y-1.5' : 'space-y-1')}>
        <div
          className={cn(
            'portal-editorial line-clamp-3 font-semibold leading-[1.2] tracking-[-0.015em] text-white [overflow-wrap:anywhere]',
            size === 'sm'
              ? 'text-[10px]'
              : isShelf
                ? 'text-[15.5px] sm:text-[17px]'
                : 'text-[12.5px] sm:text-[13.5px]',
          )}
        >
          {title}
        </div>
        {size !== 'sm' && (
          <div className={cn('truncate font-medium', palette.subtleText, isShelf ? 'text-[11px]' : 'text-[10px]')}>
            {planLabel || authorName}
          </div>
        )}
      </div>

      {/* Subtle imprint line at cover foot */}
      <div className="relative flex items-center justify-between pl-1">
        <span className="text-[8.5px] font-semibold tracking-[0.16em] text-white/60">
          ASTRALINK
        </span>
      </div>
    </div>
  );
}
