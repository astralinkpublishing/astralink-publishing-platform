import {manageRoyaltyAccess,readExistingRoyalties} from '../../admin/server/author-identity/royalty-access.mjs';
import {createCrmAndRegistrationApiHandler} from '../../admin/server/crm/apiHandler.mjs';
import {createWorkflowRoutes} from '../../admin/server/ppms/apiHandler.mjs';
import {hasCapability} from '../../admin/server/foundation/auth.mjs';

import {createProjectWorkflow} from '../../admin/server/ppms/workflow.mjs';
import {BackendHttpError,resolveVerifiedActorFromRequest} from '../../admin/server/foundation/auth.mjs';
import type {createUnicodeAgreementPdfRenderer} from '../../admin/server/publishing-requests/unicode-agreement-pdf.mjs';
import type {createBucketFileAdapter} from '../../admin/server/submissions/private-files.mjs';
import type {RequestHandler} from 'express';
import type {Auth} from 'firebase-admin/auth';
import type {Firestore} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
import {createPublishingDbAdapter} from '../../admin/server/foundation/firebase.mjs';
import {createPublishingRequestApiHandler} from '../../admin/server/publishing-requests/apiHandler.mjs';
import {createOfflineDirectSigningService} from '../../admin/server/publishing-requests/offlineSigningService.mjs';
import {createAuthorIdentityApiHandler} from '../../admin/server/author-identity/apiHandler.mjs';
import {createCommercialRoutes} from '../../admin/server/commercial/apiHandler.mjs';
import {createPlansAndEnquiriesService} from '../../admin/server/plans/plansAndEnquiriesService.mjs';
import {createRazorpayAndInvoiceService} from '../../admin/server/finance/razorpayAndInvoiceService.mjs';
import {createWritingChallengesService} from '../../admin/server/challenges/writingChallengesService.mjs';
import {
  ENABLE_PUBLIC_ZERO_TEST_PLAN,
  PUBLIC_ZERO_TEST_PLAN,
  PUBLISHING_PLANS,
} from '../src/data/publishingData';

// Use the same static catalogue as Main. Prices are in paise, before GST.
// Any change to the terms invalidates stale selections on the client.
export function websitePlans() {
  const catalogPlans = ENABLE_PUBLIC_ZERO_TEST_PLAN
    ? [...PUBLISHING_PLANS, PUBLIC_ZERO_TEST_PLAN]
    : PUBLISHING_PLANS;
  return Object.fromEntries(catalogPlans.map(plan=>{
    const isPublicZeroTest = ENABLE_PUBLIC_ZERO_TEST_PLAN && plan.id === PUBLIC_ZERO_TEST_PLAN.id && plan.priceNumeric === 0;
    const sanitizeCurrency = (value: string) => value.replace(/₹\s*/g, 'INR ');
    const terms={
      planId:plan.id,planName:plan.name,active:true,currency:'INR',
      basePricePaise:plan.priceNumeric*100,royaltyTerms:sanitizeCurrency(plan.royalty),
      includedServices:plan.features.map(sanitizeCurrency),deliverables:[],publishingTimeline:isPublicZeroTest?'Live testing workflow':'',
      includedAuthorCopies:Number.parseInt(plan.comparison.authorCopies,10)||0,
      ...(isPublicZeroTest?{isInternalTestPlan:true,excludeFromCommercialReporting:true}:{}),
    };
    return [plan.id,{...terms,version:createHash('sha256').update(JSON.stringify(terms)).digest('hex').slice(0,16)}];
  }));
}

// Explicit staff routes only. Each service also checks the actor and record scope.
function staffRoute(method:string, path:string, signing:boolean) {
  if(path==='admin/promo-codes'&&(method==='GET'||method==='POST'))return 'agreement';
  if(method==='GET'){
    if(path==='admin/challenges')return 'challenges';
    if(path==='finance/ledger')return 'finance';
    if(path==='admin/plan-catalog'||path==='enquiries')return 'plans';
    if(path==='certificate-settings'||path==='publishing-certificates')return 'identity';
    if(path==='royalty-book-configs')return 'identity';
    if(path==='support-tickets')return 'identity';
    if(path==='publishing-operations/dashboard')return 'operations';
    if(path==='commercial/dashboard')return 'commercial';
    if(/^(crm\/(authors|leads)(\/[\w-]+)?|crm\/audit\/[\w-]+|author-registrations(\/[\w-]+)?|author-identities\/[\w-]+)$/.test(path))return 'crm';
    if(/^(authors(\/[\w-]+\/profile)?|author-accounts\/[\w-]+(\/audit)?)$/.test(path))return 'identity';
    if(/^(agreement-plans|publishing-requests(\/[\w-]+(\/audit|\/production-scope)?)?)$/.test(path))return 'agreement';
  }
  if(method==='PUT' && path==='admin/challenges')return 'challenges';
  if(method==='PUT' && path==='finance/invoice-settings')return 'finance';
  if(method==='PUT' && path==='admin/plan-catalog')return 'plans';
  if(method==='PUT' && (path==='certificate-settings'||/^publishing-certificates\/[\w-]+$/.test(path)))return 'identity';
  if(method==='PUT' && /^royalty-book-configs\/[\w-]+$/.test(path))return 'identity';
  if(method==='PATCH'){
    if(/^admin\/challenge-entries\/[\w-]+$/.test(path))return 'challenges';
    if(/^enquiries\/[\w-]+$/.test(path))return 'plans';
    if(/^support-tickets\/[\w-]+$/.test(path))return 'identity';
    if(/^crm\/leads\/[\w-]+$/.test(path))return 'crm';
    if(/^publishing-requests\/[\w-]+(\/(review|agreement|legal-draft))?$/.test(path))return 'agreement';
    if(/^authors\/[\w-]+\/(profile|public-visibility|bio)$/.test(path))return 'identity';
  }
  if(method==='POST'){
    if(/^admin\/challenges\/[\w-]+\/(offline-entry|bulk-certificates)$/.test(path))return 'challenges';
    if(path==='finance/offline-payments'||path==='finance/other-income')return 'finance';
    if(path==='support-tickets')return 'identity';
    if(/^crm\/leads(\/[\w-]+\/(consultations|link-request|convert))?$/.test(path))return 'crm';
    if(/^crm\/agreement-authors\/[\w-]+$/.test(path))return 'crm';
    if(/^authors\/[\w-]+\/(bank-verification|royalty-access|activate-profile-from-agreement)$/.test(path))return 'identity';
    if(/^author-accounts\/[\w-]+\/invitations$/.test(path))return 'identity';
    if(signing && /^publishing-requests\/[\w-]+\/direct-signing-link$/.test(path))return 'direct_sign';
    if(signing && /^publishing-requests\/[\w-]+\/publisher-signature$/.test(path))return 'agreement';
    if(/^publishing-requests(\/[\w-]+\/(consultations|messages|agreement-plan|clause-decisions|approve|revisions|cancel|reject|return-to-author))?$/.test(path))return 'agreement';
  }
  return null;
}
export function authorApi(native:Firestore, auth:Auth, projectId:string,
  privateStorage?:ReturnType<typeof createBucketFileAdapter>, enableSigning=false,
  agreementPdfRenderer?:ReturnType<typeof createUnicodeAgreementPdfRenderer>, staffWorkspace=false):RequestHandler {
  const firstPartySigningEnabled=enableSigning&&Boolean(privateStorage);
  const db=createPublishingDbAdapter(native);
  const deps={db,auth,projectId,planCatalog:websitePlans(),firstPartySigningEnabled,
    internalTestPlan:{promoActivation:staffWorkspace&&firstPartySigningEnabled,publicZeroPlanActivation:ENABLE_PUBLIC_ZERO_TEST_PLAN&&firstPartySigningEnabled,environment:'production',env:{ASTRALINK_ENV:'production'}}};
  const intake=createPublishingRequestApiHandler({...deps,paidTestUid:undefined,signatureVerifier:undefined,
    paymentProvider:undefined,privateStorage,agreementPdfRenderer,clock:undefined,
    idGenerator:undefined,ownerUid:undefined,canonicalSandboxGateway:undefined});
  const identity=createAuthorIdentityApiHandler({...deps,idGenerator:undefined,ownerUid:undefined});
  const commercial=createCommercialRoutes(deps);
  const workflow=createProjectWorkflow(deps);
  const operations=createWorkflowRoutes(deps,workflow);
  const crm=createCrmAndRegistrationApiHandler({db,auth,projectId,clock:undefined,idGenerator:undefined,ownerUid:undefined});
  const seedStaticCatalog = PUBLISHING_PLANS.map((plan, idx) => ({
    planId: plan.id,
    planName: plan.name,
    series: plan.series,
    subtitle: plan.subtitle,
    bestFor: plan.bestFor,
    tagline: plan.subtitle,
    active: true,
    publicOnWebsite: true,
    displayOrder: idx + 1,
    popular: Boolean(plan.featured),
    badgeLabel: plan.badgeText || '',
    enteredPricePaise: plan.priceNumeric * 100,
    mrpPaise: plan.originalPriceNumeric ? plan.originalPriceNumeric * 100 : null,
    discountLabel: plan.discountLabel || '',
    gstMode: 'exclusive_18',
    defaultRoyaltyPct: Number.parseInt(plan.comparison.royalty, 10) || 100,
    royaltyTerms: plan.royalty,
    supportedFormats: plan.series === 'ebook' ? 'ebook' : 'both',
    includedAuthorCopies: Number.parseInt(plan.comparison.authorCopies, 10) || 0,
    publishingTimeline: plan.series === 'ebook' ? '12-18 Working Days' : '25-30 Working Days',
    includedServices: plan.features,
    excludedServices: plan.excludedFeatures ?? [],
    deliverables: [],
    comparison: {
      ...plan.comparison,
      distribution:
        plan.series === 'ebook'
          ? 'Kindle & Google Play Books'
          : 'Amazon, Flipkart, Kindle & Play Books',
      marketing: plan.comparison.socialMedia || '—',
      support: 'Dedicated Project Manager',
    },
  }));
  const plansService=createPlansAndEnquiriesService({db,planCatalogRef:deps.planCatalog,seedStaticCatalog});
  const financeService=createRazorpayAndInvoiceService({db,planCatalogRef:deps.planCatalog});
  const challengesService=createWritingChallengesService({db});
  const offlineSigningService=createOfflineDirectSigningService({db,privateStorage,agreementPdfRenderer});
  return async (req,res,next)=>{
    if(!req.path.startsWith('/api/v1/'))return next();
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    const path=req.path.slice('/api/v1/'.length);
    const read=req.method==='GET';
    if(read && /^ifsc\/[A-Za-z0-9]{11}$/.test(path)){
      const result=await identity({method:req.method,url:req.originalUrl,headers:req.headers,body:null});
      return res.status(result.status).json(result.body);
    }
    if(read && /^public\/certificates\/[A-Za-z0-9-]+$/.test(path)){
      const result=await identity({method:req.method,url:req.originalUrl,headers:req.headers,body:null});
      return res.status(result.status).json(result.body);
    }
    const pubSignGet = read ? path.match(/^public\/agreement-signing\/([A-Za-z0-9_-]{20,120})$/) : null;
    const pubSignPost = req.method==='POST' ? path.match(/^public\/agreement-signing\/([A-Za-z0-9_-]{20,120})\/sign$/) : null;
    if(pubSignGet || pubSignPost){
      try{
        if(pubSignGet) return res.json(await offlineSigningService.getPublicAgreementByToken(pubSignGet[1]));
        return res.json(await offlineSigningService.submitPublicAgreementSignature(pubSignPost![1],req.body??{}));
      }catch(error){
        if(error instanceof BackendHttpError)return res.status(error.status).json({code:error.code,error:error.message});
        return res.status(503).json({code:'SIGNING_UNAVAILABLE',error:'Direct signing service unavailable.'});
      }
    }
    if(req.method==='POST' && path==='webhooks/razorpay'){
      try{
        const sig=String(req.headers['x-razorpay-signature']??'');
        const rawBuf=(req as unknown as {rawBody?:Buffer|string}).rawBody;
        const rawText=Buffer.isBuffer(rawBuf)?rawBuf.toString('utf8'):typeof rawBuf==='string'?rawBuf:typeof req.body==='string'?req.body:JSON.stringify(req.body??{});
        return res.json(await financeService.handleRazorpayWebhook(rawText,sig));
      }catch(error){
        if(error instanceof BackendHttpError)return res.status(error.status).json({code:error.code,error:error.message});
        return res.status(503).json({code:'WEBHOOK_UNAVAILABLE'});
      }
    }
    if(read && path==='public/writing-challenges'){
      try{
        return res.json(await challengesService.getPublicChallenges());
      }catch(error){
        if(error instanceof BackendHttpError)return res.status(error.status).json({code:error.code,error:error.message});
        return res.status(503).json({code:'CHALLENGES_UNAVAILABLE'});
      }
    }
    if((read && path==='public/publishing-plans') || (req.method==='POST' && (path==='public/promo-quote'||path==='public/enquiries'))){
      try{
        if(read && path==='public/publishing-plans') return res.json(await plansService.getPublicPlans());
        if(path==='public/promo-quote') return res.json(await plansService.quotePublicPromo(req.body??{}));
        return res.status(201).json(await plansService.submitPublicEnquiry(req.body??{}));
      }catch(error){
        if(error instanceof BackendHttpError)return res.status(error.status).json({code:error.code,error:error.message});
        return res.status(503).json({code:'PUBLISHING_UNAVAILABLE'});
      }
    }
    const submit=req.method==='POST';
    const patch=req.method==='PATCH';
    const profile=(read&&/^author-portal\/(profile|workspace|support-tickets|royalty-book-configs|certificates|projects\/[\w-]+)$/.test(path))||(patch&&path==='author-portal/profile')||(submit&&/^author-portal\/support-tickets(\/[\w-]+\/replies)?$/.test(path));
    const activate=submit&&firstPartySigningEnabled&&(staffWorkspace||ENABLE_PUBLIC_ZERO_TEST_PLAN)&&/^publishing-requests\/[\w-]+\/zero-due-test-settlement$/.test(path);
    const payments=activate||read&&(/^publishing-projects\/[\w-]+\/commercial\/schedule$/.test(path)||
      /^publishing-requests\/[\w-]+\/(payment-summary|financial-records(?:\/[\w-]+)?)$/.test(path));
    const review=(read||submit)&&/^publishing-requests\/[\w-]+\/agreement-review$/.test(path);
    const invite=submit&&path==='author-invitations/accept';
    const comment=submit&&/^publishing-requests\/[\w-]+\/customization-comments$/.test(path);
    const sign=submit&&firstPartySigningEnabled&&/^publishing-requests\/[\w-]+\/author-signature$/.test(path);
    const pdf=read&&privateStorage&&/^publishing-requests\/[\w-]+\/agreement-pdf\/[1-9][0-9]*$/.test(path);
    const createBook=submit&&path==='publishing-projects'&&(staffWorkspace||req.body?.royaltyOnly!==true);
    // The identity handler enforces finance:manage and verifies manual transfers.
    const statement=submit&&/^authors\/[\w-]+\/royalties$/.test(path)&&
      (['create','edit','publish'].includes(req.body?.action)||
        (staffWorkspace&&['process','settle','batch','reverse'].includes(req.body?.action)));
    const staff=staffWorkspace && staffRoute(req.method,path,firstPartySigningEnabled);
    const royaltyAdmin=submit&&staffWorkspace&&path==='admin/royalty-access';
    const authorChallenges=(read&&path==='author-portal/challenges')||(req.method==='PUT'&&/^author-portal\/challenges\/[\w-]+\/writeup$/.test(path))||(submit&&(/^challenges\/[\w-]+\/checkout-order$/.test(path)||path==='challenges/checkout-verify'));
    const authorFinance=(read&&path==='author-portal/invoices')||(submit&&(path==='author-portal/payments/create-order'||path==='author-portal/payments/verify'));
    const royaltySelf=submit&&path==='account/existing-royalties';
    const allowed=authorChallenges||authorFinance||royaltyAdmin||royaltySelf||staff||createBook||statement||sign||pdf||profile||payments||review||invite||comment||
      (read&&['website-publishing-plans','my-agreement-requests','agreement-reviews'].includes(path))||
      (submit&&(path==='website-promo-quote'||path==='website-publishing-requests'||/^publishing-requests\/[\w-]+\/(clause-proposals|author-resubmit)$/.test(path)));
    if(!allowed)return res.status(404).json({code:'NOT_FOUND'});
    if(!req.headers.authorization)return res.status(401).json({code:'UNAUTHENTICATED'});
    const url=new URL(req.originalUrl,'https://astralink.in');
    if(url.pathname!==req.path)return res.status(400).json({code:'INVALID_PATH'});
    try{
      if(royaltyAdmin||royaltySelf){
        const actor=await resolveVerifiedActorFromRequest({...deps,headers:req.headers,ownerUid:undefined});
        return res.json(royaltyAdmin ? await manageRoyaltyAccess(db,actor,req.body) : await readExistingRoyalties(db,actor));
      }
      if(['website-publishing-plans','website-promo-quote','website-publishing-requests','admin/promo-codes','agreement-plans','finance/offline-payments','author-portal/payments/verify'].includes(path)){
        await plansService.ensurePlanCatalogHydrated();
      }
      if(authorChallenges){
        const actor=await resolveVerifiedActorFromRequest({...deps,headers:req.headers,ownerUid:undefined});
        if(read && path==='author-portal/challenges') return res.json(await challengesService.listMyChallengeEntries(actor));
        const writeupMatch=path.match(/^author-portal\/challenges\/([\w-]+)\/writeup$/);
        if(writeupMatch && req.method==='PUT') return res.json(await challengesService.submitMyChallengeWriteup(actor,writeupMatch[1],req.body??{}));
        const orderMatch=path.match(/^challenges\/([\w-]+)\/checkout-order$/);
        if(orderMatch && submit) return res.json(await challengesService.createParticipantCheckoutOrder(actor,orderMatch[1],req.body??{}));
        if(path==='challenges/checkout-verify' && submit) return res.json(await challengesService.verifyParticipantCheckoutPayment(actor,req.body??{}));
        return res.status(404).json({code:'NOT_FOUND'});
      }
      if(authorFinance){
        const actor=await resolveVerifiedActorFromRequest({...deps,headers:req.headers,ownerUid:undefined});
        if(read && path==='author-portal/invoices') return res.json(await financeService.listAuthorInvoicesAndBalance(actor));
        if(path==='author-portal/payments/create-order') return res.json(await financeService.createAuthorRazorpayOrder(actor,req.body??{}));
        return res.json(await financeService.verifyAuthorRazorpayPayment(actor,req.body??{}));
      }
      if(staff){
        const actor=await resolveVerifiedActorFromRequest({...deps,headers:req.headers,ownerUid:undefined});
        if(!hasCapability(actor,'publishing_request:read_all'))return res.status(403).json({code:'FORBIDDEN'});
        if(staff==='direct_sign'){
          const dsMatch=path.match(/^publishing-requests\/([\w-]+)\/direct-signing-link$/);
          if(dsMatch && req.method==='POST') return res.json(await offlineSigningService.issueDirectSigningLink(actor,dsMatch[1]));
          return res.status(404).json({code:'NOT_FOUND'});
        }
        if(staff==='challenges'){
          if(path==='admin/challenges' && req.method==='GET') return res.json(await challengesService.listStaffChallenges(actor));
          if(path==='admin/challenges' && req.method==='PUT') return res.json(await challengesService.saveStaffChallenge(actor,req.body??{}));
          const offMatch=path.match(/^admin\/challenges\/([\w-]+)\/offline-entry$/);
          if(offMatch && req.method==='POST') return res.status(201).json(await challengesService.addStaffOfflineParticipant(actor,offMatch[1],req.body??{}));
          const bulkMatch=path.match(/^admin\/challenges\/([\w-]+)\/bulk-certificates$/);
          if(bulkMatch && req.method==='POST') return res.json(await challengesService.bulkIssueChallengeCertificates(actor,bulkMatch[1]));
          const revMatch=path.match(/^admin\/challenge-entries\/([\w-]+)$/);
          if(revMatch && req.method==='PATCH') return res.json(await challengesService.reviewStaffChallengeEntry(actor,revMatch[1],req.body??{}));
          return res.status(404).json({code:'NOT_FOUND'});
        }
        if(staff==='finance'){
          if(path==='finance/ledger' && req.method==='GET') return res.json(await financeService.getStaffLedger(actor));
          if(path==='finance/invoice-settings' && req.method==='PUT') return res.json(await financeService.saveInvoiceSettings(actor,req.body??{}));
          if(path==='finance/offline-payments' && req.method==='POST') return res.status(201).json(await financeService.recordStaffOfflinePayment(actor,req.body??{}));
          if(path==='finance/other-income' && req.method==='POST') return res.status(201).json(await financeService.addStaffMiscOtherIncome(actor,req.body??{}));
          return res.status(404).json({code:'NOT_FOUND'});
        }
        if(staff==='plans'){
          if(path==='admin/plan-catalog' && req.method==='GET') return res.json(await plansService.getStaffCatalog(actor));
          if(path==='admin/plan-catalog' && req.method==='PUT') return res.json(await plansService.saveStaffCatalog(actor,req.body??{}));
          if(path==='enquiries' && req.method==='GET') return res.json(await plansService.listStaffEnquiries(actor));
          const enqMatch = path.match(/^enquiries\/([\w-]+)$/);
          if(enqMatch && req.method==='PATCH') return res.json(await plansService.updateStaffEnquiry(actor,enqMatch[1],req.body??{}));
          return res.status(404).json({code:'NOT_FOUND'});
        }
        if(staff==='operations'||staff==='commercial'){
          const handler=staff==='operations'?operations:commercial;
          await handler(req,url,(status:number,body:unknown)=>res.status(status).json(body));
          if(!res.headersSent)res.status(404).json({code:'NOT_FOUND'});
          return;
        }
        const handler=staff==='identity'?identity:staff==='crm'?crm:intake;
        const result=await handler({method:req.method,url:req.originalUrl,headers:req.headers,body:req.body});
        return res.status(result.status).json(result.body);
      }
      if(createBook){
        const actor=await resolveVerifiedActorFromRequest({...deps,headers:req.headers,ownerUid:undefined});
        const project=await workflow.createProject(actor,req.body??{},req.headers['idempotency-key']);
        return res.status(201).json(project);
      }
      if(payments){
        const handled=await commercial(req,url,(status:number,body:unknown)=>res.status(status).json(body));
        if(!handled&&!res.headersSent)res.status(404).json({code:'NOT_FOUND'});
        return;
      }
      // Names, comment type and channel are derived from the authenticated actor.
      if(comment && staffWorkspace){
        const actor=await resolveVerifiedActorFromRequest({...deps,headers:req.headers,ownerUid:undefined});
        if(hasCapability(actor,'publishing_request:review')){
          const result=await intake({method:req.method,url:req.originalUrl,headers:req.headers,body:req.body});
          return res.status(result.status).json(result.body);
        }
      }
      const body=comment?{thread:req.body?.thread,body:req.body?.body,expectedRevision:req.body?.expectedRevision}:req.body;
      const result=await (profile||invite||statement?identity:intake)({method:req.method,url:req.originalUrl,headers:req.headers,body});
      if(result.status===200&&comment)return res.json({saved:true});
      if(result.status===200&&invite&&result.body&&'accepted' in result.body){
        const {accepted,authorId,firebaseUid}=result.body;
        return res.json({accepted,authorId,firebaseUid});
      }
      return res.status(result.status).json(result.body);
    }catch(error){
      if(error instanceof BackendHttpError)return res.status(error.status).json({code:error.code,error:error.message});
      console.error('[author-api]', req.method, path, (error as {code?:unknown})?.code ?? 'unknown', error instanceof Error ? error.message : String(error));
      if(!res.headersSent)res.status(503).json({code:'PUBLISHING_UNAVAILABLE'});
    }
  };
}
