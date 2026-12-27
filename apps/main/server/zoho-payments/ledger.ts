import { createHash, randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { reconcileProviderPaymentStatus, type PlanCheckoutOrder } from './reconciliation';
import type { PurchaseIntentRecord } from '../purchase-intents/types';

const key = (id: string) => createHash('sha256').update(id).digest('hex');
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
type Evidence = Parameters<typeof reconcileProviderPaymentStatus>[1];

// INR values are represented in major units by the provider. Reject rounding
// ambiguity instead of accepting fractions of a paisa or missing evidence.
function minorUnits(value:unknown):number|null {
  if(typeof value!=='number'&&typeof value!=='string')return null;
  const text=String(value).trim();
  if(!/^\d+(?:\.\d{1,2})?$/.test(text))return null;
  const [whole,fraction='']=text.split('.');
  const units=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  return Number.isSafeInteger(units)&&units>0?units:null;
}
const allowedStatuses=new Set(['paid','captured','succeeded','refunded','pending','processing','authorized','initiated','cancelled','canceled','expired','failed']);

export class PaymentLedger {
  constructor(private db: Firestore) {}
  private ref(collection: string, id: string) { return this.db.collection(collection).doc(key(id)); }
  private order(id: string) { return this.db.collection('plan_payment_orders').doc(id); }
  async findSession(id: string) {
    return (await this.ref('plan_payment_sessions',id).get()).get('orderId') as string | undefined;
  }
  async linkedOrder(intentRef: string) {
    const orderId = (await this.ref('plan_checkout_reservations',intentRef).get()).get('orderId');
    return orderId ? (await this.order(orderId).get()).data() as PlanCheckoutOrder | undefined : undefined;
  }
  async reserve(intent: PurchaseIntentRecord, draft: Omit<PlanCheckoutOrder,'paymentsSessionId'>, idempotencyKey: string) {
    const orderId=draft.orderId;
    if(!orderId||!idempotencyKey||draft.idempotencyKey!==idempotencyKey||draft.userId!==intent.ownerUid||
      draft.intentRef!==intent.intentRef||draft.termsHash!==intent.termsHash||draft.agreementId!==intent.agreementId||
      draft.medusaCartId!==intent.cart.cartId||draft.env!=='sandbox'||draft.orderType!=='plan'||
      draft.currency!==intent.cart.currencyCode.toUpperCase()||minorUnits(draft.totalAmount)===null||
      minorUnits(draft.totalAmount)!==minorUnits(intent.cart.total)||!draft.providerAccountId) return false;
    const ref = this.ref('plan_checkout_reservations',intent.intentRef);
    const idem = this.ref('plan_checkout_keys',JSON.stringify([intent.ownerUid,idempotencyKey]));
    return this.db.runTransaction(async tx => {
      const [reservation, usedKey, current] = await tx.getAll(ref,idem,this.ref('purchase_intents',intent.intentRef));
      const latest = current.data();
      if (!latest || latest.ownerUid !== intent.ownerUid || latest.termsHash !== intent.termsHash ||
          latest.cart.cartId !== intent.cart.cartId || latest.revision !== (intent as PurchaseIntentRecord & {revision:number}).revision ||
          !latest.agreementVerifiedAt || latest.revalidationRequired || latest.agreementStatus !== 'executed') return false;
      if (reservation.exists || usedKey.exists) return false;
      const claim = {orderId,ownerUid:intent.ownerUid,intentRef:intent.intentRef,termsHash:intent.termsHash,idempotencyKey};
      // Persist the exact authoritative checkout snapshot before the external request.
      tx.create(ref,{...claim,state:'session_requested',draft:plain(draft),requestedAt:new Date().toISOString()});
      tx.create(idem,claim);
      return true;
    });
  }
  async recordSession(intentRef:string,orderId:string,session:{paymentsSessionId:string;status:string;amount:number;currency:string},accountId:string) {
    return this.db.runTransaction(async tx=>{
      const reservation=this.ref('plan_checkout_reservations',intentRef);
      const claim=await tx.get(reservation),draft=claim.get('draft') as Omit<PlanCheckoutOrder,'paymentsSessionId'>|undefined;
      const sessionId=session.paymentsSessionId;
      if(claim.get('orderId')!==orderId||!draft||draft.providerAccountId!==accountId||
        !/^[A-Za-z0-9_-]{4,128}$/.test(sessionId)||!['created','active','pending'].includes(String(session.status).toLowerCase())||
        session.currency!==draft.currency||minorUnits(session.amount)===null||minorUnits(session.amount)!==minorUnits(draft.totalAmount))
        throw Error('Payment session does not match the durable reservation');
      const orderRef=this.order(orderId),sessionRef=this.ref('plan_payment_sessions',sessionId);
      const [saved,binding]=await tx.getAll(orderRef,sessionRef);
      if(saved.exists){
        if(saved.get('paymentsSessionId')===sessionId&&binding.get('orderId')===orderId&&claim.get('state')==='session_linked')return saved.data() as PlanCheckoutOrder;
        throw Error('Existing payment session requires reconciliation');
      }
      if(binding.exists||claim.get('state')!=='session_requested')throw Error('Checkout session reservation conflict');
      const order:PlanCheckoutOrder={...draft,paymentsSessionId:sessionId,status:'session_created',updatedAt:new Date().toISOString()};
      tx.create(sessionRef,{orderId:order.orderId});
      tx.create(orderRef,plain(order));
      tx.update(reservation,{state:'session_linked',paymentsSessionId:sessionId,linkedAt:new Date().toISOString()});
      return order;
    });
  }
  // Read-only diagnostic for trusted server tooling; do not expose billing snapshots to clients.
  async sessionRecoveryState(intentRef:string) {
    const claim=await this.ref('plan_checkout_reservations',intentRef).get();
    if(!claim.exists)return null;
    return {orderId:claim.get('orderId'),state:claim.get('state')||'legacy_requires_review',requestedAt:claim.get('requestedAt')||null};
  }
  async apply(id: string, evidence: Evidence, env: string, eventId?: string) {
    return this.db.runTransaction(async tx => {
      const ref = this.order(id);
      const order = (await tx.get(ref)).data() as PlanCheckoutOrder | undefined;
      if (!order || order.env !== env || !evidence.paymentsSessionId || order.paymentsSessionId !== evidence.paymentsSessionId)
        throw Error('Payment evidence does not match the saved session');
      const status=String(evidence.status||'').trim().toLowerCase();
      if(!allowedStatuses.has(status)) throw Error('Unknown payment evidence status');
      evidence={...evidence,status,currency:typeof evidence.currency==='string'?evidence.currency.trim().toUpperCase():undefined};
      const event = eventId && this.ref('plan_payment_events',JSON.stringify([env,eventId]));
      if (event) {
        const previous=await tx.get(event);
        if(previous.exists) {
          if(previous.get('orderId')!==id) throw Error('Conflicting provider event reference');
          return {order,duplicate:true,outcome:null};
        }
      }
      const capture = ['paid','captured','succeeded'].includes(evidence.status || '');
      const refund = evidence.status === 'refunded';
      const paymentRef = evidence.paymentId && this.ref('plan_payment_bindings',JSON.stringify([env,evidence.paymentId]));
      const binding = paymentRef ? await tx.get(paymentRef) : null;
      if ((capture || refund) && (!paymentRef || (binding?.exists && binding.get('orderId') !== id))) throw Error('Payment binding mismatch');
      if(capture && (!evidence.paymentId || evidence.currency!==order.currency.toUpperCase() ||
         minorUnits(evidence.amount)===null || minorUnits(evidence.amount)!==minorUnits(order.totalAmount)))
        throw Error('Capture amount or currency mismatch');
      if (order.status === 'refunded' || (order.status === 'paid' && !refund && !capture)) {
        if (event) tx.create(event,{orderId:id,disposition:'superseded'});
        return {order,duplicate:true,outcome:null};
      }
      if ((order.status === 'paid' && capture && evidence.paymentId !== order.paymentId) ||
          (refund && (order.status !== 'paid' || evidence.paymentId !== order.paymentId ||
           evidence.currency !== order.currency.toUpperCase() || minorUnits(evidence.amount)===null || minorUnits(evidence.amount) !== minorUnits(order.capturedAmount)))) {
        if (event) tx.create(event,{orderId:id,disposition:'manual_reconciliation',evidence:plain(evidence)});
        const caseId=JSON.stringify([env,id,eventId||evidence.paymentId||'unidentified',status]);
        tx.set(this.ref('plan_accounting_reconciliation',caseId),{
          orderId:id,env,kind:refund?'refund_evidence_requires_review':'conflicting_capture',
          state:'needs_reconciliation',paymentId:evidence.paymentId||null,providerEventId:eventId||null,
          amount:evidence.amount??null,currency:evidence.currency||null,updatedAt:new Date().toISOString()
        },{merge:true});
        return {order,duplicate:false,outcome:{ok:false,code:'RECONCILIATION_REQUIRED',statusCode:409,message:'Payment requires reconciliation.'}};
      }
      const previous = order.status;
      const outcome = reconcileProviderPaymentStatus(order,evidence);
      if (event) tx.create(event,{orderId:id,code:outcome.code,evidence:plain(evidence)});
      tx.set(ref,plain(order));
      if (outcome.ok && capture && paymentRef) tx.set(paymentRef,{orderId:id});
      // Reconciliation mutates order.status; widen the prior control-flow narrowing.
      const reconciledStatus = order.status as PlanCheckoutOrder['status'];
      if (previous !== reconciledStatus && (reconciledStatus === 'paid' || reconciledStatus === 'refunded')) {
        tx.create(this.ref('plan_payment_outbox',id+'-'+reconciledStatus),{orderId:id,event:reconciledStatus,state:reconciledStatus==='refunded'?'needs_reconciliation':'pending'});
        if(reconciledStatus==='refunded')tx.set(this.ref('plan_accounting_reconciliation',JSON.stringify([env,id,'full-refund'])),{
          orderId:id,env,kind:'full_refund_accounting_review',state:'needs_reconciliation',
          paymentId:order.paymentId||null,providerEventId:eventId||null,amount:evidence.amount??null,currency:evidence.currency||null,
          updatedAt:new Date().toISOString()
        },{merge:true});
      }
      return {order,duplicate:false,outcome};
    });
  }
  async cancel(id: string, uid: string) {
    return this.db.runTransaction(async tx => {
      const ref=this.order(id);
      const order=(await tx.get(ref)).data() as PlanCheckoutOrder;
      if (order.userId !== uid || ['paid','refunded'].includes(order.status)) return null;
      order.status='cancelled';
      order.updatedAt=new Date().toISOString();
      tx.update(ref,{status:order.status,updatedAt:order.updatedAt});
      return order;
    });
  }
  async effect<T>(orderId:string, step:string, perform:()=>Promise<T>, lookup?:()=>Promise<T|null>):Promise<T> {
    const ref=this.ref('plan_settlement_steps',JSON.stringify([orderId,step]));
    const claim=await this.db.runTransaction(async tx=>{
      const [saved,order]=await tx.getAll(ref,this.order(orderId));
      if(order.get('status')!=='paid') throw Error('Order is no longer payable');
      if(saved.exists) return {started:false,data:saved.data()};
      tx.create(ref,{orderId,step,state:'started',startedAt:new Date().toISOString()});
      return {started:true,data:undefined};
    });
    if(claim.data?.state==='completed') return claim.data.result as T;
    const result=claim.started ? await perform() : await lookup?.();
    if(result===undefined || result===null) throw Error('External outcome requires reconciliation by reference');
    await ref.update({state:'completed',result:plain(result),completedAt:new Date().toISOString()});
    return result;
  }
  async sync(id: string, perform: (order:PlanCheckoutOrder)=>Promise<PlanCheckoutOrder>) {
    const lease=randomUUID();
    const task=this.ref('plan_payment_outbox',id+'-paid');
    const ref=this.order(id);
    const claimed=await this.db.runTransaction(async tx=>{
      const [work,saved]=await tx.getAll(task,ref);
      const order=saved.data() as PlanCheckoutOrder;
      if (order.status!=='paid' || !work.exists || work.get('state')==='complete' || (work.get('state')==='processing' && work.get('leaseUntil')>Date.now())) return {order,acquired:false};
      tx.update(task,{state:'processing',lease,leaseUntil:Date.now()+120000,startedAt:new Date().toISOString()});
      return {order,acquired:true};
    });
    if (!claimed.acquired) return claimed.order;
    // An interrupted external operation requires lookup by stable reference before it can be replayed.
    const result=await perform(claimed.order);
    return this.db.runTransaction(async tx=>{
      const [saved,work]=await tx.getAll(ref,task);
      const latest=saved.data() as PlanCheckoutOrder;
      if(work.get('lease')!==lease) return latest;
      const updates:Record<string,unknown>={downstreamSync:result.downstreamSync};
      for(const field of ['medusaOrderId','medusaDisplayId','zohoBooksInvoiceId','zohoBooksInvoiceNumber','zohoBooksInvoiceUrl','zohoBooksCustomerId','zohoBooksStatus','ppmsOnboardingId'] as const)
        if(result[field]!==undefined) updates[field]=result[field];
      const steps=Object.values(result.downstreamSync);
      const state=latest.status!=='paid'||steps.some(step=>step.status==='failed')?'needs_reconciliation':steps.every(step=>step.status==='synced')?'complete':'pending';
      tx.update(ref,plain(updates));
      tx.update(task,{state,updatedAt:new Date().toISOString()});
      return Object.assign(latest,updates);
    });
  }
}
