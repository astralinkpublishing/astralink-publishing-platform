import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  assertAuthenticatedHolder,
  assertAuthorized,
  BackendHttpError,
} from '../foundation/auth.mjs';
import { documentId } from '../submissions/access.mjs';

const CHALLENGES_COLLECTION = 'writing_challenges';
const ENTRIES_COLLECTION = 'writing_challenge_entries';
const ORDERS_COLLECTION = 'writing_challenge_orders';
const FIN_SETTINGS_PATH = 'finance_invoice_settings/default';
const FIN_TX_COLLECTION = 'finance_transactions';
const FIN_INV_COLLECTION = 'finance_invoices';
const CERT_SETTINGS_PATH = 'certificate_settings/default';
const CERT_VERIFICATIONS = 'certificate_verifications';

const str = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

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

function countWords(text) {
  const clean = str(text, 30000);
  return clean ? clean.split(/\s+/).filter(Boolean).length : 0;
}

function computePayableFee(entryFeePaise, gstMode) {
  const base = Math.max(0, Math.round(Number(entryFeePaise) || 0));
  if (base === 0 || gstMode === 'non_gst' || gstMode === 'inclusive_18') return base;
  return base + Math.round(base * 0.18);
}

function splitInvoiceGst(paidPaise, gstMode, sellerState, buyerState) {
  const grandTotalPaise = Math.max(0, Math.round(Number(paidPaise) || 0));
  if (gstMode === 'non_gst' || grandTotalPaise === 0) {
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
    const cgst = Math.floor(totalTaxPaise / 2);
    return {
      documentKind: 'tax_invoice',
      supplyType: 'intra_state',
      taxablePaise,
      cgstPaise: cgst,
      sgstPaise: totalTaxPaise - cgst,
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
 *   clock?: () => Date | string;
 * }} options
 */
export function createWritingChallengesService({ db, clock = () => new Date() }) {
  const nowIso = () => {
    const c = clock();
    return (c instanceof Date ? c : new Date(c)).toISOString();
  };

  const getRazorpayCreds = () => ({
    keyId: str(process.env.RAZORPAY_KEY_ID || '', 120),
    keySecret: str(process.env.RAZORPAY_KEY_SECRET || '', 160),
  });

  async function queryAll(collection, maxItems = 250) {
    const items = [];
    let after = null;
    for (let page = 0; page < Math.ceil(maxItems / 50); page += 1) {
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

  async function finalizeEntryAndInvoice({
    entryId,
    challengeId,
    userUid,
    authorName,
    penName,
    email,
    phone,
    state,
    shippingAddress,
    amountPaidPaise,
    paymentMethod,
    paymentReference,
    recordedBy,
  }) {
    const at = nowIso();
    const cleanEntryId = documentId(entryId);
    const cleanChallengeId = documentId(challengeId);

    return db.runTransaction(async (tx) => {
      const existingSnap = await tx.get(`${ENTRIES_COLLECTION}/${cleanEntryId}`);
      if (existingSnap.exists) {
        const existingEntry = existingSnap.data();
        const invSnap = existingEntry.invoiceId
          ? await tx.get(`${FIN_INV_COLLECTION}/${documentId(existingEntry.invoiceId)}`)
          : null;
        return {
          entry: existingEntry,
          invoice: invSnap?.exists ? invSnap.data() : null,
          replayed: true,
        };
      }

      const [chSnap, finSnap] = await Promise.all([
        tx.get(`${CHALLENGES_COLLECTION}/${cleanChallengeId}`),
        tx.get(FIN_SETTINGS_PATH),
      ]);
      if (!chSnap.exists) {
        throw new BackendHttpError(404, 'CHALLENGE_NOT_FOUND', 'Writing challenge not found.');
      }
      const ch = chSnap.data();
      const finSettings = finSnap.exists
        ? finSnap.data()
        : {
            legalBusinessName: 'Astralink Publishing',
            homeState: 'Rajasthan',
            sacCode: '998912',
            invoicePrefix: 'AST-INV-2026-',
            nextSequence: 1,
          };

      let invoice = null;
      let invoiceId = '';
      let invoiceNumber = '';

      if (amountPaidPaise > 0) {
        const seq = Math.max(1, Number(finSettings.nextSequence) || 1);
        invoiceNumber = `${finSettings.invoicePrefix || 'AST-INV-2026-'}${String(seq).padStart(
          4,
          '0',
        )}`;
        const txId = `CHTX-${cleanEntryId}`;
        invoiceId = `INV-${txId}`;

        tx.set(FIN_SETTINGS_PATH, {
          ...finSettings,
          nextSequence: seq + 1,
          updatedAt: at,
        });

        const buyerState = str(state || finSettings.homeState || 'Rajasthan', 80);
        const split = splitInvoiceGst(
          amountPaidPaise,
          ch.gstMode || 'inclusive_18',
          finSettings.homeState || 'Rajasthan',
          buyerState,
        );

        const finTx = {
          id: txId,
          projectId: cleanChallengeId,
          authorId: userUid || cleanEntryId,
          authorName: str(authorName, 140),
          bookTitle: `Writing Challenge — ${ch.title}`,
          amountPaise: amountPaidPaise,
          method: paymentMethod === 'razorpay_online' ? 'razorpay_online' : 'upi_transfer',
          referenceId: str(paymentReference, 120),
          invoiceId,
          invoiceNumber,
          paidAt: at,
          recordedBy: str(recordedBy, 120),
          createdAt: at,
        };

        invoice = {
          id: invoiceId,
          invoiceNumber,
          documentKind: split.documentKind,
          projectId: cleanChallengeId,
          transactionId: txId,
          authorId: userUid || cleanEntryId,
          authorName: str(authorName, 140),
          ...(email ? { authorEmail: str(email, 160).toLowerCase() } : {}),
          ...(phone ? { authorPhone: str(phone, 40) } : {}),
          buyerAddress: str(shippingAddress || buyerState, 280),
          buyerState,
          bookTitle: `Writing Challenge — ${ch.title}`,
          planName: 'Anthology Co-Author Entry',
          sacCode: str(finSettings.sacCode || '998912', 20),
          gstMode: ch.gstMode || 'inclusive_18',
          supplyType: split.supplyType,
          taxablePaise: split.taxablePaise,
          cgstPaise: split.cgstPaise,
          sgstPaise: split.sgstPaise,
          igstPaise: split.igstPaise,
          totalTaxPaise: split.totalTaxPaise,
          grandTotalPaise: split.grandTotalPaise,
          packageAgreedPaise: amountPaidPaise,
          cumulativePaidPaise: amountPaidPaise,
          remainingDuePaise: 0,
          paymentMethodLabel:
            paymentMethod === 'razorpay_online' ? 'Razorpay Online' : 'Verified Transfer',
          paymentReference: str(paymentReference, 120),
          issuedAt: at,
          createdAt: at,
        };

        tx.set(`${FIN_TX_COLLECTION}/${txId}`, finTx);
        tx.set(`${FIN_INV_COLLECTION}/${invoiceId}`, invoice);
      }

      const entry = {
        id: cleanEntryId,
        challengeId: cleanChallengeId,
        challengeSlug: ch.slug,
        challengeTitle: ch.title,
        ...(userUid ? { userUid: str(userUid, 120) } : {}),
        authorName: str(authorName, 140),
        penName: str(penName, 120),
        email: str(email, 160).toLowerCase(),
        phone: str(phone, 36),
        state: str(state || 'Rajasthan', 80),
        shippingAddress: str(shippingAddress, 300),
        paymentStatus: amountPaidPaise > 0 ? 'paid' : 'free',
        amountPaidPaise,
        paymentMethod,
        paymentReference: str(paymentReference || 'FREE-JOIN', 120),
        ...(invoiceId ? { invoiceId, invoiceNumber } : {}),
        writeupTitle: '',
        writeupBody: '',
        authorShortBio: '',
        wordCount: 0,
        submissionState: 'awaiting_submission',
        expectedPublicationDate: ch.expectedPublicationDate || '',
        anthologyIsbn: ch.anthologyIsbn || '',
        liveStoreUrl: ch.liveStoreUrl || '',
        joinedAt: at,
        updatedAt: at,
      };

      tx.set(`${ENTRIES_COLLECTION}/${cleanEntryId}`, entry);
      tx.set(`${CHALLENGES_COLLECTION}/${cleanChallengeId}`, {
        ...ch,
        participantsCount: (Number(ch.participantsCount) || 0) + 1,
        updatedAt: at,
      });

      return { entry, invoice, replayed: false };
    });
  }

  return {
    async getPublicChallenges() {
      const all = await queryAll(CHALLENGES_COLLECTION, 100);
      const visible = all
        .filter((c) => c.status !== 'draft')
        .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
      const homepageFeatured =
        visible.find((c) => c.showFlyerOnHomepage === true && c.status === 'open') || null;
      return {
        challenges: visible,
        homepageFeatured,
        razorpayConfigured: Boolean(getRazorpayCreds().keyId && getRazorpayCreds().keySecret),
      };
    },

    async listStaffChallenges(actor) {
      assertAuthorized(actor, 'publishing_request:read_all');
      const [challenges, entries] = await Promise.all([
        queryAll(CHALLENGES_COLLECTION, 100),
        queryAll(ENTRIES_COLLECTION, 500),
      ]);
      challenges.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
      return { challenges, entries };
    },

    async saveStaffChallenge(actor, input = {}) {
      assertAuthorized(actor, 'publishing_request:review');
      const title = str(input.title, 180);
      if (!title) {
        throw new BackendHttpError(400, 'TITLE_REQUIRED', 'Challenge title is required.');
      }
      const at = nowIso();
      const id = documentId(input.id || `CHL-${randomUUID().slice(0, 8).toUpperCase()}`);
      const slug =
        str(input.slug || title, 56)
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-')
          .replace(/^-|-$/g, '') || id.toLowerCase();

      const record = {
        id,
        slug,
        title,
        subtitle: str(input.subtitle, 240),
        theme: str(input.theme || 'Open Theme', 120),
        genre: str(input.genre || 'Poetry & Stories', 120),
        language: ['Hindi', 'English', 'Bilingual'].includes(input.language)
          ? input.language
          : 'Bilingual',
        status: ['draft', 'open', 'review_in_progress', 'published', 'closed'].includes(
          input.status,
        )
          ? input.status
          : 'open',
        flyerImageUrl: str(input.flyerImageUrl, 950000),
        showFlyerOnHomepage: Boolean(input.showFlyerOnHomepage),
        entryFeePaise: Math.max(0, Math.round(Number(input.entryFeePaise) || 0)),
        gstMode: ['exclusive_18', 'inclusive_18', 'non_gst'].includes(input.gstMode)
          ? input.gstMode
          : 'inclusive_18',
        includesPrintCopy: input.includesPrintCopy !== false,
        maxWordCount: Math.max(50, Math.min(20000, Math.round(Number(input.maxWordCount) || 1200))),
        submissionDeadline: str(input.submissionDeadline, 32),
        expectedPublicationDate: str(input.expectedPublicationDate, 80),
        deliverables: Array.isArray(input.deliverables)
          ? input.deliverables.map((d) => str(d, 220)).filter(Boolean).slice(0, 16)
          : [],
        rulesAndGuidelines: str(input.rulesAndGuidelines, 2000),
        anthologyIsbn: str(input.anthologyIsbn, 40),
        liveStoreUrl: str(input.liveStoreUrl, 300),
        participantsCount: Math.max(0, Number(input.participantsCount) || 0),
        approvedCount: Math.max(0, Number(input.approvedCount) || 0),
        createdAt: str(input.createdAt || at, 40),
        updatedAt: at,
        updatedByUid: actor.uid,
      };

      await db.runTransaction(async (tx) => {
        tx.set(`${CHALLENGES_COLLECTION}/${id}`, record);
      });
      return { challenge: record };
    },

    async addStaffOfflineParticipant(actor, challengeIdRaw, input = {}) {
      assertAuthorized(actor, 'publishing_request:review');
      if (!str(input.authorName, 140) || !str(input.phone, 36)) {
        throw new BackendHttpError(400, 'PARTICIPANT_REQUIRED', 'Name and phone are required.');
      }
      const entryId = `CHE-${randomUUID().slice(0, 10).toUpperCase()}`;
      return finalizeEntryAndInvoice({
        entryId,
        challengeId: challengeIdRaw,
        userUid: '',
        authorName: input.authorName,
        penName: input.penName || '',
        email: input.email || '',
        phone: input.phone,
        state: input.state || 'Rajasthan',
        shippingAddress: input.shippingAddress || '',
        amountPaidPaise: Math.max(0, Math.round(Number(input.amountPaidPaise) || 0)),
        paymentMethod: 'offline_upi',
        paymentReference: input.paymentReference || 'OFFLINE',
        recordedBy: actor.email || actor.uid,
      });
    },

    async reviewStaffChallengeEntry(actor, entryIdRaw, patch = {}) {
      assertAuthorized(actor, 'publishing_request:review');
      const id = documentId(entryIdRaw);
      const at = nowIso();

      return db.runTransaction(async (tx) => {
        const entrySnap = await tx.get(`${ENTRIES_COLLECTION}/${id}`);
        if (!entrySnap.exists) {
          throw new BackendHttpError(404, 'ENTRY_NOT_FOUND', 'Participant entry not found.');
        }
        const prev = entrySnap.data();
        const [chSnap, certSetSnap] = await Promise.all([
          tx.get(`${CHALLENGES_COLLECTION}/${documentId(prev.challengeId)}`),
          tx.get(CERT_SETTINGS_PATH),
        ]);
        const ch = chSnap.exists ? chSnap.data() : {};
        const master = certSetSnap.exists ? certSetSnap.data() : {};

        const nextState = [
          'awaiting_submission',
          'submitted',
          'revision_requested',
          'approved',
          'rejected',
        ].includes(patch.submissionState)
          ? patch.submissionState
          : prev.submissionState;

        let certificateId = prev.certificateId || '';
        let certificateIssuedAt = prev.certificateIssuedAt || '';

        if (patch.issueCertificate && !certificateId) {
          const year = at.slice(0, 4);
          certificateId = `AST-CHCERT-${year}-${id.replace(/[^A-Za-z0-9]/g, '').slice(-5).toUpperCase()}`;
          certificateIssuedAt = at;
          tx.set(`${CERT_VERIFICATIONS}/${documentId(certificateId)}`, {
            certificateId,
            projectId: prev.challengeId,
            active: true,
            bookTitle: ch.title || prev.challengeTitle,
            authorName: prev.penName || prev.authorName,
            isbn: ch.anthologyIsbn || '',
            edition: 'First Anthology Edition',
            format: 'Anthology Co-Author',
            publicationYear: year,
            issuedAt: at,
            publisherName: str(master.publisherName || 'Astralink Publishing', 140),
            publisherWebsite: str(master.publisherWebsite || 'www.astralink.in', 140),
            storeLinks: ch.liveStoreUrl
              ? [{ platform: 'store', label: 'Official Store', url: ch.liveStoreUrl }]
              : [],
            updatedAt: at,
          });
        }

        const updated = {
          ...prev,
          submissionState: nextState,
          ...(patch.editorialNote !== undefined
            ? { editorialNote: str(patch.editorialNote, 600) }
            : {}),
          ...(patch.courierName !== undefined ? { courierName: str(patch.courierName, 80) } : {}),
          ...(patch.trackingNumber !== undefined
            ? { trackingNumber: str(patch.trackingNumber, 100) }
            : {}),
          ...(certificateId ? { certificateId, certificateIssuedAt } : {}),
          expectedPublicationDate: ch.expectedPublicationDate || prev.expectedPublicationDate || '',
          anthologyIsbn: ch.anthologyIsbn || prev.anthologyIsbn || '',
          liveStoreUrl: ch.liveStoreUrl || prev.liveStoreUrl || '',
          updatedAt: at,
        };

        tx.set(`${ENTRIES_COLLECTION}/${id}`, updated);
        return { entry: updated };
      });
    },

    async bulkIssueChallengeCertificates(actor, challengeIdRaw) {
      assertAuthorized(actor, 'publishing_request:review');
      const challengeId = documentId(challengeIdRaw);
      const [chSnap, certSetSnap, batch] = await Promise.all([
        db.getDoc(`${CHALLENGES_COLLECTION}/${challengeId}`),
        db.getDoc(CERT_SETTINGS_PATH),
        db.query(ENTRIES_COLLECTION, {
          filters: { challengeId },
          sort: '__name__',
          direction: 'asc',
          limit: 300,
        }),
      ]);
      if (!chSnap.exists) {
        throw new BackendHttpError(404, 'CHALLENGE_NOT_FOUND', 'Challenge not found.');
      }
      const ch = chSnap.data();
      const master = certSetSnap.exists ? certSetSnap.data() : {};
      const eligible = batch.filter((e) => e.submissionState === 'approved' && !e.certificateId);
      const at = nowIso();
      const year = at.slice(0, 4);

      for (const entry of eligible) {
        const certId = `AST-CHCERT-${year}-${entry.id.replace(/[^A-Za-z0-9]/g, '').slice(-5).toUpperCase()}`;
        await db.runTransaction(async (tx) => {
          tx.set(`${ENTRIES_COLLECTION}/${documentId(entry.id)}`, {
            ...entry,
            certificateId: certId,
            certificateIssuedAt: at,
            anthologyIsbn: ch.anthologyIsbn || entry.anthologyIsbn || '',
            liveStoreUrl: ch.liveStoreUrl || entry.liveStoreUrl || '',
            updatedAt: at,
          });
          tx.set(`${CERT_VERIFICATIONS}/${documentId(certId)}`, {
            certificateId: certId,
            projectId: challengeId,
            active: true,
            bookTitle: ch.title,
            authorName: entry.penName || entry.authorName,
            isbn: ch.anthologyIsbn || '',
            edition: 'First Anthology Edition',
            format: 'Anthology Co-Author',
            publicationYear: year,
            issuedAt: at,
            publisherName: str(master.publisherName || 'Astralink Publishing', 140),
            publisherWebsite: str(master.publisherWebsite || 'www.astralink.in', 140),
            storeLinks: ch.liveStoreUrl
              ? [{ platform: 'store', label: 'Official Store', url: ch.liveStoreUrl }]
              : [],
            updatedAt: at,
          });
        });
      }
      return { issuedCount: eligible.length };
    },

    async createParticipantCheckoutOrder(actor, challengeIdRaw, input = {}) {
      assertAuthenticatedHolder(actor);
      const challengeId = documentId(challengeIdRaw);
      const chSnap = await db.getDoc(`${CHALLENGES_COLLECTION}/${challengeId}`);
      if (!chSnap.exists || chSnap.data()?.status !== 'open') {
        throw new BackendHttpError(
          400,
          'CHALLENGE_CLOSED',
          'This writing challenge is not open for new registrations.',
        );
      }
      const ch = chSnap.data();
      const authorName = str(input.authorName, 140);
      const phone = str(input.phone, 36);
      if (!authorName || !phone) {
        throw new BackendHttpError(400, 'FIELDS_REQUIRED', 'Name and mobile number are required.');
      }

      const payablePaise = computePayableFee(ch.entryFeePaise, ch.gstMode);
      const email = str(input.email || actor.email || '', 160).toLowerCase();

      if (payablePaise === 0) {
        const freeId = `CHE-${randomUUID().slice(0, 10).toUpperCase()}`;
        const joined = await finalizeEntryAndInvoice({
          entryId: freeId,
          challengeId,
          userUid: actor.uid,
          authorName,
          penName: input.penName || '',
          email,
          phone,
          state: input.state || 'Rajasthan',
          shippingAddress: input.shippingAddress || '',
          amountPaidPaise: 0,
          paymentMethod: 'free_entry',
          paymentReference: 'FREE',
          recordedBy: email || actor.uid,
        });
        return { freeJoined: true, entry: joined.entry };
      }

      const creds = getRazorpayCreds();
      if (!creds.keyId || !creds.keySecret) {
        throw new BackendHttpError(
          503,
          'RAZORPAY_UNCONFIGURED',
          'Online payment gateway is being configured. Contact support on WhatsApp to join.',
        );
      }

      const authHeader = Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64');
      const upstream = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: payablePaise,
          currency: 'INR',
          receipt: `chl_${challengeId.slice(-8)}_${Date.now().toString(36)}`,
          notes: { challengeId, uid: actor.uid, authorName },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) {
        throw new BackendHttpError(502, 'RAZORPAY_ORDER_FAILED', 'Unable to start payment order.');
      }
      const order = await upstream.json();

      await db.runTransaction(async (tx) => {
        tx.set(`${ORDERS_COLLECTION}/${documentId(order.id)}`, {
          orderId: order.id,
          challengeId,
          userUid: actor.uid,
          authorName,
          penName: str(input.penName, 120),
          email,
          phone,
          state: str(input.state || 'Rajasthan', 80),
          shippingAddress: str(input.shippingAddress, 300),
          amountPaise: payablePaise,
          createdAt: nowIso(),
        });
      });

      return {
        freeJoined: false,
        keyId: creds.keyId,
        orderId: order.id,
        amountPaise: payablePaise,
        currency: 'INR',
        challengeTitle: ch.title,
      };
    },

    async verifyParticipantCheckoutPayment(actor, input = {}) {
      assertAuthenticatedHolder(actor);
      const creds = getRazorpayCreds();
      const orderId = str(input.razorpay_order_id, 100);
      const paymentId = str(input.razorpay_payment_id, 100);
      const signature = str(input.razorpay_signature, 200);
      if (!verifyHmacHex(`${orderId}|${paymentId}`, creds.keySecret, signature)) {
        throw new BackendHttpError(400, 'INVALID_SIGNATURE', 'Payment verification failed.');
      }
      const orderSnap = await db.getDoc(`${ORDERS_COLLECTION}/${documentId(orderId)}`);
      if (!orderSnap.exists) {
        throw new BackendHttpError(404, 'ORDER_NOT_FOUND', 'Challenge order not found.');
      }
      const ord = orderSnap.data();
      const entryId = `CHE-${paymentId.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}`;
      return finalizeEntryAndInvoice({
        entryId,
        challengeId: ord.challengeId,
        userUid: ord.userUid || actor.uid,
        authorName: ord.authorName,
        penName: ord.penName,
        email: ord.email || actor.email || '',
        phone: ord.phone,
        state: ord.state,
        shippingAddress: ord.shippingAddress,
        amountPaidPaise: ord.amountPaise,
        paymentMethod: 'razorpay_online',
        paymentReference: paymentId,
        recordedBy: ord.email || actor.uid,
      });
    },

    async listMyChallengeEntries(actor) {
      assertAuthenticatedHolder(actor);
      const uid = str(actor.uid, 120);
      const email = str(actor.email, 160).toLowerCase();

      const [byUid, byEmail, challenges, finSnap, certSnap] = await Promise.all([
        uid
          ? db.query(ENTRIES_COLLECTION, {
              filters: { userUid: uid },
              sort: '__name__',
              direction: 'desc',
              limit: 50,
            })
          : Promise.resolve([]),
        email
          ? db.query(ENTRIES_COLLECTION, {
              filters: { email },
              sort: '__name__',
              direction: 'desc',
              limit: 50,
            })
          : Promise.resolve([]),
        queryAll(CHALLENGES_COLLECTION, 50),
        db.getDoc(FIN_SETTINGS_PATH),
        db.getDoc(CERT_SETTINGS_PATH),
      ]);

      const chMap = new Map(challenges.map((c) => [c.id, c]));
      const mergedMap = new Map();
      for (const row of [...byUid, ...byEmail]) {
        const ch = chMap.get(row.challengeId);
        mergedMap.set(row.id, {
          ...row,
          expectedPublicationDate: ch?.expectedPublicationDate || row.expectedPublicationDate || '',
          anthologyIsbn: ch?.anthologyIsbn || row.anthologyIsbn || '',
          liveStoreUrl: ch?.liveStoreUrl || row.liveStoreUrl || '',
        });
      }

      const entries = Array.from(mergedMap.values());
      const invoices = [];
      for (const e of entries) {
        if (e.invoiceId) {
          const invSnap = await db.getDoc(`${FIN_INV_COLLECTION}/${documentId(e.invoiceId)}`);
          if (invSnap.exists) invoices.push(invSnap.data());
        }
      }

      return {
        entries,
        openChallenges: challenges.filter((c) => c.status === 'open'),
        invoices,
        invoiceSettings: finSnap.exists ? finSnap.data() : null,
        certificateMasterSettings: certSnap.exists ? certSnap.data() : null,
      };
    },

    async submitMyChallengeWriteup(actor, entryIdRaw, input = {}) {
      assertAuthenticatedHolder(actor);
      const id = documentId(entryIdRaw);
      const writeupTitle = str(input.writeupTitle, 180);
      const writeupBody = str(input.writeupBody, 30000);
      if (!writeupTitle || !writeupBody) {
        throw new BackendHttpError(
          400,
          'WRITEUP_REQUIRED',
          'Enter both your write-up title and literary text.',
        );
      }
      const at = nowIso();
      return db.runTransaction(async (tx) => {
        const path = `${ENTRIES_COLLECTION}/${id}`;
        const snap = await tx.get(path);
        if (!snap.exists) {
          throw new BackendHttpError(404, 'ENTRY_NOT_FOUND', 'Challenge registration not found.');
        }
        const prev = snap.data();
        const actorEmail = str(actor.email, 160).toLowerCase();
        const owns =
          (prev.userUid && prev.userUid === actor.uid) ||
          (prev.email && actorEmail && prev.email === actorEmail);
        if (!owns) {
          throw new BackendHttpError(403, 'FORBIDDEN_ENTRY', 'Not authorized to edit this entry.');
        }
        if (prev.submissionState === 'approved') {
          throw new BackendHttpError(
            400,
            'ALREADY_APPROVED',
            'Your write-up is already approved for publication.',
          );
        }

        const updated = {
          ...prev,
          penName: input.penName !== undefined ? str(input.penName, 120) : prev.penName,
          writeupTitle,
          writeupBody,
          authorShortBio: str(input.authorShortBio, 800),
          wordCount: countWords(writeupBody),
          submittedAt: at,
          submissionState: 'submitted',
          updatedAt: at,
        };
        tx.set(path, updated);
        return { entry: updated };
      });
    },
  };
}
