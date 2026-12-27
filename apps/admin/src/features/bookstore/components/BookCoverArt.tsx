import type { CoverPalette } from '../types';
import { cn } from '@/lib/utils';

const paletteStyles: Record<
  CoverPalette,
  { bg: string; accent: string; text: string; subtle: string }
> = {
  navy: {
    bg: '#0A2A66',
    accent: '#CE6C2F',
    text: '#FFFFFF',
    subtle: '#B9CBEB',
  },
  copper: {
    bg: '#AD5528',
    accent: '#E99E65',
    text: '#FFFFFF',
    subtle: '#FCE4D2',
  },
  slate: {
    bg: '#2A3A52',
    accent: '#E99E65',
    text: '#FFFFFF',
    subtle: '#CBD5E5',
  },
  forest: {
    bg: '#1D4639',
    accent: '#E99E65',
    text: '#FFFFFF',
    subtle: '#C5DFD5',
  },
  plum: {
    bg: '#4A294E',
    accent: '#E99E65',
    text: '#FFFFFF',
    subtle: '#E2CCE6',
  },
  sand: {
    bg: '#EFE6D8',
    accent: '#0A2A66',
    text: '#1D1D1F',
    subtle: '#53647C',
  },
};

export function BookCoverArt({
  title,
  tagline,
  palette,
  size = 'sm',
  className,
}: {
  title: string;
  tagline?: string;
  palette: CoverPalette;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const colors = paletteStyles[palette] ?? paletteStyles.navy;
  const dimensions =
    size === 'xs'
      ? 'h-11 w-8 text-[7px] p-1'
      : size === 'sm'
        ? 'h-16 w-12 text-[8px] p-1.5'
        : size === 'md'
          ? 'h-32 w-24 text-[10px] p-2.5'
          : 'h-48 w-36 text-[12px] p-3.5';

  return (
    <div
      className={cn(
        'relative shrink-0 overflow-hidden rounded-[6px] border border-black/10 flex flex-col justify-between select-none shadow-[var(--shadow-xs)]',
        dimensions,
        className,
      )}
      style={{ backgroundColor: colors.bg, color: colors.text }}
      aria-label={`Cover artwork for ${title}`}
    >
      <span
        className="absolute inset-y-0 left-0 w-[3px]"
        style={{ backgroundColor: colors.accent }}
        aria-hidden="true"
      />
      <div className="pl-1">
        {size !== 'xs' && (
          <p
            className="truncate uppercase tracking-[0.08em] font-semibold opacity-85"
            style={{ color: colors.subtle, fontSize: size === 'lg' ? '8px' : '6px' }}
          >
            {tagline || 'ASTRALINK'}
          </p>
        )}
        <p className="mt-0.5 line-clamp-3 font-bold leading-[1.15] tracking-[-0.01em]">{title}</p>
      </div>
      <div className="flex items-center justify-between pl-1">
        <span
          className="h-[2px] w-4 rounded-full"
          style={{ backgroundColor: colors.accent }}
          aria-hidden="true"
        />
        {size !== 'xs' && (
          <span
            className="font-mono uppercase opacity-75"
            style={{ color: colors.subtle, fontSize: size === 'lg' ? '8px' : '6px' }}
          >
            AP
          </span>
        )}
      </div>
    </div>
  );
}

export function AuthorAvatar({
  initials,
  name,
  palette,
  size = 'md',
}: {
  initials: string;
  name: string;
  palette: CoverPalette;
  size?: 'sm' | 'md' | 'lg';
}) {
  const colors = paletteStyles[palette] ?? paletteStyles.navy;
  const dims =
    size === 'sm'
      ? 'size-9 text-[12px]'
      : size === 'lg'
        ? 'size-16 text-[20px]'
        : 'size-11 text-[14px]';
  return (
    <div
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-bold tracking-tight border border-black/10 select-none',
        dims,
      )}
      style={{ backgroundColor: colors.bg, color: colors.text }}
      aria-label={name}
    >
      {initials.slice(0, 2).toUpperCase()}
    </div>
  );
}
