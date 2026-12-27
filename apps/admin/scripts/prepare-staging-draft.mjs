// Local draft only. Do not infer approval from an asset being present.
import {mkdir,readFile,writeFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {inspectReleaseConfig} from '../server/foundation/release-preflight.mjs';
import {project,bucket,database} from '../server/foundation/shared-sandbox.mjs';

const dir=join(homedir(),'.astralink-test','staging');
const path=join(dir,'staging.draft.json');
const origin=name=>'https://astralink-'+name+'-staging-709922153883.asia-east1.run.app';
const config={
  environment:'staging',stagingProjectId:project,productionProjectId:project,
  databaseId:database,privateBucket:bucket,apiUrl:origin('publishing'),
  adminUrl:origin('admin'),authorPortalUrl:origin('author'),websiteUrl:origin('website'),
  planCatalogPath:join(dir,'catalog.json'),planCatalogSha256:'',
  legalTemplatePath:join(dir,'agreement.txt'),legalTemplateSha256:'',
  latinFontPath:join(dir,'latin.ttf'),devanagariFontPath:join(dir,'devanagari.ttf'),
  firstPartySigningEnabled:false,emailMode:'manual_draft',gatewayMode:'disabled'
};
await mkdir(dir,{recursive:true,mode:0o700});
try{
  await writeFile(path,JSON.stringify(config,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log('Created staging draft. Signing off. No hashes approved.');
}catch(e){
  if(e.code!=='EEXIST')throw e;
  console.log('Existing draft preserved.');
}
const current=JSON.parse(await readFile(path,'utf8'));
const result=await inspectReleaseConfig(current);
console.log('Draft preflight:',result.configurationValid?'valid locally':result.issues.map(x=>x.field).join(', '));
for(const field of ['planCatalogPath','legalTemplatePath','latinFontPath','devanagariFontPath']){
  console.log(field,await stat(current[field]).then(s=>s.isFile()&&s.size>0?'present':'empty',()=> 'missing'));
}
