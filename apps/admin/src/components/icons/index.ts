export { AstralIcon } from './AstralIcon';
export type { AstralIconName, AstralIconProps } from './AstralIcon';

import type { AstralIconName } from './AstralIcon';

/**
 * Canonical semantic mapping for PUBLISHING_SERVICES (shared across Homepage & About Us)
 * so every publishing capability renders the exact same icon everywhere on the site.
 */
export const SERVICE_ICON_MAP: Record<string, AstralIconName> = {
  '01': 'cover-design',
  '02': 'interior-typesetting',
  '03': 'isbn-barcode',
  '04': 'ebook-publishing',
  '05': 'paperback-ebook',
  '06': 'distribution',
  '07': 'launch-promotion',
};

/**
 * Canonical semantic mapping for FAQ_CATEGORIES so each FAQ section displays
 * the same icon used for that concept elsewhere on the site.
 */
export const FAQ_CATEGORY_ICON_MAP: Record<string, AstralIconName> = {
  'getting-started': 'editorial-desk',
  'plans-pricing': 'transparent-pricing',
  'timeline-revisions': 'proof-approval',
  'royalties-portal': 'royalty-tracking',
  'isbn-copyright': 'copyright',
  distribution: 'distribution',
  'refunds-support': 'author-support',
};
