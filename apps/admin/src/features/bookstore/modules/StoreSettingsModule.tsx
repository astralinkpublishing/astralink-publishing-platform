import { useState } from 'react';
import { CheckCircle2, Lock, Package, Server, Settings, ShieldCheck, XCircle } from 'lucide-react';
import {
  Button as DsButton,
  Input as DsInput,
  PageHeader as DsPageHeader,
  Section as DsSection,
  Status as DsStatus,
} from '../../../design-system';
import type {
  LiveCommerceStatus,
  LivePublishingPlan,
} from '../../../integration/commerceAdminClient';
import { getPermissionsForRole } from '../bookstoreStore';
import type {
  ActionResult,
  BookstoreState,
  CatalogueConfiguration,
  StorePreferences,
} from '../types';

export default function StoreSettingsModule({
  state,
  onSaveSettings,
  liveStatus,
  livePlans,
  onSavePlan,
}: {
  state: BookstoreState;
  onSaveSettings: (
    preferences: StorePreferences,
    catalogueConfig: CatalogueConfiguration,
  ) => ActionResult;
  liveStatus?: LiveCommerceStatus | null;
  livePlans?: LivePublishingPlan[];
  onSavePlan?: (
    productId: string,
    patch: {
      title?: string;
      subtitle?: string;
      priceInr?: number;
      originalPriceInr?: number | null;
      gstRatePercent?: number;
      sacCode?: string;
      status?: 'published' | 'draft';
      features?: string[];
    },
  ) => Promise<ActionResult>;
}) {
  const perms = getPermissionsForRole(state.role);
  const [prefs, setPrefs] = useState<StorePreferences>(state.preferences);
  const [catCfg, setCatCfg] = useState<CatalogueConfiguration>(state.catalogueConfig);
  const [err, setErr] = useState('');
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planDraft, setPlanDraft] = useState<{
    title: string;
    subtitle: string;
    priceInr: number;
    originalPriceInr: string;
    gstRatePercent: number;
    sacCode: string;
    status: 'published' | 'draft';
    featuresText: string;
  } | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);

  const handleSave = () => {
    const res = onSaveSettings(prefs, catCfg);
    setErr(res.ok ? '' : res.message);
  };

  const startEditPlan = (plan: LivePublishingPlan) => {
    setEditingPlanId(plan.id);
    setPlanDraft({
      title: plan.title,
      subtitle: plan.subtitle,
      priceInr: plan.priceInr,
      originalPriceInr: plan.originalPriceInr ? String(plan.originalPriceInr) : '',
      gstRatePercent: plan.gstRatePercent,
      sacCode: plan.sacCode,
      status: plan.status === 'published' ? 'published' : 'draft',
      featuresText: plan.features.join('\n'),
    });
  };

  const submitPlanUpdate = async () => {
    if (!editingPlanId || !planDraft || !onSavePlan) return;
    setSavingPlan(true);
    try {
      const res = await onSavePlan(editingPlanId, {
        title: planDraft.title.trim(),
        subtitle: planDraft.subtitle.trim(),
        priceInr: Number(planDraft.priceInr),
        originalPriceInr: planDraft.originalPriceInr.trim()
          ? Number(planDraft.originalPriceInr)
          : null,
        gstRatePercent: Number(planDraft.gstRatePercent),
        sacCode: planDraft.sacCode.trim(),
        status: planDraft.status,
        features: planDraft.featuresText
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
      });
      if (res.ok) {
        setEditingPlanId(null);
        setPlanDraft(null);
      }
    } finally {
      setSavingPlan(false);
    }
  };

  const permissionRows: Array<{ label: string; allowed: boolean }> = [
    { label: 'Create & edit books / editions', allowed: perms.canManageBooks },
    { label: 'Edit public Author Catalogue profiles', allowed: perms.canManageAuthors },
    { label: 'Manage categories & collections', allowed: perms.canManageCategories },
    { label: 'Adjust warehouse inventory & log movements', allowed: perms.canManageInventory },
    { label: 'Fulfill physical & digital orders / process refunds', allowed: perms.canManageOrders },
    { label: 'Create & toggle discount coupons', allowed: perms.canManageDiscounts },
    { label: 'Configure shipping zones & dispatch SLA', allowed: perms.canManageShipping },
    { label: 'Curate homepage flyers (max 3) & storefront shelves', allowed: perms.canManageStorefront },
    { label: 'Submit drafts for editorial review', allowed: perms.canSubmitReview },
    { label: 'Approve, publish, withdraw & archive revisions', allowed: perms.canApprovePublication },
    { label: 'Modify store preferences & catalogue configuration', allowed: perms.canManageSettings },
    { label: 'Inspect & export operational reports', allowed: perms.canExportReports },
  ];

  const isLive = !state.isSynthetic && Boolean(liveStatus?.reachable);

  const integrationReadiness = isLive && liveStatus
    ? [
        {
          service: 'Medusa Commerce Admin API',
          authority: `India / ${(liveStatus.indiaRegion?.currency_code || 'INR').toUpperCase()} region · Authoritative products, variants, pricing & stock`,
          status: liveStatus.indiaRegion ? 'Connected (India / INR)' : 'Connected (Region Missing)',
          tone: (liveStatus.indiaRegion ? 'success' : 'warning') as 'success' | 'warning',
        },
        {
          service: 'Publishing Services Sales Channel',
          authority: liveStatus.publishingChannel
            ? `${liveStatus.publishingChannel.name} (${liveStatus.publishingChannel.id})`
            : 'Separate channel for Astralink Publishing Plans',
          status: liveStatus.publishingChannel ? 'Active Channel' : 'Channel Missing',
          tone: (liveStatus.publishingChannel ? 'success' : 'warning') as 'success' | 'warning',
        },
        {
          service: 'Bookstore Sales Channel',
          authority: liveStatus.bookstoreChannel
            ? `${liveStatus.bookstoreChannel.name} (${liveStatus.bookstoreChannel.id})`
            : 'Separate channel for Bookstore titles & editions',
          status: liveStatus.bookstoreChannel ? 'Active Channel' : 'Channel Missing',
          tone: (liveStatus.bookstoreChannel ? 'success' : 'warning') as 'success' | 'warning',
        },
        {
          service: 'Primary Warehouse Stock Location',
          authority: liveStatus.primaryStockLocation
            ? `${liveStatus.primaryStockLocation.name} (${liveStatus.primaryStockLocation.id})`
            : 'Physical book inventory location',
          status: liveStatus.primaryStockLocation ? 'Configured' : 'Not Configured',
          tone: (liveStatus.primaryStockLocation ? 'success' : 'warning') as 'success' | 'warning',
        },
        {
          service: 'Zoho Payments & Zoho Books',
          authority: 'Deferred to subsequent phase · Live checkout disabled',
          status: 'Deferred',
          tone: 'neutral' as const,
        },
      ]
    : [
        {
          service: 'M04 Frontend Synthetic Data Adapter',
          authority: 'In-memory preview store (src/features/bookstore/bookstoreStore.ts)',
          status: 'Active (Synthetic)',
          tone: 'info' as const,
        },
        {
          service: 'Central Catalogue Contract (bookstore.v1)',
          authority: 'Shared contract aligned with Main /api/bookstore/v1/catalogue',
          status: 'Contract Ready',
          tone: 'success' as const,
        },
        {
          service: 'Medusa Commerce Admin API',
          authority: 'Authoritative products, variants, INR pricing, inventory & orders',
          status: 'Pending Live Transport',
          tone: 'warning' as const,
        },
        {
          service: 'Zoho Invoice & Payments Reconciliation',
          authority: 'Deferred to subsequent phase · Live checkout disabled',
          status: 'Deferred',
          tone: 'neutral' as const,
        },
      ];

  return (
    <div className="space-y-5">
      {isLive && Array.isArray(livePlans) && (
        <DsSection
          title="Publishing Plans & Included Services (Medusa Publishing Services Channel)"
          description="Manage publishing package titles, INR pricing, GST/SAC metadata, included services, and publication status. Updates reflect on Main without rebuilding."
          icon={<Package size={18} />}
        >
          {livePlans.length === 0 ? (
            <p className="text-[13px] text-[var(--ds-text-muted)]">
              No publishing plans found in Medusa yet. Run the Medusa seed script or create plan products in the Publishing Services channel.
            </p>
          ) : (
            <div className="space-y-3">
              {livePlans.map((plan) => (
                <div
                  key={plan.id}
                  className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <strong className="text-[14px] text-[var(--ds-navy)]">{plan.title}</strong>
                        <DsStatus
                          tone={plan.status === 'published' ? 'success' : 'warning'}
                          label={plan.status}
                        />
                      </div>
                      <p className="text-[12px] text-[var(--ds-text-muted)]">
                        {plan.subtitle} · ₹{plan.priceInr.toLocaleString('en-IN')} (+{plan.gstRatePercent}% GST · SAC {plan.sacCode}) · SKU {plan.sku || 'N/A'}
                      </p>
                    </div>
                    {perms.canApprovePublication && onSavePlan && (
                      <DsButton size="sm" variant="secondary" onClick={() => startEditPlan(plan)}>
                        Edit Plan
                      </DsButton>
                    )}
                  </div>
                  {editingPlanId === plan.id && planDraft && (
                    <div className="mt-4 space-y-3 border-t border-[var(--ds-border-subtle)] pt-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <DsInput
                          label="Plan Title"
                          value={planDraft.title}
                          onChange={(e) => setPlanDraft({ ...planDraft, title: e.target.value })}
                        />
                        <DsInput
                          label="Subtitle"
                          value={planDraft.subtitle}
                          onChange={(e) => setPlanDraft({ ...planDraft, subtitle: e.target.value })}
                        />
                        <DsInput
                          label="Selling Price (INR)"
                          type="number"
                          min={1}
                          value={planDraft.priceInr}
                          onChange={(e) =>
                            setPlanDraft({ ...planDraft, priceInr: Number(e.target.value) })
                          }
                        />
                        <DsInput
                          label="Original Strike Price (INR, optional)"
                          type="number"
                          value={planDraft.originalPriceInr}
                          onChange={(e) =>
                            setPlanDraft({ ...planDraft, originalPriceInr: e.target.value })
                          }
                        />
                        <DsInput
                          label="GST Rate (%)"
                          type="number"
                          min={0}
                          max={28}
                          value={planDraft.gstRatePercent}
                          onChange={(e) =>
                            setPlanDraft({ ...planDraft, gstRatePercent: Number(e.target.value) })
                          }
                        />
                        <DsInput
                          label="SAC Tax Code"
                          value={planDraft.sacCode}
                          onChange={(e) => setPlanDraft({ ...planDraft, sacCode: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[12px] font-medium text-[var(--ds-text)]">
                          Included Services (one per line)
                        </label>
                        <textarea
                          rows={4}
                          className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-2.5 text-[12px]"
                          value={planDraft.featuresText}
                          onChange={(e) =>
                            setPlanDraft({ ...planDraft, featuresText: e.target.value })
                          }
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <select
                          aria-label="Plan publication status"
                          value={planDraft.status}
                          onChange={(e) =>
                            setPlanDraft({
                              ...planDraft,
                              status: e.target.value === 'published' ? 'published' : 'draft',
                            })
                          }
                          className="h-9 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-2.5 text-[12px]"
                        >
                          <option value="published">Published (Live on Main)</option>
                          <option value="draft">Draft (Hidden)</option>
                        </select>
                        <div className="flex gap-2">
                          <DsButton
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setEditingPlanId(null);
                              setPlanDraft(null);
                            }}
                          >
                            Cancel
                          </DsButton>
                          <DsButton
                            size="sm"
                            variant="primary"
                            disabled={savingPlan}
                            onClick={() => void submitPlanUpdate()}
                          >
                            {savingPlan ? 'Saving…' : 'Save to Medusa'}
                          </DsButton>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </DsSection>
      )}

      <DsPageHeader
        kicker="CONFIGURATION & READINESS"
        title="Store Settings"
        subtitle="Manage store identity, catalogue contract governance, integration readiness indicators, and active RBAC permissions."
        meta={[
          `Currency: ${prefs.currency}`,
          `API: ${catCfg.apiVersion}`,
          `Active Role: ${state.role}`,
        ]}
        primaryAction={
          <DsButton
            variant="primary"
            size="sm"
            disabled={!perms.canManageSettings}
            leadingIcon={<Settings size={14} />}
            onClick={handleSave}
          >
            Save Settings
          </DsButton>
        }
      />

      {!perms.canManageSettings && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[var(--radius-control-lg)] border border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] px-4 py-2.5 text-[12px] text-[var(--ds-warning-text)]"
        >
          <Lock size={14} />
          <span>
            Store settings are read-only for role <strong>{state.role}</strong>. Switch to Catalogue Publisher to edit.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Store Preferences */}
        <DsSection
          title="Store Preferences"
          description="Public storefront branding, customer support contacts, and Indian GST/invoice defaults."
        >
          <div className="space-y-3">
            {err && (
              <p role="alert" className="text-[12px] font-medium text-[var(--ds-danger-text)]">
                {err}
              </p>
            )}
            <DsInput
              label="Storefront Display Name"
              disabled={!perms.canManageSettings}
              value={prefs.storeName}
              onChange={(e) => setPrefs((p) => ({ ...p, storeName: e.target.value }))}
            />
            <DsInput
              label="Legal Publishing Entity"
              disabled={!perms.canManageSettings}
              value={prefs.legalEntityName}
              onChange={(e) => setPrefs((p) => ({ ...p, legalEntityName: e.target.value }))}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <DsInput
                label="Support Email"
                type="email"
                disabled={!perms.canManageSettings}
                value={prefs.supportEmail}
                onChange={(e) => setPrefs((p) => ({ ...p, supportEmail: e.target.value }))}
              />
              <DsInput
                label="Support Phone"
                disabled={!perms.canManageSettings}
                value={prefs.supportPhone}
                onChange={(e) => setPrefs((p) => ({ ...p, supportPhone: e.target.value }))}
              />
              <DsInput
                label="GSTIN (Preview)"
                disabled={!perms.canManageSettings}
                value={prefs.gstin}
                onChange={(e) => setPrefs((p) => ({ ...p, gstin: e.target.value }))}
              />
              <DsInput
                label="Invoice Number Prefix"
                disabled={!perms.canManageSettings}
                value={prefs.invoicePrefix}
                onChange={(e) => setPrefs((p) => ({ ...p, invoicePrefix: e.target.value }))}
              />
              <DsInput
                label="Default Low-Stock Threshold"
                type="number"
                min={1}
                disabled={!perms.canManageSettings}
                value={prefs.lowStockDefaultThreshold}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    lowStockDefaultThreshold: Math.max(1, Number(e.target.value)),
                  }))
                }
              />
              <DsInput label="Settlement Currency" disabled value="INR (₹ integer paise)" />
            </div>
          </div>
        </DsSection>

        {/* Catalogue Configuration */}
        <DsSection
          title="Catalogue Configuration"
          description="Governance rules aligned with the M03 Central Catalogue contract."
        >
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <DsInput label="Catalogue Contract Version" disabled value={catCfg.apiVersion} />
              <DsInput label="Public Feed Path" disabled value={catCfg.publicFeedPath} />
            </div>
            <DsInput
              label="Public Feed Cache TTL (Seconds)"
              type="number"
              min={30}
              disabled={!perms.canManageSettings}
              value={catCfg.cacheTtlSeconds}
              onChange={(e) =>
                setCatCfg((c) => ({ ...c, cacheTtlSeconds: Math.max(30, Number(e.target.value)) }))
              }
            />
            <div className="space-y-2.5 pt-1 text-[13px]">
              <label className="flex items-center gap-2 font-medium text-[var(--ds-text)]">
                <input
                  type="checkbox"
                  disabled={!perms.canManageSettings}
                  checked={catCfg.requireApprovalBeforePublish}
                  onChange={(e) =>
                    setCatCfg((c) => ({ ...c, requireApprovalBeforePublish: e.target.checked }))
                  }
                />
                Require explicit Publisher approval & digest verification before publish
              </label>
              <label className="flex items-center gap-2 font-medium text-[var(--ds-text)]">
                <input
                  type="checkbox"
                  disabled={!perms.canManageSettings}
                  checked={catCfg.enforceMaxThreeFlyers}
                  onChange={(e) =>
                    setCatCfg((c) => ({ ...c, enforceMaxThreeFlyers: e.target.checked }))
                  }
                />
                Enforce maximum 3 homepage flyers invariant
              </label>
              <label className="flex items-center gap-2 font-medium text-[var(--ds-text)]">
                <input
                  type="checkbox"
                  disabled={!perms.canManageSettings}
                  checked={catCfg.autoSyncMedusaPricing}
                  onChange={(e) =>
                    setCatCfg((c) => ({ ...c, autoSyncMedusaPricing: e.target.checked }))
                  }
                />
                Treat Medusa variant INR pricing as commerce authority
              </label>
              <label className="flex items-center gap-2 font-medium text-[var(--ds-text)]">
                <input
                  type="checkbox"
                  disabled={!perms.canManageSettings}
                  checked={catCfg.allowPreorders}
                  onChange={(e) => setCatCfg((c) => ({ ...c, allowPreorders: e.target.checked }))}
                />
                Allow storefront pre-orders for Approved titles
              </label>
            </div>
          </div>
        </DsSection>
      </div>

      {/* Integration & Service Readiness */}
      <DsSection
        title="Integration Status & Service Readiness Indicators"
        description="Honest transport readiness status for backend handoff. No unverified external endpoints are called."
        icon={<Server size={18} />}
        bodyClassName="p-0"
      >
        <div className="divide-y divide-[var(--ds-border-subtle)]">
          {integrationReadiness.map((item) => (
            <div
              key={item.service}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
            >
              <div>
                <p className="text-[13px] font-semibold text-[var(--ds-text)]">{item.service}</p>
                <p className="text-[12px] text-[var(--ds-text-muted)]">{item.authority}</p>
              </div>
              <DsStatus tone={item.tone} label={item.status} />
            </div>
          ))}
        </div>
      </DsSection>

      {/* Permission Overview */}
      <DsSection
        title={`Permission Overview · Active Role: ${state.role}`}
        description="Switch roles in the top bar to test permission-aware controls across every Bookstore module."
        icon={<ShieldCheck size={18} />}
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {permissionRows.map((row) => (
            <div
              key={row.label}
              className="flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--ds-border)] px-3 py-2 text-[12px]"
            >
              {row.allowed ? (
                <CheckCircle2 size={15} className="shrink-0 text-[var(--ds-success-text)]" />
              ) : (
                <XCircle size={15} className="shrink-0 text-[var(--ds-danger-text)]" />
              )}
              <span className={row.allowed ? 'text-[var(--ds-text)]' : 'text-[var(--ds-text-muted)]'}>
                {row.label}
              </span>
            </div>
          ))}
        </div>
      </DsSection>
    </div>
  );
}
