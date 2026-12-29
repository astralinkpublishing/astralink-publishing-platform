import express from 'express';
import {once} from 'node:events';
import {it,expect} from 'vitest';
import {authorFiles} from '../../server/author-files';

it('limits uploads to assigned authors and sends a private manuscript to review',async()=>{
  const project='demo-intake';
  const docs=new Map<string,unknown>([
    ['author_accounts/writer',{firebaseUid:'writer',authorId:'author1',status:'active',authorWorkspaceEligible:true,roles:['author'],authorizedProjectIds:['book']}],
    ['author_uid_links/writer',{authorId:'author1',status:'active'}],
    ['projects/book',{state:'active',authorId:'author1',bookId:'title',staffUids:['editor']}],
    ['admins/staff',{active:true,role:'admin'}],
    ['admins/editor',{active:true,role:'editorial'}],
    ['admins/unassigned',{active:true,role:'editorial'}],
    ['project_payment_plans/book',{projectId:'book',authorId:'author1',agreementId:'A',agreementRevision:'a'.repeat(64),agreedTotalPaise:250000,paidPaise:0}],
    ['ppms_trusted_completion_evidence/book',{contract:{id:'A',projectId:'book',authorId:'author1',bookId:'title',executed:true,
      executedAt:'2026-01-01T00:00:00Z',revision:'a'.repeat(64),currency:'INR',amountMinor:250000}}],
  ]);
  const snap=(path:string)=>({exists:docs.has(path),data:()=>docs.get(path)});
  const native={
    collection:(name:string)=>{
      const filters=new Map<string,string>();
      const query={
        where:(k:string,_op:string,v:string)=>{filters.set(k,v);return query;},
        orderBy:()=>query,limit:()=>query,
        get:async()=>({docs:[...docs].filter(([path,data])=>path.startsWith(name+'/') &&
          [...filters].every(([k,v])=>(data as Record<string,unknown>)[k]===v)).map(([path])=>snap(path))}),
      };
      return query;
    },
    doc:(path:string)=>({path,get:async()=>snap(path)}),
    runTransaction:async(fn:Function)=>fn({
      get:async(ref:{path:string})=>snap(ref.path),
      create:(ref:{path:string},value:unknown)=>docs.set(ref.path,value),
      set:(ref:{path:string},value:unknown)=>docs.set(ref.path,value),
    }),
  };
  const auth={verifyIdToken:async(token:string)=>({uid:token==='demo'?'writer':token,email:'writer@example.test',email_verified:true,
    aud:project,iss:'https://securetoken.google.com/'+project,exp:Math.floor(Date.now()/1000)+600})};
  const saved=new Map<string,Buffer>();
  const storage={putImmutable:async(key:string,bytes:Buffer)=>{saved.set(key,bytes);return '1';},get:async(key:string)=>saved.get(key)};
  const app=express();
  app.use(authorFiles(native as never,auth as never,project,storage as never,true));
  const server=app.listen(0,'127.0.0.1');
  try {
    await once(server,'listening');
    const address=server.address();
    if(!address||typeof address==='string')throw Error('Missing listener');
    const url='http://127.0.0.1:'+address.port+'/api/v1/publishing-projects/';
    const post=(path:string,data:object)=>fetch(url+path,{method:'POST',headers:{
      Authorization:'Bearer demo','Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(data)});
    const fixture='TEST-722c4164a278707547d909088276';
    const isbn=(book:string,token='staff',action='mark_not_required',editionId='paper')=>
      fetch(url+book+'/production/isbn',{method:'POST',headers:{Authorization:'Bearer '+token,
        'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},body:JSON.stringify({action,editionId})});
    const testProject={state:'active',authorId:'author1',editions:[{id:'paper'},{id:'digital'}],
      plan:{source:'zero_due_test_settlement',planId:'infinity'},testEnvironmentOnly:true,
      excludeFromCommercialReporting:true,isInternalTestRecord:true,financeAgreementId:'agreement',zeroDueTestSettlementId:'test'};
    docs.set('projects/'+fixture,testProject);
    docs.set('projects/another',testProject);
    expect((await isbn('book')).status).toBe(403);
    expect((await isbn('another')).status).toBe(403);
    expect((await isbn(fixture,'demo')).status).toBe(403);
    expect((await isbn(fixture,'editor')).status).toBe(403);
    expect((await isbn(fixture,'staff','record_received')).status).toBe(403);
    expect((await isbn(fixture)).status).toBe(403);
    docs.set('zero_due_test_settlements/test',{projectId:fixture,authorId:'author1',agreementId:'agreement',
      amountPaise:0,paymentEnvironment:'internal_test',gatewayCalled:false});
    const savedEdition=await isbn(fixture);
    expect(savedEdition.status).toBe(200);
    expect((await savedEdition.json()).isbnByEdition).toMatchObject({
      paper:{status:'not_required'},digital:{status:'not_applied'}});
    expect((await isbn(fixture)).ok).toBe(false);
    expect((await isbn(fixture,'staff','mark_not_required','digital')).status).toBe(200);
    const bytes='A short test manuscript.';
    const file={category:'manuscript',name:'chapter.txt',size:bytes.length};
    expect((await fetch(url+'book/files')).status).toBe(401);
    expect((await post('other/files',file)).status).toBe(403);
    expect((await post('book/files',{...file,size:20000001})).status).toBe(413);
    const reserved=await post('book/files',file);
    const record=await reserved.json();
    expect(reserved.status,JSON.stringify(record)).toBe(201);
    const uploaded=await fetch(url+'book/files/'+record.id+'/content',{method:'PUT',
      headers:{Authorization:'Bearer demo','Content-Type':'application/octet-stream'},body:bytes});
    expect((await uploaded.json()).status).toBe('quarantined');
    expect(saved.get('private/publishing/author1/book/'+record.id)?.toString()).toBe(bytes);
    const review=await post('book/submissions/manuscript',{fileId:record.id});
    const submission=await review.json();
    expect(submission.workflowStatus).toBe('pending_review');
    expect((await fetch(url+'book/files/'+record.id+'/review',{method:'PATCH'})).status).toBe(404);
    const request=(token:string,path:string,method='GET',body?:string,grant?:string)=>fetch(url+'book/files'+path,{
      method,headers:{Authorization:'Bearer '+token,'Content-Type':method==='PUT'?'application/octet-stream':'application/json',
        'Idempotency-Key':crypto.randomUUID(),...(grant?{'X-Download-Grant':grant}:{})},body});
    const share=JSON.stringify({expectedRevision:2,status:'approved',shareInvoiceWithAuthor:true});
    expect((await request('staff','/'+record.id+'/review','PATCH',share)).status).toBe(403);
    const reviewPath=url+'book/submissions/manuscript/';
    const changeStatus=(token:string,status:string,expectedRevision:number,id=submission.id)=>fetch(reviewPath+id,{
      method:'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},
      body:JSON.stringify({status,expectedRevision,authorFeedback:status==='corrections_requested'?'Revise chapter one':undefined})});
    expect((await changeStatus('demo','under_review',submission.revision)).status).toBe(403);
    expect((await changeStatus('unassigned','under_review',submission.revision)).status).toBe(403);
    expect((await request('editor','?category=manuscript')).status).toBe(200);
    const started=await changeStatus('editor','under_review',submission.revision);
    const inReview=await started.json();
    expect(inReview.workflowStatus,JSON.stringify(inReview)).toBe('under_review');
    const approveFile=(token:string)=>request(token,'/'+record.id+'/review','PATCH',
      JSON.stringify({expectedRevision:2,status:'approved'}));
    expect((await approveFile('demo')).status).toBe(403);
    expect((await approveFile('editor')).status).toBe(200);
    expect((await changeStatus('editor','approved',submission.revision)).status).toBe(409);
    const returned=await (await changeStatus('editor','corrections_requested',inReview.revision)).json();
    expect(returned.workflowStatus).toBe('corrections_requested');
    const replacement=await (await post('book/files',{...file,name:'revised.txt'})).json();
    const content=await request('demo','/'+replacement.id+'/content','PUT',bytes.replace('short','fresh'));
    const updated=await content.json();
    const retry={fileId:replacement.id,previousVersionId:submission.id,expectedRevision:returned.revision};
    const submitAgain=(body:object)=>post('book/submissions/manuscript',body);
    expect((await submitAgain({...retry,expectedRevision:inReview.revision})).status).toBe(409);
    const second=await (await submitAgain(retry)).json();
    expect(second).toMatchObject({workflowStatus:'resubmitted',versionNumber:2});
    expect((await submitAgain(retry)).status).toBe(409);
    const reviewing=await (await changeStatus('editor','under_review',second.revision,second.id)).json();
    const checked=await request('editor','/'+replacement.id+'/review','PATCH',
      JSON.stringify({expectedRevision:updated.revision,status:'approved'}));
    expect(checked.status,await checked.text()).toBe(200);
    const approved=await changeStatus('editor','approved',reviewing.revision,second.id);
    expect((await approved.json()).workflowStatus).toBe('approved');
    expect(docs.get('projects/book')).toMatchObject({
      finalManuscriptId:second.id, milestones:{manuscript_review:{state:'approved'}},
    });
    expect([...docs.values()]).toContainEqual(expect.objectContaining({kind:'editing',state:'pending'}));

    const readProduction=(id:string)=>fetch(url+id+'/production',{headers:{Authorization:'Bearer demo'}});
    expect((await fetch(url+'book/production')).status).toBe(401);
    expect((await readProduction('other')).status).toBe(403);
    expect((await post('book/production/publishing',{})).status).toBe(403);
    const response=await readProduction('book');
    expect(response.headers.get('cache-control')).toContain('no-store');
    const state=await response.json();
    expect(state.draftParts[0]).toMatchObject({label:'Formatted Proof',fileId:null});
    const addPart=(token:string)=>fetch(url+'book/production/draft-parts',{method:'POST',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},
      body:JSON.stringify({action:'add_part',label:'Supplement',pageRange:'22–25'})});
    expect((await addPart('demo')).status).toBe(403);
    expect((await addPart('unassigned')).status).toBe(403);
    const added=await addPart('staff');
    expect(added.status,await added.text()).toBe(200);
    expect((await (await readProduction('book')).json()).draftParts.some((p:{label:string})=>p.label==='Supplement')).toBe(true);
    const part=state.draftParts[0];
    const draft={...part,fileId:'draft1',version:2,status:'awaiting_approval',history:[
      {version:1,status:'changes_requested',feedback:'Fix heading',fileId:'old'},
      {version:0,status:'ready_to_send',fileId:'unsent'},
    ]};
    docs.set('book_production_states/book',{...state,draftParts:[draft]});
    docs.set('private_publishing_files/draft1',{id:'draft1',category:'book_draft',projectId:'book',
      authorId:'author1',status:'approved',sharedWithAuthor:true});
    const history=(await (await readProduction('book')).json()).draftParts[0].history;
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({feedback:'Fix heading'});
    expect(history[0]).not.toHaveProperty('fileId');
    const endpoint='book/production/draft-parts/'+part.id+'/decision';
    const decision={decision:'changes_requested',feedback:'Correct page 7',fileId:'draft1',version:2};
    expect((await post(endpoint,{...decision,version:1})).status).toBe(409);
    const changed=await post(endpoint,decision);
    expect(changed.status,await changed.text()).toBe(200);
    expect((await (await readProduction('book')).json()).draftParts[0]).toMatchObject({
      status:'changes_requested',feedback:decision.feedback,
    });
    const authorView=await fetch(url+'book/submissions/manuscript',{headers:{Authorization:'Bearer demo'}});
    expect((await authorView.json()).latest).toMatchObject({id:second.id,versionNumber:2,workflowStatus:'approved'});
    const correction=await (await post('book/submissions/author_correction',{correctionText:'Fix page 8'})).json();
    const reviewCorrection=(token:string)=>fetch(url+'book/submissions/author_correction/'+correction.id,{
      method:'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},
      body:JSON.stringify({status:'under_review',expectedRevision:correction.revision})});
    expect((await reviewCorrection('unassigned')).status).toBe(403);
    expect((await reviewCorrection('editor')).status).toBe(200);
    const coverPath='book/production/cover';
    expect((await post(coverPath,{action:'send_samples'})).status).toBe(403);
    docs.set('private_publishing_files/art',{id:'art',category:'cover_sample',projectId:'book',
      authorId:'author1',name:'cover.png',status:'approved',sharedWithAuthor:false,revision:1});
    const publishCover=(body:object)=>fetch(url+coverPath,{method:'POST',
      headers:{Authorization:'Bearer staff','Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},
      body:JSON.stringify(body)});
    const attached=await publishCover({action:'upload_sample',slot:'option_2',fileId:'art'});
    expect(attached.status,await attached.text()).toBe(200);
    const sent=await publishCover({action:'send_samples'});
    expect(sent.status,await sent.text()).toBe(200);
    const choice={action:'author_response',responseAction:'approve',selectedSlot:'option_2',fileId:'art',version:1};
    expect((await post(coverPath,{...choice,version:2})).status).toBe(409);
    const selected=await post(coverPath,choice);
    expect(selected.status,await selected.text()).toBe(200);
    expect((await (await readProduction('book')).json()).cover.approvedFileId).toBe('art');

    // A legacy project has an explicit proof milestone without a production snapshot.
    docs.delete('book_production_states/book');
    const book=docs.get('projects/book') as Record<string,unknown>;
    docs.set('projects/book',{...book,workflowRevision:9,milestones:{
      ...book.milestones as object,cover_design:{state:'approved'},interior_layout:{state:'approved'},
      author_proof:{state:'awaiting_author',fileId:'proof9'},
    }});
    const advance=(token:string,override:object)=>fetch(url+'book/advance',{method:'PATCH',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},
      body:JSON.stringify({milestone:'author_proof',fileId:'proof9',decision:'approved',expectedRevision:9,...override})});
    expect((await advance('staff',{})).status).toBe(403);
    expect((await advance('demo',{milestone:'editing'})).status).toBe(403);
    expect((await advance('demo',{expectedRevision:8})).status).toBe(409);
    expect((await advance('demo',{fileId:'old'})).status).toBe(409);
    const proof=await advance('demo',{decision:'changes_requested',authorFeedback:'Correct the index'});
    expect(proof.status,await proof.text()).toBe(200);
    expect(docs.get('projects/book')).toMatchObject({workflowRevision:10,milestones:{
      author_proof:{state:'changes_requested',authorFeedback:'Correct the index'},
    }});
    const pdf='%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n';
    const revised=await (await request('staff','','POST',JSON.stringify({name:'proof.pdf',category:'proof',size:pdf.length}))).json();
    const revision=await (await request('staff','/'+revised.id+'/content','PUT',pdf)).json();
    const check=await request('staff','/'+revised.id+'/review','PATCH',JSON.stringify({status:'approved',expectedRevision:revision.revision}));
    expect(check.status,await check.text()).toBe(200);
    const shared=await advance('staff',{decision:'awaiting_author',expectedRevision:10,fileId:revised.id});
    expect(shared.status,await shared.text()).toBe(200);
    expect((await advance('demo',{expectedRevision:11})).status).toBe(409);
    const accepted=await advance('demo',{expectedRevision:11,fileId:revised.id});
    expect(accepted.status,await accepted.text()).toBe(200);
    expect(docs.get('projects/book')).toMatchObject({milestones:{author_proof:{state:'approved'}}});
    const fileRow=await (await request('staff','','POST',JSON.stringify({name:'tax.pdf',category:'publishing_invoice',size:pdf.length}))).json();
    expect(fileRow.id,JSON.stringify(fileRow)).toBeTruthy();
    const path='/'+fileRow.id;
    const upload=await (await request('staff',path+'/content','PUT',pdf)).json();
    const approve=JSON.stringify({status:'approved',shareInvoiceWithAuthor:true,expectedRevision:upload.revision});
    expect((await request('demo',path+'/review','PATCH',approve)).status).toBe(403);
    expect((await request('staff',path+'/review','PATCH',approve)).status).toBe(200);
    const page=await (await request('demo','?category=publishing_invoice')).json();
    expect(page.items).toMatchObject([{name:'tax.pdf'}]);
    const {grant}=await (await request('demo',path+'/download-grant','POST','{}')).json();
    expect((await request('other',path+'/content','GET',undefined,grant)).ok).toBe(false);
    expect(await (await request('demo',path+'/content','GET',undefined,grant)).text()).toBe(pdf);
    expect(docs.get('project_payment_plans/book')).toMatchObject({paidPaise:0});
    docs.set('projects/book',{...docs.get('projects/book') as object,
      editions:[{id:'paper',format:'paperback',language:'Hindi'}]});
    const declaration=JSON.stringify({category:'isbn_allotment',name:'letter.pdf',size:pdf.length});
    expect((await request('demo','','POST',declaration)).status).toBe(403);
    expect((await request('editor','','POST',declaration)).status).toBe(403);
    expect((await isbn('book','demo','mark_applied')).status).toBe(403);
    const applied=await isbn('book','staff','mark_applied');
    expect(applied.status,await applied.text()).toBe(200);
    const letter=await (await request('staff','','POST',declaration)).json();
    const letterPath='/'+letter.id;
    const staged=await (await request('staff',letterPath+'/content','PUT',pdf)).json();
    const reviewLetter=JSON.stringify({status:'approved',expectedRevision:staged.revision});
    expect((await request('staff',letterPath+'/review','PATCH',reviewLetter)).status).toBe(200);
    expect((await request('demo',letterPath+'/download-grant','POST','{}')).ok).toBe(false);
    const receive=(isbnNumber:string,allotmentFileId=letter.id)=>fetch(url+'book/production/isbn',{
      method:'POST',headers:{Authorization:'Bearer staff','Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},
      body:JSON.stringify({action:'record_received',editionId:'paper',isbnNumber,allotmentFileId})});
    expect((await receive('9789312345670')).ok).toBe(false);
    expect((await receive('9789312345672',fileRow.id)).ok).toBe(false);
    const recorded=await receive('9789312345672');
    expect(recorded.status,await recorded.text()).toBe(200);
    expect((await isbn('book','staff','mark_applied')).ok).toBe(false);
    const isbnView=await fetch(url+'book/production',{headers:{Authorization:'Bearer demo'}});
    expect((await isbnView.json()).isbnByEdition.paper).toMatchObject({
      status:'isbn_received',isbnNumber:'978-93-12345-67-2',allotmentFileId:letter.id,allotmentFileName:'letter.pdf'});
    const ticket=await (await request('demo',letterPath+'/download-grant','POST','{}')).json();
    expect((await request('other',letterPath+'/content','GET',undefined,ticket.grant)).ok).toBe(false);
    expect(await (await request('demo',letterPath+'/content','GET',undefined,ticket.grant)).text()).toBe(pdf);
  } finally {server.close();}
});
