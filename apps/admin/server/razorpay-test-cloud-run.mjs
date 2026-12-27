import {project,sharedTarget} from './foundation/shared-sandbox.mjs';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {createPublishingDbAdapter} from './foundation/firebase.mjs';
import {createRazorpaySandbox} from './commercial/razorpay-sandbox.mjs';
import {handleTestWebhook,testWebhookPath} from './commercial/razorpay-http.mjs';

export function testTarget(env) {
  const projectId = env.ASTRALINK_STAGING_PROJECT_ID;
  const databaseId = env.ASTRALINK_DATABASE_ID;
  const port = Number(env.PORT);
  const validProject = value => /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(value ?? '');
  const production = env.ASTRALINK_PRODUCTION_FIREBASE_PROJECT_ID;
  if (env.K_SERVICE !== 'astralink-razorpay-test' ||
      env.ASTRALINK_BACKEND_MODE !== 'staging' || env.ASTRALINK_STAGING_START_CONFIRMED !== 'true' ||
      !validProject(projectId) || !validProject(production) || ((projectId===project || projectId===production) &&
       (!sharedTarget(projectId,production,databaseId) || env.ALLOW_LIVE_PAYMENTS!=='false')) ||
      env.GOOGLE_CLOUD_PROJECT !== projectId || (env.GCLOUD_PROJECT && env.GCLOUD_PROJECT !== projectId) ||
      env.GOOGLE_APPLICATION_CREDENTIALS || env.FIRESTORE_EMULATOR_HOST || env.FIRESTORE_HOST || env.FIREBASE_CONFIG ||
      !/^(?:\(default\)|[a-z][a-z0-9-]{2,61}[a-z0-9])$/.test(databaseId ?? '') ||
      !Number.isInteger(port) || port < 1 || port > 65535)
    throw Error('Invalid isolated staging target');
  return {projectId,databaseId,port};
}

export function createReceiver(sandbox) {
  if (!sandbox) throw Error('Test receiver disabled');
  return createServer((req,res) => {
    if (req.url === testWebhookPath) return handleTestWebhook(req,res,sandbox);
    res.writeHead(req.method === 'GET' && req.url === '/health' ? 200 : 404, {'Cache-Control':'no-store'});
    res.end();
  });
}

export async function reconcileStartup(sandbox, wait = ms => new Promise(resolve=>setTimeout(resolve,ms))) {
  const delays=[2000,5000,10000,20000,30000];
  for(let attempt=0; ; attempt++){
    try { await sandbox.sync(); return; }
    catch(error){
      const reason=error?.code==='PERSISTENCE_UNAVAILABLE'?'firestore':
        error?.code==='WRITE_CONFLICT'?'transaction':
        error?.name==='TimeoutError'?'provider_timeout':
        error?.message==='Test invoice lookup unavailable'?'provider_http':
        error?.message==='fetch failed'?'provider_network':'invoice_validation';
      console.error('Sandbox startup sync',reason,'attempt',attempt+1);
      if(reason==='invoice_validation'||attempt>=delays.length) throw error;
      await wait(delays[attempt]);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let stage='target';
  try {
    const {projectId,databaseId,port} = testTarget(process.env);
    stage='firebase';
    const db = createPublishingDbAdapter(getFirestore(initializeApp({projectId}),databaseId));
    stage='sandbox_config';
    const sandbox = createRazorpaySandbox(db,process.env);
    const server = createReceiver(sandbox);
    // Reconcile the pre-existing deposit before accepting webhook traffic.
    stage='invoice_sync';
    await reconcileStartup(sandbox);
    stage='listen';
    server.listen(port,'0.0.0.0');
    process.once('SIGTERM',()=>server.close());
  } catch {
    console.error('Razorpay test receiver startup failed at',stage);
    process.exitCode=1;
  }
}
