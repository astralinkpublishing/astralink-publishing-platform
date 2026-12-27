import express from 'express';
import {once} from 'node:events';
import {it,expect} from 'vitest';
import {authorApi} from '../../server/author-api';


it.each([false,true])('isolates published statements and gates manual settlements (staff workspace %s)',async staffWorkspace=>{
  const docs=new Map<string,unknown>();
  docs.set('admins/staff',{role:'admin',active:true});
  for(const uid of ['one','two']){
    const authorId='author-'+uid;
    docs.set('crm_authors/'+authorId,{name:uid});
    docs.set('author_identity_mappings/'+authorId,{firebaseUidVerified:true,firebaseUid:uid});
    docs.set('author_accounts/'+uid,{authorId,firebaseUid:uid,status:'active',roles:['author'],authorizedProjectIds:[],authorWorkspaceEligible:true});
    docs.set('author_uid_links/'+uid,{authorId,status:'active'});
  }
  const snap=(path:string)=>({exists:docs.has(path),data:()=>docs.get(path)});
  const native={
    collection:(collection:string)=>{
      const filters=new Map<string,string>();
      const query={
        where:(key:string,_op:string,value:string)=>{filters.set(key,value);return query;},
        orderBy:()=>query,limit:()=>query,
        get:async()=>({docs:[...docs].filter(([path,data])=>path.startsWith(collection+'/') &&
          [...filters].every(([key,value])=>(data as Record<string,unknown>)[key]===value)).map(([path])=>snap(path))}),
      };
      return query;
    },
    doc:(path:string)=>({path,get:async()=>snap(path)}),
    runTransaction:async(fn:Function)=>fn({
      get:async(ref:{path:string})=>snap(ref.path),
      create:(ref:{path:string},value:unknown)=>docs.set(ref.path,value),
      set:(ref:{path:string},value:unknown,options?:{merge:boolean})=>
        docs.set(ref.path,options?.merge?Object.assign({},docs.get(ref.path),value):value),
    }),
  };
  const project='demo-intake';
  const auth={verifyIdToken:async(token:string)=>({
    uid:token,email:'writer@example.test',email_verified:token!=='unverified',suspended:token==='suspended',
    aud:project,iss:'https://securetoken.google.com/'+project,exp:Math.floor(Date.now()/1000)+(token==='expired'?-600:600),
  })};
  const app=express();
  app.use(express.json(),authorApi(native as never,auth as never,project,undefined,false,undefined,staffWorkspace));
  const server=app.listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const address=server.address();
    if(!address||typeof address==='string')throw Error('Missing listener');
    const call=(token:string,path:string,body?:unknown)=>fetch('http://127.0.0.1:'+address.port+'/api/v1/'+path,{
      method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json','idempotency-key':'manual-book-test-01'},
      body:JSON.stringify(body)});
    const workspace=async(uid:string)=>(await call(uid,'author-portal/workspace')).json();
    const input={authorId:'author-one',title:'My first book',plan:'Orbit',target:'',manualPublication:{language:'Hindi',format:'both'}};
    expect((await call('one','publishing-projects',input)).status).toBe(403);
    const saved=await call('staff','publishing-projects',input);
    const book=await saved.json();
    expect(saved.status,JSON.stringify(book)).toBe(201);
    expect((await (await call('staff','publishing-projects',input)).json()).id).toBe(book.id);
    expect((await workspace('one')).projects).toMatchObject([{id:book.id,title:input.title,manualPublication:true,editions:[{format:'paperback'},{format:'ebook'}]}]);
    expect((await workspace('two')).projects).toEqual([]);
    const path='authors/author-one/royalties';
    const statement={action:'create',expected:[],input:{projectId:book.id,editionId:book.editions[0].id,period:'2026-11',channel:'Other',
      reportRef:'Test report',paperbackQty:10,paperbackRate:2500,ebookQty:4,ebookRate:1250,
      reviewed:true,publishToAuthor:false,proposedId:'DEMO-ROY-001',notes:'Staff only'}};
    expect((await call('one',path,statement)).status).toBe(403);
    const created=await call('staff',path,statement);
    const patch=await created.json();
    expect(created.status,JSON.stringify(patch)).toBe(200);
    const {id,amount,status,revision}=patch.statements[0];
    expect(amount).toBe(30000);
    expect((await workspace('one')).royalties).toEqual([]);
    expect((await call('staff',path,statement)).ok).toBe(false);
    const publish={action:'publish',expected:[{id,amount,status,revision}],input:{}};
    expect((await call('staff',path,publish)).status).toBe(200);
    const history=(await workspace('one')).royalties;
    expect(history).toMatchObject([{amount:30000,units:14,status:'Pending',publishedToAuthor:true}]);
    expect(history[0]).not.toHaveProperty('notes');
    expect((await workspace('two')).royalties).toEqual([]);
    expect((await call('staff',path,{action:'auto-pay'})).status).toBe(404);
    if(!staffWorkspace){
      for(const action of ['process','settle','batch','reverse'])
        expect((await call('staff',path,{action})).status).toBe(404);
      return;
    }
    const version=()=>{
      const {revision,status,amount}=docs.get('royalty_statements/'+id) as {revision:number;status:string;amount:number};
      return [{id,revision,status,amount}];
    };
    const edit={action:'edit',expected:version(),input:{...statement.input,paperbackQty:11,reason:'Corrected sales count'}};
    const corrected=await call('staff',path,edit);
    expect(corrected.status,await corrected.text()).toBe(200);
    expect((await call('staff',path,edit)).status).toBe(409);
    expect(docs.get('royalty_statements/'+id)).toMatchObject({
      amount:32500,auditTrail:expect.arrayContaining([expect.objectContaining({note:edit.input.reason})]),
    });
    const inputPayment={confirmed:true,reference:'TEST-123456',paymentDate:'2026-11-30'};
    expect((await workspace('one')).royalties).toEqual([]);
    const hidden=await call('staff',path,{action:'settle',expected:version(),input:inputPayment});
    expect(await hidden.json()).toMatchObject({code:'STATEMENT_NOT_SHARED'});
    expect((await call('staff',path,{...publish,expected:version()})).status).toBe(200);
    expect((await call('staff',path,{action:'process',expected:version(),input:{}})).status).toBe(200);
    expect((await workspace('one')).royalties).toMatchObject([{status:'Processing',amount:32500}]);
    const settle={action:'settle',expected:version(),input:inputPayment};
    for(const token of ['one','two'])expect((await call(token,path,settle)).status).toBe(403);
    expect((await call('expired',path,settle)).status).toBe(401);
    expect(await (await call('staff',path,settle)).json()).toMatchObject({code:'PAYOUT_REVIEW_REQUIRED'});
    const verify='authors/author-one/bank-verification';
    const decision={decision:'verify'};
    expect((await call('one',verify,decision)).status).toBe(403);
    expect((await call('staff',verify,decision)).status).toBe(400);
    const profile={name:'one',bankDetails:{upiId:'fixture@example'}};
    docs.set('crm_authors/author-one',profile);
    const verified=await call('staff',verify,decision);
    expect(verified.status,await verified.text()).toBe(200);
    expect(docs.get('crm_authors/author-one')).toMatchObject({...profile,bankVerificationStatus:'verified'});
    const paid=await call('staff',path,settle);
    expect(paid.status,await paid.text()).toBe(200);
    expect((await call('staff',path,settle)).status).toBe(409);
    expect([...docs.keys()].filter(key=>key.startsWith('royalty_settlements/'))).toHaveLength(1);
    const [row]=(await workspace('one')).royalties;
    expect(row).toMatchObject({amount:32500,status:'Paid',paymentDate:inputPayment.paymentDate,utrReference:inputPayment.reference});
    for(const field of ['auditTrail','bankDetails','notes','reportRef'])expect(row).not.toHaveProperty(field);
    expect((await workspace('two')).royalties).toEqual([]);
    const reverse={action:'reverse',expected:version(),input:{reason:'Incorrect test reference'}};
    expect((await call('one',path,reverse)).status).toBe(403);
    expect((await call('staff',path,reverse)).status).toBe(200);
    expect((await call('staff',path,reverse)).status).toBe(409);
    const [pending]=(await workspace('one')).royalties;
    expect(pending.status).toBe('Pending');
    expect(pending).not.toHaveProperty('utrReference');
    expect(pending).not.toHaveProperty('paymentDate');
    expect((await call('staff',path,{...settle,expected:version()})).ok).toBe(false);
  }finally{server.close();}
});
