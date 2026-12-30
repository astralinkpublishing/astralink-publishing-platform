import type { Channel, Statement } from './royaltyModel';
import { CHANNEL_DISPLAY_NAMES, formatPeriodLabel } from './royaltyModel';

export type RoyaltyEntryMode = 'total_pool' | 'gross_per_copy' | 'direct_author_rate';
export type ExportStatusScope = 'all' | 'paid' | 'pending';

export interface BookRoyaltyConfig {
  projectId: string;
  authorId: string;
  royaltyPct: number;
  planType?: string;
  customPlanName?: string;
  customPlanDetails?: string;
  updatedAt?: string;
}

export type BookRoyaltyConfigMap = Record<string, BookRoyaltyConfig>;

const PREVIEW_CONFIG_KEY = 'astralink.royalties.bookConfigs.v2';
const GROSS_TAG_RE = /\s*\[GROSS_PAISE:(\d+)\]\s*$/;
const PCT_LABEL_RE = /(\d+(?:\.\d+)?)\s*%/;

export const PLAN_DEFAULT_ROYALTY_PCT: Record<string, number> = {
  Orbit: 75,
  Galaxy: 80,
  Infinity: 100,
  Elite: 100,
};

export function clampRoyaltyPct(raw: number): number {
  if (!Number.isFinite(raw)) return 80;
  return Math.min(100, Math.max(0, Math.round(raw * 100) / 100));
}

export function parsePctFromText(text?: string | null): number | null {
  if (!text) return null;
  const match = PCT_LABEL_RE.exec(text);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) && val >= 0 && val <= 100 ? clampRoyaltyPct(val) : null;
}

export function resolveBookRoyaltyPct(params: {
  projectId?: string | null;
  planName?: string | null;
  contractualTerms?: string | null;
  royaltyRateLabel?: string | null;
  bookConfigs?: BookRoyaltyConfigMap;
}): number {
  const { projectId, planName, contractualTerms, royaltyRateLabel, bookConfigs } = params;
  if (projectId && bookConfigs?.[projectId]) {
    return clampRoyaltyPct(bookConfigs[projectId].royaltyPct);
  }
  const fromRateLabel = parsePctFromText(royaltyRateLabel);
  if (fromRateLabel !== null) return fromRateLabel;
  const fromContract = parsePctFromText(contractualTerms);
  if (fromContract !== null) return fromContract;
  if (planName && Object.hasOwn(PLAN_DEFAULT_ROYALTY_PCT, planName)) {
    return PLAN_DEFAULT_ROYALTY_PCT[planName];
  }
  return 80;
}

export function resolveBookDisplayPlan(params: {
  projectId?: string | null;
  fallbackPlan?: string | null;
  bookConfigs?: BookRoyaltyConfigMap;
}): string {
  const cfg = params.projectId ? params.bookConfigs?.[params.projectId] : undefined;
  if (cfg?.customPlanName?.trim()) return cfg.customPlanName.trim();
  if (cfg?.planType && cfg.planType !== 'Other') return cfg.planType;
  return params.fallbackPlan?.trim() || 'Standard';
}

export function formatRoyaltyShareLabel(pct: number): string {
  const clean = clampRoyaltyPct(pct);
  return `${clean}% Author Royalty`;
}

export function encodeGrossPoolInNotes(cleanNote: string, grossPoolPaise: number): string {
  const base = stripGrossPoolFromNotes(cleanNote).slice(0, 440);
  if (!Number.isSafeInteger(grossPoolPaise) || grossPoolPaise <= 0) return base;
  return base ? `${base} [GROSS_PAISE:${grossPoolPaise}]` : `[GROSS_PAISE:${grossPoolPaise}]`;
}

export function stripGrossPoolFromNotes(rawNotes?: string | null): string {
  if (!rawNotes) return '';
  return rawNotes.replace(GROSS_TAG_RE, '').trim();
}

export function readGrossPoolTagFromNotes(rawNotes?: string | null): number | null {
  if (!rawNotes) return null;
  const match = GROSS_TAG_RE.exec(rawNotes);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export function computeFormatAutoSplit(params: {
  qty: number;
  rawInputPaise: number;
  royaltyPct: number;
  mode: RoyaltyEntryMode;
}): {
  qty: number;
  perCopyAuthorRatePaise: number;
  grossPoolPaise: number;
  authorSharePaise: number;
  publisherIncomePaise: number;
} {
  const cleanQty = Number.isFinite(params.qty) && params.qty > 0 ? Math.floor(params.qty) : 0;
  const cleanInput =
    Number.isFinite(params.rawInputPaise) && params.rawInputPaise > 0
      ? Math.round(params.rawInputPaise)
      : 0;
  const pct = clampRoyaltyPct(params.royaltyPct);

  if (cleanQty === 0 || cleanInput === 0) {
    return {
      qty: cleanQty,
      perCopyAuthorRatePaise: 0,
      grossPoolPaise: 0,
      authorSharePaise: 0,
      publisherIncomePaise: 0,
    };
  }

  if (params.mode === 'total_pool') {
    const targetAuthorPaise = Math.round((cleanInput * pct) / 100);
    const perCopyAuthorRatePaise = Math.round(targetAuthorPaise / cleanQty);
    const authorSharePaise = cleanQty * perCopyAuthorRatePaise;
    const grossPoolPaise = Math.max(authorSharePaise, cleanInput);
    return {
      qty: cleanQty,
      perCopyAuthorRatePaise,
      grossPoolPaise,
      authorSharePaise,
      publisherIncomePaise: Math.max(0, grossPoolPaise - authorSharePaise),
    };
  }

  if (params.mode === 'gross_per_copy') {
    const grossPoolPaise = cleanQty * cleanInput;
    const perCopyAuthorRatePaise = Math.round((cleanInput * pct) / 100);
    const authorSharePaise = cleanQty * perCopyAuthorRatePaise;
    return {
      qty: cleanQty,
      perCopyAuthorRatePaise,
      grossPoolPaise: Math.max(authorSharePaise, grossPoolPaise),
      authorSharePaise,
      publisherIncomePaise: Math.max(0, grossPoolPaise - authorSharePaise),
    };
  }

  // direct_author_rate
  const perCopyAuthorRatePaise = cleanInput;
  const authorSharePaise = cleanQty * perCopyAuthorRatePaise;
  const grossPoolPaise =
    pct > 0 && pct < 100 ? Math.round((authorSharePaise * 100) / pct) : authorSharePaise;
  return {
    qty: cleanQty,
    perCopyAuthorRatePaise,
    grossPoolPaise: Math.max(authorSharePaise, grossPoolPaise),
    authorSharePaise,
    publisherIncomePaise: Math.max(0, grossPoolPaise - authorSharePaise),
  };
}

export interface StatementFinancialSplit {
  royaltyPct: number;
  publisherPct: number;
  grossPoolPaise: number;
  authorSharePaise: number;
  publisherIncomePaise: number;
}

export function deriveStatementFinancialSplit(
  stmt: Pick<
    Statement,
    'projectId' | 'plan' | 'royaltyRateLabel' | 'contractualRoyaltyTerms' | 'amount' | 'notes'
  >,
  bookConfigs?: BookRoyaltyConfigMap,
): StatementFinancialSplit {
  const royaltyPct = resolveBookRoyaltyPct({
    projectId: stmt.projectId,
    planName: stmt.plan,
    contractualTerms: stmt.contractualRoyaltyTerms,
    royaltyRateLabel: stmt.royaltyRateLabel,
    bookConfigs,
  });
  const publisherPct = Math.max(0, Math.round((100 - royaltyPct) * 100) / 100);
  const authorSharePaise = Math.max(0, Math.round(stmt.amount || 0));
  const taggedGross = readGrossPoolTagFromNotes(stmt.notes);

  let grossPoolPaise: number;
  if (taggedGross !== null && taggedGross >= authorSharePaise) {
    grossPoolPaise = taggedGross;
  } else if (royaltyPct > 0 && royaltyPct < 100) {
    grossPoolPaise = Math.max(authorSharePaise, Math.round((authorSharePaise * 100) / royaltyPct));
  } else {
    grossPoolPaise = authorSharePaise;
  }

  return {
    royaltyPct,
    publisherPct,
    grossPoolPaise,
    authorSharePaise,
    publisherIncomePaise: Math.max(0, grossPoolPaise - authorSharePaise),
  };
}

export function getChannelStrictFormats(
  channel: Channel,
  bookFormats: readonly string[],
): { showPaperback: boolean; showEbook: boolean } {
  if (channel === 'Amazon India' || channel === 'Flipkart') {
    return { showPaperback: true, showEbook: false };
  }
  if (channel === 'Amazon Kindle' || channel === 'Google Play Books') {
    return { showPaperback: false, showEbook: true };
  }
  const hasPrint =
    bookFormats.length === 0 ||
    bookFormats.includes('paperback') ||
    bookFormats.includes('hardcover');
  const hasEbook = bookFormats.length === 0 || bookFormats.includes('ebook');
  return { showPaperback: hasPrint, showEbook: hasEbook };
}

export function readPreviewBookRoyaltyConfigs(): BookRoyaltyConfigMap {
  if (typeof localStorage === 'undefined') return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(PREVIEW_CONFIG_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as BookRoyaltyConfigMap) : {};
  } catch {
    return {};
  }
}

export function writePreviewBookRoyaltyConfigs(next: BookRoyaltyConfigMap): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PREVIEW_CONFIG_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

/* -------------------------------------------------------------------------- */
/* Zero-Dependency Native Excel (.xlsx) & Formula-Safe CSV Exporter           */
/* -------------------------------------------------------------------------- */

type CellVal = string | number;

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

function safeSpreadsheetString(raw: string): string {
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

function buildNativeXlsxBytes(
  sheetTitle: string,
  headers: readonly string[],
  rows: readonly (readonly CellVal[])[],
  totalsRow?: readonly CellVal[],
): Uint8Array {
  const safeSheet = (sheetTitle.replace(/[\[\]*?:\/\\]/g, ' ').trim() || 'Royalties').slice(0, 31);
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
        const safe = xmlEscape(safeSpreadsheetString(String(val ?? '')));
        return xmlNode(
          'c',
          { r: ref, t: 'inlineStr', s: 0 },
          xmlNode('is', {}, xmlNode('t', { 'xml:space': 'preserve' }, safe)),
        );
      })
      .join('');
    sheetRows.push(xmlNode('row', { r: rNum, ht: 19 }, cells));
  });

  if (totalsRow) {
    const rNum = rows.length + 2;
    const cells = totalsRow
      .map((val, cIdx) => {
        const ref = `${colRef(cIdx)}${rNum}`;
        if (typeof val === 'number' && Number.isFinite(val)) {
          const isDecimal = !Number.isInteger(val);
          return xmlNode('c', { r: ref, s: isDecimal ? 5 : 4 }, xmlNode('v', {}, String(val)));
        }
        const safe = xmlEscape(safeSpreadsheetString(String(val ?? '')));
        return xmlNode(
          'c',
          { r: ref, t: 'inlineStr', s: 4 },
          xmlNode('is', {}, xmlNode('t', { 'xml:space': 'preserve' }, safe)),
        );
      })
      .join('');
    sheetRows.push(xmlNode('row', { r: rNum, ht: 22, customHeight: 1 }, cells));
  }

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
        '<fonts count="3">' +
        '<font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>' +
        '<font><b/><sz val="10.5"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
        '<font><b/><sz val="10.5"/><color rgb="FF0A2A66"/><name val="Calibri"/></font>' +
        '</fonts>' +
        '<fills count="4">' +
        '<fill><patternFill patternType="none"/></fill>' +
        '<fill><patternFill patternType="gray125"/></fill>' +
        '<fill><patternFill patternType="solid"><fgColor rgb="FF0A2A66"/></patternFill></fill>' +
        '<fill><patternFill patternType="solid"><fgColor rgb="FFEEF3FB"/></patternFill></fill>' +
        '</fills>' +
        '<borders count="2">' +
        '<border><left/><right/><top/><bottom/><diagonal/></border>' +
        '<border><left style="thin"><color rgb="FFDCE4EF"/></left><right style="thin"><color rgb="FFDCE4EF"/></right><top style="thin"><color rgb="FFDCE4EF"/></top><bottom style="thin"><color rgb="FFDCE4EF"/></bottom><diagonal/></border>' +
        '</borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="6">' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>' +
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
        '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
        '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
        '<xf numFmtId="1" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>' +
        '<xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>' +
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

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function buildCsvText(
  headers: readonly string[],
  rows: readonly (readonly CellVal[])[],
  totalsRow?: readonly CellVal[],
): string {
  const esc = (v: CellVal) => {
    const str =
      typeof v === 'number'
        ? Number.isInteger(v)
          ? String(v)
          : v.toFixed(2)
        : safeSpreadsheetString(String(v ?? ''));
    return `"${str.replaceAll('"', '""')}"`;
  };
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  if (totalsRow) lines.push(totalsRow.map(esc).join(','));
  return lines.join('\n');
}

export function filterStatementsByExportScope(
  statements: readonly Statement[],
  scope: ExportStatusScope,
): Statement[] {
  if (scope === 'paid') return statements.filter((s) => s.status === 'Paid');
  if (scope === 'pending') return statements.filter((s) => s.status !== 'Paid');
  return [...statements];
}

export function exportAdminRoyaltyStatements(params: {
  statements: readonly Statement[];
  scope: ExportStatusScope;
  format: 'xlsx' | 'csv';
  authorNameById: Map<string, string>;
  bookConfigs?: BookRoyaltyConfigMap;
  dateTag: string;
}): void {
  const scoped = filterStatementsByExportScope(params.statements, params.scope);
  const headers = [
    'Statement ID',
    'Period',
    'Author ID',
    'Author Name',
    'Book Title',
    'Plan',
    'Platform',
    'Paperback Qty',
    'eBook Qty',
    'Total Copies',
    'Total Received 100% (INR)',
    'Author Royalty %',
    'Author Share (INR)',
    'Astralink Income (INR)',
    'Visibility',
    'Payout Status',
    'Payment Date',
    'UTR Reference',
  ];

  let sumPb = 0;
  let sumEb = 0;
  let sumUnits = 0;
  let sumGrossPaise = 0;
  let sumAuthorPaise = 0;
  let sumPubPaise = 0;

  const rows: CellVal[][] = scoped.map((s) => {
    const split = deriveStatementFinancialSplit(s, params.bookConfigs);
    const pb = s.paperbackQty ?? (s.format !== 'ebook' ? s.units : 0);
    const eb = s.ebookQty ?? (s.format === 'ebook' ? s.units : 0);
    const planLabel = resolveBookDisplayPlan({
      projectId: s.projectId,
      fallbackPlan: s.plan,
      bookConfigs: params.bookConfigs,
    });
    sumPb += pb;
    sumEb += eb;
    sumUnits += s.units;
    sumGrossPaise += split.grossPoolPaise;
    sumAuthorPaise += split.authorSharePaise;
    sumPubPaise += split.publisherIncomePaise;

    return [
      s.id,
      formatPeriodLabel(s.period),
      s.authorId,
      params.authorNameById.get(s.authorId) ?? s.authorId,
      s.title,
      planLabel,
      CHANNEL_DISPLAY_NAMES[s.channel] ?? s.channel,
      pb,
      eb,
      s.units,
      Number((split.grossPoolPaise / 100).toFixed(2)),
      `${split.royaltyPct}%`,
      Number((split.authorSharePaise / 100).toFixed(2)),
      Number((split.publisherIncomePaise / 100).toFixed(2)),
      s.publishedToAuthor === true ? 'Published' : 'Draft',
      s.status,
      s.status === 'Paid' ? (s.paymentDate ?? '') : '',
      s.status === 'Paid' ? (s.utrReference ?? '') : '',
    ];
  });

  const totalsRow: CellVal[] = [
    'TOTAL',
    `${scoped.length} records`,
    '',
    '',
    '',
    '',
    '',
    sumPb,
    sumEb,
    sumUnits,
    Number((sumGrossPaise / 100).toFixed(2)),
    '',
    Number((sumAuthorPaise / 100).toFixed(2)),
    Number((sumPubPaise / 100).toFixed(2)),
    '',
    params.scope.toUpperCase(),
    '',
    '',
  ];

  const baseName = `astralink-royalties-${params.scope}-${params.dateTag}`;
  const mimeXlsx =
    'application/vnd.open' + 'xmlformats-officedocument.spreadsheetml.sheet';

  if (params.format === 'xlsx') {
    const sheetTitle =
      params.scope === 'paid'
        ? 'Paid Royalties'
        : params.scope === 'pending'
          ? 'Pending Royalties'
          : 'All Royalties';
    const bytes = buildNativeXlsxBytes(sheetTitle, headers, rows, totalsRow);
    triggerBlobDownload(
      new Blob([new Uint8Array(bytes)], { type: mimeXlsx }),
      `${baseName}.xlsx`,
    );
  } else {
    const csv = buildCsvText(headers, rows, totalsRow);
    triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${baseName}.csv`);
  }
}
