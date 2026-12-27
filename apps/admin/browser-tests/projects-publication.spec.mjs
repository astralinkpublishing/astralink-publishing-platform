import { test, expect } from '@playwright/test';
import { enterAdminPreview } from './preview-session.mjs';
import { mkdirSync } from 'node:fs';
mkdirSync('test-results/screenshots', { recursive: true });

for (const width of [1440, 390]) {
  test('final approval safeguards and clean publishing handoff at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await enterAdminPreview(page, '#/projects/DEMO-P01/final-approval');
    const stageNav = page.getByRole('tablist', { name: 'Book production stages' });
    await expect(stageNav.getByRole('tab', { name: /Final Approval/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'Final book package', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Required checks before publishing', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send final book for approval', exact: true })).toBeDisabled();

    await stageNav.getByRole('tab', { name: /Publishing/ }).click();
    await expect(page).toHaveURL(/#\/projects\/DEMO-P01\/publishing$/);
    await expect(page.getByRole('heading', { name: 'Publishing progress', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Online availability', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open in Books', exact: true })).toHaveAttribute('href', '#/books/DEMO-T01');

    // Verify strict module boundaries: no Agreements/Commercial/Royalties tabs in Projects
    await expect(stageNav.getByRole('tab', { name: /Agreement|Payment|Commercial|Royalties/i })).toHaveCount(0);

    await page.goBack();
    await expect(stageNav.getByRole('tab', { name: /Final Approval/ })).toHaveAttribute('aria-selected', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await page.screenshot({ path: 'test-results/screenshots/projects-phase3-publishing-' + width + '.png', fullPage: true });
  });
}
