import {billingNav} from './billing-nav.mjs';
import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
async function pdf(page,label){const [d]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:label,exact:true}).click()]);expect(d.suggestedFilename()).toMatch(/^astralink-demo-.*\.pdf$/);const bytes=await readFile(await d.path());expect(bytes.subarray(0,5).toString()).toBe('%PDF-');expect(bytes.length).toBeGreaterThan(10000)}
test('download recorded invoice, standalone proforma and receipt',async({page})=>{
 await page.goto('http://127.0.0.1:4175/#/billing');await pdf(page,'Download PDF DEMO-INV-001');
 await page.getByLabel('Document type',{exact:true}).selectOption('proformas');await page.getByRole('button',{name:'Open document workspace'}).click();await page.getByLabel('Proforma project').selectOption({index:1});await page.getByLabel('Proforma total (₹)').fill('5000');await page.getByRole('button',{name:'Create standalone proforma'}).click();await pdf(page,'Download PDF DEMO-PF-001');
 await page.getByRole('button',{name:'Receipts',exact:true}).click();await pdf(page,'Download PDF DEMO-TXN-0002');
 await billingNav(page,'Invoice designer');await pdf(page,'Download GST sample PDF');
});
