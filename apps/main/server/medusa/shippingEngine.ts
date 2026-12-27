export type ShippingDeliveryClass =
  | 'digital_only'
  | 'retail_physical'
  | 'mixed'
  | 'author_copies';

export interface ShippingMethodRule {
  id: string;
  name: string;
  carrier: string;
  estimatedDays: string;
  flatRateInr: number;
  weightRatePer500gInr: number;
  freeThresholdInr: number;
  authorCopyFlatRateInr: number;
  codAvailable: boolean;
  active: boolean;
}

export interface ShippingZoneRule {
  id: string;
  name: string;
  regions: string[];
  pincodePrefixes: string[];
  serviceable: boolean;
  methods: ShippingMethodRule[];
}

export interface DispatchSettingsConfig {
  originWarehouseName: string;
  originPincode: string;
  handlingHours: number;
  cutoffTimeIst: string;
  autoAssignAwb: boolean;
  enableCod: boolean;
  maxCodOrderInr: number;
}

export interface ShippingConfigState {
  zones: ShippingZoneRule[];
  dispatch: DispatchSettingsConfig;
}

export interface ShippingQuoteItemInput {
  format: 'paperback' | 'hardcover' | 'ebook';
  quantity: number;
  weightGrams?: number;
  isAuthorCopy?: boolean;
}

export interface ShippingQuoteResult {
  serviceable: boolean;
  pincode: string;
  deliveryClass: ShippingDeliveryClass;
  zoneId: string;
  zoneName: string;
  methodId: string;
  methodName: string;
  carrier: string;
  estimatedDays: string;
  totalWeightGrams: number;
  shippingInr: number;
  freeShippingApplied: boolean;
  freeThresholdInr: number;
  reason?: string;
}

export const DEFAULT_SHIPPING_CONFIG: ShippingConfigState = {
  zones: [
    {
      id: 'zone_rajasthan_ncr',
      name: 'Rajasthan & Delhi NCR',
      regions: ['Rajasthan', 'Delhi', 'Haryana', 'Uttar Pradesh'],
      pincodePrefixes: ['30', '31', '32', '33', '34', '11', '12', '20'],
      serviceable: true,
      methods: [
        {
          id: 'sm_raj_std',
          name: 'Standard Tracked Courier',
          carrier: 'Delhivery Surface',
          estimatedDays: '2–4 business days',
          flatRateInr: 49,
          weightRatePer500gInr: 20,
          freeThresholdInr: 799,
          authorCopyFlatRateInr: 99,
          codAvailable: false,
          active: true,
        },
      ],
    },
    {
      id: 'zone_pan_india_metro',
      name: 'Pan-India Metros & Tier-1',
      regions: ['Maharashtra', 'Karnataka', 'Tamil Nadu', 'Telangana', 'Gujarat', 'West Bengal'],
      pincodePrefixes: ['40', '41', '56', '60', '50', '38', '39', '70'],
      serviceable: true,
      methods: [
        {
          id: 'sm_metro_std',
          name: 'Tracked Air / Surface Parcel',
          carrier: 'BlueDart / Delhivery',
          estimatedDays: '3–6 business days',
          flatRateInr: 65,
          weightRatePer500gInr: 25,
          freeThresholdInr: 999,
          authorCopyFlatRateInr: 149,
          codAvailable: false,
          active: true,
        },
      ],
    },
    {
      id: 'zone_rest_of_india',
      name: 'Rest of India',
      regions: ['All Other Indian States & UTs'],
      pincodePrefixes: ['1', '2', '3', '4', '5', '6', '7', '8'],
      serviceable: true,
      methods: [
        {
          id: 'sm_roi_std',
          name: 'India Post / Surface Courier',
          carrier: 'India Post Registered',
          estimatedDays: '5–8 business days',
          flatRateInr: 85,
          weightRatePer500gInr: 30,
          freeThresholdInr: 1299,
          authorCopyFlatRateInr: 199,
          codAvailable: false,
          active: true,
        },
      ],
    },
  ],
  dispatch: {
    originWarehouseName: 'Astralink Jaipur Press & Warehouse',
    originPincode: '302001',
    handlingHours: 24,
    cutoffTimeIst: '16:00',
    autoAssignAwb: false,
    enableCod: false,
    maxCodOrderInr: 0,
  },
};

export function isValidIndianPincode(pincode: string): boolean {
  return /^[1-9]\d{5}$/.test(pincode.trim());
}

function defaultWeightForFormat(format: ShippingQuoteItemInput['format']): number {
  if (format === 'ebook') return 0;
  if (format === 'hardcover') return 480;
  return 280;
}

export function resolveShippingZoneForPincode(
  pincode: string,
  zones: ShippingZoneRule[],
): ShippingZoneRule | null {
  const cleaned = pincode.trim();
  if (!isValidIndianPincode(cleaned)) return null;

  // Match the longest PIN prefix first so specific zones override broad pan-India zones
  let bestZone: ShippingZoneRule | null = null;
  let bestPrefixLen = -1;

  for (const zone of zones) {
    for (const prefix of zone.pincodePrefixes) {
      const normalized = prefix.trim();
      if (!normalized) continue;
      if (cleaned.startsWith(normalized) && normalized.length > bestPrefixLen) {
        bestZone = zone;
        bestPrefixLen = normalized.length;
      }
    }
  }

  return bestZone;
}

export function calculateShippingQuote(params: {
  pincode?: string;
  subtotalInr: number;
  items: ShippingQuoteItemInput[];
  config?: ShippingConfigState;
}): ShippingQuoteResult {
  const config = params.config || DEFAULT_SHIPPING_CONFIG;
  const pincode = (params.pincode || '').trim();
  const hasDigital = params.items.some((i) => i.format === 'ebook');
  const physicalItems = params.items.filter((i) => i.format !== 'ebook');
  const hasPhysical = physicalItems.length > 0;
  const hasAuthorCopies = physicalItems.some((i) => i.isAuthorCopy);

  // Digital-only eBook orders require zero shipping and no physical courier
  if (!hasPhysical && hasDigital) {
    return {
      serviceable: true,
      pincode,
      deliveryClass: 'digital_only',
      zoneId: 'digital_instant',
      zoneName: 'Digital Delivery',
      methodId: 'digital_entitlement',
      methodName: 'Instant Digital Library Entitlement',
      carrier: 'Astralink Digital Delivery',
      estimatedDays: 'Instant after payment verification',
      totalWeightGrams: 0,
      shippingInr: 0,
      freeShippingApplied: true,
      freeThresholdInr: 0,
    };
  }

  const deliveryClass: ShippingDeliveryClass = hasAuthorCopies
    ? 'author_copies'
    : hasDigital && hasPhysical
      ? 'mixed'
      : 'retail_physical';

  const totalWeightGrams = physicalItems.reduce((sum, item) => {
    const unitWeight =
      typeof item.weightGrams === 'number' && item.weightGrams > 0
        ? item.weightGrams
        : defaultWeightForFormat(item.format);
    return sum + unitWeight * item.quantity;
  }, 0);

  if (!pincode) {
    return {
      serviceable: false,
      pincode: '',
      deliveryClass,
      zoneId: '',
      zoneName: '',
      methodId: '',
      methodName: '',
      carrier: '',
      estimatedDays: '',
      totalWeightGrams,
      shippingInr: 0,
      freeShippingApplied: false,
      freeThresholdInr: 0,
      reason: 'Enter a valid 6-digit Indian PIN code to calculate shipping.',
    };
  }

  if (!isValidIndianPincode(pincode)) {
    return {
      serviceable: false,
      pincode,
      deliveryClass,
      zoneId: '',
      zoneName: '',
      methodId: '',
      methodName: '',
      carrier: '',
      estimatedDays: '',
      totalWeightGrams,
      shippingInr: 0,
      freeShippingApplied: false,
      freeThresholdInr: 0,
      reason: 'Enter a valid 6-digit Indian PIN code (e.g. 302001).',
    };
  }

  const zone = resolveShippingZoneForPincode(pincode, config.zones);
  if (!zone || !zone.serviceable) {
    return {
      serviceable: false,
      pincode,
      deliveryClass,
      zoneId: zone?.id || '',
      zoneName: zone?.name || 'Unserviceable PIN',
      methodId: '',
      methodName: '',
      carrier: '',
      estimatedDays: '',
      totalWeightGrams,
      shippingInr: 0,
      freeShippingApplied: false,
      freeThresholdInr: 0,
      reason: `PIN code ${pincode} is currently outside serviceable delivery zones.`,
    };
  }

  const method = zone.methods.find((m) => m.active) || zone.methods[0];
  if (!method) {
    return {
      serviceable: false,
      pincode,
      deliveryClass,
      zoneId: zone.id,
      zoneName: zone.name,
      methodId: '',
      methodName: '',
      carrier: '',
      estimatedDays: '',
      totalWeightGrams,
      shippingInr: 0,
      freeShippingApplied: false,
      freeThresholdInr: 0,
      reason: `No active shipping method configured for ${zone.name}.`,
    };
  }

  // Weight slabs above the first 500g
  const extraSlabs = Math.max(0, Math.ceil(totalWeightGrams / 500) - 1);
  const weightSurcharge = extraSlabs * Math.max(0, method.weightRatePer500gInr);

  if (deliveryClass === 'author_copies') {
    const authorShipping = Math.max(0, method.authorCopyFlatRateInr) + weightSurcharge;
    return {
      serviceable: true,
      pincode,
      deliveryClass,
      zoneId: zone.id,
      zoneName: zone.name,
      methodId: method.id,
      methodName: `${method.name} (Author Copies)`,
      carrier: method.carrier,
      estimatedDays: method.estimatedDays,
      totalWeightGrams,
      shippingInr: Math.round(authorShipping),
      freeShippingApplied: false,
      freeThresholdInr: 0,
    };
  }

  const freeShippingApplied =
    method.freeThresholdInr > 0 && params.subtotalInr >= method.freeThresholdInr;
  const computedShipping = freeShippingApplied
    ? 0
    : Math.max(0, method.flatRateInr) + weightSurcharge;

  return {
    serviceable: true,
    pincode,
    deliveryClass,
    zoneId: zone.id,
    zoneName: zone.name,
    methodId: method.id,
    methodName: method.name,
    carrier: method.carrier,
    estimatedDays: method.estimatedDays,
    totalWeightGrams,
    shippingInr: Math.round(computedShipping),
    freeShippingApplied,
    freeThresholdInr: method.freeThresholdInr,
  };
}
