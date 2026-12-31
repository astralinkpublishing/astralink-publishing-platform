import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Layers,
  Pencil,
  Plus,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import type { PublishingOperationsAdapter } from '../../backend/publishingOperations';
import { AdminModuleStrip } from '../../components/AdminModuleHeader';
import { PromoCodes } from '../promotions/PromoCodes';
import { formatInrPaise } from '../finance/financeModel';
import {
  computePlanTaxBreakdown,
  evaluatePromoOfferLocally,
  readPreviewPromos,
  slugifyPlanId,
  writePreviewPromos,
} from './planCatalogModel';
import type {
  ManagedPublishingPlan,
  PlanCatalogConfig,
  PlanFormatSupport,
  PlanGstMode,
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
    tagline: '',
    active: true,
    publicOnWebsite: true,
    displayOrder: order,
    popular: false,
    badgeLabel: '',
    enteredPricePaise: 1499900,
    mrpPaise: null,
    gstMode: 'exclusive_18',
    defaultRoyaltyPct: 80,
    royaltyTerms: '80% Net Profit Royalty',
    supportedFormats: 'both',
    includedAuthorCopies: 10,
    publishingTimeline: '25-30 Working Days',
    includedServices: [
      'Government of India ISBN registration',
      'Custom cover & interior layout',
      'Amazon India, Flipkart & Sterling Store distribution',
    ],
    deliverables: ['Paperback & eBook release', 'QR Verified Publishing Certificate'],
    comparison: {
      isbn: 'Paperback + eBook',
      coverDesign: 'Custom Options',
      distribution: 'India + Global Digital',
      authorCopies: '10 Copies',
      royalty: '80% Net Profit',
      marketing: 'Launch Creatives',
      support: 'Dedicated Coordinator',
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

  const [editingId, setEditingId] = useState<string>(() => sortedPlans[0]?.planId ?? '__new__');
  const [isNewPlan, setIsNewPlan] = useState(false);
  const [draft, setDraft] = useState<ManagedPublishingPlan>(
    () => sortedPlans[0] ?? createBlankPlan(1),
  );
  const [priceRupees, setPriceRupees] = useState(() =>
    String(Math.round((sortedPlans[0]?.enteredPricePaise ?? 1499900) / 100)),
  );
  const [mrpRupees, setMrpRupees] = useState(() =>
    sortedPlans[0]?.mrpPaise ? String(Math.round(sortedPlans[0].mrpPaise / 100)) : '',
  );
  const [servicesText, setServicesText] = useState(() =>
    (sortedPlans[0]?.includedServices ?? []).join('\n'),
  );
  const [testPromoInput, setTestPromoInput] = useState('');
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
    setDraft(plan);
    setPriceRupees(String(Math.round(plan.enteredPricePaise / 100)));
    setMrpRupees(plan.mrpPaise ? String(Math.round(plan.mrpPaise / 100)) : '');
    setServicesText(plan.includedServices.join('\n'));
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

  const simulatedPromo = useMemo(() => {
    if (!testPromoInput.trim()) return null;
    return evaluatePromoOfferLocally({
      codeInput: testPromoInput,
      planId: draft.planId || slugifyPlanId(draft.planName),
      enteredPricePaise: livePricePaise,
      gstMode: draft.gstMode,
      offers: previewPromos,
    });
  }, [testPromoInput, draft.planId, draft.planName, livePricePaise, draft.gstMode, previewPromos]);

  const liveTax = useMemo(
    () =>
      computePlanTaxBreakdown(
        livePricePaise,
        draft.gstMode,
        simulatedPromo && simulatedPromo.ok ? simulatedPromo.discountPaise : 0,
      ),
    [livePricePaise, draft.gstMode, simulatedPromo],
  );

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

    const updatedPlan: ManagedPublishingPlan = {
      ...draft,
      planId: resolvedId,
      planName: draft.planName.trim(),
      tagline: draft.tagline.trim(),
      enteredPricePaise: livePricePaise,
      mrpPaise: liveMrpPaise,
      royaltyTerms:
        draft.royaltyTerms.trim() || `${draft.defaultRoyaltyPct}% Net Profit Royalty`,
      includedServices: servicesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      comparison: {
        ...draft.comparison,
        authorCopies: `${draft.includedAuthorCopies} Copies`,
        royalty: `${draft.defaultRoyaltyPct}% Net Profit`,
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
      setNotice(
        `Saved "${updatedPlan.planName}" (${liveTax.priceSuffixLabel}). Live across Website & Author Portal.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save plan changes.');
    } finally {
      setSaving(false);
    }
  }

  async function movePlanOrder(planId: string, delta: -1 | 1) {
    const idx = sortedPlans.findIndex((p) => p.planId === planId);
    const swapIdx = idx + delta;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sortedPlans.length) return;
    const copy = [...sortedPlans];
    const [item] = copy.splice(idx, 1);
    copy.splice(swapIdx, 0, item);
    const reindexed = copy.map((p, i) => ({ ...p, displayOrder: i + 1 }));
    await onSaveCatalog({ ...catalog, plans: reindexed, updatedAt: new Date().toISOString() });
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

  const cardClass =
    'overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]';

  return (
    <div className="space-y-5 pb-8">
      <AdminModuleStrip
        ariaLabel="Plans and promo codes"
        tabs={[
          {
            id: 'plans',
            label: '1. Publishing Plans',
            count: sortedPlans.filter((p) => p.active).length,
            active: activeTab === 'plans',
            onSelect: () => onSelectSubTab(''),
          },
          {
            id: 'promo-codes',
            label: '2. Promo Codes',
            active: activeTab === 'promo-codes',
            onSelect: () => onSelectSubTab('promo-codes'),
          },
        ]}
        actions={
          activeTab === 'plans' ? (
            <Button
              type="button"
              size="sm"
              variant="primary"
              leadingIcon={<Plus className="size-4" />}
              onClick={() => loadPlanIntoEditor(createBlankPlan(sortedPlans.length + 1), true)}
            >
              Add New Plan
            </Button>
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
      {/* TAB 1: PUBLISHING PLANS STUDIO                                    */}
      {/* ================================================================= */}
      {activeTab === 'plans' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {sortedPlans.map((plan, idx) => {
              const selected = !isNewPlan && editingId === plan.planId;
              const tax = computePlanTaxBreakdown(plan.enteredPricePaise, plan.gstMode);
              return (
                <div
                  key={plan.planId}
                  className={cn(
                    'flex flex-col justify-between rounded-2xl border bg-white p-4 transition',
                    selected
                      ? 'border-2 border-[#0A2A66] shadow-md'
                      : 'border-[#DCE4EF] hover:border-[#0A2A66]/45',
                    !plan.active && 'opacity-60',
                  )}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-bold text-[#0F172A]">{plan.planName}</span>
                      <div className="flex items-center gap-1">
                        {plan.publicOnWebsite ? (
                          <Status tone="success" label="Website" />
                        ) : (
                          <Status tone="neutral" label="Admin Only" />
                        )}
                      </div>
                    </div>

                    <div className="tabular-nums">
                      {plan.mrpPaise && plan.mrpPaise > plan.enteredPricePaise && (
                        <span className="mr-1.5 text-xs text-[#94A3B8] line-through">
                          {formatInrPaise(plan.mrpPaise)}
                        </span>
                      )}
                      <span className="text-xl font-bold text-[#0A2A66]">
                        {formatInrPaise(plan.enteredPricePaise)}
                      </span>
                      <span className="ml-1 text-[11px] font-semibold text-[#64748B]">
                        {tax.priceSuffixLabel}
                      </span>
                    </div>

                    <div className="text-xs text-[#64748B]">
                      {plan.defaultRoyaltyPct}% Royalty · {plan.includedAuthorCopies} Copies
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-[#EEF2F6] pt-2.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Move ${plan.planName} earlier`}
                        disabled={idx === 0}
                        onClick={() => void movePlanOrder(plan.planId, -1)}
                        className="grid size-7 place-items-center rounded-lg border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowUp className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${plan.planName} later`}
                        disabled={idx === sortedPlans.length - 1}
                        onClick={() => void movePlanOrder(plan.planId, 1)}
                        className="grid size-7 place-items-center rounded-lg border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowDown className="size-3.5" />
                      </button>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant={selected ? 'primary' : 'secondary'}
                      leadingIcon={<Pencil className="size-3.5" />}
                      onClick={() => loadPlanIntoEditor(plan, false)}
                    >
                      {selected ? 'Editing' : 'Edit'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <form onSubmit={(e) => void handleSavePlan(e)} className={cn(cardClass, 'xl:col-span-7')}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                    <Layers className="size-4" />
                  </span>
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    {isNewPlan ? 'Create New Publishing Plan' : `Edit Plan · ${draft.planName}`}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                  <label className="inline-flex items-center gap-1.5 text-[#0F172A]">
                    <input
                      type="checkbox"
                      checked={draft.active}
                      onChange={(e) => setDraft((p) => ({ ...p, active: e.target.checked }))}
                      className="size-4 accent-[#0A2A66]"
                    />
                    <span>Active</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[#0F172A]">
                    <input
                      type="checkbox"
                      checked={draft.publicOnWebsite}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, publicOnWebsite: e.target.checked }))
                      }
                      className="size-4 accent-[#0A2A66]"
                    />
                    <span>Show on Main Website</span>
                  </label>
                </div>
              </div>

              <div className="space-y-4 p-5">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <Input
                    label="Plan Name"
                    required
                    placeholder="e.g. Horizon"
                    value={draft.planName}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        planName: e.target.value,
                        ...(isNewPlan ? { planId: slugifyPlanId(e.target.value) } : {}),
                      }))
                    }
                  />
                  <Input
                    label="Badge (Optional)"
                    placeholder="Most Popular / Best Value"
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

                <Input
                  label="Short Tagline"
                  placeholder="One-line summary shown below plan title"
                  value={draft.tagline}
                  onChange={(e) => setDraft((p) => ({ ...p, tagline: e.target.value }))}
                />

                <div className="grid grid-cols-1 gap-3.5 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5 sm:grid-cols-3">
                  <Input
                    label="Plan Price (₹)"
                    type="number"
                    min={0}
                    required
                    value={priceRupees}
                    onChange={(e) => setPriceRupees(e.target.value)}
                  />
                  <Input
                    label="Strike-through MRP (₹ Optional)"
                    type="number"
                    min={0}
                    placeholder="e.g. 24999"
                    value={mrpRupees}
                    onChange={(e) => setMrpRupees(e.target.value)}
                  />
                  <Select
                    label="GST / Tax Mode"
                    value={draft.gstMode}
                    onValueChange={(v) => setDraft((p) => ({ ...p, gstMode: v as PlanGstMode }))}
                    options={[
                      { value: 'exclusive_18', label: 'GST Excluded (+ 18% GST)' },
                      { value: 'inclusive_18', label: 'GST Included (Incl. 18%)' },
                      { value: 'non_gst', label: 'Non-GST (0% / No GST)' },
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-4">
                  <Input
                    label="Default Royalty %"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={String(draft.defaultRoyaltyPct)}
                    onChange={(e) => {
                      const pct = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                      setDraft((p) => ({
                        ...p,
                        defaultRoyaltyPct: pct,
                        royaltyTerms: `${pct}% Net Profit Royalty`,
                      }));
                    }}
                  />
                  <Input
                    label="Author Copies"
                    type="number"
                    min={0}
                    max={500}
                    value={String(draft.includedAuthorCopies)}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        includedAuthorCopies: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                  />
                  <Select
                    label="Formats"
                    value={draft.supportedFormats}
                    onValueChange={(v) =>
                      setDraft((p) => ({ ...p, supportedFormats: v as PlanFormatSupport }))
                    }
                    options={[
                      { value: 'both', label: 'Paperback + eBook' },
                      { value: 'paperback', label: 'Paperback Only' },
                      { value: 'ebook', label: 'eBook Only' },
                    ]}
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

                <label className="block space-y-1.5 text-xs font-semibold text-[#334155]">
                  <span>Included Services &amp; Features (One bullet per line)</span>
                  <textarea
                    rows={5}
                    value={servicesText}
                    onChange={(e) => setServicesText(e.target.value)}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs font-normal leading-relaxed text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                  />
                </label>

                <div className="flex items-center justify-end gap-2 border-t border-[#EEF2F6] pt-3">
                  <Button type="submit" variant="primary" loading={saving}>
                    {isNewPlan ? 'Create & Publish Plan' : 'Save Plan Changes'}
                  </Button>
                </div>
              </div>
            </form>

            <div className="space-y-4 xl:col-span-5">
              <section className={cardClass}>
                <div className="flex items-center justify-between border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
                    {draft.publicOnWebsite ? (
                      <Eye className="size-4 text-[#0A2A66]" />
                    ) : (
                      <EyeOff className="size-4 text-[#64748B]" />
                    )}
                    <span>Live Website &amp; Portal Card Preview</span>
                  </div>
                  <Status
                    tone={draft.publicOnWebsite ? 'success' : 'neutral'}
                    label={draft.publicOnWebsite ? 'Public' : 'Admin Only'}
                  />
                </div>

                <div className="p-5 space-y-4">
                  <div className="relative rounded-2xl border-2 border-[#0A2A66] bg-gradient-to-b from-[#FAFBFD] to-white p-5 shadow-sm space-y-4">
                    {draft.badgeLabel.trim() && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#0A2A66] px-3 py-0.5 text-[11px] font-bold text-white">
                        <Sparkles className="size-3 text-[#FBBF24]" />
                        {draft.badgeLabel.trim()}
                      </span>
                    )}

                    <div>
                      <h3 className="text-xl font-bold text-[#0F172A]">
                        {draft.planName || 'Plan Title'}
                      </h3>
                      {draft.tagline && (
                        <p className="mt-0.5 text-xs text-[#64748B]">{draft.tagline}</p>
                      )}
                    </div>

                    <div className="border-y border-[#EEF2F6] py-3.5 tabular-nums">
                      {liveMrpPaise && (
                        <div className="text-xs font-medium text-[#94A3B8] line-through">
                          MRP {formatInrPaise(liveMrpPaise)}
                        </div>
                      )}
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-3xl font-extrabold tracking-tight text-[#0A2A66]">
                          {formatInrPaise(liveTax.netEnteredPaise)}
                        </span>
                        <span className="rounded-full bg-[#EEF3FB] px-2.5 py-0.5 text-xs font-semibold text-[#0A2A66]">
                          {liveTax.priceSuffixLabel}
                        </span>
                      </div>

                      <div className="mt-2 space-y-0.5 text-xs text-[#475569]">
                        <div>Taxable Base: {formatInrPaise(liveTax.taxableBasePaise)}</div>
                        {liveTax.gstRatePct > 0 && (
                          <div>18% GST: {formatInrPaise(liveTax.gstAmountPaise)}</div>
                        )}
                        <div className="font-bold text-[#0F172A]">
                          Final Payable After Agreement: {formatInrPaise(liveTax.payableTotalPaise)}
                        </div>
                      </div>
                    </div>

                    <ul className="space-y-2 text-xs text-[#334155]">
                      {servicesText
                        .split('\n')
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .slice(0, 6)
                        .map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check className="mt-0.5 size-3.5 shrink-0 text-[#166534]" />
                            <span>{feat}</span>
                          </li>
                        ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5 space-y-2">
                    <div className="text-xs font-semibold text-[#0F172A]">
                      Test Promo Code Math on This Plan
                    </div>
                    <Input
                      placeholder="Type promo code (e.g. WELCOME10)"
                      value={testPromoInput}
                      onChange={(e) => setTestPromoInput(e.target.value.toUpperCase())}
                    />
                    {simulatedPromo && (
                      <div className="text-xs">
                        {simulatedPromo.ok ? (
                          <span className="font-semibold text-[#166534]">
                            {simulatedPromo.code} saves {formatInrPaise(simulatedPromo.discountPaise)} → Final:{' '}
                            {formatInrPaise(simulatedPromo.breakdown.payableTotalPaise)}
                          </span>
                        ) : (
                          <span className="font-medium text-[#B45309]">{simulatedPromo.error}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: PROMO CODES & WHERE THEY APPLY                             */}
      {/* ================================================================= */}
      {activeTab === 'promo-codes' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                <Tag className="size-4" />
              </span>
              <div>
                <strong className="text-sm text-[#0F172A]">
                  Where Promo Codes Apply Automatically
                </strong>
                <p className="text-[#475569]">
                  Active codes can be applied live by authors on{' '}
                  <strong>Author Portal → + New Book</strong> and on{' '}
                  <strong>Main Website → Publish With Us (Start Online)</strong>.
                </p>
              </div>
            </div>
          </div>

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
                  label="Promo Code"
                  required
                  placeholder="FESTIVE15"
                  value={pCode}
                  onChange={(e) => setPCode(e.target.value.toUpperCase())}
                />
                <div className="grid grid-cols-2 gap-3">
                  <Select
                    label="Discount Type"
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
                    { value: 'all', label: 'All Publishing Plans' },
                    ...sortedPlans.map((p) => ({ value: p.planId, label: p.planName })),
                  ]}
                />
                <Input
                  label="Restrict to Author Email (Optional)"
                  placeholder="Leave blank for any author"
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
                  Save Promo Code
                </Button>
              </form>

              <section className={cn(cardClass, 'lg:col-span-7')}>
                <div className="border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    Active Promo Codes ({previewMode ? 'Preview' : 'Local'})
                  </h2>
                </div>
                <ul className="divide-y divide-[#EEF2F6]">
                  {previewPromos.map((offer) => (
                    <li
                      key={offer.code}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-xs"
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
                          Plan: {offer.planId === 'all' ? 'All Plans' : offer.planId} · Uses:{' '}
                          {offer.uses}/{offer.maxUses} · Expires {offer.expiresAt}
                          {offer.email ? ` · Locked to ${offer.email}` : ''}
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
                          {offer.active ? 'Pause' : 'Activate'}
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
