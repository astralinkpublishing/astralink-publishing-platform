import { INDIA_REGION_CONFIG } from '../data/astralink-catalog'

export interface ZohoBooksConfig {
  orgId: string
  clientId: string
  clientSecret: string
  refreshToken: string
  accessToken: string
  domain: string
  gstTaxId: string
  bookTaxId: string
}

export interface ZohoBooksOrderLineItemInput {
  title: string
  sku?: string
  quantity: number
  unitPrice: number
  isPrintedBook: boolean
}

export interface ZohoBooksInvoiceCreateParams {
  referenceNumber: string
  customerName: string
  customerEmail?: string
  customerPhone?: string
  billingAddress?: string
  gstin?: string
  paymentId?: string
  paymentVerified: boolean
  items: ZohoBooksOrderLineItemInput[]
}

export interface ZohoBooksInvoiceSummary {
  invoiceId: string
  invoiceNumber: string
  status: string
  total: number
  customerId: string
  paymentRecorded: boolean
}

const BOOKS_API_URLS: Record<string, string> = {
  IN: 'https://www.zohoapis.in/books/v3',
  US: 'https://www.zohoapis.com/books/v3',
  EU: 'https://www.zohoapis.eu/books/v3',
  AU: 'https://www.zohoapis.com.au/books/v3',
  UK: 'https://www.zohoapis.uk/books/v3',
}

const ACCOUNTS_URLS: Record<string, string> = {
  IN: 'https://accounts.zoho.in',
  US: 'https://accounts.zoho.com',
  EU: 'https://accounts.zoho.eu',
  AU: 'https://accounts.zoho.com.au',
  UK: 'https://accounts.zoho.uk',
}

let cachedBooksToken: { token: string; expiresAtMs: number } | null = null

export function loadZohoBooksConfigFromEnv(): ZohoBooksConfig {
  const domain = (process.env.ZOHO_BOOKS_DOMAIN || 'IN').trim().toUpperCase()
  return {
    orgId: (process.env.ZOHO_BOOKS_ORG_ID || '').trim(),
    clientId: (process.env.ZOHO_BOOKS_CLIENT_ID || '').trim(),
    clientSecret: (process.env.ZOHO_BOOKS_CLIENT_SECRET || '').trim(),
    refreshToken: (process.env.ZOHO_BOOKS_REFRESH_TOKEN || '').trim(),
    accessToken: (process.env.ZOHO_BOOKS_ACCESS_TOKEN || '').trim(),
    domain: BOOKS_API_URLS[domain] ? domain : 'IN',
    gstTaxId: (process.env.ZOHO_BOOKS_GST_TAX_ID || '').trim(),
    bookTaxId: (process.env.ZOHO_BOOKS_BOOK_TAX_ID || '').trim(),
  }
}

const zohoBooksPaused = true
export function isZohoBooksConfigured(config: ZohoBooksConfig): boolean {
  const hasAuth =
    Boolean(config.accessToken) ||
    Boolean(config.clientId && config.clientSecret && config.refreshToken)
  return Boolean(config.orgId && hasAuth)
}

export function buildZohoBooksLineItems(
  config: ZohoBooksConfig,
  items: ZohoBooksOrderLineItemInput[],
): Array<Record<string, unknown>> {
  return items.map((item) => {
    const hsnOrSac = item.isPrintedBook
      ? INDIA_REGION_CONFIG.printed_book_hsn
      : INDIA_REGION_CONFIG.publishing_sac
    const taxId = item.isPrintedBook ? config.bookTaxId : config.gstTaxId

    return {
      name: item.title.slice(0, 100),
      description: item.sku ? `SKU: ${item.sku}` : undefined,
      rate: Number(item.unitPrice.toFixed(2)),
      quantity: Math.max(1, Math.floor(item.quantity)),
      hsn_or_sac: hsnOrSac,
      ...(taxId ? { tax_id: taxId } : {}),
    }
  })
}

async function getBooksAccessToken(config: ZohoBooksConfig, forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedBooksToken && Date.now() < cachedBooksToken.expiresAtMs) {
    return cachedBooksToken.token
  }

  if (config.clientId && config.clientSecret && config.refreshToken) {
    const accountsBase = ACCOUNTS_URLS[config.domain] || ACCOUNTS_URLS.IN
    const body = new URLSearchParams({
      refresh_token: config.refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: 'refresh_token',
    })

    const res = await fetch(`${accountsBase}/oauth/v2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    })

    const data = (await res.json().catch(() => null)) as {
      access_token?: string
      expires_in?: number
      error?: string
    } | null

    if (!res.ok || !data?.access_token) {
      throw new Error(`Zoho Books token refresh failed: ${data?.error || `HTTP ${res.status}`}`)
    }

    const ttlMs = Math.max(60, (data.expires_in || 3600) - 120) * 1000
    cachedBooksToken = { token: data.access_token, expiresAtMs: Date.now() + ttlMs }
    return data.access_token
  }

  if (config.accessToken) {
    return config.accessToken
  }

  throw new Error('Zoho Books OAuth credentials are not configured.')
}

async function zohoBooksRequest<T>(
  config: ZohoBooksConfig,
  method: 'GET' | 'POST',
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const apiBase = BOOKS_API_URLS[config.domain] || BOOKS_API_URLS.IN
  const separator = path.includes('?') ? '&' : '?'
  const url = `${apiBase}${path}${separator}organization_id=${encodeURIComponent(config.orgId)}`

  const execute = async (forceRefresh: boolean) => {
    const token = await getBooksAccessToken(config, forceRefresh)
    return fetch(url, {
      method,
      headers: {
        Authorization: `Zoho-oauthtoken ${token}`,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  }

  let res = await execute(false)
  if (res.status === 401 && config.refreshToken) {
    res = await execute(true)
  }

  const parsed = (await res.json().catch(() => null)) as (T & { message?: string }) | null
  if (!res.ok || !parsed) {
    throw new Error(parsed?.message || `Zoho Books API failed (HTTP ${res.status}).`)
  }
  return parsed
}

export async function createVerifiedZohoBooksInvoice(
  config: ZohoBooksConfig,
  params: ZohoBooksInvoiceCreateParams,
): Promise<ZohoBooksInvoiceSummary> {
  if (!isZohoBooksConfigured(config)) {
    throw new Error('Zoho Books credentials are not configured.')
  }

  // Never record a customer payment in Zoho Books unless the underlying payment was genuinely verified.
  if (params.paymentVerified && !params.paymentId?.trim()) {
    throw new Error('Cannot record a paid Zoho Books invoice without a verified Zoho Payment ID.')
  }

  if (zohoBooksPaused) throw new Error("Zoho Books is paused.")

  // 1. Find or create Zoho Books customer contact
  let customerId = ''
  if (params.customerEmail) {
    const found = await zohoBooksRequest<{
      contacts?: Array<{ contact_id?: string }>
    }>(config, 'GET', `/contacts?email=${encodeURIComponent(params.customerEmail)}`)
    customerId = found.contacts?.[0]?.contact_id || ''
  }

  if (!customerId) {
    const created = await zohoBooksRequest<{
      contact?: { contact_id?: string }
    }>(config, 'POST', '/contacts', {
      contact_name: params.customerName.slice(0, 100),
      contact_type: 'customer',
      ...(params.gstin ? { gst_no: params.gstin, gst_treatment: 'business_gst' } : { gst_treatment: 'consumer' }),
      ...(params.billingAddress
        ? { billing_address: { address: params.billingAddress.slice(0, 200), country: 'India' } }
        : {}),
      contact_persons: [
        {
          first_name: params.customerName.slice(0, 50),
          ...(params.customerEmail ? { email: params.customerEmail } : {}),
          ...(params.customerPhone ? { mobile: params.customerPhone } : {}),
          is_primary_contact: true,
        },
      ],
    })
    customerId = created.contact?.contact_id || ''
  }

  if (!customerId) {
    throw new Error('Could not resolve or create Zoho Books customer contact.')
  }

  // 2. Create GST Invoice
  const invoiceRes = await zohoBooksRequest<{
    invoice?: {
      invoice_id?: string
      invoice_number?: string
      status?: string
      total?: number
    }
  }>(config, 'POST', '/invoices', {
    customer_id: customerId,
    reference_number: params.referenceNumber.slice(0, 48),
    line_items: buildZohoBooksLineItems(config, params.items),
    notes: 'Generated automatically by Astralink-Commerce upon verified order settlement.',
  })

  const invoice = invoiceRes.invoice
  if (!invoice?.invoice_id || !invoice.invoice_number) {
    throw new Error('Zoho Books did not return an invoice ID.')
  }

  let paymentRecorded = false
  if (params.paymentVerified && params.paymentId && typeof invoice.total === 'number' && invoice.total > 0) {
    await zohoBooksRequest(config, 'POST', '/customerpayments', {
      customer_id: customerId,
      payment_mode: 'onlinepayment',
      amount: invoice.total,
      date: new Date().toISOString().slice(0, 10),
      reference_number: params.paymentId,
      invoices: [
        {
          invoice_id: invoice.invoice_id,
          amount_applied: invoice.total,
        },
      ],
    })
    paymentRecorded = true
  }

  return {
    invoiceId: invoice.invoice_id,
    invoiceNumber: invoice.invoice_number,
    status: paymentRecorded ? 'paid' : invoice.status || 'sent',
    total: typeof invoice.total === 'number' ? invoice.total : 0,
    customerId,
    paymentRecorded,
  }
}
