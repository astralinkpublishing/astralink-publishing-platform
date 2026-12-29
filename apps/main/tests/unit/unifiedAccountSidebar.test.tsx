import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import UnifiedAccountSidebar, { type AccountMenuItem } from '../../src/components/account/UnifiedAccountSidebar';

const base: AccountMenuItem[] = [
 { id: 'home', href: '/account' },
 { id: 'documents', href: '/account?accountTab=documents' },
 { id: 'support', href: '/contact' }, { id: 'profile', href: '/account?accountTab=profile' }
];
describe('approved grouped account navigation', () => {
 it('renders the slim 5-item desktop rail and keeps plans off the rail', () => {
   const html = renderToStaticMarkup(<UnifiedAccountSidebar active="books" items={[...base, { id: 'books', href: '/account/publishing/?section=projects' }, { id: 'payments', href: '/account/publishing/?section=payments' }, { id: 'royalties', href: '/account/publishing/?section=royalties' }]} />);
   const nav = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
   expect(nav).not.toMatch(/Shopping|Wishlist|Orders|Publishing Plans|Agreements/);
   expect(nav).toContain('My Books');
   expect(nav).toContain('Payments &amp; Documents');
   expect(nav).toContain('Royalties');
   expect(nav).toContain('My Profile');
   expect(nav).toContain('Support');
   expect(nav.indexOf('My Books')).toBeLessThan(nav.indexOf('Payments &amp; Documents'));
   expect(nav.indexOf('Payments &amp; Documents')).toBeLessThan(nav.indexOf('Royalties'));
   expect(html).toContain('aria-current="page"');
   expect(html).toContain('/assets/identity/astralink-horizontal.svg');
   expect(html).not.toContain('astralink-footer-horizontal.svg');
   expect(html).toContain('Pin sidebar');
   expect(html).toContain('aria-label="Support"');
 });
 it('maps home alias to My Books on the desktop rail', () => {
   const html = renderToStaticMarkup(<UnifiedAccountSidebar active="home" items={[...base, { id: 'plans', href: '/plans' }]} />);
   const nav = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
   expect(nav).toContain('My Books');
   expect(nav).not.toContain('Publishing Plans');
   expect(nav).not.toContain('Royalties');
 });
 it('renders mobile new book CTA when newBookHref is provided', () => {
   const html = renderToStaticMarkup(<UnifiedAccountSidebar active="books" items={[...base, { id: 'plans', href: '/plans' }]} newBookHref="/plans" />);
   expect(html).toContain('aria-label="Publish a new book"');
   expect(html).toContain('href="/plans"');
 });
});
