import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createPublishingHttpServer} from '../publishing-requests/runtime.mjs';

for(const enabled of [true,false])test('staging health routes enabled='+enabled,async t=>{
  const server=createPublishingHttpServer({stagingHealthEndpoint:enabled,db:{},auth:{},
    strictOrigins:true,allowedOrigins:['https://staging.example.org']});
  server.listen(0,'127.0.0.1');
  t.after(()=>{server.closeAllConnections();server.close();});
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  for(const path of ['/healthz','/api/v1/staging/health']){
    const response=await fetch(base+path);
    if(enabled){
      assert.equal(response.status,200);
      assert.deepEqual(await response.json(),{status:'ok',environment:'staging'});
    }else assert.notEqual(response.status,200);
    assert.equal((await fetch(base+path,{headers:{Origin:'https://astralink.in'}})).status,403);
    assert.notEqual((await fetch(base+path,{method:'POST'})).status,200);
  }
});
