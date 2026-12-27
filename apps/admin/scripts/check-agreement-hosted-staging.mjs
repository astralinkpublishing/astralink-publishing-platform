import {readFile,stat} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspectReleaseConfig} from '../server/foundation/release-preflight.mjs';
import {checkHostedConfiguration,probeHostedStaging} from '../server/foundation/hosted-staging-readiness.mjs';
async function read(path){
 if(!isAbsolute(path))throw Error();
 const s=await stat(path);if(!s.isFile()||s.size<1||s.size>64000)throw Error();
 return JSON.parse(await readFile(path,'utf8'));
}
try{
 const [backendPath,clientPath,websitePath,flag,...extra]=process.argv.slice(2);
 if(!backendPath||!clientPath||!websitePath||extra.length||flag&&flag!=='--probe')throw Error();
 const [backend,client,website,repository]=await Promise.all([read(backendPath),read(clientPath),read(websitePath),read(fileURLToPath(new URL('../firebase-applet-config.json',import.meta.url)))]);
 const local=await inspectReleaseConfig(backend);
 const config=checkHostedConfiguration(backend,client,website,repository.projectId);
 let report={...config,reviewedFilesValid:local.configurationValid,hostedChecksPerformed:false,hostedTransportReady:false};
 if(flag==='--probe'&&local.configurationValid&&config.configurationValid){
   if(process.env.ASTRALINK_STAGING_PROBE_CONFIRMED!=='true')throw Error();
   report={...report,...await probeHostedStaging(backend,client,website,repository.projectId)};
 }
 console.log(JSON.stringify(report,null,2));
 process.exitCode=report.configurationValid&&report.reviewedFilesValid&&(!flag||report.hostedTransportReady)?0:1;
}catch{
 console.error('Use agreements:check:hosted -- /absolute/backend.json /absolute/client.json /absolute/website.json [--probe]. Probe requires explicit ASTRALINK_STAGING_PROBE_CONFIRMED=true. No credentials or writes.');
 process.exitCode=1;
}
