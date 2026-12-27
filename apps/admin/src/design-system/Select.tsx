import * as React from 'react';
import { AlertCircle } from 'lucide-react';
import {
  Select as UiSelect,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps {
  id?: string;
  label?: string;
  hint?: string;
  error?: string;
  placeholder?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  options: SelectOption[];
  disabled?: boolean;
  required?: boolean;
  className?: string;
  wrapperClassName?: string;
  'aria-label'?: string;
}

export function Select({
  id,
  label,
  hint,
  error,
  placeholder = 'Select an option',
  value,
  defaultValue,
  onValueChange,
  options,
  disabled,
  required,
  className,
  wrapperClassName,
  'aria-label': ariaLabel,
}: SelectProps) {
  const autoId = React.useId();
  const triggerId = id ?? autoId;
  const labelId = label ? `${triggerId}-label` : undefined;
  const hintId = hint ? `${triggerId}-hint` : undefined;
  const errorId = error ? `${triggerId}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  const selectedLabel = React.useMemo(() => {
    const activeValue = value ?? defaultValue;
    return options.find((o) => o.value === activeValue)?.label;
  }, [options, value, defaultValue]);

  return (
    <div className={cn('ds-primitive flex flex-col gap-1.5 min-w-0', wrapperClassName)}>
      {label && (
        <label
          id={labelId}
          htmlFor={triggerId}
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
      <UiSelect
        value={value}
        defaultValue={defaultValue}
        disabled={disabled}
        onValueChange={(next) => {
          if (typeof next === 'string') {
            onValueChange?.(next);
          }
        }}
      >
        <SelectTrigger
          id={triggerId}
          aria-labelledby={labelId}
          aria-label={!label ? ariaLabel : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'w-full min-h-[40px] h-auto rounded-[var(--radius-control)] border bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)]',
            'transition-[border-color,box-shadow,background-color] duration-[var(--motion-fast)] ease-[var(--ease-standard)]',
            'focus-visible:outline-none focus-visible:border-[var(--ds-navy)] focus-visible:shadow-[var(--focus-ring)]',
            'disabled:bg-[var(--ds-surface-subtle)] disabled:text-[var(--ds-text-muted)] disabled:cursor-not-allowed',
            error
              ? 'border-[var(--ds-danger-text)] focus-visible:border-[var(--ds-danger-text)] focus-visible:shadow-[var(--focus-ring-danger)]'
              : 'border-[var(--ds-border)] hover:border-[var(--ds-border-strong)]',
            className,
          )}
        >
          <SelectValue placeholder={placeholder}>{selectedLabel ?? placeholder}</SelectValue>
        </SelectTrigger>
        <SelectContent className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-1 shadow-[var(--shadow-panel)]">
          {options.map((option) => (
            <SelectItem
              key={option.value}
              value={option.value}
              disabled={option.disabled}
              className="min-h-[36px] rounded-[var(--radius-control)] px-2.5 py-1.5 text-[13px] text-[var(--ds-text)] data-[highlighted]:bg-[var(--ds-navy-tint)] data-[highlighted]:text-[var(--ds-navy)]"
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </UiSelect>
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
}
