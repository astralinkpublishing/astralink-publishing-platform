import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ user: null, userProfile: null }) }));
import { SiteHeader, activeHeaderItem } from '../../src/components/SiteHeader';
import { MobileBottomNav } from '../../src/components/MobileBottomNav';
import { initialHeaderScroll, updateHeaderScroll } from '../../src/lib/headerScroll';

describe('Modern editorial navigation', () => {
  it('maps the active route to exactly one header control', () => {
    for (const route of ['home','plans','process','bookstore','authors','contact','account','publish'] as const) expect(activeHeaderItem(route)).toBe(route);
    for (const route of ['about','faq','portal','privacy','terms','agreement'] as const) expect(activeHeaderItem(route)).toBe('more');
  });
  it('keeps the current-page underline on scroll and within More', () => {
    for (const page of ['home','plans','process','contact','authors','faq','publish'] as const) {
      const html = renderToStaticMarkup(React.createElement(SiteHeader,{currentPage:page,isScrolled:true,isDesktopNav:true,moreMenuOpen:true,onSetMoreMenuOpen:()=>{},onNavigate:()=>{}}));
      expect(html.match(/data-nav-active="true"/g)).toHaveLength(1);
      expect(html).toContain('/assets/aistudio/02_Horizontal_a6c5acb3.svg');
      expect(html).toContain('href="/process"');
      expect(html).not.toContain('astral-nav-capsule');
      expect(html).not.toContain('astral-header-frosted');
      if(page==='faq') expect(html).toContain('More pages, current page FAQs');
      expect(html).toContain('data-header-style="modern-editorial"');
      expect(html).toContain('href="/authors"');
      expect(html).not.toContain('rounded-full border border-astral-ice bg-astral-mist p-1');
      if (page !== 'publish') expect(html).toContain('after:bg-astral-copper-ink');
    }
  });
  it('retains the mobile bottom navigation and author portal destination', () => {
    const html = renderToStaticMarkup(React.createElement(MobileBottomNav,{currentPage:'process',isDesktopNav:false,menuOpen:false,onToggleMenu:()=>{},onCloseMenu:()=>{},onNavigate:()=>{}}));
    expect(html).toContain('Mobile quick navigation');
    expect(html).toContain('Author Royalty Portal');
    expect(html).toContain('mobile-site-menu');
    expect(html).toContain('Publishing Process');
  });
});

describe('Header scroll direction regression', () => {
  it('hides on descent and immediately returns after a short upward scroll without reaching the top', () => {
    let state = initialHeaderScroll();
    state = updateHeaderScroll(state, 600);
    expect(state.hidden).toBe(true);
    state = updateHeaderScroll(state, 595);
    expect(state.hidden).toBe(false);
    state = updateHeaderScroll(state, 620);
    expect(state.hidden).toBe(true);
    expect(updateHeaderScroll(state, 20).hidden).toBe(false);
  });
  it('accumulates slow scrolling and ignores tiny direction jitter', () => {
    let state = initialHeaderScroll(100);
    for (let y = 101; y <= 108; y++) state = updateHeaderScroll(state, y);
    expect(state.hidden).toBe(true);
    state = updateHeaderScroll(state, 107);
    expect(state.hidden).toBe(true);
    for (let y = 106; y >= 104; y--) state = updateHeaderScroll(state, y);
    expect(state.hidden).toBe(false);
  });
  it('keeps the active indicator while hidden and protects open menus', () => {
    const props = { currentPage: 'process' as const, isScrolled: true, headerHidden: true, isDesktopNav: true, moreMenuOpen: false, onSetMoreMenuOpen:()=>{}, onNavigate:()=>{} };
    const hidden = renderToStaticMarkup(React.createElement(SiteHeader, props));
    expect(hidden).toContain('data-scroll-hidden="true"');
    expect(hidden).toContain('data-nav-active="true"');
    for (const override of [{moreMenuOpen:true},{mobileMenuOpen:true}]) expect(renderToStaticMarkup(React.createElement(SiteHeader,{...props,...override}))).toContain('data-scroll-hidden="false"');
  });
});
