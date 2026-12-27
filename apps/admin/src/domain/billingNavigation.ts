export const billingSections = [
  { id: 'invoices', label: 'Zoho invoices & receipts', group: 'ZOHO INVOICE' },
  { id: 'ledger', label: 'Transaction ledger', group: 'FINANCE' },
  { id: 'expenses', label: 'Purchases & expenses', group: 'FINANCE' },
  { id: 'reports', label: 'Finance reports', group: 'FINANCE' },
  { id: 'profitability', label: 'Profitability', group: 'FINANCE' },
] as const;

export type BillingSection = (typeof billingSections)[number]['id'];

export function billingSectionFromHash(hash: string): BillingSection {
  const parts = hash.replace(/^#\/?/, '').split('/');
  if (parts[0] !== 'billing' || parts[1] !== 'view') return 'invoices';
  return billingSections.find((x) => x.id === parts[2])?.id ?? 'invoices';
}

export function billingSectionHash(section: BillingSection) {
  return section === 'invoices' ? '#/billing' : '#/billing/view/' + section;
}
