import { test, expect } from '@playwright/test';
import { enterAdminPreview } from './preview-session.mjs';

test.describe('Finance Module Redesign', () => {
  test('Sidebar replaces Commercial with Finance (no submenus), renders 3 summary metrics and 3 internal tabs', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterAdminPreview(page, '#/dashboard');

    const sidebar = page.locator('#workspace-navigation');
    // Expand sidebar by hovering to inspect module list
    await page.mouse.move(24, 180);
    await page.waitForTimeout(350);

    const navLinks = sidebar.locator('nav[aria-label="Main navigation"] a');
    const labels = await navLinks.locator('.ds-rail-label').allTextContents();
    expect(labels.map((s) => s.trim())).toEqual([
      'Today',
      'Authors',
      'Agreements',
      'Projects',
      'Books',
      'Royalties',
      'Finance',
      'Support',
    ]);
    expect(labels).not.toContain('Commercial');

    // Navigate to Finance
    await sidebar.getByRole('link', { name: /^Finance(?: · .+ pending tasks)?$/ }).click();
    await expect(page).toHaveURL(/#\/finance$/);

    // Zero shell contextual subnav strip for Finance
    await expect(page.getByRole('navigation', { name: 'Finance contextual navigation' })).toHaveCount(0);

    // Clean header + Zoho Books button + 3 summary metrics + 3 internal underline tabs
    await expect(page.getByRole('heading', { level: 1, name: 'Finance', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Zoho Books/ })).toBeVisible();
    await expect(page.getByTestId('finance-metric-total')).toBeVisible();
    await expect(page.getByTestId('finance-metric-received')).toBeVisible();
    await expect(page.getByTestId('finance-metric-outstanding')).toBeVisible();

    const tablist = page.getByTestId('finance-workspace').getByRole('tablist');
    await expect(tablist.getByRole('tab')).toHaveCount(3);
    await expect(tablist.getByRole('tab', { name: /Receivables/ })).toHaveAttribute('aria-selected', 'true');
    await expect(tablist.getByRole('tab', { name: /Transactions/ })).toBeVisible();
    await expect(tablist.getByRole('tab', { name: /Invoices/ })).toBeVisible();

    await page.screenshot({
      path: 'test-results/screenshots/finance-main-desktop.png',
      fullPage: true,
    });

    // Switch across Transactions and Invoices tabs
    await tablist.getByRole('tab', { name: /Transactions/ }).click();
    await expect(page).toHaveURL(/#\/finance\/transactions$/);
    await expect(page.getByTestId('finance-tab-transactions')).toBeVisible();

    await tablist.getByRole('tab', { name: /Invoices/ }).click();
    await expect(page).toHaveURL(/#\/finance\/invoices$/);
    await expect(page.getByTestId('finance-tab-invoices')).toBeVisible();

    await tablist.getByRole('tab', { name: /Receivables/ }).click();
    await expect(page).toHaveURL(/#\/finance$/);
    await expect(page.getByTestId('finance-tab-receivables')).toBeVisible();
  });

  test('Clicking an author opens dedicated full-width Individual Financial Record and supports recording an offline payment', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterAdminPreview(page, '#/finance');

    // Find a receivable row with outstanding balance
    const firstRow = page.locator('[data-testid^="receivable-row-"]').first();
    await expect(firstRow).toBeVisible();
    await firstRow.click();

    await expect(page).toHaveURL(/#\/finance\/record\//);
    await expect(page.getByTestId('finance-record-workspace')).toBeVisible();
    // Directory list must NOT remain visible beside the individual record
    await expect(page.getByTestId('finance-tab-receivables')).toHaveCount(0);

    await expect(page.getByRole('heading', { level: 2, name: 'Payment schedule' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Transaction history' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Linked documents' })).toBeVisible();

    await page.screenshot({
      path: 'test-results/screenshots/finance-record-desktop.png',
      fullPage: true,
    });

    // Record an offline payment if outstanding > 0
    const recordBtn = page.getByRole('button', { name: 'Record payment', exact: true });
    if (await recordBtn.isEnabled()) {
      await recordBtn.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Amount (₹)').fill('1000');
      await dialog.getByLabel('Transaction / UTR reference').fill('UTR-E2E-778899');
      await dialog.getByRole('button', { name: 'Record payment', exact: true }).click();
      await expect(dialog).toHaveCount(0);

      // Verify transaction appears in history as Recorded (unverified)
      await expect(page.getByText('UTR-E2E-778899')).toBeVisible();
      await expect(page.getByText('Recorded (unverified)').first()).toBeVisible();
    }

    // Back button returns cleanly to Receivables directory
    await page.getByRole('button', { name: 'Receivables', exact: true }).click();
    await expect(page).toHaveURL(/#\/finance$/);
    await expect(page.getByTestId('finance-tab-receivables')).toBeVisible();
  });

  test('Legacy #/commercial/* routes remain backward-compatible and mobile viewport has zero horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enterAdminPreview(page, '#/commercial/receivables');

    await expect(page.getByTestId('finance-workspace')).toBeVisible();
    await expect(page.getByTestId('finance-tab-receivables')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);

    await page.goto('http://127.0.0.1:4173/#/commercial/payment-history');
    await expect(page.getByTestId('finance-tab-transactions')).toBeVisible();

    await page.goto('http://127.0.0.1:4173/#/commercial/invoices');
    await expect(page.getByTestId('finance-tab-invoices')).toBeVisible();

    // Consolidated requests route redirects cleanly to Agreements
    await page.goto('http://127.0.0.1:4173/#/commercial/requests');
    await expect(page).toHaveURL(/#\/agreements$/);
  });
});
