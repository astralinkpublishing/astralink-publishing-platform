import { createHash, randomUUID } from 'node:crypto';
import {
  assertAuthorized,
  BackendHttpError,
} from '../foundation/auth.mjs';
import { documentId } from '../submissions/access.mjs';

const CATALOG_PATH = 'publishing_plan_catalog/default';
const CATALOG_SCHEMA_VERSION = 2;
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
  const isKnownEbook =
    ['starlite', 'nova'].includes(planId) ||
    /ebook\s*only/i.test(String(raw?.comparison?.format ?? ''));
  const series =
    raw?.series === 'ebook' || raw?.series === 'print'
      ? raw.series
      : raw?.supportedFormats === 'ebook' || isKnownEbook
        ? 'ebook'
        : 'print';
  const supportedFormats =
    series === 'ebook'
      ? 'ebook'
      : raw?.supportedFormats === 'paperback'
        ? 'paperback'
        : 'both';
  const includedServices = Array.isArray(raw?.includedServices)
    ? raw.includedServices.map((s) => str(s, 220)).filter(Boolean).slice(0, 24)
    : [];
  const excludedServices = Array.isArray(raw?.excludedServices)
    ? raw.excludedServices.map((s) => str(s, 220)).filter(Boolean).slice(0, 20)
    : [];
  const deliverables = Array.isArray(raw?.deliverables)
    ? raw.deliverables.map((s) => str(s, 180)).filter(Boolean).slice(0, 16)
    : [];
  const subtitle = str(raw?.subtitle || raw?.tagline, 180);
  const tagline = str(raw?.tagline || subtitle, 180);
  const defaultFormatLabel = series === 'ebook' ? 'eBook Only' : 'Paperback + eBook';

  return {
    planId,
    planName,
    series,
    subtitle,
    bestFor: str(raw?.bestFor, 180),
    tagline,
    active: raw?.active !== false,
    publicOnWebsite: raw?.publicOnWebsite !== false,
    displayOrder: Number.isFinite(Number(raw?.displayOrder)) ? Number(raw.displayOrder) : idx + 1,
    popular: Boolean(raw?.popular),
    badgeLabel: str(raw?.badgeLabel, 40),
    enteredPricePaise,
    mrpPaise,
    discountLabel: str(raw?.discountLabel, 40),
    gstMode,
    defaultRoyaltyPct,
    royaltyTerms:
      str(raw?.royaltyTerms, 120) ||
      `${defaultRoyaltyPct}% of ${series === 'ebook' ? 'Net Revenue' : 'Net Profit'}`,
    supportedFormats,
    includedAuthorCopies,
    publishingTimeline: str(raw?.publishingTimeline, 100) || '20-30 Working Days',
    includedServices,
    excludedServices,
    deliverables,
    comparison: {
      format: str(raw?.comparison?.format || defaultFormatLabel, 80),
      royalty: str(raw?.comparison?.royalty, 60) || `${defaultRoyaltyPct}%`,
      isbn: str(raw?.comparison?.isbn || 'Included', 80),
      coverDesign: str(raw?.comparison?.coverDesign || 'Custom Cover', 80),
      interiorFormatting: str(raw?.comparison?.interiorFormatting || 'Included', 80),
      manuscriptTyping: str(raw?.comparison?.manuscriptTyping || '—', 80),
      authorCopies:
        str(raw?.comparison?.authorCopies, 60) ||
        (includedAuthorCopies > 0 ? `${includedAuthorCopies} Copies` : '—'),
      socialMedia: str(raw?.comparison?.socialMedia || raw?.comparison?.marketing || '—', 80),
      distribution: str(raw?.comparison?.distribution || 'India + Global', 80),
      marketing: str(raw?.comparison?.marketing || raw?.comparison?.socialMedia || '—', 80),
      support: str(raw?.comparison?.support || 'Dedicated Project Manager', 80),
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
      series: plan.series || (plan.supportedFormats === 'ebook' ? 'ebook' : 'print'),
      supportedFormats: plan.supportedFormats || (plan.series === 'ebook' ? 'ebook' : 'both'),
      subtitle: plan.subtitle || plan.tagline || '',
      bestFor: plan.bestFor || '',
      discountLabel: plan.discountLabel || '',
      defaultRoyaltyPct: plan.defaultRoyaltyPct,
      royaltyTerms: sanitizeCurrency(plan.royaltyTerms),
      tagline: plan.tagline || plan.subtitle || '',
      popular: Boolean(plan.popular),
      badgeLabel: plan.badgeLabel || '',
      includedServices: (plan.includedServices ?? []).map(sanitizeCurrency),
      excludedServices: (plan.excludedServices ?? []).map(sanitizeCurrency),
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

const DEFAULT_SENDER_NAME = 'Astralink Publishing';
const DEFAULT_SENDER_EMAIL = 'noreply@astralink.in';

function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseBrevoSender(rawValue) {
  const trimmed = str(rawValue, 200);
  if (!trimmed) {
    return { name: DEFAULT_SENDER_NAME, email: DEFAULT_SENDER_EMAIL };
  }
  const namedMatch = trimmed.match(/^(.*?)\s*<\s*([^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)\s*>$/);
  if (namedMatch) {
    const rawName = namedMatch[1].trim().replace(/^["']|["']$/g, '').trim();
    return {
      name: rawName || DEFAULT_SENDER_NAME,
      email: namedMatch[2].toLowerCase(),
    };
  }
  if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(trimmed)) {
    return { name: DEFAULT_SENDER_NAME, email: trimmed.toLowerCase() };
  }
  return { name: DEFAULT_SENDER_NAME, email: DEFAULT_SENDER_EMAIL };
}

function buildEnquiryEmailHtml({ enquiry, sourceTitle, telHref, waHref, adminHref }) {
  const phoneDisplay =
    enquiry.whatsapp && enquiry.phone && enquiry.whatsapp !== enquiry.phone
      ? `${enquiry.phone} / ${enquiry.whatsapp}`
      : enquiry.phone || enquiry.whatsapp || '—';

  const messageHtml = enquiry.message
    ? escapeHtml(enquiry.message).replace(/\r?\n/g, '<br />')
    : '—';

  const emailCell = enquiry.email
    ? `<a href="mailto:${escapeHtml(enquiry.email)}" style="color:#0A2A66;text-decoration:none;">${escapeHtml(enquiry.email)}</a>`
    : '—';

  const rows = [
    ['Name', escapeHtml(enquiry.name || '—')],
    ['Phone / WhatsApp', escapeHtml(phoneDisplay)],
    ['Email', emailCell],
    ['Book Title', escapeHtml(enquiry.bookTitle || '—')],
    ['Language', escapeHtml(enquiry.bookLanguage || '—')],
    ['Genre / Topic', escapeHtml(enquiry.bookGenre || '—')],
    ['Subject', escapeHtml(enquiry.subject || '—')],
    ['Message', messageHtml],
  ];

  const tableRowsHtml = rows
    .map(
      ([label, valueHtml], index) => `
        <tr>
          <td style="width:155px;padding:11px 14px;font-size:13px;font-weight:600;color:#475569;vertical-align:top;background:#F8FAFC;${index > 0 ? 'border-top:1px solid #E2E8F0;' : ''}">${escapeHtml(label)}</td>
          <td style="padding:11px 14px;font-size:13px;line-height:1.55;color:#0F172A;vertical-align:top;word-break:break-word;${index > 0 ? 'border-top:1px solid #E2E8F0;' : ''}">${valueHtml}</td>
        </tr>`,
    )
    .join('');

  const buttons = [
    telHref
      ? `<a href="${escapeHtml(telHref)}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;border-radius:8px;background:#0A2A66;color:#FFFFFF;font-size:13px;font-weight:600;text-decoration:none;">Call Now</a>`
      : '',
    waHref
      ? `<a href="${escapeHtml(waHref)}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 16px;border-radius:8px;background:#15803D;color:#FFFFFF;font-size:13px;font-weight:600;text-decoration:none;">WhatsApp Reply</a>`
      : '',
    `<a href="${escapeHtml(adminHref)}" style="display:inline-block;margin:0 0 8px 0;padding:10px 16px;border-radius:8px;background:#EEF3FB;border:1px solid #BFD0EA;color:#0A2A66;font-size:13px;font-weight:600;text-decoration:none;">Open in Admin Panel</a>`,
  ]
    .filter(Boolean)
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:24px 12px;background:#F4F7FB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #DCE4EF;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="background:#0A2A66;padding:20px 24px;color:#FFFFFF;">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#CBD5E1;">ASTRALINK PUBLISHING &middot; WEBSITE ENQUIRY</div>
          <div style="margin-top:6px;font-size:20px;font-weight:700;line-height:1.3;color:#FFFFFF;">${escapeHtml(sourceTitle)}</div>
          <div style="margin-top:4px;font-size:12px;color:#E2E8F0;">Reference ID: <strong>${escapeHtml(enquiry.id || '—')}</strong></div>
        </td>
      </tr>
      <tr>
        <td style="padding:20px 24px 8px 24px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;border-collapse:separate;">
            ${tableRowsHtml}
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 24px 22px 24px;">
          ${buttons}
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function dispatchFirstPartyEnquiryEmail(enquiry, notifyEmail) {
  const toEmail = str(
    notifyEmail || process.env.ASTRALINK_ENQUIRY_NOTIFY_EMAIL || 'astralink@outlook.in',
    160,
  );
  const brevoSender = parseBrevoSender(
    process.env.ASTRALINK_BREVO_SENDER_EMAIL || process.env.ASTRALINK_FROM_EMAIL,
  );
  const fromEmail = str(
    process.env.ASTRALINK_FROM_EMAIL ||
      process.env.ASTRALINK_EMAIL_FROM ||
      `${brevoSender.name} <${brevoSender.email}>`,
    160,
  );
  const sourceTitle =
    enquiry.source === 'free_consultation'
      ? 'Free Consultation'
      : enquiry.source === 'sample_design'
        ? 'Sample Design Request'
        : 'Contact Us';

  const rawCall = str(enquiry.phone || enquiry.whatsapp, 40);
  const callDigits = rawCall.replace(/\D/g, '');
  const telHref = !callDigits
    ? ''
    : rawCall.startsWith('+')
      ? `tel:+${callDigits}`
      : callDigits.length === 10
        ? `tel:+91${callDigits}`
        : callDigits.length === 11 && callDigits.startsWith('0')
          ? `tel:+91${callDigits.slice(1)}`
          : `tel:+${callDigits}`;

  const rawWa = str(enquiry.whatsapp || enquiry.phone, 40);
  const waRawDigits = rawWa.replace(/\D/g, '');
  const waDigits = !waRawDigits
    ? ''
    : waRawDigits.length === 10
      ? `91${waRawDigits}`
      : waRawDigits.length === 11 && waRawDigits.startsWith('0')
        ? `91${waRawDigits.slice(1)}`
        : waRawDigits;
  const waHref = waDigits
    ? `https://wa.me/${waDigits}?text=${encodeURIComponent(`Hello ${enquiry.name || ''}, thank you for contacting Astralink Publishing regarding your enquiry (${enquiry.id || ''}).`)}`
    : '';

  const adminHref = 'https://astralink.in/admin#/enquiries';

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
  const html = buildEnquiryEmailHtml({ enquiry, sourceTitle, telHref, waHref, adminHref });

  const brevoKey = str(process.env.BREVO_API_KEY || process.env.ASTRALINK_BREVO_API_KEY, 300);
  const resendKey = str(process.env.RESEND_API_KEY || process.env.ASTRALINK_RESEND_API_KEY, 300);
  const sendgridKey = str(process.env.SENDGRID_API_KEY, 300);
  const webhookUrl = str(process.env.ASTRALINK_EMAIL_WEBHOOK_URL, 500);

  let attempted = false;

  if (brevoKey) {
    attempted = true;
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: brevoSender,
          to: [{ email: toEmail }],
          ...(enquiry.email
            ? {
                replyTo: {
                  email: enquiry.email,
                  ...(enquiry.name ? { name: enquiry.name } : {}),
                },
              }
            : {}),
          subject,
          htmlContent: html,
          textContent: text,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return { status: 'sent', deliveredTo: toEmail };
    } catch {
      // Fall through to Resend / remaining providers
    }
  }

  if (resendKey) {
    attempted = true;
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [toEmail],
          ...(enquiry.email ? { reply_to: enquiry.email } : {}),
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return { status: 'sent', deliveredTo: toEmail };
    } catch {
      // Fall through to remaining providers
    }
  }

  if (sendgridKey) {
    attempted = true;
    try {
      const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sendgridKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: toEmail }] }],
          from: { email: brevoSender.email, name: brevoSender.name },
          ...(enquiry.email ? { reply_to: { email: enquiry.email } } : {}),
          subject,
          content: [
            { type: 'text/plain', value: text },
            { type: 'text/html', value: html },
          ],
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return { status: 'sent', deliveredTo: toEmail };
    } catch {
      // Fall through to webhook
    }
  }

  if (webhookUrl) {
    attempted = true;
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: toEmail, subject, text, html, enquiry }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return { status: 'sent', deliveredTo: toEmail };
    } catch {
      // Handled below
    }
  }

  return { status: attempted ? 'failed' : 'logged', deliveredTo: toEmail };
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
      const schemaVer = Number(data?.catalogSchemaVersion) || 0;
      const sampleDesignWhatsapp = data.sampleDesignWhatsapp || '919829000000';
      const enquiryNotifyEmail = data.enquiryNotifyEmail || 'astralink@outlook.in';
      if (
        schemaVer < CATALOG_SCHEMA_VERSION &&
        Array.isArray(seedStaticCatalog) &&
        seedStaticCatalog.length > 0
      ) {
        const migratedPlans = seedStaticCatalog.map((p, idx) => sanitizePlanRecord(p, idx));
        const migratedPayload = {
          catalogSchemaVersion: CATALOG_SCHEMA_VERSION,
          plans: migratedPlans,
          sampleDesignWhatsapp,
          enquiryNotifyEmail,
          updatedAt: nowIso(),
        };
        try {
          if (typeof db.runTransaction === 'function') {
            await db.runTransaction(async (tx) => {
              tx.set(CATALOG_PATH, migratedPayload);
            });
          }
        } catch {
          // Serve migrated plans in-memory even if persistence is unavailable
        }
        syncInMemoryPlanCatalog(migratedPlans);
        return migratedPayload;
      }

      const normalizedPlans = data.plans.map((p, idx) => sanitizePlanRecord(p, idx));
      syncInMemoryPlanCatalog(normalizedPlans);
      return {
        catalogSchemaVersion: schemaVer || CATALOG_SCHEMA_VERSION,
        plans: normalizedPlans,
        sampleDesignWhatsapp,
        enquiryNotifyEmail,
        updatedAt: data.updatedAt || null,
      };
    }

    const rawFallback = Array.isArray(seedStaticCatalog)
      ? seedStaticCatalog
      : Object.values(planCatalogRef || {})
          .filter((p) => !p?.isInternalTestPlan)
          .map((p, idx) => ({
            planId: p.planId,
            planName: p.planName,
            enteredPricePaise: p.basePricePaise,
            gstMode: p.gstMode || 'exclusive_18',
            royaltyTerms: p.royaltyTerms,
            includedAuthorCopies: p.includedAuthorCopies,
            publishingTimeline: p.publishingTimeline,
            includedServices: p.includedServices,
            displayOrder: idx + 1,
          }));

    const fallbackPlans = rawFallback.map((p, idx) => sanitizePlanRecord(p, idx));
    if (planCatalogRef && typeof planCatalogRef === 'object' && Object.keys(planCatalogRef).length === 0) {
      syncInMemoryPlanCatalog(fallbackPlans);
    } else {
      hydratedOnce = true;
    }
    return {
      catalogSchemaVersion: CATALOG_SCHEMA_VERSION,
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
          version:
            planCatalogRef?.[p.planId]?.version || runtimeMap[p.planId]?.version || 'v1',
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
        catalogSchemaVersion: CATALOG_SCHEMA_VERSION,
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
