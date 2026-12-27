import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SiteFooter, footerPageHref } from '../../src/components/SiteFooter';
import { appOrigin, movedApps } from '../../src/lib/splitNavigation';
import { ASTRALINK_EMAIL_HREF, ASTRALINK_PHONE_HREF } from '../../src/lib/contactDetails';

describe('Site footer', () => {
  const render = () => renderToStaticMarkup(React.createElement(SiteFooter, { currentPage: 'about', onNavigate: () => {} }));
  it('uses the original vertical logo on the Ivory Editorial surface with a separate navy legal strip and no tagline', () => {
    const html = render();
    expect(html).toContain('bg-astral-midnight');
    expect(html).toContain('astralink-footer-vertical.svg');
    expect(html).not.toContain('astralink-footer-horizontal.svg');
    expect(html).not.toContain('Astralink_Celestial_Aura_Editorial_Seal_d4a56328.svg');
    expect(html).toContain('font-sans');
    expect(html).not.toContain('Connect Beyond.');
    expect(html).not.toContain('Connecting stories, knowledge and possibilities.');
    expect(html).toContain('bg-astral-ivory');
    expect(html).toContain('data-footer-legal');
    expect(html).not.toContain('linear-gradient');
    expect(html).toContain('lg:border-r');
    expect(html).not.toContain('shadow-');
    expect(html).not.toContain('uppercase');
  });
  it('renders real navigation anchors and current-page semantics', () => {
    const html = render();
    for (const path of ['/plans','/process','/publish','/authors','/about','/faq','/contact','/terms','/privacy']) {
      expect(html).toContain('href="' + path + '"');
    }
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('aria-label="Publishing"');
    expect(html).toContain('aria-label="Discover"');
    expect(html).toContain('aria-label="Legal"');
  });
  it('keeps split application destinations and contact details', () => {
    const html = render();
    const author = appOrigin(movedApps.portal.origin);
    expect(footerPageHref('bookstore')).toBe('/bookstore/');
    expect(footerPageHref('portal')).toBe(author ? author + '/author-portal' : '/author-portal');
    expect(html).toContain(ASTRALINK_PHONE_HREF);
    expect(html).toContain(ASTRALINK_EMAIL_HREF);
    expect(html).toContain('https://wa.me/917375070711');
    expect(html).toContain('Jaipur, India');
  });
});
