import {test,expect} from '@playwright/test';
import {enterAuthorPreview} from './preview-session.mjs';

for (const width of [1440,390]) test('Author finance and document search at '+width, async ({page})=>{
  await page.setViewportSize({width,height:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  await enterAuthorPreview(page);
  const mobile=width<768;
  const nav=mobile?page.getByRole('navigation',{name:'Mobile Author Portal navigation'}):page.locator('#portal-navigation');
  const checkWidth=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  await nav.getByRole('button',{name:/Payments/}).click();
  await expect(page.getByTestId('portal-payments-view')).toBeVisible();
  await checkWidth();
  await nav.getByRole('button',{name:/Royalties/}).click();
  const royalties=page.getByTestId('portal-royalties-view');
  // The manual ledger fixture has no published statements.
  await expect(royalties.getByRole('heading',{name:'No statements yet'})).toBeVisible();
  await expect(royalties.getByRole('combobox',{name:'Filter royalty statements by title'})).toBeVisible();
  await checkWidth();
  if(mobile){
    await page.getByRole('button',{name:'Account menu'}).click();
    await page.getByRole('button',{name:'Documents',exact:true}).click();
  }else{
    await nav.getByRole('button',{name:'My Documents'}).click();
  }
  const docs=page.getByTestId('portal-documents-view');
  const search=docs.getByRole('searchbox',{name:'Search documents'});
  await search.fill('no-match-fixture-501');
  await expect(docs.getByText('No matching documents')).toBeVisible();
  await search.clear();
  await expect(docs.getByText('No matching documents')).toHaveCount(0);
  await checkWidth();
});
