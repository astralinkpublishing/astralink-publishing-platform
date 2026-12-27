import { test, expect } from '@playwright/test';
import { enterAdminPreview } from './preview-session.mjs';

test.describe('Adaptive Sidebar & Smooth Interaction Upgrade', () => {
  test('Auto Rail defaults to 56px, expands to 224px on hover without shifting main content, and switches logos cleanly', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterAdminPreview(page, '#/dashboard');

    const shell = page.locator('.admin-shell');
    const sidebar = page.locator('#workspace-navigation');
    const mainArea = page.locator('.main-area');

    await expect(shell).toHaveAttribute('data-sidebar-mode', 'auto');
    // Unnecessary subtitle and fixed quick-action rows are removed
    await expect(sidebar.getByText('Admin workspace')).toHaveCount(0);
    await expect(sidebar.getByRole('button', { name: 'New record' })).toHaveCount(0);

    const collapsedBox = await sidebar.boundingBox();
    const initialMainBox = await mainArea.boundingBox();
    expect(collapsedBox).not.toBeNull();
    expect(initialMainBox).not.toBeNull();
    expect(Math.round(collapsedBox.width)).toBe(56);

    // Collapsed logo: icon visible, full horizontal wordmark faded out, natural aspect ratios preserved
    const iconImg = sidebar.locator('.ds-brand-logo-icon');
    const fullImg = sidebar.locator('.ds-brand-logo-full');
    await expect(iconImg).toHaveCSS('opacity', '1');
    await expect(fullImg).toHaveCSS('opacity', '0');
    const iconBox = await iconImg.boundingBox();
    expect(iconBox.width / iconBox.height).toBeGreaterThan(0.85);
    expect(iconBox.width / iconBox.height).toBeLessThan(1.05);

    // Use the page clock for the short hover threshold to avoid scheduler jitter under CI load.
    await page.mouse.move(500, 180);
    await expect.poll(async()=>Math.round((await sidebar.boundingBox()).width)).toBe(56);
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now()+1000));
    try {
      await page.mouse.move(24, 180);
      await page.clock.runFor(60);
      await page.mouse.move(500, 180);
      await page.clock.runFor(200);
      expect(Math.round((await sidebar.boundingBox()).width)).toBe(56);
    } finally {
      await page.clock.resume();
    }

    // Intentional hover (>= 150ms) expands Auto Rail to 224px overlay without shifting main content or dimming
    await page.mouse.move(24, 180);
    await page.waitForTimeout(420);
    const expandedBox = await sidebar.boundingBox();
    const duringHoverMainBox = await mainArea.boundingBox();
    expect(Math.round(expandedBox.width)).toBe(224);
    expect(Math.round(duringHoverMainBox.x)).toBe(Math.round(initialMainBox.x));
    expect(Math.round(duringHoverMainBox.width)).toBe(Math.round(initialMainBox.width));
    await expect(page.locator('.nav-backdrop')).toHaveCount(0);

    // Expanded logo: full horizontal SVG visible with ~4.08 aspect ratio, zero distortion
    await expect(fullImg).toHaveCSS('opacity', '1');
    await expect(iconImg).toHaveCSS('opacity', '0');
    const fullBox = await fullImg.boundingBox();
    expect(fullBox.width / fullBox.height).toBeGreaterThan(3.8);
    expect(fullBox.width / fullBox.height).toBeLessThan(4.3);
    await page.screenshot({ path: 'test-results/screenshots/adaptive-sidebar-expanded.png' });

    // Re-entering before 300ms exit delay cancels pending collapse (no flicker)
    await page.mouse.move(500, 180);
    await page.waitForTimeout(120);
    await page.mouse.move(40, 180);
    await page.waitForTimeout(260);
    expect(Math.round((await sidebar.boundingBox()).width)).toBe(224);

    // Opening Connected Apps launcher keeps sidebar expanded even if cursor moves slightly
    await sidebar.getByRole('button', { name: 'Connected apps' }).click();
    const appsMenu = sidebar.getByRole('menu', { name: 'Connected apps' });
    await expect(appsMenu).toBeVisible();
    await expect(appsMenu.getByRole('menuitem', { name: /Author Portal/ })).toBeVisible();
    await expect(appsMenu.getByRole('menuitem', { name: /Astralink Store/ })).toBeVisible();
    await expect(appsMenu.getByRole('menuitem', { name: /Zoho Books/ })).toBeVisible();
    await expect(appsMenu.getByRole('menuitem', { name: /Medusa Admin/ })).toBeVisible();
    await page.screenshot({ path: 'test-results/screenshots/adaptive-sidebar-apps.png' });
    await page.keyboard.press('Escape');
    await expect(appsMenu).toHaveCount(0);

    // Leaving sidebar collapses smoothly back to 56px after exit delay
    await page.mouse.move(600, 300);
    await page.waitForTimeout(600);
    expect(Math.round((await sidebar.boundingBox()).width)).toBe(56);
  });

  test('Pin, Unpin, Focus Mode, preference persistence, and Workspace Switcher', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterAdminPreview(page, '#/dashboard');

    const shell = page.locator('.admin-shell');
    const sidebar = page.locator('#workspace-navigation');
    const mainArea = page.locator('.main-area');

    // Expand via hover and Pin sidebar
    await page.mouse.move(24, 180);
    await page.waitForTimeout(420);
    await sidebar.getByRole('button', { name: 'Pin sidebar' }).click();
    await expect(shell).toHaveAttribute('data-sidebar-mode', 'pinned');
    await page.waitForTimeout(260);
    expect(Math.round((await sidebar.boundingBox()).width)).toBe(224);
    expect(Math.round((await mainArea.boundingBox()).x)).toBe(224);

    // Workspace Switcher beside brand logo
    await sidebar.getByRole('button', { name: 'Switch workspace' }).click();
    const switcher = sidebar.getByRole('menu', { name: 'Switch workspace' });
    await expect(switcher).toBeVisible();
    await expect(switcher.getByRole('menuitem', { name: /Bookstore Manager/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(switcher).toHaveCount(0);

    // Preference persists across reload
    await page.reload();
    const previewBtn = page.getByRole('button', { name: 'Admin offline preview', exact: true });
    if (await previewBtn.isVisible()) await previewBtn.click();
    await expect(shell).toHaveAttribute('data-sidebar-mode', 'pinned');

    // Focus Mode hides sidebar completely and Show navigation rail restores Pinned mode
    await page.getByRole('button', { name: 'Full-width workspace' }).click();
    await expect(shell).toHaveAttribute('data-sidebar-mode', 'focus');
    await expect(sidebar.getByRole('navigation', { name: 'Main navigation' })).toBeHidden();
    await page.waitForTimeout(260);
    expect(Math.round((await mainArea.boundingBox()).x)).toBe(0);

    await page.getByRole('button', { name: 'Show navigation rail' }).click();
    await expect(shell).toHaveAttribute('data-sidebar-mode', 'pinned');

    // Unpin returns to Auto Rail immediately
    await sidebar.getByRole('button', { name: 'Unpin sidebar' }).click();
    await expect(shell).toHaveAttribute('data-sidebar-mode', 'auto');
  });

  test('Sidebar visual consistency across modules, Ctrl+K search, and mobile touch drawer', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterAdminPreview(page, '#/dashboard');

    const sidebar = page.locator('#workspace-navigation');
    const expectedBg = 'rgb(248, 248, 248)';

    for (const hash of ['#/dashboard', '#/authors', '#/projects', '#/agreements', '#/books', '#/author-copies']) {
      await page.goto('http://127.0.0.1:4173/' + hash);
      await expect(sidebar).toHaveCSS('background-color', expectedBg);
    }

    // Global Search shortcut (Ctrl+K) works from topbar
    await page.keyboard.press('Control+k');
    const searchInput = page.getByRole('searchbox', { name: 'Search modules and records' });
    await expect(searchInput).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(searchInput).toHaveCount(0);

    // Mobile touch drawer with >= 44px touch targets and zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    const openBtn = page.getByRole('button', { name: 'Open navigation' });
    await expect(openBtn).toBeVisible();
    await openBtn.click();
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav).toBeVisible();
    const firstLinkBox = await nav.getByRole('link', { name: 'Today' }).boundingBox();
    expect(firstLinkBox.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
    await expect(nav).toBeHidden();
    await expect(openBtn).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  });
});
