import {test,expect} from '@playwright/test';

test('author sandbox checkout waits for server capture even after widget success',async({page})=>{
 await page.addInitScript(()=>{
  window.ZPayments = class {
   constructor(config) { if (!config.otherOptions.is_test_mode || config.domain !== 'IN') throw Error('Sandbox required'); }
   async requestPaymentMethod(input) {
    if (input.amount !== '50.25' || input.currency_code !== 'INR' || input.payments_session_id !== 'FIXTURE-SESSION') throw Error('Unexpected checkout');
    window.sandboxFixtureWidgetOpened = true;
    return {payment_id:'UNVERIFIED-CALLBACK'};
   }
   close() {}
  };
 });
 await page.goto('http://127.0.0.1:4175/author-agreement/index.html?sandbox');
 await page.getByRole('button',{name:/Synthetic Book/}).click();
 const payments=page.getByRole('region',{name:'Agreement payments'});
 await payments.getByLabel('Test payment amount').selectOption('partial');
 await payments.getByLabel('Amount in rupees').fill('50.25');
 await payments.getByRole('button',{name:'Open sandbox checkout'}).click();
 await expect(payments.getByText('Zoho has yet to confirm the test payment. Check again shortly.')).toBeVisible();
 expect(await page.evaluate(()=>window.sandboxFixtureWidgetOpened)).toBe(true);
 await expect(payments.getByText('Test payment history')).toHaveCount(0);
 await page.evaluate(()=>{window.sandboxFixtureCaptured=true;});
 await payments.getByRole('button',{name:'Check test payment'}).click();
 await expect(payments.getByRole('heading',{name:'Test payment history'})).toBeVisible();
 await expect(payments.getByText(/₹50\.25 ·/)).toBeVisible();
});
for(const width of [1440,390])test('Author sees simple request status, changes and signing at '+width,async({page})=>{
 await page.setViewportSize({width,height:900});
 await page.goto('http://127.0.0.1:4175/author-agreement/index.html');
 await expect(page.getByRole('heading',{name:'Publishing agreement'})).toBeVisible();
 await expect(page.getByText('Request received',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:/Synthetic Book/}).click();
 await expect(page.getByText('Signed by Astralink Publishing · Synthetic Publisher')).toBeVisible();
 const plan=page.getByRole('button',{name:/Your publishing plan/});
 await expect(plan).toHaveAttribute('aria-expanded','false');
 await expect(plan).toContainText('Galaxy · ₹3,999');
 await expect(page.getByText('Agreed total',{exact:true})).toHaveCount(0);
 await plan.press('Enter');
 await expect(plan).toHaveAttribute('aria-expanded','true');
 await expect(page.getByText('Agreed total',{exact:true})).toBeVisible();
 await plan.click();
 await expect(plan).toHaveAttribute('aria-expanded','false');
 const terms=page.getByRole('button',{name:/Publishing terms/});
 await expect(terms).toHaveAttribute('aria-expanded','false');
 await terms.click();
 await expect(terms).toHaveAttribute('aria-expanded','true');
 await expect(page.getByRole('button',{name:/Changes to your plan/})).toHaveAttribute('aria-expanded','false');
 await expect(page.getByRole('button',{name:/Changes to your agreement/})).toHaveAttribute('aria-expanded','false');
 await page.getByRole('button',{name:/Changes to your plan/}).click();
 await expect(page.getByLabel('Changes to your plan')).toBeVisible();
 await page.getByRole('button',{name:'Request changes',exact:true}).click();
 await page.getByRole('dialog').getByLabel(/Changes to your agreement/).fill('Please discuss the number of copies.');
 await page.getByRole('button',{name:'Send request',exact:true}).click();
 await expect(page.getByText('Change request recorded. Await publisher revision.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Review & sign',exact:true})).toHaveCount(0);
 // An updated approval is received from the synthetic publisher on reload.
 await page.getByRole('button',{name:'Back to agreements'}).click();
 await page.getByRole('button',{name:/Synthetic Book/}).click();
 await page.getByRole('button',{name:'Review & sign',exact:true}).click();
 await expect(page.getByRole('button',{name:'Accept & Sign',exact:true})).toBeDisabled();
 await page.getByLabel('Full legal name').fill('Test Writer');
 await expect(page.getByRole('button',{name:'Accept & Sign',exact:true})).toBeDisabled();
 await page.getByRole('checkbox',{name:/I have read the approved legal document/}).check();
 await page.getByRole('button',{name:'Accept & Sign',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'Signed by both parties'}).first()).toBeVisible();
 await expect(page.getByRole('button',{name:'Download signed agreement'})).toBeVisible();
 const payments=page.getByRole('region',{name:'Agreement payments'});
 await expect(payments).toContainText('Payment outstanding.');
 await expect(payments).toContainText('₹2,999.00');
 await expect(payments).toContainText('Online payment is not enabled.');
 await expect(payments.getByText('No invoices shared yet.')).toBeVisible();
 await payments.locator('summary').filter({hasText:'Payment history'}).click();
 await payments.getByRole('button',{name:'Load payment records'}).click();
 await expect(payments.getByText('No payments yet.')).toBeVisible();
 await expect(payments.getByRole('button',{name:'Prepare payment schedule'})).toHaveCount(0);
 await payments.getByRole('button',{name:'Refresh payments'}).click();
 await expect(payments).toContainText('₹2,999.00');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
});

for(const width of [1440,390])test('Author invitation entry, failed code, correction and private signing UI at '+width,async({page})=>{
 await page.setViewportSize({width,height:900});
 await page.goto('http://127.0.0.1:4175/author-agreement/index.html?invitation=required');
 await expect(page.getByText('Check your email for the invitation',{exact:true})).toBeVisible();
 await expect(page.getByText('Review agreement',{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Accept invitation',exact:true}).click();
 await page.getByLabel('Invitation ID',{exact:true}).fill('AINV-FIXTURE');
 await page.getByLabel('Invitation code',{exact:true}).fill('incorrect-invitation-code');
 await page.locator('form').getByRole('button',{name:'Accept invitation',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('Invitation does not match your account.');
 await page.getByLabel('Invitation code',{exact:true}).fill('fixture-only-invitation-code');
 await page.locator('form').getByRole('button',{name:'Accept invitation',exact:true}).click();
 await expect(page.getByText('Invitation accepted. Loading your linked agreements.',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:/Synthetic Book/}).click();
 await expect(page.getByText('Signed by Astralink Publishing · Synthetic Publisher')).toBeVisible();
 await page.getByRole('button',{name:'Review & sign',exact:true}).click();
 await expect(page.getByRole('button',{name:'Accept & Sign',exact:true})).toBeDisabled();
 await page.getByLabel('Full legal name').fill('Test Writer');
 await expect(page.getByRole('button',{name:'Accept & Sign',exact:true})).toBeDisabled();
 await page.getByRole('checkbox',{name:/I have read the approved legal document/}).check();
 await page.getByRole('button',{name:'Accept & Sign',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'Signed by both parties'}).first()).toBeVisible();
 await expect(page.getByRole('button',{name:'Download signed agreement'})).toBeVisible();
 const payments=page.getByRole('region',{name:'Agreement payments'});
 await expect(payments).toContainText('Payment outstanding.');
 await expect(payments).toContainText('₹2,999.00');
 await expect(payments).toContainText('Online payment is not enabled.');
 await expect(payments.getByText('No invoices shared yet.')).toBeVisible();
 await payments.locator('summary').filter({hasText:'Payment history'}).click();
 await payments.getByRole('button',{name:'Load payment records'}).click();
 await expect(payments.getByText('No payments yet.')).toBeVisible();
 await expect(payments.getByRole('button',{name:'Prepare payment schedule'})).toHaveCount(0);
 await payments.getByRole('button',{name:'Refresh payments'}).click();
 await expect(payments).toContainText('₹2,999.00');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
});
