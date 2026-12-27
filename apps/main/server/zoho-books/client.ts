import type { PaymentLedger } from '../zoho-payments/ledger';
import type { ZohoBooksConfig } from './config';

interface CachedZohoBooksToken {
  accessToken: string;
  expiresAtMs: number;
  cacheKey: string;
}

let cachedBooksToken: CachedZohoBooksToken | null = null;

export class ZohoBooksApiError extends Error {
  readonly statusCode: number;
  readonly zohoCode?: number;

  constructor(message: string, statusCode = 502, zohoCode?: number) {
    super(message);
    this.name = 'ZohoBooksApiError';
    this.statusCode = statusCode;
    this.zohoCode = zohoCode;
  }
}

export interface ZohoBooksCustomerInput {
  name: string;
  email?: string;
  phone?: string;
  billingAddress?: string;
  gstin?: string;
}

export interface ZohoBooksInvoiceLineItemInput {
  name: string;
  description?: string;
  rate: number;
  quantity: number;
  hsnOrSac?: string;
  taxId?: string;
}

export interface CreateZohoBooksInvoiceInput {
  referenceNumber: string;
  customer: ZohoBooksCustomerInput;
  lineItems: ZohoBooksInvoiceLineItemInput[];
  discountAmount?: number;
  notes?: string;
  terms?: string;
  markSent?: boolean;
  markPaid?: boolean;
  paymentId?: string;
  paymentMode?: string;
  paidAmount?: number;
}

export interface ZohoBooksInvoiceSummary {
  invoiceId: string;
  invoiceNumber: string;
  status: string;
  total: number;
  balance: number;
  currencyCode: string;
  customerId: string;
  customerName: string;
  invoiceUrl: string;
  date: string;
  referenceNumber: string;
  paymentRecorded?: boolean;
}

const SAFE_INVOICE_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;

export function isValidZohoBooksInvoiceId(invoiceId: string): boolean {
  return SAFE_INVOICE_ID_PATTERN.test(invoiceId.trim());
}

export function clearZohoBooksTokenCache(): void {
  cachedBooksToken = null;
}

async function resolveZohoBooksAccessToken(
  config: ZohoBooksConfig,
  forceRefresh = false,
): Promise<string> {
  if (config.staticAccessToken && !(config.clientId && config.clientSecret && config.refreshToken)) {
    return config.staticAccessToken;
  }

  const cacheKey = `${config.accountsBaseUrl}|${config.clientId}|${config.refreshToken.slice(-8)}`;
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedBooksToken &&
    cachedBooksToken.cacheKey === cacheKey &&
    cachedBooksToken.expiresAtMs > now + 60_000
  ) {
    return cachedBooksToken.accessToken;
  }

  if (!config.clientId || !config.clientSecret || !config.refreshToken) {
    if (config.staticAccessToken) return config.staticAccessToken;
    throw new ZohoBooksApiError('Zoho Books OAuth credentials are not configured on the server.', 503);
  }

  const tokenUrl = new URL('/oauth/v2/token', config.accountsBaseUrl);
  const body = new URLSearchParams({
    refresh_token: config.refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: 'refresh_token',
  });

  const response = await fetch(tokenUrl.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const payload = (await response.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  } | null;

  if (!response.ok || !payload?.access_token) {
    throw new ZohoBooksApiError(
      payload?.error_description ||
        payload?.error ||
        'Could not refresh Zoho Books OAuth access token. Verify ZOHO_BOOKS_CLIENT_ID, ZOHO_BOOKS_CLIENT_SECRET, and ZOHO_BOOKS_REFRESH_TOKEN.',
      502,
    );
  }

  const ttlMs = Math.max(300, Number(payload.expires_in) || 3600) * 1000;
  cachedBooksToken = {
    accessToken: payload.access_token,
    expiresAtMs: now + ttlMs,
    cacheKey,
  };

  return payload.access_token;
}

function buildBooksUrl(
  config: ZohoBooksConfig,
  resourcePath: string,
  queryParams?: Record<string, string | undefined>,
): string {
  const normalizedBase = config.apiBaseUrl.endsWith('/') ? config.apiBaseUrl : `${config.apiBaseUrl}/`;
  const normalizedPath = resourcePath.replace(/^\/+/, '');
  const url = new URL(normalizedPath, normalizedBase);
  url.searchParams.set('organization_id', config.organizationId);
  if (queryParams) {
    for (const [key, value] of Object.entries(queryParams)) {
      if (value !== undefined && value !== '') {
        url.searchParams.set(key, value);
      }
    }
  }
  return url.toString();
}

async function zohoBooksJsonRequest<T>(
  config: ZohoBooksConfig,
  method: 'GET' | 'POST' | 'PUT',
  resourcePath: string,
  options?: {
    query?: Record<string, string | undefined>;
    body?: Record<string, unknown>;
  },
  retryOnAuth = true,
): Promise<T> {
  const token = await resolveZohoBooksAccessToken(config, !retryOnAuth);
  const url = buildBooksUrl(config, resourcePath, options?.query);

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      Accept: 'application/json',
      ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(options?.body ? { body: JSON.stringify(options.body) } : {}),
  });

  if (response.status === 401 && retryOnAuth && config.refreshToken) {
    cachedBooksToken = null;
    return zohoBooksJsonRequest<T>(config, method, resourcePath, options, false);
  }

  const payload = (await response.json().catch(() => null)) as
    | (T & { code?: number; message?: string })
    | null;

  if (!response.ok || (typeof payload?.code === 'number' && payload.code !== 0)) {
    throw new ZohoBooksApiError(
      payload?.message || `Zoho Books API returned status ${response.status}.`,
      response.status >= 400 && response.status < 500 ? response.status : 502,
      typeof payload?.code === 'number' ? payload.code : undefined,
    );
  }

  if (!payload) {
    throw new ZohoBooksApiError('Zoho Books returned an empty response.', 502);
  }

  return payload;
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const cleaned = fullName.trim().replace(/\s+/g, ' ');
  const parts = cleaned.split(' ');
  const firstName = parts[0]?.slice(0, 60) || 'Customer';
  const lastName = parts.slice(1).join(' ').slice(0, 60);
  return { firstName, lastName };
}

function normalizeGstin(raw?: string): string {
  if (!raw) return '';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return cleaned.length === 15 ? cleaned : '';
}

function mapPaymentMode(mode?: string): string {
  const lower = (mode || '').toLowerCase();
  if (lower.includes('upi')) return 'upi';
  if (lower.includes('card')) return 'creditcard';
  if (lower.includes('netbank') || lower.includes('bank')) return 'banktransfer';
  if (lower.includes('cash')) return 'cash';
  return 'others';
}

export async function findOrCreateZohoBooksContact(
  config: ZohoBooksConfig,
  customer: ZohoBooksCustomerInput,
): Promise<{ contactId: string; contactName: string }> {
  const email = (customer.email || '').trim().toLowerCase();
  const phone = (customer.phone || '').trim();
  const displayName = customer.name.trim().slice(0, 120) || 'Astralink Customer';

  if (email) {
    try {
      const lookup = await zohoBooksJsonRequest<{
        contacts?: Array<{ contact_id?: string; contact_name?: string; status?: string }>;
      }>(config, 'GET', 'contacts', {
        query: { email, contact_type: 'customer' },
      });
      const existing = lookup.contacts?.find((c) => c.contact_id && c.status !== 'inactive');
      if (existing?.contact_id) {
        return {
          contactId: existing.contact_id,
          contactName: existing.contact_name || displayName,
        };
      }
    } catch {
      // Proceed to contact creation fallback
    }
  }

  if (phone && !email) {
    try {
      const lookup = await zohoBooksJsonRequest<{
        contacts?: Array<{ contact_id?: string; contact_name?: string; status?: string }>;
      }>(config, 'GET', 'contacts', {
        query: { phone, contact_type: 'customer' },
      });
      const existing = lookup.contacts?.find((c) => c.contact_id && c.status !== 'inactive');
      if (existing?.contact_id) {
        return {
          contactId: existing.contact_id,
          contactName: existing.contact_name || displayName,
        };
      }
    } catch {
      // Proceed to creation
    }
  }

  const { firstName, lastName } = splitName(displayName);
  const gstin = normalizeGstin(customer.gstin);

  const contactPayload: Record<string, unknown> = {
    contact_name: displayName,
    contact_type: 'customer',
    customer_sub_type: gstin ? 'business' : 'individual',
    contact_persons: [
      {
        first_name: firstName,
        ...(lastName ? { last_name: lastName } : {}),
        ...(email ? { email } : {}),
        ...(phone ? { mobile: phone, phone } : {}),
        is_primary_contact: true,
      },
    ],
  };

  if (customer.billingAddress?.trim()) {
    contactPayload.billing_address = {
      address: customer.billingAddress.trim().slice(0, 350),
      country: config.domain === 'IN' ? 'India' : undefined,
    };
  }

  if (config.domain === 'IN') {
    if (gstin) {
      contactPayload.gst_treatment = 'business_gst';
      contactPayload.gst_no = gstin;
    } else {
      contactPayload.gst_treatment = 'consumer';
    }
  }

  try {
    const created = await zohoBooksJsonRequest<{
      contact?: { contact_id?: string; contact_name?: string };
    }>(config, 'POST', 'contacts', { body: contactPayload });

    if (created.contact?.contact_id) {
      return {
        contactId: created.contact.contact_id,
        contactName: created.contact.contact_name || displayName,
      };
    }
  } catch (err) {
    if (err instanceof ZohoBooksApiError && (err.zohoCode === 3062 || err.message.toLowerCase().includes('already exists'))) {
      const suffix = (phone.replace(/\D/g, '').slice(-4) || email.split('@')[0]?.slice(0, 4) || Date.now().toString(36).slice(-4));
      contactPayload.contact_name = `${displayName} (${suffix})`.slice(0, 140);
      const retryCreated = await zohoBooksJsonRequest<{
        contact?: { contact_id?: string; contact_name?: string };
      }>(config, 'POST', 'contacts', { body: contactPayload });
      if (retryCreated.contact?.contact_id) {
        return {
          contactId: retryCreated.contact.contact_id,
          contactName: retryCreated.contact.contact_name || displayName,
        };
      }
    }
    throw err;
  }

  throw new ZohoBooksApiError('Zoho Books did not return a customer contact ID.', 502);
}

function mapInvoicePayload(
  raw: Record<string, unknown>,
  fallbackCustomerId = '',
): ZohoBooksInvoiceSummary {
  const invoiceId = String(raw.invoice_id ?? '');
  const invoiceNumber = String(raw.invoice_number ?? '');
  return {
    invoiceId,
    invoiceNumber,
    status: String(raw.status ?? 'draft'),
    total: Number(raw.total ?? 0),
    balance: Number(raw.balance ?? 0),
    currencyCode: String(raw.currency_code ?? ''),
    customerId: String(raw.customer_id ?? fallbackCustomerId),
    customerName: String(raw.customer_name ?? ''),
    invoiceUrl: String(raw.invoice_url ?? ''),
    date: String(raw.date ?? new Date().toISOString().slice(0, 10)),
    referenceNumber: String(raw.reference_number ?? ''),
  };
}

export async function createZohoBooksInvoice(
  config: ZohoBooksConfig,
  input: CreateZohoBooksInvoiceInput,
  resolvedContact?: { contactId:string; contactName:string },
): Promise<ZohoBooksInvoiceSummary> {
  const contact = resolvedContact ?? await findOrCreateZohoBooksContact(config, input.customer);
  const today = new Date().toISOString().slice(0, 10);

  const lineItems = input.lineItems.map((item) => {
    const entry: Record<string, unknown> = {
      name: item.name.slice(0, 180),
      ...(item.description ? { description: item.description.slice(0, 500) } : {}),
      rate: Number(item.rate.toFixed(2)),
      quantity: Math.max(1, Math.floor(item.quantity)),
    };
    if (config.domain === 'IN' && item.hsnOrSac) {
      entry.hsn_or_sac = item.hsnOrSac;
    }
    if (item.taxId) {
      entry.tax_id = item.taxId;
    }
    return entry;
  });

  const invoicePayload: Record<string, unknown> = {
    customer_id: contact.contactId,
    reference_number: input.referenceNumber.slice(0, 64),
    date: today,
    line_items: lineItems,
    ...(input.discountAmount && input.discountAmount > 0
      ? {
          discount: Number(input.discountAmount.toFixed(2)),
          discount_type: 'entity_level',
          is_discount_before_tax: true,
        }
      : {}),
    notes:
      input.notes?.slice(0, 1000) ||
      'Thank you for choosing Astralink Publishing. For billing support, write to connect@astralink.in.',
    terms:
      input.terms?.slice(0, 1000) ||
      'Computer-generated invoice from Astralink Publishing via Zoho Books.',
  };

  const created = await zohoBooksJsonRequest<{ invoice?: Record<string, unknown> }>(
    config,
    'POST',
    'invoices',
    { body: invoicePayload },
  );

  if (!created.invoice?.invoice_id) {
    throw new ZohoBooksApiError('Zoho Books did not return an invoice ID.', 502);
  }

  let summary = mapInvoicePayload(created.invoice, contact.contactId);

  if (input.markSent || input.markPaid) {
    try {
      await zohoBooksJsonRequest<Record<string, unknown>>(
        config,
        'POST',
        `invoices/${encodeURIComponent(summary.invoiceId)}/status/sent`,
      );
      if (summary.status === 'draft') {
        summary.status = 'sent';
      }
    } catch {
      // Best-effort status transition
    }
  }

  if (input.markPaid && summary.total > 0) {
    const amountToApply =
      typeof input.paidAmount === 'number' && input.paidAmount > 0
        ? Math.min(summary.total, Number(input.paidAmount.toFixed(2)))
        : summary.total;

    try {
      await zohoBooksJsonRequest<Record<string, unknown>>(config, 'POST', 'customerpayments', {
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
              amount_applied: amountToApply,
            },
          ],
        },
      });
      summary = {
        ...summary,
        status: amountToApply >= summary.total ? 'paid' : 'partially_paid',
        balance: Math.max(0, Number((summary.total - amountToApply).toFixed(2))),
        paymentRecorded: true,
      };
    } catch {
      summary.paymentRecorded = false;
    }
  }

  return summary;
}

export async function getZohoBooksInvoice(
  config: ZohoBooksConfig,
  invoiceId: string,
): Promise<ZohoBooksInvoiceSummary> {
  if (!isValidZohoBooksInvoiceId(invoiceId)) {
    throw new ZohoBooksApiError('Invalid Zoho Books invoice identifier.', 400);
  }
  const payload = await zohoBooksJsonRequest<{ invoice?: Record<string, unknown> }>(
    config,
    'GET',
    `invoices/${encodeURIComponent(invoiceId.trim())}`,
  );
  if (!payload.invoice?.invoice_id) {
    throw new ZohoBooksApiError('Invoice not found in Zoho Books.', 404);
  }
  return mapInvoicePayload(payload.invoice);
}

export async function fetchZohoBooksInvoicePdf(
  config: ZohoBooksConfig,
  invoiceId: string,
  retryOnAuth = true,
): Promise<Buffer> {
  if (!isValidZohoBooksInvoiceId(invoiceId)) {
    throw new ZohoBooksApiError('Invalid Zoho Books invoice identifier.', 400);
  }

  const token = await resolveZohoBooksAccessToken(config, !retryOnAuth);
  const url = buildBooksUrl(config, `invoices/${encodeURIComponent(invoiceId.trim())}`, {
    accept: 'pdf',
  });

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      Accept: 'application/pdf',
    },
  });

  if (response.status === 401 && retryOnAuth && config.refreshToken) {
    cachedBooksToken = null;
    return fetchZohoBooksInvoicePdf(config, invoiceId, false);
  }

  if (!response.ok) {
    throw new ZohoBooksApiError(
      `Could not download invoice PDF from Zoho Books (HTTP ${response.status}).`,
      response.status >= 400 && response.status < 500 ? response.status : 502,
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

// Only use a fully enumerated, exact accounting contact match. A billing contact
// is not authentication or evidence of Firebase ownership.
async function lookupSettlementContact(config:ZohoBooksConfig,customer:ZohoBooksCustomerInput) {
  const email=(customer.email||'').trim().toLowerCase();
  const phone=(customer.phone||'').replace(/\D/g,'');
  if(!email&&!phone) throw Error('Accounting contact requires a billing email or phone');
  const result=await zohoBooksJsonRequest<{
    contacts?: Array<{contact_id?:string;contact_name?:string;status?:string;email?:string;phone?:string;mobile?:string;gst_no?:string}>;
    page_context?:{has_more_page?:boolean};
  }>(config,'GET','contacts',{query:{contact_type:'customer',...(email?{email}:{phone})}});
  if(!Array.isArray(result.contacts)||result.page_context?.has_more_page!==false)throw Error('Incomplete accounting contact lookup');
  if(!result.contacts.length)return null;
  const matches=result.contacts.filter(c=>c.status==='active'&&Boolean(c.contact_id)&&
    (email?c.email?.trim().toLowerCase()===email:[c.phone,c.mobile].some(p=>p?.replace(/\D/g,'')===phone)));
  if(result.contacts.length!==1||matches.length!==1)throw Error('Ambiguous accounting contact requires reconciliation');
  const match=matches[0];
  if(normalizeGstin(match.gst_no)!==normalizeGstin(customer.gstin))throw Error('Accounting contact GST identity mismatch');
  return {contactId:match.contact_id!,contactName:match.contact_name||customer.name};
}

async function createSettlementContact(config:ZohoBooksConfig,customer:ZohoBooksCustomerInput) {
  const email=(customer.email||'').trim().toLowerCase();
  const phone=(customer.phone||'').trim();
  const name=customer.name.trim().slice(0,120)||'Astralink Customer';
  const gstin=normalizeGstin(customer.gstin);
  const {firstName,lastName}=splitName(name);
  const result=await zohoBooksJsonRequest<{contact?:{contact_id?:string;contact_name?:string}}>(config,'POST','contacts',{body:{
    contact_name:name,contact_type:'customer',customer_sub_type:gstin?'business':'individual',
    contact_persons:[{first_name:firstName,last_name:lastName,is_primary_contact:true,...(email?{email}:{}),...(phone?{phone,mobile:phone}:{})}],
    ...(customer.billingAddress?.trim()?{billing_address:{address:customer.billingAddress.trim().slice(0,350),country:config.domain==='IN'?'India':undefined}}:{}),
    ...(config.domain==='IN'?{gst_treatment:gstin?'business_gst':'consumer',...(gstin?{gst_no:gstin}:{})}:{})
  }});
  if(!result.contact?.contact_id)throw Error('Accounting contact creation awaits reconciliation');
  const verified=await lookupSettlementContact(config,customer);
  if(!verified||verified.contactId!==result.contact.contact_id)throw Error('Created contact awaits reconciliation');
  return verified;
}

export async function settleBooksInvoice(config:ZohoBooksConfig,input:CreateZohoBooksInvoiceInput,ledger:PaymentLedger) {
  const ref=input.referenceNumber, amount=input.paidAmount;
  if (!input.paymentId || !amount || !Number.isFinite(amount) || amount<=0 || !/^[A-Za-z0-9_-]{6,64}$/.test(ref)) throw Error('Missing verified capture');
  if(!config.organizationId||config.domain!=='IN'||
    process.env.ASTRALINK_ENABLE_SANDBOX_BOOKS_WRITES!=='true'||
    process.env.ASTRALINK_SANDBOX_BOOKS_ORG_ID!==config.organizationId)
    throw Error('Accounting writes require explicit isolated organization approval');
  const contactLookup=()=>lookupSettlementContact(config,input.customer);
  const contact=await ledger.effect(ref,'contact:'+config.organizationId,async()=> (await contactLookup())??createSettlementContact(config,input.customer),contactLookup);
  // A recovered invoice may never be adopted for another contact, even if the amount matches.
  const validate=(invoice:ZohoBooksInvoiceSummary)=>{
    if(!isValidZohoBooksInvoiceId(invoice.invoiceId)||!invoice.invoiceNumber||invoice.referenceNumber!==ref ||
       invoice.total!==amount || invoice.currencyCode!=='INR' || invoice.customerId!==contact.contactId ||
       !Number.isFinite(invoice.balance)||invoice.balance<0||invoice.balance>amount||
       !['draft','sent','paid','overdue','partially_paid','viewed'].includes(invoice.status))
      throw Error('Accounting invoice differs from the verified order');
    return invoice;
  };
  // Re-read the provider document before adopting an ambiguous create.
  const lookup=async () => {
    const result=await zohoBooksJsonRequest<{invoices?:Record<string,unknown>[];page_context?:{has_more_page?:boolean}}>(config,'GET','invoices',{query:{reference_number:ref}});
    const matches=result.invoices?.filter(row=>row.reference_number===ref) ?? [];
    if(!Array.isArray(result.invoices)||result.page_context?.has_more_page!==false || matches.length>1 || result.invoices.length!==matches.length) throw Error('Ambiguous or incomplete invoice reference');
    return matches.length ? validate(await getZohoBooksInvoice(config,String(matches[0].invoice_id))) : null;
  };
  const draft=await ledger.effect(ref,'invoice:'+config.organizationId, async()=> {
    const existing=await lookup();
    if(existing)return existing;
    const created=await createZohoBooksInvoice(config,{...input,markSent:false,markPaid:false},contact);
    return validate(await getZohoBooksInvoice(config,created.invoiceId));
  },lookup);
  const read=()=>getZohoBooksInvoice(config,draft.invoiceId);
  validate(await read());
  const sent=async()=>{ const invoice=validate(await read()); return ['sent','paid','overdue','partially_paid','viewed'].includes(invoice.status)?invoice:null; };
  await ledger.effect(ref,'send:'+draft.invoiceId,async()=>{
    if(!await sent()) await zohoBooksJsonRequest(config,'POST','invoices/'+encodeURIComponent(draft.invoiceId)+'/status/sent');
    const invoice=await sent(); if(!invoice) throw Error('Invoice status requires reconciliation');
    return invoice;
  },sent);
  const receipt=async()=>{
    const invoice=validate(await read());
    const payments=await zohoBooksJsonRequest<{payments?:Record<string,unknown>[];page_context?:{has_more_page?:boolean}}>(config,'GET','invoices/'+encodeURIComponent(draft.invoiceId)+'/payments');
    if(!Array.isArray(payments.payments)||payments.page_context?.has_more_page===true)throw Error('Incomplete accounting receipt lookup');
    const references=payments.payments.filter(p=>p.reference_number===input.paymentId);
    const matches=references.filter(p=>Number(p.amount)===amount);
    if(references.length!==matches.length||matches.length>1||payments.payments.length!==matches.length) throw Error('Conflicting accounting receipts require reconciliation');
    return invoice.balance===0 && matches.length===1 ? invoice:null;
  };
  return ledger.effect(ref,'payment:'+draft.invoiceId,async()=>{
    const prior=await receipt(); if(prior) return prior;
    const latest=validate(await read());
    if(latest.balance!==amount) throw Error('Unexpected outstanding invoice balance');
    await zohoBooksJsonRequest(config,'POST','customerpayments',{body:{
      customer_id:latest.customerId,payment_mode:mapPaymentMode(input.paymentMode),amount,
      date:new Date().toISOString().slice(0,10),reference_number:input.paymentId,
      invoices:[{invoice_id:draft.invoiceId,amount_applied:amount}]
    }});
    const confirmed=await receipt(); if(!confirmed) throw Error('Receipt awaits reconciliation');
    return confirmed;
  },receipt);
}
