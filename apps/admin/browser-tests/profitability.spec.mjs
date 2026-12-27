import {billingNav} from './billing-nav.mjs';
import {test,expect} from '@playwright/test';
for(const width of [1440,390])test('profitability distinguishes royalty liabilities and billing '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.goto('http://127.0.0.1:4175/#/billing');await billingNav(page,'Profitability');await expect(page.getByRole('heading',{name:'Publishing profitability'})).toBeVisible();await expect(page.getByTestId('billing-cost-gap')).toContainText('20,000');await expect(page.getByText('Not ready for statutory or management P&L',{exact:true})).toBeVisible();await page.getByRole('button',{name:'By author',exact:true}).click();await page.getByLabel('Search profitability records').fill('Sample author B');await expect(page.getByRole('row').filter({hasText:'Sample author B'})).toContainText('1,500');expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
});
