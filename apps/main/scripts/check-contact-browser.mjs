import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const base = 'http://127.0.0.1:4173';
const browser = await chromium.launch({ headless: true });
await mkdir('artifacts/contact-review', { recursive: true });
try {
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844], ['compact', 320, 720]]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // All external requests are blocked. No live Firebase or email writes.
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
      return route.continue();
    });
    await page.goto(base + '/contact', { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Contact Us', exact: true }).waitFor();
    const form = page.locator('form').filter({ has: page.locator('#contact-name') });
    const detail = page.locator('#contact-reply-detail');
    assert.equal(await detail.count(), 0);
    await form.getByRole('button', { name: 'Send message' }).click();
    await page.getByText('Please enter your name.', { exact: true }).waitFor();
    assert.equal(await page.locator('#contact-name').evaluate(el => el === document.activeElement), true);
    await page.locator('#contact-name').fill('Test Reader');
    await page.locator('#contact-topic').selectOption('Plans & pricing');
    await page.locator('label[for="reply-method-whatsapp"]').click();
    assert.equal(await detail.getAttribute('type'), 'tel');
    await detail.fill('9876543210');
    await page.locator('label[for="reply-method-email"]').click();
    assert.equal(await detail.getAttribute('type'), 'email');
    await detail.fill('invalid');
    await page.locator('#contact-message').fill('Test inquiry');
    await form.getByRole('button', { name: 'Send message' }).click();
    await page.getByText('Please enter a valid email address.', { exact: true }).waitFor();
    await page.locator('label[for="reply-method-phone"]').click();
    assert.equal(await detail.getAttribute('type'), 'tel');
    await page.locator('label[for="reply-method-whatsapp"]').click();
    assert.equal(await detail.inputValue(), '9876543210');
    assert.equal(await page.locator('#contact-message').inputValue(), 'Test inquiry');
    await page.locator('label[for="reply-method-email"]').click();
    await detail.fill('test@example.com');
    assert.equal(await page.getByRole('link', {name: /WhatsApp Start a chat/}).count(), 1);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), name + ' horizontal overflow');
    assert.deepEqual(errors, []);
    await page.screenshot({ path: 'artifacts/contact-review/' + name + '-contact.png', fullPage: true });
    await page.getByRole('navigation', { name: 'Helpful resources' }).getByRole('link', { name: /Publishing plans/ }).click();
    await page.waitForURL('**/plans');
    await page.close();
    console.log(name + ': channels, required validation, conditional fields, draft retention, resource navigation and layout passed');
  }
} finally { await browser.close(); }
