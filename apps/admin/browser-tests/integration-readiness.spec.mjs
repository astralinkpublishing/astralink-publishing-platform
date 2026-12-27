import {billingNav} from './billing-nav.mjs';
import {test,expect} from '@playwright/test';
for(const width of [1440,390])test('finance integration remains disabled '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.goto('http://127.0.0.1:4175/#/billing');await billingNav(page,'Integration readiness');await expect(page.getByText('Production connection disabled.',{exact:true})).toBeVisible();await expect(page.getByRole('status')).toContainText('Mapping blocked');await page.getByLabel('Sample mapping scenario').selectOption('clean');await expect(page.getByRole('status')).toContainText('Synthetic checks passed');await expect(page.getByText('Production connection disabled.',{exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
});
