export const modules = [
  { id: 'dashboard', title: 'Today', subtitle: 'Daily publishing queue, approvals, deadlines and active work.' },
  { id: 'authors', title: 'Authors', subtitle: 'Enquiries, follow-ups and author profiles.' },
  { id: 'projects', title: 'Projects', subtitle: 'Manage each book from manuscript to publication.' },
  { id: 'agreements', title: 'Agreements', subtitle: 'Draft, invite, approve and track publishing agreements.' },
  { id: 'books', title: 'Books', subtitle: 'Print runs, author copy entitlements and courier dispatch.' },
  { id: 'royalties', title: 'Royalties', subtitle: 'Channel sales statements and author royalty settlements.' },
  { id: 'support', title: 'Support', subtitle: 'Track author requests and responses.' },
  { id: 'settings', title: 'Settings', subtitle: 'Optional links, appearance and Firebase.' },
] as const;
export type ModuleId = typeof modules[number]['id'];
export type LegacyModuleId = ModuleId | 'billing';
export function parseRoute(hash: string): ModuleId {
  const id = hash.replace(/^#\/?/, '').split('/')[0];
  return modules.find(m => m.id === id)?.id ?? 'dashboard';
}
export function money(paise: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(paise / 100);
}
export function outstanding(total: number, received: number) { return Math.max(0, total - received); }
export type RecordRow = { id: string; name: string; detail: string; status: string; amount?: number; note: string };
export function matches(row: RecordRow, query: string) {
  const q = query.trim().toLocaleLowerCase();
  return [row.id, row.name, row.detail, row.status].some(value => value.toLocaleLowerCase().includes(q));
}
