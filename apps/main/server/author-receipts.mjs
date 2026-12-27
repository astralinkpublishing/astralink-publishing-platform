import express from 'express';
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {readArchivedAgreement} from '../../admin/server/commercial/agreement-binding.mjs';
import {isInternalTestRecord} from '../../admin/server/publishing-requests/internal-test-plan.mjs';
import {assertAuthenticatedHolder,BackendHttpError,resolveVerifiedActorFromRequest} from '../../admin/server/foundation/auth.mjs';

const reject=()=>{throw new BackendHttpError(409,'PAYMENT_MISMATCH','Payment needs review.');};
const email=value=>typeof value==='string'?value.trim().toLowerCase():'';
const emailHash=value=>createHash('sha256').update(email(value)).digest('hex');
export const paymentReference=(id,revision)=>'AP-'+createHash('sha256').update(JSON.stringify([id,revision])).digest('hex').slice(0,32);

async function owner(read,id,actor){
  assertAuthenticatedHolder(actor);
  const {request,archive,terms,revision}=await readArchivedAgreement(read,id);
  if(!['author','customer'].includes(actor.role)||request.authorUid!==actor.uid||
    archive.authorUid!==actor.uid||archive.authorSignature.uid!==actor.uid||
    !email(actor.email)||email(request.authorEmail)!==email(actor.email)||
    isInternalTestRecord(request)||terms.agreedAmountPaise<=0)reject();
  return {id,revision,uid:actor.uid,emailHash:emailHash(actor.email),amount:terms.agreedAmountPaise,
    receipt:paymentReference(id,revision)};
}

// Sandbox only. A Payment Page reference is customer-entered, so these slips
// never settle an agreement, create a tax invoice or grant portal access.
export function receiptRouter(deps,env=process.env,provider=fetch){
  const router=express.Router();
  if(env.ASTRALINK_RECEIPTS_TEST!=='true')return router;
  const keys=JSON.parse(env.RAZORPAY_TEST_KEYS);
  const secret=env.RAZORPAY_TEST_WEBHOOK_SECRET;
  const uid=env.RAZORPAY_TEST_AUTHOR_UID;
  const url=env.RAZORPAY_TEST_PAGE_URL;
  if(env.ALLOW_LIVE_PAYMENTS==='true'||!/^rzp_test_[a-zA-Z0-9]+$/.test(keys.key_id)||
    typeof keys.key_secret!=='string'||!keys.key_secret.trim()||!uid||
    typeof secret!=='string'||secret.length<24||secret===keys.key_secret||
    !/^https:\/\/(?:pages\.razorpay\.com\/|rzp\.io\/(?:rzp|l)\/)[A-Za-z0-9_-]{1,128}$/.test(url))
    throw Error('Invalid receipt sandbox configuration');
  const {db}=deps;
  const path=ref=>'author_test_receipts/'+ref;
  const auth='Basic '+Buffer.from(keys.key_id+':'+keys.key_secret).toString('base64');
  router.get('/api/v1/publishing-requests/:id/receipts',async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{
      const actor=await resolveVerifiedActorFromRequest({...deps,headers:req.headers});
      if(actor.uid!==uid)return res.sendStatus(404);
      const result=await db.runTransaction(async tx=>{
        const binding=await owner(tx.get,req.params.id,actor);
        const key=path(binding.receipt);
        const current=(await tx.get(key)).data();
        if(!current)tx.create(key,{...binding,transactions:[]});
        else if(current.uid!==uid||current.emailHash!==binding.emailHash||current.amount!==binding.amount||
                current.id!==binding.id||current.revision!==binding.revision)reject();
        const transactions=current?.transactions??[];
        const paidPaise=transactions.reduce((sum,row)=>sum+row.amountPaise-row.refundedPaise,0);
        const duePaise=binding.amount-paidPaise;
        return {test:true,reference:binding.receipt,totalPaise:binding.amount,paidPaise,duePaise,
          transactions,url:duePaise>0&&!transactions.some(t=>t.refundedPaise)?url:null};
      });
      return res.json(result);
    }catch(e){return res.status(e instanceof BackendHttpError?e.status:503).json({code:'RECEIPTS_UNAVAILABLE'});}
  });

  // Both paths verify against the same provider record and payment ID lock.
  async function reconcile(id,{refundEvent=false,expected=null,actor=null}={}){
    const response=await provider('https://api.razorpay.com/v1/payments/'+id,{
      headers:{Authorization:auth},redirect:'error',signal:AbortSignal.timeout(5000)});
    if(response.status===404&&expected)return false;
    if(!response.ok)throw Error();
    const row=await response.json();
    const ref=row.notes?.agreement_reference;
    if(typeof ref!=='string'||!/^AP-[a-f0-9]{32}$/.test(ref))return false;
    if(expected && expected.receipt!==ref)return false;
    const {amount,amount_refunded:refund}=row;
    if(row.id!==id||row.entity!=='payment'||row.currency!=='INR'||row.captured!==true||
      !Number.isSafeInteger(amount)||amount<=0||!Number.isSafeInteger(refund)||refund<0||refund>amount||
      row.status!==(refund===amount?'refunded':'captured')||row.disputed||
      !Number.isSafeInteger(row.created_at)||row.created_at<=0)reject();
    if(refundEvent&&!refund)reject();
    return db.runTransaction(async tx=>{
      const binding=(await tx.get(path(ref))).data();
      if(!binding||binding.uid!==uid||binding.emailHash!==emailHash(row.email))return false;
      if(expected){
        const current=await owner(tx.get,expected.id,actor);
        if(current.receipt!==ref||binding.id!==current.id||binding.amount!==current.amount||
           binding.revision!==current.revision||binding.emailHash!==current.emailHash)reject();
      }
      const lock='author_test_payment_ids/'+id;
      const previous=(await tx.get(lock)).data();
      if(previous&&previous.reference!==ref)reject();
      const prior=binding.transactions.find(t=>t.id===id);
      if(prior&&(prior.amountPaise!==amount||prior.refundedPaise>refund))reject();
      if(prior&&prior.refundedPaise===refund)return true;
      const transactions=binding.transactions.filter(t=>t.id!==id);
      transactions.push({id,amountPaise:amount,refundedPaise:refund,recordedAt:new Date(row.created_at*1000).toISOString()});
      if(transactions.length>100||transactions.reduce((n,t)=>n+t.amountPaise-t.refundedPaise,0)>binding.amount)reject();
      if(!previous)tx.create(lock,{reference:ref});
      tx.set(path(ref),{...binding,transactions});
      return true;
    });
  }

  router.post('/api/v1/publishing-requests/:id/receipts/verify',express.json({limit:'1kb'}),async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{
      const actor=await resolveVerifiedActorFromRequest({...deps,headers:req.headers});
      if(actor.uid!==uid)return res.sendStatus(404);
      const id=req.body?.paymentId;
      if(typeof id!=='string'||!/^pay_[A-Za-z0-9]{1,64}$/.test(id))return res.sendStatus(400);
      const expected=await owner(db.getDoc,req.params.id,actor);
      if(!(await reconcile(id,{expected,actor})))reject();
      return res.json({verified:true});
    }catch(e){
      return res.status(e instanceof BackendHttpError?e.status:503).json({code:'PAYMENT_NOT_VERIFIED'});
    }
  });

  router.post('/api/v1/webhooks/author-receipts-test',express.raw({type:'application/json',limit:'64kb',inflate:false}),async(req,res)=>{
    const signature=req.get('x-razorpay-signature');
    if(!Buffer.isBuffer(req.body)||!signature||!/^[a-f0-9]{64}$/i.test(signature)||
       !timingSafeEqual(createHmac('sha256',secret).update(req.body).digest(),Buffer.from(signature,'hex')))return res.sendStatus(400);
    try{
      const event=JSON.parse(req.body.toString('utf8'));
      if(!['payment.captured','refund.processed'].includes(event.event))return res.sendStatus(204);
      const id=event.event==='payment.captured'?event.payload?.payment?.entity?.id:event.payload?.refund?.entity?.payment_id;
      if(typeof id!=='string'||!/^pay_[A-Za-z0-9]{1,64}$/.test(id))return res.sendStatus(400);
      await reconcile(id,{refundEvent:event.event==='refund.processed'});
      return res.sendStatus(204);
    }catch{return res.sendStatus(503);}
  });
  return router;
}
