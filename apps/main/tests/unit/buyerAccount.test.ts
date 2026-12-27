import {describe,it,expect,afterAll} from 'vitest';
import express from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import type { Auth } from 'firebase-admin/auth';
import {createAccountRouter} from '../../server/account/router';
import {readAccountTab} from '../../src/lib/unifiedAccountRoutes';
import {randomUUID} from 'node:crypto';
import type {AddressInfo} from 'node:net';

const docs=new Map<string,Record<string,unknown>>([['admins/staff',{active:true,role:'admin'}]]);
function ref(path:string) {
  return {path, id:path.split('/')[1], get:async()=>({exists:docs.has(path),data:()=>docs.get(path),get:(k:string)=>docs.get(path)?.[k]})};
}
const db={
  collection:(name:string)=>{
    let owner:string|undefined;
    const query={
      doc:(id:string)=>ref(name+'/'+id),
      where:(_key:string,_op:string,value:string)=>{owner=value;return query;},
      orderBy:()=>query,limit:()=>query,
      get:async()=>{
        const rows=[...docs.entries()].filter(([k,d])=>k.startsWith(name+'/')&&(!owner||d.owner===owner));
        return {size:rows.length,docs:rows.map(([k,d])=>({id:k.split('/')[1],data:()=>d}))};
      },
    };
    return query;
  },
  runTransaction:async(fn:(tx:unknown)=>unknown)=>fn({
    get:(r:ReturnType<typeof ref>)=>r.get(),
    set:(r:ReturnType<typeof ref>,value:Record<string,unknown>)=>docs.set(r.path,value),
  }),
} as unknown as Firestore;
const auth={verifyIdToken:async (uid:string,check:boolean)=>{
  if(!check||uid==='invalid')throw Error();
  return {uid,email_verified:true};
}} as unknown as Auth;
const app=express();
app.use(createAccountRouter(auth,db));
const server=app.listen(0,'127.0.0.1');
afterAll(()=>{server.close();});
async function call(path:string,uid:string,body?:object){
  if(!server.listening)await new Promise<void>(resolve=>server.once('listening',resolve));
  return fetch('http://127.0.0.1:'+(server.address() as AddressInfo).port+path,{
    method:body?'POST':'GET',headers:{Authorization:'Bearer '+uid,'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,
  });
}
describe('retired checkout and historical support',()=>{
  it('sends discontinued account links to the author dashboard',()=>{
    for (const tab of ['bag','orders','wishlist','support'])
      expect(readAccountTab('?accountTab='+tab)).toBe('overview');
  });
  it('rejects old shopping sync without touching any records',async()=>{
    const before=[...docs.entries()];
    expect((await call('/shopping','invalid',{})).status).toBe(401);
    expect((await call('/shopping','alice',{current:{bag:[],wishlist:[]}})).status).toBe(410);
    expect([...docs.entries()]).toEqual(before);
  });
  it('keeps buyer conversations private, allows staff replies and blocks duplicate submissions',async()=>{
    const request={requestId:randomUUID(),subject:'Book order',text:'When will it ship?'};
    const {id}=await (await call('/tickets','alice',request)).json();
    expect(id).toBeTruthy();
    expect((await (await call('/tickets','alice',request)).json()).id).toBe(id);
    expect((await (await call('/tickets','bob')).json()).items).toHaveLength(0);
    expect((await call('/staff/tickets','alice')).status).toBe(403);
    const reply={id,requestId:randomUUID(),text:'Dispatched today'};
    expect((await call('/tickets','bob',reply)).status).toBe(404);
    expect((await call('/staff/tickets','staff',{...reply,close:true})).status).toBe(200);
    const {items}=await (await call('/tickets','alice')).json();
    expect(items).toHaveLength(1);
    expect(items[0]).not.toHaveProperty('buyerUid');
    const inbox = await (await call('/staff/tickets','staff')).json();
    expect(inbox.items[0].buyerUid).toBe('alice');
    expect(items[0].messages.map((m:{from:string})=>m.from)).toEqual(['buyer','staff']);
    expect(items[0].closed).toBe(true);
    expect((await call('/tickets','alice',{...reply,requestId:randomUUID()})).status).toBe(409);
  });
});
