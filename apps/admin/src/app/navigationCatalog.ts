import type { ModuleId } from '../domain/workspace';

export type ShellRoute = ModuleId | 'finance' | 'commercial';

export interface SubmenuSpec {
  slug: string;
  label: string;
  intro?: string;
}

/**
 * Canonical sidebar submenus.
 * Canonical src/domain/workspace.ts remains untouched (8 modules) for test contract compatibility.
 */
export const PUBLISHING_SUBMENUS: Record<ShellRoute, readonly SubmenuSpec[]> = {
  dashboard: [
    { slug: '', label: 'Daily queue' },
    {
      slug: 'my-tasks',
      label: 'My tasks',
      intro: 'Your assigned work, sorted by due date.',
    },
    {
      slug: 'team-tasks',
      label: 'Team tasks',
      intro: 'Review workload, reassign tasks and remove blockers.',
    },
    {
      slug: 'submissions',
      label: 'Author submissions',
      intro: 'A single intake queue for manuscripts, revised files, design briefs and profile changes.',
    },
    {
      slug: 'receivables',
      label: 'Pending dues',
      intro: 'Installments, overdue balances, and follow-ups.',
    },
    {
      slug: 'overdue',
      label: 'Overdue services',
      intro: 'Review delayed deliverables and set an updated author-facing ETA.',
    },
    {
      slug: 'calendar',
      label: 'Publication calendar',
      intro: 'Target release dates, production deadlines, and payment milestones.',
    },
    {
      slug: 'report',
      label: 'Detailed report',
      intro: 'Operational counts and stage distribution across active titles.',
    },
  ],
  authors: [
    {
      slug: '',
      label: 'All Authors',
      intro: 'Canonical author directory and individual profiles.',
    },
    {
      slug: 'enquiries',
      label: 'Enquiries',
      intro: 'Author enquiries, consultations, and conversion pipeline.',
    },
  ],
  projects: [
    { slug: '', label: 'All books' },
    {
      slug: 'active',
      label: 'Active',
      intro: 'Books currently being prepared for publication.',
    },
    {
      slug: 'needs-attention',
      label: 'Needs attention',
      intro: 'Books waiting on corrections, cover updates, or required checks.',
    },
    {
      slug: 'on-hold',
      label: 'On hold',
      intro: 'Books paused until ready to resume production.',
    },
    {
      slug: 'completed',
      label: 'Completed',
      intro: 'Published and completed books.',
    },
  ],
  agreements: [
    { slug: '', label: 'Requests' },
    { slug: 'publishing-plans', label: 'Publishing plans', intro: 'Website plan prices, included services and comparison.' },
    {
      slug: 'in-progress',
      label: 'In Progress',
      intro: 'Agreements under review, being revised, publisher-signed, or awaiting author signature.',
    },
    {
      slug: 'completed',
      label: 'Completed',
      intro: 'Fully executed agreements, final signed PDFs, and permanent execution records.',
    },
  ],
  finance: [],
  commercial: [],
  books: [
    { slug: '', label: 'Catalogue' },
    { slug: 'inventory', label: 'Inventory' },
    { slug: 'storefront', label: 'Storefront' },
  ],
  royalties: [
    { slug: '', label: 'Overview' },
    {
      slug: 'books-statements',
      label: 'Books & Statements',
      intro: 'Automatically registered live books, manual royalty entry, statements, and PDF vouchers.',
    },
    {
      slug: 'payouts',
      label: 'Payouts',
      intro: 'Pending author royalties, bank verification, manual payout recording, and UTR settlement history.',
    },
  ],
  support: [
    { slug: '', label: 'Inbox' },
    {
      slug: 'awaiting-author',
      label: 'Awaiting author',
      intro: 'Threads waiting on an author reply or confirmation.',
    },
    {
      slug: 'resolved',
      label: 'Resolved',
      intro: 'Resolved and closed support conversations.',
    },
    {
      slug: 'assigned-to-me',
      label: 'Assigned to me',
      intro: 'Active author threads assigned for publisher follow-up.',
    },
    {
      slug: 'escalations',
      label: 'Escalations',
      intro: 'Escalate overdue or unresolved author requests.',
    },
    {
      slug: 'saved-replies',
      label: 'Saved replies',
      intro: 'Reusable response templates for common publishing questions.',
    },
    {
      slug: 'help-centre',
      label: 'Help centre',
      intro: 'Author-facing guidance for submissions, agreements, proofs, and royalties.',
    },
  ],
  settings: [
    { slug: '', label: 'General' },
    { slug: 'agreements', label: 'Agreements' },
    { slug: 'appearance', label: 'Appearance' },
    { slug: 'publishing-configuration', label: 'Publishing configuration' },
    { slug: 'team-permissions', label: 'Team & permissions' },
    { slug: 'automation', label: 'Automation' },
    { slug: 'integrations', label: 'Integrations' },
    { slug: 'submission-policy', label: 'Submission policy' },
    { slug: 'access-firebase', label: 'Access & Firebase' },
    { slug: 'security-audit', label: 'Security & audit' },
  ],
};

export function findSubmenu(route: ShellRoute, selected: string): SubmenuSpec | null {
  const list = PUBLISHING_SUBMENUS[route];
  if (!list) return null;
  if (!selected) return list[0] ?? null;
  return list.find((item) => item.slug === selected) ?? null;
}

export function isNonEmptySubmenuSlug(route: ShellRoute, selected: string): boolean {
  if (!selected) return false;
  return PUBLISHING_SUBMENUS[route]?.some((item) => item.slug === selected) ?? false;
}

export function buildSubmenuHref(route: ShellRoute, slug: string): string {
  return slug ? `#/${route}/${slug}` : `#/${route}`;
}
