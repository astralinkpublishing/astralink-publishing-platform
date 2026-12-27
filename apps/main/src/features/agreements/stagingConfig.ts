import {sharedSandbox} from './sharedSandbox';
import production from '../../../firebase-applet-config.json';
import { combinedTarget } from './combinedTarget';
import { validateCanonicalRequestTarget } from './canonicalRequestClient';

export const combinedStaging = import.meta.env?.VITE_COMBINED_STAGING === 'true';
export const combinedConfig = combinedStaging
  ? combinedTarget(import.meta.env.VITE_STAGING_FIREBASE_CONFIG, production.projectId) : undefined;
export function stagingHeaders(): Record<string, string> {
  return combinedConfig ? { 'X-Astralink-Target': combinedConfig.projectId + '/' + combinedConfig.firestoreDatabaseId } : {};
}
export const invoiceFunction = combinedStaging ? 'combined-invoices' : 'invoices';
const productionRequested = import.meta.env?.VITE_PRODUCTION_AGREEMENTS === 'true';
export const stagedAgreementsEnabled = import.meta.env?.VITE_STAGED_AGREEMENTS === 'true';
if ([productionRequested, stagedAgreementsEnabled, combinedStaging].filter(Boolean).length > 1) {
  throw new Error('Select one secure agreement environment per build.');
}
export const productionAgreementsEnabled = productionRequested;
export const secureAgreementsEnabled = combinedStaging || stagedAgreementsEnabled || productionAgreementsEnabled;
export const secureAgreementFunction = combinedStaging ? 'combined-agreements' : stagedAgreementsEnabled ? 'staged-agreements' : 'agreements';

export function requireStagingFirebaseConfig(raw: string | undefined, productionProjectId: string) {
  if (!raw) throw new Error('The staging Firebase configuration is required.');
  const config = JSON.parse(raw);
  if (typeof config.projectId !== 'string' || !config.projectId || (config.projectId === productionProjectId && !(import.meta.env.MODE==='canonical-staging' &&
      import.meta.env.VITE_CANONICAL_PUBLISHING_REQUESTS==='true' && sharedSandbox(config,productionProjectId,productionProjectId))) ||
      typeof config.apiKey !== 'string' || !config.apiKey || typeof config.authDomain !== 'string' || !config.authDomain) {
    throw new Error('Configure a distinct staging Firebase project.');
  }
  return config;
}

// New canonical Admin 30 request flow is opt-in, separate from the legacy checkout.
const explicitCanonicalTarget = import.meta.env?.VITE_CANONICAL_PUBLISHING_REQUESTS === 'true'
  ? validateCanonicalRequestTarget({stagedAgreementsEnabled,combinedStaging,productionAgreementsEnabled,apiUrl:import.meta.env.VITE_CANONICAL_PUBLISHING_API_URL,authorPortalUrl:import.meta.env.VITE_CANONICAL_AUTHOR_PORTAL_URL}) : null;

const devPreviewCanonicalTarget =
  import.meta.env?.DEV === true &&
  import.meta.env?.VITE_DEV_PREVIEW_PUBLISHING_API === 'true' &&
  !productionRequested &&
  !combinedStaging &&
  typeof window !== 'undefined' &&
  Boolean(window.location?.origin)
    ? {
        apiUrl: window.location.origin,
        authorPortalUrl: `${window.location.origin}/author-portal/`,
      }
    : null;

export const canonicalRequestTarget = explicitCanonicalTarget ?? devPreviewCanonicalTarget;

