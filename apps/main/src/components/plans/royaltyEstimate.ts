export type RoyaltyTier = 75 | 100;
export type EbookPlatform = 'kindle' | 'google';
export const PAPERBACK_COST_DEFAULTS = {
  shipping: 55, packaging: 5, closing: 15, other: 0,
};
export type PaperbackCosts = typeof PAPERBACK_COST_DEFAULTS;

// Astralink planning allowances for black-and-white interiors and paperback
// cover/binding. B5 and 6 × 9 are indicative, not confirmed vendor quotes.
// Market reference: https://kitablane.com/rate-list/
// https://printster.in/print/pricing
export const PAPERBACK_SIZE_RATES = {
  a5: { label: 'A5', dimensions: '148 × 210 mm', pageRate: 0.55, coverCost: 25 },
  trade: { label: '6 × 9 inch', dimensions: '152.4 × 228.6 mm', pageRate: 0.60, coverCost: 35 },
  b5: { label: 'B5', dimensions: '176 × 250 mm', pageRate: 0.70, coverCost: 40 },
  a4: { label: 'A4', dimensions: '210 × 297 mm', pageRate: 0.90, coverCost: 55 },
} as const;
export type PaperbackSize = keyof typeof PAPERBACK_SIZE_RATES;

export const EBOOK_SHARE_DEFAULTS: Record<EbookPlatform, number> = { kindle: 35, google: 52 };

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export function amazonBookReferralRate(price: number) {
  return price <= 250 ? 0 : price <= 500 ? 0.02 : price <= 1000 ? 0.04 : 0.135;
}

function paperbackBreakdown(price: number, pages: number, costs: PaperbackCosts, size: PaperbackSize) {
  const spec = PAPERBACK_SIZE_RATES[size];
  const pageRate = spec.pageRate;
  const interiorCost = round(pages * pageRate);
  const coverCost = spec.coverCost;
  const printCost = round(interiorCost + coverCost);
  const referralFee = round(price * amazonBookReferralRate(price));
  const shipping = round(costs.shipping);
  const packaging = round(costs.packaging);
  const closingFee = round(costs.closing);
  const otherCost = round(costs.other);
  const feeGst = round((referralFee + closingFee + shipping) * 0.18);
  const platformFee = round(referralFee + closingFee + feeGst);
  const totalCost = round(printCost + referralFee + closingFee + shipping + feeGst + packaging + otherCost);
  return { size, pageRate, interiorCost, coverCost, printCost, referralFee, shipping, packaging, closingFee, otherCost, feeGst, platformFee, totalCost };
}

export function calculateRoyaltyEstimate(bookMrp: number, pageCount: number, monthlySales: number, royaltyTier: RoyaltyTier, costs: PaperbackCosts = PAPERBACK_COST_DEFAULTS, size: PaperbackSize = 'a5') {
  const breakdown = paperbackBreakdown(bookMrp, pageCount, costs, size);
  const netProfitPerBook = Math.max(0, round(bookMrp - breakdown.totalCost));
  const authorRoyaltyPerBook = round(netProfitPerBook * royaltyTier / 100);
  const monthlyRoyalty = round(authorRoyaltyPerBook * monthlySales);
  let recommendedMinMrp = 10;
  while (recommendedMinMrp <= 10000 && recommendedMinMrp <= paperbackBreakdown(recommendedMinMrp, pageCount, costs, size).totalCost) recommendedMinMrp += 10;
  return { ...breakdown, netProfitPerBook, authorRoyaltyPerBook, monthlyRoyalty, annualRoyalty: round(monthlyRoyalty * 12), isBelowBreakEven: netProfitPerBook <= 0, recommendedMinMrp };
}

// Use the tax-exclusive list price and the publisher's confirmed net revenue
// percentage. Kindle defaults to non-exclusive 35%; Google India's share is
// account-dependent, so 52% is an editable planning assumption, not a promise.
export function calculateEbookRoyaltyEstimate(priceBeforeTax: number, monthlySales: number, publisherShare: number, digitalDeliveryDeduction = 0) {
  const platformDeduction = round(priceBeforeTax * (1 - publisherShare / 100));
  const deliveryCost = round(digitalDeliveryDeduction);
  const totalCost = round(platformDeduction + deliveryCost);
  const authorRoyaltyPerBook = Math.max(0, round(priceBeforeTax - totalCost));
  const monthlyRoyalty = round(authorRoyaltyPerBook * monthlySales);
  return { platformDeduction, deliveryCost, totalCost, authorRoyaltyPerBook, monthlyRoyalty, annualRoyalty: round(monthlyRoyalty * 12) };
}
