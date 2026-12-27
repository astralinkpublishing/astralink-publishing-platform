import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const base = 'http://127.0.0.1:4173';
const browser = await chromium.launch({ headless: true });
await mkdir('artifacts/process-review', { recursive: true });
try {
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844], ['compact', 320, 720]]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
      return route.continue();
    });
    await page.goto(base + '/process', { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Your publishing journey.' }).waitFor();
    const steps = page.locator('[data-process-step]');
    async function check(format) {
      assert.equal(await steps.count(), 6);
      assert.equal(await steps.locator('details').count(), 0);
      for (let i = 0; i < 6; i++) {
        const step = steps.nth(i);
        assert.equal(await step.getAttribute('data-process-step'), String(i+1).padStart(2,'0'));
        assert(await step.locator('h3').isVisible());
        assert.equal(await step.locator('ul li').count(), 3);
        assert(await step.locator('ul').isVisible());
      }
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), name + ' ' + format + ' overflow');
    }
    await check('print');
    assert(await page.getByText(/6 steps · Typically 12–20 working days/).isVisible());
    await page.screenshot({ path: 'artifacts/process-review/' + name + '-paperback.png', fullPage: true });
    await page.getByRole('button', { name: 'Compare publishing formats' }).click();
    assert(await page.getByRole('table').isVisible());
    await check('comparison');
    await page.getByRole('button', { name: 'Hide comparison' }).click();
    assert.equal(await page.getByRole('table').count(), 0);
    await page.getByRole('button', { name: 'eBook only publishing', exact: true }).click();
    await page.getByRole('heading', { name: 'eBook publishing', exact: true }).waitFor();
    await check('ebook');
    assert(await page.getByText(/6 steps · Typically 7–10 working days/).isVisible());
    await page.screenshot({ path: 'artifacts/process-review/' + name + '-ebook.png', fullPage: true });
    await page.getByRole('button', { name: 'eBook only publishing', exact: true }).press('ArrowLeft');
    await page.getByRole('heading', { name: 'Paperback & eBook publishing', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Explore plans', exact: true }).click();
    await page.waitForURL('**/plans');
    assert.deepEqual(errors, []);
    await page.close();
    console.log(name + ': six visible steps, both formats, comparison, keyboard navigation and responsive layout passed');
  }
} finally { await browser.close(); }
