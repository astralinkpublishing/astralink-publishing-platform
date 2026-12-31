import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  PanelLeftClose,
  PanelLeftOpen,
  ChartNoAxesColumn,
  FileSignature,
  FileText,
  Headphones,
  LayoutGrid,
  Plus,
  Sparkles,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import './unifiedAccountShell.css';

export type AccountMenuId =
  | 'home'
  | 'plans'
  | 'agreement'
  | 'books'
  | 'challenges'
  | 'payments'
  | 'royalties'
  | 'documents'
  | 'support'
  | 'profile';

export interface AccountMenuItem {
  id: AccountMenuId;
  href: string;
  onSelect?: () => void;
  badge?: number;
}

const menu = {
  home: { label: 'My Books', shortLabel: 'Books', icon: BookOpen },
  books: { label: 'My Books', shortLabel: 'Books', icon: BookOpen },
  challenges: { label: 'Writing Challenges', shortLabel: 'Challenges', icon: Sparkles },
  agreement: { label: 'Agreements', shortLabel: 'Agreements', icon: FileSignature },
  plans: { label: 'Publishing Plans', shortLabel: 'Plans', icon: Sparkles },
  payments: { label: 'Payments & Documents', shortLabel: 'Payments', icon: Wallet },
  royalties: { label: 'Royalties', shortLabel: 'Royalties', icon: ChartNoAxesColumn },
  documents: { label: 'Payments & Documents', shortLabel: 'Docs', icon: FileText },
  profile: { label: 'My Profile', shortLabel: 'Profile', icon: UserRound },
  support: { label: 'Support', shortLabel: 'Support', icon: Headphones },
} as const;

const desktopIds: AccountMenuId[] = ['books', 'challenges', 'payments', 'royalties', 'profile', 'support'];

const MOBILE_PRIMARY_IDS: AccountMenuId[] = ['books', 'payments', 'royalties', 'profile'];

export default function UnifiedAccountSidebar({
  items,
  active,
  logoSrc = '/assets/identity/astralink-horizontal.svg',
  newBookHref,
  onNewBook,
  mobileTrailing,
}: {
  items: readonly AccountMenuItem[];
  active: AccountMenuId;
  logoSrc?: string;
  newBookHref?: string;
  onNewBook?: () => void;
  mobileTrailing?: ReactNode;
}) {
  const [pinned, setPinned] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const sheetId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMoreOpen(false);
  }, [active]);

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMoreOpen(false);
        moreBtnRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  const byId = new Map<AccountMenuId, AccountMenuItem>();
  for (const item of items) byId.set(item.id, item);

  const primaryMobileItems = MOBILE_PRIMARY_IDS.map((id) => byId.get(id)).filter(
    (item): item is AccountMenuItem => Boolean(item),
  );
  const primaryIdSet = new Set(primaryMobileItems.map((item) => item.id));
  const secondaryMobileItems = items.filter((item) => !primaryIdSet.has(item.id));
  const secondaryActive = secondaryMobileItems.some((item) => item.id === active);
  const secondaryBadgeTotal = secondaryMobileItems.reduce(
    (sum, item) => sum + (item.badge ?? 0),
    0,
  );

  const selected = menu[active] ?? menu.home;

  function handleNavigate(
    event: React.MouseEvent<HTMLAnchorElement>,
    item: AccountMenuItem,
  ) {
    if (
      item.onSelect &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      event.button === 0
    ) {
      event.preventDefault();
      item.onSelect();
    }
    setMoreOpen(false);
  }

  function handleNewBookClick(event: React.MouseEvent<HTMLAnchorElement>) {
    if (
      onNewBook &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      event.button === 0
    ) {
      event.preventDefault();
      onNewBook();
    }
    setMoreOpen(false);
  }

  return (
    <>
      {/* Desktop Full-Height Sidebar + Compact Mobile Top Bar */}
      <aside className="ua-sidebar" data-pinned={pinned} aria-label="Author Studio navigation">
        <div className="ua-sidebar-brand">
          <div className="ua-mobile-brand-group">
            <a href="/" className="ua-brand-link" aria-label="Astralink Publishing website">
              <img src={logoSrc} alt="Astralink Publishing" />
              <span className="ua-brand-caption">Author Studio</span>
            </a>
            <span className="ua-mobile-divider" aria-hidden="true" />
            <span className="ua-mobile-title">{selected.label}</span>
          </div>
          <div className="ua-mobile-actions">
            {byId.get('support') && (
              <a
                href={byId.get('support')!.href}
                className="ua-mobile-site-icon"
                aria-label="Support"
                onClick={(event) => handleNavigate(event, byId.get('support')!)}
              >
                <Headphones size={16} strokeWidth={1.85} aria-hidden="true" />
              </a>
            )}
            {newBookHref && (
              <a
                href={newBookHref}
                className="ua-mobile-new-btn"
                aria-label="Publish a new book"
                onClick={handleNewBookClick}
              >
                <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
                <span>New</span>
              </a>
            )}
            {mobileTrailing}
            <a href="/" className="ua-mobile-site-icon" aria-label="Back to Astralink Website">
              <ArrowUpRight size={15} strokeWidth={1.8} aria-hidden="true" />
            </a>
          </div>
        </div>

        <nav className="ua-menu" aria-label="Author Studio sections">
          <div className="ua-menu-group">
            {desktopIds.map(id => {
              const item = byId.get(id) ?? (id === 'books' ? byId.get('home') : undefined);
              if (!item) return null;
              const { label, icon: Icon } = menu[id];
              const isSelected =
                active === id ||
                (id === 'books' && ['home', 'plans', 'agreement'].includes(active)) ||
                (id === 'payments' && active === 'documents');
              return (
                <a key={id} href={item.href} aria-label={label}
                  aria-current={isSelected ? 'page' : undefined}
                  className={'ua-menu-item' + (isSelected ? ' ua-menu-active' : '')}
                  onClick={event => handleNavigate(event, item)}>
                  <Icon size={19} strokeWidth={isSelected ? 2 : 1.7} aria-hidden="true" />
                  <span>{label}</span>
                  {!!item.badge && <span className="ua-menu-count">{item.badge}</span>}
                </a>
              );
            })}
          </div>
        </nav>

        <div className="ua-sidebar-footer">
          <button type="button" className="ua-back-site" aria-pressed={pinned}
            aria-label={pinned ? 'Unpin sidebar' : 'Pin sidebar'} onClick={()=>setPinned(!pinned)}>
            {pinned ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
            <span>{pinned ? 'Unpin sidebar' : 'Pin sidebar'}</span>
          </button>
          <a href="/" className="ua-back-site" aria-label="Back to Website">
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to Website</span>
          </a>
        </div>
      </aside>

      {/* Mobile Native-App 5-Tab Bottom Navigation */}
      <nav className="ua-mobile-bottom-nav" aria-label="Author Studio mobile navigation">
        {primaryMobileItems.map((item) => {
          const { shortLabel, icon: Icon } = menu[item.id];
          const isActive = active === item.id && !moreOpen;
          return (
            <a
              key={item.id}
              href={item.href}
              aria-current={active === item.id ? 'page' : undefined}
              className={'ua-mobile-tab' + (isActive ? ' is-active' : '')}
              onClick={(event) => handleNavigate(event, item)}
            >
              <span className="ua-mobile-tab-icon">
                <Icon size={20} strokeWidth={isActive ? 2.1 : 1.75} aria-hidden="true" />
                {!!item.badge && (
                  <span className="ua-mobile-tab-badge" aria-label={`${item.badge} pending`}>
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                )}
              </span>
              <span className="ua-mobile-tab-label">{shortLabel}</span>
            </a>
          );
        })}

        <button
          ref={moreBtnRef}
          type="button"
          className={'ua-mobile-tab' + (moreOpen || secondaryActive ? ' is-active' : '')}
          aria-expanded={moreOpen}
          aria-controls={sheetId}
          aria-label={moreOpen ? 'Close more menu' : 'More sections'}
          onClick={() => setMoreOpen((v) => !v)}
        >
          <span className="ua-mobile-tab-icon">
            {moreOpen ? (
              <X size={20} strokeWidth={2.1} aria-hidden="true" />
            ) : (
              <LayoutGrid
                size={20}
                strokeWidth={secondaryActive ? 2.1 : 1.75}
                aria-hidden="true"
              />
            )}
            {!moreOpen && secondaryBadgeTotal > 0 && (
              <span className="ua-mobile-tab-badge" aria-label={`${secondaryBadgeTotal} pending`}>
                {secondaryBadgeTotal > 9 ? '9+' : secondaryBadgeTotal}
              </span>
            )}
          </span>
          <span className="ua-mobile-tab-label">More</span>
        </button>
      </nav>

      {/* Mobile Slide-Up Sheet for Secondary Sections */}
      {moreOpen && (
        <div
          className="ua-sheet-backdrop"
          role="presentation"
          onClick={() => setMoreOpen(false)}
        >
          <div
            ref={sheetRef}
            id={sheetId}
            role="dialog"
            aria-modal="true"
            aria-label="More Author Studio sections"
            className="ua-sheet"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="ua-sheet-handle" aria-hidden="true" />
            <div className="ua-sheet-header">
              <span>More sections</span>
              <button
                type="button"
                className="ua-sheet-close"
                aria-label="Close menu"
                onClick={() => setMoreOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="ua-sheet-grid">
              {secondaryMobileItems.map((item) => {
                const { label, icon: Icon } = menu[item.id];
                const isActive = active === item.id;
                return (
                  <a
                    key={item.id}
                    href={item.href}
                    aria-current={isActive ? 'page' : undefined}
                    className={'ua-sheet-item' + (isActive ? ' is-active' : '')}
                    onClick={(event) => handleNavigate(event, item)}
                  >
                    <span className="ua-sheet-item-icon">
                      <Icon size={18} strokeWidth={isActive ? 2 : 1.75} aria-hidden="true" />
                    </span>
                    <span className="ua-sheet-item-label">{label}</span>
                    {!!item.badge && (
                      <span className="ua-menu-count" aria-label={`${item.badge} pending`}>
                        {item.badge}
                      </span>
                    )}
                  </a>
                );
              })}
            </div>
            <div className="ua-sheet-footer">
              <button type="button" className="ua-back-site" aria-pressed={pinned}
            aria-label={pinned ? 'Unpin sidebar' : 'Pin sidebar'} onClick={()=>setPinned(!pinned)}>
            {pinned ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
            <span>{pinned ? 'Unpin sidebar' : 'Pin sidebar'}</span>
          </button>
          <a href="/" className="ua-back-site" aria-label="Back to Website">
                <ArrowLeft size={15} aria-hidden="true" />
                <span>Back to Astralink Website</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
