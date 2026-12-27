import { test, expect } from '@playwright/test';
import { enterAdminPreview } from './preview-session.mjs';
import { mkdirSync } from 'node:fs';
mkdirSync('test-results/screenshots', { recursive: true });

for (const width of [1440, 390]) {
  test('readable book production and author record views at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await enterAdminPreview(page, '#/projects/DEMO-P01');
    const workspace = page.locator('.book-workspace');
    await expect(workspace).toBeVisible();
    await expect(workspace.getByRole('heading', { level: 1, name: 'The Quiet River', exact: true })).toBeVisible();
    expect(
      parseFloat(await workspace.locator('h1').evaluate((e) => getComputedStyle(e).fontSize)),
    ).toBeGreaterThanOrEqual(28);
    await expect(
      workspace.getByRole('tablist', { name: 'Book production stages' }).getByRole('tab', { name: /Manuscript/ }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await page.screenshot({ path: 'test-results/screenshots/quiet-project-readable-' + width + '.png', fullPage: true });

    await page.evaluate(() => {
      location.hash = '#/authors/DEMO-A01';
    });
    const author = page.getByRole('region', { name: 'Author identity', exact: true });
    await expect(author.getByRole('heading', { name: 'Sample author A', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Personal Information', exact: true })).toBeVisible();
    expect(parseFloat(await author.getByRole('heading', {level:1}).evaluate(e=>getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(22);
    await expect(page.getByRole('button', { name: 'Edit Bio', exact: true })).toHaveCount(1);
    await expect(page.getByRole('combobox', { name: 'Switch author' })).toBeVisible();
    await expect(page.getByRole('tablist')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await page.screenshot({ path: 'test-results/screenshots/quiet-author-readable-' + width + '.png', fullPage: true });
  });
}
