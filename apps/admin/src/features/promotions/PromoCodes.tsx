import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, Tag } from 'lucide-react';
import type { PublishingOperationsAdapter } from '../../backend/publishingOperations';
import { Button, Status } from '@/design-system';

type Api = Pick<PublishingOperationsAdapter, 'listPromoCodes' | 'savePromoCode'>;
type Data = Awaited<ReturnType<Api['listPromoCodes']>>;
type Offer = Data['offers'][number];

const money = (paise: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);

const fieldClass =
  'mt-1 block h-10 w-full min-w-0 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#0F172A] focus:border-[#0A2A66] focus:outline-none';

function localTime(iso: string) {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function defaultExpiryLocal(): string {
  const d = new Date(Date.now() + 90 * 86_400_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function PromoCodes({ api }: { api: Api }) {
  const [data, setData] = useState<Data>();
  const [edit, setEdit] = useState<Offer | null>();
  const [kind, setKind] = useState<Offer['kind']>('percent');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  function open(offer: Offer | null) {
    setEdit(offer);
    setKind(offer?.kind ?? 'percent');
    setMessage('');
  }

  async function sync(input?: object) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    let saved = false;
    try {
      if (input) {
        await api.savePromoCode(input);
        saved = true;
      }
      setEdit(undefined);
      setData(await api.listPromoCodes());
      if (saved) setMessage('Promo code saved.');
    } catch (err) {
      const detail = err instanceof Error && err.message ? ` ${err.message}` : '';
      setMessage(
        saved
          ? 'Saved. Refresh to view latest list.'
          : input
            ? `Unable to save code.${detail || ' Check code format, value, and expiry.'}`
            : `Unable to load promo codes.${detail}`,
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void sync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = Number(form.get('value'));
    const maxUses = Number(form.get('maxUses'));
    const email = String(form.get('email')).trim();
    const planId = form.get('planId');
    void sync({
      action: edit ? 'edit' : 'create',
      revision: edit?.revision,
      code: String(form.get('code') || '').trim().toUpperCase(),
      email,
      planId,
      kind,
      value: kind === 'fixed' ? Math.round(value * 100) : value,
      maxUses,
      expiresAt: new Date(String(form.get('expiry'))).toISOString(),
    });
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
            <Tag className="size-4" />
          </span>
          <h2 className="text-sm font-semibold text-[#0F172A]">Promo Codes</h2>
          {data && (
            <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0A2A66] ring-1 ring-[#CBD5E1]">
              {data.offers.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            leadingIcon={<RefreshCw className="size-3.5" />}
            onClick={() => void sync()}
          >
            Refresh
          </Button>
          {data && (
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={busy}
              leadingIcon={<Plus className="size-3.5" />}
              onClick={() => open(null)}
            >
              New Code
            </Button>
          )}
        </div>
      </div>

      {message && (
        <div
          role="status"
          className="border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-2.5 text-xs font-semibold text-[#0A2A66]"
        >
          {message}
        </div>
      )}

      {data && edit !== undefined && (
        <form
          key={edit?.code ?? 'create'}
          onSubmit={submit}
          className="border-b border-[#DCE4EF] bg-[#F8FAFC] p-5"
        >
          <fieldset
            disabled={busy}
            className="grid min-w-0 gap-3.5 text-xs font-semibold text-[#334155] sm:grid-cols-2 lg:grid-cols-4"
          >
            <label>
              Code
              <input
                className={`${fieldClass} font-mono uppercase`}
                name="code"
                required
                minLength={3}
                maxLength={32}
                placeholder="WELCOME10"
                readOnly={Boolean(edit)}
                defaultValue={edit?.code}
                autoComplete="off"
              />
            </label>

            <label>
              Applicable Plan
              <select className={fieldClass} name="planId" defaultValue={edit?.planId ?? '*'}>
                <option value="*">All Plans</option>
                {data.plans.map((p) => (
                  <option key={p.planId} value={p.planId}>
                    {p.planName} ({money(p.basePricePaise)})
                  </option>
                ))}
              </select>
            </label>

            <label>
              Discount Type
              <select
                className={fieldClass}
                value={kind}
                onChange={(e) => setKind(e.target.value as Offer['kind'])}
              >
                <option value="percent">Percentage (%)</option>
                <option value="fixed">Flat Amount (₹)</option>
              </select>
            </label>

            <label>
              Value ({kind === 'percent' ? '%' : '₹'})
              <input
                className={fieldClass}
                name="value"
                type="number"
                required
                min={1}
                max={kind === 'percent' ? 100 : undefined}
                step={1}
                defaultValue={
                  edit ? (edit.kind === 'fixed' ? edit.value / 100 : edit.value) : 10
                }
              />
            </label>

            <label>
              Max Uses
              <input
                className={fieldClass}
                name="maxUses"
                type="number"
                required
                min={Math.max(1, edit?.uses ?? 1)}
                max={10000}
                defaultValue={edit?.maxUses ?? 50}
              />
            </label>

            <label>
              Expires On
              <input
                className={fieldClass}
                name="expiry"
                type="datetime-local"
                required
                defaultValue={edit ? localTime(edit.expiresAt) : defaultExpiryLocal()}
              />
            </label>

            <label>
              Author Email (Optional)
              <input
                className={fieldClass}
                name="email"
                type="email"
                maxLength={254}
                placeholder="All authors (leave blank)"
                autoComplete="off"
                defaultValue={edit?.email}
              />
            </label>

            <div className="flex items-end gap-2">
              <Button type="submit" size="sm" variant="primary" loading={busy}>
                {edit ? 'Save' : 'Create'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setEdit(undefined)}
              >
                Cancel
              </Button>
            </div>
          </fieldset>
        </form>
      )}

      {!data && busy ? (
        <div className="p-6 text-center text-xs text-[#64748B]">Loading promo codes…</div>
      ) : !data || data.offers.length === 0 ? (
        <div className="space-y-3 p-8 text-center text-xs text-[#64748B]">
          <p>No promo codes created yet.</p>
          {data && edit === undefined && (
            <Button
              type="button"
              size="sm"
              variant="primary"
              leadingIcon={<Plus className="size-3.5" />}
              onClick={() => open(null)}
            >
              Create Promo Code
            </Button>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-[#EEF2F6]">
          {data.offers.map((o) => {
            const expired = Date.parse(o.expiresAt) <= Date.now();
            const exhausted = o.uses >= o.maxUses;
            const statusLabel = !o.active
              ? 'Disabled'
              : exhausted
                ? 'Used Up'
                : expired
                  ? 'Expired'
                  : 'Active';
            const planLabel =
              data.plans.find((p) => p.planId === o.planId)?.planName ??
              (o.planId === '*' ? 'All Plans' : o.planId);

            return (
              <li
                key={o.code}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs hover:bg-[#FAFBFD]"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-[#EEF3FB] px-2.5 py-1 font-mono text-sm font-bold text-[#0A2A66]">
                      {o.code}
                    </span>
                    <strong className="text-sm text-[#166534]">
                      {o.kind === 'percent' ? `${o.value}% OFF` : `${money(o.value)} OFF`}
                    </strong>
                    <Status
                      tone={statusLabel === 'Active' ? 'success' : 'neutral'}
                      label={statusLabel}
                    />
                  </div>
                  <p className="text-[#64748B] tabular-nums">
                    {planLabel} · {o.uses}/{o.maxUses} used · Expires{' '}
                    {new Date(o.expiresAt).toLocaleDateString('en-IN')}
                    {o.email ? ` · ${o.email}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => open(o)}
                  >
                    Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void sync({
                        action: 'toggle',
                        code: o.code,
                        revision: o.revision,
                        active: !o.active,
                      })
                    }
                  >
                    {o.active ? 'Disable' : 'Enable'}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
