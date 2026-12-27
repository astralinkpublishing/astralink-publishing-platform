import {test,expect} from '@playwright/test';
for(const width of [1440,390])test('Simple agreements: requests, contact, editor, autosave and history at '+width,async({page})=>{
 await page.setViewportSize({width,height:900});
 await page.goto('http://127.0.0.1:4175/agreement-studio/index.html');
 await expect(page.getByRole('heading',{name:'Agreements',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Create Agreement',exact:true})).toBeVisible();
 await expect(page.getByRole("button",{name:"Requests",exact:true})).toHaveCount(1);
 await page.getByRole("button",{name:"Completed",exact:true}).click();
 await expect(page.getByRole("button",{name:/Synthetic draft book/})).toHaveCount(0);
 await page.getByRole('button',{name:'In Progress',exact:true}).click();
 await page.getByRole('button',{name:/Synthetic draft book/}).click();
 await expect(page.getByRole('link',{name:'Email',exact:true})).toBeVisible();
 await expect(page.getByText('More options',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Prepare Agreement',exact:true}).click();
 await expect(page.getByLabel('Agreement document',{exact:true})).toHaveValue('Clause A\nCurrent draft clause');
 await page.getByLabel('Agreement document',{exact:true}).fill('Clause A\nUpdated saved clause');
 await expect(page.getByRole('status').filter({hasText:'Draft saved'})).toBeVisible();
 await page.getByText('More options',{exact:true}).click();
 await page.getByRole('button',{name:'History',exact:true}).click();
 const comparison=page.getByRole('region',{name:'Agreement revision comparison'});
 await expect(comparison).toContainText('Old approved clause');
 await expect(comparison).toContainText('Updated saved clause');
 await comparison.getByRole('button',{name:'Redline',exact:true}).click();
 await expect(comparison).toContainText('1 added lines · 1 removed lines');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
 await page.getByRole('button',{name:'Back to agreements',exact:true}).click();
 await expect(page.getByRole('button',{name:'Create Agreement',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Create Agreement',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Create Agreement'})).toBeVisible();
 await expect(page.getByLabel(/Author name/)).toBeVisible();
 await expect(page.getByLabel(/Mobile \/ WhatsApp/)).toBeVisible();
});

for(const width of [1440,390])test('Admin invitation send, failure, explicit resend and refresh at '+width,async({page})=>{
 await page.setViewportSize({width,height:900});
 await page.goto('http://127.0.0.1:4175/agreement-studio/index.html?email=failed');
 await page.getByRole('button',{name:'In Progress',exact:true}).click();
 await page.getByRole('button',{name:/Synthetic waiting book/}).click();
 await expect(page.getByText('Not sent',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Send invitation',exact:true}).click();
 await expect(page.getByText('Email failed — you can resend',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Resend invitation',exact:true}).click();
 await expect(page.getByText('Email accepted by provider (delivery not confirmed)',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Refresh email status',exact:true}).click();
 await expect(page.getByText('Email accepted by provider (delivery not confirmed)',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Prepare email invitation',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
});
test('Uncertain email blocks automatic resend; disabled provider leaves manual fallback',async({page})=>{
 for(const mode of ['unknown','disabled']){
   await page.goto('http://127.0.0.1:4175/agreement-studio/index.html?email='+mode);
   await page.getByRole('button',{name:'In Progress',exact:true}).click();
   await page.getByRole('button',{name:/Synthetic waiting book/}).click();
   await expect(page.getByRole('button',{name:'Prepare email invitation',exact:true})).toBeVisible();
   if(mode==='unknown'){
     await page.getByRole('button',{name:'Send invitation',exact:true}).click();
     await expect(page.getByText('Delivery uncertain — contact administrator before resending',{exact:true})).toBeVisible();
     await expect(page.getByRole('button',{name:'Resend invitation',exact:true})).toBeDisabled();
   }else await expect(page.getByRole('button',{name:'Send invitation',exact:true})).toHaveCount(0);
 }
});
