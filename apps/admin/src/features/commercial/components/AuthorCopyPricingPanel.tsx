import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Input, Section, Select, Status } from '../../../design-system';
import { remainingComplimentaryCopies, upsertAuthorCopyPricing } from '../commercialStore';
import type { AuthorCopyPricingRule, BulkPriceTier, CommercialState } from '../types';

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export interface AuthorCopyPricingPanelProps {
  projectId: string;
  bookId: string;
  authorId: string;
  editions: { id: string; format: 'paperback' | 'hardcover'; label: string }[];
  commercial: CommercialState;
  onCommercialChange: (next: CommercialState) => void;
  defaultActor?: string;
  previewMode?: boolean;
}

export default function AuthorCopyPricingPanel({
  projectId,
  bookId,
  authorId,
  editions,
  commercial,
  onCommercialChange,
  defaultActor = 'Rohan Kulkarni',
  previewMode = true,
}: AuthorCopyPricingPanelProps) {
  const runtimeMode = previewMode ? 'preview' : 'connected';
  const isReadOnly = !previewMode;
  const projectRules = commercial.copyPricing.filter((r) => r.projectId === projectId);
  const defaultEditionId = editions[0]?.id ?? projectRules[0]?.editionId ?? `${projectId}-E01`;
  const [editionId, setEditionId] = useState(defaultEditionId);

  const activeRule: AuthorCopyPricingRule | null =
    projectRules.find((r) => r.editionId === editionId) ?? null;

  const [syncedKey, setSyncedKey] = useState('');
  const [format, setFormat] = useState<'paperback' | 'hardcover'>('paperback');
  const [retailMrp, setRetailMrp] = useState('399');
  const [authorPrice, setAuthorPrice] = useState('145');
  const [overridePrice, setOverridePrice] = useState('');
  const [minQty, setMinQty] = useState('5');
  const [bulkTiersText, setBulkTiersText] = useState('25:130\n50:118');
  const [complimentaryIncluded, setComplimentaryIncluded] = useState('10');
  const [validFrom, setValidFrom] = useState('2026-12-01');
  const [validTo, setValidTo] = useState('2027-12-01');
  const [stockAvailable, setStockAvailable] = useState('25');
  const [podAvailable, setPodAvailable] = useState(true);
  const [shippingPolicy, setShippingPolicy] = useState('Actual courier charges');
  const [taxPercent, setTaxPercent] = useState('0');
  const [medusaVariantId, setMedusaVariantId] = useState('');
  const [revisionNote, setRevisionNote] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const keyNow = `${editionId}:${activeRule?.id ?? 'new'}:${activeRule?.revision ?? 0}:${activeRule?.revisions.length ?? 0}`;
  if (keyNow !== syncedKey) {
    setSyncedKey(keyNow);
    const ed = editions.find((e) => e.id === editionId);
    setFormat(activeRule?.format ?? ed?.format ?? 'paperback');
    setRetailMrp(String(activeRule?.retailMrpInr ?? 399));
    setAuthorPrice(String(activeRule?.authorUnitPriceInr ?? 145));
    setOverridePrice(activeRule?.authorOverridePriceInr != null ? String(activeRule.authorOverridePriceInr) : '');
    setMinQty(String(activeRule?.minOrderQty ?? 5));
    setBulkTiersText(
      activeRule ? activeRule.bulkTiers.map((t) => `${t.minQty}:${t.unitPriceInr}`).join('\n') : '25:130\n50:118',
    );
    setComplimentaryIncluded(String(activeRule?.complimentaryIncluded ?? 10));
    setValidFrom(activeRule?.validFrom ?? '2026-12-01');
    setValidTo(activeRule?.validTo ?? '2027-12-01');
    setStockAvailable(String(activeRule?.stockAvailable ?? 25));
    setPodAvailable(activeRule?.podAvailable ?? true);
    setShippingPolicy(activeRule?.shippingPolicy ?? 'Actual courier charges');
    setTaxPercent(String(activeRule?.taxPercent ?? 0));
    setMedusaVariantId(activeRule?.medusaVariantId ?? '');
    setRevisionNote('');
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const bulkTiers: BulkPriceTier[] = bulkTiersText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => {
          const parts = l.split(':').map((s) => s.trim());
          if (parts.length !== 2) {
            throw new Error(`Invalid bulk tier "${l}". Use qty:price format.`);
          }
          return { minQty: Number(parts[0]), unitPriceInr: Number(parts[1]) };
        });

      const next = upsertAuthorCopyPricing(
        commercial,
        {
          id: activeRule?.id,
          expectedRevision: activeRule?.revision,
          projectId,
          bookId,
          editionId,
          authorId,
          format,
          retailMrpInr: Number(retailMrp),
          authorUnitPriceInr: Number(authorPrice),
          minOrderQty: Number(minQty),
          bulkTiers,
          authorOverridePriceInr: overridePrice.trim() ? Number(overridePrice) : null,
          complimentaryIncluded: Number(complimentaryIncluded),
          validFrom,
          validTo,
          stockAvailable: Number(stockAvailable),
          podAvailable,
          shippingPolicy,
          taxPercent: Number(taxPercent),
          medusaVariantId: medusaVariantId.trim() || null,
          actor: defaultActor,
          revisionNote,
        },
        new Date().toISOString(),
        { mode: runtimeMode },
      );
      onCommercialChange(next);
      setNotice('Changes saved.');
      setRevisionNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save pricing.');
    }
  }

  const editionOptions =
    editions.length > 0
      ? editions.map((e) => ({ value: e.id, label: e.label }))
      : [{ value: defaultEditionId, label: `${defaultEditionId} (Paperback)` }];

  return (
    <Section
      title="Author copy pricing"
      action={<Status inline tone="neutral" label="Private" />}
    >
      <div className="space-y-5">
        {isReadOnly && (
          <p role="status" className="text-[13px] text-[var(--ds-text-muted)]">
            Preview only — pricing updates require backend commerce sync.
          </p>
        )}

        {activeRule && (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-b border-[var(--ds-border-subtle)] pb-4 text-[13px] sm:grid-cols-4">
            <div>
              <dt className="text-[12px] text-[var(--ds-text-muted)]">Retail MRP</dt>
              <dd className="font-medium tabular-nums text-[var(--ds-text)]">
                {formatInr(activeRule.retailMrpInr)}
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ds-text-muted)]">Private author price</dt>
              <dd className="font-semibold tabular-nums text-[var(--ds-text)]">
                {formatInr(activeRule.authorOverridePriceInr ?? activeRule.authorUnitPriceInr)}
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ds-text-muted)]">Complimentary balance</dt>
              <dd className="font-medium tabular-nums text-[var(--ds-text)]">
                {remainingComplimentaryCopies(activeRule)} of {activeRule.complimentaryIncluded} left
              </dd>
            </div>
            <div>
              <dt className="text-[12px] text-[var(--ds-text-muted)]">Stock / POD</dt>
              <dd className="font-medium tabular-nums text-[var(--ds-text)]">
                {activeRule.stockAvailable} in stock · {activeRule.podAvailable ? 'POD on' : 'POD off'}
              </dd>
            </div>
          </dl>
        )}

        {error && (
          <p role="alert" className="text-[13px] font-medium text-[var(--ds-danger-text)]">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-[13px] font-medium text-[var(--ds-success-text)]">
            {notice}
          </p>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Select
            label="Edition"
            value={editionId}
            onValueChange={setEditionId}
            options={editionOptions}
          />
          <Select
            label="Format"
            value={format}
            onValueChange={(v) => setFormat(v as 'paperback' | 'hardcover')}
            options={[
              { value: 'paperback', label: 'Paperback' },
              { value: 'hardcover', label: 'Hardcover' },
            ]}
          />
          <Input
            label="Medusa variant ref"
            disabled={isReadOnly}
            placeholder="variant_..."
            value={medusaVariantId}
            onChange={(e) => setMedusaVariantId(e.target.value)}
          />
          <Input
            label="Retail MRP (INR)"
            type="number"
            min={1}
            disabled={isReadOnly}
            value={retailMrp}
            onChange={(e) => setRetailMrp(e.target.value)}
          />
          <Input
            label="Author unit price (INR)"
            type="number"
            min={1}
            disabled={isReadOnly}
            value={authorPrice}
            onChange={(e) => setAuthorPrice(e.target.value)}
          />
          <Input
            label="Author override (INR)"
            type="number"
            min={1}
            disabled={isReadOnly}
            placeholder="Optional"
            value={overridePrice}
            onChange={(e) => setOverridePrice(e.target.value)}
          />
          <Input
            label="Minimum paid qty"
            type="number"
            min={1}
            disabled={isReadOnly}
            value={minQty}
            onChange={(e) => setMinQty(e.target.value)}
          />
          <Input
            label="Complimentary included"
            type="number"
            min={0}
            disabled={isReadOnly}
            value={complimentaryIncluded}
            onChange={(e) => setComplimentaryIncluded(e.target.value)}
          />
          <Input
            label="Stock available"
            type="number"
            min={0}
            disabled={isReadOnly}
            value={stockAvailable}
            onChange={(e) => setStockAvailable(e.target.value)}
          />
          <Input
            label="Valid from"
            type="date"
            disabled={isReadOnly}
            value={validFrom}
            onChange={(e) => setValidFrom(e.target.value)}
          />
          <Input
            label="Valid to"
            type="date"
            disabled={isReadOnly}
            value={validTo}
            onChange={(e) => setValidTo(e.target.value)}
          />
          <Input
            label="Tax (%)"
            type="number"
            min={0}
            disabled={isReadOnly}
            value={taxPercent}
            onChange={(e) => setTaxPercent(e.target.value)}
          />
          <Input
            label="Shipping policy"
            disabled={isReadOnly}
            value={shippingPolicy}
            onChange={(e) => setShippingPolicy(e.target.value)}
            wrapperClassName="sm:col-span-2"
          />
          <label className="flex items-center gap-2 self-end pb-2 text-[13px] text-[var(--ds-text)]">
            <input
              type="checkbox"
              disabled={isReadOnly}
              className="size-4 accent-[var(--ds-navy)]"
              checked={podAvailable}
              onChange={(e) => setPodAvailable(e.target.checked)}
            />
            <span>Print on demand available</span>
          </label>
          <label className="block space-y-1.5 text-[12px] font-medium text-[var(--ds-slate)] sm:col-span-2">
            <span>Bulk quantity tiers (qty:price per line)</span>
            <textarea
              rows={2}
              disabled={isReadOnly}
              value={bulkTiersText}
              onChange={(e) => setBulkTiersText(e.target.value)}
              className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 font-mono text-[12px] text-[var(--ds-text)]"
            />
          </label>
          <Input
            label="Change note"
            disabled={isReadOnly}
            placeholder="Reason for price revision"
            value={revisionNote}
            onChange={(e) => setRevisionNote(e.target.value)}
          />
          <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--ds-text-muted)]">
              Lowest of override or matching bulk tier applies.
            </span>
            <Button type="submit" size="sm" variant="primary" disabled={isReadOnly}>
              Save pricing
            </Button>
          </div>
        </form>

        {activeRule && activeRule.revisions.length > 0 && (
          <div className="border-t border-[var(--ds-border-subtle)] pt-4">
            <h4 className="mb-2 text-[13px] font-semibold text-[var(--ds-text)]">Pricing history</h4>
            <div className="divide-y divide-[var(--ds-border-subtle)] text-[12px]">
              {activeRule.revisions.map((rev) => (
                <div key={rev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-[var(--ds-text)]">
                    {formatInr(rev.previousUnitPriceInr)} → <strong>{formatInr(rev.newUnitPriceInr)}</strong> · {rev.note}
                  </span>
                  <span className="text-[var(--ds-text-muted)]">
                    {rev.actor} · {rev.at.slice(0, 10)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Section>
  );
}
