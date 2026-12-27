import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {readStagingClientConfig,verifyStagingOutput} from '../preview/staging-client.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
try{
 const prod=JSON.parse(readFileSync(resolve(root,'firebase-applet-config.json'),'utf8')).projectId;
 const config=readStagingClientConfig(process.env.ASTRALINK_STAGING_CLIENT_CONFIG,prod);
 for(const target of ['admin','author'])verifyStagingOutput(resolve(root,'dist-staging-'+target),config,prod);
 console.log('Both staging bundles passed project, API and visible staging marker checks. No network or deployment performed.');
}catch{
 console.error('Staging bundle validation failed; verify explicit config, build mode, separate output directories and absence of production targets.');
 process.exitCode=1;
}
