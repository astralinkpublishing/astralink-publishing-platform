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
 it('shows plans without retail or restricted author sections', () => {
   const html = renderToStaticMarkup(<UnifiedAccountSidebar active="home" items={[...base, { id: 'plans', href: '/plans' }]} />);
   expect(html).not.toMatch(/Shopping|Wishlist|Orders/); expect(html).toContain('Publishing Plans'); expect(html).toContain('My Profile');
   expect(html).not.toContain('Royalties'); expect(html).not.toContain('My Books');
   expect(html).toContain('aria-current="page"');
   expect(html).toContain('/assets/identity/astralink-horizontal.svg');
   expect(html).not.toContain('astralink-footer-horizontal.svg');
 });
 it('renders eligible author entries in the approved order', () => {
   const html = renderToStaticMarkup(<UnifiedAccountSidebar active="books" items={[...base, { id: 'royalties', href: '/account/publishing/?section=royalties' }, { id: 'books', href: '/account/publishing/?section=projects' }, { id: 'payments', href: '/account/publishing/?section=payments' }]} />);
   const nav = html.slice(html.indexOf('<nav'));
   expect(nav).not.toMatch(/Shopping|Wishlist|Orders/);
   expect(nav.indexOf('My Books')).toBeLessThan(nav.indexOf('Payments'));
   expect(nav.indexOf('Payments')).toBeLessThan(nav.indexOf('Royalties'));
   expect(html).toContain('aria-label="More sections"');
   expect(html).toContain('aria-expanded="false"');
   expect(html).not.toContain('Publishing Plans');
 });
 it('renders mobile new book CTA when newBookHref is provided', () => {
   const html = renderToStaticMarkup(<UnifiedAccountSidebar active="home" items={[...base, { id: 'plans', href: '/plans' }]} newBookHref="/plans" />);
   expect(html).toContain('aria-label="Publish a new book"');
   expect(html).toContain('href="/plans"');
 });
});
