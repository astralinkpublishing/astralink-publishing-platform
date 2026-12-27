import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';

export type UserAuthMethod = 'email' | 'mobile' | 'google' | 'apple';

export interface UserProfile {
  uid: string;
  authMethod: UserAuthMethod;
  displayName: string;
  email?: string;
  photoURL?: string;
  phone?: string;
  whatsapp?: string;
  penName?: string;
  billingAddress?: string;
  gstin?: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export type UserOrderType = 'plan' | 'book';
export type UserOrderStatus = 'pending' | 'paid' | 'placed' | 'failed' | 'refunded';
export type UserOrderPaymentProvider = 'zoho_payments' | 'medusa_store' | 'direct_order';

export interface UserOrderRecord {
  orderId: string;
  orderType: UserOrderType;
  invoiceNumber: string;
  userId: string;
  itemId: string;
  itemTitle: string;
  itemSubtitle?: string;
  formatLabel: string;
  quantity: number;
  baseAmount: number;
  discountAmount?: number;
  gstRatePercent: number;
  gstAmount: number;
  totalAmount: number;
  currency: 'INR' | 'USD';
  status: UserOrderStatus;
  paymentProvider: UserOrderPaymentProvider;
  paymentsSessionId?: string;
  paymentId?: string;
  paymentMethodType?: string;
  medusaOrderId?: string;
  medusaDisplayId?: number;
  zohoBooksInvoiceId?: string;
  zohoBooksInvoiceNumber?: string;
  zohoBooksInvoiceUrl?: string;
  zohoBooksCustomerId?: string;
  zohoBooksStatus?: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  billingAddress?: string;
  gstin?: string;
  bookTitle?: string;
  paidAt?: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface CreateUserOrderInput {
  orderId: string;
  orderType: UserOrderType;
  invoiceNumber: string;
  itemId: string;
  itemTitle: string;
  itemSubtitle?: string;
  formatLabel: string;
  quantity: number;
  baseAmount: number;
  discountAmount?: number;
  gstRatePercent: number;
  gstAmount: number;
  totalAmount: number;
  currency: 'INR' | 'USD';
  status: UserOrderStatus;
  paymentProvider: UserOrderPaymentProvider;
  paymentsSessionId?: string;
  paymentId?: string;
  paymentMethodType?: string;
  medusaOrderId?: string;
  medusaDisplayId?: number;
  zohoBooksInvoiceId?: string;
  zohoBooksInvoiceNumber?: string;
  zohoBooksInvoiceUrl?: string;
  zohoBooksCustomerId?: string;
  zohoBooksStatus?: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  billingAddress?: string;
  gstin?: string;
  bookTitle?: string;
  paidAt?: string;
}

function cleanStr(value: string | undefined, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function normalizeDocId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (cleaned.length >= 6) return cleaned.slice(0, 64);
  return `ORD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

export async function ensureUserProfileDocument(input: {
  uid: string;
  authMethod: UserAuthMethod;
  displayName: string;
  email?: string;
  phone?: string;
  photoURL?: string;
}): Promise<void> {
  const path = `users/${input.uid}`;
  const ref = doc(db, 'users', input.uid);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) return;

    const payload: Record<string, unknown> = {
      uid: input.uid,
      authMethod: input.authMethod,
      displayName: (cleanStr(input.displayName, 120) || 'Astralink Member'),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const email = cleanStr(input.email, 254);
    const phone = cleanStr(input.phone, 50);
    const photoURL = cleanStr(input.photoURL, 500);
    if (email) payload.email = email;
    if (phone) {
      payload.phone = phone;
      payload.whatsapp = phone;
    }
    if (photoURL) payload.photoURL = photoURL;

    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfileDocument(
  uid: string,
  updates: {
    displayName?: string;
    email?: string;
    phone?: string;
    whatsapp?: string;
    penName?: string;
    billingAddress?: string;
    gstin?: string;
  },
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.displayName !== undefined) {
    const clean = updates.displayName.trim().slice(0, 120);
    if (clean) payload.displayName = clean;
  }
  if (updates.email !== undefined) {
    payload.email = updates.email.trim().slice(0, 254);
  }
  if (updates.phone !== undefined) {
    payload.phone = updates.phone.trim().slice(0, 50);
  }
  if (updates.whatsapp !== undefined) {
    payload.whatsapp = updates.whatsapp.trim().slice(0, 50);
  }
  if (updates.penName !== undefined) {
    payload.penName = updates.penName.trim().slice(0, 120);
  }
  if (updates.billingAddress !== undefined) {
    payload.billingAddress = updates.billingAddress.trim().slice(0, 400);
  }
  if (updates.gstin !== undefined) {
    payload.gstin = updates.gstin.trim().toUpperCase().slice(0, 20);
  }

  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveUserOrderRecord(
  uid: string,
  input: CreateUserOrderInput,
): Promise<string> {
  const orderId = normalizeDocId(input.orderId);
  const path = `users/${uid}/orders/${orderId}`;
  const ref = doc(db, 'users', uid, 'orders', orderId);

  const payload: Record<string, unknown> = {
    orderId,
    orderType: input.orderType,
    invoiceNumber: (cleanStr(input.invoiceNumber, 64) || orderId),
    userId: uid,
    itemId: (cleanStr(input.itemId, 80) || 'item'),
    itemTitle: (cleanStr(input.itemTitle, 200) || 'Astralink Order'),
    formatLabel: (cleanStr(input.formatLabel, 60) || 'Standard'),
    quantity: Math.min(50, Math.max(1, Math.floor(input.quantity || 1))),
    baseAmount: Math.max(0, Number(input.baseAmount.toFixed(2))),
    gstRatePercent: Math.min(28, Math.max(0, Number(input.gstRatePercent.toFixed(2)))),
    gstAmount: Math.max(0, Number(input.gstAmount.toFixed(2))),
    totalAmount: Math.max(0, Number(input.totalAmount.toFixed(2))),
    currency: input.currency === 'USD' ? 'USD' : 'INR',
    status: input.status,
    paymentProvider: input.paymentProvider,
    customerName: (cleanStr(input.customerName, 200) || 'Astralink Customer'),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const optionalStrings: Array<[string, string | undefined, number]> = [
    ['itemSubtitle', input.itemSubtitle, 200],
    ['paymentsSessionId', input.paymentsSessionId, 128],
    ['paymentId', input.paymentId, 128],
    ['paymentMethodType', input.paymentMethodType, 40],
    ['medusaOrderId', input.medusaOrderId, 128],
    ['zohoBooksInvoiceId', input.zohoBooksInvoiceId, 128],
    ['zohoBooksInvoiceNumber', input.zohoBooksInvoiceNumber, 64],
    ['zohoBooksInvoiceUrl', input.zohoBooksInvoiceUrl, 500],
    ['zohoBooksCustomerId', input.zohoBooksCustomerId, 128],
    ['zohoBooksStatus', input.zohoBooksStatus, 40],
    ['customerEmail', input.customerEmail, 254],
    ['customerPhone', input.customerPhone, 50],
    ['billingAddress', input.billingAddress, 400],
    ['gstin', input.gstin?.toUpperCase(), 20],
    ['bookTitle', input.bookTitle, 200],
    ['paidAt', input.paidAt, 40],
  ];

  for (const [key, val, maxLen] of optionalStrings) {
    const cleaned = cleanStr(val, maxLen);
    if (cleaned) payload[key] = cleaned;
  }

  if (typeof input.discountAmount === 'number' && input.discountAmount > 0) {
    payload.discountAmount = Number(input.discountAmount.toFixed(2));
  }
  if (typeof input.medusaDisplayId === 'number' && input.medusaDisplayId >= 0) {
    payload.medusaDisplayId = Math.floor(input.medusaDisplayId);
  }

  try {
    await setDoc(ref, payload);
    return orderId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function attachZohoBooksInvoiceToOrder(
  uid: string,
  orderId: string,
  invoice: {
    invoiceId: string;
    invoiceNumber: string;
    invoiceUrl?: string;
    customerId?: string;
    status?: string;
  },
): Promise<void> {
  const path = `users/${uid}/orders/${orderId}`;
  const ref = doc(db, 'users', uid, 'orders', orderId);

  const payload: Record<string, unknown> = {
    zohoBooksInvoiceId: invoice.invoiceId.trim().slice(0, 128),
    zohoBooksInvoiceNumber: invoice.invoiceNumber.trim().slice(0, 64),
    zohoBooksStatus: (invoice.status || 'sent').trim().slice(0, 40),
    updatedAt: serverTimestamp(),
  };

  if (invoice.invoiceUrl?.trim()) {
    payload.zohoBooksInvoiceUrl = invoice.invoiceUrl.trim().slice(0, 500);
  }
  if (invoice.customerId?.trim()) {
    payload.zohoBooksCustomerId = invoice.customerId.trim().slice(0, 128);
  }

  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
