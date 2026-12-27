// Strict v2 read boundary, separate from the imported simulated adapter.
import {normalizeMedusaEditionVariant,MedusaIntegrationError,validateMedusaBaseUrl} from './medusaAdapter.mjs';
import {isValidId,isStaticDemoRecord,normalizeIsbn13,isValidIsbn13} from './contract.mjs';
function fail(code,message,status=422){throw new MedusaIntegrationError(code,message,status);}
function minor(value){
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0)return null;
 const text=String(value);if(!/^\d+(?:\.\d{1,2})?$/.test(text))return null;
 const [whole,fraction='']=text.split('.');
 const n=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 return Number.isSafeInteger(n)&&n<=9999999999?n:null;
}
async function bounded(response){
 if(!response.ok)fail('medusa_read_failed','Medusa read failed.',response.status===404?404:502);
 if(!response.headers.get('content-type')?.toLowerCase().includes('application/json'))fail('invalid_medusa_response','Expected JSON.',502);
 const reader=response.body?.getReader();if(!reader)fail('invalid_medusa_response','Missing body.',502);
 const chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>262144)fail('response_too_large','Medusa response exceeds bound.',502);chunks.push(value);}}
 finally{await reader.cancel().catch(()=>{});}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
}
export function createStrictBookstoreMedusaAdapter({baseUrl,publishableApiKey,regionId,salesChannelId,isolatedFixture=false,isolatedFixturePort=9001,fetchImpl=fetch}){
 const loop=isolatedFixture===true&&Number.isInteger(isolatedFixturePort)&&isolatedFixturePort>=1024&&isolatedFixturePort<=65535&&
   baseUrl==='http://127.0.0.1:'+isolatedFixturePort;
 const origin=validateMedusaBaseUrl(baseUrl,{allowLoopback:loop});
 if(isolatedFixture&&!loop)fail('invalid_config','Synthetic fixture permission is loopback-only.',503);
 if(!isValidId(regionId)||!isValidId(salesChannelId)||typeof publishableApiKey!=='string'||!publishableApiKey.trim())fail('invalid_config','Explicit bookstore key, region and sales channel required.',503);
 async function get(path){return bounded(await fetchImpl(origin+path,{method:'GET',headers:{Accept:'application/json','x-publishable-api-key':publishableApiKey},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)}));}
 return {async fetchAndNormalizeEdition(input){
  const {medusaProductId,medusaVariantId,expectedBookId,expectedEditionId,expectedProjectId,expectedFormat,expectedIsbn13}=input;
  if(!/^prod_[A-Za-z0-9_-]+$/.test(medusaProductId)||!/^variant_[A-Za-z0-9_-]+$/.test(medusaVariantId)||
    ![expectedBookId,expectedEditionId,expectedProjectId].every(isValidId)||!isValidIsbn13(expectedIsbn13))fail('invalid_mapping','Invalid catalogue mapping.');
  const regions=await get('/store/regions?limit=100');
  if(!Array.isArray(regions.regions)||!regions.regions.some(x=>x.id===regionId&&x.currency_code==='inr'))fail('invalid_region','Configured region is not an INR store region.',503);
  // Channel-scoped publishable key is necessary; the explicit filter is defense in depth.
  const q=new URLSearchParams({region_id:regionId,fields:'*variants.calculated_price,+metadata,+variants.metadata,+variants.sku,+variants.manage_inventory,+variants.allow_backorder,+variants.inventory_quantity',id:medusaProductId,limit:'2'});
  q.append('sales_channel_id[]',salesChannelId);
  const response=await get('/store/products?'+q);
  const products=response.products;
  if(!Array.isArray(products)||products.length!==1||products[0].id!==medusaProductId)fail('product_scope_mismatch','Product is not uniquely visible in the configured bookstore channel.',404);
  const product=products[0],variants=Array.isArray(product.variants)?product.variants.filter(v=>v.id===medusaVariantId):[];
  if(variants.length!==1)fail('variant_scope_mismatch','Variant is not unique on the bookstore product.');
  const variant=variants[0];
  if(product.metadata?.product_class!=='bookstore_edition'||product.metadata?.book_id!==expectedBookId||product.metadata?.project_id!==expectedProjectId||
    variant.metadata?.edition_id!==expectedEditionId||variant.metadata?.format!==expectedFormat||normalizeIsbn13(variant.metadata?.isbn13)!==normalizeIsbn13(expectedIsbn13))
    fail('product_mapping_mismatch','Explicit bookstore classification and editorial IDs must match.');
  if(!isolatedFixture&&isStaticDemoRecord({id:product.id,handle:product.handle,metadata:product.metadata}))fail('static_demo_rejected','Synthetic records cannot be published.');
  if(product.status!==undefined&&product.status!=='published')fail('unpublished_product','Product is not published.');
  const calc=variant.calculated_price;
  if(calc?.currency_code!=='inr'||minor(calc.calculated_amount)===null)fail('missing_inr_price','Verified regional INR calculated price required.');
  const result=normalizeMedusaEditionVariant(product,variant,{...input,allowSyntheticRecords:isolatedFixture,amountIsMajorUnits:true});
  result.priceMinor=minor(calc.calculated_amount);
  result.mrpMinor=minor(calc.original_amount)??result.priceMinor;
  if(result.mrpMinor<result.priceMinor)result.mrpMinor=result.priceMinor;
  // Unknown physical stock must never imply stock on hand. Digital delivery is later.
  if(expectedFormat!=='ebook'&&(!Number.isSafeInteger(variant.inventory_quantity)||variant.inventory_quantity<0)){
    result.manageInventory=true;result.allowBackorder=false;result.inventoryQuantity=0;
  }
  return result;
 }};
}
