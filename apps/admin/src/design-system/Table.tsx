import * as React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import {
  Table as UiTable,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { Button } from './Button';
import { EmptyState } from './EmptyState';

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  numeric?: boolean;
  className?: string;
  render: (row: T) => React.ReactNode;
}

export interface TableProps<T> {
  columns: TableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  caption?: string;
  loading?: boolean;
  loadingRows?: number;
  error?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  selectedRowKey?: string;
  onRowClick?: (row: T) => void;
  className?: string;
}

export function Table<T>({
  columns,
  rows,
  rowKey,
  caption,
  loading = false,
  loadingRows = 4,
  error,
  onRetry,
  emptyTitle = 'No records yet',
  emptyDescription = 'Matching records will appear here once available.',
  emptyAction,
  selectedRowKey,
  onRowClick,
  className,
}: TableProps<T>) {
  if (error) {
    return (
      <div
        role="alert"
        className={cn(
          'ds-primitive flex flex-col items-start justify-between gap-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] p-4 sm:flex-row sm:items-center',
          className,
        )}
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
            Try again
          </Button>
        )}
      </div>
    );
  }

  if (!loading && rows.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
        className={className}
      />
    );
  }

  return (
    <div
      className={cn(
        'ds-primitive ds-scroll-thin w-full overflow-x-auto overscroll-x-contain rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)]',
        className,
      )}
    >
      <UiTable className="w-full min-w-[520px] border-collapse text-left text-[13px]">
        {caption && <caption className="sr-only">{caption}</caption>}
        <TableHeader>
          <TableRow className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] hover:bg-[var(--ds-surface-subtle)]">
            {columns.map((col) => (
              <TableHead
                key={col.key}
                className={cn(
                  'h-10 px-4 text-[11px] font-semibold tracking-[0.02em] text-[var(--ds-text-muted)] whitespace-nowrap',
                  (col.align === 'right' || col.numeric) && 'text-right',
                  col.className,
                )}
              >
                {col.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading
            ? Array.from({ length: loadingRows }).map((_, rowIdx) => (
                <TableRow
                  key={`skeleton-${rowIdx}`}
                  className="border-t border-[var(--ds-border-subtle)] hover:bg-transparent"
                  aria-busy="true"
                >
                  {columns.map((col) => (
                    <TableCell key={col.key} className="px-4 py-3">
                      <div className="ds-skeleton h-4 w-3/4" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            : rows.map((row) => {
                const key = rowKey(row);
                const isSelected = Boolean(selectedRowKey && key === selectedRowKey);
                return (
                <TableRow
                  key={key}
                  aria-selected={isSelected || undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn(
                    'border-t border-[var(--ds-border-subtle)] text-[var(--ds-text)] transition-colors duration-[var(--motion-fast)]',
                    isSelected
                      ? 'bg-[var(--ds-navy-tint)]/55 hover:bg-[var(--ds-navy-tint)]/75'
                      : 'hover:bg-[var(--ds-surface-hover)]',
                    onRowClick && 'cursor-pointer',
                  )}
                >
                  {columns.map((col) => (
                    <TableCell
                      key={col.key}
                      className={cn(
                        'px-4 py-3 align-middle whitespace-normal',
                        (col.align === 'right' || col.numeric) && 'text-right',
                        col.numeric && 'tabular-nums font-medium whitespace-nowrap',
                        col.className,
                      )}
                    >
                      {col.render(row)}
                    </TableCell>
                  ))}
                </TableRow>
                );
              })}
        </TableBody>
      </UiTable>
    </div>
  );
}
