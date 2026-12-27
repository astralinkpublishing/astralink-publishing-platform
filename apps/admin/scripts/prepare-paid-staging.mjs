// Generate this synthetic bundle outside the Docker build context. No credentials.
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {testCatalog,testAgreement} from '../server/publishing-requests/paid-test-plan.mjs';
import {project,bucket,database} from '../server/foundation/shared-sandbox.mjs';

const dir=resolve(process.argv[2]??'staging-test');
await mkdir(dir,{recursive:true,mode:0o700});
const digest=text=>createHash('sha256').update(text).digest('hex');
async function save(name,text){
  const path=join(dir,name);
  try{await writeFile(path,text,{flag:'wx',mode:0o600});}
  catch(e){
    if(e.code!=='EEXIST'||await readFile(path,'utf8')!==text)throw Error('Existing file differs or cannot be prepared: '+name);
  }
}
const catalog=JSON.stringify(testCatalog(),null,2)+'\n',legal=testAgreement+'\n';
const origin=name=>'https://astralink-'+name+'-staging-709922153883.asia-east1.run.app';
const config={environment:'staging',stagingProjectId:project,productionProjectId:project,databaseId:database,privateBucket:bucket,
  apiUrl:origin('publishing'),adminUrl:origin('admin'),websiteUrl:origin('website'),authorPortalUrl:origin('author'),
  planCatalogPath:'/app/staging-test/catalog.json',planCatalogSha256:digest(catalog),
  legalTemplatePath:'/app/staging-test/agreement.txt',legalTemplateSha256:digest(legal),
  latinFontPath:'/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
  devanagariFontPath:'/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf',
  firstPartySigningEnabled:false,emailMode:'manual_draft',gatewayMode:'disabled'};
await save('catalog.json',catalog);
await save('agreement.txt',legal);
await save('config.json',JSON.stringify(config,null,2)+'\n');
console.log('Synthetic staging assets prepared. No signing, cloud access or payment enabled.');
