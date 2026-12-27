import type { OpsState } from '../books/distributionModel';
import type { AuthorSubmissionsState } from '../submissions/types';
import {
  appendDeduplicatedNotification,
  createDefaultDraftParts,
  createInitialBookCoverState,
  createInitialIsbnRecords,
  createInitialPublishingProgress,
} from './bookProductionModel';
import type {
  BookCoverState,
  BookDraftPart,
  BookProductionNotification,
  BookProductionState,
  EditionIsbnRecord,
  PublishingProgressState,
} from './bookProductionModel';
import type { Project } from './projectModel';

const STORAGE_KEY = 'astralink.preview.bookProduction.v2';
const NOTIF_STORAGE_KEY = 'astralink.preview.bookNotifications.v2';

type Listener = () => void;
const listeners = new Set<Listener>();

function emitChange() {
  for (const fn of listeners) fn();
}

export function subscribePreviewProduction(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readAllStates(): Record<string, BookProductionState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAllStates(map: Record<string, BookProductionState>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors in restricted browsers
  }
  emitChange();
}

export function getPreviewBookProduction(
  project: Project,
  ops: OpsState,
  submissions?: AuthorSubmissionsState,
): BookProductionState {
  const all = readAllStates();
  const existing = all[project.id];
  if (existing) {
    // Ensure any newly added editions have an ISBN record
    const isbnByEdition: Record<string, EditionIsbnRecord> = {
      ...createInitialIsbnRecords(project),
      ...existing.isbnByEdition,
    };
    return { ...existing, isbnByEdition };
  }
  return {
    projectId: project.id,
    draftParts: createDefaultDraftParts(project),
    cover: createInitialBookCoverState(project, submissions),
    isbnByEdition: createInitialIsbnRecords(project),
    publishing: createInitialPublishingProgress(project, ops),
    revision: 1,
    updatedAt: project.events.at(-1)?.at ?? project.plan.capturedAt ?? null,
  };
}

export function savePreviewBookProduction(
  projectId: string,
  updater: (current: BookProductionState) => BookProductionState,
  fallback: BookProductionState,
): BookProductionState {
  const all = readAllStates();
  const base = all[projectId] ?? fallback;
  const next = updater(base);
  const stamped: BookProductionState = {
    ...next,
    projectId,
    revision: (base.revision ?? 0) + 1,
    updatedAt: new Date().toISOString(),
  };
  writeAllStates({ ...all, [projectId]: stamped });
  return stamped;
}

export function updatePreviewDraftParts(
  project: Project,
  ops: OpsState,
  submissions: AuthorSubmissionsState | undefined,
  draftParts: BookDraftPart[],
) {
  const fallback = getPreviewBookProduction(project, ops, submissions);
  return savePreviewBookProduction(project.id, (cur) => ({ ...cur, draftParts }), fallback);
}

export function updatePreviewCoverState(
  project: Project,
  ops: OpsState,
  submissions: AuthorSubmissionsState | undefined,
  cover: BookCoverState,
) {
  const fallback = getPreviewBookProduction(project, ops, submissions);
  return savePreviewBookProduction(project.id, (cur) => ({ ...cur, cover }), fallback);
}

export function updatePreviewIsbnRecords(
  project: Project,
  ops: OpsState,
  submissions: AuthorSubmissionsState | undefined,
  isbnByEdition: Record<string, EditionIsbnRecord>,
) {
  const fallback = getPreviewBookProduction(project, ops, submissions);
  return savePreviewBookProduction(project.id, (cur) => ({ ...cur, isbnByEdition }), fallback);
}

export function updatePreviewPublishingProgress(
  project: Project,
  ops: OpsState,
  submissions: AuthorSubmissionsState | undefined,
  publishing: PublishingProgressState,
) {
  const fallback = getPreviewBookProduction(project, ops, submissions);
  return savePreviewBookProduction(project.id, (cur) => ({ ...cur, publishing }), fallback);
}

/* -------------------------------------------------------------------------- */
/* Preview Notifications Store                                                */
/* -------------------------------------------------------------------------- */

export function readPreviewNotifications(
  role?: 'admin' | 'author',
  authorId?: string,
): BookProductionNotification[] {
  try {
    const raw = localStorage.getItem(NOTIF_STORAGE_KEY);
    const list: BookProductionNotification[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list.filter((item) => {
      if (role && item.recipientRole !== role) return false;
      if (role === 'author' && authorId && item.authorId !== authorId) return false;
      return true;
    });
  } catch {
    return [];
  }
}

export function pushPreviewNotification(
  input: Omit<BookProductionNotification, 'id' | 'read' | 'readAt' | 'createdAt'>,
): BookProductionNotification[] {
  const all = readPreviewNotifications();
  const next: BookProductionNotification = {
    ...input,
    id: `NTF-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    read: false,
    readAt: null,
    createdAt: new Date().toISOString(),
  };
  const updated = appendDeduplicatedNotification(all, next).slice(0, 100);
  try {
    localStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  emitChange();
  return updated;
}

export function markPreviewNotificationRead(notificationId: string): void {
  const all = readPreviewNotifications();
  const now = new Date().toISOString();
  const updated = all.map((item) =>
    item.id === notificationId ? { ...item, read: true, readAt: item.readAt ?? now } : item,
  );
  try {
    localStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  emitChange();
}

export function markAllPreviewNotificationsRead(role: 'admin' | 'author', authorId?: string): void {
  const all = readPreviewNotifications();
  const now = new Date().toISOString();
  const updated = all.map((item) => {
    if (item.recipientRole !== role) return item;
    if (role === 'author' && authorId && item.authorId !== authorId) return item;
    return { ...item, read: true, readAt: item.readAt ?? now };
  });
  try {
    localStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  emitChange();
}
