export const TEST_AUTHORITATIVE_PLAN_CATALOG = Object.freeze({
  infinity_v1: Object.freeze({
    planId: 'infinity_v1', version: '1', active: true,
    planName: 'Infinity',
    basePricePaise: 1_850_000,
    currency: 'INR',
    includedServices: ['ISBN assignment', 'Interior formatting', 'Cover design', 'Print & eBook setup'],
    deliverables: ['Paperback edition', 'eBook edition', '10 author copies'],
    includedAuthorCopies: 10,
    royaltyTerms: '100% net profit royalty',
    publishingTimeline: '45 days',
  }),
  elite_v1: Object.freeze({
    planId: 'elite_v1', version: '1', active: true,
    planName: 'Elite',
    basePricePaise: 3_450_000,
    currency: 'INR',
    includedServices: [
      'ISBN assignment',
      'Copy editing',
      'Premium interior & cover design',
      'Priority distribution setup',
    ],
    deliverables: ['Paperback & Hardcover editions', 'eBook edition', '20 author copies'],
    includedAuthorCopies: 20,
    royaltyTerms: '100% net profit royalty',
    publishingTimeline: '30 days',
  }),
});

