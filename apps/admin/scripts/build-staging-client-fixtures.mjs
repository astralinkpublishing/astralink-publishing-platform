// CI-only public configuration: no Firebase requests, credentials, deployment or actual test data.
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const dir=await mkdtemp(join(tmpdir(),'astralink-staging-build-'));
try{
 const project='astralink-staging-fixture';
 const config={environment:'staging',stagingProjectId:project,productionProjectId:'astralink-live-fixture',firebase:{projectId:project,apiKey:'public-fixture-key',appId:'1:123456789012:web:abc123',authDomain:project+'.firebaseapp.com',firestoreDatabaseId:'(default)',storageBucket:project+'.firebasestorage.app',messagingSenderId:'123456789012'},apiUrl:'https://api.staging-fixture.org',adminUrl:'https://admin.staging-fixture.org',authorPortalUrl:'https://author.staging-fixture.org'};
 const path=join(dir,'client.json');await writeFile(path,JSON.stringify(config));
 const env={...process.env,ASTRALINK_STAGING_CLIENT_CONFIG:path};
 delete env.VITE_PUBLISHING_API_URL;delete env.VITE_AUTHOR_PORTAL_URL;
 for(const args of [['run','agreements:build:staging:admin'],['run','agreements:build:staging:author'],['run','agreements:check:staging:build']]){
  const r=spawnSync('npm',args,{env,stdio:'inherit'});if(r.status!==0)throw Error('Staging fixture build failed.');
 }
}finally{await rm(dir,{recursive:true,force:true});}
