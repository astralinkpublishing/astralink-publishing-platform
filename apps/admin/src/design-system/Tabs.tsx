import * as React from 'react';
import {
  Tabs as UiTabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

export interface TabItem {
  value: string;
  label: string;
  count?: number;
  disabled?: boolean;
  content: React.ReactNode;
}

export interface TabsProps {
  items: TabItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  variant?: 'segmented' | 'underline';
  className?: string;
  listClassName?: string;
  contentClassName?: string;
}

export function Tabs({
  items,
  value,
  defaultValue,
  onValueChange,
  variant = 'segmented',
  className,
  listClassName,
  contentClassName,
}: TabsProps) {
  const initialValue = defaultValue ?? items[0]?.value;

  return (
    <UiTabs
      value={value}
      defaultValue={value === undefined ? initialValue : undefined}
      onValueChange={(next) => {
        if (typeof next === 'string') {
          onValueChange?.(next);
        }
      }}
      className={cn('ds-primitive flex flex-col gap-4 min-w-0', className)}
    >
      <TabsList
        variant={variant === 'underline' ? 'line' : 'default'}
        className={cn(
          'max-w-full overflow-x-auto',
          variant === 'segmented'
            ? 'h-auto rounded-[10px] border border-[var(--ds-border-subtle)] bg-[var(--ds-canvas)] p-1 gap-1'
            : 'h-auto w-full justify-start rounded-none border-b border-[var(--ds-border)] bg-transparent p-0 gap-5',
          listClassName,
        )}
      >
        {items.map((item) => (
          <TabsTrigger
            key={item.value}
            value={item.value}
            disabled={item.disabled}
            className={cn(
              'ds-focusable whitespace-nowrap shrink-0 text-[13px] font-semibold transition-[color,background-color,box-shadow] duration-[var(--motion-fast)] ease-[var(--ease-standard)]',
              variant === 'segmented'
                ? 'min-h-[34px] rounded-[var(--radius-control)] px-3 py-1.5 text-[var(--ds-slate)] hover:text-[var(--ds-navy)] data-active:bg-[var(--ds-surface)] data-active:text-[var(--ds-navy)] data-active:shadow-[var(--shadow-xs)]'
                : 'min-h-[40px] rounded-none px-0.5 py-2.5 text-[var(--ds-slate)] hover:text-[var(--ds-navy)] data-active:text-[var(--ds-navy)] after:bg-[var(--ds-navy)] group-data-horizontal/tabs:after:bottom-0',
            )}
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span className="ml-1.5 text-[11px] font-medium tabular-nums text-[var(--ds-text-muted)]">
                {item.count}
              </span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>

      {items.map((item) => (
        <TabsContent
          key={item.value}
          value={item.value}
          className={cn('min-w-0 outline-none', contentClassName)}
        >
          {item.content}
        </TabsContent>
      ))}
    </UiTabs>
  );
}
