import {handleTestWebhook,testWebhookPath} from '../commercial/razorpay-http.mjs';
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {createPublishingRequestApiHandler} from './apiHandler.mjs';
import {createUnicodeAgreementPdfRenderer} from './unicode-agreement-pdf.mjs';
import {createCrmAndRegistrationApiHandler} from '../crm/apiHandler.mjs';
import {createAuthorIdentityApiHandler} from '../author-identity/apiHandler.mjs';
import {createFirebaseAuthIdentityVerifier} from '../foundation/identityVerification.mjs';
import {createProjectWorkflow} from '../ppms/workflow.mjs';
import {createWorkflowRoutes} from '../ppms/apiHandler.mjs';
import {createCommercialRoutes} from '../commercial/apiHandler.mjs';
import {createSubmissionRoutes} from '../submissions/apiHandler.mjs';
import {demoProject,openPublishingEmulators} from '../foundation/firebase.mjs';
import {BackendHttpError} from '../foundation/auth.mjs';
import {createZohoSandboxWebhook} from '../commercial/zoho-sandbox-webhook.mjs';

export function createPublishingHttpServer(dependencies) {
  const agreementPdfRenderer=dependencies.agreementPdfRenderer ??
    (process.env.ASTRALINK_AGREEMENT_PDF_RENDERER==='chromium' ? createUnicodeAgreementPdfRenderer({
      latinFontPath:process.env.ASTRALINK_AGREEMENT_LATIN_FONT_PATH,
      devanagariFontPath:process.env.ASTRALINK_AGREEMENT_DEVANAGARI_FONT_PATH,
    }) : undefined);
  const handlePublishing=createPublishingRequestApiHandler({...dependencies,agreementPdfRenderer,firstPartySigningEnabled:dependencies.firstPartySigningEnabled ?? process.env.ASTRALINK_FIRST_PARTY_SIGNING_ENABLED==='true'});
  const identityVerifier=dependencies.identityVerifier ?? createFirebaseAuthIdentityVerifier(dependencies.auth);
  const handleCrm=createCrmAndRegistrationApiHandler({...dependencies,identityVerifier});
  const handleIdentity=createAuthorIdentityApiHandler({...dependencies,identityVerifier});
  const workflow=createProjectWorkflow(dependencies);
  const handleSubmissions=createSubmissionRoutes({...dependencies,onApproved:workflow.onApproved});
  const handleWorkflow=createWorkflowRoutes(dependencies,workflow);
  const handleCommercial=createCommercialRoutes(dependencies);
  const handleSandboxWebhook=createZohoSandboxWebhook(dependencies);
  const handle=async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Content-Type','application/json');
    res.setHeader('X-Content-Type-Options','nosniff');
    const reply=(status,body)=>{res.statusCode=status;res.end(JSON.stringify(body));};
    const origin=req.headers.origin;
    const permittedOrigins=dependencies.allowedOrigins ?? (dependencies.projectId===demoProject
      ? ['http://127.0.0.1:3000','http://127.0.0.1:5173','http://localhost:3000','http://localhost:5173'] : []);
    if(origin) {
      res.setHeader('Vary','Origin');
      if(permittedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin',origin);
        res.setHeader('Access-Control-Allow-Methods','GET, POST, PATCH, PUT');
        res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, Idempotency-Key, X-Download-Grant');
        res.setHeader('Access-Control-Expose-Headers','Content-Disposition');
        if(req.method==='OPTIONS') {res.statusCode=204;res.end();return;}
      } else if(req.method==='OPTIONS'||dependencies.strictOrigins===true) return reply(403,{code:'ORIGIN_NOT_ALLOWED'});
    }
    try {
      const parsedUrl=new URL(req.url||'/','https://admin.astralink.local');
      if(dependencies.stagingHealthEndpoint===true&&req.method==='GET'&&['/healthz','/api/v1/staging/health'].includes(parsedUrl.pathname))return reply(200,{status:'ok',environment:'staging'});
      if(parsedUrl.pathname===testWebhookPath)return handleTestWebhook(req,res,dependencies.razorpaySandbox);
      if(parsedUrl.pathname==='/api/v1/webhooks/zoho/sandbox-payments'){
        if(!handleSandboxWebhook||req.method!=='POST')return reply(404,{code:'NOT_FOUND'});
        if(req.headers['content-type']?.split(';')[0]!=='application/json')return reply(415,{code:'JSON_REQUIRED'});
        let size=0;const chunks=[];
        for await(const chunk of req){size+=chunk.length;if(size>65536)return reply(413,{code:'BODY_TOO_LARGE'});chunks.push(chunk);}
        try{await handleSandboxWebhook(Buffer.concat(chunks),req.headers['x-zoho-webhook-signature']);}
        catch(error){if(error instanceof BackendHttpError)return reply(error.status,{code:error.code});throw error;}
        res.statusCode=204;res.end();return;
      }
      if(await handleCommercial(req,parsedUrl,reply) || await handleSubmissions(req,res,parsedUrl,reply) || await handleWorkflow(req,parsedUrl,reply)) return;
      if(!['GET','POST','PATCH'].includes(req.method)) return reply(405,{code:'METHOD_NOT_ALLOWED'});
      const pathname=parsedUrl.pathname;
      const maxBodyBytes =
        req.method === 'PATCH' &&
        (pathname === '/api/v1/author-portal/profile' ||
          /^\/api\/v1\/authors\/[^/]+\/profile$/.test(pathname))
          ? 2_500_000
          : 65536;
      let size=0;const chunks=[];
      for await(const chunk of req) {size+=chunk.length;if(size>maxBodyBytes) return reply(413,{code:'BODY_TOO_LARGE'});chunks.push(chunk);}
      let body=null;
      if(size) {
        if(req.headers['content-type']?.split(';')[0]!=='application/json') return reply(415,{code:'JSON_REQUIRED'});
        try {body=JSON.parse(Buffer.concat(chunks).toString());} catch {return reply(400,{code:'INVALID_JSON'});}
      }
      const isIdentityRoute=pathname.startsWith('/api/v1/author-accounts')||pathname.startsWith('/api/v1/author-invitations')||pathname.startsWith('/api/v1/author-portal')||pathname==='/api/v1/authors'||pathname.startsWith('/api/v1/authors/');
      const isCrmRoute=pathname.startsWith('/api/v1/crm')||pathname.startsWith('/api/v1/author-registrations')||pathname.startsWith('/api/v1/author-identities');
      const targetHandler=isIdentityRoute?handleIdentity:isCrmRoute?handleCrm:handlePublishing;
      const result=await targetHandler({method:req.method,url:req.url,headers:req.headers,body});
      reply(result.status,result.body);
    } catch {reply(503,{code:'SERVICE_UNAVAILABLE'});}
  };
  return createServer(dependencies.runInIdentityScope
    ? (req,res)=>dependencies.runInIdentityScope(()=>handle(req,res)) : handle);
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const deps=openPublishingEmulators();
  createPublishingHttpServer(deps).listen(3101,'127.0.0.1');
}
