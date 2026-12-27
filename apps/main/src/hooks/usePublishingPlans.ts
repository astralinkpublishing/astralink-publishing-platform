import { PUBLISHING_PLANS, type PublishingPlan } from '../data/publishingData';
export type PlansCatalogNoticeTone = 'loading' | 'warning' | 'info';

export interface PlansCatalogNotice {
  tone: PlansCatalogNoticeTone;
  message: string;
  canRetry: boolean;
}

export interface PlansCatalogStatusInput {
  loading: boolean;
  configured: boolean;
  source: 'standard' | 'fallback' | 'medusa';
  syncWarning?: string;
  fetchError?: string;
  planCount: number;
}

/**
 * Derives an honest, user-facing catalogue notice without exposing internal
 * environment variable names or claiming live store sync when fallback data is shown.
 */
export function resolvePlansCatalogNotice(
  input: PlansCatalogStatusInput,
): PlansCatalogNotice | null {
  if (input.loading) {
    return {
      tone: 'loading',
      message: 'Checking current publishing catalogue…',
      canRetry: false,
    };
  }

  if (input.planCount === 0) {
    return {
      tone: 'warning',
      message: 'Publishing plans are temporarily unavailable. Please retry or contact our team.',
      canRetry: true,
    };
  }

  if (input.fetchError) {
    return {
      tone: 'warning',
      message:
        'Publishing catalogue is temporarily unreachable. Showing standard published INR pricing (excl. 18% GST).',
      canRetry: true,
    };
  }

  if (input.source === 'fallback' && input.syncWarning) {
    return {
      tone: 'warning',
      message:
        'Publishing pricing could not be synced right now. Showing standard published INR rates (excl. 18% GST).',
      canRetry: true,
    };
  }

  if (input.source === 'fallback' && !input.configured) {
    return {
      tone: 'info',
      message: 'Showing standard published INR catalogue rates. Final applicable GST (18%) is shown before checkout.',
      canRetry: false,
    };
  }

  return null;
}

export function filterPlansBySeries(
  plans: PublishingPlan[],
  filter: 'all' | 'print' | 'ebook',
): PublishingPlan[] {
  if (filter === 'all') return plans;
  return plans.filter((plan) => plan.series === filter);
}

export interface UsePublishingPlansResult {
  plans: PublishingPlan[];
  loading: boolean;
  configured: boolean;
  source: 'standard' | 'fallback';
  regionId?: string;
  currencyCode: string;
  missingVars: string[];
  syncWarning?: string;
  fetchError?: string;
  refresh: () => Promise<void>;
}

// Display prices only. The publishing API verifies the chosen plan and version.
export function usePublishingPlans(_enabled = true): UsePublishingPlansResult {
  return {
    plans: PUBLISHING_PLANS, loading: false, configured: true, source: 'standard',
    currencyCode: 'INR', missingVars: [], refresh: async () => {},
  };
}
