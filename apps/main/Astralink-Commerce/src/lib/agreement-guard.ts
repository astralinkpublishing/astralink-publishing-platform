import { ASTRALINK_PUBLISHING_PLANS, CATEGORY_HANDLES } from '../data/astralink-catalog'

const PUBLISHING_PLAN_HANDLES = new Set<string>(
  ASTRALINK_PUBLISHING_PLANS.map((plan) => plan.handle.toLowerCase()),
)

const SAFE_AGREEMENT_ID_PATTERN = /^[A-Za-z0-9_-]{6,96}$/
const SAFE_VERSION_PATTERN = /^[A-Za-z0-9._-]{1,32}$/

export interface CartLikeForAgreementCheck {
  id: string
  total?: number
  currency_code?: string
  metadata?: Record<string, unknown> | null
  items?: Array<{
    product_handle?: string | null
    metadata?: Record<string, unknown> | null
    product?: {
      handle?: string | null
      metadata?: Record<string, unknown> | null
      categories?: Array<{ handle?: string | null }> | null
    } | null
  }> | null
}

export interface AgreementCheckResult {
  requiresAgreement: boolean
  accepted: boolean
  agreementId?: string
  agreementVersion?: string
  acceptedAt?: string
  reason?: string
}

export function isValidAgreementId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_AGREEMENT_ID_PATTERN.test(value.trim())
}

export function isValidAgreementVersion(value: unknown): value is string {
  return typeof value === 'string' && SAFE_VERSION_PATTERN.test(value.trim())
}

export function cartRequiresPublishingAgreement(cart: CartLikeForAgreementCheck): boolean {
  const metadataPlanId =
    typeof cart.metadata?.plan_id === 'string' ? cart.metadata.plan_id.trim().toLowerCase() : ''
  if (metadataPlanId && PUBLISHING_PLAN_HANDLES.has(metadataPlanId)) {
    return true
  }

  const items = Array.isArray(cart.items) ? cart.items : []
  for (const item of items) {
    const handle = (
      item.product_handle ||
      item.product?.handle ||
      (typeof item.metadata?.plan_id === 'string' ? item.metadata.plan_id : '')
    )
      .trim()
      .toLowerCase()

    if (handle && PUBLISHING_PLAN_HANDLES.has(handle)) {
      return true
    }

    if (
      item.metadata?.agreement_required === true ||
      item.metadata?.agreement_required === 'true' ||
      item.product?.metadata?.agreement_required === true ||
      item.product?.metadata?.agreement_required === 'true'
    ) {
      return true
    }

    const categories = item.product?.categories || []
    if (
      categories.some((cat) => {
        const catHandle = (cat.handle || '').trim().toLowerCase()
        return (
          catHandle === CATEGORY_HANDLES.PUBLISHING_PLANS ||
          catHandle === CATEGORY_HANDLES.EBOOK_PLANS ||
          catHandle === CATEGORY_HANDLES.PRINT_PLANS
        )
      })
    ) {
      return true
    }
  }

  return false
}

export function evaluatePublishingAgreementCompliance(
  cart: CartLikeForAgreementCheck,
): AgreementCheckResult {
  const requiresAgreement = cartRequiresPublishingAgreement(cart)
  if (!requiresAgreement) {
    return {
      requiresAgreement: false,
      accepted: true,
    }
  }

  const meta = cart.metadata || {}
  const acceptedFlag =
    meta.agreement_accepted === true ||
    (typeof meta.agreement_accepted === 'string' &&
      meta.agreement_accepted.trim().toLowerCase() === 'true')

  const agreementId =
    typeof meta.agreement_id === 'string' ? meta.agreement_id.trim() : ''
  const agreementVersion =
    typeof meta.agreement_version === 'string' ? meta.agreement_version.trim() : ''
  const acceptedAt =
    typeof meta.agreement_accepted_at === 'string' ? meta.agreement_accepted_at.trim() : ''

  if (!acceptedFlag) {
    return {
      requiresAgreement: true,
      accepted: false,
      reason:
        'Publishing Agreement acceptance is required before initiating payment or completing a publishing package order.',
    }
  }

  if (!isValidAgreementId(agreementId)) {
    return {
      requiresAgreement: true,
      accepted: false,
      reason:
        'A valid signed Publishing Agreement reference ID is required before package payment.',
    }
  }

  if (!acceptedAt || Number.isNaN(Date.parse(acceptedAt))) {
    return {
      requiresAgreement: true,
      accepted: false,
      reason:
        'Publishing Agreement acceptance timestamp is missing or invalid.',
    }
  }

  return {
    requiresAgreement: true,
    accepted: true,
    agreementId,
    agreementVersion: agreementVersion || 'v1',
    acceptedAt,
  }
}
