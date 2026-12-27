import * as React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/* -------------------------------------------------------------------------- */
/* Textarea                                                                   */
/* -------------------------------------------------------------------------- */

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  helperText?: string;
  error?: string;
  wrapperClassName?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, helperText, error, id, className, wrapperClassName, rows = 3, ...props },
  ref,
) {
  const autoId = React.useId();
  const fieldId = id ?? autoId;
  const helperId = helperText ? `${fieldId}-helper` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('ds-primitive flex flex-col gap-1.5 min-w-0', wrapperClassName)}>
      {label && (
        <label
          htmlFor={fieldId}
          className="text-[12px] font-medium text-[var(--ds-slate)] leading-none"
        >
          {label}
          {props.required && (
            <span className="ml-0.5 text-[var(--ds-copper)]" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      <textarea
        ref={ref}
        id={fieldId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          'ds-focusable w-full min-h-[88px] rounded-[var(--radius-control)] border bg-[var(--ds-surface)] px-3 py-2 text-[13px] leading-relaxed text-[var(--ds-text)]',
          'placeholder:text-[var(--ds-text-muted)]',
          'transition-[border-color,box-shadow,background-color] duration-[var(--motion-fast)] ease-[var(--ease-standard)]',
          'disabled:bg-[var(--ds-surface-subtle)] disabled:text-[var(--ds-text-muted)] disabled:cursor-not-allowed',
          error
            ? 'border-[var(--ds-danger-text)] focus-visible:shadow-[var(--focus-ring-danger)]'
            : 'border-[var(--ds-border)] hover:border-[var(--ds-border-strong)] focus-visible:border-[var(--ds-navy)]',
          className,
        )}
        {...props}
      />
      {error && (
        <p id={errorId} role="alert" className="text-[12px] font-medium text-[var(--ds-danger-text)]">
          {error}
        </p>
      )}
      {!error && helperText && (
        <p id={helperId} className="text-[12px] text-[var(--ds-text-muted)]">
          {helperText}
        </p>
      )}
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/* Checkbox                                                                   */
/* -------------------------------------------------------------------------- */

export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  description?: string;
  error?: string;
}

export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { label, description, error, id, className, checked, disabled, ...props },
  ref,
) {
  const autoId = React.useId();
  const fieldId = id ?? autoId;
  const errorId = error ? `${fieldId}-error` : undefined;

  return (
    <div className={cn('ds-primitive flex flex-col gap-1', className)}>
      <label
        htmlFor={fieldId}
        className={cn(
          'inline-flex items-start gap-2.5 select-none',
          disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
        )}
      >
        <span className="relative mt-0.5 inline-flex size-[18px] shrink-0 items-center justify-center">
          <input
            ref={ref}
            id={fieldId}
            type="checkbox"
            checked={checked}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={errorId}
            className="peer sr-only"
            {...props}
          />
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex size-[18px] items-center justify-center rounded-[5px] border transition-[background-color,border-color,box-shadow] duration-[var(--motion-fast)]',
              'border-[var(--ds-border-strong)] bg-[var(--ds-surface)] text-white',
              'peer-checked:border-[var(--ds-navy)] peer-checked:bg-[var(--ds-navy)]',
              'peer-focus-visible:shadow-[var(--focus-ring)]',
              error && 'border-[var(--ds-danger-text)]',
            )}
          >
            <Check
              className={cn(
                'size-3 stroke-[2.5] transition-opacity duration-[var(--motion-fast)]',
                checked ? 'opacity-100' : 'opacity-0',
              )}
            />
          </span>
        </span>
        <span className="min-w-0 space-y-0.5">
          <span className="block text-[13px] font-medium leading-snug text-[var(--ds-text)]">
            {label}
          </span>
          {description && (
            <span className="block text-[12px] leading-snug text-[var(--ds-text-muted)]">
              {description}
            </span>
          )}
        </span>
      </label>
      {error && (
        <p id={errorId} role="alert" className="pl-7 text-[12px] font-medium text-[var(--ds-danger-text)]">
          {error}
        </p>
      )}
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/* Switch                                                                     */
/* -------------------------------------------------------------------------- */

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  disabled = false,
  id,
  className,
}: SwitchProps) {
  const autoId = React.useId();
  const fieldId = id ?? autoId;

  return (
    <div
      className={cn(
        'ds-primitive flex items-center justify-between gap-4',
        disabled && 'opacity-60',
        className,
      )}
    >
      <label htmlFor={fieldId} className="min-w-0 flex-1 cursor-pointer space-y-0.5">
        <span className="block text-[13px] font-medium text-[var(--ds-text)]">{label}</span>
        {description && (
          <span className="block text-[12px] text-[var(--ds-text-muted)]">{description}</span>
        )}
      </label>
      <button
        id={fieldId}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn(
          'ds-focusable relative inline-flex h-[24px] w-[42px] shrink-0 items-center rounded-full border transition-colors duration-[var(--motion-fast)] ease-[var(--ease-standard)]',
          'disabled:cursor-not-allowed',
          checked
            ? 'border-[var(--ds-navy)] bg-[var(--ds-navy)]'
            : 'border-[var(--ds-border-strong)] bg-[var(--ds-neutral-bg)]',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-block size-[18px] rounded-full bg-white shadow-[var(--shadow-xs)] transition-transform duration-[var(--motion-fast)] ease-[var(--ease-standard)]',
            checked ? 'translate-x-[20px]' : 'translate-x-[2px]',
          )}
        />
      </button>
    </div>
  );
}
