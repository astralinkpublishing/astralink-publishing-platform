import type { CrmState } from '../features/authors/crmModel.ts';
import type { OpsState } from '../features/books/distributionModel.ts';
import type { CommercialState } from '../features/commercial/types.ts';
import type { AuthorSubmissionsState } from '../features/submissions/types.ts';

export type AppRuntimeMode = 'preview' | 'connected' | 'disconnected';

export interface AppModeInput {
  isConnectedAdmin: boolean;
  isConnectedAuthor: boolean;
  demoMode: boolean;
  isolatedPreview: boolean;
  isDevBuild: boolean;
}

/**
 * Authorizes synthetic operational preview strictly for dedicated preview builds
 * (`ppms-preview`) or local development. Production builds cannot unlock synthetic
 * preview via URL parameters, localStorage flags, or ordinary client toggles.
 */
export function isSyntheticPreviewAuthorized(input: {
  isolatedPreview: boolean;
  isDevBuild: boolean;
}): boolean {
  return Boolean(input.isolatedPreview || input.isDevBuild);
}

/**
 * Single authoritative runtime mode resolver.
 * Connected Firebase sessions always take strict precedence over any demo/preview flag.
 */
export function resolveAppRuntimeMode(input: AppModeInput): AppRuntimeMode {
  if (input.isConnectedAdmin || input.isConnectedAuthor) {
    return 'connected';
  }
  if (input.demoMode && isSyntheticPreviewAuthorized(input)) {
    return 'preview';
  }
  return 'disconnected';
}

export function canMutateSyntheticModule(mode: AppRuntimeMode): boolean {
  return mode === 'preview';
}

export function assertPreviewOnlyMutation(mode: AppRuntimeMode, actionName: string): void {
  if (mode !== 'preview') {
    throw new Error(
      `${actionName} is available only in isolated preview mode until backend persistence and authorization are configured.`,
    );
  }
}

/**
 * Strict Bookstore isolation rule: synthetic Bookstore workspace, role switcher,
 * and preview seed data are ONLY permitted in isolated preview mode.
 */
export function canAccessSyntheticBookstore(mode: AppRuntimeMode): boolean {
  return mode === 'preview';
}

export interface BookstoreWorkspaceAvailability {
  available: boolean;
  reason: 'preview_authorized' | 'connected_backend_unavailable' | 'disconnected_auth_required';
  title: string;
  message: string;
}

export function resolveBookstoreWorkspaceAvailability(
  mode: AppRuntimeMode,
): BookstoreWorkspaceAvailability {
  if (mode === 'preview') {
    return {
      available: true,
      reason: 'preview_authorized',
      title: 'Bookstore preview',
      message: 'Synthetic preview dataset active.',
    };
  }
  if (mode === 'connected') {
    return {
      available: false,
      reason: 'connected_backend_unavailable',
      title: 'Not connected',
      message:
        'Bookstore services are not connected for this live workspace yet. Preview datasets and role switching stay disabled in connected mode.',
    };
  }
  return {
    available: false,
    reason: 'disconnected_auth_required',
    title: 'Sign in required',
    message: 'Sign in as an authorized administrator or open isolated preview mode to continue.',
  };
}

/**
 * Prevents live connected Firebase projects from ever being injected into the
 * synthetic Bookstore workspace.
 */
export function resolveBookstorePublishingProjects<T>(
  mode: AppRuntimeMode,
  projects: readonly T[],
): T[] {
  return mode === 'preview' ? [...projects] : [];
}

/**
 * Structural persistence boundary: synthetic/preview modules (Submissions, Commercial)
 * must NEVER invoke connected Firestore persistence adapters (`syncProjects`, `syncCrm`, etc.).
 */
export function canSyntheticModuleWriteWorkspace(mode: AppRuntimeMode): boolean {
  return mode === 'preview';
}

export function createGuardedWorkspaceAdapter<T>(
  mode: AppRuntimeMode,
  onWorkspaceChange: (next: T) => void,
): (next: T) => boolean {
  return (next: T) => {
    if (!canSyntheticModuleWriteWorkspace(mode)) {
      return false;
    }
    onWorkspaceChange(next);
    return true;
  };
}

export function createEmptyCrmState(): CrmState {
  return { leads: [], authors: [] };
}

export function createEmptyOpsState(): OpsState {
  return { runs: [], included: [], shipments: [], catalogue: [] };
}

export function createEmptySubmissionsState(): AuthorSubmissionsState {
  return {
    manuscripts: [],
    profileUpdates: [],
    profileHistory: [],
    coverBriefs: [],
    discussions: [],
    notifications: [],
    automationLogs: [],
    processedEventIds: [],
    queueAssignees: {},
  };
}

export function createEmptyCommercialState(): CommercialState {
  return {
    requests: [],
    accounts: [],
    copyPricing: [],
    copyOrders: [],
    paymentPlans: [],
    payments: [],
    followUps: [],
    reminderPolicy: {
      enabled: false,
      daysBeforeDue: 3,
      overdueRepeatDays: 5,
      stopWhenCleared: true,
      syntheticOnly: true,
    },
    progressExtensions: {},
  };
}
