import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveVerifiedActorFromRequest} from '../foundation/auth.mjs';
import {sandboxAuth} from '../foundation/shared-sandbox.mjs';

for(const [error,status,code] of [
  ['auth/insufficient-permission',503,'AUTH_SERVICE_UNAVAILABLE'],
  ['auth/id-token-revoked',401,'TOKEN_REVOKED'],
  ['auth/id-token-expired',401,'TOKEN_EXPIRED'],
  ['auth/invalid-id-token',401,'INVALID_TOKEN'],
  ['outside',401,'INVALID_TOKEN'],
]){
  test('sandbox token verification fails closed for '+error,async()=>{
    let checked=false;
    const auth=sandboxAuth({async verifyIdToken(token,revoke){
      checked=revoke===true && token==='synthetic';
      if(error==='outside')return {uid:'not-allowed'};
      throw Object.assign(Error('sensitive provider details'),{code:error});
    }},{ASTRALINK_SANDBOX_UIDS:'fixture'});
    await assert.rejects(resolveVerifiedActorFromRequest({auth,headers:{authorization:'Bearer synthetic'}}),
      err=>err.status===status&&err.code===code&&!err.message.includes('sensitive'));
    assert.ok(checked);
  });
}
