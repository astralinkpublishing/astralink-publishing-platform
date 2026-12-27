import { AstralinkBusyIcon } from '../../../main/src/components/common/AstralinkLoader';
import * as React from 'react';
import { AlertCircle, Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';
export type ButtonActionStatus = 'idle' | 'loading' | 'success' | 'error';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** Controlled action lifecycle state: Save -> Saving -> Saved, Approve -> Approving -> Approved. */
  status?: ButtonActionStatus;
  loadingLabel?: string;
  successLabel?: string;
  errorLabel?: string;
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--ds-navy)] text-white border border-transparent shadow-[var(--shadow-xs)] hover:bg-[var(--ds-navy-hover)] hover:text-white active:scale-[0.985]',
  secondary:
    'bg-[var(--ds-surface)] text-[var(--ds-navy)] border border-[var(--ds-border)] shadow-[var(--shadow-xs)] hover:bg-[var(--ds-surface-hover)] hover:border-[var(--ds-border-strong)] hover:text-[var(--ds-navy)] active:scale-[0.985]',
  ghost:
    'bg-transparent text-[var(--ds-slate)] border border-transparent hover:bg-[var(--ds-surface-hover)] hover:text-[var(--ds-navy)] active:scale-[0.985]',
  destructive:
    'bg-[var(--ds-danger-bg)] text-[var(--ds-danger-text)] border border-[var(--ds-danger-border)] hover:bg-[#fae2e2] hover:text-[var(--ds-danger-text)] active:scale-[0.985]',
};

const statusClasses: Record<Exclude<ButtonActionStatus, 'idle' | 'loading'>, string> = {
  success:
    'bg-[var(--ds-success-bg)] text-[var(--ds-success-text)] border border-[var(--ds-success-border)] shadow-none hover:bg-[var(--ds-success-bg)] hover:text-[var(--ds-success-text)]',
  error:
    'bg-[var(--ds-danger-bg)] text-[var(--ds-danger-text)] border border-[var(--ds-danger-border)] shadow-none hover:bg-[#fae2e2] hover:text-[var(--ds-danger-text)]',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3 py-1.5 text-[12px] rounded-[var(--radius-control)] gap-1.5',
  md: 'min-h-[40px] px-4 py-2 text-[13px] rounded-[var(--radius-control)] gap-2',
  lg: 'min-h-[44px] px-5 py-2.5 text-[14px] rounded-[var(--radius-control-lg)] gap-2',
  icon: 'size-10 p-0 rounded-[var(--radius-control)]',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    status,
    loadingLabel,
    successLabel,
    errorLabel,
    disabled,
    leadingIcon,
    trailingIcon,
    className,
    type = 'button',
    children,
    ...props
  },
  ref,
) {
  const effectiveStatus: ButtonActionStatus = status ?? (loading ? 'loading' : 'idle');
  const isBusy = effectiveStatus === 'loading';
  const isDisabled = Boolean(disabled || isBusy);

  const labelContent =
    effectiveStatus === 'loading' && loadingLabel
      ? loadingLabel
      : effectiveStatus === 'success' && successLabel
        ? successLabel
        : effectiveStatus === 'error' && errorLabel
          ? errorLabel
          : children;

  const appearanceClass =
    effectiveStatus === 'success' || effectiveStatus === 'error'
      ? statusClasses[effectiveStatus]
      : variantClasses[variant];

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={isBusy || undefined}
      data-ds-variant={variant}
      data-ds-status={effectiveStatus}
      className={cn(
        'ds-primitive ds-focusable inline-flex items-center justify-center font-semibold whitespace-nowrap shrink-0 select-none',
        'transition-[background-color,border-color,color,box-shadow,transform] duration-[var(--motion-fast)] ease-[var(--ease-standard)]',
        'disabled:opacity-55 disabled:cursor-not-allowed disabled:pointer-events-none',
        'pointer-coarse:min-h-11 pointer-coarse:min-w-11 motion-reduce:active:scale-100',
        appearanceClass,
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      {effectiveStatus === 'loading' ? (
        <AstralinkBusyIcon />
      ) : effectiveStatus === 'success' ? (
        <Check className="size-4 shrink-0" aria-hidden="true" />
      ) : effectiveStatus === 'error' ? (
        <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
      ) : (
        leadingIcon && (
          <span className="inline-flex shrink-0" aria-hidden="true">
            {leadingIcon}
          </span>
        )
      )}
      {labelContent}
      {effectiveStatus === 'idle' && trailingIcon && (
        <span className="inline-flex shrink-0" aria-hidden="true">
          {trailingIcon}
        </span>
      )}
    </button>
  );
});
