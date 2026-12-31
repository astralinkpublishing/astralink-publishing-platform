import React, { useEffect, useRef } from 'react';
import { ArrowUpRight, ChevronDown, UserCircle2 } from 'lucide-react';
import type { PageId } from '../data/publishingData';
import { pagePaths } from '../lib/splitNavigation';

interface SiteHeaderProps {
  currentPage: PageId;
  isScrolled: boolean;
  headerHidden?: boolean;
  mobileMenuOpen?: boolean;
  isDesktopNav: boolean;
  moreMenuOpen: boolean;
  onSetMoreMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onNavigate: (page: PageId) => void;
  onPrefetch?: (page: PageId) => void;
  hrefFor?: (page: PageId) => string;
  accountName?: string;
  logoSrc?: string;
}

const PRIMARY_NAV_ITEMS: [PageId, string][] = [
  ['plans', 'Plans'], ['writing-challenges', 'Writing Challenges'], ['process', 'Process'], ['authors', 'Authors'], ['contact', 'Contact'],
];
const MORE_GROUPS: { title: string; items: [PageId, string, string][] }[] = [
  { title: 'About Astralink', items: [['about', 'About Us', 'About'], ['faq', 'FAQs', 'FAQs']] },
  { title: 'For authors', items: [['portal', 'Author Royalty Portal', 'Portal']] },
  { title: 'Policies', items: [['privacy', 'Privacy policy', 'Privacy'], ['terms', 'Terms', 'Terms']] },
];
const moreItems = MORE_GROUPS.flatMap(group => group.items);
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-astral-navy';
const navLink = 'relative inline-flex min-h-11 items-center justify-center gap-1 rounded-sm px-2 min-[1100px]:px-3.5 text-[14px] font-medium whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none ' + focus;
const activeUnderline = 'after:absolute after:inset-x-2 after:bottom-1 after:h-0.5 after:rounded-full after:bg-astral-copper-ink after:content-[\'\']';
const active = 'text-astral-navy font-semibold ' + activeUnderline;
const inactive = 'text-astral-slate hover:text-astral-navy';

export function activeHeaderItem(page: PageId) {
  if (page === 'home' || PRIMARY_NAV_ITEMS.some(([id]) => id === page)) return page;
  if (moreItems.some(([id]) => id === page) || page === 'agreement') return 'more';
  return page === 'publish' || page === 'account' ? page : null;
}

export const SiteHeader = ({ currentPage, isScrolled, headerHidden = false, mobileMenuOpen = false, isDesktopNav, moreMenuOpen, onSetMoreMenuOpen, onNavigate, onPrefetch, hrefFor = page => pagePaths[page], accountName = 'Author Login', logoSrc = '/assets/aistudio/02_Horizontal_a6c5acb3.svg' }: SiteHeaderProps) => {
  const dropdown = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const selected = activeHeaderItem(currentPage);
  const currentMore = moreItems.find(([id]) => id === currentPage);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const outside = (event: PointerEvent) => {
      if (!dropdown.current?.contains(event.target as Node)) onSetMoreMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { onSetMoreMenuOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [moreMenuOpen, onSetMoreMenuOpen]);

  const navigate = (event: React.MouseEvent<HTMLAnchorElement>, page: PageId) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onSetMoreMenuOpen(false);
    onNavigate(page);
  };

  const prefetchOnIntent = (page: PageId) => ({
    onFocus: () => onPrefetch?.(page),
    onPointerEnter: (event: React.PointerEvent<HTMLAnchorElement>) => {
      if (event.pointerType === 'mouse') onPrefetch?.(page);
    },
  });

  return (
    <div id="site-header-wrap" data-scroll-hidden={headerHidden && !moreMenuOpen && !mobileMenuOpen ? "true" : "false"} className={`fixed inset-x-0 top-0 z-50 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${headerHidden && !moreMenuOpen && !mobileMenuOpen ? "-translate-y-full pointer-events-none has-[:focus-visible]:translate-y-0 has-[:focus-visible]:pointer-events-auto" : "translate-y-0"}`}>
      <header id="site-header" data-scrolled={isScrolled ? 'true' : 'false'} className="w-full border-b border-astral-ice bg-astral-paper text-astral-navy">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-2 px-4 sm:px-6 min-[900px]:h-[72px] min-[1100px]:gap-5 lg:px-8">
          <a href={hrefFor('home')} onClick={e => navigate(e, 'home')} aria-label="Astralink Publishing Home" aria-current={currentPage === 'home' ? 'page' : undefined} data-nav-active={selected === 'home' ? 'true' : undefined} className={'relative inline-flex min-h-11 shrink-0 items-center rounded-sm ' + focus + (selected === 'home' ? ' after:absolute after:inset-x-2 after:-bottom-1 after:h-0.5 after:rounded-full after:bg-astral-copper-ink' : '')}>
            <img src={logoSrc} alt="Astralink Publishing" className="h-9 w-auto object-contain min-[1100px]:h-[42px]" />
          </a>
          {isDesktopNav && <nav aria-label="Main navigation" data-header-style="modern-editorial" className="flex min-w-0 items-center gap-0.5 min-[1100px]:gap-1">
            {PRIMARY_NAV_ITEMS.map(([id, label]) => <a key={id} href={hrefFor(id)} onClick={e => navigate(e, id)} {...prefetchOnIntent(id)} aria-current={currentPage === id ? 'page' : undefined} data-nav-active={selected === id ? 'true' : undefined} className={navLink + ' ' + (selected === id ? active : inactive)}>{label}</a>)}
            <div ref={dropdown} className="relative" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) onSetMoreMenuOpen(false); }}>
              <button ref={trigger} type="button" aria-expanded={moreMenuOpen} aria-controls="site-more-pages" aria-label={selected === 'more' ? 'More pages, current page ' + (currentMore?.[1] || 'Publishing agreement') : 'More pages'} data-nav-active={selected === 'more' ? 'true' : undefined} className={navLink + ' ' + (selected === 'more' ? active : inactive)} onClick={() => onSetMoreMenuOpen(value => !value)} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); onSetMoreMenuOpen(true); requestAnimationFrame(() => dropdown.current?.querySelector<HTMLAnchorElement>('a')?.focus()); } }}>
                <span className="max-w-[76px] truncate">{selected === 'more' ? (currentMore?.[2] || 'Agreement') : 'More'}</span>
                <ChevronDown aria-hidden="true" size={14} className={'shrink-0 transition-transform motion-reduce:transition-none ' + (moreMenuOpen ? 'rotate-180' : '')} />
              </button>
              {moreMenuOpen && <div id="site-more-pages" className="site-nav-popover absolute right-0 top-full z-50 mt-2 w-60 rounded-xl border border-astral-ice bg-astral-paper p-2">
                {MORE_GROUPS.map(group => <div key={group.title} className="border-b border-astral-ice px-1 pb-2 pt-2 last:border-0 last:pb-0">
                  <p className="px-2 pb-1 text-xs font-medium text-astral-slate">{group.title}</p>
                  {group.items.map(([id, title]) => <a key={id} href={hrefFor(id)} onClick={e => navigate(e, id)} aria-current={currentPage === id ? 'page' : undefined} className={'flex min-h-11 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm ' + focus + ' ' + (currentPage === id ? 'bg-astral-mist font-semibold text-astral-navy' : 'text-astral-slate hover:bg-astral-mist hover:text-astral-navy')}><span>{title}</span><ArrowUpRight size={14} aria-hidden="true" className="shrink-0 text-astral-copper-ink" /></a>)}
                </div>)}
              </div>}
            </div>
          </nav>}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {isDesktopNav && <a href={hrefFor('account')} onClick={e => navigate(e, 'account')} {...prefetchOnIntent('account')} aria-current={currentPage === 'account' ? 'page' : undefined} data-nav-active={selected === 'account' ? 'true' : undefined} title={accountName} className={navLink + ' ' + (selected === 'account' ? active : inactive)}><UserCircle2 size={18} aria-hidden="true" className="shrink-0"/><span className="max-w-[110px] truncate">{accountName}</span></a>}
            <a href={hrefFor('publish')} onClick={e => navigate(e, 'publish')} {...prefetchOnIntent('publish')} aria-current={currentPage === 'publish' ? 'page' : undefined} data-nav-active={selected === 'publish' ? 'true' : undefined} className={'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-astral-navy px-3 text-sm font-semibold text-white transition-colors hover:bg-astral-matte-navy motion-reduce:transition-none ' + focus + (selected === 'publish' ? ' ring-2 ring-astral-copper-ink ring-offset-2' : '')}><span className="min-[1100px]:hidden">Publish</span><span className="hidden min-[1100px]:inline">Publish with us</span><ArrowUpRight size={14} aria-hidden="true" /></a>
          </div>
        </div>
      </header>
    </div>
  );
};
