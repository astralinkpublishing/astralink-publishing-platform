import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  assertAuthenticatedHolder,
  assertAuthorized,
  BackendHttpError,
} from '../foundation/auth.mjs';
import { buildAuthorEmailKeyPath } from '../crm/repository.mjs';
import { documentId } from '../submissions/access.mjs';

const SETTINGS_PATH = 'finance_invoice_settings/default';
const OVERRIDES_PATH = 'finance_invoice_settings/package_overrides';
const TX_COLLECTION = 'finance_transactions';
const INV_COLLECTION = 'finance_invoices';
const ORDERS_COLLECTION = 'finance_razorpay_orders';
const MISC_INCOME_COLLECTION = 'finance_other_income';

const str = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const DEFAULT_SETTINGS = {
  legalBusinessName: 'Astralink Publishing',
  gstin: '',
  registeredAddress:
    '16-A, Shankar Vihar Vistar, Gopalpura Bypass, Jaipur, Rajasthan - 302018',
  homeState: 'Rajasthan',
  sacCode: '998912',
  defaultGstMode: 'exclusive_18',
  invoicePrefix: 'AST-INV-2026-',
  nextSequence: 1,
  signatoryName: 'Authorized Signatory',
  footerNote: 'Computer-generated tax document; physical signature is not required.',
};

function verifyHmacHex(payload, secret, expectedHex) {
  if (!secret || !expectedHex) return false;
  const actual = Buffer.from(
    createHmac('sha256', secret).update(payload).digest('hex'),
    'utf8',
  );
  const expected = Buffer.from(String(expectedHex).trim(), 'utf8');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function splitCollectedGst(amountPaise, gstMode, sellerState, buyerState) {
  const grandTotalPaise = Math.max(0, Math.round(Number(amountPaise) || 0));
  if (gstMode === 'non_gst') {
    return {
      documentKind: 'payment_receipt',
      supplyType: 'non_gst',
      taxablePaise: grandTotalPaise,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
      grandTotalPaise,
    };
  }
  const sNorm = str(sellerState || 'Rajasthan', 80).toLowerCase();
  const bNorm = str(buyerState || sNorm, 80).toLowerCase() || sNorm;
  const taxablePaise = Math.round((grandTotalPaise * 100) / 118);
  const totalTaxPaise = Math.max(0, grandTotalPaise - taxablePaise);

  if (sNorm === bNorm) {
    const cgstPaise = Math.floor(totalTaxPaise / 2);
    return {
      documentKind: 'tax_invoice',
      supplyType: 'intra_state',
      taxablePaise,
      cgstPaise,
      sgstPaise: totalTaxPaise - cgstPaise,
      igstPaise: 0,
      totalTaxPaise,
      grandTotalPaise,
    };
  }

  return {
    documentKind: 'tax_invoice',
    supplyType: 'inter_state',
    taxablePaise,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: totalTaxPaise,
    totalTaxPaise,
    grandTotalPaise,
  };
}

/**
 * @param {{
 *   db: any;
 *   planCatalogRef?: Record<string, any> | null;
 *   clock?: () => Date | string;
 * }} options
 */
export function createRazorpayAndInvoiceService({
  db,
  planCatalogRef = null,
  clock = () => new Date(),
}) {
  const nowIso = () => {
    const c = clock();
    return (c instanceof Date ? c : new Date(c)).toISOString();
  };

  const getRazorpayCreds = () => ({
    keyId: str(process.env.RAZORPAY_KEY_ID || '', 120),
    keySecret: str(process.env.RAZORPAY_KEY_SECRET || '', 160),
    webhookSecret: str(process.env.RAZORPAY_WEBHOOK_SECRET || '', 160),
  });

  async function queryAll(collection, limitMax = 250) {
    const items = [];
    let after = null;
    for (let page = 0; page < Math.ceil(limitMax / 50); page += 1) {
      const batch = await db.query(collection, {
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
    return items;
  }

  async function resolveLinkedAuthorIds(actor) {
    const uid = documentId(actor.uid);
    const email = str(actor.email, 160).toLowerCase();
    const [accSnap, linkSnap, emailSnap] = await Promise.all([
      db.getDoc(`author_accounts/${uid}`),
      db.getDoc(`author_uid_links/${uid}`),
      email ? db.getDoc(buildAuthorEmailKeyPath(email)) : Promise.resolve(null),
    ]);
    return Array.from(
      new Set(
        [
          accSnap?.exists ? accSnap.data()?.authorId : null,
          linkSnap?.exists ? linkSnap.data()?.authorId : null,
          emailSnap?.exists ? emailSnap.data()?.authorId : null,
          actor.authorId,
        ].filter(Boolean),
      ),
    );
  }

  async function commitPaymentAndIssueInvoice({
    txId,
    projectId,
    agreementId,
    amountPaise,
    packageAgreedPaise,
    method,
    referenceId,
    razorpayOrderId,
    paidAt,
    buyerGstin,
    notes,
    recordedBy,
  }) {
    const cleanProjectId = documentId(projectId);
    const cleanTxId = documentId(txId);
    const at = nowIso();

    return db.runTransaction(async (tx) => {
      const existingTxSnap = await tx.get(`${TX_COLLECTION}/${cleanTxId}`);
      if (existingTxSnap.exists) {
        const existingTx = existingTxSnap.data();
        const existingInv = await tx.get(`${INV_COLLECTION}/${documentId(existingTx.invoiceId)}`);
        return {
          transaction: existingTx,
          invoice: existingInv.exists ? existingInv.data() : null,
          replayed: true,
        };
      }

      const [projSnap, settingsSnap, overridesSnap] = await Promise.all([
        tx.get(`projects/${cleanProjectId}`),
        tx.get(SETTINGS_PATH),
        tx.get(OVERRIDES_PATH),
      ]);

      if (!projSnap.exists) {
        throw new BackendHttpError(404, 'PROJECT_NOT_FOUND', 'Book project not found.');
      }
      const project = projSnap.data();
      const authorDocId = documentId(project.authorId);
      const [legacyAuthorSnap, crmAuthorSnap] = await Promise.all([
        tx.get(`authors/${authorDocId}`),
        tx.get(`crm_authors/${authorDocId}`),
      ]);
      const author = {
        ...(legacyAuthorSnap.exists ? legacyAuthorSnap.data() : {}),
        ...(crmAuthorSnap.exists ? crmAuthorSnap.data() : {}),
      };

      const settings = settingsSnap.exists
        ? { ...DEFAULT_SETTINGS, ...settingsSnap.data() }
        : { ...DEFAULT_SETTINGS };
      const overrides = overridesSnap.exists ? overridesSnap.data()?.byProject ?? {} : {};

      const planName = str(project?.plan?.name || 'Standard', 80);
      const catalogHit = Object.values(planCatalogRef || {}).find(
        (p) =>
          p?.planId?.toLowerCase() === planName.toLowerCase() ||
          p?.planName?.toLowerCase() === planName.toLowerCase(),
      );
      const gstMode = catalogHit?.gstMode || settings.defaultGstMode || 'exclusive_18';

      const priorTxs = await db.query(TX_COLLECTION, {
        filters: { projectId: cleanProjectId },
        sort: '__name__',
        direction: 'asc',
        limit: 100,
      });
      const priorPaidPaise = priorTxs.reduce((s, r) => s + (Number(r.amountPaise) || 0), 0);

      const resolvedAgreedPaise = Math.max(
        priorPaidPaise + amountPaise,
        Number(packageAgreedPaise) ||
          Number(overrides[cleanProjectId]) ||
          Number(catalogHit?.payableTotalPaise) ||
          Number(catalogHit?.basePricePaise) ||
          amountPaise,
      );

      if (Number(packageAgreedPaise) > 0 || !overrides[cleanProjectId]) {
        tx.set(OVERRIDES_PATH, {
          byProject: { ...overrides, [cleanProjectId]: resolvedAgreedPaise },
          updatedAt: at,
        });
      }

      const seq = Math.max(1, Number(settings.nextSequence) || 1);
      const invoiceNumber = `${settings.invoicePrefix || 'AST-INV-2026-'}${String(seq).padStart(
        4,
        '0',
      )}`;
      const invoiceId = `INV-${cleanTxId}`;

      tx.set(SETTINGS_PATH, {
        ...settings,
        nextSequence: seq + 1,
        updatedAt: at,
      });

      const buyerState = str(author.state || settings.homeState, 80);
      const buyerAddress =
        [author.addressLine || author.address, author.city, author.state, author.pinCode]
          .filter(Boolean)
          .join(', ') || 'India';

      const taxSplit = splitCollectedGst(amountPaise, gstMode, settings.homeState, buyerState);
      const cumulativePaidPaise = priorPaidPaise + amountPaise;
      const remainingDuePaise = Math.max(0, resolvedAgreedPaise - cumulativePaidPaise);

      const methodLabel =
        method === 'razorpay_online'
          ? 'Razorpay Online'
          : method === 'upi_transfer'
            ? 'UPI Transfer'
            : method === 'bank_neft_imps'
              ? 'Bank NEFT / IMPS'
              : 'Offline';

      const transaction = {
        id: cleanTxId,
        projectId: cleanProjectId,
        ...(agreementId ? { agreementId: str(agreementId, 80) } : {}),
        authorId: project.authorId,
        authorName: str(author.name || project.authorId, 140),
        bookTitle: str(project.title, 200),
        amountPaise,
        method,
        referenceId: str(referenceId, 120),
        ...(razorpayOrderId ? { razorpayOrderId: str(razorpayOrderId, 120) } : {}),
        invoiceId,
        invoiceNumber,
        paidAt: str(paidAt || at, 40),
        ...(notes ? { notes: str(notes, 300) } : {}),
        recordedBy: str(recordedBy, 120),
        createdAt: at,
      };

      const invoice = {
        id: invoiceId,
        invoiceNumber,
        documentKind: taxSplit.documentKind,
        projectId: cleanProjectId,
        ...(agreementId ? { agreementId: str(agreementId, 80) } : {}),
        transactionId: cleanTxId,
        authorId: project.authorId,
        authorName: transaction.authorName,
        ...(author.portalEmail ? { authorEmail: str(author.portalEmail, 160) } : {}),
        ...(author.mobileNumber ? { authorPhone: str(author.mobileNumber, 40) } : {}),
        buyerAddress,
        buyerState,
        ...(buyerGstin ? { buyerGstin: str(buyerGstin, 24).toUpperCase() } : {}),
        bookTitle: transaction.bookTitle,
        planName,
        sacCode: str(settings.sacCode || '998912', 20),
        gstMode,
        supplyType: taxSplit.supplyType,
        taxablePaise: taxSplit.taxablePaise,
        cgstPaise: taxSplit.cgstPaise,
        sgstPaise: taxSplit.sgstPaise,
        igstPaise: taxSplit.igstPaise,
        totalTaxPaise: taxSplit.totalTaxPaise,
        grandTotalPaise: taxSplit.grandTotalPaise,
        packageAgreedPaise: resolvedAgreedPaise,
        cumulativePaidPaise,
        remainingDuePaise,
        paymentMethodLabel: methodLabel,
        paymentReference: transaction.referenceId,
        issuedAt: transaction.paidAt,
        createdAt: at,
      };

      tx.set(`${TX_COLLECTION}/${cleanTxId}`, transaction);
      tx.set(`${INV_COLLECTION}/${documentId(invoiceId)}`, invoice);

      return { transaction, invoice, replayed: false };
    });
  }

  return {
    async getStaffLedger(actor) {
      assertAuthorized(actor, 'publishing_request:read_all');
      const [settingsSnap, overridesSnap, transactions, invoices, miscOtherIncome] =
        await Promise.all([
          db.getDoc(SETTINGS_PATH),
          db.getDoc(OVERRIDES_PATH),
          queryAll(TX_COLLECTION),
          queryAll(INV_COLLECTION),
          queryAll(MISC_INCOME_COLLECTION),
        ]);
      const creds = getRazorpayCreds();
      return {
        settings: settingsSnap.exists
          ? { ...DEFAULT_SETTINGS, ...settingsSnap.data() }
          : DEFAULT_SETTINGS,
        packageOverridesPaise: overridesSnap.exists ? overridesSnap.data()?.byProject ?? {} : {},
        transactions,
        invoices,
        miscOtherIncome,
        razorpayConfigured: Boolean(creds.keyId && creds.keySecret),
        razorpayKeyId: creds.keyId || undefined,
      };
    },

    async saveInvoiceSettings(actor, input = {}) {
      assertAuthorized(actor, 'finance:manage');
      const snap = await db.getDoc(SETTINGS_PATH);
      const prev = snap.exists ? snap.data() : DEFAULT_SETTINGS;
      const next = {
        legalBusinessName: str(input.legalBusinessName || prev.legalBusinessName, 160),
        gstin: str(input.gstin ?? prev.gstin, 24).toUpperCase(),
        registeredAddress: str(input.registeredAddress || prev.registeredAddress, 320),
        homeState: str(input.homeState || prev.homeState || 'Rajasthan', 80),
        sacCode: str(input.sacCode || prev.sacCode || '998912', 20),
        defaultGstMode: ['exclusive_18', 'inclusive_18', 'non_gst'].includes(input.defaultGstMode)
          ? input.defaultGstMode
          : 'exclusive_18',
        invoicePrefix: str(input.invoicePrefix || prev.invoicePrefix || 'AST-INV-2026-', 32),
        nextSequence: Math.max(1, Math.round(Number(input.nextSequence) || prev.nextSequence || 1)),
        signatoryName: str(input.signatoryName || prev.signatoryName, 120),
        footerNote: str(input.footerNote || prev.footerNote, 260),
        updatedAt: nowIso(),
        updatedByUid: actor.uid,
      };
      await db.runTransaction(async (tx) => {
        tx.set(SETTINGS_PATH, next);
      });
      return { settings: next };
    },

    async recordStaffOfflinePayment(actor, input = {}) {
      assertAuthorized(actor, 'finance:manage');
      const amountPaise = Math.round(Number(input.amountPaise) || 0);
      if (!input.projectId || amountPaise <= 0 || !str(input.referenceId, 120)) {
        throw new BackendHttpError(
          400,
          'INVALID_OFFLINE_PAYMENT',
          'Project, positive amount, and UTR/reference are required.',
        );
      }
      const method = ['upi_transfer', 'bank_neft_imps', 'cheque_cash'].includes(input.method)
        ? input.method
        : 'upi_transfer';
      const txId = `OFF-${randomUUID().slice(0, 10).toUpperCase()}`;
      return commitPaymentAndIssueInvoice({
        txId,
        projectId: input.projectId,
        agreementId: input.agreementId,
        amountPaise,
        packageAgreedPaise: input.packageAgreedPaise,
        method,
        referenceId: input.referenceId,
        paidAt: input.paidAt || nowIso(),
        buyerGstin: input.buyerGstin,
        notes: input.notes,
        recordedBy: actor.email || actor.uid,
      });
    },

    async addStaffMiscOtherIncome(actor, input = {}) {
      assertAuthorized(actor, 'finance:manage');
      const amountPaise = Math.round(Number(input.amountPaise) || 0);
      const title = str(input.title, 180);
      if (!title || amountPaise <= 0) {
        throw new BackendHttpError(400, 'INVALID_INCOME', 'Title and positive amount required.');
      }
      const id = `INC-${randomUUID().slice(0, 8).toUpperCase()}`;
      const entry = {
        id,
        title,
        category: str(input.category || 'Other Income', 80),
        amountPaise,
        receivedDate: str(input.receivedDate || nowIso().slice(0, 10), 20),
        ...(input.reference ? { reference: str(input.reference, 80) } : {}),
        createdAt: nowIso(),
      };
      await db.runTransaction(async (tx) => {
        tx.set(`${MISC_INCOME_COLLECTION}/${id}`, entry);
      });
      return { entry };
    },

    async listAuthorInvoicesAndBalance(actor) {
      assertAuthenticatedHolder(actor);
      const authorIds = await resolveLinkedAuthorIds(actor);
      const [settingsSnap, overridesSnap] = await Promise.all([
        db.getDoc(SETTINGS_PATH),
        db.getDoc(OVERRIDES_PATH),
      ]);
      const settings = settingsSnap.exists
        ? { ...DEFAULT_SETTINGS, ...settingsSnap.data() }
        : DEFAULT_SETTINGS;
      const packageOverridesPaise = overridesSnap.exists
        ? overridesSnap.data()?.byProject ?? {}
        : {};
      const creds = getRazorpayCreds();

      if (authorIds.length === 0) {
        return {
          invoices: [],
          transactions: [],
          settings,
          packageOverridesPaise: {},
          razorpayConfigured: Boolean(creds.keyId && creds.keySecret),
        };
      }

      const invoices = [];
      const transactions = [];
      for (const authorId of authorIds) {
        const [invRows, txRows] = await Promise.all([
          db.query(INV_COLLECTION, {
            filters: { authorId },
            sort: '__name__',
            direction: 'desc',
            limit: 50,
          }),
          db.query(TX_COLLECTION, {
            filters: { authorId },
            sort: '__name__',
            direction: 'desc',
            limit: 50,
          }),
        ]);
        invoices.push(...invRows);
        transactions.push(...txRows);
      }

      return {
        invoices,
        transactions,
        settings,
        packageOverridesPaise,
        razorpayConfigured: Boolean(creds.keyId && creds.keySecret),
      };
    },

    async createAuthorRazorpayOrder(actor, input = {}) {
      assertAuthenticatedHolder(actor);
      const creds = getRazorpayCreds();
      if (!creds.keyId || !creds.keySecret) {
        throw new BackendHttpError(
          503,
          'RAZORPAY_UNCONFIGURED',
          'Online payment gateway is being activated. Please contact support or pay via bank/UPI.',
        );
      }

      const projectId = documentId(input.projectId);
      const amountPaise = Math.round(Number(input.amountPaise) || 0);
      if (!projectId || amountPaise < 100) {
        throw new BackendHttpError(400, 'INVALID_AMOUNT', 'Minimum payment amount is INR 1.00.');
      }

      const authorIds = await resolveLinkedAuthorIds(actor);
      const projSnap = await db.getDoc(`projects/${projectId}`);
      if (!projSnap.exists || !authorIds.includes(projSnap.data()?.authorId)) {
        throw new BackendHttpError(403, 'FORBIDDEN_PROJECT', 'You do not have access to this book.');
      }
      const project = projSnap.data();

      const authHeader = Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64');
      const receipt = `ast_${projectId.slice(-10)}_${Date.now().toString(36)}`;
      const upstream = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt,
          notes: {
            projectId,
            authorId: project.authorId,
            bookTitle: str(project.title, 120),
          },
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (!upstream.ok) {
        throw new BackendHttpError(502, 'RAZORPAY_ORDER_FAILED', 'Unable to initiate Razorpay order.');
      }
      const order = await upstream.json();

      await db.runTransaction(async (tx) => {
        tx.set(`${ORDERS_COLLECTION}/${documentId(order.id)}`, {
          orderId: order.id,
          projectId,
          authorId: project.authorId,
          amountPaise,
          packageAgreedPaise: Number(input.packageAgreedPaise) || 0,
          status: 'created',
          createdAt: nowIso(),
        });
      });

      return {
        keyId: creds.keyId,
        orderId: order.id,
        amountPaise,
        currency: 'INR',
        bookTitle: project.title,
      };
    },

    async verifyAuthorRazorpayPayment(actor, input = {}) {
      assertAuthenticatedHolder(actor);
      const creds = getRazorpayCreds();
      const orderId = str(input.razorpay_order_id, 100);
      const paymentId = str(input.razorpay_payment_id, 100);
      const signature = str(input.razorpay_signature, 200);

      if (!orderId || !paymentId || !signature) {
        throw new BackendHttpError(400, 'MISSING_PAYMENT_PROOF', 'Incomplete Razorpay confirmation.');
      }

      const valid = verifyHmacHex(`${orderId}|${paymentId}`, creds.keySecret, signature);
      if (!valid) {
        throw new BackendHttpError(400, 'INVALID_SIGNATURE', 'Razorpay signature verification failed.');
      }

      const orderSnap = await db.getDoc(`${ORDERS_COLLECTION}/${documentId(orderId)}`);
      if (!orderSnap.exists) {
        throw new BackendHttpError(404, 'ORDER_NOT_FOUND', 'Payment order not found.');
      }
      const orderDoc = orderSnap.data();

      return commitPaymentAndIssueInvoice({
        txId: `RZP-${paymentId.replace(/[^A-Za-z0-9]/g, '')}`,
        projectId: orderDoc.projectId,
        amountPaise: orderDoc.amountPaise,
        packageAgreedPaise: orderDoc.packageAgreedPaise || undefined,
        method: 'razorpay_online',
        referenceId: paymentId,
        razorpayOrderId: orderId,
        paidAt: nowIso(),
        recordedBy: actor.email || actor.uid,
      });
    },

    async handleRazorpayWebhook(rawBodyText, signatureHeader) {
      const creds = getRazorpayCreds();
      if (!creds.webhookSecret) {
        throw new BackendHttpError(503, 'WEBHOOK_UNCONFIGURED', 'Webhook secret not configured.');
      }
      if (!verifyHmacHex(rawBodyText, creds.webhookSecret, signatureHeader)) {
        throw new BackendHttpError(401, 'WEBHOOK_INVALID_SIGNATURE', 'Invalid webhook signature.');
      }
      const event = JSON.parse(rawBodyText);
      const entity = event?.payload?.payment?.entity;
      if (event?.event === 'payment.captured' && entity?.order_id && entity?.id) {
        const orderSnap = await db.getDoc(`${ORDERS_COLLECTION}/${documentId(entity.order_id)}`);
        if (orderSnap.exists) {
          const orderDoc = orderSnap.data();
          await commitPaymentAndIssueInvoice({
            txId: `RZP-${String(entity.id).replace(/[^A-Za-z0-9]/g, '')}`,
            projectId: orderDoc.projectId,
            amountPaise: Number(entity.amount) || orderDoc.amountPaise,
            packageAgreedPaise: orderDoc.packageAgreedPaise || undefined,
            method: 'razorpay_online',
            referenceId: entity.id,
            razorpayOrderId: entity.order_id,
            paidAt: nowIso(),
            recordedBy: 'razorpay_webhook',
          });
        }
      }
      return { ok: true };
    },
  };
}
