import * as React from 'react';
import { cn } from '@/lib/utils';

export interface PageHeaderProps {
  kicker?: string;
  title: string;
  subtitle?: string;
  serif?: boolean;
  meta?: string[];
  primaryAction?: React.ReactNode;
  secondaryActions?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  kicker,
  title,
  subtitle,
  serif = false,
  meta,
  primaryAction,
  secondaryActions,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'ds-primitive page-heading flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0 flex-1 space-y-1.5">
        {kicker && (
          <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[var(--ds-text-muted)] leading-none">
            {kicker}
          </p>
        )}
        <h1
          className={cn(
            'leading-[1.18] text-[var(--ds-text)] [text-wrap:balance]',
            serif
              ? 'font-[Georgia,"Times_New_Roman",serif] text-[clamp(29px,3.2vw,36px)] font-normal tracking-[-0.03em]'
              : 'text-[clamp(24px,2.8vw,30px)] font-semibold tracking-[-0.03em]',
          )}
        >
          {title}
        </h1>
        {subtitle && (
          <p className="max-w-[68ch] text-[13px] leading-relaxed text-[var(--ds-text-muted)]">
            {subtitle}
          </p>
        )}
        {meta && meta.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[12px] text-[var(--ds-text-muted)]">
            {meta.map((item, idx) => (
              <React.Fragment key={idx}>
                {idx > 0 && <span aria-hidden="true">·</span>}
                <span>{item}</span>
              </React.Fragment>
            ))}
          </div>
        )}
      </div>

      {(secondaryActions || primaryAction) && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {secondaryActions}
          {primaryAction}
        </div>
      )}
    </header>
  );
}
