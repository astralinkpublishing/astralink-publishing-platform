import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Info,
  MinusCircle,
  ShieldAlert,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'blocked';

export interface StatusProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: StatusTone;
  label: string;
  showIcon?: boolean;
  /** Quiet inline text mode avoids box framing when embedded in dense metadata rows. */
  inline?: boolean;
}

const toneMeta: Record<
  StatusTone,
  { Icon: typeof Info; boxed: string; inline: string }
> = {
  neutral: {
    Icon: MinusCircle,
    boxed: 'bg-[var(--ds-neutral-bg)] text-[var(--ds-neutral-text)] border-[var(--ds-neutral-border)]',
    inline: 'text-[var(--ds-neutral-text)]',
  },
  info: {
    Icon: Info,
    boxed: 'bg-[var(--ds-info-bg)] text-[var(--ds-info-text)] border-[var(--ds-info-border)]',
    inline: 'text-[var(--ds-info-text)]',
  },
  success: {
    Icon: CheckCircle2,
    boxed: 'bg-[var(--ds-success-bg)] text-[var(--ds-success-text)] border-[var(--ds-success-border)]',
    inline: 'text-[var(--ds-success-text)]',
  },
  warning: {
    Icon: Clock3,
    boxed: 'bg-[var(--ds-warning-bg)] text-[var(--ds-warning-text)] border-[var(--ds-warning-border)]',
    inline: 'text-[var(--ds-warning-text)]',
  },
  danger: {
    Icon: AlertCircle,
    boxed: 'bg-[var(--ds-danger-bg)] text-[var(--ds-danger-text)] border-[var(--ds-danger-border)]',
    inline: 'text-[var(--ds-danger-text)]',
  },
  blocked: {
    Icon: ShieldAlert,
    boxed: 'bg-[var(--ds-danger-bg)] text-[var(--ds-danger-text)] border-[var(--ds-danger-border)]',
    inline: 'text-[var(--ds-danger-text)]',
  },
};

export function Status({
  tone = 'neutral',
  label,
  showIcon = true,
  inline = false,
  className,
  ...props
}: StatusProps) {
  const { Icon, boxed, inline: inlineTone } = toneMeta[tone];

  return (
    <span
      className={cn(
        'ds-primitive inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 text-[12px] font-semibold leading-none',
        inline
          ? inlineTone
          : cn('rounded-[6px] border px-2 py-1', boxed),
        className,
      )}
      {...props}
    >
      {showIcon && <Icon className="size-3.5 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}
