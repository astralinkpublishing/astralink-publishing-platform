import {billingNav} from './billing-nav.mjs';
import {test,expect} from '@playwright/test';
for(const width of [1440,390])test('non-posting billing documents '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.goto('http://127.0.0.1:4175/#/billing');
 const gross=page.locator('.billing-metric').first().locator('strong');const before=await gross.innerText();
 await billingNav(page,'Billing documents');await page.getByLabel('Quotation project').selectOption({index:1});await page.getByLabel('Quoted total (₹)').fill('5000');await page.getByRole('button',{name:'Create demo quotation'}).click();await page.getByRole('button',{name:'View DEMO-Q-001'}).click();await page.getByRole('button',{name:'Simulate acceptance'}).click();await page.getByRole('button',{name:'Create demo proforma'}).click();await page.getByRole('button',{name:'Proformas',exact:true}).click();await page.getByRole('button',{name:'View DEMO-PF-001'}).click();await expect(page.getByRole('article',{name:'Demo billing document'})).toContainText('5,000');await expect(gross).toHaveText(before);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);await page.getByRole('button',{name:'Receipts',exact:true}).click();await expect(page.getByRole('button',{name:/View DEMO-TXN/}).first()).toBeVisible();
});
