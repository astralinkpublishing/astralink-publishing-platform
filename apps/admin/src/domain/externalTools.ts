export interface ExternalToolsConfig {
  zohoInvoiceUrl: string;
  medusaAdminUrl: string;
  storefrontUrl: string;
  sterlingStoreUrl?: string;
  sterlingStoreLabel?: string;
}

const STORAGE_KEY = 'astralink.admin.externalTools.v1';

export const defaultExternalTools: ExternalToolsConfig = {
  zohoInvoiceUrl: '',
  medusaAdminUrl: '',
  storefrontUrl: 'https://astralink.in',
  sterlingStoreUrl: 'https://store.sterling.in',
  sterlingStoreLabel: 'Sterling Store',
};

export function safeHttpsUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function readExternalTools(): ExternalToolsConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<ExternalToolsConfig>;
    const cleanLabel =
      typeof raw.sterlingStoreLabel === 'string' && raw.sterlingStoreLabel.trim()
        ? raw.sterlingStoreLabel.trim().slice(0, 48)
        : defaultExternalTools.sterlingStoreLabel;
    return {
      zohoInvoiceUrl: safeHttpsUrl(raw.zohoInvoiceUrl ?? '') || defaultExternalTools.zohoInvoiceUrl,
      medusaAdminUrl: safeHttpsUrl(raw.medusaAdminUrl ?? ''),
      storefrontUrl: safeHttpsUrl(raw.storefrontUrl ?? '') || defaultExternalTools.storefrontUrl,
      sterlingStoreUrl:
        raw.sterlingStoreUrl === ''
          ? ''
          : safeHttpsUrl(raw.sterlingStoreUrl ?? '') || defaultExternalTools.sterlingStoreUrl,
      sterlingStoreLabel: cleanLabel,
    };
  } catch {
    return { ...defaultExternalTools };
  }
}

export function saveExternalTools(config: ExternalToolsConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Preference remains active for this session.
  }
}
