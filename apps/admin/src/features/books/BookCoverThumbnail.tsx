import { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface BookCoverThumbnailProps {
  title: string;
  coverUrl?: string | null;
  coverFileName?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-14 w-10 rounded-[5px]',
  md: 'h-24 w-16 rounded-[6px]',
  lg: 'h-36 w-24 rounded-[8px]',
};

export function BookCoverThumbnail({
  title,
  coverUrl,
  coverFileName,
  size = 'sm',
  className,
}: BookCoverThumbnailProps) {
  const [failed, setFailed] = useState(false);

  if (coverUrl && !failed) {
    return (
      <div
        className={cn(
          'relative shrink-0 overflow-hidden border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)]',
          SIZE_CLASSES[size],
          className,
        )}
      >
        <img
          src={coverUrl}
          alt={title}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      </div>
    );
  }

  return (
    <div
      aria-label={coverFileName ? `${title} (${coverFileName})` : title}
      title={coverFileName ? `Approved cover: ${coverFileName}` : 'No cover preview available'}
      className={cn(
        'relative flex shrink-0 flex-col items-center justify-center overflow-hidden border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[var(--ds-slate)]',
        SIZE_CLASSES[size],
        className,
      )}
    >
      <BookOpen
        className={cn(
          'opacity-70',
          size === 'sm' ? 'size-4' : size === 'md' ? 'size-5' : 'size-6',
        )}
        aria-hidden="true"
      />
      {size !== 'sm' && (
        <span className="mt-1.5 px-1.5 text-center text-[10px] font-medium leading-tight text-[var(--ds-text-muted)] line-clamp-2">
          {coverFileName ? 'Approved file' : 'No cover'}
        </span>
      )}
    </div>
  );
}
