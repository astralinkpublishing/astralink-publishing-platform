import {validateReleaseConfig} from './release-preflight.mjs';
import {validateStagingClientConfig} from '../../preview/staging-client.mjs';

// All inputs contain only public Firebase settings and local reviewed file references.
// Report only named checks, never URLs, API keys, catalog/legal contents or raw responses.
export function checkHostedConfiguration(backend,client,website,repositoryProject){
 const checks=[];
 const add=(name,pass)=>checks.push({name,pass:Boolean(pass)});
 add('backend staging configuration',validateReleaseConfig(backend).length===0);
 let normalized,web;
 try{normalized=validateStagingClientConfig(client,repositoryProject);}catch{}
 add('Admin and Author public Firebase configuration',normalized);
 try{
   if(!website||typeof website!=='object'||Array.isArray(website))throw Error();
   const {websiteUrl,...common}=website;
   web=validateStagingClientConfig(common,repositoryProject);
   if(new URL(websiteUrl).origin!==new URL(backend.websiteUrl).origin||new URL(websiteUrl).pathname!=='/'||new URL(websiteUrl).search||new URL(websiteUrl).hash||new URL(websiteUrl).username||new URL(websiteUrl).password)throw Error();
 }catch{web=null;}
 add('Website public Firebase configuration and origin',web);
 if(normalized&&web&&backend){
   const same=cfg=>cfg.stagingProjectId===backend.stagingProjectId&&cfg.productionProjectId===backend.productionProjectId&&cfg.firebase.firestoreDatabaseId===backend.databaseId&&cfg.apiUrl===new URL(backend.apiUrl).origin&&cfg.adminUrl===new URL(backend.adminUrl).origin&&cfg.authorPortalUrl===new URL(backend.authorPortalUrl).origin;
   try{add('Shared project, database and API/portal origins',same(normalized)&&same(web));}catch{add('Shared project, database and API/portal origins',false);}
   add('Shared Firebase Auth domain and project number',normalized.firebase.authDomain===web.firebase.authDomain&&normalized.firebase.messagingSenderId===web.firebase.messagingSenderId);
 }else{add('Shared project, database and API/portal origins',false);add('Shared Firebase Auth domain and project number',false);}
 return {configurationValid:checks.every(c=>c.pass),checks,liveReleaseReady:false};
}
export async function probeHostedStaging(backend,client,website,repositoryProject,fetcher=fetch){
 const config=checkHostedConfiguration(backend,client,website,repositoryProject);
 if(!config.configurationValid)return {...config,hostedChecksPerformed:false,hostedChecks:[],hostedTransportReady:false};
 const checks=[];
 const probe=async(name,fn)=>{try{checks.push({name,pass:Boolean(await fn())});}catch{checks.push({name,pass:false});}};
 const call=(url,init={})=>fetcher(url,{...init,redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(10000)});
 const noStore=r=>/\bno-store\b/i.test(r.headers.get('cache-control')??'');
 const api=new URL(backend.apiUrl).origin;
 await probe('HTTPS API health reports staging only',async()=>{const r=await call(api+'/healthz');const data=await r.json();return r.status===200&&noStore(r)&&data.status==='ok'&&data.environment==='staging';});
 await probe('Unauthenticated catalog access denied',async()=>{const r=await call(api+'/api/v1/website-publishing-plans');return [401,403].includes(r.status)&&noStore(r);});
 const preflight=origin=>call(api+'/api/v1/website-publishing-requests',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type,idempotency-key'}});
 for(const [name,value] of [['Admin',backend.adminUrl],['Author',backend.authorPortalUrl],['Website',backend.websiteUrl]]){
   const origin=new URL(value).origin;
   await probe(name+' exact CORS preflight',async()=>{const r=await preflight(origin);const headers=(r.headers.get('access-control-allow-headers')??'').toLowerCase().split(',').map(x=>x.trim());return r.status===204&&r.headers.get('access-control-allow-origin')===origin&&/\bOrigin\b/i.test(r.headers.get('vary')??'')&&headers.includes('authorization')&&headers.includes('content-type')&&headers.includes('idempotency-key')&&!r.headers.has('access-control-allow-credentials');});
   await probe(name+' HTTPS staging marker',async()=>{const r=await call(origin+'/');if(r.status!==200||!r.headers.get('content-type')?.includes('text/html'))return false;const html=await r.text();return html.includes('STAGING — TEST DATA ONLY')&&html.includes('noindex,nofollow')&&html.includes('no-referrer');});
 }
 await probe('Unapproved origin blocked',async()=>{const r=await preflight('https://unapproved-staging-origin.invalid');return r.status===403&&!r.headers.has('access-control-allow-origin');});
 return {...config,hostedChecksPerformed:true,hostedChecks:checks,hostedTransportReady:checks.every(c=>c.pass),liveReleaseReady:false};
}
