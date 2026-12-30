import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface AdminModuleHeaderProps {
  title: string;
  subtitle?: string;
  icon: ReactNode;
  actions?: ReactNode;
}

export function AdminModuleHeader({
  title,
  subtitle,
  icon,
  actions,
}: AdminModuleHeaderProps) {
  return (
    <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E5ECF6] pb-3.5">
      <div className="flex min-w-0 items-center gap-3.5">
        <span
          aria-hidden="true"
          className="grid size-11 shrink-0 place-items-center rounded-2xl border border-[#DCE4EF] bg-gradient-to-br from-[#EEF3FB] via-[#F6F9FE] to-white text-[#0A2A66] shadow-[0_2px_8px_-3px_rgba(10,42,102,0.14)]"
        >
          {icon}
        </span>
        <div className="min-w-0">
          <h1 className="truncate text-[22px] font-bold tracking-[-0.025em] text-[#0F172A] sm:text-[24px]">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-0.5 truncate text-[13px] text-[#64748B]">{subtitle}</p>
          )}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export interface AdminStripTab {
  id: string;
  label: string;
  count?: number;
  active: boolean;
  onSelect: () => void;
}

export interface AdminModuleStripProps {
  ariaLabel: string;
  tabs: readonly AdminStripTab[];
  actions?: ReactNode;
}

export function AdminModuleStrip({
  ariaLabel,
  tabs,
  actions,
}: AdminModuleStripProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#DCE4EF] bg-[#F1F5F9] p-1.5">
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex flex-wrap items-center gap-1.5"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={tab.active}
            onClick={tab.onSelect}
            className={cn(
              'inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition cursor-pointer',
              tab.active
                ? 'bg-[#0A2A66] text-white shadow-xs'
                : 'text-[#334155] hover:bg-white',
            )}
          >
            <span>{tab.label}</span>
            {typeof tab.count === 'number' && (
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-xs tabular-nums',
                  tab.active
                    ? 'bg-white/20 text-white'
                    : 'bg-[#E2E8F0] text-[#475569]',
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
