import { test, expect } from '@playwright/test';
import { enterAdminPreview } from './preview-session.mjs';

test('breadcrumb ancestors return to parent routes', async ({ page }) => {
  await enterAdminPreview(page, '#/projects/DEMO-P01/proofs');
  const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(breadcrumb.locator('[aria-current=page]')).toHaveText('Proofs');
  await breadcrumb.getByRole('link', { name: 'Projects', exact: true }).click();
  await expect(page).toHaveURL(/#\/projects$/);
  await breadcrumb.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page).toHaveURL(/#\/dashboard$/);
});

test('hover is visible even with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enterAdminPreview(page, '#/projects/DEMO-P01/proofs');
  const link = page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Projects', exact: true });
  const background = await link.evaluate(node => getComputedStyle(node).backgroundColor);
  await link.hover();
  await expect(link).not.toHaveCSS('background-color', background);
  await link.click();
  const primary = page.getByRole('button', { name: 'New book', exact: true });
  const primaryBackground = await primary.evaluate(node => getComputedStyle(node).backgroundColor);
  await primary.hover();
  await expect(primary).not.toHaveCSS('background-color', primaryBackground);
});

test('breadcrumb is accessible on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enterAdminPreview(page, '#/projects/DEMO-P01/proofs');
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Projects', exact: true }).click();
  await expect(page).toHaveURL(/#\/projects$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});
