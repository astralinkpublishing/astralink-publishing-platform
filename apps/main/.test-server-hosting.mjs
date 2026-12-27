// server/purchase-intents/durable.ts
import { createHash } from "node:crypto";

// server/purchase-intents/service.ts
import crypto from "node:crypto";

// src/lib/planCheckout.ts
var CHECKOUT_PLAN_CATALOG = [
  {
    id: "starlite",
    series: "ebook",
    name: "Starlite",
    subtitle: "Start Your Digital Journey",
    priceNumeric: 999,
    royalty: "100% of Net Revenue",
    formatLabel: "eBook Only"
  },
  {
    id: "nova",
    series: "ebook",
    name: "Nova",
    subtitle: "Complete eBook Publishing",
    priceNumeric: 1499,
    royalty: "100% of Net Revenue",
    formatLabel: "eBook Only"
  },
  {
    id: "orbit",
    series: "print",
    name: "Orbit",
    subtitle: "For Print-Ready Manuscripts",
    priceNumeric: 2499,
    royalty: "75% of Net Profit",
    formatLabel: "Paperback + eBook"
  },
  {
    id: "galaxy",
    series: "print",
    name: "Galaxy",
    subtitle: "Complete Publishing Support",
    priceNumeric: 3999,
    royalty: "100% of Net Profit",
    formatLabel: "Paperback + eBook"
  },
  {
    id: "infinity",
    series: "print",
    name: "Infinity",
    subtitle: "Premium Publishing Experience",
    priceNumeric: 9999,
    royalty: "100% of Net Profit",
    formatLabel: "Paperback + eBook"
  }
];
var PUBLISHING_PLAN_GST_RATE = 18;
function getCheckoutPlanById(planId) {
  if (!planId) return null;
  const normalized = planId.trim().toLowerCase();
  return CHECKOUT_PLAN_CATALOG.find((plan) => plan.id === normalized) ?? null;
}
function calculatePlanBreakdownForPrice(plan) {
  const baseAmount = Number(plan.priceNumeric.toFixed(2));
  const gstAmount = Number((baseAmount * PUBLISHING_PLAN_GST_RATE / 100).toFixed(2));
  const totalAmount = Number((baseAmount + gstAmount).toFixed(2));
  return {
    plan,
    baseAmount,
    gstRatePercent: PUBLISHING_PLAN_GST_RATE,
    gstAmount,
    totalAmount,
    totalAmountFixed: totalAmount.toFixed(2),
    currency: "INR"
  };
}
function calculatePlanCheckoutBreakdown(planId) {
  const plan = getCheckoutPlanById(planId);
  if (!plan) return null;
  return calculatePlanBreakdownForPrice(plan);
}

// server/purchase-intents/service.ts
var DEFAULT_CURRENT_AGREEMENT_VERSION = "2026.1";
function computeContractualTermsHash(input) {
  const normalizedPromos = [...input.promoCodes || []].map((c) => c.trim().toUpperCase()).filter(Boolean).sort();
  const canonical = JSON.stringify({
    planId: input.planId.trim().toLowerCase(),
    planPriceNumeric: Number(input.planPriceNumeric.toFixed(2)),
    currencyCode: input.currencyCode.trim().toUpperCase(),
    bookTitle: input.bookTitle.trim(),
    authorName: input.authorName.trim(),
    promoCodes: normalizedPromos,
    netTotal: typeof input.netTotal === "number" && Number.isFinite(input.netTotal) ? Number(input.netTotal.toFixed(2)) : null
  });
  return crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 32);
}
function normalizeTrustedAgreementVerifyUrl(raw) {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return "";
    if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.hostname.endsWith(".") || parsed.port && parsed.port !== "443") return "";
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host.startsWith("[") || host === "::1" || host === "0.0.0.0" || host === "169.254.169.254" || /^\d+\.\d+\.\d+\.\d+$/.test(host) || !host.includes(".") || host.startsWith("10.") || host.startsWith("192.168.") || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) || host.endsWith(".internal") || host.endsWith(".local")) {
      return "";
    }
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return "";
  }
}
function getRequiredAgreementVersion() {
  return (process.env.PPMS_AGREEMENT_CURRENT_VERSION || DEFAULT_CURRENT_AGREEMENT_VERSION).trim();
}
function createHttpCanonicalAgreementVerifier() {
  return {
    isConfigured() {
      const url = normalizeTrustedAgreementVerifyUrl(process.env.PPMS_AGREEMENT_VERIFY_URL);
      const token = (process.env.PPMS_AGREEMENT_SERVICE_TOKEN || "").trim();
      return Boolean(url && token);
    },
    async verifyAgreement(params) {
      const baseUrl = normalizeTrustedAgreementVerifyUrl(process.env.PPMS_AGREEMENT_VERIFY_URL);
      const token = (process.env.PPMS_AGREEMENT_SERVICE_TOKEN || "").trim();
      if (!baseUrl || !token) {
        return null;
      }
      const url = new URL(
        `${baseUrl}/verify?agreementId=${encodeURIComponent(params.agreementId)}&intentRef=${encodeURIComponent(params.intentRef)}`
      );
      const response = await fetch(url.toString(), {
        method: "GET",
        redirect: "error",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
          "X-Astralink-Owner-Uid": params.ownerUid
        },
        signal: AbortSignal.timeout(8e3)
      });
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error(`Canonical agreement verification failed (HTTP ${response.status}).`);
      }
      const data = await response.json();
      const states = /* @__PURE__ */ new Set(["missing", "draft", "pending_signature", "executed", "expired", "revoked"]);
      const text2 = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max && v === v.trim();
      const date = (v) => text2(v, 64) && Number.isFinite(Date.parse(v));
      if (!data || typeof data !== "object" || Array.isArray(data) || data.agreementId !== params.agreementId || data.intentRef !== params.intentRef || data.ownerUid !== params.ownerUid || !text2(data.planId, 96) || !text2(data.version, 64) || !text2(data.status, 32) || !states.has(data.status) || data.status === "executed" && (!text2(data.termsHash, 64) || !/^[a-f0-9]{32}$/.test(data.termsHash) || !date(data.signedAt) || Date.parse(data.signedAt) > Date.now()) || data.expiresAt !== void 0 && !date(data.expiresAt) || data.revokedAt !== void 0 && !date(data.revokedAt)) {
        return null;
      }
      return {
        agreementId: data.agreementId,
        ownerUid: data.ownerUid,
        intentRef: data.intentRef,
        planId: data.planId.toLowerCase(),
        version: data.version,
        status: data.status,
        termsHash: typeof data.termsHash === "string" ? data.termsHash : "",
        signedAt: data.signedAt,
        expiresAt: data.expiresAt,
        revokedAt: data.revokedAt
        // Provider document URLs are not needed to authorize checkout.
      };
    }
  };
}
function evaluateCanonicalAgreementRecord(params) {
  const { callerUid, intent, agreement } = params;
  const now = params.now ?? /* @__PURE__ */ new Date();
  if (!callerUid) {
    return {
      allowed: false,
      code: "UNAUTHENTICATED",
      statusCode: 401,
      message: "Authentication is required to verify your publishing agreement.",
      requiresResigning: false
    };
  }
  if (intent.ownerUid !== callerUid) {
    return {
      allowed: false,
      code: "WRONG_OWNER",
      statusCode: 403,
      message: "This purchase intent belongs to a different author account.",
      requiresResigning: false
    };
  }
  if (!agreement) {
    return {
      allowed: false,
      code: "AGREEMENT_MISSING",
      statusCode: 403,
      message: "No canonical publishing agreement record was found for this purchase intent.",
      requiresResigning: true
    };
  }
  if (agreement.ownerUid !== callerUid) {
    return {
      allowed: false,
      code: "WRONG_OWNER",
      statusCode: 403,
      message: "The publishing agreement does not belong to the authenticated author account.",
      requiresResigning: false
    };
  }
  if (agreement.status === "revoked" || agreement.revokedAt) {
    return {
      allowed: false,
      code: "AGREEMENT_REVOKED",
      statusCode: 403,
      message: "This publishing agreement has been revoked and cannot be used for purchase.",
      requiresResigning: true
    };
  }
  if (agreement.status === "expired") {
    return {
      allowed: false,
      code: "AGREEMENT_EXPIRED",
      statusCode: 403,
      message: "This publishing agreement has expired. Please review and sign a current agreement.",
      requiresResigning: true
    };
  }
  if (agreement.expiresAt) {
    const expiryMs = Date.parse(agreement.expiresAt);
    if (!Number.isFinite(expiryMs) || expiryMs <= now.getTime()) {
      return {
        allowed: false,
        code: "AGREEMENT_EXPIRED",
        statusCode: 403,
        message: "This publishing agreement has expired. Please sign an updated agreement.",
        requiresResigning: true
      };
    }
  }
  if (agreement.status !== "executed") {
    return {
      allowed: false,
      code: "AGREEMENT_UNSIGNED",
      statusCode: 403,
      message: "Your Digital Publishing Agreement has not been executed yet. Complete signing before checkout.",
      requiresResigning: true
    };
  }
  if (agreement.version !== intent.requiredAgreementVersion) {
    return {
      allowed: false,
      code: "AGREEMENT_STALE_VERSION",
      statusCode: 409,
      message: `Agreement version ${agreement.version || "unknown"} is outdated. Current required version is ${intent.requiredAgreementVersion}.`,
      requiresResigning: true
    };
  }
  if (agreement.intentRef !== intent.intentRef || agreement.planId.toLowerCase() !== intent.planId.toLowerCase()) {
    return {
      allowed: false,
      code: "AGREEMENT_SCOPE_MISMATCH",
      statusCode: 409,
      message: "The signed agreement does not match the selected publishing package or purchase intent. Re-signing is required.",
      requiresResigning: true
    };
  }
  if (!agreement.termsHash || agreement.termsHash !== intent.termsHash) {
    return {
      allowed: false,
      code: "TERMS_CHANGED_RESIGN_REQUIRED",
      statusCode: 409,
      message: "Package pricing, promotions, or manuscript terms changed after signing. Please re-sign the updated agreement.",
      requiresResigning: true
    };
  }
  return {
    allowed: true,
    code: "OK",
    statusCode: 200,
    message: "Publishing agreement verified for this purchase intent.",
    requiresResigning: false
  };
}
function detectClientPriceOrGateTampering(body) {
  const forbiddenBodyFields = [
    "baseAmount",
    "gstAmount",
    "totalAmount",
    "priceNumeric",
    "discountAmount",
    "agreementAccepted",
    "agreementBypass",
    "skipAgreement"
  ];
  for (const field of forbiddenBodyFields) {
    if (body[field] !== void 0) {
      return `Client-supplied '${field}' is not permitted; totals and agreement verification are strictly server-authoritative.`;
    }
  }
  return null;
}
function buildEstimateCartSnapshot(planId) {
  const breakdown = calculatePlanCheckoutBreakdown(planId);
  if (!breakdown) return null;
  return {
    source: "estimate_only",
    authoritative: false,
    planId: breakdown.plan.id,
    planName: breakdown.plan.name,
    currencyCode: breakdown.currency,
    subtotal: breakdown.baseAmount,
    discountTotal: 0,
    taxTotal: breakdown.gstAmount,
    taxIsEstimate: true,
    total: breakdown.totalAmount,
    promotions: []
  };
}
function buildMedusaCartSnapshot(cart) {
  return {
    source: "medusa",
    authoritative: !cart.gstEstimated,
    cartId: cart.cartId,
    planId: cart.planId,
    planName: cart.planName,
    currencyCode: cart.currencyCode,
    subtotal: cart.subtotal,
    discountTotal: cart.discountTotal,
    taxTotal: cart.effectiveTaxAmount,
    taxIsEstimate: cart.gstEstimated,
    total: cart.effectiveTotalAmount,
    promotions: (cart.promotions || []).map((p) => ({
      code: p.code,
      isAutomatic: Boolean(p.isAutomatic)
    })),
    reconciledAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
var PurchaseIntentStore = class {
  constructor(verifier, record) {
    this.intents = /* @__PURE__ */ new Map();
    this.intentRefByCartId = /* @__PURE__ */ new Map();
    if (record) {
      this.intents.set(record.intentRef, record);
      if (record.cart.cartId) this.intentRefByCartId.set(record.cart.cartId, record.intentRef);
    }
    this.verifier = verifier ?? createHttpCanonicalAgreementVerifier();
  }
  setVerifier(verifier) {
    this.verifier = verifier;
  }
  getVerifier() {
    return this.verifier;
  }
  clear() {
    this.intents.clear();
    this.intentRefByCartId.clear();
  }
  getByIntentRef(intentRef) {
    return this.intents.get(intentRef) ?? null;
  }
  getByCartId(cartId) {
    const ref = this.intentRefByCartId.get(cartId);
    return ref ? this.intents.get(ref) ?? null : null;
  }
  upsertIntent(params) {
    const existing = this.intents.get(params.intentRef);
    if (existing && existing.ownerUid !== params.ownerUid) {
      return {
        error: "This purchase intent belongs to another author account.",
        statusCode: 403
      };
    }
    const planDef = getCheckoutPlanById(params.planId);
    if (!planDef) {
      return { error: "Please select a valid Astralink publishing plan.", statusCode: 400 };
    }
    const priceNumeric = typeof params.authoritativePrice === "number" && params.authoritativePrice > 0 ? params.authoritativePrice : planDef.priceNumeric;
    const estimateCart = buildEstimateCartSnapshot(planDef.id);
    if (!estimateCart) {
      return { error: "Could not prepare publishing package summary.", statusCode: 400 };
    }
    const planChanged = Boolean(existing && existing.planId !== planDef.id);
    const activeCart = existing && !planChanged && existing.cart.source === "medusa" ? existing.cart : estimateCart;
    if (planChanged && existing?.cart.cartId) {
      this.intentRefByCartId.delete(existing.cart.cartId);
    }
    const nextTermsHash = computeContractualTermsHash({
      planId: planDef.id,
      planPriceNumeric: priceNumeric,
      currencyCode: activeCart.currencyCode,
      bookTitle: params.bookTitle,
      authorName: params.authorName,
      promoCodes: activeCart.promotions.map((p) => p.code),
      netTotal: activeCart.source === "medusa" ? activeCart.total : void 0
    });
    const termsChanged = Boolean(existing && existing.termsHash !== nextTermsHash);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      intentRef: params.intentRef,
      ownerUid: params.ownerUid,
      planId: planDef.id,
      planName: planDef.name,
      planPriceNumeric: priceNumeric,
      currencyCode: activeCart.currencyCode,
      bookTitle: params.bookTitle.trim(),
      authorName: params.authorName.trim(),
      authorEmail: params.authorEmail.trim(),
      termsHash: nextTermsHash,
      requiredAgreementVersion: getRequiredAgreementVersion(),
      agreementId: existing?.agreementId,
      agreementStatus: existing?.agreementStatus || "missing",
      agreementVersion: existing?.agreementVersion,
      agreementSignedAt: existing?.agreementSignedAt,
      agreementExpiresAt: existing?.agreementExpiresAt,
      agreementTermsHash: existing?.agreementTermsHash,
      agreementVerifiedAt: termsChanged ? void 0 : existing?.agreementVerifiedAt,
      revalidationRequired: termsChanged || Boolean(existing?.revalidationRequired),
      cart: activeCart,
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };
    if (this.intents.size >= 1e3 && !existing) {
      const oldest = this.intents.keys().next().value;
      if (oldest) this.intents.delete(oldest);
    }
    this.intents.set(record.intentRef, record);
    return { record };
  }
  bindMedusaCart(intentRef, ownerUid, cart) {
    const existing = this.intents.get(intentRef);
    if (!existing) {
      return { error: "Purchase intent was not found.", statusCode: 404 };
    }
    if (existing.ownerUid !== ownerUid) {
      return { error: "This purchase intent belongs to another author account.", statusCode: 403 };
    }
    if (cart.planId && cart.planId.toLowerCase() !== existing.planId.toLowerCase()) {
      return {
        error: "Cart package does not match the bound purchase intent plan.",
        statusCode: 409
      };
    }
    const currentBinding = this.intentRefByCartId.get(cart.cartId);
    if (!cart.cartId || currentBinding && currentBinding !== intentRef) {
      return { error: "Cart is already bound to another purchase intent or invalid.", statusCode: 409 };
    }
    if (existing.cart.cartId && existing.cart.cartId !== cart.cartId) {
      this.intentRefByCartId.delete(existing.cart.cartId);
    }
    const nextCart = buildMedusaCartSnapshot(cart);
    const nextTermsHash = computeContractualTermsHash({
      planId: existing.planId,
      planPriceNumeric: nextCart.subtotal,
      currencyCode: nextCart.currencyCode,
      bookTitle: existing.bookTitle,
      authorName: existing.authorName,
      promoCodes: nextCart.promotions.map((p) => p.code),
      netTotal: nextCart.total
    });
    const termsChanged = nextTermsHash !== existing.termsHash;
    const updated = {
      ...existing,
      planPriceNumeric: nextCart.subtotal,
      currencyCode: nextCart.currencyCode,
      termsHash: nextTermsHash,
      cart: nextCart,
      revalidationRequired: termsChanged || Boolean(existing.agreementTermsHash) && existing.agreementTermsHash !== nextTermsHash,
      agreementVerifiedAt: termsChanged ? void 0 : existing.agreementVerifiedAt,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.intents.set(intentRef, updated);
    this.intentRefByCartId.set(cart.cartId, intentRef);
    return { record: updated };
  }
  async verifyIntentAgreement(params) {
    const intent = this.intents.get(params.intentRef);
    if (!intent) {
      return {
        gate: {
          allowed: false,
          code: "INTENT_NOT_FOUND",
          statusCode: 404,
          message: "No purchase intent found for this reference.",
          requiresResigning: false
        }
      };
    }
    if (intent.ownerUid !== params.callerUid) {
      return {
        gate: {
          allowed: false,
          code: "WRONG_OWNER",
          statusCode: 403,
          message: "This purchase intent belongs to a different author account.",
          requiresResigning: false
        }
      };
    }
    if (!this.verifier.isConfigured()) {
      return {
        record: intent,
        gate: {
          allowed: false,
          code: "SERVICE_UNAVAILABLE",
          statusCode: 503,
          message: "Canonical PPMS agreement verification service is not configured yet. Purchase remains disabled until connected.",
          requiresResigning: false
        }
      };
    }
    const resolvedAgreementId = (params.agreementId || intent.agreementId || "").trim();
    if (!resolvedAgreementId) {
      return {
        record: intent,
        gate: {
          allowed: false,
          code: "AGREEMENT_MISSING",
          statusCode: 403,
          message: "A signed canonical agreement reference is required before checkout.",
          requiresResigning: true
        }
      };
    }
    const agreement = await this.verifier.verifyAgreement({
      agreementId: resolvedAgreementId,
      intentRef: intent.intentRef,
      ownerUid: params.callerUid
    });
    const gate = evaluateCanonicalAgreementRecord({
      callerUid: params.callerUid,
      intent,
      agreement: agreement?.agreementId === resolvedAgreementId ? agreement : null,
      now: params.now
    });
    const nowIso = (params.now ?? /* @__PURE__ */ new Date()).toISOString();
    const scopedAgreement = agreement?.agreementId === resolvedAgreementId && agreement.ownerUid === params.callerUid && agreement.intentRef === intent.intentRef ? agreement : null;
    const updated = {
      ...intent,
      agreementId: scopedAgreement?.agreementId ?? resolvedAgreementId,
      agreementStatus: scopedAgreement?.status ?? "missing",
      agreementVersion: scopedAgreement?.version,
      agreementSignedAt: scopedAgreement?.signedAt,
      agreementExpiresAt: scopedAgreement?.expiresAt,
      agreementTermsHash: scopedAgreement?.termsHash,
      agreementVerifiedAt: gate.allowed ? nowIso : void 0,
      revalidationRequired: !gate.allowed && gate.requiresResigning,
      updatedAt: nowIso
    };
    this.intents.set(intent.intentRef, updated);
    return { gate, record: updated };
  }
  /**
   * Authoritative server gate enforced by payment session creation and Medusa
   * cart completion endpoints so direct API calls can NEVER bypass an executed,
   * matching, current publishing agreement.
   */
  async assertPayableGate(params) {
    if (!params.callerUid) {
      return {
        gate: {
          allowed: false,
          code: "UNAUTHENTICATED",
          statusCode: 401,
          message: "Sign in with a verified Firebase account before creating a publishing payment session.",
          requiresResigning: false
        }
      };
    }
    let intent = null;
    if (params.intentRef) {
      intent = this.intents.get(params.intentRef) ?? null;
    } else if (params.medusaCartId) {
      intent = this.getByCartId(params.medusaCartId);
    }
    if (!intent) {
      return {
        gate: {
          allowed: false,
          code: "INTENT_NOT_FOUND",
          statusCode: 403,
          message: "A server-registered purchase intent with an executed publishing agreement is required before payment.",
          requiresResigning: true
        }
      };
    }
    if (intent.ownerUid !== params.callerUid) {
      return {
        gate: {
          allowed: false,
          code: "WRONG_OWNER",
          statusCode: 403,
          message: "This purchase intent belongs to a different author account.",
          requiresResigning: false
        }
      };
    }
    if (params.planId && intent.planId.toLowerCase() !== params.planId.toLowerCase()) {
      return {
        record: intent,
        gate: {
          allowed: false,
          code: "AGREEMENT_SCOPE_MISMATCH",
          statusCode: 409,
          message: "Requested plan does not match the purchase intent bound to your agreement.",
          requiresResigning: true
        }
      };
    }
    if (params.medusaCartId && intent.cart.cartId && intent.cart.cartId !== params.medusaCartId) {
      return {
        record: intent,
        gate: {
          allowed: false,
          code: "CART_PLAN_MISMATCH",
          statusCode: 409,
          message: "Medusa cart does not match the reconciled publishing cart for this purchase intent.",
          requiresResigning: true
        }
      };
    }
    return this.verifyIntentAgreement({
      intentRef: intent.intentRef,
      callerUid: params.callerUid,
      agreementId: params.agreementId,
      now: params.now
    });
  }
};
var defaultPurchaseIntentStore = new PurchaseIntentStore();

// server/purchase-intents/durable.ts
var key = (value) => createHash("sha256").update(value).digest("hex");
var DurableIntentStore = class {
  constructor(db, verifier = createHttpCanonicalAgreementVerifier()) {
    this.db = db;
    this.verifier = verifier;
  }
  getVerifier() {
    return this.verifier;
  }
  intent(id2) {
    return this.db.collection("purchase_intents").doc(key(id2));
  }
  cart(id2) {
    return this.db.collection("purchase_intent_carts").doc(key(id2));
  }
  async getByIntentRef(id2) {
    return (await this.intent(id2).get()).data() ?? null;
  }
  async getByCartId(id2) {
    const ref = (await this.cart(id2).get()).get("intentRef");
    if (typeof ref !== "string") return null;
    const record = await this.getByIntentRef(ref);
    return record?.cart.cartId === id2 ? record : null;
  }
  save(tx, old, next) {
    const record = { ...next, revision: (old?.revision ?? 0) + 1 };
    tx.set(this.intent(record.intentRef), JSON.parse(JSON.stringify(record)));
    return record;
  }
  async mutate(id2, apply) {
    return this.db.runTransaction(async (tx) => {
      const old = (await tx.get(this.intent(id2))).data();
      const model = new PurchaseIntentStore(this.verifier, old);
      const result = apply(model);
      if (!result.record) return result;
      const before = old?.cart.cartId;
      const after = result.record.cart.cartId;
      if (after && before !== after) {
        const target = this.cart(after);
        const binding = await tx.get(target);
        if (binding.exists && binding.get("intentRef") !== id2)
          return { statusCode: 409, error: "Cart already belongs to a different purchase intent." };
        tx.set(target, { intentRef: id2 });
      }
      if (before && before !== after) tx.delete(this.cart(before));
      return { record: this.save(tx, old, result.record) };
    });
  }
  upsertIntent(input) {
    return this.mutate(input.intentRef, (model) => model.upsertIntent(input));
  }
  bindMedusaCart(...args) {
    return this.mutate(args[0], (model) => model.bindMedusaCart(...args));
  }
  async verify(old, check) {
    const result = await check(new PurchaseIntentStore(this.verifier, old ?? void 0));
    if (!old || !result.record || result.record === old) return result;
    return this.db.runTransaction(async (tx) => {
      const current = await tx.get(this.intent(old.intentRef));
      if (current.get("revision") !== old.revision) return {
        gate: { allowed: false, code: "TERMS_CHANGED_RESIGN_REQUIRED", statusCode: 409, requiresResigning: true, message: "The purchase changed during agreement verification." }
      };
      return { gate: result.gate, record: this.save(tx, old, result.record) };
    });
  }
  async verifyIntentAgreement(input) {
    return this.verify(await this.getByIntentRef(input.intentRef), (model) => model.verifyIntentAgreement(input));
  }
  async assertPayableGate(input) {
    const old = input.intentRef ? await this.getByIntentRef(input.intentRef) : input.medusaCartId ? await this.getByCartId(input.medusaCartId) : null;
    return this.verify(old, (model) => model.assertPayableGate(input));
  }
};

// server/isolatedGuard.ts
function assertIsolatedMain(env, target) {
  if (env.ASTRALINK_ISOLATED_SANDBOX !== "true") return;
  if (target.projectId !== "demo-astralink-m02" || target.firestoreDatabaseId !== "(default)" || env.VITE_COMBINED_STAGING !== "true" || env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" || env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" || env.ZOHO_PAYMENTS_ENV !== "sandbox" || env.ZOHO_PAYMENTS_DOMAIN !== "IN" || env.ALLOW_LIVE_PAYMENTS !== "false") throw Error("Unsafe isolated Main target");
  for (const key3 of Object.keys(env)) if (env[key3] && /^(ZOHO_BOOKS_|ZOHO_PAYMENTS_(?!ENV$|DOMAIN$)|GOOGLE_APPLICATION_CREDENTIALS$|PPMS_|MEDUSA_BACKEND_URL$|MEDUSA_PUBLISHABLE_KEY$)/.test(key3)) throw Error("External credential prohibited in isolated Main: " + key3);
}

// server.ts
import express7 from "express";
import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth as getAuth3 } from "firebase-admin/auth";

// server/catalogue/contract.mjs
import { createHash as createHash2 } from "node:crypto";
var LIFECYCLE_STATES = Object.freeze([
  "draft",
  "review",
  "approved",
  "published",
  "archived"
]);
var EDITION_FORMATS = Object.freeze(["paperback", "hardcover", "ebook"]);
var STOCK_STATUSES = Object.freeze([
  "in_stock",
  "low_stock",
  "out_of_stock",
  "digital_available"
]);
var FORBIDDEN_PUBLIC_FIELDS = Object.freeze([
  "portalEmail",
  "authorEmail",
  "email",
  "mobileNumber",
  "whatsappNumber",
  "phone",
  "address",
  "bankDetails",
  "payoutInfo",
  "accountNumber",
  "accountHolderName",
  "bankName",
  "ifscCode",
  "branchName",
  "upiId",
  "upiVerified",
  "govtIdType",
  "govtIdNumber",
  "authorSignatureDataUrl",
  "publisherSignatureDataUrl",
  "adminSignatureDataUrl",
  "certificateHash",
  "verificationCode",
  "agreementId",
  "agreements",
  "royaltyRateLabel",
  "royaltyPrintPct",
  "royaltyEbookPct",
  "royaltyStatements",
  "royalties",
  "utrReference",
  "invoiceId",
  "invoices",
  "planPrice",
  "paymentScheduleNote",
  "adminReviewNotes",
  "authorSuggestedPoints",
  "approvedAddendumPoints",
  "internalNotes",
  "privateNotes",
  "sourceLeadId",
  "updatedByUid",
  "actorUid",
  "reviewerUid",
  "approvedByUid",
  "zohoAccountId",
  "paymentId"
]);
var FORBIDDEN_FIELD_SET = new Set(FORBIDDEN_PUBLIC_FIELDS);
var NON_BOOKSTORE_CLASSES = /* @__PURE__ */ new Set([
  "publishing_plan",
  "service_package",
  "author_service",
  "bundle_plan",
  "addon_service",
  "author_copy_order"
]);
var PLAN_SKU_PREFIXES = ["PLAN-", "PKG-", "SVC-", "PUBPLAN-", "ADDON-"];
var DEMO_PREFIXES = ["DEMO-", "SAMPLE-", "STATIC-DEMO-"];
var CatalogueContractError = class extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = "CatalogueContractError";
    this.code = code;
    this.details = details;
  }
};
function isValidId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}
function isValidSlug(value) {
  return typeof value === "string" && value.length >= 2 && value.length <= 120 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}
function isValidSku(value) {
  return typeof value === "string" && /^[A-Z0-9][A-Z0-9._-]{2,63}$/.test(value);
}
function isValidSha256(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
function isValidIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = /* @__PURE__ */ new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}
function normalizeIsbn13(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\s-]+/g, "").trim();
}
function isValidIsbn13(raw) {
  const digits = normalizeIsbn13(raw);
  if (!/^(978|979)\d{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(digits[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  const expectedCheck = (10 - sum % 10) % 10;
  return expectedCheck === Number(digits[12]);
}
function isBlockedHost(hostname) {
  const lower = hostname.toLowerCase();
  if (lower === "localhost" || lower === "::1" || lower === "[::1]" || lower === "0.0.0.0" || lower.endsWith(".local") || lower.endsWith(".internal")) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}
function validatePublicHttpsUrl(value, { allowEmpty = true, maxLength = 500 } = {}) {
  if (value === void 0 || value === null || value === "") {
    if (allowEmpty) return "";
    throw new CatalogueContractError("invalid_url", "A valid public HTTPS URL is required.");
  }
  if (typeof value !== "string" || value.trim().length > maxLength) {
    throw new CatalogueContractError("invalid_url", "URL must be a bounded string.");
  }
  const trimmed = value.trim();
  if (!trimmed) {
    if (allowEmpty) return "";
    throw new CatalogueContractError("invalid_url", "A valid public HTTPS URL is required.");
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CatalogueContractError("invalid_url", "URL is malformed.");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || isBlockedHost(parsed.hostname)) {
    throw new CatalogueContractError("invalid_url", "Only public HTTPS URLs without credentials are allowed.");
  }
  return parsed.href;
}
function isNonBookstoreProduct({ productClass, sku, handle, tags = [], metadata = {} }) {
  if (typeof productClass === "string" && NON_BOOKSTORE_CLASSES.has(productClass.toLowerCase())) {
    return true;
  }
  if (typeof sku === "string") {
    const upper = sku.toUpperCase();
    if (PLAN_SKU_PREFIXES.some((prefix) => upper.startsWith(prefix))) return true;
  }
  if (typeof handle === "string") {
    const lower = handle.toLowerCase();
    if (lower.includes("publishing-plan") || lower.includes("publishing-package")) return true;
  }
  if (Array.isArray(tags)) {
    for (const tag of tags) {
      const value = (typeof tag === "string" ? tag : tag?.value ?? "").toLowerCase();
      if (NON_BOOKSTORE_CLASSES.has(value) || value === "publishing-plan" || value === "service") {
        return true;
      }
    }
  }
  if (metadata && typeof metadata === "object") {
    const metaClass = String(metadata.productClass ?? metadata.product_class ?? metadata.kind ?? "").toLowerCase();
    if (NON_BOOKSTORE_CLASSES.has(metaClass)) return true;
  }
  return false;
}
function isStaticDemoRecord({ id: id2, slug, handle, source, isDemo, metadata = {} }) {
  if (isDemo === true) return true;
  if (typeof source === "string" && ["demo_reference", "static_demo", "synthetic_demo"].includes(source.toLowerCase())) {
    return true;
  }
  if (typeof id2 === "string") {
    const upper = id2.toUpperCase();
    if (DEMO_PREFIXES.some((prefix) => upper.startsWith(prefix))) return true;
  }
  for (const field of [slug, handle]) {
    if (typeof field === "string") {
      const lower = field.toLowerCase();
      if (lower.startsWith("demo-") || lower.startsWith("sample-") || lower.startsWith("static-demo-")) {
        return true;
      }
    }
  }
  if (metadata && typeof metadata === "object") {
    if (metadata.demo === true || metadata.staticDemo === true || metadata.static_demo === true) return true;
    const origin = String(metadata.source ?? metadata.origin ?? "").toLowerCase();
    if (origin === "static_demo" || origin === "demo_reference") return true;
  }
  return false;
}
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    const out = {};
    for (const key3 of Object.keys(value).sort()) {
      if (value[key3] !== void 0) {
        out[key3] = canonicalize(value[key3]);
      }
    }
    return out;
  }
  return value;
}
function computeDigest(value) {
  return createHash2("sha256").update(JSON.stringify(canonicalize(value))).digest("hex");
}
function assertNoPrivateFields(payload, path2 = "$") {
  if (Array.isArray(payload)) {
    for (let i = 0; i < payload.length; i++) {
      assertNoPrivateFields(payload[i], `${path2}[${i}]`);
    }
    return;
  }
  if (payload !== null && typeof payload === "object") {
    for (const [key3, value] of Object.entries(payload)) {
      if (FORBIDDEN_FIELD_SET.has(key3)) {
        throw new CatalogueContractError(
          "private_field_leak",
          `Forbidden private field "${key3}" detected at ${path2}.${key3}.`,
          { field: key3, path: `${path2}.${key3}` }
        );
      }
      assertNoPrivateFields(value, `${path2}.${key3}`);
    }
  }
}
function deriveStockStatus(format, { manageInventory = true, allowBackorder = false, inventoryQuantity = 0 }) {
  if (format === "ebook") return "digital_available";
  if (!manageInventory || allowBackorder) return "in_stock";
  if (!Number.isSafeInteger(inventoryQuantity) || inventoryQuantity <= 0) return "out_of_stock";
  if (inventoryQuantity <= 5) return "low_stock";
  return "in_stock";
}
function projectPublicEdition(edition, medusaBinding, bookSlug) {
  if (!edition || !medusaBinding) {
    throw new CatalogueContractError("missing_commerce_binding", "Published edition requires verified Medusa commerce binding.");
  }
  if (!isValidId(edition.editionId) || !EDITION_FORMATS.includes(edition.format)) {
    throw new CatalogueContractError("invalid_edition", "Invalid edition identifier or format.");
  }
  if (!isValidIsbn13(edition.isbn13)) {
    throw new CatalogueContractError("invalid_isbn", `Edition ${edition.editionId} requires a valid ISBN-13.`);
  }
  if (medusaBinding.currency !== "INR") {
    throw new CatalogueContractError("invalid_currency", "Only authoritative INR commerce pricing is supported.");
  }
  if (!Number.isSafeInteger(medusaBinding.priceMinor) || medusaBinding.priceMinor <= 0) {
    throw new CatalogueContractError("invalid_price", "Edition priceMinor must be a positive integer in paise.");
  }
  const mrpMinor = Number.isSafeInteger(medusaBinding.mrpMinor) && medusaBinding.mrpMinor >= medusaBinding.priceMinor ? medusaBinding.mrpMinor : medusaBinding.priceMinor;
  const stockStatus = deriveStockStatus(edition.format, medusaBinding);
  const available = medusaBinding.active === true && (edition.format === "ebook" || stockStatus === "in_stock" || stockStatus === "low_stock");
  const projected = {
    editionId: edition.editionId,
    format: edition.format,
    language: String(edition.language ?? "English").trim().slice(0, 60),
    isbn13: normalizeIsbn13(edition.isbn13),
    sku: medusaBinding.sku,
    medusaProductId: medusaBinding.medusaProductId,
    medusaVariantId: medusaBinding.medusaVariantId,
    currency: "INR",
    priceMinor: medusaBinding.priceMinor,
    mrpMinor,
    available,
    stockStatus,
    inventoryQuantity: edition.format === "ebook" ? null : Number.isSafeInteger(medusaBinding.inventoryQuantity) ? Math.max(0, medusaBinding.inventoryQuantity) : 0,
    purchasePath: `/books/${encodeURIComponent(bookSlug)}?edition=${encodeURIComponent(edition.editionId)}`
  };
  assertNoPrivateFields(projected);
  return projected;
}
function projectPublicAuthorSummary(author) {
  const projected = {
    authorId: author.authorId,
    slug: author.slug,
    displayName: author.displayName,
    penName: author.penName ?? null,
    photoUrl: author.photoUrl ? validatePublicHttpsUrl(author.photoUrl, { allowEmpty: true }) : null,
    role: author.role ?? null,
    location: author.location ?? null
  };
  assertNoPrivateFields(projected);
  return projected;
}
function projectPublicAuthorProfile(author, publishedBooks = []) {
  const projected = {
    authorId: author.authorId,
    slug: author.slug,
    displayName: author.displayName,
    penName: author.penName ?? null,
    photoUrl: author.photoUrl ? validatePublicHttpsUrl(author.photoUrl, { allowEmpty: true }) : null,
    role: author.role ?? null,
    category: author.category ?? null,
    location: author.location ?? null,
    bio: author.bio ?? "",
    testimonial: author.testimonial ?? null,
    featuredBookId: author.featuredBookId ?? (publishedBooks[0]?.bookId ?? null),
    featuredBookTitle: author.featuredBookTitle ?? (publishedBooks[0]?.title ?? null),
    displayOrder: Number.isSafeInteger(author.displayOrder) ? author.displayOrder : 9999,
    publishedBookIds: publishedBooks.map((b) => b.bookId),
    publishedBooks: publishedBooks.map((b) => ({
      bookId: b.bookId,
      slug: b.slug,
      title: b.title,
      coverImageUrl: b.coverImageUrl ?? null,
      language: b.language,
      publicationDate: b.publicationDate ?? null,
      startingPriceMinor: b.editions.length ? Math.min(...b.editions.map((e) => e.priceMinor)) : null,
      currency: "INR"
    })),
    publishedRevision: author.publishedRevision,
    publishedAt: author.publishedAt
  };
  assertNoPrivateFields(projected);
  return projected;
}
function projectPublicBook(book, authors, editions) {
  if (book.status !== "published") {
    throw new CatalogueContractError("not_published", "Only explicitly published books may be projected publicly.");
  }
  if (!Array.isArray(editions) || editions.length === 0) {
    throw new CatalogueContractError("no_published_editions", "Published book must have at least one verified edition.");
  }
  const projected = {
    bookId: book.bookId,
    slug: book.slug,
    title: book.title,
    subtitle: book.subtitle ?? null,
    synopsis: book.synopsis,
    language: book.language,
    pageCount: Number.isSafeInteger(book.pageCount) && book.pageCount > 0 ? book.pageCount : null,
    publicationDate: book.publicationDate ?? null,
    coverImageUrl: book.coverImageUrl ? validatePublicHttpsUrl(book.coverImageUrl, { allowEmpty: true }) : null,
    categories: [...book.categorySlugs],
    collections: [...book.collectionSlugs],
    authorIds: authors.map((a) => a.authorId),
    authors: authors.map(projectPublicAuthorSummary),
    editions,
    featured: Boolean(book.featured),
    displayOrder: Number.isSafeInteger(book.displayOrder) ? book.displayOrder : 9999,
    publishedRevision: book.publishedRevision,
    publishedAt: book.publishedAt
  };
  assertNoPrivateFields(projected);
  return projected;
}
function validateUniquenessAcrossCatalogue({ books = [], authors = [] }) {
  const bookIds = /* @__PURE__ */ new Set();
  const bookSlugs = /* @__PURE__ */ new Set();
  const editionIds = /* @__PURE__ */ new Set();
  const isbns = /* @__PURE__ */ new Set();
  const skus = /* @__PURE__ */ new Set();
  const variantIds = /* @__PURE__ */ new Set();
  const authorIds = /* @__PURE__ */ new Set();
  const authorSlugs = /* @__PURE__ */ new Set();
  for (const author of authors) {
    if (author.status === "archived") continue;
    if (authorIds.has(author.authorId)) {
      throw new CatalogueContractError("duplicate_author_id", `Duplicate authorId: ${author.authorId}`);
    }
    authorIds.add(author.authorId);
    if (authorSlugs.has(author.slug)) {
      throw new CatalogueContractError("duplicate_author_slug", `Duplicate author slug: ${author.slug}`);
    }
    authorSlugs.add(author.slug);
  }
  for (const book of books) {
    if (book.status === "archived") continue;
    if (bookIds.has(book.bookId)) {
      throw new CatalogueContractError("duplicate_book_id", `Duplicate bookId: ${book.bookId}`);
    }
    bookIds.add(book.bookId);
    if (bookSlugs.has(book.slug)) {
      throw new CatalogueContractError("duplicate_book_slug", `Duplicate book slug: ${book.slug}`);
    }
    bookSlugs.add(book.slug);
    for (const edition of book.editions ?? []) {
      if (editionIds.has(edition.editionId)) {
        throw new CatalogueContractError("duplicate_edition_id", `Duplicate editionId: ${edition.editionId}`);
      }
      editionIds.add(edition.editionId);
      const isbn = normalizeIsbn13(edition.isbn13);
      if (isbn) {
        if (isbns.has(isbn)) {
          throw new CatalogueContractError("duplicate_isbn", `Duplicate ISBN-13: ${isbn}`);
        }
        isbns.add(isbn);
      }
      if (edition.sku) {
        if (skus.has(edition.sku)) {
          throw new CatalogueContractError("duplicate_sku", `Duplicate SKU: ${edition.sku}`);
        }
        skus.add(edition.sku);
      }
      if (edition.medusaVariantId) {
        if (variantIds.has(edition.medusaVariantId)) {
          throw new CatalogueContractError(
            "duplicate_medusa_variant",
            `Duplicate Medusa variant ID: ${edition.medusaVariantId}`
          );
        }
        variantIds.add(edition.medusaVariantId);
      }
    }
  }
}

// server/catalogue/repository.mjs
var CATALOGUE_COLLECTIONS = Object.freeze({
  books: "catalogue_books",
  authors: "catalogue_authors",
  categories: "catalogue_categories",
  collections: "catalogue_collections",
  revisions: "catalogue_revisions",
  publications: "catalogue_publications",
  auditLogs: "catalogue_audit_logs",
  medusaLinks: "catalogue_medusa_links",
  mutationLock: "catalogue_mutation_lock"
});
var CatalogueServiceError = class extends Error {
  constructor(code, message, httpStatus = 400, details = null) {
    super(message);
    this.name = "CatalogueServiceError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
};
function cleanString(value, { field, min = 0, max = 500, required = false }) {
  if (value === void 0 || value === null || value === "") {
    if (required) {
      throw new CatalogueServiceError("validation_error", `${field} is required.`, 400);
    }
    return "";
  }
  if (typeof value !== "string") {
    throw new CatalogueServiceError("validation_error", `${field} must be a string.`, 400);
  }
  const trimmed = value.trim();
  if (required && trimmed.length < Math.max(1, min)) {
    throw new CatalogueServiceError("validation_error", `${field} must be at least ${Math.max(1, min)} characters.`, 400);
  }
  if (trimmed.length > max) {
    throw new CatalogueServiceError("validation_error", `${field} exceeds maximum length (${max}).`, 400);
  }
  return trimmed;
}
function cleanOrder(value, fallback = 9999) {
  if (value === void 0 || value === null) return fallback;
  if (!Number.isSafeInteger(value) || value < 1 || value > 9999) {
    throw new CatalogueServiceError("validation_error", "displayOrder must be an integer between 1 and 9999.", 400);
  }
  return value;
}
function ensureNoStaticDemo(candidate, allowSyntheticRecords) {
  if (!allowSyntheticRecords && isStaticDemoRecord(candidate)) {
    throw new CatalogueServiceError(
      "synthetic_record_rejected",
      "Static demo or synthetic fixture records cannot enter the live Central Catalogue.",
      422
    );
  }
}
function deriveAdminCapabilities(actor, adminDoc) {
  const activeAdmin = Boolean(
    actor && actor.email_verified === true && adminDoc && adminDoc.active === true && adminDoc.role === "admin"
  );
  if (!activeAdmin) {
    return {
      booksManager: false,
      authorsManager: false,
      categoriesManager: false,
      pricingInventoryManager: false,
      publicationApprover: false,
      storefrontPreview: false,
      auditViewer: false
    };
  }
  const publisher = actor.cataloguePublisher === true;
  const manager = publisher || actor.catalogueManager === true;
  return {
    booksManager: manager,
    authorsManager: manager,
    categoriesManager: manager,
    pricingInventoryManager: manager,
    publicationApprover: publisher,
    storefrontPreview: manager,
    auditViewer: manager
  };
}
function createCatalogueRepository({
  auth,
  db,
  clock = () => /* @__PURE__ */ new Date(),
  allowSyntheticRecords = false,
  requireExistingAdminSourceRecords = true
}) {
  const docRef = (col, id2) => db.collection(col).doc(id2);
  async function listCollection(colName) {
    const snap = await db.collection(colName).get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  async function verifyAdminActor(idToken, requiredPermission = "manager") {
    if (typeof idToken !== "string" || !idToken || idToken.length > 8192) {
      throw new CatalogueServiceError("unauthenticated", "Valid Bearer ID token is required.", 401);
    }
    let actor;
    try {
      actor = await auth.verifyIdToken(idToken, true);
    } catch {
      throw new CatalogueServiceError("unauthenticated", "Session token is invalid or revoked.", 401);
    }
    if (!actor || !isValidId(actor.uid) || actor.email_verified !== true) {
      throw new CatalogueServiceError("forbidden", "Verified administrator identity is required.", 403);
    }
    const adminSnap = await db.runTransaction(async (tx) => tx.get(docRef("admins", actor.uid)));
    const adminDoc = adminSnap.exists ? adminSnap.data() : null;
    const caps = deriveAdminCapabilities(actor, adminDoc);
    if (requiredPermission === "publisher" && !caps.publicationApprover) {
      throw new CatalogueServiceError(
        "forbidden",
        "Explicit cataloguePublisher approval authority is required for this operation.",
        403
      );
    }
    if (requiredPermission === "manager" && !caps.booksManager) {
      throw new CatalogueServiceError(
        "forbidden",
        "Active administrator with catalogueManager or cataloguePublisher claim is required.",
        403
      );
    }
    return { uid: actor.uid, email: actor.email ?? "", capabilities: caps, claims: actor, requiredPermission };
  }
  async function mutate(actor, work) {
    return db.runTransaction(async (tx) => {
      const guard = docRef(CATALOGUE_COLLECTIONS.mutationLock, "global");
      const lock = await tx.get(guard);
      const admin = await tx.get(docRef("admins", actor.uid));
      const caps = deriveAdminCapabilities(actor.claims, admin.exists ? admin.data() : null);
      if (!caps.booksManager || actor.requiredPermission === "publisher" && !caps.publicationApprover)
        throw new CatalogueServiceError("forbidden", "Catalogue authority changed.", 403);
      const result = await work(tx, caps);
      tx.set(guard, { revision: (lock.data()?.revision ?? 0) + 1, updatedAt: clock().toISOString() });
      return result;
    });
  }
  async function listInTransaction(tx, colName) {
    const collection = db.collection(colName);
    const snapshot2 = await tx.get(typeof collection.limit === "function" ? collection.limit(1001) : collection);
    if (snapshot2.docs.length > 1e3) throw new CatalogueServiceError("catalogue_capacity", "Catalogue review capacity exceeded; indexed publication required.", 503);
    return snapshot2.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  function makeAuditEvent({ entityType, entityId, action, fromStatus, toStatus, revisionNumber, actorUid, requestId, reason, at }) {
    const eventId = computeDigest([entityType, entityId, action, requestId]).slice(0, 32);
    return {
      eventId,
      entityType,
      entityId,
      action,
      fromStatus: fromStatus ?? null,
      toStatus: toStatus ?? null,
      revisionNumber: revisionNumber ?? null,
      actorUid,
      requestId,
      reason: cleanString(reason, { field: "reason", max: 400 }),
      at
    };
  }
  async function getCapabilities(idToken) {
    const actor = await verifyAdminActor(idToken, "manager");
    return { uid: actor.uid, capabilities: actor.capabilities };
  }
  async function upsertCategory({ idToken, requestId, input }) {
    const actor = await verifyAdminActor(idToken, "manager");
    if (!isValidId(requestId)) {
      throw new CatalogueServiceError("invalid_request", "Valid requestId is required.", 400);
    }
    if (!isValidId(input?.categoryId) || !isValidSlug(input?.slug)) {
      throw new CatalogueServiceError("validation_error", "Valid categoryId and lowercase slug are required.", 400);
    }
    const name = cleanString(input.name, { field: "name", min: 2, max: 80, required: true });
    const description = cleanString(input.description, { field: "description", max: 300 });
    const parentCategoryId = input.parentCategoryId ?? null;
    if (parentCategoryId !== null && (!isValidId(parentCategoryId) || parentCategoryId === input.categoryId)) {
      throw new CatalogueServiceError("validation_error", "Invalid parentCategoryId.", 400);
    }
    const now = clock().toISOString();
    return mutate(actor, async (tx, caps) => {
      const existingAll = await listInTransaction(tx, CATALOGUE_COLLECTIONS.categories);
      if (existingAll.some((c) => c.categoryId !== input.categoryId && c.slug === input.slug)) {
        throw new CatalogueServiceError("duplicate_slug", `Category slug "${input.slug}" is already in use.`, 409);
      }
      const ref = docRef(CATALOGUE_COLLECTIONS.categories, input.categoryId);
      const prev = await tx.get(ref);
      const record = {
        categoryId: input.categoryId,
        slug: input.slug,
        name,
        description,
        parentCategoryId,
        displayOrder: cleanOrder(input.displayOrder, 100),
        active: input.active !== false,
        createdAt: prev.exists ? prev.data().createdAt : now,
        updatedAt: now,
        updatedByUid: actor.uid
      };
      tx.set(ref, record);
      const audit = makeAuditEvent({
        entityType: "category",
        entityId: record.categoryId,
        action: prev.exists ? "category_updated" : "category_created",
        fromStatus: null,
        toStatus: null,
        revisionNumber: null,
        actorUid: actor.uid,
        requestId,
        reason: input.reason ?? "Category saved",
        at: now
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return record;
    });
  }
  async function upsertCollection({ idToken, requestId, input }) {
    const actor = await verifyAdminActor(idToken, "manager");
    if (!isValidId(requestId)) {
      throw new CatalogueServiceError("invalid_request", "Valid requestId is required.", 400);
    }
    if (!isValidId(input?.collectionId) || !isValidSlug(input?.slug)) {
      throw new CatalogueServiceError("validation_error", "Valid collectionId and lowercase slug are required.", 400);
    }
    const name = cleanString(input.name, { field: "name", min: 2, max: 80, required: true });
    const description = cleanString(input.description, { field: "description", max: 300 });
    const bookIds = Array.isArray(input.bookIds) ? [...new Set(input.bookIds)] : [];
    if (bookIds.length > 100 || bookIds.some((id2) => !isValidId(id2))) {
      throw new CatalogueServiceError("validation_error", "bookIds must contain up to 100 valid book IDs.", 400);
    }
    const now = clock().toISOString();
    return mutate(actor, async (tx, caps) => {
      const existingAll = await listInTransaction(tx, CATALOGUE_COLLECTIONS.collections);
      if (existingAll.some((c) => c.collectionId !== input.collectionId && c.slug === input.slug)) {
        throw new CatalogueServiceError("duplicate_slug", `Collection slug "${input.slug}" is already in use.`, 409);
      }
      const ref = docRef(CATALOGUE_COLLECTIONS.collections, input.collectionId);
      const prev = await tx.get(ref);
      const record = {
        collectionId: input.collectionId,
        slug: input.slug,
        name,
        description,
        bookIds,
        displayOrder: cleanOrder(input.displayOrder, 100),
        active: input.active !== false,
        createdAt: prev.exists ? prev.data().createdAt : now,
        updatedAt: now,
        updatedByUid: actor.uid
      };
      tx.set(ref, record);
      const audit = makeAuditEvent({
        entityType: "collection",
        entityId: record.collectionId,
        action: prev.exists ? "collection_updated" : "collection_created",
        fromStatus: null,
        toStatus: null,
        revisionNumber: null,
        actorUid: actor.uid,
        requestId,
        reason: input.reason ?? "Collection saved",
        at: now
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return record;
    });
  }
  async function upsertAuthorDraft({ idToken, requestId, input }) {
    const actor = await verifyAdminActor(idToken, "manager");
    if (!isValidId(requestId)) {
      throw new CatalogueServiceError("invalid_request", "Valid requestId is required.", 400);
    }
    if (!isValidId(input?.authorId) || !isValidSlug(input?.slug)) {
      throw new CatalogueServiceError("validation_error", "Valid authorId and slug are required.", 400);
    }
    ensureNoStaticDemo(
      { id: input.authorId, slug: input.slug, source: input.source, isDemo: input.isDemo },
      allowSyntheticRecords
    );
    const displayName = cleanString(input.displayName, { field: "displayName", min: 2, max: 100, required: true });
    const penName = cleanString(input.penName, { field: "penName", max: 100 }) || null;
    const photoUrl = validatePublicHttpsUrl(input.photoUrl ?? "", { allowEmpty: true }) || null;
    const role = cleanString(input.role, { field: "role", max: 100 }) || null;
    const category = cleanString(input.category, { field: "category", max: 60 }) || null;
    const location = cleanString(input.location, { field: "location", max: 100 }) || null;
    const bio = cleanString(input.bio, { field: "bio", max: 1500 });
    const testimonial = cleanString(input.testimonial, { field: "testimonial", max: 1e3 }) || null;
    const featuredBookId = input.featuredBookId ?? null;
    if (featuredBookId !== null && !isValidId(featuredBookId)) {
      throw new CatalogueServiceError("validation_error", "Invalid featuredBookId.", 400);
    }
    const featuredBookTitle = cleanString(input.featuredBookTitle, { field: "featuredBookTitle", max: 160 }) || null;
    const displayOrder = cleanOrder(input.displayOrder, 9999);
    const showOnOurAuthors = Boolean(input.showOnOurAuthors);
    const now = clock().toISOString();
    return mutate(actor, async (tx, caps) => {
      const allAuthors = await listInTransaction(tx, CATALOGUE_COLLECTIONS.authors);
      const allBooks = await listInTransaction(tx, CATALOGUE_COLLECTIONS.books);
      if (requireExistingAdminSourceRecords) {
        const sourceAuthor = await tx.get(docRef("authors", input.authorId));
        if (!sourceAuthor.exists) {
          throw new CatalogueServiceError(
            "missing_source_author",
            `Canonical Admin/PPMS author "${input.authorId}" does not exist.`,
            404
          );
        }
      }
      const ref = docRef(CATALOGUE_COLLECTIONS.authors, input.authorId);
      const prevSnap = await tx.get(ref);
      const prev = prevSnap.exists ? prevSnap.data() : null;
      if (prev?.status === "published") throw new CatalogueServiceError("withdraw_first", "Published author must be withdrawn by a publisher before editing.", 409);
      const nextRev = (prev?.currentRevision ?? 0) + 1;
      const candidate = {
        authorId: input.authorId,
        slug: input.slug,
        displayName,
        penName,
        photoUrl,
        role,
        category,
        location,
        bio,
        testimonial,
        featuredBookId,
        featuredBookTitle,
        showOnOurAuthors,
        displayOrder,
        status: "draft",
        currentRevision: nextRev,
        publishedRevision: prev?.publishedRevision ?? null,
        publishedAt: prev?.publishedAt ?? null,
        createdAt: prev?.createdAt ?? now,
        updatedAt: now,
        updatedByUid: actor.uid
      };
      candidate.revisionDigest = computeDigest({
        authorId: candidate.authorId,
        slug: candidate.slug,
        displayName: candidate.displayName,
        penName: candidate.penName,
        photoUrl: candidate.photoUrl,
        role: candidate.role,
        category: candidate.category,
        location: candidate.location,
        bio: candidate.bio,
        testimonial: candidate.testimonial,
        featuredBookId: candidate.featuredBookId,
        featuredBookTitle: candidate.featuredBookTitle,
        showOnOurAuthors: candidate.showOnOurAuthors,
        displayOrder: candidate.displayOrder
      });
      const mergedAuthors = [...allAuthors.filter((a) => a.authorId !== candidate.authorId), candidate];
      validateUniquenessAcrossCatalogue({ books: allBooks, authors: mergedAuthors });
      tx.set(ref, candidate);
      const revId = `author-${candidate.authorId}-r${nextRev}`;
      tx.create(docRef(CATALOGUE_COLLECTIONS.revisions, revId), {
        revisionId: revId,
        entityType: "author",
        entityId: candidate.authorId,
        revisionNumber: nextRev,
        status: "draft",
        snapshotDigest: candidate.revisionDigest,
        snapshot: {
          authorId: candidate.authorId,
          slug: candidate.slug,
          displayName: candidate.displayName,
          penName: candidate.penName,
          photoUrl: candidate.photoUrl,
          role: candidate.role,
          category: candidate.category,
          location: candidate.location,
          bio: candidate.bio,
          testimonial: candidate.testimonial,
          showOnOurAuthors: candidate.showOnOurAuthors,
          displayOrder: candidate.displayOrder
        },
        actorUid: actor.uid,
        reason: input.reason ?? "Author catalogue draft saved",
        createdAt: now
      });
      const audit = makeAuditEvent({
        entityType: "author",
        entityId: candidate.authorId,
        action: prev ? "author_draft_updated" : "author_draft_created",
        fromStatus: prev?.status ?? null,
        toStatus: "draft",
        revisionNumber: nextRev,
        actorUid: actor.uid,
        requestId,
        reason: input.reason ?? "Author draft saved",
        at: now
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return candidate;
    });
  }
  async function transitionAuthorStatus({ idToken, requestId, authorId, targetStatus, expectedDigest, reason = "" }) {
    const needsPublisher = ["approved", "published", "archived"].includes(targetStatus);
    const actor = await verifyAdminActor(idToken, needsPublisher ? "publisher" : "manager");
    if (!isValidId(requestId) || !isValidId(authorId)) {
      throw new CatalogueServiceError("invalid_request", "Valid requestId and authorId are required.", 400);
    }
    const allowedTransitions = {
      draft: ["review", "archived"],
      review: ["draft", "approved", "archived"],
      approved: ["draft", "published", "archived"],
      published: ["draft", "archived"],
      archived: ["draft"]
    };
    const now = clock().toISOString();
    return mutate(actor, async (tx, caps) => {
      const ref = docRef(CATALOGUE_COLLECTIONS.authors, authorId);
      const snap = await tx.get(ref);
      if (!snap.exists) {
        throw new CatalogueServiceError("not_found", `Catalogue author "${authorId}" not found.`, 404);
      }
      const current = snap.data();
      if (current.status === "published" && targetStatus !== "published") {
        if (!caps.publicationApprover) throw new CatalogueServiceError("forbidden", "Publisher approval required for withdrawal.", 403);
        const active = await listInTransaction(tx, CATALOGUE_COLLECTIONS.publications);
        if (active.some((p) => p.active === true && p.book?.authorIds?.includes(authorId))) throw new CatalogueServiceError("linked_publication", "Withdraw linked published books before withdrawing the author.", 409);
      }
      const auditId = computeDigest(["author", authorId, `status_${targetStatus}`, requestId]).slice(0, 32);
      const priorAudit = await tx.get(docRef(CATALOGUE_COLLECTIONS.auditLogs, auditId));
      if (priorAudit.exists) {
        if (priorAudit.data().actorUid === actor.uid && current.status === targetStatus) {
          return current;
        }
        throw new CatalogueServiceError("request_conflict", "Conflicting replay for requestId.", 409);
      }
      if (!allowedTransitions[current.status]?.includes(targetStatus)) {
        throw new CatalogueServiceError(
          "invalid_transition",
          `Cannot transition author from "${current.status}" directly to "${targetStatus}".`,
          409
        );
      }
      if (["approved", "published"].includes(targetStatus)) {
        if (!isValidSha256(expectedDigest) || expectedDigest !== current.revisionDigest) {
          throw new CatalogueServiceError(
            "digest_mismatch",
            "Author revision digest changed since review. Reload and confirm before approval/publication.",
            409
          );
        }
      }
      const updated = {
        ...current,
        status: targetStatus,
        publishedRevision: targetStatus === "published" ? current.currentRevision : targetStatus === "archived" ? null : current.publishedRevision,
        publishedAt: targetStatus === "published" ? now : targetStatus === "archived" ? null : current.publishedAt,
        updatedAt: now,
        updatedByUid: actor.uid
      };
      tx.set(ref, updated);
      const revId = `author-${authorId}-r${current.currentRevision}-${targetStatus}-${auditId}`;
      tx.create(docRef(CATALOGUE_COLLECTIONS.revisions, revId), {
        revisionId: revId,
        entityType: "author",
        entityId: authorId,
        revisionNumber: current.currentRevision,
        status: targetStatus,
        snapshotDigest: current.revisionDigest,
        snapshot: {
          authorId: updated.authorId,
          slug: updated.slug,
          displayName: updated.displayName,
          showOnOurAuthors: updated.showOnOurAuthors
        },
        actorUid: actor.uid,
        reason: cleanString(reason, { field: "reason", max: 400 }),
        createdAt: now
      });
      const audit = makeAuditEvent({
        entityType: "author",
        entityId: authorId,
        action: `status_${targetStatus}`,
        fromStatus: current.status,
        toStatus: targetStatus,
        revisionNumber: current.currentRevision,
        actorUid: actor.uid,
        requestId,
        reason: reason || `Author transitioned to ${targetStatus}`,
        at: now
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return updated;
    });
  }
  async function upsertBookDraft({ idToken, requestId, input }) {
    const actor = await verifyAdminActor(idToken, "manager");
    if (!isValidId(requestId)) {
      throw new CatalogueServiceError("invalid_request", "Valid requestId is required.", 400);
    }
    if (!isValidId(input?.bookId) || !isValidId(input?.projectId) || !isValidSlug(input?.slug)) {
      throw new CatalogueServiceError("validation_error", "Valid bookId, projectId, and slug are required.", 400);
    }
    ensureNoStaticDemo(
      { id: input.bookId, slug: input.slug, source: input.source, isDemo: input.isDemo },
      allowSyntheticRecords
    );
    if (isNonBookstoreProduct({ productClass: input.productClass, handle: input.slug, tags: input.tags })) {
      throw new CatalogueServiceError(
        "non_bookstore_product",
        "Publishing plans and service packages cannot be registered as bookstore books.",
        422
      );
    }
    const title = cleanString(input.title, { field: "title", min: 1, max: 160, required: true });
    const subtitle = cleanString(input.subtitle, { field: "subtitle", max: 200 }) || null;
    const synopsis = cleanString(input.synopsis, { field: "synopsis", min: 10, max: 3e3, required: true });
    const language = cleanString(input.language ?? "English", { field: "language", min: 2, max: 60, required: true });
    const pageCount = input.pageCount === void 0 || input.pageCount === null ? null : input.pageCount;
    if (pageCount !== null && (!Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > 1e4)) {
      throw new CatalogueServiceError("validation_error", "pageCount must be an integer between 1 and 10000.", 400);
    }
    const publicationDate = input.publicationDate ?? null;
    if (publicationDate !== null && !isValidIsoDate(publicationDate)) {
      throw new CatalogueServiceError("validation_error", "publicationDate must be YYYY-MM-DD.", 400);
    }
    const coverImageUrl = validatePublicHttpsUrl(input.coverImageUrl ?? "", { allowEmpty: true }) || null;
    const authorIds = Array.isArray(input.authorIds) ? [...new Set(input.authorIds)] : [];
    if (authorIds.length === 0 || authorIds.length > 10 || authorIds.some((id2) => !isValidId(id2))) {
      throw new CatalogueServiceError("validation_error", "Book requires 1 to 10 valid authorIds.", 400);
    }
    const categorySlugs = Array.isArray(input.categorySlugs) ? [...new Set(input.categorySlugs)] : [];
    if (categorySlugs.length > 10 || categorySlugs.some((s) => !isValidSlug(s))) {
      throw new CatalogueServiceError("validation_error", "categorySlugs must contain up to 10 valid slugs.", 400);
    }
    const collectionSlugs = Array.isArray(input.collectionSlugs) ? [...new Set(input.collectionSlugs)] : [];
    if (collectionSlugs.length > 10 || collectionSlugs.some((s) => !isValidSlug(s))) {
      throw new CatalogueServiceError("validation_error", "collectionSlugs must contain up to 10 valid slugs.", 400);
    }
    const rawEditions = Array.isArray(input.editions) ? input.editions : [];
    if (rawEditions.length === 0 || rawEditions.length > 10) {
      throw new CatalogueServiceError("validation_error", "Book requires 1 to 10 editions.", 400);
    }
    const editions = rawEditions.map((ed) => {
      if (!isValidId(ed?.editionId) || !EDITION_FORMATS.includes(ed?.format)) {
        throw new CatalogueServiceError("validation_error", "Each edition requires a valid editionId and format.", 400);
      }
      const isbn13 = normalizeIsbn13(ed.isbn13 ?? "");
      if (!isValidIsbn13(isbn13)) {
        throw new CatalogueServiceError(
          "invalid_isbn",
          `Edition "${ed.editionId}" requires a valid checksummed ISBN-13.`,
          400
        );
      }
      if (ed.sku !== void 0 && ed.sku !== null && ed.sku !== "" && !isValidSku(ed.sku)) {
        throw new CatalogueServiceError("invalid_sku", `Edition "${ed.editionId}" has an invalid SKU.`, 400);
      }
      if (isNonBookstoreProduct({ sku: ed.sku, productClass: ed.productClass })) {
        throw new CatalogueServiceError(
          "non_bookstore_product",
          `Edition "${ed.editionId}" uses a publishing-plan SKU or product class.`,
          422
        );
      }
      return {
        editionId: ed.editionId,
        format: ed.format,
        language: cleanString(ed.language ?? language, { field: "edition.language", min: 2, max: 60, required: true }),
        isbn13,
        sku: ed.sku || null,
        medusaProductId: ed.medusaProductId ?? null,
        medusaVariantId: ed.medusaVariantId ?? null
      };
    });
    const now = clock().toISOString();
    return mutate(actor, async (tx, caps) => {
      const allBooks = await listInTransaction(tx, CATALOGUE_COLLECTIONS.books);
      const allAuthors = await listInTransaction(tx, CATALOGUE_COLLECTIONS.authors);
      if (requireExistingAdminSourceRecords) {
        const projectSnap = await tx.get(docRef("projects", input.projectId));
        if (!projectSnap.exists) {
          throw new CatalogueServiceError(
            "missing_source_project",
            `Linked publishing project "${input.projectId}" does not exist.`,
            404
          );
        }
        const project = projectSnap.data();
        if (project.bookId && project.bookId !== input.bookId) {
          throw new CatalogueServiceError(
            "project_book_mismatch",
            `Project "${input.projectId}" is bound to bookId "${project.bookId}", not "${input.bookId}".`,
            409
          );
        }
      }
      for (const aId of authorIds) {
        const catAuthor = await tx.get(docRef(CATALOGUE_COLLECTIONS.authors, aId));
        if (!catAuthor.exists) {
          throw new CatalogueServiceError(
            "missing_catalogue_author",
            `Catalogue author profile "${aId}" must exist before linking to a book.`,
            400
          );
        }
      }
      const ref = docRef(CATALOGUE_COLLECTIONS.books, input.bookId);
      const prevSnap = await tx.get(ref);
      const prev = prevSnap.exists ? prevSnap.data() : null;
      if (prev?.status === "published") throw new CatalogueServiceError("withdraw_first", "Published book must be withdrawn by a publisher before editing.", 409);
      const nextRev = (prev?.currentRevision ?? 0) + 1;
      const candidate = {
        bookId: input.bookId,
        projectId: input.projectId,
        slug: input.slug,
        title,
        subtitle,
        synopsis,
        language,
        pageCount,
        publicationDate,
        coverImageUrl,
        authorIds,
        categorySlugs,
        collectionSlugs,
        editions,
        featured: Boolean(input.featured),
        displayOrder: cleanOrder(input.displayOrder, 9999),
        status: "draft",
        currentRevision: nextRev,
        publishedRevision: prev?.publishedRevision ?? null,
        publishedAt: prev?.publishedAt ?? null,
        createdAt: prev?.createdAt ?? now,
        updatedAt: now,
        updatedByUid: actor.uid
      };
      candidate.revisionDigest = computeDigest({
        bookId: candidate.bookId,
        projectId: candidate.projectId,
        slug: candidate.slug,
        title: candidate.title,
        subtitle: candidate.subtitle,
        synopsis: candidate.synopsis,
        language: candidate.language,
        pageCount: candidate.pageCount,
        publicationDate: candidate.publicationDate,
        coverImageUrl: candidate.coverImageUrl,
        authorIds: candidate.authorIds,
        categorySlugs: candidate.categorySlugs,
        collectionSlugs: candidate.collectionSlugs,
        editions: candidate.editions,
        featured: candidate.featured,
        displayOrder: candidate.displayOrder
      });
      const mergedBooks = [...allBooks.filter((b) => b.bookId !== candidate.bookId), candidate];
      validateUniquenessAcrossCatalogue({ books: mergedBooks, authors: allAuthors });
      tx.set(ref, candidate);
      const revId = `book-${candidate.bookId}-r${nextRev}`;
      tx.create(docRef(CATALOGUE_COLLECTIONS.revisions, revId), {
        revisionId: revId,
        entityType: "book",
        entityId: candidate.bookId,
        revisionNumber: nextRev,
        status: "draft",
        snapshotDigest: candidate.revisionDigest,
        snapshot: {
          bookId: candidate.bookId,
          projectId: candidate.projectId,
          slug: candidate.slug,
          title: candidate.title,
          editions: candidate.editions,
          authorIds: candidate.authorIds,
          categorySlugs: candidate.categorySlugs,
          collectionSlugs: candidate.collectionSlugs
        },
        actorUid: actor.uid,
        reason: input.reason ?? "Book catalogue draft saved",
        createdAt: now
      });
      const audit = makeAuditEvent({
        entityType: "book",
        entityId: candidate.bookId,
        action: prev ? "book_draft_updated" : "book_draft_created",
        fromStatus: prev?.status ?? null,
        toStatus: "draft",
        revisionNumber: nextRev,
        actorUid: actor.uid,
        requestId,
        reason: input.reason ?? "Book draft saved",
        at: now
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return candidate;
    });
  }
  async function saveMedusaEditionLink({ idToken, requestId, link }) {
    const actor = await verifyAdminActor(idToken, "manager");
    if (!isValidId(requestId)) {
      throw new CatalogueServiceError("invalid_request", "Valid requestId is required.", 400);
    }
    if (!link || !isValidId(link.bookId) || !isValidId(link.editionId) || !isValidId(link.projectId)) {
      throw new CatalogueServiceError("validation_error", "Valid bookId, editionId, and projectId are required.", 400);
    }
    if (!isValidId(link.medusaProductId) || !isValidId(link.medusaVariantId) || !isValidSku(link.sku)) {
      throw new CatalogueServiceError("validation_error", "Valid medusaProductId, medusaVariantId, and SKU are required.", 400);
    }
    if (!EDITION_FORMATS.includes(link.format) || !isValidIsbn13(link.isbn13)) {
      throw new CatalogueServiceError("validation_error", "Valid edition format and ISBN-13 are required.", 400);
    }
    if (link.currency !== "INR" || !Number.isSafeInteger(link.priceMinor) || link.priceMinor <= 0) {
      throw new CatalogueServiceError("validation_error", "Authoritative INR priceMinor (positive integer paise) is required.", 400);
    }
    if (link.productClass !== "bookstore_edition" || isNonBookstoreProduct(link)) {
      throw new CatalogueServiceError(
        "non_bookstore_product",
        "Only bookstore_edition Medusa variants may be bound to catalogue editions.",
        422
      );
    }
    ensureNoStaticDemo(
      { id: link.medusaProductId, handle: link.medusaHandle, metadata: link.metadata },
      allowSyntheticRecords
    );
    const now = clock().toISOString();
    return mutate(actor, async (tx, caps) => {
      const existingLinks = await listInTransaction(tx, CATALOGUE_COLLECTIONS.medusaLinks);
      for (const other of existingLinks) {
        if (other.editionId === link.editionId) continue;
        if (other.medusaVariantId === link.medusaVariantId) {
          throw new CatalogueServiceError("duplicate_medusa_variant", `Variant "${link.medusaVariantId}" is already bound to ${other.editionId}.`, 409);
        }
        if (other.sku === link.sku) {
          throw new CatalogueServiceError("duplicate_sku", `SKU "${link.sku}" is already bound to ${other.editionId}.`, 409);
        }
        if (normalizeIsbn13(other.isbn13) === normalizeIsbn13(link.isbn13)) {
          throw new CatalogueServiceError("duplicate_isbn", `ISBN-13 "${link.isbn13}" is already bound to ${other.editionId}.`, 409);
        }
      }
      const bookRef = docRef(CATALOGUE_COLLECTIONS.books, link.bookId);
      const bookSnap = await tx.get(bookRef);
      if (!bookSnap.exists) {
        throw new CatalogueServiceError("not_found", `Catalogue book "${link.bookId}" not found.`, 404);
      }
      const book = bookSnap.data();
      if (book.projectId !== link.projectId) throw new CatalogueServiceError("project_book_mismatch", "Commerce link project does not match book.", 409);
      const matchedEdition = book.editions.find((e) => e.editionId === link.editionId);
      if (!matchedEdition) {
        throw new CatalogueServiceError("not_found", `Edition "${link.editionId}" not found on book "${link.bookId}".`, 404);
      }
      if (matchedEdition.format !== link.format) {
        throw new CatalogueServiceError("format_mismatch", `Edition format "${matchedEdition.format}" does not match Medusa format "${link.format}".`, 409);
      }
      if (normalizeIsbn13(matchedEdition.isbn13) !== normalizeIsbn13(link.isbn13)) {
        throw new CatalogueServiceError("isbn_mismatch", "Edition ISBN-13 does not match Medusa variant ISBN-13.", 409);
      }
      const ref = docRef(CATALOGUE_COLLECTIONS.medusaLinks, link.editionId);
      const prevSnap = await tx.get(ref);
      if (prevSnap.exists && prevSnap.data().bookId !== link.bookId) throw new CatalogueServiceError("edition_owner_mismatch", "Edition link belongs to a different book.", 409);
      const pubRef = docRef(CATALOGUE_COLLECTIONS.publications, link.bookId);
      const pubSnap = await tx.get(pubRef);
      const mrpMinor = Number.isSafeInteger(link.mrpMinor) && link.mrpMinor >= link.priceMinor ? link.mrpMinor : link.priceMinor;
      const record = {
        editionId: link.editionId,
        bookId: link.bookId,
        projectId: link.projectId,
        format: link.format,
        isbn13: normalizeIsbn13(link.isbn13),
        sku: link.sku,
        medusaProductId: link.medusaProductId,
        medusaVariantId: link.medusaVariantId,
        productClass: "bookstore_edition",
        currency: "INR",
        priceMinor: link.priceMinor,
        mrpMinor,
        manageInventory: link.format === "ebook" ? false : link.manageInventory !== false,
        allowBackorder: Boolean(link.allowBackorder),
        inventoryQuantity: link.format === "ebook" ? null : Number.isSafeInteger(link.inventoryQuantity) ? Math.max(0, link.inventoryQuantity) : 0,
        active: link.active !== false,
        syncedAt: now,
        createdAt: prevSnap.exists ? prevSnap.data().createdAt : now,
        updatedAt: now,
        updatedByUid: actor.uid
      };
      record.commerceDigest = computeDigest({
        sku: record.sku,
        medusaProductId: record.medusaProductId,
        medusaVariantId: record.medusaVariantId,
        priceMinor: record.priceMinor,
        mrpMinor: record.mrpMinor,
        inventoryQuantity: record.inventoryQuantity,
        active: record.active
      });
      tx.set(ref, record);
      if (pubSnap.exists && pubSnap.data().active === true) {
        const pub = pubSnap.data();
        const updatedEditions = pub.book.editions.map(
          (ed) => ed.editionId === link.editionId ? projectPublicEdition(matchedEdition, record, book.slug) : ed
        );
        const nextPublicBook = { ...pub.book, editions: updatedEditions };
        assertNoPrivateFields(nextPublicBook);
        tx.set(pubRef, {
          ...pub,
          book: nextPublicBook,
          projectionDigest: computeDigest(nextPublicBook),
          updatedAt: now
        });
      }
      const audit = makeAuditEvent({
        entityType: "medusa_link",
        entityId: link.editionId,
        action: prevSnap.exists ? "medusa_link_synced" : "medusa_link_created",
        fromStatus: null,
        toStatus: null,
        revisionNumber: book.currentRevision,
        actorUid: actor.uid,
        requestId,
        reason: link.reason ?? "Medusa commerce variant linked/synced",
        at: now
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return record;
    });
  }
  async function transitionBookStatus({ idToken, requestId, bookId, targetStatus, expectedDigest, reason = "" }) {
    const needsPublisher = ["approved", "published", "archived"].includes(targetStatus);
    const actor = await verifyAdminActor(idToken, needsPublisher ? "publisher" : "manager");
    if (!isValidId(requestId) || !isValidId(bookId)) {
      throw new CatalogueServiceError("invalid_request", "Valid requestId and bookId are required.", 400);
    }
    const allowedTransitions = {
      draft: ["review", "archived"],
      review: ["draft", "approved", "archived"],
      approved: ["draft", "published", "archived"],
      published: ["draft", "archived"],
      archived: ["draft"]
    };
    const now = clock().toISOString();
    return mutate(actor, async (tx, caps) => {
      const bookRef = docRef(CATALOGUE_COLLECTIONS.books, bookId);
      const bookSnap = await tx.get(bookRef);
      if (!bookSnap.exists) {
        throw new CatalogueServiceError("not_found", `Catalogue book "${bookId}" not found.`, 404);
      }
      const current = bookSnap.data();
      if (current.status === "published" && targetStatus !== "published" && !caps.publicationApprover)
        throw new CatalogueServiceError("forbidden", "Publisher approval required for withdrawal.", 403);
      const auditId = computeDigest(["book", bookId, `status_${targetStatus}`, requestId]).slice(0, 32);
      const priorAudit = await tx.get(docRef(CATALOGUE_COLLECTIONS.auditLogs, auditId));
      if (priorAudit.exists) {
        if (priorAudit.data().actorUid === actor.uid && current.status === targetStatus) {
          return current;
        }
        throw new CatalogueServiceError("request_conflict", "Conflicting replay for requestId.", 409);
      }
      if (!allowedTransitions[current.status]?.includes(targetStatus)) {
        throw new CatalogueServiceError(
          "invalid_transition",
          `Cannot transition book from "${current.status}" directly to "${targetStatus}".`,
          409
        );
      }
      if (["approved", "published"].includes(targetStatus)) {
        if (!isValidSha256(expectedDigest) || expectedDigest !== current.revisionDigest) {
          throw new CatalogueServiceError(
            "digest_mismatch",
            "Book revision digest changed since review. Reload and confirm before approval/publication.",
            409
          );
        }
      }
      const pubRef = docRef(CATALOGUE_COLLECTIONS.publications, bookId);
      let projectedPublicBook = null;
      if (targetStatus === "published") {
        const linkedAuthors = [];
        for (const aId of current.authorIds) {
          const aSnap = await tx.get(docRef(CATALOGUE_COLLECTIONS.authors, aId));
          if (!aSnap.exists || aSnap.data().status !== "published") {
            throw new CatalogueServiceError(
              "author_not_published",
              `Author "${aId}" must be explicitly published before publishing book "${bookId}".`,
              409
            );
          }
          linkedAuthors.push(aSnap.data());
        }
        const projectedEditions = [];
        for (const ed of current.editions) {
          const linkSnap = await tx.get(docRef(CATALOGUE_COLLECTIONS.medusaLinks, ed.editionId));
          if (!linkSnap.exists) {
            throw new CatalogueServiceError(
              "missing_medusa_binding",
              `Edition "${ed.editionId}" requires a verified Medusa product/variant link before publication.`,
              409
            );
          }
          const link = linkSnap.data();
          if (link.bookId !== bookId || link.projectId !== current.projectId || link.editionId !== ed.editionId || link.format !== ed.format || normalizeIsbn13(link.isbn13) !== normalizeIsbn13(ed.isbn13) || link.active !== true)
            throw new CatalogueServiceError("commerce_binding_mismatch", "Edition commerce binding requires reconciliation.", 409);
          projectedEditions.push(projectPublicEdition(ed, link, current.slug));
        }
        const nextBookForProjection = {
          ...current,
          status: "published",
          publishedRevision: current.currentRevision,
          publishedAt: now
        };
        projectedPublicBook = projectPublicBook(nextBookForProjection, linkedAuthors, projectedEditions);
        tx.set(pubRef, {
          bookId,
          slug: current.slug,
          active: true,
          withdrawnAt: null,
          publishedRevision: current.currentRevision,
          publishedAt: now,
          book: projectedPublicBook,
          projectionDigest: computeDigest(projectedPublicBook),
          updatedAt: now
        });
      } else if (current.status === "published" && (targetStatus === "archived" || targetStatus === "draft")) {
        tx.set(pubRef, {
          bookId,
          slug: current.slug,
          active: false,
          withdrawnAt: now,
          publishedRevision: current.publishedRevision,
          publishedAt: current.publishedAt,
          book: null,
          projectionDigest: computeDigest({ bookId, active: false, withdrawnAt: now }),
          updatedAt: now
        });
      }
      const updated = {
        ...current,
        status: targetStatus,
        publishedRevision: targetStatus === "published" ? current.currentRevision : targetStatus === "archived" ? null : current.publishedRevision,
        publishedAt: targetStatus === "published" ? now : targetStatus === "archived" ? null : current.publishedAt,
        updatedAt: now,
        updatedByUid: actor.uid
      };
      tx.set(bookRef, updated);
      const revId = `book-${bookId}-r${current.currentRevision}-${targetStatus}-${auditId}`;
      tx.create(docRef(CATALOGUE_COLLECTIONS.revisions, revId), {
        revisionId: revId,
        entityType: "book",
        entityId: bookId,
        revisionNumber: current.currentRevision,
        status: targetStatus,
        snapshotDigest: current.revisionDigest,
        snapshot: {
          bookId: updated.bookId,
          slug: updated.slug,
          title: updated.title,
          status: targetStatus,
          publishedRevision: updated.publishedRevision
        },
        actorUid: actor.uid,
        reason: cleanString(reason, { field: "reason", max: 400 }),
        createdAt: now
      });
      const audit = makeAuditEvent({
        entityType: "book",
        entityId: bookId,
        action: current.status === "published" && targetStatus !== "published" ? "publication_withdrawn" : `status_${targetStatus}`,
        fromStatus: current.status,
        toStatus: targetStatus,
        revisionNumber: current.currentRevision,
        actorUid: actor.uid,
        requestId,
        reason: reason || `Book transitioned to ${targetStatus}`,
        at: now
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return { book: updated, publication: projectedPublicBook };
    });
  }
  async function previewBook({ idToken, bookId }) {
    await verifyAdminActor(idToken, "manager");
    if (!isValidId(bookId)) {
      throw new CatalogueServiceError("invalid_request", "Valid bookId is required.", 400);
    }
    const book = (await listCollection(CATALOGUE_COLLECTIONS.books)).find((b) => b.bookId === bookId);
    if (!book) {
      throw new CatalogueServiceError("not_found", `Catalogue book "${bookId}" not found.`, 404);
    }
    const allAuthors = await listCollection(CATALOGUE_COLLECTIONS.authors);
    const allLinks = await listCollection(CATALOGUE_COLLECTIONS.medusaLinks);
    const authors = book.authorIds.map((id2) => allAuthors.find((a) => a.authorId === id2)).filter(Boolean);
    const editions = [];
    const warnings = [];
    for (const ed of book.editions) {
      const link = allLinks.find((l) => l.editionId === ed.editionId);
      if (!link) {
        warnings.push(`Edition ${ed.editionId} (${ed.format}) is not linked to a Medusa variant yet.`);
        continue;
      }
      editions.push(projectPublicEdition(ed, link, book.slug));
    }
    for (const author of authors) {
      if (author.status !== "published") {
        warnings.push(`Author ${author.displayName} (${author.authorId}) is currently "${author.status}" (must be published before release).`);
      }
    }
    const previewProjection = editions.length > 0 ? projectPublicBook(
      {
        ...book,
        status: "published",
        publishedRevision: book.currentRevision,
        publishedAt: book.publishedAt ?? clock().toISOString()
      },
      authors,
      editions
    ) : null;
    return {
      isPreview: true,
      actualStatus: book.status,
      currentRevision: book.currentRevision,
      revisionDigest: book.revisionDigest,
      readyToPublish: book.status === "approved" && warnings.length === 0 && Boolean(previewProjection),
      warnings,
      preview: previewProjection
    };
  }
  async function readPublishedBooks() {
    return db.runTransaction(async (tx) => {
      const pubs = await listInTransaction(tx, CATALOGUE_COLLECTIONS.publications);
      const authors = await listInTransaction(tx, CATALOGUE_COLLECTIONS.authors);
      const books = await listInTransaction(tx, CATALOGUE_COLLECTIONS.books);
      const items = [];
      for (const p of pubs) {
        if (p.active !== true || !p.book || p.book.bookId !== p.bookId) continue;
        const book = books.find((b) => b.bookId === p.bookId);
        if (!book || book.status !== "published" || book.publishedRevision !== p.publishedRevision || !Array.isArray(p.book.authorIds) || p.book.authorIds.length === 0 || p.book.authorIds.some((id2) => !authors.some((a) => a.authorId === id2 && a.status === "published"))) continue;
        if (p.projectionDigest !== computeDigest(p.book)) throw new CatalogueServiceError("projection_integrity", "Publication digest mismatch.", 503);
        assertNoPrivateFields(p.book);
        items.push(p.book);
      }
      return items;
    });
  }
  async function readPublishedAuthors() {
    const authors = await listCollection(CATALOGUE_COLLECTIONS.authors);
    const publishedBooks = await readPublishedBooks();
    const publishedAuthors = authors.filter((a) => a.status === "published" && a.showOnOurAuthors === true).sort((a, b) => a.displayOrder - b.displayOrder || a.displayName.localeCompare(b.displayName));
    return publishedAuthors.map((author) => {
      const linkedBooks = publishedBooks.filter((b) => b.authorIds.includes(author.authorId));
      return projectPublicAuthorProfile(author, linkedBooks);
    });
  }
  async function readActiveCategories() {
    const categories = await listCollection(CATALOGUE_COLLECTIONS.categories);
    const books = await readPublishedBooks();
    return categories.filter((c) => c.active === true).sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name)).map((c) => ({
      categoryId: c.categoryId,
      slug: c.slug,
      name: c.name,
      description: c.description ?? "",
      parentCategoryId: c.parentCategoryId ?? null,
      displayOrder: c.displayOrder,
      publishedBookCount: books.filter((b) => b.categories.includes(c.slug)).length
    }));
  }
  async function readActiveCollections() {
    const cols = await listCollection(CATALOGUE_COLLECTIONS.collections);
    const books = await readPublishedBooks();
    const publishedBookIdSet = new Set(books.map((b) => b.bookId));
    return cols.filter((c) => c.active === true).sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name)).map((c) => {
      const liveIds = (c.bookIds ?? []).filter((id2) => publishedBookIdSet.has(id2));
      return {
        collectionId: c.collectionId,
        slug: c.slug,
        name: c.name,
        description: c.description ?? "",
        displayOrder: c.displayOrder,
        bookIds: liveIds,
        publishedBookCount: liveIds.length
      };
    });
  }
  async function adminListBooks(idToken) {
    await verifyAdminActor(idToken, "manager");
    return listCollection(CATALOGUE_COLLECTIONS.books);
  }
  async function adminListAuthors(idToken) {
    await verifyAdminActor(idToken, "manager");
    return listCollection(CATALOGUE_COLLECTIONS.authors);
  }
  async function adminListAuditLogs(idToken, { entityId = null, limit = 50 } = {}) {
    await verifyAdminActor(idToken, "manager");
    const safeLimit = Math.max(1, Math.min(200, Number.isSafeInteger(limit) ? limit : 50));
    const logs = await listCollection(CATALOGUE_COLLECTIONS.auditLogs);
    return logs.filter((e) => !entityId || e.entityId === entityId).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, safeLimit);
  }
  async function adminListRevisions(idToken, entityId) {
    await verifyAdminActor(idToken, "manager");
    if (!isValidId(entityId)) {
      throw new CatalogueServiceError("invalid_request", "Valid entityId is required.", 400);
    }
    const revs = await listCollection(CATALOGUE_COLLECTIONS.revisions);
    return revs.filter((r) => r.entityId === entityId).sort((a, b) => b.revisionNumber - a.revisionNumber || String(b.createdAt).localeCompare(String(a.createdAt)));
  }
  return {
    collections: CATALOGUE_COLLECTIONS,
    getCapabilities,
    upsertCategory,
    upsertCollection,
    upsertAuthorDraft,
    transitionAuthorStatus,
    upsertBookDraft,
    transitionBookStatus,
    saveMedusaEditionLink,
    previewBook,
    readPublishedBooks,
    readPublishedAuthors,
    readActiveCategories,
    readActiveCollections,
    adminListBooks,
    adminListAuthors,
    adminListAuditLogs,
    adminListRevisions
  };
}

// server/catalogue/reviewFeed.mjs
var CONTROL = "catalogue_feed_control";
var REVISIONS = "catalogue_feed_revisions";
var MAX = 1e3;
var MAX_BYTES = 8 * 1024 * 1024;
var unavailable = () => Object.assign(new Error("Catalogue unavailable or awaiting approval."), { statusCode: 503 });
var id = (v) => {
  if (!isValidId(v)) throw unavailable();
  return v;
};
var text = (v, max = 3e3) => {
  if (v == null) return "";
  if (typeof v !== "string" || v.length > max) throw unavailable();
  return v;
};
var image = (v) => v ? validatePublicHttpsUrl(v) : "";
var price = (v) => {
  if (!Number.isSafeInteger(v) || v <= 0 || v > 9999999999) throw unavailable();
  return v;
};
var unique = (values) => {
  if (new Set(values).size !== values.length) throw unavailable();
};
async function rows(db, tx, name) {
  const result = await tx.get(db.collection(name).limit(MAX + 1));
  if (result.docs.length > MAX) throw unavailable();
  return result.docs.map((d) => ({ key: d.id, value: d.data() }));
}
async function snapshot(db, tx) {
  const [authorRows, bookRows, pubRows] = await Promise.all([
    rows(db, tx, "catalogue_authors"),
    rows(db, tx, "catalogue_books"),
    rows(db, tx, "catalogue_publications")
  ]);
  const authorById = new Map(authorRows.filter((x) => x.value.status === "published" && x.value.showOnOurAuthors === true).map((x) => [x.key, x.value]));
  const bookById = new Map(bookRows.map((x) => [x.key, x.value]));
  const books = [], authors = [], variants = [], editionIds = [];
  for (const { key: key3, value: p } of pubRows) {
    if (p.active !== true) continue;
    const b = bookById.get(key3);
    if (!b || b.status !== "published" || p.bookId !== key3 || p.book?.bookId !== key3 || b.publishedRevision !== p.publishedRevision || computeDigest(p.book) !== p.projectionDigest) throw unavailable();
    const v = p.book;
    if (!Array.isArray(v.authorIds) || v.authorIds.length !== 1 || !authorById.has(v.authorIds[0])) throw unavailable();
    const aid = id(v.authorIds[0]), a = authorById.get(aid);
    if (a.authorId !== aid || !Array.isArray(v.editions) || !v.editions.length || v.editions.length > 20) throw unavailable();
    const editions = v.editions.map((e) => {
      const eid = id(e.editionId);
      if (!/^variant_[A-Za-z0-9_-]+$/.test(e.medusaVariantId) || !/^prod_[A-Za-z0-9_-]+$/.test(e.medusaProductId) || e.currency !== "INR" || !["paperback", "hardcover", "ebook"].includes(e.format)) throw unavailable();
      editionIds.push(eid);
      variants.push(e.medusaVariantId);
      return { id: eid, published: true, format: e.format, language: text(e.language, 80), isbn: text(e.isbn13, 40), sku: text(e.sku, 80), medusaVariantId: e.medusaVariantId, priceMinor: price(e.priceMinor), currency: "INR", availability: e.stockStatus === "out_of_stock" ? "out_of_stock" : "unknown", gallery: [] };
    });
    const first = v.editions[0], selected = editions[0];
    books.push({ id: id(key3), published: true, title: text(v.title, 160), authorId: aid, authorName: text(a.displayName, 100), genre: text(v.categories?.[0], 120), language: text(v.language, 80), format: selected.format, price: selected.priceMinor / 100, mrp: Math.max(price(first.mrpMinor), selected.priceMinor) / 100, sellingPrice: selected.priceMinor / 100, isbn: selected.isbn, cover: image(v.coverImageUrl), description: text(v.synopsis), displayOrder: Number.isSafeInteger(v.displayOrder) ? v.displayOrder : 9999, medusaProductId: first.medusaProductId, editions, astralinkStoreEnabled: false, amazon: "", flipkart: "" });
  }
  unique(editionIds);
  unique(variants);
  unique(books.map((b) => b.id));
  for (const [key3, a] of authorById) {
    if (a.authorId !== key3) throw unavailable();
    const linked = books.filter((b) => b.authorId === key3);
    authors.push({ id: id(key3), published: true, showOnOurAuthors: true, name: text(a.displayName, 100), photo: image(a.photoUrl), role: text(a.role, 100), category: text(a.category, 60), location: text(a.location, 100), bio: text(a.bio, 1500), testimonial: text(a.testimonial, 1e3), featuredBookTitle: linked.find((b) => b.id === a.featuredBookId)?.title ?? linked[0]?.title ?? "", displayOrder: Number.isSafeInteger(a.displayOrder) ? a.displayOrder : 9999 });
  }
  books.sort((a, b) => a.id.localeCompare(b.id));
  authors.sort((a, b) => a.id.localeCompare(b.id));
  const data = { books, authors };
  assertNoPrivateFields(data);
  if (Buffer.byteLength(JSON.stringify(data)) > MAX_BYTES - 1024) throw unavailable();
  return { data, digest: computeDigest(data) };
}
function createReviewCatalogueFeed({ db, auth }) {
  return {
    async preview() {
      return db.runTransaction((tx) => snapshot(db, tx));
    },
    async adminPreview(idToken) {
      const actor = await auth.verifyIdToken(idToken, true);
      return db.runTransaction(async (tx) => {
        const staff = await tx.get(db.doc("admins/" + actor.uid));
        const capabilities = deriveAdminCapabilities(actor, staff.data());
        if (!capabilities.storefrontPreview) throw Object.assign(new Error("Administrator permission required."), { statusCode: 403 });
        const guard = await tx.get(db.doc("catalogue_mutation_lock/global"));
        const { data, digest } = await snapshot(db, tx);
        return { digest, guardRevision: guard.data()?.revision ?? 0, capabilities, data };
      });
    },
    async approve(idToken, expectedDigest, expectedGuardRevision) {
      const actor = await auth.verifyIdToken(idToken, true);
      return db.runTransaction(async (tx) => {
        const staff = await tx.get(db.doc("admins/" + actor.uid));
        if (!deriveAdminCapabilities(actor, staff.data()).publicationApprover) throw Object.assign(new Error("Publisher approval required."), { statusCode: 403 });
        const guard = await tx.get(db.doc("catalogue_mutation_lock/global"));
        if (expectedGuardRevision !== void 0 && expectedGuardRevision !== (guard.data()?.revision ?? 0)) throw Object.assign(new Error("Catalogue changed since preview."), { statusCode: 409 });
        const { digest } = await snapshot(db, tx);
        if (digest !== expectedDigest) throw Object.assign(new Error("Catalogue changed since preview."), { statusCode: 409 });
        const active = db.doc(CONTROL + "/active"), revision = db.doc(REVISIONS + "/" + digest);
        const saved = await tx.get(revision);
        if (!saved.exists) tx.create(revision, { digest, approvedBy: actor.uid, approvedAt: (/* @__PURE__ */ new Date()).toISOString() });
        tx.set(active, { digest, guardRevision: guard.data()?.revision ?? 0, approvedBy: actor.uid, approvedAt: (/* @__PURE__ */ new Date()).toISOString() });
        return digest;
      });
    },
    async read() {
      return db.runTransaction(async (tx) => {
        const active = await tx.get(db.doc(CONTROL + "/active"));
        if (!active.exists) throw unavailable();
        const control = active.data();
        if (typeof control.digest !== "string" || !/^[a-f0-9]{64}$/.test(control.digest)) throw unavailable();
        const revision = await tx.get(db.doc(REVISIONS + "/" + control.digest));
        const guard = await tx.get(db.doc("catalogue_mutation_lock/global"));
        if (!revision.exists || revision.data().digest !== control.digest || control.guardRevision !== (guard.data()?.revision ?? 0)) throw unavailable();
        const { data, digest } = await snapshot(db, tx);
        if (digest !== control.digest) throw unavailable();
        return { version: 1, channel: "bookstore", data: { published: true, revision: digest, ...data } };
      });
    }
  };
}
function reviewCatalogueHttpHandler(feed) {
  return async (req, res) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" });
    if (req.method !== "GET") {
      res.set("Allow", "GET");
      return res.status(405).json({ error: "Method not allowed." });
    }
    if (Object.keys(req.query ?? {}).length) return res.status(400).json({ error: "Invalid catalogue query." });
    try {
      return res.status(200).json(await feed.read());
    } catch {
      return res.status(503).json({ error: "Catalogue unavailable or awaiting approval." });
    }
  };
}

// server/catalogue/reviewAdminRouter.mjs
import express from "express";
function createIsolatedCatalogueAdminRouter({ db, auth, feed }) {
  const router = express.Router();
  const repository = createCatalogueRepository({ db, auth });
  router.use((req, res, next) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" });
    if (req.get("origin") && req.get("origin") !== "http://127.0.0.1:3001") return res.status(403).json({ error: { code: "origin_denied" } });
    if (Object.keys(req.query ?? {}).length) return res.status(400).json({ error: { code: "invalid_query" } });
    const token = /^Bearer ([^\s]{1,8192})$/.exec(req.get("authorization") || "")?.[1];
    if (!token) return res.status(401).json({ error: { code: "unauthenticated" } });
    req.catalogueToken = token;
    next();
  });
  const handle = (fn) => async (req, res) => {
    try {
      await auth.verifyIdToken(req.catalogueToken, true);
    } catch {
      return res.status(401).json({ error: { code: "unauthenticated" } });
    }
    try {
      return res.json({ apiVersion: "bookstore.v1", data: await fn(req) });
    } catch (e) {
      const candidate = e.statusCode ?? e.httpStatus;
      const status = [400, 401, 403, 409, 422, 503].includes(candidate) ? candidate : 503;
      return res.status(status).json({ error: { code: status === 403 ? "forbidden" : status === 409 ? "preview_conflict" : status === 401 ? "unauthenticated" : status === 400 ? "invalid_request" : "catalogue_unavailable" } });
    }
  };
  router.get("/capabilities", handle((req) => repository.getCapabilities(req.catalogueToken)));
  router.get("/feed/preview", handle((req) => feed.adminPreview(req.catalogueToken)));
  router.post("/feed/approve", express.json({ limit: "8kb", strict: true }), handle(async (req) => {
    const body = req.body;
    if (!body || Array.isArray(body) || Object.keys(body).sort().join(",") !== "digest,guardRevision" || typeof body.digest !== "string" || !/^[a-f0-9]{64}$/.test(body.digest) || !Number.isSafeInteger(body.guardRevision) || body.guardRevision < 0)
      throw Object.assign(new Error("Invalid approval."), { statusCode: 400 });
    return { revision: await feed.approve(req.catalogueToken, body.digest, body.guardRevision) };
  }));
  router.use((req, res) => res.status(404).json({ error: { code: "not_found" } }));
  router.use((error, req, res, next) => res.status(error.status === 413 ? 413 : 400).json({ error: { code: "invalid_body" } }));
  return router;
}

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "spartan-monument-v7cdj",
  appId: "1:709922153883:web:6484f9f1a0fd618ee22d3e",
  apiKey: "AIzaSyC-GlQm0xz5Hh6wUKu6KYknWGhK_v8S0Gs",
  authDomain: "spartan-monument-v7cdj.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-astralinkpublish-e4372358-782d-45a3-9c3e-1831eab9b986",
  storageBucket: "spartan-monument-v7cdj.firebasestorage.app",
  messagingSenderId: "709922153883",
  measurementId: "",
  oAuthClientId: "709922153883-qrvvhst352l12rashs3nqr8nb6u3l85h.apps.googleusercontent.com",
  recaptchaSiteKey: ""
};

// src/features/agreements/combinedTarget.ts
function combinedTarget(raw, productionId) {
  const config = JSON.parse(raw || "{}");
  if (!config || Object.keys(config).some((key3) => !["projectId", "authDomain", "apiKey", "firestoreDatabaseId"].includes(key3)) || typeof config.projectId !== "string" || !/^[a-z][a-z0-9-]{4,29}$/.test(config.projectId) || config.projectId === productionId || typeof config.firestoreDatabaseId !== "string" || !/^(?:\(default\)|[a-z][a-z0-9-]{2,61}[a-z0-9])$/.test(config.firestoreDatabaseId) || typeof config.apiKey !== "string" || !config.apiKey || config.authDomain !== config.projectId + ".firebaseapp.com") {
    throw new Error("Combined staging requires an explicit separate Firebase project, auth domain and database.");
  }
  const { projectId, firestoreDatabaseId, apiKey, authDomain } = config;
  return { projectId: String(projectId), firestoreDatabaseId: String(firestoreDatabaseId), apiKey: String(apiKey), authDomain: String(authDomain) };
}

// server/async-route.ts
function asyncRoute(handler) {
  return (req, res, next) => {
    void handler(req, res).catch(() => {
      if (res.headersSent) return next(new Error("Upstream service unavailable"));
      res.status(503).json({ code: "SERVICE_UNAVAILABLE", error: "The checkout service is temporarily unavailable." });
    });
  };
}

// server/zoho-payments/ledger.ts
import { createHash as createHash3, randomUUID } from "node:crypto";

// server/zoho-payments/reconciliation.ts
import { randomBytes } from "node:crypto";

// src/data/publishingData.ts
var PUBLISHING_PLANS = [
  // ELITE SERIES (DIGITAL / EBOOK)
  {
    id: "starlite",
    series: "ebook",
    name: "Starlite",
    subtitle: "Start Your Digital Journey",
    bestFor: "First-time digital authors",
    adHeadline: "Publish globally on Kindle & Google Play Books.",
    adTagline: "Release your eBook on Amazon Kindle and Google Play Books with 100% of net revenue as author royalty.",
    adHighlights: [
      "Kindle & Play Books Global Access",
      "100% of Net Revenue",
      "Fast-Track Digital Release"
    ],
    originalPrice: "\u20B91,450",
    originalPriceNumeric: 1450,
    price: "\u20B9999",
    priceNumeric: 999,
    discountLabel: "Save 30%+",
    priceNote: "One-time fee + GST",
    royalty: "100% of Net Revenue",
    features: [
      "eBook Publishing (Kindle & Google Play Books)",
      "Standard Cover Design (Template-based)",
      "eBook Formatting & Conversion",
      "Self-publishing Support",
      "Publishing & Platform Setup",
      "Digital Proof for Approval"
    ],
    comparison: {
      format: "eBook Only",
      royalty: "100%",
      isbn: "\u2014",
      coverDesign: "Standard Template",
      interiorFormatting: "eBook Formatting",
      manuscriptTyping: "\u2014",
      authorCopies: "\u2014",
      socialMedia: "\u2014"
    },
    ctaLabel: "Choose Starlite"
  },
  {
    id: "nova",
    series: "ebook",
    name: "Nova",
    subtitle: "Complete eBook Publishing",
    bestFor: "Authors seeking a complete eBook release",
    adHeadline: "Custom cover, official ISBN, and digital release.",
    adTagline: "Includes custom cover design, official ISBN, professional interior formatting, and a launch post.",
    adHighlights: [
      "Custom Cover + Official ISBN",
      "100% of Net Revenue",
      "Social Media Launch Post"
    ],
    originalPrice: "\u20B92,150",
    originalPriceNumeric: 2150,
    price: "\u20B91,499",
    priceNumeric: 1499,
    discountLabel: "Save 30%+",
    priceNote: "One-time fee + GST",
    royalty: "100% of Net Revenue",
    featured: true,
    badgeText: "Recommended",
    features: [
      "eBook Publishing (Kindle & Google Play Books)",
      "Official ISBN & Barcode (Astralink Imprint)",
      "Custom Cover Design",
      "Professional Interior Formatting",
      "eBook Conversion (Reflowable / Fixed)",
      "Book Description, Keywords & Category Setup",
      "Social Media Launch Post",
      "Publishing & Platform Setup + Digital Proof for Approval"
    ],
    comparison: {
      format: "eBook Only",
      royalty: "100%",
      isbn: "Included",
      coverDesign: "Custom Cover",
      interiorFormatting: "Interior + eBook",
      manuscriptTyping: "\u2014",
      authorCopies: "\u2014",
      socialMedia: "1 Launch Post"
    },
    ctaLabel: "Choose Nova"
  },
  // INFINITY SERIES (PAPERBACK + EBOOK)
  {
    id: "orbit",
    series: "print",
    name: "Orbit",
    subtitle: "For Print-Ready Manuscripts",
    bestFor: "Authors with print-ready manuscripts",
    adHeadline: "Paperback and eBook release for print-ready drafts.",
    adTagline: "List your book on Amazon, Flipkart, Kindle, and Play Books with a custom cover and dedicated project manager.",
    adHighlights: [
      "Paperback + eBook Global Retail",
      "Official ISBN & Custom Cover",
      "Dedicated Project Manager"
    ],
    originalPrice: "\u20B93,600",
    originalPriceNumeric: 3600,
    price: "\u20B92,499",
    priceNumeric: 2499,
    discountLabel: "Save 30%+",
    priceNote: "One-time fee + GST",
    royalty: "75% of Net Profit",
    features: [
      "Paperback Publishing (Amazon & Flipkart)",
      "eBook Publishing (Kindle & Google Play Books)",
      "Official ISBN & Barcode",
      "Custom Cover Design",
      "Dedicated Project Manager",
      "Standard Author Support (Delivery Charges Applicable)"
    ],
    excludedFeatures: [
      "Interior Formatting",
      "Manuscript Typing",
      "eBook Conversion",
      "Author Copies",
      "Social Media Promotion"
    ],
    comparison: {
      format: "Paperback + eBook",
      royalty: "75%",
      isbn: "Included",
      coverDesign: "Custom Cover",
      interiorFormatting: "Print-Ready PDF",
      manuscriptTyping: "\u2014",
      authorCopies: "\u2014",
      socialMedia: "\u2014"
    },
    ctaLabel: "Choose Orbit"
  },
  {
    id: "galaxy",
    series: "print",
    name: "Galaxy",
    subtitle: "Complete Publishing Support",
    bestFor: "Authors needing complete publishing support",
    adHeadline: "Full-service paperback, eBook, typing, and author copies.",
    adTagline: "Covers manuscript typing, interior formatting, custom cover design, bookstore distribution, and 5 author copies.",
    adHighlights: [
      "Complete Editorial & Cover Studio",
      "100% of Net Profit \xB7 Print + eBook",
      "5 Author Copies Included"
    ],
    originalPrice: "\u20B95,750",
    originalPriceNumeric: 5750,
    price: "\u20B93,999",
    priceNumeric: 3999,
    discountLabel: "Save 30%+",
    priceNote: "One-time fee + GST",
    royalty: "100% of Net Profit",
    featured: true,
    badgeText: "Recommended",
    features: [
      "Paperback Publishing (Amazon & Flipkart)",
      "eBook Publishing (Kindle & Google Play Books)",
      "Official ISBN & Barcode",
      "Custom Cover Design",
      "Professional Interior Formatting",
      "Manuscript Typing (Up to 20,000 Words)",
      "eBook Conversion",
      "Dedicated Project Manager",
      "5 Author Copies (Delivery Charges Applicable)",
      "Social Media Launch Post"
    ],
    comparison: {
      format: "Paperback + eBook",
      royalty: "100%",
      isbn: "Included",
      coverDesign: "Custom Cover",
      interiorFormatting: "Professional Formatting",
      manuscriptTyping: "Up to 20,000 Words",
      authorCopies: "5 Copies",
      socialMedia: "1 Launch Post"
    },
    ctaLabel: "Choose Galaxy"
  },
  {
    id: "infinity",
    series: "print",
    name: "Infinity",
    subtitle: "Premium Publishing Experience",
    bestFor: "Authors planning an extended book launch",
    adHeadline: "Extended typing, 20 author copies, and priority support.",
    adTagline: "Includes custom formatting, up to 40,000 words of typing, 20 author copies with free delivery, and 3 promotion posts.",
    adHighlights: [
      "Custom Design & Interior Formatting",
      "20 Author Copies + Free Delivery",
      "3 Promotion Posts & Priority Support"
    ],
    originalPrice: "\u20B914,300",
    originalPriceNumeric: 14300,
    price: "\u20B99,999",
    priceNumeric: 9999,
    discountLabel: "Save 30%+",
    priceNote: "One-time fee + GST",
    royalty: "100% of Net Profit",
    features: [
      "Paperback Publishing (Amazon & Flipkart)",
      "eBook Publishing (Kindle & Google Play Books)",
      "Official ISBN & Barcode",
      "Custom Cover Design",
      "Professional Interior Formatting & Custom Drop-Caps",
      "Manuscript Typing (Up to 40,000 Words)",
      "eBook Conversion",
      "Dedicated Senior Project Manager",
      "20 Author Copies + Free Delivery",
      "3 Social Media Promotion Posts",
      "Priority Author Support"
    ],
    comparison: {
      format: "Paperback + eBook",
      royalty: "100%",
      isbn: "Included",
      coverDesign: "Custom Cover",
      interiorFormatting: "Formatting + Drop-Caps",
      manuscriptTyping: "Up to 40,000 Words",
      authorCopies: "20 Copies + Free Delivery",
      socialMedia: "3 Promotion Posts"
    },
    ctaLabel: "Choose Infinity"
  }
];

// server/medusa/config.ts
function readEnv(name) {
  return (process.env[name] || "").trim();
}
function isSafeMedusaBackendUrl(urlString, nodeEnv = process.env.NODE_ENV) {
  if (!urlString) return false;
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol === "https:") return true;
    if (parsed.protocol === "http:" && nodeEnv !== "production" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
function normalizeMedusaBackendUrl(rawUrl) {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    if (parsed.username || parsed.password) {
      return "";
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}
function loadMedusaStoreConfig() {
  const rawBackendUrl = readEnv("MEDUSA_BACKEND_URL");
  const backendUrl = normalizeMedusaBackendUrl(rawBackendUrl);
  const currencyCode = (readEnv("MEDUSA_CURRENCY_CODE") || "inr").toLowerCase();
  return {
    backendUrl,
    publishableKey: readEnv("MEDUSA_PUBLISHABLE_KEY"),
    regionId: readEnv("MEDUSA_REGION_ID"),
    salesChannelId: readEnv("MEDUSA_SALES_CHANNEL_ID"),
    currencyCode: /^[a-z]{3}$/.test(currencyCode) ? currencyCode : "inr",
    collectionHandle: readEnv("MEDUSA_PLANS_COLLECTION_HANDLE"),
    categoryHandle: readEnv("MEDUSA_PLANS_CATEGORY_HANDLE"),
    paymentProviderId: readEnv("MEDUSA_PAYMENT_PROVIDER_ID"),
    bookstorePublishableKey: readEnv("MEDUSA_BOOKSTORE_PUBLISHABLE_KEY"),
    bookstoreSalesChannelId: readEnv("MEDUSA_BOOKSTORE_SALES_CHANNEL_ID"),
    adminApiToken: readEnv("MEDUSA_ADMIN_API_TOKEN"),
    stockLocationId: readEnv("MEDUSA_STOCK_LOCATION_ID")
  };
}
function evaluateMedusaStoreConfig(config) {
  const missingVars = [];
  const rawBackend = readEnv("MEDUSA_BACKEND_URL");
  const invalidBackendUrl = Boolean(rawBackend && !config.backendUrl);
  if (!config.backendUrl) {
    missingVars.push("MEDUSA_BACKEND_URL");
  }
  if (!config.publishableKey) {
    missingVars.push("MEDUSA_PUBLISHABLE_KEY");
  }
  return {
    configured: missingVars.length === 0,
    missingVars,
    invalidBackendUrl
  };
}
function evaluateMedusaBookstoreConfig(config) {
  const missingVars = [];
  const rawBackend = readEnv("MEDUSA_BACKEND_URL");
  const invalidBackendUrl = Boolean(rawBackend && !config.backendUrl);
  if (!config.backendUrl) {
    missingVars.push("MEDUSA_BACKEND_URL");
  }
  if (!config.bookstorePublishableKey) {
    missingVars.push("MEDUSA_BOOKSTORE_PUBLISHABLE_KEY");
  }
  return {
    configured: missingVars.length === 0,
    missingVars,
    invalidBackendUrl
  };
}
function evaluateMedusaAdminConfig(config) {
  const missingVars = [];
  const rawBackend = readEnv("MEDUSA_BACKEND_URL");
  const invalidBackendUrl = Boolean(rawBackend && !config.backendUrl);
  if (!config.backendUrl) {
    missingVars.push("MEDUSA_BACKEND_URL");
  }
  if (!config.adminApiToken) {
    missingVars.push("MEDUSA_ADMIN_API_TOKEN");
  }
  return {
    configured: missingVars.length === 0,
    missingVars,
    invalidBackendUrl
  };
}

// src/lib/medusaPlans.ts
function formatPlanCurrencyAmount(amount, currencyCode = "INR") {
  const normalizedCurrency = (currencyCode || "INR").trim().toUpperCase();
  const locale = normalizedCurrency === "INR" ? "en-IN" : "en-US";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: normalizedCurrency,
      minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2
    }).format(amount);
  } catch {
    const rounded = amount % 1 === 0 ? amount.toFixed(0) : amount.toFixed(2);
    return `${normalizedCurrency} ${rounded}`;
  }
}

// server/medusa/mapper.ts
var KNOWN_PLAN_IDS = new Set(PUBLISHING_PLANS.map((plan) => plan.id));
function readMetaString(metadata, keys) {
  if (!metadata) return void 0;
  for (const key3 of keys) {
    const val = metadata[key3];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return void 0;
}
function readMetaBoolean(metadata, keys) {
  if (!metadata) return void 0;
  for (const key3 of keys) {
    const val = metadata[key3];
    if (typeof val === "boolean") return val;
    if (typeof val === "string") {
      const lower = val.trim().toLowerCase();
      if (lower === "true" || lower === "1" || lower === "yes") return true;
      if (lower === "false" || lower === "0" || lower === "no") return false;
    }
  }
  return void 0;
}
function readMetaNumber(metadata, keys) {
  if (!metadata) return void 0;
  for (const key3 of keys) {
    const val = metadata[key3];
    if (typeof val === "number" && Number.isFinite(val) && val > 0) return val;
    if (typeof val === "string" && val.trim()) {
      const parsed = Number(val.trim());
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return void 0;
}
function readMetaStringList(metadata, keys) {
  if (!metadata) return void 0;
  for (const key3 of keys) {
    const val = metadata[key3];
    if (Array.isArray(val)) {
      const cleaned = val.filter((item) => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
      if (cleaned.length > 0) return cleaned;
    }
    if (typeof val === "string" && val.trim()) {
      const trimmed = val.trim();
      if (trimmed.startsWith("[")) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            const cleaned = parsed.filter((item) => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
            if (cleaned.length > 0) return cleaned;
          }
        } catch {
        }
      }
      const split = trimmed.split(/\r?\n|\s*\|\s*/).map((item) => item.trim()).filter(Boolean);
      if (split.length > 0) return split;
    }
  }
  return void 0;
}
function normalizeHandleCandidate(raw) {
  return raw.trim().toLowerCase().replace(/^astralink[-_\s]+/, "").replace(/^publishing[-_\s]+plan[-_\s]+/, "").replace(/^plan[-_\s]+/, "").replace(/[-_\s]+publishing[-_\s]+plan$/, "").replace(/[-_\s]+plan$/, "").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
}
function resolvePlanIdFromMedusaProduct(product) {
  const metaPlanId = readMetaString(product.metadata, ["plan_id", "planId", "astralink_plan_id"]);
  if (metaPlanId) {
    const normalized = normalizeHandleCandidate(metaPlanId);
    if (normalized) return normalized;
  }
  const handleCandidate = product.handle ? normalizeHandleCandidate(product.handle) : "";
  if (handleCandidate && KNOWN_PLAN_IDS.has(handleCandidate)) {
    return handleCandidate;
  }
  const titleCandidate = product.title ? normalizeHandleCandidate(product.title) : "";
  if (titleCandidate && KNOWN_PLAN_IDS.has(titleCandidate)) {
    return titleCandidate;
  }
  for (const knownId of KNOWN_PLAN_IDS) {
    if (handleCandidate && handleCandidate.split("-").includes(knownId) || titleCandidate && titleCandidate.split("-").includes(knownId)) {
      return knownId;
    }
  }
  const isTaggedPlan = Boolean(
    readMetaString(product.metadata, ["series", "plan_series", "publishing_series"]) || product.tags?.some(
      (tag) => /publishing[-_\s]?plan|astralink[-_\s]?plan/i.test(tag.value || "")
    ) || product.categories?.some(
      (cat) => /publishing[-_\s]?plans?/i.test(cat.handle || cat.name || "")
    ) || product.collection && /publishing[-_\s]?plans?/i.test(product.collection.handle || product.collection.title || "")
  );
  if (isTaggedPlan && (handleCandidate || titleCandidate)) {
    return handleCandidate || titleCandidate;
  }
  return null;
}
function selectPrimaryVariant(product, preferredCurrency) {
  const variants = product.variants || [];
  if (variants.length === 0) return null;
  const withCalculated = variants.find(
    (v) => typeof v.calculated_price?.calculated_amount === "number" && Number.isFinite(v.calculated_price.calculated_amount) && v.calculated_price.calculated_amount > 0
  );
  if (withCalculated) return withCalculated;
  const lowerCurrency = preferredCurrency.toLowerCase();
  const withCurrencyPrice = variants.find(
    (v) => v.prices?.some(
      (p) => (p.currency_code || "").toLowerCase() === lowerCurrency && typeof p.amount === "number" && p.amount > 0
    )
  );
  if (withCurrencyPrice) return withCurrencyPrice;
  return variants[0];
}
function extractVariantPricing(variant, preferredCurrency) {
  const fallbackCurrency = (preferredCurrency || "inr").toUpperCase();
  if (!variant) return { currencyCode: fallbackCurrency };
  const calc = variant.calculated_price;
  if (calc && typeof calc.calculated_amount === "number" && Number.isFinite(calc.calculated_amount) && calc.calculated_amount > 0) {
    const currencyCode = (calc.currency_code || fallbackCurrency).toUpperCase();
    const priceNumeric = Number(calc.calculated_amount.toFixed(2));
    const originalPriceNumeric = typeof calc.original_amount === "number" && Number.isFinite(calc.original_amount) && calc.original_amount > priceNumeric ? Number(calc.original_amount.toFixed(2)) : void 0;
    return { priceNumeric, originalPriceNumeric, currencyCode };
  }
  const lowerCurrency = fallbackCurrency.toLowerCase();
  const matchedPrice = variant.prices?.find(
    (p) => (p.currency_code || "").toLowerCase() === lowerCurrency && typeof p.amount === "number" && p.amount > 0
  ) || variant.prices?.find((p) => typeof p.amount === "number" && p.amount > 0);
  if (matchedPrice && typeof matchedPrice.amount === "number") {
    return {
      priceNumeric: Number(matchedPrice.amount.toFixed(2)),
      currencyCode: (matchedPrice.currency_code || fallbackCurrency).toUpperCase()
    };
  }
  return { currencyCode: fallbackCurrency };
}
function resolveComparisonOverrides(base, metadata) {
  const nested = metadata?.comparison && typeof metadata.comparison === "object" ? metadata.comparison : null;
  const pick = (key3, metaKeys) => {
    const nestedVal = nested?.[key3];
    if (typeof nestedVal === "string" && nestedVal.trim()) return nestedVal.trim();
    return readMetaString(metadata, metaKeys) || base[key3];
  };
  return {
    format: pick("format", ["comparison_format", "format"]),
    royalty: pick("royalty", ["comparison_royalty"]),
    isbn: pick("isbn", ["comparison_isbn", "isbn"]),
    coverDesign: pick("coverDesign", ["comparison_cover_design", "cover_design"]),
    interiorFormatting: pick("interiorFormatting", [
      "comparison_interior_formatting",
      "interior_formatting"
    ]),
    manuscriptTyping: pick("manuscriptTyping", ["comparison_manuscript_typing", "manuscript_typing"]),
    authorCopies: pick("authorCopies", ["comparison_author_copies", "author_copies"]),
    socialMedia: pick("socialMedia", ["comparison_social_media", "social_media"])
  };
}
function computeDiscountLabel(priceNumeric, originalPriceNumeric, explicitLabel) {
  if (explicitLabel) return explicitLabel;
  if (!originalPriceNumeric || originalPriceNumeric <= priceNumeric) return void 0;
  const pct = Math.round((originalPriceNumeric - priceNumeric) / originalPriceNumeric * 100);
  if (pct >= 5) return `Save ${pct}%`;
  return void 0;
}
function mergeMedusaProductsIntoPlans(products, preferredCurrency = "inr", basePlans = PUBLISHING_PLANS) {
  const matchedByPlanId = /* @__PURE__ */ new Map();
  const customPlans = [];
  for (const product of products) {
    const planId = resolvePlanIdFromMedusaProduct(product);
    if (!planId) continue;
    if (!matchedByPlanId.has(planId)) {
      matchedByPlanId.set(planId, product);
    }
  }
  const mergedBasePlans = basePlans.map((basePlan) => {
    const medusaProduct = matchedByPlanId.get(basePlan.id);
    if (!medusaProduct) {
      return {
        ...basePlan,
        currencyCode: preferredCurrency.toUpperCase(),
        catalogSource: "fallback"
      };
    }
    const variant = selectPrimaryVariant(medusaProduct, preferredCurrency);
    const pricing = extractVariantPricing(variant, preferredCurrency);
    const meta = medusaProduct.metadata;
    const priceNumeric = pricing.priceNumeric ?? basePlan.priceNumeric;
    const metaOriginalPrice = readMetaNumber(meta, ["original_price", "originalPrice", "mrp"]);
    const originalPriceNumeric = pricing.originalPriceNumeric ?? (metaOriginalPrice && metaOriginalPrice > priceNumeric ? metaOriginalPrice : void 0) ?? (basePlan.originalPriceNumeric && basePlan.originalPriceNumeric > priceNumeric ? basePlan.originalPriceNumeric : void 0);
    const seriesMeta = readMetaString(meta, ["series", "plan_series", "publishing_series"]);
    const series = seriesMeta === "ebook" || seriesMeta === "print" ? seriesMeta : basePlan.series;
    const displayName = readMetaString(meta, ["display_name", "plan_name"]) || (medusaProduct.title || "").replace(/\s+publishing\s+plan$/i, "").replace(/\s+plan$/i, "").trim() || basePlan.name;
    return {
      ...basePlan,
      series,
      name: displayName,
      subtitle: medusaProduct.subtitle?.trim() || readMetaString(meta, ["subtitle"]) || basePlan.subtitle,
      bestFor: readMetaString(meta, ["best_for", "bestFor"]) || basePlan.bestFor,
      adHeadline: readMetaString(meta, ["ad_headline", "headline"]) || medusaProduct.description?.trim() || basePlan.adHeadline,
      priceNumeric,
      price: formatPlanCurrencyAmount(priceNumeric, pricing.currencyCode),
      originalPriceNumeric,
      originalPrice: originalPriceNumeric ? formatPlanCurrencyAmount(originalPriceNumeric, pricing.currencyCode) : void 0,
      discountLabel: computeDiscountLabel(
        priceNumeric,
        originalPriceNumeric,
        readMetaString(meta, ["discount_label", "discountLabel"]) || (originalPriceNumeric === basePlan.originalPriceNumeric && priceNumeric === basePlan.priceNumeric ? basePlan.discountLabel : void 0)
      ),
      priceNote: readMetaString(meta, ["price_note", "priceNote"]) || basePlan.priceNote,
      royalty: readMetaString(meta, ["royalty"]) || basePlan.royalty,
      featured: readMetaBoolean(meta, ["featured"]) ?? basePlan.featured,
      badgeText: readMetaString(meta, ["badge_text", "badgeText"]) ?? basePlan.badgeText,
      features: readMetaStringList(meta, ["features", "inclusions"]) || basePlan.features,
      excludedFeatures: readMetaStringList(meta, ["excluded_features", "exclusions"]) ?? basePlan.excludedFeatures,
      comparison: resolveComparisonOverrides(basePlan.comparison, meta),
      ctaLabel: readMetaString(meta, ["cta_label", "ctaLabel"]) || `Choose ${displayName}`,
      medusaProductId: medusaProduct.id,
      medusaVariantId: variant?.id,
      medusaHandle: medusaProduct.handle || void 0,
      medusaSku: variant?.sku || void 0,
      currencyCode: pricing.currencyCode,
      catalogSource: "medusa"
    };
  });
  for (const [planId, product] of matchedByPlanId.entries()) {
    if (KNOWN_PLAN_IDS.has(planId)) continue;
    const variant = selectPrimaryVariant(product, preferredCurrency);
    const pricing = extractVariantPricing(variant, preferredCurrency);
    if (!pricing.priceNumeric || !variant?.id) continue;
    const meta = product.metadata;
    const rawSeries = readMetaString(meta, ["series", "plan_series", "publishing_series"]);
    const series = rawSeries === "ebook" ? "ebook" : "print";
    const name = readMetaString(meta, ["display_name", "plan_name"]) || (product.title || planId).replace(/\s+publishing\s+plan$/i, "").replace(/\s+plan$/i, "").trim();
    const metaOriginal = readMetaNumber(meta, ["original_price", "originalPrice", "mrp"]);
    const originalPriceNumeric = pricing.originalPriceNumeric ?? (metaOriginal && metaOriginal > pricing.priceNumeric ? metaOriginal : void 0);
    const royalty = readMetaString(meta, ["royalty"]) || "100% of Net Profit";
    const defaultComparison = {
      format: series === "ebook" ? "eBook Only" : "Paperback + eBook",
      royalty,
      isbn: "Included",
      coverDesign: "Custom Cover",
      interiorFormatting: "Included",
      manuscriptTyping: "\u2014",
      authorCopies: "\u2014",
      socialMedia: "\u2014"
    };
    customPlans.push({
      id: planId,
      series,
      name,
      subtitle: product.subtitle?.trim() || readMetaString(meta, ["subtitle"]) || "Publishing Package",
      bestFor: readMetaString(meta, ["best_for", "bestFor"]) || "Authors seeking tailored publishing support",
      adHeadline: readMetaString(meta, ["ad_headline", "headline"]) || product.description?.trim() || "Complete editorial and bookstore distribution package.",
      priceNumeric: pricing.priceNumeric,
      price: formatPlanCurrencyAmount(pricing.priceNumeric, pricing.currencyCode),
      originalPriceNumeric,
      originalPrice: originalPriceNumeric ? formatPlanCurrencyAmount(originalPriceNumeric, pricing.currencyCode) : void 0,
      discountLabel: computeDiscountLabel(
        pricing.priceNumeric,
        originalPriceNumeric,
        readMetaString(meta, ["discount_label", "discountLabel"])
      ),
      priceNote: readMetaString(meta, ["price_note", "priceNote"]) || "One-time fee + GST",
      royalty,
      featured: readMetaBoolean(meta, ["featured"]) ?? false,
      badgeText: readMetaString(meta, ["badge_text", "badgeText"]),
      features: readMetaStringList(meta, ["features", "inclusions"]) || [
        series === "ebook" ? "eBook Publishing (Kindle & Google Play Books)" : "Paperback & eBook Publishing",
        "Official ISBN & Barcode",
        "Cover Design & Interior Formatting"
      ],
      excludedFeatures: readMetaStringList(meta, ["excluded_features", "exclusions"]),
      comparison: resolveComparisonOverrides(defaultComparison, meta),
      ctaLabel: readMetaString(meta, ["cta_label", "ctaLabel"]) || `Choose ${name}`,
      medusaProductId: product.id,
      medusaVariantId: variant.id,
      medusaHandle: product.handle || void 0,
      medusaSku: variant.sku || void 0,
      currencyCode: pricing.currencyCode,
      catalogSource: "medusa"
    });
  }
  return [...mergedBasePlans, ...customPlans];
}
function mapMedusaCartToSummary(cart, fallbackPlan) {
  const firstItem = cart.items?.[0];
  const metaPlanId = readMetaString(cart.metadata, ["plan_id", "planId"]);
  const metaPlanName = readMetaString(cart.metadata, ["plan_name", "planName"]);
  const currencyCode = (cart.currency_code || "inr").toUpperCase();
  const subtotal = Number(
    (typeof cart.subtotal === "number" ? cart.subtotal : typeof cart.item_subtotal === "number" ? cart.item_subtotal : typeof firstItem?.subtotal === "number" ? firstItem.subtotal : 0).toFixed(2)
  );
  const discountTotal = Number(
    (typeof cart.discount_total === "number" ? cart.discount_total : 0).toFixed(2)
  );
  const taxTotal = Number((typeof cart.tax_total === "number" ? cart.tax_total : 0).toFixed(2));
  const rawTotal = Number(
    (typeof cart.total === "number" ? cart.total : Math.max(0, subtotal - discountTotal + taxTotal)).toFixed(2)
  );
  const taxableBase = Math.max(0, Number((subtotal - discountTotal).toFixed(2)));
  const gstEstimated = taxTotal <= 0 && currencyCode === "INR" && taxableBase > 0;
  const effectiveTaxAmount = gstEstimated ? Number((taxableBase * PUBLISHING_PLAN_GST_RATE / 100).toFixed(2)) : taxTotal;
  const effectiveTotalAmount = gstEstimated ? Number((taxableBase + effectiveTaxAmount).toFixed(2)) : rawTotal;
  const promotions = (cart.promotions || []).filter((promo) => typeof promo.code === "string" && promo.code.trim().length > 0).map((promo) => ({
    code: (promo.code || "").trim(),
    isAutomatic: Boolean(promo.is_automatic)
  }));
  return {
    cartId: cart.id,
    regionId: cart.region_id || "",
    currencyCode,
    planId: metaPlanId || fallbackPlan.id,
    planName: metaPlanName || firstItem?.title || fallbackPlan.name,
    variantId: firstItem?.variant_id || fallbackPlan.variantId,
    subtotal,
    taxTotal,
    discountTotal,
    total: rawTotal,
    gstEstimated,
    effectiveTaxAmount,
    effectiveTotalAmount,
    promotions,
    email: cart.email || void 0,
    paymentCollectionId: cart.payment_collection?.id || void 0
  };
}

// server/medusa/shippingEngine.ts
var DEFAULT_SHIPPING_CONFIG = {
  zones: [
    {
      id: "zone_rajasthan_ncr",
      name: "Rajasthan & Delhi NCR",
      regions: ["Rajasthan", "Delhi", "Haryana", "Uttar Pradesh"],
      pincodePrefixes: ["30", "31", "32", "33", "34", "11", "12", "20"],
      serviceable: true,
      methods: [
        {
          id: "sm_raj_std",
          name: "Standard Tracked Courier",
          carrier: "Delhivery Surface",
          estimatedDays: "2\u20134 business days",
          flatRateInr: 49,
          weightRatePer500gInr: 20,
          freeThresholdInr: 799,
          authorCopyFlatRateInr: 99,
          codAvailable: false,
          active: true
        }
      ]
    },
    {
      id: "zone_pan_india_metro",
      name: "Pan-India Metros & Tier-1",
      regions: ["Maharashtra", "Karnataka", "Tamil Nadu", "Telangana", "Gujarat", "West Bengal"],
      pincodePrefixes: ["40", "41", "56", "60", "50", "38", "39", "70"],
      serviceable: true,
      methods: [
        {
          id: "sm_metro_std",
          name: "Tracked Air / Surface Parcel",
          carrier: "BlueDart / Delhivery",
          estimatedDays: "3\u20136 business days",
          flatRateInr: 65,
          weightRatePer500gInr: 25,
          freeThresholdInr: 999,
          authorCopyFlatRateInr: 149,
          codAvailable: false,
          active: true
        }
      ]
    },
    {
      id: "zone_rest_of_india",
      name: "Rest of India",
      regions: ["All Other Indian States & UTs"],
      pincodePrefixes: ["1", "2", "3", "4", "5", "6", "7", "8"],
      serviceable: true,
      methods: [
        {
          id: "sm_roi_std",
          name: "India Post / Surface Courier",
          carrier: "India Post Registered",
          estimatedDays: "5\u20138 business days",
          flatRateInr: 85,
          weightRatePer500gInr: 30,
          freeThresholdInr: 1299,
          authorCopyFlatRateInr: 199,
          codAvailable: false,
          active: true
        }
      ]
    }
  ],
  dispatch: {
    originWarehouseName: "Astralink Jaipur Press & Warehouse",
    originPincode: "302001",
    handlingHours: 24,
    cutoffTimeIst: "16:00",
    autoAssignAwb: false,
    enableCod: false,
    maxCodOrderInr: 0
  }
};
function isValidIndianPincode(pincode) {
  return /^[1-9]\d{5}$/.test(pincode.trim());
}
function defaultWeightForFormat(format) {
  if (format === "ebook") return 0;
  if (format === "hardcover") return 480;
  return 280;
}
function resolveShippingZoneForPincode(pincode, zones) {
  const cleaned = pincode.trim();
  if (!isValidIndianPincode(cleaned)) return null;
  let bestZone = null;
  let bestPrefixLen = -1;
  for (const zone of zones) {
    for (const prefix of zone.pincodePrefixes) {
      const normalized = prefix.trim();
      if (!normalized) continue;
      if (cleaned.startsWith(normalized) && normalized.length > bestPrefixLen) {
        bestZone = zone;
        bestPrefixLen = normalized.length;
      }
    }
  }
  return bestZone;
}
function calculateShippingQuote(params) {
  const config = params.config || DEFAULT_SHIPPING_CONFIG;
  const pincode = (params.pincode || "").trim();
  const hasDigital = params.items.some((i) => i.format === "ebook");
  const physicalItems = params.items.filter((i) => i.format !== "ebook");
  const hasPhysical = physicalItems.length > 0;
  const hasAuthorCopies = physicalItems.some((i) => i.isAuthorCopy);
  if (!hasPhysical && hasDigital) {
    return {
      serviceable: true,
      pincode,
      deliveryClass: "digital_only",
      zoneId: "digital_instant",
      zoneName: "Digital Delivery",
      methodId: "digital_entitlement",
      methodName: "Instant Digital Library Entitlement",
      carrier: "Astralink Digital Delivery",
      estimatedDays: "Instant after payment verification",
      totalWeightGrams: 0,
      shippingInr: 0,
      freeShippingApplied: true,
      freeThresholdInr: 0
    };
  }
  const deliveryClass = hasAuthorCopies ? "author_copies" : hasDigital && hasPhysical ? "mixed" : "retail_physical";
  const totalWeightGrams = physicalItems.reduce((sum, item) => {
    const unitWeight = typeof item.weightGrams === "number" && item.weightGrams > 0 ? item.weightGrams : defaultWeightForFormat(item.format);
    return sum + unitWeight * item.quantity;
  }, 0);
  if (!pincode) {
    return {
      serviceable: false,
      pincode: "",
      deliveryClass,
      zoneId: "",
      zoneName: "",
      methodId: "",
      methodName: "",
      carrier: "",
      estimatedDays: "",
      totalWeightGrams,
      shippingInr: 0,
      freeShippingApplied: false,
      freeThresholdInr: 0,
      reason: "Enter a valid 6-digit Indian PIN code to calculate shipping."
    };
  }
  if (!isValidIndianPincode(pincode)) {
    return {
      serviceable: false,
      pincode,
      deliveryClass,
      zoneId: "",
      zoneName: "",
      methodId: "",
      methodName: "",
      carrier: "",
      estimatedDays: "",
      totalWeightGrams,
      shippingInr: 0,
      freeShippingApplied: false,
      freeThresholdInr: 0,
      reason: "Enter a valid 6-digit Indian PIN code (e.g. 302001)."
    };
  }
  const zone = resolveShippingZoneForPincode(pincode, config.zones);
  if (!zone || !zone.serviceable) {
    return {
      serviceable: false,
      pincode,
      deliveryClass,
      zoneId: zone?.id || "",
      zoneName: zone?.name || "Unserviceable PIN",
      methodId: "",
      methodName: "",
      carrier: "",
      estimatedDays: "",
      totalWeightGrams,
      shippingInr: 0,
      freeShippingApplied: false,
      freeThresholdInr: 0,
      reason: `PIN code ${pincode} is currently outside serviceable delivery zones.`
    };
  }
  const method = zone.methods.find((m) => m.active) || zone.methods[0];
  if (!method) {
    return {
      serviceable: false,
      pincode,
      deliveryClass,
      zoneId: zone.id,
      zoneName: zone.name,
      methodId: "",
      methodName: "",
      carrier: "",
      estimatedDays: "",
      totalWeightGrams,
      shippingInr: 0,
      freeShippingApplied: false,
      freeThresholdInr: 0,
      reason: `No active shipping method configured for ${zone.name}.`
    };
  }
  const extraSlabs = Math.max(0, Math.ceil(totalWeightGrams / 500) - 1);
  const weightSurcharge = extraSlabs * Math.max(0, method.weightRatePer500gInr);
  if (deliveryClass === "author_copies") {
    const authorShipping = Math.max(0, method.authorCopyFlatRateInr) + weightSurcharge;
    return {
      serviceable: true,
      pincode,
      deliveryClass,
      zoneId: zone.id,
      zoneName: zone.name,
      methodId: method.id,
      methodName: `${method.name} (Author Copies)`,
      carrier: method.carrier,
      estimatedDays: method.estimatedDays,
      totalWeightGrams,
      shippingInr: Math.round(authorShipping),
      freeShippingApplied: false,
      freeThresholdInr: 0
    };
  }
  const freeShippingApplied = method.freeThresholdInr > 0 && params.subtotalInr >= method.freeThresholdInr;
  const computedShipping = freeShippingApplied ? 0 : Math.max(0, method.flatRateInr) + weightSurcharge;
  return {
    serviceable: true,
    pincode,
    deliveryClass,
    zoneId: zone.id,
    zoneName: zone.name,
    methodId: method.id,
    methodName: method.name,
    carrier: method.carrier,
    estimatedDays: method.estimatedDays,
    totalWeightGrams,
    shippingInr: Math.round(computedShipping),
    freeShippingApplied,
    freeThresholdInr: method.freeThresholdInr
  };
}

// server/medusa/httpRetry.ts
var DEFAULT_READ_TIMEOUT_MS = 22e3;
var DEFAULT_WRITE_TIMEOUT_MS = 35e3;
var DEFAULT_RETRY_DELAY_MS = 750;
var MIN_TIMEOUT_MS = 5e3;
var MAX_TIMEOUT_MS = 6e4;
var RETRYABLE_HTTP_STATUSES = /* @__PURE__ */ new Set([429, 502, 503, 504]);
function parseBoundedTimeout(raw, fallback) {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, Math.round(parsed)));
}
function resolveMedusaReadTimeoutMs() {
  return parseBoundedTimeout(process.env.MEDUSA_READ_TIMEOUT_MS, DEFAULT_READ_TIMEOUT_MS);
}
function resolveMedusaWriteTimeoutMs() {
  return parseBoundedTimeout(process.env.MEDUSA_WRITE_TIMEOUT_MS, DEFAULT_WRITE_TIMEOUT_MS);
}
function isRetryableMedusaMethod(method) {
  return (method || "GET").toUpperCase() === "GET";
}
function isRetryableError(err) {
  if (!err || typeof err !== "object") return true;
  const name = err.name;
  if (name === "AbortError" || name === "TimeoutError" || name === "TypeError") {
    return true;
  }
  const code = err.code;
  return Boolean(
    code && ["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT"].includes(
      code
    )
  );
}
function sleep(ms) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function fetchMedusaWithColdStartHandling(url, init, options) {
  const method = (init.method || "GET").toUpperCase();
  const canRetry = isRetryableMedusaMethod(method);
  const timeoutMs = options?.timeoutMs ?? (canRetry ? resolveMedusaReadTimeoutMs() : resolveMedusaWriteTimeoutMs());
  const maxRetries = canRetry ? Math.max(0, Math.min(2, options?.maxGetRetries ?? 1)) : 0;
  const baseRetryDelayMs = options?.retryDelayMs !== void 0 ? Math.max(0, options.retryDelayMs) : DEFAULT_RETRY_DELAY_MS;
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        ...init,
        method,
        redirect: "error",
        signal: controller.signal
      });
      if (canRetry && attempt < maxRetries && RETRYABLE_HTTP_STATUSES.has(response.status)) {
        try {
          await response.arrayBuffer();
        } catch {
        }
        await sleep(baseRetryDelayMs * (attempt + 1));
        continue;
      }
      return response;
    } catch (err) {
      lastError = err;
      if (canRetry && attempt < maxRetries && isRetryableError(err)) {
        await sleep(baseRetryDelayMs * (attempt + 1));
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new Error("Medusa upstream request failed.");
}

// server/medusa/client.ts
var MedusaStoreApiError = class extends Error {
  constructor(message, statusCode = 502, medusaType) {
    super(message);
    this.name = "MedusaStoreApiError";
    this.statusCode = statusCode;
    this.medusaType = medusaType;
  }
};
var CATALOG_CACHE_TTL_MS = 6e4;
var catalogCache = null;
function buildCacheKey(config) {
  return [
    config.backendUrl,
    config.regionId,
    config.currencyCode,
    config.collectionHandle,
    config.categoryHandle
  ].join("|");
}
function clearMedusaCatalogCache() {
  catalogCache = null;
}
async function medusaStoreRequest(config, method, storePath, body, checkoutGrant) {
  if (!config.backendUrl || !config.publishableKey) {
    throw new MedusaStoreApiError(
      "Medusa Store API credentials are not configured on the server.",
      503,
      "MEDUSA_CONFIG_INCOMPLETE"
    );
  }
  const normalizedPath = storePath.startsWith("/") ? storePath : `/${storePath}`;
  const url = `${config.backendUrl}${normalizedPath}`;
  const internalRoute = /^\/store\/(?:carts|payment-collections)(?:\/|\?|$)/.test(normalizedPath);
  const internalToken = internalRoute ? (process.env.ASTRALINK_COMMERCE_INTERNAL_TOKEN || "").trim() : "";
  if (internalRoute) {
    const target = new URL(url);
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(internalToken) || target.protocol !== "https:" && !(target.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname))) {
      throw new MedusaStoreApiError("Secure internal commerce transport is not configured.", 503, "INTERNAL_COMMERCE_UNAVAILABLE");
    }
  }
  try {
    const response = await fetchMedusaWithColdStartHandling(url, {
      method,
      headers: {
        "x-publishable-api-key": config.publishableKey,
        ...internalRoute ? { "x-astralink-commerce-token": internalToken } : {},
        ...internalRoute && checkoutGrant ? { "x-astralink-checkout-grant": checkoutGrant } : {},
        Accept: "application/json",
        ...body ? { "Content-Type": "application/json" } : {}
      },
      ...body ? { body: JSON.stringify(body) } : {}
    });
    const parsed = await response.json().catch(() => null);
    if (!response.ok || !parsed) {
      const safeMessage = typeof parsed?.message === "string" && parsed.message.trim() ? parsed.message.trim().slice(0, 240) : `Medusa Store API request failed (HTTP ${response.status}).`;
      const isInventoryConflict = parsed?.type === "insufficient_inventory" || /insufficient inventory|does not have the required inventory|out of stock/i.test(safeMessage);
      throw new MedusaStoreApiError(
        isInventoryConflict ? "Requested quantity exceeds available Bookstore inventory for one or more editions." : safeMessage,
        isInventoryConflict ? 409 : response.status >= 400 && response.status < 500 ? response.status : 502,
        isInventoryConflict ? "INSUFFICIENT_INVENTORY" : parsed?.type
      );
    }
    return parsed;
  } catch (err) {
    if (err instanceof MedusaStoreApiError) {
      throw err;
    }
    if (err?.name === "AbortError") {
      throw new MedusaStoreApiError(
        "Commerce service is starting up or timed out. Please retry in a moment.",
        504,
        "timeout"
      );
    }
    throw new MedusaStoreApiError(
      "Unable to reach Medusa Store API right now.",
      502,
      "network_error"
    );
  }
}
async function resolveMedusaRegion(config) {
  const data = await medusaStoreRequest(
    config,
    "GET",
    "/store/regions?limit=20"
  );
  const regions = data.regions || [];
  if (config.regionId) {
    const exact = regions.find((r) => r.id === config.regionId);
    if (exact) {
      return {
        regionId: exact.id,
        currencyCode: (exact.currency_code || config.currencyCode || "inr").toUpperCase()
      };
    }
    return {
      regionId: config.regionId,
      currencyCode: (config.currencyCode || "inr").toUpperCase()
    };
  }
  const preferredCurrency = config.currencyCode.toLowerCase();
  const byCurrency = regions.find(
    (r) => (r.currency_code || "").toLowerCase() === preferredCurrency
  );
  if (byCurrency) {
    return {
      regionId: byCurrency.id,
      currencyCode: (byCurrency.currency_code || preferredCurrency).toUpperCase()
    };
  }
  const byIndia = regions.find(
    (r) => r.countries?.some((c) => (c.iso_2 || "").toLowerCase() === "in")
  );
  if (byIndia) {
    return {
      regionId: byIndia.id,
      currencyCode: (byIndia.currency_code || "inr").toUpperCase()
    };
  }
  const first = regions[0];
  if (!first?.id) {
    throw new MedusaStoreApiError(
      "No active Store Regions were found in Medusa. Create an INR/India region in Medusa Admin.",
      502,
      "missing_region"
    );
  }
  return {
    regionId: first.id,
    currencyCode: (first.currency_code || config.currencyCode || "inr").toUpperCase()
  };
}
async function resolveCollectionId(config, handle) {
  if (!handle) return null;
  const query = new URLSearchParams({ handle, limit: "5" });
  const data = await medusaStoreRequest(config, "GET", `/store/collections?${query.toString()}`);
  const matched = data.collections?.find((c) => c.handle?.toLowerCase() === handle.toLowerCase()) || data.collections?.[0];
  return matched?.id || null;
}
async function resolveCategoryId(config, handle) {
  if (!handle) return null;
  const query = new URLSearchParams({ handle, limit: "5" });
  const data = await medusaStoreRequest(config, "GET", `/store/product-categories?${query.toString()}`);
  const matched = data.product_categories?.find((c) => c.handle?.toLowerCase() === handle.toLowerCase()) || data.product_categories?.[0];
  return matched?.id || null;
}
async function fetchPublishingPlansCatalog(options) {
  const config = options?.configOverride || loadMedusaStoreConfig();
  const status = evaluateMedusaStoreConfig(config);
  if (!status.configured) {
    return {
      configured: false,
      source: "fallback",
      currencyCode: config.currencyCode.toUpperCase(),
      plans: PUBLISHING_PLANS.map((plan) => ({
        ...plan,
        currencyCode: config.currencyCode.toUpperCase(),
        catalogSource: "fallback"
      })),
      syncedAt: (/* @__PURE__ */ new Date()).toISOString(),
      missingVars: status.missingVars
    };
  }
  const cacheKey = buildCacheKey(config);
  if (!options?.forceRefresh && catalogCache && catalogCache.cacheKey === cacheKey && Date.now() < catalogCache.expiresAtMs) {
    return catalogCache.response;
  }
  try {
    const region = await resolveMedusaRegion(config);
    const [collectionId, categoryId] = await Promise.all([
      config.collectionHandle ? resolveCollectionId(config, config.collectionHandle) : Promise.resolve(null),
      config.categoryHandle ? resolveCategoryId(config, config.categoryHandle) : Promise.resolve(null)
    ]);
    const params = new URLSearchParams();
    params.set("region_id", region.regionId);
    params.set("limit", "50");
    params.set("fields", "*variants.calculated_price,+metadata,+categories,+collection,+tags");
    if (collectionId) {
      params.append("collection_id[]", collectionId);
    }
    if (categoryId) {
      params.append("category_id[]", categoryId);
    }
    const productData = await medusaStoreRequest(
      config,
      "GET",
      `/store/products?${params.toString()}`
    );
    const products = productData.products || [];
    const plans = mergeMedusaProductsIntoPlans(products, region.currencyCode);
    const hasMedusaMatch = plans.some((plan) => plan.catalogSource === "medusa");
    const catalogResponse = {
      configured: true,
      source: hasMedusaMatch ? "medusa" : "fallback",
      regionId: region.regionId,
      currencyCode: region.currencyCode,
      plans,
      syncedAt: (/* @__PURE__ */ new Date()).toISOString(),
      ...!hasMedusaMatch ? {
        syncWarning: "Connected to Medusa Store API, but no products matched Astralink plan handles (starlite, nova, orbit, galaxy, infinity) yet."
      } : {}
    };
    catalogCache = {
      cacheKey,
      expiresAtMs: Date.now() + CATALOG_CACHE_TTL_MS,
      response: catalogResponse
    };
    return catalogResponse;
  } catch (err) {
    const message = err instanceof MedusaStoreApiError ? err.message : "Temporarily unable to sync live plans from Medusa Store API.";
    return {
      configured: true,
      source: "fallback",
      currencyCode: config.currencyCode.toUpperCase(),
      plans: PUBLISHING_PLANS.map((plan) => ({
        ...plan,
        currencyCode: config.currencyCode.toUpperCase(),
        catalogSource: "fallback"
      })),
      syncedAt: (/* @__PURE__ */ new Date()).toISOString(),
      syncWarning: message
    };
  }
}
async function findAuthoritativePlanById(planId, options) {
  const normalized = planId.trim().toLowerCase();
  if (!normalized) return null;
  const catalog = await fetchPublishingPlansCatalog({ forceRefresh: options?.forceRefresh });
  const plan = catalog.plans.find((entry) => entry.id.toLowerCase() === normalized);
  if (!plan) return null;
  return { plan, catalog };
}
var CART_FIELDS = "+items.*,+promotions.*,+payment_collection.*,+metadata";
async function createMedusaPlanCart(config, input) {
  const resolved = await findAuthoritativePlanById(input.planId);
  if (!resolved) {
    throw new MedusaStoreApiError("Selected publishing plan was not found.", 400, "invalid_plan");
  }
  const { plan, catalog } = resolved;
  if (!plan.medusaVariantId) {
    throw new MedusaStoreApiError(
      `Publishing plan "${plan.name}" is not linked to a Medusa product variant yet. Add a product with handle "${plan.id}" in Medusa Admin.`,
      422,
      "missing_medusa_variant"
    );
  }
  const regionId = catalog.regionId || (await resolveMedusaRegion(config)).regionId;
  const cartPayload = {
    region_id: regionId,
    ...config.salesChannelId ? { sales_channel_id: config.salesChannelId } : {},
    ...input.email ? { email: input.email } : {},
    items: [
      {
        variant_id: plan.medusaVariantId,
        quantity: 1,
        metadata: {
          plan_id: plan.id,
          plan_name: plan.name
        }
      }
    ],
    metadata: {
      plan_id: plan.id,
      plan_name: plan.name,
      ...input.metadata || {}
    }
  };
  const created = await medusaStoreRequest(
    config,
    "POST",
    `/store/carts?fields=${encodeURIComponent(CART_FIELDS)}`,
    cartPayload
  );
  if (!created.cart?.id) {
    throw new MedusaStoreApiError("Medusa Store API did not return a cart ID.", 502);
  }
  let latestCart = created.cart;
  if (input.promoCode) {
    const promoRes = await medusaStoreRequest(
      config,
      "POST",
      `/store/carts/${encodeURIComponent(latestCart.id)}/promotions?fields=${encodeURIComponent(CART_FIELDS)}`,
      { promo_codes: [input.promoCode] }
    );
    if (promoRes.cart?.id) {
      latestCart = promoRes.cart;
    }
  }
  return mapMedusaCartToSummary(latestCart, {
    id: plan.id,
    name: plan.name,
    variantId: plan.medusaVariantId
  });
}
async function retrieveMedusaPlanCart(config, cartId) {
  const data = await medusaStoreRequest(
    config,
    "GET",
    `/store/carts/${encodeURIComponent(cartId)}?fields=${encodeURIComponent(CART_FIELDS)}`
  );
  if (!data.cart?.id) {
    throw new MedusaStoreApiError("Publishing plan cart was not found.", 404, "cart_not_found");
  }
  const fallbackPlanId = typeof data.cart.metadata?.plan_id === "string" ? data.cart.metadata.plan_id : "";
  const fallbackPlanName = typeof data.cart.metadata?.plan_name === "string" ? data.cart.metadata.plan_name : data.cart.items?.[0]?.title || "Publishing Plan";
  return mapMedusaCartToSummary(data.cart, {
    id: fallbackPlanId,
    name: fallbackPlanName,
    variantId: data.cart.items?.[0]?.variant_id || ""
  });
}
async function updateMedusaPlanCart(config, cartId, updates) {
  const payload = {};
  if (updates.email) payload.email = updates.email;
  if (updates.metadata && Object.keys(updates.metadata).length > 0) {
    payload.metadata = updates.metadata;
  }
  const data = await medusaStoreRequest(
    config,
    "POST",
    `/store/carts/${encodeURIComponent(cartId)}?fields=${encodeURIComponent(CART_FIELDS)}`,
    payload
  );
  if (!data.cart?.id) {
    throw new MedusaStoreApiError("Could not update Medusa cart.", 502);
  }
  return mapMedusaCartToSummary(data.cart, {
    id: typeof data.cart.metadata?.plan_id === "string" ? data.cart.metadata.plan_id : "",
    name: typeof data.cart.metadata?.plan_name === "string" ? data.cart.metadata.plan_name : "Publishing Plan",
    variantId: data.cart.items?.[0]?.variant_id || ""
  });
}
async function applyMedusaCartPromotion(config, cartId, code) {
  const data = await medusaStoreRequest(
    config,
    "POST",
    `/store/carts/${encodeURIComponent(cartId)}/promotions?fields=${encodeURIComponent(CART_FIELDS)}`,
    { promo_codes: [code] }
  );
  if (!data.cart?.id) {
    throw new MedusaStoreApiError("Could not apply promo code to cart.", 400);
  }
  return mapMedusaCartToSummary(data.cart, {
    id: typeof data.cart.metadata?.plan_id === "string" ? data.cart.metadata.plan_id : "",
    name: typeof data.cart.metadata?.plan_name === "string" ? data.cart.metadata.plan_name : "Publishing Plan",
    variantId: data.cart.items?.[0]?.variant_id || ""
  });
}
async function removeMedusaCartPromotion(config, cartId, code) {
  const data = await medusaStoreRequest(
    config,
    "DELETE",
    `/store/carts/${encodeURIComponent(cartId)}/promotions?fields=${encodeURIComponent(CART_FIELDS)}`,
    { promo_codes: [code] }
  );
  if (!data.cart?.id) {
    throw new MedusaStoreApiError("Could not remove promo code from cart.", 400);
  }
  return mapMedusaCartToSummary(data.cart, {
    id: typeof data.cart.metadata?.plan_id === "string" ? data.cart.metadata.plan_id : "",
    name: typeof data.cart.metadata?.plan_name === "string" ? data.cart.metadata.plan_name : "Publishing Plan",
    variantId: data.cart.items?.[0]?.variant_id || ""
  });
}
async function completeMedusaPlanCart(config, cartId, options) {
  const cartSummary = options?.email || options?.metadata && Object.keys(options.metadata).length > 0 ? await updateMedusaPlanCart(config, cartId, {
    email: options.email,
    metadata: options.metadata
  }) : await retrieveMedusaPlanCart(config, cartId);
  let paymentCollectionId = cartSummary.paymentCollectionId;
  if (!paymentCollectionId) {
    const pcData = await medusaStoreRequest(
      config,
      "POST",
      "/store/payment-collections",
      { cart_id: cartId }
    );
    paymentCollectionId = pcData.payment_collection?.id;
  }
  if (!paymentCollectionId) {
    throw new MedusaStoreApiError("Could not initialize Medusa payment collection.", 502);
  }
  const providerId = config.paymentProviderId;
  if (!providerId?.startsWith("pp_zoho-payments_")) throw new MedusaStoreApiError("Verified Zoho payment provider is required.", 503);
  await medusaStoreRequest(
    config,
    "POST",
    `/store/payment-collections/${encodeURIComponent(paymentCollectionId)}/payment-sessions`,
    {
      provider_id: providerId
    },
    await options?.issue?.("session")
  );
  const completion = await medusaStoreRequest(config, "POST", `/store/carts/${encodeURIComponent(cartId)}/complete`, void 0, await options?.issue?.("complete"));
  const order = completion.order;
  const orderId = order?.id;
  if (completion.type !== "order" || !order || !orderId) {
    throw new MedusaStoreApiError(
      completion.error?.message || "Medusa cart could not be completed into an order. Verify payment provider settings in Medusa Admin.",
      422,
      "cart_completion_failed"
    );
  }
  const currencyCode = (order.currency_code || cartSummary.currencyCode || "INR").toUpperCase();
  const subtotal = typeof order.subtotal === "number" ? Number(order.subtotal.toFixed(2)) : cartSummary.subtotal;
  const discountTotal = typeof order.discount_total === "number" ? Number(order.discount_total.toFixed(2)) : cartSummary.discountTotal;
  const taxTotal = typeof order.tax_total === "number" ? Number(order.tax_total.toFixed(2)) : cartSummary.taxTotal;
  const total = typeof order.total === "number" ? Number(order.total.toFixed(2)) : cartSummary.total;
  return {
    orderId,
    displayId: typeof order.display_id === "number" ? order.display_id : void 0,
    cartId,
    planId: cartSummary.planId,
    planName: cartSummary.planName,
    currencyCode,
    subtotal,
    taxTotal,
    discountTotal,
    total,
    email: order.email || cartSummary.email || options?.email || "",
    paymentProviderId: providerId || "pp_system_default",
    status: order.status || "pending",
    createdAt: order.created_at || (/* @__PURE__ */ new Date()).toISOString()
  };
}
function mapMedusaCustomer(raw) {
  const metadata = raw.metadata && typeof raw.metadata === "object" ? raw.metadata : {};
  return {
    id: typeof raw.id === "string" ? raw.id : "",
    email: typeof raw.email === "string" ? raw.email : "",
    firstName: typeof raw.first_name === "string" ? raw.first_name : "",
    lastName: typeof raw.last_name === "string" ? raw.last_name : "",
    ...typeof raw.phone === "string" && raw.phone ? { phone: raw.phone } : {},
    ...typeof metadata.firebase_uid === "string" ? { firebaseUid: metadata.firebase_uid } : {},
    ...typeof metadata.auth_method === "string" ? { authMethod: metadata.auth_method } : {}
  };
}
async function checkMedusaBackendHealth(config = loadMedusaStoreConfig()) {
  const storeStatus = evaluateMedusaStoreConfig(config);
  const missingVars = [...storeStatus.missingVars];
  if (!config.bookstorePublishableKey) missingVars.push("MEDUSA_BOOKSTORE_PUBLISHABLE_KEY");
  if (!config.adminApiToken) missingVars.push("MEDUSA_ADMIN_API_TOKEN");
  if (!/^[A-Za-z0-9_-]{32,128}$/.test((process.env.ASTRALINK_COMMERCE_INTERNAL_TOKEN || "").trim())) {
    missingVars.push("ASTRALINK_COMMERCE_INTERNAL_TOKEN");
  }
  const channels = {
    publishingConfigured: storeStatus.configured,
    bookstoreConfigured: Boolean(config.backendUrl && config.bookstorePublishableKey),
    adminApiConfigured: Boolean(config.backendUrl && config.adminApiToken)
  };
  if (!storeStatus.configured) {
    return {
      configured: false,
      reachable: false,
      status: "unconfigured",
      currencyCode: config.currencyCode.toUpperCase(),
      channels,
      missingVars: Array.from(new Set(missingVars)),
      checkedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  try {
    const response = await fetchMedusaWithColdStartHandling(
      `${config.backendUrl}/store/astralink/health`,
      {
        method: "GET",
        headers: {
          "x-publishable-api-key": config.publishableKey,
          Accept: "application/json"
        }
      }
    );
    const parsed = await response.json().catch(() => null);
    if (!response.ok || !parsed) {
      return {
        configured: true,
        reachable: false,
        status: "unreachable",
        currencyCode: config.currencyCode.toUpperCase(),
        channels,
        missingVars: Array.from(new Set(missingVars)),
        error: `Medusa health check returned HTTP ${response.status}.`,
        checkedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
    }
    const backendStatus = parsed.status === "ok" ? "ok" : "degraded";
    return {
      configured: true,
      reachable: true,
      status: backendStatus,
      currencyCode: (parsed.currency || config.currencyCode || "INR").toUpperCase(),
      channels,
      missingVars: Array.from(new Set(missingVars)),
      backend: {
        service: parsed.service,
        status: parsed.status,
        region: parsed.region,
        currency: parsed.currency,
        readiness: parsed.readiness,
        integrations: parsed.integrations
      },
      checkedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      status: "unreachable",
      currencyCode: config.currencyCode.toUpperCase(),
      channels,
      missingVars: Array.from(new Set(missingVars)),
      error: err?.name === "AbortError" ? "Medusa backend health check timed out during cold start." : "Unable to reach Medusa backend.",
      checkedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
}
async function medusaAuthenticatedCustomerRequest(config, method, firebaseBearerToken, body) {
  if (!config.backendUrl || !config.publishableKey) {
    throw new MedusaStoreApiError(
      "Medusa Store API credentials are not configured on the server.",
      503,
      "MEDUSA_CONFIG_INCOMPLETE"
    );
  }
  try {
    const response = await fetchMedusaWithColdStartHandling(
      `${config.backendUrl}/store/astralink/customers/sync`,
      {
        method,
        headers: {
          "x-publishable-api-key": config.publishableKey,
          Authorization: `Bearer ${firebaseBearerToken}`,
          Accept: "application/json",
          ...body ? { "Content-Type": "application/json" } : {}
        },
        ...body ? { body: JSON.stringify(body) } : {}
      }
    );
    const parsed = await response.json().catch(() => null);
    if (!response.ok || !parsed) {
      const safeMessage = typeof parsed?.error === "string" && parsed.error.trim() ? parsed.error.trim().slice(0, 240) : typeof parsed?.message === "string" && parsed.message.trim() ? parsed.message.trim().slice(0, 240) : `Medusa customer sync failed (HTTP ${response.status}).`;
      throw new MedusaStoreApiError(
        safeMessage,
        response.status >= 400 && response.status < 500 ? response.status : 503,
        parsed?.code || "customer_sync_failed"
      );
    }
    return parsed;
  } catch (err) {
    if (err instanceof MedusaStoreApiError) throw err;
    if (err?.name === "AbortError") {
      throw new MedusaStoreApiError(
        "Customer identity service is starting up or timed out. Please retry shortly.",
        504,
        "timeout"
      );
    }
    throw new MedusaStoreApiError(
      "Unable to reach Medusa customer identity service right now.",
      503,
      "network_error"
    );
  }
}
async function getMedusaCustomerIdentity(config, firebaseBearerToken) {
  const data = await medusaAuthenticatedCustomerRequest(config, "GET", firebaseBearerToken);
  if (!data.customer || typeof data.customer.id !== "string") {
    return { synced: false, customer: null };
  }
  return {
    synced: true,
    customer: mapMedusaCustomer(data.customer)
  };
}
async function syncMedusaCustomerIdentity(config, firebaseBearerToken, profile) {
  const payload = {};
  if (profile.displayName?.trim()) {
    payload.displayName = profile.displayName.trim().slice(0, 120);
  }
  if (profile.phone?.trim()) {
    payload.phone = profile.phone.trim().slice(0, 24);
  }
  const data = await medusaAuthenticatedCustomerRequest(config, "POST", firebaseBearerToken, payload);
  if (!data.customer || typeof data.customer.id !== "string") {
    throw new MedusaStoreApiError(
      "Medusa customer sync did not return a customer profile.",
      502,
      "customer_sync_invalid"
    );
  }
  return {
    synced: true,
    customer: mapMedusaCustomer(data.customer)
  };
}
function buildBookstoreConfig(config) {
  const bookstoreKey = (config.bookstorePublishableKey || "").trim();
  if (!config.backendUrl || !bookstoreKey) {
    throw new MedusaStoreApiError(
      "Medusa Bookstore sales channel credentials are not configured on the server.",
      503,
      "MEDUSA_BOOKSTORE_CONFIG_INCOMPLETE"
    );
  }
  return {
    ...config,
    publishableKey: bookstoreKey,
    salesChannelId: (config.bookstoreSalesChannelId || "").trim()
  };
}
function mapBookstoreCartResponse(cart, fallbackRegionId, fallbackCurrency, ownerUid, options) {
  const items = (cart.items || []).map((item) => {
    const qty = typeof item.quantity === "number" && item.quantity > 0 ? item.quantity : 1;
    const unitPrice = typeof item.unit_price === "number" ? Number(item.unit_price.toFixed(2)) : 0;
    const lineSubtotal = typeof item.subtotal === "number" ? Number(item.subtotal.toFixed(2)) : Number((unitPrice * qty).toFixed(2));
    const variantId = item.variant_id || "";
    const format = options?.itemFormats?.get(variantId);
    return {
      variantId,
      title: item.title || "Book Edition",
      quantity: qty,
      unitPrice,
      subtotal: lineSubtotal,
      ...format ? { format } : {}
    };
  });
  const subtotal = typeof cart.subtotal === "number" ? Number(cart.subtotal.toFixed(2)) : 0;
  const discountTotal = typeof cart.discount_total === "number" ? Number(cart.discount_total.toFixed(2)) : 0;
  const taxTotal = typeof cart.tax_total === "number" ? Number(cart.tax_total.toFixed(2)) : 0;
  const shippingTotal = options?.shippingQuote && options.shippingQuote.serviceable ? options.shippingQuote.shippingInr : 0;
  const baseTotal = typeof cart.total === "number" ? Number(cart.total.toFixed(2)) : Math.max(0, Number((subtotal - discountTotal + taxTotal).toFixed(2)));
  const total = Number((baseTotal + shippingTotal).toFixed(2));
  const promotions = (cart.promotions || []).filter((p) => typeof p.code === "string" && p.code.trim()).map((p) => {
    const promo = p;
    return {
      code: promo.code.trim().toUpperCase(),
      ...typeof promo.application_method?.value === "number" ? { value: promo.application_method.value } : {},
      ...typeof promo.application_method?.type === "string" ? { type: promo.application_method.type } : {}
    };
  });
  return {
    cartId: cart.id,
    channel: "bookstore",
    regionId: cart.region_id || fallbackRegionId,
    currencyCode: (cart.currency_code || fallbackCurrency || "INR").toUpperCase(),
    ownerUid,
    ...options?.medusaCustomerId ? { medusaCustomerId: options.medusaCustomerId } : {},
    ...options?.mergedFromGuestCartId ? { mergedFromGuestCartId: options.mergedFromGuestCartId } : {},
    items,
    promotions,
    subtotal,
    discountTotal,
    shippingTotal,
    taxTotal,
    total,
    ...options?.shippingQuote ? { shippingQuote: options.shippingQuote } : {},
    checkoutEnabled: false,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function prepareMedusaBookstoreCart(config, input) {
  const bookstoreConfig = buildBookstoreConfig(config);
  const region = await resolveMedusaRegion(bookstoreConfig);
  const mergedItemsMap = /* @__PURE__ */ new Map();
  for (const item of input.items) {
    mergedItemsMap.set(item.variantId, { ...item });
  }
  let mergedFromGuestCartId;
  if (input.guestCartId && input.ownerUid !== "guest") {
    try {
      const guestRes = await medusaStoreRequest(
        bookstoreConfig,
        "GET",
        `/store/carts/${encodeURIComponent(input.guestCartId)}?fields=${encodeURIComponent(CART_FIELDS)}`
      );
      const guestOwner = typeof guestRes.cart?.metadata?.owner_uid === "string" ? guestRes.cart.metadata.owner_uid : "";
      const guestChannel = typeof guestRes.cart?.metadata?.channel === "string" ? guestRes.cart.metadata.channel : "";
      if (guestRes.cart?.id && guestChannel === "bookstore" && (guestOwner === "guest" || guestOwner === input.ownerUid)) {
        mergedFromGuestCartId = guestRes.cart.id;
        for (const guestItem of guestRes.cart.items || []) {
          if (!guestItem.variant_id) continue;
          const existing = mergedItemsMap.get(guestItem.variant_id);
          const qty = typeof guestItem.quantity === "number" && guestItem.quantity > 0 ? guestItem.quantity : 1;
          if (existing) {
            existing.quantity = Math.min(20, Math.max(existing.quantity, qty));
          } else {
            mergedItemsMap.set(guestItem.variant_id, {
              variantId: guestItem.variant_id,
              quantity: Math.min(20, qty)
            });
          }
        }
      }
    } catch {
    }
  }
  const finalItems = Array.from(mergedItemsMap.values());
  const itemFormats = /* @__PURE__ */ new Map();
  for (const item of finalItems) {
    if (item.format) itemFormats.set(item.variantId, item.format);
  }
  const cartPayload = {
    region_id: region.regionId,
    ...bookstoreConfig.salesChannelId ? { sales_channel_id: bookstoreConfig.salesChannelId } : {},
    ...input.email ? { email: input.email } : {},
    ...input.shippingAddress?.pincode ? {
      shipping_address: {
        postal_code: input.shippingAddress.pincode,
        ...input.shippingAddress.city ? { city: input.shippingAddress.city } : {},
        ...input.shippingAddress.state ? { province: input.shippingAddress.state } : {},
        ...input.shippingAddress.line1 ? { address_1: input.shippingAddress.line1 } : {},
        country_code: "in"
      }
    } : {},
    items: finalItems.map((item) => ({
      variant_id: item.variantId,
      quantity: item.quantity,
      metadata: {
        ...item.bookId ? { book_id: item.bookId } : {},
        ...item.editionId ? { edition_id: item.editionId } : {},
        ...item.format ? { format: item.format } : {}
      }
    })),
    metadata: {
      channel: "bookstore",
      owner_uid: input.ownerUid,
      ...input.medusaCustomerId ? { medusa_customer_id: input.medusaCustomerId } : {},
      ...mergedFromGuestCartId ? { merged_from_guest_cart_id: mergedFromGuestCartId } : {},
      checkout_enabled: "false"
    }
  };
  const created = await medusaStoreRequest(
    bookstoreConfig,
    "POST",
    `/store/carts?fields=${encodeURIComponent(CART_FIELDS)}`,
    cartPayload
  );
  if (!created.cart?.id) {
    throw new MedusaStoreApiError(
      "Medusa Store API did not return a Bookstore cart ID.",
      502,
      "bookstore_cart_failed"
    );
  }
  let latestCart = created.cart;
  if (input.promoCode) {
    const promoRes = await medusaStoreRequest(
      bookstoreConfig,
      "POST",
      `/store/carts/${encodeURIComponent(latestCart.id)}/promotions?fields=${encodeURIComponent(CART_FIELDS)}`,
      { promo_codes: [input.promoCode.trim().toUpperCase()] }
    );
    if (promoRes.cart?.id) {
      latestCart = promoRes.cart;
    }
  }
  const cartSubtotal = typeof latestCart.subtotal === "number" ? Number(latestCart.subtotal.toFixed(2)) : 0;
  const cartDiscount = typeof latestCart.discount_total === "number" ? Number(latestCart.discount_total.toFixed(2)) : 0;
  const netSubtotal = Math.max(0, Number((cartSubtotal - cartDiscount).toFixed(2)));
  const quoteItems = finalItems.map((item) => ({
    format: item.format || "paperback",
    quantity: item.quantity,
    ...item.weightGrams ? { weightGrams: item.weightGrams } : {},
    ...item.isAuthorCopy ? { isAuthorCopy: true } : {}
  }));
  const allDigital = quoteItems.length > 0 && quoteItems.every((i) => i.format === "ebook");
  const shippingQuote = allDigital || input.shippingAddress?.pincode ? calculateShippingQuote({
    pincode: input.shippingAddress?.pincode,
    subtotalInr: netSubtotal,
    items: quoteItems,
    config: input.shippingConfig
  }) : void 0;
  return mapBookstoreCartResponse(latestCart, region.regionId, region.currencyCode, input.ownerUid, {
    medusaCustomerId: input.medusaCustomerId,
    mergedFromGuestCartId,
    shippingQuote,
    itemFormats
  });
}
async function applyMedusaBookstoreCartPromo(config, cartId, code, expectedOwnerUid) {
  const bookstoreConfig = buildBookstoreConfig(config);
  const existing = await medusaStoreRequest(
    bookstoreConfig,
    "GET",
    `/store/carts/${encodeURIComponent(cartId)}?fields=${encodeURIComponent(CART_FIELDS)}`
  );
  const cartOwner = typeof existing.cart?.metadata?.owner_uid === "string" ? existing.cart.metadata.owner_uid : "";
  if (!existing.cart?.id || existing.cart.metadata?.channel !== "bookstore" || cartOwner !== expectedOwnerUid) {
    throw new MedusaStoreApiError("Bookstore cart not found.", 404, "cart_not_found");
  }
  const data = await medusaStoreRequest(
    bookstoreConfig,
    "POST",
    `/store/carts/${encodeURIComponent(cartId)}/promotions?fields=${encodeURIComponent(CART_FIELDS)}`,
    { promo_codes: [code.trim().toUpperCase()] }
  );
  if (!data.cart?.id) {
    throw new MedusaStoreApiError("Could not apply promo code to Bookstore cart.", 400);
  }
  return mapBookstoreCartResponse(
    data.cart,
    data.cart.region_id || "",
    data.cart.currency_code || "INR",
    expectedOwnerUid
  );
}
async function removeMedusaBookstoreCartPromo(config, cartId, code, expectedOwnerUid) {
  const bookstoreConfig = buildBookstoreConfig(config);
  const existing = await medusaStoreRequest(
    bookstoreConfig,
    "GET",
    `/store/carts/${encodeURIComponent(cartId)}?fields=${encodeURIComponent(CART_FIELDS)}`
  );
  const cartOwner = typeof existing.cart?.metadata?.owner_uid === "string" ? existing.cart.metadata.owner_uid : "";
  if (!existing.cart?.id || existing.cart.metadata?.channel !== "bookstore" || cartOwner !== expectedOwnerUid) {
    throw new MedusaStoreApiError("Bookstore cart not found.", 404, "cart_not_found");
  }
  const data = await medusaStoreRequest(
    bookstoreConfig,
    "DELETE",
    `/store/carts/${encodeURIComponent(cartId)}/promotions?fields=${encodeURIComponent(CART_FIELDS)}`,
    { promo_codes: [code.trim().toUpperCase()] }
  );
  if (!data.cart?.id) {
    throw new MedusaStoreApiError("Could not remove promo code from Bookstore cart.", 400);
  }
  return mapBookstoreCartResponse(
    data.cart,
    data.cart.region_id || "",
    data.cart.currency_code || "INR",
    expectedOwnerUid
  );
}
function mapMedusaPaymentStatus(raw) {
  const status = String(raw.payment_status || "").toLowerCase();
  if (status === "captured" || status === "paid") return "paid";
  if (status === "partially_captured") return "partially_paid";
  if (status === "refunded") return "refunded";
  if (status === "partially_refunded") return "partially_refunded";
  if (status === "canceled" || status === "cancelled") return "cancelled";
  const collections = Array.isArray(raw.payment_collections) ? raw.payment_collections : [];
  if (collections.some((c) => c.status === "completed" || c.status === "captured")) return "paid";
  return "pending_payment";
}
function mapMedusaFulfilmentStatus(raw, paymentStatus) {
  const orderStatus = String(raw.status || "").toLowerCase();
  if (orderStatus === "canceled" || orderStatus === "cancelled") return "cancelled";
  const fStatus = String(raw.fulfillment_status || "").toLowerCase();
  if (fStatus === "delivered") return "delivered";
  if (fStatus === "shipped" || fStatus === "partially_shipped") return "shipped";
  if (fStatus === "fulfilled" || fStatus === "partially_fulfilled") return "packed";
  return paymentStatus === "paid" ? "confirmed" : "pending_payment";
}
async function fetchCustomerMedusaOrders(config, firebaseBearerToken, ownerUid) {
  if (!config.backendUrl || !config.publishableKey) {
    return [];
  }
  try {
    const response = await fetchMedusaWithColdStartHandling(
      `${config.backendUrl}/store/astralink/orders`,
      {
        method: "GET",
        headers: {
          "x-publishable-api-key": config.publishableKey,
          Authorization: `Bearer ${firebaseBearerToken}`,
          Accept: "application/json"
        }
      }
    );
    if (!response.ok) return [];
    const parsed = await response.json().catch(() => null);
    const rawOrders = Array.isArray(parsed?.orders) ? parsed.orders : [];
    return rawOrders.map((raw) => {
      const meta = raw.metadata && typeof raw.metadata === "object" ? raw.metadata : {};
      const paymentStatus = mapMedusaPaymentStatus(raw);
      const fulfilmentStatus = mapMedusaFulfilmentStatus(raw, paymentStatus);
      const classification = meta.channel === "bookstore" || meta.order_type === "bookstore" ? "bookstore" : "publishing";
      const totalInr = typeof raw.total === "number" ? Number(raw.total.toFixed(2)) : 0;
      const paidAmountInr = paymentStatus === "paid" ? totalInr : 0;
      const rawItems = Array.isArray(raw.items) ? raw.items : [];
      const items = rawItems.map((item, idx) => {
        const itemMeta = item.metadata && typeof item.metadata === "object" ? item.metadata : {};
        const fmtRaw = String(itemMeta.format || "").toLowerCase();
        const format = classification === "publishing" ? "publishing_plan" : fmtRaw === "ebook" ? "ebook" : fmtRaw === "hardcover" ? "hardcover" : "paperback";
        const qty = typeof item.quantity === "number" && item.quantity > 0 ? item.quantity : 1;
        const unitPrice = typeof item.unit_price === "number" ? Number(item.unit_price.toFixed(2)) : 0;
        return {
          id: typeof item.id === "string" ? item.id : `item_${idx + 1}`,
          title: typeof item.title === "string" ? item.title : "Order Item",
          variantId: typeof item.variant_id === "string" ? item.variant_id : "",
          sku: typeof item.variant_sku === "string" ? item.variant_sku : "",
          format,
          quantity: qty,
          unitPriceInr: unitPrice,
          lineTotalInr: Number((unitPrice * qty).toFixed(2))
        };
      });
      const orderId = typeof raw.id === "string" ? raw.id : "";
      const orderNumber = typeof raw.display_id === "number" ? `AST-${raw.display_id}` : orderId || "AST-ORDER";
      const createdAt = typeof raw.created_at === "string" ? raw.created_at : (/* @__PURE__ */ new Date()).toISOString();
      const addr = raw.shipping_address && typeof raw.shipping_address === "object" ? raw.shipping_address : null;
      const addressParts = addr ? [addr.address_1, addr.city, addr.province, addr.postal_code].filter((v) => typeof v === "string" && v.trim().length > 0).join(", ") : "";
      return {
        id: orderId,
        orderNumber,
        classification,
        ownerUid,
        customerId: typeof raw.customer_id === "string" ? raw.customer_id : "",
        customerName: typeof meta.author_name === "string" ? meta.author_name : typeof raw.email === "string" ? raw.email : "Astralink Customer",
        customerEmail: typeof raw.email === "string" ? raw.email : "",
        currencyCode: "INR",
        items,
        subtotalInr: typeof raw.subtotal === "number" ? Number(raw.subtotal.toFixed(2)) : totalInr,
        discountInr: typeof raw.discount_total === "number" ? Number(raw.discount_total.toFixed(2)) : 0,
        shippingInr: typeof raw.shipping_total === "number" ? Number(raw.shipping_total.toFixed(2)) : 0,
        taxInr: typeof raw.tax_total === "number" ? Number(raw.tax_total.toFixed(2)) : 0,
        totalInr,
        paidAmountInr,
        outstandingBalanceInr: Math.max(0, Number((totalInr - paidAmountInr).toFixed(2))),
        paymentStatus,
        fulfilmentStatus,
        shippingAddressSummary: addressParts || (classification === "publishing" ? "Publishing Services" : "Digital / Standard Delivery"),
        shipmentUpdates: [],
        digitalEntitlements: items.filter((item) => item.format === "ebook").map((item, idx) => ({
          id: `ent_${orderId}_${idx + 1}`,
          orderId,
          ownerUid,
          bookId: item.variantId,
          editionId: item.id,
          title: item.title,
          sku: item.sku,
          format: "ebook",
          status: paymentStatus === "paid" ? "eligible" : "locked"
        })),
        createdAt,
        updatedAt: typeof raw.updated_at === "string" ? raw.updated_at : createdAt
      };
    });
  } catch {
    return [];
  }
}

// server/zoho-books/client.ts
var cachedBooksToken = null;
var ZohoBooksApiError = class extends Error {
  constructor(message, statusCode = 502, zohoCode) {
    super(message);
    this.name = "ZohoBooksApiError";
    this.statusCode = statusCode;
    this.zohoCode = zohoCode;
  }
};
var SAFE_INVOICE_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;
function isValidZohoBooksInvoiceId(invoiceId) {
  return SAFE_INVOICE_ID_PATTERN.test(invoiceId.trim());
}
async function resolveZohoBooksAccessToken(config, forceRefresh = false) {
  if (config.staticAccessToken && !(config.clientId && config.clientSecret && config.refreshToken)) {
    return config.staticAccessToken;
  }
  const cacheKey = `${config.accountsBaseUrl}|${config.clientId}|${config.refreshToken.slice(-8)}`;
  const now = Date.now();
  if (!forceRefresh && cachedBooksToken && cachedBooksToken.cacheKey === cacheKey && cachedBooksToken.expiresAtMs > now + 6e4) {
    return cachedBooksToken.accessToken;
  }
  if (!config.clientId || !config.clientSecret || !config.refreshToken) {
    if (config.staticAccessToken) return config.staticAccessToken;
    throw new ZohoBooksApiError("Zoho Books OAuth credentials are not configured on the server.", 503);
  }
  const tokenUrl = new URL("/oauth/v2/token", config.accountsBaseUrl);
  const body = new URLSearchParams({
    refresh_token: config.refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: "refresh_token"
  });
  const response = await fetch(tokenUrl.toString(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString()
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.access_token) {
    throw new ZohoBooksApiError(
      payload?.error_description || payload?.error || "Could not refresh Zoho Books OAuth access token. Verify ZOHO_BOOKS_CLIENT_ID, ZOHO_BOOKS_CLIENT_SECRET, and ZOHO_BOOKS_REFRESH_TOKEN.",
      502
    );
  }
  const ttlMs = Math.max(300, Number(payload.expires_in) || 3600) * 1e3;
  cachedBooksToken = {
    accessToken: payload.access_token,
    expiresAtMs: now + ttlMs,
    cacheKey
  };
  return payload.access_token;
}
function buildBooksUrl(config, resourcePath, queryParams) {
  const normalizedBase = config.apiBaseUrl.endsWith("/") ? config.apiBaseUrl : `${config.apiBaseUrl}/`;
  const normalizedPath = resourcePath.replace(/^\/+/, "");
  const url = new URL(normalizedPath, normalizedBase);
  url.searchParams.set("organization_id", config.organizationId);
  if (queryParams) {
    for (const [key3, value] of Object.entries(queryParams)) {
      if (value !== void 0 && value !== "") {
        url.searchParams.set(key3, value);
      }
    }
  }
  return url.toString();
}
async function zohoBooksJsonRequest(config, method, resourcePath, options, retryOnAuth = true) {
  const token = await resolveZohoBooksAccessToken(config, !retryOnAuth);
  const url = buildBooksUrl(config, resourcePath, options?.query);
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      Accept: "application/json",
      ...options?.body ? { "Content-Type": "application/json" } : {}
    },
    ...options?.body ? { body: JSON.stringify(options.body) } : {}
  });
  if (response.status === 401 && retryOnAuth && config.refreshToken) {
    cachedBooksToken = null;
    return zohoBooksJsonRequest(config, method, resourcePath, options, false);
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || typeof payload?.code === "number" && payload.code !== 0) {
    throw new ZohoBooksApiError(
      payload?.message || `Zoho Books API returned status ${response.status}.`,
      response.status >= 400 && response.status < 500 ? response.status : 502,
      typeof payload?.code === "number" ? payload.code : void 0
    );
  }
  if (!payload) {
    throw new ZohoBooksApiError("Zoho Books returned an empty response.", 502);
  }
  return payload;
}
function splitName(fullName) {
  const cleaned = fullName.trim().replace(/\s+/g, " ");
  const parts = cleaned.split(" ");
  const firstName = parts[0]?.slice(0, 60) || "Customer";
  const lastName = parts.slice(1).join(" ").slice(0, 60);
  return { firstName, lastName };
}
function normalizeGstin(raw) {
  if (!raw) return "";
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return cleaned.length === 15 ? cleaned : "";
}
function mapPaymentMode(mode) {
  const lower = (mode || "").toLowerCase();
  if (lower.includes("upi")) return "upi";
  if (lower.includes("card")) return "creditcard";
  if (lower.includes("netbank") || lower.includes("bank")) return "banktransfer";
  if (lower.includes("cash")) return "cash";
  return "others";
}
async function findOrCreateZohoBooksContact(config, customer) {
  const email = (customer.email || "").trim().toLowerCase();
  const phone = (customer.phone || "").trim();
  const displayName = customer.name.trim().slice(0, 120) || "Astralink Customer";
  if (email) {
    try {
      const lookup = await zohoBooksJsonRequest(config, "GET", "contacts", {
        query: { email, contact_type: "customer" }
      });
      const existing = lookup.contacts?.find((c) => c.contact_id && c.status !== "inactive");
      if (existing?.contact_id) {
        return {
          contactId: existing.contact_id,
          contactName: existing.contact_name || displayName
        };
      }
    } catch {
    }
  }
  if (phone && !email) {
    try {
      const lookup = await zohoBooksJsonRequest(config, "GET", "contacts", {
        query: { phone, contact_type: "customer" }
      });
      const existing = lookup.contacts?.find((c) => c.contact_id && c.status !== "inactive");
      if (existing?.contact_id) {
        return {
          contactId: existing.contact_id,
          contactName: existing.contact_name || displayName
        };
      }
    } catch {
    }
  }
  const { firstName, lastName } = splitName(displayName);
  const gstin = normalizeGstin(customer.gstin);
  const contactPayload = {
    contact_name: displayName,
    contact_type: "customer",
    customer_sub_type: gstin ? "business" : "individual",
    contact_persons: [
      {
        first_name: firstName,
        ...lastName ? { last_name: lastName } : {},
        ...email ? { email } : {},
        ...phone ? { mobile: phone, phone } : {},
        is_primary_contact: true
      }
    ]
  };
  if (customer.billingAddress?.trim()) {
    contactPayload.billing_address = {
      address: customer.billingAddress.trim().slice(0, 350),
      country: config.domain === "IN" ? "India" : void 0
    };
  }
  if (config.domain === "IN") {
    if (gstin) {
      contactPayload.gst_treatment = "business_gst";
      contactPayload.gst_no = gstin;
    } else {
      contactPayload.gst_treatment = "consumer";
    }
  }
  try {
    const created = await zohoBooksJsonRequest(config, "POST", "contacts", { body: contactPayload });
    if (created.contact?.contact_id) {
      return {
        contactId: created.contact.contact_id,
        contactName: created.contact.contact_name || displayName
      };
    }
  } catch (err) {
    if (err instanceof ZohoBooksApiError && (err.zohoCode === 3062 || err.message.toLowerCase().includes("already exists"))) {
      const suffix = phone.replace(/\D/g, "").slice(-4) || email.split("@")[0]?.slice(0, 4) || Date.now().toString(36).slice(-4);
      contactPayload.contact_name = `${displayName} (${suffix})`.slice(0, 140);
      const retryCreated = await zohoBooksJsonRequest(config, "POST", "contacts", { body: contactPayload });
      if (retryCreated.contact?.contact_id) {
        return {
          contactId: retryCreated.contact.contact_id,
          contactName: retryCreated.contact.contact_name || displayName
        };
      }
    }
    throw err;
  }
  throw new ZohoBooksApiError("Zoho Books did not return a customer contact ID.", 502);
}
function mapInvoicePayload(raw, fallbackCustomerId = "") {
  const invoiceId = String(raw.invoice_id ?? "");
  const invoiceNumber = String(raw.invoice_number ?? "");
  return {
    invoiceId,
    invoiceNumber,
    status: String(raw.status ?? "draft"),
    total: Number(raw.total ?? 0),
    balance: Number(raw.balance ?? 0),
    currencyCode: String(raw.currency_code ?? ""),
    customerId: String(raw.customer_id ?? fallbackCustomerId),
    customerName: String(raw.customer_name ?? ""),
    invoiceUrl: String(raw.invoice_url ?? ""),
    date: String(raw.date ?? (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)),
    referenceNumber: String(raw.reference_number ?? "")
  };
}
async function createZohoBooksInvoice(config, input, resolvedContact) {
  const contact = resolvedContact ?? await findOrCreateZohoBooksContact(config, input.customer);
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const lineItems = input.lineItems.map((item) => {
    const entry = {
      name: item.name.slice(0, 180),
      ...item.description ? { description: item.description.slice(0, 500) } : {},
      rate: Number(item.rate.toFixed(2)),
      quantity: Math.max(1, Math.floor(item.quantity))
    };
    if (config.domain === "IN" && item.hsnOrSac) {
      entry.hsn_or_sac = item.hsnOrSac;
    }
    if (item.taxId) {
      entry.tax_id = item.taxId;
    }
    return entry;
  });
  const invoicePayload = {
    customer_id: contact.contactId,
    reference_number: input.referenceNumber.slice(0, 64),
    date: today,
    line_items: lineItems,
    ...input.discountAmount && input.discountAmount > 0 ? {
      discount: Number(input.discountAmount.toFixed(2)),
      discount_type: "entity_level",
      is_discount_before_tax: true
    } : {},
    notes: input.notes?.slice(0, 1e3) || "Thank you for choosing Astralink Publishing. For billing support, write to connect@astralink.in.",
    terms: input.terms?.slice(0, 1e3) || "Computer-generated invoice from Astralink Publishing via Zoho Books."
  };
  const created = await zohoBooksJsonRequest(
    config,
    "POST",
    "invoices",
    { body: invoicePayload }
  );
  if (!created.invoice?.invoice_id) {
    throw new ZohoBooksApiError("Zoho Books did not return an invoice ID.", 502);
  }
  let summary = mapInvoicePayload(created.invoice, contact.contactId);
  if (input.markSent || input.markPaid) {
    try {
      await zohoBooksJsonRequest(
        config,
        "POST",
        `invoices/${encodeURIComponent(summary.invoiceId)}/status/sent`
      );
      if (summary.status === "draft") {
        summary.status = "sent";
      }
    } catch {
    }
  }
  if (input.markPaid && summary.total > 0) {
    const amountToApply = typeof input.paidAmount === "number" && input.paidAmount > 0 ? Math.min(summary.total, Number(input.paidAmount.toFixed(2))) : summary.total;
    try {
      await zohoBooksJsonRequest(config, "POST", "customerpayments", {
        body: {
          customer_id: contact.contactId,
          payment_mode: mapPaymentMode(input.paymentMode),
          amount: amountToApply,
          date: today,
          reference_number: (input.paymentId || input.referenceNumber).slice(0, 64),
          description: `Online payment recorded for ${input.referenceNumber}`,
          invoices: [
            {
              invoice_id: summary.invoiceId,
              amount_applied: amountToApply
            }
          ]
        }
      });
      summary = {
        ...summary,
        status: amountToApply >= summary.total ? "paid" : "partially_paid",
        balance: Math.max(0, Number((summary.total - amountToApply).toFixed(2))),
        paymentRecorded: true
      };
    } catch {
      summary.paymentRecorded = false;
    }
  }
  return summary;
}
async function getZohoBooksInvoice(config, invoiceId) {
  if (!isValidZohoBooksInvoiceId(invoiceId)) {
    throw new ZohoBooksApiError("Invalid Zoho Books invoice identifier.", 400);
  }
  const payload = await zohoBooksJsonRequest(
    config,
    "GET",
    `invoices/${encodeURIComponent(invoiceId.trim())}`
  );
  if (!payload.invoice?.invoice_id) {
    throw new ZohoBooksApiError("Invoice not found in Zoho Books.", 404);
  }
  return mapInvoicePayload(payload.invoice);
}
async function fetchZohoBooksInvoicePdf(config, invoiceId, retryOnAuth = true) {
  if (!isValidZohoBooksInvoiceId(invoiceId)) {
    throw new ZohoBooksApiError("Invalid Zoho Books invoice identifier.", 400);
  }
  const token = await resolveZohoBooksAccessToken(config, !retryOnAuth);
  const url = buildBooksUrl(config, `invoices/${encodeURIComponent(invoiceId.trim())}`, {
    accept: "pdf"
  });
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      Accept: "application/pdf"
    }
  });
  if (response.status === 401 && retryOnAuth && config.refreshToken) {
    cachedBooksToken = null;
    return fetchZohoBooksInvoicePdf(config, invoiceId, false);
  }
  if (!response.ok) {
    throw new ZohoBooksApiError(
      `Could not download invoice PDF from Zoho Books (HTTP ${response.status}).`,
      response.status >= 400 && response.status < 500 ? response.status : 502
    );
  }
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}
async function lookupSettlementContact(config, customer) {
  const email = (customer.email || "").trim().toLowerCase();
  const phone = (customer.phone || "").replace(/\D/g, "");
  if (!email && !phone) throw Error("Accounting contact requires a billing email or phone");
  const result = await zohoBooksJsonRequest(config, "GET", "contacts", { query: { contact_type: "customer", ...email ? { email } : { phone } } });
  if (!Array.isArray(result.contacts) || result.page_context?.has_more_page !== false) throw Error("Incomplete accounting contact lookup");
  if (!result.contacts.length) return null;
  const matches = result.contacts.filter((c) => c.status === "active" && Boolean(c.contact_id) && (email ? c.email?.trim().toLowerCase() === email : [c.phone, c.mobile].some((p) => p?.replace(/\D/g, "") === phone)));
  if (result.contacts.length !== 1 || matches.length !== 1) throw Error("Ambiguous accounting contact requires reconciliation");
  const match = matches[0];
  if (normalizeGstin(match.gst_no) !== normalizeGstin(customer.gstin)) throw Error("Accounting contact GST identity mismatch");
  return { contactId: match.contact_id, contactName: match.contact_name || customer.name };
}
async function createSettlementContact(config, customer) {
  const email = (customer.email || "").trim().toLowerCase();
  const phone = (customer.phone || "").trim();
  const name = customer.name.trim().slice(0, 120) || "Astralink Customer";
  const gstin = normalizeGstin(customer.gstin);
  const { firstName, lastName } = splitName(name);
  const result = await zohoBooksJsonRequest(config, "POST", "contacts", { body: {
    contact_name: name,
    contact_type: "customer",
    customer_sub_type: gstin ? "business" : "individual",
    contact_persons: [{ first_name: firstName, last_name: lastName, is_primary_contact: true, ...email ? { email } : {}, ...phone ? { phone, mobile: phone } : {} }],
    ...customer.billingAddress?.trim() ? { billing_address: { address: customer.billingAddress.trim().slice(0, 350), country: config.domain === "IN" ? "India" : void 0 } } : {},
    ...config.domain === "IN" ? { gst_treatment: gstin ? "business_gst" : "consumer", ...gstin ? { gst_no: gstin } : {} } : {}
  } });
  if (!result.contact?.contact_id) throw Error("Accounting contact creation awaits reconciliation");
  const verified = await lookupSettlementContact(config, customer);
  if (!verified || verified.contactId !== result.contact.contact_id) throw Error("Created contact awaits reconciliation");
  return verified;
}
async function settleBooksInvoice(config, input, ledger) {
  const ref = input.referenceNumber, amount = input.paidAmount;
  if (!input.paymentId || !amount || !Number.isFinite(amount) || amount <= 0 || !/^[A-Za-z0-9_-]{6,64}$/.test(ref)) throw Error("Missing verified capture");
  if (!config.organizationId || config.domain !== "IN" || process.env.ASTRALINK_ENABLE_SANDBOX_BOOKS_WRITES !== "true" || process.env.ASTRALINK_SANDBOX_BOOKS_ORG_ID !== config.organizationId)
    throw Error("Accounting writes require explicit isolated organization approval");
  const contactLookup = () => lookupSettlementContact(config, input.customer);
  const contact = await ledger.effect(ref, "contact:" + config.organizationId, async () => await contactLookup() ?? createSettlementContact(config, input.customer), contactLookup);
  const validate = (invoice) => {
    if (!isValidZohoBooksInvoiceId(invoice.invoiceId) || !invoice.invoiceNumber || invoice.referenceNumber !== ref || invoice.total !== amount || invoice.currencyCode !== "INR" || invoice.customerId !== contact.contactId || !Number.isFinite(invoice.balance) || invoice.balance < 0 || invoice.balance > amount || !["draft", "sent", "paid", "overdue", "partially_paid", "viewed"].includes(invoice.status))
      throw Error("Accounting invoice differs from the verified order");
    return invoice;
  };
  const lookup = async () => {
    const result = await zohoBooksJsonRequest(config, "GET", "invoices", { query: { reference_number: ref } });
    const matches = result.invoices?.filter((row) => row.reference_number === ref) ?? [];
    if (!Array.isArray(result.invoices) || result.page_context?.has_more_page !== false || matches.length > 1 || result.invoices.length !== matches.length) throw Error("Ambiguous or incomplete invoice reference");
    return matches.length ? validate(await getZohoBooksInvoice(config, String(matches[0].invoice_id))) : null;
  };
  const draft = await ledger.effect(ref, "invoice:" + config.organizationId, async () => {
    const existing = await lookup();
    if (existing) return existing;
    const created = await createZohoBooksInvoice(config, { ...input, markSent: false, markPaid: false }, contact);
    return validate(await getZohoBooksInvoice(config, created.invoiceId));
  }, lookup);
  const read = () => getZohoBooksInvoice(config, draft.invoiceId);
  validate(await read());
  const sent = async () => {
    const invoice = validate(await read());
    return ["sent", "paid", "overdue", "partially_paid", "viewed"].includes(invoice.status) ? invoice : null;
  };
  await ledger.effect(ref, "send:" + draft.invoiceId, async () => {
    if (!await sent()) await zohoBooksJsonRequest(config, "POST", "invoices/" + encodeURIComponent(draft.invoiceId) + "/status/sent");
    const invoice = await sent();
    if (!invoice) throw Error("Invoice status requires reconciliation");
    return invoice;
  }, sent);
  const receipt = async () => {
    const invoice = validate(await read());
    const payments = await zohoBooksJsonRequest(config, "GET", "invoices/" + encodeURIComponent(draft.invoiceId) + "/payments");
    if (!Array.isArray(payments.payments) || payments.page_context?.has_more_page === true) throw Error("Incomplete accounting receipt lookup");
    const references = payments.payments.filter((p) => p.reference_number === input.paymentId);
    const matches = references.filter((p) => Number(p.amount) === amount);
    if (references.length !== matches.length || matches.length > 1 || payments.payments.length !== matches.length) throw Error("Conflicting accounting receipts require reconciliation");
    return invoice.balance === 0 && matches.length === 1 ? invoice : null;
  };
  return ledger.effect(ref, "payment:" + draft.invoiceId, async () => {
    const prior = await receipt();
    if (prior) return prior;
    const latest = validate(await read());
    if (latest.balance !== amount) throw Error("Unexpected outstanding invoice balance");
    await zohoBooksJsonRequest(config, "POST", "customerpayments", { body: {
      customer_id: latest.customerId,
      payment_mode: mapPaymentMode(input.paymentMode),
      amount,
      date: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
      reference_number: input.paymentId,
      invoices: [{ invoice_id: draft.invoiceId, amount_applied: amount }]
    } });
    const confirmed = await receipt();
    if (!confirmed) throw Error("Receipt awaits reconciliation");
    return confirmed;
  }, receipt);
}

// server/zoho-books/config.ts
var DOMAIN_ENDPOINTS = {
  IN: {
    apiBaseUrl: "https://www.zohoapis.in/books/v3",
    accountsBaseUrl: "https://accounts.zoho.in"
  },
  US: {
    apiBaseUrl: "https://www.zohoapis.com/books/v3",
    accountsBaseUrl: "https://accounts.zoho.com"
  },
  EU: {
    apiBaseUrl: "https://www.zohoapis.eu/books/v3",
    accountsBaseUrl: "https://accounts.zoho.eu"
  },
  AU: {
    apiBaseUrl: "https://www.zohoapis.com.au/books/v3",
    accountsBaseUrl: "https://accounts.zoho.com.au"
  },
  JP: {
    apiBaseUrl: "https://www.zohoapis.jp/books/v3",
    accountsBaseUrl: "https://accounts.zoho.jp"
  },
  CA: {
    apiBaseUrl: "https://www.zohoapis.ca/books/v3",
    accountsBaseUrl: "https://accounts.zohocloud.ca"
  },
  SA: {
    apiBaseUrl: "https://www.zohoapis.sa/books/v3",
    accountsBaseUrl: "https://accounts.zoho.sa"
  },
  UK: {
    apiBaseUrl: "https://www.zohoapis.uk/books/v3",
    accountsBaseUrl: "https://accounts.zoho.uk"
  }
};
function cleanEnv(value) {
  return (value ?? "").trim();
}
function normalizeZohoBooksDomain(raw) {
  const upper = cleanEnv(raw).toUpperCase();
  if (upper === "COM" || upper === "US") return "US";
  if (upper === "EU" || upper === "AU" || upper === "JP" || upper === "CA" || upper === "SA" || upper === "UK") {
    return upper;
  }
  return "IN";
}
function loadZohoBooksConfig(env = process.env) {
  const domain = normalizeZohoBooksDomain(env.ZOHO_BOOKS_DOMAIN);
  const endpoints = DOMAIN_ENDPOINTS[domain];
  return {
    organizationId: cleanEnv(env.ZOHO_BOOKS_ORG_ID),
    clientId: cleanEnv(env.ZOHO_BOOKS_CLIENT_ID),
    clientSecret: cleanEnv(env.ZOHO_BOOKS_CLIENT_SECRET),
    refreshToken: cleanEnv(env.ZOHO_BOOKS_REFRESH_TOKEN),
    staticAccessToken: cleanEnv(env.ZOHO_BOOKS_ACCESS_TOKEN),
    domain,
    apiBaseUrl: endpoints.apiBaseUrl,
    accountsBaseUrl: endpoints.accountsBaseUrl,
    gstTaxId: cleanEnv(env.ZOHO_BOOKS_GST_TAX_ID),
    bookTaxId: cleanEnv(env.ZOHO_BOOKS_BOOK_TAX_ID)
  };
}
function evaluateZohoBooksConfig(config) {
  const hasOAuthRefreshFlow = Boolean(
    config.clientId && config.clientSecret && config.refreshToken
  );
  const hasStaticAccessToken = Boolean(config.staticAccessToken);
  const missingVars = [];
  if (!config.organizationId) {
    missingVars.push("ZOHO_BOOKS_ORG_ID");
  }
  if (!hasOAuthRefreshFlow && !hasStaticAccessToken) {
    if (!config.clientId) missingVars.push("ZOHO_BOOKS_CLIENT_ID");
    if (!config.clientSecret) missingVars.push("ZOHO_BOOKS_CLIENT_SECRET");
    if (!config.refreshToken) missingVars.push("ZOHO_BOOKS_REFRESH_TOKEN");
  }
  return {
    configured: Boolean(config.organizationId) && (hasOAuthRefreshFlow || hasStaticAccessToken),
    hasOAuthRefreshFlow,
    hasStaticAccessToken,
    missingVars
  };
}

// server/zoho-payments/client.ts
import crypto2 from "node:crypto";
var ZohoPaymentsApiError = class extends Error {
  constructor(message, statusCode = 502, zohoCode) {
    super(message);
    this.name = "ZohoPaymentsApiError";
    this.statusCode = statusCode;
    this.zohoCode = zohoCode;
  }
};
var cachedToken = null;
var cachedTokenKey = "";
function getTokenCacheKey(config) {
  return `${config.oauthTokenUrl}:${config.clientId}:${config.refreshToken.slice(-8)}`;
}
async function refreshAccessToken(config) {
  if (!config.clientId || !config.clientSecret || !config.refreshToken) {
    if (config.staticAccessToken) {
      return config.staticAccessToken;
    }
    throw new ZohoPaymentsApiError(
      "Zoho Payments OAuth credentials are not configured on the server.",
      503
    );
  }
  const formBody = new URLSearchParams({
    refresh_token: config.refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: "refresh_token"
  });
  const response = await fetch(config.oauthTokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: formBody.toString()
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.access_token) {
    throw new ZohoPaymentsApiError(
      payload?.error ? `Zoho OAuth token refresh failed (${payload.error}).` : "Zoho OAuth token refresh failed.",
      502
    );
  }
  const expiresInSec = typeof payload.expires_in === "number" && payload.expires_in > 120 ? payload.expires_in : 3600;
  cachedToken = {
    accessToken: payload.access_token,
    expiresAtMs: Date.now() + (expiresInSec - 90) * 1e3
  };
  cachedTokenKey = getTokenCacheKey(config);
  return payload.access_token;
}
async function getAccessToken(config, forceRefresh = false) {
  const key3 = getTokenCacheKey(config);
  if (!forceRefresh && cachedToken && cachedTokenKey === key3 && Date.now() < cachedToken.expiresAtMs) {
    return cachedToken.accessToken;
  }
  if (config.clientId && config.clientSecret && config.refreshToken) {
    return refreshAccessToken(config);
  }
  if (config.staticAccessToken) {
    return config.staticAccessToken;
  }
  throw new ZohoPaymentsApiError(
    "Zoho Payments OAuth access token is not configured on the server.",
    503
  );
}
async function zohoApiRequest(config, method, endpointPath, body, allowRetryOn401 = true) {
  const token = await getAccessToken(config, !allowRetryOn401);
  const url = `${config.apiBaseUrl}${endpointPath}?account_id=${encodeURIComponent(config.accountId)}`;
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    ...body ? { body: JSON.stringify(body) } : {}
  });
  if (response.status === 401 && allowRetryOn401 && config.clientId && config.clientSecret && config.refreshToken) {
    cachedToken = null;
    return zohoApiRequest(config, method, endpointPath, body, false);
  }
  const parsed = await response.json().catch(() => null);
  if (!response.ok || !parsed || typeof parsed.code === "number" && parsed.code !== 0) {
    throw new ZohoPaymentsApiError(
      parsed?.message || `Zoho Payments API error (HTTP ${response.status}).`,
      response.status >= 400 && response.status < 500 ? 400 : 502,
      parsed?.code
    );
  }
  return parsed;
}
async function createZohoPaymentSession(config, input) {
  const sanitizedMeta = (input.metaData || []).slice(0, 5).map((entry) => ({
    key: entry.key.trim().slice(0, 20),
    value: entry.value.trim().slice(0, 500)
  })).filter((entry) => entry.key.length > 0 && entry.value.length > 0);
  const payload = {
    amount: Number(input.amount.toFixed(2)),
    currency: input.currency,
    description: input.description.slice(0, 500),
    reference_number: input.referenceNumber.slice(0, 50),
    expires_in: 900,
    ...input.invoiceNumber ? { invoice_number: input.invoiceNumber.slice(0, 50) } : {},
    ...sanitizedMeta.length > 0 ? { meta_data: sanitizedMeta } : {}
  };
  const data = await zohoApiRequest(config, "POST", "/paymentsessions", payload);
  const session = data.payments_session;
  if (!session?.payments_session_id) {
    throw new ZohoPaymentsApiError("Zoho Payments did not return a payments_session_id.", 502);
  }
  return {
    paymentsSessionId: session.payments_session_id,
    status: session.status || "",
    amount: Number(session.amount ?? NaN),
    currency: session.currency || "",
    expiresIn: session.expires_in
  };
}
async function retrieveZohoPayment(config, paymentId) {
  const safeId = encodeURIComponent(paymentId.trim());
  const data = await zohoApiRequest(config, "GET", `/payments/${safeId}`);
  const payment = data.payment;
  if (!payment?.payment_id) {
    throw new ZohoPaymentsApiError("Zoho Payments could not retrieve payment details.", 502);
  }
  return {
    paymentId: payment.payment_id,
    paymentsSessionId: payment.payments_session_id || "",
    status: payment.status || "",
    amount: String(payment.amount ?? ""),
    currency: payment.currency || "",
    referenceNumber: payment.reference_number,
    paymentMethodType: payment.payment_method?.type,
    date: payment.date
  };
}
function timingSafeHexCompare(receivedHex, expectedHex) {
  const cleanReceived = receivedHex.trim().toLowerCase();
  const cleanExpected = expectedHex.trim().toLowerCase();
  if (!cleanReceived || cleanReceived.length !== cleanExpected.length) {
    return false;
  }
  const receivedBuf = Buffer.from(cleanReceived, "utf8");
  const expectedBuf = Buffer.from(cleanExpected, "utf8");
  if (receivedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto2.timingSafeEqual(receivedBuf, expectedBuf);
}
function verifyZohoWidgetSignature(paymentId, paymentsSessionId, signature, signingKey) {
  if (!paymentId || !paymentsSessionId || !signature || !signingKey) {
    return false;
  }
  const expected = crypto2.createHmac("sha256", signingKey).update(`${paymentId}|${paymentsSessionId}`).digest("hex");
  return timingSafeHexCompare(signature, expected);
}
function verifyZohoWebhookSignature(signatureHeader, rawPayload, signingKey) {
  if (!signatureHeader || !rawPayload || !signingKey) {
    return false;
  }
  const parts = {};
  for (const segment of signatureHeader.split(",")) {
    const eqIndex = segment.indexOf("=");
    if (eqIndex <= 0) continue;
    const key3 = segment.slice(0, eqIndex).trim();
    const value = segment.slice(eqIndex + 1).trim();
    if (key3 && value) parts[key3] = value;
  }
  const timestamp = parts.t;
  const receivedSignature = parts.v;
  if (!timestamp || !receivedSignature) {
    return false;
  }
  const expected = crypto2.createHmac("sha256", signingKey).update(`${timestamp}.${rawPayload}`).digest("hex");
  return timingSafeHexCompare(receivedSignature, expected);
}

// server/zoho-payments/reconciliation.ts
function createInitialDownstreamSyncState() {
  return {
    medusaOrder: { status: "not_started", attempts: 0 },
    zohoBooksInvoice: { status: "not_started", attempts: 0 },
    ppmsOnboarding: { status: "not_started", attempts: 0 }
  };
}
function isPpmsOnboardingConfiguredEnv() {
  const url = normalizeTrustedAgreementVerifyUrl(process.env.PPMS_ONBOARDING_WEBHOOK_URL);
  const token = (process.env.PPMS_ONBOARDING_SERVICE_TOKEN || "").trim();
  return Boolean(url && token);
}
async function dispatchPpmsOnboardingHttp(order) {
  const baseUrl = normalizeTrustedAgreementVerifyUrl(process.env.PPMS_ONBOARDING_WEBHOOK_URL);
  const token = (process.env.PPMS_ONBOARDING_SERVICE_TOKEN || "").trim();
  if (!baseUrl || !token) {
    throw new Error("PPMS onboarding webhook service is not configured.");
  }
  const response = await fetch(baseUrl, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      "Idempotency-Key": `ppms-onboard-${order.orderId}`
    },
    body: JSON.stringify({
      orderId: order.orderId,
      intentRef: order.intentRef,
      agreementId: order.agreementId,
      ownerUid: order.userId,
      planId: order.planId,
      planName: order.planName,
      bookTitle: order.bookTitle,
      authorName: order.customerName,
      authorEmail: order.customerEmail,
      paymentId: order.paymentId,
      medusaOrderId: order.medusaOrderId,
      zohoBooksInvoiceId: order.zohoBooksInvoiceId,
      paidAmount: order.totalAmount,
      currency: order.currency,
      paidAt: order.paidAt
    }),
    signal: AbortSignal.timeout(8e3)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      payload?.error || `PPMS onboarding handoff failed (HTTP ${response.status}).`
    );
  }
  if (!payload || typeof payload.onboardingId !== "string" || !/^[A-Za-z0-9_-]{4,128}$/.test(payload.onboardingId) || payload.orderId !== order.orderId || !order.userId || payload.ownerUid !== order.userId || !order.agreementId || payload.agreementId !== order.agreementId || payload.status !== "onboarded") {
    throw Error("PPMS onboarding acknowledgement requires reconciliation");
  }
  return { onboardingId: payload.onboardingId, status: payload.status };
}
function reconcileProviderPaymentStatus(order, provider) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const normalizedStatus = String(provider.status || "").trim().toLowerCase();
  if (provider.paymentsSessionId && provider.paymentsSessionId !== order.paymentsSessionId) {
    return {
      ok: false,
      code: "RECONCILIATION_MISMATCH",
      statusCode: 409,
      message: "Provider payment session does not match this checkout order."
    };
  }
  if (normalizedStatus === "refunded") {
    order.status = "refunded";
    order.updatedAt = now;
    return {
      ok: true,
      code: "PAYMENT_REFUNDED",
      statusCode: 200,
      message: "Order payment has been recorded as refunded."
    };
  }
  if (normalizedStatus === "succeeded" || normalizedStatus === "paid" || normalizedStatus === "captured") {
    const capturedAmount = Number(provider.amount);
    const capturedCurrency = String(provider.currency || "INR").trim().toUpperCase();
    const amountMatches = Number.isFinite(capturedAmount) && Math.abs(capturedAmount - order.totalAmount) < 0.01;
    const currencyMatches = capturedCurrency === order.currency.toUpperCase();
    if (!amountMatches || !currencyMatches) {
      order.lastFailureReason = `Provider capture (${capturedCurrency} ${provider.amount ?? "unknown"}) did not match order total (${order.currency} ${order.totalAmount.toFixed(2)}).`;
      order.updatedAt = now;
      return {
        ok: false,
        code: "RECONCILIATION_MISMATCH",
        statusCode: 409,
        message: order.lastFailureReason
      };
    }
    order.status = "paid";
    order.paymentId = provider.paymentId || order.paymentId;
    order.paymentMethodType = provider.paymentMethodType || order.paymentMethodType || "online";
    order.capturedAmount = capturedAmount;
    order.capturedCurrency = capturedCurrency;
    order.lastFailureReason = void 0;
    order.paidAt = order.paidAt || now;
    order.updatedAt = now;
    return {
      ok: true,
      code: "PAYMENT_VERIFIED",
      statusCode: 200,
      message: "Payment verified and reconciled with Zoho Payments."
    };
  }
  if (order.status === "paid") {
    return {
      ok: true,
      code: "PAYMENT_VERIFIED",
      statusCode: 200,
      message: "Order payment is already verified."
    };
  }
  if (normalizedStatus === "pending" || normalizedStatus === "processing" || normalizedStatus === "authorized" || normalizedStatus === "initiated") {
    order.status = "pending";
    order.paymentId = provider.paymentId || order.paymentId;
    order.updatedAt = now;
    return {
      ok: false,
      code: "PAYMENT_PENDING",
      statusCode: 202,
      message: "Payment is still pending confirmation from the provider. Please refresh status before retrying payment."
    };
  }
  if (normalizedStatus === "cancelled" || normalizedStatus === "canceled") {
    order.status = "cancelled";
    order.lastFailureReason = "Payment attempt was cancelled before completion.";
    order.updatedAt = now;
    return {
      ok: false,
      code: "PAYMENT_CANCELLED",
      statusCode: 409,
      message: order.lastFailureReason
    };
  }
  if (normalizedStatus === "expired") {
    order.status = "expired";
    order.lastFailureReason = "Payment session expired before confirmation.";
    order.updatedAt = now;
    return {
      ok: false,
      code: "PAYMENT_EXPIRED",
      statusCode: 409,
      message: order.lastFailureReason
    };
  }
  order.status = "failed";
  order.paymentId = provider.paymentId || order.paymentId;
  order.lastFailureReason = `Payment was not completed (provider status: ${normalizedStatus || "failed"}).`;
  order.updatedAt = now;
  return {
    ok: false,
    code: "PAYMENT_FAILED",
    statusCode: 400,
    message: order.lastFailureReason
  };
}
var PaymentOrderStore = class _PaymentOrderStore {
  constructor() {
    this.ordersById = /* @__PURE__ */ new Map();
    this.orderIdBySessionId = /* @__PURE__ */ new Map();
    this.orderIdByIdempotencyKey = /* @__PURE__ */ new Map();
    this.paidOrderIdByIntentRef = /* @__PURE__ */ new Map();
    this.paidOrderIdByMedusaCartId = /* @__PURE__ */ new Map();
    this.processedWebhookEvents = /* @__PURE__ */ new Set();
    this.inFlightSyncByOrderId = /* @__PURE__ */ new Map();
  }
  clear() {
    this.ordersById.clear();
    this.orderIdBySessionId.clear();
    this.orderIdByIdempotencyKey.clear();
    this.paidOrderIdByIntentRef.clear();
    this.paidOrderIdByMedusaCartId.clear();
    this.processedWebhookEvents.clear();
    this.inFlightSyncByOrderId.clear();
  }
  rememberOrder(order) {
    if (!order.downstreamSync) {
      order.downstreamSync = createInitialDownstreamSyncState();
    }
    if (this.ordersById.size >= 500 && !this.ordersById.has(order.orderId)) {
      const oldestKey = this.ordersById.keys().next().value;
      if (oldestKey) this.ordersById.delete(oldestKey);
    }
    this.ordersById.set(order.orderId, order);
    if (order.paymentsSessionId) {
      this.orderIdBySessionId.set(order.paymentsSessionId, order.orderId);
    }
    if (order.userId && order.idempotencyKey) {
      this.orderIdByIdempotencyKey.set(`${order.userId}:${order.idempotencyKey}`, order.orderId);
    }
    if (order.status === "paid") {
      if (order.intentRef) {
        this.paidOrderIdByIntentRef.set(order.intentRef, order.orderId);
      }
      if (order.medusaCartId) {
        this.paidOrderIdByMedusaCartId.set(order.medusaCartId, order.orderId);
      }
    }
  }
  persistOrderBestEffort(db, order) {
    if (!db) return;
    void db.collection("plan_payment_orders").doc(order.orderId).set(order, { merge: true }).catch((err) => {
      const code = err?.code;
      if (code !== 7 && code !== "permission-denied") {
        console.warn(
          "[zoho-payments] Could not mirror order to Firestore:",
          err?.message || err
        );
      }
    });
  }
  async loadOrder(db, orderId) {
    if (db) return (await db.collection("plan_payment_orders").doc(orderId).get()).data() ?? null;
    const inMemory = this.ordersById.get(orderId);
    if (inMemory) return inMemory;
    return null;
  }
  getOrderIdBySessionId(sessionId) {
    return this.orderIdBySessionId.get(sessionId);
  }
  getPaidOrderByIntentRef(intentRef) {
    const orderId = this.paidOrderIdByIntentRef.get(intentRef);
    return orderId ? this.ordersById.get(orderId) ?? null : null;
  }
  getPaidOrderByMedusaCartId(cartId) {
    const orderId = this.paidOrderIdByMedusaCartId.get(cartId);
    return orderId ? this.ordersById.get(orderId) ?? null : null;
  }
  getOrderByIdSync(orderId) {
    return this.ordersById.get(orderId) ?? null;
  }
  /**
   * Returns only orders explicitly owned by the authenticated `ownerUid`,
   * sorted newest-first. Never returns unowned orders or records belonging to
   * another user.
   */
  async listOrdersForOwner(db, ownerUid, limitCount = 50) {
    const cleanUid = ownerUid.trim();
    if (!cleanUid) return [];
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limitCount)));
    const merged = /* @__PURE__ */ new Map();
    const records = db ? (await db.collection("plan_payment_orders").where("userId", "==", cleanUid).orderBy("createdAt", "desc").limit(safeLimit).get()).docs.map((doc) => doc.data()) : this.ordersById.values();
    for (const order of records) if (order.userId === cleanUid) merged.set(order.orderId, order);
    return Array.from(merged.values()).sort((a, b) => {
      const aTime = Date.parse(a.paidAt || a.updatedAt || a.createdAt || "") || 0;
      const bTime = Date.parse(b.paidAt || b.updatedAt || b.createdAt || "") || 0;
      return bTime - aTime;
    }).slice(0, safeLimit);
  }
  checkIdempotency(ownerUid, idempotencyKey, scope) {
    if (!ownerUid || !idempotencyKey) return { kind: "none" };
    const existingId = this.orderIdByIdempotencyKey.get(`${ownerUid}:${idempotencyKey}`);
    if (!existingId) return { kind: "none" };
    const existing = this.ordersById.get(existingId);
    if (!existing) return { kind: "none" };
    const sameIntent = !scope.intentRef || existing.intentRef === scope.intentRef;
    const samePlan = existing.planId.toLowerCase() === scope.planId.toLowerCase();
    const sameCart = !scope.medusaCartId || existing.medusaCartId === scope.medusaCartId;
    if (!sameIntent || !samePlan || !sameCart) {
      return {
        kind: "conflict",
        message: "This Idempotency-Key was already used for a different publishing plan or purchase intent."
      };
    }
    if (existing.status === "cancelled" || existing.status === "expired" || existing.status === "failed") {
      return {
        kind: "conflict",
        message: `The previous checkout attempt (${existing.status}) cannot be replayed. Start a fresh checkout attempt.`
      };
    }
    return { kind: "replay", order: existing };
  }
  isWebhookEventProcessed(eventId) {
    return Boolean(eventId && this.processedWebhookEvents.has(eventId));
  }
  markWebhookEventProcessed(eventId) {
    if (!eventId) return;
    if (this.processedWebhookEvents.size >= 2e3) {
      const oldest = this.processedWebhookEvents.values().next().value;
      if (oldest) this.processedWebhookEvents.delete(oldest);
    }
    this.processedWebhookEvents.add(eventId);
  }
  /**
   * Coordinates Medusa order completion, Zoho Books invoicing, and PPMS
   * onboarding EXACTLY ONCE for a verified paid order. Concurrent invocations
   * coalesce on the same promise, and completed steps are never re-executed.
   */
  async runExactlyOnceDownstreamSync(order, db, adapters = {}, settlement) {
    if (db) return new PaymentLedger(db).sync(order.orderId, (saved) => {
      const complete = async (cartId, input) => {
        const issue = async (action) => {
          const checked = await new DurableIntentStore(db).assertPayableGate({ callerUid: saved.userId ?? null, intentRef: saved.intentRef, agreementId: saved.agreementId, medusaCartId: cartId });
          if (!checked.gate.allowed || checked.record?.termsHash !== saved.termsHash) throw Error("Agreement revalidation required");
          const token = randomBytes(32).toString("hex");
          await db.collection("plan_checkout_grants").doc(token).create({ action, cartId, intentRef: saved.intentRef, orderId: saved.orderId, expiresAt: Date.now() + 9e4, consumed: false });
          return token;
        };
        return completeMedusaPlanCart(loadMedusaStoreConfig(), cartId, { ...input, issue });
      };
      const ledger = new PaymentLedger(db);
      return new _PaymentOrderStore().runExactlyOnceDownstreamSync(saved, void 0, {
        ...adapters,
        completeMedusaCart: (cart, input) => ledger.effect(saved.orderId, "medusa", () => (adapters.completeMedusaCart ?? complete)(cart, input)),
        dispatchPpmsOnboarding: (ord) => ledger.effect(ord.orderId, "onboarding", () => (adapters.dispatchPpmsOnboarding ?? dispatchPpmsOnboardingHttp)(ord)),
        ...adapters.createZohoBooksInvoice ? { createZohoBooksInvoice: (ord) => ledger.effect(ord.orderId, "invoice-adapter", () => adapters.createZohoBooksInvoice(ord)) } : {}
      }, ledger);
    });
    if (order.status !== "paid") {
      return order;
    }
    const existingPromise = this.inFlightSyncByOrderId.get(order.orderId);
    if (existingPromise) {
      return existingPromise;
    }
    const runPromise = (async () => {
      if (!order.downstreamSync) {
        order.downstreamSync = createInitialDownstreamSyncState();
      }
      const now = () => (/* @__PURE__ */ new Date()).toISOString();
      if (order.downstreamSync.medusaOrder.status !== "synced") {
        const medusaConfig = loadMedusaStoreConfig();
        const medusaReady = adapters.isMedusaConfigured ? adapters.isMedusaConfigured() : evaluateMedusaStoreConfig(medusaConfig).configured;
        if (!order.medusaCartId || !medusaReady) {
          order.downstreamSync.medusaOrder = {
            ...order.downstreamSync.medusaOrder,
            status: "unconfigured",
            lastError: order.medusaCartId ? "Medusa commerce backend is not configured." : "No Medusa cart linked to this order.",
            updatedAt: now()
          };
        } else {
          order.downstreamSync.medusaOrder.attempts += 1;
          try {
            const completeFn = adapters.completeMedusaCart ?? ((cartId, input) => completeMedusaPlanCart(medusaConfig, cartId, input));
            const medusaOrder = await completeFn(order.medusaCartId, {
              email: order.customerEmail,
              metadata: {
                zoho_order_id: order.orderId,
                zoho_payment_id: order.paymentId || "",
                intent_ref: order.intentRef || "",
                agreement_id: order.agreementId || "",
                payment_gateway: "zoho_payments",
                payment_status: "paid",
                application_id: order.applicationId,
                book_title: order.bookTitle,
                author_name: order.customerName,
                author_phone: order.customerPhone
              }
            });
            order.medusaOrderId = medusaOrder.orderId;
            order.medusaDisplayId = medusaOrder.displayId;
            order.downstreamSync.medusaOrder = {
              status: "synced",
              attempts: order.downstreamSync.medusaOrder.attempts,
              externalId: medusaOrder.orderId,
              reference: typeof medusaOrder.displayId === "number" ? `#${medusaOrder.displayId}` : medusaOrder.orderId,
              updatedAt: now()
            };
          } catch (err) {
            order.downstreamSync.medusaOrder = {
              ...order.downstreamSync.medusaOrder,
              status: "failed",
              lastError: err instanceof Error ? err.message : "Medusa order finalization failed.",
              updatedAt: now()
            };
          }
        }
      }
      if (order.downstreamSync.zohoBooksInvoice.status !== "synced") {
        const booksConfig = loadZohoBooksConfig();
        const booksReady = adapters.isZohoBooksConfigured ? adapters.isZohoBooksConfigured() : evaluateZohoBooksConfig(booksConfig).configured;
        if (!booksReady) {
          order.downstreamSync.zohoBooksInvoice = {
            ...order.downstreamSync.zohoBooksInvoice,
            status: "unconfigured",
            lastError: "Zoho Books invoicing service is not configured yet.",
            updatedAt: now()
          };
        } else {
          order.downstreamSync.zohoBooksInvoice.attempts += 1;
          try {
            const createInvoiceFn = adapters.createZohoBooksInvoice ?? (async (ord) => {
              const qty = Math.max(1, ord.quantity ?? 1);
              const unitRate = Number((ord.baseAmount / qty).toFixed(2));
              const taxId = ord.orderType === "book" && ord.edition === "paperback" ? booksConfig.bookTaxId : booksConfig.gstTaxId;
              const writeInvoice = settlement ? (config, input) => settleBooksInvoice(config, input, settlement) : createZohoBooksInvoice;
              return writeInvoice(booksConfig, {
                referenceNumber: ord.orderId,
                customer: {
                  name: ord.customerName,
                  email: ord.customerEmail || void 0,
                  phone: ord.customerPhone || void 0,
                  billingAddress: ord.billingAddress,
                  gstin: ord.gstin
                },
                lineItems: [
                  {
                    name: ord.orderType === "book" ? ord.planName : `Astralink ${ord.planName} Publishing Plan`,
                    description: ord.orderType === "book" ? ord.planSubtitle : `${ord.planSubtitle} | Manuscript: ${ord.bookTitle}`,
                    rate: unitRate,
                    quantity: qty,
                    hsnOrSac: ord.hsnOrSac || "998912",
                    taxId: taxId || void 0
                  }
                ],
                discountAmount: ord.discountAmount,
                notes: `Order Ref: ${ord.orderId} | Payment ID: ${ord.paymentId || "verified"} | Agreement: ${ord.agreementId || "verified"}`,
                markSent: true,
                markPaid: true,
                paymentId: ord.paymentId,
                paymentMode: ord.paymentMethodType,
                paidAmount: ord.totalAmount
              });
            });
            const booksInvoice = await createInvoiceFn(order);
            order.zohoBooksInvoiceId = booksInvoice.invoiceId;
            order.zohoBooksInvoiceNumber = booksInvoice.invoiceNumber;
            order.zohoBooksInvoiceUrl = booksInvoice.invoiceUrl;
            order.zohoBooksCustomerId = booksInvoice.customerId;
            order.zohoBooksStatus = booksInvoice.status;
            order.downstreamSync.zohoBooksInvoice = {
              status: "synced",
              attempts: order.downstreamSync.zohoBooksInvoice.attempts,
              externalId: booksInvoice.invoiceId,
              reference: booksInvoice.invoiceNumber,
              url: booksInvoice.invoiceUrl,
              updatedAt: now()
            };
          } catch (err) {
            order.downstreamSync.zohoBooksInvoice = {
              ...order.downstreamSync.zohoBooksInvoice,
              status: "failed",
              lastError: err instanceof Error ? err.message : "Zoho Books invoice sync failed.",
              updatedAt: now()
            };
          }
        }
      }
      if (order.orderType === "plan" && order.downstreamSync.ppmsOnboarding.status !== "synced") {
        const ppmsReady = adapters.isPpmsOnboardingConfigured ? adapters.isPpmsOnboardingConfigured() : isPpmsOnboardingConfiguredEnv();
        if (!ppmsReady) {
          order.downstreamSync.ppmsOnboarding = {
            ...order.downstreamSync.ppmsOnboarding,
            status: "unconfigured",
            lastError: "PPMS onboarding handoff endpoint is not configured yet.",
            updatedAt: now()
          };
        } else {
          order.downstreamSync.ppmsOnboarding.attempts += 1;
          try {
            const dispatchFn = adapters.dispatchPpmsOnboarding ?? dispatchPpmsOnboardingHttp;
            const ppmsRes = await dispatchFn(order);
            order.ppmsOnboardingId = ppmsRes.onboardingId;
            order.downstreamSync.ppmsOnboarding = {
              status: "synced",
              attempts: order.downstreamSync.ppmsOnboarding.attempts,
              externalId: ppmsRes.onboardingId,
              reference: ppmsRes.status,
              updatedAt: now()
            };
          } catch (err) {
            order.downstreamSync.ppmsOnboarding = {
              ...order.downstreamSync.ppmsOnboarding,
              status: "failed",
              lastError: err instanceof Error ? err.message : "PPMS onboarding handoff failed.",
              updatedAt: now()
            };
          }
        }
      }
      order.updatedAt = now();
      this.rememberOrder(order);
      this.persistOrderBestEffort(db, order);
      return order;
    })();
    this.inFlightSyncByOrderId.set(order.orderId, runPromise);
    try {
      return await runPromise;
    } finally {
      this.inFlightSyncByOrderId.delete(order.orderId);
    }
  }
};
var defaultPaymentOrderStore = new PaymentOrderStore();

// server/zoho-payments/ledger.ts
var key2 = (id2) => createHash3("sha256").update(id2).digest("hex");
var plain = (value) => JSON.parse(JSON.stringify(value));
function minorUnits(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const text2 = String(value).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text2)) return null;
  const [whole, fraction = ""] = text2.split(".");
  const units = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(units) && units > 0 ? units : null;
}
var allowedStatuses = /* @__PURE__ */ new Set(["paid", "captured", "succeeded", "refunded", "pending", "processing", "authorized", "initiated", "cancelled", "canceled", "expired", "failed"]);
var PaymentLedger = class {
  constructor(db) {
    this.db = db;
  }
  ref(collection, id2) {
    return this.db.collection(collection).doc(key2(id2));
  }
  order(id2) {
    return this.db.collection("plan_payment_orders").doc(id2);
  }
  async findSession(id2) {
    return (await this.ref("plan_payment_sessions", id2).get()).get("orderId");
  }
  async linkedOrder(intentRef) {
    const orderId = (await this.ref("plan_checkout_reservations", intentRef).get()).get("orderId");
    return orderId ? (await this.order(orderId).get()).data() : void 0;
  }
  async reserve(intent, draft, idempotencyKey) {
    const orderId = draft.orderId;
    if (!orderId || !idempotencyKey || draft.idempotencyKey !== idempotencyKey || draft.userId !== intent.ownerUid || draft.intentRef !== intent.intentRef || draft.termsHash !== intent.termsHash || draft.agreementId !== intent.agreementId || draft.medusaCartId !== intent.cart.cartId || draft.env !== "sandbox" || draft.orderType !== "plan" || draft.currency !== intent.cart.currencyCode.toUpperCase() || minorUnits(draft.totalAmount) === null || minorUnits(draft.totalAmount) !== minorUnits(intent.cart.total) || !draft.providerAccountId) return false;
    const ref = this.ref("plan_checkout_reservations", intent.intentRef);
    const idem = this.ref("plan_checkout_keys", JSON.stringify([intent.ownerUid, idempotencyKey]));
    return this.db.runTransaction(async (tx) => {
      const [reservation, usedKey, current] = await tx.getAll(ref, idem, this.ref("purchase_intents", intent.intentRef));
      const latest = current.data();
      if (!latest || latest.ownerUid !== intent.ownerUid || latest.termsHash !== intent.termsHash || latest.cart.cartId !== intent.cart.cartId || latest.revision !== intent.revision || !latest.agreementVerifiedAt || latest.revalidationRequired || latest.agreementStatus !== "executed") return false;
      if (reservation.exists || usedKey.exists) return false;
      const claim = { orderId, ownerUid: intent.ownerUid, intentRef: intent.intentRef, termsHash: intent.termsHash, idempotencyKey };
      tx.create(ref, { ...claim, state: "session_requested", draft: plain(draft), requestedAt: (/* @__PURE__ */ new Date()).toISOString() });
      tx.create(idem, claim);
      return true;
    });
  }
  async recordSession(intentRef, orderId, session, accountId) {
    return this.db.runTransaction(async (tx) => {
      const reservation = this.ref("plan_checkout_reservations", intentRef);
      const claim = await tx.get(reservation), draft = claim.get("draft");
      const sessionId = session.paymentsSessionId;
      if (claim.get("orderId") !== orderId || !draft || draft.providerAccountId !== accountId || !/^[A-Za-z0-9_-]{4,128}$/.test(sessionId) || !["created", "active", "pending"].includes(String(session.status).toLowerCase()) || session.currency !== draft.currency || minorUnits(session.amount) === null || minorUnits(session.amount) !== minorUnits(draft.totalAmount))
        throw Error("Payment session does not match the durable reservation");
      const orderRef = this.order(orderId), sessionRef = this.ref("plan_payment_sessions", sessionId);
      const [saved, binding] = await tx.getAll(orderRef, sessionRef);
      if (saved.exists) {
        if (saved.get("paymentsSessionId") === sessionId && binding.get("orderId") === orderId && claim.get("state") === "session_linked") return saved.data();
        throw Error("Existing payment session requires reconciliation");
      }
      if (binding.exists || claim.get("state") !== "session_requested") throw Error("Checkout session reservation conflict");
      const order = { ...draft, paymentsSessionId: sessionId, status: "session_created", updatedAt: (/* @__PURE__ */ new Date()).toISOString() };
      tx.create(sessionRef, { orderId: order.orderId });
      tx.create(orderRef, plain(order));
      tx.update(reservation, { state: "session_linked", paymentsSessionId: sessionId, linkedAt: (/* @__PURE__ */ new Date()).toISOString() });
      return order;
    });
  }
  // Read-only diagnostic for trusted server tooling; do not expose billing snapshots to clients.
  async sessionRecoveryState(intentRef) {
    const claim = await this.ref("plan_checkout_reservations", intentRef).get();
    if (!claim.exists) return null;
    return { orderId: claim.get("orderId"), state: claim.get("state") || "legacy_requires_review", requestedAt: claim.get("requestedAt") || null };
  }
  async apply(id2, evidence, env, eventId) {
    return this.db.runTransaction(async (tx) => {
      const ref = this.order(id2);
      const order = (await tx.get(ref)).data();
      if (!order || order.env !== env || !evidence.paymentsSessionId || order.paymentsSessionId !== evidence.paymentsSessionId)
        throw Error("Payment evidence does not match the saved session");
      const status = String(evidence.status || "").trim().toLowerCase();
      if (!allowedStatuses.has(status)) throw Error("Unknown payment evidence status");
      evidence = { ...evidence, status, currency: typeof evidence.currency === "string" ? evidence.currency.trim().toUpperCase() : void 0 };
      const event = eventId && this.ref("plan_payment_events", JSON.stringify([env, eventId]));
      if (event) {
        const previous2 = await tx.get(event);
        if (previous2.exists) {
          if (previous2.get("orderId") !== id2) throw Error("Conflicting provider event reference");
          return { order, duplicate: true, outcome: null };
        }
      }
      const capture = ["paid", "captured", "succeeded"].includes(evidence.status || "");
      const refund = evidence.status === "refunded";
      const paymentRef = evidence.paymentId && this.ref("plan_payment_bindings", JSON.stringify([env, evidence.paymentId]));
      const binding = paymentRef ? await tx.get(paymentRef) : null;
      if ((capture || refund) && (!paymentRef || binding?.exists && binding.get("orderId") !== id2)) throw Error("Payment binding mismatch");
      if (capture && (!evidence.paymentId || evidence.currency !== order.currency.toUpperCase() || minorUnits(evidence.amount) === null || minorUnits(evidence.amount) !== minorUnits(order.totalAmount)))
        throw Error("Capture amount or currency mismatch");
      if (order.status === "refunded" || order.status === "paid" && !refund && !capture) {
        if (event) tx.create(event, { orderId: id2, disposition: "superseded" });
        return { order, duplicate: true, outcome: null };
      }
      if (order.status === "paid" && capture && evidence.paymentId !== order.paymentId || refund && (order.status !== "paid" || evidence.paymentId !== order.paymentId || evidence.currency !== order.currency.toUpperCase() || minorUnits(evidence.amount) === null || minorUnits(evidence.amount) !== minorUnits(order.capturedAmount))) {
        if (event) tx.create(event, { orderId: id2, disposition: "manual_reconciliation", evidence: plain(evidence) });
        const caseId = JSON.stringify([env, id2, eventId || evidence.paymentId || "unidentified", status]);
        tx.set(this.ref("plan_accounting_reconciliation", caseId), {
          orderId: id2,
          env,
          kind: refund ? "refund_evidence_requires_review" : "conflicting_capture",
          state: "needs_reconciliation",
          paymentId: evidence.paymentId || null,
          providerEventId: eventId || null,
          amount: evidence.amount ?? null,
          currency: evidence.currency || null,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        }, { merge: true });
        return { order, duplicate: false, outcome: { ok: false, code: "RECONCILIATION_REQUIRED", statusCode: 409, message: "Payment requires reconciliation." } };
      }
      const previous = order.status;
      const outcome = reconcileProviderPaymentStatus(order, evidence);
      if (event) tx.create(event, { orderId: id2, code: outcome.code, evidence: plain(evidence) });
      tx.set(ref, plain(order));
      if (outcome.ok && capture && paymentRef) tx.set(paymentRef, { orderId: id2 });
      const reconciledStatus = order.status;
      if (previous !== reconciledStatus && (reconciledStatus === "paid" || reconciledStatus === "refunded")) {
        tx.create(this.ref("plan_payment_outbox", id2 + "-" + reconciledStatus), { orderId: id2, event: reconciledStatus, state: reconciledStatus === "refunded" ? "needs_reconciliation" : "pending" });
        if (reconciledStatus === "refunded") tx.set(this.ref("plan_accounting_reconciliation", JSON.stringify([env, id2, "full-refund"])), {
          orderId: id2,
          env,
          kind: "full_refund_accounting_review",
          state: "needs_reconciliation",
          paymentId: order.paymentId || null,
          providerEventId: eventId || null,
          amount: evidence.amount ?? null,
          currency: evidence.currency || null,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        }, { merge: true });
      }
      return { order, duplicate: false, outcome };
    });
  }
  async cancel(id2, uid) {
    return this.db.runTransaction(async (tx) => {
      const ref = this.order(id2);
      const order = (await tx.get(ref)).data();
      if (order.userId !== uid || ["paid", "refunded"].includes(order.status)) return null;
      order.status = "cancelled";
      order.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      tx.update(ref, { status: order.status, updatedAt: order.updatedAt });
      return order;
    });
  }
  async effect(orderId, step, perform, lookup) {
    const ref = this.ref("plan_settlement_steps", JSON.stringify([orderId, step]));
    const claim = await this.db.runTransaction(async (tx) => {
      const [saved, order] = await tx.getAll(ref, this.order(orderId));
      if (order.get("status") !== "paid") throw Error("Order is no longer payable");
      if (saved.exists) return { started: false, data: saved.data() };
      tx.create(ref, { orderId, step, state: "started", startedAt: (/* @__PURE__ */ new Date()).toISOString() });
      return { started: true, data: void 0 };
    });
    if (claim.data?.state === "completed") return claim.data.result;
    const result = claim.started ? await perform() : await lookup?.();
    if (result === void 0 || result === null) throw Error("External outcome requires reconciliation by reference");
    await ref.update({ state: "completed", result: plain(result), completedAt: (/* @__PURE__ */ new Date()).toISOString() });
    return result;
  }
  async sync(id2, perform) {
    const lease = randomUUID();
    const task = this.ref("plan_payment_outbox", id2 + "-paid");
    const ref = this.order(id2);
    const claimed = await this.db.runTransaction(async (tx) => {
      const [work, saved] = await tx.getAll(task, ref);
      const order = saved.data();
      if (order.status !== "paid" || !work.exists || work.get("state") === "complete" || work.get("state") === "processing" && work.get("leaseUntil") > Date.now()) return { order, acquired: false };
      tx.update(task, { state: "processing", lease, leaseUntil: Date.now() + 12e4, startedAt: (/* @__PURE__ */ new Date()).toISOString() });
      return { order, acquired: true };
    });
    if (!claimed.acquired) return claimed.order;
    const result = await perform(claimed.order);
    return this.db.runTransaction(async (tx) => {
      const [saved, work] = await tx.getAll(ref, task);
      const latest = saved.data();
      if (work.get("lease") !== lease) return latest;
      const updates = { downstreamSync: result.downstreamSync };
      for (const field of ["medusaOrderId", "medusaDisplayId", "zohoBooksInvoiceId", "zohoBooksInvoiceNumber", "zohoBooksInvoiceUrl", "zohoBooksCustomerId", "zohoBooksStatus", "ppmsOnboardingId"])
        if (result[field] !== void 0) updates[field] = result[field];
      const steps = Object.values(result.downstreamSync);
      const state = latest.status !== "paid" || steps.some((step) => step.status === "failed") ? "needs_reconciliation" : steps.every((step) => step.status === "synced") ? "complete" : "pending";
      tx.update(ref, plain(updates));
      tx.update(task, { state, updatedAt: (/* @__PURE__ */ new Date()).toISOString() });
      return Object.assign(latest, updates);
    });
  }
};

// server/zoho-payments/router.ts
import crypto3 from "node:crypto";
import express3 from "express";

// src/lib/bookstoreCatalog.ts
var PRINTED_BOOK_GST_RATE = 0;
var EBOOK_GST_RATE = 18;
var PRINTED_BOOK_HSN = "4901";
var EBOOK_SAC = "998912";
var ASTRALINK_BOOKSTORE_CATALOG = [
  {
    id: "book-alchemy-of-words",
    slug: "the-alchemy-of-words",
    title: "The Alchemy of Words",
    subtitle: "Craft, Voice & Literary Discipline for Contemporary Storytellers",
    author: "Aarav Sen",
    language: "English",
    genre: "Literary Non-Fiction",
    isbnPaperback: "978-93-94821-01-4",
    isbnEbook: "978-93-94821-02-1",
    pages: 268,
    paperbackPrice: 399,
    ebookPrice: 199,
    coverImage: "/assets/aistudio/Confident_Woman_Holding_The_Alchemy_of_Words_079dd840.png",
    accentColor: "#0A2A66",
    badge: "Flagship Edition",
    synopsis: "An editorial companion tracing how first-draft instincts transform into enduring literary prose, structured around real manuscript case studies from Indian writers.",
    highlights: [
      "268 pages on 80 GSM natural cream book stock",
      "Matte-laminated editorial paperback + Kindle/ePub edition",
      "Includes structural editing & revision checklists"
    ]
  },
  {
    id: "book-chhau-nacher-itibritto",
    slug: "chhau-nacher-itibritto",
    title: "\u099B\u09CC \u09A8\u09BE\u099A\u09C7\u09B0 \u0987\u09A4\u09BF\u09AC\u09C3\u09A4\u09CD\u09A4",
    subtitle: "Purulia Chhau: Masks, Rhythm & Living Folk Heritage",
    author: "Dr. Debashish Mahato",
    language: "Bengali",
    genre: "Cultural History",
    isbnPaperback: "978-93-94821-14-4",
    isbnEbook: "978-93-94821-15-1",
    pages: 312,
    paperbackPrice: 449,
    ebookPrice: 229,
    accentColor: "#8B3A1E",
    badge: "Heritage Press",
    synopsis: "A deeply researched Bengali monograph documenting Purulia Chhau artisans, traditional mask craftsmanship, percussive taal structures, and oral histories.",
    highlights: [
      "Typeset in crisp Bengali literary Unicode serif",
      "Archival illustrations and field notes from Purulia",
      "Registered Indian ISBN with worldwide eBook availability"
    ]
  },
  {
    id: "book-woh-jo-syllabus-mein-nahi-tha",
    slug: "woh-jo-syllabus-mein-nahi-tha",
    title: "\u0935\u0939 \u091C\u094B \u0938\u093F\u0932\u0947\u092C\u0938 \u092E\u0947\u0902 \u0928\u0939\u0940\u0902 \u0925\u093E",
    subtitle: "\u0936\u0939\u0930, \u0938\u092A\u0928\u0947 \u0914\u0930 \u092F\u0941\u0935\u093E \u092D\u093E\u0930\u0924 \u0915\u0940 \u0905\u0928\u0915\u0939\u0940 \u0915\u0939\u093E\u0928\u093F\u092F\u093E\u0901",
    author: "Meera Joshi",
    language: "Hindi",
    genre: "Hindi Fiction & Essays",
    isbnPaperback: "978-93-94821-22-9",
    isbnEbook: "978-93-94821-23-6",
    pages: 224,
    paperbackPrice: 325,
    ebookPrice: 149,
    accentColor: "#AD5528",
    badge: "Bestseller",
    synopsis: "\u0906\u0927\u0941\u0928\u093F\u0915 \u092D\u093E\u0930\u0924 \u0915\u0947 \u0915\u0949\u0932\u0947\u091C\u094B\u0902, \u0939\u0949\u0938\u094D\u091F\u0932\u094B\u0902 \u0914\u0930 \u092A\u0939\u0932\u0940 \u0928\u094C\u0915\u0930\u0940 \u0915\u0947 \u0905\u0928\u0941\u092D\u0935\u094B\u0902 \u092A\u0930 \u0906\u0927\u093E\u0930\u093F\u0924 \u092C\u093E\u0930\u0939 \u0938\u0902\u0935\u0947\u0926\u0928\u0936\u0940\u0932 \u0939\u093F\u0902\u0926\u0940 \u0915\u0939\u093E\u0928\u093F\u092F\u094B\u0902 \u0935 \u0938\u0902\u0938\u094D\u092E\u0930\u0923\u094B\u0902 \u0915\u093E \u0938\u0902\u0917\u094D\u0930\u0939\u0964",
    highlights: [
      "Devanagari book typography optimized for long-form reading",
      "Signature matte-finish Jaipur editorial print run",
      "Instant digital download for eBook buyers"
    ]
  },
  {
    id: "book-strategic-management-modern-business",
    slug: "strategic-management-for-modern-business",
    title: "Strategic Management for Modern Business",
    subtitle: "Frameworks, Unit Economics & Execution Playbooks for Emerging Markets",
    author: "Prof. Vikramaditya Kulkarni",
    language: "English",
    genre: "Business & Academic",
    isbnPaperback: "978-93-94821-31-1",
    isbnEbook: "978-93-94821-32-8",
    pages: 384,
    paperbackPrice: 549,
    ebookPrice: 279,
    accentColor: "#1B3B6F",
    badge: "Academic Press",
    synopsis: "Designed for MBA cohorts, founders, and operating leaders, combining Indian enterprise case studies with practical financial and operational models.",
    highlights: [
      "384 pages with structured diagrams and case tables",
      "Adopted across university management seminars",
      "GST-compliant invoice available for institutional orders"
    ]
  },
  {
    id: "book-jaipur-courtyards-monsoon-verse",
    slug: "jaipur-courtyards-and-monsoon-verse",
    title: "Jaipur Courtyards & Monsoon Verse",
    subtitle: "Bilingual Poetry in English and Hindi",
    author: "Raghavendra Rathore",
    language: "Bilingual",
    genre: "Poetry",
    isbnPaperback: "978-93-94821-40-3",
    isbnEbook: "978-93-94821-41-0",
    pages: 156,
    paperbackPrice: 299,
    ebookPrice: 129,
    accentColor: "#7A4226",
    synopsis: "Forty-eight bilingual poems capturing sandstone dusk, monsoon rain on haveli verandas, and quiet conversations across generations.",
    highlights: [
      "Parallel Hindi & English spreads with generous editorial margins",
      "Collector-grade 5.5 \xD7 8.5 in paperback edition",
      "Available in Paperback & DRM-free eBook"
    ]
  },
  {
    id: "book-architects-of-quiet-change",
    slug: "architects-of-quiet-change",
    title: "Architects of Quiet Change",
    subtitle: "Conversations with Grassroots Educators & Social Builders in India",
    author: "Nandini Deshmukh",
    language: "English",
    genre: "Memoir & Journalism",
    isbnPaperback: "978-93-94821-55-7",
    isbnEbook: "978-93-94821-56-4",
    pages: 292,
    paperbackPrice: 429,
    ebookPrice: 199,
    accentColor: "#264653",
    synopsis: "Long-form narrative reportage from twelve Indian districts highlighting teachers, librarians, and community organizers rebuilding local institutions.",
    highlights: [
      "292 pages of deeply reported narrative non-fiction",
      "Printed in India with worldwide print-on-demand distribution",
      "Includes reader discussion guide"
    ]
  }
];
function findBookstoreTitleById(bookId) {
  const normalized = bookId.trim().toLowerCase();
  if (!normalized) return null;
  return ASTRALINK_BOOKSTORE_CATALOG.find(
    (b) => b.id.toLowerCase() === normalized || b.slug.toLowerCase() === normalized
  ) ?? null;
}
function calculateBookOrderBreakdown(bookId, edition = "paperback", rawQuantity = 1) {
  const book = findBookstoreTitleById(bookId);
  if (!book) return null;
  const quantity = Math.min(50, Math.max(1, Math.floor(Number.isFinite(rawQuantity) ? rawQuantity : 1)));
  const unitPrice = edition === "ebook" ? book.ebookPrice : book.paperbackPrice;
  const baseAmount = Number((unitPrice * quantity).toFixed(2));
  const gstRatePercent = edition === "ebook" ? EBOOK_GST_RATE : PRINTED_BOOK_GST_RATE;
  const gstAmount = Number((baseAmount * gstRatePercent / 100).toFixed(2));
  const totalAmount = Number((baseAmount + gstAmount).toFixed(2));
  return {
    book,
    edition,
    formatLabel: edition === "ebook" ? "eBook (Digital Edition)" : "Paperback (Print Edition)",
    quantity,
    unitPrice,
    baseAmount,
    gstRatePercent,
    gstAmount,
    totalAmount,
    totalAmountFixed: totalAmount.toFixed(2),
    hsnOrSac: edition === "ebook" ? EBOOK_SAC : PRINTED_BOOK_HSN,
    currency: "INR"
  };
}

// server/purchase-intents/router.ts
import express2 from "express";
import { getAuth } from "firebase-admin/auth";
var SAFE_INTENT_REF_PATTERN = /^[a-zA-Z0-9_-]{6,64}$/;
var SAFE_PLAN_ID_PATTERN = /^[a-z0-9-]{2,48}$/;
var SAFE_AGREEMENT_ID_PATTERN = /^[a-zA-Z0-9_-]{4,96}$/;
var SAFE_PROMO_PATTERN = /^[a-zA-Z0-9_-]{2,64}$/;
function sanitizeString(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}
function isValidEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
function createFirebaseTokenVerifier(firebaseApp) {
  return async (idToken) => {
    if (!firebaseApp || !idToken) return null;
    try {
      const decoded = await getAuth(firebaseApp).verifyIdToken(idToken);
      return {
        uid: decoded.uid,
        email: typeof decoded.email === "string" ? decoded.email : void 0,
        emailVerified: decoded.email_verified === true
      };
    } catch {
      return null;
    }
  };
}
function extractBearerToken(req) {
  const header = req.header("Authorization") || "";
  if (!header.startsWith("Bearer ")) return "";
  return header.slice(7).trim();
}
function createPurchaseIntentsRouter(options = {}) {
  const router = express2.Router();
  const store = options.store ?? defaultPurchaseIntentStore;
  const verifyToken = options.tokenVerifier ?? createFirebaseTokenVerifier(options.firebaseApp);
  router.use(express2.json({ limit: "64kb" }));
  const requireAuth = async (req, res, next) => {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({
        error: "Sign in with your Astralink account to access publishing purchase intents.",
        code: "UNAUTHENTICATED"
      });
    }
    const caller = await verifyToken(token);
    if (!caller?.uid) {
      return res.status(401).json({
        error: "Your session is invalid or expired. Please sign in again.",
        code: "UNAUTHENTICATED"
      });
    }
    req.caller = caller;
    return next();
  };
  router.get("/config", (_req, res) => {
    const medusaConfig = loadMedusaStoreConfig();
    const medusaStatus = evaluateMedusaStoreConfig(medusaConfig);
    const agreementConfigured = store.getVerifier().isConfigured();
    return res.status(200).json({
      agreementServiceConfigured: agreementConfigured,
      currentAgreementVersion: getRequiredAgreementVersion(),
      medusaCartConfigured: medusaStatus.configured,
      paymentActivationEnabled: false
      // Live payments remain disabled; sandbox checkout requires all server gates
    });
  });
  router.post("/", requireAuth, asyncRoute(async (req, res) => {
    const caller = req.caller;
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const tampering = detectClientPriceOrGateTampering(body);
    if (tampering) {
      return res.status(400).json({
        error: tampering,
        code: "PRICE_MANIPULATION_DETECTED"
      });
    }
    const intentRef = sanitizeString(body.intentRef, 64);
    const planId = sanitizeString(body.planId, 48).toLowerCase();
    const bookTitle = sanitizeString(body.bookTitle, 180);
    const authorName = sanitizeString(body.authorName, 140);
    const authorEmail = sanitizeString(body.authorEmail, 254);
    if (!SAFE_INTENT_REF_PATTERN.test(intentRef)) {
      return res.status(400).json({ error: "Invalid purchase intent reference." });
    }
    if (!SAFE_PLAN_ID_PATTERN.test(planId)) {
      return res.status(400).json({ error: "Please select a valid publishing plan." });
    }
    if (bookTitle.length < 2 || authorName.length < 2) {
      return res.status(400).json({ error: "Author name and book title are required." });
    }
    if (!isValidEmail(authorEmail)) {
      return res.status(400).json({ error: "A valid author email address is required." });
    }
    const authoritativePlan = await findAuthoritativePlanById(planId).catch(() => null);
    const result = await store.upsertIntent({
      intentRef,
      ownerUid: caller.uid,
      planId,
      bookTitle,
      authorName,
      authorEmail,
      authoritativePrice: authoritativePlan?.plan.priceNumeric
    });
    if (result.error || !result.record) {
      return res.status(result.statusCode || 400).json({
        error: result.error,
        ...result.statusCode === 403 ? { code: "WRONG_OWNER" } : {}
      });
    }
    return res.status(200).json({
      intent: result.record,
      agreementServiceConfigured: store.getVerifier().isConfigured()
    });
  }));
  router.get("/:intentRef", requireAuth, asyncRoute(async (req, res) => {
    const caller = req.caller;
    const intentRef = sanitizeString(req.params.intentRef, 64);
    if (!SAFE_INTENT_REF_PATTERN.test(intentRef)) {
      return res.status(400).json({ error: "Invalid purchase intent reference." });
    }
    const intent = await store.getByIntentRef(intentRef);
    if (!intent) {
      return res.status(404).json({ error: "Purchase intent not found.", code: "INTENT_NOT_FOUND" });
    }
    if (intent.ownerUid !== caller.uid) {
      return res.status(403).json({
        error: "You do not have permission to view this purchase intent.",
        code: "WRONG_OWNER"
      });
    }
    return res.status(200).json({
      intent,
      agreementServiceConfigured: store.getVerifier().isConfigured()
    });
  }));
  router.post("/:intentRef/verify-agreement", requireAuth, asyncRoute(async (req, res) => {
    const caller = req.caller;
    const intentRef = sanitizeString(req.params.intentRef, 64);
    if (!SAFE_INTENT_REF_PATTERN.test(intentRef)) {
      return res.status(400).json({ error: "Invalid purchase intent reference." });
    }
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const tampering = detectClientPriceOrGateTampering(body);
    if (tampering) {
      return res.status(400).json({
        error: tampering,
        code: "PRICE_MANIPULATION_DETECTED"
      });
    }
    const agreementId = sanitizeString(body.agreementId, 96);
    if (agreementId && !SAFE_AGREEMENT_ID_PATTERN.test(agreementId)) {
      return res.status(400).json({ error: "Invalid agreement reference format." });
    }
    try {
      const { gate, record } = await store.verifyIntentAgreement({
        intentRef,
        callerUid: caller.uid,
        agreementId: agreementId || void 0
      });
      return res.status(gate.statusCode).json({
        allowed: gate.allowed,
        code: gate.code,
        message: gate.message,
        requiresResigning: gate.requiresResigning,
        intent: record
      });
    } catch (err) {
      return res.status(502).json({
        allowed: false,
        code: "SERVICE_UNAVAILABLE",
        message: err instanceof Error ? err.message : "Canonical agreement verification service could not be reached.",
        requiresResigning: false
      });
    }
  }));
  router.post("/:intentRef/cart", requireAuth, asyncRoute(async (req, res) => {
    const caller = req.caller;
    const intentRef = sanitizeString(req.params.intentRef, 64);
    if (!SAFE_INTENT_REF_PATTERN.test(intentRef)) {
      return res.status(400).json({ error: "Invalid purchase intent reference." });
    }
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const tampering = detectClientPriceOrGateTampering(body);
    if (tampering) {
      return res.status(400).json({
        error: tampering,
        code: "PRICE_MANIPULATION_DETECTED"
      });
    }
    const intent = await store.getByIntentRef(intentRef);
    if (!intent) {
      return res.status(404).json({ error: "Purchase intent not found.", code: "INTENT_NOT_FOUND" });
    }
    if (intent.ownerUid !== caller.uid) {
      return res.status(403).json({
        error: "You do not have permission to modify this purchase intent.",
        code: "WRONG_OWNER"
      });
    }
    const medusaConfig = loadMedusaStoreConfig();
    const medusaStatus = evaluateMedusaStoreConfig(medusaConfig);
    if (!medusaStatus.configured) {
      return res.status(503).json({
        error: "Authoritative Medusa publishing cart service is not configured yet. Showing indicative estimates only.",
        code: "CART_UNAVAILABLE",
        intent
      });
    }
    const promoCode = sanitizeString(body.promoCode, 64);
    if (promoCode && !SAFE_PROMO_PATTERN.test(promoCode)) {
      return res.status(400).json({ error: "Invalid promo code format." });
    }
    try {
      const cart = await createMedusaPlanCart(medusaConfig, {
        planId: intent.planId,
        email: intent.authorEmail,
        promoCode: promoCode || void 0,
        metadata: {
          cart_channel: "publishing_services",
          intent_ref: intent.intentRef,
          owner_uid: intent.ownerUid,
          book_title: intent.bookTitle,
          author_name: intent.authorName
        }
      });
      const bound = await store.bindMedusaCart(intent.intentRef, caller.uid, cart);
      if (bound.error || !bound.record) {
        return res.status(bound.statusCode || 409).json({ error: bound.error });
      }
      return res.status(200).json({ intent: bound.record });
    } catch (err) {
      if (err instanceof MedusaStoreApiError) {
        return res.status(err.statusCode).json({
          error: err.message,
          code: "CART_UNAVAILABLE"
        });
      }
      return res.status(502).json({
        error: "Could not reconcile publishing cart with Medusa right now.",
        code: "CART_UNAVAILABLE"
      });
    }
  }));
  router.post("/:intentRef/cart/promotions", requireAuth, asyncRoute(async (req, res) => {
    const caller = req.caller;
    const intentRef = sanitizeString(req.params.intentRef, 64);
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const tampering = detectClientPriceOrGateTampering(body);
    if (tampering) {
      return res.status(400).json({ error: tampering, code: "PRICE_MANIPULATION_DETECTED" });
    }
    const intent = await store.getByIntentRef(intentRef);
    if (!intent) {
      return res.status(404).json({ error: "Purchase intent not found.", code: "INTENT_NOT_FOUND" });
    }
    if (intent.ownerUid !== caller.uid) {
      return res.status(403).json({ error: "Forbidden.", code: "WRONG_OWNER" });
    }
    if (!intent.cart.cartId) {
      return res.status(409).json({
        error: "Reconcile your authoritative Medusa publishing cart before applying promo codes.",
        code: "CART_UNAVAILABLE"
      });
    }
    const code = sanitizeString(body.code, 64);
    if (!SAFE_PROMO_PATTERN.test(code)) {
      return res.status(400).json({ error: "Please enter a valid promo code." });
    }
    const medusaConfig = loadMedusaStoreConfig();
    if (!evaluateMedusaStoreConfig(medusaConfig).configured) {
      return res.status(503).json({
        error: "Medusa cart service is unavailable.",
        code: "CART_UNAVAILABLE"
      });
    }
    try {
      const updatedCart = await applyMedusaCartPromotion(medusaConfig, intent.cart.cartId, code);
      const bound = await store.bindMedusaCart(intent.intentRef, caller.uid, updatedCart);
      if (bound.error || !bound.record) {
        return res.status(bound.statusCode || 409).json({ error: bound.error });
      }
      return res.status(200).json({ intent: bound.record });
    } catch (err) {
      if (err instanceof MedusaStoreApiError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      return res.status(502).json({ error: "Could not apply promo code right now." });
    }
  }));
  router.delete(
    "/:intentRef/cart/promotions/:code",
    requireAuth,
    asyncRoute(async (req, res) => {
      const caller = req.caller;
      const intentRef = sanitizeString(req.params.intentRef, 64);
      const code = sanitizeString(req.params.code, 64);
      const intent = await store.getByIntentRef(intentRef);
      if (!intent) {
        return res.status(404).json({ error: "Purchase intent not found.", code: "INTENT_NOT_FOUND" });
      }
      if (intent.ownerUid !== caller.uid) {
        return res.status(403).json({ error: "Forbidden.", code: "WRONG_OWNER" });
      }
      if (!intent.cart.cartId || !SAFE_PROMO_PATTERN.test(code)) {
        return res.status(400).json({ error: "Invalid cart or promo code." });
      }
      const medusaConfig = loadMedusaStoreConfig();
      if (!evaluateMedusaStoreConfig(medusaConfig).configured) {
        return res.status(503).json({
          error: "Medusa cart service is unavailable.",
          code: "CART_UNAVAILABLE"
        });
      }
      try {
        const updatedCart = await removeMedusaCartPromotion(medusaConfig, intent.cart.cartId, code);
        const bound = await store.bindMedusaCart(intent.intentRef, caller.uid, updatedCart);
        if (bound.error || !bound.record) {
          return res.status(bound.statusCode || 409).json({ error: bound.error });
        }
        return res.status(200).json({ intent: bound.record });
      } catch (err) {
        if (err instanceof MedusaStoreApiError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(502).json({ error: "Could not remove promo code right now." });
      }
    })
  );
  return router;
}

// server/zoho-payments/config.ts
function readEnv2(name) {
  return (process.env[name] || "").trim();
}
function loadZohoPaymentsConfig() {
  const rawDomain = readEnv2("ZOHO_PAYMENTS_DOMAIN").toUpperCase();
  const domain = rawDomain === "US" ? "US" : "IN";
  const rawEnv = readEnv2("ZOHO_PAYMENTS_ENV").toLowerCase();
  const env = domain === "US" ? "live" : rawEnv === "live" ? "live" : "sandbox";
  const isTestMode = domain === "IN" && env === "sandbox";
  const apiBaseUrl = domain === "US" ? "https://payments.zoho.com/api/v1" : isTestMode ? "https://paymentssandbox.zoho.in/api/v1" : "https://payments.zoho.in/api/v1";
  const oauthTokenUrl = domain === "US" ? "https://accounts.zoho.com/oauth/v2/token" : "https://accounts.zoho.in/oauth/v2/token";
  const signingKey = readEnv2("ZOHO_PAYMENTS_SIGNING_KEY");
  const webhookSigningKey = readEnv2("ZOHO_PAYMENTS_WEBHOOK_SIGNING_KEY") || signingKey;
  return {
    env,
    domain,
    isTestMode,
    apiBaseUrl,
    oauthTokenUrl,
    accountId: readEnv2("ZOHO_PAYMENTS_ACCOUNT_ID"),
    apiKey: readEnv2("ZOHO_PAYMENTS_API_KEY"),
    signingKey,
    webhookSigningKey,
    clientId: readEnv2("ZOHO_PAYMENTS_CLIENT_ID"),
    clientSecret: readEnv2("ZOHO_PAYMENTS_CLIENT_SECRET"),
    refreshToken: readEnv2("ZOHO_PAYMENTS_REFRESH_TOKEN"),
    staticAccessToken: readEnv2("ZOHO_PAYMENTS_ACCESS_TOKEN")
  };
}
function evaluateZohoPaymentsConfig(config) {
  const missingVars = [];
  if (!config.accountId) missingVars.push("ZOHO_PAYMENTS_ACCOUNT_ID");
  if (!config.apiKey) missingVars.push("ZOHO_PAYMENTS_API_KEY");
  if (!config.signingKey) missingVars.push("ZOHO_PAYMENTS_SIGNING_KEY");
  const hasRefreshFlow = Boolean(config.clientId && config.clientSecret && config.refreshToken);
  const hasStaticToken = Boolean(config.staticAccessToken);
  const hasOAuthCredentials = hasRefreshFlow || hasStaticToken;
  if (!hasOAuthCredentials) {
    if (!config.clientId) missingVars.push("ZOHO_PAYMENTS_CLIENT_ID");
    if (!config.clientSecret) missingVars.push("ZOHO_PAYMENTS_CLIENT_SECRET");
    if (!config.refreshToken) missingVars.push("ZOHO_PAYMENTS_REFRESH_TOKEN");
  }
  const hasWidgetCredentials = Boolean(config.accountId && config.apiKey);
  return {
    configured: missingVars.length === 0,
    hasWidgetCredentials,
    hasOAuthCredentials,
    missingVars
  };
}

// server/zoho-payments/router.ts
var SAFE_IDEMPOTENCY_PATTERN = /^[a-zA-Z0-9_-]{8,96}$/;
function sanitizeString2(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}
function isValidEmail2(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
function isValidPhone(phone) {
  const digits = phone.replace(/\D/g, "");
  return /^\+?[\d\s()-]+$/.test(phone) && digits.length >= 7 && digits.length <= 15;
}
function isValidGstin(gstin) {
  if (!gstin) return true;
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(gstin);
}
function normalizeOrderId(raw) {
  const candidate = sanitizeString2(raw, 48).replace(/[^a-zA-Z0-9_-]/g, "");
  if (candidate.length >= 6) return candidate;
  const rand = crypto3.randomBytes(4).toString("hex").toUpperCase();
  return `ORD-${Date.now().toString(36).toUpperCase()}-${rand}`;
}
function sanitizeDownstreamSyncForClient(sync) {
  return {
    medusaOrder: {
      status: sync.medusaOrder.status,
      attempts: sync.medusaOrder.attempts,
      reference: sync.medusaOrder.reference,
      lastError: sync.medusaOrder.lastError,
      updatedAt: sync.medusaOrder.updatedAt
    },
    zohoBooksInvoice: {
      status: sync.zohoBooksInvoice.status,
      attempts: sync.zohoBooksInvoice.attempts,
      reference: sync.zohoBooksInvoice.reference,
      url: sync.zohoBooksInvoice.url,
      lastError: sync.zohoBooksInvoice.lastError,
      updatedAt: sync.zohoBooksInvoice.updatedAt
    },
    // Never expose internal PPMS externalId or staff notes to client responses
    ppmsOnboarding: {
      status: sync.ppmsOnboarding.status,
      attempts: sync.ppmsOnboarding.attempts,
      lastError: sync.ppmsOnboarding.lastError,
      updatedAt: sync.ppmsOnboarding.updatedAt
    }
  };
}
function hasSyncRetryNeeded(order) {
  if (order.status !== "paid") return false;
  const sync = order.downstreamSync;
  return sync.medusaOrder.status === "failed" || sync.zohoBooksInvoice.status === "failed" || order.orderType === "plan" && sync.ppmsOnboarding.status === "failed";
}
function formatPublicOrderConfirmation(order) {
  return {
    verified: order.status === "paid",
    status: order.status,
    orderType: order.orderType,
    orderId: order.orderId,
    applicationId: order.applicationId,
    intentRef: order.intentRef,
    agreementId: order.agreementId,
    paymentId: order.paymentId,
    paymentsSessionId: order.paymentsSessionId,
    planId: order.planId,
    planName: order.planName,
    planSubtitle: order.planSubtitle,
    bookTitle: order.bookTitle,
    edition: order.edition,
    quantity: order.quantity ?? 1,
    baseAmount: order.baseAmount,
    discountAmount: order.discountAmount,
    gstRatePercent: order.gstRatePercent,
    gstAmount: order.gstAmount,
    totalAmount: order.totalAmount,
    currency: order.currency,
    paymentMethodType: order.paymentMethodType || "online",
    env: order.env,
    paidAt: order.paidAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    lastFailureReason: order.lastFailureReason,
    medusaCartId: order.medusaCartId,
    medusaOrderId: order.medusaOrderId,
    medusaDisplayId: order.medusaDisplayId,
    zohoBooksInvoiceId: order.zohoBooksInvoiceId,
    zohoBooksInvoiceNumber: order.zohoBooksInvoiceNumber,
    zohoBooksInvoiceUrl: order.zohoBooksInvoiceUrl,
    zohoBooksStatus: order.zohoBooksStatus,
    invoiceReady: Boolean(order.zohoBooksInvoiceId && order.status === "paid"),
    syncNeedsRetry: hasSyncRetryNeeded(order),
    downstreamSync: sanitizeDownstreamSyncForClient(order.downstreamSync)
  };
}
function formatAccountOrderSummary(order) {
  return {
    verified: order.status === "paid",
    status: order.status,
    orderType: order.orderType,
    orderId: order.orderId,
    intentRef: order.intentRef,
    agreementId: order.agreementId,
    paymentId: order.paymentId,
    planId: order.planId,
    planName: order.planName,
    planSubtitle: order.planSubtitle,
    bookTitle: order.bookTitle,
    edition: order.edition,
    quantity: order.quantity ?? 1,
    baseAmount: order.baseAmount,
    discountAmount: order.discountAmount,
    gstRatePercent: order.gstRatePercent,
    gstAmount: order.gstAmount,
    totalAmount: order.totalAmount,
    currency: order.currency,
    paymentMethodType: order.paymentMethodType || "online",
    env: order.env,
    paidAt: order.paidAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    lastFailureReason: order.lastFailureReason,
    medusaOrderId: order.medusaOrderId,
    medusaDisplayId: order.medusaDisplayId,
    zohoBooksInvoiceId: order.zohoBooksInvoiceId,
    zohoBooksInvoiceNumber: order.zohoBooksInvoiceNumber,
    zohoBooksInvoiceUrl: order.zohoBooksInvoiceUrl,
    zohoBooksStatus: order.zohoBooksStatus,
    invoiceReady: Boolean(order.zohoBooksInvoiceId && order.status === "paid"),
    syncNeedsRetry: hasSyncRetryNeeded(order),
    downstreamSync: sanitizeDownstreamSyncForClient(order.downstreamSync)
  };
}
function createZohoPaymentsRouter(db, options = {}) {
  const router = express3.Router();
  const intentStore = options.intentStore ?? defaultPurchaseIntentStore;
  const orderStore = options.orderStore ?? defaultPaymentOrderStore;
  const ledger = db ? new PaymentLedger(db) : null;
  const adapters = options.adapters ?? {};
  const verifyToken = options.tokenVerifier ?? createFirebaseTokenVerifier(options.firebaseApp);
  const getZohoConfig = () => adapters.loadZohoConfig ? adapters.loadZohoConfig() : loadZohoPaymentsConfig();
  router.post(
    "/webhook",
    express3.raw({ type: "application/json", limit: "256kb" }),
    asyncRoute(async (req, res) => {
      const config = getZohoConfig();
      const signatureHeader = req.header("X-Zoho-Webhook-Signature") || "";
      const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
      if (!config.webhookSigningKey) {
        return res.status(503).json({
          error: "Webhook signing key is not configured.",
          code: "WEBHOOK_NOT_CONFIGURED"
        });
      }
      if (!verifyZohoWebhookSignature(signatureHeader, rawBody, config.webhookSigningKey)) {
        return res.status(401).json({
          error: "Invalid webhook signature.",
          code: "INVALID_WEBHOOK_SIGNATURE"
        });
      }
      let event;
      try {
        event = JSON.parse(rawBody);
      } catch {
        return res.status(400).json({ error: "Malformed JSON payload." });
      }
      const eventId = sanitizeString2(event.event_id, 128);
      if (!ledger && eventId && orderStore.isWebhookEventProcessed(eventId)) {
        return res.status(200).json({ received: true, duplicate: true });
      }
      const eventType = sanitizeString2(event.event_type, 80).toLowerCase();
      const paymentObj = event.event_object?.payment;
      const refundObj = event.event_object?.refund;
      const sessionId = sanitizeString2(
        paymentObj?.payments_session_id || refundObj?.payments_session_id,
        128
      );
      const matchedOrderId = sessionId ? ledger ? await ledger.findSession(sessionId) : orderStore.getOrderIdBySessionId(sessionId) : void 0;
      if (ledger && (!eventId || !matchedOrderId)) return res.status(503).json({ error: "Event awaits a linked payment session." });
      let reconciliationResult = null;
      if (matchedOrderId) {
        const order = await orderStore.loadOrder(db, matchedOrderId);
        if (order) {
          let mappedStatus = sanitizeString2(paymentObj?.status, 40).toLowerCase();
          if (eventType === "payment.succeeded") mappedStatus = "succeeded";
          else if (eventType === "payment.pending" || eventType === "payment.authorized")
            mappedStatus = "pending";
          else if (eventType === "payment.failed") mappedStatus = "failed";
          else if (eventType === "payment.cancelled" || eventType === "payment.canceled")
            mappedStatus = "cancelled";
          else if (eventType === "payment.expired" || eventType === "paymentsession.expired")
            mappedStatus = "expired";
          else if (eventType === "refund.succeeded") mappedStatus = "refunded";
          const evidence = {
            paymentId: sanitizeString2(paymentObj?.payment_id || refundObj?.payment_id, 128),
            paymentsSessionId: sessionId,
            status: mappedStatus,
            amount: refundObj?.amount ?? paymentObj?.amount,
            currency: refundObj?.currency ?? paymentObj?.currency,
            paymentMethodType: sanitizeString2(paymentObj?.payment_method?.type, 40)
          };
          if (ledger) {
            if (order.providerAccountId !== config.accountId || config.env !== "sandbox") return res.status(409).json({ error: "Provider account mismatch." });
            if (["paid", "captured", "succeeded"].includes(mappedStatus)) {
              const remote = await (adapters.retrievePayment ?? retrieveZohoPayment)(config, evidence.paymentId);
              if (remote.paymentId !== evidence.paymentId || remote.paymentsSessionId !== sessionId || !["paid", "succeeded", "captured"].includes(remote.status.toLowerCase())) return res.status(503).json({ error: "Payment confirmation pending." });
              Object.assign(evidence, { status: remote.status, amount: remote.amount, currency: remote.currency });
            }
            const applied = await ledger.apply(order.orderId, evidence, config.env, eventId);
            if (applied.order.status === "paid") await orderStore.runExactlyOnceDownstreamSync(applied.order, db, adapters);
            return res.status(200).json({ received: true, duplicate: applied.duplicate, code: applied.outcome?.code });
          }
          const outcome = reconcileProviderPaymentStatus(order, evidence);
          reconciliationResult = { code: outcome.code, status: order.status };
          orderStore.rememberOrder(order);
          orderStore.persistOrderBestEffort(db, order);
          if (order.status === "paid") {
            await orderStore.runExactlyOnceDownstreamSync(order, db, adapters);
          }
        }
      }
      if (eventId) {
        orderStore.markWebhookEventProcessed(eventId);
      }
      return res.status(200).json({
        received: true,
        duplicate: false,
        reconciliation: reconciliationResult
      });
    })
  );
  router.use(express3.json({ limit: "64kb" }));
  router.get("/config", (_req, res) => {
    const config = getZohoConfig();
    const status = evaluateZohoPaymentsConfig(config);
    const medusaConfigured = adapters.isMedusaConfigured ? adapters.isMedusaConfigured() : evaluateMedusaStoreConfig(loadMedusaStoreConfig()).configured;
    const zohoBooksConfigured = adapters.isZohoBooksConfigured ? adapters.isZohoBooksConfigured() : evaluateZohoBooksConfig(loadZohoBooksConfig()).configured;
    const ppmsOnboardingConfigured = adapters.isPpmsOnboardingConfigured ? adapters.isPpmsOnboardingConfigured() : isPpmsOnboardingConfiguredEnv();
    return res.status(200).json({
      configured: status.configured && config.env === "sandbox",
      domain: config.domain,
      env: config.env,
      isTestMode: config.isTestMode,
      sandboxOnly: true,
      currency: config.domain === "US" ? "USD" : "INR",
      accountId: status.hasWidgetCredentials ? config.accountId : "",
      apiKey: status.hasWidgetCredentials ? config.apiKey : "",
      missingVars: status.missingVars,
      capabilities: {
        zohoPaymentsConfigured: status.configured && config.env === "sandbox",
        medusaCartConfigured: medusaConfigured,
        agreementServiceConfigured: intentStore.getVerifier().isConfigured(),
        zohoBooksConfigured,
        ppmsOnboardingConfigured
      }
    });
  });
  router.post("/sessions", (req, res, next) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    if (sanitizeString2(body.itemType, 20).toLowerCase() === "book") {
      return res.status(409).json({ error: "Bookstore checkout requires the new commerce service.", code: "LEGACY_BOOK_CHECKOUT_DISABLED" });
    }
    next();
  });
  router.post("/sessions", asyncRoute(async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const tamperingError = detectClientPriceOrGateTampering(body);
    if (tamperingError) {
      return res.status(400).json({
        error: tamperingError,
        code: "PRICE_MANIPULATION_DETECTED"
      });
    }
    const itemType = sanitizeString2(body.itemType, 20).toLowerCase() === "book" ? "book" : "plan";
    const planId = sanitizeString2(body.planId, 80).toLowerCase();
    const bookId = sanitizeString2(body.bookId, 80).toLowerCase();
    const rawMedusaCartId = sanitizeString2(body.medusaCartId, 120);
    const medusaCartId = /^[a-zA-Z0-9_-]{6,120}$/.test(rawMedusaCartId) ? rawMedusaCartId : "";
    const intentRef = sanitizeString2(body.intentRef, 64);
    const agreementId = sanitizeString2(body.agreementId, 96);
    const rawIdempotencyKey = sanitizeString2(
      req.header("Idempotency-Key") || body.idempotencyKey,
      96
    );
    let verifiedPlanCallerUid = "";
    let verifiedIntentRecord = null;
    if (itemType === "plan") {
      const token = extractBearerToken(req);
      const caller = token ? await verifyToken(token) : null;
      const { gate, record } = await intentStore.assertPayableGate({
        callerUid: caller?.uid ?? null,
        intentRef: intentRef || void 0,
        agreementId: agreementId || void 0,
        planId: planId || void 0,
        medusaCartId: medusaCartId || void 0
      });
      if (!gate.allowed || !record) {
        return res.status(gate.statusCode).json({
          error: gate.message,
          code: gate.code,
          requiresResigning: gate.requiresResigning
        });
      }
      verifiedPlanCallerUid = caller.uid;
      verifiedIntentRecord = record;
      const linked = ledger ? await ledger.linkedOrder(record.intentRef) : void 0;
      if (ledger && !linked) {
        const recovery = await ledger.sessionRecoveryState(record.intentRef);
        if (recovery) return res.status(409).json({ code: "CHECKOUT_RECONCILIATION_REQUIRED", orderId: recovery.orderId, error: "An earlier payment session requires reconciliation. Do not start another payment." });
      }
      const alreadyPaid = ledger ? linked?.status === "paid" || linked?.status === "refunded" ? linked : null : orderStore.getPaidOrderByIntentRef(record.intentRef);
      if (alreadyPaid) {
        return res.status(409).json({
          error: "This publishing purchase intent has already been paid and verified.",
          code: "INTENT_ALREADY_PAID",
          orderId: alreadyPaid.orderId,
          order: formatPublicOrderConfirmation(alreadyPaid)
        });
      }
      if (!rawIdempotencyKey || !SAFE_IDEMPOTENCY_PATTERN.test(rawIdempotencyKey)) {
        return res.status(400).json({
          error: "A valid Idempotency-Key (8\u201396 safe characters) is required to start checkout.",
          code: "IDEMPOTENCY_KEY_REQUIRED"
        });
      }
      const idemCheck = ledger ? linked ? linked.userId === caller?.uid && linked.idempotencyKey === rawIdempotencyKey && linked.termsHash === record.termsHash && linked.medusaCartId === record.cart.cartId && ["session_created", "pending"].includes(linked.status) ? { kind: "replay", order: linked } : { kind: "conflict", message: "Reconcile the previous payment attempt before starting another." } : { kind: "none" } : orderStore.checkIdempotency(verifiedPlanCallerUid, rawIdempotencyKey, {
        intentRef: record.intentRef,
        planId: record.planId,
        medusaCartId: medusaCartId || record.cart.cartId
      });
      if (idemCheck.kind === "conflict") {
        return res.status(409).json({
          error: idemCheck.message,
          code: "IDEMPOTENCY_CONFLICT"
        });
      }
      if (idemCheck.kind === "replay") {
        const existing = idemCheck.order;
        return res.status(200).json({
          replayed: true,
          orderId: existing.orderId,
          paymentsSessionId: existing.paymentsSessionId,
          amount: existing.totalAmount.toFixed(2),
          baseAmount: existing.baseAmount,
          discountAmount: existing.discountAmount,
          gstRatePercent: existing.gstRatePercent,
          gstAmount: existing.gstAmount,
          totalAmount: existing.totalAmount,
          currency: existing.currency,
          description: `Astralink ${existing.planName} Publishing Plan \u2014 ${existing.bookTitle}`.slice(
            0,
            240
          ),
          planId: existing.planId,
          planName: existing.planName,
          intentRef: existing.intentRef,
          agreementId: existing.agreementId,
          domain: getZohoConfig().domain,
          isTestMode: getZohoConfig().isTestMode
        });
      }
    }
    const config = getZohoConfig();
    const status = evaluateZohoPaymentsConfig(config);
    if (config.env === "live") {
      return res.status(403).json({
        error: "Live payments are disabled in sandbox review mode. Use Zoho Payments sandbox credentials only.",
        code: "LIVE_PAYMENTS_DISABLED"
      });
    }
    if (!status.configured) {
      return res.status(503).json({
        error: "Zoho Payments sandbox credentials are incomplete on the server.",
        code: "ZOHO_CONFIG_INCOMPLETE",
        missingVars: status.missingVars
      });
    }
    let resolvedPlanName = "";
    let resolvedPlanSubtitle = "";
    let resolvedPlanId = planId;
    let resolvedEdition;
    let resolvedQuantity = 1;
    let resolvedHsnOrSac = "998912";
    let baseAmount = 0;
    let discountAmount = 0;
    let gstRatePercent = PUBLISHING_PLAN_GST_RATE;
    let gstAmount = 0;
    let totalAmount = 0;
    let totalAmountFixed = "0.00";
    let resolvedMedusaCartId = medusaCartId;
    if (itemType === "book") {
      const edition = sanitizeString2(body.edition, 20).toLowerCase() === "ebook" ? "ebook" : "paperback";
      const quantity = Number(body.quantity ?? 1);
      const breakdown = calculateBookOrderBreakdown(bookId || planId, edition, quantity);
      if (!breakdown) {
        return res.status(400).json({ error: "Please select a valid Astralink bookstore title." });
      }
      resolvedPlanId = breakdown.book.id;
      resolvedPlanName = `${breakdown.book.title} (${edition === "ebook" ? "eBook" : "Paperback"})`;
      resolvedPlanSubtitle = `${breakdown.book.author} \u2022 ${breakdown.formatLabel}`;
      resolvedEdition = edition;
      resolvedQuantity = breakdown.quantity;
      resolvedHsnOrSac = breakdown.hsnOrSac;
      baseAmount = breakdown.baseAmount;
      gstRatePercent = breakdown.gstRatePercent;
      gstAmount = breakdown.gstAmount;
      totalAmount = breakdown.totalAmount;
      totalAmountFixed = breakdown.totalAmountFixed;
    } else {
      const medusaConfig = loadMedusaStoreConfig();
      const medusaReady = adapters.isMedusaConfigured ? adapters.isMedusaConfigured() : evaluateMedusaStoreConfig(medusaConfig).configured;
      if (!medusaReady) {
        return res.status(503).json({
          error: "Authoritative Medusa commerce cart service is unavailable. Checkout fails closed rather than falling back to unverified local pricing.",
          code: "CART_UNAVAILABLE"
        });
      }
      const boundCartId = verifiedIntentRecord?.cart.cartId || "";
      const activeCartId = resolvedMedusaCartId || boundCartId;
      if (!boundCartId || activeCartId !== boundCartId) {
        return res.status(409).json({
          error: "A reconciled canonical Medusa publishing cart bound to this purchase intent is required before payment.",
          code: "CANONICAL_CART_REQUIRED"
        });
      }
      resolvedMedusaCartId = activeCartId;
      try {
        const retrieveCartFn = adapters.retrieveMedusaCart ?? ((id2) => retrieveMedusaPlanCart(medusaConfig, id2));
        const cart = await retrieveCartFn(activeCartId);
        if (cart.currencyCode.toUpperCase() !== "INR") {
          return res.status(409).json({
            error: `Unsupported publishing cart currency (${cart.currencyCode}). Expected INR.`,
            code: "CURRENCY_MISMATCH"
          });
        }
        if (cart.planId && cart.planId.toLowerCase() !== verifiedIntentRecord.planId.toLowerCase()) {
          return res.status(409).json({
            error: "Selected publishing plan does not match the canonical Medusa cart.",
            code: "CART_PLAN_MISMATCH"
          });
        }
        if (cart.gstEstimated) {
          return res.status(409).json({
            error: "Medusa cart tax totals are still estimated; authoritative tax calculation is required before checkout.",
            code: "TAX_NOT_AUTHORITATIVE"
          });
        }
        const liveCartTermsHash = computeContractualTermsHash({
          planId: verifiedIntentRecord.planId,
          planPriceNumeric: cart.subtotal,
          currencyCode: cart.currencyCode,
          bookTitle: verifiedIntentRecord.bookTitle,
          authorName: verifiedIntentRecord.authorName,
          promoCodes: (cart.promotions || []).map((p) => p.code),
          netTotal: cart.effectiveTotalAmount
        });
        if (liveCartTermsHash !== verifiedIntentRecord.termsHash) {
          return res.status(409).json({
            error: "Canonical Medusa cart pricing or promotions changed since your agreement was signed. Please re-verify your cart and agreement.",
            code: "TERMS_CHANGED_RESIGN_REQUIRED",
            requiresResigning: true
          });
        }
        const matchedPlan = await findAuthoritativePlanById(verifiedIntentRecord.planId).catch(
          () => null
        );
        resolvedPlanId = verifiedIntentRecord.planId;
        resolvedPlanName = matchedPlan?.plan.name || cart.planName || verifiedIntentRecord.planName;
        resolvedPlanSubtitle = matchedPlan?.plan.subtitle || "Publishing Plan";
        baseAmount = cart.subtotal;
        discountAmount = cart.discountTotal;
        gstAmount = cart.effectiveTaxAmount;
        totalAmount = cart.effectiveTotalAmount;
        totalAmountFixed = totalAmount.toFixed(2);
      } catch {
        return res.status(503).json({
          error: "Could not verify canonical Medusa cart totals. Checkout fails closed until cart totals can be verified.",
          code: "CART_UNAVAILABLE"
        });
      }
    }
    if (totalAmount <= 0) {
      return res.status(400).json({ error: "Payable amount must be greater than zero." });
    }
    const customer = body.customer && typeof body.customer === "object" ? body.customer : {};
    const name = sanitizeString2(customer.name, 200) || verifiedIntentRecord?.authorName || "";
    const email = sanitizeString2(customer.email, 254) || verifiedIntentRecord?.authorEmail || "";
    const phone = sanitizeString2(customer.phone, 50);
    const whatsapp = sanitizeString2(customer.whatsapp, 50) || phone;
    const billingAddress = sanitizeString2(customer.billingAddress, 400);
    const gstin = sanitizeString2(customer.gstin, 20).toUpperCase();
    const userId = verifiedPlanCallerUid;
    const bookTitle = sanitizeString2(customer.bookTitle, 200) || verifiedIntentRecord?.bookTitle || (itemType === "book" ? resolvedPlanName : "");
    const manuscriptStatus = sanitizeString2(customer.manuscriptStatus, 120) || (itemType === "book" ? "Bookstore Purchase" : "");
    const genre = sanitizeString2(customer.genre, 100);
    const language = sanitizeString2(customer.language, 60);
    const penName = sanitizeString2(customer.penName, 200);
    const wordCount = sanitizeString2(customer.wordCount, 100);
    const publishTimeline = sanitizeString2(customer.publishTimeline, 100);
    const message = sanitizeString2(customer.message, 5e3);
    if (itemType === "plan" && (!name || !bookTitle || !manuscriptStatus)) {
      return res.status(400).json({
        error: "Book title, manuscript stage, and author full name are required before checkout."
      });
    }
    if (itemType === "book" && !name) {
      return res.status(400).json({
        error: "Customer full name is required before book checkout."
      });
    }
    if (email && !isValidEmail2(email)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }
    if (itemType === "plan" && !email) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }
    if (!isValidPhone(phone) || !isValidPhone(whatsapp)) {
      return res.status(400).json({ error: "Please enter a valid 7 to 15 digit mobile number." });
    }
    if (!isValidGstin(gstin)) {
      return res.status(400).json({ error: "Please enter a valid 15-character GSTIN or leave it blank." });
    }
    const orderId = ledger ? crypto3.randomUUID() : normalizeOrderId(body.orderId);
    const applicationId = sanitizeString2(body.applicationId, 64) || orderId;
    const description = itemType === "book" ? `Astralink Bookstore \u2014 ${resolvedPlanName} \xD7 ${resolvedQuantity}`.slice(0, 240) : `Astralink ${resolvedPlanName} Publishing Plan \u2014 ${bookTitle}`.slice(0, 240);
    try {
      if (ledger && config.env !== "sandbox") return res.status(503).json({ error: "Sandbox checkout only." });
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const draft = {
        orderId,
        orderType: itemType,
        applicationId,
        intentRef: verifiedIntentRecord?.intentRef,
        agreementId: verifiedIntentRecord?.agreementId || agreementId || void 0,
        termsHash: verifiedIntentRecord?.termsHash,
        idempotencyKey: rawIdempotencyKey || void 0,
        planId: resolvedPlanId,
        planName: resolvedPlanName,
        planSubtitle: resolvedPlanSubtitle,
        edition: resolvedEdition,
        quantity: resolvedQuantity,
        hsnOrSac: resolvedHsnOrSac,
        baseAmount,
        gstRatePercent,
        gstAmount,
        totalAmount,
        currency: "INR",
        status: "session_created",
        customerName: name,
        customerEmail: email,
        customerPhone: phone,
        customerWhatsapp: whatsapp,
        billingAddress: billingAddress || void 0,
        gstin: gstin || void 0,
        userId: userId || void 0,
        bookTitle,
        manuscriptStatus,
        genre: genre || void 0,
        language: language || void 0,
        penName: penName || void 0,
        wordCount: wordCount || void 0,
        publishTimeline: publishTimeline || void 0,
        message: message || void 0,
        medusaCartId: resolvedMedusaCartId || void 0,
        discountAmount: discountAmount > 0 ? discountAmount : void 0,
        downstreamSync: createInitialDownstreamSyncState(),
        env: config.env,
        providerAccountId: config.accountId,
        createdAt: now,
        updatedAt: now
      };
      if (ledger && (!verifiedIntentRecord || !await ledger.reserve(verifiedIntentRecord, draft, rawIdempotencyKey))) {
        return res.status(409).json({ code: "CHECKOUT_RESERVED", error: "Refresh the purchase before retrying. An earlier session may be pending reconciliation." });
      }
      const createSessionFn = adapters.createPaymentSession ?? createZohoPaymentSession;
      const session = await createSessionFn(config, {
        amount: totalAmount,
        currency: "INR",
        description,
        referenceNumber: orderId,
        invoiceNumber: orderId,
        metaData: [
          { key: "order_id", value: orderId },
          { key: "order_type", value: itemType },
          { key: "item_id", value: resolvedPlanId },
          ...verifiedIntentRecord ? [
            { key: "intent_ref", value: verifiedIntentRecord.intentRef },
            { key: "agreement_id", value: verifiedIntentRecord.agreementId || agreementId }
          ] : [
            ...email ? [{ key: "customer_email", value: email }] : [{ key: "customer_phone", value: phone }],
            { key: "book_title", value: bookTitle }
          ]
        ]
      });
      const order = ledger ? await ledger.recordSession(draft.intentRef, draft.orderId, session, config.accountId) : { ...draft, paymentsSessionId: session.paymentsSessionId };
      if (!ledger) orderStore.rememberOrder(order);
      return res.status(201).json({
        replayed: false,
        orderId: order.orderId,
        paymentsSessionId: session.paymentsSessionId,
        amount: totalAmountFixed,
        baseAmount,
        discountAmount: discountAmount > 0 ? discountAmount : void 0,
        gstRatePercent,
        gstAmount,
        totalAmount,
        currency: "INR",
        description,
        planId: resolvedPlanId,
        planName: resolvedPlanName,
        intentRef: order.intentRef,
        agreementId: order.agreementId,
        domain: config.domain,
        isTestMode: config.isTestMode
      });
    } catch (error) {
      if (error instanceof ZohoPaymentsApiError) {
        return res.status(error.statusCode).json({
          error: error.message,
          zohoCode: error.zohoCode
        });
      }
      return res.status(502).json({
        error: ledger ? "Payment session outcome requires reconciliation. Do not retry payment until the order is checked." : "Unable to initialize Zoho Payments checkout session right now. Please try again.",
        ...ledger ? { code: "CHECKOUT_RECONCILIATION_REQUIRED", orderId } : {}
      });
    }
  }));
  router.post("/verify", asyncRoute(async (req, res) => {
    const config = getZohoConfig();
    const status = evaluateZohoPaymentsConfig(config);
    if (!status.configured) {
      return res.status(503).json({
        error: "Zoho Payments verification is not configured on the server.",
        code: "ZOHO_CONFIG_INCOMPLETE",
        missingVars: status.missingVars
      });
    }
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const orderId = sanitizeString2(body.orderId, 64);
    const paymentId = sanitizeString2(body.paymentId, 128);
    const paymentsSessionId = sanitizeString2(body.paymentsSessionId, 128);
    const signature = sanitizeString2(body.signature, 256);
    if (!orderId || !paymentId || !paymentsSessionId) {
      return res.status(400).json({
        error: "Missing required payment verification parameters.",
        code: "MISSING_VERIFICATION_PARAMS"
      });
    }
    const order = await orderStore.loadOrder(db, orderId);
    if (!order || order.paymentsSessionId !== paymentsSessionId) {
      return res.status(404).json({
        error: "Order session could not be matched for verification.",
        code: "ORDER_NOT_FOUND"
      });
    }
    if (order.orderType === "book") {
      return res.status(409).json({ error: "Legacy book orders require support reconciliation.", code: "LEGACY_BOOK_RECONCILIATION_REQUIRED" });
    }
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!caller?.uid) {
      return res.status(401).json({ error: "Authentication is required to verify your order payment.", code: "UNAUTHENTICATED" });
    }
    if (!order.userId || order.userId !== caller.uid) {
      return res.status(403).json({ error: "This order belongs to a different account.", code: "WRONG_OWNER" });
    }
    if (!signature) {
      return res.status(400).json({
        error: "Missing payment signature for verification.",
        code: "MISSING_SIGNATURE"
      });
    }
    const signatureValid = verifyZohoWidgetSignature(
      paymentId,
      paymentsSessionId,
      signature,
      config.signingKey
    );
    if (!signatureValid) {
      return res.status(400).json({
        error: "Payment signature verification failed.",
        code: "INVALID_SIGNATURE"
      });
    }
    try {
      const retrieveFn = adapters.retrievePayment ?? retrieveZohoPayment;
      const retrieved = await retrieveFn(config, paymentId);
      if (ledger && (order.providerAccountId !== config.accountId || config.env !== "sandbox")) return res.status(409).json({ error: "Provider account mismatch." });
      if (retrieved.paymentId !== paymentId) return res.status(409).json({ error: "Provider payment reference mismatch." });
      const evidence = { ...retrieved };
      const applied = ledger ? await ledger.apply(orderId, evidence, config.env) : null;
      const outcome = applied ? applied.outcome : reconcileProviderPaymentStatus(order, evidence);
      if (applied) Object.assign(order, applied.order);
      else orderStore.rememberOrder(order);
      if (!outcome) return res.status(200).json(formatPublicOrderConfirmation(order));
      if (!outcome.ok) {
        return res.status(outcome.statusCode).json({
          verified: false,
          code: outcome.code,
          error: outcome.message,
          paymentStatus: order.status,
          order: formatPublicOrderConfirmation(order)
        });
      }
      if (order.status === "paid") {
        const updated = await orderStore.runExactlyOnceDownstreamSync(order, db, adapters);
        Object.assign(order, updated);
      }
      return res.status(200).json(formatPublicOrderConfirmation(order));
    } catch (error) {
      if (error instanceof ZohoPaymentsApiError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      return res.status(502).json({
        error: "Could not confirm payment with Zoho Payments. Please refresh status or contact support with your payment ID."
      });
    }
  }));
  router.get("/orders", asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!caller?.uid) {
      return res.status(401).json({
        error: "Sign in with your Astralink account to view your orders.",
        code: "UNAUTHENTICATED"
      });
    }
    const ownedOrders = await orderStore.listOrdersForOwner(db, caller.uid, 50);
    return res.status(200).json({
      orders: ownedOrders.filter((order) => order.orderType === "plan").map(formatAccountOrderSummary)
    });
  }));
  router.get("/orders/:orderId", asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!caller?.uid) {
      return res.status(401).json({
        error: "Sign in with your Astralink account to view order status.",
        code: "UNAUTHENTICATED"
      });
    }
    const orderId = sanitizeString2(req.params.orderId, 64);
    const order = await orderStore.loadOrder(db, orderId);
    if (!order) {
      return res.status(404).json({ error: "Order not found.", code: "ORDER_NOT_FOUND" });
    }
    if (order.orderType !== "plan" || !order.userId || order.userId !== caller.uid) {
      return res.status(403).json({
        error: "You do not have permission to view this order.",
        code: "WRONG_OWNER"
      });
    }
    return res.status(200).json({ order: formatPublicOrderConfirmation(order) });
  }));
  router.post("/orders/:orderId/sync-retry", asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!caller?.uid) {
      return res.status(401).json({
        error: "Sign in with your Astralink account to retry order synchronization.",
        code: "UNAUTHENTICATED"
      });
    }
    const orderId = sanitizeString2(req.params.orderId, 64);
    const order = await orderStore.loadOrder(db, orderId);
    if (!order) {
      return res.status(404).json({ error: "Order not found.", code: "ORDER_NOT_FOUND" });
    }
    if (order.orderType !== "plan" || !order.userId || order.userId !== caller.uid) {
      return res.status(403).json({
        error: "You do not have permission to retry sync for this order.",
        code: "WRONG_OWNER"
      });
    }
    if (order.status !== "paid") {
      return res.status(409).json({
        error: "Only server-verified paid orders can run downstream fulfillment synchronization.",
        code: "ORDER_NOT_PAID"
      });
    }
    const updated = await orderStore.runExactlyOnceDownstreamSync(order, db, adapters);
    return res.status(200).json({
      retried: true,
      order: formatPublicOrderConfirmation(updated)
    });
  }));
  router.post("/sessions/:orderId/cancel", asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!caller?.uid) {
      return res.status(401).json({
        error: "Authentication is required to cancel a checkout session.",
        code: "UNAUTHENTICATED"
      });
    }
    const orderId = sanitizeString2(req.params.orderId, 64);
    const order = await orderStore.loadOrder(db, orderId);
    if (!order) {
      return res.status(404).json({ error: "Order session not found.", code: "ORDER_NOT_FOUND" });
    }
    if (order.orderType !== "plan" || !order.userId || order.userId !== caller.uid) {
      return res.status(403).json({ error: "Forbidden.", code: "WRONG_OWNER" });
    }
    if (order.status === "paid" || order.status === "refunded") {
      return res.status(409).json({
        error: "A paid or refunded order cannot be cancelled as an unpaid session.",
        code: "ORDER_ALREADY_SETTLED"
      });
    }
    if (ledger) {
      const cancelled = await ledger.cancel(orderId, caller.uid);
      return cancelled ? res.json({ cancelled: true, order: formatPublicOrderConfirmation(cancelled) }) : res.status(409).json({ error: "Order already settled." });
    }
    order.status = "cancelled";
    order.lastFailureReason = "Checkout window was closed before payment completed.";
    order.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    orderStore.rememberOrder(order);
    orderStore.persistOrderBestEffort(db, order);
    return res.status(200).json({
      cancelled: true,
      order: formatPublicOrderConfirmation(order)
    });
  }));
  return router;
}

// server/zoho-books/router.ts
import express4 from "express";
import { getAuth as getAuth2 } from "firebase-admin/auth";
var ADMIN_EMAIL = "astralinkpublishing@gmail.com";
function sanitizeString3(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}
function isAdminUser(user) {
  return Boolean(
    user && typeof user.email === "string" && user.email.toLowerCase() === ADMIN_EMAIL && user.email_verified === true
  );
}
async function verifyInvoiceAccess(db, orderStore, user, invoiceId, expectedOrderId) {
  if (isAdminUser(user)) return true;
  const owns = (order) => Boolean(order && order.orderType === "plan" && order.userId === user.uid && order.zohoBooksInvoiceId === invoiceId && (order.status === "paid" || order.status === "refunded") && order.paymentId);
  if (expectedOrderId) {
    if (!/^[a-zA-Z0-9_-]{6,64}$/.test(expectedOrderId)) return false;
    return owns(await orderStore.loadOrder(db, expectedOrderId));
  }
  const orders = await orderStore.listOrdersForOwner(db, user.uid, 100);
  return orders.some(owns);
}
function createZohoBooksRouter(firebaseApp, db, options = {}) {
  const router = express4.Router();
  const orderStore = options.orderStore ?? defaultPaymentOrderStore;
  router.use(express4.json({ limit: "64kb" }));
  const requireFirebaseAuth = async (req, res, next) => {
    const authHeader = req.header("Authorization") || "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match?.[1]) {
      return res.status(401).json({
        error: "Authentication required. Please sign in to access Zoho Books billing."
      });
    }
    try {
      const decoded = options.tokenVerifier ? await options.tokenVerifier(match[1].trim()) : await getAuth2(firebaseApp).verifyIdToken(match[1].trim());
      if (!decoded?.uid) {
        return res.status(401).json({
          error: "Your session has expired. Please sign in again to continue."
        });
      }
      req.firebaseUser = decoded;
      return next();
    } catch {
      return res.status(401).json({
        error: "Your session has expired. Please sign in again to continue."
      });
    }
  };
  router.get("/config", (_req, res) => {
    const config = loadZohoBooksConfig();
    const status = evaluateZohoBooksConfig(config);
    return res.status(200).json({
      configured: status.configured,
      domain: config.domain,
      missingVars: status.missingVars
    });
  });
  router.post(
    "/invoices",
    requireFirebaseAuth,
    (_req, res) => res.status(403).json({
      error: "Invoices are generated by the verified order service. Use the order status or sync retry.",
      code: "DIRECT_INVOICE_CREATION_DISABLED"
    })
  );
  router.get("/invoices/:invoiceId", requireFirebaseAuth, asyncRoute(async (req, res) => {
    const config = loadZohoBooksConfig();
    const status = evaluateZohoBooksConfig(config);
    if (!status.configured) {
      return res.status(503).json({
        error: "Zoho Books API is not configured on the server.",
        missingVars: status.missingVars
      });
    }
    const invoiceId = sanitizeString3(req.params.invoiceId, 64);
    const orderId = sanitizeString3(req.query.orderId, 64);
    if (!isValidZohoBooksInvoiceId(invoiceId)) {
      return res.status(400).json({ error: "Invalid invoice identifier." });
    }
    const allowed = await verifyInvoiceAccess(
      db,
      orderStore,
      req.firebaseUser,
      invoiceId,
      orderId || void 0
    );
    if (!allowed) {
      return res.status(403).json({ error: "You do not have permission to view this invoice." });
    }
    try {
      const invoice = await getZohoBooksInvoice(config, invoiceId);
      return res.status(200).json({ invoice });
    } catch (error) {
      if (error instanceof ZohoBooksApiError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      return res.status(502).json({ error: "Could not retrieve Zoho Books invoice details." });
    }
  }));
  router.get(
    "/invoices/:invoiceId/pdf",
    requireFirebaseAuth,
    asyncRoute(async (req, res) => {
      const config = loadZohoBooksConfig();
      const status = evaluateZohoBooksConfig(config);
      if (!status.configured) {
        return res.status(503).json({
          error: "Zoho Books API is not configured on the server.",
          missingVars: status.missingVars
        });
      }
      const invoiceId = sanitizeString3(req.params.invoiceId, 64);
      const orderId = sanitizeString3(req.query.orderId, 64);
      if (!isValidZohoBooksInvoiceId(invoiceId)) {
        return res.status(400).json({ error: "Invalid invoice identifier." });
      }
      const allowed = await verifyInvoiceAccess(
        db,
        orderStore,
        req.firebaseUser,
        invoiceId,
        orderId || void 0
      );
      if (!allowed) {
        return res.status(403).json({ error: "You do not have permission to download this invoice." });
      }
      try {
        const pdfBuffer = await fetchZohoBooksInvoicePdf(config, invoiceId);
        const safeFilename = `Astralink-Invoice-${invoiceId.replace(/[^a-zA-Z0-9_-]/g, "")}.pdf`;
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${safeFilename}"`);
        return res.status(200).send(pdfBuffer);
      } catch (error) {
        if (error instanceof ZohoBooksApiError) {
          return res.status(error.statusCode).json({ error: error.message });
        }
        return res.status(502).json({ error: "Could not download invoice PDF from Zoho Books." });
      }
    })
  );
  return router;
}

// server/medusa/router.ts
import express5 from "express";

// server/medusa/ordersService.ts
var ALLOWED_FULFILMENT_TRANSITIONS = {
  pending_payment: ["confirmed", "cancelled"],
  confirmed: ["processing", "packed", "cancelled"],
  processing: ["packed", "cancelled"],
  packed: ["shipped", "cancelled"],
  shipped: ["delivered", "returned"],
  delivered: ["returned"],
  cancelled: [],
  returned: []
};
function isValidTrackingUrl(raw) {
  if (!raw) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}
function canCustomerRequestCancel(order) {
  return ["pending_payment", "confirmed", "processing", "packed"].includes(order.fulfilmentStatus) && !order.customerRequest;
}
function canCustomerRequestReturn(order) {
  const hasPhysical = order.items.some(
    (item) => item.format === "paperback" || item.format === "hardcover"
  );
  return hasPhysical && order.fulfilmentStatus === "delivered" && !order.customerRequest;
}
function evaluateDigitalEntitlementEligibility(order) {
  return order.paymentStatus === "paid" && order.fulfilmentStatus !== "cancelled" && order.fulfilmentStatus !== "returned";
}
function applyAdminFulfilmentAction(order, action, actorLabel) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  if (action.action === "record_offline_payment") {
    if (!Number.isFinite(action.amountInr) || action.amountInr <= 0 || action.amountInr > order.totalInr) {
      return { ok: false, statusCode: 400, error: "Offline payment amount must be positive and not exceed order total." };
    }
    const nextPaid = Math.min(order.totalInr, Number((order.paidAmountInr + action.amountInr).toFixed(2)));
    const nextOutstanding = Math.max(0, Number((order.totalInr - nextPaid).toFixed(2)));
    const nextPaymentStatus = nextOutstanding === 0 ? "paid" : "partially_paid";
    const nextFulfilment = order.fulfilmentStatus === "pending_payment" && nextPaymentStatus === "paid" ? "confirmed" : order.fulfilmentStatus;
    const updatedEntitlements = order.digitalEntitlements.map(
      (ent) => nextPaymentStatus === "paid" && ent.status === "locked" ? { ...ent, status: "eligible" } : ent
    );
    return {
      ok: true,
      order: {
        ...order,
        paidAmountInr: nextPaid,
        outstandingBalanceInr: nextOutstanding,
        paymentStatus: nextPaymentStatus,
        fulfilmentStatus: nextFulfilment,
        digitalEntitlements: updatedEntitlements,
        shipmentUpdates: [
          ...order.shipmentUpdates,
          {
            status: nextFulfilment,
            note: `Authorized offline payment recorded (\u20B9${action.amountInr}, ref: ${action.reference.trim().slice(0, 64)}).`,
            actor: actorLabel,
            timestamp: now
          }
        ],
        updatedAt: now
      }
    };
  }
  if (action.action === "issue_digital") {
    if (!evaluateDigitalEntitlementEligibility(order)) {
      return {
        ok: false,
        statusCode: 409,
        error: "Digital eBook entitlement cannot be issued until full payment is verified."
      };
    }
    if (order.digitalEntitlements.length === 0) {
      return { ok: false, statusCode: 400, error: "This order does not contain any eBook editions." };
    }
    const alreadyIssued = order.digitalEntitlements.every((e) => e.status === "issued");
    if (alreadyIssued) {
      return { ok: false, statusCode: 409, error: "Digital access has already been issued for this order." };
    }
    const updatedEntitlements = order.digitalEntitlements.map((ent, idx) => ({
      ...ent,
      status: "issued",
      issuedAt: ent.issuedAt || now,
      accessCodeRef: ent.accessCodeRef || `ENT-${order.orderNumber}-${idx + 1}`
    }));
    return {
      ok: true,
      order: {
        ...order,
        digitalEntitlements: updatedEntitlements,
        shipmentUpdates: [
          ...order.shipmentUpdates,
          {
            status: order.fulfilmentStatus,
            note: "Verified eBook library entitlement issued.",
            actor: actorLabel,
            timestamp: now
          }
        ],
        updatedAt: now
      }
    };
  }
  if (action.action === "revoke_digital") {
    if (order.digitalEntitlements.length === 0) {
      return { ok: false, statusCode: 400, error: "This order does not contain any eBook editions." };
    }
    return {
      ok: true,
      order: {
        ...order,
        digitalEntitlements: order.digitalEntitlements.map((ent) => ({
          ...ent,
          status: "revoked",
          revokedAt: now
        })),
        shipmentUpdates: [
          ...order.shipmentUpdates,
          {
            status: order.fulfilmentStatus,
            note: action.reason?.trim() || "Digital entitlement revoked by administrator.",
            actor: actorLabel,
            timestamp: now
          }
        ],
        updatedAt: now
      }
    };
  }
  if (action.action === "request_refund") {
    if (order.paidAmountInr <= 0) {
      return { ok: false, statusCode: 409, error: "Refund requests require a paid or partially paid order." };
    }
    if (!Number.isFinite(action.amountInr) || action.amountInr <= 0 || action.amountInr > order.paidAmountInr) {
      return { ok: false, statusCode: 400, error: "Refund amount must be positive and cannot exceed paid amount." };
    }
    if (!action.reason.trim()) {
      return { ok: false, statusCode: 400, error: "Refund reason is required." };
    }
    return {
      ok: true,
      order: {
        ...order,
        paymentStatus: "refund_requested",
        refundRequest: {
          amountInr: Number(action.amountInr.toFixed(2)),
          reason: action.reason.trim().slice(0, 300),
          status: "requested",
          requestedAt: now,
          financialSettlementExecuted: false
        },
        updatedAt: now
      }
    };
  }
  if (action.action === "resolve_refund") {
    if (!order.refundRequest || order.refundRequest.status !== "requested") {
      return { ok: false, statusCode: 409, error: "No pending refund request exists on this order." };
    }
    const approved = Boolean(action.approve);
    const fullRefund = approved && order.refundRequest.amountInr >= order.paidAmountInr;
    return {
      ok: true,
      order: {
        ...order,
        paymentStatus: approved ? fullRefund ? "refunded" : "partially_refunded" : order.outstandingBalanceInr === 0 ? "paid" : "partially_paid",
        refundRequest: {
          ...order.refundRequest,
          status: approved ? "approved" : "rejected",
          resolvedAt: now,
          financialSettlementExecuted: false
        },
        shipmentUpdates: [
          ...order.shipmentUpdates,
          {
            status: order.fulfilmentStatus,
            note: approved ? "Refund eligibility approved (manual/deferred financial settlement)." : action.note?.trim() || "Refund request declined.",
            actor: actorLabel,
            timestamp: now
          }
        ],
        updatedAt: now
      }
    };
  }
  const targetMap = {
    confirm: "confirmed",
    process: "processing",
    pack: "packed",
    ship: "shipped",
    deliver: "delivered",
    cancel: "cancelled",
    mark_returned: "returned"
  };
  const target = targetMap[action.action];
  const allowed = ALLOWED_FULFILMENT_TRANSITIONS[order.fulfilmentStatus] || [];
  if (!allowed.includes(target)) {
    return {
      ok: false,
      statusCode: 409,
      error: `Cannot transition order fulfilment from "${order.fulfilmentStatus}" to "${target}".`
    };
  }
  if ((target === "shipped" || target === "delivered") && order.paymentStatus === "pending_payment") {
    return {
      ok: false,
      statusCode: 409,
      error: "Cannot ship or deliver an order with pending payment."
    };
  }
  if (action.action === "ship") {
    if (!action.courierName.trim() || !action.trackingNumber.trim()) {
      return { ok: false, statusCode: 400, error: "Courier name and tracking number are required to ship." };
    }
    if (!isValidTrackingUrl(action.trackingUrl)) {
      return { ok: false, statusCode: 400, error: "Tracking URL must use HTTPS." };
    }
  }
  if ((action.action === "cancel" || action.action === "mark_returned") && !action.reason.trim()) {
    return { ok: false, statusCode: 400, error: "A reason is required for cancellation or return." };
  }
  const note = action.action === "ship" ? action.note?.trim() || `Shipped via ${action.courierName.trim()} (${action.trackingNumber.trim()}).` : action.action === "cancel" ? `Cancelled: ${action.reason.trim()}` : action.action === "mark_returned" ? `Marked returned: ${action.reason.trim()}` : action.note?.trim() || `Fulfilment status updated to ${target}.`;
  return {
    ok: true,
    order: {
      ...order,
      fulfilmentStatus: target,
      ...action.action === "ship" ? {
        courierName: action.courierName.trim().slice(0, 80),
        trackingNumber: action.trackingNumber.trim().slice(0, 80),
        ...action.trackingUrl ? { trackingUrl: action.trackingUrl.trim().slice(0, 300) } : {},
        dispatchedAt: now
      } : {},
      ...action.action === "deliver" ? { deliveredAt: now } : {},
      ...action.action === "cancel" ? {
        cancelledAt: now,
        cancelReason: action.reason.trim().slice(0, 300),
        digitalEntitlements: order.digitalEntitlements.map((e) => ({
          ...e,
          status: "revoked",
          revokedAt: now
        }))
      } : {},
      shipmentUpdates: [
        ...order.shipmentUpdates,
        {
          status: target,
          note,
          ...action.action === "ship" ? {
            courierName: action.courierName.trim().slice(0, 80),
            trackingNumber: action.trackingNumber.trim().slice(0, 80)
          } : {},
          actor: actorLabel,
          timestamp: now
        }
      ],
      updatedAt: now
    }
  };
}

// server/medusa/router.ts
var SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{6,120}$/;
var VARIANT_ID_PATTERN = /^variant_[A-Za-z0-9_-]{1,120}$/;
var SAFE_RECORD_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
function sanitizeString4(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}
function isValidEmail3(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
function isValidCartId(value) {
  return SAFE_ID_PATTERN.test(value);
}
function buildCustomerMetadata(customerRaw, applicationId) {
  const customer = customerRaw && typeof customerRaw === "object" ? customerRaw : {};
  const entries = [
    ["application_id", sanitizeString4(applicationId, 64)],
    ["author_name", sanitizeString4(customer.name, 200)],
    ["author_phone", sanitizeString4(customer.phone, 50)],
    ["author_whatsapp", sanitizeString4(customer.whatsapp, 50)],
    ["book_title", sanitizeString4(customer.bookTitle, 200)],
    ["manuscript_status", sanitizeString4(customer.manuscriptStatus, 120)],
    ["genre", sanitizeString4(customer.genre, 100)],
    ["language", sanitizeString4(customer.language, 60)],
    ["pen_name", sanitizeString4(customer.penName, 200)],
    ["word_count", sanitizeString4(customer.wordCount, 100)],
    ["publish_timeline", sanitizeString4(customer.publishTimeline, 100)],
    ["message", sanitizeString4(customer.message, 1e3)]
  ];
  const result = {};
  for (const [key3, val] of entries) {
    if (val) result[key3] = val;
  }
  return result;
}
var PROMO_CODE_PATTERN = /^[A-Za-z0-9_-]{3,40}$/;
async function loadShippingConfigFromDb(db) {
  if (!db) return DEFAULT_SHIPPING_CONFIG;
  try {
    const snap = await db.doc("commerce_shipping_config/default").get();
    if (!snap.exists) return DEFAULT_SHIPPING_CONFIG;
    const data = snap.data();
    return {
      zones: Array.isArray(data?.zones) && data.zones.length > 0 ? data.zones : DEFAULT_SHIPPING_CONFIG.zones,
      dispatch: data?.dispatch ? { ...DEFAULT_SHIPPING_CONFIG.dispatch, ...data.dispatch } : DEFAULT_SHIPPING_CONFIG.dispatch
    };
  } catch {
    return DEFAULT_SHIPPING_CONFIG;
  }
}
function resolveAllowedStoreOrigins() {
  const origins = /* @__PURE__ */ new Set([
    "https://books.astralink.in",
    "https://astralink.in",
    "https://www.astralink.in"
  ]);
  const rawEntries = [
    process.env.VITE_ASTRALINK_BOOKSTORE_ORIGIN || "",
    process.env.VITE_ASTRALINK_PUBLISHING_ORIGIN || "",
    ...(process.env.ASTRALINK_BOOKSTORE_ORIGINS || "").split(",")
  ];
  for (const entry of rawEntries) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        origins.add(parsed.origin);
      }
    } catch {
    }
  }
  if (process.env.NODE_ENV !== "production") {
    origins.add("http://localhost:3000");
    origins.add("http://127.0.0.1:3000");
    origins.add("http://localhost:5173");
    origins.add("http://127.0.0.1:5173");
  }
  return origins;
}
function createMedusaStoreRouter(options = {}) {
  const router = express5.Router();
  const allowedStoreOrigins = resolveAllowedStoreOrigins();
  const intentStore = options.intentStore ?? defaultPurchaseIntentStore;
  const orderStore = options.orderStore ?? defaultPaymentOrderStore;
  const commerceOrdersMemory = options.commerceOrdersMemory ?? /* @__PURE__ */ new Map();
  const verifyToken = options.tokenVerifier ?? createFirebaseTokenVerifier(options.firebaseApp);
  router.use((req, res, next) => {
    const origin = req.get("origin");
    if (origin) {
      const hostOrigin = `${req.protocol}://${req.get("host") || ""}`;
      if (origin === hostOrigin || allowedStoreOrigins.has(origin)) {
        res.set("Access-Control-Allow-Origin", origin);
        res.set("Vary", "Origin");
        res.set("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept");
        res.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
      }
    }
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    return next();
  });
  router.use(express5.json({ limit: "64kb" }));
  router.get("/config", (_req, res) => {
    const config = loadMedusaStoreConfig();
    const status = evaluateMedusaStoreConfig(config);
    const bookstoreStatus = evaluateMedusaBookstoreConfig(config);
    return res.status(200).json({
      configured: status.configured,
      bookstoreConfigured: bookstoreStatus.configured,
      currencyCode: config.currencyCode.toUpperCase(),
      hasRegionOverride: Boolean(config.regionId),
      missingVars: status.missingVars
    });
  });
  router.get("/health", asyncRoute(async (_req, res) => {
    const health = await checkMedusaBackendHealth();
    const httpStatus = health.status === "ok" ? 200 : health.reachable ? 200 : 503;
    return res.status(httpStatus).json(health);
  }));
  router.get("/plans", asyncRoute(async (req, res) => {
    const forceRefresh = req.query.refresh === "true" || req.query.refresh === "1";
    const catalog = await fetchPublishingPlansCatalog({ forceRefresh });
    return res.status(200).json(catalog);
  }));
  router.get("/customers/me", asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!token || !caller?.uid) {
      return res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
    }
    const config = loadMedusaStoreConfig();
    const status = evaluateMedusaStoreConfig(config);
    if (!status.configured) {
      return res.status(503).json({
        synced: false,
        configured: false,
        error: "Medusa customer identity service is not configured on the server.",
        code: "MEDUSA_CONFIG_INCOMPLETE",
        missingVars: status.missingVars
      });
    }
    try {
      const result = await getMedusaCustomerIdentity(config, token);
      return res.status(200).json({ ...result, configured: true, uid: caller.uid });
    } catch (error) {
      if (error instanceof MedusaStoreApiError) {
        return res.status(error.statusCode).json({
          synced: false,
          error: error.message,
          code: error.medusaType || "customer_lookup_failed"
        });
      }
      return res.status(503).json({
        synced: false,
        error: "Unable to check Medusa customer identity right now.",
        code: "customer_lookup_failed"
      });
    }
  }));
  router.post("/customers/sync", asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!token || !caller?.uid) {
      return res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
    }
    const config = loadMedusaStoreConfig();
    const status = evaluateMedusaStoreConfig(config);
    if (!status.configured) {
      return res.status(503).json({
        synced: false,
        configured: false,
        error: "Medusa customer identity service is not configured on the server.",
        code: "MEDUSA_CONFIG_INCOMPLETE",
        missingVars: status.missingVars
      });
    }
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const displayName = sanitizeString4(body.displayName, 120);
    const phone = sanitizeString4(body.phone, 24);
    try {
      const result = await syncMedusaCustomerIdentity(config, token, {
        ...displayName ? { displayName } : {},
        ...phone ? { phone } : {}
      });
      return res.status(200).json({ ...result, configured: true, uid: caller.uid });
    } catch (error) {
      if (error instanceof MedusaStoreApiError) {
        return res.status(error.statusCode).json({
          synced: false,
          error: error.message,
          code: error.medusaType || "customer_sync_failed"
        });
      }
      return res.status(503).json({
        synced: false,
        error: "Unable to sync Medusa customer identity right now.",
        code: "customer_sync_failed"
      });
    }
  }));
  router.post("/bookstore/cart", asyncRoute(async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const forbiddenPriceFields = [
      "price",
      "unitPrice",
      "unit_price",
      "amount",
      "subtotal",
      "total",
      "taxTotal",
      "shippingInr",
      "discountTotal"
    ];
    const tamperingError = detectClientPriceOrGateTampering(body) || (forbiddenPriceFields.some((key3) => key3 in body) ? "Client-supplied pricing fields are not accepted; prices are computed server-side by Medusa." : null);
    if (tamperingError) {
      return res.status(400).json({
        error: tamperingError,
        code: "PRICE_MANIPULATION_DETECTED"
      });
    }
    const token = extractBearerToken(req);
    let ownerUid = "guest";
    let ownerEmail;
    if (token) {
      const caller = await verifyToken(token);
      if (!caller?.uid) {
        return res.status(401).json({ error: "Invalid or expired authentication token.", code: "UNAUTHENTICATED" });
      }
      ownerUid = caller.uid;
      ownerEmail = caller.email;
    }
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 50) {
      return res.status(400).json({
        error: "Provide between 1 and 50 Bookstore items to prepare a cart.",
        code: "INVALID_BOOKSTORE_CART_ITEMS"
      });
    }
    const validatedItems = [];
    const seenVariants = /* @__PURE__ */ new Map();
    for (const raw of rawItems) {
      if (!raw || typeof raw !== "object") {
        return res.status(400).json({ error: "Invalid Bookstore cart item.", code: "INVALID_BOOKSTORE_CART_ITEMS" });
      }
      const entry = raw;
      if (forbiddenPriceFields.some((key3) => key3 in entry)) {
        return res.status(400).json({
          error: "Client-supplied item pricing fields are not accepted.",
          code: "PRICE_MANIPULATION_DETECTED"
        });
      }
      const variantId = sanitizeString4(entry.variantId, 128);
      const quantity = entry.quantity;
      const bookId = sanitizeString4(entry.bookId, 80);
      const editionId = sanitizeString4(entry.editionId, 80);
      const rawFormat = sanitizeString4(entry.format, 20).toLowerCase();
      const format = rawFormat === "ebook" || rawFormat === "hardcover" || rawFormat === "paperback" ? rawFormat : void 0;
      const weightGrams = typeof entry.weightGrams === "number" && Number.isFinite(entry.weightGrams) && entry.weightGrams >= 0 && entry.weightGrams <= 2e4 ? Math.round(entry.weightGrams) : void 0;
      if (!VARIANT_ID_PATTERN.test(variantId) || typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 20 || bookId && !SAFE_RECORD_ID_PATTERN.test(bookId) || editionId && !SAFE_RECORD_ID_PATTERN.test(editionId)) {
        return res.status(400).json({
          error: "Each Bookstore item must include a valid Medusa variantId and quantity (1-20).",
          code: "INVALID_BOOKSTORE_CART_ITEMS"
        });
      }
      const existingIndex = seenVariants.get(variantId);
      if (existingIndex !== void 0) {
        validatedItems[existingIndex].quantity = Math.min(
          20,
          validatedItems[existingIndex].quantity + quantity
        );
      } else {
        seenVariants.set(variantId, validatedItems.length);
        validatedItems.push({
          variantId,
          quantity,
          ...bookId ? { bookId } : {},
          ...editionId ? { editionId } : {},
          ...format ? { format } : {},
          ...weightGrams !== void 0 ? { weightGrams } : {},
          ...entry.isAuthorCopy === true ? { isAuthorCopy: true } : {}
        });
      }
    }
    const guestCartId = sanitizeString4(body.guestCartId, 120);
    if (guestCartId && !isValidCartId(guestCartId)) {
      return res.status(400).json({ error: "Invalid guest cart identifier.", code: "INVALID_INPUT" });
    }
    const promoCode = sanitizeString4(body.promoCode, 40).toUpperCase();
    if (promoCode && !PROMO_CODE_PATTERN.test(promoCode)) {
      return res.status(400).json({ error: "Invalid promo code format.", code: "INVALID_PROMO_CODE" });
    }
    let shippingAddress;
    if (body.shippingAddress && typeof body.shippingAddress === "object") {
      const addr = body.shippingAddress;
      const pincode = sanitizeString4(addr.pincode, 10);
      if (pincode && !isValidIndianPincode(pincode)) {
        return res.status(400).json({ error: "Enter a valid 6-digit Indian PIN code.", code: "INVALID_PINCODE" });
      }
      shippingAddress = {
        ...pincode ? { pincode } : {},
        ...sanitizeString4(addr.city, 80) ? { city: sanitizeString4(addr.city, 80) } : {},
        ...sanitizeString4(addr.state, 80) ? { state: sanitizeString4(addr.state, 80) } : {},
        ...sanitizeString4(addr.line1, 160) ? { line1: sanitizeString4(addr.line1, 160) } : {}
      };
    }
    const config = loadMedusaStoreConfig();
    const bookstoreStatus = evaluateMedusaBookstoreConfig(config);
    if (!bookstoreStatus.configured) {
      return res.status(503).json({
        error: "Medusa Bookstore sales channel is not configured on the server.",
        code: "MEDUSA_BOOKSTORE_CONFIG_INCOMPLETE",
        missingVars: bookstoreStatus.missingVars
      });
    }
    let medusaCustomerId;
    if (token && ownerUid !== "guest") {
      try {
        const synced = await syncMedusaCustomerIdentity(config, token, {});
        medusaCustomerId = synced.customer.id || void 0;
      } catch {
      }
    }
    const shippingConfig = await loadShippingConfigFromDb(options.db);
    try {
      const cart = await prepareMedusaBookstoreCart(config, {
        ownerUid,
        email: ownerEmail,
        medusaCustomerId,
        ...ownerUid !== "guest" && guestCartId ? { guestCartId } : {},
        ...promoCode ? { promoCode } : {},
        ...shippingAddress ? { shippingAddress } : {},
        shippingConfig,
        items: validatedItems
      });
      return res.status(200).json(cart);
    } catch (error) {
      if (error instanceof MedusaStoreApiError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.medusaType || "bookstore_cart_failed"
        });
      }
      return res.status(503).json({
        error: "Unable to prepare Bookstore cart right now.",
        code: "bookstore_cart_failed"
      });
    }
  }));
  router.post("/bookstore/cart/:cartId/promotions", asyncRoute(async (req, res) => {
    const cartId = sanitizeString4(req.params.cartId, 120);
    if (!isValidCartId(cartId)) {
      return res.status(400).json({ error: "Invalid cart identifier.", code: "INVALID_INPUT" });
    }
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const code = sanitizeString4(body.code, 40).toUpperCase();
    if (!PROMO_CODE_PATTERN.test(code)) {
      return res.status(400).json({ error: "Enter a valid promotion code.", code: "INVALID_PROMO_CODE" });
    }
    const token = extractBearerToken(req);
    let ownerUid = "guest";
    if (token) {
      const caller = await verifyToken(token);
      if (!caller?.uid) return res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
      ownerUid = caller.uid;
    }
    try {
      const cart = await applyMedusaBookstoreCartPromo(loadMedusaStoreConfig(), cartId, code, ownerUid);
      return res.status(200).json(cart);
    } catch (error) {
      if (error instanceof MedusaStoreApiError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.medusaType || "promo_failed" });
      }
      return res.status(503).json({ error: "Unable to apply promo code right now.", code: "promo_failed" });
    }
  }));
  router.delete("/bookstore/cart/:cartId/promotions/:code", asyncRoute(async (req, res) => {
    const cartId = sanitizeString4(req.params.cartId, 120);
    const code = sanitizeString4(req.params.code, 40).toUpperCase();
    if (!isValidCartId(cartId) || !PROMO_CODE_PATTERN.test(code)) {
      return res.status(400).json({ error: "Invalid cart or promotion code.", code: "INVALID_INPUT" });
    }
    const token = extractBearerToken(req);
    let ownerUid = "guest";
    if (token) {
      const caller = await verifyToken(token);
      if (!caller?.uid) return res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
      ownerUid = caller.uid;
    }
    try {
      const cart = await removeMedusaBookstoreCartPromo(loadMedusaStoreConfig(), cartId, code, ownerUid);
      return res.status(200).json(cart);
    } catch (error) {
      if (error instanceof MedusaStoreApiError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.medusaType || "promo_failed" });
      }
      return res.status(503).json({ error: "Unable to remove promo code right now.", code: "promo_failed" });
    }
  }));
  router.post("/bookstore/shipping-quote", asyncRoute(async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    if ("shippingInr" in body || "total" in body || "taxTotal" in body) {
      return res.status(400).json({
        error: "Client-supplied shipping or total overrides are not accepted.",
        code: "PRICE_MANIPULATION_DETECTED"
      });
    }
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 50) {
      return res.status(400).json({
        error: "Provide between 1 and 50 items to calculate shipping.",
        code: "INVALID_INPUT"
      });
    }
    const subtotalInr = Number(body.subtotalInr ?? 0);
    if (!Number.isFinite(subtotalInr) || subtotalInr < 0 || subtotalInr > 1e7) {
      return res.status(400).json({ error: "Invalid subtotalInr value.", code: "INVALID_INPUT" });
    }
    const items = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== "object") {
        return res.status(400).json({ error: "Invalid shipping item.", code: "INVALID_INPUT" });
      }
      const entry = raw;
      const fmt = sanitizeString4(entry.format, 20).toLowerCase();
      const format = fmt === "ebook" ? "ebook" : fmt === "hardcover" ? "hardcover" : "paperback";
      const qty = Number(entry.quantity ?? 1);
      if (!Number.isInteger(qty) || qty < 1 || qty > 200) {
        return res.status(400).json({ error: "Item quantity must be between 1 and 200.", code: "INVALID_INPUT" });
      }
      const weightGrams = typeof entry.weightGrams === "number" && Number.isFinite(entry.weightGrams) && entry.weightGrams >= 0 && entry.weightGrams <= 2e4 ? Math.round(entry.weightGrams) : void 0;
      items.push({
        format,
        quantity: qty,
        ...weightGrams !== void 0 ? { weightGrams } : {},
        ...entry.isAuthorCopy === true ? { isAuthorCopy: true } : {}
      });
    }
    const pincode = sanitizeString4(body.pincode, 10);
    const shippingConfig = await loadShippingConfigFromDb(options.db);
    const quote = calculateShippingQuote({
      pincode,
      subtotalInr,
      items,
      config: shippingConfig
    });
    return res.status(200).json({
      quote,
      dispatch: {
        originWarehouseName: shippingConfig.dispatch.originWarehouseName,
        handlingHours: shippingConfig.dispatch.handlingHours,
        cutoffTimeIst: shippingConfig.dispatch.cutoffTimeIst
      }
    });
  }));
  async function loadCustomerOwnedOrders(ownerUid, firebaseBearerToken) {
    const byId = /* @__PURE__ */ new Map();
    const config = loadMedusaStoreConfig();
    if (evaluateMedusaStoreConfig(config).configured) {
      const medusaOrders = await fetchCustomerMedusaOrders(config, firebaseBearerToken, ownerUid);
      for (const order of medusaOrders) {
        if (order.id) byId.set(order.id, order);
      }
    }
    if (options.db) {
      try {
        const snap = await options.db.collection("commerce_orders").where("ownerUid", "==", ownerUid).limit(100).get();
        for (const docSnap of snap.docs) {
          const data = docSnap.data();
          if (data && data.ownerUid === ownerUid) {
            const existing = byId.get(docSnap.id);
            byId.set(docSnap.id, existing ? { ...existing, ...data, id: docSnap.id } : { ...data, id: docSnap.id });
          }
        }
      } catch {
      }
    }
    for (const [id2, rec] of commerceOrdersMemory.entries()) {
      if (rec.ownerUid === ownerUid) {
        byId.set(id2, { ...rec, id: id2 });
      }
    }
    return Array.from(byId.values()).map((order) => ({
      ...order,
      // Never leak private file URLs or grant issued status before verified payment
      digitalEntitlements: (order.digitalEntitlements || []).map((ent) => {
        const eligible = evaluateDigitalEntitlementEligibility(order);
        return {
          ...ent,
          status: !eligible ? ent.status === "revoked" ? "revoked" : "locked" : ent.status,
          accessCodeRef: eligible && ent.status === "issued" ? ent.accessCodeRef : void 0
        };
      })
    })).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  }
  router.get("/orders", asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!token || !caller?.uid) {
      return res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
    }
    const orders = await loadCustomerOwnedOrders(caller.uid, token);
    return res.status(200).json({
      orders: orders.map((order) => ({
        ...order,
        canRequestCancel: canCustomerRequestCancel(order),
        canRequestReturn: canCustomerRequestReturn(order)
      }))
    });
  }));
  router.post("/orders/:orderId/request", asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!token || !caller?.uid) {
      return res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
    }
    const orderId = sanitizeString4(req.params.orderId, 120);
    if (!SAFE_RECORD_ID_PATTERN.test(orderId)) {
      return res.status(400).json({ error: "Invalid order identifier.", code: "INVALID_INPUT" });
    }
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const type = body.type === "cancel" || body.type === "return" ? body.type : null;
    const reason = sanitizeString4(body.reason, 400);
    if (!type || reason.length < 5) {
      return res.status(400).json({
        error: 'Provide a valid request type ("cancel" or "return") and a reason (at least 5 characters).',
        code: "INVALID_INPUT"
      });
    }
    const ownedOrders = await loadCustomerOwnedOrders(caller.uid, token);
    const target = ownedOrders.find((o) => o.id === orderId);
    if (!target) {
      return res.status(404).json({ error: "Order not found.", code: "ORDER_NOT_FOUND" });
    }
    if (type === "cancel" && !canCustomerRequestCancel(target)) {
      return res.status(409).json({
        error: "This order is not eligible for cancellation or already has an open request.",
        code: "REQUEST_NOT_ELIGIBLE"
      });
    }
    if (type === "return" && !canCustomerRequestReturn(target)) {
      return res.status(409).json({
        error: "Only delivered physical orders without an existing request are eligible for return.",
        code: "REQUEST_NOT_ELIGIBLE"
      });
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const updated = {
      ...target,
      customerRequest: {
        type,
        reason,
        status: "requested",
        requestedByUid: caller.uid,
        requestedAt: now
      },
      shipmentUpdates: [
        ...target.shipmentUpdates || [],
        {
          status: target.fulfilmentStatus,
          note: `Customer requested ${type}: ${reason}`,
          actor: caller.email || caller.uid,
          timestamp: now
        }
      ],
      updatedAt: now
    };
    if (options.db) {
      await options.db.doc(`commerce_orders/${orderId}`).set(updated, { merge: true });
    } else {
      commerceOrdersMemory.set(orderId, updated);
    }
    return res.status(200).json({
      order: {
        ...updated,
        canRequestCancel: false,
        canRequestReturn: false
      }
    });
  }));
  router.get("/digital-entitlements", asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!token || !caller?.uid) {
      return res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
    }
    const ownedOrders = await loadCustomerOwnedOrders(caller.uid, token);
    const entitlements = ownedOrders.flatMap((order) => {
      if (!evaluateDigitalEntitlementEligibility(order)) return [];
      return (order.digitalEntitlements || []).filter(
        (ent) => ent.status === "issued" || ent.status === "eligible"
      );
    });
    return res.status(200).json({ entitlements });
  }));
  const retireLegacyCartMutation = (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const tampering = detectClientPriceOrGateTampering(body);
    if (tampering) return res.status(400).json({ error: tampering, code: "PRICE_MANIPULATION_DETECTED" });
    return res.status(409).json({ error: "Use the authenticated purchase intent to manage your cart.", code: "PURCHASE_INTENT_REQUIRED" });
  };
  router.post("/carts", retireLegacyCartMutation);
  router.post("/carts/:cartId/promotions", retireLegacyCartMutation);
  router.delete("/carts/:cartId/promotions/:code", retireLegacyCartMutation);
  router.get("/carts/:cartId", asyncRoute(async (req, res) => {
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    if (!caller?.uid) return res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
    const cartId = sanitizeString4(req.params.cartId, 120);
    if (!isValidCartId(cartId)) return res.status(400).json({ error: "Invalid cart identifier." });
    const intent = await intentStore.getByCartId(cartId);
    if (!intent || intent.cart.cartId !== cartId || intent.ownerUid !== caller.uid) {
      return res.status(404).json({ error: "Cart not found.", code: "CART_NOT_FOUND" });
    }
    return res.status(200).json(intent.cart);
  }));
  router.post("/carts/:cartId/complete", asyncRoute(async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const tamperingError = detectClientPriceOrGateTampering(body);
    if (tamperingError) {
      return res.status(400).json({
        error: tamperingError,
        code: "PRICE_MANIPULATION_DETECTED"
      });
    }
    const cartId = sanitizeString4(req.params.cartId, 120);
    if (!isValidCartId(cartId)) {
      return res.status(400).json({ error: "Invalid cart identifier." });
    }
    const token = extractBearerToken(req);
    const caller = token ? await verifyToken(token) : null;
    const intentRef = sanitizeString4(body.intentRef, 64);
    const agreementId = sanitizeString4(body.agreementId, 96);
    const { gate, record } = await intentStore.assertPayableGate({
      callerUid: caller?.uid ?? null,
      intentRef: intentRef || void 0,
      agreementId: agreementId || void 0,
      medusaCartId: cartId
    });
    if (!gate.allowed) {
      return res.status(gate.statusCode).json({
        error: gate.message,
        code: gate.code,
        requiresResigning: gate.requiresResigning
      });
    }
    const verifiedPaidOrder = options.db && record ? await new PaymentLedger(options.db).linkedOrder(record.intentRef) : orderStore.getPaidOrderByMedusaCartId(cartId);
    if (!verifiedPaidOrder || verifiedPaidOrder.status !== "paid" || verifiedPaidOrder.userId !== caller?.uid) {
      return res.status(402).json({
        error: "Direct Medusa cart completion is blocked until payment is verified server-side with Zoho Payments.",
        code: "PAYMENT_NOT_VERIFIED"
      });
    }
    const config = loadMedusaStoreConfig();
    const status = evaluateMedusaStoreConfig(config);
    if (!status.configured) {
      return res.status(503).json({
        error: "Medusa Store API is not configured on the server.",
        code: "MEDUSA_CONFIG_INCOMPLETE",
        missingVars: status.missingVars
      });
    }
    if (options.db) {
      const saved = await orderStore.runExactlyOnceDownstreamSync(verifiedPaidOrder, options.db);
      return res.status(saved.medusaOrderId ? 200 : 202).json({ orderId: saved.medusaOrderId, status: saved.downstreamSync.medusaOrder.status });
    }
    const rawEmail = sanitizeString4(
      body.email ?? (body.customer && typeof body.customer === "object" ? body.customer.email : ""),
      254
    );
    if (!isValidEmail3(rawEmail)) {
      return res.status(400).json({ error: "A valid author email address is required to complete the order." });
    }
    const providerId = sanitizeString4(body.providerId, 80);
    if (providerId && !SAFE_ID_PATTERN.test(providerId)) {
      return res.status(400).json({ error: "Invalid payment provider identifier." });
    }
    const applicationId = sanitizeString4(body.applicationId, 64);
    const metadata = buildCustomerMetadata(body.customer, applicationId);
    try {
      const receipt = await completeMedusaPlanCart(config, cartId, {
        email: rawEmail,
        metadata,
        providerId: providerId || void 0
      });
      return res.status(201).json(receipt);
    } catch (error) {
      if (error instanceof MedusaStoreApiError) {
        return res.status(error.statusCode).json({
          error: error.message,
          code: error.medusaType || "medusa_checkout_error"
        });
      }
      return res.status(502).json({
        error: "Could not complete your publishing plan order with Medusa Store."
      });
    }
  }));
  return router;
}

// server/medusa/adminRouter.ts
import express6 from "express";

// server/medusa/adminClient.ts
var SAFE_ID_RE = /^[A-Za-z0-9_-]{2,120}$/;
var MedusaAdminApiError = class extends Error {
  constructor(message, statusCode = 502, code = "medusa_admin_error") {
    super(message);
    this.name = "MedusaAdminApiError";
    this.statusCode = statusCode;
    this.code = code;
  }
};
function encodeAdminAuthHeader(token) {
  return `Basic ${Buffer.from(`${token}:`).toString("base64")}`;
}
async function medusaAdminRequest(config, method, adminPath, body) {
  const status = evaluateMedusaAdminConfig(config);
  if (!status.configured || !config.adminApiToken) {
    throw new MedusaAdminApiError(
      "Medusa Admin API credentials are not configured on the server.",
      503,
      "MEDUSA_ADMIN_CONFIG_INCOMPLETE"
    );
  }
  if (!isSafeMedusaBackendUrl(config.backendUrl)) {
    throw new MedusaAdminApiError(
      "MEDUSA_BACKEND_URL must use HTTPS in production.",
      503,
      "MEDUSA_UNSAFE_BACKEND_URL"
    );
  }
  const normalizedPath = adminPath.startsWith("/") ? adminPath : `/${adminPath}`;
  const url = `${config.backendUrl}${normalizedPath}`;
  try {
    const response = await fetchMedusaWithColdStartHandling(url, {
      method,
      headers: {
        Authorization: encodeAdminAuthHeader(config.adminApiToken),
        Accept: "application/json",
        ...body ? { "Content-Type": "application/json" } : {}
      },
      ...body ? { body: JSON.stringify(body) } : {}
    });
    const parsed = await response.json().catch(() => null);
    if (!response.ok || !parsed) {
      const safeMessage = typeof parsed?.message === "string" && parsed.message.trim() ? parsed.message.trim().slice(0, 240) : `Medusa Admin API request failed (HTTP ${response.status}).`;
      throw new MedusaAdminApiError(
        safeMessage,
        response.status >= 400 && response.status < 500 ? response.status : 502,
        parsed?.type || "medusa_admin_failed"
      );
    }
    return parsed;
  } catch (err) {
    if (err instanceof MedusaAdminApiError) throw err;
    if (err?.name === "AbortError") {
      throw new MedusaAdminApiError(
        "Medusa Admin API is starting up or timed out. Please retry shortly.",
        504,
        "timeout"
      );
    }
    throw new MedusaAdminApiError(
      "Unable to reach Medusa Admin API right now.",
      503,
      "network_error"
    );
  }
}
async function getMedusaAdminOverview(config = loadMedusaStoreConfig()) {
  const status = evaluateMedusaAdminConfig(config);
  const missingVars = [...status.missingVars];
  if (!config.publishableKey) missingVars.push("MEDUSA_PUBLISHABLE_KEY");
  if (!config.bookstorePublishableKey) missingVars.push("MEDUSA_BOOKSTORE_PUBLISHABLE_KEY");
  if (!status.configured) {
    return {
      configured: false,
      reachable: false,
      indiaRegion: null,
      publishingChannel: null,
      bookstoreChannel: null,
      primaryStockLocation: null,
      stockLocations: [],
      missingVars: Array.from(new Set(missingVars))
    };
  }
  try {
    const [regionsRes, channelsRes, locationsRes] = await Promise.all([
      medusaAdminRequest(config, "GET", "/admin/regions?limit=20"),
      medusaAdminRequest(
        config,
        "GET",
        "/admin/sales-channels?limit=20"
      ),
      medusaAdminRequest(
        config,
        "GET",
        "/admin/stock-locations?limit=20"
      )
    ]);
    const regions = regionsRes.regions || [];
    const channels = channelsRes.sales_channels || [];
    const locations = locationsRes.stock_locations || [];
    const indiaRegion = regions.find((r) => config.regionId && r.id === config.regionId) || regions.find((r) => (r.currency_code || "").toLowerCase() === "inr") || regions.find((r) => (r.name || "").toLowerCase().includes("india")) || null;
    const publishingChannel = channels.find((c) => config.salesChannelId && c.id === config.salesChannelId) || channels.find((c) => (c.name || "").toLowerCase().includes("publishing")) || null;
    const bookstoreChannel = channels.find(
      (c) => config.bookstoreSalesChannelId && c.id === config.bookstoreSalesChannelId
    ) || channels.find((c) => (c.name || "").toLowerCase().includes("bookstore")) || null;
    const primaryStockLocation = locations.find((l) => config.stockLocationId && l.id === config.stockLocationId) || locations.find((l) => (l.name || "").toLowerCase().includes("jaipur")) || locations[0] || null;
    return {
      configured: true,
      reachable: true,
      indiaRegion,
      publishingChannel,
      bookstoreChannel,
      primaryStockLocation,
      stockLocations: locations,
      missingVars: Array.from(new Set(missingVars))
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      indiaRegion: null,
      publishingChannel: null,
      bookstoreChannel: null,
      primaryStockLocation: null,
      stockLocations: [],
      missingVars: Array.from(new Set(missingVars)),
      error: err instanceof Error ? err.message : "Unable to reach Medusa Admin API."
    };
  }
}
function isPublishingPlanProduct(product, publishingChannelId) {
  const meta = product.metadata || {};
  if (meta.product_type === "publishing_plan" || typeof meta.plan_id === "string") {
    return true;
  }
  if (publishingChannelId && product.sales_channels?.some((ch) => ch.id === publishingChannelId) && !product.sales_channels?.some((ch) => (ch.name || "").toLowerCase().includes("bookstore"))) {
    return true;
  }
  return ["starlite", "nova", "orbit", "galaxy", "infinity"].includes(
    (product.handle || "").toLowerCase()
  );
}
function getInrPrice(variant) {
  const prices = variant?.prices || [];
  const inr = prices.find((p) => (p.currency_code || "").toLowerCase() === "inr");
  if (inr && typeof inr.amount === "number") return inr.amount;
  const first = prices[0];
  return first && typeof first.amount === "number" ? first.amount : 0;
}
function mapAdminProductToPublishingPlan(product) {
  const meta = product.metadata || {};
  const variant = product.variants?.[0];
  const rawFeatures = Array.isArray(meta.features) ? meta.features.filter((f) => typeof f === "string") : [];
  const originalPriceNum = typeof meta.original_price_inr === "number" ? meta.original_price_inr : typeof meta.original_price === "number" ? meta.original_price : void 0;
  return {
    id: product.id,
    handle: product.handle,
    planId: typeof meta.plan_id === "string" ? meta.plan_id : product.handle,
    title: product.title,
    subtitle: product.subtitle || "",
    description: product.description || "",
    status: product.status,
    variantId: variant?.id || "",
    sku: variant?.sku || "",
    priceInr: getInrPrice(variant),
    ...originalPriceNum ? { originalPriceInr: originalPriceNum } : {},
    gstRatePercent: typeof meta.gst_rate_percent === "number" ? meta.gst_rate_percent : 18,
    sacCode: typeof meta.sac_code === "string" ? meta.sac_code : "998912",
    royalty: typeof meta.royalty === "string" ? meta.royalty : "100% of Net Profit",
    discountLabel: typeof meta.discount_label === "string" ? meta.discount_label : "",
    features: rawFeatures,
    updatedAt: product.updated_at || (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function listMedusaPublishingPlans(config = loadMedusaStoreConfig()) {
  const overview = await getMedusaAdminOverview(config);
  const query = new URLSearchParams({
    limit: "100",
    fields: "+metadata,+variants,+variants.prices,+sales_channels,+categories,+collection"
  });
  const data = await medusaAdminRequest(
    config,
    "GET",
    `/admin/products?${query.toString()}`
  );
  const products = (data.products || []).filter(
    (product) => isPublishingPlanProduct(product, overview.publishingChannel?.id)
  );
  return products.map(mapAdminProductToPublishingPlan);
}
async function updateMedusaPublishingPlan(config, productId, patch) {
  if (!SAFE_ID_RE.test(productId)) {
    throw new MedusaAdminApiError("Invalid Medusa product ID.", 400, "invalid_product_id");
  }
  const existing = await medusaAdminRequest(
    config,
    "GET",
    `/admin/products/${encodeURIComponent(productId)}?fields=${encodeURIComponent(
      "+metadata,+variants,+variants.prices,+sales_channels"
    )}`
  );
  const current = existing.product;
  if (!current) {
    throw new MedusaAdminApiError("Publishing plan product not found in Medusa.", 404, "not_found");
  }
  const mergedMetadata = {
    ...current.metadata || {},
    product_type: "publishing_plan",
    ...patch.features !== void 0 ? { features: patch.features } : {},
    ...patch.royalty !== void 0 ? { royalty: patch.royalty } : {},
    ...patch.discountLabel !== void 0 ? { discount_label: patch.discountLabel } : {},
    ...patch.gstRatePercent !== void 0 ? { gst_rate_percent: patch.gstRatePercent } : {},
    ...patch.sacCode !== void 0 ? { sac_code: patch.sacCode } : {},
    ...patch.originalPriceInr !== void 0 ? { original_price_inr: patch.originalPriceInr } : {}
  };
  const productBody = {
    ...patch.title !== void 0 ? { title: patch.title } : {},
    ...patch.subtitle !== void 0 ? { subtitle: patch.subtitle } : {},
    ...patch.description !== void 0 ? { description: patch.description } : {},
    ...patch.status !== void 0 ? { status: patch.status } : {},
    metadata: mergedMetadata
  };
  await medusaAdminRequest(
    config,
    "POST",
    `/admin/products/${encodeURIComponent(productId)}`,
    productBody
  );
  const primaryVariant = current.variants?.[0];
  if (patch.priceInr !== void 0 && primaryVariant?.id) {
    await medusaAdminRequest(
      config,
      "POST",
      `/admin/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(
        primaryVariant.id
      )}`,
      {
        prices: [
          {
            amount: Math.round(patch.priceInr),
            currency_code: "inr"
          }
        ]
      }
    );
  }
  const refreshed = await medusaAdminRequest(
    config,
    "GET",
    `/admin/products/${encodeURIComponent(productId)}?fields=${encodeURIComponent(
      "+metadata,+variants,+variants.prices,+sales_channels"
    )}`
  );
  if (!refreshed.product) {
    throw new MedusaAdminApiError("Failed to reload updated publishing plan.", 502);
  }
  return mapAdminProductToPublishingPlan(refreshed.product);
}
async function listMedusaBookstoreProducts(config = loadMedusaStoreConfig()) {
  const overview = await getMedusaAdminOverview(config);
  const query = new URLSearchParams({
    limit: "100",
    fields: "+metadata,+variants,+variants.prices,+variants.inventory_items,+variants.inventory_items.inventory,+variants.inventory_items.inventory.location_levels,+sales_channels,+categories,+collection"
  });
  const data = await medusaAdminRequest(
    config,
    "GET",
    `/admin/products?${query.toString()}`
  );
  const bookstoreChannelId = overview.bookstoreChannel?.id;
  return (data.products || []).filter((product) => {
    if (isPublishingPlanProduct(product, overview.publishingChannel?.id)) return false;
    if (bookstoreChannelId && product.sales_channels?.length) {
      return product.sales_channels.some((ch) => ch.id === bookstoreChannelId);
    }
    return true;
  });
}
async function assertNoDuplicateBookIdentifiers(config, input, excludeProductId) {
  const existingProducts = await listMedusaBookstoreProducts(config);
  const normalizedHandle = (input.handle || "").trim().toLowerCase();
  const requestedSkus = new Set(
    (input.editions || []).map((e) => e.sku.trim().toLowerCase()).filter(Boolean)
  );
  const requestedIsbns = new Set(
    (input.editions || []).map((e) => (e.isbn13 || "").replace(/[^0-9]/g, "")).filter(Boolean)
  );
  for (const existing of existingProducts) {
    if (excludeProductId && existing.id === excludeProductId) continue;
    if (normalizedHandle && (existing.handle || "").trim().toLowerCase() === normalizedHandle) {
      throw new MedusaAdminApiError(
        `A book with handle "${normalizedHandle}" already exists in Medusa.`,
        409,
        "duplicate_book_conflict"
      );
    }
    for (const variant of existing.variants || []) {
      const sku = (variant.sku || "").trim().toLowerCase();
      if (sku && requestedSkus.has(sku)) {
        throw new MedusaAdminApiError(
          `SKU "${variant.sku}" is already assigned to "${existing.title}".`,
          409,
          "duplicate_book_conflict"
        );
      }
      const existingIsbn = String(
        variant.metadata?.isbn13 || variant.ean || variant.barcode || ""
      ).replace(/[^0-9]/g, "");
      if (existingIsbn && requestedIsbns.has(existingIsbn)) {
        throw new MedusaAdminApiError(
          `ISBN-13 "${existingIsbn}" is already assigned to "${existing.title}".`,
          409,
          "duplicate_book_conflict"
        );
      }
    }
  }
}
async function syncBookEditionStockLevels(config, product, editions, locationId) {
  const editionsWithStock = editions.filter(
    (e) => e.format !== "eBook" && typeof e.stockOnHand === "number" && Number.isInteger(e.stockOnHand) && e.stockOnHand >= 0
  );
  if (editionsWithStock.length === 0 || !locationId) {
    return product;
  }
  let hydrated = product;
  const hasInventoryLinks = (product.variants || []).some(
    (v) => Array.isArray(v.inventory_items) && v.inventory_items.length > 0
  );
  if (!hasInventoryLinks) {
    try {
      const reloaded = await medusaAdminRequest(
        config,
        "GET",
        `/admin/products/${encodeURIComponent(product.id)}?fields=${encodeURIComponent(
          "+metadata,+variants,+variants.prices,+variants.inventory_items,+variants.inventory_items.inventory,+variants.inventory_items.inventory.location_levels,+sales_channels,+categories,+collection"
        )}`
      );
      if (reloaded.product) hydrated = reloaded.product;
    } catch {
      return product;
    }
  }
  let updatedAny = false;
  for (const edition of editionsWithStock) {
    const matchedVariant = hydrated.variants?.find((v) => edition.id && v.id === edition.id) || hydrated.variants?.find(
      (v) => (v.sku || "").trim().toLowerCase() === edition.sku.trim().toLowerCase()
    );
    const invEntry = matchedVariant?.inventory_items?.[0];
    const inventoryItemId = invEntry?.inventory_item_id || invEntry?.inventory?.id;
    if (!inventoryItemId || !SAFE_ID_RE.test(inventoryItemId)) continue;
    await adjustMedusaInventoryLevel(config, {
      inventoryItemId,
      locationId,
      stockedQuantity: edition.stockOnHand
    });
    updatedAny = true;
  }
  if (!updatedAny) return hydrated;
  try {
    const finalRes = await medusaAdminRequest(
      config,
      "GET",
      `/admin/products/${encodeURIComponent(product.id)}?fields=${encodeURIComponent(
        "+metadata,+variants,+variants.prices,+variants.inventory_items,+variants.inventory_items.inventory,+variants.inventory_items.inventory.location_levels,+sales_channels,+categories,+collection"
      )}`
    );
    return finalRes.product || hydrated;
  } catch {
    return hydrated;
  }
}
async function createMedusaBookstoreProduct(config, input) {
  const overview = await getMedusaAdminOverview(config);
  const bookstoreChannelId = overview.bookstoreChannel?.id || config.bookstoreSalesChannelId;
  await assertNoDuplicateBookIdentifiers(config, {
    handle: input.handle,
    editions: input.editions
  });
  const formatValues = Array.from(new Set(input.editions.map((e) => e.format)));
  const payload = {
    title: input.title,
    subtitle: input.subtitle || void 0,
    handle: input.handle,
    description: input.description || "",
    status: input.status || "draft",
    ...input.thumbnail ? { thumbnail: input.thumbnail } : {},
    ...input.categoryIds?.length ? { categories: input.categoryIds.map((id2) => ({ id: id2 })) } : {},
    ...input.collectionId ? { collection_id: input.collectionId } : {},
    ...bookstoreChannelId ? { sales_channels: [{ id: bookstoreChannelId }] } : {},
    options: [
      {
        title: "Format",
        values: formatValues.length > 0 ? formatValues : ["Paperback"]
      }
    ],
    variants: input.editions.map((edition) => {
      const isDigital = edition.format === "eBook";
      return {
        title: edition.format,
        sku: edition.sku,
        ...edition.isbn13 ? { ean: edition.isbn13, barcode: edition.isbn13 } : {},
        manage_inventory: !isDigital,
        allow_backorder: false,
        ...edition.weightGrams && !isDigital ? { weight: edition.weightGrams } : {},
        options: { Format: edition.format },
        prices: [
          {
            amount: Math.round(edition.salePriceInr),
            currency_code: "inr"
          }
        ],
        metadata: {
          format: edition.format.toLowerCase(),
          isbn13: edition.isbn13 || "",
          mrp_inr: Math.round(edition.mrpInr),
          reorder_point: edition.reorderPoint ?? 10,
          pages: edition.pages ?? 0,
          active: edition.active !== false,
          hsn_code: isDigital ? "998431" : input.hsnCode || "4901",
          gst_rate_percent: isDigital ? 18 : input.gstRatePercent ?? 0
        }
      };
    }),
    metadata: {
      product_type: "book",
      author_ids: input.authorIds || [],
      author_name: input.authorName || "",
      language: input.language || "English",
      genre: input.genre || "",
      imprint: input.imprint || "Astralink Publishing",
      publishing_project_id: input.publishingProjectId || "",
      collection_ids: input.collectionIds || (input.collectionId ? [input.collectionId] : []),
      ...input.thumbnail ? { cover_image_url: input.thumbnail } : {},
      featured: Boolean(input.featured),
      new_arrival: Boolean(input.newArrival),
      bestseller: Boolean(input.bestseller),
      hsn_code: input.hsnCode || "4901",
      gst_rate_percent: input.gstRatePercent ?? 0
    }
  };
  const created = await medusaAdminRequest(
    config,
    "POST",
    "/admin/products",
    payload
  );
  if (!created.product) {
    throw new MedusaAdminApiError("Medusa Admin API did not return created book product.", 502);
  }
  const locationId = overview.primaryStockLocation?.id || config.stockLocationId || void 0;
  return syncBookEditionStockLevels(config, created.product, input.editions, locationId);
}
async function updateMedusaBookstoreProduct(config, productId, input) {
  if (!SAFE_ID_RE.test(productId)) {
    throw new MedusaAdminApiError("Invalid Medusa product ID.", 400, "invalid_product_id");
  }
  const existingRes = await medusaAdminRequest(
    config,
    "GET",
    `/admin/products/${encodeURIComponent(productId)}?fields=${encodeURIComponent(
      "+metadata,+variants,+variants.prices,+sales_channels,+categories,+collection"
    )}`
  );
  const existing = existingRes.product;
  if (!existing) {
    throw new MedusaAdminApiError("Book product not found in Medusa.", 404, "not_found");
  }
  if (input.handle !== void 0 || Array.isArray(input.editions) && input.editions.length > 0) {
    await assertNoDuplicateBookIdentifiers(
      config,
      {
        handle: input.handle,
        editions: input.editions
      },
      productId
    );
  }
  const overview = await getMedusaAdminOverview(config);
  const bookstoreChannelId = overview.bookstoreChannel?.id || config.bookstoreSalesChannelId;
  const hasBookstoreChannel = Boolean(
    bookstoreChannelId && existing.sales_channels?.some((ch) => ch.id === bookstoreChannelId)
  );
  const mergedMetadata = {
    ...existing.metadata || {},
    product_type: "book",
    ...input.authorIds !== void 0 ? { author_ids: input.authorIds } : {},
    ...input.authorName !== void 0 ? { author_name: input.authorName } : {},
    ...input.language !== void 0 ? { language: input.language } : {},
    ...input.genre !== void 0 ? { genre: input.genre } : {},
    ...input.imprint !== void 0 ? { imprint: input.imprint } : {},
    ...input.publishingProjectId !== void 0 ? { publishing_project_id: input.publishingProjectId } : {},
    ...input.collectionIds !== void 0 ? { collection_ids: input.collectionIds } : {},
    ...input.thumbnail !== void 0 ? { cover_image_url: input.thumbnail } : {},
    ...input.featured !== void 0 ? { featured: Boolean(input.featured) } : {},
    ...input.newArrival !== void 0 ? { new_arrival: Boolean(input.newArrival) } : {},
    ...input.bestseller !== void 0 ? { bestseller: Boolean(input.bestseller) } : {},
    ...input.hsnCode !== void 0 ? { hsn_code: input.hsnCode } : {},
    ...input.gstRatePercent !== void 0 ? { gst_rate_percent: input.gstRatePercent } : {}
  };
  const body = {
    ...input.title !== void 0 ? { title: input.title } : {},
    ...input.subtitle !== void 0 ? { subtitle: input.subtitle } : {},
    ...input.handle !== void 0 ? { handle: input.handle } : {},
    ...input.description !== void 0 ? { description: input.description } : {},
    ...input.status !== void 0 ? { status: input.status } : {},
    ...input.thumbnail !== void 0 ? { thumbnail: input.thumbnail } : {},
    ...input.categoryIds !== void 0 ? { categories: input.categoryIds.map((id2) => ({ id: id2 })) } : {},
    ...input.collectionId !== void 0 ? { collection_id: input.collectionId } : {},
    ...!hasBookstoreChannel && bookstoreChannelId ? {
      sales_channels: [
        ...(existing.sales_channels || []).map((ch) => ({ id: ch.id })),
        { id: bookstoreChannelId }
      ]
    } : {},
    metadata: mergedMetadata
  };
  await medusaAdminRequest(
    config,
    "POST",
    `/admin/products/${encodeURIComponent(productId)}`,
    body
  );
  if (Array.isArray(input.editions)) {
    for (const edition of input.editions) {
      const matched = existing.variants?.find((v) => edition.id && v.id === edition.id) || existing.variants?.find(
        (v) => (v.sku || "").toLowerCase() === edition.sku.toLowerCase()
      );
      const isDigital = edition.format === "eBook";
      const variantBody = {
        title: edition.format,
        sku: edition.sku,
        ...edition.isbn13 ? { ean: edition.isbn13, barcode: edition.isbn13 } : {},
        manage_inventory: !isDigital,
        ...edition.weightGrams && !isDigital ? { weight: edition.weightGrams } : {},
        prices: [{ amount: Math.round(edition.salePriceInr), currency_code: "inr" }],
        metadata: {
          ...matched?.metadata || {},
          format: edition.format.toLowerCase(),
          isbn13: edition.isbn13 || "",
          mrp_inr: Math.round(edition.mrpInr),
          reorder_point: edition.reorderPoint ?? 10,
          pages: edition.pages ?? 0,
          active: edition.active !== false,
          hsn_code: isDigital ? "998431" : input.hsnCode || "4901",
          gst_rate_percent: isDigital ? 18 : input.gstRatePercent ?? 0
        }
      };
      if (matched?.id) {
        await medusaAdminRequest(
          config,
          "POST",
          `/admin/products/${encodeURIComponent(productId)}/variants/${encodeURIComponent(
            matched.id
          )}`,
          variantBody
        );
      } else {
        await medusaAdminRequest(
          config,
          "POST",
          `/admin/products/${encodeURIComponent(productId)}/variants`,
          {
            ...variantBody,
            options: { Format: edition.format }
          }
        );
      }
    }
  }
  const refreshed = await medusaAdminRequest(
    config,
    "GET",
    `/admin/products/${encodeURIComponent(productId)}?fields=${encodeURIComponent(
      "+metadata,+variants,+variants.prices,+variants.inventory_items,+variants.inventory_items.inventory,+variants.inventory_items.inventory.location_levels,+sales_channels,+categories,+collection"
    )}`
  );
  if (!refreshed.product) {
    throw new MedusaAdminApiError("Unable to reload updated book product.", 502);
  }
  if (Array.isArray(input.editions) && input.editions.length > 0) {
    const locationId = overview.primaryStockLocation?.id || config.stockLocationId || void 0;
    return syncBookEditionStockLevels(config, refreshed.product, input.editions, locationId);
  }
  return refreshed.product;
}
async function setMedusaProductPublication(config, productId, action) {
  if (!SAFE_ID_RE.test(productId)) {
    throw new MedusaAdminApiError("Invalid Medusa product ID.", 400, "invalid_product_id");
  }
  const status = action === "publish" ? "published" : "draft";
  const payload = { status };
  if (action === "publish") {
    const [existingRes, overview] = await Promise.all([
      medusaAdminRequest(
        config,
        "GET",
        `/admin/products/${encodeURIComponent(productId)}?fields=${encodeURIComponent(
          "+metadata,+variants,+variants.prices,+sales_channels"
        )}`
      ),
      getMedusaAdminOverview(config)
    ]);
    const current = existingRes.product;
    if (!current) {
      throw new MedusaAdminApiError("Book product not found in Medusa.", 404, "not_found");
    }
    const hasActiveInrVariant = (current.variants || []).some((v) => {
      const vMeta = v.metadata || {};
      if (vMeta.active === false) return false;
      return getInrPrice(v) > 0;
    });
    if (!hasActiveInrVariant) {
      throw new MedusaAdminApiError(
        "Cannot publish a book without at least one active edition priced in INR.",
        422,
        "publish_validation_failed"
      );
    }
    const bookstoreChannelId = overview.bookstoreChannel?.id || config.bookstoreSalesChannelId;
    if (bookstoreChannelId && !current.sales_channels?.some((ch) => ch.id === bookstoreChannelId)) {
      payload.sales_channels = [
        ...(current.sales_channels || []).map((ch) => ({ id: ch.id })),
        { id: bookstoreChannelId }
      ];
    }
  }
  const res = await medusaAdminRequest(
    config,
    "POST",
    `/admin/products/${encodeURIComponent(productId)}`,
    payload
  );
  if (!res.product) {
    throw new MedusaAdminApiError("Failed to update product publication status.", 502);
  }
  return res.product;
}
async function adjustMedusaInventoryLevel(config, input) {
  if (!SAFE_ID_RE.test(input.inventoryItemId)) {
    throw new MedusaAdminApiError("Invalid Medusa inventory item ID.", 400, "invalid_inventory_id");
  }
  if (!Number.isInteger(input.stockedQuantity) || input.stockedQuantity < 0 || input.stockedQuantity > 1e6) {
    throw new MedusaAdminApiError(
      "Stocked quantity must be a whole number between 0 and 1,000,000.",
      400,
      "invalid_quantity"
    );
  }
  const overview = await getMedusaAdminOverview(config);
  const locationId = input.locationId || overview.primaryStockLocation?.id || config.stockLocationId;
  if (!locationId || !SAFE_ID_RE.test(locationId)) {
    throw new MedusaAdminApiError(
      "No Medusa stock location is configured for inventory adjustment.",
      422,
      "missing_stock_location"
    );
  }
  try {
    await medusaAdminRequest(
      config,
      "POST",
      `/admin/inventory-items/${encodeURIComponent(
        input.inventoryItemId
      )}/location-levels/${encodeURIComponent(locationId)}`,
      {
        stocked_quantity: input.stockedQuantity
      }
    );
  } catch (err) {
    if (err instanceof MedusaAdminApiError && err.statusCode === 404) {
      await medusaAdminRequest(
        config,
        "POST",
        `/admin/inventory-items/${encodeURIComponent(input.inventoryItemId)}/location-levels`,
        {
          location_id: locationId,
          stocked_quantity: input.stockedQuantity
        }
      );
    } else {
      throw err;
    }
  }
  return {
    inventoryItemId: input.inventoryItemId,
    locationId,
    stockedQuantity: input.stockedQuantity
  };
}
async function listMedusaCategories(config = loadMedusaStoreConfig()) {
  const res = await medusaAdminRequest(
    config,
    "GET",
    "/admin/product-categories?limit=100"
  );
  return res.product_categories || [];
}
async function createMedusaCategory(config, input) {
  const res = await medusaAdminRequest(
    config,
    "POST",
    "/admin/product-categories",
    {
      name: input.name,
      handle: input.handle,
      description: input.description || "",
      is_active: input.isActive !== false,
      ...input.parentCategoryId ? { parent_category_id: input.parentCategoryId } : {}
    }
  );
  if (!res.product_category) {
    throw new MedusaAdminApiError("Failed to create Medusa product category.", 502);
  }
  return res.product_category;
}
async function listMedusaCollections(config = loadMedusaStoreConfig()) {
  const res = await medusaAdminRequest(
    config,
    "GET",
    "/admin/collections?limit=100"
  );
  return res.collections || [];
}
async function createMedusaCollection(config, input) {
  const res = await medusaAdminRequest(
    config,
    "POST",
    "/admin/collections",
    {
      title: input.title,
      handle: input.handle,
      metadata: {
        description: input.description || "",
        featured: Boolean(input.featured)
      }
    }
  );
  if (!res.collection) {
    throw new MedusaAdminApiError("Failed to create Medusa product collection.", 502);
  }
  return res.collection;
}
async function listMedusaPromotions(config = loadMedusaStoreConfig()) {
  const res = await medusaAdminRequest(
    config,
    "GET",
    "/admin/promotions?limit=100"
  );
  return res.promotions || [];
}
async function createMedusaPromotion(config, input) {
  const rules = [];
  if (input.salesChannelIds?.length) {
    rules.push({
      attribute: "sales_channel_id",
      operator: "in",
      values: input.salesChannelIds
    });
  }
  if (input.minOrderInr && input.minOrderInr > 0) {
    rules.push({
      attribute: "subtotal",
      operator: "gte",
      values: [String(Math.round(input.minOrderInr))]
    });
  }
  const targetRules = [];
  if (input.productIds?.length) {
    targetRules.push({
      attribute: "items.product.id",
      operator: "in",
      values: input.productIds
    });
  }
  if (input.collectionIds?.length) {
    targetRules.push({
      attribute: "items.product.collection_id",
      operator: "in",
      values: input.collectionIds
    });
  }
  const payload = {
    code: input.code.trim().toUpperCase(),
    type: "standard",
    status: input.status || "active",
    is_automatic: false,
    application_method: {
      type: input.type,
      target_type: targetRules.length > 0 ? "items" : "order",
      allocation: targetRules.length > 0 ? "each" : "across",
      value: input.type === "percentage" ? input.value : Math.round(input.value),
      currency_code: "inr",
      ...targetRules.length > 0 ? { target_rules: targetRules } : {}
    },
    ...rules.length > 0 ? { rules } : {},
    ...input.startsAt || input.endsAt ? {
      campaign: {
        name: input.title || input.code.trim().toUpperCase(),
        campaign_identifier: `camp_${input.code.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${Date.now()}`,
        ...input.startsAt ? { starts_at: input.startsAt } : {},
        ...input.endsAt ? { ends_at: input.endsAt } : {}
      }
    } : {}
  };
  const res = await medusaAdminRequest(
    config,
    "POST",
    "/admin/promotions",
    payload
  );
  if (!res.promotion) {
    throw new MedusaAdminApiError("Failed to create Medusa promotion.", 502);
  }
  return res.promotion;
}
async function updateMedusaPromotion(config, promotionId, patch) {
  if (!SAFE_ID_RE.test(promotionId)) {
    throw new MedusaAdminApiError("Invalid Medusa promotion ID.", 400, "invalid_promotion_id");
  }
  const body = {
    ...patch.code ? { code: patch.code.trim().toUpperCase() } : {},
    ...patch.status ? { status: patch.status } : {},
    ...patch.type && typeof patch.value === "number" ? {
      application_method: {
        type: patch.type,
        value: patch.type === "percentage" ? patch.value : Math.round(patch.value),
        currency_code: "inr"
      }
    } : {}
  };
  const res = await medusaAdminRequest(
    config,
    "POST",
    `/admin/promotions/${encodeURIComponent(promotionId)}`,
    body
  );
  if (!res.promotion) {
    throw new MedusaAdminApiError("Failed to update Medusa promotion.", 502);
  }
  return res.promotion;
}
async function listMedusaShippingOptions(config = loadMedusaStoreConfig()) {
  const res = await medusaAdminRequest(
    config,
    "GET",
    "/admin/shipping-options?limit=100"
  );
  return res.shipping_options || [];
}
function mapMedusaAdminOrderToCommerceOrder(raw, publishingChannelId) {
  const meta = raw.metadata || {};
  const isBookstore = meta.channel === "bookstore" || meta.order_type === "bookstore" || Boolean(publishingChannelId) && Boolean(raw.sales_channel_id) && raw.sales_channel_id !== publishingChannelId;
  const classification = isBookstore ? "bookstore" : "publishing";
  const rawPay = String(raw.payment_status || "").toLowerCase();
  const paymentStatus = rawPay === "captured" || rawPay === "paid" ? "paid" : rawPay === "partially_captured" ? "partially_paid" : rawPay === "refunded" ? "refunded" : rawPay === "partially_refunded" ? "partially_refunded" : rawPay === "canceled" || rawPay === "cancelled" ? "cancelled" : "pending_payment";
  const rawStatus = String(raw.status || "").toLowerCase();
  const rawFul = String(raw.fulfillment_status || "").toLowerCase();
  const fulfilmentStatus = rawStatus === "canceled" || rawStatus === "cancelled" ? "cancelled" : rawFul === "delivered" ? "delivered" : rawFul === "shipped" || rawFul === "partially_shipped" ? "shipped" : rawFul === "fulfilled" || rawFul === "partially_fulfilled" ? "packed" : paymentStatus === "paid" ? "confirmed" : "pending_payment";
  const totalInr = typeof raw.total === "number" ? Number(raw.total.toFixed(2)) : 0;
  const paidAmountInr = paymentStatus === "paid" ? totalInr : 0;
  const orderNumber = typeof raw.display_id === "number" ? `AST-${raw.display_id}` : raw.id;
  const items = (raw.items || []).map((item, idx) => {
    const itemMeta = item.metadata || {};
    const fmt = String(itemMeta.format || "").toLowerCase();
    const format = classification === "publishing" ? "publishing_plan" : fmt === "ebook" ? "ebook" : fmt === "hardcover" ? "hardcover" : "paperback";
    const qty = typeof item.quantity === "number" && item.quantity > 0 ? item.quantity : 1;
    const unitPriceInr = typeof item.unit_price === "number" ? Number(item.unit_price.toFixed(2)) : 0;
    return {
      id: item.id || `item_${idx + 1}`,
      title: item.title || "Order Item",
      variantId: item.variant_id || "",
      sku: item.variant_sku || "",
      format,
      quantity: qty,
      unitPriceInr,
      lineTotalInr: Number((unitPriceInr * qty).toFixed(2))
    };
  });
  const addr = raw.shipping_address;
  const addressSummary = addr ? [addr.address_1, addr.city, addr.province, addr.postal_code].filter(Boolean).join(", ") : "";
  const customerName = [addr?.first_name, addr?.last_name].filter(Boolean).join(" ") || typeof meta.author_name === "string" && meta.author_name || raw.email || "Astralink Customer";
  const latestLabel = raw.fulfillments?.find((f) => f.labels?.length)?.labels?.[0];
  const ownerUid = typeof meta.owner_uid === "string" ? meta.owner_uid : "";
  const createdAt = raw.created_at || (/* @__PURE__ */ new Date()).toISOString();
  return {
    id: raw.id,
    orderNumber,
    classification,
    ownerUid,
    customerId: raw.customer_id || "",
    customerName,
    customerEmail: raw.email || "",
    ...addr?.phone ? { customerPhone: addr.phone } : {},
    currencyCode: "INR",
    items,
    subtotalInr: typeof raw.subtotal === "number" ? Number(raw.subtotal.toFixed(2)) : totalInr,
    discountInr: typeof raw.discount_total === "number" ? Number(raw.discount_total.toFixed(2)) : 0,
    shippingInr: typeof raw.shipping_total === "number" ? Number(raw.shipping_total.toFixed(2)) : 0,
    taxInr: typeof raw.tax_total === "number" ? Number(raw.tax_total.toFixed(2)) : 0,
    totalInr,
    paidAmountInr,
    outstandingBalanceInr: Math.max(0, Number((totalInr - paidAmountInr).toFixed(2))),
    paymentStatus,
    fulfilmentStatus,
    shippingAddressSummary: addressSummary || (classification === "publishing" ? "Publishing Services" : "Digital / Standard Delivery"),
    ...latestLabel?.tracking_number ? { trackingNumber: latestLabel.tracking_number } : {},
    ...latestLabel?.tracking_url ? { trackingUrl: latestLabel.tracking_url } : {},
    shipmentUpdates: [],
    digitalEntitlements: items.filter((item) => item.format === "ebook").map((item, idx) => ({
      id: `ent_${raw.id}_${idx + 1}`,
      orderId: raw.id,
      ownerUid,
      bookId: item.variantId,
      editionId: item.id,
      title: item.title,
      sku: item.sku,
      format: "ebook",
      status: paymentStatus === "paid" ? "eligible" : "locked"
    })),
    ...typeof meta.agreement_id === "string" ? { agreementId: meta.agreement_id } : {},
    createdAt,
    updatedAt: raw.updated_at || createdAt
  };
}
async function listMedusaAdminOrders(config = loadMedusaStoreConfig()) {
  const overview = await getMedusaAdminOverview(config);
  const query = new URLSearchParams({
    limit: "100",
    fields: "+metadata,+items.*,+shipping_address.*,+fulfillments.*,+fulfillments.labels.*"
  });
  const res = await medusaAdminRequest(
    config,
    "GET",
    `/admin/orders?${query.toString()}`
  );
  return (res.orders || []).map(
    (o) => mapMedusaAdminOrderToCommerceOrder(o, overview.publishingChannel?.id)
  );
}
async function getMedusaAdminOrder(config, orderId) {
  if (!SAFE_ID_RE.test(orderId)) return null;
  const overview = await getMedusaAdminOverview(config);
  const res = await medusaAdminRequest(
    config,
    "GET",
    `/admin/orders/${encodeURIComponent(orderId)}?fields=${encodeURIComponent(
      "+metadata,+items.*,+shipping_address.*,+fulfillments.*,+fulfillments.labels.*"
    )}`
  );
  if (!res.order) return null;
  return mapMedusaAdminOrderToCommerceOrder(res.order, overview.publishingChannel?.id);
}
async function cancelMedusaAdminOrder(config, orderId) {
  if (!SAFE_ID_RE.test(orderId)) {
    throw new MedusaAdminApiError("Invalid Medusa order ID.", 400, "invalid_order_id");
  }
  await medusaAdminRequest(
    config,
    "POST",
    `/admin/orders/${encodeURIComponent(orderId)}/cancel`,
    {}
  );
}
async function createMedusaAdminFulfillment(config, orderId, items) {
  if (!SAFE_ID_RE.test(orderId)) {
    throw new MedusaAdminApiError("Invalid Medusa order ID.", 400, "invalid_order_id");
  }
  await medusaAdminRequest(
    config,
    "POST",
    `/admin/orders/${encodeURIComponent(orderId)}/fulfillments`,
    { items }
  );
}

// server/medusa/bookstoreFeed.ts
var FEED_CACHE_TTL_MS = 3e4;
var feedCache = null;
function clearBookstoreFeedCache() {
  feedCache = null;
}
function safeImageUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  const trimmed = raw.trim();
  if (/^\/(?:assets|storefront-assets)\/[A-Za-z0-9._/-]+$/.test(trimmed)) {
    return trimmed;
  }
  try {
    return validatePublicHttpsUrl(trimmed);
  } catch {
    return "";
  }
}
function normalizeFormat(raw) {
  const val = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (val.includes("hardcover")) return "hardcover";
  if (val.includes("ebook") || val.includes("e-book") || val.includes("digital")) return "ebook";
  return "paperback";
}
function toMinorPaise(amountMajor) {
  if (!Number.isFinite(amountMajor) || amountMajor <= 0) return 0;
  return Math.round(amountMajor * 100);
}
async function fetchPublishedFirestoreAuthors(db) {
  if (!db) return [];
  try {
    const snap = await db.collection("catalogue_authors").limit(500).get();
    const out = [];
    for (const docSnap of snap.docs) {
      const a = docSnap.data() || {};
      if (a.status !== "published" || a.showOnOurAuthors !== true) continue;
      out.push({
        id: docSnap.id,
        published: true,
        showOnOurAuthors: true,
        name: typeof a.displayName === "string" ? a.displayName.slice(0, 100) : "",
        photo: safeImageUrl(a.photoUrl),
        role: typeof a.role === "string" ? a.role.slice(0, 100) : "Author",
        category: typeof a.category === "string" ? a.category.slice(0, 60) : "",
        location: typeof a.location === "string" ? a.location.slice(0, 100) : "",
        bio: typeof a.bio === "string" ? a.bio.slice(0, 1500) : "",
        testimonial: typeof a.testimonial === "string" ? a.testimonial.slice(0, 1e3) : "",
        featuredBookTitle: typeof a.featuredBookTitle === "string" ? a.featuredBookTitle.slice(0, 160) : "",
        displayOrder: Number.isSafeInteger(a.displayOrder) ? a.displayOrder : 9999
      });
    }
    return out;
  } catch {
    return [];
  }
}
function projectMedusaProductsToBookstoreFeed(products, authors = [], collections = []) {
  const authorById = /* @__PURE__ */ new Map();
  for (const author of authors) {
    if (typeof author.id === "string") {
      authorById.set(author.id, author);
    }
  }
  const books = [];
  for (const product of products) {
    const meta = product.metadata || {};
    if (meta.product_type === "publishing_plan" || typeof meta.plan_id === "string") {
      continue;
    }
    const variants = (product.variants || []).filter(
      (v) => Boolean(v?.id && /^variant_[A-Za-z0-9_-]+$/.test(v.id))
    );
    if (variants.length === 0) continue;
    const editions = variants.map((variant, index) => {
      const vMeta = variant.metadata || {};
      if (vMeta.active === false) return null;
      const format = normalizeFormat(vMeta.format || variant.title);
      const calcAmount = variant.calculated_price?.calculated_amount;
      const origAmount = variant.calculated_price?.original_amount;
      const fallbackInrPrice = variant.prices?.find(
        (p) => (p.currency_code || "").toLowerCase() === "inr" && typeof p.amount === "number" && p.amount > 0
      )?.amount;
      const priceMajor = typeof calcAmount === "number" && Number.isFinite(calcAmount) && calcAmount > 0 ? calcAmount : typeof fallbackInrPrice === "number" && Number.isFinite(fallbackInrPrice) && fallbackInrPrice > 0 ? fallbackInrPrice : 0;
      const mrpMajor = typeof vMeta.mrp_inr === "number" && vMeta.mrp_inr > 0 ? vMeta.mrp_inr : typeof origAmount === "number" && origAmount > 0 ? origAmount : priceMajor;
      const priceMinor = toMinorPaise(priceMajor);
      if (priceMinor <= 0) return null;
      const isDigital = format === "ebook";
      const availability = isDigital ? "in_stock" : variant.manage_inventory === false ? "in_stock" : typeof variant.inventory_quantity === "number" ? variant.inventory_quantity > 0 ? "in_stock" : "out_of_stock" : "in_stock";
      return {
        id: `ed_${product.id}_${index + 1}`,
        published: true,
        format,
        language: typeof meta.language === "string" && meta.language ? meta.language : "English",
        isbn: typeof vMeta.isbn13 === "string" && vMeta.isbn13 || variant.ean || variant.barcode || "",
        sku: variant.sku || "",
        medusaVariantId: variant.id,
        priceMinor,
        mrpMinor: Math.max(toMinorPaise(mrpMajor), priceMinor),
        currency: "INR",
        availability,
        gallery: []
      };
    }).filter((entry) => entry !== null);
    if (editions.length === 0) continue;
    const primary = editions[0];
    const authorIds = Array.isArray(meta.author_ids) ? meta.author_ids.filter((id2) => typeof id2 === "string") : [];
    const primaryAuthorId = authorIds[0] || "";
    const linkedAuthor = primaryAuthorId ? authorById.get(primaryAuthorId) : void 0;
    const authorName = linkedAuthor && typeof linkedAuthor.name === "string" && linkedAuthor.name || typeof meta.author_name === "string" && meta.author_name || "Astralink Author";
    books.push({
      id: product.id,
      published: true,
      title: (product.title || "Untitled Book").slice(0, 160),
      authorId: primaryAuthorId || `author_${product.id}`,
      authorName: authorName.slice(0, 100),
      genre: typeof meta.genre === "string" && meta.genre || product.categories?.[0]?.name || "Books",
      language: typeof meta.language === "string" && meta.language ? meta.language : "English",
      format: primary.format,
      price: primary.priceMinor / 100,
      mrp: primary.mrpMinor / 100,
      sellingPrice: primary.priceMinor / 100,
      isbn: primary.isbn,
      cover: safeImageUrl(product.thumbnail || meta.cover_image_url),
      description: (product.description || "").slice(0, 3e3),
      displayOrder: Number.isSafeInteger(meta.display_order) ? meta.display_order : 9999,
      medusaProductId: product.id,
      featured: Boolean(meta.featured),
      newArrival: Boolean(meta.new_arrival),
      bestseller: Boolean(meta.bestseller),
      collectionId: product.collection?.id || "",
      collectionHandle: product.collection?.handle || "",
      editions: editions.map(({ mrpMinor: _mrpMinor, ...rest }) => rest),
      astralinkStoreEnabled: false,
      amazon: typeof meta.amazon_url === "string" ? safeImageUrl(meta.amazon_url) : "",
      flipkart: typeof meta.flipkart_url === "string" ? safeImageUrl(meta.flipkart_url) : ""
    });
  }
  books.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const projectedCollections = collections.filter((c) => {
    if (typeof c.id !== "string" || typeof c.title !== "string") return false;
    const handle = (c.handle || "").trim().toLowerCase();
    if (handle === "astralink-publishing-plans" || handle === "publishing-plans" || c.metadata?.channel === "publishing" || c.metadata?.product_type === "publishing_plan") {
      return false;
    }
    return true;
  }).map((c) => ({
    id: c.id,
    title: c.title.slice(0, 120),
    handle: (c.handle || "").slice(0, 120),
    featured: Boolean(c.metadata?.featured)
  }));
  const data = { books, authors, collections: projectedCollections };
  assertNoPrivateFields(data);
  const revision = computeDigest(data);
  return {
    version: 1,
    channel: "bookstore",
    data: {
      published: true,
      revision,
      ...data
    }
  };
}
async function fetchLiveBookstoreCatalogue(options) {
  const config = options?.configOverride || loadMedusaStoreConfig();
  const status = evaluateMedusaBookstoreConfig(config);
  if (!status.configured || !config.bookstorePublishableKey) {
    throw Object.assign(
      new Error("Live Bookstore catalogue is not configured on the server."),
      { statusCode: 503, missingVars: status.missingVars }
    );
  }
  if (!isSafeMedusaBackendUrl(config.backendUrl)) {
    throw Object.assign(
      new Error("MEDUSA_BACKEND_URL must use HTTPS in production."),
      { statusCode: 503 }
    );
  }
  const cacheKey = `${config.backendUrl}|${config.bookstoreSalesChannelId || ""}|${config.regionId}`;
  if (!options?.forceRefresh && feedCache && feedCache.key === cacheKey && Date.now() < feedCache.expiresAtMs) {
    return feedCache.payload;
  }
  const bookstoreConfig = {
    ...config,
    publishableKey: config.bookstorePublishableKey,
    salesChannelId: config.bookstoreSalesChannelId || ""
  };
  const region = await resolveMedusaRegion(bookstoreConfig);
  const params = new URLSearchParams({
    region_id: region.regionId,
    limit: "100",
    fields: "*variants.calculated_price,+variants.inventory_quantity,+metadata,+categories,+collection"
  });
  const [productsRes, collectionsRes, authors] = await Promise.all([
    fetchMedusaWithColdStartHandling(`${config.backendUrl}/store/products?${params.toString()}`, {
      method: "GET",
      headers: {
        "x-publishable-api-key": config.bookstorePublishableKey,
        Accept: "application/json"
      }
    }),
    fetchMedusaWithColdStartHandling(`${config.backendUrl}/store/collections?limit=50`, {
      method: "GET",
      headers: {
        "x-publishable-api-key": config.bookstorePublishableKey,
        Accept: "application/json"
      }
    }).catch(() => null),
    fetchPublishedFirestoreAuthors(options?.db)
  ]);
  if (!productsRes.ok) {
    throw Object.assign(
      new Error(`Medusa Bookstore catalogue fetch failed (HTTP ${productsRes.status}).`),
      { statusCode: 503 }
    );
  }
  const productsData = await productsRes.json();
  const collectionsData = collectionsRes && collectionsRes.ok ? await collectionsRes.json().catch(() => ({})) : {};
  const payload = projectMedusaProductsToBookstoreFeed(
    productsData.products || [],
    authors,
    collectionsData.collections || []
  );
  feedCache = {
    key: cacheKey,
    expiresAtMs: Date.now() + FEED_CACHE_TTL_MS,
    payload
  };
  return payload;
}
function resolveAllowedBookstoreOrigins() {
  const origins = /* @__PURE__ */ new Set([
    "https://books.astralink.in",
    "https://astralink.in",
    "https://www.astralink.in"
  ]);
  const rawEntries = [
    process.env.VITE_ASTRALINK_BOOKSTORE_ORIGIN || "",
    process.env.VITE_ASTRALINK_PUBLISHING_ORIGIN || "",
    ...(process.env.ASTRALINK_BOOKSTORE_ORIGINS || "").split(",")
  ];
  for (const entry of rawEntries) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        origins.add(parsed.origin);
      }
    } catch {
    }
  }
  if (process.env.NODE_ENV !== "production") {
    origins.add("http://localhost:3000");
    origins.add("http://127.0.0.1:3000");
    origins.add("http://localhost:5173");
    origins.add("http://127.0.0.1:5173");
  }
  return origins;
}
function createLiveBookstoreCatalogueHandler(options = {}) {
  const allowedOrigins = resolveAllowedBookstoreOrigins();
  return async (req, res) => {
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff"
    });
    const origin = req.get("origin");
    if (origin) {
      const hostOrigin = `${req.protocol}://${req.get("host") || ""}`;
      if (origin === hostOrigin || allowedOrigins.has(origin)) {
        res.set("Access-Control-Allow-Origin", origin);
        res.set("Vary", "Origin");
        res.set("Access-Control-Allow-Methods", "GET, OPTIONS");
        res.set("Access-Control-Allow-Headers", "Accept");
      }
    }
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    if (req.method !== "GET") {
      res.set("Allow", "GET");
      return res.status(405).json({ error: "Method not allowed." });
    }
    try {
      const forceRefresh = req.query.refresh === "true" || req.query.refresh === "1";
      const payload = await fetchLiveBookstoreCatalogue({
        db: options.db,
        forceRefresh
      });
      return res.status(200).json(payload);
    } catch (err) {
      const statusCode = typeof err?.statusCode === "number" ? err.statusCode : 503;
      const missingVars = err?.missingVars;
      return res.status(statusCode).json({
        error: "Live Bookstore catalogue is currently unavailable.",
        ...Array.isArray(missingVars) ? { missingVars } : {}
      });
    }
  };
}

// server/medusa/adminRouter.ts
var SAFE_ID_RE2 = /^[A-Za-z0-9_-]{2,120}$/;
var HANDLE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
var ISBN13_RE = /^\d{13}$/;
function sanitizeText(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}
function validateSafeMediaUrl(raw) {
  if (raw === void 0 || raw === null || raw === "") return { ok: true, value: "" };
  if (typeof raw !== "string") return { ok: false };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: "" };
  if (/^\/(?:assets|storefront-assets)\/[A-Za-z0-9._/-]+$/.test(trimmed)) {
    return { ok: true, value: trimmed };
  }
  try {
    return { ok: true, value: validatePublicHttpsUrl(trimmed) };
  } catch {
    return { ok: false };
  }
}
function parseAllowedOrigins(explicit) {
  const origins = /* @__PURE__ */ new Set([
    "https://admin.astralink.in",
    "https://astralink.in",
    "https://www.astralink.in"
  ]);
  const rawList = [
    ...explicit || [],
    process.env.VITE_ASTRALINK_ADMIN_ORIGIN || "",
    process.env.VITE_ASTRALINK_PUBLISHING_ORIGIN || "",
    ...(process.env.ASTRALINK_ADMIN_ORIGINS || "").split(",")
  ];
  for (const entry of rawList) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        origins.add(parsed.origin);
      }
    } catch {
    }
  }
  if (process.env.NODE_ENV !== "production") {
    origins.add("http://localhost:3000");
    origins.add("http://127.0.0.1:3000");
    origins.add("http://localhost:3001");
    origins.add("http://127.0.0.1:3001");
    origins.add("http://localhost:5173");
    origins.add("http://127.0.0.1:5173");
  }
  return origins;
}
function extractBearerToken2(req) {
  const header = req.get("authorization") || "";
  const match = /^Bearer\s+([^\s]{1,8192})$/.exec(header);
  return match ? match[1] : null;
}
async function defaultAuthorizeAdmin(auth, db, idToken) {
  const decoded = await auth.verifyIdToken(idToken, true);
  const staffSnap = await db.doc(`admins/${decoded.uid}`).get();
  const staffData = staffSnap.exists ? staffSnap.data() : void 0;
  const derived = deriveAdminCapabilities(decoded, staffData);
  const isAdmin = Boolean(
    decoded.email_verified === true && staffData?.active === true && staffData?.role === "admin"
  );
  return {
    uid: decoded.uid,
    email: typeof decoded.email === "string" ? decoded.email : "",
    capabilities: {
      catalogueManager: Boolean(
        derived.booksManager || derived.categoriesManager || derived.pricingInventoryManager
      ),
      cataloguePublisher: Boolean(derived.publicationApprover),
      publicationApprover: Boolean(derived.publicationApprover),
      storefrontPreview: Boolean(derived.storefrontPreview),
      isAdmin
    }
  };
}
function validateEditionsInput(raw) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 10) return null;
  const editions = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const e = item;
    const format = e.format;
    if (format !== "Paperback" && format !== "Hardcover" && format !== "eBook") return null;
    const sku = sanitizeText(e.sku, 80);
    if (!sku) return null;
    const isbn13 = sanitizeText(e.isbn13, 20).replace(/[^0-9]/g, "");
    if (isbn13 && !ISBN13_RE.test(isbn13)) return null;
    const salePriceInr = Number(e.salePriceInr);
    const mrpInr = Number(e.mrpInr ?? e.salePriceInr);
    if (!Number.isFinite(salePriceInr) || salePriceInr <= 0 || salePriceInr > 1e6) return null;
    if (!Number.isFinite(mrpInr) || mrpInr < salePriceInr || mrpInr > 1e6) return null;
    editions.push({
      ...typeof e.id === "string" && SAFE_ID_RE2.test(e.id) ? { id: e.id } : {},
      format,
      ...isbn13 ? { isbn13 } : {},
      sku,
      mrpInr: Math.round(mrpInr),
      salePriceInr: Math.round(salePriceInr),
      ...typeof e.stockOnHand === "number" && Number.isInteger(e.stockOnHand) && e.stockOnHand >= 0 ? { stockOnHand: e.stockOnHand } : {},
      ...typeof e.reorderPoint === "number" && Number.isInteger(e.reorderPoint) && e.reorderPoint >= 0 ? { reorderPoint: e.reorderPoint } : {},
      ...typeof e.weightGrams === "number" && Number.isFinite(e.weightGrams) && e.weightGrams >= 0 ? { weightGrams: Math.round(e.weightGrams) } : {},
      ...typeof e.pages === "number" && Number.isInteger(e.pages) && e.pages >= 0 ? { pages: e.pages } : {},
      active: e.active !== false
    });
  }
  return editions;
}
function createMedusaAdminRouter(options) {
  const router = express6.Router();
  const allowedOrigins = parseAllowedOrigins(options.allowedOrigins);
  const authorize = options.adminAuthorizer ?? ((token) => defaultAuthorizeAdmin(options.auth, options.db, token));
  router.use((req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff"
    });
    const origin = req.get("origin");
    if (origin) {
      const hostOrigin = `${req.protocol}://${req.get("host") || ""}`;
      if (origin !== hostOrigin && !allowedOrigins.has(origin)) {
        return res.status(403).json({ error: "Origin denied.", code: "ORIGIN_DENIED" });
      }
      res.set("Access-Control-Allow-Origin", origin);
      res.set("Vary", "Origin");
      res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
    }
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    return next();
  });
  router.use(express6.json({ limit: "128kb", strict: true }));
  const requireAdmin = (requiredCapability, handler) => asyncRoute(async (req, res) => {
    const token = extractBearerToken2(req);
    if (!token) {
      return res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
    }
    let actor;
    try {
      actor = await authorize(token);
    } catch {
      return res.status(401).json({ error: "Invalid or expired admin token.", code: "UNAUTHENTICATED" });
    }
    const caps = actor.capabilities;
    if (!caps.isAdmin && !caps.storefrontPreview && !caps.catalogueManager && !caps.cataloguePublisher) {
      return res.status(403).json({ error: "Administrator permission required.", code: "FORBIDDEN" });
    }
    if (requiredCapability === "manage" && !caps.catalogueManager && !caps.cataloguePublisher) {
      return res.status(403).json({ error: "Catalogue management permission required.", code: "FORBIDDEN" });
    }
    if (requiredCapability === "publish" && !caps.cataloguePublisher && !caps.publicationApprover) {
      return res.status(403).json({ error: "Catalogue publisher approval required.", code: "FORBIDDEN" });
    }
    try {
      return await handler(req, res, actor);
    } catch (err) {
      if (err instanceof MedusaAdminApiError) {
        return res.status(err.statusCode).json({
          error: err.message,
          code: err.code
        });
      }
      return res.status(503).json({
        error: "Commerce management service is currently unavailable.",
        code: "COMMERCE_UNAVAILABLE"
      });
    }
  });
  router.get(
    "/status",
    requireAdmin("read", async (_req, res, actor) => {
      const config = loadMedusaStoreConfig();
      const overview = await getMedusaAdminOverview(config);
      return res.status(200).json({
        ...overview,
        capabilities: actor.capabilities,
        deferredIntegrations: {
          zohoPayments: "deferred",
          zohoBooks: "deferred",
          liveCheckoutEnabled: false
        },
        checkedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
    })
  );
  router.get(
    "/plans",
    requireAdmin("read", async (_req, res) => {
      const plans = await listMedusaPublishingPlans(loadMedusaStoreConfig());
      return res.status(200).json({ plans });
    })
  );
  router.patch(
    "/plans/:productId",
    requireAdmin("publish", async (req, res) => {
      const productId = sanitizeText(req.params.productId, 120);
      if (!SAFE_ID_RE2.test(productId)) {
        return res.status(400).json({ error: "Invalid plan product ID.", code: "INVALID_INPUT" });
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const patch = {};
      if (body.title !== void 0) {
        const title = sanitizeText(body.title, 160);
        if (!title) return res.status(400).json({ error: "Plan title cannot be empty.", code: "INVALID_INPUT" });
        patch.title = title;
      }
      if (body.subtitle !== void 0) patch.subtitle = sanitizeText(body.subtitle, 240);
      if (body.description !== void 0) patch.description = sanitizeText(body.description, 2e3);
      if (body.status !== void 0) {
        if (body.status !== "published" && body.status !== "draft") {
          return res.status(400).json({ error: "Plan status must be published or draft.", code: "INVALID_INPUT" });
        }
        patch.status = body.status;
      }
      if (body.priceInr !== void 0) {
        const price2 = Number(body.priceInr);
        if (!Number.isFinite(price2) || price2 <= 0 || price2 > 1e7) {
          return res.status(400).json({ error: "Plan INR price must be a positive number.", code: "INVALID_INPUT" });
        }
        patch.priceInr = Math.round(price2);
      }
      if (body.originalPriceInr !== void 0) {
        if (body.originalPriceInr === null || body.originalPriceInr === "") {
          patch.originalPriceInr = null;
        } else {
          const orig = Number(body.originalPriceInr);
          if (!Number.isFinite(orig) || orig <= 0 || orig > 1e7) {
            return res.status(400).json({ error: "Original INR price must be a positive number.", code: "INVALID_INPUT" });
          }
          patch.originalPriceInr = Math.round(orig);
        }
      }
      if (body.gstRatePercent !== void 0) {
        const gst = Number(body.gstRatePercent);
        if (!Number.isFinite(gst) || gst < 0 || gst > 28) {
          return res.status(400).json({ error: "GST rate must be between 0% and 28%.", code: "INVALID_INPUT" });
        }
        patch.gstRatePercent = gst;
      }
      if (body.sacCode !== void 0) patch.sacCode = sanitizeText(body.sacCode, 20);
      if (body.royalty !== void 0) patch.royalty = sanitizeText(body.royalty, 80);
      if (body.discountLabel !== void 0) patch.discountLabel = sanitizeText(body.discountLabel, 80);
      if (body.features !== void 0) {
        if (!Array.isArray(body.features) || body.features.length > 40) {
          return res.status(400).json({ error: "Plan features must be a list of up to 40 items.", code: "INVALID_INPUT" });
        }
        patch.features = body.features.map((item) => sanitizeText(item, 240)).filter(Boolean);
      }
      const plan = await updateMedusaPublishingPlan(loadMedusaStoreConfig(), productId, patch);
      clearMedusaCatalogCache();
      return res.status(200).json({ plan });
    })
  );
  router.get(
    "/books",
    requireAdmin("read", async (_req, res) => {
      const books = await listMedusaBookstoreProducts(loadMedusaStoreConfig());
      return res.status(200).json({ books });
    })
  );
  router.post(
    "/books",
    requireAdmin("manage", async (req, res) => {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const title = sanitizeText(body.title, 160);
      const handle = sanitizeText(body.handle, 120).toLowerCase();
      const editions = validateEditionsInput(body.editions);
      if (!title || !HANDLE_RE.test(handle) || !editions) {
        return res.status(400).json({
          error: "Valid title, kebab-case handle, and at least one valid edition (SKU, INR price) are required.",
          code: "INVALID_INPUT"
        });
      }
      const rawThumb = body.thumbnail !== void 0 ? body.thumbnail : body.coverImageUrl;
      const thumbCheck = validateSafeMediaUrl(rawThumb);
      if (!thumbCheck.ok) {
        return res.status(400).json({
          error: "Cover image URL must be a valid public HTTPS URL or /assets/ path.",
          code: "INVALID_INPUT"
        });
      }
      const input = {
        title,
        subtitle: sanitizeText(body.subtitle, 240),
        handle,
        description: sanitizeText(body.description, 3e3),
        status: "draft",
        // New books always start as draft until explicitly published
        ...thumbCheck.value ? { thumbnail: thumbCheck.value } : {},
        categoryIds: Array.isArray(body.categoryIds) ? body.categoryIds.filter((id2) => typeof id2 === "string" && SAFE_ID_RE2.test(id2)) : [],
        collectionId: typeof body.collectionId === "string" && SAFE_ID_RE2.test(body.collectionId) ? body.collectionId : null,
        collectionIds: Array.isArray(body.collectionIds) ? body.collectionIds.filter((id2) => typeof id2 === "string" && SAFE_ID_RE2.test(id2)) : [],
        authorIds: Array.isArray(body.authorIds) ? body.authorIds.filter((id2) => typeof id2 === "string" && SAFE_ID_RE2.test(id2)) : [],
        authorName: sanitizeText(body.authorName, 120),
        language: sanitizeText(body.language, 60) || "English",
        genre: sanitizeText(body.genre, 100),
        imprint: sanitizeText(body.imprint, 120) || "Astralink Publishing",
        publishingProjectId: sanitizeText(body.publishingProjectId, 80),
        featured: Boolean(body.featured),
        newArrival: Boolean(body.newArrival),
        bestseller: Boolean(body.bestseller),
        hsnCode: sanitizeText(body.hsnCode, 20) || "4901",
        gstRatePercent: typeof body.gstRatePercent === "number" && body.gstRatePercent >= 0 && body.gstRatePercent <= 28 ? body.gstRatePercent : 0,
        editions
      };
      const book = await createMedusaBookstoreProduct(loadMedusaStoreConfig(), input);
      clearBookstoreFeedCache();
      return res.status(201).json({ book });
    })
  );
  router.patch(
    "/books/:productId",
    requireAdmin("manage", async (req, res) => {
      const productId = sanitizeText(req.params.productId, 120);
      if (!SAFE_ID_RE2.test(productId)) {
        return res.status(400).json({ error: "Invalid book product ID.", code: "INVALID_INPUT" });
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const patch = {};
      if (body.title !== void 0) {
        const title = sanitizeText(body.title, 160);
        if (!title) return res.status(400).json({ error: "Book title cannot be empty.", code: "INVALID_INPUT" });
        patch.title = title;
      }
      if (body.subtitle !== void 0) patch.subtitle = sanitizeText(body.subtitle, 240);
      if (body.handle !== void 0) {
        const handle = sanitizeText(body.handle, 120).toLowerCase();
        if (!HANDLE_RE.test(handle)) {
          return res.status(400).json({ error: "Handle must be lowercase kebab-case.", code: "INVALID_INPUT" });
        }
        patch.handle = handle;
      }
      if (body.description !== void 0) patch.description = sanitizeText(body.description, 3e3);
      if (body.categoryIds !== void 0 && Array.isArray(body.categoryIds)) {
        patch.categoryIds = body.categoryIds.filter(
          (id2) => typeof id2 === "string" && SAFE_ID_RE2.test(id2)
        );
      }
      if (body.collectionId !== void 0) {
        patch.collectionId = typeof body.collectionId === "string" && SAFE_ID_RE2.test(body.collectionId) ? body.collectionId : null;
      }
      if (body.collectionIds !== void 0 && Array.isArray(body.collectionIds)) {
        patch.collectionIds = body.collectionIds.filter(
          (id2) => typeof id2 === "string" && SAFE_ID_RE2.test(id2)
        );
      }
      if (body.authorIds !== void 0 && Array.isArray(body.authorIds)) {
        patch.authorIds = body.authorIds.filter(
          (id2) => typeof id2 === "string" && SAFE_ID_RE2.test(id2)
        );
      }
      if (body.authorName !== void 0) patch.authorName = sanitizeText(body.authorName, 120);
      if (body.language !== void 0) patch.language = sanitizeText(body.language, 60);
      if (body.genre !== void 0) patch.genre = sanitizeText(body.genre, 100);
      if (body.imprint !== void 0) patch.imprint = sanitizeText(body.imprint, 120);
      if (body.publishingProjectId !== void 0) {
        patch.publishingProjectId = sanitizeText(body.publishingProjectId, 80);
      }
      if (body.featured !== void 0) patch.featured = Boolean(body.featured);
      if (body.newArrival !== void 0) patch.newArrival = Boolean(body.newArrival);
      if (body.bestseller !== void 0) patch.bestseller = Boolean(body.bestseller);
      if (body.hsnCode !== void 0) patch.hsnCode = sanitizeText(body.hsnCode, 20);
      if (body.gstRatePercent !== void 0) {
        const gst = Number(body.gstRatePercent);
        if (!Number.isFinite(gst) || gst < 0 || gst > 28) {
          return res.status(400).json({ error: "GST rate must be between 0% and 28%.", code: "INVALID_INPUT" });
        }
        patch.gstRatePercent = gst;
      }
      if (body.thumbnail !== void 0 || body.coverImageUrl !== void 0) {
        const rawThumb = body.thumbnail !== void 0 ? body.thumbnail : body.coverImageUrl;
        const thumbCheck = validateSafeMediaUrl(rawThumb);
        if (!thumbCheck.ok) {
          return res.status(400).json({
            error: "Cover image URL must be a valid public HTTPS URL or /assets/ path.",
            code: "INVALID_INPUT"
          });
        }
        patch.thumbnail = thumbCheck.value;
      }
      if (body.editions !== void 0) {
        const editions = validateEditionsInput(body.editions);
        if (!editions) {
          return res.status(400).json({ error: "Invalid editions payload.", code: "INVALID_INPUT" });
        }
        patch.editions = editions;
      }
      const book = await updateMedusaBookstoreProduct(loadMedusaStoreConfig(), productId, patch);
      clearBookstoreFeedCache();
      return res.status(200).json({ book });
    })
  );
  router.post(
    "/books/:productId/publication",
    requireAdmin("publish", async (req, res) => {
      const productId = sanitizeText(req.params.productId, 120);
      if (!SAFE_ID_RE2.test(productId)) {
        return res.status(400).json({ error: "Invalid book product ID.", code: "INVALID_INPUT" });
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      if (body.action !== "publish" && body.action !== "withdraw") {
        return res.status(400).json({
          error: 'Publication action must be "publish" or "withdraw".',
          code: "INVALID_INPUT"
        });
      }
      const book = await setMedusaProductPublication(
        loadMedusaStoreConfig(),
        productId,
        body.action
      );
      clearBookstoreFeedCache();
      return res.status(200).json({ book });
    })
  );
  router.post(
    "/inventory/:inventoryItemId",
    requireAdmin("manage", async (req, res) => {
      const inventoryItemId = sanitizeText(req.params.inventoryItemId, 120);
      if (!SAFE_ID_RE2.test(inventoryItemId)) {
        return res.status(400).json({ error: "Invalid inventory item ID.", code: "INVALID_INPUT" });
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const stockedQuantity = Number(body.stockedQuantity);
      if (!Number.isInteger(stockedQuantity) || stockedQuantity < 0 || stockedQuantity > 1e6) {
        return res.status(400).json({
          error: "stockedQuantity must be an integer between 0 and 1,000,000.",
          code: "INVALID_INPUT"
        });
      }
      const locationId = sanitizeText(body.locationId, 120);
      if (locationId && !SAFE_ID_RE2.test(locationId)) {
        return res.status(400).json({ error: "Invalid stock location ID.", code: "INVALID_INPUT" });
      }
      const updated = await adjustMedusaInventoryLevel(loadMedusaStoreConfig(), {
        inventoryItemId,
        stockedQuantity,
        ...locationId ? { locationId } : {}
      });
      clearBookstoreFeedCache();
      return res.status(200).json({ inventory: updated });
    })
  );
  router.get(
    "/categories",
    requireAdmin("read", async (_req, res) => {
      const categories = await listMedusaCategories(loadMedusaStoreConfig());
      return res.status(200).json({ categories });
    })
  );
  router.post(
    "/categories",
    requireAdmin("manage", async (req, res) => {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const name = sanitizeText(body.name, 120);
      const handle = sanitizeText(body.handle, 120).toLowerCase();
      if (!name || !HANDLE_RE.test(handle)) {
        return res.status(400).json({ error: "Valid category name and kebab-case handle are required.", code: "INVALID_INPUT" });
      }
      const parentCategoryId = sanitizeText(body.parentCategoryId, 120);
      if (parentCategoryId && !SAFE_ID_RE2.test(parentCategoryId)) {
        return res.status(400).json({ error: "Invalid parent category ID.", code: "INVALID_INPUT" });
      }
      const category = await createMedusaCategory(loadMedusaStoreConfig(), {
        name,
        handle,
        description: sanitizeText(body.description, 500),
        parentCategoryId: parentCategoryId || null,
        isActive: body.isActive !== false
      });
      clearBookstoreFeedCache();
      return res.status(201).json({ category });
    })
  );
  router.get(
    "/collections",
    requireAdmin("read", async (_req, res) => {
      const collections = await listMedusaCollections(loadMedusaStoreConfig());
      return res.status(200).json({ collections });
    })
  );
  router.post(
    "/collections",
    requireAdmin("manage", async (req, res) => {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const title = sanitizeText(body.title, 120);
      const handle = sanitizeText(body.handle, 120).toLowerCase();
      if (!title || !HANDLE_RE.test(handle)) {
        return res.status(400).json({ error: "Valid collection title and kebab-case handle are required.", code: "INVALID_INPUT" });
      }
      const collection = await createMedusaCollection(loadMedusaStoreConfig(), {
        title,
        handle,
        description: sanitizeText(body.description, 500),
        featured: Boolean(body.featured)
      });
      clearBookstoreFeedCache();
      return res.status(201).json({ collection });
    })
  );
  const PROMO_CODE_RE = /^[A-Za-z0-9_-]{3,40}$/;
  router.get(
    "/promotions",
    requireAdmin("read", async (_req, res) => {
      const promotions = await listMedusaPromotions(loadMedusaStoreConfig());
      return res.status(200).json({ promotions });
    })
  );
  router.post(
    "/promotions",
    requireAdmin("manage", async (req, res) => {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const code = sanitizeText(body.code, 40).toUpperCase();
      const type = body.type === "percentage" || body.type === "fixed" ? body.type : null;
      const value = Number(body.value);
      if (!PROMO_CODE_RE.test(code) || !type || !Number.isFinite(value) || value <= 0 || type === "percentage" && value > 100 || type === "fixed" && value > 1e6) {
        return res.status(400).json({
          error: 'Provide a valid coupon code, discount type ("percentage" or "fixed"), and positive value.',
          code: "INVALID_INPUT"
        });
      }
      const minOrderInr = body.minOrderInr !== void 0 ? Number(body.minOrderInr) : 0;
      if (!Number.isFinite(minOrderInr) || minOrderInr < 0 || minOrderInr > 1e7) {
        return res.status(400).json({ error: "Invalid minimum purchase amount.", code: "INVALID_INPUT" });
      }
      const status = body.status === "active" || body.status === "draft" || body.status === "inactive" ? body.status : "active";
      const input = {
        code,
        title: sanitizeText(body.title, 120) || code,
        type,
        value,
        minOrderInr,
        status,
        ...sanitizeText(body.startsAt, 40) ? { startsAt: sanitizeText(body.startsAt, 40) } : {},
        ...sanitizeText(body.endsAt, 40) ? { endsAt: sanitizeText(body.endsAt, 40) } : {},
        salesChannelIds: Array.isArray(body.salesChannelIds) ? body.salesChannelIds.filter((id2) => typeof id2 === "string" && SAFE_ID_RE2.test(id2)) : [],
        productIds: Array.isArray(body.productIds) ? body.productIds.filter((id2) => typeof id2 === "string" && SAFE_ID_RE2.test(id2)) : [],
        collectionIds: Array.isArray(body.collectionIds) ? body.collectionIds.filter((id2) => typeof id2 === "string" && SAFE_ID_RE2.test(id2)) : []
      };
      const promotion = await createMedusaPromotion(loadMedusaStoreConfig(), input);
      return res.status(201).json({ promotion });
    })
  );
  router.patch(
    "/promotions/:promotionId",
    requireAdmin("manage", async (req, res) => {
      const promotionId = sanitizeText(req.params.promotionId, 120);
      if (!SAFE_ID_RE2.test(promotionId)) {
        return res.status(400).json({ error: "Invalid promotion ID.", code: "INVALID_INPUT" });
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const patch = {};
      if (body.code !== void 0) {
        const code = sanitizeText(body.code, 40).toUpperCase();
        if (!PROMO_CODE_RE.test(code)) {
          return res.status(400).json({ error: "Invalid coupon code.", code: "INVALID_INPUT" });
        }
        patch.code = code;
      }
      if (body.status !== void 0) {
        if (body.status !== "active" && body.status !== "draft" && body.status !== "inactive") {
          return res.status(400).json({ error: "Status must be active, draft, or inactive.", code: "INVALID_INPUT" });
        }
        patch.status = body.status;
      }
      if (body.type !== void 0 || body.value !== void 0) {
        const type = body.type === "percentage" || body.type === "fixed" ? body.type : null;
        const value = Number(body.value);
        if (!type || !Number.isFinite(value) || value <= 0 || type === "percentage" && value > 100) {
          return res.status(400).json({ error: "Invalid discount type or value.", code: "INVALID_INPUT" });
        }
        patch.type = type;
        patch.value = value;
      }
      const promotion = await updateMedusaPromotion(loadMedusaStoreConfig(), promotionId, patch);
      return res.status(200).json({ promotion });
    })
  );
  async function readShippingState() {
    if (options.shippingConfigMemory) {
      return options.shippingConfigMemory.state;
    }
    try {
      if (options.db && typeof options.db.doc === "function") {
        const snap = await options.db.doc("commerce_shipping_config/default").get();
        if (snap.exists) {
          const data = snap.data();
          return {
            zones: Array.isArray(data?.zones) && data.zones.length > 0 ? data.zones : DEFAULT_SHIPPING_CONFIG.zones,
            dispatch: data?.dispatch ? { ...DEFAULT_SHIPPING_CONFIG.dispatch, ...data.dispatch } : DEFAULT_SHIPPING_CONFIG.dispatch
          };
        }
      }
    } catch {
    }
    return DEFAULT_SHIPPING_CONFIG;
  }
  async function saveShippingState(next) {
    if (options.shippingConfigMemory) {
      options.shippingConfigMemory.state = next;
      return;
    }
    if (options.db && typeof options.db.doc === "function") {
      await options.db.doc("commerce_shipping_config/default").set(next, { merge: true });
    }
  }
  router.get(
    "/shipping",
    requireAdmin("read", async (_req, res) => {
      const state = await readShippingState();
      const config = loadMedusaStoreConfig();
      let medusaShippingOptions = [];
      if (evaluateMedusaAdminConfig(config).configured) {
        try {
          medusaShippingOptions = await listMedusaShippingOptions(config);
        } catch {
        }
      }
      return res.status(200).json({
        zones: state.zones,
        dispatch: state.dispatch,
        medusaShippingOptions
      });
    })
  );
  router.post(
    "/shipping/zones",
    requireAdmin("manage", async (req, res) => {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const id2 = sanitizeText(body.id, 80) || `zone_${Date.now()}`;
      const name = sanitizeText(body.name, 120);
      const regions = Array.isArray(body.regions) ? body.regions.map((r) => sanitizeText(r, 80)).filter(Boolean) : [];
      const pincodePrefixes = Array.isArray(body.pincodePrefixes) ? body.pincodePrefixes.map((p) => sanitizeText(p, 6).replace(/[^0-9]/g, "")).filter((p) => p.length >= 1 && p.length <= 6) : [];
      const rawMethods = Array.isArray(body.methods) ? body.methods : [];
      if (!SAFE_ID_RE2.test(id2) || !name || pincodePrefixes.length === 0 || rawMethods.length === 0) {
        return res.status(400).json({
          error: "Shipping zone requires a name, at least one numeric PIN prefix, and at least one shipping method.",
          code: "INVALID_INPUT"
        });
      }
      const methods = [];
      for (const raw of rawMethods) {
        if (!raw || typeof raw !== "object") {
          return res.status(400).json({ error: "Invalid shipping method.", code: "INVALID_INPUT" });
        }
        const m = raw;
        const methodName = sanitizeText(m.name, 100);
        const carrier = sanitizeText(m.carrier, 80);
        const flatRateInr = Number(m.flatRateInr ?? 0);
        const weightRatePer500gInr = Number(m.weightRatePer500gInr ?? 0);
        const freeThresholdInr = Number(m.freeThresholdInr ?? 0);
        const authorCopyFlatRateInr = Number(m.authorCopyFlatRateInr ?? flatRateInr);
        if (!methodName || !carrier || !Number.isFinite(flatRateInr) || flatRateInr < 0 || !Number.isFinite(weightRatePer500gInr) || weightRatePer500gInr < 0 || !Number.isFinite(freeThresholdInr) || freeThresholdInr < 0) {
          return res.status(400).json({ error: "Shipping method has invalid name, carrier, or INR rates.", code: "INVALID_INPUT" });
        }
        methods.push({
          id: sanitizeText(m.id, 80) || `sm_${Date.now()}_${methods.length + 1}`,
          name: methodName,
          carrier,
          estimatedDays: sanitizeText(m.estimatedDays, 60) || "3\u20136 business days",
          flatRateInr: Math.round(flatRateInr),
          weightRatePer500gInr: Math.round(weightRatePer500gInr),
          freeThresholdInr: Math.round(freeThresholdInr),
          authorCopyFlatRateInr: Math.round(Math.max(0, authorCopyFlatRateInr)),
          codAvailable: Boolean(m.codAvailable),
          active: m.active !== false
        });
      }
      const zone = {
        id: id2,
        name,
        regions: regions.length > 0 ? regions : [name],
        pincodePrefixes,
        serviceable: body.serviceable !== false,
        methods
      };
      const current = await readShippingState();
      const idx = current.zones.findIndex((z) => z.id === zone.id);
      const nextZones = idx >= 0 ? current.zones.map((z) => z.id === zone.id ? zone : z) : [...current.zones, zone];
      await saveShippingState({ ...current, zones: nextZones });
      return res.status(200).json({ zone, zones: nextZones });
    })
  );
  router.patch(
    "/shipping/dispatch",
    requireAdmin("manage", async (req, res) => {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const current = await readShippingState();
      const originPincode = body.originPincode !== void 0 ? sanitizeText(body.originPincode, 10) : current.dispatch.originPincode;
      if (!isValidIndianPincode(originPincode)) {
        return res.status(400).json({ error: "Origin warehouse PIN code must be a valid 6-digit Indian PIN.", code: "INVALID_INPUT" });
      }
      const handlingHours = body.handlingHours !== void 0 ? Number(body.handlingHours) : current.dispatch.handlingHours;
      if (!Number.isFinite(handlingHours) || handlingHours < 1 || handlingHours > 240) {
        return res.status(400).json({ error: "Handling hours must be between 1 and 240.", code: "INVALID_INPUT" });
      }
      const nextDispatch = {
        originWarehouseName: sanitizeText(body.originWarehouseName, 140) || current.dispatch.originWarehouseName,
        originPincode,
        handlingHours: Math.round(handlingHours),
        cutoffTimeIst: sanitizeText(body.cutoffTimeIst, 20) || current.dispatch.cutoffTimeIst,
        autoAssignAwb: body.autoAssignAwb !== void 0 ? Boolean(body.autoAssignAwb) : current.dispatch.autoAssignAwb,
        enableCod: body.enableCod !== void 0 ? Boolean(body.enableCod) : current.dispatch.enableCod,
        maxCodOrderInr: body.maxCodOrderInr !== void 0 && Number.isFinite(Number(body.maxCodOrderInr)) ? Math.max(0, Math.round(Number(body.maxCodOrderInr))) : current.dispatch.maxCodOrderInr
      };
      await saveShippingState({ ...current, dispatch: nextDispatch });
      return res.status(200).json({ dispatch: nextDispatch });
    })
  );
  async function loadAllAdminOrders() {
    const byId = /* @__PURE__ */ new Map();
    const config = loadMedusaStoreConfig();
    if (evaluateMedusaAdminConfig(config).configured) {
      try {
        const medusaOrders = await listMedusaAdminOrders(config);
        for (const order of medusaOrders) {
          byId.set(order.id, order);
        }
      } catch {
      }
    }
    if (options.db && typeof options.db.collection === "function") {
      try {
        const snap = await options.db.collection("commerce_orders").limit(200).get();
        for (const docSnap of snap.docs) {
          const data = docSnap.data();
          if (data) {
            const existing = byId.get(docSnap.id);
            byId.set(docSnap.id, existing ? { ...existing, ...data, id: docSnap.id } : { ...data, id: docSnap.id });
          }
        }
      } catch {
      }
    }
    if (options.commerceOrdersMemory) {
      for (const [id2, rec] of options.commerceOrdersMemory.entries()) {
        byId.set(id2, { ...rec, id: id2 });
      }
    }
    return Array.from(byId.values()).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  }
  async function saveAdminOrder(order) {
    if (options.commerceOrdersMemory) {
      options.commerceOrdersMemory.set(order.id, order);
      return;
    }
    if (options.db && typeof options.db.doc === "function") {
      await options.db.doc(`commerce_orders/${order.id}`).set(order, { merge: true });
    }
  }
  router.get(
    "/orders",
    requireAdmin("read", async (req, res) => {
      const classification = sanitizeText(req.query.classification, 30).toLowerCase();
      const paymentStatus = sanitizeText(req.query.paymentStatus, 30).toLowerCase();
      const fulfilmentStatus = sanitizeText(req.query.fulfilmentStatus, 30).toLowerCase();
      const q = sanitizeText(req.query.q, 120).toLowerCase();
      let orders = await loadAllAdminOrders();
      if (classification === "publishing" || classification === "bookstore") {
        orders = orders.filter((o) => o.classification === classification);
      }
      if (paymentStatus && paymentStatus !== "all") {
        orders = orders.filter((o) => o.paymentStatus === paymentStatus);
      }
      if (fulfilmentStatus && fulfilmentStatus !== "all") {
        orders = orders.filter((o) => o.fulfilmentStatus === fulfilmentStatus);
      }
      if (q) {
        orders = orders.filter(
          (o) => o.orderNumber.toLowerCase().includes(q) || o.customerName.toLowerCase().includes(q) || o.customerEmail.toLowerCase().includes(q) || (o.trackingNumber || "").toLowerCase().includes(q) || o.items.some((item) => item.title.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q))
        );
      }
      return res.status(200).json({ orders });
    })
  );
  router.get(
    "/orders/:orderId",
    requireAdmin("read", async (req, res) => {
      const orderId = sanitizeText(req.params.orderId, 120);
      if (!SAFE_ID_RE2.test(orderId)) {
        return res.status(400).json({ error: "Invalid order ID.", code: "INVALID_INPUT" });
      }
      const orders = await loadAllAdminOrders();
      let found = orders.find((o) => o.id === orderId) || null;
      if (!found && evaluateMedusaAdminConfig(loadMedusaStoreConfig()).configured) {
        found = await getMedusaAdminOrder(loadMedusaStoreConfig(), orderId);
      }
      if (!found) {
        return res.status(404).json({ error: "Order not found.", code: "ORDER_NOT_FOUND" });
      }
      return res.status(200).json({ order: found });
    })
  );
  router.post(
    "/orders/:orderId/fulfilment",
    requireAdmin("manage", async (req, res, actor) => {
      const orderId = sanitizeText(req.params.orderId, 120);
      if (!SAFE_ID_RE2.test(orderId)) {
        return res.status(400).json({ error: "Invalid order ID.", code: "INVALID_INPUT" });
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const actionType = sanitizeText(body.action, 40);
      const highImpactActions = /* @__PURE__ */ new Set(["cancel", "mark_returned", "request_refund", "resolve_refund", "record_offline_payment"]);
      if (highImpactActions.has(actionType) && !actor.capabilities.cataloguePublisher && !actor.capabilities.publicationApprover && !actor.capabilities.isAdmin) {
        return res.status(403).json({
          error: "Senior administrator approval is required for cancellations, returns, refunds, or offline payments.",
          code: "FORBIDDEN"
        });
      }
      let parsedAction = null;
      switch (actionType) {
        case "confirm":
        case "process":
        case "pack":
        case "deliver":
          parsedAction = { action: actionType, note: sanitizeText(body.note, 300) || void 0 };
          break;
        case "ship":
          parsedAction = {
            action: "ship",
            courierName: sanitizeText(body.courierName, 80),
            trackingNumber: sanitizeText(body.trackingNumber, 80),
            trackingUrl: sanitizeText(body.trackingUrl, 300) || void 0,
            note: sanitizeText(body.note, 300) || void 0
          };
          break;
        case "cancel":
          parsedAction = { action: "cancel", reason: sanitizeText(body.reason, 300) };
          break;
        case "mark_returned":
          parsedAction = { action: "mark_returned", reason: sanitizeText(body.reason, 300) };
          break;
        case "issue_digital":
          parsedAction = { action: "issue_digital" };
          break;
        case "revoke_digital":
          parsedAction = { action: "revoke_digital", reason: sanitizeText(body.reason, 300) || void 0 };
          break;
        case "record_offline_payment":
          parsedAction = {
            action: "record_offline_payment",
            amountInr: Number(body.amountInr),
            reference: sanitizeText(body.reference, 80)
          };
          break;
        case "request_refund":
          parsedAction = {
            action: "request_refund",
            amountInr: Number(body.amountInr),
            reason: sanitizeText(body.reason, 300)
          };
          break;
        case "resolve_refund":
          parsedAction = {
            action: "resolve_refund",
            approve: Boolean(body.approve),
            note: sanitizeText(body.note, 300) || void 0
          };
          break;
        default:
          return res.status(400).json({ error: "Unsupported fulfilment action.", code: "INVALID_ACTION" });
      }
      if (!parsedAction) {
        return res.status(400).json({ error: "Unsupported fulfilment action.", code: "INVALID_ACTION" });
      }
      const orders = await loadAllAdminOrders();
      const target = orders.find((o) => o.id === orderId);
      if (!target) {
        return res.status(404).json({ error: "Order not found.", code: "ORDER_NOT_FOUND" });
      }
      const actorLabel = actor.email || actor.uid;
      const result = applyAdminFulfilmentAction(target, parsedAction, actorLabel);
      if (!result.ok) {
        return res.status(result.statusCode).json({ error: result.error, code: "ACTION_REJECTED" });
      }
      const config = loadMedusaStoreConfig();
      if (evaluateMedusaAdminConfig(config).configured && orderId.startsWith("order_")) {
        try {
          if (parsedAction.action === "cancel") {
            await cancelMedusaAdminOrder(config, orderId);
          } else if (parsedAction.action === "pack" && target.items.length > 0) {
            await createMedusaAdminFulfillment(
              config,
              orderId,
              target.items.map((item) => ({ id: item.id, quantity: item.quantity }))
            );
          }
        } catch {
        }
      }
      await saveAdminOrder(result.order);
      return res.status(200).json({ order: result.order });
    })
  );
  const mapFirestoreAuthorDoc = (id2, raw) => {
    const displayName = sanitizeText(raw.displayName ?? raw.name, 100);
    const slug = sanitizeText(raw.slug, 120).toLowerCase() || id2;
    const isPublished = raw.status === "published" && raw.showOnOurAuthors !== false;
    return {
      id: id2,
      displayName,
      slug,
      role: sanitizeText(raw.role ?? raw.roleTitle, 100) || "Author",
      location: sanitizeText(raw.location ?? raw.city, 100),
      bio: sanitizeText(raw.bio ?? raw.biography, 1500),
      awards: sanitizeText(raw.awards, 400),
      photoUrl: sanitizeText(raw.photoUrl, 500),
      photoPalette: sanitizeText(raw.photoPalette, 20) || "navy",
      initials: sanitizeText(raw.initials, 4),
      status: isPublished ? "published" : "draft",
      showOnOurAuthors: isPublished,
      featured: Boolean(raw.featured),
      linkedBookIds: Array.isArray(raw.linkedBookIds) ? raw.linkedBookIds.filter((v) => typeof v === "string" && SAFE_ID_RE2.test(v)) : [],
      updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : (/* @__PURE__ */ new Date()).toISOString()
    };
  };
  router.get(
    "/authors",
    requireAdmin("read", async (_req, res) => {
      if (options.authorsMemory) {
        const authors2 = Array.from(options.authorsMemory.values()).sort(
          (a, b) => a.displayName.localeCompare(b.displayName)
        );
        return res.status(200).json({ authors: authors2 });
      }
      const snap = await options.db.collection("catalogue_authors").limit(500).get();
      const authors = snap.docs.map((docSnap) => mapFirestoreAuthorDoc(docSnap.id, docSnap.data() || {})).sort((a, b) => a.displayName.localeCompare(b.displayName));
      return res.status(200).json({ authors });
    })
  );
  const upsertAuthorHandler = async (req, res, actor, existingId) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const displayName = sanitizeText(body.displayName ?? body.name, 100);
    const slug = sanitizeText(body.slug, 120).toLowerCase();
    if (!displayName || !HANDLE_RE.test(slug)) {
      return res.status(400).json({
        error: "Author name and lowercase kebab-case slug are required.",
        code: "INVALID_INPUT"
      });
    }
    const photoCheck = validateSafeMediaUrl(body.photoUrl);
    if (!photoCheck.ok) {
      return res.status(400).json({
        error: "Author photo URL must be a valid public HTTPS URL or /assets/ path.",
        code: "INVALID_INPUT"
      });
    }
    const publicVisible = body.publicVisible !== void 0 ? Boolean(body.publicVisible) : body.status === "published" || body.showOnOurAuthors === true;
    const authorId = existingId || `author_${slug.replace(/[^a-z0-9_-]/g, "_").slice(0, 64)}`;
    if (!SAFE_ID_RE2.test(authorId)) {
      return res.status(400).json({ error: "Invalid author identifier.", code: "INVALID_INPUT" });
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const record = {
      id: authorId,
      displayName,
      slug,
      role: sanitizeText(body.role ?? body.roleTitle, 100) || "Author",
      location: sanitizeText(body.location ?? body.city, 100),
      bio: sanitizeText(body.bio ?? body.biography, 1500),
      awards: sanitizeText(body.awards, 400),
      photoUrl: photoCheck.value,
      photoPalette: sanitizeText(body.photoPalette, 20) || "navy",
      initials: sanitizeText(body.initials, 4) || displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() || "").join(""),
      status: publicVisible ? "published" : "draft",
      showOnOurAuthors: publicVisible,
      featured: Boolean(body.featured),
      linkedBookIds: Array.isArray(body.linkedBookIds) ? body.linkedBookIds.filter((v) => typeof v === "string" && SAFE_ID_RE2.test(v)) : [],
      updatedAt: now
    };
    if (options.authorsMemory) {
      if (existingId && !options.authorsMemory.has(existingId)) {
        return res.status(404).json({ error: "Author profile not found.", code: "NOT_FOUND" });
      }
      for (const existing of options.authorsMemory.values()) {
        if (existing.id !== authorId && existing.slug === slug) {
          return res.status(409).json({
            error: `An author profile with slug "${slug}" already exists.`,
            code: "DUPLICATE_AUTHOR_SLUG"
          });
        }
      }
      options.authorsMemory.set(authorId, record);
    } else {
      const col = options.db.collection("catalogue_authors");
      if (existingId) {
        const existingSnap = await col.doc(existingId).get();
        if (!existingSnap.exists) {
          return res.status(404).json({ error: "Author profile not found.", code: "NOT_FOUND" });
        }
      } else {
        const dupSnap = await col.where("slug", "==", slug).limit(1).get();
        if (!dupSnap.empty && dupSnap.docs[0].id !== authorId) {
          return res.status(409).json({
            error: `An author profile with slug "${slug}" already exists.`,
            code: "DUPLICATE_AUTHOR_SLUG"
          });
        }
      }
      await col.doc(authorId).set(
        {
          displayName: record.displayName,
          slug: record.slug,
          role: record.role,
          location: record.location,
          bio: record.bio,
          awards: record.awards,
          photoUrl: record.photoUrl,
          photoPalette: record.photoPalette,
          initials: record.initials,
          status: record.status,
          showOnOurAuthors: record.showOnOurAuthors,
          featured: record.featured,
          linkedBookIds: record.linkedBookIds,
          updatedAt: record.updatedAt,
          updatedByUid: actor.uid
        },
        { merge: true }
      );
    }
    clearBookstoreFeedCache();
    return res.status(existingId ? 200 : 201).json({ author: record });
  };
  router.post(
    "/authors",
    requireAdmin("manage", async (req, res, actor) => upsertAuthorHandler(req, res, actor))
  );
  router.patch(
    "/authors/:authorId",
    requireAdmin("manage", async (req, res, actor) => {
      const authorId = sanitizeText(req.params.authorId, 120);
      if (!SAFE_ID_RE2.test(authorId)) {
        return res.status(400).json({ error: "Invalid author identifier.", code: "INVALID_INPUT" });
      }
      return upsertAuthorHandler(req, res, actor, authorId);
    })
  );
  return router;
}

// server.ts
var serverDir = path.dirname(fileURLToPath(import.meta.url));
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    await import("dotenv/config");
  }
  const app = express7();
  app.set("trust proxy", true);
  app.disable("x-powered-by");
  app.disable("etag");
  app.get(["/health", "/healthz"], (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.status(200).json({ status: "ok", service: "astralink-main" });
  });
  const target = process.env.VITE_COMBINED_STAGING === "true" ? combinedTarget(process.env.VITE_STAGING_FIREBASE_CONFIG, firebase_applet_config_default.projectId) : firebase_applet_config_default;
  assertIsolatedMain(process.env, target);
  const firebase = getApps()[0] ?? initializeApp({ projectId: target.projectId });
  const db = getFirestore(firebase, target.firestoreDatabaseId || "(default)");
  const intentStore = new DurableIntentStore(db);
  const apiSecurityHeaders = (_req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff"
    });
    next();
  };
  app.use("/api/purchase-intents", apiSecurityHeaders, createPurchaseIntentsRouter({ firebaseApp: firebase, store: intentStore }));
  app.use("/api/payments/zoho", apiSecurityHeaders, createZohoPaymentsRouter(db, { firebaseApp: firebase, intentStore }));
  app.use("/api/billing/zoho-books", apiSecurityHeaders, createZohoBooksRouter(firebase, db));
  app.use("/api/medusa", apiSecurityHeaders, createMedusaStoreRouter({ firebaseApp: firebase, intentStore, db }));
  const auth = getAuth3(firebase);
  if (process.env.ASTRALINK_ISOLATED_SANDBOX === "true") {
    const feed = createReviewCatalogueFeed({ db, auth });
    app.all("/api/bookstore/v1/catalogue", apiSecurityHeaders, reviewCatalogueHttpHandler(feed));
    app.use("/api/admin/v1/catalogue", apiSecurityHeaders, createIsolatedCatalogueAdminRouter({ db, auth, feed }));
  } else {
    app.all("/api/bookstore/v1/catalogue", apiSecurityHeaders, createLiveBookstoreCatalogueHandler({ db }));
    app.use("/api/admin/v1/commerce", apiSecurityHeaders, createMedusaAdminRouter({ db, auth }));
  }
  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found." }));
  const bookstoreDist = path.resolve(serverDir, "../bookstore/dist");
  const bookstoreEntry = path.join(bookstoreDist, "index.html");
  if (existsSync(bookstoreEntry)) {
    const bookstore = express7.Router();
    bookstore.use(express7.static(bookstoreDist));
    bookstore.get("*", (req, res) => {
      if (!req.accepts("html") || /^\/(?:assets|storefront-assets)(?:\/|$)/.test(req.path)) {
        return res.sendStatus(404);
      }
      res.sendFile(bookstoreEntry);
    });
    app.get(/^\/bookstore$/, (req, res) => {
      res.redirect(308, "/bookstore/" + req.originalUrl.slice(req.path.length));
    });
    app.use("/bookstore", bookstore);
  }
  const authorDist = path.resolve(serverDir, "../admin/dist-author-mounted");
  const authorEntry = path.join(authorDist, "index.html");
  if (existsSync(authorEntry)) {
    app.get(/^\/author-portal$/, (req, res) => {
      res.redirect(308, "/author-portal/" + req.originalUrl.slice(req.path.length));
    });
    app.use("/author-portal/", express7.static(authorDist));
    app.get("/author-portal/*", (req, res) => {
      if (!req.accepts("html") || path.extname(req.path)) return res.sendStatus(404);
      res.sendFile(authorEntry);
    });
  }
  if (process.env.NODE_ENV !== "production") {
    const { createServer } = await import("vite");
    const vite = await createServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const dist = path.resolve(serverDir, "dist");
    const mainEntry = path.join(dist, "index.html");
    if (existsSync(dist)) {
      app.use(express7.static(dist));
    }
    app.get("*", (_req, res) => {
      if (!existsSync(mainEntry)) {
        return res.status(503).send("Main frontend bundle is unavailable.");
      }
      return res.sendFile(mainEntry);
    });
  }
  const parsedPort = Number.parseInt(process.env.PORT || "", 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : process.env.NODE_ENV === "production" ? 8080 : 3e3;
  const host = process.env.ASTRALINK_ISOLATED_SANDBOX === "true" ? "127.0.0.1" : "0.0.0.0";
  const server = app.listen(port, host, () => {
    console.log(`[Astralink-Main] Listening on http://${host}:${port}`);
  });
  server.on("error", (error) => {
    console.error("[Astralink-Main] HTTP server failed to bind:", error);
    process.exit(1);
  });
}
startServer().catch((error) => {
  console.error("Failed to start Astralink Publishing:", error);
  process.exit(1);
});
