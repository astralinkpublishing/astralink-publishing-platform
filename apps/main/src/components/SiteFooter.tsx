import React, { useRef } from 'react';
import type { PageId } from '../data/publishingData';
import { AstralIcon } from './icons';
import { appOrigin, isMovedPage, movedApps, pagePaths } from '../lib/splitNavigation';
import { ASTRALINK_EMAIL, ASTRALINK_EMAIL_HREF, ASTRALINK_PHONE_DISPLAY, ASTRALINK_PHONE_HREF, ASTRALINK_WHATSAPP_URL } from '../lib/contactDetails';

interface SiteFooterProps {
  currentPage: PageId;
  onNavigate: (page: PageId) => void;
  hrefFor?: (page: PageId) => string;
  logoSrc?: string;
}
const linkClass = 'inline-flex min-h-11 max-w-full items-center rounded-sm text-[14px] font-normal leading-relaxed text-astral-slate transition-colors hover:text-astral-navy hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-astral-navy';
const headingClass = 'font-sans text-[17px] font-semibold leading-snug tracking-[-0.015em] text-astral-navy';
const legalLinkClass = 'inline-flex min-h-11 items-center rounded-sm text-xs font-normal leading-relaxed text-astral-on-dark-muted transition-colors hover:text-white hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-astral-copper-light';
const publishingLinks: [PageId, string][] = [
  ['plans', 'Publishing plans'],
  ['process', 'Publishing process'],
  ['publish', 'Publish with us'],
  ['portal', 'Author Portal'],
];
const discoverLinks: [PageId, string][] = [
  ['authors', 'Our authors'],
  ['about', 'About us'],
  ['faq', 'FAQs'],
];

export function footerPageHref(page: PageId): string {
  if (isMovedPage(page)) {
    const origin = appOrigin(movedApps[page].origin);
    if (origin) return new URL(pagePaths[page], origin).href;
  }
  return pagePaths[page];
}

export function SiteFooter({ currentPage, onNavigate, hrefFor = footerPageHref, logoSrc = '/assets/identity/astralink-footer-vertical.svg' }: SiteFooterProps) {
  const adminTapRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });

  const handleCopyrightClick = () => {
    const now = Date.now();
    const state = adminTapRef.current;
    state.count = now - state.lastAt <= 1500 ? state.count + 1 : 1;
    state.lastAt = now;
    if (state.count >= 3) {
      state.count = 0;
      const adminOrigin = appOrigin(movedApps.admin.origin);
      window.location.assign(adminOrigin ? new URL('/', adminOrigin).href : '/admin/');
    }
  };

  const handleLink = (event: React.MouseEvent<HTMLAnchorElement>, page: PageId) => {
    // Preserve native browser actions for modified clicks and separate apps.
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (event.currentTarget.origin !== window.location.origin) return;
    event.preventDefault();
    onNavigate(page);
    if (currentPage === page) window.scrollTo({ top: 0, behavior: 'auto' });
  };
  const navLink = (page: PageId, label: string, className = linkClass) => (
    <a href={hrefFor(page)} onClick={event => handleLink(event, page)}
      aria-current={page === currentPage ? 'page' : undefined} className={className}>{label}</a>
  );

  return (
    <footer id="site-footer" className="border-t border-astral-ivory-divider bg-astral-ivory font-sans text-astral-navy">
      <div className="mx-auto max-w-[1240px] px-5 py-8 sm:px-8 lg:px-10 lg:py-10">
        <div className="grid grid-cols-2 gap-x-5 gap-y-7 lg:grid-cols-[1.35fr_0.88fr_0.88fr_1.15fr] lg:items-start lg:gap-x-9 lg:gap-y-0">
          <div className="col-span-2 flex items-center justify-center border-b border-astral-ivory-divider pb-6 lg:col-span-1 lg:self-stretch lg:border-b-0 lg:border-r lg:pb-0 lg:pr-8">
            <a href={hrefFor('home')} onClick={event => handleLink(event, 'home')} aria-label="Astralink Publishing home"
              className="inline-flex max-w-full items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-astral-navy">
              <img src={logoSrc} alt="Astralink Publishing" width={1120} height={895} loading="lazy" decoding="async" className="h-auto w-[176px] max-w-full sm:w-[196px] lg:w-[212px]" />
            </a>
          </div>

          <nav aria-label="Publishing">
            <h2 className={headingClass}>Publishing</h2>
            <ul className="mt-2">
              {publishingLinks.map(([id, label]) => <li key={id}>{navLink(id, label)}</li>)}
            </ul>
          </nav>
          <nav aria-label="Discover">
            <h2 className={headingClass}>Discover</h2>
            <ul className="mt-2">
              {discoverLinks.map(([id, label]) => <li key={id}>{navLink(id, label)}</li>)}
            </ul>
          </nav>
          <div className="col-span-2 min-w-0 lg:col-span-1">
            <h2 className={headingClass}>Contact</h2>
            <ul className="mt-2 grid grid-cols-1 gap-x-4 sm:grid-cols-2 lg:grid-cols-1">
              <li><a href={ASTRALINK_PHONE_HREF} className={linkClass + ' gap-2.5'}><AstralIcon name="phone" size={20} /><span>{ASTRALINK_PHONE_DISPLAY}</span></a></li>
              <li><a href={ASTRALINK_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={linkClass + ' gap-2.5'}><AstralIcon name="whatsapp" size={20} /><span>WhatsApp</span></a></li>
              <li className="min-w-0"><a href={ASTRALINK_EMAIL_HREF} className={linkClass + ' gap-2.5'}><AstralIcon name="email" size={20} /><span className="break-all">{ASTRALINK_EMAIL}</span></a></li>
              <li><span className="inline-flex min-h-11 items-center gap-2.5 text-[14px] text-astral-slate"><AstralIcon name="location-pin" size={20} />Jaipur, India</span></li>
            </ul>
            {navLink('contact', 'Contact us')}
          </div>
        </div>

      </div>
      <div data-footer-legal className="bg-astral-midnight text-white">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-8 sm:py-2 lg:px-10">
          <p
            onClick={handleCopyrightClick}
            className="select-none text-xs leading-relaxed text-astral-on-dark-muted"
          >
            © {new Date().getFullYear()} Astralink Publishing. All rights reserved.
          </p>
          <nav aria-label="Legal" className="flex flex-wrap gap-x-5">
            {navLink('terms', 'Terms & Conditions', legalLinkClass)}
            {navLink('privacy', 'Privacy Policy', legalLinkClass)}
          </nav>
        </div>
      </div>
    </footer>
  );
}
