import {billingNav} from './billing-nav.mjs';
import {test,expect} from '@playwright/test';
for(const width of [1440,390])test('project expense and vendor payment '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.goto('http://127.0.0.1:4175/#/billing');
 const gross=page.locator('.billing-metric').first().locator('strong');const before=await gross.innerText();
 await billingNav(page,'Purchases & expenses');
 await page.getByLabel('Sample vendor name').fill('Sample printer');await page.getByRole('button',{name:'Add demo vendor'}).click();
 await page.getByLabel('Expense vendor').selectOption('DEMO-V-001');await page.getByLabel('Expense project').selectOption({index:1});await page.getByLabel('Invented vendor bill reference').fill('SAMPLE-1');await page.getByLabel('Expense description').fill('Sample print run');await page.getByLabel('Expense amount (₹)').fill('1200');await page.getByLabel('Bill date').fill('2026-11-30');await page.getByRole('button',{name:'Record demo expense'}).click();
 await page.getByRole('button',{name:/Sample print run/}).click();await page.getByLabel('Vendor payment amount (₹)').fill('400');await page.getByLabel('Invented vendor payment reference').fill('SAMPLE-P1');await page.getByLabel('Confirm simulated vendor payment').check();await page.getByRole('button',{name:'Record demo vendor payment'}).click();await expect(page.getByRole('status')).toContainText('Simulated vendor payment recorded');await expect(page.getByRole('row').filter({hasText:'Sample print run'})).toContainText('Part paid');await expect(gross).toHaveText(before);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
});
