import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const base = 'http://127.0.0.1:4173';
const browser = await chromium.launch({ headless: true });
await mkdir('artifacts/header-review', { recursive: true });
try {
  for (const width of [1440, 1024, 900, 768, 390, 320]) {
    const desktop = width >= 900;
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: width === 1440 ? 'no-preference' : 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
      return route.continue();
    });
    await page.goto(base + '/process', { waitUntil: 'domcontentloaded' });
    const header = page.locator('#site-header');
    await header.waitFor();
    await page.getByRole('heading', { name: 'Your publishing journey.' }).waitFor();
    const wa = page.locator('#astralWa');
    assert.equal(await wa.count(), 0, 'WhatsApp hidden near top');
    await page.evaluate(() => window.scrollTo(0, 600));
    await page.waitForFunction(() => document.querySelector('#site-header').getAttribute('data-scrolled') === 'true');
    const wrap = page.locator('#site-header-wrap');
    await wa.waitFor({state:'visible'});
    assert.equal(new URL(await wa.getAttribute('href')).pathname, '/917375070711');
    assert.equal(await wa.getAttribute('target'), '_blank');
    assert.equal((await wa.innerText()).trim(), desktop ? 'Chat on WhatsApp' : '');
    const waBox = await wa.boundingBox();
    assert(waBox.width >= 44 && waBox.height >= 44, 'accessible touch target');
    if (!desktop) {
      const bottomNav = await page.getByRole('navigation',{name:'Mobile quick navigation'}).boundingBox();
      assert(waBox.y + waBox.height <= bottomNav.y, 'WhatsApp must not overlap bottom navigation');
    }
    await wa.screenshot({path:'artifacts/header-review/' + width + '-whatsapp.png'});
    await page.waitForFunction(() => document.querySelector('#site-header-wrap').getAttribute('data-scroll-hidden') === 'true');
    await page.waitForFunction(() => document.querySelector('#site-header').getBoundingClientRect().bottom <= 1);
    if (desktop) assert.equal(await header.locator('[data-nav-active="true"]').innerText(), 'Process');
    await page.evaluate(() => window.scrollBy(0, -45));
    await page.waitForFunction(() => document.querySelector('#site-header-wrap').getAttribute('data-scroll-hidden') === 'false');
    await page.waitForFunction(() => { const el = document.querySelector('#site-header'); return Math.abs(el.getBoundingClientRect().top) < 0.1 && !el.closest('#site-header-wrap').getAnimations().some(animation => animation.playState === 'running' || animation.pending); });
    assert(await page.evaluate(() => window.scrollY > 100), 'header should return without reaching top');
    assert.equal(Math.round((await header.boundingBox()).y), 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
    if (desktop) {
      const nav = page.getByRole('navigation', { name: 'Main navigation' });
      assert.equal(await nav.locator('[data-nav-active="true"]').innerText(), 'Process');
      assert.equal(await nav.getAttribute('data-header-style'), 'modern-editorial');
      assert.equal(await nav.getByRole('link', {name: 'Authors', exact: true}).getAttribute('href'), '/authors');
      assert.equal(await nav.locator('[data-nav-active="true"]').evaluate(el => getComputedStyle(el, '::after').height), '2px');
      await page.screenshot({ path: 'artifacts/header-review/' + width + '-editorial-process.png' });
      await nav.getByRole('button', { name: 'More pages', exact: true }).click();
      await nav.getByRole('link', { name: 'About Us', exact: true }).waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await nav.getByRole('button', { name: 'More pages', exact: true }).getAttribute('aria-expanded'), 'false');
      await nav.getByRole('button', { name: 'More pages', exact: true }).click();
      await nav.getByRole('link', { name: 'FAQs', exact: true }).click();
      await page.waitForURL('**/faq');
      assert.equal(await nav.locator('[data-nav-active="true"]').innerText(), 'FAQs');
      await page.goBack();
      await page.waitForURL('**/process');
      await page.waitForFunction(() => document.querySelector('nav[aria-label="Main navigation"] [data-nav-active="true"]')?.textContent === 'Process');
      const bounds = await header.evaluate(el => [...el.querySelectorAll('a,nav')].filter(n=>n.getBoundingClientRect().width>0).every(n=>n.getBoundingClientRect().right <= innerWidth + 1));
      assert(bounds, 'header overflow ' + width);
    } else {
      const nav = page.getByRole('navigation', { name: 'Mobile quick navigation' });
      assert(await nav.isVisible());
      await nav.getByRole('button', { name: 'Open menu' }).click();
      const dialog = page.getByRole('dialog', { name: 'Explore Astralink' });
      await dialog.waitFor();
      await wa.waitFor({state:'hidden'});
      assert(await dialog.getByRole('button', { name: 'Author Royalty Portal' }).isVisible());
      assert.equal(await dialog.getByRole('button', { name: 'Publishing Process' }).getAttribute('aria-current'), 'page');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(await nav.getByRole('button', { name: 'Open menu' }).evaluate(el => document.activeElement === el), true);
      await nav.getByRole('button', { name: 'Open menu' }).click();
      await dialog.getByRole('button', { name: 'Contact Us' }).click();
      await page.waitForURL('**/contact');
      await dialog.waitFor({ state: 'hidden' });
    }
    // Exercise actual navigation rather than a direct URL reload.
    await page.evaluate(() => window.scrollTo({top: 0, behavior: 'instant'}));
    await page.waitForFunction(() => document.querySelector('#site-header-wrap').getAttribute('data-scroll-hidden') === 'false');
    if (desktop) await page.getByRole('navigation', {name:'Main navigation'}).getByRole('link',{name:'Plans',exact:true}).click();
    else await page.getByRole('navigation',{name:'Mobile quick navigation'}).getByRole('button',{name:'Plans',exact:true}).click();
    await page.waitForURL('**/plans');
    const comparison = page.getByTestId('comparison-table');
    await comparison.waitFor();
    await page.waitForFunction(() => window.scrollY < 50 && document.documentElement.scrollHeight > innerHeight + 600);
    // Test the Plans page header and its comparison while both are in view.
    await page.evaluate(() => { const table = document.querySelector('[data-testid="comparison-table"]'); window.scrollTo({top: table.getBoundingClientRect().top + scrollY + 90, behavior:'instant'}); });
    await page.waitForFunction(() => document.querySelector('#site-header-wrap').getAttribute('data-scroll-hidden') === 'true');
    try {
      await page.waitForFunction(() => { const header = document.querySelector('#site-header'); return header.getBoundingClientRect().bottom <= 0.1 && !header.closest('#site-header-wrap').getAnimations().some(a => a.playState === 'running' || a.pending); });
      await page.waitForFunction(() => { const cell = document.querySelector('[data-testid="comparison-sticky-header"] th'); return Math.abs(cell.getBoundingClientRect().top) < 1 && getComputedStyle(cell).top === '0px'; });
    } catch (error) {
      console.error('Plans hidden geometry', await page.evaluate(() => { const header = document.querySelector('#site-header'); const cell = document.querySelector('[data-testid="comparison-sticky-header"] th'); const table = document.querySelector('[data-testid="comparison-table"]'); return { scrollY, headerBottom: header.getBoundingClientRect().bottom, cellTop: cell.getBoundingClientRect().top, cssTop: getComputedStyle(cell).top, tableTop: table.getBoundingClientRect().top, keyboardFocus: Boolean(header.querySelector(':focus-visible')) }; }));
      await page.screenshot({path:'artifacts/header-review/' + width + '-plans-failure.png'});
      throw error;
    }
    if (desktop) assert.equal(await header.locator('[data-nav-active="true"]').innerText(), 'Plans');
    await page.screenshot({path:'artifacts/header-review/' + width + '-plans-hidden.png'});
    await page.evaluate(() => window.scrollBy({top:-45,behavior:'instant'}));
    await page.waitForFunction(() => document.querySelector('#site-header-wrap').getAttribute('data-scroll-hidden') === 'false');
    await page.waitForFunction(() => { const header = document.querySelector('#site-header'); const cell = document.querySelector('[data-testid="comparison-sticky-header"] th'); return Math.abs(header.getBoundingClientRect().top) < 0.1 && Math.abs(cell.getBoundingClientRect().top - header.getBoundingClientRect().bottom) < 1 && !header.closest('#site-header-wrap').getAnimations().some(a => a.playState === 'running' || a.pending); });
    assert(await page.evaluate(() => scrollY > 100), 'Plans header should reveal without reaching top');
    if(desktop) assert.equal(await header.locator('[data-nav-active="true"]').innerText(), 'Plans');
    await page.screenshot({path:'artifacts/header-review/' + width + '-plans-revealed.png'});
    await page.evaluate(() => window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
    await page.waitForFunction(() => { const r=document.querySelector('#site-footer').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; });
    await wa.waitFor({state:'hidden'});
    assert.deepEqual(errors, []);
    await page.close();
    console.log(width + ': scroll hide/reveal, active route, Plans navigation scroll hide/reveal, synchronized comparison header and responsive navigation passed');
  }
} finally { await browser.close(); }
