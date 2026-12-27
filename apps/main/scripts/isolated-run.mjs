import {existsSync,mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {commerceOrigin,commercePort} from './isolated-commerce-origin.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const demo='demo-astralink-m02';
const commands={main:{test:['vitest','run','--exclude','Astralink-Commerce/.medusa/**','tests/unit'],build:['vite','build'],start:['tsx','server.ts']},commerce:{test:['vitest','run','--config','vitest.config.ts'],typecheck:['tsc','--noEmit'],build:['medusa','build'],migrate:['medusa','db:migrate'],seed:['medusa','exec','./src/scripts/seed.ts'],start:['medusa','start','--port',commercePort]}};
const [area,action,...extra]=process.argv.slice(2);
if(!Object.hasOwn(commands,area)||!Object.hasOwn(commands[area],action)||extra.length)throw Error('Only named isolated commands are permitted');
const cwd=area==='commerce'?resolve(root,'Astralink-Commerce'):root;
for(const dir of [root,resolve(root,'Astralink-Commerce'),resolve(root,'Astralink-Commerce/.medusa/server')])if(existsSync(dir)){
 const files=readdirSync(dir).filter(x=>x.startsWith('.env')&&!x.endsWith('.example'));
 if(files.length)throw Error('Isolated run refuses local environment files. Use a clean checkout.');
}
// No inherited application credentials, cloud configuration, service accounts, Zoho or PPMS secrets.
const env={};
for(const key of ['PATH','HOME','USERPROFILE','SystemRoot','SYSTEMROOT','TEMP','TMP','TMPDIR','LANG','LC_ALL','CI','TERM'])if(process.env[key])env[key]=process.env[key];
Object.assign(env,{NODE_ENV:action==='test'?'test':action==='start'&&area==='main'?'production':'development',ASTRALINK_ISOLATED_SANDBOX:'true',FIREBASE_PROJECT_ID:demo,GCLOUD_PROJECT:demo,GOOGLE_CLOUD_PROJECT:demo,FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',VITE_COMBINED_STAGING:'true',VITE_STAGING_FIREBASE_CONFIG:JSON.stringify({projectId:demo,authDomain:demo+'.firebaseapp.com',apiKey:'synthetic-m02-local-only',firestoreDatabaseId:'(default)'}),VITE_PRODUCTION_AGREEMENTS:'false',VITE_PRODUCTION_PPMS:'false',VITE_PRODUCTION_PPMS_OPERATIONS:'false',VITE_ASTRALINK_AUTHOR_REVIEW:'false',ZOHO_PAYMENTS_ENV:'sandbox',ZOHO_PAYMENTS_DOMAIN:'IN',ALLOW_LIVE_PAYMENTS:'false',DATABASE_URL:'postgresql://astralink_sandbox:sandbox_only_local@127.0.0.1:5433/astralink_medusa_sandbox',DATABASE_SSL:'false',REDIS_URL:'redis://127.0.0.1:6380/1',JWT_SECRET:randomBytes(32).toString('hex'),COOKIE_SECRET:randomBytes(32).toString('hex'),MEDUSA_WORKER_MODE:'shared',DISABLE_MEDUSA_ADMIN:'true',STORE_CORS:'http://127.0.0.1:3001',ADMIN_CORS:'http://127.0.0.1:9001',AUTH_CORS:'http://127.0.0.1:3001,http://127.0.0.1:9001',PORT:'3001',MEDUSA_TELEMETRY_DISABLED:'1',DO_NOT_TRACK:'1',RUN_MIGRATIONS_ON_STARTUP:'false'});
// Public synthetic fixture, never inherited or used outside the isolated runner.
if(area==='commerce'){
 env.ASTRALINK_COMMERCE_INTERNAL_TOKEN='m02_local_fixture_not_a_production_secret_123456';
 env.ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID='(default)';
 env.ADMIN_CORS=commerceOrigin;
 env.AUTH_CORS='http://127.0.0.1:3001,'+commerceOrigin;
}
const [bin,...args]=commands[area][action];
let runCwd=cwd;
if(area==='commerce'&&action==='start'){runCwd=resolve(cwd,'.medusa/server');if(!existsSync(resolve(runCwd,'package.json')))throw Error('Build isolated Medusa first');}
const localBin=resolve(cwd,'node_modules','.bin',bin+(process.platform==='win32'?'.cmd':''));
if(!existsSync(localBin))throw Error('Install locked dependencies with npm ci first');
const configDir=mkdtempSync(resolve(tmpdir(),'astralink-isolated-config-'));
env.XDG_CONFIG_HOME=configDir;
env.XDG_CACHE_HOME=resolve(configDir,'cache');
process.on('exit',()=>rmSync(configDir,{recursive:true,force:true}));
const child=spawn(localBin,args,{cwd:runCwd,env,stdio:'inherit',shell:process.platform==='win32'});
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>child.kill(sig));
child.on('error',e=>{console.error(e.message);process.exitCode=1;});
child.on('exit',(code,signal)=>{process.exitCode=code??(signal?1:0);});
