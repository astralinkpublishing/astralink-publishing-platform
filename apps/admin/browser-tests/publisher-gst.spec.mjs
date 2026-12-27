import {billingNav} from './billing-nav.mjs';
import {test,expect} from '@playwright/test';
test('publisher preview remains non-payable and GST register has unknown legacy tax',async({page})=>{
 await page.goto('http://127.0.0.1:4175/#/billing');await billingNav(page,'Publisher profile');await page.getByLabel('Show sample bank section').check();await page.getByLabel('Show unsigned authorization section').check();await expect(page.getByText('Payment QR disabled',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Save sample publisher profile'}).click();await expect(page.getByRole('status')).toContainText('Sample publisher profile saved');await billingNav(page,'GST sales register');await page.getByLabel('GST register month',{exact:true}).fill('2026-11');await expect(page.getByText('Missing tax snapshot',{exact:true})).toHaveCount(2);await expect(page.getByText('No eligible sample tax snapshots.')).toBeVisible();
});
