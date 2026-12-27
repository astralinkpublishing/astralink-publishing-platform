import { useState } from 'react';
import { cn } from '@/lib/utils';

type Size = 'sm' | 'md' | 'lg';

const sizeClasses: Record<Size, string> = {
  sm: 'w-16 rounded-[8px]',
  md: 'w-[86px] sm:w-[104px] rounded-[10px]',
  lg: 'w-28 sm:w-36 rounded-[12px]',
};

/**
 * Renders the original persisted book cover when available.
 * Never fabricates stock photography; falls back to a clean Astralink typographic cover frame.
 */
export default function PortalBookCover({
  title,
  authorName,
  coverUrl,
  size = 'md',
  className,
}: {
  title: string;
  authorName: string;
  coverUrl?: string | null;
  size?: Size;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(coverUrl && !imgFailed);

  if (showImage && coverUrl) {
    return (
      <div
        className={cn(
          'relative aspect-[2/3] shrink-0 overflow-hidden border border-[#0A2A66]/12 bg-[var(--ds-surface-subtle)] shadow-[0_10px_22px_-12px_rgba(10,42,102,0.34),0_2px_6px_-2px_rgba(10,42,102,0.12)]',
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
          className="pointer-events-none absolute inset-y-0 left-0 w-[6px] bg-gradient-to-r from-black/18 via-white/20 to-transparent"
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={cn(
        'relative flex aspect-[2/3] shrink-0 flex-col justify-between overflow-hidden bg-gradient-to-br from-[#0A2A66] via-[#0F2754] to-[#0B1830] p-3 text-white ring-1 ring-inset ring-white/12 shadow-[0_10px_24px_-12px_rgba(10,42,102,0.4),0_2px_6px_-2px_rgba(10,42,102,0.16)]',
        sizeClasses[size],
        className,
      )}
    >
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[6px] bg-gradient-to-r from-white/18 via-black/25 to-transparent" />
      <div className="relative flex items-center justify-between">
        <div className="h-[2px] w-6 rounded-full bg-[#E99E65]" />
      </div>
      <div className="relative space-y-1.5">
        <div
          className={cn(
            'portal-editorial line-clamp-3 font-semibold leading-[1.22] tracking-[-0.01em] text-white',
            size === 'sm' ? 'text-[10px]' : 'text-[12.5px] sm:text-[13.5px]',
          )}
        >
          {title}
        </div>
        {size !== 'sm' && (
          <div className="truncate text-[10px] font-medium text-[#E99E65]/95">{authorName}</div>
        )}
      </div>
      <div className="relative text-[8.5px] font-semibold tracking-[0.14em] text-white/55">
        ASTRALINK
      </div>
    </div>
  );
}
