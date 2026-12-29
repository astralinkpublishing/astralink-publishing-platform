import {
  collection,
  doc,
  getDoc,
  getDocsFromServer,
  runTransaction,
  getDocFromServer,
  limit,
  query,
  startAfter,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import type { DocumentData, UpdateData } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { createDemoCrm } from '../features/authors/crmModel';
import type { Author, CrmState, Lead } from '../features/authors/crmModel';
import { createDemoProjects } from '../features/projects/projectModel';
import type { Project, ProjectState } from '../features/projects/projectModel';
import {
  DEFAULT_AGREEMENT_SETTINGS,
  createStarterDemoAgreements,
} from '../features/agreements/agreementModel';
import type {
  AgreementState,
  DemoAgreement,
  PublisherAgreementSettings,
} from '../features/agreements/agreementModel';
import { createDemoBilling } from '../features/billing/ledgerModel';
import type { BillingState, Entry, Invoice } from '../features/billing/ledgerModel';
import type { DocumentState, Proforma, Quote } from '../features/billing/documentModel';
import { createProductMaster } from '../features/billing/productMaster';
import type { ProductMasterState, ProductPreset } from '../features/billing/productMaster';
import { createPublisherProfile } from '../features/billing/publisherProfile';
import type { PublisherProfileState } from '../features/billing/publisherProfile';
import type { Expense, ExpensePayment, ExpenseState, Vendor } from '../features/billing/expenseModel';
import type { Catalogue, Included, OpsState, PrintRun, Shipment } from '../features/books/distributionModel';
import { createDemoRoyalties } from '../features/royalties/royaltyModel';
import type { RoyaltyState, Settlement, Statement } from '../features/royalties/royaltyModel';
import { createDemoSupport } from '../features/support/supportModel';
import type { SupportState, Ticket } from '../features/support/supportModel';

const COLLECTION_LIMIT = 200;

export interface WorkspaceSnapshot {
  crm: CrmState;
  projects: ProjectState;
  agreements: AgreementState;
  billing: BillingState;
  billingDocuments: DocumentState;
  productMaster: ProductMasterState;
  publisherProfile: PublisherProfileState;
  expenses: ExpenseState;
  ops: OpsState;
  royalties: RoyaltyState;
  support: SupportState;
  seeded: boolean;
  isEmpty: boolean;
  knownIds: Record<string, Set<string>>;
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val !== undefined) {
        out[key] = stripUndefined(val);
      }
    }
    return out as T;
  }
  return value;
}

function clampString(value: unknown, maxLen: number): string {
  const s = typeof value === 'string' ? value : '';
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function clampArray<T>(value: T[] | undefined, maxLen: number): T[] {
  if (!Array.isArray(value)) return [];
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

function normalizeOptionalEmail(value?: string): string {
  if (!value) return '';
  return clampString(value.trim().toLowerCase(), 254);
}

function serializeAuthor(a: Author): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: clampString(a.id, 64),
    name: clampString(a.name, 100),
    title: clampString(a.title, 160),
    status: a.status,
    portalEmail: normalizeOptionalEmail(a.portalEmail),
    penName: clampString(a.penName, 100),
    mobileNumber: clampString(a.mobileNumber, 30),
    whatsappNumber: clampString(a.whatsappNumber, 30),
    plan: clampString(a.plan, 60),
    photo: clampString(a.photo, 120000),
    role: clampString(a.role, 100),
    category: clampString(a.category, 60),
    location: clampString(a.location, 100),
    featuredBookTitle: clampString(a.featuredBookTitle, 160),
    bio: clampString(a.bio, 1500),
    testimonial: clampString(a.testimonial, 1000),
    showOnOurAuthors: Boolean(a.showOnOurAuthors),
    displayOrder:
      typeof a.displayOrder === 'number' && Number.isFinite(a.displayOrder)
        ? Math.max(1, Math.min(9999, Math.round(a.displayOrder)))
        : 9999,
    payoutInfo: clampString(a.payoutInfo, 300),
    bankDetails: a.bankDetails ? stripUndefined(a.bankDetails) : null,
  };
  if (a.address) base.address = clampString(a.address, 400);
  if (a.addressLine) base.addressLine = clampString(a.addressLine, 240);
  if (a.city) base.city = clampString(a.city, 80);
  if (a.district) base.district = clampString(a.district, 80);
  if (a.state) base.state = clampString(a.state, 80);
  if (a.pinCode) base.pinCode = clampString(a.pinCode, 10);
  if (a.panNumber) base.panNumber = clampString(a.panNumber, 16);
  if (a.socialLinks && Object.keys(a.socialLinks).length > 0) {
    base.socialLinks = stripUndefined(a.socialLinks);
  }
  if (a.sourceLeadId) {
    base.sourceLeadId = clampString(a.sourceLeadId, 64);
  }
  return base;
}

function serializeLead(l: Lead): Record<string, unknown> {
  return {
    id: clampString(l.id, 64),
    name: clampString(l.name, 100),
    title: clampString(l.title, 160),
    stage: l.stage,
    followUp: clampString(l.followUp, 10),
    authorId: l.authorId ? clampString(l.authorId, 64) : null,
    events: clampArray(l.events, 100),
  };
}

function serializeProject(p: Project, authorEmails?: Record<string, string>): Record<string, unknown> {
  const email = normalizeOptionalEmail(authorEmails?.[p.authorId] ?? p.authorEmail);
  const out: Record<string, unknown> = {
    id: clampString(p.id, 64),
    authorId: clampString(p.authorId, 64),
    bookId: clampString(p.bookId, 64),
    title: clampString(p.title, 160),
    plan: {
      name: p.plan.name,
      capturedAt: clampString(p.plan.capturedAt, 40),
      source: p.plan.source,
    },
    target: clampString(p.target, 10),
    stage: p.stage,
    state: p.state,
    publishedDemo: Boolean(p.publishedDemo),
    versions: clampArray(p.versions, 100),
    finalManuscriptId: p.finalManuscriptId ? clampString(p.finalManuscriptId, 64) : null,
    tasks: clampArray(p.tasks, 100),
    editions: clampArray(p.editions, 50),
    proofs: clampArray(p.proofs, 100),
    events: clampArray(p.events, 200),
  };
  if (email) {
    out.authorEmail = email;
  }
  return out;
}

function serializeAgreement(a: DemoAgreement, authorEmails?: Record<string, string>): Record<string, unknown> {
  const email = normalizeOptionalEmail(authorEmails?.[a.authorId] ?? a.authorEmail);
  const snapshot: Record<string, unknown> = {
    title: clampString(a.snapshot.title, 160),
    plan: clampString(a.snapshot.plan, 40),
    scope: clampString(a.snapshot.scope, 1500),
    revision: a.snapshot.revision,
    capturedAt: clampString(a.snapshot.capturedAt, 40),
  };
  if (a.snapshot.terms) {
    snapshot.terms = stripUndefined({
      templateName: clampString(a.snapshot.terms.templateName, 100),
      royaltyPrintPct: a.snapshot.terms.royaltyPrintPct,
      royaltyEbookPct: a.snapshot.terms.royaltyEbookPct,
      authorCopiesIncluded: a.snapshot.terms.authorCopiesIncluded,
      rightsType: a.snapshot.terms.rightsType,
      territory: clampString(a.snapshot.terms.territory, 100),
      termYears: a.snapshot.terms.termYears,
      deliverables: clampArray(a.snapshot.terms.deliverables, 20).map((d) => clampString(d, 160)),
      specialClauses: clampString(a.snapshot.terms.specialClauses, 1500),
    });
  }
  const out: Record<string, unknown> = {
    id: clampString(a.id, 64),
    projectId: clampString(a.projectId, 64),
    authorId: clampString(a.authorId, 64),
    bookId: clampString(a.bookId, 64),
    snapshot,
    status: a.status,
    invitation: a.invitation ? stripUndefined(a.invitation) : null,
    execution: a.execution ? stripUndefined(a.execution) : null,
    events: clampArray(a.events, 100).map((e) => stripUndefined(e)),
    termsSections: clampArray(a.termsSections, 30).map((c) => ({
      id: clampString(c.id, 40),
      heading: clampString(c.heading, 160),
      body: clampString(c.body, 1600),
    })),
    allowAuthorPlanSelection: Boolean(a.allowAuthorPlanSelection),
    planPrice: clampString(a.planPrice, 60),
    royaltyRateLabel: clampString(a.royaltyRateLabel, 60),
    paymentScheduleNote: clampString(a.paymentScheduleNote, 300),
    authorDetails: a.authorDetails ? stripUndefined(a.authorDetails) : null,
    authorSuggestedPoints: clampString(a.authorSuggestedPoints, 1500),
    approvedAddendumPoints: clampString(a.approvedAddendumPoints, 2000),
    adminReviewNotes: clampString(a.adminReviewNotes, 1000),
    linkDeactivated: Boolean(a.linkDeactivated),
    linkDeactivatedAt: clampString(a.linkDeactivatedAt, 40),
    linkReactivatedAt: clampString(a.linkReactivatedAt, 40),
    editAudit: a.editAudit ? stripUndefined(a.editAudit) : null,
  };
  if (email) {
    out.authorEmail = email;
  }
  return out;
}

function serializeInvoice(i: Invoice): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: clampString(i.id, 64),
    category: i.category,
    authorId: clampString(i.authorId, 64),
    projectId: clampString(i.projectId, 64),
    bookId: clampString(i.bookId, 64),
    title: clampString(i.title, 160),
    description: clampString(i.description, 160),
    amount: i.amount,
    issuedAt: clampString(i.issuedAt, 40),
    dueDate: clampString(i.dueDate, 10),
  };
  if (i.sourceQuoteId) base.sourceQuoteId = clampString(i.sourceQuoteId, 64);
  if (i.copyOrder) base.copyOrder = stripUndefined(i.copyOrder);
  if (i.commercial) base.commercial = stripUndefined(i.commercial);
  return base;
}

function serializeLedgerEntry(e: Entry): Record<string, unknown> {
  return {
    id: clampString(e.id, 64),
    invoiceId: clampString(e.invoiceId, 64),
    kind: e.kind,
    amount: e.amount,
    at: clampString(e.at, 40),
    reference: clampString(e.reference, 120),
    reason: clampString(e.reason, 250),
    sourceEntryId: e.sourceEntryId ? clampString(e.sourceEntryId, 64) : null,
  };
}

function serializeQuote(q: Quote): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: clampString(q.id, 64),
    projectId: clampString(q.projectId, 64),
    authorId: clampString(q.authorId, 64),
    bookTitle: clampString(q.bookTitle, 160),
    description: clampString(q.description, 160),
    amount: q.amount,
    recordedAt: clampString(q.createdAt, 40),
    status: q.status,
  };
  if (q.decisionAt) base.decisionAt = clampString(q.decisionAt, 40);
  if (q.commercial) base.commercial = stripUndefined(q.commercial);
  return base;
}

function serializeProforma(p: Proforma): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: clampString(p.id, 64),
    quoteId: p.quoteId ? clampString(p.quoteId, 64) : null,
    projectId: clampString(p.projectId, 64),
    authorId: clampString(p.authorId, 64),
    bookTitle: clampString(p.bookTitle, 160),
    description: clampString(p.description, 160),
    amount: p.amount,
    recordedAt: clampString(p.createdAt, 40),
  };
  if (p.commercial) base.commercial = stripUndefined(p.commercial);
  return base;
}

function serializeProduct(p: ProductPreset): Record<string, unknown> {
  return {
    code: clampString(p.code, 40),
    name: clampString(p.name, 80),
    description: clampString(p.description, 160),
    offerPaise: p.offerPaise,
    mrpPaise: p.mrpPaise,
    classification: clampString(p.classification, 8),
    legacyRateBps: p.legacyRateBps,
    active: Boolean(p.active),
    source: p.source,
    revision: p.revision,
  };
}

function serializeVendor(v: Vendor): Record<string, unknown> {
  return {
    id: clampString(v.id, 64),
    name: clampString(v.name, 100),
  };
}

function serializeExpense(e: Expense): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: clampString(e.id, 64),
    vendorId: clampString(e.vendorId, 64),
    projectId: e.projectId ? clampString(e.projectId, 64) : null,
    category: e.category,
    reference: clampString(e.reference, 100),
    description: clampString(e.description, 160),
    amount: e.amount,
    date: clampString(e.date, 10),
    recordedAt: clampString(e.createdAt, 40),
  };
  if (e.voidedAt) base.voidedAt = clampString(e.voidedAt, 40);
  if (e.voidReason) base.voidReason = clampString(e.voidReason, 250);
  return base;
}

function serializeExpensePayment(p: ExpensePayment): Record<string, unknown> {
  return {
    id: clampString(p.id, 64),
    expenseId: clampString(p.expenseId, 64),
    amount: p.amount,
    reference: clampString(p.reference, 100),
    at: clampString(p.at, 40),
  };
}

function serializePrintRun(r: PrintRun): Record<string, unknown> {
  return {
    id: clampString(r.id, 64),
    projectId: clampString(r.projectId, 64),
    editionId: clampString(r.editionId, 64),
    quantity: r.quantity,
    state: r.state,
    evidence: clampString(r.evidence, 200),
    at: clampString(r.at, 40),
  };
}

function serializeIncluded(inc: Included, projectAuthorEmails?: Record<string, string>): Record<string, unknown> {
  const email = normalizeOptionalEmail(projectAuthorEmails?.[inc.projectId]);
  const out: Record<string, unknown> = {
    id: clampString(inc.id, 64),
    projectId: clampString(inc.projectId, 64),
    editionId: clampString(inc.editionId, 64),
    quantity: inc.quantity,
    reviewRef: clampString(inc.reviewRef, 120),
  };
  if (email) out.authorEmail = email;
  return out;
}

function serializeShipment(s: Shipment, projectAuthorEmails?: Record<string, string>): Record<string, unknown> {
  const email = normalizeOptionalEmail(projectAuthorEmails?.[s.projectId]);
  const out: Record<string, unknown> = {
    id: clampString(s.id, 64),
    orderId: clampString(s.orderId, 64),
    projectId: clampString(s.projectId, 64),
    editionId: clampString(s.editionId, 64),
    quantity: s.quantity,
    runId: clampString(s.runId, 64),
    tracking: clampString(s.tracking, 100),
    courier: clampString(s.courier, 80),
    state: s.state,
    at: clampString(s.at, 40),
  };
  if (email) out.authorEmail = email;
  return out;
}

function serializeCatalogue(c: Catalogue): Record<string, unknown> {
  return {
    projectId: clampString(c.projectId, 64),
    editionId: clampString(c.editionId, 64),
    title: clampString(c.title, 160),
    authorName: clampString(c.authorName, 100),
    format: c.format,
    language: clampString(c.language, 60),
    description: clampString(c.description, 1000),
    purchaseUrl: clampString(c.purchaseUrl, 500),
    evidence: clampString(c.evidence, 200),
    state: c.state,
    at: clampString(c.at, 40),
  };
}

function serializeRoyaltyStatement(r: Statement, authorEmails?: Record<string, string>): Record<string, unknown> {
  const email = normalizeOptionalEmail(authorEmails?.[r.authorId]);
  const out: Record<string, unknown> = {
    id: clampString(r.id, 64),
    projectId: clampString(r.projectId, 64),
    authorId: clampString(r.authorId, 64),
    bookId: clampString(r.bookId, 64),
    editionId: clampString(r.editionId, 64),
    title: clampString(r.title, 160),
    format: r.format,
    period: clampString(r.period, 7),
    channel: r.channel,
    reportRef: clampString(r.reportRef, 120),
    units: r.units,
    netRate: r.netRate,
    amount: r.amount,
    plan: clampString(r.plan, 60),
    at: clampString(r.at, 40),
    status: r.status,
    paperbackQty: r.paperbackQty ?? 0,
    paperbackRate: r.paperbackRate ?? 0,
    ebookQty: r.ebookQty ?? 0,
    ebookRate: r.ebookRate ?? 0,
    royaltyRateLabel: clampString(r.royaltyRateLabel, 60),
    utrReference: clampString(r.utrReference, 120),
    notes: clampString(r.notes, 500),
  };
  if (email) out.authorEmail = email;
  return out;
}

function serializeSupportTicket(t: Ticket, authorEmails?: Record<string, string>): Record<string, unknown> {
  const email = normalizeOptionalEmail(authorEmails?.[t.authorId]);
  const out: Record<string, unknown> = {
    id: clampString(t.id, 64),
    authorId: clampString(t.authorId, 64),
    projectId: t.projectId ? clampString(t.projectId, 64) : null,
    subject: clampString(t.subject, 180),
    category: t.category,
    priority: t.priority,
    state: t.state,
    source: t.source,
    ticketCreatedAt: clampString(t.createdAt, 40),
    ticketUpdatedAt: clampString(t.updatedAt, 40),
    revision: t.revision,
    messages: clampArray(t.messages, 200),
    events: clampArray(t.events, 200),
  };
  if (email) out.authorEmail = email;
  return out;
}

function stripAudit(data: DocumentData): Record<string, unknown> {
  const rest = { ...data };
  delete rest.createdAt;
  delete rest.updatedAt;
  delete rest.updatedByUid;
  return rest;
}

async function fetchCollection(path: string): Promise<{ id: string; data: DocumentData }[]> {
  try {
    const ref = collection(db, path);
    const rows: {id:string;data:DocumentData}[] = [];
    let page = await getDocsFromServer(query(ref, limit(COLLECTION_LIMIT)));
    for (;;) {
      rows.push(...page.docs.map(d=>({id:d.id,data:d.data()})));
      if (page.size < COLLECTION_LIMIT) return rows;
      if (rows.length >= 10000) throw Error('Workspace exceeds the supported read size.');
      page = await getDocsFromServer(query(ref, startAfter(page.docs[page.size-1]), limit(COLLECTION_LIMIT)));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadWorkspaceFromFirestore(): Promise<WorkspaceSnapshot> {
  const [
    authorDocs,
    leadDocs,
    projectDocs,
    agreementDocs,
    invoiceDocs,
    ledgerDocs,
    quoteDocs,
    proformaDocs,
    productDocs,
    vendorDocs,
    expenseDocs,
    expensePaymentDocs,
    printRunDocs,
    includedDocs,
    shipmentDocs,
    catalogueDocs,
    royaltyStatementDocs,
    royaltySettlementDocs,
    supportDocs,
  ] = await Promise.all([
    fetchCollection('authors'),
    fetchCollection('leads'),
    fetchCollection('projects'),
    fetchCollection('agreements'),
    fetchCollection('invoices'),
    fetchCollection('ledger_entries'),
    fetchCollection('billing_quotes'),
    fetchCollection('billing_proformas'),
    fetchCollection('products'),
    fetchCollection('vendors'),
    fetchCollection('expenses'),
    fetchCollection('expense_payments'),
    fetchCollection('print_runs'),
    fetchCollection('included_entitlements'),
    fetchCollection('shipments'),
    fetchCollection('catalogue_entries'),
    fetchCollection('royalty_statements'),
    fetchCollection('royalty_settlements'),
    fetchCollection('support_tickets'),
  ]);

  let publisherProfile = createPublisherProfile();
  const knownIds: Record<string, Set<string>> = {
    authors: new Set(authorDocs.map((d) => d.id)),
    leads: new Set(leadDocs.map((d) => d.id)),
    projects: new Set(projectDocs.map((d) => d.id)),
    agreements: new Set(agreementDocs.map((d) => d.id)),
    invoices: new Set(invoiceDocs.map((d) => d.id)),
    ledger_entries: new Set(ledgerDocs.map((d) => d.id)),
    billing_quotes: new Set(quoteDocs.map((d) => d.id)),
    billing_proformas: new Set(proformaDocs.map((d) => d.id)),
    products: new Set(productDocs.map((d) => d.id)),
    vendors: new Set(vendorDocs.map((d) => d.id)),
    expenses: new Set(expenseDocs.map((d) => d.id)),
    expense_payments: new Set(expensePaymentDocs.map((d) => d.id)),
    print_runs: new Set(printRunDocs.map((d) => d.id)),
    included_entitlements: new Set(includedDocs.map((d) => d.id)),
    shipments: new Set(shipmentDocs.map((d) => d.id)),
    catalogue_entries: new Set(catalogueDocs.map((d) => d.id)),
    royalty_statements: new Set(royaltyStatementDocs.map((d) => d.id)),
    royalty_settlements: new Set(royaltySettlementDocs.map((d) => d.id)),
    support_tickets: new Set(supportDocs.map((d) => d.id)),
    publisher_profiles: new Set(),
  };

  try {
    const profileSnap = await getDoc(doc(db, 'publisher_profiles', 'current'));
    if (profileSnap.exists()) {
      const pData = stripAudit(profileSnap.data());
      publisherProfile = {
        current: pData.current as PublisherProfileState['current'],
        history: (pData.history as PublisherProfileState['history']) ?? [],
      };
      knownIds.publisher_profiles.add('current');
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'publisher_profiles/current');
  }

  let seeded = false;
  try {
    const seedSnap = await getDoc(doc(db, 'workspace_settings', 'seed_status'));
    if (seedSnap.exists() && seedSnap.data().seeded === true) {
      seeded = true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'workspace_settings/seed_status');
  }

  const authors = authorDocs.map((d) => stripAudit(d.data) as unknown as Author);
  const leads = leadDocs.map((d) => stripAudit(d.data) as unknown as Lead);
  const projects = projectDocs.map((d) => stripAudit(d.data) as unknown as Project);
  const agreements = agreementDocs.map((d) => stripAudit(d.data) as unknown as DemoAgreement);
  const invoices = invoiceDocs.map((d) => stripAudit(d.data) as unknown as Invoice);
  const entries = ledgerDocs.map((d) => stripAudit(d.data) as unknown as Entry);

  const quotes = quoteDocs.map((d) => {
    const raw = stripAudit(d.data);
    const { recordedAt, ...rest } = raw;
    return { ...rest, createdAt: String(recordedAt ?? '') } as unknown as Quote;
  });

  const proformas = proformaDocs.map((d) => {
    const raw = stripAudit(d.data);
    const { recordedAt, ...rest } = raw;
    return { ...rest, createdAt: String(recordedAt ?? '') } as unknown as Proforma;
  });

  const defaultProducts = createProductMaster();
  const persistedByCode = new Map<string, ProductPreset>();
  for (const d of productDocs) {
    const prod = stripAudit(d.data) as unknown as ProductPreset;
    persistedByCode.set(prod.code, prod);
  }
  const mergedProducts: ProductPreset[] = defaultProducts.products.map(
    (preset) => persistedByCode.get(preset.code) ?? preset,
  );
  for (const [code, prod] of persistedByCode.entries()) {
    if (!mergedProducts.some((p) => p.code === code)) {
      mergedProducts.push(prod);
    }
  }

  const vendors = vendorDocs.map((d) => stripAudit(d.data) as unknown as Vendor);
  const expenses = expenseDocs.map((d) => {
    const raw = stripAudit(d.data);
    const { recordedAt, ...rest } = raw;
    return { ...rest, createdAt: String(recordedAt ?? '') } as unknown as Expense;
  });
  const payments = expensePaymentDocs.map((d) => stripAudit(d.data) as unknown as ExpensePayment);

  const runs = printRunDocs.map((d) => stripAudit(d.data) as unknown as PrintRun);
  const included = includedDocs.map((d) => stripAudit(d.data) as unknown as Included);
  const shipments = shipmentDocs.map((d) => stripAudit(d.data) as unknown as Shipment);
  const catalogue = catalogueDocs.map((d) => stripAudit(d.data) as unknown as Catalogue);

  const statements = royaltyStatementDocs.map(d => ({
    ...stripAudit(d.data), publishedToAuthor:d.data.publishedToAuthor===true,
  } as unknown as Statement));
  const events = royaltySettlementDocs.map((d) => stripAudit(d.data) as unknown as Settlement);

  const support = supportDocs.map((d) => {
    const raw = stripAudit(d.data);
    const { ticketCreatedAt, ticketUpdatedAt, ...rest } = raw;
    return {
      ...rest,
      createdAt: String(ticketCreatedAt ?? ''),
      updatedAt: String(ticketUpdatedAt ?? ''),
    } as unknown as Ticket;
  });

  const isEmpty =
    authors.length === 0 &&
    leads.length === 0 &&
    projects.length === 0 &&
    invoices.length === 0 &&
    vendors.length === 0 &&
    support.length === 0;

  return {
    crm: { leads, authors },
    projects,
    agreements,
    billing: { invoices, entries },
    billingDocuments: { quotes, proformas },
    productMaster: { products: mergedProducts, history: [] },
    publisherProfile,
    expenses: { vendors, expenses, payments },
    ops: { runs, included, shipments, catalogue },
    royalties: { statements, events },
    support,
    seeded,
    isEmpty,
    knownIds,
  };
}

function diffAndQueueCollection<T>(
  batch: ReturnType<typeof writeBatch>,
  collectionName: string,
  prevItems: T[],
  nextItems: T[],
  getId: (item: T) => string,
  serialize: (item: T) => Record<string, unknown>,
  updatableKeys: string[],
  knownIds: Record<string, Set<string>>,
  uid: string,
  pendingAdded: Array<[string, string]>,
): number {
  const prevMap = new Map(prevItems.map((item) => [getId(item), item]));
  const known = knownIds[collectionName] ?? (knownIds[collectionName] = new Set());
  let writeCount = 0;

  for (const item of nextItems) {
    const id = getId(item);
    const prev = prevMap.get(id);
    const nextSerialized = serialize(item);

    if (!known.has(id)) {
      batch.set(doc(db, collectionName, id), {
        ...nextSerialized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedByUid: uid,
      });
      pendingAdded.push([collectionName, id]);
      writeCount++;
      continue;
    }

    // An editor may have opened this row before another admin saved unrelated fields.
    // Keep the existing allowlist and never replay unchanged values from a stale snapshot.
    const previous = prev ? serialize(prev) : undefined;
    const changedKeys = updatableKeys.filter(key => key in nextSerialized &&
      (!previous || JSON.stringify(previous[key]) !== JSON.stringify(nextSerialized[key])));
    if (!changedKeys.length) continue;

    const patch: UpdateData<DocumentData> = {
      updatedAt: serverTimestamp(),
      updatedByUid: uid,
    };
    for (const key of changedKeys) {
      patch[key] = nextSerialized[key] as UpdateData<DocumentData>[string];
    }
    batch.update(doc(db, collectionName, id), patch);
    writeCount++;
  }

  return writeCount;
}

function markPendingAdded(knownIds: Record<string, Set<string>>, pendingAdded: Array<[string, string]>) {
  for (const [col, id] of pendingAdded) {
    const set = knownIds[col] ?? (knownIds[col] = new Set());
    set.add(id);
  }
}

export async function syncCrm(prev: CrmState, next: CrmState, knownIds: Record<string, Set<string>>, uid: string) {
  const batch = writeBatch(db);
  const pendingAdded: Array<[string, string]> = [];
  let writes = 0;
  writes += diffAndQueueCollection(
    batch,
    'authors',
    prev.authors,
    next.authors,
    (a) => a.id,
    serializeAuthor,
    [
      'name',
      'title',
      'status',
      'portalEmail',
      'penName',
      'mobileNumber',
      'whatsappNumber',
      'address',
      'addressLine',
      'city',
      'district',
      'state',
      'pinCode',
      'panNumber',
      'socialLinks',
      'plan',
      'photo',
      'role',
      'category',
      'location',
      'featuredBookTitle',
      'bio',
      'testimonial',
      'showOnOurAuthors',
      'displayOrder',
      'payoutInfo',
      'bankDetails',
    ],
    knownIds,
    uid,
    pendingAdded,
  );
  writes += diffAndQueueCollection(
    batch,
    'leads',
    prev.leads,
    next.leads,
    (l) => l.id,
    serializeLead,
    ['stage', 'followUp', 'authorId', 'events'],
    knownIds,
    uid,
    pendingAdded,
  );
  if (writes === 0) return;
  try {
    await batch.commit();
    markPendingAdded(knownIds, pendingAdded);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'authors,leads');
  }
}

export async function syncProjects(
  prev: ProjectState,
  next: ProjectState,
  knownIds: Record<string, Set<string>>,
  uid: string,
  authorEmails?: Record<string, string>,
) {
  const batch = writeBatch(db);
  const pendingAdded: Array<[string, string]> = [];
  const writes = diffAndQueueCollection(
    batch,
    'projects',
    prev,
    next,
    (p) => p.id,
    (p) => serializeProject(p, authorEmails),
    ['authorEmail', 'stage', 'state', 'publishedDemo', 'target', 'versions', 'finalManuscriptId', 'tasks', 'editions', 'proofs', 'events'],
    knownIds,
    uid,
    pendingAdded,
  );
  if (writes === 0) return;
  try {
    await batch.commit();
    markPendingAdded(knownIds, pendingAdded);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'projects');
  }
}

export async function syncAgreements(
  prev: AgreementState,
  next: AgreementState,
  knownIds: Record<string, Set<string>>,
  uid: string,
  authorEmails?: Record<string, string>,
) {
  const batch = writeBatch(db);
  const pendingAdded: Array<[string, string]> = [];
  const writes = diffAndQueueCollection(
    batch,
    'agreements',
    prev,
    next,
    (a) => a.id,
    (a) => serializeAgreement(a, authorEmails),
    [
      'authorEmail',
      'snapshot',
      'status',
      'invitation',
      'execution',
      'events',
      'termsSections',
      'allowAuthorPlanSelection',
      'planPrice',
      'royaltyRateLabel',
      'paymentScheduleNote',
      'authorDetails',
      'authorSuggestedPoints',
      'approvedAddendumPoints',
      'adminReviewNotes',
      'linkDeactivated',
      'linkDeactivatedAt',
      'linkReactivatedAt',
      'editAudit',
    ],
    knownIds,
    uid,
    pendingAdded,
  );
  if (writes === 0) return;
  try {
    await batch.commit();
    markPendingAdded(knownIds, pendingAdded);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'agreements');
  }
}

export async function syncAgreementSettings(
  next: PublisherAgreementSettings,
  knownIds: Record<string, Set<string>>,
  uid: string,
  previous?: PublisherAgreementSettings,
) {
  const known = knownIds.agreement_settings ?? (knownIds.agreement_settings = new Set());
  const isNew = !known.has('default');
  const batch = writeBatch(db);
  const payload = {
    // Existing unversioned templates are v1. Store the version from the first revision onward.
    ...((next.defaultTermsVersion ?? 1) > 1 ? {defaultTermsVersion: next.defaultTermsVersion} : {}),
    publisherName: clampString(next.publisherName, 120),
    ...(next.publisherLogoDataUrl !== undefined ? {publisherLogoDataUrl: clampString(next.publisherLogoDataUrl,150000)} : {}),
    ...(next.registrationNumber !== undefined ? {registrationNumber: clampString(next.registrationNumber,60)} : {}),
    ...(next.annexureRawText !== undefined ? {annexureRawText: clampString(next.annexureRawText,45000)} : {}),
    ...(typeof next.nextAuthorSequence === 'number' && Number.isFinite(next.nextAuthorSequence) ? {nextAuthorSequence: Math.max(1, Math.min(999999, Math.round(next.nextAuthorSequence)))} : {}),
    ...(next.registeredAddress !== undefined ? {registeredAddress: clampString(next.registeredAddress,300)} : {}),
    ...(next.gstin !== undefined ? {gstin: clampString(next.gstin,20)} : {}),
    ...(next.publisherEmail !== undefined ? {publisherEmail: clampString(next.publisherEmail,120)} : {}),
    ...(next.publisherPhone !== undefined ? {publisherPhone: clampString(next.publisherPhone,40)} : {}),
    ...(next.publisherWebsite !== undefined ? {publisherWebsite: clampString(next.publisherWebsite,120)} : {}),
    ...(next.jurisdiction !== undefined ? {jurisdiction: clampString(next.jurisdiction,120)} : {}),
    ...(next.publisherContact !== undefined ? {publisherContact: clampString(next.publisherContact,120)} : {}),
    publisherTagline: clampString(next.publisherTagline, 200),
    signatoryName: clampString(next.signatoryName, 120),
    signatoryDesignation: clampString(next.signatoryDesignation, 140),
    adminSignatureDataUrl: clampString(next.adminSignatureDataUrl, 120000),
    defaultTermsSections: clampArray(next.defaultTermsSections, 30).map((c) => ({
      id: clampString(c.id, 40),
      heading: clampString(c.heading, 160),
      body: clampString(c.body, 1600),
    })),
  };
  if (isNew) {
    batch.set(doc(db, 'agreement_settings', 'default'), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: uid,
    });
  } else {
    // Editing a signature must not revert a newer template, or vice versa.
    const patch = { ...payload } as Partial<typeof payload>;
    if (previous) {
      for (const key of Object.keys(payload) as (keyof typeof payload)[]) {
        if (JSON.stringify(previous[key]) === JSON.stringify(payload[key])) delete patch[key];
      }
      if (!Object.keys(patch).length) return;
    }
    batch.update(doc(db, 'agreement_settings', 'default'), {
      ...patch,
      updatedAt: serverTimestamp(),
      updatedByUid: uid,
    });
  }
  try {
    await batch.commit();
    if (isNew) known.add('default');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'agreement_settings/default');
  }
}

export async function syncBilling(prev: BillingState, next: BillingState, knownIds: Record<string, Set<string>>, uid: string) {
  const batch = writeBatch(db);
  const pendingAdded: Array<[string, string]> = [];
  let writes = 0;
  writes += diffAndQueueCollection(
    batch,
    'invoices',
    prev.invoices,
    next.invoices,
    (i) => i.id,
    serializeInvoice,
    ['description', 'dueDate', 'commercial'],
    knownIds,
    uid,
    pendingAdded,
  );
  writes += diffAndQueueCollection(
    batch,
    'ledger_entries',
    prev.entries,
    next.entries,
    (e) => e.id,
    serializeLedgerEntry,
    [],
    knownIds,
    uid,
    pendingAdded,
  );
  if (writes === 0) return;
  try {
    await batch.commit();
    markPendingAdded(knownIds, pendingAdded);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'invoices,ledger_entries');
  }
}

export async function syncBillingDocuments(prev: DocumentState, next: DocumentState, knownIds: Record<string, Set<string>>, uid: string) {
  const batch = writeBatch(db);
  const pendingAdded: Array<[string, string]> = [];
  let writes = 0;
  writes += diffAndQueueCollection(
    batch,
    'billing_quotes',
    prev.quotes,
    next.quotes,
    (q) => q.id,
    serializeQuote,
    ['status', 'decisionAt'],
    knownIds,
    uid,
    pendingAdded,
  );
  writes += diffAndQueueCollection(
    batch,
    'billing_proformas',
    prev.proformas,
    next.proformas,
    (p) => p.id,
    serializeProforma,
    [],
    knownIds,
    uid,
    pendingAdded,
  );
  if (writes === 0) return;
  try {
    await batch.commit();
    markPendingAdded(knownIds, pendingAdded);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'billing_quotes,billing_proformas');
  }
}

export async function syncProductMaster(prev: ProductMasterState, next: ProductMasterState, knownIds: Record<string, Set<string>>, uid: string) {
  const batch = writeBatch(db);
  const pendingAdded: Array<[string, string]> = [];
  const prevByCode = new Map(prev.products.map((p) => [p.code, p]));
  const changedOnly = next.products.filter((p) => {
    const old = prevByCode.get(p.code);
    return !old || JSON.stringify(old) !== JSON.stringify(p);
  });
  const writes = diffAndQueueCollection(
    batch,
    'products',
    prev.products,
    changedOnly,
    (p) => p.code,
    serializeProduct,
    ['name', 'description', 'offerPaise', 'mrpPaise', 'classification', 'legacyRateBps', 'active', 'source', 'revision'],
    knownIds,
    uid,
    pendingAdded,
  );
  if (writes === 0) return;
  try {
    await batch.commit();
    markPendingAdded(knownIds, pendingAdded);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'products');
  }
}

export async function syncPublisherProfile(
  prev: PublisherProfileState,
  next: PublisherProfileState,
  knownIds: Record<string, Set<string>>,
  uid: string,
) {
  if (JSON.stringify(prev) === JSON.stringify(next)) return;
  const known = knownIds.publisher_profiles ?? (knownIds.publisher_profiles = new Set());
  const isNew = !known.has('current');
  const batch = writeBatch(db);
  const payload = {
    current: stripUndefined(next.current),
    history: clampArray(next.history, 100),
  };
  if (isNew) {
    batch.set(doc(db, 'publisher_profiles', 'current'), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: uid,
    });
  } else {
    batch.update(doc(db, 'publisher_profiles', 'current'), {
      ...payload,
      updatedAt: serverTimestamp(),
      updatedByUid: uid,
    });
  }
  try {
    await batch.commit();
    if (isNew) known.add('current');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'publisher_profiles/current');
  }
}

export async function syncExpenses(prev: ExpenseState, next: ExpenseState, knownIds: Record<string, Set<string>>, uid: string) {
  const batch = writeBatch(db);
  const pendingAdded: Array<[string, string]> = [];
  let writes = 0;
  writes += diffAndQueueCollection(batch, 'vendors', prev.vendors, next.vendors, (v) => v.id, serializeVendor, ['name'], knownIds, uid, pendingAdded);
  writes += diffAndQueueCollection(
    batch,
    'expenses',
    prev.expenses,
    next.expenses,
    (e) => e.id,
    serializeExpense,
    ['voidedAt', 'voidReason'],
    knownIds,
    uid,
    pendingAdded,
  );
  writes += diffAndQueueCollection(
    batch,
    'expense_payments',
    prev.payments,
    next.payments,
    (p) => p.id,
    serializeExpensePayment,
    [],
    knownIds,
    uid,
    pendingAdded,
  );
  if (writes === 0) return;
  try {
    await batch.commit();
    markPendingAdded(knownIds, pendingAdded);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'vendors,expenses,expense_payments');
  }
}

export async function syncOps(
  prev: OpsState,
  next: OpsState,
  knownIds: Record<string, Set<string>>,
  uid: string,
  projectAuthorEmails?: Record<string, string>,
) {
  const batch = writeBatch(db);
  const pendingAdded: Array<[string, string]> = [];
  let writes = 0;
  writes += diffAndQueueCollection(batch, 'print_runs', prev.runs, next.runs, (r) => r.id, serializePrintRun, ['state', 'at'], knownIds, uid, pendingAdded);
  writes += diffAndQueueCollection(
    batch,
    'included_entitlements',
    prev.included,
    next.included,
    (i) => i.id,
    (i) => serializeIncluded(i, projectAuthorEmails),
    ['authorEmail'],
    knownIds,
    uid,
    pendingAdded,
  );
  writes += diffAndQueueCollection(
    batch,
    'shipments',
    prev.shipments,
    next.shipments,
    (s) => s.id,
    (s) => serializeShipment(s, projectAuthorEmails),
    ['authorEmail', 'tracking', 'courier', 'state', 'at'],
    knownIds,
    uid,
    pendingAdded,
  );
  writes += diffAndQueueCollection(
    batch,
    'catalogue_entries',
    prev.catalogue,
    next.catalogue,
    (c) => c.editionId,
    serializeCatalogue,
    ['title', 'authorName', 'format', 'language', 'description', 'purchaseUrl', 'evidence', 'state', 'at'],
    knownIds,
    uid,
    pendingAdded,
  );
  if (writes === 0) return;
  try {
    await batch.commit();
    markPendingAdded(knownIds, pendingAdded);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'print_runs,included_entitlements,shipments,catalogue_entries');
  }
}

export async function syncSupport(
  prev: SupportState,
  next: SupportState,
  knownIds: Record<string, Set<string>>,
  uid: string,
  authorEmails?: Record<string, string>,
) {
  // Each editor changes exactly one ticket. Never replace a newer reply from another session.
  const previous = new Map(prev.map(ticket => [ticket.id, ticket]));
  const changed = next.filter(ticket => previous.get(ticket.id)?.revision !== ticket.revision);
  if (changed.length !== 1) throw new Error('Reload and update one ticket at a time.');
  const ticket = changed[0];
  const before = previous.get(ticket.id);
  if (ticket.messages.length > 200 || ticket.events.length > 200) {
    throw new Error('This ticket is full. Open a follow-up ticket to continue.');
  }
  const ref = doc(db, 'support_tickets', ticket.id);
  const payload = serializeSupportTicket(ticket, authorEmails);
  try {
    await runTransaction(db, async transaction => {
      const snapshot = await transaction.get(ref);
      if (snapshot.exists() !== Boolean(before) ||
          (before && snapshot.data()?.revision !== before.revision) ||
          ticket.revision !== (before?.revision ?? 0) + 1) {
        throw new Error('Ticket changed. Reload and review the latest reply.');
      }
      const audit = {updatedAt: serverTimestamp(), updatedByUid: uid};
      if (!before) {
        transaction.set(ref, {...payload, ...audit, createdAt: serverTimestamp()});
      } else {
        transaction.update(ref, {
          ...audit, priority:ticket.priority, state:ticket.state, ticketUpdatedAt:ticket.updatedAt,
          revision:ticket.revision, messages:ticket.messages, events:ticket.events,
        });
      }
    });
    (knownIds.support_tickets ??= new Set()).add(ticket.id);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Ticket changed.')) throw error;
    handleFirestoreError(error, OperationType.WRITE, 'support_tickets');
  }
}

/**
 * Propagates an author's updated portalEmail across their linked PPMS Firestore records
 * so Author Portal queries remain immediately in sync with zero stale permissions.
 */
export async function propagateAuthorPortalEmail(
  authorId: string,
  portalEmail: string,
  state: {
    projects: ProjectState;
    agreements: AgreementState;
    ops: OpsState;
    royalties: RoyaltyState;
    support: SupportState;
  },
  knownIds: Record<string, Set<string>>,
  uid: string,
): Promise<void> {
  const normalized = normalizeOptionalEmail(portalEmail);
  const batch = writeBatch(db);
  let writes = 0;

  const projectIds = new Set(
    state.projects.filter((p) => p.authorId === authorId).map((p) => p.id),
  );

  const queue = (col: string, id: string) => {
    if (!knownIds[col]?.has(id)) return;
    batch.update(doc(db, col, id), {
      authorEmail: normalized,
      updatedAt: serverTimestamp(),
      updatedByUid: uid,
    });
    writes++;
  };

  for (const p of state.projects.filter((x) => x.authorId === authorId)) {
    queue('projects', p.id);
  }
  for (const a of state.agreements.filter((x) => x.authorId === authorId)) {
    queue('agreements', a.id);
  }
  for (const inc of state.ops.included.filter((x) => projectIds.has(x.projectId))) {
    queue('included_entitlements', inc.id);
  }
  for (const sh of state.ops.shipments.filter((x) => projectIds.has(x.projectId))) {
    queue('shipments', sh.id);
  }
  for (const r of state.royalties.statements.filter((x) => x.authorId === authorId)) {
    queue('royalty_statements', r.id);
  }
  for (const t of state.support.filter((x) => x.authorId === authorId)) {
    queue('support_tickets', t.id);
  }

  if (writes === 0) return;
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'author_portal_email_propagation');
  }
}

/**
 * Seeds a compact 10-document starter dataset into Firestore once upon explicit user action.
 */
export async function seedStarterWorkspace(uid: string): Promise<void> {
  const seedRef = doc(db, 'workspace_settings', 'seed_status');
  try {
    const existingSeed = await getDoc(seedRef);
    if (existingSeed.exists() && existingSeed.data().seeded === true) {
      return;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'workspace_settings/seed_status');
  }

  const demoCrm = createDemoCrm();
  const demoProjects = createDemoProjects().slice(0, 2);
  const demoBilling = createDemoBilling();
  const starterInvoice = demoBilling.invoices[0];
  const starterEntry = demoBilling.entries[0];
  const demoRoyalties = createDemoRoyalties();
  const demoSupport = createDemoSupport();

  const batch = writeBatch(db);
  const audit = {
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByUid: uid,
  };

  for (const author of demoCrm.authors) {
    batch.set(doc(db, 'authors', author.id), { ...serializeAuthor(author), ...audit });
  }
  batch.set(doc(db, 'leads', demoCrm.leads[0].id), { ...serializeLead(demoCrm.leads[0]), ...audit });
  for (const project of demoProjects) {
    batch.set(doc(db, 'projects', project.id), { ...serializeProject(project), ...audit });
  }
  batch.set(doc(db, 'invoices', starterInvoice.id), { ...serializeInvoice(starterInvoice), ...audit });
  batch.set(doc(db, 'ledger_entries', starterEntry.id), { ...serializeLedgerEntry(starterEntry), ...audit });
  batch.set(doc(db, 'royalty_statements', demoRoyalties.statements[0].id), {
    ...serializeRoyaltyStatement(demoRoyalties.statements[0]),
    ...audit,
  });
  batch.set(doc(db, 'support_tickets', demoSupport[0].id), {
    ...serializeSupportTicket(demoSupport[0]),
    ...audit,
  });
  batch.set(seedRef, {
    seeded: true,
    seededByUid: uid,
    ...audit,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'starter_seed_batch');
  }
}

export interface PpmsWorkspaceSnapshot {
  crm: CrmState;
  projects: ProjectState;
  agreements: AgreementState;
  agreementSettings: PublisherAgreementSettings;
  ops: OpsState;
  royalties: RoyaltyState;
  support: SupportState;
  seeded: boolean;
  isEmpty: boolean;
  knownIds: Record<string, Set<string>>;
}

/**
 * Loads all active PPMS + publishing operations collections (authors, leads, projects,
 * agreements, agreement_settings, print_runs, included_entitlements, shipments, royalty_statements,
 * royalty_settlements, support_tickets) while skipping retired Billing & Bookstore collections.
 */
export async function loadPpmsWorkspaceFromFirestore(): Promise<PpmsWorkspaceSnapshot> {
  const [
    authorDocs,
    leadDocs,
    projectDocs,
    agreementDocs,
    printRunDocs,
    includedDocs,
    shipmentDocs,
    catalogueDocs,
    royaltyStatementDocs,
    royaltySettlementDocs,
    supportDocs,
  ] = await Promise.all([
    fetchCollection('authors'),
    fetchCollection('leads'),
    fetchCollection('projects'),
    fetchCollection('agreements'),
    fetchCollection('print_runs'),
    fetchCollection('included_entitlements'),
    fetchCollection('shipments'),
    fetchCollection('catalogue_entries'),
    fetchCollection('royalty_statements'),
    fetchCollection('royalty_settlements'),
    fetchCollection('support_tickets'),
  ]);

  const knownIds: Record<string, Set<string>> = {
    authors: new Set(authorDocs.map((d) => d.id)),
    leads: new Set(leadDocs.map((d) => d.id)),
    projects: new Set(projectDocs.map((d) => d.id)),
    agreements: new Set(agreementDocs.map((d) => d.id)),
    agreement_settings: new Set(),
    print_runs: new Set(printRunDocs.map((d) => d.id)),
    included_entitlements: new Set(includedDocs.map((d) => d.id)),
    shipments: new Set(shipmentDocs.map((d) => d.id)),
    catalogue_entries: new Set(catalogueDocs.map(d => d.id)),
    royalty_statements: new Set(royaltyStatementDocs.map((d) => d.id)),
    royalty_settlements: new Set(royaltySettlementDocs.map((d) => d.id)),
    support_tickets: new Set(supportDocs.map((d) => d.id)),
  };

  let agreementSettings: PublisherAgreementSettings = {
    ...DEFAULT_AGREEMENT_SETTINGS,
    defaultTermsSections: DEFAULT_AGREEMENT_SETTINGS.defaultTermsSections.map((c) => ({ ...c })),
  };
  try {
    const agSetSnap = await getDocFromServer(doc(db, 'agreement_settings', 'default'));
    if (agSetSnap.exists()) {
      const raw = stripAudit(agSetSnap.data());
      agreementSettings = {
        publisherLogoDataUrl: typeof raw.publisherLogoDataUrl === 'string' ? raw.publisherLogoDataUrl : '',
        registrationNumber: typeof raw.registrationNumber === 'string' ? raw.registrationNumber : '',
        annexureRawText: typeof raw.annexureRawText === 'string' ? raw.annexureRawText : '',
        nextAuthorSequence: typeof raw.nextAuthorSequence === 'number' && Number.isFinite(raw.nextAuthorSequence) ? Math.max(1, Math.round(raw.nextAuthorSequence)) : 1,
        publisherName: String(raw.publisherName || DEFAULT_AGREEMENT_SETTINGS.publisherName),
        registeredAddress: String(raw.registeredAddress ?? ""),
        gstin: String(raw.gstin ?? ""),
        publisherEmail: String(raw.publisherEmail ?? ""),
        publisherPhone: String(raw.publisherPhone ?? ""),
        publisherWebsite: String(raw.publisherWebsite ?? ""),
        jurisdiction: String(raw.jurisdiction ?? ""),
        publisherContact: String(raw.publisherContact ?? ""),
        publisherTagline: String(raw.publisherTagline ?? DEFAULT_AGREEMENT_SETTINGS.publisherTagline),
        signatoryName: String(raw.signatoryName || DEFAULT_AGREEMENT_SETTINGS.signatoryName),
        signatoryDesignation: String(
          raw.signatoryDesignation ?? DEFAULT_AGREEMENT_SETTINGS.signatoryDesignation,
        ),
        adminSignatureDataUrl: String(
          raw.adminSignatureDataUrl ?? DEFAULT_AGREEMENT_SETTINGS.adminSignatureDataUrl,
        ),
        defaultTermsVersion: typeof raw.defaultTermsVersion === 'number' && Number.isSafeInteger(raw.defaultTermsVersion) && raw.defaultTermsVersion > 0
          ? raw.defaultTermsVersion : 1,
        defaultTermsSections: Array.isArray(raw.defaultTermsSections) && raw.defaultTermsSections.length > 0
          ? (raw.defaultTermsSections as PublisherAgreementSettings['defaultTermsSections'])
          : DEFAULT_AGREEMENT_SETTINGS.defaultTermsSections.map((c) => ({ ...c })),
      };
      knownIds.agreement_settings.add('default');
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'agreement_settings/default');
  }

  let seeded = false;
  try {
    const seedSnap = await getDocFromServer(doc(db, 'workspace_settings', 'seed_status'));
    if (seedSnap.exists() && seedSnap.data().seeded === true) {
      seeded = true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'workspace_settings/seed_status');
  }

  const authors = authorDocs.map((d) => {
    const raw = stripAudit(d.data);
    if (raw.bankDetails === null) delete raw.bankDetails;
    return raw as unknown as Author;
  });
  const leads = leadDocs.map((d) => stripAudit(d.data) as unknown as Lead);
  const projects = projectDocs.map((d) => stripAudit(d.data) as unknown as Project);
  const agreements = agreementDocs.map((d) => {
    const raw = stripAudit(d.data);
    if (raw.authorDetails === null) delete raw.authorDetails;
    if (raw.editAudit === null) delete raw.editAudit;
    return raw as unknown as DemoAgreement;
  });
  const runs = printRunDocs.map((d) => stripAudit(d.data) as unknown as PrintRun);
  const included = includedDocs.map((d) => stripAudit(d.data) as unknown as Included);
  const shipments = shipmentDocs.map((d) => stripAudit(d.data) as unknown as Shipment);
  const statements = royaltyStatementDocs.map(d => ({
    ...stripAudit(d.data), publishedToAuthor:d.data.publishedToAuthor===true,
  } as unknown as Statement));
  const events = royaltySettlementDocs.map((d) => stripAudit(d.data) as unknown as Settlement);
  const support = supportDocs.map((d) => {
    const raw = stripAudit(d.data);
    const { ticketCreatedAt, ticketUpdatedAt, ...rest } = raw;
    return {
      ...rest,
      createdAt: String(ticketCreatedAt ?? ''),
      updatedAt: String(ticketUpdatedAt ?? ''),
    } as unknown as Ticket;
  });

  const isEmpty =
    authors.length === 0 &&
    leads.length === 0 &&
    projects.length === 0 &&
    agreements.length === 0 &&
    statements.length === 0 &&
    support.length === 0;

  return {
    crm: { leads, authors },
    projects,
    agreements,
    agreementSettings,
    ops: { runs, included, shipments, catalogue: catalogueDocs.map(d => stripAudit(d.data) as unknown as Catalogue) },
    royalties: { statements, events: events.sort((a,b)=>a.at.localeCompare(b.at) || a.id.localeCompare(b.id)),
      settlementBatches: royaltySettlementDocs.flatMap(d => d.data.batch ? [d.data.batch] : []) },
    support,
    seeded,
    isEmpty,
    knownIds,
  };
}

/**
 * Seeds compact starter PPMS records into Firestore once upon explicit user action.
 */
export async function seedStarterPpmsWorkspace(uid: string): Promise<void> {
  const seedRef = doc(db, 'workspace_settings', 'seed_status');
  try {
    const existingSeed = await getDoc(seedRef);
    if (existingSeed.exists() && existingSeed.data().seeded === true) {
      return;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'workspace_settings/seed_status');
  }

  const demoCrm = createDemoCrm();
  const demoProjects = createDemoProjects().slice(0, 2);
  const demoAgreements = createStarterDemoAgreements();
  const demoRoyalties = createDemoRoyalties();
  const demoSupport = createDemoSupport();

  const authorEmails: Record<string, string> = {};
  for (const author of demoCrm.authors) {
    if (author.portalEmail) authorEmails[author.id] = author.portalEmail;
  }

  const batch = writeBatch(db);
  const audit = {
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByUid: uid,
  };

  for (const author of demoCrm.authors) {
    batch.set(doc(db, 'authors', author.id), { ...serializeAuthor(author), ...audit });
  }
  batch.set(doc(db, 'leads', demoCrm.leads[0].id), { ...serializeLead(demoCrm.leads[0]), ...audit });
  for (const project of demoProjects) {
    batch.set(doc(db, 'projects', project.id), { ...serializeProject(project, authorEmails), ...audit });
  }
  if (demoAgreements[0]) {
    batch.set(doc(db, 'agreements', demoAgreements[0].id), {
      ...serializeAgreement(demoAgreements[0], authorEmails),
      ...audit,
    });
  }
  batch.set(doc(db, 'royalty_statements', demoRoyalties.statements[0].id), {
    ...serializeRoyaltyStatement(demoRoyalties.statements[0], authorEmails),
    ...audit,
  });
  batch.set(doc(db, 'support_tickets', demoSupport[0].id), {
    ...serializeSupportTicket(demoSupport[0], authorEmails),
    ...audit,
  });
  batch.set(seedRef, {
    seeded: true,
    seededByUid: uid,
    ...audit,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'ppms_starter_seed_batch');
  }
}
