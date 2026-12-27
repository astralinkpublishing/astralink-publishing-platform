import * as React from 'react';
import { AlertCircle, ChevronDown, RefreshCw } from 'lucide-react';
import {
  Disclosure,
  DisclosureContent,
  DisclosureTrigger,
} from '@/components/ui/disclosure';
import { cn } from '@/lib/utils';
import { Button } from './Button';

export interface SectionProps {
  id?: string;
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  collapsible?: boolean;
  defaultOpen?: boolean;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

export function Section({
  id,
  title,
  description,
  icon,
  action,
  loading = false,
  error,
  onRetry,
  collapsible = false,
  defaultOpen = true,
  children,
  className,
  bodyClassName,
}: SectionProps) {
  const autoId = React.useId();
  const headingId = id ?? `${autoId}-heading`;
  const [open, setOpen] = React.useState(defaultOpen);

  const renderBody = () => {
    if (error) {
      return (
        <div
          role="alert"
          className="flex flex-col items-start justify-between gap-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] p-4 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2.5 text-[13px] text-[var(--ds-danger-text)]">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          {onRetry && (
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<RefreshCw className="size-3.5" />}
              onClick={onRetry}
            >
              Retry
            </Button>
          )}
        </div>
      );
    }

    if (loading) {
      return (
        <div className="space-y-3" aria-busy="true" aria-label={`Loading ${title}`}>
          <div className="ds-skeleton h-4 w-2/3" />
          <div className="ds-skeleton h-4 w-full" />
          <div className="ds-skeleton h-4 w-4/5" />
        </div>
      );
    }

    return children;
  };

  if (collapsible) {
    return (
      <section
        aria-labelledby={headingId}
        className={cn(
          'ds-primitive rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] shadow-[var(--shadow-xs)] overflow-hidden min-w-0',
          className,
        )}
      >
        <Disclosure
          open={open}
          onOpenChange={setOpen}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          <DisclosureTrigger>
            <div className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-[var(--ds-surface-hover)] transition-colors duration-[var(--motion-fast)]">
              <div className="min-w-0 flex-1">
                <h2
                  id={headingId}
                  className="text-[16px] font-bold tracking-[-0.015em] text-[var(--ds-text)]"
                >
                  {title}
                </h2>
                {description && (
                  <p className="mt-1 text-[12px] leading-relaxed text-[var(--ds-text-muted)]">
                    {description}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0 text-[var(--ds-slate)]">
                {icon}
                <ChevronDown
                  className={cn(
                    'size-4 transition-transform duration-[var(--motion-fast)]',
                    open && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </div>
            </div>
          </DisclosureTrigger>
          <DisclosureContent>
            <div
              className={cn(
                'border-t border-[var(--ds-border-subtle)] px-5 py-5 min-w-0',
                bodyClassName,
              )}
            >
              {renderBody()}
            </div>
          </DisclosureContent>
        </Disclosure>
      </section>
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        'ds-primitive rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] shadow-[var(--shadow-xs)] overflow-hidden min-w-0',
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--ds-border-subtle)] px-5 py-4">
        <div className="min-w-[200px] flex-1">
          <h2
            id={headingId}
            className="text-[16px] font-bold tracking-[-0.015em] text-[var(--ds-text)]"
          >
            {title}
          </h2>
          {description && (
            <p className="mt-1 text-[12px] leading-relaxed text-[var(--ds-text-muted)]">
              {description}
            </p>
          )}
        </div>
        {(action || icon) && (
          <div className="flex items-center gap-3 shrink-0 text-[var(--ds-slate)]">
            {action}
            {icon}
          </div>
        )}
      </div>
      <div className={cn('px-5 py-5 min-w-0', bodyClassName)}>{renderBody()}</div>
    </section>
  );
}
