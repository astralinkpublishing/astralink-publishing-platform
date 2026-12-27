import { test, expect } from '@playwright/test';

const admin = 'http://127.0.0.1:4173/';
const author = 'http://127.0.0.1:4174/';

test('record-first Author profile switches identities and opens independent book production', async ({ page }) => {
  await page.goto(admin);
  await page.getByRole('button', { name: 'Admin offline preview' }).click();
  await page.goto(admin + '#/authors/DEMO-A01');
  await expect(page.getByRole('heading', { name: 'Sample author A', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Authors & Profiles' })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Demo Mode' })).toBeVisible();
  await expect(page.locator('a[href^="https:"], a[href^="mailto:"]')).toHaveCount(0);
  // Project milestones now belong to the independent Projects workspace.
  await expect(page.getByRole('heading', {name:'Personal Information',exact:true})).toBeVisible();
  await expect(page.getByRole('combobox', {name:/Selected book/})).toHaveCount(0);
  await page.goto(admin + '#/projects/DEMO-P03');
  await expect(page.locator('.book-workspace')).toBeVisible();
  const stages = page.getByRole('tablist', {name:'Book production stages'});
  await expect(stages.getByRole('tab')).toHaveCount(6);
  await stages.getByRole('tab', {name:/Manuscript/}).click();
  await expect(stages.getByRole('tab', {name:/Manuscript/})).toHaveAttribute('aria-selected','true');
  await page.goto(admin + '#/authors/DEMO-A01');
  await page.setViewportSize({ width: 900, height: 860 });
  await page.getByRole('combobox', { name: 'Switch author' }).click();
  await page.getByRole('option', { name: /DEMO-A02/ }).click();
  await expect(page.getByRole('heading', { name: 'Sample author B', exact: true })).toBeVisible();
  await page.goto(admin + '#/projects/new/DEMO-A02');
  await expect(page.getByRole('combobox', { name: 'Author', exact: true })).toContainText('Sample author B');
  await page.getByRole('textbox', { name: 'Working book title', exact: true }).fill('Synthetic Workflow Test');
  await page.getByRole('button', { name: 'Create book', exact: true }).click();
  await expect(page).toHaveURL(/#\/projects\/[\w-]+\/manuscript$/);
  await expect(page.getByRole('heading', { name: 'Synthetic Workflow Test', exact: true })).toBeVisible();
});

test('author directory and record never share a pane; exact reference palette and route navigation', async ({ browser }) => {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ hasTouch: width === 390 });
    try {
      await page.setViewportSize({ width, height: 860 });
      await page.goto(admin);
      await page.getByRole('button', { name: 'Admin offline preview' }).click();
      // Reproduce the previously persisted split-pane preference.
      await page.evaluate(() => {
        localStorage.setItem('astralink.authors.focusMode','0');
        localStorage.setItem('astralink.admin.appearance.v1', JSON.stringify({theme:'website',motion:'enhanced'}));
      });
      await page.reload();
      const preview = page.getByRole('button',{name:'Admin offline preview',exact:true});
      if (await preview.isVisible()) await preview.click();
      await page.goto(admin + '#/authors');
      const authorsNav = page.getByRole('navigation', {name:'Authors contextual navigation'});
      await expect(authorsNav.getByRole('link')).toHaveCount(2);
      await expect(authorsNav.getByRole('link', {name:'All Authors', exact:true})).toBeVisible();
      await expect(authorsNav.getByRole('link', {name:'Enquiries', exact:true})).toBeVisible();
      const directory = page.getByRole('region', {name:'All Authors directory'});
      await expect(directory).toBeVisible();
      await expect(page.locator('.admin-shell')).toHaveAttribute('data-theme','website');
      await expect(page.locator('.admin-shell')).toHaveCSS('background-color','rgb(250, 250, 248)');
      await expect(page.locator('.sidebar')).toHaveCSS('background-color','rgb(255, 255, 255)');
      await directory.getByRole('button', {name:/Sample author A/}).first().click();
      await expect(page).toHaveURL(/#\/authors\/DEMO-A01$/);
      await expect(directory).toHaveCount(0);
      await expect(page.getByRole('heading', {name:'Sample author A',exact:true})).toBeVisible();
      await expect(page.getByRole('heading', {name:'Personal Information',exact:true})).toBeVisible();
      await expect(page.getByRole('heading', {name:'Author Biography',exact:true})).toBeVisible();
      await expect(page.getByRole('tablist')).toHaveCount(0);
      await page.getByRole('button', {name:'Edit Bio', exact:true}).click();
      await expect(page.getByRole('button', {name:'Save Biography', exact:true})).toBeVisible();
      await page.getByRole('button', {name:'Cancel', exact:true}).click();
      await page.getByRole('button', {name:/Bank & Payout Details/}).click();
      await expect(page.getByText(/•••• •••• 4821/)).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
      await page.getByRole('button',{name:'All Authors', exact:true}).click();
      await expect(directory).toBeVisible();
      await authorsNav.getByRole('link',{name:'Enquiries',exact:true}).click();
      await expect(page).toHaveURL(/#\/authors\/enquiries$/);
      const enquiriesDir = page.getByRole('region', {name:'Author enquiries directory'});
      await enquiriesDir.getByRole('button',{name:/Sample enquiry C/}).click();
      await expect(page).toHaveURL(/#\/authors\/DEMO-E01$/);
      await expect(enquiriesDir).toHaveCount(0);
      await expect(page.getByRole('heading',{name:'Sample enquiry C',exact:true})).toBeVisible();
      await page.getByRole('button',{name:'Back to enquiries',exact:true}).click();
      await expect(page).toHaveURL(/#\/authors\/enquiries$/);
    } finally { await page.close(); }
  }
});

test('standalone author preview and admin launcher use only local requests', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 860 });
  const external = [];
  await context.route('**/*', async route => {
    if ([admin, author].some(origin => route.request().url().startsWith(origin))) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const response = await page.goto(author);
  expect(response.headers()['content-security-policy']).toContain("connect-src 'none'");
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open offline demo preview' }).click();
  await expect(page.getByRole('heading', { name: 'The Quiet River', exact: true })).toBeVisible();
  await expect(page.getByText(/Test fixture · Synthetic records/)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Mobile Author Portal navigation', exact: true })).toBeVisible();
  await expect(page.locator('a[href^="https:"], a[href^="mailto:"]')).toHaveCount(0);
  await page.goto(admin);
  await page.getByRole('button', { name: 'Author Portal preview' }).click();
  await expect(page.getByRole('heading', { name: 'The Quiet River', exact: true })).toBeVisible();
  const asset = await page.request.get(admin + 'assets/aistudio/AdminPanelPage_bcf50973.tsx');
  expect(asset.status()).toBe(404);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('standalone HTML artifacts render both demos without requesting any asset', async ({ page }) => {
  const directory = process.env.PPMS_OFFLINE_PREVIEW_DIR;
  test.skip(!directory, 'Set PPMS_OFFLINE_PREVIEW_DIR to the compiled one-file preview directory.');
  const { readFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const requests = [];
  const messages = [];
  page.on('pageerror', error => messages.push(error.message));
  page.on('console', message => {
    if (/content security policy/i.test(message.text())) messages.push(message.text());
  });
  await page.route('**/*', async route => {
    const match = route.request().url().match(/^http:\/\/127\.0\.0\.1:4173\/local-(admin|author)\.html$/);
    if (match) {
      const body = await readFile(join(directory, 'Astralink-PPMS-' + match[1] + '.html'), 'utf8');
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body });
    }
    requests.push(route.request().url());
    return route.abort();
  });

  await page.goto(admin + 'local-admin.html');
  await page.getByRole('button', { name: 'Admin offline preview' }).click();
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await page.goto(admin + 'local-author.html');
  await page.getByRole('button', { name: 'Open offline demo preview' }).click();
  await expect(page.getByRole('heading', { name: 'The Quiet River', exact: true })).toBeVisible();
  expect(requests).toEqual([]);
  expect(messages).toEqual([]);
});
