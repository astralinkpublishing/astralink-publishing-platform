import {billingNav} from './billing-nav.mjs';
import {test,expect} from '@playwright/test';
for(const width of [1440,390])test('finance readiness and duplicate bank candidates '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.goto('http://127.0.0.1:4175/#/billing');await billingNav(page,'Finance reports');await page.getByLabel('Report month').fill('2026-11');await expect(page.getByText('Not filing-ready',{exact:true})).toBeVisible();
 for(let i=0;i<2;i++){await page.getByLabel('Invented bank reference').fill('DEMO-PAY-1');await page.getByLabel('Statement amount (₹)').fill('5000');await page.getByRole('button',{name:'Add sample bank row'}).click();if(i===0)await expect(page.getByText('Exact candidate',{exact:true})).toBeVisible();}
 await expect(page.getByText('Ambiguous',{exact:true})).toHaveCount(2);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
});
