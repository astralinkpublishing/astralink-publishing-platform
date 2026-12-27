export type ZohoBooksDomain = 'IN' | 'US' | 'EU' | 'AU' | 'JP' | 'CA' | 'SA' | 'UK';

export interface ZohoBooksConfig {
  organizationId: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  staticAccessToken: string;
  domain: ZohoBooksDomain;
  apiBaseUrl: string;
  accountsBaseUrl: string;
  gstTaxId: string;
  bookTaxId: string;
}

export interface ZohoBooksConfigStatus {
  configured: boolean;
  hasOAuthRefreshFlow: boolean;
  hasStaticAccessToken: boolean;
  missingVars: string[];
}

const DOMAIN_ENDPOINTS: Record<ZohoBooksDomain, { apiBaseUrl: string; accountsBaseUrl: string }> = {
  IN: {
    apiBaseUrl: 'https://www.zohoapis.in/books/v3',
    accountsBaseUrl: 'https://accounts.zoho.in',
  },
  US: {
    apiBaseUrl: 'https://www.zohoapis.com/books/v3',
    accountsBaseUrl: 'https://accounts.zoho.com',
  },
  EU: {
    apiBaseUrl: 'https://www.zohoapis.eu/books/v3',
    accountsBaseUrl: 'https://accounts.zoho.eu',
  },
  AU: {
    apiBaseUrl: 'https://www.zohoapis.com.au/books/v3',
    accountsBaseUrl: 'https://accounts.zoho.com.au',
  },
  JP: {
    apiBaseUrl: 'https://www.zohoapis.jp/books/v3',
    accountsBaseUrl: 'https://accounts.zoho.jp',
  },
  CA: {
    apiBaseUrl: 'https://www.zohoapis.ca/books/v3',
    accountsBaseUrl: 'https://accounts.zohocloud.ca',
  },
  SA: {
    apiBaseUrl: 'https://www.zohoapis.sa/books/v3',
    accountsBaseUrl: 'https://accounts.zoho.sa',
  },
  UK: {
    apiBaseUrl: 'https://www.zohoapis.uk/books/v3',
    accountsBaseUrl: 'https://accounts.zoho.uk',
  },
};

function cleanEnv(value: string | undefined): string {
  return (value ?? '').trim();
}

export function normalizeZohoBooksDomain(raw: string | undefined): ZohoBooksDomain {
  const upper = cleanEnv(raw).toUpperCase();
  if (upper === 'COM' || upper === 'US') return 'US';
  if (upper === 'EU' || upper === 'AU' || upper === 'JP' || upper === 'CA' || upper === 'SA' || upper === 'UK') {
    return upper;
  }
  return 'IN';
}

export function loadZohoBooksConfig(env: NodeJS.ProcessEnv = process.env): ZohoBooksConfig {
  const domain = normalizeZohoBooksDomain(env.ZOHO_BOOKS_DOMAIN);
  const endpoints = DOMAIN_ENDPOINTS[domain];

  return {
    organizationId: cleanEnv(env.ZOHO_BOOKS_ORG_ID),
    clientId: cleanEnv(env.ZOHO_BOOKS_CLIENT_ID),
    clientSecret: cleanEnv(env.ZOHO_BOOKS_CLIENT_SECRET),
    refreshToken: cleanEnv(env.ZOHO_BOOKS_REFRESH_TOKEN),
    staticAccessToken: cleanEnv(env.ZOHO_BOOKS_ACCESS_TOKEN),
    domain,
    apiBaseUrl: endpoints.apiBaseUrl,
    accountsBaseUrl: endpoints.accountsBaseUrl,
    gstTaxId: cleanEnv(env.ZOHO_BOOKS_GST_TAX_ID),
    bookTaxId: cleanEnv(env.ZOHO_BOOKS_BOOK_TAX_ID),
  };
}

export function evaluateZohoBooksConfig(config: ZohoBooksConfig): ZohoBooksConfigStatus {
  const hasOAuthRefreshFlow = Boolean(
    config.clientId && config.clientSecret && config.refreshToken,
  );
  const hasStaticAccessToken = Boolean(config.staticAccessToken);
  const missingVars: string[] = [];

  if (!config.organizationId) {
    missingVars.push('ZOHO_BOOKS_ORG_ID');
  }

  if (!hasOAuthRefreshFlow && !hasStaticAccessToken) {
    if (!config.clientId) missingVars.push('ZOHO_BOOKS_CLIENT_ID');
    if (!config.clientSecret) missingVars.push('ZOHO_BOOKS_CLIENT_SECRET');
    if (!config.refreshToken) missingVars.push('ZOHO_BOOKS_REFRESH_TOKEN');
  }

  return {
    configured: Boolean(config.organizationId) && (hasOAuthRefreshFlow || hasStaticAccessToken),
    hasOAuthRefreshFlow,
    hasStaticAccessToken,
    missingVars,
  };
}
