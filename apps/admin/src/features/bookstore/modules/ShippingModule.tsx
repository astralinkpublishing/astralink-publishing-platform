import { useState } from 'react';
import { Edit3, Plus, Settings2, Truck } from 'lucide-react';
import {
  Button as DsButton,
  Dialog as DsDialog,
  Input as DsInput,
  PageHeader as DsPageHeader,
  Section as DsSection,
  Status as DsStatus,
} from '../../../design-system';
import { formatInr, getPermissionsForRole } from '../bookstoreStore';
import type {
  ActionResult,
  BookstoreState,
  DispatchSettings,
  ShippingZone,
} from '../types';

export default function ShippingModule({
  state,
  loading,
  onSaveZone,
  onSaveDispatchSettings,
}: {
  state: BookstoreState;
  loading: boolean;
  onSaveZone: (zone: Omit<ShippingZone, 'id'> & { id?: string }) => ActionResult<ShippingZone>;
  onSaveDispatchSettings: (next: DispatchSettings) => ActionResult;
}) {
  const perms = getPermissionsForRole(state.role);
  const [dispatchForm, setDispatchForm] = useState<DispatchSettings>(state.dispatchSettings);
  const [dispatchErr, setDispatchErr] = useState('');

  // Zone modal
  const [zoneOpen, setZoneOpen] = useState(false);
  const [zoneId, setZoneId] = useState<string | undefined>(undefined);
  const [zoneName, setZoneName] = useState('');
  const [zoneRegions, setZoneRegions] = useState('');
  const [zonePrefixes, setZonePrefixes] = useState('');
  const [zoneServiceable, setZoneServiceable] = useState(true);
  const [methodName, setMethodName] = useState('Standard Tracked Courier');
  const [methodCarrier, setMethodCarrier] = useState('Delhivery Surface');
  const [methodDays, setMethodDays] = useState('3–5 business days');
  const [methodRateRupees, setMethodRateRupees] = useState('65');
  const [methodFreeRupees, setMethodFreeRupees] = useState('999');
  const [methodCod, setMethodCod] = useState(true);
  const [zoneErr, setZoneErr] = useState('');

  const openZoneModal = (zone?: ShippingZone) => {
    const primaryMethod = zone?.methods[0];
    setZoneId(zone?.id);
    setZoneName(zone?.name ?? '');
    setZoneRegions(zone?.regions.join(', ') ?? '');
    setZonePrefixes(zone?.pincodePrefixes.join(', ') ?? '');
    setZoneServiceable(zone?.serviceable ?? true);
    setMethodName(primaryMethod?.name ?? 'Standard Tracked Courier');
    setMethodCarrier(primaryMethod?.carrier ?? 'Delhivery Surface');
    setMethodDays(primaryMethod?.estimatedDays ?? '3–5 business days');
    setMethodRateRupees(String(Math.round((primaryMethod?.flatRatePaise ?? 6500) / 100)));
    setMethodFreeRupees(String(Math.round((primaryMethod?.freeThresholdPaise ?? 99900) / 100)));
    setMethodCod(primaryMethod?.codAvailable ?? true);
    setZoneErr('');
    setZoneOpen(true);
  };

  const submitZone = () => {
    const existing = zoneId ? state.shippingZones.find((z) => z.id === zoneId) : undefined;
    const primaryMethod = {
      id: existing?.methods[0]?.id ?? `SYN-SM-${Date.now().toString(36)}`,
      name: methodName,
      carrier: methodCarrier,
      estimatedDays: methodDays,
      flatRatePaise: Math.max(0, Math.round(Number(methodRateRupees) * 100)),
      freeThresholdPaise: Math.max(0, Math.round(Number(methodFreeRupees) * 100)),
      codAvailable: methodCod,
      active: true,
    };
    const otherMethods = existing ? existing.methods.slice(1) : [];
    const res = onSaveZone({
      id: zoneId,
      name: zoneName,
      regions: zoneRegions
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      pincodePrefixes: zonePrefixes
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      serviceable: zoneServiceable,
      methods: [primaryMethod, ...otherMethods],
    });
    if (!res.ok) {
      setZoneErr(res.message);
      return;
    }
    setZoneOpen(false);
  };

  const saveDispatch = () => {
    const res = onSaveDispatchSettings(dispatchForm);
    setDispatchErr(res.ok ? '' : res.message);
  };

  return (
    <div className="space-y-5">
      <DsPageHeader
        kicker="LOGISTICS & DELIVERY"
        title="Shipping & Dispatch"
        subtitle="Configure serviceable Indian delivery zones, carrier rates, free-shipping thresholds, and warehouse dispatch SLA settings."
        meta={[
          `${state.shippingZones.filter((z) => z.serviceable).length} serviceable zones`,
          `Origin PIN ${state.dispatchSettings.originPincode}`,
          `${state.dispatchSettings.handlingHours}h handling SLA`,
        ]}
        primaryAction={
          <DsButton
            variant="primary"
            size="sm"
            disabled={!perms.canManageShipping}
            leadingIcon={<Plus size={14} />}
            onClick={() => openZoneModal()}
          >
            Add Shipping Zone
          </DsButton>
        }
      />

      <div className="space-y-4">
        {state.shippingZones.map((zone) => (
          <DsSection
            key={zone.id}
            title={zone.name}
            description={`Regions: ${zone.regions.join(', ')} · Pincode prefixes: ${zone.pincodePrefixes.join(', ')}`}
            loading={loading}
            action={
              <div className="flex items-center gap-2">
                <DsStatus
                  tone={zone.serviceable ? 'success' : 'danger'}
                  label={zone.serviceable ? 'Serviceable' : 'Paused'}
                />
                <DsButton
                  size="sm"
                  variant="secondary"
                  disabled={!perms.canManageShipping}
                  leadingIcon={<Edit3 size={13} />}
                  onClick={() => openZoneModal(zone)}
                >
                  Edit Zone
                </DsButton>
              </div>
            }
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {zone.methods.map((method) => (
                <div
                  key={method.id}
                  className="flex flex-col justify-between rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-3.5 text-[12px]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-[var(--ds-text)]">{method.name}</p>
                      <p className="text-[var(--ds-text-muted)]">
                        {method.carrier} · {method.estimatedDays}
                      </p>
                    </div>
                    <DsStatus
                      tone={method.codAvailable ? 'info' : 'neutral'}
                      label={method.codAvailable ? 'COD Ready' : 'Prepaid Only'}
                      inline
                    />
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[var(--ds-border)] pt-2 tabular-nums">
                    <span>
                      Flat charge: <strong className="text-[var(--ds-navy)]">{formatInr(method.flatRatePaise)}</strong>
                    </span>
                    <span>
                      Free above:{' '}
                      <strong className="text-[var(--ds-success-text)]">
                        {formatInr(method.freeThresholdPaise)}
                      </strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </DsSection>
        ))}
      </div>

      {/* Global Serviceability & Dispatch Settings */}
      <DsSection
        title="Serviceability & Warehouse Dispatch Settings"
        description="Origin warehouse, daily carrier pickup cut-off, and Cash-on-Delivery policy."
        icon={<Settings2 size={18} />}
        action={
          <DsButton
            size="sm"
            variant="primary"
            disabled={!perms.canManageShipping}
            leadingIcon={<Truck size={14} />}
            onClick={saveDispatch}
          >
            Save Dispatch Settings
          </DsButton>
        }
      >
        <div className="space-y-4">
          {dispatchErr && (
            <p role="alert" className="text-[12px] font-medium text-[var(--ds-danger-text)]">
              {dispatchErr}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <DsInput
              label="Origin Warehouse Name"
              disabled={!perms.canManageShipping}
              value={dispatchForm.originWarehouseName}
              onChange={(e) =>
                setDispatchForm((p) => ({ ...p, originWarehouseName: e.target.value }))
              }
            />
            <DsInput
              label="Origin Pincode (6-digit)"
              disabled={!perms.canManageShipping}
              value={dispatchForm.originPincode}
              onChange={(e) => setDispatchForm((p) => ({ ...p, originPincode: e.target.value }))}
            />
            <DsInput
              label="Handling SLA (Hours)"
              type="number"
              min={4}
              disabled={!perms.canManageShipping}
              value={dispatchForm.handlingHours}
              onChange={(e) =>
                setDispatchForm((p) => ({ ...p, handlingHours: Math.max(4, Number(e.target.value)) }))
              }
            />
            <DsInput
              label="Same-Day Cutoff (IST)"
              type="time"
              disabled={!perms.canManageShipping}
              value={dispatchForm.cutoffTimeIst}
              onChange={(e) => setDispatchForm((p) => ({ ...p, cutoffTimeIst: e.target.value }))}
            />
            <DsInput
              label="Max COD Order Cap (₹)"
              type="number"
              min={0}
              disabled={!perms.canManageShipping || !dispatchForm.enableCod}
              value={Math.round(dispatchForm.maxCodOrderPaise / 100)}
              onChange={(e) =>
                setDispatchForm((p) => ({
                  ...p,
                  maxCodOrderPaise: Math.max(0, Number(e.target.value) * 100),
                }))
              }
            />
          </div>
          <div className="flex flex-wrap gap-5">
            <label className="inline-flex items-center gap-2 text-[13px] font-semibold">
              <input
                type="checkbox"
                disabled={!perms.canManageShipping}
                checked={dispatchForm.autoAssignAwb}
                onChange={(e) =>
                  setDispatchForm((p) => ({ ...p, autoAssignAwb: e.target.checked }))
                }
                className="size-4 accent-[var(--ds-navy)]"
              />
              Auto-assign carrier AWB on pack confirmation
            </label>
            <label className="inline-flex items-center gap-2 text-[13px] font-semibold">
              <input
                type="checkbox"
                disabled={!perms.canManageShipping}
                checked={dispatchForm.enableCod}
                onChange={(e) => setDispatchForm((p) => ({ ...p, enableCod: e.target.checked }))}
                className="size-4 accent-[var(--ds-navy)]"
              />
              Enable Cash on Delivery (COD) on serviceable zones
            </label>
          </div>
        </div>
      </DsSection>

      {/* Zone Modal */}
      <DsDialog
        open={zoneOpen}
        onOpenChange={setZoneOpen}
        title={zoneId ? 'Edit Shipping Zone' : 'Add Shipping Zone'}
        maxWidth="lg"
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setZoneOpen(false)}>
              Cancel
            </DsButton>
            <DsButton variant="primary" onClick={submitZone}>
              Save Zone
            </DsButton>
          </>
        }
      >
        <div className="space-y-3">
          {zoneErr && (
            <p role="alert" className="text-[12px] text-[var(--ds-danger-text)]">
              {zoneErr}
            </p>
          )}
          <DsInput
            label="Zone Name"
            required
            value={zoneName}
            onChange={(e) => setZoneName(e.target.value)}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <DsInput
              label="States / Regions (comma-separated)"
              value={zoneRegions}
              onChange={(e) => setZoneRegions(e.target.value)}
            />
            <DsInput
              label="Pincode Prefixes (comma-separated)"
              value={zonePrefixes}
              onChange={(e) => setZonePrefixes(e.target.value)}
            />
            <DsInput
              label="Primary Delivery Method"
              value={methodName}
              onChange={(e) => setMethodName(e.target.value)}
            />
            <DsInput
              label="Carrier Partner"
              value={methodCarrier}
              onChange={(e) => setMethodCarrier(e.target.value)}
            />
            <DsInput
              label="Estimated Transit"
              value={methodDays}
              onChange={(e) => setMethodDays(e.target.value)}
            />
            <DsInput
              label="Flat Shipping Charge (₹)"
              type="number"
              min={0}
              value={methodRateRupees}
              onChange={(e) => setMethodRateRupees(e.target.value)}
            />
            <DsInput
              label="Free Shipping Threshold (₹)"
              type="number"
              min={0}
              value={methodFreeRupees}
              onChange={(e) => setMethodFreeRupees(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-5 pt-1">
            <label className="inline-flex items-center gap-2 text-[13px] font-semibold">
              <input
                type="checkbox"
                checked={zoneServiceable}
                onChange={(e) => setZoneServiceable(e.target.checked)}
              />
              Zone Serviceable
            </label>
            <label className="inline-flex items-center gap-2 text-[13px] font-semibold">
              <input
                type="checkbox"
                checked={methodCod}
                onChange={(e) => setMethodCod(e.target.checked)}
              />
              COD Available
            </label>
          </div>
        </div>
      </DsDialog>
    </div>
  );
}
