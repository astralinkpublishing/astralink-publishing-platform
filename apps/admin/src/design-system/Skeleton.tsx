import { cn } from '@/lib/utils';

export interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className }: SkeletonProps) {
  return <div aria-hidden="true" className={cn('ds-skeleton h-4 w-full', className)} />;
}

export function SkeletonCard({
  lines = 3,
  className,
}: {
  lines?: number;
  className?: string;
}) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading content"
      className={cn(
        'ds-primitive space-y-3 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5',
        className,
      )}
    >
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-7 w-2/3" />
      {Array.from({ length: Math.max(1, lines - 1) }).map((_, i) => (
        <Skeleton key={i} className={cn('h-3.5', i === lines - 2 ? 'w-4/5' : 'w-full')} />
      ))}
    </div>
  );
}

export function SkeletonList({
  rows = 4,
  className,
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading records"
      className={cn(
        'ds-primitive divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)]',
        className,
      )}
    >
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-32" />
          </div>
          <Skeleton className="h-4 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}
