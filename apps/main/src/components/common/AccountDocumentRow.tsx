import type { ReactNode } from 'react';

export function AccountDocumentRow({ icon, title, detail, actions }: {
  icon: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--ds-surface-subtle,#F5F8FC)] text-[var(--ds-navy,#0A2A66)]"
        >
          {icon}
        </span>
        <div className="min-w-0 break-words">
          <div className="text-sm font-semibold text-[#0A2A66]">{title}</div>
          {detail && <div className="mt-0.5 text-xs leading-relaxed text-[#53647C]">{detail}</div>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:shrink-0">{actions}</div>
    </li>
  );
}

/** Keep a failed or pending document read distinct from a verified empty list. */
export function accountDocumentReadState(
  filter: 'all' | 'invoice' | 'agreement',
  ordersLoading: boolean,
  ordersUnavailable: boolean,
  agreementState: 'loading' | 'ready' | 'unavailable',
) {
  return {
    loading: (filter !== 'agreement' && ordersLoading) || (filter !== 'invoice' && agreementState === 'loading'),
    invoiceUnavailable: filter !== 'agreement' && ordersUnavailable,
    agreementUnavailable: filter !== 'invoice' && agreementState === 'unavailable',
  };
}
