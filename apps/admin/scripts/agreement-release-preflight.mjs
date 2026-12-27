import {readFile,stat} from 'node:fs/promises';
import {inspectReleaseConfig} from '../server/foundation/release-preflight.mjs';
const path=process.argv[2];
try{
  if(!path||process.argv.length!==3)throw Error();
  const meta=await stat(path);
  if(!meta.isFile()||meta.size>64000)throw Error();
  const config=JSON.parse(await readFile(path,'utf8'));
  const report=await inspectReleaseConfig(config);
  console.log(JSON.stringify(report,null,2));
  // A successful exit only represents local config validation, never live deployment approval.
  process.exitCode=report.configurationValid?0:1;
}catch{
  console.error('Usage: npm run agreements:preflight -- /absolute/path/to/local-staging-config.json (valid JSON, <=64 KB). No cloud connection or writes are performed.');
  process.exitCode=1;
}
