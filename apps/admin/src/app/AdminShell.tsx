import { AstralinkBusyIcon } from '../../../main/src/components/common/AstralinkLoader';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FocusEvent as ReactFocusEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import {
  ArrowLeft,
  Bell,
  CalendarCheck2,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileSignature,
  FolderKanban,
  Headphones,
  IndianRupee,
  Layers,
  LayoutGrid,
  LogIn,
  LogOut,
  Maximize2,
  Menu,
  PanelLeftOpen,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Settings,
  ShoppingBag,
  Store,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { isolatedPreview, liveLink } from '../domain/preview';
import type { ExternalToolsConfig } from '../domain/externalTools';
import { modules } from '../domain/workspace';
import type { ModuleId } from '../domain/workspace';
import {
  PUBLISHING_SUBMENUS,
  buildSubmenuHref,
  findSubmenu,
  isNonEmptySubmenuSlug,
} from './navigationCatalog';
import type { ShellRoute } from './navigationCatalog';
import {
  DirectoryScrollMemory,
  SIDEBAR_MODE_OPTIONS,
  SIDEBAR_TIMINGS,
  readShellPref,
  toggleFocusModePref,
  togglePinModePref,
  transitionSidebarMode,
  writeShellPref,
} from './shellNavigation';
import type { ShellPref, SidebarMode } from './shellNavigation';
import { Button as DsButton, Dialog as DsDialog } from '../design-system';
import { cn } from '@/lib/utils';
import { taskCount, summarizeTaskFeeds, taskModules } from '../features/dashboard/adminTaskFeeds';
import type { AdminTaskFeeds, TaskModule } from '../features/dashboard/adminTaskFeeds';

export type { ShellRoute };
export type ShellMode = SidebarMode;

export interface WorkspaceSearchItem {
  id: string;
  label: string;
  context: string;
  href: string;
  group: 'Modules' | 'Subviews' | 'Records';
}

const SIDEBAR_MODULES: { id: ShellRoute; title: string; href: string; icon: typeof CalendarCheck2 }[] = [
  { id: 'dashboard', title: 'Today', href: '#/dashboard', icon: CalendarCheck2 },
  { id: 'authors', title: 'Authors', href: '#/authors', icon: Users },
  { id: 'agreements', title: 'Agreements', href: '#/agreements', icon: FileSignature },
  { id: 'projects', title: 'Projects', href: '#/projects', icon: FolderKanban },
  { id: 'royalties', title: 'Royalties', href: '#/royalties', icon: Wallet },
  { id: 'finance', title: 'Finance', href: '#/finance', icon: IndianRupee },
  { id: 'support', title: 'Support', href: '#/support', icon: Headphones },
];

const ROUTE_TITLES: Record<ShellRoute, string> = {
  dashboard: 'Today',
  authors: 'Authors',
  agreements: 'Agreements',
  projects: 'Projects',
  books: 'Books',
  royalties: 'Royalties',
  finance: 'Finance',
  commercial: 'Finance',
  support: 'Support',
  settings: 'Settings',
};

interface SubNavItem {
  label: string;
  href: string;
  active: boolean;
}

function deriveContextualSubnav(
  route: ShellRoute,
  selected: string,
  _selectedTab: string,
): SubNavItem[] {
  // Finance uses internal workspace tabs (Receivables, Transactions, Invoices) with zero shell submenus.
  if (route === 'finance' || route === 'commercial') return [];

  const isSubmenu =
    !selected ||
    isNonEmptySubmenuSlug(route, selected) ||
    (route === 'dashboard' && selected === 'queue') ||
    (route === 'agreements' && selected === 'setup');

  if (!isSubmenu) {
    if (route === 'projects' || route === 'books') return [];
    if (route === 'authors' || route === 'agreements') return [];

    if (route === 'royalties') {
      return [
        { label: 'Overview', href: '#/royalties', active: false },
        {
          label: `Statement ${selected}`,
          href: `#/royalties/${encodeURIComponent(selected)}`,
          active: true,
        },
      ];
    }

    if (route === 'support') {
      return [
        { label: 'Inbox', href: '#/support', active: false },
        {
          label: `Ticket ${selected}`,
          href: `#/support/${encodeURIComponent(selected)}`,
          active: true,
        },
      ];
    }
  }

  const normalizedSlug =
    (route === 'dashboard' && selected === 'queue') || !isSubmenu
      ? ''
      : selected;

  const items = (PUBLISHING_SUBMENUS[route] ?? []).filter(item =>
    route === 'settings' ? ['', 'appearance'].includes(item.slug) :
    route !== 'agreements' || item.slug !== 'publishing-plans'
  ).map((item) => ({
    label: item.label,
    href: buildSubmenuHref(route, item.slug),
    active: normalizedSlug === item.slug,
  }));
  if (route === 'agreements') {
    items.push({
      label: 'Agreement Setup',
      href: '#/agreements/setup',
      active: normalizedSlug === 'setup',
    });
  }
  return items;
}

function getProfileInitials(userEmail?: string | null): string {
  if (!userEmail) return 'A';
  const local = userEmail.split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return (local.slice(0, 2) || 'A').toUpperCase();
}

function detectTouchOnly(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}

function detectReducedMotion(appearanceMotion: 'enhanced' | 'reduced'): boolean {
  if (appearanceMotion === 'reduced') return true;
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface AdminShellProps {
  route: ShellRoute;
  selected: string;
  selectedTab: string;
  appearanceTheme: 'classic' | 'website';
  appearanceMotion: 'enhanced' | 'reduced';
  externalTools: ExternalToolsConfig;
  isConnectedAdmin: boolean;
  userEmail?: string | null;
  loadingWorkspace: boolean;
  signingIn: boolean;
  firebaseProjectId: string;
  searchItems?: WorkspaceSearchItem[];
  taskFeeds?: AdminTaskFeeds;
  onRefresh: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onNavigate: (id: ModuleId, record?: string, tab?: string) => void;
  pageHeading?: ReactNode;
  children: ReactNode;
}

type SidebarPopoverId = 'switcher' | 'apps' | 'account' | null;

export default function AdminShell({
  route,
  selected,
  selectedTab,
  appearanceTheme,
  appearanceMotion,
  externalTools,
  isConnectedAdmin,
  userEmail,
  loadingWorkspace,
  signingIn,
  searchItems = [],
  taskFeeds,
  onRefresh,
  onSignIn,
  onSignOut,
  onNavigate,
  pageHeading,
  children,
}: AdminShellProps) {
  const [taskDialogOpen,setTaskDialogOpen]=useState(false);
  const taskSummary=taskFeeds?summarizeTaskFeeds(taskFeeds):null;
  const taskTotal=taskSummary&&taskSummary.items>0?String(taskSummary.items)+(taskSummary.complete?'':'+'):null;
  const [shellPref, setShellPref] = useState<ShellPref>(() => readShellPref());
  const [mobile, setMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width:720px)').matches : false,
  );
  const [touchOnly, setTouchOnly] = useState<boolean>(detectTouchOnly);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Adaptive Auto Rail hover & keyboard expansion (desktop overlay without shifting main content)
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const [keyboardExpanded, setKeyboardExpanded] = useState(false);
  const [openPopover, setOpenPopover] = useState<SidebarPopoverId>(null);

  // Global search dialog (Ctrl+K / Cmd+K)
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCursor, setSearchCursor] = useState(0);

  const [railTooltip, setRailTooltip] = useState<{ label: string; top: number; left: number } | null>(
    null,
  );

  const headerRef = useRef<HTMLElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const switcherTriggerRef = useRef<HTMLButtonElement>(null);
  const appsTriggerRef = useRef<HTMLButtonElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);

  const enterTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const pointerInsideRef = useRef(false);
  const scrollMemoryRef = useRef(new DirectoryScrollMemory(60));
  const prevRouteRef = useRef<{ route: ShellRoute; selected: string } | null>(null);
  const currentRouteRef = useRef<{ route: ShellRoute; selected: string }>({ route, selected });
  currentRouteRef.current = { route, selected };

  const useDrawerLayout = mobile || touchOnly;
  const isPinned = !useDrawerLayout && shellPref.mode === 'pinned';
  const isAutoRail = !useDrawerLayout && shellPref.mode === 'auto';
  const isFocusMode = !useDrawerLayout && shellPref.mode === 'focus';
  const hasOpenPopover = openPopover !== null;

  // Desktop Auto Rail expands as a non-blocking overlay on hover, keyboard focus, or open sidebar popover
  const isAutoExpanded = isAutoRail && (hoverExpanded || keyboardExpanded || hasOpenPopover);
  const isVisualExpanded = useDrawerLayout ? drawerOpen : isPinned || isAutoExpanded;
  const isCollapsedRail = isAutoRail && !isAutoExpanded;
  const navVisible = useDrawerLayout ? drawerOpen : !isFocusMode;

  const clearHoverTimers = useCallback(() => {
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current);
      enterTimerRef.current = null;
    }
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    writeShellPref(shellPref);
  }, [shellPref]);

  useEffect(() => {
    return () => {
      clearHoverTimers();
    };
  }, [clearHoverTimers]);

  // Responsive viewport & touch-capability listeners
  useEffect(() => {
    const mqMobile = window.matchMedia('(max-width:720px)');
    const mqTouch = window.matchMedia('(hover: none) and (pointer: coarse)');
    const sync = () => {
      setMobile(mqMobile.matches);
      setTouchOnly(mqTouch.matches);
      setDrawerOpen(false);
      setHoverExpanded(false);
      setKeyboardExpanded(false);
      setOpenPopover(null);
      clearHoverTimers();
    };
    mqMobile.addEventListener('change', sync);
    mqTouch.addEventListener('change', sync);
    return () => {
      mqMobile.removeEventListener('change', sync);
      mqTouch.removeEventListener('change', sync);
    };
  }, [clearHoverTimers]);

  // Single passive rAF-throttled window scroll handler: topbar scrolled state + directory scroll memory
  useEffect(() => {
    let frame = 0;
    const apply = () => {
      frame = 0;
      const y = window.scrollY;
      headerRef.current?.classList.toggle('is-scrolled', y > 12);
      const curr = currentRouteRef.current;
      scrollMemoryRef.current.save(curr.route, curr.selected, y);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  // Directory scroll restoration and smooth programmatic navigation scroll
  useEffect(() => {
    const prev = prevRouteRef.current;
    const next = { route, selected };
    prevRouteRef.current = next;

    const reduced = detectReducedMotion(appearanceMotion);
    const action = scrollMemoryRef.current.resolveNavigation(prev, next, reduced);
    if (action.type === 'none') return;

    let rafId = window.requestAnimationFrame(() => {
      if (action.type === 'restore') {
        window.scrollTo({ top: action.top, behavior: action.behavior });
      } else if (action.type === 'top' && window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior: action.behavior });
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [route, selected, appearanceMotion]);

  // Keep active sidebar link scrolled into view within sidebar nav
  useEffect(() => {
    const navEl = navRef.current;
    if (!navEl) return;
    const activeEl = navEl.querySelector<HTMLElement>('[aria-current="page"]');
    if (!activeEl) return;
    const reduced = detectReducedMotion(appearanceMotion);
    activeEl.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }, [route, appearanceMotion]);

  // Close temporary overlays cleanly on navigation
  useEffect(() => {
    setDrawerOpen(false);
    setOpenPopover(null);
    setRailTooltip(null);
    if (shellPref.mode === 'auto') {
      clearHoverTimers();
      setHoverExpanded(false);
      setKeyboardExpanded(false);
    }
  }, [route, selected, selectedTab, shellPref.mode, clearHoverTimers]);

  // When a sidebar popover closes in Auto Rail and pointer is outside sidebar, schedule smooth collapse
  useEffect(() => {
    if (!isAutoRail || hasOpenPopover || !hoverExpanded || pointerInsideRef.current) return;
    clearHoverTimers();
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      if (!pointerInsideRef.current) {
        setHoverExpanded(false);
      }
    }, SIDEBAR_TIMINGS.hoverExitDelayMs);
  }, [isAutoRail, hasOpenPopover, hoverExpanded, clearHoverTimers]);

  // Outside click closes active sidebar popover
  useEffect(() => {
    if (!openPopover) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && sidebarRef.current?.contains(target)) {
        // Clicks inside sidebar outside the active popover/trigger close the popover
        const inPopover = (target as HTMLElement).closest?.('[data-sidebar-popover]');
        const inTrigger = (target as HTMLElement).closest?.('[data-sidebar-popover-trigger]');
        if (!inPopover && !inTrigger) {
          setOpenPopover(null);
        }
        return;
      }
      setOpenPopover(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [openPopover]);

  // Focus first control when touch/mobile drawer opens
  useEffect(() => {
    if (useDrawerLayout && drawerOpen) {
      sidebarRef.current?.querySelector<HTMLElement>('a[href],button:not(:disabled)')?.focus();
    }
  }, [useDrawerLayout, drawerOpen]);

  useEffect(() => {
    if (searchOpen) {
      setSearchCursor(0);
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [searchOpen]);

  const restorePopoverFocus = useCallback((popover: SidebarPopoverId) => {
    window.requestAnimationFrame(() => {
      if (popover === 'switcher') switcherTriggerRef.current?.focus();
      else if (popover === 'apps') appsTriggerRef.current?.focus();
      else if (popover === 'account') accountTriggerRef.current?.focus();
    });
  }, []);

  // Keyboard shortcuts (Ctrl+K / Cmd+K, Escape, mobile drawer focus trap)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpenPopover(null);
        setSearchOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        if (openPopover) {
          e.preventDefault();
          const prev = openPopover;
          setOpenPopover(null);
          restorePopoverFocus(prev);
          return;
        }
        if (useDrawerLayout && drawerOpen) {
          e.preventDefault();
          setDrawerOpen(false);
          window.requestAnimationFrame(() => menuButtonRef.current?.focus());
          return;
        }
        if (isAutoExpanded) {
          e.preventDefault();
          clearHoverTimers();
          setHoverExpanded(false);
          setKeyboardExpanded(false);
          return;
        }
      }

      if (useDrawerLayout && drawerOpen && e.key === 'Tab') {
        const nodes = Array.from(
          sidebarRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]') ?? [],
        );
        const first = nodes[0];
        const last = nodes.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    openPopover,
    useDrawerLayout,
    drawerOpen,
    isAutoExpanded,
    clearHoverTimers,
    restorePopoverFocus,
  ]);

  // Intentional pointer enter/leave detection for Auto Rail (mouse/pen only; never touch)
  const handleSidebarPointerEnter = (e: ReactPointerEvent<HTMLElement>) => {
    if (useDrawerLayout || !isAutoRail || e.pointerType === 'touch') return;
    pointerInsideRef.current = true;
    // Cancel pending collapse immediately to prevent flicker on re-entry
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (hoverExpanded) return;
    if (enterTimerRef.current !== null) return;
    enterTimerRef.current = window.setTimeout(() => {
      enterTimerRef.current = null;
      if (pointerInsideRef.current) {
        setRailTooltip(null);
        setHoverExpanded(true);
      }
    }, SIDEBAR_TIMINGS.hoverEnterDelayMs);
  };

  const handleSidebarPointerLeave = (e: ReactPointerEvent<HTMLElement>) => {
    if (useDrawerLayout || !isAutoRail || e.pointerType === 'touch') return;
    pointerInsideRef.current = false;
    setRailTooltip(null);
    // Cancel pending expansion if cursor only brushed the edge
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current);
      enterTimerRef.current = null;
    }
    // Keep expanded while a sidebar popover is open
    if (hasOpenPopover) return;
    if (!hoverExpanded) return;
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
    }
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      if (!pointerInsideRef.current) {
        setHoverExpanded(false);
      }
    }, SIDEBAR_TIMINGS.hoverExitDelayMs);
  };

  // Keyboard-accessible Auto Rail expansion for non-mouse users
  const handleSidebarFocus = (e: ReactFocusEvent<HTMLElement>) => {
    if (useDrawerLayout || !isAutoRail) return;
    const target = e.target as HTMLElement | null;
    if (target?.matches?.(':focus-visible')) {
      setRailTooltip(null);
      setKeyboardExpanded(true);
    }
  };

  const handleSidebarBlur = (e: ReactFocusEvent<HTMLElement>) => {
    if (useDrawerLayout || !isAutoRail) return;
    const next = e.relatedTarget as Node | null;
    if (next && sidebarRef.current?.contains(next)) return;
    if (!hasOpenPopover) {
      setKeyboardExpanded(false);
    }
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    setOpenPopover(null);
    window.requestAnimationFrame(() => menuButtonRef.current?.focus());
  };

  const handleNavClick = () => {
    setRailTooltip(null);
    setOpenPopover(null);
    if (useDrawerLayout) {
      closeDrawer();
    } else if (isAutoRail) {
      clearHoverTimers();
      setHoverExpanded(false);
      setKeyboardExpanded(false);
    }
  };

  const setSidebarMode = (mode: SidebarMode) => {
    clearHoverTimers();
    setHoverExpanded(false);
    setKeyboardExpanded(false);
    setOpenPopover(null);
    setRailTooltip(null);
    setShellPref((prev) => transitionSidebarMode(prev, mode));
  };

  const handleTogglePin = () => {
    clearHoverTimers();
    setRailTooltip(null);
    setOpenPopover(null);
    setShellPref((prev) => {
      const next = togglePinModePref(prev);
      if (next.mode === 'auto') {
        setHoverExpanded(false);
        setKeyboardExpanded(false);
      }
      return next;
    });
  };

  const handleToggleFocus = () => {
    clearHoverTimers();
    setHoverExpanded(false);
    setKeyboardExpanded(false);
    setOpenPopover(null);
    setRailTooltip(null);
    setShellPref((prev) => toggleFocusModePref(prev));
  };

  const moduleTitle =
    route === 'finance' || route === 'commercial'
      ? 'Finance'
        : (modules.find((m) => m.id === route)?.title ?? 'Today');

  const crumbs = useMemo(() => {
    const list: { label: string; href: string }[] = [{ label: 'Today', href: '#/dashboard' }];
    const canonicalRouteHref = route === 'commercial' ? '#/finance' : `#/${route}`;
    if (route !== 'dashboard') list.push({ label: moduleTitle, href: canonicalRouteHref });
    if (selected) {
      if (route === 'finance' || route === 'commercial') {
        if (selected === 'transactions' || selected === 'payment-history') {
          list.push({ label: 'Transactions', href: '#/finance/transactions' });
        } else if (selected === 'invoices') {
          list.push({ label: 'Invoices', href: '#/finance/invoices' });
        } else if (selected === 'receivables' || selected === 'overview' || selected === 'payment-plans') {
          // Default Finance tab
        } else {
          const recordId = selected === 'record' && selectedTab ? selectedTab : selected;
          const recordHref = `#/finance/record/${encodeURIComponent(recordId)}`;
          const record = searchItems.find(
            (item) => item.href === recordHref || item.href.startsWith(`${recordHref}/`),
          );
          list.push({
            label: record?.label ?? recordId,
            href: recordHref,
          });
        }
      } else if (isNonEmptySubmenuSlug(route, selected)) {
        const sub = findSubmenu(route, selected);
        if (sub) {
          list.push({
            label: sub.label,
            href: buildSubmenuHref(route, sub.slug),
          });
        }
      } else if (route === 'dashboard' && selected === 'queue') {
        // Default module root
      } else {
        const recordHref = `#/${route}/${encodeURIComponent(selected)}`;
        const record = searchItems.find(
          (item) => item.href === recordHref || item.href.startsWith(`${recordHref}/`),
        );
        list.push({
          label: record?.label ?? (selected === 'new' ? 'New record' : selected),
          href: recordHref,
        });
        if (selectedTab && route !== 'authors') {
          list.push({
            label: selectedTab.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase()),
            href: `${recordHref}/${encodeURIComponent(selectedTab)}`,
          });
        }
      }
    }
    return list;
  }, [route, moduleTitle, selected, selectedTab, searchItems]);

  const subnavItems = useMemo(
    () => route === 'dashboard' ? [] : deriveContextualSubnav(route, selected, selectedTab),
    [route, selected, selectedTab],
  );

  const canStepBack = Boolean(selected);

  const combinedSearchItems = useMemo<WorkspaceSearchItem[]>(() => {
    const allSubmenus: WorkspaceSearchItem[] = (
      Object.entries(PUBLISHING_SUBMENUS) as [ShellRoute, readonly { slug: string; label: string }[]][]
    ).flatMap(([routeId, list]) =>
      list
        .filter((item) => routeId !== 'dashboard' && item.slug !== '' && (routeId !== 'settings' || ['agreements','appearance'].includes(item.slug)))
        .map((item) => ({
          id: `sub:${routeId}:${item.slug}`,
          label: item.label,
          context: ROUTE_TITLES[routeId],
          href: buildSubmenuHref(routeId, item.slug),
          group: 'Subviews' as const,
        })),
    );

    const base: WorkspaceSearchItem[] = [
      ...SIDEBAR_MODULES.map((m) => ({
        id: `mod:${m.id}`,
        label: m.title,
        context: 'Module',
        href: m.href,
        group: 'Modules' as const,
      })),
      {
        id: 'mod:settings',
        label: 'Settings',
        context: 'Preferences & integrations',
        href: '#/settings',
        group: 'Modules',
      },
      ...(isolatedPreview ? [{
        id: 'mod:bookstore',
        label: 'Bookstore Manager',
        context: 'Workspace',
        href: '#/bookstore/overview',
        group: 'Modules' as const,
      }] : []),
      {
        id: 'mod:portal',
        label: 'Author Portal',
        context: 'Connected app',
        href: '#/portal',
        group: 'Modules',
      },
      ...allSubmenus,
    ];
    return [...base, ...searchItems];
  }, [searchItems]);

  const filteredSearchItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return combinedSearchItems.slice(0, 14);
    return combinedSearchItems
      .filter((item) => `${item.label} ${item.context}`.toLowerCase().includes(q))
      .slice(0, 24);
  }, [combinedSearchItems, searchQuery]);

  const openHref = (href: string) => {
    setSearchOpen(false);
    setOpenPopover(null);
    setSearchQuery('');
    if (useDrawerLayout) {
      setDrawerOpen(false);
    } else if (isAutoRail) {
      clearHoverTimers();
      setHoverExpanded(false);
      setKeyboardExpanded(false);
    }
    location.hash = href.replace(/^#/, '');
  };

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform);
  const shortcutLabel = isMac ? '⌘K' : 'Ctrl K';
  const profileName = userEmail ? userEmail.split('@')[0] : 'Admin';
  const profileStatus = isConnectedAdmin ? 'Connected' : 'Offline preview';

  const showRailTip = (label: string, target: HTMLElement) => {
    if (!isCollapsedRail || useDrawerLayout) return;
    const rect = target.getBoundingClientRect();
    setRailTooltip({ label, top: rect.top + rect.height / 2, left: rect.right + 10 });
  };
  const hideRailTip = () => setRailTooltip(null);

  const storefrontHref = liveLink(externalTools.storefrontUrl);
  const sterlingStoreHref = liveLink(externalTools.sterlingStoreUrl ?? 'https://store.sterling.in');
  const sterlingStoreLabel = externalTools.sterlingStoreLabel?.trim() || 'Sterling Store';

  return (
    <div
      className={cn(
        'workspace admin-shell ds-shell',
        useDrawerLayout && 'shell-drawer-mode',
        !useDrawerLayout && isAutoRail && 'sidebar-mode-auto',
        !useDrawerLayout && isPinned && 'sidebar-mode-pinned',
        !useDrawerLayout && isFocusMode && 'sidebar-mode-focus',
        !useDrawerLayout && isAutoExpanded && 'sidebar-hover-expanded',
      )}
      data-theme={appearanceTheme}
      data-route={route}
      data-motion={appearanceMotion}
      data-sidebar-mode={useDrawerLayout ? 'drawer' : shellPref.mode}
    >
      <a
        className="skip"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        Skip to content
      </a>

      {/* Backdrop only for touch/mobile drawer — never dims desktop hover expansion */}
      {useDrawerLayout && drawerOpen && (
        <button
          type="button"
          className="nav-backdrop"
          aria-label="Close navigation"
          onClick={closeDrawer}
          tabIndex={-1}
        />
      )}

      {/* Structural dock spacer on desktop so hover-expanding Auto Rail NEVER shifts main content */}
      {!useDrawerLayout && <div className="ds-sidebar-dock-spacer" aria-hidden="true" />}

      <aside
        ref={sidebarRef}
        className={cn(
          'sidebar ds-sidebar',
          useDrawerLayout && drawerOpen && 'expanded',
          isCollapsedRail && 'is-rail',
          isVisualExpanded && 'is-expanded',
          isAutoExpanded && 'is-hover-overlay',
        )}
        id="workspace-navigation"
        aria-label="Workspace navigation"
        inert={!navVisible ? true : undefined}
        onPointerEnter={handleSidebarPointerEnter}
        onPointerLeave={handleSidebarPointerLeave}
        onFocus={handleSidebarFocus}
        onBlur={handleSidebarBlur}
      >
        <div className="sidebar-brand-row ds-sidebar-brand-row">
          <a
            className="brand ds-brand"
            href="#/dashboard"
            title="Astralink Publishing"
            aria-label="Astralink Publishing"
            onClick={handleNavClick}
          >
            <span className="ds-brand-mark" aria-hidden="true">
              <img
                src={`${import.meta.env.BASE_URL}brand/astralink-rail-icon.svg`}
                alt=""
                loading="eager"
                decoding="async"
                className={cn('ds-brand-logo-icon', isVisualExpanded && 'is-hidden')}
              />
              <img
                src={`${import.meta.env.BASE_URL}brand/astralink-horizontal.svg`}
                alt=""
                loading="eager"
                decoding="async"
                className={cn('ds-brand-logo-full', isVisualExpanded && 'is-visible')}
              />
            </span>
          </a>

          {/* Compact Workspace Switcher beside brand logo (visible when expanded) */}
          <div className={cn('ds-brand-controls', !isVisualExpanded && 'is-collapsed')}>
            <button
              ref={switcherTriggerRef}
              type="button"
              data-sidebar-popover-trigger="switcher"
              className="icon-button ds-brand-icon-btn"
              aria-label="Switch workspace"
              title="Switch workspace"
              aria-haspopup="menu"
              aria-expanded={openPopover === 'switcher'}
              tabIndex={isVisualExpanded ? 0 : -1}
              onClick={() => setOpenPopover((prev) => (prev === 'switcher' ? null : 'switcher'))}
            >
              <ChevronDown
                size={14}
                className={cn(
                  'transition-transform duration-[var(--motion-fast)]',
                  openPopover === 'switcher' && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </button>

            {useDrawerLayout ? (
              <button
                type="button"
                className="icon-button sidebar-close"
                aria-label="Close navigation"
                onClick={closeDrawer}
              >
                <X size={18} />
              </button>
            ) : (
              <button
                type="button"
                className={cn('icon-button ds-brand-icon-btn', isPinned && 'is-pinned')}
                aria-label={isPinned ? 'Unpin sidebar' : 'Pin sidebar'}
                aria-pressed={isPinned}
                title={isPinned ? 'Unpin to Auto Rail' : 'Pin sidebar open'}
                tabIndex={isVisualExpanded ? 0 : -1}
                onClick={handleTogglePin}
              >
                {isPinned ? <PinOff size={15} /> : <Pin size={15} />}
              </button>
            )}
          </div>

          {/* Workspace Switcher Popover */}
          {openPopover === 'switcher' && isVisualExpanded && (
            <div
              role="menu"
              aria-label="Switch workspace"
              data-sidebar-popover="switcher"
              className="ds-sidebar-popover ds-sidebar-popover--top"
            >
              {[
                { label: 'Publishing', href: '#/dashboard', current: true, icon: Layers },
                ...(isolatedPreview ? [{
                  label: 'Bookstore Manager',
                  href: '#/bookstore/overview',
                  current: false,
                  icon: ShoppingBag,
                }] : []),
                { label: 'Author Portal', href: '#/portal', current: false, icon: UserCheck },
              ].map((ws) => {
                const Icon = ws.icon;
                return (
                  <button
                    key={ws.href}
                    type="button"
                    role="menuitem"
                    onClick={() => openHref(ws.href)}
                    className={cn('ds-sidebar-popover-item', ws.current && 'is-active')}
                  >
                    <Icon size={15} aria-hidden="true" />
                    <span className="truncate flex-1">{ws.label}</span>
                    {ws.current && <Check size={14} className="text-[var(--ds-navy)]" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <nav
          ref={navRef}
          aria-label="Main navigation"
          className="ds-rail-nav ds-scroll-thin"
          onScroll={hideRailTip}
        >
          {SIDEBAR_MODULES.map((m) => {
            const Icon = m.icon;
            const feed=taskFeeds && taskModules.includes(m.id as TaskModule)?taskFeeds[m.id as TaskModule]:undefined;
            const count=feed?taskCount(feed):null;
            const showCount=Boolean(feed && (feed.items.length>0 || feed.state==='partial'));
            const isActive =
              route === m.id || (m.id === 'finance' && route === 'commercial');
            return (
              <a
                key={m.id}
                href={m.href}
                aria-current={isActive ? 'page' : undefined}
                aria-label={m.title+(showCount?' · '+count+' pending tasks':'')}
                title={isCollapsedRail ? m.title+(showCount?' · '+count+' pending tasks':'') : undefined}
                className={cn('ds-rail-link', isActive && 'active')}
                onMouseEnter={(e) => showRailTip(m.title, e.currentTarget)}
                onMouseLeave={hideRailTip}
                onFocus={(e) => showRailTip(m.title, e.currentTarget)}
                onBlur={hideRailTip}
                onClick={handleNavClick}
              >
                <span className="relative inline-flex shrink-0">
                  <Icon size={18} aria-hidden="true" />
                  {showCount&&isCollapsedRail&&<span aria-hidden="true" className="absolute -right-1 -top-1 size-2 rounded-full border border-[var(--ds-surface)] bg-[var(--ds-warning-text)]"/>}
                </span>
                <span className="ds-rail-label">{m.title}</span>
                {showCount&&!isCollapsedRail&&<span aria-hidden="true" className={cn('ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',feed?.items.some(item=>item.urgent)?'bg-[var(--ds-danger-bg)] text-[var(--ds-danger-text)]':'bg-[var(--ds-warning-bg)] text-[var(--ds-warning-text)]')}>{count}</span>}
              </a>
            );
          })}
        </nav>

        <div className="ds-sidebar-foot">
          {/* Compact Connected Apps Launcher Popover */}
          {openPopover === 'apps' && isVisualExpanded && (
            <div
              role="menu"
              aria-label="Connected apps"
              data-sidebar-popover="apps"
              className="ds-sidebar-popover ds-sidebar-popover--bottom"
            >
              <a
                role="menuitem"
                href="#/portal"
                className="ds-sidebar-popover-item"
                onClick={handleNavClick}
              >
                <UserCheck size={15} aria-hidden="true" />
                <span className="truncate flex-1">Author Portal</span>
              </a>

              {storefrontHref ? (
                <a
                  role="menuitem"
                  href={storefrontHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ds-sidebar-popover-item"
                  onClick={() => setOpenPopover(null)}
                >
                  <Store size={15} aria-hidden="true" />
                  <span className="truncate flex-1">Website</span>
                  <ExternalLink size={12} className="opacity-55 shrink-0" aria-hidden="true" />
                </a>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  disabled={isolatedPreview}
                  onClick={() => openHref('#/settings/integrations')}
                  className="ds-sidebar-popover-item"
                >
                  <Store size={15} aria-hidden="true" />
                  <span className="truncate flex-1">Website</span>
                  <span className="text-[11px] text-[var(--ds-text-muted)]">
                    {isolatedPreview ? 'Preview' : 'Configure'}
                  </span>
                </button>
              )}

              {sterlingStoreHref && (
                <a
                  role="menuitem"
                  href={sterlingStoreHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ds-sidebar-popover-item"
                  onClick={() => setOpenPopover(null)}
                >
                  <ShoppingBag size={15} aria-hidden="true" />
                  <span className="truncate flex-1">{sterlingStoreLabel}</span>
                  <ExternalLink size={12} className="opacity-55 shrink-0" aria-hidden="true" />
                </a>
              )}

            </div>
          )}

          {/* Account & Sidebar Mode Popover */}
          {openPopover === 'account' && isVisualExpanded && (
            <div
              role="menu"
              aria-label="Account and sidebar preferences"
              data-sidebar-popover="account"
              className="ds-sidebar-popover ds-sidebar-popover--bottom"
            >
              <div className="px-2.5 py-2 border-b border-[var(--ds-border-subtle)]">
                <p className="truncate text-[12px] font-semibold text-[var(--ds-text)]">
                  {userEmail || profileName}
                </p>
                <p className="truncate text-[11px] text-[var(--ds-text-muted)]">
                  {isConnectedAdmin ? 'Connected' : 'Offline preview'}
                </p>
              </div>

              {!useDrawerLayout && (
                <div className="px-2 py-2 border-b border-[var(--ds-border-subtle)]">
                  <p className="px-1 pb-1.5 text-[11px] font-medium text-[var(--ds-text-muted)]">
                    Sidebar
                  </p>
                  <div className="grid grid-cols-3 gap-1" role="group" aria-label="Sidebar mode">
                    {SIDEBAR_MODE_OPTIONS.map((opt) => {
                      const active = shellPref.mode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSidebarMode(opt.id)}
                          className={cn(
                            'rounded-[6px] px-1.5 py-1.5 text-[11px] font-medium transition-colors duration-[var(--motion-fast)] whitespace-nowrap',
                            active
                              ? 'bg-[var(--ds-navy)] text-white'
                              : 'bg-[var(--ds-surface-subtle)] text-[var(--ds-text)] hover:bg-[var(--ds-surface-hover)]',
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-1">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => openHref('#/settings')}
                  className="ds-sidebar-popover-item"
                >
                  <Settings size={14} aria-hidden="true" />
                  <span className="flex-1">Settings</span>
                </button>

                {isConnectedAdmin ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={loadingWorkspace}
                      onClick={() => {
                        setOpenPopover(null);
                        onRefresh();
                      }}
                      className="ds-sidebar-popover-item"
                    >
                      {loadingWorkspace ? <AstralinkBusyIcon /> : <RefreshCw size={14} aria-hidden="true" />}
                      <span className="flex-1">Refresh data</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenPopover(null);
                        onSignOut();
                      }}
                      className="ds-sidebar-popover-item"
                    >
                      <LogOut size={14} aria-hidden="true" />
                      <span className="flex-1">Sign out</span>
                    </button>
                  </>
                ) : (
                  !isolatedPreview && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={signingIn}
                      onClick={() => {
                        setOpenPopover(null);
                        onSignIn();
                      }}
                      className="ds-sidebar-popover-item"
                    >
                      <LogIn size={14} aria-hidden="true" />
                      <span className="flex-1">Sign in</span>
                    </button>
                  )
                )}
              </div>
            </div>
          )}

          <button
            ref={appsTriggerRef}
            type="button"
            data-sidebar-popover-trigger="apps"
            className={cn('ds-sidebar-btn', openPopover === 'apps' && 'is-open')}
            aria-label="Connected apps"
            aria-haspopup="menu"
            aria-expanded={openPopover === 'apps'}
            title={isCollapsedRail ? 'Connected apps' : undefined}
            onMouseEnter={(e) => showRailTip('Connected apps', e.currentTarget)}
            onMouseLeave={hideRailTip}
            onFocus={(e) => showRailTip('Connected apps', e.currentTarget)}
            onBlur={hideRailTip}
            onClick={() => {
              hideRailTip();
              setOpenPopover((prev) => (prev === 'apps' ? null : 'apps'));
            }}
          >
            <LayoutGrid size={18} aria-hidden="true" />
            <span className="ds-rail-label">Connected apps</span>
          </button>

          <a
            href="#/settings"
            aria-current={route === 'settings' ? 'page' : undefined}
            aria-label="Settings"
            title={isCollapsedRail ? 'Settings' : undefined}
            className={cn('ds-rail-link', route === 'settings' && 'active')}
            onMouseEnter={(e) => showRailTip('Settings', e.currentTarget)}
            onMouseLeave={hideRailTip}
            onFocus={(e) => showRailTip('Settings', e.currentTarget)}
            onBlur={hideRailTip}
            onClick={handleNavClick}
          >
            <Settings size={18} aria-hidden="true" />
            <span className="ds-rail-label">Settings</span>
          </a>

          <button
            ref={accountTriggerRef}
            type="button"
            data-sidebar-popover-trigger="account"
            className={cn('ds-sidebar-btn ds-profile-btn', openPopover === 'account' && 'is-open')}
            aria-label="Account and sidebar preferences"
            aria-haspopup="menu"
            aria-expanded={openPopover === 'account'}
            title={isCollapsedRail ? `${profileName} · ${profileStatus}` : undefined}
            onMouseEnter={(e) => showRailTip(`${profileName} · ${profileStatus}`, e.currentTarget)}
            onMouseLeave={hideRailTip}
            onFocus={(e) => showRailTip(`${profileName} · ${profileStatus}`, e.currentTarget)}
            onBlur={hideRailTip}
            onClick={() => {
              hideRailTip();
              setOpenPopover((prev) => (prev === 'account' ? null : 'account'));
            }}
          >
            <span className="ds-profile-avatar" aria-hidden="true">
              {getProfileInitials(userEmail)}
            </span>
            <span className="ds-rail-label ds-profile-meta">
              <strong className="block truncate text-[12px] font-semibold text-[var(--ds-text)]">
                {profileName}
              </strong>
              <small className="block truncate text-[11px] font-normal text-[var(--ds-text-muted)]">
                {profileStatus}
              </small>
            </span>
          </button>
        </div>
      </aside>

      {railTooltip && isCollapsedRail && !useDrawerLayout && (
        <div
          role="tooltip"
          style={{ top: railTooltip.top, left: railTooltip.left }}
          className="ds-rail-tooltip pointer-events-none fixed z-50 -translate-y-1/2 rounded-[var(--radius-control)] bg-[var(--ds-text)] px-2.5 py-1.5 text-[12px] font-medium text-white shadow-[var(--shadow-panel)] whitespace-nowrap"
        >
          {railTooltip.label}
        </div>
      )}

      <div className="main-area" inert={useDrawerLayout && drawerOpen ? true : undefined}>
        <header ref={headerRef} className="topbar ds-topbar">
          <div className="breadcrumb">
            {useDrawerLayout ? (
              <button
                ref={menuButtonRef}
                type="button"
                className="sidebar-toggle icon-button"
                aria-label={drawerOpen ? 'Close navigation' : 'Open navigation'}
                title={drawerOpen ? 'Close navigation' : 'Open navigation'}
                aria-controls="workspace-navigation"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen((v) => !v)}
              >
                <Menu size={19} />
              </button>
            ) : (
              <button
                ref={menuButtonRef}
                type="button"
                className="icon-button"
                aria-label={isFocusMode ? 'Show navigation rail' : 'Full-width workspace'}
                aria-pressed={isFocusMode}
                title={isFocusMode ? 'Show navigation rail' : 'Focus mode'}
                onClick={handleToggleFocus}
              >
                {isFocusMode ? <PanelLeftOpen size={17} /> : <Maximize2 size={15} />}
              </button>
            )}

            {mobile && canStepBack && (
              <button
                type="button"
                className="icon-button"
                aria-label={`Back to ${moduleTitle}`}
                onClick={() => {
                  if (route === 'finance' || route === 'commercial') {
                    location.hash = '/finance';
                  } else {
                    onNavigate(route);
                  }
                }}
              >
                <ArrowLeft size={18} />
              </button>
            )}

            <nav className="breadcrumb-trail" aria-label="Breadcrumb">
              <ol>
                {crumbs.map((crumb, index) => (
                  <li key={`${crumb.href}-${index}`}>
                    {index > 0 && <ChevronRight size={14} aria-hidden="true" />}
                    {index === crumbs.length - 1 ? (
                      <span className="crumb-current" aria-current="page" title={crumb.label}>
                        {crumb.label}
                      </span>
                    ) : (
                      <a className="crumb-link" href={crumb.href} title={crumb.label}>
                        {crumb.label}
                      </a>
                    )}
                  </li>
                ))}
              </ol>
            </nav>
          </div>

          <div className="topbar-actions">
            {taskFeeds&&<button type="button" className="icon-button relative" aria-label={'Task notifications'+(taskTotal?' ('+taskTotal+' pending)':'')} title="Task notifications" aria-haspopup="dialog" aria-expanded={taskDialogOpen} onClick={()=>setTaskDialogOpen(true)}>
              <Bell size={18} aria-hidden="true"/>
              {taskTotal&&<span aria-hidden="true" className="absolute -right-1 -top-1 rounded-full border border-[var(--ds-surface)] bg-[var(--ds-warning-bg)] px-1 text-[10px] font-bold leading-4 text-[var(--ds-warning-text)]">{taskTotal}</span>}
            </button>}
            <button
              type="button"
              className="ds-topbar-search-btn"
              aria-label={`Search (${shortcutLabel})`}
              title={`Search (${shortcutLabel})`}
              onClick={() => setSearchOpen(true)}
            >
              <Search size={15} aria-hidden="true" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden sm:inline ds-topbar-kbd">{shortcutLabel}</kbd>
            </button>

            {isConnectedAdmin ? (
              <>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Refresh data"
                  title="Refresh data"
                  disabled={loadingWorkspace}
                  onClick={onRefresh}
                >
                  {loadingWorkspace ? <AstralinkBusyIcon /> : <RefreshCw size={16} />}
                </button>
                <DsButton
                  size="sm"
                  variant="secondary"
                  leadingIcon={<LogOut size={14} />}
                  onClick={onSignOut}
                >
                  Sign out
                </DsButton>
              </>
            ) : (
              !isolatedPreview && (
                <DsButton
                  size="sm"
                  variant="primary"
                  loading={signingIn}
                  leadingIcon={<LogIn size={14} />}
                  onClick={onSignIn}
                >
                  Sign in
                </DsButton>
              )
            )}
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="main-content">
          {pageHeading}
          {subnavItems.length > 0 && (
            <nav
              aria-label={`${moduleTitle} contextual navigation`}
              className="ds-subnav quiet-module-tabs"
            >
              <div className="quiet-module-tab-strip ds-scroll-thin">
                {subnavItems.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    aria-current={item.active ? 'page' : undefined}
                    className={cn(
                      'relative inline-flex min-h-[40px] items-center whitespace-nowrap shrink-0 text-[13px] font-medium transition-colors duration-[var(--motion-fast)]',
                      item.active
                        ? 'font-semibold text-[var(--ds-navy)] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[var(--ds-navy)]'
                        : 'text-[var(--ds-text-muted)] hover:text-[var(--ds-text)]',
                    )}
                  >
                    {item.label}
                  </a>
                ))}
              </div>
            </nav>
          )}

          {children}
          {route !== 'dashboard' && (
            <footer>
              Astralink Publishing ·{' '}
              {isConnectedAdmin ? 'Connected' : 'Offline preview'}
            </footer>
          )}
        </main>
      </div>

      {/* Global Search Dialog (Ctrl+K / ⌘K) */}
      <DsDialog open={taskDialogOpen} onOpenChange={setTaskDialogOpen} title="Task notifications">
        <div className="space-y-3">
          <p className="text-[13px] text-[var(--ds-text-muted)]" role="status">
            {taskSummary?.complete?(taskSummary.items+' pending tasks'):taskSummary?.loading?'Loading task sources…':'Some task sources are incomplete or unavailable.'}
          </p>
          <div className="max-h-[60vh] space-y-3 overflow-y-auto">
            {taskFeeds&&taskModules.map(id=>{
              const feed=taskFeeds[id];
              const module=SIDEBAR_MODULES.find(m=>m.id===id);
              if(!module||(!feed.items.length&&feed.state==='ready'))return null;
              return <section key={id} className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-[13px] text-[var(--ds-text)]">{module.title}</strong>
                  <span className="text-[12px] text-[var(--ds-text-muted)]">{taskCount(feed)??(feed.state==='loading'?'Loading…':'Unavailable')}</span>
                </div>
                {feed.items.slice(0,4).map(item=><a key={item.id} href={item.href??module.href} onClick={()=>setTaskDialogOpen(false)} className="ds-focusable mt-2 block rounded-[var(--radius-control)] border-t border-[var(--ds-border-subtle)] pt-2">
                  <span className={cn('block text-[12px] font-medium',item.urgent?'text-[var(--ds-danger-text)]':'text-[var(--ds-text)]')}>{item.title}</span>
                  <span className="block truncate text-[11px] text-[var(--ds-text-muted)]">{item.detail}</span>
                </a>)}
                <a href={module.href} onClick={()=>setTaskDialogOpen(false)} className="mt-2 inline-block text-[12px] font-medium text-[var(--ds-navy)]">Open {module.title}</a>
              </section>;
            })}
          </div>
          <DsButton variant="secondary" size="sm" onClick={()=>{setTaskDialogOpen(false);onNavigate('dashboard');}}>Open Today</DsButton>
        </div>
      </DsDialog>

      <DsDialog
        open={searchOpen}
        onOpenChange={(open) => {
          setSearchOpen(open);
          if (!open) setSearchQuery('');
        }}
        title="Search"
      >
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 focus-within:border-[var(--ds-navy)]">
            <Search size={16} className="shrink-0 text-[var(--ds-text-muted)]" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchCursor(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSearchCursor((prev) =>
                    filteredSearchItems.length > 0 ? (prev + 1) % filteredSearchItems.length : 0,
                  );
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSearchCursor((prev) =>
                    filteredSearchItems.length > 0
                      ? (prev - 1 + filteredSearchItems.length) % filteredSearchItems.length
                      : 0,
                  );
                } else if (e.key === 'Enter' && filteredSearchItems[searchCursor]) {
                  e.preventDefault();
                  openHref(filteredSearchItems[searchCursor].href);
                }
              }}
              placeholder="Module, author, title, or ID…"
              aria-label="Search modules and records"
              className="w-full border-0 bg-transparent text-[13px] text-[var(--ds-text)] outline-none placeholder:text-[var(--ds-text-muted)]"
            />
          </div>

          <div className="ds-scroll-thin max-h-[340px] divide-y divide-[var(--ds-border-subtle)] overflow-y-auto overscroll-contain rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
            {filteredSearchItems.length === 0 ? (
              <p className="px-4 py-6 text-center text-[13px] text-[var(--ds-text-muted)]">
                No matching records.
              </p>
            ) : (
              filteredSearchItems.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSearchCursor(idx)}
                  onClick={() => openHref(item.href)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors duration-[var(--motion-fast)]',
                    idx === searchCursor
                      ? 'bg-[var(--ds-surface-hover)] text-[var(--ds-navy)]'
                      : 'bg-[var(--ds-surface)] text-[var(--ds-text)] hover:bg-[var(--ds-surface-hover)]',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-[13px] font-medium">{item.label}</strong>
                    <small className="block truncate text-[11px] text-[var(--ds-text-muted)]">
                      {item.context}
                    </small>
                  </span>
                  <span className="shrink-0 text-[11px] text-[var(--ds-text-muted)]">{item.group}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </DsDialog>
    </div>
  );
}
