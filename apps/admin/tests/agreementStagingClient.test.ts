import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateStagingClientConfig,verifyStagingOutput} from '../preview/staging-client.mjs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const repoProject='repository-live-project';
const config={environment:'staging',stagingProjectId:'astralink-staging-fixture',productionProjectId:'astralink-live-fixture',firebase:{projectId:'astralink-staging-fixture',apiKey:'public-fixture-key',appId:'1:123456789012:web:abc123',authDomain:'astralink-staging-fixture.firebaseapp.com',firestoreDatabaseId:'(default)',storageBucket:'astralink-staging-fixture.firebasestorage.app',messagingSenderId:'123456789012'},apiUrl:'https://api.staging-fixture.org',adminUrl:'https://admin.staging-fixture.org',authorPortalUrl:'https://author.staging-fixture.org'};
test('staging client requires matching separate Firebase and API targets',()=>{
 const result=validateStagingClientConfig(config,repoProject);
 assert.equal(result.firebase.projectId,config.stagingProjectId);
 for(const change of [{environment:'production'},{productionProjectId:config.stagingProjectId},{stagingProjectId:repoProject},{apiUrl:'http://api.staging-fixture.org'},{apiUrl:config.adminUrl},{authorPortalUrl:'https://user:secret@portal.staging-fixture.org'},{firebase:{...config.firebase,projectId:repoProject}},{firebase:{...config.firebase,authDomain:repoProject+'.firebaseapp.com'}},{firebase:{...config.firebase,storageBucket:repoProject+'.appspot.com'}},{firebase:{...config.firebase,messagingSenderId:'999'}},{firebase:{...config.firebase,privateKey:'secret'}}])
   assert.throws(()=>validateStagingClientConfig({...config,...change},repoProject));
});
test('staging bundle guard detects production IDs and missing staging markers',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'staging-client-'));
 try{
  const c=validateStagingClientConfig(config,repoProject);
  const good=c.stagingProjectId+' '+c.apiUrl+' STAGING — TEST DATA ONLY';
  await writeFile(join(dir,'index.html'),good);
  assert.equal(verifyStagingOutput(dir,c,repoProject),true);
  for(const invalid of [good+' '+repoProject,good+' '+config.productionProjectId,good+' http://127.0.0.1:3101',c.stagingProjectId]){
   await writeFile(join(dir,'index.html'),invalid);
   assert.throws(()=>verifyStagingOutput(dir,c,repoProject));
  }
 }finally{await rm(dir,{recursive:true,force:true});}
});
