import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const base = 'http://127.0.0.1:4173';
const browser = await chromium.launch({ headless: true });
await mkdir('artifacts/home-portfolio', { recursive: true });
try {
  for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
      return route.continue();
    });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    const hero = page.locator('section[aria-labelledby="home-hero-heading"]');
    const headline = hero.getByRole('heading', {level: 1, name: 'Ready to hold your book? Let’s publish it.', exact: true});
    await headline.waitFor();
    assert.equal(await hero.getByText("Bring your dream of becoming a published author to life with a team that cares about every page. Publish in paperback and eBook, distribute nationwide and globally on leading platforms, and retain 100% author rights and transparent royalties.", {exact:true}).count(), 1);
    assert.equal(await hero.getByText('INDIA’S NEXT-GEN PUBLISHING PARTNER', {exact:true}).count(), 1);
    assert(await headline.evaluate(el => el.scrollWidth <= el.clientWidth + 1), name + ' hero heading must not overflow');
    await hero.screenshot({path:'artifacts/home-portfolio/' + name + '-hero-copy.png'});
    const commitments = page.locator('section[aria-label="Publishing commitments"]');
    await commitments.waitFor();
    assert.equal(await commitments.locator('dt').count(), 4);
    assert.equal(await commitments.locator('dt svg[aria-hidden="true"]').count(), 4);
    assert.deepEqual((await commitments.locator('dt').allTextContents()).map(s => s.trim()), ['100%', '7–20', 'Global', '15-Day']);
    assert.deepEqual(await commitments.locator('dd').allTextContents(), ['Author copyright', 'Typical working days, depending on format and approval', 'Distribution channels as included in your plan', '100% Money-Back Guarantee']);
    assert(await commitments.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await commitments.screenshot({path: 'artifacts/home-portfolio/' + name + '-commitments.png'});
    const guarantee = page.locator('#money-back-guarantee');
    await guarantee.getByRole('heading', { name: '100% Money-Back Guarantee', exact:true }).waitFor();
    assert.equal(await guarantee.getByRole('link',{name:'Read our refund policy'}).getAttribute('href'), '/terms');
    assert(await guarantee.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.previousElementSibling?.id === 'plans'));
    await guarantee.screenshot({path:'artifacts/home-portfolio/' + name + '-guarantee.png'});
    const books = page.locator('#published-books');
    const authors = page.locator('#home-testimonials');
    await books.waitFor({ state: 'visible' });
    await authors.waitFor({ state: 'visible' });
    assert.equal(await books.locator('article').count(), 9);
    assert.equal(await authors.locator('figure').count(), 7);
    for (const [label, section, count] of [['published books', books, 9], ['author testimonials', authors, 7]]) {
      await section.scrollIntoViewIfNeeded();
      const rail = section.getByRole('region', { name: label });
      const initial = await rail.evaluate(el => ({ left: el.scrollLeft, width: el.clientWidth, total: el.scrollWidth }));
      assert(initial.total > initial.width, name + ' ' + label + ' must scroll');
      if (label === 'published books') await section.getByRole('button', { name: 'Next ' + label }).click();
      else {
        assert.equal(await section.getByRole('button', { name: 'Pause author testimonials' }).count(), 0);
        await rail.focus();
        await page.keyboard.press('ArrowRight');
      }
      await page.waitForFunction(label => document.querySelector('[aria-label="' + label + '"]').scrollLeft > 0, label);
      for (const img of await rail.locator('img').all()) {
        await img.scrollIntoViewIfNeeded();
        await img.evaluate(el => el.decode());
        assert(await img.evaluate(el => el.naturalWidth > 0));
      }
      assert.equal(await rail.locator('img').count(), count);
      await rail.evaluate(el => { el.scrollLeft = 0; });
      await section.screenshot({ path: 'artifacts/home-portfolio/' + name + '-' + label.replaceAll(' ', '-') + '.png' });
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(overflow <= 2, name + ' page overflow: ' + overflow);
    assert.deepEqual(errors, []);
    await page.screenshot({ path: 'artifacts/home-portfolio/' + name + '-homepage.png', fullPage: true });
    // Standard motion: continuous automatic movement, gentle pause on bottom author name hover, auto-resume on leave, and seamless wrap.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await authors.scrollIntoViewIfNeeded();
    const marquee = authors.getByRole('region', { name: 'author testimonials' });
    await marquee.evaluate(el => { el.blur(); el.scrollLeft = 0; });
    await page.mouse.move(1, 1);
    assert.equal(await authors.getByRole('button', { name: 'Pause author testimonials' }).count(), 0);
    assert.equal(await marquee.locator('[data-marquee-clone="true"] figure').count(), 7);
    await page.waitForFunction(() => document.querySelector('[aria-label="author testimonials"]').scrollLeft > 8);
    if (name === 'desktop') {
      await marquee.locator('blockquote').first().hover();
      const overQuote = await marquee.evaluate(el => el.scrollLeft);
      await page.waitForFunction(previous => document.querySelector('[aria-label="author testimonials"]').scrollLeft > previous + 3, overQuote);
      await marquee.locator('[data-author-pause-zone="true"]').first().hover();
      await page.waitForTimeout(250);
      const hoveredAuthor = await marquee.evaluate(el => el.scrollLeft);
      await page.waitForTimeout(350);
      assert.equal(await marquee.evaluate(el => el.scrollLeft), hoveredAuthor);
      await page.mouse.move(1, 1);
      await page.waitForFunction(previous => document.querySelector('[aria-label="author testimonials"]').scrollLeft > previous + 5, hoveredAuthor);
    }
    await marquee.evaluate(el => { el.scrollLeft = el.children[1].getBoundingClientRect().left - el.children[0].getBoundingClientRect().left - 3; });
    await page.waitForFunction(() => document.querySelector('[aria-label="author testimonials"]').scrollLeft < 80);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => !document.querySelector('[aria-label="author testimonials"] > [data-marquee-clone="true"]'));
    await page.close();
    console.log(name + ': portfolio, continuous marquee, author-name hover pause/resume, wrap and reduced-motion passed');
  }
} finally { await browser.close(); }
