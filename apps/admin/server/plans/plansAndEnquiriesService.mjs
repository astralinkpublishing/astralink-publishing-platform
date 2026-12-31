import { createHash, randomUUID } from 'node:crypto';
import {
  assertAuthorized,
  BackendHttpError,
} from '../foundation/auth.mjs';
import { documentId } from '../submissions/access.mjs';

const CATALOG_PATH = 'publishing_plan_catalog/default';
const ENQUIRIES_COLLECTION = 'website_enquiries';
const PROMO_CODES_COLLECTION = 'promo_codes';

const str = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const sanitizeCurrency = (value) => String(value ?? '').replace(/₹\s*/g, 'INR ');

function computeServerTaxSplit(enteredPricePaise, gstMode) {
  const clean = Math.max(0, Math.round(Number(enteredPricePaise) || 0));
  if (gstMode === 'non_gst') {
    return {
      gstMode: 'non_gst',
      gstRatePct: 0,
      taxableBasePaise: clean,
      gstAmountPaise: 0,
      payableTotalPaise: clean,
      basePricePaise: clean,
    };
  }
  if (gstMode === 'inclusive_18') {
    const taxableBasePaise = Math.round((clean * 100) / 118);
    const gstAmountPaise = Math.max(0, clean - taxableBasePaise);
    return {
      gstMode: 'inclusive_18',
      gstRatePct: 18,
      taxableBasePaise,
      gstAmountPaise,
      payableTotalPaise: clean,
      basePricePaise: clean,
    };
  }
  const gstAmountPaise = Math.round(clean * 0.18);
  return {
    gstMode: 'exclusive_18',
    gstRatePct: 18,
    taxableBasePaise: clean,
    gstAmountPaise,
    payableTotalPaise: clean + gstAmountPaise,
    basePricePaise: clean,
  };
}

function sanitizePlanRecord(raw, idx) {
  const rawId = str(raw?.planId || raw?.planName, 40)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '');
  const planId = rawId || `plan-${idx + 1}`;
  const planName = str(raw?.planName, 80) || planId;
  const gstMode = ['exclusive_18', 'inclusive_18', 'non_gst'].includes(raw?.gstMode)
    ? raw.gstMode
    : 'exclusive_18';
  const enteredPricePaise = Math.max(0, Math.round(Number(raw?.enteredPricePaise) || 0));
  const mrpRaw = raw?.mrpPaise !== null && raw?.mrpPaise !== undefined ? Number(raw.mrpPaise) : 0;
  const mrpPaise =
    Number.isFinite(mrpRaw) && mrpRaw > enteredPricePaise ? Math.round(mrpRaw) : null;
  const defaultRoyaltyPct = Math.min(
    100,
    Math.max(0, Math.round((Number(raw?.defaultRoyaltyPct) || 80) * 100) / 100),
  );
  const includedAuthorCopies = Math.max(
    0,
    Math.min(500, Math.round(Number(raw?.includedAuthorCopies) || 0)),
  );
  const supportedFormats = ['paperback', 'ebook', 'both'].includes(raw?.supportedFormats)
    ? raw.supportedFormats
    : 'both';
  const includedServices = Array.isArray(raw?.includedServices)
    ? raw.includedServices.map((s) => str(s, 220)).filter(Boolean).slice(0, 24)
    : [];
  const deliverables = Array.isArray(raw?.deliverables)
    ? raw.deliverables.map((s) => str(s, 180)).filter(Boolean).slice(0, 16)
    : [];

  return {
    planId,
    planName,
    tagline: str(raw?.tagline, 180),
    active: raw?.active !== false,
    publicOnWebsite: raw?.publicOnWebsite !== false,
    displayOrder: Number.isFinite(Number(raw?.displayOrder)) ? Number(raw.displayOrder) : idx + 1,
    popular: Boolean(raw?.popular),
    badgeLabel: str(raw?.badgeLabel, 40),
    enteredPricePaise,
    mrpPaise,
    gstMode,
    defaultRoyaltyPct,
    royaltyTerms: str(raw?.royaltyTerms, 120) || `${defaultRoyaltyPct}% Net Profit Royalty`,
    supportedFormats,
    includedAuthorCopies,
    publishingTimeline: str(raw?.publishingTimeline, 100) || '25-35 Working Days',
    includedServices,
    deliverables,
    comparison: {
      isbn: str(raw?.comparison?.isbn || 'Paperback + eBook', 80),
      coverDesign: str(raw?.comparison?.coverDesign || 'Custom Cover', 80),
      distribution: str(raw?.comparison?.distribution || 'India + Global', 80),
      authorCopies: str(raw?.comparison?.authorCopies, 60) || `${includedAuthorCopies} Copies`,
      royalty: str(raw?.comparison?.royalty, 60) || `${defaultRoyaltyPct}% Net Profit`,
      marketing: str(raw?.comparison?.marketing || 'Launch Kit', 80),
      support: str(raw?.comparison?.support || 'Dedicated Coordinator', 80),
    },
  };
}

export function buildRuntimePlanCatalogMap(plans = [], existingZeroTestPlan = null) {
  const sorted = [...plans].sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99));
  const out = {};
  for (const plan of sorted) {
    const tax = computeServerTaxSplit(plan.enteredPricePaise, plan.gstMode);
    const termsCore = {
      planId: plan.planId,
      planName: plan.planName,
      active: plan.active !== false,
      publicOnWebsite: plan.publicOnWebsite !== false,
      currency: 'INR',
      basePricePaise: tax.basePricePaise,
      enteredPricePaise: plan.enteredPricePaise,
      mrpPaise: plan.mrpPaise ?? null,
      gstMode: tax.gstMode,
      gstRatePct: tax.gstRatePct,
      taxableBasePaise: tax.taxableBasePaise,
      gstAmountPaise: tax.gstAmountPaise,
      payableTotalPaise: tax.payableTotalPaise,
      defaultRoyaltyPct: plan.defaultRoyaltyPct,
      royaltyTerms: sanitizeCurrency(plan.royaltyTerms),
      tagline: plan.tagline || '',
      popular: Boolean(plan.popular),
      badgeLabel: plan.badgeLabel || '',
      includedServices: (plan.includedServices ?? []).map(sanitizeCurrency),
      deliverables: (plan.deliverables ?? []).map(sanitizeCurrency),
      publishingTimeline: plan.publishingTimeline || '',
      includedAuthorCopies: Number(plan.includedAuthorCopies) || 0,
      comparison: plan.comparison ?? {},
    };
    const version = createHash('sha256')
      .update(
        JSON.stringify({
          planId: termsCore.planId,
          planName: termsCore.planName,
          active: termsCore.active,
          basePricePaise: termsCore.basePricePaise,
          gstMode: termsCore.gstMode,
          royaltyTerms: termsCore.royaltyTerms,
          includedServices: termsCore.includedServices,
          includedAuthorCopies: termsCore.includedAuthorCopies,
        }),
      )
      .digest('hex')
      .slice(0, 16);
    out[plan.planId] = { ...termsCore, version };
  }
  if (existingZeroTestPlan && !out[existingZeroTestPlan.planId]) {
    out[existingZeroTestPlan.planId] = existingZeroTestPlan;
  }
  return out;
}

async function dispatchFirstPartyEnquiryEmail(enquiry, notifyEmail) {
  const toEmail = str(
    notifyEmail || process.env.ASTRALINK_ENQUIRY_NOTIFY_EMAIL || 'astralink@outlook.in',
    160,
  );
  const fromEmail = str(
    process.env.ASTRALINK_FROM_EMAIL || 'Astralink Publishing <noreply@astralink.in>',
    160,
  );
  const sourceTitle =
    enquiry.source === 'free_consultation'
      ? 'Free Consultation'
      : enquiry.source === 'sample_design'
        ? 'Sample Design Request'
        : 'Contact Us';

  const subject = `[Astralink] ${sourceTitle} — ${enquiry.name} (${enquiry.phone})`;
  const text = [
    `Source: ${sourceTitle}`,
    `Reference ID: ${enquiry.id}`,
    `Name: ${enquiry.name}`,
    `Phone / WhatsApp: ${enquiry.phone}`,
    enquiry.email ? `Email: ${enquiry.email}` : '',
    enquiry.bookTitle ? `Book Title: ${enquiry.bookTitle}` : '',
    enquiry.bookLanguage ? `Language: ${enquiry.bookLanguage}` : '',
    enquiry.bookGenre ? `Genre / Topic: ${enquiry.bookGenre}` : '',
    enquiry.subject ? `Subject: ${enquiry.subject}` : '',
    '',
    `Message:`,
    enquiry.message,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    if (process.env.RESEND_API_KEY) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [toEmail],
          ...(enquiry.email ? { reply_to: enquiry.email } : {}),
          subject,
          text,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return { status: 'sent', deliveredTo: toEmail };
    }

    if (process.env.BREVO_API_KEY) {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': process.env.BREVO_API_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: 'Astralink Publishing', email: 'noreply@astralink.in' },
          to: [{ email: toEmail }],
          ...(enquiry.email ? { replyTo: { email: enquiry.email } } : {}),
          subject,
          textContent: text,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return { status: 'sent', deliveredTo: toEmail };
    }

    if (process.env.SENDGRID_API_KEY) {
      const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.SENDGRID_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: toEmail }] }],
          from: { email: 'noreply@astralink.in', name: 'Astralink Publishing' },
          subject,
          content: [{ type: 'text/plain', value: text }],
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return { status: 'sent', deliveredTo: toEmail };
    }

    if (process.env.ASTRALINK_EMAIL_WEBHOOK_URL) {
      const res = await fetch(process.env.ASTRALINK_EMAIL_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: toEmail, subject, text, enquiry }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return { status: 'sent', deliveredTo: toEmail };
    }
  } catch {
    return { status: 'failed', deliveredTo: toEmail };
  }

  return { status: 'logged', deliveredTo: toEmail };
}

/**
 * @param {{
 *   db: any;
 *   planCatalogRef?: Record<string, any> | null;
 *   seedStaticCatalog?: any[] | null;
 *   clock?: () => Date | string;
 * }} options
 */
export function createPlansAndEnquiriesService({
  db,
  planCatalogRef = null,
  seedStaticCatalog = null,
  clock = () => new Date(),
}) {
  let hydratedOnce = false;

  const nowIso = () => {
    const c = clock();
    return (c instanceof Date ? c : new Date(c)).toISOString();
  };

  function syncInMemoryPlanCatalog(plans) {
    if (!planCatalogRef || typeof planCatalogRef !== 'object') return;
    const zeroPlan = Object.values(planCatalogRef).find((p) => p?.isInternalTestPlan);
    const nextMap = buildRuntimePlanCatalogMap(plans, zeroPlan || null);
    for (const k of Object.keys(planCatalogRef)) {
      delete planCatalogRef[k];
    }
    Object.assign(planCatalogRef, nextMap);
    hydratedOnce = true;
  }

  async function loadOrSeedCatalog() {
    const snap = await db.getDoc(CATALOG_PATH);
    if (snap.exists && Array.isArray(snap.data()?.plans) && snap.data().plans.length > 0) {
      const data = snap.data();
      syncInMemoryPlanCatalog(data.plans);
      return {
        plans: data.plans,
        sampleDesignWhatsapp: data.sampleDesignWhatsapp || '919829000000',
        enquiryNotifyEmail: data.enquiryNotifyEmail || 'astralink@outlook.in',
        updatedAt: data.updatedAt || null,
      };
    }

    const fallbackPlans = Array.isArray(seedStaticCatalog)
      ? seedStaticCatalog
      : Object.values(planCatalogRef || {})
          .filter((p) => !p?.isInternalTestPlan)
          .map((p, idx) =>
            sanitizePlanRecord(
              {
                planId: p.planId,
                planName: p.planName,
                enteredPricePaise: p.basePricePaise,
                gstMode: p.gstMode || 'exclusive_18',
                royaltyTerms: p.royaltyTerms,
                includedAuthorCopies: p.includedAuthorCopies,
                publishingTimeline: p.publishingTimeline,
                includedServices: p.includedServices,
                displayOrder: idx + 1,
              },
              idx,
            ),
          );

    hydratedOnce = true;
    return {
      plans: fallbackPlans,
      sampleDesignWhatsapp: '919829000000',
      enquiryNotifyEmail: 'astralink@outlook.in',
      updatedAt: null,
    };
  }

  return {
    async ensurePlanCatalogHydrated() {
      if (hydratedOnce) return;
      try {
        await loadOrSeedCatalog();
      } catch {
        // Keep static seed fallback on transient read error
      }
    },

    async getPublicPlans() {
      const catalog = await loadOrSeedCatalog();
      const runtimeMap = buildRuntimePlanCatalogMap(catalog.plans);
      const publicPlans = catalog.plans
        .filter((p) => p.active !== false && p.publicOnWebsite !== false)
        .sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99))
        .map((p) => ({
          ...p,
          version: runtimeMap[p.planId]?.version || 'v1',
        }));
      return {
        plans: publicPlans,
        sampleDesignWhatsapp: catalog.sampleDesignWhatsapp,
      };
    },

    async quotePublicPromo(input = {}) {
      const code = str(input.promoCode || input.code, 40).toUpperCase();
      const planId = str(input.planId, 40).toLowerCase();
      if (!code || !planId) {
        throw new BackendHttpError(
          400,
          'INVALID_PROMO_INPUT',
          'Select a plan and enter a promo code.',
        );
      }
      const catalog = await loadOrSeedCatalog();
      const plan = catalog.plans.find((p) => p.planId === planId && p.active !== false);
      if (!plan) {
        throw new BackendHttpError(404, 'PLAN_NOT_FOUND', 'Selected plan is unavailable.');
      }

      const catalogPromoSnap = await db.getDoc('publishing_promotions/catalog');
      const catalogOffers = Array.isArray(catalogPromoSnap?.data?.()?.offers)
        ? catalogPromoSnap.data().offers
        : [];
      const catalogOffer = catalogOffers.find((o) => String(o?.code ?? '').toUpperCase() === code);

      let offer = null;
      let isPaiseFixed = false;
      if (catalogOffer) {
        offer = catalogOffer;
        isPaiseFixed = true;
      } else {
        const promoSnap = await db.getDoc(`${PROMO_CODES_COLLECTION}/${documentId(code)}`);
        if (!promoSnap.exists) {
          throw new BackendHttpError(404, 'PROMO_INVALID', 'Invalid or inactive promo code.');
        }
        offer = promoSnap.data();
      }

      if (!offer || offer.active === false) {
        throw new BackendHttpError(404, 'PROMO_INVALID', 'Invalid or inactive promo code.');
      }

      const nowMs = Date.parse(nowIso());
      if (offer.expiresAt) {
        const expMs = Date.parse(String(offer.expiresAt));
        if (Number.isFinite(expMs) && expMs <= nowMs) {
          throw new BackendHttpError(400, 'PROMO_EXPIRED', 'This promo code has expired.');
        }
      }
      if (Number(offer.maxUses) > 0 && Number(offer.uses || 0) >= Number(offer.maxUses)) {
        throw new BackendHttpError(
          400,
          'PROMO_EXHAUSTED',
          'This promo code has reached its usage limit.',
        );
      }
      if (
        offer.planId &&
        offer.planId !== '*' &&
        offer.planId !== 'all' &&
        String(offer.planId).toLowerCase() !== planId
      ) {
        throw new BackendHttpError(
          400,
          'PROMO_PLAN_MISMATCH',
          `This promo code applies only to the ${offer.planId} plan.`,
        );
      }
      if (
        offer.email &&
        str(offer.email, 160).toLowerCase() !== str(input.email, 160).toLowerCase()
      ) {
        throw new BackendHttpError(
          403,
          'PROMO_EMAIL_RESTRICTED',
          'This promo code is reserved for a specific author account. Sign in to apply it.',
        );
      }

      const discountPaise =
        offer.kind === 'percent'
          ? Math.floor(
              (plan.enteredPricePaise * Math.min(100, Math.max(0, Number(offer.value) || 0))) /
                100,
            )
          : Math.min(
              plan.enteredPricePaise,
              Math.max(
                0,
                Math.round(isPaiseFixed ? Number(offer.value) || 0 : (Number(offer.value) || 0) * 100),
              ),
            );

      return {
        code,
        planId,
        discountPaise,
        enteredPricePaise: plan.enteredPricePaise,
        gstMode: plan.gstMode,
        ...(Number.isSafeInteger(offer.revision) ? { promoRevision: offer.revision } : {}),
      };
    },

    async getStaffCatalog(actor) {
      assertAuthorized(actor, 'publishing_request:read_all');
      return loadOrSeedCatalog();
    },

    async saveStaffCatalog(actor, input = {}) {
      assertAuthorized(actor, 'publishing_request:review');
      if (!Array.isArray(input.plans) || input.plans.length === 0 || input.plans.length > 24) {
        throw new BackendHttpError(400, 'INVALID_PLANS', 'At least one publishing plan is required.');
      }
      const plans = input.plans.map((p, idx) => sanitizePlanRecord(p, idx));
      const ids = plans.map((p) => p.planId);
      if (new Set(ids).size !== ids.length) {
        throw new BackendHttpError(400, 'DUPLICATE_PLAN_ID', 'Each plan must have a unique ID.');
      }
      const payload = {
        plans,
        sampleDesignWhatsapp:
          str(input.sampleDesignWhatsapp, 24).replace(/\D/g, '') || '919829000000',
        enquiryNotifyEmail: str(input.enquiryNotifyEmail, 160) || 'astralink@outlook.in',
        updatedAt: nowIso(),
        updatedByUid: actor.uid,
      };
      await db.runTransaction(async (tx) => {
        tx.set(CATALOG_PATH, payload);
      });
      syncInMemoryPlanCatalog(plans);
      return payload;
    },

    async submitPublicEnquiry(input = {}) {
      if (typeof input.companyWebsite === 'string' && input.companyWebsite.trim()) {
        return { id: 'IGNORED', received: true };
      }

      const name = str(input.name, 120);
      const phone = str(input.phone || input.whatsapp, 32);
      const email = str(input.email, 160).toLowerCase();
      const message = str(input.message, 3000);
      if (!name || (!phone && !email)) {
        throw new BackendHttpError(
          400,
          'ENQUIRY_CONTACT_REQUIRED',
          'Please enter your name and mobile/WhatsApp number.',
        );
      }

      const source = ['free_consultation', 'contact_us', 'sample_design'].includes(input.source)
        ? input.source
        : 'contact_us';
      const at = nowIso();
      const id = `ENQ-${at.slice(2, 10).replace(/-/g, '')}-${randomUUID().slice(0, 6).toUpperCase()}`;

      const catalog = await loadOrSeedCatalog();
      const record = {
        id,
        source,
        name,
        phone,
        whatsapp: str(input.whatsapp || phone, 32),
        ...(email ? { email } : {}),
        ...(input.bookTitle ? { bookTitle: str(input.bookTitle, 180) } : {}),
        ...(input.bookLanguage ? { bookLanguage: str(input.bookLanguage, 60) } : {}),
        ...(input.bookGenre ? { bookGenre: str(input.bookGenre, 100) } : {}),
        ...(input.subject ? { subject: str(input.subject, 180) } : {}),
        message: message || 'Callback requested.',
        status: 'new',
        emailDeliveryStatus: 'logged',
        emailDeliveredTo: catalog.enquiryNotifyEmail,
        createdAt: at,
        updatedAt: at,
      };

      const delivery = await dispatchFirstPartyEnquiryEmail(record, catalog.enquiryNotifyEmail);
      record.emailDeliveryStatus = delivery.status;
      record.emailDeliveredTo = delivery.deliveredTo;

      await db.runTransaction(async (tx) => {
        tx.set(`${ENQUIRIES_COLLECTION}/${documentId(id)}`, record);
      });

      return {
        id: record.id,
        received: true,
        emailDeliveryStatus: record.emailDeliveryStatus,
      };
    },

    async listStaffEnquiries(actor) {
      assertAuthorized(actor, 'publishing_request:read_all');
      const items = [];
      let after = null;
      for (let page = 0; page < 10; page += 1) {
        const batch = await db.query(ENQUIRIES_COLLECTION, {
          filters: {},
          sort: '__name__',
          direction: 'desc',
          limit: 51,
          after,
        });
        items.push(...batch.slice(0, 50));
        if (batch.length <= 50) break;
        after = [documentId(batch[49].id)];
      }
      items.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
      return { items };
    },

    async updateStaffEnquiry(actor, enquiryIdRaw, patch = {}) {
      assertAuthorized(actor, 'publishing_request:review');
      const id = documentId(enquiryIdRaw);
      const at = nowIso();
      return db.runTransaction(async (tx) => {
        const path = `${ENQUIRIES_COLLECTION}/${id}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'ENQUIRY_NOT_FOUND', 'Enquiry record not found.');
        }
        const prev = snap.data();
        const nextStatus = ['new', 'contacted', 'converted', 'closed'].includes(patch.status)
          ? patch.status
          : prev.status;
        const updated = {
          ...prev,
          status: nextStatus,
          ...(patch.staffNotes !== undefined ? { staffNotes: str(patch.staffNotes, 600) } : {}),
          updatedAt: at,
          updatedByUid: actor.uid,
        };
        tx.set(path, updated);
        return { enquiry: updated };
      });
    },
  };
}
