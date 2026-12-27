import {BackendHttpError} from '../foundation/auth.mjs';
import {createZohoCanonicalSandboxAdapter} from './zoho-canonical-sandbox.mjs';

const unavailable=()=>new BackendHttpError(503,'ZOHO_SANDBOX_UNAVAILABLE','Zoho sandbox authentication is unavailable.');
const credential=value=>typeof value==='string'&&value.length>0&&value.length<=4096&&/^[\x21-\x7e]+$/.test(value);

export function createZohoSandboxTokenSupplier({clientId,clientSecret,refreshToken,fetcher=fetch,clock=Date.now}){
  if(![clientId,clientSecret,refreshToken].every(credential))throw unavailable();
  let cached=null;
  let pending=null;
  async function refresh(){
    const requestedAt=clock();
    const body=new URLSearchParams({
      grant_type:'refresh_token',client_id:clientId,client_secret:clientSecret,refresh_token:refreshToken,
    });
    try{
      const response=await fetcher('https://accounts.zoho.in/oauth/v2/token',{
        method:'POST',redirect:'error',credentials:'omit',cache:'no-store',
        headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},
        signal:AbortSignal.timeout(10000),body,
      });
      if(!response.ok)throw unavailable();
      const data=await response.json();
      if(data?.error||!credential(data?.access_token)||!Number.isSafeInteger(data.expires_in)||
         data.expires_in<60||data.expires_in>3600)throw unavailable();
      cached={token:data.access_token,refreshAt:requestedAt+data.expires_in*1000-30_000};
      if(cached.refreshAt<=clock())throw unavailable();
      return cached.token;
    }catch{throw unavailable();}
  }
  return async()=>{
    if(cached&&cached.refreshAt>clock())return cached.token;
    pending??=refresh().finally(()=>{pending=null;});
    return pending;
  };
}

export function createStagingZohoSandbox(config,env,{fetcher=fetch}={}){
  if(config.gatewayMode==='disabled')return null;
  if(config.environment!=='staging'||config.gatewayMode!=='staging_zoho_sandbox'||
     env.ASTRALINK_BACKEND_MODE!=='staging'||env.ASTRALINK_STAGING_ZOHO_CONFIRMED!=='true')throw unavailable();
  const accountId=env.ASTRALINK_STAGING_ZOHO_ACCOUNT_ID;
  const widgetKey=env.ASTRALINK_STAGING_ZOHO_WIDGET_KEY;
  const webhookSigningKey=env.ASTRALINK_STAGING_ZOHO_WEBHOOK_SIGNING_KEY;
  const allowedEmails=new Set((env.ASTRALINK_STAGING_ZOHO_ALLOWLIST??'').split(',').map(email=>email.trim().toLowerCase()).filter(Boolean));
  if(!credential(widgetKey)||!allowedEmails.size||allowedEmails.size>50||
     [...allowedEmails].some(email=>email.length>254||!/^\S+@[^@\s]+\.\S+$/.test(email)))throw unavailable();
  if(webhookSigningKey&&!credential(webhookSigningKey))throw unavailable();
  const getSandboxAccessToken=createZohoSandboxTokenSupplier({
    clientId:env.ASTRALINK_STAGING_ZOHO_CLIENT_ID,clientSecret:env.ASTRALINK_STAGING_ZOHO_CLIENT_SECRET,
    refreshToken:env.ASTRALINK_STAGING_ZOHO_REFRESH_TOKEN,fetcher,
  });
  const adapter=createZohoCanonicalSandboxAdapter({confirmed:true,environment:'sandbox',accountId,getSandboxAccessToken,fetcher});
  if(!adapter.configured)throw unavailable();
  return {...adapter,widgetKey,webhookSigningKey,portalOrigin:new URL(config.authorPortalUrl).origin,allows:email=>allowedEmails.has(email)};
}
