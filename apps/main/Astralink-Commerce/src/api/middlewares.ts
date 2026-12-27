import {validateCheckoutGrant} from '../lib/checkout-grant'
import {
  defineMiddlewares,
  type MedusaNextFunction,
  type MedusaRequest,
  type MedusaResponse,
} from '@medusajs/framework/http'
import { validInternalCommerceToken } from '../lib/internal-commerce-token'
import { ContainerRegistrationKeys, Modules } from '@medusajs/framework/utils'
import {
  cartRequiresPublishingAgreement,
  type CartLikeForAgreementCheck,
} from '../lib/agreement-guard'
import { verifyFirebaseBearerToken, type VerifiedFirebaseUser } from '../lib/firebase-auth'

export interface FirebaseAuthenticatedRequest extends MedusaRequest {
  firebaseUser?: VerifiedFirebaseUser
}

async function requireFirebaseAuth(
  req: FirebaseAuthenticatedRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  try {
    const verified = await verifyFirebaseBearerToken(req.headers.authorization)
    if (!verified) {
      res.status(401).json({
        error: 'Valid Firebase Authentication Bearer token is required.',
        code: 'firebase_auth_required',
      })
      return
    }
    req.firebaseUser = verified
    next()
  } catch (err) {
    res.status(401).json({
      error:
        err instanceof Error
          ? err.message
          : 'Could not verify Firebase Authentication token.',
      code: 'firebase_token_invalid',
    })
  }
}

/**
 * Blocks initiating payment sessions or completing a cart for any Publishing Package
 * until Publishing Agreement acceptance has been recorded on the cart.
 */
async function enforcePublishingAgreementOnCartComplete(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  try {
    const cartId = req.params?.id
    if (!cartId) {
      next()
      return
    }

    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data: carts } = await query.graph({
      entity: 'cart',
      fields: [
        'id',
        'metadata','total','currency_code',
        'items.product_handle',
        'items.metadata',
        'items.product.handle',
        'items.product.metadata',
        'items.product.categories.handle',
      ],
      filters: { id: cartId },
    })

    const cart = (carts?.[0] || null) as CartLikeForAgreementCheck | null
    if (!cart) {
      res.status(404).json({error:'Cart unavailable'})
      return
    }

    if (cartRequiresPublishingAgreement(cart)) {
      const token=req.headers['x-astralink-checkout-grant']
      try {
        await validateCheckoutGrant(token,'complete',cart.id,Number(cart.total),cart.currency_code)
      } catch {
        res.status(412).json({code:'publishing_agreement_required',error:'Current verified checkout authorization required.'})
        return
      }
    }

    next()
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Could not verify Publishing Agreement compliance for this cart.',
      code: 'agreement_check_error',
    })
  }
}

async function enforcePublishingAgreementOnPaymentSession(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  try {
    const paymentCollectionId = req.params?.id
    if (!paymentCollectionId) {
      next()
      return
    }

    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data: collections } = await query.graph({
      entity: 'payment_collection',
      fields: [
        'id',
        'cart.id',
        'cart.metadata','cart.total','cart.currency_code',
        'cart.items.product_handle',
        'cart.items.metadata',
        'cart.items.product.handle',
        'cart.items.product.metadata',
        'cart.items.product.categories.handle',
      ],
      filters: { id: paymentCollectionId },
    })

    const cart = (collections?.[0]?.cart || null) as CartLikeForAgreementCheck | null
    if (!cart) {
      res.status(404).json({error:'Cart unavailable'})
      return
    }

    if (cartRequiresPublishingAgreement(cart)) {
      const token=req.headers['x-astralink-checkout-grant']
      try {
        await validateCheckoutGrant(token,'session',cart.id,Number(cart.total),cart.currency_code)
        const body=req.body as {provider_id?:string;data?:Record<string,unknown>}
        if (!body.provider_id?.startsWith('pp_zoho-payments_')) throw Error('Verified provider required')
        body.data={checkout_grant:token}
      } catch {
        res.status(412).json({code:'publishing_agreement_required',error:'Current verified checkout authorization required.'})
        return
      }
    }

    // Prevent unverified system default provider from being used on verified checkout routes
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >
    if (
      body.provider_id === 'pp_system_default' &&
      process.env.ALLOW_UNVERIFIED_MANUAL_PROVIDER !== 'true'
    ) {
      res.status(403).json({
        error:
          'Unverified manual payment sessions are disabled. Use verified Zoho Payments checkout.',
        code: 'unverified_payment_provider_blocked',
      })
      return
    }

    // Ensure Cart module is reachable before proceeding
    req.scope.resolve(Modules.CART)
    next()
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Could not validate payment session prerequisites.',
      code: 'payment_session_guard_error',
    })
  }
}

// The publishable key is not authorization. Cart/payment routes are BFF-only.
function requireInternalCommerce(req:MedusaRequest,res:MedusaResponse,next:MedusaNextFunction):void {
  if(!validInternalCommerceToken(process.env.ASTRALINK_COMMERCE_INTERNAL_TOKEN,req.headers['x-astralink-commerce-token'])){
    res.status(403).json({error:'Use Astralink authenticated commerce service.',code:'internal_commerce_required'})
    return
  }
  next()
}

export default defineMiddlewares({
  routes: [
    ...['/store/carts','/store/carts/*','/store/payment-collections','/store/payment-collections/*'].map(matcher=>({matcher,middlewares:[requireInternalCommerce]})),
    {
      matcher: '/store/astralink/customers/*',
      middlewares: [requireFirebaseAuth],
    },
    {
      matcher: '/store/astralink/agreements/*',
      middlewares: [requireFirebaseAuth],
    },
    {
      matcher: '/store/astralink/orders',
      middlewares: [requireFirebaseAuth],
    },
    {
      matcher: '/store/carts/:id/complete',
      method: 'POST',
      middlewares: [enforcePublishingAgreementOnCartComplete],
    },
    {
      matcher: '/store/payment-collections/:id/payment-sessions',
      method: 'POST',
      middlewares: [enforcePublishingAgreementOnPaymentSession],
    },
  ],
})
