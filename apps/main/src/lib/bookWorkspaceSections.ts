import type { WorkspaceTabId, WorkspaceModuleAccess } from '../features/account/authorProjectWorkspaceClient';

/** Shared top-level sections in both account bundles. Existing record modules remain intact. */
export const BOOK_WORKSPACE_SECTIONS = [
  { id: 'progress', label: 'Progress', modules: ['overview', 'royalties'] },
  { id: 'proofs', label: 'Proofs', modules: ['cover', 'editing', 'production'] },
  { id: 'agreement', label: 'Agreement', modules: ['documents'] },
  { id: 'files', label: 'Files', modules: ['manuscript'] },
  { id: 'links', label: 'Listings', modules: ['distribution'] },
] as const satisfies readonly { id: string; label: string; modules: readonly WorkspaceTabId[] }[];

export type BookSectionId = (typeof BOOK_WORKSPACE_SECTIONS)[number]['id'];

export function sectionForModule(module: WorkspaceTabId): BookSectionId {
  return BOOK_WORKSPACE_SECTIONS.find(section => (section.modules as readonly WorkspaceTabId[]).includes(module))?.id ?? 'progress';
}

export function sectionModules(section: BookSectionId, modules: readonly WorkspaceModuleAccess[]): WorkspaceModuleAccess[] {
  const ids: readonly WorkspaceTabId[] = BOOK_WORKSPACE_SECTIONS.find(item => item.id === section)?.modules ?? [];
  return ids.flatMap(id => modules.filter(module => module.id === id));
}

export function defaultModuleForSection(section: BookSectionId): WorkspaceTabId {
  return BOOK_WORKSPACE_SECTIONS.find(item => item.id === section)?.modules[0] ?? 'overview';
}

export function chooseSectionModule(section: BookSectionId, modules: readonly WorkspaceModuleAccess[]): WorkspaceTabId {
  const items = sectionModules(section, modules);
  return items.find(item => item.availability === 'enabled' && item.pendingCount > 0)?.id
    ?? items.find(item => item.availability === 'enabled')?.id
    ?? defaultModuleForSection(section);
}

const PROJECT_ID = /^[\w-]{1,128}$/;
export type BookRecordsTarget = { projectId: string; section: BookSectionId };

export function bookRecordsHref(projectId: string, section: BookSectionId): string {
  if (!PROJECT_ID.test(projectId)) return '/account?accountTab=publishing';
  return '/account?' + new URLSearchParams({ accountTab: 'publishing', project: projectId, recordSection: section }).toString();
}

/** URL selections never grant entitlement: callers must match the scoped workspace. */
export function readBookRecordsTarget(search: string): BookRecordsTarget | null {
  const params = new URLSearchParams(search);
  const projectId = params.get('project') ?? '';
  if (params.get('accountTab') !== 'publishing' || !PROJECT_ID.test(projectId)) return null;
  const section = BOOK_WORKSPACE_SECTIONS.find(item => item.id === params.get('recordSection'))?.id ?? 'progress';
  return { projectId, section };
}
