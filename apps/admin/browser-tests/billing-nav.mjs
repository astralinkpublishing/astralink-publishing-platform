export async function billingNav(page,name){
 const menu=page.getByRole('button',{name:'Open navigation',exact:true});
 if(await menu.isVisible())await menu.click();
 await page.getByRole('navigation',{name:'Billing navigation'}).getByRole('button',{name,exact:true}).click();
}
