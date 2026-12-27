export interface MedusaStoreConfig {
  backendUrl: string;
  publishableKey: string;
  regionId: string;
  salesChannelId: string;
  currencyCode: string;
  collectionHandle: string;
  categoryHandle: string;
  paymentProviderId: string;
  bookstorePublishableKey?: string;
  bookstoreSalesChannelId?: string;
  adminApiToken?: string;
  stockLocationId?: string;
}

export interface MedusaStoreConfigStatus {
  configured: boolean;
  missingVars: string[];
  invalidBackendUrl: boolean;
}

function readEnv(name: string): string {
  return (process.env[name] || '').trim();
}

export function isSafeMedusaBackendUrl(urlString: string, nodeEnv = process.env.NODE_ENV): boolean {
  if (!urlString) return false;
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      nodeEnv !== 'production' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function normalizeMedusaBackendUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (parsed.username || parsed.password) {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function loadMedusaStoreConfig(): MedusaStoreConfig {
  const rawBackendUrl = readEnv('MEDUSA_BACKEND_URL');
  const backendUrl = normalizeMedusaBackendUrl(rawBackendUrl);
  const currencyCode = (readEnv('MEDUSA_CURRENCY_CODE') || 'inr').toLowerCase();

  return {
    backendUrl,
    publishableKey: readEnv('MEDUSA_PUBLISHABLE_KEY'),
    regionId: readEnv('MEDUSA_REGION_ID'),
    salesChannelId: readEnv('MEDUSA_SALES_CHANNEL_ID'),
    currencyCode: /^[a-z]{3}$/.test(currencyCode) ? currencyCode : 'inr',
    collectionHandle: readEnv('MEDUSA_PLANS_COLLECTION_HANDLE'),
    categoryHandle: readEnv('MEDUSA_PLANS_CATEGORY_HANDLE'),
    paymentProviderId: readEnv('MEDUSA_PAYMENT_PROVIDER_ID'),
    bookstorePublishableKey: readEnv('MEDUSA_BOOKSTORE_PUBLISHABLE_KEY'),
    bookstoreSalesChannelId: readEnv('MEDUSA_BOOKSTORE_SALES_CHANNEL_ID'),
    adminApiToken: readEnv('MEDUSA_ADMIN_API_TOKEN'),
    stockLocationId: readEnv('MEDUSA_STOCK_LOCATION_ID'),
  };
}

export function evaluateMedusaStoreConfig(config: MedusaStoreConfig): MedusaStoreConfigStatus {
  const missingVars: string[] = [];
  const rawBackend = readEnv('MEDUSA_BACKEND_URL');
  const invalidBackendUrl = Boolean(rawBackend && !config.backendUrl);

  if (!config.backendUrl) {
    missingVars.push('MEDUSA_BACKEND_URL');
  }
  if (!config.publishableKey) {
    missingVars.push('MEDUSA_PUBLISHABLE_KEY');
  }

  return {
    configured: missingVars.length === 0,
    missingVars,
    invalidBackendUrl,
  };
}

export function evaluateMedusaBookstoreConfig(config: MedusaStoreConfig): MedusaStoreConfigStatus {
  const missingVars: string[] = [];
  const rawBackend = readEnv('MEDUSA_BACKEND_URL');
  const invalidBackendUrl = Boolean(rawBackend && !config.backendUrl);

  if (!config.backendUrl) {
    missingVars.push('MEDUSA_BACKEND_URL');
  }
  if (!config.bookstorePublishableKey) {
    missingVars.push('MEDUSA_BOOKSTORE_PUBLISHABLE_KEY');
  }

  return {
    configured: missingVars.length === 0,
    missingVars,
    invalidBackendUrl,
  };
}

export function evaluateMedusaAdminConfig(config: MedusaStoreConfig): MedusaStoreConfigStatus {
  const missingVars: string[] = [];
  const rawBackend = readEnv('MEDUSA_BACKEND_URL');
  const invalidBackendUrl = Boolean(rawBackend && !config.backendUrl);

  if (!config.backendUrl) {
    missingVars.push('MEDUSA_BACKEND_URL');
  }
  if (!config.adminApiToken) {
    missingVars.push('MEDUSA_ADMIN_API_TOKEN');
  }

  return {
    configured: missingVars.length === 0,
    missingVars,
    invalidBackendUrl,
  };
}
