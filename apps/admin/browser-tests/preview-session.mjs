import { expect } from '@playwright/test';

export const adminOrigin = 'http://127.0.0.1:4173/';
export const authorOrigin = 'http://127.0.0.1:4174/';

export async function enterAdminPreview(page, hash = '') {
  await page.goto(adminOrigin + hash);
  await page.getByRole('button', { name: 'Admin offline preview', exact: true }).click();
  await expect(page.locator('.admin-shell')).toBeVisible();
}

export async function enterAuthorPreview(page) {
  const response = await page.goto(authorOrigin);
  await page.getByRole('button', { name: 'Open offline demo preview', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Synthetic records' })).toBeVisible();
  return response;
}
