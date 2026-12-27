import {
  AlertTriangle,
  Check,
  ChevronDown,
  Circle,
  CircleDot,
  MinusCircle,
} from 'lucide-react';
import {
  resolveStepStatus,
  stepStatusLabels,
  workflowProgress,
} from '../projects/publishingJourney';
import type { JourneyMilestone, JourneyStepStatus } from '../projects/publishingJourney';
import WorkflowBattery from './WorkflowBattery';

function StepStatusIcon({ status }: { status: JourneyStepStatus }) {
  if (status === 'completed') {
    return <Check size={15} className="text-[var(--ds-success-text)]" aria-hidden="true" />;
  }
  if (status === 'blocked') {
    return <AlertTriangle size={14} className="text-[var(--ds-danger-text)]" aria-hidden="true" />;
  }
  if (status === 'current') {
    return <CircleDot size={14} className="text-[var(--ds-navy)]" aria-hidden="true" />;
  }
  if (status === 'not_applicable') {
    return <MinusCircle size={14} className="text-[var(--ds-text-muted)]" aria-hidden="true" />;
  }
  return <Circle size={13} className="text-[var(--ds-slate)]" aria-hidden="true" />;
}

function milestoneStatus(milestone: JourneyMilestone): JourneyStepStatus {
  const progress = workflowProgress(milestone.steps);
  if (progress.total === 0) return 'not_applicable';
  if (progress.blocked > 0) return 'blocked';
  if (progress.completed === progress.total) return 'completed';
  if (progress.current > 0) return 'current';
  return 'upcoming';
}

export default function AuthorProcessStrip({
  milestones,
  label,
  presentation = 'cards',
}: {
  milestones: JourneyMilestone[];
  label: string;
  presentation?: 'cards' | 'timeline';
}) {
  const allSteps = milestones.flatMap((milestone) => milestone.steps);
  const total = workflowProgress(allSteps);
  const activeMilestone =
    milestones.find((m) => {
      const st = milestoneStatus(m);
      return st === 'blocked' || st === 'current' || st === 'upcoming';
    }) ?? milestones.at(-1);

  return (
    <section className={presentation === "timeline" ? "workflow-strip workflow-strip--timeline" : "workflow-strip"} aria-label={label}>
      <header className="workflow-heading">
        <div>
          <h3>{label}</h3>
          {activeMilestone && (
            <p className="mt-0.5 text-[12px] text-[var(--ds-text-muted)]">
              Current milestone:{' '}
              <strong className="font-semibold text-[var(--ds-text)]">
                {activeMilestone.label}
              </strong>
              {' · '}
              {stepStatusLabels[milestoneStatus(activeMilestone)]}
            </p>
          )}
        </div>
        <span className="tabular-nums">
          {total.total === 0
            ? 'No required tasks · 0%'
            : `${total.completed} of ${total.total} required · ${total.percent}%`}
          {total.blocked > 0 ? ` · ${total.blocked} blocked` : ''}
          {total.notApplicable > 0 ? ` · ${total.notApplicable} N/A` : ''}
        </span>
      </header>

      <div className="workflow-steps">
        {milestones.map((milestone) => {
          const progress = workflowProgress(milestone.steps);
          const status = milestoneStatus(milestone);
          return (
            <details
              key={milestone.id}
              className="workflow-milestone"
              data-status={status}
            >
              <summary>
                <span className="workflow-card-heading">
                  <strong>{milestone.label}</strong>
                  <ChevronDown size={16} aria-hidden="true" />
                </span>
                <WorkflowBattery
                  presentation={presentation === 'timeline' ? 'line' : 'battery'}
                  label={milestone.label + ' progress'}
                  percent={progress.percent}
                  completed={progress.completed}
                  total={progress.total}
                  blocked={progress.blocked}
                  statusLabel={stepStatusLabels[status]}
                />
                <small className="workflow-card-count tabular-nums">
                  <span>{stepStatusLabels[status]}</span>
                  {' · '}
                  {progress.total === 0
                    ? '0 required'
                    : `${progress.completed} of ${progress.total} recorded`}
                  {progress.blocked > 0 ? ` · ${progress.blocked} blocked` : ''}
                </small>
              </summary>
              <ul className="workflow-details">
                {milestone.steps.map((step) => {
                  const st = resolveStepStatus(step);
                  return (
                    <li key={step.id} data-status={st}>
                      <a href={step.href}>
                        <StepStatusIcon status={st} />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-[var(--ds-text)]">
                            {step.label}
                          </span>
                          <small className="text-[var(--ds-text-muted)]">
                            <strong
                              className={
                                st === 'blocked'
                                  ? 'text-[var(--ds-danger-text)]'
                                  : st === 'completed'
                                    ? 'text-[var(--ds-success-text)]'
                                    : st === 'current'
                                      ? 'text-[var(--ds-navy)]'
                                      : 'text-[var(--ds-text-muted)]'
                              }
                            >
                              {stepStatusLabels[st]}
                            </strong>
                            {step.blockerReason
                              ? ` · ${step.blockerReason}`
                              : step.detail
                                ? ` · ${step.detail}`
                                : ''}
                          </small>
                          {step.evidence && (
                            <small className="mt-0.5 block font-mono text-[11px] text-[var(--ds-slate)]">
                              Evidence: {step.evidence}
                            </small>
                          )}
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </details>
          );
        })}
      </div>
    </section>
  );
}
