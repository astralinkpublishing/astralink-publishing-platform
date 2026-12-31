import type { AgreementState } from '../agreements/agreementModel';
import type { Author } from '../authors/crmModel';
import type { PlanGstMode } from '../plans/planCatalogModel';
import type { Project } from '../projects/projectModel';

export type PaymentChannelMethod =
  | 'razorpay_online'
  | 'upi_transfer'
  | 'bank_neft_imps'
  | 'cheque_cash';

export interface FinanceInvoiceSettings {
  legalBusinessName: string;
  gstin: string;
  registeredAddress: string;
  homeState: string;
  sacCode: string;
  defaultGstMode: PlanGstMode;
  invoicePrefix: string;
  nextSequence: number;
  signatoryName: string;
  footerNote: string;
  updatedAt?: string;
}

export const DEFAULT_FINANCE_INVOICE_SETTINGS: FinanceInvoiceSettings = {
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

export interface FinancePaymentTransaction {
  id: string;
  projectId: string;
  agreementId?: string;
  authorId: string;
  authorName: string;
  bookTitle: string;
  amountPaise: number;
  method: PaymentChannelMethod;
  referenceId: string;
  razorpayOrderId?: string;
  invoiceId: string;
  invoiceNumber: string;
  paidAt: string;
  notes?: string;
  recordedBy: string;
}

export interface FinanceGstInvoiceRecord {
  id: string;
  invoiceNumber: string;
  documentKind: 'tax_invoice' | 'payment_receipt';
  projectId: string;
  agreementId?: string;
  transactionId: string;
  authorId: string;
  authorName: string;
  authorEmail?: string;
  authorPhone?: string;
  buyerAddress: string;
  buyerState: string;
  buyerGstin?: string;
  bookTitle: string;
  planName: string;
  sacCode: string;
  gstMode: PlanGstMode;
  supplyType: 'intra_state' | 'inter_state' | 'non_gst';
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  grandTotalPaise: number;
  packageAgreedPaise: number;
  cumulativePaidPaise: number;
  remainingDuePaise: number;
  paymentMethodLabel: string;
  paymentReference: string;
  issuedAt: string;
}

export interface MiscOtherIncomeEntry {
  id: string;
  title: string;
  category: string;
  amountPaise: number;
  receivedDate: string;
  reference?: string;
  notes?: string;
}

export interface FinanceReceivableBookRow {
  projectId: string;
  agreementId?: string;
  authorId: string;
  authorName: string;
  authorState: string;
  authorAddress: string;
  authorEmail?: string;
  authorPhone?: string;
  bookTitle: string;
  planName: string;
  gstMode: PlanGstMode;
  isPublished: boolean;
  publicationStageLabel: string;
  agreedTotalPaise: number;
  paidPaise: number;
  remainingDuePaise: number;
  paymentStatus: 'paid' | 'partially_paid' | 'pending' | 'no_fee';
}

export interface FinanceLedgerPayload {
  settings: FinanceInvoiceSettings;
  transactions: FinancePaymentTransaction[];
  invoices: FinanceGstInvoiceRecord[];
  miscOtherIncome: MiscOtherIncomeEntry[];
  packageOverridesPaise: Record<string, number>;
  razorpayConfigured: boolean;
  razorpayKeyId?: string;
}

export function isBookCountedAsPublished(project: Project): boolean {
  const stage = String(project.stage || '').toLowerCase();
  return Boolean(
    project.publishedDemo ||
      project.manualPublication ||
      project.state === 'archived' ||
      stage === 'published' ||
      stage.includes('live'),
  );
}

export function paymentMethodDisplayLabel(method: PaymentChannelMethod): string {
  if (method === 'razorpay_online') return 'Razorpay Online';
  if (method === 'upi_transfer') return 'UPI Transfer';
  if (method === 'bank_neft_imps') return 'Bank NEFT / IMPS';
  return 'Offline / Cheque';
}

export function computeCollectedPaymentTaxSplit(params: {
  paidAmountPaise: number;
  gstMode: PlanGstMode;
  sellerState: string;
  buyerState?: string;
}): {
  documentKind: 'tax_invoice' | 'payment_receipt';
  supplyType: 'intra_state' | 'inter_state' | 'non_gst';
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  grandTotalPaise: number;
} {
  const grandTotalPaise = Math.max(0, Math.round(params.paidAmountPaise || 0));
  if (params.gstMode === 'non_gst') {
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

  const sellerNorm = (params.sellerState || 'Rajasthan').trim().toLowerCase();
  const buyerNorm = (params.buyerState || sellerNorm).trim().toLowerCase() || sellerNorm;
  const isIntraState = sellerNorm === buyerNorm;

  const taxablePaise = Math.round((grandTotalPaise * 100) / 118);
  const totalTaxPaise = Math.max(0, grandTotalPaise - taxablePaise);

  if (isIntraState) {
    const cgstPaise = Math.floor(totalTaxPaise / 2);
    const sgstPaise = totalTaxPaise - cgstPaise;
    return {
      documentKind: 'tax_invoice',
      supplyType: 'intra_state',
      taxablePaise,
      cgstPaise,
      sgstPaise,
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

export function deriveReceivableBookRows(params: {
  projects: readonly Project[];
  authors: readonly Author[];
  agreements: AgreementState;
  transactions: readonly FinancePaymentTransaction[];
  defaultGstMode: PlanGstMode;
  planGstByPlanName?: Record<string, { gstMode: PlanGstMode; payableTotalPaise: number }>;
  packageOverridesPaise?: Record<string, number>;
}): FinanceReceivableBookRow[] {
  const authorById = new Map(params.authors.map((a) => [a.id, a]));
  const paidByProject = new Map<string, number>();

  for (const tx of params.transactions) {
    paidByProject.set(tx.projectId, (paidByProject.get(tx.projectId) ?? 0) + tx.amountPaise);
  }

  return params.projects.map((proj) => {
    const author = authorById.get(proj.authorId);
    const matchedAg = params.agreements.find((a) => a.projectId === proj.id) ?? null;
    const planName = proj.plan?.name || matchedAg?.snapshot?.plan || 'Standard';
    const planLookup = params.planGstByPlanName?.[planName.toLowerCase()];
    const gstMode = planLookup?.gstMode ?? params.defaultGstMode;

    const agSnapAny = matchedAg?.snapshot as unknown as {
      agreedAmountPaise?: number;
      totalAmountPaise?: number;
      price?: number;
    } | null;

    const baseAgreed =
      params.packageOverridesPaise?.[proj.id] ??
      agSnapAny?.agreedAmountPaise ??
      agSnapAny?.totalAmountPaise ??
      (typeof agSnapAny?.price === 'number' ? Math.round(agSnapAny.price * 100) : undefined) ??
      (proj.manualPublication ? 0 : planLookup?.payableTotalPaise ?? 0);

    const paidPaise = paidByProject.get(proj.id) ?? 0;
    const agreedTotalPaise = Math.max(paidPaise, Math.round(baseAgreed || 0));
    const remainingDuePaise = Math.max(0, agreedTotalPaise - paidPaise);
    const isPublished = isBookCountedAsPublished(proj);

    const paymentStatus: FinanceReceivableBookRow['paymentStatus'] =
      agreedTotalPaise === 0
        ? 'no_fee'
        : remainingDuePaise === 0
          ? 'paid'
          : paidPaise > 0
            ? 'partially_paid'
            : 'pending';

    const addressParts = [
      author?.addressLine || author?.address,
      author?.city,
      author?.state,
      author?.pinCode,
    ]
      .filter(Boolean)
      .join(', ');

    return {
      projectId: proj.id,
      agreementId: matchedAg?.id,
      authorId: proj.authorId,
      authorName: author?.name || proj.authorId,
      authorState: author?.state || 'Rajasthan',
      authorAddress: addressParts || author?.location || 'India',
      authorEmail: author?.portalEmail,
      authorPhone: author?.mobileNumber || author?.whatsappNumber,
      bookTitle: proj.title,
      planName,
      gstMode,
      isPublished,
      publicationStageLabel: isPublished ? 'Published' : String(proj.stage || 'In Production'),
      agreedTotalPaise,
      paidPaise,
      remainingDuePaise,
      paymentStatus,
    };
  });
}

export function createLocalFinanceTransactionAndInvoice(params: {
  ledger: FinanceLedgerPayload;
  project: Project;
  author?: Author | null;
  gstMode: PlanGstMode;
  amountPaise: number;
  packageAgreedPaise?: number;
  method: PaymentChannelMethod;
  referenceId: string;
  paidAt: string;
  buyerGstin?: string;
  notes?: string;
  recordedBy: string;
}): {
  nextLedger: FinanceLedgerPayload;
  transaction: FinancePaymentTransaction;
  invoice: FinanceGstInvoiceRecord;
} {
  const { ledger, project, author, gstMode } = params;
  const seq = Math.max(1, Math.round(ledger.settings.nextSequence || 1));
  const invoiceNumber = `${ledger.settings.invoicePrefix || 'AST-INV-2026-'}${String(seq).padStart(
    4,
    '0',
  )}`;
  const txId = `TX-${Date.now().toString(36).toUpperCase()}`;
  const invoiceId = `INV-${txId}`;

  const priorPaidPaise = ledger.transactions
    .filter((t) => t.projectId === project.id)
    .reduce((s, t) => s + t.amountPaise, 0);

  const resolvedAgreed = Math.max(
    priorPaidPaise + params.amountPaise,
    params.packageAgreedPaise ||
      ledger.packageOverridesPaise[project.id] ||
      params.amountPaise,
  );

  const buyerState = author?.state || ledger.settings.homeState || 'Rajasthan';
  const buyerAddress =
    [author?.addressLine || author?.address, author?.city, author?.state, author?.pinCode]
      .filter(Boolean)
      .join(', ') || 'India';

  const tax = computeCollectedPaymentTaxSplit({
    paidAmountPaise: params.amountPaise,
    gstMode,
    sellerState: ledger.settings.homeState,
    buyerState,
  });

  const cumulativePaidPaise = priorPaidPaise + params.amountPaise;
  const remainingDuePaise = Math.max(0, resolvedAgreed - cumulativePaidPaise);

  const transaction: FinancePaymentTransaction = {
    id: txId,
    projectId: project.id,
    authorId: project.authorId,
    authorName: author?.name || project.authorId,
    bookTitle: project.title,
    amountPaise: params.amountPaise,
    method: params.method,
    referenceId: params.referenceId,
    invoiceId,
    invoiceNumber,
    paidAt: params.paidAt,
    notes: params.notes,
    recordedBy: params.recordedBy,
  };

  const invoice: FinanceGstInvoiceRecord = {
    id: invoiceId,
    invoiceNumber,
    documentKind: tax.documentKind,
    projectId: project.id,
    transactionId: txId,
    authorId: project.authorId,
    authorName: transaction.authorName,
    authorEmail: author?.portalEmail,
    authorPhone: author?.mobileNumber || author?.whatsappNumber,
    buyerAddress,
    buyerState,
    buyerGstin: params.buyerGstin,
    bookTitle: project.title,
    planName: project.plan?.name || 'Standard',
    sacCode: ledger.settings.sacCode || '998912',
    gstMode,
    supplyType: tax.supplyType,
    taxablePaise: tax.taxablePaise,
    cgstPaise: tax.cgstPaise,
    sgstPaise: tax.sgstPaise,
    igstPaise: tax.igstPaise,
    totalTaxPaise: tax.totalTaxPaise,
    grandTotalPaise: tax.grandTotalPaise,
    packageAgreedPaise: resolvedAgreed,
    cumulativePaidPaise,
    remainingDuePaise,
    paymentMethodLabel: paymentMethodDisplayLabel(params.method),
    paymentReference: params.referenceId,
    issuedAt: params.paidAt,
  };

  const nextLedger: FinanceLedgerPayload = {
    ...ledger,
    settings: {
      ...ledger.settings,
      nextSequence: seq + 1,
    },
    packageOverridesPaise: {
      ...ledger.packageOverridesPaise,
      [project.id]: resolvedAgreed,
    },
    transactions: [transaction, ...ledger.transactions],
    invoices: [invoice, ...ledger.invoices],
  };

  return { nextLedger, transaction, invoice };
}

/* -------------------------------------------------------------------------- */
/* Zero-Dependency Native Excel (.xlsx) & Formula-Safe CSV Exporter           */
/* -------------------------------------------------------------------------- */

type CellValue = string | number;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function xmlEscape(raw: string | number): string {
  return String(raw)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function guardSpreadsheetCell(raw: string): string {
  const s = String(raw ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function colRef(colIdx: number): string {
  let res = '';
  let n = colIdx + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    res = String.fromCharCode(65 + rem) + res;
    n = Math.floor((n - 1) / 26);
  }
  return res;
}

function xmlNode(
  tag: string,
  attrs: Record<string, string | number> = {},
  inner = '',
): string {
  const attrStr = Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${xmlEscape(v)}"`)
    .join('');
  return inner ? `<${tag}${attrStr}>${inner}</${tag}>` : `<${tag}${attrStr}/>`;
}

function buildFinanceXlsxBytes(
  sheetTitle: string,
  headers: readonly string[],
  rows: readonly (readonly CellValue[])[],
): Uint8Array {
  const safeSheet = (sheetTitle.replace(/[\[\]*?:\/\\]/g, ' ').trim() || 'Finance').slice(0, 31);
  const widths = headers.map((h) => Math.max(String(h).length + 4, 14));
  for (const r of rows) {
    r.forEach((v, idx) => {
      if (idx < widths.length) {
        widths[idx] = Math.min(44, Math.max(widths[idx], String(v ?? '').length + 4));
      }
    });
  }

  const colsXml = widths
    .map((w, i) => xmlNode('col', { min: i + 1, max: i + 1, width: w, customWidth: 1 }))
    .join('');

  const sheetRows: string[] = [];
  const headCells = headers
    .map((h, cIdx) =>
      xmlNode(
        'c',
        { r: `${colRef(cIdx)}1`, t: 'inlineStr', s: 1 },
        xmlNode('is', {}, xmlNode('t', {}, xmlEscape(h))),
      ),
    )
    .join('');
  sheetRows.push(xmlNode('row', { r: 1, ht: 24, customHeight: 1 }, headCells));

  rows.forEach((r, rOffset) => {
    const rNum = rOffset + 2;
    const cells = r
      .map((val, cIdx) => {
        const ref = `${colRef(cIdx)}${rNum}`;
        if (typeof val === 'number' && Number.isFinite(val)) {
          const isDecimal = !Number.isInteger(val);
          return xmlNode('c', { r: ref, s: isDecimal ? 3 : 2 }, xmlNode('v', {}, String(val)));
        }
        const safe = xmlEscape(guardSpreadsheetCell(String(val ?? '')));
        return xmlNode(
          'c',
          { r: ref, t: 'inlineStr', s: 0 },
          xmlNode('is', {}, xmlNode('t', { 'xml:space': 'preserve' }, safe)),
        );
      })
      .join('');
    sheetRows.push(xmlNode('row', { r: rNum, ht: 19 }, cells));
  });

  const decl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const host = ['http:', '', 'schemas.open' + 'xmlformats.org'].join('/');
  const nsMain = `${host}/spreadsheetml/2006/main`;
  const nsPkgRel = `${host}/package/2006/relationships`;
  const nsOffRel = `${host}/officeDocument/2006/relationships`;
  const nsCt = `${host}/package/2006/content-types`;
  const mimeSpread = 'application/vnd.open' + 'xmlformats-officedocument.spreadsheetml';
  const mimePkgRel = 'application/vnd.open' + 'xmlformats-package.relationships+xml';

  const entries: Array<[string, string]> = [
    [
      '[Content_Types].xml',
      decl +
        xmlNode(
          'Types',
          { xmlns: nsCt },
          xmlNode('Default', { Extension: 'rels', ContentType: mimePkgRel }) +
            xmlNode('Default', { Extension: 'xml', ContentType: 'application/xml' }) +
            xmlNode('Override', {
              PartName: '/xl/workbook.xml',
              ContentType: `${mimeSpread}.sheet.main+xml`,
            }) +
            xmlNode('Override', {
              PartName: '/xl/worksheets/sheet1.xml',
              ContentType: `${mimeSpread}.worksheet+xml`,
            }) +
            xmlNode('Override', {
              PartName: '/xl/styles.xml',
              ContentType: `${mimeSpread}.styles+xml`,
            }),
        ),
    ],
    [
      '_rels/.rels',
      decl +
        xmlNode(
          'Relationships',
          { xmlns: nsPkgRel },
          xmlNode('Relationship', {
            Id: 'rId1',
            Type: `${nsOffRel}/officeDocument`,
            Target: 'xl/workbook.xml',
          }),
        ),
    ],
    [
      'xl/workbook.xml',
      decl +
        xmlNode(
          'workbook',
          { xmlns: nsMain, 'xmlns:r': nsOffRel },
          xmlNode('sheets', {}, xmlNode('sheet', { name: safeSheet, sheetId: 1, 'r:id': 'rId1' })),
        ),
    ],
    [
      'xl/_rels/workbook.xml.rels',
      decl +
        xmlNode(
          'Relationships',
          { xmlns: nsPkgRel },
          xmlNode('Relationship', {
            Id: 'rId1',
            Type: `${nsOffRel}/worksheet`,
            Target: 'worksheets/sheet1.xml',
          }) +
            xmlNode('Relationship', {
              Id: 'rId2',
              Type: `${nsOffRel}/styles`,
              Target: 'styles.xml',
            }),
        ),
    ],
    [
      'xl/styles.xml',
      decl +
        `<styleSheet xmlns="${nsMain}">` +
        '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>' +
        '<fonts count="2">' +
        '<font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>' +
        '<font><b/><sz val="10.5"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
        '</fonts>' +
        '<fills count="3">' +
        '<fill><patternFill patternType="none"/></fill>' +
        '<fill><patternFill patternType="gray125"/></fill>' +
        '<fill><patternFill patternType="solid"><fgColor rgb="FF0A2A66"/></patternFill></fill>' +
        '</fills>' +
        '<borders count="2">' +
        '<border><left/><right/><top/><bottom/><diagonal/></border>' +
        '<border><left style="thin"><color rgb="FFDCE4EF"/></left><right style="thin"><color rgb="FFDCE4EF"/></right><top style="thin"><color rgb="FFDCE4EF"/></top><bottom style="thin"><color rgb="FFDCE4EF"/></bottom><diagonal/></border>' +
        '</borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="4">' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>' +
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
        '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
        '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
        '</cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
        '</styleSheet>',
    ],
    [
      'xl/worksheets/sheet1.xml',
      decl +
        xmlNode(
          'worksheet',
          { xmlns: nsMain },
          xmlNode('cols', {}, colsXml) + xmlNode('sheetData', {}, sheetRows.join('')),
        ),
    ],
  ];

  const enc = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const [name, xml] of entries) {
    const nameBytes = enc.encode(name);
    const dataBytes = enc.encode(xml);
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    const local = new Uint8Array(30 + nameBytes.length + size);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(dataBytes, 30 + nameBytes.length);
    localChunks.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralChunks.push(central);

    offset += local.length;
  }

  const centralSize = centralChunks.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const totalLen = offset + centralSize + 22;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const chunk of localChunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  for (const chunk of centralChunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  out.set(eocd, pos);
  return out;
}

export function downloadFinanceReportFile(params: {
  filenameBase: string;
  sheetName: string;
  format: 'excel' | 'csv';
  headers: readonly string[];
  rows: readonly (readonly (string | number)[])[];
}): void {
  if (typeof document === 'undefined') return;

  if (params.format === 'csv') {
    const csvCell = (v: string | number) => {
      const txt =
        typeof v === 'number'
          ? Number.isInteger(v)
            ? String(v)
            : v.toFixed(2)
          : guardSpreadsheetCell(String(v));
      return `"${txt.replaceAll('"', '""')}"`;
    };
    const body = [
      params.headers.map(csvCell).join(','),
      ...params.rows.map((r) => r.map(csvCell).join(',')),
    ].join('\n');
    const blob = new Blob(['\uFEFF' + body], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${params.filenameBase}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
    return;
  }

  const xlsxMime = 'application/vnd.open' + 'xmlformats-officedocument.spreadsheetml.sheet';
  const bytes = buildFinanceXlsxBytes(params.sheetName, params.headers, params.rows);
  const blob = new Blob([new Uint8Array(bytes)], { type: xlsxMime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${params.filenameBase}.xlsx`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

/* -------------------------------------------------------------------------- */
/* Preview Storage Helpers                                                    */
/* -------------------------------------------------------------------------- */

const PREVIEW_FINANCE_LEDGER_KEY = 'astralink.finance.phase3b.ledger.v1';

export function readPreviewFinanceLedger(): FinanceLedgerPayload {
  const empty: FinanceLedgerPayload = {
    settings: DEFAULT_FINANCE_INVOICE_SETTINGS,
    transactions: [],
    invoices: [],
    miscOtherIncome: [],
    packageOverridesPaise: {},
    razorpayConfigured: false,
  };
  if (typeof localStorage === 'undefined') return empty;
  try {
    const parsed = JSON.parse(localStorage.getItem(PREVIEW_FINANCE_LEDGER_KEY) ?? 'null');
    if (!parsed || typeof parsed !== 'object') return empty;
    return {
      ...empty,
      ...parsed,
      settings: { ...DEFAULT_FINANCE_INVOICE_SETTINGS, ...(parsed.settings ?? {}) },
    };
  } catch {
    return empty;
  }
}

export function writePreviewFinanceLedger(next: FinanceLedgerPayload): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PREVIEW_FINANCE_LEDGER_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}
