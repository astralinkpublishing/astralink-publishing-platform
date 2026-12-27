import * as React from 'react';
import { AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leadingIcon?: React.ReactNode;
  wrapperClassName?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    id,
    label,
    hint,
    error,
    leadingIcon,
    required,
    disabled,
    className,
    wrapperClassName,
    ...props
  },
  ref,
) {
  const autoId = React.useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('ds-primitive flex flex-col gap-1.5 min-w-0', wrapperClassName)}>
      {label && (
        <label
          htmlFor={inputId}
          className="text-[12px] font-semibold text-[var(--ds-slate)] flex items-center gap-1"
        >
          <span>{label}</span>
          {required && (
            <span className="text-[var(--ds-copper)]" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      <div className="relative flex items-center min-w-0">
        {leadingIcon && (
          <span
            className="pointer-events-none absolute left-3 inline-flex text-[var(--ds-text-muted)]"
            aria-hidden="true"
          >
            {leadingIcon}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          required={required}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'w-full min-h-[40px] rounded-[var(--radius-control)] border bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)]',
            'placeholder:text-[var(--ds-text-muted)]',
            'transition-[border-color,box-shadow,background-color] duration-[var(--motion-fast)] ease-[var(--ease-standard)]',
            'focus-visible:outline-none focus-visible:border-[var(--ds-navy)] focus-visible:shadow-[var(--focus-ring)]',
            'disabled:bg-[var(--ds-surface-subtle)] disabled:text-[var(--ds-text-muted)] disabled:cursor-not-allowed',
            error
              ? 'border-[var(--ds-danger-text)] focus-visible:border-[var(--ds-danger-text)] focus-visible:shadow-[var(--focus-ring-danger)]'
              : 'border-[var(--ds-border)] hover:border-[var(--ds-border-strong)]',
            leadingIcon && 'pl-9',
            className,
          )}
          {...props}
        />
      </div>
      {error && (
        <p
          id={errorId}
          role="alert"
          className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--ds-danger-text)]"
        >
          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      {hint && !error && (
        <p id={hintId} className="text-[12px] text-[var(--ds-text-muted)]">
          {hint}
        </p>
      )}
    </div>
  );
});
