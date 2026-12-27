import { test, expect } from '@playwright/test';
import { enterAdminPreview } from './preview-session.mjs';

for (const width of [1440, 390]) {
  test('book production navigation, back and sidebar toggle ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await enterAdminPreview(page, '#/projects/DEMO-P01/proofs');
    const stageNav = page.getByRole('tablist', { name: 'Book production stages' });
    await expect(stageNav.getByRole('tab')).toHaveCount(6);
    await expect(stageNav.getByRole('tab', { name: /Book Cover/ })).toHaveAttribute('aria-selected', 'true');
    await stageNav.getByRole('tab', { name: /Manuscript/ }).click();
    await expect(stageNav.getByRole('tab', { name: /Manuscript/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/#\/projects\/DEMO-P01\/manuscript$/);
    await page.goBack();
    await expect(stageNav.getByRole('tab', { name: /Book Cover/ })).toHaveAttribute('aria-selected', 'true');
    await page.locator('.book-workspace__topbar').getByRole('button', { name: 'Back to Projects', exact: true }).click();
    await expect(page).toHaveURL(/#\/projects$/);

    const navigation = page.getByRole('navigation', { name: 'Main navigation' });
    if (width === 390) {
      const open = page.getByRole('button', { name: 'Open navigation', exact: true });
      await open.click();
      await expect(navigation).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(navigation).toBeHidden();
      await expect(open).toBeFocused();
    } else {
      await expect(navigation).toBeVisible();
      await page.getByRole('button', { name: 'Full-width workspace' }).click();
      await expect(navigation).toBeHidden();
      await page.getByRole('button', { name: 'Show navigation rail' }).click();
      await expect(navigation).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  });
}

for (const width of [1440, 390]) {
  test('book directory, route filters and real six-stage progress at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await enterAdminPreview(page, '#/projects');
    const directory = page.locator('.book-directory');
    await expect(directory).toBeVisible();
    await expect(page.locator('.admin-shell')).toHaveCSS('background-color', 'rgb(250, 250, 248)');
    await expect(page.locator('.sidebar')).toHaveCSS('background-color', 'rgb(248, 248, 248)');
    const nav = page.getByRole('navigation', { name: 'Projects contextual navigation' });
    await nav.getByRole('link', { name: 'Completed', exact: true }).click();
    await expect(page).toHaveURL(/#\/projects\/completed$/);
    await expect(directory).toBeVisible();
    await nav.getByRole('link', { name: 'All books', exact: true }).click();
    await directory.getByRole('button', { name: /The Quiet River/ }).click();
    await expect(page).toHaveURL(/#\/projects\/DEMO-P01\/cover$/);
    await expect(directory).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'The Quiet River', exact: true })).toBeVisible();
    const meter = page.getByRole('meter', { name: 'The Quiet River progress', exact: true });
    await expect(meter).toBeVisible();
    expect(Number(await meter.getAttribute('aria-valuemax'))).toBe(6);
    const completed = await meter.locator('[data-state="done"]').count();
    expect(Number(await meter.getAttribute('aria-valuenow'))).toBe(completed);
    await expect(page.getByRole('tablist', { name: 'Book production stages' }).getByRole('tab')).toHaveCount(6);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await page.screenshot({ path: 'test-results/screenshots/projects-phase1-overview-' + width + '.png', fullPage: true });
  });
}
