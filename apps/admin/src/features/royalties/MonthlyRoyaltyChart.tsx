import { useState } from 'react';
import { money } from '../../domain/workspace';
import type { MonthlyRoyaltyPoint } from './royaltyModel';

interface MonthlyRoyaltyChartProps {
  series: MonthlyRoyaltyPoint[];
  emptyMessage?: string;
}

/**
 * Quiet, responsive monthly royalty earnings chart using Astralink brand tokens:
 * - Astralink Navy (#0A2A66) for Paid royalty
 * - Signature Copper (#CE6C2F) for Pending royalty
 */
export default function MonthlyRoyaltyChart({
  series,
  emptyMessage = 'Monthly royalty earnings will appear here once statements are recorded.',
}: MonthlyRoyaltyChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div className="flex min-h-[200px] items-center justify-center rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-6 py-10 text-center">
        <p className="max-w-sm text-[13px] text-[var(--ds-text-muted)]">{emptyMessage}</p>
      </div>
    );
  }

  const visible = series.slice(-12);
  const maxEarned = Math.max(1, ...visible.map((p) => p.earned));
  const selectedPoint =
    activeIndex !== null && visible[activeIndex]
      ? visible[activeIndex]
      : visible[visible.length - 1];

  return (
    <div className="space-y-4">
      {/* Legend + Active Month Readout */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ds-border-subtle)] pb-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-[var(--ds-slate)]">
          <span className="inline-flex items-center gap-2">
            <span
              className="inline-block h-2.5 w-2.5 rounded-[3px] bg-[#0A2A66]"
              aria-hidden="true"
            />
            Paid royalty
          </span>
          <span className="inline-flex items-center gap-2">
            <span
              className="inline-block h-2.5 w-2.5 rounded-[3px] bg-[#CE6C2F]"
              aria-hidden="true"
            />
            Pending royalty
          </span>
        </div>

        {selectedPoint && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] tabular-nums text-[var(--ds-slate)]">
            <strong className="font-semibold text-[var(--ds-text)]">
              {selectedPoint.label}
            </strong>
            <span aria-hidden="true">·</span>
            <span>{selectedPoint.units} copies</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[var(--ds-navy)]">
              {money(selectedPoint.earned)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-[var(--ds-text-muted)]">
              Paid {money(selectedPoint.paid)} / Pending {money(selectedPoint.pending)}
            </span>
          </div>
        )}
      </div>

      {/* Responsive Bar Graph */}
      <div
        className="w-full overflow-x-auto pb-1"
        role="img"
        aria-label={`Monthly royalty earnings graph covering ${visible.length} months`}
      >
        <div
          className="grid min-w-[320px] items-end gap-2.5 pt-4"
          style={{
            gridTemplateColumns: `repeat(${visible.length}, minmax(44px, 1fr))`,
          }}
        >
          {visible.map((point, idx) => {
            const totalPct = Math.max(4, Math.round((point.earned / maxEarned) * 100));
            const paidShare = point.earned > 0 ? (point.paid / point.earned) * 100 : 0;
            const pendingShare = point.earned > 0 ? (point.pending / point.earned) * 100 : 0;
            const isSelected = selectedPoint?.period === point.period;

            return (
              <button
                key={point.period}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onFocus={() => setActiveIndex(idx)}
                onClick={() => setActiveIndex(idx)}
                className="group flex flex-col items-center gap-2 rounded-[var(--radius-control)] px-1 py-1.5 text-center transition-colors hover:bg-[var(--ds-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)]"
                aria-label={`${point.label}: ${money(point.earned)} total (${money(point.paid)} paid, ${money(point.pending)} pending), ${point.units} copies`}
              >
                <span className="text-[11px] font-medium tabular-nums text-[var(--ds-text-muted)] group-hover:text-[var(--ds-text)]">
                  {point.earned >= 100000
                    ? `₹${(point.earned / 100000).toFixed(1)}k`
                    : `₹${Math.round(point.earned / 100)}`}
                </span>

                <div className="flex h-[150px] w-full max-w-[38px] items-end rounded-[4px] bg-[var(--ds-surface-subtle)] p-0.5">
                  <div
                    className={`flex w-full flex-col justify-end overflow-hidden rounded-[3px] transition-opacity ${
                      isSelected ? 'opacity-100 ring-1 ring-[#0A2A66]/30' : 'opacity-90 group-hover:opacity-100'
                    }`}
                    style={{ height: `${totalPct}%` }}
                  >
                    {pendingShare > 0 && (
                      <div
                        className="w-full bg-[#CE6C2F]"
                        style={{ height: `${pendingShare}%`, minHeight: point.pending > 0 ? 4 : 0 }}
                      />
                    )}
                    {paidShare > 0 && (
                      <div
                        className="w-full bg-[#0A2A66]"
                        style={{ height: `${paidShare}%`, minHeight: point.paid > 0 ? 4 : 0 }}
                      />
                    )}
                  </div>
                </div>

                <span
                  className={`text-[11px] whitespace-nowrap tabular-nums ${
                    isSelected
                      ? 'font-semibold text-[var(--ds-text)]'
                      : 'text-[var(--ds-text-muted)]'
                  }`}
                >
                  {point.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
