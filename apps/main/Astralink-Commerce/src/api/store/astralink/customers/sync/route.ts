import type { MedusaResponse } from '@medusajs/framework/http'
import { Modules } from '@medusajs/framework/utils'
import { getFirestore } from 'firebase-admin/firestore'
import { getFirebaseAdminApp } from '../../../../../lib/firebase-auth'
import { CustomerIdentityRegistry } from '../../../../../lib/customer-identity-registry'
import { customerIdentityEmail } from '../../../../../lib/customer-identity'
import type { FirebaseAuthenticatedRequest } from '../../../../middlewares'

/**
 * GET /store/astralink/customers/sync
 *
 * Returns the bound Medusa customer record for the verified Firebase UID if one exists.
 */
export async function GET(
  req: FirebaseAuthenticatedRequest,
  res: MedusaResponse,
): Promise<void> {
  const firebaseUser = req.firebaseUser
  if (!firebaseUser) {
    res.status(401).json({ error: 'Firebase Authentication required.' })
    return
  }

  const databaseId = (process.env.ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID || '').trim()
  if (!databaseId || !/^(?:\(default\)|[a-z][a-z0-9-]{2,62})$/.test(databaseId)) {
    res
      .status(503)
      .json({ error: 'Customer identity registry is unavailable.', code: 'customer_registry_unavailable' })
    return
  }

  try {
    const db = getFirestore(getFirebaseAdminApp(), databaseId)
    const snap = await db.doc(`medusa_customer_identities/${firebaseUser.uid}`).get()
    const data = snap.data() as { status?: string; medusaCustomerId?: string } | undefined
    if (!snap.exists || data?.status !== 'bound' || typeof data.medusaCustomerId !== 'string') {
      res.status(200).json({ synced: false, customer: null })
      return
    }
    const customerModule = req.scope.resolve(Modules.CUSTOMER)
    const customer = await customerModule.retrieveCustomer(data.medusaCustomerId)
    if (customer.metadata?.firebase_uid !== firebaseUser.uid) {
      res.status(409).json({
        error: 'Customer identity requires account reconciliation.',
        code: 'customer_identity_conflict',
      })
      return
    }
    res.status(200).json({ synced: true, customer })
  } catch {
    res.status(503).json({
      error: 'Customer identity lookup unavailable right now.',
      code: 'customer_registry_unavailable',
    })
  }
}

/**
 * POST /store/astralink/customers/sync
 *
 * Keeps Firebase Authentication as the primary customer auth system while syncing
 * a lightweight Medusa Customer profile keyed by `metadata.firebase_uid`.
 * No password or Medusa auth identity is ever created for storefront customers.
 */
export async function POST(
  req: FirebaseAuthenticatedRequest,
  res: MedusaResponse,
): Promise<void> {
  const firebaseUser = req.firebaseUser
  if (!firebaseUser) {
    res.status(401).json({ error: 'Firebase Authentication required.' })
    return
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
    string,
    unknown
  >

  const displayName =
    (typeof body.displayName === 'string' && body.displayName.trim().slice(0, 120)) ||
    firebaseUser.name ||
    'Astralink Customer'
  const [firstName, ...restName] = displayName.split(/\s+/)
  const lastName = restName.join(' ')

  const email = customerIdentityEmail(firebaseUser)

  const phone =
    firebaseUser.phoneNumber ||
    (typeof body.phone === 'string' ? body.phone.trim().slice(0, 24) : undefined)

  const databaseId=(process.env.ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID||'').trim()
  if(!databaseId || !/^(?:\(default\)|[a-z][a-z0-9-]{2,62})$/.test(databaseId)){
    res.status(503).json({error:'Customer identity registry is unavailable.',code:'customer_registry_unavailable'})
    return
  }
  try {
    const registry=new CustomerIdentityRegistry(getFirestore(getFirebaseAdminApp(),databaseId))
    const customerModule=req.scope.resolve(Modules.CUSTOMER)
    const claim=await registry.claim(firebaseUser.uid,email)
    if(claim.kind==='conflict'){
      res.status(409).json({error:'Customer identity requires account reconciliation.',code:'customer_identity_conflict'})
      return
    }
    if(claim.kind==='bound'){
      const matched=await customerModule.retrieveCustomer(claim.customerId)
      if(matched.metadata?.firebase_uid!==firebaseUser.uid){
        res.status(409).json({error:'Customer identity requires account reconciliation.',code:'customer_identity_conflict'})
        return
      }
      const updated=await customerModule.updateCustomers(matched.id,{
        first_name:firstName,last_name:lastName||matched.last_name||'',...(phone?{phone}:{}),
      })
      res.status(200).json({customer:updated})
      return
    }
    // Existing Medusa metadata alone is not proof of a trusted legacy association.
    // A pending claim is never auto-released after an unknown provider outcome.
    const existing=await customerModule.listCustomers({email})
    if(existing.length){
      res.status(409).json({error:'Existing customer requires controlled account reconciliation.',code:'customer_identity_conflict'})
      return
    }
    const created=await customerModule.createCustomers({
      email,first_name:firstName,last_name:lastName,...(phone?{phone}:{}),
      metadata:{firebase_uid:firebaseUser.uid,auth_method:firebaseUser.authMethod,synced_at:new Date().toISOString()},
    })
    await registry.bind(firebaseUser.uid,claim.nonce,created.id)
    res.status(201).json({customer:created})
  } catch {
    res.status(503).json({error:'Customer identity synchronization unavailable; contact support if the issue persists.',code:'customer_registry_unavailable'})
  }
}
