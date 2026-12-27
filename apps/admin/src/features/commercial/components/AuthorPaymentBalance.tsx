import { nextInstallment } from '../../../../../main/src/lib/nextInstallment';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const format = (value: number | null) => value === null ? 'Not available' : currency.format(value / 100);

export default function AuthorPaymentBalance({ agreed, received, outstanding, installments, test = false }: {
  agreed: number;
  received: number | null;
  outstanding: number | null;
  installments?: unknown;
  test?: boolean;
}) {
  const showProgress = Number.isFinite(agreed) && agreed > 0 && received !== null && outstanding !== null && Number.isFinite(received) && Number.isFinite(outstanding) && received >= 0 && outstanding >= 0 && received + outstanding === agreed;
  const due = !test && showProgress ? nextInstallment(installments, outstanding!) : undefined;
  return (
    <dl className="space-y-3 rounded-xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-4 tabular-nums sm:p-5">
      <div>
        <dt className="text-sm text-[var(--ds-slate)]">{test ? 'Test amount due' : 'Outstanding balance'}</dt>
        <dd className="mt-1 break-words text-[32px] font-semibold tracking-tight text-[var(--ds-navy)]">{format(outstanding)}</dd>
        {due && <dd className="mt-2 text-sm font-medium">Next payment · {format(due.amountPaise)} due {due.date}</dd>}
      </div>
      {showProgress&&<div role="img" aria-label={`${test?'Test payment':'Confirmed payments'}: ${format(received)}; balance: ${format(outstanding)}`} className="flex h-2 overflow-hidden rounded-full bg-[var(--ds-border-subtle)]"><span className="bg-[#0A2A66]" style={{width:`${(received??0)/agreed*100}%`}}/><span className="flex-1 bg-[#E6B38F]"/></div>}
      <div className="grid grid-cols-2 gap-3 border-t border-[var(--ds-border-subtle)] pt-3 text-sm">
        <div>
          <dt className="text-[var(--ds-slate)]">{test ? 'Test total' : 'Total publishing cost'}</dt>
          <dd className="mt-1 font-semibold">{format(agreed)}</dd>
        </div>
        <div>
          <dt className="text-[var(--ds-slate)]">{test ? 'Test paid' : 'Already paid'}</dt>
          <dd className="mt-1 font-semibold">{format(received)}</dd>
        </div>
      </div>
    </dl>
  );
}
