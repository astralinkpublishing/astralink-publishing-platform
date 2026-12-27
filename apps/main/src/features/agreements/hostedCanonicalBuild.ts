import {sharedSandbox} from './sharedSandbox';
// Public configuration only. No credentials, network or deployment.
import {validateCanonicalRequestTarget} from './canonicalRequestClient.ts';
const project=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(v)&&!v.startsWith('demo-');
const root=(value:unknown)=>{
 if(typeof value!=='string')throw Error('Explicit staging website origin required.');
 const u=new URL(value);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||u.pathname!=='/'||!u.hostname.includes('.')||/(^|\.)(localhost|local|test|example|invalid)$/.test(u.hostname)||/^(?:\d+\.){3}\d+$/.test(u.hostname)||['astralink.in','www.astralink.in'].includes(u.hostname))throw Error('Use a separate HTTPS staging origin.');
 return u.origin;
};
export function validateHostedCanonicalBuild(env:Record<string,string|undefined>,repositoryProject:string,command:string,mode:string){
 if(command!=='build'||mode!=='canonical-staging'||env.NETLIFY==='true'||env.CONTEXT||env.VITE_STAGED_AGREEMENTS!=='true'||env.VITE_CANONICAL_PUBLISHING_REQUESTS!=='true'||['VITE_COMBINED_STAGING','VITE_PRODUCTION_AGREEMENTS','VITE_PRODUCTION_PPMS','VITE_PRODUCTION_PPMS_OPERATIONS'].some(k=>env[k]&&env[k]!=='false'))throw Error('Canonical hosted staging must use its isolated local build command, never the existing Netlify deployment.');
 const target=validateCanonicalRequestTarget({stagedAgreementsEnabled:true,combinedStaging:false,productionAgreementsEnabled:false,apiUrl:env.VITE_CANONICAL_PUBLISHING_API_URL,authorPortalUrl:env.VITE_CANONICAL_AUTHOR_PORTAL_URL});
 const origins=[root(env.VITE_CANONICAL_STAGING_WEBSITE_URL),root(target.apiUrl),root(target.authorPortalUrl)];
 if(new Set(origins).size!==3)throw Error('Website, API and author portal must have distinct HTTPS origins.');
 const f=JSON.parse(env.VITE_STAGING_FIREBASE_CONFIG??'null');
 const shared=sharedSandbox(f,repositoryProject,env.ASTRALINK_STAGING_PRODUCTION_PROJECT_ID);
 const allowed=['projectId','apiKey','appId','authDomain','firestoreDatabaseId','storageBucket','messagingSenderId'];
 if(!f||typeof f!=='object'||Array.isArray(f)||Object.keys(f).some(k=>!allowed.includes(k))||!project(f.projectId)||(!shared && (f.projectId===repositoryProject || f.projectId==='spartan-monument-v7cdj'))||!project(env.ASTRALINK_STAGING_PRODUCTION_PROJECT_ID)||(!shared && f.projectId===env.ASTRALINK_STAGING_PRODUCTION_PROJECT_ID)||typeof f.apiKey!=='string'||!f.apiKey.trim()||typeof f.appId!=='string'||!/^1:\d+:web:[a-f0-9]+$/i.test(f.appId)||typeof f.messagingSenderId!=='string'||f.appId.split(':')[1]!==f.messagingSenderId||f.authDomain!==f.projectId+'.firebaseapp.com'||!(f.firestoreDatabaseId==='(default)'||typeof f.firestoreDatabaseId==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(f.firestoreDatabaseId))||!shared && ![f.projectId+'.appspot.com',f.projectId+'.firebasestorage.app'].includes(f.storageBucket))throw Error('A complete separate staging Firebase Web app configuration is required.');
 return {websiteUrl:origins[0],...target,projectId:f.projectId};
}
