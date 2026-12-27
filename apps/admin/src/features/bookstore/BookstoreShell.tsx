import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Boxes,
  ChevronRight,
  FolderTree,
  LayoutDashboard,
  LayoutTemplate,
  Menu,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Tag,
  Truck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { BOOKSTORE_SECTIONS } from './syntheticData';
import { buildBookstoreHash } from './bookstoreStore';
import type {
  BookstoreNavGroup,
  BookstoreRole,
  BookstoreSectionId,
} from './types';
import { Button as DsButton, Status as DsStatus } from '../../design-system';
import { cn } from '@/lib/utils';

const sectionIcons: Record<BookstoreSectionId, typeof LayoutDashboard> = {
  overview: LayoutDashboard,
  books: BookOpen,
  authors: UserCheck,
  categories: FolderTree,
  inventory: Boxes,
  orders: ShoppingBag,
  customers: Users,
  discounts: Tag,
  shipping: Truck,
  storefront: LayoutTemplate,
  publication: PackageCheck,
  reports: BarChart3,
  settings: Settings,
};

const navGroups: BookstoreNavGroup[] = [
  'Operations',
  'Catalogue',
  'Fulfillment & Growth',
  'Governance',
];

const roleLabels: Record<BookstoreRole, string> = {
  catalogue_publisher: 'Catalogue Publisher (Full + Approve)',
  catalogue_manager: 'Catalogue Manager (Edit + Submit)',
  read_only_viewer: 'Read-Only Viewer',
};

export interface BookstoreShellProps {
  section: BookstoreSectionId;
  recordId: string;
  role: BookstoreRole;
  appearanceTheme: 'classic' | 'website';
  appearanceMotion: 'enhanced' | 'reduced';
  counts: {
    pendingApprovals: number;
    lowStock: number;
    openOrders: number;
  };
  simulatedLoading: boolean;
  isLiveBackend?: boolean;
  onRefreshLive?: () => void;
  onNavigateSection: (section: BookstoreSectionId, recordId?: string) => void;
  onSwitchToPublishing: () => void;
  onSwitchToPortal: () => void;
  onRoleChange: (role: BookstoreRole) => void;
  onResetDataset: () => void;
  onToggleSimulatedLoading: () => void;
  children: ReactNode;
}

export default function BookstoreShell({
  section,
  recordId,
  role,
  appearanceTheme,
  appearanceMotion,
  counts,
  simulatedLoading,
  isLiveBackend = false,
  onRefreshLive,
  onNavigateSection,
  onSwitchToPublishing,
  onSwitchToPortal,
  onRoleChange,
  onResetDataset,
  onToggleSimulatedLoading,
  children,
}: BookstoreShellProps) {
  const [isRail, setIsRail] = useState(false);
  const [mobile, setMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width:720px)').matches : false,
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width:720px)');
    const onChange = () => {
      setMobile(mq.matches);
      setMobileOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [section, recordId]);

  const currentMeta = useMemo(
    () => BOOKSTORE_SECTIONS.find((s) => s.id === section) ?? BOOKSTORE_SECTIONS[0],
    [section],
  );

  const badgeForSection = (id: BookstoreSectionId): number | undefined => {
    if (id === 'publication' && counts.pendingApprovals > 0) return counts.pendingApprovals;
    if (id === 'inventory' && counts.lowStock > 0) return counts.lowStock;
    if (id === 'orders' && counts.openOrders > 0) return counts.openOrders;
    return undefined;
  };

  return (
    <div
      className={cn(
        'workspace admin-shell ds-shell',
        mobile ? 'shell-drawer-mode' : isRail ? 'sidebar-mode-auto' : 'sidebar-mode-pinned',
      )}
      data-theme={appearanceTheme}
      data-motion={appearanceMotion}
    >
      <a
        className="skip"
        href="#bookstore-main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('bookstore-main-content')?.focus();
        }}
      >
        Skip to Bookstore content
      </a>

      {mobile && mobileOpen && (
        <button
          type="button"
          className="nav-backdrop"
          aria-label="Dismiss navigation overlay"
          onClick={() => setMobileOpen(false)}
          tabIndex={-1}
        />
      )}

      {!mobile && <div className="ds-sidebar-dock-spacer" aria-hidden="true" />}
      <aside
        className={cn(
          'sidebar ds-sidebar',
          mobileOpen && 'expanded',
          !mobile && isRail && 'is-rail',
        )}
        inert={mobile && !mobileOpen ? true : undefined}
        id="bookstore-navigation"
        aria-label="Bookstore management navigation"
      >
        <div className="sidebar-brand-row ds-sidebar-brand-row">
          <a
            className={cn('brand ds-brand', !mobile && isRail && 'is-rail')}
            href={buildBookstoreHash('overview')}
            title="Astralink Bookstore Manager"
            onClick={(e) => {
              e.preventDefault();
              onNavigateSection('overview');
            }}
          >
            <img
              src={`${import.meta.env.BASE_URL}brand/${!mobile && isRail ? 'astralink-rail-icon.svg' : 'astralink-horizontal.svg'}`}
              alt="Astralink Publishing"
              className={cn(!mobile && isRail && 'ds-brand-compact-img')}
            />
            {(!isRail || mobile) && <span>Bookstore Manager</span>}
          </a>

          {mobile && (
            <button
              type="button"
              className="icon-button sidebar-close"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
            >
              <X size={19} />
            </button>
          )}
        </div>

        {/* Quiet Workspace Switcher */}
        {(!isRail || mobile) && (
          <div className="mb-2 rounded-[10px] border border-[var(--ds-sidebar-border)] bg-[var(--ds-surface)] p-1">
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={onSwitchToPublishing}
                className="rounded-[7px] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ds-text-muted)] hover:bg-[var(--ds-sidebar-hover)] hover:text-[var(--ds-text)] transition-colors"
              >
                Publishing
              </button>
              <button
                type="button"
                aria-current="true"
                className="rounded-[7px] bg-[var(--ds-sidebar-active)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--ds-navy)]"
              >
                Bookstore
              </button>
            </div>
          </div>
        )}

        <nav aria-label="Bookstore modules" className="ds-rail-nav">
          {navGroups.map((group, groupIndex) => {
            const items = BOOKSTORE_SECTIONS.filter((s) => s.group === group);
            return (
              <div key={group}>
                {groupIndex > 0 && <div className="nav-divider" />}
                {(!isRail || mobile) && <p className="nav-label">{group}</p>}
                {items.map((item) => {
                  const Icon = sectionIcons[item.id];
                  const active = section === item.id;
                  const count = badgeForSection(item.id);
                  return (
                    <a
                      key={item.id}
                      href={buildBookstoreHash(item.id)}
                      aria-current={active ? 'page' : undefined}
                      aria-label={item.label}
                      title={item.label}
                      className={cn('ds-rail-link', active && 'active')}
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigateSection(item.id);
                      }}
                    >
                      <Icon size={17} aria-hidden="true" />
                      <span className={cn(!mobile && isRail && 'sr-only', 'truncate')}>
                        {item.label}
                      </span>
                      {(!isRail || mobile) && count !== undefined && (
                        <span
                          className={cn(
                            'ml-auto rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                            active
                              ? 'bg-[var(--ds-navy)] text-white'
                              : 'bg-[var(--ds-copper-tint)] text-[var(--ds-copper-shadow)]',
                          )}
                        >
                          {count}
                        </span>
                      )}
                    </a>
                  );
                })}
              </div>
            );
          })}

          <div className="nav-divider" />
          {(!isRail || mobile) && <p className="nav-label">Connected apps</p>}
          <button
            type="button"
            onClick={onSwitchToPublishing}
            className="ds-rail-link w-full text-left"
            title="Switch to Publishing Operations (PPMS)"
          >
            <ArrowLeftRight size={17} aria-hidden="true" />
            <span className={cn(!mobile && isRail && 'sr-only')}>Publishing PPMS</span>
          </button>
          <button
            type="button"
            onClick={onSwitchToPortal}
            className="ds-rail-link w-full text-left"
            title="Open Author Portal"
          >
            <UserCheck size={17} aria-hidden="true" />
            <span className={cn(!mobile && isRail && 'sr-only')}>Author Portal</span>
          </button>
        </nav>

        <div className={cn('ds-sidebar-foot', !mobile && isRail && 'items-center')}>
          <div className={cn('flex items-center gap-2.5 px-2.5 py-2', !mobile && isRail && 'justify-center px-1')}>
            <ShieldCheck size={17} aria-hidden="true" className="shrink-0 text-[var(--ds-copper)]" />
            {(!isRail || mobile) && (
              <div className="min-w-0">
                <strong className="block truncate text-[12px] font-semibold text-[var(--ds-text)]">
                  {isLiveBackend ? 'Medusa Commerce Connected' : 'Synthetic M04 Adapter'}
                </strong>
                <small className="block truncate text-[11px] text-[var(--ds-text-muted)]">
                  {isLiveBackend ? 'Live INR catalogue & stock' : 'No live Medusa/Firestore writes'}
                </small>
              </div>
            )}
          </div>
        </div>
      </aside>

      <div className="main-area" inert={mobile && mobileOpen ? true : undefined}>
        <header ref={headerRef} className="topbar ds-topbar bookstore-topbar">
          <div className="breadcrumb">
            <button
              type="button"
              className="sidebar-toggle icon-button"
              aria-label={mobile ? 'Toggle navigation' : isRail ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => (mobile ? setMobileOpen((v) => !v) : setIsRail((v) => !v))}
            >
              {mobile ? (
                <Menu size={20} />
              ) : isRail ? (
                <PanelLeftOpen size={19} />
              ) : (
                <PanelLeftClose size={19} />
              )}
            </button>

            <nav className="breadcrumb-trail" aria-label="Bookstore breadcrumb">
              <ol>
                <li>
                  <a
                    className="crumb-link"
                    href={buildBookstoreHash('overview')}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigateSection('overview');
                    }}
                  >
                    Bookstore
                  </a>
                </li>
                {section !== 'overview' && (
                  <li>
                    <ChevronRight size={14} aria-hidden="true" />
                    <span className="crumb-current" aria-current="page">
                      {currentMeta.label}
                    </span>
                  </li>
                )}
                {recordId && (
                  <li>
                    <ChevronRight size={14} aria-hidden="true" />
                    <span className="crumb-current">{recordId}</span>
                  </li>
                )}
              </ol>
            </nav>
          </div>

          <div className="topbar-actions flex flex-wrap items-center gap-2">
            {isLiveBackend ? (
              <DsButton
                size="sm"
                variant="secondary"
                leadingIcon={<RotateCcw size={13} />}
                onClick={onRefreshLive}
                title="Refresh live records from Medusa Commerce"
              >
                Refresh Live Data
              </DsButton>
            ) : (
              <>
                <label className="sr-only" htmlFor="bookstore-role-select">
                  Simulated bookstore permission role
                </label>
                <select
                  id="bookstore-role-select"
                  value={role}
                  onChange={(e) => onRoleChange(e.target.value as BookstoreRole)}
                  className="h-9 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-2.5 text-[12px] font-semibold text-[var(--ds-navy)] focus-visible:outline-none focus-visible:border-[var(--ds-navy)]"
                  title="Simulate RBAC permission levels in M04 preview"
                >
                  {(Object.keys(roleLabels) as BookstoreRole[]).map((r) => (
                    <option key={r} value={r}>
                      {roleLabels[r]}
                    </option>
                  ))}
                </select>

                <DsButton
                  size="sm"
                  variant="ghost"
                  onClick={onToggleSimulatedLoading}
                  title="Preview skeleton loading state across modules"
                >
                  {simulatedLoading ? 'Stop Loading' : 'Preview Loading'}
                </DsButton>

                <DsButton
                  size="sm"
                  variant="secondary"
                  leadingIcon={<RotateCcw size={13} />}
                  onClick={onResetDataset}
                  title="Reset synthetic bookstore data"
                >
                  Reset Demo
                </DsButton>
              </>
            )}
          </div>
        </header>

        <main id="bookstore-main-content" tabIndex={-1} className="main-content">
          {/* Explicit Mode Banner */}
          <div
            role="status"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-warning-border)] bg-[var(--ds-copper-tint)]/75 px-4 py-2.5 text-[12px] text-[var(--ds-text)]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles size={14} className="shrink-0 text-[var(--ds-copper)]" aria-hidden="true" />
              {isLiveBackend ? (
                <span>
                  <strong className="text-[var(--ds-navy)]">Live Medusa Commerce Backend</strong>{' '}
                  · Managing authoritative publishing plans, books, editions, INR pricing, and inventory. Approved changes reflect on Main and Bookstore immediately without rebuilding. Zoho Payments and Zoho Books remain deferred.
                </span>
              ) : (
                <span>
                  <strong className="text-[var(--ds-navy)]">Isolated Synthetic Bookstore Dataset</strong>{' '}
                  · Changes stay in-memory via the M04 mock adapter. No live Medusa commerce, payment, or production publication mutations are executed.
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <DsStatus
                tone={
                  role === 'catalogue_publisher'
                    ? 'success'
                    : role === 'catalogue_manager'
                      ? 'info'
                      : 'warning'
                }
                label={
                  role === 'catalogue_publisher'
                    ? 'Publisher Access'
                    : role === 'catalogue_manager'
                      ? 'Manager Access'
                      : 'Read-Only Mode'
                }
              />
            </div>
          </div>

          {children}

          <footer>
            {isLiveBackend
              ? 'Astralink Bookstore & Commerce Management · Connected to Medusa v2 · India / INR'
              : 'Astralink Bookstore Management (M04 Frontend) · Independent workspace · Isolated synthetic preview adapter'}
          </footer>
        </main>
      </div>
    </div>
  );
}
