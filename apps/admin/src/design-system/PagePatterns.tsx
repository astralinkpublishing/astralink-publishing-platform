import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Five standardized AUDS Master Page Patterns:
 * 1. DirectoryPattern — filter toolbar + count/controls + clean data list/table.
 * 2. RecordWorkspacePattern — record header, indicators, progress, tabbed body.
 * 3. DocumentWorkspacePattern — focused viewer/reader with structured side/bottom actions.
 * 4. DashboardPattern — restrained summary KPI strip + prioritized work queue.
 * 5. FormGroupPattern — clean stacked field grouping with aligned action bar.
 */

export function DirectoryPattern({
  toolbar,
  children,
  className,
}: {
  toolbar?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('ds-primitive grid gap-5 min-w-0', className)}>
      {toolbar && (
        <div className="flex flex-wrap items-center justify-between gap-3">{toolbar}</div>
      )}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function RecordWorkspacePattern({
  header,
  progress,
  navigation,
  children,
  footer,
  className,
}: {
  header: React.ReactNode;
  progress?: React.ReactNode;
  navigation?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('ds-primitive grid gap-6 min-w-0', className)}>
      <div className="min-w-0">{header}</div>
      {progress && <div className="min-w-0">{progress}</div>}
      {navigation && <div className="min-w-0">{navigation}</div>}
      <div className="min-w-0">{children}</div>
      {footer && <div className="min-w-0">{footer}</div>}
    </div>
  );
}

export function DocumentWorkspacePattern({
  document,
  sidebar,
  className,
}: {
  document: React.ReactNode;
  sidebar: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'ds-primitive grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] items-start min-w-0',
        className,
      )}
    >
      <div className="min-w-0 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 sm:p-6">
        {document}
      </div>
      <aside className="min-w-0 grid gap-4 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5">
        {sidebar}
      </aside>
    </div>
  );
}

export function DashboardPattern({
  summary,
  primary,
  secondary,
  className,
}: {
  summary: React.ReactNode;
  primary: React.ReactNode;
  secondary?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('ds-primitive grid gap-6 min-w-0', className)}>
      <div className="min-w-0">{summary}</div>
      <div className="min-w-0">{primary}</div>
      {secondary && <div className="min-w-0">{secondary}</div>}
    </div>
  );
}

export function FormGroupPattern({
  title,
  children,
  actions,
  className,
}: {
  title?: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'ds-primitive grid gap-5 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 sm:p-6 min-w-0',
        className,
      )}
    >
      {title && (
        <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--ds-text)]">
          {title}
        </h3>
      )}
      <div className="grid gap-4">{children}</div>
      {actions && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--ds-border-subtle)] pt-4">
          {actions}
        </div>
      )}
    </div>
  );
}
