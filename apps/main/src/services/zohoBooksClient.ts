import { auth } from '../lib/firebase';
import type { BookEdition } from '../lib/bookstoreCatalog';

export interface ZohoBooksPublicConfig {
  configured: boolean;
  domain: string;
  missingVars: string[];
}

export interface ZohoBooksInvoiceResult {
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

export class ZohoBooksClientError extends Error {
  readonly code?: string;
  readonly missingVars?: string[];

  constructor(message: string, code?: string, missingVars?: string[]) {
    super(message);
    this.name = 'ZohoBooksClientError';
    this.code = code;
    this.missingVars = missingVars;
  }
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new ZohoBooksClientError('Please sign in to access Zoho Books billing.', 'auth_required');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
  };
}

export async function fetchZohoBooksConfig(): Promise<ZohoBooksPublicConfig> {
  const response = await fetch('/api/billing/zoho-books/config', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    return { configured: false, domain: 'IN', missingVars: [] };
  }
  return (await response.json()) as ZohoBooksPublicConfig;
}

export async function createZohoBooksInvoiceRequest(input: {
  orderType: 'plan' | 'book';
  orderId: string;
  planId?: string;
  bookTitle?: string;
  bookId?: string;
  edition?: BookEdition;
  quantity?: number;
  paymentId?: string;
  paymentMode?: string;
  markPaid?: boolean;
  customer: {
    name: string;
    email?: string;
    phone?: string;
    billingAddress?: string;
    gstin?: string;
  };
}): Promise<ZohoBooksInvoiceResult> {
  const headers = await getBearerHeaders();
  const response = await fetch('/api/billing/zoho-books/invoices', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  const payload = (await response.json().catch(() => null)) as {
    invoice?: ZohoBooksInvoiceResult;
    error?: string;
    code?: string;
    missingVars?: string[];
  } | null;

  if (!response.ok || !payload?.invoice?.invoiceId) {
    throw new ZohoBooksClientError(
      payload?.error || 'Could not create Zoho Books GST invoice.',
      payload?.code,
      payload?.missingVars,
    );
  }

  return payload.invoice;
}

export async function downloadZohoBooksInvoicePdf(
  invoiceId: string,
  orderId?: string,
  filename?: string,
): Promise<void> {
  const headers = await getBearerHeaders();
  const query = orderId ? `?orderId=${encodeURIComponent(orderId)}` : '';
  const response = await fetch(
    `/api/billing/zoho-books/invoices/${encodeURIComponent(invoiceId)}/pdf${query}`,
    {
      method: 'GET',
      headers: {
        Authorization: headers.Authorization,
        Accept: 'application/pdf',
      },
    },
  );

  if (!response.ok) {
    const errPayload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ZohoBooksClientError(
      errPayload?.error || 'Unable to download Zoho Books invoice PDF right now.',
    );
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename || `Astralink-Invoice-${invoiceId}.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }
}
