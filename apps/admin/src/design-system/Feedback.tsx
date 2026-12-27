import * as React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type FeedbackTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export interface InlineFeedbackProps {
  tone?: FeedbackTone;
  title?: string;
  message: string;
  action?: React.ReactNode;
  onDismiss?: () => void;
  className?: string;
}

const toneStyles: Record<FeedbackTone, string> = {
  neutral:
    'border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-[var(--ds-text)]',
  info:
    'border-[var(--ds-info-border)] bg-[var(--ds-info-bg)] text-[var(--ds-info-text)]',
  success:
    'border-[var(--ds-success-border)] bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]',
  warning:
    'border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] text-[var(--ds-warning-text)]',
  danger:
    'border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] text-[var(--ds-danger-text)]',
};

function FeedbackIcon({ tone }: { tone: FeedbackTone }) {
  if (tone === 'success') {
    return <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />;
  }
  if (tone === 'danger' || tone === 'warning') {
    return <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />;
  }
  return <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />;
}

export function InlineFeedback({
  tone = 'info',
  title,
  message,
  action,
  onDismiss,
  className,
}: InlineFeedbackProps) {
  const isAlert = tone === 'danger' || tone === 'warning';
  return (
    <div
      role={isAlert ? 'alert' : 'status'}
      aria-live={isAlert ? 'assertive' : 'polite'}
      className={cn(
        'ds-primitive ds-toast-enter flex flex-wrap items-start justify-between gap-3 rounded-[var(--radius-control-lg)] border px-4 py-3 text-[13px]',
        toneStyles[tone],
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <FeedbackIcon tone={tone} />
        <div className="min-w-0 space-y-0.5">
          {title && <p className="font-semibold leading-snug">{title}</p>}
          <p className="leading-snug">{message}</p>
        </div>
      </div>
      {(action || onDismiss) && (
        <div className="flex shrink-0 items-center gap-2">
          {action}
          {onDismiss && (
            <button
              type="button"
              aria-label="Dismiss message"
              onClick={onDismiss}
              className="ds-focusable inline-flex size-7 items-center justify-center rounded-[var(--radius-control)] opacity-75 transition-opacity hover:opacity-100"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export interface ToastBannerProps extends InlineFeedbackProps {
  visible: boolean;
}

export function ToastBanner({ visible, className, ...props }: ToastBannerProps) {
  if (!visible) return null;
  return (
    <div className={cn('fixed right-5 bottom-5 z-50 w-full max-w-sm shadow-[var(--shadow-panel)]', className)}>
      <InlineFeedback {...props} />
    </div>
  );
}
