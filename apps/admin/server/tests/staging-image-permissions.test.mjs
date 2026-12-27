import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readdir,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const script=fileURLToPath(new URL('../../scripts/prepare-staging-image.mjs',import.meta.url));
for(const paid of [false,true])test('non-root image access with umask 077, paid='+paid,async t=>{
  const temp=await mkdtemp(join(tmpdir(),'staging-permissions-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const out=execFileSync('sh',['-c','umask 077; exec "$@"','prepare',process.execPath,script,...(paid?['--paid-test']:[])],
    {encoding:'utf8',env:{...process.env,TMPDIR:temp}}).trim();
  const mode=async path=>(await stat(path)).mode&0o777;
  assert.equal(await mode(out),0o700);
  for(const dir of ['server','scripts','src','preview']){
    const path=join(out,dir);
    assert.equal(await mode(path),0o755);
    for(const item of await readdir(path,{recursive:true,withFileTypes:true})){
      assert.equal(await mode(join(item.parentPath,item.name)),item.isDirectory()?0o755:0o644,item.name);
    }
  }
  for(const file of ['package.json','package-lock.json'])assert.equal(await mode(join(out,file)),0o644);
  const assets=join(out,'staging-test');
  if(!paid)return assert.rejects(stat(assets),{code:'ENOENT'});
  assert.equal(await mode(assets),0o700);
  for(const name of ['catalog.json','agreement.txt','config.json'])assert.equal(await mode(join(assets,name)),0o600);
});
