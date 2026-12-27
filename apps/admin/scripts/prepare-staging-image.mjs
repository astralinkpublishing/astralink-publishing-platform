import {chmod,copyFile,mkdir,mkdtemp,readFile,readdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';

const admin=fileURLToPath(new URL('../',import.meta.url));
const out=await mkdtemp(join(tmpdir(),'astralink-api-'));
async function copy(path){
  await mkdir(dirname(join(out,path)),{recursive:true});
  await copyFile(join(admin,path),join(out,path));
}
// Whitelist application code only. Never send local npm configs, test identities,
// release assets, secret files or an existing node_modules tree to a builder.
async function modules(dir){
  for(const entry of await readdir(join(admin,dir),{withFileTypes:true})){
    const path=join(dir,entry.name);
    if(entry.name.startsWith('.')||entry.isSymbolicLink())continue;
    if(entry.isDirectory()&&!['node_modules','tests','fixtures'].includes(entry.name))await modules(path);
    if(entry.isFile()&&entry.name.endsWith('.mjs'))await copy(path);
  }
}
await modules('server');
for(const path of ['server/package.json','server/package-lock.json','preview/staging-client.mjs',
  'src/features/royalties/royaltyModel.ts','src/features/agreements/agreementModel.ts',
  'src/features/agreements/standardPublishingTerms.ts','scripts/check-staging-image.mjs'])await copy(path);
await copyFile(join(admin,'scripts/staging.Dockerfile'),join(out,'Dockerfile'));

// Use the workspace's existing integrity pins without installing the frontend.
const {packages}=JSON.parse(await readFile(resolve(admin,'../../package-lock.json'),'utf8'));
const manifest={name:'astralink-staging-browser',private:true,type:'module',dependencies:{}};
const lock={name:manifest.name,lockfileVersion:3,requires:true,packages:{'':manifest}};
for(const name of ['playwright','playwright-core']){
  const pkg=packages['apps/admin/node_modules/'+name]??packages['node_modules/'+name];
  if(!pkg?.integrity?.startsWith('sha512-')||!pkg.resolved?.startsWith('https://registry.npmjs.org/'+name+'/'))
    throw Error('Missing pinned browser dependency: '+name);
  lock.packages['node_modules/'+name]={...pkg,dev:false};
  if(name==='playwright')manifest.dependencies.playwright=pkg.version;
  else if(lock.packages['node_modules/playwright'].dependencies['playwright-core']!==pkg.version)
    throw Error('Playwright version mismatch');
}
for(const [file,data] of [['package.json',manifest],['package-lock.json',lock]])
  await writeFile(join(out,file),JSON.stringify(data));
if(process.argv[2]==='--paid-test'){
  const {execFileSync}=await import('node:child_process');
  await copy('scripts/check-paid-staging.mjs');
  execFileSync(process.execPath,[join(admin,'scripts/prepare-paid-staging.mjs'),join(out,'staging-test')]);
  const {appendFile}=await import('node:fs/promises');
  await appendFile(join(out,'Dockerfile'),[
    '',
    'COPY --chown=node:node staging-test /app/staging-test',
    'ENV ASTRALINK_STAGING_CONFIG_PATH=/app/staging-test/config.json',
    '',
  ].join('\n'));
}
// Docker COPY preserves modes but makes source root-owned. The hosted probe
// uses umask 077. Normalize only the public application tree inside the private
// temporary directory, never the separately node-owned synthetic bundle.
async function normalizeCode(path){
  await chmod(path,0o755);
  for(const entry of await readdir(path,{withFileTypes:true})){
    const child=join(path,entry.name);
    if(entry.isDirectory())await normalizeCode(child);
    else if(entry.isFile())await chmod(child,0o644);
    else throw Error('Unexpected entry in application build context');
  }
}
for(const dir of ['scripts','server','src','preview'])await normalizeCode(join(out,dir));
for(const file of ['package.json','package-lock.json'])await chmod(join(out,file),0o644);
console.log(out);
