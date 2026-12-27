import {AsyncLocalStorage} from 'node:async_hooks';
import {project,sandboxAuth} from './shared-sandbox.mjs';

// Staging only. Verify the signed token first. Then recheck its own account
// with the end-user API, including the same auth_time boundary as Admin SDK.
export function stagingSelfAuth(admin,env,send=fetch){
  const key=env.ASTRALINK_STAGING_WEB_KEY;
  const ids=env.ASTRALINK_SANDBOX_UIDS?.split(',')??[];
  if(env.ASTRALINK_BACKEND_MODE!=='staging'||env.GOOGLE_CLOUD_PROJECT!==project||
     env.ASTRALINK_DATABASE_ID!=='astralink-sandbox'||env.ALLOW_LIVE_PAYMENTS!=='false'||
     !/^AIza[\w-]{35}$/.test(key)||ids.length!==2||
     !ids.some(x=>/^astralink09_staff_[a-f0-9]{16}$/.test(x))||
     !ids.some(x=>/^astralink09_author_[a-f0-9]{16}$/.test(x)&&x===env.RAZORPAY_TEST_AUTHOR_UID))
    throw Error('Invalid staging identity configuration.');
  const scope=new AsyncLocalStorage();
  function deny(code='auth/invalid-id-token'){
    throw Object.assign(Error('Session verification failed.'),{code});
  }
  const auth=sandboxAuth({
    async verifyIdToken(token){
      const current=scope.getStore();
      if(!current)deny();
      delete current.user;
      const claims=await admin.verifyIdToken(token,false);
      const uid=claims.uid;
      if(!ids.includes(uid)||claims.sub!==uid||claims.aud!==project||
         claims.iss!=='https://securetoken.google.com/'+project||claims.firebase?.tenant||
         claims.email!==uid+'@example.invalid'||claims.email_verified!==true||
         !Number.isSafeInteger(claims.auth_time)||claims.auth_time<=0||
         !Number.isSafeInteger(claims.iat)||claims.auth_time>claims.iat||claims.iat>Math.floor(Date.now()/1000)+60)deny();
      let response,data;
      try{
        response=await send('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+key,{
          method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
          headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token})});
        data=await response.json();
      }catch{deny('auth/insufficient-permission');}
      if(response.status===400||response.status===401)deny();
      if(!response.ok)deny('auth/insufficient-permission');
      const user=data?.users?.length===1?data.users[0]:null;
      if(!user||user.localId!==uid||user.email!==claims.email||user.emailVerified!==true||
         (user.disabled!==undefined&&user.disabled!==false)||user.tenantId||
         !/^[1-9][0-9]{0,11}$/.test(user.validSince))deny();
      if(claims.auth_time<Number(user.validSince))deny('auth/id-token-revoked');
      current.user=Object.freeze({uid,email:user.email,emailVerified:true,disabled:false});
      return claims;
    },
    async getUser(uid){
      const user=scope.getStore()?.user;
      if(!user||uid!==user.uid)deny();
      return user;
    }
  },env);
  return {auth,runInIdentityScope:fn=>scope.run({},fn)};
}
