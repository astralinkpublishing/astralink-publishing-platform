import test from 'node:test';
import assert from 'node:assert/strict';
import {createCommercialRoutes} from '../server/commercial/apiHandler.mjs';

const routes = createCommercialRoutes({db:{},auth:{}});
async function invoke(method:string,resource:string) {
  const url = new URL('https://example.test/api/v1/publishing-projects/book-one/commercial/'+resource);
  const responses: number[] = [];
  const handled = await routes({method,headers:{}},url,(status:number)=>responses.push(status));
  return {handled,responses};
}
test('old order, pricing and fulfilment requests are retired before database access', async()=>{
  for (const [method,path] of [['GET','catalog'],['PATCH','pricing'],['GET','orders?limit=10'],['POST','orders'],['PATCH','orders/order-one']]) {
    assert.deepEqual(await invoke(method,path),{handled:true,responses:[410]});
  }
});
test('project finance routes still require authentication',async()=>{
  for (const path of ['signed-terms','payments','schedule']) {
    assert.deepEqual(await invoke('GET',path),{handled:true,responses:[401]});
  }
  assert.deepEqual(await invoke('GET','other'),{handled:false,responses:[]});
});
