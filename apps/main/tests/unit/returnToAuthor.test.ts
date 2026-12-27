import express from 'express';
import {once} from 'node:events';
import {expect,it} from 'vitest';
import {publishingSignInHref,publishingSignInReturn} from '../../src/lib/unifiedAccountRoutes';
import {redirectAuthorEntry,redirectPublishingSignIn} from '../../server/redirectAuthorEntry';
import {createEmptyProjectDetails,deriveProjectStageSummary,evaluateProjectModules,
  type ConnectedSubmissionRecord} from '../../src/features/account/authorProjectWorkspaceClient';

it('redirects entry requests on this host, retaining book selections and leaving private asset paths alone',async()=>{
  const app=express();
  app.use(redirectAuthorEntry);
  app.use((_req,res)=>{res.sendStatus(404)});
  const server=app.listen(0,'127.0.0.1');
  try {
    await once(server,'listening');
    const address=server.address();
    if(!address || typeof address==='string') throw Error('missing address');
    const get=(path:string,accept='text/html')=>fetch('http://127.0.0.1:'+address.port+path,
      {redirect:'manual',headers:{Accept:accept}});
    for(const entry of ['/author-portal','/author-portal/']){
      const res=await get(entry+'?project=book&section=projects');
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe('/account/publishing/?project=book&section=projects');
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    for(const path of ['/author-portal/assets/app.js','/author-portal/legacy','/account/publishing/']){
      expect((await get(path)).status).toBe(404);
    }
    expect((await get('/author-portal','application/json')).status).toBe(404);
  }finally{server.close()}
});

const correction:ConnectedSubmissionRecord={supportingFileIds:[],externalLinks:[],id:'v1',projectId:'book',kind:'author_correction',
  workflowStatus:'corrections_requested',submittedAt:'2026-12-01',versionNumber:1,revision:2,authorFeedback:'Page 2'};

it('counts a returned correction once and opens editing before published listings',()=>{
  const details=createEmptyProjectDetails();
  details.corrections=[correction];
  details.production={draftParts:[],cover:{},isbnByEdition:{},publishing:{publishedAt:'2026-12-02',platformLinks:{}}};
  const workspaceActions=[{id:'todo',projectId:'book',kind:correction.kind,recordId:correction.id}];
  expect(deriveProjectStageSummary({details,workspaceActions})).toMatchObject({
    nextActionTab:'editing',pendingTaskCount:1,actionRequired:true,
  });
});

it('keeps a rejected manuscript actionable without a second task badge',()=>{
  const details=createEmptyProjectDetails();
  details.manuscripts=[{...correction,kind:'manuscript',workflowStatus:'rejected'}];
  const workspaceActions=[{id:'todo',projectId:'book',kind:'manuscript',recordId:correction.id}];
  const modules=evaluateProjectModules({activated:true,hasConnectedProject:true,details,workspaceActions});
  expect(modules.find(m=>m.id==='manuscript')?.pendingCount).toBe(1);
  expect(deriveProjectStageSummary({details,workspaceActions})).toMatchObject({nextActionTab:'manuscript',pendingTaskCount:1});
});

it('loads the direct account document and keeps only a validated return in the tab',async()=>{
  const app=express();
  app.get('/account',redirectPublishingSignIn,(_req,res)=>{res.send('Account')});
  const server=app.listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const address=server.address();
    if(!address||typeof address==='string')throw Error('Missing listener');
    const origin='http://127.0.0.1:'+address.port;
    const get=(path:string)=>fetch(origin+path,{redirect:'manual',headers:{accept:'text/html'}});
    for(const path of ['/account/publishing/','/account/publishing/?section=projects&project=a%2Fb',
      '/account/publishing/?section=royalties#history','/account/publishing/?section=agreements&agreement=doc']){
      const legacy='/account?next='+encodeURIComponent(path);
      const res=await get(legacy);
      expect(res.status).toBe(302);
      expect(res.headers.get('cache-control')).toContain('no-store');
      const entry=new URL(publishingSignInHref(path,origin),origin);
      expect(res.headers.get('location')).toBe(entry.pathname+entry.hash);
      expect(entry.search).toBe('');
      expect(publishingSignInReturn(entry)).toBe(path);
      expect(publishingSignInReturn(new URL(legacy,origin))).toBe(path);
      const direct=await get(entry.pathname+entry.hash);
      expect(await direct.text()).toBe('Account');
      expect(direct.headers.get('cache-control')).toContain('no-store');
    }
    for(const query of ['?mode=signIn&next=/account/publishing/','?next=//other.invalid','?next=/admin/',
      '?next=/account/publishing/&next=/admin/','?accountTab=agreements']){
      expect((await get('/account'+query)).status).toBe(200);
    }
    expect(publishingSignInReturn(new URL('/account#publishing-return=//other.invalid',origin))).toBeNull();
    expect(publishingSignInReturn(new URL('/account#publishing-return=/account/publishing/&publishing-return=/admin/',origin))).toBeNull();
  }finally{server.close()}
});
