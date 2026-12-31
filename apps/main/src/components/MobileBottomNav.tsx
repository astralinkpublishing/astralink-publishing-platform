import React, { useEffect, useId, useRef } from 'react';
import { ArrowUpRight, Phone, X } from 'lucide-react';
import type { PageId } from '../data/publishingData';
import { AstralIcon } from './icons';
import { ASTRALINK_PHONE_DISPLAY, ASTRALINK_PHONE_HREF, ASTRALINK_WHATSAPP_URL } from '../lib/contactDetails';

interface MobileBottomNavProps {
  currentPage: PageId;
  isDesktopNav: boolean;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onNavigate: (page: PageId) => void;
  signedIn?: boolean;
  accountLabel?: string;
}


/** Filled multi-color layered edition card + gold badge for "Plans" */
function PlansColoredIcon({ active }: { active: boolean }) {
  const uid = useId().replace(/:/g, '');
  const navyId = `plans-navy-${uid}`;
  const goldId = `plans-gold-${uid}`;
  return (
    <svg
      viewBox="0 0 28 28"
      className={`w-[26px] h-[26px] transition-transform duration-200 motion-reduce:transition-none ${active ? 'scale-105' : ''}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={navyId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#163F8A" />
          <stop offset="100%" stopColor="#0A2A66" />
        </linearGradient>
        <linearGradient id={goldId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#E99E65" />
          <stop offset="100%" stopColor="#CE6C2F" />
        </linearGradient>
      </defs>
      {/* Back stacked tier card */}
      <rect x="6.5" y="3.5" width="16" height="18" rx="3" fill="#F4DDC5" />
      {/* Front main plan card */}
      <rect x="4" y="6.5" width="17" height="18" rx="3.2" fill={`url(#${navyId})`} />
      {/* Copper top header band inside card */}
      <path d="M4 9.7A3.2 3.2 0 0 1 7.2 6.5h10.6A3.2 3.2 0 0 1 21 9.7v2.3H4V9.7z" fill="#CE6C2F" />
      {/* Plan feature lines */}
      <rect x="7" y="14.5" width="8.5" height="1.7" rx="0.85" fill="#E2EAF5" />
      <rect x="7" y="17.8" width="6.2" height="1.5" rx="0.75" fill="#E2EAF5" opacity="0.7" />
      <rect x="7" y="20.8" width="4.8" height="1.4" rx="0.7" fill="#E2EAF5" opacity="0.45" />
      {/* Golden seal badge */}
      <circle cx="20.5" cy="19.5" r="5" fill={`url(#${goldId})`} stroke="#FFFFFF" strokeWidth="1.5" />
      <path
        d="M18.4 19.6l1.4 1.4 2.8-3"
        fill="none"
        stroke="#0A2A66"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Filled multi-color Astralink author avatar + copper sign-in seal matching Home, Plans & Menu icons */
function AuthorLoginColoredIcon({ active, signedIn = false }: { active: boolean; signedIn?: boolean }) {
  const uid = useId().replace(/:/g, '');
  const navyId = `auth-navy-${uid}`;
  const goldId = `auth-gold-${uid}`;
  const copperId = `auth-copper-${uid}`;
  return (
    <svg
      viewBox="0 0 28 28"
      className={`w-[26px] h-[26px] transition-transform duration-200 motion-reduce:transition-none ${active ? 'scale-105' : ''}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={navyId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#163F8A" />
          <stop offset="100%" stopColor="#0A2A66" />
        </linearGradient>
        <linearGradient id={goldId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F4DDC5" />
          <stop offset="50%" stopColor="#E99E65" />
          <stop offset="100%" stopColor="#CE6C2F" />
        </linearGradient>
        <linearGradient id={copperId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#E99E65" />
          <stop offset="100%" stopColor="#AD5528" />
        </linearGradient>
      </defs>
      {/* Warm copper-gold author portrait head matching Astralink filled icon family */}
      <circle cx="13" cy="8.8" r="4.5" fill={`url(#${goldId})`} />
      {/* Deep Astralink navy shoulders filling the same optical footprint as Home & Plans */}
      <path
        d="M4.2 22.8c0-4.6 3.9-7.8 8.8-7.8s8.8 3.2 8.8 7.8a1.8 1.8 0 0 1-1.8 1.8H6a1.8 1.8 0 0 1-1.8-1.8z"
        fill={`url(#${navyId})`}
      />
      {/* Subtle champagne editorial collar accent echoing Home & Plans */}
      <path
        d="M10.4 15.2l2.6 2.8 2.6-2.8a7.4 7.4 0 0 0-5.2 0z"
        fill="#F4DDC5"
      />
      {/* Signature copper corner action badge matching PlansColoredIcon badge scale */}
      <circle cx="20.8" cy="19.8" r="4.8" fill={`url(#${copperId})`} stroke="#FFFFFF" strokeWidth="1.5" />
      {signedIn ? (
        <path
          d="M18.8 19.9l1.35 1.35 2.7-2.85"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M18.8 19.8h3.7M21.1 18.1l1.7 1.7-1.7 1.7"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

/** Filled multi-color 4-tile grid / close badge for "Menu" */
function MenuColoredIcon({ open }: { open: boolean }) {
  if (open) {
    return (
      <svg viewBox="0 0 28 28" className="w-[26px] h-[26px]" aria-hidden="true">
        <circle cx="14" cy="14" r="11" fill="#CE6C2F" />
        <path
          d="M10.2 10.2l7.6 7.6M17.8 10.2l-7.6 7.6"
          stroke="#FFFFFF"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 28" className="w-[26px] h-[26px]" aria-hidden="true">
      <rect x="4" y="4" width="9" height="9" rx="2.6" fill="#0A2A66" />
      <rect x="15" y="4" width="9" height="9" rx="2.6" fill="#CE6C2F" />
      <rect x="4" y="15" width="9" height="9" rx="2.6" fill="#E99E65" />
      <rect x="15" y="15" width="9" height="9" rx="2.6" fill="#53647C" />
    </svg>
  );
}

/** Compact colored filled icons for the Airbnb-style slide-up Menu drawer items */
function DrawerItemIcon({ id }: { id: PageId | 'whatsapp' }) {
  switch (id) {
    case 'publish':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="4" y="3.5" width="15" height="17" rx="2.8" fill="#CE6C2F" />
          <path d="M4 6.5a3 3 0 0 1 3-3h1.5v17H7a3 3 0 0 1-3-3v-11z" fill="#AD5528" />
          <rect x="10" y="6.5" width="6.5" height="8" rx="1.2" fill="#F4DDC5" />
          <circle cx="18" cy="17.5" r="4" fill="#E99E65" stroke="#FFFFFF" strokeWidth="1.2" />
        </svg>
      );
    case 'bookstore':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="3" y="4" width="5" height="16" rx="1.2" fill="#0A2A66" />
          <rect x="9.5" y="6" width="5" height="14" rx="1.2" fill="#CE6C2F" />
          <rect x="16" y="3.5" width="5" height="16.5" rx="1.2" fill="#E99E65" />
        </svg>
      );
    case 'writing-challenges':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="4" y="3.5" width="16" height="17" rx="2.8" fill="#0A2A66" />
          <path d="M12 7l1.5 3.2 3.5.5-2.5 2.4.6 3.5-3.1-1.7-3.1 1.7.6-3.5-2.5-2.4 3.5-.5L12 7z" fill="#E99E65" />
        </svg>
      );
    case 'authors':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <circle cx="12" cy="8.2" r="4.2" fill="#E99E65" />
          <path d="M4.5 20.5c0-4 3.4-6.8 7.5-6.8s7.5 2.8 7.5 6.8H4.5z" fill="#0A2A66" />
        </svg>
      );
    case 'process':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="3.5" y="4" width="17" height="4.5" rx="2" fill="#0A2A66" />
          <rect x="3.5" y="10" width="13.5" height="4.5" rx="2" fill="#CE6C2F" />
          <rect x="3.5" y="16" width="17" height="4.5" rx="2" fill="#53647C" />
        </svg>
      );
    case 'about':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" fill="#163F8A" />
          <circle cx="12" cy="8.2" r="1.4" fill="#E99E65" />
          <rect x="10.8" y="11" width="2.4" height="5.8" rx="1.2" fill="#FFFFFF" />
        </svg>
      );
    case 'faq':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path
            d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v9A2.5 2.5 0 0 1 17.5 17H10l-4.5 3.5V17H6.5A2.5 2.5 0 0 1 4 14.5v-9z"
            fill="#E99E65"
          />
          <text
            x="12"
            y="13.2"
            textAnchor="middle"
            fill="#0A2A66"
            fontSize="10"
            fontWeight="800"
            fontFamily="sans-serif"
          >
            ?
          </text>
        </svg>
      );
    case 'contact':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="3" y="5.5" width="18" height="13" rx="2.5" fill="#0A2A66" />
          <path
            d="M4 7l8 6 8-6"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'whatsapp':
    default:
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path
            fill="#CE6C2F"
            d="M12 2.2C6.6 2.2 2.2 6.5 2.2 11.8c0 1.8.5 3.5 1.4 5l-1.2 4.6 4.8-1.2c1.4.8 3.1 1.2 4.8 1.2 5.4 0 9.8-4.3 9.8-9.6 0-5.3-4.4-9.6-9.8-9.6z"
          />
          <path
            fill="#FFFFFF"
            d="M16.5 14.2c-.3-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1-.2.2-.6.8-.8.9-.1.2-.3.2-.5.1-.3-.1-1-.4-2-1.2-.7-.6-1.2-1.4-1.3-1.7-.1-.2 0-.4.1-.5l.4-.4c.1-.1.2-.2.2-.4.1-.1 0-.3 0-.4-.1-.1-.6-1.4-.8-1.9-.2-.4-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.1s.9 2.4 1 2.6c.1.2 1.7 2.7 4.2 3.7.6.2 1 .4 1.4.5.6.2 1.1.2 1.5.1.5-.1 1.4-.6 1.6-1.2.2-.6.2-1 .1-1.2 0-.1-.2-.2-.5-.3z"
          />
        </svg>
      );
  }
}

const DRAWER_GROUPS: { title: string; items: { id: PageId; label: string }[] }[] = [
  { title: 'Publishing', items: [{ id: 'writing-challenges', label: 'Writing Challenges' }, { id: 'process', label: 'Publishing Process' }, { id: 'authors', label: 'Our Authors' }] },
  { title: 'About & support', items: [{ id: 'about', label: 'About Us' }, { id: 'faq', label: 'FAQs' }, { id: 'contact', label: 'Contact Us' }] },
  { title: 'For authors', items: [{ id: 'portal', label: 'Author Royalty Portal' }] },
];
const drawerItems = DRAWER_GROUPS.flatMap(group => group.items);
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-astral-navy';
export function MobileBottomNav({ currentPage, isDesktopNav, menuOpen, onToggleMenu, onCloseMenu, onNavigate, signedIn = false, accountLabel = signedIn ? 'Account' : 'Author' }: MobileBottomNavProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const sheet = dialog.current;
    if (!sheet || isDesktopNav || !menuOpen) return;
    if (!sheet.open) sheet.showModal();
    closeButton.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      if (sheet.open) sheet.close();
      document.body.style.overflow = previousOverflow;
      menuButton.current?.focus({ preventScroll: true });
    };
  }, [menuOpen, isDesktopNav]);
  if (isDesktopNav) return null;
  const go = (page: PageId) => { onCloseMenu(); onNavigate(page); };
  const menuActive = menuOpen || drawerItems.some(item => item.id === currentPage) || ['publish','privacy','terms','agreement'].includes(currentPage);
  const tabs = [
    { id: 'home' as const, label: 'Home', icon: <AstralIcon name="home" size={26} /> },
    { id: 'plans' as const, label: 'Plans', icon: <PlansColoredIcon active={currentPage === 'plans'} /> },
    { id: 'account' as const, label: accountLabel, icon: <AuthorLoginColoredIcon active={currentPage === 'account'} signedIn={signedIn} /> },
  ];
  return (
    <>
      <dialog id="mobile-site-menu" ref={dialog} aria-labelledby="mobile-menu-title" onCancel={event => { event.preventDefault(); onCloseMenu(); }} onClick={event => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientY < rect.top || event.clientY > rect.bottom || event.clientX < rect.left || event.clientX > rect.right) onCloseMenu(); } }} className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border-t border-astral-ice bg-astral-paper p-0 text-astral-navy backdrop:bg-astral-midnight/45">
        <div className="mx-auto max-w-lg px-5 pt-4 pb-[calc(20px+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between gap-3 border-b border-astral-ice pb-3">
            <h2 id="mobile-menu-title" className="font-serif text-xl font-semibold">Explore Astralink</h2>
            <button ref={closeButton} type="button" aria-label="Close navigation menu" onClick={onCloseMenu} className={'flex h-11 w-11 items-center justify-center rounded-full bg-astral-mist ' + focus}><X size={20} aria-hidden="true"/></button>
          </div>
          {DRAWER_GROUPS.map(group => <section key={group.title} className="border-b border-astral-ice py-3">
            <h3 className="mb-1 text-xs font-medium text-astral-slate">{group.title}</h3>
            {group.items.map(item => <button key={item.id} type="button" aria-current={currentPage === item.id ? 'page' : undefined} onClick={() => go(item.id)} className={'flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm font-medium ' + focus + (currentPage === item.id ? ' bg-astral-mist text-astral-navy' : ' text-astral-slate hover:bg-astral-mist hover:text-astral-navy')}>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center">{item.id === 'portal' ? <AuthorLoginColoredIcon active={false} /> : <DrawerItemIcon id={item.id} />}</span><span className="flex-1">{item.label}</span><ArrowUpRight size={15} aria-hidden="true" className="shrink-0 text-astral-copper-ink" />
            </button>)}
          </section>)}
          <a href={ASTRALINK_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" onClick={onCloseMenu} className={'flex min-h-12 items-center gap-3 py-2 text-sm font-semibold ' + focus}><AstralIcon name="whatsapp" size={26} />WhatsApp <ArrowUpRight size={15} aria-hidden="true" className="ml-auto text-astral-copper-ink"/></a>
          <a href={ASTRALINK_PHONE_HREF} className={'flex min-h-11 items-center gap-2 border-b border-astral-ice pb-2 text-sm font-medium ' + focus}><Phone size={16} aria-hidden="true" className="text-astral-copper-ink"/>{ASTRALINK_PHONE_DISPLAY}</a>
          <div className="flex flex-wrap gap-x-5 gap-y-1 pt-2 text-sm text-astral-slate"><button type="button" onClick={() => go('terms')} className={'min-h-11 ' + focus}>Terms</button><button type="button" onClick={() => go('privacy')} className={'min-h-11 ' + focus}>Privacy</button></div>
        </div>
      </dialog>
      <nav aria-label="Mobile quick navigation" className="fixed inset-x-0 bottom-0 z-50 border-t border-astral-ice bg-astral-paper pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid h-[66px] max-w-lg grid-cols-4">
          {tabs.map(tab => {
            const active = currentPage === tab.id && !menuOpen;
            return <button key={tab.id} type="button" aria-current={currentPage === tab.id ? 'page' : undefined} onClick={() => go(tab.id)} className={'flex min-w-0 flex-col items-center justify-center gap-1 px-1 ' + focus}><span className={'flex h-8 w-14 items-center justify-center rounded-full ' + (active ? 'bg-astral-mist ring-1 ring-astral-copper/40' : '')}>{tab.icon}</span><span className={'text-xs leading-none ' + (active ? 'font-semibold text-astral-copper-ink' : 'font-medium text-astral-slate')}>{tab.label}</span></button>;
          })}
          <button ref={menuButton} type="button" aria-expanded={menuOpen} aria-controls="mobile-site-menu" aria-label={menuOpen ? 'Close menu' : 'Open menu'} onClick={onToggleMenu} className={'flex min-w-0 flex-col items-center justify-center gap-1 px-1 ' + focus}><span className={'flex h-8 w-14 items-center justify-center rounded-full ' + (menuActive ? 'bg-astral-mist ring-1 ring-astral-copper/40' : '')}><MenuColoredIcon open={menuOpen}/></span><span className={'text-xs leading-none ' + (menuActive ? 'font-semibold text-astral-copper-ink' : 'font-medium text-astral-slate')}>{drawerItems.find(item => item.id === currentPage) ? (currentPage === 'writing-challenges' ? 'Challenges' : currentPage === 'process' ? 'Process' : currentPage === 'authors' ? 'Authors' : currentPage === 'portal' ? 'Portal' : currentPage === 'bookstore' ? 'Bookstore' : currentPage === 'about' ? 'About' : currentPage === 'contact' ? 'Contact' : 'FAQs') : 'Menu'}</span></button>
        </div>
      </nav>
    </>
  );
}
