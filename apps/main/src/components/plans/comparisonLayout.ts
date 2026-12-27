import type { PublishingPlan } from '../../data/publishingData';

export type ComparisonSeries = PublishingPlan['series'];

export const comparisonPlans = (plans: PublishingPlan[], series: ComparisonSeries): PublishingPlan[] =>
  plans.filter((plan) => plan.series === series);

export interface PinnedHeaderGeometry { top: number; left: number; width: number }

/** Keep a viewport-pinned comparison header within its own section, even if
 * a hosting wrapper creates a scroll container or transformed ancestor.
 */
export function getPinnedHeaderGeometry(
  bounds: { top: number; bottom: number; left: number; width: number },
  headerHeight: number,
  siteHeaderBottom: number,
): PinnedHeaderGeometry | null {
  const offset = Math.max(0, siteHeaderBottom);
  if (headerHeight <= 0 || bounds.width <= 0 || bounds.top >= offset || bounds.bottom <= offset) return null;
  return { top: Math.min(offset, bounds.bottom - headerHeight), left: bounds.left, width: bounds.width };
}

/** Additional translation only when the native sticky element falls below its
 * intended scroll position; clamp it to the comparison boundary. */
export function getComparisonHeaderOffset(
  bounds: { top: number; bottom: number },
  headerTop: number,
  headerHeight: number,
  navigationBottom: number,
): number {
  const offset = Math.max(0, navigationBottom);
  if (bounds.top >= offset || bounds.bottom <= offset || headerHeight <= 0) return 0;
  return Math.max(0, Math.min(offset, bounds.bottom - headerHeight) - headerTop);
}
