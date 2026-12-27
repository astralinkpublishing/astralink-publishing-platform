import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createReadClient} from '../src/integration/ppmsReadClient.ts';
const cfg={enabled:true,origin:'http://127.0.0.1:8788',role:'author' as const,token:async()=>'SYNTHETIC-TOKEN'};
const cap={files:true,publisher:false,operations:true,transfers:false,catalogue:false};
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
test('disabled, remote and malformed origins never request token or network',async()=>{
 let calls=0;const request:typeof fetch=async()=>{calls++;return response(cap)};
 for(const config of [{...cfg,enabled:false},{...cfg,origin:'https://astralink.in'},{...cfg,origin:'http://127.0.0.1:8788/path'},{...cfg,origin:'http://127.0.0.1:8788@evil.test'}]){
  const c=createReadClient({...config,token:async()=>{calls++;return 'demo'}},request);assert.equal((await c.directory()).kind,'disabled');
 }assert.equal(calls,0);
});
test('role, auth and error boundaries fail closed without fake empty records',async()=>{
 let calls=0;const request:typeof fetch=async()=>{calls++;return response({...cap,publisher:true})};
 assert.equal((await createReadClient(cfg,request).directory()).kind,'denied');assert.equal(calls,1);
 assert.equal((await createReadClient({...cfg,token:async()=>null},request).directory()).kind,'denied');assert.equal(calls,1);
 assert.equal((await createReadClient(cfg,async()=>response({},503)).directory()).kind,'unavailable');
 assert.equal((await createReadClient(cfg,async()=>response({files:true})).directory()).kind,'invalid_response');
});
test('read-only allowlist, verified role preflight, bounded pages and safe projection',async()=>{
 const seen:string[]=[];const request:typeof fetch=async(url,init)=>{seen.push(String(url));assert.equal(init?.redirect,'error');assert.equal(init?.credentials,'omit');assert.equal(new Headers(init?.headers).get('authorization'),'Bearer SYNTHETIC-TOKEN');
 if(String(url).endsWith('/capabilities'))return response(cap);
 assert.deepEqual(JSON.parse(String(init?.body)),{limit:25,cursor:'next'});
 return response({rows:[{id:'P1',bookTitle:'Demo',authorName:'Sample',state:'active',stage:'initiated',planName:'Demo',targetDate:null,coordinatorName:'Private fixture'}],nextCursor:'next2'});
 };
 const r=await createReadClient(cfg,request).directory('next');assert.equal(r.kind,'available');if(r.kind==='available'){assert.equal(r.data.nextCursor,'next2');assert.equal('coordinatorName' in r.data.rows[0],false)}
 assert.equal(seen.length,2);assert.ok(seen.every(u=>u.startsWith(cfg.origin+'/.netlify/functions/projects/')));
});

test('one token per directory call; oversized streaming response rejected',async()=>{
 let tokens=0;const request:typeof fetch=async(url,init)=>{assert.equal(new Headers(init?.headers).get('authorization'),'Bearer TOKEN-1');if(String(url).endsWith('/capabilities'))return response(cap);return new Response(new ReadableStream({start(c){c.enqueue(new Uint8Array(200000));c.enqueue(new Uint8Array(100000));c.close()}}),{headers:{'Content-Type':'application/json'}})};
 const r=await createReadClient({...cfg,token:async()=>'TOKEN-'+(++tokens)},request).directory();assert.equal(tokens,1);assert.equal(r.kind,'invalid_response');
});
