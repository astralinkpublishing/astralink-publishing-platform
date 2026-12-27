import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createStrictBookstoreMedusaAdapter} from '../server/catalogue/strictMedusaAdapter.mjs';
import {commerceOrigin as baseUrl,commercePort} from './isolated-commerce-origin.mjs';
const seed=readFileSync('/tmp/m02-review-seed.log','utf8').replace(/\x1b\[[0-9;]*m/g,'');
const publishableApiKey=seed.match(/Bookstore Publishable Key: (\S+)/)?.[1],regionId=seed.match(/MEDUSA_REGION_ID=(\S+)/)?.[1],salesChannelId=seed.match(/Bookstore Sales Channel ID: (\S+)/)?.[1],publishingKey=seed.match(/MEDUSA_PUBLISHABLE_KEY=(\S+)/)?.[1];
assert.ok(publishableApiKey&&regionId&&salesChannelId&&publishingKey);
const q=new URLSearchParams({handle:'m03-catalogue-runtime-fixture',region_id:regionId,fields:'*variants.calculated_price,+metadata,+variants.metadata'});
async function list(key){const res=await fetch(baseUrl+'/store/products?'+q,{headers:{'x-publishable-api-key':key},redirect:'error'});assert.equal(res.status,200);return (await res.json()).products;}
const products=await list(publishableApiKey);
assert.equal(products.length,1);assert.equal((await list(publishingKey)).length,0);
const product=products[0];
const fixture={baseUrl,regionId,salesChannelId,isolatedFixture:true,isolatedFixturePort:Number(commercePort)};
const adapter=createStrictBookstoreMedusaAdapter({...fixture,publishableApiKey});
const input={medusaProductId:product.id,expectedBookId:'AST-M03-FIXTURE',expectedProjectId:'AST-M03-PROJECT'};
for(const [format,suffix,isbn,price] of [['paperback','PB','9780306406157',39925],['hardcover','HC','9788196001018',59900],['ebook','EB','9780140449136',19900]]){
 const variant=product.variants.find(v=>v.metadata?.format===format);assert.ok(variant);
 const mapping={...input,medusaVariantId:variant.id,expectedEditionId:'AST-M03-'+suffix,expectedFormat:format,expectedIsbn13:isbn};
 const result=await adapter.fetchAndNormalizeEdition(mapping);
 assert.equal(result.priceMinor,price);assert.equal(result.currency,'INR');assert.equal(result.medusaVariantId,variant.id);
 await assert.rejects(()=>adapter.fetchAndNormalizeEdition({...mapping,expectedProjectId:'wrong-project'}),{code:'product_mapping_mismatch'});
}
const wrong=createStrictBookstoreMedusaAdapter({...fixture,publishableApiKey:publishingKey});
const v=product.variants.find(v=>v.metadata?.format==='paperback');
await assert.rejects(()=>wrong.fetchAndNormalizeEdition({...input,medusaVariantId:v.id,expectedEditionId:'AST-M03-PB',expectedFormat:'paperback',expectedIsbn13:'9780306406157'}));
console.log('M03 real Medusa runtime: bookstore channel isolation, exact variant mapping and INR major-to-minor pricing for paperback/hardcover/ebook passed.');
