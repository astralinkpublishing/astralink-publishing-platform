import {BackendHttpError, assertAuthorized, resolveVerifiedActorFromRequest} from '../foundation/auth.mjs';
import {boundedPage, documentId} from '../submissions/access.mjs';
import {readJson} from '../submissions/apiHandler.mjs';
import {createCentralIdentityService} from '../author-identity/repository.mjs';
import {createFinanceService, projectPlan} from './finance.mjs';
import {todayIST,scope} from './core.mjs';
import {readSignedCommercialTerms} from './agreement-binding.mjs';
import {createAgreementPaymentService} from './agreement-payments.mjs';
import {createFinancialReviewService} from './financial-review.mjs';
import {isInternalTestRecord} from '../publishing-requests/internal-test-plan.mjs';

async function dashboard(db,actor,clock) {
  assertAuthorized(actor,'finance:manage');
  const query=(name,filters,sort='__name__',range={})=>db.query(name,{filters,sort,direction:'asc',range,limit:51});
  const now=new Date(clock());
  const today=todayIST(now);
  const week=todayIST(new Date(now.getTime()+7*86_400_000));
  const [dues,upcoming,overdue,recon,approvals]=await Promise.all([
    query('project_payment_plans',{status:'outstanding'}),
    query('project_payment_plans',{status:'outstanding'},'nextDueDate',{gte:today,lte:week}),
    query('project_payment_plans',{status:'outstanding'},'nextDueDate',{lt:today}),
    query('project_payment_plans',{reconciliationStatus:'mismatch'}),query('publishing_requests',{stage:'revised_agreement'}),
  ]);
  const excludeTest=rows=>rows.filter(row=>!isInternalTestRecord(row));
  const plans=rows=>excludeTest(rows).filter(row=>row.paymentEnvironment!=='sandbox' && !(row.sandboxPaidPaise>0)).slice(0,50).map(row=>projectPlan(row,clock));
  return {truncated:[dues,upcoming,overdue,recon,approvals].some(rows=>rows.length>50),
    pendingCopyRequests:[],awaitingDispatch:[],dues:plans(dues),
    upcoming:plans(upcoming),overdue:plans(overdue),reconciliation:plans(recon),
    commercialApprovals:excludeTest(approvals).slice(0,50).map(({id,bookTitle,revision,stage})=>({id,bookTitle,revision,stage}))};
}

export function createCommercialRoutes(deps) {
  const finance=createFinanceService(deps);
  const identity=createCentralIdentityService(deps);
  const agreementPayments=createAgreementPaymentService({...deps,finance});
  const financialReview=createFinancialReviewService(deps);
  return async(req,url,reply)=>{
    const match=/^\/api\/v1\/publishing-projects\/([^/]+)\/commercial\/(catalog|pricing|orders|schedule|payments|books|invoice-preview|invoice-review|credit-review|books-review-check|signed-terms)(?:\/([^/]+))?$/.exec(url.pathname);
    const agreementPayment=/^\/api\/v1\/publishing-requests\/([^/]+)\/(payment-summary|razorpay-verify|razorpay-test-checkout|prepare-payment-schedule|zero-due-test-settlement|sandbox-checkout|sandbox-checkout\/recover|financial-records(?:\/[^/]+)?)$/.exec(url.pathname);
    const isDashboard=url.pathname==='/api/v1/commercial/dashboard';
    if (!isDashboard && !match && !agreementPayment) return false;
    if (match && ['catalog','pricing','orders'].includes(match[2])) {
      reply(410,{code:'AUTHOR_COPIES_REMOVED',error:'Author copy ordering is no longer available.'});
      return true;
    }
    try {
      const actor=await resolveVerifiedActorFromRequest({...deps,headers:req.headers});
      if(agreementPayment){
        const id=documentId(agreementPayment[1]);
        const action=agreementPayment[2];
        if(action.startsWith('sandbox-checkout')&&req.headers.origin&&req.headers.origin!==deps.canonicalSandboxGateway?.portalOrigin)
          throw new BackendHttpError(403,'ORIGIN_NOT_ALLOWED','Open sandbox checkout in the Author Portal.');
        if(req.method==='GET'&&action==='payment-summary')reply(200,await agreementPayments.summary(actor,id));
        else if(req.method==='POST'&&action==='razorpay-verify')
          reply(200,await agreementPayments.verifyLinkPayment(actor,id,await readJson(req),req.headers['idempotency-key']));
        else if(req.method==='POST'&&action==='razorpay-test-checkout'&&agreementPayments.checkoutTest)
          reply(200,await agreementPayments.checkoutTest(actor,id,await readJson(req)));
        else if(req.method==='POST'&&action==='prepare-payment-schedule')reply(200,await agreementPayments.prepare(actor,id,await readJson(req),req.headers['idempotency-key']));
        else if(req.method==='POST'&&action==='zero-due-test-settlement')reply(200,await agreementPayments.settleZeroDueTest(actor,id));
        else if(req.method==='GET'&&action==='financial-records')reply(200,await agreementPayments.financialRecords(actor,id,boundedPage(url.searchParams.get('limit'),url.searchParams.get('cursor'))));
        else if(req.method==='GET'&&action.startsWith('financial-records/'))reply(200,await agreementPayments.financialRecord(actor,id,action.slice('financial-records/'.length)));
        else if(req.method==='GET'&&action==='sandbox-checkout')reply(200,await agreementPayments.sandboxDetails(actor,id));
        else if(req.method==='POST'&&action==='sandbox-checkout')reply(200,await agreementPayments.startSandbox(actor,id,await readJson(req),req.headers['idempotency-key']));
        else if(req.method==='POST'&&action==='sandbox-checkout/recover')reply(200,await agreementPayments.recoverSandbox(actor,id));
        else reply(404,{code:'NOT_FOUND'});
      } else if (isDashboard && req.method==='GET') {
        reply(200,await dashboard(deps.db,actor,deps.clock??(()=>new Date())));
      } else if (match) {
        const [,rawId,resource,sub]=match;
        const id=documentId(rawId);
        const key=req.headers['idempotency-key'];
        const method=req.method;
        if(method==='GET'&&!sub&&resource==='signed-terms')reply(200,{terms:await readSignedCommercialTerms(deps.db.getDoc,await scope(deps.db.getDoc,actor,id,'finance:manage',true))});
        else if (method==='GET' && !sub && resource==='payments') reply(200,await finance.history(actor,id,boundedPage(url.searchParams.get('limit'),url.searchParams.get('cursor'))));
        else if (method==='GET' && !sub && ['invoice-review','credit-review'].includes(resource)) reply(200,await financialReview.listReviews(actor,id,resource==='invoice-review'?'invoice':'credit',boundedPage(url.searchParams.get('limit'),url.searchParams.get('cursor'))));
        else if (method==='GET' && !sub && resource==='schedule') reply(200,{plan:await finance.read(actor,id)});
        else if (method==='POST' || method==='PATCH') {
          const body=await readJson(req);
          if (resource==='schedule' && !sub && method==='POST') reply(200,await finance.schedule(actor,id,body,key));
          else if (resource==='payments' && ['offline','zoho','reverse','refund'].includes(sub) && method==='POST') reply(200,
            ['reverse','refund'].includes(sub)?await finance.reversePayment(actor,id,body,key,sub==='refund'):sub==='zoho' ? await identity.afterSettlement(actor,await finance.record(actor,id,body,key,true))
            : await finance.record(actor,id,body,key,false));
          else if (resource==='books' && !sub && method==='POST') reply(200,await identity.afterSettlement(actor,await finance.reconcile(actor,id,body,key)));
          else if (resource==='invoice-preview' && !sub && method==='POST') reply(200,await finance.invoicePreview(actor,id,body));
          else if (resource==='invoice-review' && !sub && method==='POST') reply(200,await financialReview.saveInvoiceReview(actor,id,body,key));
          else if (resource==='credit-review' && !sub && method==='POST') reply(200,await financialReview.saveCreditReview(actor,id,body,key));
          else if (resource==='books-review-check' && !sub && method==='POST') reply(200,await financialReview.checkBooksReview(actor,id,body));
          else reply(404,{code:'NOT_FOUND'});
        } else reply(404,{code:'NOT_FOUND'});
      } else reply(404,{code:'NOT_FOUND'});
    } catch (error) {
      if (error instanceof BackendHttpError) reply(error.status,{code:error.code,error:error.message});
      else reply(503,{code:'COMMERCIAL_UNAVAILABLE',error:'Commercial operations are unavailable.'});
    }
    return true;
  };
}
