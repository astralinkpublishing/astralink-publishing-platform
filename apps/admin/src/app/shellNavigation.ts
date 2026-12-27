import type { ShellRoute } from './navigationCatalog.ts';
import { isNonEmptySubmenuSlug } from './navigationCatalog.ts';

/**
 * Adaptive 3-mode sidebar state, safe preference migration, hover timing constants,
 * and lightweight directory scroll-position restoration for AdminShell.
 */

export type SidebarMode = 'auto' | 'pinned' | 'focus';

export const SHELL_PREF_KEY = 'astralink.admin.shell.v1';

export const SIDEBAR_TIMINGS = {
  hoverEnterDelayMs: 150,
  hoverExitDelayMs: 300,
  transitionMs: 200,
  menuHoverMs: 150,
} as const;

export const SIDEBAR_DIMENSIONS = {
  collapsedWidthPx: 56,
  expandedWidthPx: 224,
} as const;

export interface ShellPref {
  version: 2;
  mode: SidebarMode;
  lastVisibleMode: 'auto' | 'pinned';
}

export const DEFAULT_SHELL_PREF: ShellPref = {
  version: 2,
  mode: 'auto',
  lastVisibleMode: 'auto',
};

/**
 * Safely migrate legacy v1 sidebar preferences ('expanded' | 'rail' | 'auto' | 'hidden')
 * into the 3-mode model ('auto' | 'pinned' | 'focus'). Fresh sessions default to 'auto'.
 */
export function parseAndMigrateShellPref(rawJson: string | null | undefined): ShellPref {
  if (!rawJson) return { ...DEFAULT_SHELL_PREF };
  try {
    const parsed = JSON.parse(rawJson) as {
      version?: unknown;
      mode?: unknown;
      lastVisibleMode?: unknown;
    } | null;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SHELL_PREF };

    const rawLast =
      parsed.lastVisibleMode === 'pinned' || parsed.lastVisibleMode === 'auto'
        ? parsed.lastVisibleMode
        : undefined;

    if (parsed.mode === 'pinned') {
      return { version: 2, mode: 'pinned', lastVisibleMode: 'pinned' };
    }
    if (parsed.mode === 'auto') {
      return { version: 2, mode: 'auto', lastVisibleMode: 'auto' };
    }
    if (parsed.mode === 'focus') {
      return { version: 2, mode: 'focus', lastVisibleMode: rawLast ?? 'auto' };
    }

    // Legacy v1 migrations
    if (parsed.mode === 'expanded') {
      return { version: 2, mode: 'pinned', lastVisibleMode: 'pinned' };
    }
    if (parsed.mode === 'rail') {
      return { version: 2, mode: 'auto', lastVisibleMode: 'auto' };
    }
    if (parsed.mode === 'hidden') {
      return { version: 2, mode: 'focus', lastVisibleMode: rawLast ?? 'auto' };
    }

    return { ...DEFAULT_SHELL_PREF };
  } catch {
    return { ...DEFAULT_SHELL_PREF };
  }
}

export function readShellPref(storage?: Pick<Storage, 'getItem'> | null): ShellPref {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return { ...DEFAULT_SHELL_PREF };
  try {
    return parseAndMigrateShellPref(store.getItem(SHELL_PREF_KEY));
  } catch {
    return { ...DEFAULT_SHELL_PREF };
  }
}

export function writeShellPref(
  pref: ShellPref,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return;
  try {
    store.setItem(SHELL_PREF_KEY, JSON.stringify(pref));
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

export function transitionSidebarMode(current: ShellPref, nextMode: SidebarMode): ShellPref {
  if (nextMode === 'focus') {
    const lastVisible: 'auto' | 'pinned' =
      current.mode === 'pinned' || current.mode === 'auto'
        ? current.mode
        : current.lastVisibleMode;
    return {
      version: 2,
      mode: 'focus',
      lastVisibleMode: lastVisible,
    };
  }
  return {
    version: 2,
    mode: nextMode,
    lastVisibleMode: nextMode,
  };
}

export function toggleFocusModePref(current: ShellPref): ShellPref {
  if (current.mode === 'focus') {
    const restored = current.lastVisibleMode === 'pinned' ? 'pinned' : 'auto';
    return { version: 2, mode: restored, lastVisibleMode: restored };
  }
  return transitionSidebarMode(current, 'focus');
}

export function togglePinModePref(current: ShellPref): ShellPref {
  return current.mode === 'pinned'
    ? transitionSidebarMode(current, 'auto')
    : transitionSidebarMode(current, 'pinned');
}

/**
 * Determine whether a route/selected combination represents a directory/list view
 * whose vertical scroll position should be preserved when navigating back.
 */
export function isDirectoryRoute(route: ShellRoute, selected: string): boolean {
  if (!selected) return true;
  if (
    (route === 'finance' || route === 'commercial') &&
    ['receivables', 'transactions', 'invoices', 'overview', 'payment-history', 'payment-plans'].includes(
      selected,
    )
  ) {
    return true;
  }
  if (route === 'dashboard' && selected === 'queue') return true;
  if (isNonEmptySubmenuSlug(route, selected)) return true;
  if (
    route === 'books' &&
    ['catalogue', 'inventory', 'storefront', 'printing', 'reprints', 'quality-control', 'publication', 'isbn-editions'].includes(
      selected,
    )
  ) {
    return true;
  }
  return false;
}

export function buildScrollRouteKey(route: ShellRoute, selected: string): string {
  const normalized =
    ((route === 'finance' || route === 'commercial') &&
      (selected === 'overview' || selected === 'receivables' || selected === 'payment-plans')) ||
    (route === 'dashboard' && selected === 'queue')
      ? ''
      : selected;
  const canonicalRoute = route === 'commercial' ? 'finance' : route;
  return normalized ? `${canonicalRoute}/${normalized}` : canonicalRoute;
}

export interface ScrollAction {
  type: 'restore' | 'top' | 'none';
  top: number;
  behavior: ScrollBehavior;
}

/**
 * Bounded in-memory scroll position tracker for directory restoration.
 * Prevents sudden jumps on tab switches inside a record while restoring
 * saved scroll positions when returning to a directory view.
 */
export class DirectoryScrollMemory {
  private readonly positions = new Map<string, number>();
  private readonly maxEntries: number;

  constructor(maxEntries = 60) {
    this.maxEntries = maxEntries;
  }

  save(route: ShellRoute, selected: string, scrollY: number): void {
    if (!isDirectoryRoute(route, selected)) return;
    const key = buildScrollRouteKey(route, selected);
    const clamped = Math.max(0, Math.round(scrollY));
    if (this.positions.has(key)) {
      this.positions.delete(key);
    }
    this.positions.set(key, clamped);
    if (this.positions.size > this.maxEntries) {
      const oldest = this.positions.keys().next().value;
      if (oldest !== undefined) this.positions.delete(oldest);
    }
  }

  get(route: ShellRoute, selected: string): number | undefined {
    return this.positions.get(buildScrollRouteKey(route, selected));
  }

  resolveNavigation(
    prev: { route: ShellRoute; selected: string } | null,
    next: { route: ShellRoute; selected: string },
    prefersReducedMotion: boolean,
  ): ScrollAction {
    if (!prev) {
      return { type: 'none', top: 0, behavior: 'auto' };
    }
    const prevKey = buildScrollRouteKey(prev.route, prev.selected);
    const nextKey = buildScrollRouteKey(next.route, next.selected);
    if (prevKey === nextKey) {
      // Same directory or same record (only subtab changed) — never jump unexpectedly.
      return { type: 'none', top: 0, behavior: 'auto' };
    }

    const nextIsDirectory = isDirectoryRoute(next.route, next.selected);
    const prevIsRecordInSameModule =
      !isDirectoryRoute(prev.route, prev.selected) && prev.route === next.route;

    if (nextIsDirectory && prevIsRecordInSameModule) {
      const saved = this.get(next.route, next.selected);
      if (saved !== undefined && saved > 0) {
        return {
          type: 'restore',
          top: saved,
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        };
      }
    }

    return {
      type: 'top',
      top: 0,
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    };
  }
}

export const SIDEBAR_MODE_OPTIONS: readonly {
  id: SidebarMode;
  label: string;
  description: string;
}[] = [
  {
    id: 'auto',
    label: 'Auto Rail',
    description: 'Compact icon rail that expands on hover.',
  },
  {
    id: 'pinned',
    label: 'Pinned',
    description: 'Sidebar stays expanded beside the workspace.',
  },
  {
    id: 'focus',
    label: 'Focus',
    description: 'Hide sidebar for full workspace width.',
  },
];
