import type {RequestHandler} from 'express';
import type {Auth} from 'firebase-admin/auth';
import type {Firestore} from 'firebase-admin/firestore';
import {createPublishingDbAdapter} from '../../admin/server/foundation/firebase.mjs';
import {createProjectWorkflow} from '../../admin/server/ppms/workflow.mjs';
import {createWorkflowRoutes} from '../../admin/server/ppms/apiHandler.mjs';
import {BackendHttpError,resolveVerifiedActorFromRequest} from '../../admin/server/foundation/auth.mjs';
import {createBookProductionService} from '../../admin/server/ppms/bookProduction.mjs';
import {createSubmissionRoutes,readJson} from '../../admin/server/submissions/apiHandler.mjs';
import type {createBucketFileAdapter} from '../../admin/server/submissions/private-files.mjs';

// Run before express.json. The existing submission service consumes the raw
// stream, verifies project membership and checks bytes before storing them.
export function authorFiles(native:Firestore, auth:Auth, projectId:string,
  privateStorage:ReturnType<typeof createBucketFileAdapter>, staffWorkspace=false):RequestHandler {
  const deps={db:createPublishingDbAdapter(native),auth,projectId,privateStorage,invoiceReviewOnly:true,allowManuscriptReview:true,allowEditorialReview:staffWorkspace};
  const workflow=createProjectWorkflow(deps);
  const handle=createSubmissionRoutes({...deps,onApproved:workflow.onApproved});
  const books=createBookProductionService(deps);
  const handleProduction=createWorkflowRoutes(deps,workflow);
  return async (req,res,next)=>{
    if(!req.path.startsWith('/api/v1/publishing-projects/')) return next();
    const path=req.path.slice('/api/v1/publishing-projects/'.length);
    if(req.method==='GET' && /^[\w-]+\/commercial\/schedule$/.test(path))return next();
    // Keep raw file streams ahead of the JSON parser. Workflow services enforce
    // capabilities, project assignment, revisions and file ownership.
    const editorial=staffWorkspace && (
      (req.method==='GET' && /^[\w-]+(\/history)?$/.test(path)) ||
      (req.method==='POST' && /^[\w-]+\/production\/(draft-parts|publishing)$/.test(path)));
    const briefReview=staffWorkspace && req.method==='PATCH' &&
      /^[\w-]+\/submissions\/cover_brief\/[\w-]+$/.test(path);
    const production=(req.method==='GET' && /^[\w-]+\/production$/.test(path)) ||
      (req.method==='POST' && /^[\w-]+\/production\/draft-parts\/[\w-]+\/decision$/.test(path));
    const cover=req.method==='POST' && /^([\w-]+)\/production\/cover$/.exec(path);
    const proof=req.method==='PATCH' && /^([\w-]+)\/advance$/.exec(path);
    const isbnRoute=staffWorkspace && req.method==='POST' && /^([\w-]+)\/production\/isbn$/.exec(path);
    const allowed=isbnRoute || editorial || briefReview || cover || proof || production || (['GET','POST'].includes(req.method) &&
      /^[\w-]+\/(files|submissions\/(manuscript|profile_update|cover_brief|author_correction))$/.test(path)) ||
      (['GET','PUT'].includes(req.method) && /^[\w-]+\/files\/[\w-]+\/content$/.test(path)) ||
      (req.method==='PATCH' && !!req.headers.authorization && /^[\w-]+\/submissions\/(manuscript|author_correction)\/[\w-]+$/.test(path)) ||
      (req.method==='PATCH' && !!req.headers.authorization && /^[\w-]+\/files\/[\w-]+\/review$/.test(path)) ||
      (req.method==='POST' && /^[\w-]+\/files\/[\w-]+\/download-grant$/.test(path));
    if(!allowed) return res.status(404).json({code:'NOT_FOUND'});
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    if(!req.headers.authorization) return res.status(401).json({code:'UNAUTHENTICATED'});
    try {
      const url=new URL(req.originalUrl,'https://astralink.in');
      if(url.pathname!==req.path) return res.status(400).json({code:'INVALID_PATH'});
      if(isbnRoute){
        const actor=await resolveVerifiedActorFromRequest({...deps,headers:req.headers});
        const body=await readJson(req);
        if(!['admin','owner_super_admin','publishing_ops'].includes(actor.role)||!['mark_applied','record_received','mark_not_required','set_availability','configure_formats','admin_update_isbn'].includes(body?.action))
          return res.status(403).json({code:'FORBIDDEN'});
        const fields=body.action==='mark_applied'
          ? {applicationDate:body.applicationDate,applicationRef:body.applicationRef}
          : body.action==='record_received'
            ? {isbnNumber:body.isbnNumber,allotmentFileId:body.allotmentFileId}
            : body.action==='set_availability'
              ? {available:Boolean(body.available)}
              : body.action==='configure_formats'
                ? {mode:body.mode}
                : body.action==='admin_update_isbn'
                  ? {
                      format:body.format,
                      language:body.language,
                      status:body.status,
                      isbnNumber:body.isbnNumber,
                      allotmentFileId:body.allotmentFileId,
                      applicationDate:body.applicationDate,
                      applicationRef:body.applicationRef,
                    }
                  : {};
        const result=await books.updateIsbn(actor,isbnRoute[1],{action:body.action,editionId:body.editionId,...fields},
          req.headers['idempotency-key'],true);
        return res.json(result);
      }
      // Staff may send a proof but only the author can decide it.
      if(cover || proof){
        const actor=await resolveVerifiedActorFromRequest({...deps,headers:req.headers});

        const body=await readJson(req);
        const key=req.headers['idempotency-key'];
        if(actor.role!=='author'){
          if(staffWorkspace && cover && ['upload_sample','send_samples','set_work_status'].includes(body.action)){
            return res.json(await books.updateCover(actor,cover[1],body,key));
          }
          if(staffWorkspace && proof && (body.milestone==='author_proof' ? body.decision==='awaiting_author' :
            ['editing','proofreading','interior_layout','cover_design'].includes(body.milestone))){
            return res.json(await workflow.update(actor,proof[1],'advance',body,key));
          }
          return res.status(403).json({code:'FORBIDDEN'});
        }
        if(cover && ['author_response','save_preferences'].includes(body.action)){
          const result=await books.updateCover(actor,cover[1],body,key);
          return res.json(result);
        }
        if(proof && body.milestone==='author_proof' && ['approved','changes_requested'].includes(body.decision)){
          const result=await workflow.update(actor,proof[1],'advance',body,key);
          return res.json(result);
        }
        return res.status(403).json({code:'FORBIDDEN'});
      }
      const reply=(status:number,body:unknown)=>res.status(status).json(body);
      const handled=production || editorial ? await handleProduction(req,url,reply) : await handle(req,res,url,reply);
      if(!handled && !res.headersSent) res.status(404).json({code:'NOT_FOUND'});
    } catch (error) {
      if(error instanceof BackendHttpError && !res.headersSent)
        return res.status(error.status).json({code:error.code,error:error.message});
      if(!res.headersSent) res.status(503).json({code:'SUBMISSION_UNAVAILABLE'});
    }
  };
}
