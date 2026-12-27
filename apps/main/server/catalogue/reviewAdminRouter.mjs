import express from 'express';
import {createCatalogueRepository} from './repository.mjs';
// Only this small review surface is mounted, never the imported legacy handler.
export function createIsolatedCatalogueAdminRouter({db,auth,feed}){
 const router=express.Router();
 const repository=createCatalogueRepository({db,auth});
 router.use((req,res,next)=>{
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
  if(req.get('origin')&&req.get('origin')!=='http://127.0.0.1:3001')return res.status(403).json({error:{code:'origin_denied'}});
  if(Object.keys(req.query??{}).length)return res.status(400).json({error:{code:'invalid_query'}});
  const token=/^Bearer ([^\s]{1,8192})$/.exec(req.get('authorization')||'')?.[1];
  if(!token)return res.status(401).json({error:{code:'unauthenticated'}});
  req.catalogueToken=token;next();
 });
 const handle=fn=>async(req,res)=>{
  try{await auth.verifyIdToken(req.catalogueToken,true);}
  catch{return res.status(401).json({error:{code:'unauthenticated'}});}
  try{return res.json({apiVersion:'bookstore.v1',data:await fn(req)});}
  catch(e){const candidate=e.statusCode??e.httpStatus;const status=[400,401,403,409,422,503].includes(candidate)?candidate:503;return res.status(status).json({error:{code:status===403?'forbidden':status===409?'preview_conflict':status===401?'unauthenticated':status===400?'invalid_request':'catalogue_unavailable'}});}
 };
 router.get('/capabilities',handle(req=>repository.getCapabilities(req.catalogueToken)));
 router.get('/feed/preview',handle(req=>feed.adminPreview(req.catalogueToken)));
 router.post('/feed/approve',express.json({limit:'8kb',strict:true}),handle(async req=>{
  const body=req.body;
  if(!body||Array.isArray(body)||Object.keys(body).sort().join(',')!=='digest,guardRevision'||typeof body.digest!=='string'||!/^[a-f0-9]{64}$/.test(body.digest)||!Number.isSafeInteger(body.guardRevision)||body.guardRevision<0)
   throw Object.assign(new Error('Invalid approval.'),{statusCode:400});
  return {revision:await feed.approve(req.catalogueToken,body.digest,body.guardRevision)};
 }));
 router.use((req,res)=>res.status(404).json({error:{code:'not_found'}}));
 router.use((error,req,res,next)=>res.status(error.status===413?413:400).json({error:{code:'invalid_body'}}));
 return router;
}
