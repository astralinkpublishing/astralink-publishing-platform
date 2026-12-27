import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {commerceOrigin as origin} from './isolated-commerce-origin.mjs';
const seed=readFileSync('/tmp/m02-review-seed.log','utf8').replace(/\x1b\[[0-9;]*m/g,'');
const key=seed.match(/MEDUSA_PUBLISHABLE_KEY=(\S+)/)?.[1];
const region=seed.match(/MEDUSA_REGION_ID=(\S+)/)?.[1];
assert.ok(key&&region,'Disposable seed must provide a publishable key and region');
const internal='m02_local_fixture_not_a_production_secret_123456';
let count=0;
async function call(path,{method='GET',body,token}={}){
 const res=await fetch(origin+path,{method,redirect:'error',headers:{'x-publishable-api-key':key,'Accept':'application/json',...(body?{'Content-Type':'application/json'}:{}),...(token?{'x-astralink-commerce-token':token}:{})},...(body?{body:JSON.stringify(body)}:{})});
 return {status:res.status,data:await res.json().catch(()=>null)};
}
async function blocked(path,options={}){
 const res=await call(path,options);
 assert.equal(res.status,403,path+' expected denial; got '+JSON.stringify(res.data));
 assert.equal(res.data?.code,'internal_commerce_required',path);
 count++;
}
const regions=await call('/store/regions');assert.equal(regions.status,200);count++;
for(const token of [undefined,'incorrect_fixture_token_0000000000000000']){
 await blocked('/store/carts',{method:'POST',body:{region_id:region},token});
 await blocked('/store/payment-collections',{method:'POST',body:{cart_id:'cart_invalid'},token});
}
const created=await call('/store/carts',{method:'POST',body:{region_id:region},token:internal});
assert.ok([200,201].includes(created.status),JSON.stringify(created.data));
const cartId=created.data?.cart?.id;assert.ok(cartId);count++;
const path='/store/carts/'+encodeURIComponent(cartId);
await blocked(path);
await blocked(path,{method:'POST',body:{metadata:{owner_uid:'forged'}}});
await blocked(path+'/line-items',{method:'POST',body:{variant_id:'variant_invalid',quantity:1}});
await blocked(path+'/complete',{method:'POST',body:{}});
await blocked('/store/payment-collections/pay_col_invalid/payment-sessions',{method:'POST',body:{provider_id:'pp_system_default'}});
const read=await call(path,{token:internal});assert.equal(read.status,200);assert.equal(read.data?.cart?.id,cartId);count++;
console.log('M02 actual Medusa HTTP boundary checks passed: '+count);
