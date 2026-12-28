import type { ReactNode } from 'react';
import { Check, LockKeyhole } from 'lucide-react';

type Step = 'plan' | 'agreement' | 'payment' | 'project';
const steps = [
  ['plan', 'Publishing plan'],
  ['agreement', 'Agreement'],
  ['payment', 'Payment'],
  ['project', 'Book project'],
] as const;

// The current screen is not evidence of payment, execution or project access.
export function PublishingTracker({ current, detail, plan, signed, settled, download, published }: {
  current: Step;
  detail?: string;
  plan?: string;
  signed?: boolean;
  settled?: boolean;
  download?: ReactNode;
  published?: boolean;
}) {
  const completed = { plan: Boolean(plan), agreement: signed, payment: settled, project: published };
  return (
    <ol aria-label="Publishing progress" style={{fontFamily:'"DM Sans", system-ui, sans-serif'}}
      className="my-4 rounded-2xl border border-[#E3E6EE] bg-white p-2 text-sm">
      {steps.map(([id, label], index) => {
        const active = current === id;
        const done = completed[id];
        const upcoming = index > steps.findIndex(([key]) => key === current) && !done;
        const status = active && detail ? detail : id === 'plan' ? plan :
          done ? (id === 'agreement' ? 'Signed' : id === 'payment' ? 'Paid' : 'Published') : undefined;
        return (
          <li key={id} aria-current={active ? 'step' : undefined}
            className={'relative flex min-h-11 flex-wrap items-center gap-x-3 rounded-xl px-3 py-2 ' +
              (active ? 'bg-[#F1F4FA] text-[#14213D]' : upcoming ? 'text-[#657187]' : 'text-[#344259]')}>
            {index < 3 && <span aria-hidden="true" className="absolute bottom-[-10px] left-[23px] top-7 w-px bg-[#DDE3EC]" />}
            <span className={'relative grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ' +
              (done ? 'bg-[#DCF7EB] text-[#116344]' : active ? 'bg-[#14213D] text-white' : 'bg-[#EFF2F7] text-[#526075]')}>
              {done ? <Check size={14} aria-label="Complete" /> : upcoming ? <LockKeyhole size={12} aria-label="Upcoming" /> : index + 1}
            </span>
            <span className={active ? 'font-semibold' : 'font-medium'}>{label}</span>
            {status && <span className="ml-auto max-w-full break-words text-xs font-medium">{status}</span>}
            {id === 'agreement' && signed && download}
          </li>
        );
      })}
    </ol>
  );
}
