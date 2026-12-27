export type ZohoPaymentsRegion = 'IN' | 'US';
export type ZohoPaymentsEnv = 'sandbox' | 'live';

export interface ZohoPaymentsConfig {
  env: ZohoPaymentsEnv;
  domain: ZohoPaymentsRegion;
  isTestMode: boolean;
  apiBaseUrl: string;
  oauthTokenUrl: string;
  accountId: string;
  apiKey: string;
  signingKey: string;
  webhookSigningKey: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  staticAccessToken: string;
}

export interface ZohoPaymentsConfigStatus {
  configured: boolean;
  hasWidgetCredentials: boolean;
  hasOAuthCredentials: boolean;
  missingVars: string[];
}

function readEnv(name: string): string {
  return (process.env[name] || '').trim();
}

export function loadZohoPaymentsConfig(): ZohoPaymentsConfig {
  const rawDomain = readEnv('ZOHO_PAYMENTS_DOMAIN').toUpperCase();
  const domain: ZohoPaymentsRegion = rawDomain === 'US' ? 'US' : 'IN';

  const rawEnv = readEnv('ZOHO_PAYMENTS_ENV').toLowerCase();
  // US accounts do not have a sandbox environment; India defaults to sandbox unless explicitly set to live.
  const env: ZohoPaymentsEnv = domain === 'US' ? 'live' : rawEnv === 'live' ? 'live' : 'sandbox';
  const isTestMode = domain === 'IN' && env === 'sandbox';

  const apiBaseUrl =
    domain === 'US'
      ? 'https://payments.zoho.com/api/v1'
      : isTestMode
        ? 'https://paymentssandbox.zoho.in/api/v1'
        : 'https://payments.zoho.in/api/v1';

  const oauthTokenUrl =
    domain === 'US'
      ? 'https://accounts.zoho.com/oauth/v2/token'
      : 'https://accounts.zoho.in/oauth/v2/token';

  const signingKey = readEnv('ZOHO_PAYMENTS_SIGNING_KEY');
  const webhookSigningKey = readEnv('ZOHO_PAYMENTS_WEBHOOK_SIGNING_KEY') || signingKey;

  return {
    env,
    domain,
    isTestMode,
    apiBaseUrl,
    oauthTokenUrl,
    accountId: readEnv('ZOHO_PAYMENTS_ACCOUNT_ID'),
    apiKey: readEnv('ZOHO_PAYMENTS_API_KEY'),
    signingKey,
    webhookSigningKey,
    clientId: readEnv('ZOHO_PAYMENTS_CLIENT_ID'),
    clientSecret: readEnv('ZOHO_PAYMENTS_CLIENT_SECRET'),
    refreshToken: readEnv('ZOHO_PAYMENTS_REFRESH_TOKEN'),
    staticAccessToken: readEnv('ZOHO_PAYMENTS_ACCESS_TOKEN'),
  };
}

export function evaluateZohoPaymentsConfig(config: ZohoPaymentsConfig): ZohoPaymentsConfigStatus {
  const missingVars: string[] = [];

  if (!config.accountId) missingVars.push('ZOHO_PAYMENTS_ACCOUNT_ID');
  if (!config.apiKey) missingVars.push('ZOHO_PAYMENTS_API_KEY');
  if (!config.signingKey) missingVars.push('ZOHO_PAYMENTS_SIGNING_KEY');

  const hasRefreshFlow = Boolean(config.clientId && config.clientSecret && config.refreshToken);
  const hasStaticToken = Boolean(config.staticAccessToken);
  const hasOAuthCredentials = hasRefreshFlow || hasStaticToken;

  if (!hasOAuthCredentials) {
    if (!config.clientId) missingVars.push('ZOHO_PAYMENTS_CLIENT_ID');
    if (!config.clientSecret) missingVars.push('ZOHO_PAYMENTS_CLIENT_SECRET');
    if (!config.refreshToken) missingVars.push('ZOHO_PAYMENTS_REFRESH_TOKEN');
  }

  const hasWidgetCredentials = Boolean(config.accountId && config.apiKey);

  return {
    configured: missingVars.length === 0,
    hasWidgetCredentials,
    hasOAuthCredentials,
    missingVars,
  };
}
