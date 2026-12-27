import React, { useState, useMemo, useEffect, useId } from 'react';
import { Plus, Minus, RotateCcw } from 'lucide-react';
import { AstralIcon } from '../icons';

import { calculateRoyaltyEstimate, calculateEbookRoyaltyEstimate, PAPERBACK_COST_DEFAULTS, EBOOK_SHARE_DEFAULTS, amazonBookReferralRate, PAPERBACK_SIZE_RATES, type PaperbackSize, type EbookPlatform } from './royaltyEstimate';
export { calculateRoyaltyEstimate } from './royaltyEstimate';

const DEFAULTS = { mrp: 299, pages: 160, sales: 50, tier: 100 as 75 | 100 };
const money = (value: number) => '₹' + value.toLocaleString('en-IN', { maximumFractionDigits: 2 });

export function normalizeRoyaltyInput(raw: string, previous: number, min: number, max: number): number {
  if (!raw.trim()) return previous;
  const value = Number(raw);
  if (!Number.isFinite(value)) return previous;
  return Math.max(min, Math.min(max, Math.round(value)));
}

interface SliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  onChange: (value: number) => void;
}

function SliderField({ label, value, min, max, unit, onChange }: SliderFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const next = normalizeRoyaltyInput(draft, value, min, max);
    onChange(next);
    setDraft(String(next));
  };
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id + '-range'} className="text-sm font-medium text-[#0A2A66]">{label}</label>
        <div className="flex shrink-0 items-center gap-1 rounded-lg border border-[#E2EAF5] bg-white px-3 h-11 font-numeric">
          {unit === '₹' && <span aria-hidden="true" className="text-sm text-[#53647C]">₹</span>}
          <input
            id={id + '-number'}
            aria-label={label + (unit === '₹' ? ' in rupees' : unit ? ' in ' + unit : '')}
            type="number" inputMode="numeric" min={min} max={max} step={1}
            value={draft}
            onChange={(event) => {
              const raw = event.target.value;
              setDraft(raw);
              const next = Number(raw);
              if (raw.trim() && Number.isInteger(next) && next >= min && next <= max) onChange(next);
            }}
            onBlur={commit}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
            className="w-[65px] bg-transparent text-right text-sm font-semibold text-[#0A2A66] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] rounded"
          />
          {unit && unit !== '₹' && <span className="text-xs text-[#53647C]" aria-hidden="true">{unit}</span>}
        </div>
      </div>
      <input id={id + '-range'} type="range" min={min} max={max} step={1}
        value={value} onChange={(event) => { const next = Number(event.target.value); setDraft(String(next)); onChange(next); }}
        aria-valuetext={unit === '₹' ? money(value) : value + (unit ? ' ' + unit : '')}
        className="w-full h-6 block accent-[#0A2A66] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0A2A66] rounded-full"
      />
      <div aria-hidden="true" className="flex justify-between text-xs text-[#53647C] tabular-nums">
        <span>{unit === '₹' ? money(min) : min}</span>
        <span>{unit === '₹' ? money(max) : max}</span>
      </div>
    </div>
  );
}

const fieldStyle = "w-24 min-h-10 rounded-lg border border-[#E2EAF5] bg-white px-2 text-right text-sm text-[#0A2A66] tabular-nums focus-visible:ring-2 focus-visible:ring-[#0A2A66]";
function CostField({ label, value, onChange, max = 500, unit = '₹' }: { label: string; value: number; onChange: (value: number) => void; max?: number; unit?: string }) {
  const id = useId();
  return <div className="flex items-center justify-between gap-3">
    <label htmlFor={id} className="text-sm text-[#53647C]">{label}</label>
    <div className="flex items-center gap-1">
      {unit === '₹' && <span className="text-xs text-[#53647C]">₹</span>}
      <input id={id} className={fieldStyle} type="number" inputMode="decimal" min={0} max={max} step={1} value={value} onChange={event => {
        const raw = event.target.value;
        const next = Number(raw);
        if (Number.isFinite(next)) onChange(Math.min(max, Math.max(0, next)));
      }} />
      {unit !== '₹' && <span className="text-xs text-[#53647C]">{unit}</span>}
    </div>
  </div>;
}

export const RoyaltyCalculator: React.FC<{ initialFormat?: 'print' | 'ebook' }> = ({ initialFormat = 'print' }) => {
  const [format, setFormat] = useState<'print' | 'ebook'>(initialFormat);
  const [ebookMrp, setEbookMrp] = useState(99);
  const [ebookSales, setEbookSales] = useState(50);
  const [ebookPlatform, setEbookPlatform] = useState<EbookPlatform>('google');
  const [ebookShare, setEbookShare] = useState(EBOOK_SHARE_DEFAULTS.google);
  const [digitalDelivery, setDigitalDelivery] = useState(0);
  const [costs, setCosts] = useState({ ...PAPERBACK_COST_DEFAULTS });
  const [bookMrp, setBookMrp] = useState<number>(DEFAULTS.mrp);
  const [pageCount, setPageCount] = useState<number>(DEFAULTS.pages);
  const [bookSize, setBookSize] = useState<PaperbackSize>('a5');
  const bookSpec = PAPERBACK_SIZE_RATES[bookSize];
  const [monthlySales, setMonthlySales] = useState<number>(DEFAULTS.sales);
  const [royaltyTier, setRoyaltyTier] = useState<75 | 100>(DEFAULTS.tier);
  const [showBreakdown, setShowBreakdown] = useState(true);
  const [showAssumptions, setShowAssumptions] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const paperback = useMemo(
    () => calculateRoyaltyEstimate(bookMrp, pageCount, monthlySales, royaltyTier, costs, bookSize),
    [bookMrp, pageCount, monthlySales, royaltyTier, costs, bookSize],
  );
  const ebook = useMemo(() => calculateEbookRoyaltyEstimate(ebookMrp, ebookSales, ebookShare, digitalDelivery), [ebookMrp, ebookSales, ebookShare, digitalDelivery]);
  const estimate = format === 'print' ? paperback : ebook;
  const activePrice = format === 'print' ? bookMrp : ebookMrp;
  const share = Math.min(100, Math.max(0, estimate.authorRoyaltyPerBook / activePrice * 100));
  const reset = () => {
    if (format === 'print') {
      setBookMrp(DEFAULTS.mrp);
      setPageCount(DEFAULTS.pages);
      setBookSize('a5');
      setMonthlySales(DEFAULTS.sales);
      setRoyaltyTier(DEFAULTS.tier);
      setCosts({ ...PAPERBACK_COST_DEFAULTS });
    } else {
      setEbookMrp(99);
      setEbookSales(50);
      setEbookPlatform('google');
      setEbookShare(EBOOK_SHARE_DEFAULTS.google);
      setDigitalDelivery(0);
    }
    setShowBreakdown(true);
    setShowAssumptions(false);
    setResetKey(key => key + 1);
  };
  const breakdown = format === 'print' ? [
    { label: 'Book price (MRP)', value: money(bookMrp) },
    { label: 'Interior printing · ' + bookSpec.label, value: '− ' + money(paperback.interiorCost) },
    { label: 'Cover & binding · ' + bookSpec.label, value: '− ' + money(paperback.coverCost) },
    { label: 'Printing subtotal', value: money(paperback.printCost) },
    { label: 'Delivery estimate', value: '− ' + money(paperback.shipping) },
    { label: 'Packing estimate', value: '− ' + money(paperback.packaging) },
    { label: 'Marketplace referral (' + (amazonBookReferralRate(bookMrp) * 100) + '%)', value: '− ' + money(paperback.referralFee) },
    { label: 'Order / closing fee estimate', value: '− ' + money(paperback.closingFee) },
    { label: 'GST on marketplace & shipping fees', value: '− ' + money(paperback.feeGst) },
    { label: 'Other costs', value: '− ' + money(paperback.otherCost) },
    { label: 'Total estimated costs', value: money(paperback.totalCost) },
    { label: 'Net profit per copy', value: money(paperback.netProfitPerBook) },
    { label: 'Your royalty (' + royaltyTier + '% of net profit)', value: money(paperback.authorRoyaltyPerBook) },
  ] : [
    { label: 'eBook price before tax', value: money(ebookMrp) },
    { label: 'Platform deduction', value: '− ' + money(ebook.platformDeduction) },
    { label: 'Digital delivery deduction', value: '− ' + money(ebook.deliveryCost) },
    { label: 'Printing & physical delivery', value: money(0) },
    { label: 'Your royalty (100% of net revenue)', value: money(ebook.authorRoyaltyPerBook) },
  ];
  return (
    <section id="royalty-calculator" aria-labelledby="royalty-calculator-heading" className="bg-white py-14 sm:py-20 border-t border-[#E2EAF5] scroll-mt-24">
      <div className="max-w-[1080px] mx-auto px-4 sm:px-6 lg:px-8">
        <header className="flex flex-col items-center text-center mb-9">
          <AstralIcon name="calculator" size={42} className="mb-4" />
          <h2 id="royalty-calculator-heading" className="font-serif text-3xl sm:text-4xl font-semibold text-[#0A2A66] tracking-tight">Royalty calculator</h2>
          <p className="mt-3 text-sm sm:text-base text-[#53647C]">See how much you could earn from your book.</p>
        </header>
        <div className="flex justify-center mb-6">
          <div role="group" aria-label="Royalty calculation format" className="inline-flex rounded-full bg-[#E2EAF5] p-1 gap-1">
            {(['print', 'ebook'] as const).map(value => <button key={value} type="button" aria-pressed={format === value}
              onClick={() => setFormat(value)}
              className={`min-h-11 min-w-[116px] rounded-full px-5 text-sm font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0A2A66] ${format === value ? 'bg-white text-[#0A2A66] shadow-sm' : 'text-[#53647C]'}`}>
              {value === 'print' ? 'Paperback' : 'eBook'}
            </button>)}
          </div>
        </div>
        <div className="rounded-2xl border border-[#E2EAF5] bg-white p-4 sm:p-7 lg:p-9">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-7 lg:gap-10 items-start">
            <div key={format + resetKey} className="min-w-0 space-y-7">
              {format === 'print' ? <>
              <SliderField label="Book price (MRP)" unit="₹" value={bookMrp} min={150} max={999} onChange={setBookMrp} />
              <div className="space-y-3">
                <label htmlFor="paperback-book-size" className="text-sm font-medium text-[#0A2A66]">Book size</label>
                <select id="paperback-book-size" value={bookSize} onChange={event => {
                  const next = event.target.value;
                  if (Object.prototype.hasOwnProperty.call(PAPERBACK_SIZE_RATES, next)) setBookSize(next as PaperbackSize);
                }} className="block w-full min-h-11 rounded-lg border border-[#E2EAF5] bg-white px-3 text-sm text-[#0A2A66] focus-visible:ring-2 focus-visible:ring-[#0A2A66]">
                  {Object.entries(PAPERBACK_SIZE_RATES).map(([key, spec]) => (
                    <option key={key} value={key}>{spec.label} — {spec.dimensions}</option>
                  ))}
                </select>
              </div>
              <SliderField label="Number of pages" value={pageCount} min={60} max={500} onChange={setPageCount} />
              <SliderField label="Monthly sales" unit="copies" value={monthlySales} min={0} max={500} onChange={setMonthlySales} />
              <div className="space-y-3">
                <p id="royalty-tier-label" className="text-sm font-medium text-[#0A2A66]">Royalty share</p>
                <div role="group" aria-labelledby="royalty-tier-label" className="flex p-1 gap-1 rounded-full bg-[#E2EAF5] max-w-[280px]">
                  {([75, 100] as const).map(tier => (
                    <button type="button" key={tier} aria-pressed={royaltyTier === tier} onClick={() => setRoyaltyTier(tier)}
                      className={`flex-1 min-h-11 rounded-full px-4 text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66] ${royaltyTier === tier ? 'bg-white text-[#0A2A66] shadow-sm' : 'text-[#53647C] hover:text-[#0A2A66]'}`}>
                      {tier}%
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[#53647C]">{royaltyTier === 75 ? 'Orbit' : 'Galaxy & Infinity'} · Share of net profit</p>
              </div>
              <details open={showAssumptions} onToggle={event => setShowAssumptions(event.currentTarget.open)} className="border-t border-[#E2EAF5] pt-4">
                <summary className="cursor-pointer text-sm font-medium text-[#0A2A66]">Adjust estimated costs</summary>
                <div className="mt-4 space-y-3">
                  <CostField label="Delivery before GST" value={costs.shipping} onChange={shipping => setCosts(prev => ({ ...prev, shipping }))} />
                  <CostField label="Packing" value={costs.packaging} onChange={packaging => setCosts(prev => ({ ...prev, packaging }))} />
                  <CostField label="Order / closing fee before GST" value={costs.closing} onChange={closing => setCosts(prev => ({ ...prev, closing }))} />
                  <CostField label="Other costs (tax included)" value={costs.other} onChange={other => setCosts(prev => ({ ...prev, other }))} />
                </div>
              </details>
              </> : <>
                <SliderField label="eBook price (before tax)" unit="₹" value={ebookMrp} min={49} max={999} onChange={setEbookMrp} />
                <SliderField label="Monthly sales" unit="copies" value={ebookSales} min={0} max={500} onChange={setEbookSales} />
                <div className="space-y-3">
                  <label htmlFor="ebook-platform" className="text-sm font-medium text-[#0A2A66]">Sales platform</label>
                  <select id="ebook-platform" value={ebookPlatform} onChange={event => {
                    const platform = event.target.value as EbookPlatform;
                    setEbookPlatform(platform);
                    setEbookShare(EBOOK_SHARE_DEFAULTS[platform]);
                    setDigitalDelivery(0);
                  }} className="block w-full min-h-11 rounded-lg border border-[#E2EAF5] bg-white px-3 text-sm text-[#0A2A66]">
                    <option value="google">Google Play Books</option>
                    <option value="kindle">Kindle (standard 35% scenario)</option>
                  </select>
                  <p className="text-xs text-[#53647C]">Author receives 100% of net platform revenue.</p>
                </div>
                <details open={showAssumptions} onToggle={event => setShowAssumptions(event.currentTarget.open)} className="border-t border-[#E2EAF5] pt-4">
                  <summary className="cursor-pointer text-sm font-medium text-[#0A2A66]">Adjust platform assumptions</summary>
                  <div className="mt-4 space-y-3">
                    <CostField label="Publisher revenue share" value={ebookShare} onChange={setEbookShare} max={100} unit="%" />
                    <CostField label="Digital delivery deduction per sale" value={digitalDelivery} onChange={setDigitalDelivery} />
                    <p className="text-xs leading-relaxed text-[#53647C]">{ebookPlatform === 'google' ? '52% is an illustrative assumption; verify the effective revenue split in Partner Center for the sale country.' : '35% is the standard non-exclusive scenario. Other rates depend on eligibility, territory and terms; enter the actual net delivery deduction if applicable.'}</p>
                    <a className="text-xs text-[#0A2A66] underline" href={ebookPlatform === 'google' ? 'https://support.google.com/books/partner/answer/9331459' : 'https://kdp.amazon.com/en_US/help/topic/G200644210'} target="_blank" rel="noreferrer">Platform royalty reference</a>
                  </div>
                </details>
                {ebookPlatform === 'kindle' && <p className="text-xs leading-relaxed text-[#53647C]">Amazon.in Kindle purchases end on 26 February 2027. Future sales through other Kindle stores depend on distribution rights and local pricing. <a className="underline" href="https://kdp.amazon.com/en_US/help/topic/GK7ZLSRK7P8B9TV7" target="_blank" rel="noreferrer">See update.</a></p>}
              </>}
            </div>
            <div className="min-w-0 rounded-xl bg-[#F5F8FC] p-5 sm:p-7">
              <div className="font-numeric tabular-nums" aria-live="polite" aria-atomic="true">
                <p className="text-sm text-[#53647C]">Estimated monthly royalty</p>
                <p data-testid="royalty-monthly" className="mt-2 text-[36px] sm:text-[42px] leading-tight font-semibold tracking-tight text-[#0A2A66] break-words">{money(estimate.monthlyRoyalty)}</p>
                <div className="mt-5 pt-5 border-t border-[#E2EAF5] grid grid-cols-1 min-[390px]:grid-cols-2 gap-4">
                  <div className="min-w-0">
                    <p className="text-xs text-[#53647C]">Royalty per copy</p>
                    <p className="mt-1 text-xl sm:text-2xl font-semibold text-[#0A2A66] break-words">{money(estimate.authorRoyaltyPerBook)}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-[#53647C]">Estimated annual royalty</p>
                    <p className="mt-1 text-xl sm:text-2xl font-semibold text-[#0A2A66] break-words">{money(estimate.annualRoyalty)}</p>
                  </div>
                </div>
                <div className="mt-6">
                  <div className="h-2 rounded-full bg-[#E2EAF5] overflow-hidden" role="img" aria-label={share.toFixed(1) + '% of book price is estimated author royalty'}>
                    <div style={{ width: share + '%' }} className="h-full rounded-full bg-[#CE6C2F] transition-[width] duration-150 motion-reduce:transition-none" />
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#53647C]">{share.toFixed(1)}% of book price is estimated author royalty.</p>
                </div>
                {format === 'print' && paperback.isBelowBreakEven && <p className="mt-4 text-sm leading-relaxed text-[#AD5528]">Estimated costs leave no positive royalty at this price. Try {money(paperback.recommendedMinMrp)} or above.</p>}
              </div>
              <div className="mt-5 border-t border-[#E2EAF5]">
                <button type="button" aria-expanded={showBreakdown} aria-controls="royalty-cost-breakdown"
                  onClick={() => setShowBreakdown(value => !value)}
                  className="flex items-center justify-between gap-3 w-full min-h-12 py-3 text-sm font-medium text-[#0A2A66] text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0A2A66] rounded">
                  Per-copy cost breakdown
                  {showBreakdown ? <Minus size={18} aria-hidden="true" /> : <Plus size={18} aria-hidden="true" />}
                </button>
                <div id="royalty-cost-breakdown" hidden={!showBreakdown}>
                  <dl className="space-y-3 pt-1 pb-3 font-numeric tabular-nums">
                    {breakdown.map((row, index) => <div key={row.label} className={`flex justify-between items-baseline gap-3 text-xs sm:text-sm ${index === breakdown.length - 1 ? 'border-t border-[#E2EAF5] pt-3 font-semibold text-[#0A2A66]' : 'text-[#53647C]'}`}>
                      <dt>{row.label}</dt><dd className="shrink-0 text-right">{row.value}</dd>
                    </div>)}
                  </dl>
                </div>
              </div>
            </div>
          </div>
          <p className="mt-6 text-center text-xs leading-relaxed text-[#53647C]">{format === 'print' ? 'Note: This calculator provides an indicative estimate for black-and-white paperback books. Actual costs may vary with paper quality, cover material, lamination, design, binding (including hardcover), other production specifications, shipping and marketplace charges.' : 'Indicative per-copy estimates, not guaranteed earnings. Actual selling prices, taxes, returns and platform fees may differ.'}</p>
        </div>
        <div className="mt-3 flex justify-center">
          <button type="button" onClick={reset} className="inline-flex items-center gap-2 min-h-11 px-4 rounded-lg text-xs font-medium text-[#53647C] hover:text-[#0A2A66] focus-visible:outline-2 focus-visible:outline-[#0A2A66] cursor-pointer">
            <RotateCcw size={14} aria-hidden="true" /> Reset calculator
          </button>
        </div>
      </div>
    </section>
  );
};
