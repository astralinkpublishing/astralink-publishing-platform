import { jsPDF } from 'jspdf';
import type { Project } from '../projects/projectModel';
import {
  AGREEMENT_PREAMBLE_TEXT,
  DEFAULT_AGREEMENT_SETTINGS,
  PUBLISHING_TEAM_CONTACT,
  getAuthoritativePlan,
  resolveAgreementClauses,
  resolveMasterAnnexureText,
  resolveTerms,
  rightsLabels,
} from './agreementModel.ts';
import type {
  DemoAgreement,
  PublisherAgreementSettings,
} from './agreementModel.ts';

const NAVY: [number, number, number] = [10, 42, 102]; // Astralink Navy #0A2A66
const COPPER: [number, number, number] = [206, 108, 47]; // Signature Copper #CE6C2F
const INK: [number, number, number] = [28, 36, 52];
const MUTED: [number, number, number] = [85, 98, 119];
const RULE: [number, number, number] = [219, 224, 232];
const TINT: [number, number, number] = [248, 250, 252];
const SUCCESS: [number, number, number] = [15, 110, 68];
const SUCCESS_BG: [number, number, number] = [236, 249, 242];
const DRAFT_BG: [number, number, number] = [253, 244, 236];
const SIGNED_BG: [number, number, number] = [238, 243, 251];

export type PdfStatusCode = 'DRAFT' | 'PUBLISHER_SIGNED' | 'EXECUTED' | 'ARCHIVED';

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  return new Date(t).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  return new Date(t).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatMoneyPaise(paise?: number): string {
  if (typeof paise !== 'number' || !Number.isFinite(paise)) return '—';
  return `INR ${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function safeFilePart(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'book'
  );
}

/**
 * Strip characters outside WinAnsi/Latin-1 for jsPDF built-in Times font safety while preserving clean punctuation.
 */
function pdfSafeText(value: string): string {
  return String(value ?? '')
    .replace(/₹/g, 'INR ')
    .replace(/[•·]/g, ' - ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-');
}

export function resolveAgreementPdfStatus(a: DemoAgreement): {
  code: PdfStatusCode;
  label: string;
} {
  if (a.status === 'signed_and_executed') {
    return { code: 'EXECUTED', label: 'FULLY EXECUTED AGREEMENT' };
  }
  if (a.status === 'approved_by_admin' && a.execution?.publisherApprovedAt) {
    return { code: 'PUBLISHER_SIGNED', label: 'PUBLISHER SIGNED · AWAITING AUTHOR' };
  }
  if (a.status === 'cancelled') {
    return { code: 'ARCHIVED', label: 'ARCHIVED / CANCELLED' };
  }
  return { code: 'DRAFT', label: 'DRAFT — FOR REVIEW ONLY' };
}

async function rasterizeImageUrlToPng(
  url: string,
  width = 480,
  height = 140,
): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  if (!url) return null;
  if (url.startsWith('data:image/png;base64,')) return url;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        const scale = Math.min((width - 8) / img.width, (height - 8) / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function loadPublisherLogoPng(customLogoDataUrl?: string): Promise<string | null> {
  if (customLogoDataUrl && customLogoDataUrl.trim()) {
    const custom = await rasterizeImageUrlToPng(customLogoDataUrl.trim(), 520, 146);
    if (custom) return custom;
  }
  return loadAstralinkLogoPng();
}

async function loadAstralinkLogoPng(): Promise<string | null> {
  const baseUrl =
    typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL
      ? (import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL
      : '/';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const candidates = Array.from(
    new Set([
      `${normalizedBase}brand/astralink-horizontal.svg`,
      '/brand/astralink-horizontal.svg',
      '/author-portal/brand/astralink-horizontal.svg',
      '/admin/brand/astralink-horizontal.svg',
    ]),
  );
  for (const url of candidates) {
    const png = await rasterizeImageUrlToPng(url, 520, 146);
    if (png) return png;
  }
  return null;
}

function drawDraftWatermark(doc: jsPDF, pageWidth: number, pageHeight: number, statusCode: PdfStatusCode) {
  if (statusCode === 'EXECUTED') return;
  doc.saveGraphicsState();
  doc.setTextColor(242, 236, 232);
  doc.setFont('times', 'bold');
  doc.setFontSize(statusCode === 'DRAFT' ? 54 : 34);
  const text = statusCode === 'PUBLISHER_SIGNED' ? 'AWAITING AUTHOR' : 'DRAFT';
  doc.text(text, pageWidth / 2, pageHeight / 2 + 12, {
    align: 'center',
    angle: 35,
  });
  doc.restoreGraphicsState();
}

type ResolvedPublisherHeader = {
  publisherName: string;
  registeredAddress: string;
  gstin: string;
  registrationNumber: string;
  signatoryDesignation: string;
  email: string;
  phone: string;
  website: string;
  jurisdiction: string;
  contactLine: string;
};

function resolvePublisherHeader(
  settings: Partial<PublisherAgreementSettings> | undefined,
  embeddedMeta?: Partial<ResolvedPublisherHeader>,
): ResolvedPublisherHeader {
  const publisherName =
    embeddedMeta?.publisherName?.trim() ||
    settings?.publisherName?.trim() ||
    PUBLISHING_TEAM_CONTACT.publisherName;
  const registeredAddress =
    embeddedMeta?.registeredAddress?.trim() ||
    settings?.registeredAddress?.trim() ||
    PUBLISHING_TEAM_CONTACT.cityState;
  const gstin = embeddedMeta?.gstin?.trim() || settings?.gstin?.trim() || '';
  const registrationNumber = settings?.registrationNumber?.trim() || '';
  const signatoryDesignation = settings?.signatoryDesignation?.trim() || 'Authorized Signatory';
  const email =
    embeddedMeta?.email?.trim() ||
    settings?.publisherEmail?.trim() ||
    PUBLISHING_TEAM_CONTACT.email;
  const phone =
    embeddedMeta?.phone?.trim() ||
    settings?.publisherPhone?.trim() ||
    PUBLISHING_TEAM_CONTACT.phoneDisplay;
  const website =
    embeddedMeta?.website?.trim() ||
    settings?.publisherWebsite?.trim() ||
    'astralink.in';
  const jurisdiction =
    embeddedMeta?.jurisdiction?.trim() ||
    settings?.jurisdiction?.trim() ||
    'Jaipur, Rajasthan';
  const contactLine =
    [email, phone, website].filter(Boolean).join(' - ') ||
    embeddedMeta?.contactLine?.trim() ||
    settings?.publisherContact?.trim() ||
    `${PUBLISHING_TEAM_CONTACT.email} - ${PUBLISHING_TEAM_CONTACT.phoneDisplay}`;

  return {
    publisherName,
    registeredAddress,
    gstin,
    registrationNumber,
    signatoryDesignation,
    email,
    phone,
    website,
    jurisdiction,
    contactLine,
  };
}

function parseEmbeddedLegalHeader(legalText: string): {
  meta: Partial<ResolvedPublisherHeader>;
  body: string;
} {
  const meta: Partial<ResolvedPublisherHeader> = {};
  const lines = String(legalText ?? '').replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  let found = false;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      if (found) {
        i += 1;
        continue;
      }
      break;
    }
    const m = line.match(
      /^(Publisher|Registered address|GSTIN|Email|Phone|Website|Contact|Jurisdiction):\s*(.+)$/,
    );
    if (!m) break;
    found = true;
    const key = m[1];
    const val = m[2].trim();
    if (key === 'Publisher') meta.publisherName = val;
    else if (key === 'Registered address') meta.registeredAddress = val;
    else if (key === 'GSTIN') meta.gstin = val;
    else if (key === 'Email') meta.email = val;
    else if (key === 'Phone') meta.phone = val;
    else if (key === 'Website') meta.website = val;
    else if (key === 'Contact') meta.contactLine = val;
    else if (key === 'Jurisdiction') meta.jurisdiction = val;
    i += 1;
  }
  return { meta, body: (found ? lines.slice(i) : lines).join('\n').trim() };
}

function drawEditorialHeader(
  doc: jsPDF,
  margin: number,
  pageWidth: number,
  logoPng: string | null,
  statusLabel: string,
  statusCode: PdfStatusCode,
  pub: ResolvedPublisherHeader,
  referenceLine: string,
  firstPage: boolean,
): number {
  let y = 14;

  // Top Navy + Copper editorial double bar
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.95);
  doc.line(margin, 10, pageWidth - margin, 10);
  doc.setDrawColor(...COPPER);
  doc.setLineWidth(0.45);
  doc.line(margin, 11.4, margin + 46, 11.4);

  if (firstPage) {
    if (logoPng) {
      try {
        doc.addImage(logoPng, 'PNG', margin, y, 48, 13.5);
      } catch {
        doc.setFont('times', 'bold');
        doc.setFontSize(14);
        doc.setTextColor(...NAVY);
        doc.text(pdfSafeText(pub.publisherName.toUpperCase()), margin, y + 6);
      }
    } else {
      doc.setFont('times', 'bold');
      doc.setFontSize(14);
      doc.setTextColor(...NAVY);
      doc.text(pdfSafeText(pub.publisherName.toUpperCase()), margin, y + 6);
    }

    // Dynamic Publisher Identity on right (from Settings)
    const rightColW = 92;
    let rightY = y + 2.5;
    doc.setFont('times', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...NAVY);
    doc.text(pdfSafeText(pub.publisherName), pageWidth - margin, rightY, { align: 'right' });
    rightY += 3.8;

    doc.setFont('times', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    const addrLines = doc.splitTextToSize(pdfSafeText(pub.registeredAddress), rightColW).slice(0, 2);
    for (const line of addrLines) {
      doc.text(line, pageWidth - margin, rightY, { align: 'right' });
      rightY += 3.5;
    }
    if (pub.gstin || pub.registrationNumber) {
      const taxLine = [
        pub.gstin ? `GSTIN: ${pub.gstin}` : '',
        pub.registrationNumber ? `Reg. No: ${pub.registrationNumber}` : '',
      ]
        .filter(Boolean)
        .join('  |  ');
      doc.text(pdfSafeText(taxLine), pageWidth - margin, rightY, { align: 'right' });
      rightY += 3.5;
    }
    const contactLines = doc.splitTextToSize(pdfSafeText(pub.contactLine), rightColW).slice(0, 2);
    for (const line of contactLines) {
      doc.text(line, pageWidth - margin, rightY, { align: 'right' });
      rightY += 3.5;
    }

    y = Math.max(y + 18, rightY + 2);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.3);
    doc.line(margin, y, pageWidth - margin, y);
    y += 5;

    // Title Banner Card with Navy accent bar & Status Pill
    const bannerH = 15;
    doc.setFillColor(...TINT);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, pageWidth - margin * 2, bannerH, 'FD');
    doc.setFillColor(...NAVY);
    doc.rect(margin, y, 1.5, bannerH, 'F');

    doc.setFont('times', 'bold');
    doc.setFontSize(15.5);
    doc.setTextColor(...NAVY);
    doc.text('Book Publishing Agreement', margin + 5, y + 6.5);

    doc.setFont('times', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(pdfSafeText(referenceLine), margin + 5, y + 11.8);

    const badgeColor: [number, number, number] =
      statusCode === 'EXECUTED'
        ? SUCCESS
        : statusCode === 'PUBLISHER_SIGNED'
          ? NAVY
          : statusCode === 'ARCHIVED'
            ? [165, 45, 45]
            : COPPER;
    const badgeBg: [number, number, number] =
      statusCode === 'EXECUTED'
        ? SUCCESS_BG
        : statusCode === 'PUBLISHER_SIGNED'
          ? SIGNED_BG
          : DRAFT_BG;

    const cleanStatus = pdfSafeText(statusLabel);
    doc.setFont('times', 'bold');
    doc.setFontSize(7.5);
    const badgeW = Math.min(68, doc.getTextWidth(cleanStatus) + 6);
    const badgeX = pageWidth - margin - badgeW - 3.5;
    doc.setFillColor(...badgeBg);
    doc.setDrawColor(...badgeColor);
    doc.setLineWidth(0.3);
    doc.rect(badgeX, y + 4.2, badgeW, 6.4, 'FD');
    doc.setTextColor(...badgeColor);
    doc.text(cleanStatus, badgeX + badgeW / 2, y + 8.3, { align: 'center' });

    return y + bannerH + 6;
  }

  // Running header on continuation pages
  doc.setFont('times', 'italic');
  doc.setFontSize(8.2);
  doc.setTextColor(...MUTED);
  doc.text(pdfSafeText(`${pub.publisherName} - Book Publishing Agreement`), margin, y + 2);
  doc.text(pdfSafeText(statusLabel), pageWidth - margin, y + 2, { align: 'right' });
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.25);
  doc.line(margin, y + 4.5, pageWidth - margin, y + 4.5);
  return y + 10;
}

function drawPartiesBlock(
  doc: jsPDF,
  margin: number,
  contentWidth: number,
  y: number,
  pub: ResolvedPublisherHeader,
  author: {
    authorId?: string | null;
    name: string;
    penName?: string;
    phone?: string;
    govtId?: string;
    email?: string;
    address?: string;
  },
): number {
  const gap = 6;
  const colW = (contentWidth - gap) / 2;
  const leftX = margin;
  const rightX = margin + colW + gap;

  const pubLines = [
    pub.registeredAddress,
    [pub.gstin ? `GSTIN: ${pub.gstin}` : '', pub.registrationNumber ? `Reg: ${pub.registrationNumber}` : '']
      .filter(Boolean)
      .join(' | '),
    pub.contactLine,
  ]
    .filter(Boolean)
    .flatMap((l) => doc.splitTextToSize(pdfSafeText(l), colW - 8));

  const authorLines = [
    [author.authorId ? `Author ID: ${author.authorId}` : '', author.govtId ? `ID / PAN: ${author.govtId}` : '']
      .filter(Boolean)
      .join(' | '),
    author.penName ? `Pen Name: ${author.penName}` : '',
    [author.phone || '', author.email || ''].filter(Boolean).join(' | '),
    author.address ? `Address: ${author.address}` : '',
  ]
    .filter(Boolean)
    .flatMap((l) => doc.splitTextToSize(pdfSafeText(l), colW - 8));

  const maxLines = Math.max(pubLines.length, authorLines.length, 2);
  const boxH = Math.max(24, 14 + maxLines * 3.8);

  // Left card: Publisher
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.3);
  doc.rect(leftX, y, colW, boxH, 'FD');

  doc.setFont('times', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...COPPER);
  doc.text('PUBLISHER', leftX + 4, y + 4.8);

  doc.setFont('times', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(...NAVY);
  doc.text(pdfSafeText(pub.publisherName), leftX + 4, y + 9.5);

  doc.setFont('times', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...MUTED);
  let ly = y + 13.5;
  for (const line of pubLines) {
    doc.text(line, leftX + 4, ly);
    ly += 3.7;
  }

  // Right card: Author
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...RULE);
  doc.rect(rightX, y, colW, boxH, 'FD');

  doc.setFont('times', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...COPPER);
  doc.text('AUTHOR', rightX + 4, y + 4.8);

  doc.setFont('times', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(...NAVY);
  doc.text(pdfSafeText(author.name || 'Author'), rightX + 4, y + 9.5);

  doc.setFont('times', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...MUTED);
  let ry = y + 13.5;
  for (const line of authorLines) {
    doc.text(line, rightX + 4, ry);
    ry += 3.7;
  }

  return y + boxH + 5;
}

export async function buildAgreementPdfDocument(
  a: DemoAgreement,
  project: Project,
  authorName: string,
  settings: PublisherAgreementSettings = DEFAULT_AGREEMENT_SETTINGS,
): Promise<jsPDF> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const terms = resolveTerms(a);
  const clauses = resolveAgreementClauses(a, settings);
  const planSpec = getAuthoritativePlan(a.snapshot.plan);
  const statusInfo = resolveAgreementPdfStatus(a);
  const pub = resolvePublisherHeader(settings);

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 18;
  const contentWidth = pageWidth - margin * 2;
  const bottomSafeY = pageHeight - 22;

  const logoPng = await loadAstralinkLogoPng();
  const pubSigPng = a.execution?.publisherSignatureDataUrl
    ? await rasterizeImageUrlToPng(a.execution.publisherSignatureDataUrl, 420, 120)
    : null;
  const authorSigPng = a.execution?.authorSignatureDataUrl
    ? await rasterizeImageUrlToPng(a.execution.authorSignatureDataUrl, 420, 120)
    : null;

  const agreedFee =
    a.planPrice ||
    (typeof a.agreedTotalInr === 'number'
      ? `INR ${Math.round(a.agreedTotalInr).toLocaleString('en-IN')}`
      : `INR ${planSpec.basePriceInr.toLocaleString('en-IN')}`);

  const refLine = `Ref: ${a.id} - Revision ${a.snapshot.revision} - Jurisdiction: ${pub.jurisdiction}`;

  let y = drawEditorialHeader(
    doc,
    margin,
    pageWidth,
    logoPng,
    statusInfo.label,
    statusInfo.code,
    pub,
    refLine,
    true,
  );
  drawDraftWatermark(doc, pageWidth, pageHeight, statusInfo.code);

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm <= bottomSafeY) return;
    doc.addPage();
    y = drawEditorialHeader(
      doc,
      margin,
      pageWidth,
      logoPng,
      statusInfo.label,
      statusInfo.code,
      pub,
      refLine,
      false,
    );
    drawDraftWatermark(doc, pageWidth, pageHeight, statusInfo.code);
  };

  const sectionHeading = (title: string) => {
    ensureSpace(14);
    y += 2;
    doc.setFillColor(...COPPER);
    doc.rect(margin, y - 3.4, 1.4, 4, 'F');
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...NAVY);
    doc.text(pdfSafeText(title), margin + 3.5, y);
    y += 2;
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.25);
    doc.line(margin, y, pageWidth - margin, y);
    y += 5;
  };

  // Parties block
  y = drawPartiesBlock(doc, margin, contentWidth, y, pub, {
    name: a.authorDetails?.fullName || authorName,
    penName: a.authorDetails?.penName,
    email: a.authorEmail || a.execution?.authorSignerEmail,
    address: a.authorDetails?.address,
  });

  // Preamble
  doc.setFont('times', 'italic');
  doc.setFontSize(9.2);
  doc.setTextColor(...INK);
  const preambleLines = doc.splitTextToSize(pdfSafeText(AGREEMENT_PREAMBLE_TEXT), contentWidth);
  ensureSpace(preambleLines.length * 4.2 + 4);
  doc.text(preambleLines, margin, y);
  y += preambleLines.length * 4.2 + 4;

  // SECTION 1: COMMERCIAL SCHEDULE
  sectionHeading('1. Book Details & Selected Publishing Plan');

  const scheduleRows: [string, string][] = [
    ['Agreement Reference', `${a.id} (Revision ${a.snapshot.revision})`],
    ['Effective / Capture Date', formatDate(a.execution?.authorSignedAt || a.snapshot.capturedAt)],
    ['Work Title', a.snapshot.title || project.title],
    ['Publishing Plan', `${a.snapshot.plan} (${agreedFee})`],
    ['Payment Schedule', a.paymentScheduleNote || 'Confirmed upon agreement execution'],
    ['Royalty Terms', `${terms.royaltyPrintPct}% Print / ${terms.royaltyEbookPct}% eBook Net Profit`],
    ['Complimentary Copies', `${terms.authorCopiesIncluded} author copies`],
    ['Publishing Rights', rightsLabels[terms.rightsType]],
    ['Term & Territory', `${terms.termYears} years - ${terms.territory}`],
    ['Estimated Timeline', a.publishingTimeline || planSpec.publishingTimeline],
  ];

  const colLabelW = 48;
  const colValueW = contentWidth - colLabelW - 4;
  for (const [idx, [label, value]] of scheduleRows.entries()) {
    const valLines = doc.splitTextToSize(pdfSafeText(value), colValueW);
    const rowH = Math.max(6.2, valLines.length * 4.2 + 2.4);
    ensureSpace(rowH + 1);
    if (idx % 2 === 0) {
      doc.setFillColor(...TINT);
      doc.rect(margin, y - 3.6, contentWidth, rowH, 'F');
    }
    doc.setFont('times', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...MUTED);
    doc.text(pdfSafeText(label), margin + 2, y + 0.3);
    doc.setFont('times', 'normal');
    doc.setTextColor(...INK);
    doc.text(valLines, margin + colLabelW, y + 0.3);
    y += rowH;
  }
  y += 4;

  // Included Services & Deliverables
  const services = a.includedServices?.length ? a.includedServices : [...planSpec.includedServices];
  const deliverables = terms.deliverables.length ? terms.deliverables : [...planSpec.deliverables];

  ensureSpace(12);
  doc.setFont('times', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...NAVY);
  doc.text('Included Services', margin, y);
  y += 4.5;
  doc.setFont('times', 'normal');
  doc.setFontSize(9.1);
  doc.setTextColor(...INK);
  for (const svc of services) {
    const lines = doc.splitTextToSize(`-  ${pdfSafeText(svc)}`, contentWidth - 4);
    ensureSpace(lines.length * 4.2 + 1);
    doc.text(lines, margin + 2, y);
    y += lines.length * 4.2 + 0.7;
  }

  y += 2;
  ensureSpace(10);
  doc.setFont('times', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...NAVY);
  doc.text('Contracted Deliverables', margin, y);
  y += 4.5;
  doc.setFont('times', 'normal');
  doc.setFontSize(9.1);
  doc.setTextColor(...INK);
  for (const item of deliverables) {
    const lines = doc.splitTextToSize(`-  ${pdfSafeText(item)}`, contentWidth - 4);
    ensureSpace(lines.length * 4.2 + 1);
    doc.text(lines, margin + 2, y);
    y += lines.length * 4.2 + 0.7;
  }
  y += 3;

  // SECTION 2: PUBLISHING TERMS & LEGAL CLAUSES
  sectionHeading(`2. Publishing Rights & Standard Terms (v${settings.defaultTermsVersion ?? 1})`);
  for (const clause of clauses) {
    const bodyLines = doc.splitTextToSize(pdfSafeText(clause.body), contentWidth);
    ensureSpace(8 + bodyLines.length * 4.2);
    doc.setFont('times', 'bold');
    doc.setFontSize(9.8);
    doc.setTextColor(...NAVY);
    doc.text(pdfSafeText(clause.heading), margin, y);
    y += 4.4;
    doc.setFont('times', 'normal');
    doc.setFontSize(9.3);
    doc.setTextColor(...INK);
    doc.text(bodyLines, margin, y);
    y += bodyLines.length * 4.2 + 3.2;
  }

  // SECTION 3: SPECIAL CONDITIONS / ADDENDUM
  const hasLegacyAddendum = Boolean(a.approvedAddendumPoints || terms.specialClauses);
  if (hasLegacyAddendum) {
    sectionHeading('3. Promotional Discount & Agreed Variations');
    doc.setFont('times', 'normal');
    doc.setFontSize(9.3);
    doc.setTextColor(...INK);
    if (a.approvedAddendumPoints) {
      const lines = doc.splitTextToSize(pdfSafeText(a.approvedAddendumPoints), contentWidth);
      ensureSpace(lines.length * 4.3 + 3);
      doc.text(lines, margin, y);
      y += lines.length * 4.3 + 2.5;
    }
    if (terms.specialClauses) {
      const lines = doc.splitTextToSize(pdfSafeText(terms.specialClauses), contentWidth);
      ensureSpace(lines.length * 4.3 + 3);
      doc.text(lines, margin, y);
      y += lines.length * 4.3 + 2.5;
    }
  }

  // EXECUTION & SIGNATURES
  sectionHeading(`${hasLegacyAddendum ? '4' : '3'}. Execution & Electronic Acceptance`);
  ensureSpace(64);

  const boxGap = 8;
  const boxW = (contentWidth - boxGap) / 2;
  const boxH = 48;
  const leftX = margin;
  const rightX = margin + boxW + boxGap;

  // Publisher signature card
  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.35);
  doc.setFillColor(255, 255, 255);
  doc.rect(leftX, y, boxW, boxH, 'FD');

  doc.setFont('times', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...NAVY);
  doc.text(pdfSafeText(`FOR ${pub.publisherName.toUpperCase()} (PUBLISHER)`), leftX + 4, y + 6);

  if (a.execution?.publisherApprovedAt) {
    if (pubSigPng) {
      try {
        doc.addImage(pubSigPng, 'PNG', leftX + 4, y + 8.5, 44, 13);
      } catch {
        // Fallback to printed name below
      }
    }
    doc.setFont('times', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text(pdfSafeText(a.execution.publisherSignerName || settings.signatoryName || 'Authorized Signatory'), leftX + 4, y + 27);
    doc.setFont('times', 'normal');
    doc.setFontSize(8.3);
    doc.setTextColor(...MUTED);
    doc.text(
      pdfSafeText(a.execution.publisherSignatoryDesignation || settings.signatoryDesignation || 'Authorized Signatory'),
      leftX + 4,
      y + 32,
    );
    doc.text(`Signed: ${formatDateTime(a.execution.publisherApprovedAt)}`, leftX + 4, y + 37.5);
    doc.text('Status: Publisher electronic acceptance recorded', leftX + 4, y + 42.5);
  } else {
    doc.setFont('times', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED);
    doc.text('Pending Publisher electronic signature (Draft)', leftX + 4, y + 24);
  }

  // Author signature card
  doc.setDrawColor(...RULE);
  doc.setFillColor(255, 255, 255);
  doc.rect(rightX, y, boxW, boxH, 'FD');

  doc.setFont('times', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...NAVY);
  doc.text('FOR THE AUTHOR', rightX + 4, y + 6);

  if (a.status === 'signed_and_executed' && a.execution?.authorSignedAt) {
    if (authorSigPng) {
      try {
        doc.addImage(authorSigPng, 'PNG', rightX + 4, y + 8.5, 44, 13);
      } catch {
        // Fallback to printed name below
      }
    }
    doc.setFont('times', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text(pdfSafeText(a.execution.authorSignerName || authorName), rightX + 4, y + 27);
    doc.setFont('times', 'normal');
    doc.setFontSize(8.3);
    doc.setTextColor(...MUTED);
    doc.text(pdfSafeText(a.execution.authorSignerEmail || a.authorEmail || ''), rightX + 4, y + 32);
    doc.text(`Signed: ${formatDateTime(a.execution.authorSignedAt)}`, rightX + 4, y + 37.5);
    if (a.execution.verificationCode) {
      doc.text(`Ref: ${a.execution.verificationCode}`, rightX + 4, y + 42.5);
    }
  } else {
    doc.setFont('times', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED);
    doc.text('Pending Author electronic signature (Draft)', rightX + 4, y + 24);
  }

  y += boxH + 6;

  // Honest Electronic Acceptance Notice
  ensureSpace(18);
  doc.setFillColor(...TINT);
  doc.setDrawColor(...RULE);
  doc.rect(margin, y, contentWidth, 14, 'FD');
  doc.setFont('times', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  const attestation =
    'Electronic Acceptance Record: Executed via authenticated first-party electronic acceptance under Section 10A of the Information Technology Act, 2000 (India). This record is not a certified digital signature or Aadhaar eSign.' +
    (a.execution?.verificationCode
      ? ` Verification Reference: ${a.execution.verificationCode}${a.execution.certificateHash ? ` - ${a.execution.certificateHash}` : ''}.`
      : '');
  const attLines = doc.splitTextToSize(pdfSafeText(attestation), contentWidth - 6);
  doc.text(attLines, margin + 3, y + 4.8);

  // Page numbering & Confidentiality footer across all pages
  const totalPages = doc.getNumberOfPages();
  const footerTag = statusInfo.code === 'EXECUTED' ? 'EXECUTED' : 'DRAFT';
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.25);
    doc.line(margin, pageHeight - 15, pageWidth - margin, pageHeight - 15);
    doc.setFont('times', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(
      pdfSafeText(`Confidential - ${pub.publisherName} - Agreement ${a.id} (Rev ${a.snapshot.revision}) - ${footerTag}`),
      margin,
      pageHeight - 10,
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 10, {
      align: 'right',
    });
  }

  return doc;
}

export async function downloadAgreementPdf(
  a: DemoAgreement,
  project: Project,
  authorName?: string,
  settings: PublisherAgreementSettings = DEFAULT_AGREEMENT_SETTINGS,
) {
  const resolvedAuthorName = authorName?.trim() || a.authorDetails?.fullName || project.authorId;
  const doc = await buildAgreementPdfDocument(a, project, resolvedAuthorName, settings);
  const statusSuffix =
    a.status === 'signed_and_executed'
      ? 'executed'
      : a.status === 'approved_by_admin'
        ? 'publisher-signed'
        : 'draft';
  const fileName = `astralink-agreement-${safeFilePart(a.snapshot.title || project.title)}-rev${a.snapshot.revision}-${statusSuffix}.pdf`;
  doc.save(fileName);
}

export type CanonicalAgreementPdfInput = {
  agreementId: string;
  revision: number;
  authorId?: string | null;
  bookTitle: string;
  bookLanguage?: string;
  bookGenre?: string;
  manuscriptSummary?: string;
  authorName: string;
  authorEmail?: string;
  authorPhone?: string;
  authorGovtId?: string;
  penName?: string;
  billingAddress?: string;
  planName: string;
  basePricePaise?: number;
  agreedAmountPaise?: number;
  includedAuthorCopies?: number;
  royaltyTerms?: string;
  publishingTimeline?: string;
  paymentScheduleSummary?: string;
  installments?: Array<{ label: string; amountPaise: number; trigger?: string; dueDate?: string | null }>;
  includedServices?: string[];
  deliverables?: string[];
  customRequirements?: string;
  specialConditions?: string;
  variations?: Array<[string, string]>;
  legalText: string;
  executed: boolean;
  publisherSignature?: { typedName: string; verifiedEmail?: string; signedAt?: string } | null;
  authorSignature?: { typedName: string; verifiedEmail?: string; signedAt?: string } | null;
  settings?: PublisherAgreementSettings;
};

/**
 * Generate a premium Draft or Executed PDF directly from a canonical agreement review / request
 * so both Admin (while preparing/sending) and Author (while reviewing) can download a crisp PDF.
 */
export async function buildCanonicalAgreementPdfDocument(
  input: CanonicalAgreementPdfInput,
): Promise<jsPDF> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const { meta: embeddedMeta, body: cleanLegalBody } = parseEmbeddedLegalHeader(input.legalText);
  const pub = resolvePublisherHeader(input.settings, embeddedMeta);

  const statusCode: PdfStatusCode = input.executed
    ? 'EXECUTED'
    : input.publisherSignature
      ? 'PUBLISHER_SIGNED'
      : 'DRAFT';
  const statusLabel =
    statusCode === 'EXECUTED'
      ? 'FULLY EXECUTED AGREEMENT'
      : statusCode === 'PUBLISHER_SIGNED'
        ? 'PUBLISHER SIGNED · AWAITING AUTHOR'
        : 'DRAFT — FOR REVIEW ONLY';

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 18;
  const contentWidth = pageWidth - margin * 2;
  const bottomSafeY = pageHeight - 22;

  const logoPng = await loadPublisherLogoPng(input.settings?.publisherLogoDataUrl);
  const refLine = `Ref: ${input.agreementId} - Revision ${input.revision} - Jurisdiction: ${pub.jurisdiction}`;

  let y = drawEditorialHeader(
    doc,
    margin,
    pageWidth,
    logoPng,
    statusLabel,
    statusCode,
    pub,
    refLine,
    true,
  );
  drawDraftWatermark(doc, pageWidth, pageHeight, statusCode);

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm <= bottomSafeY) return;
    doc.addPage();
    y = drawEditorialHeader(
      doc,
      margin,
      pageWidth,
      logoPng,
      statusLabel,
      statusCode,
      pub,
      refLine,
      false,
    );
    drawDraftWatermark(doc, pageWidth, pageHeight, statusCode);
  };

  const sectionHeading = (title: string) => {
    ensureSpace(14);
    y += 2;
    doc.setFillColor(...COPPER);
    doc.rect(margin, y - 3.4, 1.4, 4, 'F');
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...NAVY);
    doc.text(pdfSafeText(title), margin + 3.5, y);
    y += 2;
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.25);
    doc.line(margin, y, pageWidth - margin, y);
    y += 5;
  };

  // Parties Block (Publisher + Author Profile Details)
  y = drawPartiesBlock(doc, margin, contentWidth, y, pub, {
    authorId: input.authorId,
    name: input.authorName,
    penName: input.penName,
    phone: input.authorPhone,
    govtId: input.authorGovtId,
    email: input.authorEmail,
    address: input.billingAddress,
  });

  // Section 1: Book & Selected Publishing Plan Details
  sectionHeading('1. Book Details & Selected Publishing Plan');
  const scheduleRows: [string, string][] = [
    ['Book Title', input.bookTitle],
    ...(input.bookLanguage ? [['Book Language', input.bookLanguage] as [string, string]] : []),
    ...(input.bookGenre ? [['Book Genre', input.bookGenre] as [string, string]] : []),
    ...(input.manuscriptSummary ? [['Book / Manuscript Details', input.manuscriptSummary] as [string, string]] : []),
    ['Selected Publishing Plan', input.planName],
    ...(typeof input.basePricePaise === 'number' ? [['Plan List Price', formatMoneyPaise(input.basePricePaise)] as [string, string]] : []),
    ...(typeof input.agreedAmountPaise === 'number' ? [['Agreed Publishing Total', formatMoneyPaise(input.agreedAmountPaise)] as [string, string]] : []),
    ...(input.paymentScheduleSummary ? [['Payment Schedule', input.paymentScheduleSummary] as [string, string]] : []),
    ...(input.installments ?? []).map((inst): [string, string] => [
      inst.label,
      [formatMoneyPaise(inst.amountPaise), inst.dueDate, inst.trigger].filter(Boolean).join(' - '),
    ]),
    ...(typeof input.includedAuthorCopies === 'number'
      ? [['Complimentary Author Copies', `${input.includedAuthorCopies} copies`] as [string, string]]
      : []),
    ...(input.royaltyTerms ? [['Royalty Terms', input.royaltyTerms] as [string, string]] : []),
    ...(input.publishingTimeline ? [['Estimated Timeline', input.publishingTimeline] as [string, string]] : []),
    ...(input.customRequirements ? [['Author Requirements', input.customRequirements] as [string, string]] : []),
  ];

  const colLabelW = 50;
  const colValueW = contentWidth - colLabelW - 4;
  for (const [idx, [label, value]] of scheduleRows.entries()) {
    const valLines = doc.splitTextToSize(pdfSafeText(value), colValueW);
    const rowH = Math.max(6.2, valLines.length * 4.2 + 2.4);
    ensureSpace(rowH + 1);
    if (idx % 2 === 0) {
      doc.setFillColor(...TINT);
      doc.rect(margin, y - 3.6, contentWidth, rowH, 'F');
    }
    doc.setFont('times', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...MUTED);
    doc.text(pdfSafeText(label), margin + 2, y + 0.3);
    doc.setFont('times', 'normal');
    doc.setTextColor(...INK);
    doc.text(valLines, margin + colLabelW, y + 0.3);
    y += rowH;
  }
  y += 3;

  const services = (input.includedServices ?? []).filter(Boolean);
  const deliverables = (input.deliverables ?? []).filter(Boolean);
  if (services.length > 0) {
    ensureSpace(10);
    doc.setFont('times', 'bold');
    doc.setFontSize(9.4);
    doc.setTextColor(...NAVY);
    doc.text('Included Services', margin, y);
    y += 4.4;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...INK);
    for (const svc of services) {
      const lines = doc.splitTextToSize(`-  ${pdfSafeText(svc)}`, contentWidth - 4);
      ensureSpace(lines.length * 4.1 + 1);
      doc.text(lines, margin + 2, y);
      y += lines.length * 4.1 + 0.6;
    }
    y += 2;
  }
  if (deliverables.length > 0) {
    ensureSpace(10);
    doc.setFont('times', 'bold');
    doc.setFontSize(9.4);
    doc.setTextColor(...NAVY);
    doc.text('Deliverables', margin, y);
    y += 4.4;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...INK);
    for (const item of deliverables) {
      const lines = doc.splitTextToSize(`-  ${pdfSafeText(item)}`, contentWidth - 4);
      ensureSpace(lines.length * 4.1 + 1);
      doc.text(lines, margin + 2, y);
      y += lines.length * 4.1 + 0.6;
    }
    y += 2;
  }

  // Section 2: Publishing Rights & Standard Terms
  sectionHeading('2. Publishing Rights & Standard Terms');
  const fallbackMasterText = resolveMasterAnnexureText(input.settings);
  const rawLines = (cleanLegalBody || fallbackMasterText || 'Standard publishing terms will be finalized before signing.')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of rawLines) {
    if (/^(?:Annexure B\b|2\.\s*(?:Annexure|Publishing Rights))/i.test(line)) continue;
    const isSubheading = /^\d{1,2}\.\s/.test(line) && line.length <= 160;
    const wrapped = doc.splitTextToSize(pdfSafeText(line), contentWidth);
    ensureSpace(wrapped.length * 4.2 + (isSubheading ? 5 : 2));
    if (isSubheading) {
      y += 1.5;
      doc.setFont('times', 'bold');
      doc.setFontSize(9.8);
      doc.setTextColor(...NAVY);
      doc.text(wrapped, margin, y);
      y += wrapped.length * 4.3 + 1;
    } else {
      doc.setFont('times', 'normal');
      doc.setFontSize(9.2);
      doc.setTextColor(...INK);
      doc.text(wrapped, margin, y);
      y += wrapped.length * 4.2 + 2;
    }
  }

  // Optional Section 3: Promotional Discount & Agreed Variations
  const variations = [
    ...(input.variations ?? []),
    ...(input.specialConditions ? [['Special Conditions', input.specialConditions] as [string, string]] : []),
  ];
  if (variations.length > 0) {
    sectionHeading('3. Promotional Discount & Agreed Variations');
    for (const [idx, [label, val]] of variations.entries()) {
      const valLines = doc.splitTextToSize(pdfSafeText(val), colValueW);
      const rowH = Math.max(6.2, valLines.length * 4.2 + 2.4);
      ensureSpace(rowH + 1);
      if (idx % 2 === 0) {
        doc.setFillColor(...TINT);
        doc.rect(margin, y - 3.6, contentWidth, rowH, 'F');
      }
      doc.setFont('times', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(...MUTED);
      doc.text(pdfSafeText(label), margin + 2, y + 0.3);
      doc.setFont('times', 'normal');
      doc.setTextColor(...INK);
      doc.text(valLines, margin + colLabelW, y + 0.3);
      y += rowH;
    }
    y += 3;
  }

  // Execution & Signatures
  sectionHeading(`${variations.length > 0 ? '4' : '3'}. Execution & Electronic Acceptance`);
  ensureSpace(62);
  const boxGap = 8;
  const boxW = (contentWidth - boxGap) / 2;
  const boxH = 44;
  const leftX = margin;
  const rightX = margin + boxW + boxGap;

  // Publisher card
  doc.setDrawColor(...RULE);
  doc.setFillColor(255, 255, 255);
  doc.rect(leftX, y, boxW, boxH, 'FD');
  doc.setFont('times', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...NAVY);
  doc.text(pdfSafeText(`FOR ${pub.publisherName.toUpperCase()} (PUBLISHER)`), leftX + 4, y + 6);
  const pubSigImg =
    input.settings?.adminSignatureDataUrl && (input.publisherSignature?.typedName || input.executed)
      ? await rasterizeImageUrlToPng(input.settings.adminSignatureDataUrl, 360, 110)
      : null;
  if (input.publisherSignature?.typedName) {
    if (pubSigImg) {
      try {
        doc.addImage(pubSigImg, 'PNG', leftX + 4, y + 8, 38, 10.5);
      } catch {
        doc.setFont('times', 'italic');
        doc.setFontSize(13);
        doc.setTextColor(...NAVY);
        doc.text(pdfSafeText(input.publisherSignature.typedName), leftX + 4, y + 17);
      }
    } else {
      doc.setFont('times', 'italic');
      doc.setFontSize(13);
      doc.setTextColor(...NAVY);
      doc.text(pdfSafeText(input.publisherSignature.typedName), leftX + 4, y + 17);
    }
    doc.setDrawColor(...RULE);
    doc.line(leftX + 4, y + 19.5, leftX + boxW - 4, y + 19.5);
    doc.setFont('times', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...INK);
    doc.text(pdfSafeText(input.publisherSignature.typedName), leftX + 4, y + 25);
    doc.setFont('times', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    if (input.publisherSignature.verifiedEmail) {
      doc.text(pdfSafeText(input.publisherSignature.verifiedEmail), leftX + 4, y + 30);
    }
    if (input.publisherSignature.signedAt) {
      doc.text(`Signed: ${formatDateTime(input.publisherSignature.signedAt)}`, leftX + 4, y + 35);
    }
  } else {
    doc.setFont('times', 'italic');
    doc.setFontSize(8.8);
    doc.setTextColor(...MUTED);
    doc.text('Pending Publisher electronic signature (Draft)', leftX + 4, y + 23);
  }

  // Author card
  doc.setDrawColor(...RULE);
  doc.setFillColor(255, 255, 255);
  doc.rect(rightX, y, boxW, boxH, 'FD');
  doc.setFont('times', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...NAVY);
  doc.text('FOR THE AUTHOR', rightX + 4, y + 6);
  if (input.authorSignature?.typedName) {
    doc.setFont('times', 'italic');
    doc.setFontSize(13);
    doc.setTextColor(...NAVY);
    doc.text(pdfSafeText(input.authorSignature.typedName), rightX + 4, y + 17);
    doc.setDrawColor(...RULE);
    doc.line(rightX + 4, y + 19.5, rightX + boxW - 4, y + 19.5);
    doc.setFont('times', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...INK);
    doc.text(pdfSafeText(input.authorSignature.typedName), rightX + 4, y + 25);
    doc.setFont('times', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    if (input.authorSignature.verifiedEmail) {
      doc.text(pdfSafeText(input.authorSignature.verifiedEmail), rightX + 4, y + 30);
    }
    if (input.authorSignature.signedAt) {
      doc.text(`Signed: ${formatDateTime(input.authorSignature.signedAt)}`, rightX + 4, y + 35);
    }
  } else {
    doc.setFont('times', 'italic');
    doc.setFontSize(8.8);
    doc.setTextColor(...MUTED);
    doc.text('Pending Author electronic signature (Draft)', rightX + 4, y + 23);
  }

  y += boxH + 6;
  ensureSpace(16);
  doc.setFillColor(...TINT);
  doc.setDrawColor(...RULE);
  doc.rect(margin, y, contentWidth, 13, 'FD');
  doc.setFont('times', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...MUTED);
  const att = input.executed
    ? 'Electronic Acceptance Record: Executed via authenticated first-party electronic acceptance under Section 10A of the Information Technology Act, 2000 (India). Not a certified digital signature or Aadhaar eSign.'
    : 'DRAFT COPY FOR REVIEW ONLY: This preview is generated for review prior to final electronic execution under Section 10A of the Information Technology Act, 2000 (India).';
  doc.text(doc.splitTextToSize(pdfSafeText(att), contentWidth - 6), margin + 3, y + 4.5);

  const totalPages = doc.getNumberOfPages();
  const footerTag = statusCode === 'EXECUTED' ? 'EXECUTED' : 'DRAFT';
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.25);
    doc.line(margin, pageHeight - 15, pageWidth - margin, pageHeight - 15);
    doc.setFont('times', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(
      pdfSafeText(`Confidential - ${pub.publisherName} - ${input.agreementId} (Rev ${input.revision}) - ${footerTag}`),
      margin,
      pageHeight - 10,
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 10, {
      align: 'right',
    });
  }

  return doc;
}

export async function buildCanonicalAgreementPdfBlob(
  input: CanonicalAgreementPdfInput,
): Promise<Blob> {
  const doc = await buildCanonicalAgreementPdfDocument(input);
  return doc.output('blob');
}

export async function downloadCanonicalAgreementDraftPdf(
  input: CanonicalAgreementPdfInput,
) {
  const doc = await buildCanonicalAgreementPdfDocument(input);
  const statusSuffix = input.executed
    ? 'executed'
    : input.publisherSignature
      ? 'review-draft'
      : 'draft';
  const fileName = `astralink-agreement-${safeFilePart(input.bookTitle)}-rev${input.revision}-${statusSuffix}.pdf`;
  doc.save(fileName);
}
