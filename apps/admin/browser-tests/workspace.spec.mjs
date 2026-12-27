import { enterAdminPreview, enterAuthorPreview } from './preview-session.mjs';
import {test,expect} from '@playwright/test';
import {mkdirSync} from 'node:fs';
mkdirSync('test-results/screenshots',{recursive:true});
async function go(page,hash){await page.evaluate(h=>location.hash=h,hash);}
async function noOverflow(page){const info=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,route:location.hash,overflow:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1&&!e.closest('.table-scroll,.project-tabs')).slice(0,8).map(e=>e.tagName+'.'+String(e.className))}));expect(info.scroll,JSON.stringify(info)).toBeLessThanOrEqual(info.width+1);}
for(const width of [1440,390]){
 test('admin navigation and direct project tabs at '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await enterAdminPreview(page);
  const today=page.getByRole('region',{name:'Today overview'});
  await expect(today.getByRole('heading',{level:1,name:/^Good (morning|afternoon|evening)/})).toBeVisible();
  await expect(today.getByRole('button',{name:/^Support, .*Show tasks/})).toBeVisible();
  await noOverflow(page);
  await page.screenshot({path:'test-results/screenshots/admin-dashboard-'+width+'.png',fullPage:true});
  if(width===390){await page.getByRole('button',{name:'Open navigation'}).click();await expect(page.getByRole('navigation',{name:'Main navigation'})).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'Open navigation'})).toBeFocused();}
  const routes=[['authors','Authors'],['projects','Projects'],['agreements','Agreements'],['books','Catalogue'],['royalties','Royalties'],['support','Support'],['settings','Settings']];
  for(const [route,title] of routes){await go(page,'/'+route);await expect(page.getByRole('heading',{level:1,name:title})).toBeVisible();await noOverflow(page);}
  await go(page,'/projects/DEMO-P01/proofs');await expect(page.getByRole('tab',{name:/Book Cover/})).toHaveAttribute('aria-selected','true');await expect(page.getByRole('heading',{name:'Cover design options',exact:true})).toBeVisible();
  await go(page,'/author-copies/fulfilment');
  await expect(today).toBeVisible();
  await expect(page.getByRole('textbox',{name:'Search fulfilment orders'})).toHaveCount(0);
  await noOverflow(page);
  expect(errors).toEqual([]);
 });
 test('independent author preview at '+width,async({page})=>{
  await page.setViewportSize({width,height:900});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await enterAuthorPreview(page);
  await expect(page.getByRole('heading',{name:'The Quiet River',exact:true})).toBeVisible();
  await expect(page.getByText('Pages of Tomorrow',{exact:true})).toHaveCount(0);
  const navigation=width===390?page.getByRole('navigation',{name:'Mobile Author Portal navigation',exact:true}):page.locator('#portal-navigation').getByRole('navigation',{name:'Portal sections',exact:true});
  await navigation.getByRole('button',{name:'Royalties',exact:true}).click();
  // The only demo statement belongs to a different author.
  await expect(page.getByRole('heading',{name:'No statements yet',level:2})).toBeVisible();
  await expect(page.locator('summary').filter({hasText:'Download statement'})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Copies sold',level:2})).toHaveCount(0);
  await expect(page.getByText('Pages of Tomorrow',{exact:true})).toHaveCount(0);
  await expect(page.getByText('Private staff note',{exact:true})).toHaveCount(0);await noOverflow(page);
  await page.screenshot({path:'test-results/screenshots/author-portal-'+width+'.png',fullPage:true});expect(errors).toEqual([]);
 });
}
test('fixture receipt updates ledger and clears the invoice balance',async({page})=>{
 await page.goto('http://127.0.0.1:4175/#/billing/DEMO-INV-001');
 await page.getByLabel('Amount (₹)',{exact:true}).fill('7000');
 await page.getByLabel('Invented payment reference').fill('DEMO-BROWSER-PAY');
 await page.getByLabel('I confirm this simulated transaction (no actual payment).').check();
 await page.getByRole('button',{name:'Record demo transaction'}).click();
 await expect(page.getByRole('status')).toContainText('Demo transaction recorded');
 await expect(page.getByText('Status:',{exact:false}).filter({hasText:'Settled'})).toBeVisible();
 await expect(page.getByText('DEMO-BROWSER-PAY',{exact:false})).toBeVisible();
});
test('support resolution removes the author request from the admin queue',async({page})=>{
 await enterAdminPreview(page);
 await page.getByRole('button',{name:/^Support, .*Show tasks/}).press('Enter');
 const pending = page.locator('a[href="#/support/DEMO-S01"]').filter({hasText:'Reply: Copy delivery enquiry'});
 await expect(pending).toBeVisible();
 await pending.click();
 await page.getByPlaceholder('Write a clear, helpful message...').fill('Demo resolution confirmed');
 await page.getByRole('combobox',{name:'Change status'}).click();
 await page.getByRole('option',{name:'Resolved',exact:true}).click();
 await page.getByRole('button',{name:'Save reply & update'}).click();
 await expect(page.getByRole('status').filter({hasText:'Demo ticket updated for this session only.'})).toBeVisible();
 await go(page,'/dashboard');
 await expect(page.getByRole('button',{name:/^Support, 0 pending tasks/})).toBeVisible();
 await expect(page.locator('a[href="#/support/DEMO-S01"]').filter({hasText:'Reply: Copy delivery enquiry'})).toHaveCount(0);
});

test('Publishing and Bookstore previews open with financial providers unconfigured', async ({ page, context }) => {
 const requests = [];
 await context.route('**/*', route => {
   const url = new URL(route.request().url());
   if (url.origin === 'http://127.0.0.1:4173') return route.continue();
   requests.push(url.origin);
   return route.abort();
 });
 await enterAdminPreview(page, '#/settings');
 const shortcuts = page.locator('summary').filter({hasText:'Legacy shortcuts (optional)'});
 await expect(shortcuts).toBeVisible();
 await expect(page.getByLabel('Medusa Admin URL (HTTPS)')).toBeHidden();
 await shortcuts.click();
 await expect(page.getByLabel('Medusa Admin URL (HTTPS)')).toHaveValue('');
 await expect(page.getByLabel('Zoho Invoice portal URL (HTTPS)')).toBeVisible();
 await expect(page.getByText('Zoho Payments', {exact:true})).toHaveCount(0);
 await go(page, '/authors');
 await expect(page.getByRole('heading', { level: 1, name: 'Authors' })).toBeVisible();
 await go(page, '/projects');
 await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
 await page.locator('#workspace-navigation').hover({position:{x:24,y:120}});
 await page.getByRole('button',{name:'Switch workspace',exact:true}).click();
 await page.getByRole('menuitem',{name:'Bookstore Manager',exact:true}).click();
 await expect(page.getByRole('heading', { name: 'Bookstore Overview', exact: true })).toBeVisible();
 const main=page.locator('#bookstore-main-content');
 const checkLayout=async()=> {
   const bounds=await main.boundingBox();
   expect(bounds.width).toBeGreaterThan(page.viewportSize().width * 0.65);
   await expect(main.getByRole('heading',{name:'Bookstore Overview',exact:true})).toBeVisible();
   await noOverflow(page);
 };
 await checkLayout();
 await page.getByRole('button',{name:'Collapse sidebar',exact:true}).click();
 await checkLayout();
 await page.getByRole('button',{name:'Expand sidebar',exact:true}).click();
 await page.setViewportSize({width:390,height:844});
 await expect(page.getByRole('button',{name:'Toggle navigation',exact:true})).toBeVisible();
 await checkLayout();
 expect(requests).toEqual([]);
});
