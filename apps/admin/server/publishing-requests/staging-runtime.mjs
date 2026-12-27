import {paidId,stagingPlanUid} from './paid-test-plan.mjs';
import {verifyStagingChromium} from './agreement-chromium.mjs';
import {readFile,stat} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {once} from 'node:events';
import {inspectReleaseConfig,loadReviewedPlanCatalog} from '../foundation/release-preflight.mjs';
import {validateStagingEnvironment,openPublishingStaging} from '../foundation/staging-persistence.mjs';
import {createUnicodeAgreementPdfRenderer} from './unicode-agreement-pdf.mjs';
import {createPublishingHttpServer} from './runtime.mjs';
import {createResendStagingDelivery} from '../author-identity/agreement-email.mjs';
import {createRazorpaySandbox} from '../commercial/razorpay-sandbox.mjs';

let dependencies,server;
try{
  const path=process.env.ASTRALINK_STAGING_CONFIG_PATH;
  if(typeof path!=='string'||!isAbsolute(path))throw Error('Absolute local staging configuration path required.');
  const info=await stat(path);
  if(!info.isFile()||info.size<1||info.size>64000)throw Error('Invalid staging configuration file.');
  const config=JSON.parse(await readFile(path,'utf8'));
  const target=validateStagingEnvironment(config,process.env);
  const report=await inspectReleaseConfig(config);
  if(!report.configurationValid)throw Error('Local staging preflight did not pass.');
  const planCatalog=await loadReviewedPlanCatalog(config);
  const paidTestUid=Object.hasOwn(planCatalog,paidId)
    ? stagingPlanUid(config,process.env,planCatalog,await readFile(config.legalTemplatePath,"utf8")) : null;
  // Zoho is paused even when legacy staging credentials are present.
  const canonicalSandboxGateway=null;
  await verifyStagingChromium();
  dependencies=await openPublishingStaging(config);
  const renderer=createUnicodeAgreementPdfRenderer({latinFontPath:config.latinFontPath,devanagariFontPath:config.devanagariFontPath,chromiumSandbox:true});
  const agreementEmailDelivery=createResendStagingDelivery(config,process.env);
  const razorpaySandbox=createRazorpaySandbox(dependencies.db,process.env);
  if(razorpaySandbox) await razorpaySandbox.sync();
  server=createPublishingHttpServer({...dependencies,paidTestUid,razorpaySandbox,planCatalog,agreementPdfRenderer:renderer,agreementEmailDelivery,canonicalSandboxGateway});
  server.requestTimeout=120000;server.headersTimeout=15000;server.keepAliveTimeout=5000;
  server.listen(target.port,target.host??'127.0.0.1');
  await once(server,'listening');
  console.log(target.host?'Sandbox API listening on Cloud Run.':'Staging API listening on loopback. Live release is not approved.');
  let closing=false;
  const close=async()=>{
    if(closing)return;closing=true;
    server.closeAllConnections();
    try{await new Promise(resolve=>server.close(resolve));}finally{await dependencies.close();}
  };
  process.once('SIGINT',()=>void close().catch(()=>{process.exitCode=1;}));
  process.once('SIGTERM',()=>void close().catch(()=>{process.exitCode=1;}));
}catch{
  if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  if(dependencies)await dependencies.close().catch(()=>{});
  // Avoid emitting configuration, file paths, tokens or cloud error payloads.
  console.error('Staging startup blocked. Check local preflight, explicit staging environment, approved IAM and private bucket metadata.');
  process.exitCode=1;
}
