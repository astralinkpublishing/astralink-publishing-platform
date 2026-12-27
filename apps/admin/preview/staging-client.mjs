import {project as sharedProject,sharedTarget,bucket} from '../server/foundation/shared-sandbox.mjs';
import {readFileSync,statSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,isAbsolute,join} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const virtual='\0astralink-staging-firebase';
const allowed=['environment','stagingProjectId','productionProjectId','firebase','apiUrl','adminUrl','authorPortalUrl'];
const firebaseKeys=['projectId','apiKey','appId','authDomain','firestoreDatabaseId','storageBucket','messagingSenderId'];
const project=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(v)&&!v.startsWith('demo-');
const nonempty=(v,n=500)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=n;
function https(v){
 if(!nonempty(v,2048))throw Error('Staging requires explicit HTTPS endpoints.');
 let u;
 try{u=new URL(v);}catch{throw Error('Invalid staging endpoint.');}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||!u.hostname.includes('.')||
    /(^|\.)(localhost|local|test|example|invalid)$/.test(u.hostname)||/^(?:\d+\.){3}\d+$/.test(u.hostname))
   throw Error('Staging requires a public-format HTTPS hostname.');
 return u;
}
export function validateStagingClientConfig(config,repositoryProject){
 if(!config||typeof config!=='object'||Array.isArray(config)||Object.keys(config).some(k=>!allowed.includes(k))||config.environment!=='staging')
   throw Error('Explicit staging public configuration required; do not include secrets.');
 const shared=repositoryProject===sharedProject && sharedTarget(config.stagingProjectId,config.productionProjectId,config.firebase?.firestoreDatabaseId) &&
   config.firebase.storageBucket===bucket && config.firebase.messagingSenderId==='709922153883';
 if(!shared && (config.stagingProjectId===sharedProject || !project(config.stagingProjectId)||!project(config.productionProjectId)||config.stagingProjectId===config.productionProjectId||
    !project(repositoryProject)||config.stagingProjectId===repositoryProject))
   throw Error('Staging Firebase project must differ from production and the repository default.');
 const firebase=config.firebase;
 if(!firebase||typeof firebase!=='object'||Array.isArray(firebase)||Object.keys(firebase).some(k=>!firebaseKeys.includes(k))||
    firebase.projectId!==config.stagingProjectId||!nonempty(firebase.apiKey)||!nonempty(firebase.appId)||
    !/^1:\d+:web:[a-f0-9]+$/i.test(firebase.appId)||!/^\d+$/.test(firebase.messagingSenderId??'')||
    firebase.appId.split(':')[1]!==firebase.messagingSenderId||
    firebase.authDomain!==config.stagingProjectId+'.firebaseapp.com'||
    !(firebase.firestoreDatabaseId==='(default)'||typeof firebase.firestoreDatabaseId==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(firebase.firestoreDatabaseId))||
    !shared && ![config.stagingProjectId+'.appspot.com',config.stagingProjectId+'.firebasestorage.app'].includes(firebase.storageBucket))
   throw Error('Explicit matching public staging Firebase Web app configuration required.');
 const api=https(config.apiUrl),admin=https(config.adminUrl),author=https(config.authorPortalUrl);
 if(api.pathname!=='/'||admin.pathname!=='/'||author.pathname!=='/'||new Set([api.origin,admin.origin,author.origin]).size!==3)
   throw Error('Use distinct HTTPS origin roots for staging API, Admin and Author.');
 return {firebase:{...firebase},apiUrl:api.origin,adminUrl:admin.origin,authorPortalUrl:author.origin,stagingProjectId:config.stagingProjectId,productionProjectId:config.productionProjectId};
}
export function readStagingClientConfig(path,repositoryProject){
 if(typeof path!=='string'||!isAbsolute(path))throw Error('Set ASTRALINK_STAGING_CLIENT_CONFIG to an absolute local JSON path.');
 const info=statSync(path);
 if(!info.isFile()||info.size<1||info.size>32000)throw Error('Invalid staging public configuration file.');
 return validateStagingClientConfig(JSON.parse(readFileSync(path,'utf8')),repositoryProject);
}
export function stagingClientPlugin(target){
 if(!['admin','author'].includes(target))throw Error('Invalid staging build target.');
 const production=JSON.parse(readFileSync(resolve(root,'firebase-applet-config.json'),'utf8'));
 const config=readStagingClientConfig(process.env.ASTRALINK_STAGING_CLIENT_CONFIG,production.projectId);
 // The imported checked-in Firebase configuration is replaced entirely in this mode.
 return {
  name:'astralink-guarded-staging-client',
  enforce:'pre',
  config(_config,env){
   if(env.command!=='build')throw Error('Staging mode is build-only; use a separately approved HTTPS host.');
   return {build:{outDir:resolve(root,'dist-staging-'+target),emptyOutDir:true},
     define:{'import.meta.env.VITE_PUBLISHING_API_URL':JSON.stringify(config.apiUrl),'import.meta.env.VITE_AUTHOR_PORTAL_URL':JSON.stringify(config.authorPortalUrl)}};
  },
  configResolved(resolved){
   for(const [key,value] of [['VITE_PUBLISHING_API_URL',config.apiUrl],['VITE_AUTHOR_PORTAL_URL',config.authorPortalUrl]]){
    if(resolved.env[key]&&String(resolved.env[key]).replace(/\/+$/,'')!==value)throw Error('Conflicting inherited staging endpoint environment setting.');
   }
   if(resolved.mode!=='ppms-staging'||resolve(resolved.root,resolved.build.outDir)!==resolve(root,'dist-staging-'+target))
     throw Error('Staging output must remain separate from ordinary builds.');
  },
  resolveId(source){
   if(source.endsWith('firebase-applet-config.json'))return virtual;
  },
  load(source){
   if(source===virtual)return 'export default '+JSON.stringify(config.firebase)+';';
  },
  transformIndexHtml(html){
   return {html:html.replace(/<title>(.*?)<\/title>/i,'<title>STAGING — $1</title>'),tags:[
     {tag:'meta',attrs:{name:'robots',content:'noindex,nofollow'},injectTo:'head'},
     {tag:'meta',attrs:{name:'referrer',content:'no-referrer'},injectTo:'head'},
     {tag:'div',attrs:{id:'astralink-staging-notice',role:'status',style:'position:fixed;bottom:8px;right:8px;z-index:9999;pointer-events:none;background:#14213D;color:#fff;padding:5px 9px;border-radius:4px;font:600 11px system-ui'},children:'STAGING — TEST DATA ONLY',injectTo:'body'}
   ]};
  },
 };
}
export function verifyStagingOutput(directory,config,repositoryProject){
 const contents=[];
 function visit(dir){
   for(const entry of readdirSync(dir,{withFileTypes:true})){
    const path=join(dir,entry.name);
    if(entry.isDirectory())visit(path);
    else if(/\.(?:html|js|mjs|json|map)$/i.test(entry.name))contents.push(readFileSync(path,'utf8'));
   }
 }
 visit(directory);
 const combined=contents.join('\n');
 if(!combined.includes(config.stagingProjectId)||!combined.includes(config.apiUrl)||!combined.includes('STAGING — TEST DATA ONLY'))
   throw Error('Staging bundle is missing the configured target or staging notice.');
 if(config.stagingProjectId===sharedProject){
   validateStagingClientConfig({environment:'staging',...config},repositoryProject);
   const production=JSON.parse(readFileSync(resolve(root,'firebase-applet-config.json'),'utf8'));
   if(!combined.includes(config.firebase.firestoreDatabaseId)||combined.includes(production.firestoreDatabaseId))
     throw Error('Staging database isolation check failed.');
   if(combined.includes("http://127.0.0.1:3101")||combined.includes("http://localhost:3101"))throw Error("Emulator API endpoint found.");
   return true;
 }
 for(const forbidden of new Set([repositoryProject,config.productionProjectId]))
   if(combined.includes(forbidden))throw Error('Production Firebase project identifier found in staging bundle.');
 if(combined.includes('http://127.0.0.1:3101')||combined.includes('http://localhost:3101'))throw Error('Emulator API endpoint found in staging bundle.');
 return true;
}
