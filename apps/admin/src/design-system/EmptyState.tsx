import * as React from 'react';
import { Inbox } from 'lucide-react';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { cn } from '@/lib/utils';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <Empty
      className={cn(
        'ds-primitive rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-6 py-10 md:py-12 gap-4',
        className,
      )}
    >
      <EmptyHeader className="gap-1.5">
        <EmptyMedia
          variant="icon"
          className="mb-3 border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[var(--ds-navy)]"
        >
          {icon ?? <Inbox className="size-4" aria-hidden="true" />}
        </EmptyMedia>
        <EmptyTitle className="text-[16px] font-bold tracking-[-0.015em] text-[var(--ds-text)]">
          {title}
        </EmptyTitle>
        {description && (
          <EmptyDescription className="text-[13px] leading-relaxed text-[var(--ds-slate)]">
            {description}
          </EmptyDescription>
        )}
      </EmptyHeader>
      {action && <EmptyContent className="gap-2">{action}</EmptyContent>}
    </Empty>
  );
}
