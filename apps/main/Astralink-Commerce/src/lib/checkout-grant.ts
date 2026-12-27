import {createHash} from 'node:crypto'
import {getFirestore} from 'firebase-admin/firestore'
import {getFirebaseAdminApp} from './firebase-auth'

export async function validateCheckoutGrant(token:unknown, action:'session'|'complete'|'authorize', cartId?:string, total?:number, currency?:string) {
  const databaseId=process.env.ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID
  if(typeof token!=='string'||!/^\w{64}$/.test(token)||!databaseId) throw Error('Missing checkout authorization')
  const db=getFirestore(getFirebaseAdminApp(),databaseId)
  const ref=db.collection('plan_checkout_grants').doc(token)
  return db.runTransaction(async tx=>{
    const grant=(await tx.get(ref)).data()
    if(!grant || grant.expiresAt<=Date.now() || (action==='authorize' ? grant.action!=='session'||!grant.consumed : grant.action!==action||grant.consumed||grant.cartId!==cartId))
      throw Error('Checkout authorization is invalid or expired')
    const id=createHash('sha256').update(grant.intentRef).digest('hex')
    const [intentDoc,orderDoc]=await tx.getAll(db.collection('purchase_intents').doc(id),db.collection('plan_payment_orders').doc(grant.orderId))
    const intent=intentDoc.data(), order=orderDoc.data()
    if(!intent || !order || !order.paymentId || order.status!=='paid' || order.env!=='sandbox' ||
       intent.ownerUid!==order.userId || intent.cart.cartId!==grant.cartId || order.medusaCartId!==grant.cartId ||
       intent.termsHash!==order.termsHash || intent.agreementTermsHash!==order.termsHash ||
       intent.agreementId!==order.agreementId || intent.revalidationRequired || intent.agreementStatus!=='executed' ||
       (intent.agreementExpiresAt && !(Date.parse(intent.agreementExpiresAt)>Date.now())) ||
       order.totalAmount!==order.capturedAmount || order.currency!==order.capturedCurrency ||
       total!==order.totalAmount || currency?.toUpperCase()!==order.currency)
      throw Error('Checkout authorization does not match the purchase')
    if(action!=='authorize') tx.update(ref,{consumed:true})
    return {paymentId:String(order.paymentId),sessionId:String(order.paymentsSessionId),accountId:String(order.providerAccountId)}
  })
}
