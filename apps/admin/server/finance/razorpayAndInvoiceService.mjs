import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  assertAuthenticatedHolder,
  assertAuthorized,
  BackendHttpError,
} from '../foundation/auth.mjs';
import { buildAuthorEmailKeyPath } from '../crm/repository.mjs';
import { initializeWorkflow } from '../ppms/workflow.mjs';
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
    grandTotalPaise,
  };
}

function computeGrossPackagePaise(netContractPaise, gstMode) {
  const clean = Math.max(0, Math.round(Number(netContractPaise) || 0));
  if (gstMode === 'exclusive_18') {
    return clean + Math.round(clean * 0.18);
  }
  return clean;
}

function deriveProjectIdFromAgreement(agreementId) {
  const clean = documentId(agreementId);
  const suffix = clean.replace(/^(?:REQ|AGR)-/i, '');
  return `PRJ-${suffix}`.slice(0, 64);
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

  const getRazorpayCreds = () => {
    const keyId = str(
      process.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_TEST_KEY_ID || '',
      120,
    );
    const keySecret = str(
      process.env.RAZORPAY_KEY_SECRET || process.env.RAZORPAY_TEST_KEY_SECRET || '',
      160,
    );
    const webhookSecret = str(
      process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_TEST_WEBHOOK_SECRET || '',
      160,
    );
    const mode =
      keyId && keySecret
        ? keyId.startsWith('rzp_test_')
          ? 'test'
          : 'live'
        : 'unconfigured';
    return { keyId, keySecret, webhookSecret, mode };
  };

  function resolvePlanGstMode(planIdOrName, defaultGstMode) {
    const needle = str(planIdOrName, 80).toLowerCase();
    const hit = Object.values(planCatalogRef || {}).find(
      (p) =>
        p?.planId?.toLowerCase() === needle || p?.planName?.toLowerCase() === needle,
    );
    return hit?.gstMode || defaultGstMode || 'exclusive_18';
  }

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
    const [accSnap, linkSnap, emailSnap, ownedReqs] = await Promise.all([
      db.getDoc(`author_accounts/${uid}`),
      db.getDoc(`author_uid_links/${uid}`),
      email ? db.getDoc(buildAuthorEmailKeyPath(email)) : Promise.resolve(null),
      typeof db.query === 'function'
        ? db
            .query('publishing_requests', { filters: { authorUid: uid }, limit: 25 })
            .catch(() => [])
        : Promise.resolve([]),
    ]);
    return Array.from(
      new Set(
        [
          accSnap?.exists ? accSnap.data()?.authorId : null,
          linkSnap?.exists ? linkSnap.data()?.authorId : null,
          emailSnap?.exists ? emailSnap.data()?.authorId : null,
          actor.authorId,
          ...ownedReqs.map((r) => r?.authorId),
        ].filter(Boolean),
      ),
    );
  }

  async function commitPaymentAndIssueInvoice({
    txId,
    projectId,
    agreementId,
    authorUidHint,
    amountPaise,
    packageAgreedPaise,
    method,
    referenceId,
    razorpayOrderId,
    paymentMode,
    paidAt,
    buyerGstin,
    notes,
    recordedBy,
  }) {
    const cleanTxId = documentId(txId);
    const cleanAgreementId = agreementId ? documentId(agreementId) : '';
    const cleanProjectId = projectId
      ? documentId(projectId)
      : cleanAgreementId
        ? deriveProjectIdFromAgreement(cleanAgreementId)
        : '';
    if (!cleanProjectId) {
      throw new BackendHttpError(
        400,
        'PROJECT_REQUIRED',
        'Book project or agreement ID is required.',
      );
    }
    const at = nowIso();

    // Read existing transactions before entering transaction so all tx.get calls stay ahead of tx.set
    const priorTxsOutside = await db
      .query(TX_COLLECTION, {
        filters: { projectId: cleanProjectId },
        sort: '__name__',
        direction: 'asc',
        limit: 100,
      })
      .catch(() => []);

    return db.runTransaction(async (tx) => {
      // ---------------- PHASE 1: ALL TRANSACTIONAL READS ----------------
      const existingTxSnap = await tx.get(`${TX_COLLECTION}/${cleanTxId}`);
      if (existingTxSnap.exists) {
        const existingTx = existingTxSnap.data();
        const existingInv = await tx.get(`${INV_COLLECTION}/${documentId(existingTx.invoiceId)}`);
        return {
          transaction: existingTx,
          invoice: existingInv.exists ? existingInv.data() : null,
          projectId: existingTx.projectId,
          replayed: true,
        };
      }

      const [projSnap, reqSnap, settingsSnap, overridesSnap, revBindSnap] = await Promise.all([
        tx.get(`projects/${cleanProjectId}`),
        cleanAgreementId
          ? tx.get(`publishing_requests/${cleanAgreementId}`)
          : Promise.resolve(null),
        tx.get(SETTINGS_PATH),
        tx.get(OVERRIDES_PATH),
        cleanAgreementId
          ? tx.get(`agreement_project_bindings/${cleanAgreementId}`)
          : Promise.resolve(null),
      ]);

      const existingProject = projSnap.exists ? projSnap.data() : null;
      const reqDoc = reqSnap?.exists ? reqSnap.data() : null;

      if (!existingProject && !reqDoc) {
        throw new BackendHttpError(
          404,
          'PROJECT_NOT_FOUND',
          'Book project or signed agreement not found.',
        );
      }
      if (!existingProject && reqDoc && !reqDoc.agreementExecuted) {
        throw new BackendHttpError(
          409,
          'AGREEMENT_NOT_SIGNED',
          'Sign the publishing agreement before completing payment.',
        );
      }

      const resolvedAuthorId = documentId(
        existingProject?.authorId || reqDoc?.authorId || `AUTH-${cleanProjectId.slice(-8)}`,
      );
      const [legacyAuthorSnap, crmAuthorSnap, mappingSnap, approvedAuthorSnap] = await Promise.all([
        tx.get(`authors/${resolvedAuthorId}`),
        tx.get(`crm_authors/${resolvedAuthorId}`),
        tx.get(`author_identity_mappings/${resolvedAuthorId}`),
        tx.get(`approved_authors/${resolvedAuthorId}`),
      ]);

      const mappingDoc = mappingSnap.exists ? mappingSnap.data() : null;
      const resolvedUid = str(
        authorUidHint || reqDoc?.authorUid || mappingDoc?.firebaseUid || '',
        128,
      );
      const validUid = /^[A-Za-z0-9_-]{1,128}$/.test(resolvedUid) ? resolvedUid : '';

      const [accountSnap, uidLinkSnap] = await Promise.all([
        validUid ? tx.get(`author_accounts/${validUid}`) : Promise.resolve(null),
        validUid ? tx.get(`author_uid_links/${validUid}`) : Promise.resolve(null),
      ]);

      // ---------------- PHASE 2: COMPUTATIONS & WRITES ----------------
      const crmAuthor = crmAuthorSnap.exists ? crmAuthorSnap.data() : null;
      const legacyAuthor = legacyAuthorSnap.exists ? legacyAuthorSnap.data() : null;
      const author = {
        ...(legacyAuthor ?? {}),
        ...(crmAuthor ?? {}),
        name: crmAuthor?.name || legacyAuthor?.name || reqDoc?.authorName || resolvedAuthorId,
        portalEmail:
          crmAuthor?.email || legacyAuthor?.portalEmail || reqDoc?.authorEmail || '',
        mobileNumber:
          crmAuthor?.phone || legacyAuthor?.mobileNumber || reqDoc?.authorPhone || '',
      };

      const settings = settingsSnap.exists
        ? { ...DEFAULT_SETTINGS, ...settingsSnap.data() }
        : { ...DEFAULT_SETTINGS };
      const overrides = overridesSnap.exists ? overridesSnap.data()?.byProject ?? {} : {};

      // Auto-provision or promote Book Project so Step 4 unlocks immediately upon payment
      let activeProject = existingProject;
      const planSnap = reqDoc?.selectedPlanSnapshot ?? {};
      const planName = str(activeProject?.plan?.name || planSnap.planName || 'Standard', 80);
      const planId = str(
        activeProject?.plan?.planId || planSnap.planId || planName.toLowerCase(),
        60,
      );
      const gstMode = resolvePlanGstMode(planId || planName, settings.defaultGstMode);

      if (
        !activeProject ||
        activeProject.state === 'pending_payment' ||
        activeProject.financeOnly === true
      ) {
        const bookLang = str(reqDoc?.language || 'Hindi', 40) || 'Hindi';
        const isEbookOnly =
          ['starlite', 'nova'].includes(planId.toLowerCase()) ||
          planSnap.series === 'ebook' ||
          planSnap.supportedFormats === 'ebook';
        const editions = isEbookOnly
          ? [
              {
                id: `${cleanProjectId}-EBK`,
                format: 'ebook',
                language: bookLang,
                isbnStatus: 'not_recorded',
              },
            ]
          : [
              {
                id: `${cleanProjectId}-PBK`,
                format: 'paperback',
                language: bookLang,
                isbnStatus: 'not_recorded',
              },
              {
                id: `${cleanProjectId}-EBK`,
                format: 'ebook',
                language: bookLang,
                isbnStatus: 'not_recorded',
              },
            ];

        activeProject = {
          ...(existingProject ?? {}),
          id: cleanProjectId,
          authorId: resolvedAuthorId,
          bookId: existingProject?.bookId || `BOOK-${cleanProjectId}`,
          title: str(existingProject?.title || reqDoc?.bookTitle || 'Book Project', 200),
          state: 'active',
          financeOnly: false,
          financeAgreementId: cleanAgreementId || existingProject?.financeAgreementId || null,
          stage:
            existingProject?.stage && existingProject.stage !== 'initiated'
              ? existingProject.stage
              : 'editorial_review',
          publishedDemo: false,
          plan: {
            planId,
            name: planName,
            capturedAt: existingProject?.plan?.capturedAt || at,
            source: 'razorpay_agreement_checkout',
          },
          versions: Array.isArray(existingProject?.versions) ? existingProject.versions : [],
          tasks: Array.isArray(existingProject?.tasks) ? existingProject.tasks : [],
          editions:
            Array.isArray(existingProject?.editions) && existingProject.editions.length > 0
              ? existingProject.editions
              : editions,
          proofs: Array.isArray(existingProject?.proofs) ? existingProject.proofs : [],
          events: Array.isArray(existingProject?.events) ? existingProject.events : [],
          finalManuscriptId: existingProject?.finalManuscriptId ?? null,
          milestones:
            existingProject?.milestones && Object.keys(existingProject.milestones).length > 0
              ? existingProject.milestones
              : initializeWorkflow(),
          workflowRevision: (existingProject?.workflowRevision ?? 0) + 1,
          workflowUpdatedAt: at,
          progress: existingProject?.progress ?? 15,
          coordinatorUid: existingProject?.coordinatorUid ?? reqDoc?.coordinatorUid ?? null,
          staffUids: Array.isArray(existingProject?.staffUids) ? existingProject.staffUids : [],
          departmentAssignments: existingProject?.departmentAssignments ?? {},
          needsIntervention: false,
          createdAt: existingProject?.createdAt || at,
          updatedAt: at,
        };
        tx.set(`projects/${cleanProjectId}`, activeProject);
      }

      if (reqDoc && cleanAgreementId) {
        if (reqDoc.projectId !== cleanProjectId || reqDoc.stage !== 'author_activation') {
          tx.set(`publishing_requests/${cleanAgreementId}`, {
            ...reqDoc,
            projectId: cleanProjectId,
            stage: 'author_activation',
            paymentReady: true,
            updatedAt: at,
          });
        }
        if (!revBindSnap?.exists) {
          tx.set(`agreement_project_bindings/${cleanAgreementId}`, {
            projectId: cleanProjectId,
            agreementId: cleanAgreementId,
            revision: reqDoc.approvedRevision || reqDoc.revision || 1,
            authorId: resolvedAuthorId,
            createdAt: at,
          });
        }
      }

      const existingAcc = accountSnap?.exists ? accountSnap.data() : null;
      const existingLink = uidLinkSnap?.exists ? uidLinkSnap.data() : null;
      const mergedProjectIds = Array.from(
        new Set([
          ...(existingAcc?.authorizedProjectIds ?? []),
          ...(crmAuthor?.linkedProjectIds ?? []),
          cleanProjectId,
        ]),
      );
      const mergedRequestIds = Array.from(
        new Set([
          ...(existingAcc?.linkedPublishingRequestIds ?? []),
          ...(crmAuthor?.linkedPublishingRequestIds ?? []),
          ...(cleanAgreementId ? [cleanAgreementId] : []),
        ]),
      );

      if (crmAuthor) {
        tx.set(`crm_authors/${resolvedAuthorId}`, {
          ...crmAuthor,
          linkedProjectIds: mergedProjectIds,
          linkedPublishingRequestIds: mergedRequestIds,
          status: crmAuthor.status === 'onboarding' ? 'active' : crmAuthor.status || 'active',
          updatedAt: at,
        });
      }

      if (validUid && (!existingAcc || !['suspended', 'revoked'].includes(existingAcc.status))) {
        const nextRoles = Array.from(
          new Set([...(Array.isArray(existingAcc?.roles) ? existingAcc.roles : []), 'author']),
        );
        const verifiedEmail = str(
          existingAcc?.verifiedEmail || author.portalEmail || '',
          160,
        ).toLowerCase();

        tx.set(`author_accounts/${validUid}`, {
          schemaVersion: '1.0.0',
          ...(existingAcc ?? {}),
          id: validUid,
          firebaseUid: validUid,
          authorId: resolvedAuthorId,
          verifiedEmail,
          phone: author.mobileNumber || existingAcc?.phone || '',
          roles: nextRoles,
          status: 'active',
          activationState: 'author_workspace_active',
          authorWorkspaceEligible: true,
          customerCapabilityIndependent: true,
          linkedPublishingRequestIds: mergedRequestIds,
          authorizedProjectIds: mergedProjectIds,
          paymentStatus: 'paid_or_partial_verified',
          identityProofMethod: existingAcc?.identityProofMethod || 'authenticated_holder_link',
          identityVerifiedAt: existingAcc?.identityVerifiedAt || at,
          linkedAt: existingAcc?.linkedAt || at,
          activatedAt: existingAcc?.activatedAt || at,
          revision: (existingAcc?.revision ?? 0) + 1,
          createdAt: existingAcc?.createdAt || at,
          updatedAt: at,
        });

        tx.set(`author_uid_links/${validUid}`, {
          schemaVersion: '1.0.0',
          ...(existingLink ?? {}),
          firebaseUid: validUid,
          authorId: resolvedAuthorId,
          verifiedEmail,
          identityProofMethod: existingLink?.identityProofMethod || 'authenticated_holder_link',
          status: 'active',
          linkedAt: existingLink?.linkedAt || at,
          updatedAt: at,
        });

        tx.set(`author_identity_mappings/${resolvedAuthorId}`, {
          schemaVersion: '1.0.0',
          ...(mappingDoc ?? {}),
          authorId: resolvedAuthorId,
          authorEmail: verifiedEmail,
          firebaseUid: validUid,
          firebaseUidVerified: true,
          identityProofMethod: mappingDoc?.identityProofMethod || 'authenticated_holder_link',
          verificationStatus: 'verified_identity_prepared',
          entitlementDocPath: `author_accounts/${validUid}`,
          entitlementStatus: 'active',
          authorWorkspaceEligible: true,
          updatedAt: at,
        });

        const prevApproved = approvedAuthorSnap.exists ? approvedAuthorSnap.data() : {};
        tx.set(`approved_authors/${resolvedAuthorId}`, {
          ...prevApproved,
          schemaVersion: '1.0.0',
          id: resolvedAuthorId,
          authorId: resolvedAuthorId,
          firebaseUid: validUid,
          email: verifiedEmail,
          name: author.name,
          status: 'active',
          authorWorkspaceEligible: true,
          authorizedProjectIds: mergedProjectIds,
          updatedAt: at,
        });
      }

      const priorPaidPaise = priorTxsOutside
        .filter((r) => r.id !== cleanTxId)
        .reduce((s, r) => s + (Number(r.amountPaise) || 0), 0);

      const fallbackGrossFromReq = reqDoc
        ? computeGrossPackagePaise(reqDoc.agreedTotalPaise, gstMode)
        : 0;
      const catalogHit = Object.values(planCatalogRef || {}).find(
        (p) =>
          p?.planId?.toLowerCase() === planId.toLowerCase() ||
          p?.planName?.toLowerCase() === planName.toLowerCase(),
      );

      const resolvedAgreedPaise = Math.max(
        priorPaidPaise + amountPaise,
        Number(packageAgreedPaise) ||
          Number(overrides[cleanProjectId]) ||
          fallbackGrossFromReq ||
          Number(catalogHit?.payableTotalPaise) ||
          computeGrossPackagePaise(catalogHit?.basePricePaise || 0, gstMode) ||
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
        [
          author.addressLine || author.address || reqDoc?.billingAddress,
          author.city,
          author.state,
          author.pinCode,
        ]
          .filter(Boolean)
          .join(', ') || 'India';

      const taxSplit = splitCollectedGst(amountPaise, gstMode, settings.homeState, buyerState);
      const cumulativePaidPaise = priorPaidPaise + amountPaise;
      const remainingDuePaise = Math.max(0, resolvedAgreedPaise - cumulativePaidPaise);

      const methodLabel =
        method === 'razorpay_online'
          ? paymentMode === 'test'
            ? 'Razorpay Online (Test Mode)'
            : 'Razorpay Online'
          : method === 'upi_transfer'
            ? 'UPI Transfer'
            : method === 'bank_neft_imps'
              ? 'Bank NEFT / IMPS'
              : 'Offline';

      const transaction = {
        id: cleanTxId,
        projectId: cleanProjectId,
        ...(cleanAgreementId ? { agreementId: cleanAgreementId } : {}),
        ...(validUid ? { authorUid: validUid } : {}),
        authorId: resolvedAuthorId,
        authorName: str(author.name || resolvedAuthorId, 140),
        bookTitle: str(activeProject.title, 200),
        amountPaise,
        method,
        ...(paymentMode ? { paymentEnvironment: paymentMode } : {}),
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
        ...(cleanAgreementId ? { agreementId: cleanAgreementId } : {}),
        ...(validUid ? { authorUid: validUid } : {}),
        transactionId: cleanTxId,
        authorId: resolvedAuthorId,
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
        ...(paymentMode ? { paymentEnvironment: paymentMode } : {}),
        issuedAt: transaction.paidAt,
        createdAt: at,
      };

      tx.set(`${TX_COLLECTION}/${cleanTxId}`, transaction);
      tx.set(`${INV_COLLECTION}/${documentId(invoiceId)}`, invoice);

      return { transaction, invoice, projectId: cleanProjectId, replayed: false };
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
        razorpayMode: creds.mode,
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
      if (
        (!input.projectId && !input.agreementId) ||
        amountPaise <= 0 ||
        !str(input.referenceId, 120)
      ) {
        throw new BackendHttpError(
          400,
          'INVALID_OFFLINE_PAYMENT',
          'Project or agreement, positive amount, and UTR/reference are required.',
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
      const [settingsSnap, overridesSnap, uidInvoices, uidTransactions] = await Promise.all([
        db.getDoc(SETTINGS_PATH),
        db.getDoc(OVERRIDES_PATH),
        typeof db.query === 'function'
          ? db
              .query(INV_COLLECTION, { filters: { authorUid: actor.uid }, limit: 50 })
              .catch(() => [])
          : Promise.resolve([]),
        typeof db.query === 'function'
          ? db
              .query(TX_COLLECTION, { filters: { authorUid: actor.uid }, limit: 50 })
              .catch(() => [])
          : Promise.resolve([]),
      ]);
      const settings = settingsSnap.exists
        ? { ...DEFAULT_SETTINGS, ...settingsSnap.data() }
        : DEFAULT_SETTINGS;
      const packageOverridesPaise = overridesSnap.exists
        ? overridesSnap.data()?.byProject ?? {}
        : {};
      const creds = getRazorpayCreds();

      const invMap = new Map(uidInvoices.map((i) => [i.id, i]));
      const txMap = new Map(uidTransactions.map((t) => [t.id, t]));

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
        for (const r of invRows) invMap.set(r.id, r);
        for (const t of txRows) txMap.set(t.id, t);
      }

      return {
        invoices: Array.from(invMap.values()).sort((a, b) =>
          String(b.issuedAt || '').localeCompare(String(a.issuedAt || '')),
        ),
        transactions: Array.from(txMap.values()).sort((a, b) =>
          String(b.paidAt || '').localeCompare(String(a.paidAt || '')),
        ),
        settings,
        packageOverridesPaise,
        razorpayConfigured: Boolean(creds.keyId && creds.keySecret),
        razorpayMode: creds.mode,
      };
    },

    async createAuthorRazorpayOrder(actor, input = {}) {
      assertAuthenticatedHolder(actor);
      const creds = getRazorpayCreds();
      if (!creds.keyId || !creds.keySecret) {
        throw new BackendHttpError(
          503,
          'RAZORPAY_UNCONFIGURED',
          'Online payment gateway is being activated. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET on server.',
        );
      }

      const amountPaise = Math.round(Number(input.amountPaise) || 0);
      if (amountPaise < 100) {
        throw new BackendHttpError(400, 'INVALID_AMOUNT', 'Minimum payment amount is INR 1.00.');
      }

      const authorIds = await resolveLinkedAuthorIds(actor);
      const rawProjectId = input.projectId ? documentId(input.projectId) : '';
      const rawAgreementId = input.agreementId ? documentId(input.agreementId) : '';

      let targetProjectId = rawProjectId;
      let targetAgreementId = rawAgreementId;
      let targetAuthorId = '';
      let bookTitle = 'Book Publishing Package';
      let packageAgreedPaise = Math.max(0, Math.round(Number(input.packageAgreedPaise) || 0));

      if (rawProjectId) {
        const projSnap = await db.getDoc(`projects/${rawProjectId}`);
        if (projSnap.exists) {
          const proj = projSnap.data();
          if (!authorIds.includes(proj.authorId)) {
            throw new BackendHttpError(
              403,
              'FORBIDDEN_PROJECT',
              'You do not have access to this book.',
            );
          }
          targetAuthorId = proj.authorId;
          bookTitle = proj.title || bookTitle;
          if (!targetAgreementId && proj.financeAgreementId) {
            targetAgreementId = proj.financeAgreementId;
          }
        }
      }

      if (!targetAuthorId && rawAgreementId) {
        const [reqSnap, settingsSnap] = await Promise.all([
          db.getDoc(`publishing_requests/${rawAgreementId}`),
          db.getDoc(SETTINGS_PATH),
        ]);
        if (!reqSnap.exists) {
          throw new BackendHttpError(404, 'AGREEMENT_NOT_FOUND', 'Agreement not found.');
        }
        const reqDoc = reqSnap.data();
        const actorEmail = str(actor.email, 160).toLowerCase();
        const reqEmail = str(reqDoc.authorEmail, 160).toLowerCase();
        const ownsAgreement =
          (reqDoc.authorUid && reqDoc.authorUid === actor.uid) ||
          (reqDoc.authorId && authorIds.includes(reqDoc.authorId)) ||
          (!reqDoc.authorUid && actorEmail && actorEmail === reqEmail);

        if (!ownsAgreement) {
          throw new BackendHttpError(
            403,
            'FORBIDDEN_AGREEMENT',
            'You do not have access to this agreement.',
          );
        }
        if (!reqDoc.agreementExecuted) {
          throw new BackendHttpError(
            409,
            'AGREEMENT_NOT_SIGNED',
            'Please sign the publishing agreement first before paying.',
          );
        }

        targetProjectId = reqDoc.projectId
          ? documentId(reqDoc.projectId)
          : deriveProjectIdFromAgreement(rawAgreementId);
        targetAuthorId = reqDoc.authorId || authorIds[0] || `AUTH-${actor.uid.slice(0, 8)}`;
        bookTitle = reqDoc.bookTitle || bookTitle;

        if (!packageAgreedPaise) {
          const defGst = settingsSnap.exists
            ? settingsSnap.data()?.defaultGstMode
            : DEFAULT_SETTINGS.defaultGstMode;
          const gstMode = resolvePlanGstMode(
            reqDoc.selectedPlanSnapshot?.planId || reqDoc.selectedPlanSnapshot?.planName,
            defGst,
          );
          packageAgreedPaise = computeGrossPackagePaise(reqDoc.agreedTotalPaise, gstMode);
        }
      }

      if (!targetProjectId || !targetAuthorId) {
        throw new BackendHttpError(
          400,
          'PAYMENT_TARGET_MISSING',
          'Select a signed agreement or active book project to make a payment.',
        );
      }

      const authHeader = Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64');
      const receipt = `ast_${targetProjectId.slice(-10)}_${Date.now().toString(36)}`;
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
            projectId: targetProjectId,
            ...(targetAgreementId ? { agreementId: targetAgreementId } : {}),
            authorId: targetAuthorId,
            authorUid: actor.uid,
            bookTitle: str(bookTitle, 120),
          },
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!upstream.ok) {
        throw new BackendHttpError(
          502,
          'RAZORPAY_ORDER_FAILED',
          'Unable to initiate Razorpay order.',
        );
      }
      const order = await upstream.json();

      await db.runTransaction(async (tx) => {
        tx.set(`${ORDERS_COLLECTION}/${documentId(order.id)}`, {
          orderId: order.id,
          projectId: targetProjectId,
          ...(targetAgreementId ? { agreementId: targetAgreementId } : {}),
          authorId: targetAuthorId,
          authorUid: actor.uid,
          bookTitle,
          amountPaise,
          packageAgreedPaise,
          paymentMode: creds.mode,
          status: 'created',
          createdAt: nowIso(),
        });
      });

      return {
        keyId: creds.keyId,
        mode: creds.mode,
        orderId: order.id,
        projectId: targetProjectId,
        ...(targetAgreementId ? { agreementId: targetAgreementId } : {}),
        amountPaise,
        currency: 'INR',
        bookTitle,
      };
    },

    async verifyAuthorRazorpayPayment(actor, input = {}) {
      assertAuthenticatedHolder(actor);
      const creds = getRazorpayCreds();
      const orderId = str(input.razorpay_order_id, 100);
      const paymentId = str(input.razorpay_payment_id, 100);
      const signature = str(input.razorpay_signature, 200);

      if (!orderId || !paymentId || !signature) {
        throw new BackendHttpError(
          400,
          'MISSING_PAYMENT_PROOF',
          'Incomplete Razorpay confirmation.',
        );
      }

      const valid = verifyHmacHex(`${orderId}|${paymentId}`, creds.keySecret, signature);
      if (!valid) {
        throw new BackendHttpError(
          400,
          'INVALID_SIGNATURE',
          'Razorpay signature verification failed.',
        );
      }

      const orderSnap = await db.getDoc(`${ORDERS_COLLECTION}/${documentId(orderId)}`);
      if (!orderSnap.exists) {
        throw new BackendHttpError(404, 'ORDER_NOT_FOUND', 'Payment order not found.');
      }
      const orderDoc = orderSnap.data();

      return commitPaymentAndIssueInvoice({
        txId: `RZP-${paymentId.replace(/[^A-Za-z0-9]/g, '')}`,
        projectId: orderDoc.projectId,
        agreementId: orderDoc.agreementId,
        authorUidHint: orderDoc.authorUid || actor.uid,
        amountPaise: orderDoc.amountPaise,
        packageAgreedPaise: orderDoc.packageAgreedPaise || undefined,
        method: 'razorpay_online',
        paymentMode: orderDoc.paymentMode || creds.mode,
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
      if (
        (event?.event === 'payment.captured' || event?.event === 'order.paid') &&
        entity?.order_id &&
        entity?.id
      ) {
        const orderSnap = await db.getDoc(`${ORDERS_COLLECTION}/${documentId(entity.order_id)}`);
        if (orderSnap.exists) {
          const orderDoc = orderSnap.data();
          await commitPaymentAndIssueInvoice({
            txId: `RZP-${String(entity.id).replace(/[^A-Za-z0-9]/g, '')}`,
            projectId: orderDoc.projectId,
            agreementId: orderDoc.agreementId,
            authorUidHint: orderDoc.authorUid,
            amountPaise: Number(entity.amount) || orderDoc.amountPaise,
            packageAgreedPaise: orderDoc.packageAgreedPaise || undefined,
            method: 'razorpay_online',
            paymentMode: orderDoc.paymentMode || creds.mode,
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
