import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  FocusEvent as ReactFocusEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import { Heart, ShoppingBag, PanelLeftClose, Pin, PinOff } from 'lucide-react';
import { AstralIcon } from '@/components/icons';
import {
  SIDEBAR_TIMINGS,
  toggleFocusModePref,
  togglePinModePref,
} from '@/app/shellNavigation';
import type { ShellPref } from '@/app/shellNavigation';
import { getPortalNavIconName } from '../authorAccountModel';
import type { PortalNavDescriptor, PortalNavId } from '../authorAccountModel';
import { cn } from '@/lib/utils';

export interface PortalAdaptiveSidebarProps {
  items: readonly PortalNavDescriptor[];
  activeNav: PortalNavId;
  shellPref: ShellPref;
  profilePendingCount: number;
  accountShoppingLinks?: boolean;
  onChangePref: (updater: (prev: ShellPref) => ShellPref) => void;
  onNavigate: (nextNav: PortalNavId) => void;
}

export default function PortalAdaptiveSidebar({
  items,
  activeNav,
  shellPref,
  profilePendingCount,
  accountShoppingLinks = false,
  onChangePref,
  onNavigate,
}: PortalAdaptiveSidebarProps) {
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const [keyboardExpanded, setKeyboardExpanded] = useState(false);
  const [railTooltip, setRailTooltip] = useState<{
    label: string;
    top: number;
    left: number;
  } | null>(null);

  const sidebarRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const enterTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const pointerInsideRef = useRef(false);

  const isPinned = shellPref.mode === 'pinned';
  const isAutoRail = shellPref.mode === 'auto';
  const isFocusMode = shellPref.mode === 'focus';
  const isAutoExpanded = isAutoRail && (hoverExpanded || keyboardExpanded);
  const isVisualExpanded = isPinned || isAutoExpanded;
  const isCollapsedRail = isAutoRail && !isAutoExpanded;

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
    return () => clearHoverTimers();
  }, [clearHoverTimers]);

  // Escape collapses hover/keyboard-expanded Auto Rail cleanly
  useEffect(() => {
    if (!isAutoExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearHoverTimers();
        setHoverExpanded(false);
        setKeyboardExpanded(false);
        setRailTooltip(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAutoExpanded, clearHoverTimers]);

  // Keep active link scrolled into view inside independent sidebar nav
  useEffect(() => {
    const navEl = navRef.current;
    if (!navEl) return;
    const activeEl = navEl.querySelector<HTMLElement>('[aria-current="page"]');
    if (!activeEl) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    activeEl.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }, [activeNav]);

  const handlePointerEnter = (e: ReactPointerEvent<HTMLElement>) => {
    if (!isAutoRail || e.pointerType === 'touch') return;
    pointerInsideRef.current = true;
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (hoverExpanded || enterTimerRef.current !== null) return;
    enterTimerRef.current = window.setTimeout(() => {
      enterTimerRef.current = null;
      if (pointerInsideRef.current) {
        setRailTooltip(null);
        setHoverExpanded(true);
      }
    }, SIDEBAR_TIMINGS.hoverEnterDelayMs);
  };

  const handlePointerLeave = (e: ReactPointerEvent<HTMLElement>) => {
    if (!isAutoRail || e.pointerType === 'touch') return;
    pointerInsideRef.current = false;
    setRailTooltip(null);
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current);
      enterTimerRef.current = null;
    }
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

  const handleFocus = (e: ReactFocusEvent<HTMLElement>) => {
    if (!isAutoRail) return;
    const target = e.target as HTMLElement | null;
    if (target?.matches?.(':focus-visible')) {
      setRailTooltip(null);
      setKeyboardExpanded(true);
    }
  };

  const handleBlur = (e: ReactFocusEvent<HTMLElement>) => {
    if (!isAutoRail) return;
    const next = e.relatedTarget as Node | null;
    if (next && sidebarRef.current?.contains(next)) return;
    setKeyboardExpanded(false);
  };

  const showRailTip = (label: string, target: HTMLElement) => {
    if (!isCollapsedRail) return;
    const rect = target.getBoundingClientRect();
    setRailTooltip({ label, top: rect.top + rect.height / 2, left: rect.right + 10 });
  };

  const hideRailTip = () => setRailTooltip(null);

  const handleSelectNav = (nextId: PortalNavId) => {
    setRailTooltip(null);
    if (isAutoRail) {
      clearHoverTimers();
      setHoverExpanded(false);
      setKeyboardExpanded(false);
    }
    onNavigate(nextId);
  };

  const handleTogglePin = () => {
    clearHoverTimers();
    setRailTooltip(null);
    onChangePref((prev) => {
      const next = togglePinModePref(prev);
      if (next.mode === 'auto') {
        setHoverExpanded(false);
        setKeyboardExpanded(false);
      }
      return next;
    });
  };

  const handleEnterFocus = () => {
    clearHoverTimers();
    setHoverExpanded(false);
    setKeyboardExpanded(false);
    setRailTooltip(null);
    onChangePref((prev) => toggleFocusModePref(prev));
  };

  return (
    <>
      <aside
        ref={sidebarRef}
        id="portal-navigation"
        aria-label="Author Portal navigation"
        data-sidebar-mode={shellPref.mode}
        data-sidebar-expanded={isVisualExpanded ? 'true' : 'false'}
        inert={isFocusMode ? true : undefined}
        className={cn(
          'portal-sidebar',
          isCollapsedRail && 'is-rail',
          isVisualExpanded && 'is-expanded',
          isAutoExpanded && 'is-hover-overlay',
        )}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onFocus={handleFocus}
        onBlur={handleBlur}
      >
        {/* Brand Row: Rail Icon (collapsed) <-> Horizontal Logo (expanded) + Pin Control */}
        <div className="portal-sidebar-brand-row">
          <a
            href="#/portal"
            aria-label="Astralink Publishing Home"
            title="Astralink Publishing"
            className="portal-sidebar-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--astral-navy)]"
            onClick={(e) => {
              e.preventDefault();
              handleSelectNav('home');
            }}
          >
            <span className="portal-brand-mark" aria-hidden="true">
              <img
                src={import.meta.env.BASE_URL + 'brand/astralink-rail-icon.svg'}
                alt=""
                loading="eager"
                decoding="async"
                className={cn('portal-brand-logo-icon', isVisualExpanded && 'is-hidden')}
              />
              <img
                src={import.meta.env.BASE_URL + 'brand/astralink-horizontal.svg'}
                alt=""
                loading="eager"
                decoding="async"
                className={cn('portal-brand-logo-full', isVisualExpanded && 'is-visible')}
              />
            </span>
          </a>

          <div className={cn('portal-brand-controls', !isVisualExpanded && 'is-collapsed')}>
            <button
              type="button"
              className={cn('portal-sidebar-icon-btn', isPinned && 'is-pinned')}
              aria-label={isPinned ? 'Unpin sidebar' : 'Pin sidebar'}
              aria-pressed={isPinned}
              title={isPinned ? 'Unpin to Auto Rail' : 'Pin sidebar open'}
              tabIndex={isVisualExpanded ? 0 : -1}
              onClick={handleTogglePin}
            >
              {isPinned ? <PinOff size={15} aria-hidden="true" /> : <Pin size={15} aria-hidden="true" />}
            </button>
          </div>
        </div>

        {/* Eligible Navigation Items (Independent Scroll) */}
        <nav
          ref={navRef}
          aria-label="Portal sections"
          className="portal-rail-nav ds-scroll-thin"
          onScroll={hideRailTip}
        >
          {accountShoppingLinks && (
            <>
              <a href="/account?accountTab=orders" aria-label="Orders" title={isCollapsedRail ? 'Orders' : undefined}
                className="portal-rail-item focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--astral-navy)]">
                <span className="portal-rail-icon"><ShoppingBag size={19} aria-hidden="true" /></span>
                <span className="portal-rail-label">Orders</span>
              </a>
              <a href="/bookstore/wishlist" aria-label="Wishlist" title={isCollapsedRail ? 'Wishlist' : undefined}
                className="portal-rail-item focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--astral-navy)]">
                <span className="portal-rail-icon"><Heart size={19} aria-hidden="true" /></span>
                <span className="portal-rail-label">Wishlist</span>
              </a>
            </>
          )}
          {items.map((item) => {
            const isActive = activeNav === item.id;
            const iconName = getPortalNavIconName(item.id);
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                aria-label={item.label}
                title={isCollapsedRail ? item.label : undefined}
                className={cn(
                  'portal-rail-item focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--astral-navy)]',
                  isActive && 'is-active',
                )}
                onMouseEnter={(e) => showRailTip(item.label, e.currentTarget)}
                onMouseLeave={hideRailTip}
                onFocus={(e) => showRailTip(item.label, e.currentTarget)}
                onBlur={hideRailTip}
                onClick={() => handleSelectNav(item.id)}
              >
                <span className="portal-rail-icon">
                  <AstralIcon name={iconName} size={19} decorative />
                  {item.badge ? <span className="portal-rail-dot" aria-hidden="true" /> : null}
                </span>
                <span className="portal-rail-label">{item.label}</span>
                {item.badge ? (
                  <span className="portal-rail-badge" aria-label={`${item.badge} pending`}>
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer: My Profile (primary) + unobtrusive Focus Mode */}
        <div className="portal-sidebar-foot">
          <button
            type="button"
            aria-current={activeNav === 'profile' ? 'page' : undefined}
            aria-label="My Profile"
            title={isCollapsedRail ? 'My Profile' : undefined}
            className={cn(
              'portal-rail-item focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--astral-navy)]',
              activeNav === 'profile' && 'is-active',
            )}
            onMouseEnter={(e) => showRailTip('My Profile', e.currentTarget)}
            onMouseLeave={hideRailTip}
            onFocus={(e) => showRailTip('My Profile', e.currentTarget)}
            onBlur={hideRailTip}
            onClick={() => handleSelectNav('profile')}
          >
            <span className="portal-rail-icon">
              <AstralIcon name="authors" size={19} decorative />
              {profilePendingCount > 0 ? <span className="portal-rail-dot" aria-hidden="true" /> : null}
            </span>
            <span className="portal-rail-label">My Profile</span>
            {profilePendingCount > 0 ? (
              <span className="portal-rail-badge" aria-label={`${profilePendingCount} incomplete`}>
                {profilePendingCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            aria-label="Focus mode"
            title={isCollapsedRail ? 'Focus mode (hide sidebar)' : 'Hide sidebar'}
            className="portal-rail-item portal-rail-item--subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--astral-navy)]"
            onMouseEnter={(e) => showRailTip('Focus mode', e.currentTarget)}
            onMouseLeave={hideRailTip}
            onFocus={(e) => showRailTip('Focus mode', e.currentTarget)}
            onBlur={hideRailTip}
            onClick={handleEnterFocus}
          >
            <span className="portal-rail-icon">
              <PanelLeftClose size={16} aria-hidden="true" />
            </span>
            <span className="portal-rail-label">Hide sidebar</span>
          </button>
        </div>
      </aside>

      {/* Contextual Floating Tooltip in Collapsed Rail Mode */}
      {railTooltip && isCollapsedRail && (
        <div
          role="tooltip"
          className="portal-rail-tooltip pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-[8px] bg-[#0D1B33] px-2.5 py-1.5 text-[12px] font-medium text-white shadow-[0_8px_20px_-6px_rgba(13,27,51,0.35)]"
          style={{ top: railTooltip.top, left: railTooltip.left }}
        >
          {railTooltip.label}
        </div>
      )}
    </>
  );
}
