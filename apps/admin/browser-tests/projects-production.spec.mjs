import { test, expect } from '@playwright/test';
import { enterAdminPreview } from './preview-session.mjs';
import { mkdirSync } from 'node:fs';
mkdirSync('test-results/screenshots', { recursive: true });

for (const width of [1440, 390]) {
  test('book manuscript, cover and part-by-part draft workflow at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await enterAdminPreview(page, '#/projects/DEMO-P01/manuscript');
    const stageNav = page.getByRole('tablist', { name: 'Book production stages' });
    await expect(stageNav.getByRole('tab', { name: /Manuscript/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'Current manuscript', exact: true })).toBeVisible();

    await stageNav.getByRole('tab', { name: /Book Cover/ }).click();
    await expect(page).toHaveURL(/#\/projects\/DEMO-P01\/cover$/);
    await expect(page.getByRole('heading', { name: 'Cover design options', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Author cover preferences', exact: true })).toBeVisible();

    await stageNav.getByRole('tab', { name: /Book Draft/ }).click();
    await expect(page).toHaveURL(/#\/projects\/DEMO-P01\/draft$/);
    await expect(page.getByRole('heading', { name: 'Book draft parts', exact: true })).toBeVisible();
    await expect(page.getByText('0 of 3 parts approved', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Upload PDF' }).first().click();
    await page.getByRole('button', { name: 'Upload & send for approval', exact: true }).click();
    await page.getByRole('button', { name: 'Approve (Preview)', exact: true }).click();
    await expect(page.getByText('1 of 3 parts approved', { exact: true })).toBeVisible();

    await stageNav.getByRole('tab', { name: /ISBN/ }).click();
    await expect(page).toHaveURL(/#\/projects\/DEMO-P01\/isbn$/);
    await expect(page.getByRole('heading', { name: 'Book information for ISBN application', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Government ISBN tracking by edition', exact: true })).toBeVisible();

    await page.goBack();
    await expect(stageNav.getByRole('tab', { name: /Book Draft/ })).toHaveAttribute('aria-selected', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await page.screenshot({ path: 'test-results/screenshots/projects-phase2-draft-' + width + '.png', fullPage: true });
  });
}
