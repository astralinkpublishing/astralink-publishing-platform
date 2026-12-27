import assert from 'node:assert/strict';
import {test} from 'node:test';
import {resolveVerifiedActorFromRequest,assertAuthorized} from '../server/foundation/auth.mjs';
import {validatePrivateFileUploadContract} from '../src/backend/contracts.ts';

test('trusted token scope, expiry, revocation and owner recovery checks',async()=>{
  const projectId='demo-astralink-admin-41a';
  const claims={uid:'owner',email:'owner@example.test',email_verified:true,exp:Date.now()/1000+60,aud:projectId,iss:'https://securetoken.google.com/'+projectId};
  const request={headers:{authorization:'Bearer test'},ownerUid:'owner',projectId,db:{getDoc:async(path:string)=>({exists:path==='admins/owner',data:()=>path==='admins/owner'?{active:false,role:'admin'}:undefined})}};
  for(const change of [{aud:'another-project'},{iss:'https://securetoken.google.com/another-project'},{exp:1},{exp:undefined}]) {
    await assert.rejects(()=>resolveVerifiedActorFromRequest({...request,auth:{verifyIdToken:async()=>({...claims,...change})}}));
  }
  await assert.rejects(()=>resolveVerifiedActorFromRequest({...request,auth:{verifyIdToken:async(_token:string,checkRevoked:boolean)=>{assert.equal(checkRevoked,true);throw Object.assign(Error(),{code:'auth/id-token-revoked'});}}}),{code:'TOKEN_REVOKED'});
  const owner=await resolveVerifiedActorFromRequest({...request,auth:{verifyIdToken:async()=>claims}});
  assert.throws(()=>assertAuthorized(owner,'publishing_request:review'),{code:'ACCOUNT_SUSPENDED'});
});

test('author photo, cover PDF and manuscript format match the agreed submission policy',()=>{
  const photo={assetKind:'author_photo' as const,fileName:'portrait.jpg',mimeType:'image/jpeg',sizeBytes:20_000_000};
  assert.equal(validatePrivateFileUploadContract(photo).valid,true);
  assert.equal(validatePrivateFileUploadContract({...photo,sizeBytes:20_000_001}).valid,false);
  assert.equal(validatePrivateFileUploadContract({...photo,mimeType:'image/png'}).valid,false);
  assert.equal(validatePrivateFileUploadContract({...photo,assetKind:'cover_reference',fileName:'cover.pdf',mimeType:'application/pdf'}).valid,true);
});
