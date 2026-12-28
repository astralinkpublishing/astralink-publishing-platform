import type { AgreementProgress } from '../../features/agreements/canonicalRequestClient';

const milestones = ['Submitted', 'Sign Agreement', 'Signed'] as const;

// Map canonical 6-stage backend progress onto 3 clear author-facing steps.
const positions: Record<AgreementProgress['milestone'], number> = {
  submitted: 0,
  review: 0,
  approved: 1,
  signing: 1,
  verification_required: 1,
  signed: 2,
  closed: -1,
};

export function AgreementMilestones({ progress, status }: { progress?: AgreementProgress; status: string }) {
  const current = progress
    ? positions[progress.milestone]
    : status === 'received' || status === 'preparing' || status === 'changes_requested'
      ? 0
      : status === 'ready' || status === 'invitation_required' || status === 'completed'
        ? 1
        : -1;

  if (current < 0) return <p role="status" className="text-sm text-[#53647C]">Request closed</p>;

  const verified = progress?.executionVerified === true;

  return (
    <div className="space-y-2.5" aria-label="Agreement progress">
      <ol className="grid grid-cols-3 gap-2 text-center text-[11.5px] sm:text-[12.5px]">
        {milestones.map((label, i) => {
          const isComplete = i < current || (i === 2 && verified);
          const isCurrent = i === current && !isComplete;
          return (
            <li key={label} aria-current={isCurrent ? 'step' : undefined} className="relative min-w-0 space-y-1.5">
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={
                    'absolute right-1/2 top-3 h-[2px] w-full ' +
                    (i <= current ? 'bg-[#0A2A66]' : 'bg-[#E2E6EC]')
                  }
                />
              )}
              <span
                className={
                  'relative z-10 mx-auto grid size-6 place-items-center rounded-full border text-[11px] font-semibold transition-colors ' +
                  (isComplete
                    ? 'border-[#0A2A66] bg-[#0A2A66] text-white'
                    : isCurrent
                      ? 'border-[#CE6C2F] bg-white text-[#0A2A66] ring-4 ring-[#CE6C2F]/15'
                      : 'border-[#DCE5F2] bg-white text-[#64748B]')
                }
              >
                {isComplete ? <span aria-label="Complete">✓</span> : i + 1}
              </span>
              <span
                className={
                  'block truncate font-medium ' +
                  (isComplete ? 'text-[#0A2A66]' : isCurrent ? 'text-[#0F172A] font-semibold' : 'text-[#64748B]')
                }
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
      {progress?.awaitingParty && (
        <p role="status" className="text-center text-xs text-[#53647C]">
          {progress.awaitingParty === 'publisher' ? 'Awaiting Astralink signature' : 'Awaiting your signature'}
        </p>
      )}
      {(progress?.milestone === 'verification_required' || (!progress && status === 'completed')) && (
        <p role="status" className="text-center text-xs text-[#53647C]">
          Agreement execution verification is not available here. Refresh or open My Agreement.
        </p>
      )}
    </div>
  );
}
