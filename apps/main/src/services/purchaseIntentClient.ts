import type {
  AgreementVerificationReasonCode,
  PurchaseIntentRecord,
} from '../../server/purchase-intents/types';

export interface PurchaseIntentConfigResponse {
  agreementServiceConfigured: boolean;
  currentAgreementVersion: string;
  medusaCartConfigured: boolean;
  paymentActivationEnabled: boolean;
}

export interface VerifyAgreementResponse {
  allowed: boolean;
  code: AgreementVerificationReasonCode;
  message: string;
  requiresResigning: boolean;
  intent?: PurchaseIntentRecord;
}

export class PurchaseIntentClientError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly intent?: PurchaseIntentRecord;

  constructor(
    message: string,
    code = 'purchase_intent_error',
    statusCode = 500,
    intent?: PurchaseIntentRecord,
  ) {
    super(message);
    this.name = 'PurchaseIntentClientError';
    this.code = code;
    this.statusCode = statusCode;
    this.intent = intent;
  }
}

async function parseJsonSafe<T>(response: Response): Promise<T | null> {
  return (await response.json().catch(() => null)) as T | null;
}

export async function fetchPurchaseIntentConfig(): Promise<PurchaseIntentConfigResponse> {
  const response = await fetch('/api/purchase-intents/config', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const payload = await parseJsonSafe<PurchaseIntentConfigResponse & { error?: string }>(response);
  if (!response.ok || !payload) {
    throw new PurchaseIntentClientError(
      payload?.error || 'Could not load agreement and cart service status.',
      'config_error',
      response.status,
    );
  }
  return payload;
}

export async function fetchOwnedPurchaseIntent(
  idToken: string, intentRef: string, signal?: AbortSignal,
): Promise<PurchaseIntentRecord | null> {
  const response = await fetch('/api/purchase-intents/' + encodeURIComponent(intentRef), {
    headers: { Accept: 'application/json', Authorization: `Bearer ${idToken}` },
    cache: 'no-store', redirect: 'error', signal,
  });
  if (response.status === 404) return null;
  const payload = await parseJsonSafe<{ intent?: PurchaseIntentRecord }>(response);
  if (!response.ok || payload?.intent?.intentRef !== intentRef) {
    throw new PurchaseIntentClientError('Could not confirm your publishing status.', 'intent_read_failed', response.status);
  }
  return payload.intent;
}

export async function upsertPurchaseIntentRequest(
  idToken: string,
  input: {
    intentRef: string;
    planId: string;
    bookTitle: string;
    authorName: string;
    authorEmail: string;
  },
): Promise<{ intent: PurchaseIntentRecord; agreementServiceConfigured: boolean }> {
  const response = await fetch('/api/purchase-intents', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(input),
  });
  const payload = await parseJsonSafe<{
    intent?: PurchaseIntentRecord;
    agreementServiceConfigured?: boolean;
    error?: string;
    code?: string;
  }>(response);

  if (!response.ok || !payload?.intent) {
    throw new PurchaseIntentClientError(
      payload?.error || 'Could not link your purchase intent right now.',
      payload?.code || 'intent_upsert_failed',
      response.status,
    );
  }

  return {
    intent: payload.intent,
    agreementServiceConfigured: Boolean(payload.agreementServiceConfigured),
  };
}

export async function verifyPurchaseIntentAgreementRequest(
  idToken: string,
  intentRef: string,
  agreementId: string,
): Promise<VerifyAgreementResponse> {
  const response = await fetch(
    `/api/purchase-intents/${encodeURIComponent(intentRef)}/verify-agreement`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ agreementId }),
    },
  );
  const payload = await parseJsonSafe<VerifyAgreementResponse & { error?: string }>(response);
  if (!payload) {
    throw new PurchaseIntentClientError(
      'Could not read agreement verification response.',
      'verify_failed',
      response.status,
    );
  }
  return {
    allowed: Boolean(payload.allowed),
    code: payload.code || 'SERVICE_UNAVAILABLE',
    message: payload.message || payload.error || 'Agreement verification did not succeed.',
    requiresResigning: Boolean(payload.requiresResigning),
    intent: payload.intent,
  };
}

export async function reconcilePublishingCartRequest(
  idToken: string,
  intentRef: string,
  promoCode?: string,
): Promise<PurchaseIntentRecord> {
  const response = await fetch(
    `/api/purchase-intents/${encodeURIComponent(intentRef)}/cart`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(promoCode ? { promoCode } : {}),
    },
  );
  const payload = await parseJsonSafe<{
    intent?: PurchaseIntentRecord;
    error?: string;
    code?: string;
  }>(response);

  if (!response.ok || !payload?.intent) {
    throw new PurchaseIntentClientError(
      payload?.error || 'Authoritative publishing cart is currently unavailable.',
      payload?.code || 'CART_UNAVAILABLE',
      response.status,
      payload?.intent,
    );
  }
  return payload.intent;
}

export async function applyIntentPromoCodeRequest(
  idToken: string,
  intentRef: string,
  code: string,
): Promise<PurchaseIntentRecord> {
  const response = await fetch(
    `/api/purchase-intents/${encodeURIComponent(intentRef)}/cart/promotions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ code }),
    },
  );
  const payload = await parseJsonSafe<{
    intent?: PurchaseIntentRecord;
    error?: string;
    code?: string;
  }>(response);

  if (!response.ok || !payload?.intent) {
    throw new PurchaseIntentClientError(
      payload?.error || 'Promo code could not be applied.',
      payload?.code || 'promo_apply_failed',
      response.status,
    );
  }
  return payload.intent;
}

export async function removeIntentPromoCodeRequest(
  idToken: string,
  intentRef: string,
  code: string,
): Promise<PurchaseIntentRecord> {
  const response = await fetch(
    `/api/purchase-intents/${encodeURIComponent(intentRef)}/cart/promotions/${encodeURIComponent(code)}`,
    {
      method: 'DELETE',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    },
  );
  const payload = await parseJsonSafe<{
    intent?: PurchaseIntentRecord;
    error?: string;
    code?: string;
  }>(response);

  if (!response.ok || !payload?.intent) {
    throw new PurchaseIntentClientError(
      payload?.error || 'Promo code could not be removed.',
      payload?.code || 'promo_remove_failed',
      response.status,
    );
  }
  return payload.intent;
}
