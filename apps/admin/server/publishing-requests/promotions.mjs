import {assertAuthorized, BackendHttpError} from '../foundation/auth.mjs';
import {appendAuditEventInTransaction, hashPayloadCanonical} from '../foundation/transactions.mjs';
import {INTERNAL_TEST_PLAN_ID} from './internal-test-plan.mjs';
import {paidId} from './paid-test-plan.mjs';

const path='publishing_promotions/catalog';
const invalid=()=>new BackendHttpError(400,'INVALID_PROMO','Check the code, dates, value, use limit and plan.');
const unavailable=()=>new BackendHttpError(409,'PROMO_UNAVAILABLE','This offer is unavailable for this account or plan.');
const codeOf=value=>typeof value==='string'?value.trim().toUpperCase():'';
const eligible=plan=>plan?.active===true && plan.currency==='INR' && plan.planId!==paidId &&
  plan.planId!==INTERNAL_TEST_PLAN_ID && Number.isSafeInteger(plan.basePricePaise) && plan.basePricePaise>0;
const rows=async read=>(await read(path)).data()?.offers??[];
function requireStaff(actor){
  assertAuthorized(actor,'finance:manage');
  assertAuthorized(actor,'author_account:manage');
}
function audit(tx,actor,action,code,at,metadata){
  appendAuditEventInTransaction(tx,{collection:'publishing_promo_audit',entityType:'promotion',
    entityId:code,action,actor,occurredAt:at,metadata});
}

export async function managePromotions(db,actor,catalog,config,at,input){
  requireStaff(actor);
  const plans=Object.values(catalog).filter(eligible).map(({planId,planName,basePricePaise})=>({planId,planName,basePricePaise}));
  const testEnabled=config.promoActivation===true;
  if(input===undefined)return {plans,testEnabled,offers:await rows(db.getDoc)};
  const code=codeOf(input?.code);
  if(!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code))throw invalid();
  return db.runTransaction(async tx=>{
    const offers=await rows(tx.get);
    const current=offers.find(o=>o.code===code);
    if(input.action==='toggle'){
      if(!current||typeof input.active!=='boolean'||input.revision!==current.revision)throw unavailable();
      if(current.test&&input.active&&!testEnabled)throw unavailable();
      const updated={...current,active:input.active,revision:current.revision+1};
      tx.set(path,{offers:offers.map(o=>o.code===code?updated:o)});
      audit(tx,actor,'promo.status',code,at,{active:input.active});
      return {code,active:updated.active};
    }
    const editing=input.action==='edit';
    if(editing&&(!current||input.revision!==current.revision))throw unavailable();
    if(!editing&&(input.action!=='create'||current||offers.length>=100))throw invalid();
    const {kind,value,planId,maxUses,expiresAt}=input;
    const email=typeof input.email==='string'?input.email.trim().toLowerCase():'';
    const test=kind==='percent'&&value===100;
    if(!['percent','fixed'].includes(kind)||!Number.isSafeInteger(value)||value<1||
       (kind==='percent'&&value>100)||!Number.isSafeInteger(maxUses)||maxUses<1||maxUses>10000||
       typeof expiresAt!=='string'||!Number.isFinite(Date.parse(expiresAt))||Date.parse(expiresAt)<=Date.parse(at)||
       (email&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254))||
       (input.email!==undefined&&typeof input.email!=='string')||
       !plans.some(p=>(planId==='*'||planId===p.planId)&&(kind!=='fixed'||value<p.basePricePaise)))throw invalid();
    if(test&&(!testEnabled||!email||maxUses!==1||planId==='*'))throw unavailable();
    if(current && (current.uses>maxUses || (test && current.uses && current.email!==email)))throw invalid();
    const offer={code,kind,value,planId,maxUses,expiresAt:new Date(expiresAt).toISOString(),email,
      test,active:current?.active??true,revision:(current?.revision??0)+1,uses:current?.uses??0,recent:current?.recent??[]};
    tx.set(path,{offers:editing?offers.map(o=>o.code===code?offer:o):[offer,...offers]});
    audit(tx,actor,editing?'promo.edited':'promo.created',code,at,{kind,value,planId,maxUses,expiresAt,test});
    return {code,active:offer.active};
  });
}

export async function hasFullRedemption(tx,request){
  const {promotion,authorUid:uid,authorEmail:email}=request;
  if(!promotion?.test||!uid||!email)return false;
  for(const key of [{uid},{email}]){
    const use=(await tx.get('publishing_promo_uses/'+hashPayloadCanonical({code:promotion.code,...key}))).data();
    if(use?.test!==true||use.requestId!==request.id||use.planId!==promotion.planId||
       use.discountPaise!==promotion.originalPaise)return false;
  }
  return true;
}

export async function pricePromotion(tx,actor,catalog,input,now,promoActivation=false,requestId=null){
  const code=codeOf(input.promoCode);
  const plan=Object.hasOwn(catalog,input.planId)?catalog[input.planId]:null;
  if(!actor.emailVerified||!actor.email||!['customer','author'].includes(actor.role)||
    !eligible(plan)||String(plan.version)!==input.planVersion||!code)throw unavailable();
  const offers=await rows(tx.get);
  const offer=offers.find(o=>o.code===code);
  const email=actor.email.trim().toLowerCase();
  if(!offer?.active||(requestId&&input.promoRevision!==offer.revision)||offer.uses>=offer.maxUses||Date.parse(offer.expiresAt)<=Date.parse(now)||
      (offer.email&&offer.email!==email)||(offer.planId!=='*'&&offer.planId!==plan.planId)||
      (offer.test&&(!promoActivation||!offer.email||offer.maxUses!==1||offer.planId!==plan.planId)))throw unavailable();
  const original=plan.basePricePaise;
  const discount=offer.kind==='fixed'?offer.value:Math.floor(original*offer.value/100);
  const due=original-discount;
  if(!Number.isSafeInteger(discount)||discount<1||due<0||(due===0)!==offer.test)throw unavailable();
  const locks=[{uid:actor.uid},{email}].map(key=>'publishing_promo_uses/'+hashPayloadCanonical({code,...key}));
  for(const key of locks)if((await tx.get(key)).exists)throw unavailable();
  const quote={code,revision:offer.revision,planId:plan.planId,planVersion:input.planVersion,originalPaise:original,
    discountPaise:discount,payablePaise:due,test:offer.test};
  if(requestId){
    const use={requestId,at:now,revision:offer.revision,test:offer.test,discountPaise:discount,planId:plan.planId};
    for(const key of locks)tx.create(key,use);
    const updated={...offer,uses:offer.uses+1,recent:[use,...offer.recent].slice(0,5)};
    tx.set(path,{offers:offers.map(o=>o.code===code?updated:o)});
    audit(tx,actor,'promo.redeemed',code,now,{requestId,...quote});
  }
  return quote;
}
