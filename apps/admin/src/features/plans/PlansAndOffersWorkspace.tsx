import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { PublishingOperationsAdapter } from '../../backend/publishingOperations';
import { AdminModuleStrip } from '../../components/AdminModuleHeader';
import { PromoCodes } from '../promotions/PromoCodes';
import { formatInrPaise } from '../finance/financeModel';
import {
  DEFAULT_MANAGED_PLANS,
  computePlanTaxBreakdown,
  evaluatePromoOfferLocally,
  readPreviewPromos,
  resolvePlanSeries,
  slugifyPlanId,
  writePreviewPromos,
} from './planCatalogModel';
import type {
  ManagedPublishingPlan,
  PlanCatalogConfig,
  PlanFormatSupport,
  PlanGstMode,
  PlanSeriesKind,
  PromoOfferRule,
} from './planCatalogModel';
import { Button, Input, Select, Status } from '@/design-system';
import { cn } from '@/lib/utils';

export interface PlansAndOffersWorkspaceProps {
  selectedSubTab: string;
  onSelectSubTab: (sub: '' | 'promo-codes') => void;
  catalog: PlanCatalogConfig;
  onSaveCatalog: (next: PlanCatalogConfig) => Promise<void> | void;
  isConnectedAdmin: boolean;
  previewMode: boolean;
  publishingApi?: PublishingOperationsAdapter;
}

function createBlankPlan(order: number): ManagedPublishingPlan {
  return {
    planId: '',
    planName: '',
    series: 'print',
    subtitle: '',
    bestFor: '',
    tagline: '',
    active: true,
    publicOnWebsite: true,
    displayOrder: order,
    popular: false,
    badgeLabel: '',
    enteredPricePaise: 499900,
    mrpPaise: null,
    discountLabel: '',
    gstMode: 'exclusive_18',
    defaultRoyaltyPct: 100,
    royaltyTerms: '100% of Net Profit',
    supportedFormats: 'both',
    includedAuthorCopies: 5,
    publishingTimeline: '25-30 Working Days',
    includedServices: [
      'Paperback Publishing (Amazon & Flipkart)',
      'eBook Publishing (Kindle & Google Play Books)',
      'Official ISBN & Barcode',
      'Custom Cover Design',
      'Professional Interior Formatting',
    ],
    excludedServices: [],
    deliverables: ['Paperback & eBook release'],
    comparison: {
      format: 'Paperback + eBook',
      royalty: '100%',
      isbn: 'Included',
      coverDesign: 'Custom Cover',
      interiorFormatting: 'Professional Formatting',
      manuscriptTyping: '—',
      authorCopies: '5 Copies',
      socialMedia: '1 Launch Post',
      distribution: 'Amazon, Flipkart, Kindle & Play Books',
      marketing: '1 Launch Post',
      support: 'Dedicated Project Manager',
    },
  };
}

export default function PlansAndOffersWorkspace({
  selectedSubTab,
  onSelectSubTab,
  catalog,
  onSaveCatalog,
  isConnectedAdmin,
  previewMode,
  publishingApi,
}: PlansAndOffersWorkspaceProps) {
  const activeTab: 'plans' | 'promo-codes' =
    selectedSubTab === 'promo-codes' ? 'promo-codes' : 'plans';

  const sortedPlans = useMemo(
    () => [...catalog.plans].sort((a, b) => a.displayOrder - b.displayOrder),
    [catalog.plans],
  );

  const activePlansCount = useMemo(
    () => sortedPlans.filter((p) => p.active).length,
    [sortedPlans],
  );
  const printPlansCount = useMemo(
    () => sortedPlans.filter((p) => p.active && resolvePlanSeries(p) === 'print').length,
    [sortedPlans],
  );
  const ebookPlansCount = useMemo(
    () => sortedPlans.filter((p) => p.active && resolvePlanSeries(p) === 'ebook').length,
    [sortedPlans],
  );

  const [editingId, setEditingId] = useState<string>(() => sortedPlans[0]?.planId ?? '__new__');
  const [isNewPlan, setIsNewPlan] = useState(false);
  const [draft, setDraft] = useState<ManagedPublishingPlan>(
    () => sortedPlans[0] ?? createBlankPlan(1),
  );
  const [priceRupees, setPriceRupees] = useState(() =>
    String(Math.round((sortedPlans[0]?.enteredPricePaise ?? 499900) / 100)),
  );
  const [mrpRupees, setMrpRupees] = useState(() =>
    sortedPlans[0]?.mrpPaise ? String(Math.round(sortedPlans[0].mrpPaise / 100)) : '',
  );
  const [servicesText, setServicesText] = useState(() =>
    (sortedPlans[0]?.includedServices ?? []).join('\n'),
  );
  const [excludedText, setExcludedText] = useState(() =>
    (sortedPlans[0]?.excludedServices ?? []).join('\n'),
  );
  const [showComparisonFields, setShowComparisonFields] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [previewPromos, setPreviewPromos] = useState<PromoOfferRule[]>(() => readPreviewPromos());
  const [pCode, setPCode] = useState('');
  const [pPlanId, setPPlanId] = useState('all');
  const [pEmail, setPEmail] = useState('');
  const [pKind, setPKind] = useState<'percent' | 'fixed'>('percent');
  const [pValue, setPValue] = useState('10');
  const [pMaxUses, setPMaxUses] = useState('50');
  const [pExpiresAt, setPExpiresAt] = useState('2027-12-31');

  function loadPlanIntoEditor(plan: ManagedPublishingPlan, creatingNew = false) {
    setIsNewPlan(creatingNew);
    setEditingId(creatingNew ? '__new__' : plan.planId);
    setDraft({
      ...plan,
      series: resolvePlanSeries(plan),
      subtitle: plan.subtitle ?? plan.tagline ?? '',
      bestFor: plan.bestFor ?? '',
      discountLabel: plan.discountLabel ?? '',
    });
    setPriceRupees(String(Math.round(plan.enteredPricePaise / 100)));
    setMrpRupees(plan.mrpPaise ? String(Math.round(plan.mrpPaise / 100)) : '');
    setServicesText((plan.includedServices ?? []).join('\n'));
    setExcludedText((plan.excludedServices ?? []).join('\n'));
    setError('');
  }

  useEffect(() => {
    if (!isNewPlan) {
      const hit = sortedPlans.find((p) => p.planId === editingId) ?? sortedPlans[0];
      if (hit) loadPlanIntoEditor(hit, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog]);

  const livePricePaise = Math.max(0, Math.round((Number(priceRupees) || 0) * 100));
  const liveMrpPaise =
    mrpRupees.trim() && Number(mrpRupees) * 100 > livePricePaise
      ? Math.round(Number(mrpRupees) * 100)
      : null;

  const liveTax = useMemo(
    () => computePlanTaxBreakdown(livePricePaise, draft.gstMode),
    [livePricePaise, draft.gstMode],
  );

  const selectedIdx = sortedPlans.findIndex((p) => p.planId === editingId);

  async function handleSavePlan(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!draft.planName.trim()) {
      setError('Enter a plan name.');
      return;
    }
    const resolvedId = isNewPlan
      ? slugifyPlanId(draft.planId || draft.planName)
      : draft.planId;
    if (isNewPlan && catalog.plans.some((p) => p.planId === resolvedId)) {
      setError(`Plan ID "${resolvedId}" already exists. Choose a distinct name.`);
      return;
    }

    const series: PlanSeriesKind = draft.series === 'ebook' ? 'ebook' : 'print';
    const supportedFormats: PlanFormatSupport =
      series === 'ebook' ? 'ebook' : draft.supportedFormats === 'paperback' ? 'paperback' : 'both';
    const cleanSubtitle = (draft.subtitle || draft.tagline || '').trim();
    const formatLabel = series === 'ebook' ? 'eBook Only' : 'Paperback + eBook';

    const updatedPlan: ManagedPublishingPlan = {
      ...draft,
      planId: resolvedId,
      planName: draft.planName.trim(),
      series,
      supportedFormats,
      subtitle: cleanSubtitle,
      tagline: cleanSubtitle,
      bestFor: (draft.bestFor || '').trim(),
      discountLabel: (draft.discountLabel || '').trim(),
      enteredPricePaise: livePricePaise,
      mrpPaise: liveMrpPaise,
      royaltyTerms:
        draft.royaltyTerms.trim() ||
        `${draft.defaultRoyaltyPct}% of ${series === 'ebook' ? 'Net Revenue' : 'Net Profit'}`,
      includedServices: servicesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      excludedServices: excludedText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      comparison: {
        ...draft.comparison,
        format: draft.comparison.format?.trim() || formatLabel,
        royalty: draft.comparison.royalty?.trim() || `${draft.defaultRoyaltyPct}%`,
        authorCopies:
          draft.comparison.authorCopies?.trim() ||
          (draft.includedAuthorCopies > 0 ? `${draft.includedAuthorCopies} Copies` : '—'),
      },
    };

    const nextPlans = isNewPlan
      ? [...sortedPlans, { ...updatedPlan, displayOrder: sortedPlans.length + 1 }]
      : sortedPlans.map((p) => (p.planId === resolvedId ? updatedPlan : p));

    setSaving(true);
    try {
      await onSaveCatalog({
        ...catalog,
        plans: nextPlans.map((p, idx) => ({ ...p, displayOrder: idx + 1 })),
        updatedAt: new Date().toISOString(),
      });
      setIsNewPlan(false);
      setEditingId(resolvedId);
      setNotice(`Saved "${updatedPlan.planName}". Live on Main Website Plans & Author Studio.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save plan changes.');
    } finally {
      setSaving(false);
    }
  }

  async function moveSelectedPlanOrder(delta: -1 | 1) {
    if (isNewPlan || selectedIdx < 0) return;
    const swapIdx = selectedIdx + delta;
    if (swapIdx < 0 || swapIdx >= sortedPlans.length) return;
    const copy = [...sortedPlans];
    const [item] = copy.splice(selectedIdx, 1);
    copy.splice(swapIdx, 0, item);
    const reindexed = copy.map((p, i) => ({ ...p, displayOrder: i + 1 }));
    await onSaveCatalog({ ...catalog, plans: reindexed, updatedAt: new Date().toISOString() });
    setNotice(`Updated display order for "${item.planName}".`);
  }

  async function handleResetToWebsiteDefaults() {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await onSaveCatalog({
        ...catalog,
        plans: DEFAULT_MANAGED_PLANS,
        updatedAt: new Date().toISOString(),
      });
      loadPlanIntoEditor(DEFAULT_MANAGED_PLANS[0], false);
      setNotice('Restored the 5 standard Website Plans (Starlite, Nova, Orbit, Galaxy, Infinity).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to restore default plans.');
    } finally {
      setSaving(false);
    }
  }

  function handleSavePreviewPromo(e: FormEvent) {
    e.preventDefault();
    const clean = pCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!clean) return;
    const nextRule: PromoOfferRule = {
      code: clean,
      planId: pPlanId,
      email: pEmail.trim().toLowerCase(),
      kind: pKind,
      value: Math.max(1, Number(pValue) || 10),
      expiresAt: pExpiresAt || '2027-12-31',
      uses: 0,
      maxUses: Math.max(1, Number(pMaxUses) || 50),
      active: true,
    };
    const nextList = [nextRule, ...previewPromos.filter((r) => r.code !== clean)];
    setPreviewPromos(nextList);
    writePreviewPromos(nextList);
    setPCode('');
    setNotice(`Promo code ${clean} saved.`);
  }

  const simulatedPromo = useMemo(() => {
    const firstOffer = previewPromos.find((o) => o.active);
    if (!firstOffer) return null;
    return evaluatePromoOfferLocally({
      codeInput: firstOffer.code,
      planId: draft.planId || slugifyPlanId(draft.planName),
      enteredPricePaise: livePricePaise,
      gstMode: draft.gstMode,
      offers: previewPromos,
    });
  }, [draft.planId, draft.planName, livePricePaise, draft.gstMode, previewPromos]);

  const cardClass =
    'overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]';

  return (
    <div className="space-y-4 pb-8">
      <AdminModuleStrip
        ariaLabel="Plans and promo codes"
        tabs={[
          {
            id: 'plans',
            label: 'Publishing Plans',
            count: activePlansCount,
            active: activeTab === 'plans',
            onSelect: () => onSelectSubTab(''),
          },
          {
            id: 'promo-codes',
            label: 'Promo Codes',
            active: activeTab === 'promo-codes',
            onSelect: () => onSelectSubTab('promo-codes'),
          },
        ]}
        actions={
          activeTab === 'plans' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                leadingIcon={<RotateCcw className="size-3.5" />}
                onClick={() => void handleResetToWebsiteDefaults()}
              >
                Sync 5 Website Defaults
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                leadingIcon={<Plus className="size-4" />}
                onClick={() => loadPlanIntoEditor(createBlankPlan(sortedPlans.length + 1), true)}
              >
                Add Plan
              </Button>
            </div>
          ) : undefined
        }
      />

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-semibold text-[#991B1B]"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="flex items-center gap-1.5 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-4 py-3 text-xs font-semibold text-[#166534]"
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{notice}</span>
        </p>
      )}

      {/* ================================================================= */}
      {/* TAB 1: COMPACT GLANCE BAR + DROPDOWN PLAN SELECTOR + DIRECT EDITOR*/}
      {/* ================================================================= */}
      {activeTab === 'plans' && (
        <div className="space-y-4">
          <section className={cn(cardClass, 'p-4 space-y-3')}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-lg bg-[#0A2A66] px-2.5 py-1 font-semibold text-white tabular-nums">
                  {activePlansCount} Active / {sortedPlans.length} Total
                </span>
                <span className="rounded-lg bg-[#EEF3FB] px-2.5 py-1 font-semibold text-[#0A2A66] tabular-nums">
                  Paperback + eBook: {printPlansCount}
                </span>
                <span className="rounded-lg bg-[#EEF3FB] px-2.5 py-1 font-semibold text-[#0A2A66] tabular-nums">
                  eBook Only: {ebookPlansCount}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="w-72">
                  <Select
                    aria-label="Select plan to edit"
                    value={isNewPlan ? '__new__' : editingId}
                    onValueChange={(val) => {
                      if (val === '__new__') {
                        loadPlanIntoEditor(createBlankPlan(sortedPlans.length + 1), true);
                        return;
                      }
                      const found = sortedPlans.find((p) => p.planId === val);
                      if (found) loadPlanIntoEditor(found, false);
                    }}
                    options={[
                      ...sortedPlans.map((p) => ({
                        value: p.planId,
                        label: `${p.planName} — ${formatInrPaise(p.enteredPricePaise)} (${resolvePlanSeries(p) === 'ebook' ? 'eBook' : 'Print + eBook'}${p.active ? '' : ' · Inactive'})`,
                      })),
                      ...(isNewPlan
                        ? [{ value: '__new__', label: '+ Creating New Plan…' }]
                        : []),
                    ]}
                  />
                </div>

                {!isNewPlan && sortedPlans.length > 1 && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      title="Move earlier"
                      aria-label="Move selected plan earlier"
                      disabled={selectedIdx <= 0}
                      onClick={() => void moveSelectedPlanOrder(-1)}
                      className="grid size-9 place-items-center rounded-xl border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-35 cursor-pointer"
                    >
                      <ArrowUp className="size-4" />
                    </button>
                    <button
                      type="button"
                      title="Move later"
                      aria-label="Move selected plan later"
                      disabled={selectedIdx < 0 || selectedIdx >= sortedPlans.length - 1}
                      onClick={() => void moveSelectedPlanOrder(1)}
                      className="grid size-9 place-items-center rounded-xl border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-35 cursor-pointer"
                    >
                      <ArrowDown className="size-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-[#EEF2F6] pt-2.5">
              {sortedPlans.map((p) => {
                const selected = !isNewPlan && editingId === p.planId;
                return (
                  <button
                    key={p.planId}
                    type="button"
                    onClick={() => loadPlanIntoEditor(p, false)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer tabular-nums',
                      selected
                        ? 'border-[#0A2A66] bg-[#0A2A66] text-white'
                        : p.active
                          ? 'border-[#DCE4EF] bg-[#F8FAFC] text-[#0F172A] hover:border-[#0A2A66]/45'
                          : 'border-dashed border-[#CBD5E1] bg-white text-[#94A3B8]',
                    )}
                  >
                    <span>{p.planName}</span>
                    <span className={selected ? 'text-white/80' : 'text-[#64748B]'}>
                      {formatInrPaise(p.enteredPricePaise)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <form onSubmit={(e) => void handleSavePlan(e)} className={cn(cardClass, 'xl:col-span-8')}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                    <Layers className="size-4" />
                  </span>
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    {isNewPlan ? 'New Publishing Plan' : `Editing: ${draft.planName}`}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
                  <label className="inline-flex items-center gap-1.5 text-[#0F172A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.active}
                      onChange={(e) => setDraft((p) => ({ ...p, active: e.target.checked }))}
                      className="size-4 accent-[#0A2A66]"
                    />
                    <span>Active</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[#0F172A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.publicOnWebsite}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, publicOnWebsite: e.target.checked }))
                      }
                      className="size-4 accent-[#0A2A66]"
                    />
                    <span>Show on /plans Page</span>
                  </label>
                </div>
              </div>

              <div className="space-y-4 p-5">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                  <Input
                    label="Plan Name"
                    required
                    placeholder="e.g. Galaxy"
                    value={draft.planName}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        planName: e.target.value,
                        ...(isNewPlan ? { planId: slugifyPlanId(e.target.value) } : {}),
                      }))
                    }
                  />
                  <Select
                    label="Website Series Section"
                    value={draft.series ?? resolvePlanSeries(draft)}
                    onValueChange={(v) => {
                      const nextSeries = v as PlanSeriesKind;
                      setDraft((p) => ({
                        ...p,
                        series: nextSeries,
                        supportedFormats: nextSeries === 'ebook' ? 'ebook' : 'both',
                        comparison: {
                          ...p.comparison,
                          format: nextSeries === 'ebook' ? 'eBook Only' : 'Paperback + eBook',
                        },
                      }));
                    }}
                    options={[
                      { value: 'print', label: 'Infinity Series (Paperback + eBook)' },
                      { value: 'ebook', label: 'Elite Series (eBook Only)' },
                    ]}
                  />
                  <Input
                    label="Badge (Optional)"
                    placeholder="Recommended"
                    value={draft.badgeLabel}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        badgeLabel: e.target.value,
                        popular: Boolean(e.target.value.trim()),
                      }))
                    }
                  />
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <Input
                    label="Subtitle (Below Plan Name)"
                    placeholder="e.g. Complete Publishing Support"
                    value={draft.subtitle ?? draft.tagline}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, subtitle: e.target.value, tagline: e.target.value }))
                    }
                  />
                  <Input
                    label="Audience Line"
                    placeholder="e.g. Authors needing complete publishing support"
                    value={draft.bestFor ?? ''}
                    onChange={(e) => setDraft((p) => ({ ...p, bestFor: e.target.value }))}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3.5 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5 sm:grid-cols-4">
                  <Input
                    label="Price (₹)"
                    type="number"
                    min={0}
                    required
                    value={priceRupees}
                    onChange={(e) => setPriceRupees(e.target.value)}
                  />
                  <Input
                    label="Old MRP (₹ Optional)"
                    type="number"
                    min={0}
                    placeholder="5750"
                    value={mrpRupees}
                    onChange={(e) => setMrpRupees(e.target.value)}
                  />
                  <Input
                    label="Discount Tag (Optional)"
                    placeholder="Save 30%+"
                    value={draft.discountLabel ?? ''}
                    onChange={(e) => setDraft((p) => ({ ...p, discountLabel: e.target.value }))}
                  />
                  <Select
                    label="GST Mode"
                    value={draft.gstMode}
                    onValueChange={(v) => setDraft((p) => ({ ...p, gstMode: v as PlanGstMode }))}
                    options={[
                      { value: 'exclusive_18', label: '+ 18% GST' },
                      { value: 'inclusive_18', label: 'Incl. 18% GST' },
                      { value: 'non_gst', label: 'No GST (0%)' },
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-4">
                  <Input
                    label="Royalty %"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={String(draft.defaultRoyaltyPct)}
                    onChange={(e) => {
                      const pct = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                      const basis =
                        (draft.series ?? resolvePlanSeries(draft)) === 'ebook'
                          ? 'Net Revenue'
                          : 'Net Profit';
                      setDraft((p) => ({
                        ...p,
                        defaultRoyaltyPct: pct,
                        royaltyTerms: `${pct}% of ${basis}`,
                        comparison: { ...p.comparison, royalty: `${pct}%` },
                      }));
                    }}
                  />
                  <Input
                    label="Royalty Display Text"
                    value={draft.royaltyTerms}
                    onChange={(e) => setDraft((p) => ({ ...p, royaltyTerms: e.target.value }))}
                  />
                  <Input
                    label="Author Copies"
                    type="number"
                    min={0}
                    max={500}
                    value={String(draft.includedAuthorCopies)}
                    onChange={(e) => {
                      const copies = Math.max(0, Number(e.target.value) || 0);
                      setDraft((p) => ({
                        ...p,
                        includedAuthorCopies: copies,
                        comparison: {
                          ...p.comparison,
                          authorCopies: copies > 0 ? `${copies} Copies` : '—',
                        },
                      }));
                    }}
                  />
                  <Input
                    label="Timeline"
                    placeholder="25-30 Working Days"
                    value={draft.publishingTimeline}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, publishingTimeline: e.target.value }))
                    }
                  />
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-xs font-semibold text-[#334155]">
                    <span>What&apos;s Included (One item per line)</span>
                    <textarea
                      rows={5}
                      value={servicesText}
                      onChange={(e) => setServicesText(e.target.value)}
                      className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs font-normal leading-relaxed text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5 text-xs font-semibold text-[#334155]">
                    <span>Not Included (Optional — one item per line)</span>
                    <textarea
                      rows={5}
                      placeholder="Leave empty if all core services are included"
                      value={excludedText}
                      onChange={(e) => setExcludedText(e.target.value)}
                      className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs font-normal leading-relaxed text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                    />
                  </label>
                </div>

                <div className="rounded-xl border border-[#DCE4EF] bg-[#F8FAFC]">
                  <button
                    type="button"
                    onClick={() => setShowComparisonFields((v) => !v)}
                    className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-semibold text-[#0A2A66] cursor-pointer"
                  >
                    <span>Comparison Table Row Values (/plans#compare-plans)</span>
                    <ChevronDown
                      className={cn(
                        'size-4 transition-transform',
                        showComparisonFields && 'rotate-180',
                      )}
                    />
                  </button>

                  {showComparisonFields && (
                    <div className="grid grid-cols-1 gap-3 border-t border-[#DCE4EF] p-4 sm:grid-cols-4">
                      <Input
                        label="Format"
                        value={draft.comparison.format ?? ''}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            comparison: { ...p.comparison, format: e.target.value },
                          }))
                        }
                      />
                      <Input
                        label="ISBN & Barcode"
                        placeholder="Included or —"
                        value={draft.comparison.isbn}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            comparison: { ...p.comparison, isbn: e.target.value },
                          }))
                        }
                      />
                      <Input
                        label="Cover Design"
                        value={draft.comparison.coverDesign}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            comparison: { ...p.comparison, coverDesign: e.target.value },
                          }))
                        }
                      />
                      <Input
                        label="Interior Formatting"
                        value={draft.comparison.interiorFormatting ?? ''}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            comparison: { ...p.comparison, interiorFormatting: e.target.value },
                          }))
                        }
                      />
                      <Input
                        label="Manuscript Typing"
                        placeholder="Up to 20,000 Words or —"
                        value={draft.comparison.manuscriptTyping ?? ''}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            comparison: { ...p.comparison, manuscriptTyping: e.target.value },
                          }))
                        }
                      />
                      <Input
                        label="Author Copies Label"
                        value={draft.comparison.authorCopies}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            comparison: { ...p.comparison, authorCopies: e.target.value },
                          }))
                        }
                      />
                      <Input
                        label="Royalty Cell"
                        value={draft.comparison.royalty}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            comparison: { ...p.comparison, royalty: e.target.value },
                          }))
                        }
                      />
                      <Input
                        label="Social Media Promotion"
                        placeholder="1 Launch Post or —"
                        value={draft.comparison.socialMedia ?? ''}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            comparison: {
                              ...p.comparison,
                              socialMedia: e.target.value,
                              marketing: e.target.value,
                            },
                          }))
                        }
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-[#EEF2F6] pt-3">
                  {isNewPlan && sortedPlans.length > 0 && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => loadPlanIntoEditor(sortedPlans[0], false)}
                    >
                      Cancel
                    </Button>
                  )}
                  <Button type="submit" variant="primary" loading={saving}>
                    {isNewPlan ? 'Create & Publish Plan' : 'Save Plan Changes'}
                  </Button>
                </div>
              </div>
            </form>

            <div className="xl:col-span-4">
              <section className={cardClass}>
                <div className="flex items-center justify-between border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3">
                  <span className="text-xs font-semibold text-[#0F172A]">
                    /plans Card Preview
                  </span>
                  <Status
                    tone={draft.publicOnWebsite && draft.active ? 'success' : 'neutral'}
                    label={
                      !draft.active
                        ? 'Inactive'
                        : draft.publicOnWebsite
                          ? 'Live on /plans'
                          : 'Internal Only'
                    }
                  />
                </div>

                <div className="p-5">
                  <article
                    className={cn(
                      'rounded-2xl border bg-white p-5',
                      draft.popular ? 'border-[#CE6C2F]/70' : 'border-[#E2EAF5]',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#53647C]">
                        {(draft.series ?? resolvePlanSeries(draft)) === 'ebook'
                          ? 'Elite Series · eBook'
                          : 'Infinity Series · Print + eBook'}
                      </span>
                      {draft.badgeLabel.trim() && (
                        <span className="rounded-full bg-[#FAF4EC] px-2.5 py-0.5 text-xs font-medium text-[#AD5528]">
                          {draft.badgeLabel.trim()}
                        </span>
                      )}
                    </div>

                    <h3 className="mt-3 font-serif text-2xl font-semibold tracking-tight text-[#0A2A66]">
                      {draft.planName || 'Plan Name'}
                    </h3>
                    {(draft.subtitle || draft.tagline) && (
                      <p className="mt-1 text-xs text-[#53647C]">
                        {draft.subtitle || draft.tagline}
                      </p>
                    )}
                    {draft.bestFor && (
                      <p className="mt-1 text-[11px] text-[#64748B]">{draft.bestFor}</p>
                    )}

                    <div className="mt-4 border-y border-[#EEF2F6] py-3 tabular-nums">
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-semibold text-[#0A2A66]">
                          {formatInrPaise(liveTax.netEnteredPaise)}
                        </span>
                        {liveMrpPaise && (
                          <span className="text-xs text-[#53647C] line-through">
                            {formatInrPaise(liveMrpPaise)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-[#53647C]">
                        One-time fee ({liveTax.priceSuffixLabel}) · Final:{' '}
                        {formatInrPaise(liveTax.payableTotalPaise)}
                      </p>
                      {simulatedPromo && simulatedPromo.ok && (
                        <p className="mt-1 text-[11px] font-medium text-[#166534]">
                          With {simulatedPromo.code}:{' '}
                          {formatInrPaise(simulatedPromo.breakdown.payableTotalPaise)}
                        </p>
                      )}
                    </div>

                    <p className="mt-3 text-xs font-semibold text-[#0A2A66]">
                      Author royalty: {draft.royaltyTerms}
                    </p>
                    <ul className="mt-2.5 space-y-1.5 text-xs text-[#1D1D1F]">
                      {servicesText
                        .split('\n')
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .slice(0, 5)
                        .map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check className="mt-0.5 size-3.5 shrink-0 text-[#AD5528]" />
                            <span>{feat}</span>
                          </li>
                        ))}
                    </ul>
                  </article>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: CLEAN PROMO CODES STUDIO                                   */}
      {/* ================================================================= */}
      {activeTab === 'promo-codes' && (
        <div>
          {isConnectedAdmin && publishingApi?.configured ? (
            <PromoCodes api={publishingApi} />
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <form
                onSubmit={handleSavePreviewPromo}
                className={cn(cardClass, 'lg:col-span-5 p-5 space-y-3.5')}
              >
                <h2 className="text-sm font-bold text-[#0F172A]">Create Promo Code</h2>
                <Input
                  label="Code"
                  required
                  placeholder="WELCOME10"
                  value={pCode}
                  onChange={(e) => setPCode(e.target.value.toUpperCase())}
                />
                <div className="grid grid-cols-2 gap-3">
                  <Select
                    label="Type"
                    value={pKind}
                    onValueChange={(v) => setPKind(v as 'percent' | 'fixed')}
                    options={[
                      { value: 'percent', label: 'Percentage (%)' },
                      { value: 'fixed', label: 'Flat Rupees (₹)' },
                    ]}
                  />
                  <Input
                    label={pKind === 'percent' ? 'Discount %' : 'Discount ₹'}
                    type="number"
                    min={1}
                    required
                    value={pValue}
                    onChange={(e) => setPValue(e.target.value)}
                  />
                </div>
                <Select
                  label="Applicable Plan"
                  value={pPlanId}
                  onValueChange={setPPlanId}
                  options={[
                    { value: 'all', label: 'All Plans' },
                    ...sortedPlans.map((p) => ({ value: p.planId, label: p.planName })),
                  ]}
                />
                <Input
                  label="Author Email (Optional)"
                  placeholder="Any author"
                  value={pEmail}
                  onChange={(e) => setPEmail(e.target.value)}
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Max Uses"
                    type="number"
                    min={1}
                    value={pMaxUses}
                    onChange={(e) => setPMaxUses(e.target.value)}
                  />
                  <Input
                    label="Expiry Date"
                    type="date"
                    value={pExpiresAt}
                    onChange={(e) => setPExpiresAt(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="primary" className="w-full">
                  Save Code
                </Button>
              </form>

              <section className={cn(cardClass, 'lg:col-span-7')}>
                <div className="flex items-center justify-between border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    Promo Codes ({previewMode ? 'Preview' : 'Local'})
                  </h2>
                  <span className="text-xs font-semibold text-[#0A2A66] tabular-nums">
                    {previewPromos.length}
                  </span>
                </div>
                <ul className="divide-y divide-[#EEF2F6]">
                  {previewPromos.map((offer) => (
                    <li
                      key={offer.code}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded-lg bg-[#EEF3FB] px-2.5 py-1 font-mono text-sm font-bold text-[#0A2A66]">
                            {offer.code}
                          </span>
                          <strong className="text-sm text-[#166534]">
                            {offer.kind === 'percent' ? `${offer.value}% OFF` : `₹${offer.value} OFF`}
                          </strong>
                          <Status
                            tone={offer.active ? 'success' : 'neutral'}
                            label={offer.active ? 'Active' : 'Paused'}
                          />
                        </div>
                        <p className="text-[#64748B]">
                          {offer.planId === 'all' ? 'All Plans' : offer.planId} · {offer.uses}/
                          {offer.maxUses} used · Exp {offer.expiresAt}
                          {offer.email ? ` · ${offer.email}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            const next = previewPromos.map((r) =>
                              r.code === offer.code ? { ...r, active: !r.active } : r,
                            );
                            setPreviewPromos(next);
                            writePreviewPromos(next);
                          }}
                        >
                          {offer.active ? 'Pause' : 'Enable'}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          leadingIcon={<Trash2 className="size-3.5" />}
                          onClick={() => {
                            const next = previewPromos.filter((r) => r.code !== offer.code);
                            setPreviewPromos(next);
                            writePreviewPromos(next);
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
