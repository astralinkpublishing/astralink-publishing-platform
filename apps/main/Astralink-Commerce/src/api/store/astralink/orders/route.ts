import type { MedusaResponse } from '@medusajs/framework/http'
import { ContainerRegistrationKeys, Modules } from '@medusajs/framework/utils'
import { getFirestore } from 'firebase-admin/firestore'
import { getFirebaseAdminApp } from '../../../../lib/firebase-auth'
import type { FirebaseAuthenticatedRequest } from '../../../middlewares'

const ORDER_QUERY_FIELDS = [
  'id',
  'display_id',
  'customer_id',
  'email',
  'currency_code',
  'status',
  'fulfillment_status',
  'payment_status',
  'subtotal',
  'shipping_total',
  'tax_total',
  'discount_total',
  'total',
  'metadata',
  'created_at',
  'updated_at',
  'items.id',
  'items.title',
  'items.variant_id',
  'items.variant_sku',
  'items.quantity',
  'items.unit_price',
  'items.metadata',
  'shipping_address.*',
  'fulfillments.*',
  'payment_collections.status',
  'payment_collections.amount',
  'payment_collections.captured_amount',
]

/**
 * GET /store/astralink/orders
 *
 * Returns Medusa orders scoped strictly to the authenticated Firebase user's
 * verified Medusa customer binding (or all orders for active Astralink admins).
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

  let customerIdFilter: string | null = null

  if (!firebaseUser.isAdmin) {
    const databaseId = (process.env.ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID || '').trim()
    if (!databaseId || !/^(?:\(default\)|[a-z][a-z0-9-]{2,62})$/.test(databaseId)) {
      res.status(503).json({
        error: 'Customer identity registry is unavailable.',
        code: 'customer_registry_unavailable',
      })
      return
    }

    try {
      const db = getFirestore(getFirebaseAdminApp(), databaseId)
      const snap = await db.doc(`medusa_customer_identities/${firebaseUser.uid}`).get()
      const data = snap.data() as { status?: string; medusaCustomerId?: string } | undefined

      if (!snap.exists || data?.status !== 'bound' || typeof data.medusaCustomerId !== 'string') {
        res.status(200).json({ orders: [] })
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

      customerIdFilter = data.medusaCustomerId
    } catch {
      res.status(503).json({
        error: 'Unable to verify customer order ownership right now.',
        code: 'customer_registry_unavailable',
      })
      return
    }
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: 'order',
    fields: ORDER_QUERY_FIELDS,
    filters: customerIdFilter ? { customer_id: customerIdFilter } : {},
    pagination: { take: 100, skip: 0 },
  })
  res.status(200).json({ orders: orders || [] })
}

