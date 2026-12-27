import { cn } from '@/lib/utils';

export type BatteryTone = 'default' | 'complete' | 'blocked' | 'empty';

type Props = {
  label: string;
  percent: number;
  compact?: boolean;
  completed?: number;
  total?: number;
  blocked?: number;
  statusLabel?: string;
  tone?: BatteryTone;
  className?: string;
  presentation?: 'battery' | 'line';
};

export default function WorkflowBattery({
  label,
  percent,
  compact = false,
  completed,
  total,
  blocked = 0,
  statusLabel,
  tone,
  className,
  presentation = 'battery',
}: Props) {
  const safePercent = Math.max(0, Math.min(100, Math.round(Number.isFinite(percent) ? percent : 0)));
  const resolvedTone: BatteryTone =
    tone ??
    (total === 0
      ? 'empty'
      : blocked > 0
        ? 'blocked'
        : safePercent === 100
          ? 'complete'
          : 'default');

  const valueTextParts = [`${safePercent}% complete`];
  if (typeof completed === 'number' && typeof total === 'number') {
    valueTextParts.push(`${completed} of ${total} required`);
  }
  if (blocked > 0) {
    valueTextParts.push(`${blocked} blocked`);
  }
  if (statusLabel) {
    valueTextParts.push(statusLabel);
  }

  if (presentation === 'line') {
    return (
      <span className={cn('workflow-progress-line', compact && 'workflow-progress-line--compact', className)} data-tone={resolvedTone}
        role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={safePercent} aria-valuetext={valueTextParts.join(' · ')}>
        <span className="workflow-progress-line__track" aria-hidden="true"><span className="workflow-progress-line__fill" style={{width: `${safePercent}%`}} /></span>
        <strong className="tabular-nums">{safePercent}%</strong>
      </span>
    );
  }
  return (
    <span
      className={cn(
        'workflow-battery',
        compact && 'workflow-battery--compact',
        className,
      )}
      data-full={safePercent === 100}
      data-tone={resolvedTone}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={safePercent}
      aria-valuetext={valueTextParts.join(' · ')}
    >
      <span className="workflow-battery__case">
        <span
          className="workflow-battery__fill"
          aria-hidden="true"
          style={{ width: `${safePercent}%` }}
        />
        <strong className="tabular-nums">{safePercent}%</strong>
      </span>
      {!compact && statusLabel && (
        <span className="sr-only"> — {statusLabel}</span>
      )}
    </span>
  );
}
