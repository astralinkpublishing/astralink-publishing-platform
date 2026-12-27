import { test, expect } from '@playwright/test';
import { enterAuthorPreview } from './preview-session.mjs';

test.describe('Astralink Author Portal — Phases 01–03 (Main-30 Harmonization & Adaptive Sidebar)', () => {
  test('Desktop (1440x900): Main-30 theme, Adaptive Sidebar (hover/pin/focus/zero-shift), Personalized Greeting, Adaptive Home, My Books categories -> 6-stage Book Workspace', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterAuthorPreview(page, '#/portal/DEMO-A01');

    // No Admin sidebar (#workspace-navigation); dedicated Portal Adaptive Sidebar (#portal-navigation)
    await expect(page.locator('#workspace-navigation')).toHaveCount(0);
    const sidebar = page.locator('#portal-navigation');
    await expect(sidebar).toBeVisible();
    await expect(sidebar).toHaveAttribute('data-sidebar-mode', 'auto');
    await expect(sidebar).toHaveAttribute('data-sidebar-expanded', 'false');

    // Verify collapsed rail width (56-60px) and zero layout shift during hover expansion
    const collapsedSidebarBox = await sidebar.boundingBox();
    const initialMainBox = await page.locator('#portal-main-content').boundingBox();
    expect(collapsedSidebarBox?.width ?? 0).toBeGreaterThanOrEqual(52);
    expect(collapsedSidebarBox?.width ?? 0).toBeLessThanOrEqual(64);

    // Verify Main-30 Ice Tint canvas (#F5F8FC), Plus Jakarta Sans, 28px h1, and Personalized Greeting
    const themeMetrics = await page.evaluate(() => {
      const shell = document.querySelector('.portal-shell');
      const h1 = document.querySelector('h1');
      const greeting = document.querySelector('[data-testid="portal-greeting"]');
      return {
        canvasBg: shell ? getComputedStyle(shell).backgroundColor : '',
        h1Size: h1 ? getComputedStyle(h1).fontSize : '',
        h1Font: h1 ? getComputedStyle(h1).fontFamily : '',
        greetingText: greeting?.textContent?.trim() ?? '',
        greetingSize: greeting ? getComputedStyle(greeting).fontSize : '',
        astralIconCount: document.querySelectorAll('svg[viewBox="0 0 28 28"]').length,
      };
    });
    expect(themeMetrics.canvasBg).toBe('rgb(245, 248, 252)');
    expect(themeMetrics.h1Size).toBe('28px');
    expect(themeMetrics.h1Font.toLowerCase()).toContain('plus jakarta sans');
    expect(themeMetrics.greetingText).toMatch(/^Good (morning|afternoon|evening), /);
    expect(themeMetrics.greetingSize).toBe('28px');
    const headerPaint = await page.locator('.portal-shell-main > header').evaluate(el => ({bg:getComputedStyle(el).backgroundColor, border:getComputedStyle(el).borderBottomWidth}));
    expect(headerPaint.bg).toBe('rgba(0, 0, 0, 0)');
    expect(headerPaint.border).toBe('0px');
    await expect(page.getByTestId('portal-greeting').locator('svg')).toHaveCount(1);
    expect(themeMetrics.astralIconCount).toBeGreaterThanOrEqual(6);

    // Capture Adaptive Home with collapsed rail
    await page.screenshot({
      path: 'test-results/screenshots/portal-home-desktop.png',
      fullPage: true,
    });

    // Hover Adaptive Sidebar -> expands to ~232px after 150ms delay with ZERO layout shift on main content
    await sidebar.hover({ position: { x: 24, y: 120 } });
    await expect(sidebar).toHaveAttribute('data-sidebar-expanded', 'true', { timeout: 1500 });
    await page.waitForTimeout(260);
    const expandedSidebarBox = await sidebar.boundingBox();
    const expandedMainBox = await page.locator('#portal-main-content').boundingBox();
    expect(expandedSidebarBox?.width ?? 0).toBeGreaterThanOrEqual(220);
    expect(Math.abs((expandedMainBox?.x ?? 0) - (initialMainBox?.x ?? 0))).toBeLessThanOrEqual(1);

    // Verify exact 6 eligible portal sections in Adaptive Sidebar
    const portalSectionsNav = sidebar.getByRole('navigation', { name: 'Portal sections' });
    const navLabels = (await portalSectionsNav.getByRole('button').allInnerTexts()).map((t) =>
      t.replace(/\d+$/, '').trim(),
    );
    expect(navLabels).toEqual([
      'Home',
      'My Books',
      'Payments',
      'Royalties',
      'My Documents',
      'Support',
    ]);
    await expect(sidebar.getByRole('button', { name: 'My Profile' })).toBeVisible();

    // Capture expanded Adaptive Sidebar screenshot
    await page.screenshot({
      path: 'test-results/screenshots/portal-home-sidebar-expanded-desktop.png',
      fullPage: true,
    });

    // Pin sidebar -> persists in localStorage across reload -> then test Focus Mode hide & header restore
    await sidebar.getByRole('button', { name: 'Pin sidebar' }).click();
    await expect(sidebar).toHaveAttribute('data-sidebar-mode', 'pinned');
    const savedPref = await page.evaluate(() => localStorage.getItem('astralink.portal.shell.v1'));
    expect(savedPref).toContain('"mode":"pinned"');
    await page.reload();
    await page.getByRole('button', { name: 'Open offline demo preview', exact: true }).click();
    await expect(page.locator('#portal-navigation')).toHaveAttribute('data-sidebar-mode', 'pinned');

    // Enter Focus Mode -> sidebar hidden -> restore from header
    await page.locator('#portal-navigation').getByRole('button', { name: 'Focus mode' }).click();
    await expect(page.locator('#portal-navigation')).toHaveAttribute('data-sidebar-mode', 'focus');
    const showSidebarBtn = page.locator('header button[aria-label="Show sidebar"]');
    await expect(showSidebarBtn).toBeVisible();
    await showSidebarBtn.click();
    await expect(page.locator('#portal-navigation')).toHaveAttribute('data-sidebar-mode', 'pinned');

    // Unpin back to Auto Rail
    await page.locator('#portal-navigation').getByRole('button', { name: 'Unpin sidebar' }).click();
    await expect(page.locator('#portal-navigation')).toHaveAttribute('data-sidebar-mode', 'auto');

    // Phase 02: My Books Directory with In Progress & Published categories -> Full-Width Book Workspace
    await page.locator('#portal-navigation').getByRole('button', { name: 'My Books' }).click();
    await expect(page.getByTestId('portal-books-directory')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'My Books' })).toBeVisible();

    // Verify Book Categories (All, In Progress, Published)
    const categoryTabs = page.getByRole('tablist', { name: 'Book categories' });
    await expect(categoryTabs.getByRole('tab', { name: /All/ })).toBeVisible();
    await expect(categoryTabs.getByRole('tab', { name: /In progress/ })).toBeVisible();
    await expect(categoryTabs.getByRole('tab', { name: /Published/ })).toBeVisible();

    await categoryTabs.getByRole('tab', { name: /In progress/ }).click();
    await expect(categoryTabs.getByRole('tab', { name: /In progress/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await categoryTabs.getByRole('tab', { name: /Published/ }).click();
    await expect(categoryTabs.getByRole('tab', { name: /Published/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await categoryTabs.getByRole('tab', { name: /All/ }).click();

    await expect(categoryTabs.getByRole('tab',{name:/Needs your review/})).toBeVisible();
    await expect(page.getByRole('img',{name:'1 of 6 publishing stages complete'})).toBeVisible();

    await page.screenshot({
      path: 'test-results/screenshots/portal-books-directory-desktop.png',
      fullPage: true,
    });

    // Click Open The Quiet River -> opens dedicated full-width Book Workspace
    await page.getByRole('button', { name: 'Open The Quiet River' }).first().click();
    await expect(page.getByTestId('portal-book-workspace')).toBeVisible();
    await expect(page.getByTestId('portal-books-directory')).toHaveCount(0);

    // Check 6 contextual book sections & Main-30 AstralIcons on all 6 production stages
    const tablist = page.getByRole('tablist', { name: 'Book workspace sections' });
    for (const sec of [
      'Progress',
      'Proofs',
      'Agreement',
      'Files',
      'Author Copies',
      'Listings',
    ]) {
      await expect(tablist.getByRole('tab', { name: new RegExp(sec) })).toBeVisible();
    }
    // Verify 6 production stages appear in the book workspace
    for (const stage of [
      'Manuscript',
      'Cover Design',
      'Interior formatting',
      'ISBN',
      'Final Approval',
      'Publication',
    ]) {
      await expect(page.getByTestId('book-section-progress').getByText(stage).first()).toBeVisible();
    }

    await expect(tablist.locator('svg[viewBox="0 0 28 28"]')).toHaveCount(6);
    await expect(page.getByTestId('book-section-progress').locator('ol > li svg')).toHaveCount(6);
    await expect(page.getByRole('heading', {name: 'Publishing progress'})).toBeVisible();

    await page.screenshot({
      path: 'test-results/screenshots/portal-book-workspace-desktop.png',
      fullPage: true,
    });

    for (const [name, testId] of [
      ['Proofs', 'proofs'],
      ['Agreement', 'agreement'],
      ['Files', 'files'],
      ['Author Copies', 'copies'],
      ['Listings', 'links'],
    ]) {
      await tablist.getByRole('tab', { name, exact: name !== 'Proofs' }).click();
      await expect(page.getByTestId(`book-section-${testId}`)).toBeVisible();
    }

    await page.getByTestId('portal-book-workspace').getByRole('button', { name: 'My Books' }).click();
    await expect(page.getByTestId('portal-books-directory')).toBeVisible();

    // Phase 03: Existing author initiates New Book Package (Main-30 Plans -> Four-Section Agreement)
    await page.getByRole('button', { name: 'Publish another book' }).click();
    await expect(page.getByTestId('portal-publishing-plans')).toBeVisible();
    await page.getByRole('button', { name: /Select Infinity/ }).click();
    await expect(page.getByTestId('portal-four-section-request')).toBeVisible();

    await expect(page.getByText('Your publishing plan', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Publishing terms', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Changes to your plan', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Changes to your agreement', { exact: true }).first()).toBeVisible();

    await page.getByLabel('Book title').fill('Winter Constellations');
    await page.getByRole('button', { name: 'Send for review' }).click();
    await expect(page.getByTestId('portal-books-directory')).toBeVisible();
    await expect(page.getByText('Winter Constellations')).toBeVisible();

    // Verify Payments, Royalties, and My Documents views render cleanly
    await page.locator('#portal-navigation').getByRole('button', { name: 'Payments' }).click();
    await expect(page.getByTestId('portal-payments-view')).toBeVisible();

    await page.locator('#portal-navigation').getByRole('button', { name: 'Royalties' }).click();
    await expect(page.getByTestId('portal-royalties-view')).toBeVisible();
    await expect(page.getByText('Total royalty earnings', {exact:true})).toBeVisible();
    await expect(page.getByText('Paperback', {exact:true})).toBeVisible();
    await expect(page.getByText('eBook', {exact:true})).toBeVisible();
    await expect(page.getByRole('heading', {name:'Recent statements'})).toBeVisible();
    await expect(page.getByRole('heading', {name:'Download statement'})).toBeVisible();
    await page.getByRole('button', {name:'Yearly',exact:true}).click();
    await expect(page.getByRole('button', {name:'Yearly',exact:true})).toHaveAttribute('aria-pressed','true');

    await page.locator('#portal-navigation').getByRole('button', { name: 'My Documents' }).click();
    await expect(page.getByTestId('portal-documents-view')).toBeVisible();
    await page.screenshot({
      path: 'test-results/screenshots/portal-documents-desktop.png',
      fullPage: true,
    });
  });

  test('Mobile (390x844): Bottom navigation (5 items with AstralIcon), personalized greeting, account menu access to Documents & Support, zero horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enterAuthorPreview(page, '#/portal/DEMO-A01');

    const mobileNav = page.getByRole('navigation', { name: 'Mobile Author Portal navigation' });
    await expect(mobileNav).toBeVisible();
    const mobileLabels = (await mobileNav.getByRole('button').allInnerTexts()).map((t) =>
      t.replace(/\d+/g, '').trim(),
    );
    expect(mobileLabels).toEqual(['Home', 'Books', 'Payments', 'Royalties', 'Profile']);
    expect(await mobileNav.locator('svg[viewBox="0 0 28 28"]').count()).toBe(5);

    await page.getByRole('button', { name: 'Account menu' }).click();
    await expect(page.getByRole('button', { name: 'Documents', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Support', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Documents', exact: true }).click();
    await expect(page.getByTestId('portal-documents-view')).toBeVisible();
    await mobileNav.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.getByTestId('portal-greeting')).toHaveText(
      /^Good (morning|afternoon|evening), /,
    );

    // Check 24px mobile heading & zero horizontal overflow
    const metrics = await page.evaluate(() => {
      const h1 = document.querySelector('h1');
      return {
        h1Size: h1 ? getComputedStyle(h1).fontSize : '',
        overflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    expect(metrics.h1Size).toBe('24px');
    expect(metrics.overflow).toBe(false);

    await page.screenshot({
      path: 'test-results/screenshots/portal-home-mobile.png',
      fullPage: true,
    });

    // Navigate to Books on mobile & open Book Workspace via Open The Quiet River
    await mobileNav.getByRole('button', { name: /Books/ }).click();
    await expect(page.getByTestId('portal-books-directory')).toBeVisible();
    await page.getByRole('button', { name: 'Open The Quiet River' }).first().click();
    await expect(page.getByTestId('portal-book-workspace')).toBeVisible();

    const workspaceOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(workspaceOverflow).toBe(false);

    await page.screenshot({
      path: 'test-results/screenshots/portal-book-workspace-mobile.png',
      fullPage: true,
    });

    await mobileNav.getByRole('button', { name: /Profile/ }).click();
    await page.getByText('Royalty bank details', { exact: true }).click();
    await expect(page.getByLabel('Account number', { exact: true })).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('button', { name: 'Support', exact: true }).click();
    const support = page.getByTestId('portal-support-view');
    await expect(support.getByLabel('Subject')).toBeHidden();
    await support.getByText('New conversation', { exact: true }).click();
    await support.getByLabel('Subject').fill('Draft support request');
    await support.getByRole('button',{name:'Your conversations'}).click();
    await support.getByText('New conversation', { exact: true }).click();
    await expect(support.getByLabel('Subject')).toHaveValue('Draft support request');
  });
});
