import { jsPDF } from 'jspdf';
import { CHANNEL_DISPLAY_NAMES, formatPeriodLabel } from './royaltyModel';
import type { Channel, SettlementBatch, Statement } from './royaltyModel';
import type { AuthorEarningsRow } from '../portal/authorPortalModel';
import {
  deriveStatementFinancialSplit,
  resolveBookDisplayPlan,
  resolveBookRoyaltyPct,
  stripGrossPoolFromNotes,
} from './royaltySplitAndExport';
import type { BookRoyaltyConfigMap } from './royaltySplitAndExport';

const NAVY: [number, number, number] = [10, 42, 102];
const COPPER: [number, number, number] = [206, 108, 47];
const INK: [number, number, number] = [15, 23, 42];
const SLATE: [number, number, number] = [71, 85, 105];
const MUTED: [number, number, number] = [100, 116, 139];
const BORDER: [number, number, number] = [220, 228, 239];
const SURFACE_TINT: [number, number, number] = [238, 243, 251];
const CARD_BG: [number, number, number] = [248, 250, 252];
const SUCCESS: [number, number, number] = [22, 101, 52];
const SUCCESS_BG: [number, number, number] = [220, 252, 231];
const WARN: [number, number, number] = [146, 64, 14];
const WARN_BG: [number, number, number] = [254, 243, 199];

function pdfSafe(raw?: string | number | null): string {
  return String(raw ?? '')
    .replace(/₹/g, 'INR ')
    .replace(/[•·]/g, ' - ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-');
}

function inr(paise: number): string {
  return `INR ${(Math.round(paise || 0) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

async function rasterizeLeftAlignedLogoPng(
  url: string,
  width = 560,
  height = 148,
): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !url) return null;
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
        ctx.clearRect(0, 0, width, height);
        const scale = Math.min((width - 4) / img.width, (height - 4) / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, 0, (height - dh) / 2, dw, dh);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

let cachedBrandLogoPromise: Promise<string | null> | null = null;

async function loadAstralinkBrandLogoPng(customDataUrl?: string): Promise<string | null> {
  if (customDataUrl?.trim()) {
    const custom = await rasterizeLeftAlignedLogoPng(customDataUrl.trim());
    if (custom) return custom;
  }
  if (!cachedBrandLogoPromise) {
    cachedBrandLogoPromise = (async () => {
      const base =
        typeof import.meta !== 'undefined' &&
        (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL
          ? (import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL
          : '/';
      const norm = base.endsWith('/') ? base : `${base}/`;
      const candidates = Array.from(
        new Set([
          `${norm}brand/astralink-horizontal.svg`,
          '/brand/astralink-horizontal.svg',
          '/author-portal/brand/astralink-horizontal.svg',
          '/admin/brand/astralink-horizontal.svg',
        ]),
      );
      for (const candidate of candidates) {
        const png = await rasterizeLeftAlignedLogoPng(candidate);
        if (png) return png;
      }
      return null;
    })();
  }
  return cachedBrandLogoPromise;
}

function drawBrandLetterhead(
  doc: jsPDF,
  logoPng: string | null,
  docBadgeTitle: string,
  subMetaRight: string,
  statusPill?: { label: string; paid?: boolean },
): number {
  const margin = 16;
  const pageWidth = 210;

  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 3.2, 'F');
  doc.setFillColor(...COPPER);
  doc.rect(0, 3.2, 62, 1.1, 'F');

  if (logoPng) {
    doc.addImage(logoPng, 'PNG', margin, 10, 58, 15.2);
  } else {
    doc.setFillColor(...NAVY);
    doc.roundedRect(margin, 11, 10, 10, 2, 2, 'F');
    doc.setFillColor(...COPPER);
    doc.circle(margin + 5, 14, 1.3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(...NAVY);
    doc.text('Astralink Publishing', margin + 13, 17.5);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text('Jaipur, Rajasthan, India  |  astralink.in', margin, 28.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...NAVY);
  doc.text(pdfSafe(docBadgeTitle), pageWidth - margin, 15.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(...SLATE);
  doc.text(pdfSafe(subMetaRight), pageWidth - margin, 21, { align: 'right' });

  if (statusPill) {
    const label = pdfSafe(statusPill.label);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    const pillW = Math.max(26, doc.getTextWidth(label) + 8);
    const pillX = pageWidth - margin - pillW;
    doc.setFillColor(...(statusPill.paid ? SUCCESS_BG : WARN_BG));
    doc.roundedRect(pillX, 23.2, pillW, 5.8, 1.8, 1.8, 'F');
    doc.setTextColor(...(statusPill.paid ? SUCCESS : WARN));
    doc.text(label, pillX + pillW / 2, 27.1, { align: 'center' });
  }

  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.35);
  doc.line(margin, 33, pageWidth - margin, 33);
  return 38;
}

function drawDigitalDisclaimerFooter(doc: jsPDF, kind: 'statement' | 'voucher'): void {
  const margin = 16;
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.3);
    doc.line(margin, 276, 210 - margin, 276);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...SLATE);
    doc.text(
      `This ${kind} is computer-generated and downloaded digitally and does not require a physical signature.`,
      margin,
      281.2,
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(
      'Astralink Publishing  |  Official royalty settlement & reporting record (non-GST document).',
      margin,
      285.8,
    );
    doc.text(`Page ${p} of ${pageCount}`, 210 - margin, 285.8, { align: 'right' });
  }
}

export interface PremiumRoyaltyStatementPdfParams {
  authorName: string;
  authorId?: string;
  authorEmail?: string;
  authorPhone?: string;
  authorLocation?: string;
  bookLabel: string;
  planLabel?: string;
  royaltyPctLabel?: string;
  periodKey: string;
  periodLabel: string;
  asOfDate: string;
  provisional?: boolean;
  rows: readonly AuthorEarningsRow[];
  bookConfigs?: BookRoyaltyConfigMap;
  customLogoDataUrl?: string;
}

export async function downloadPremiumRoyaltyStatementPdf(
  params: PremiumRoyaltyStatementPdfParams,
): Promise<void> {
  const logoPng = await loadAstralinkBrandLogoPng(params.customLogoDataUrl);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const margin = 16;
  const contentW = 210 - margin * 2;
  const isNil = params.rows.length === 0;

  const totals = params.rows.reduce(
    (acc, r) => ({
      units: acc.units + (r.units || 0),
      earned: acc.earned + (r.amount || 0),
      paid: acc.paid + (r.status === 'Paid' ? r.amount || 0 : 0),
      pending: acc.pending + (r.status === 'Paid' ? 0 : r.amount || 0),
    }),
    { units: 0, earned: 0, paid: 0, pending: 0 },
  );

  const badgeTitle = isNil
    ? params.provisional
      ? 'NIL ROYALTY STATEMENT (PROVISIONAL)'
      : 'NIL ROYALTY STATEMENT'
    : params.provisional
      ? 'ROYALTY STATEMENT (PROVISIONAL)'
      : 'ROYALTY STATEMENT';

  let y = drawBrandLetterhead(
    doc,
    logoPng,
    badgeTitle,
    `Period: ${params.periodLabel}  |  Issued: ${params.asOfDate}`,
    {
      label: isNil
        ? 'NIL - INR 0.00'
        : totals.pending === 0 && totals.paid > 0
          ? 'SETTLED'
          : 'ACTIVE LEDGER',
      paid: !isNil && totals.pending === 0 && totals.paid > 0,
    },
  );

  const boxH = 31;
  doc.setFillColor(...CARD_BG);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, contentW, boxH, 2.2, 2.2, 'FD');
  doc.line(margin + contentW / 2, y + 3, margin + contentW / 2, y + boxH - 3);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...COPPER);
  doc.text('AUTHOR DETAILS', margin + 4.5, y + 6);
  doc.text('TITLE & ROYALTY TERMS', margin + contentW / 2 + 4.5, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...INK);
  doc.text(pdfSafe(params.authorName || 'Author'), margin + 4.5, y + 12.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(...SLATE);
  const leftLines = [
    params.authorId ? `Author ID: ${params.authorId}` : '',
    params.authorEmail ? `Email: ${params.authorEmail}` : '',
    [params.authorPhone, params.authorLocation].filter(Boolean).join('  |  '),
  ].filter(Boolean);
  leftLines.slice(0, 3).forEach((line, idx) => {
    doc.text(pdfSafe(line).slice(0, 52), margin + 4.5, y + 17.5 + idx * 4.5);
  });

  const rightX = margin + contentW / 2 + 4.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.6);
  doc.setTextColor(...INK);
  doc.text(pdfSafe(params.bookLabel || 'All Titles').slice(0, 44), rightX, y + 12.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(...SLATE);
  const rightLines = [
    params.planLabel ? `Publishing Plan: ${params.planLabel}` : 'Publishing Plan: Standard',
    params.royaltyPctLabel
      ? `Agreed Royalty Share: ${params.royaltyPctLabel}`
      : 'Agreed Royalty Share: As per agreement',
    `Reporting Period: ${params.periodLabel}`,
  ];
  rightLines.forEach((line, idx) => {
    doc.text(pdfSafe(line).slice(0, 50), rightX, y + 17.5 + idx * 4.5);
  });

  y += boxH + 5;

  const kpis: Array<[string, string]> = [
    ['NET COPIES SOLD', String(totals.units)],
    ['TOTAL ROYALTY EARNED', inr(totals.earned)],
    ['ROYALTY PAID', inr(totals.paid)],
    ['PENDING PAYOUT', inr(totals.pending)],
  ];
  const kpiGap = 3;
  const kpiW = (contentW - kpiGap * 3) / 4;
  kpis.forEach(([label, val], idx) => {
    const kx = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(...SURFACE_TINT);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(kx, y, kpiW, 17, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...MUTED);
    doc.text(label, kx + 3.5, y + 5.8);
    doc.setFontSize(10);
    doc.setTextColor(...(idx === 3 && totals.pending > 0 ? COPPER : NAVY));
    doc.text(pdfSafe(val), kx + 3.5, y + 12.8);
  });

  y += 23;

  const drawTableHeader = (topY: number) => {
    doc.setFillColor(...NAVY);
    doc.roundedRect(margin, topY, contentW, 8.5, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(255, 255, 255);
    doc.text('Period', margin + 3, topY + 5.6);
    doc.text('Book Title', margin + 27, topY + 5.6);
    doc.text('Platform', margin + 79, topY + 5.6);
    doc.text('Copies (PB / eB)', margin + 111, topY + 5.6);
    doc.text('Share', margin + 139, topY + 5.6);
    doc.text('Royalty / Status', margin + contentW - 3, topY + 5.6, { align: 'right' });
    return topY + 8.5;
  };

  y = drawTableHeader(y);

  if (isNil) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER);
    doc.rect(margin, y, contentW, 22, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(...NAVY);
    doc.text(
      pdfSafe(`Nil Statement - No sales recorded for ${params.bookLabel} in ${params.periodLabel}.`),
      margin + contentW / 2,
      y + 9.5,
      { align: 'center' },
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(
      pdfSafe(`Total Copies: 0  |  Royalty Payable: INR 0.00  |  As of ${params.asOfDate}`),
      margin + contentW / 2,
      y + 15.5,
      { align: 'center' },
    );
  } else {
    params.rows.forEach((row, idx) => {
      if (y > 252) {
        doc.addPage();
        y = drawBrandLetterhead(
          doc,
          logoPng,
          badgeTitle,
          `Period: ${params.periodLabel}  |  Continued`,
        );
        y = drawTableHeader(y);
      }

      const rowH = row.status === 'Paid' && (row.utrReference || row.paymentDate) ? 12.5 : 9.5;
      if (idx % 2 === 1) {
        doc.setFillColor(...CARD_BG);
        doc.rect(margin, y, contentW, rowH, 'F');
      }
      doc.setDrawColor(...BORDER);
      doc.line(margin, y + rowH, margin + contentW, y + rowH);

      const pct = resolveBookRoyaltyPct({
        projectId: row.projectId,
        planName: row.plan,
        contractualTerms: row.contractualRoyaltyTerms,
        royaltyRateLabel: row.royaltyRateLabel,
        bookConfigs: params.bookConfigs,
      });

      const copiesText =
        row.paperbackQty === undefined && row.ebookQty === undefined
          ? `${row.units} copies`
          : `${row.units} (${row.paperbackQty ?? 0} / ${row.ebookQty ?? 0})`;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...INK);
      doc.text(pdfSafe(formatPeriodLabel(row.period)), margin + 3, y + 6);
      doc.text(pdfSafe(row.bookTitle).slice(0, 28), margin + 27, y + 6);
      doc.text(
        pdfSafe(CHANNEL_DISPLAY_NAMES[row.channel as Channel] ?? row.channel).slice(0, 18),
        margin + 79,
        y + 6,
      );
      doc.text(pdfSafe(copiesText), margin + 111, y + 6);
      doc.text(`${pct}%`, margin + 139, y + 6);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...NAVY);
      doc.text(`${inr(row.amount)} (${row.status})`, margin + contentW - 3, y + 5.8, {
        align: 'right',
      });

      if (rowH > 10) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(...MUTED);
        const payoutMeta = [
          row.paymentDate ? `Paid ${row.paymentDate.slice(0, 10)}` : '',
          row.utrReference ? `UTR ${row.utrReference}` : '',
        ]
          .filter(Boolean)
          .join('  |  ');
        doc.text(pdfSafe(payoutMeta), margin + contentW - 3, y + 10.2, { align: 'right' });
      }

      y += rowH;
    });
  }

  drawDigitalDisclaimerFooter(doc, 'statement');
  const cleanPeriod = params.periodKey.replace(/[^0-9A-Za-z-]/g, '');
  const prefix = isNil ? 'astralink-nil-royalty-' : 'astralink-royalty-statement-';
  doc.save(`${prefix}${cleanPeriod}.pdf`);
}

export interface PremiumVoucherPdfInput {
  id: string;
  projectId?: string;
  authorName: string;
  authorId?: string;
  authorEmail?: string;
  bookTitle: string;
  period: string;
  channel: string;
  units: number;
  amount: number;
  status: 'Pending' | 'Processing' | 'Paid';
  paperbackQty?: number;
  paperbackRate?: number;
  ebookQty?: number;
  ebookRate?: number;
  plan?: string;
  royaltyRateLabel?: string;
  contractualRoyaltyTerms?: string;
  paymentDate?: string;
  utrReference?: string;
  notes?: string;
  bookConfigs?: BookRoyaltyConfigMap;
  customLogoDataUrl?: string;
}

export async function downloadPremiumRoyaltyVoucherPdf(
  input: PremiumVoucherPdfInput,
): Promise<void> {
  const logoPng = await loadAstralinkBrandLogoPng(input.customLogoDataUrl);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const margin = 16;
  const contentW = 210 - margin * 2;
  const isPaid = input.status === 'Paid';

  const pct = resolveBookRoyaltyPct({
    projectId: input.projectId,
    planName: input.plan,
    contractualTerms: input.contractualRoyaltyTerms,
    royaltyRateLabel: input.royaltyRateLabel,
    bookConfigs: input.bookConfigs,
  });
  const planName = resolveBookDisplayPlan({
    projectId: input.projectId,
    fallbackPlan: input.plan,
    bookConfigs: input.bookConfigs,
  });

  let y = drawBrandLetterhead(
    doc,
    logoPng,
    isPaid ? 'ROYALTY PAYMENT VOUCHER' : 'ROYALTY STATEMENT VOUCHER',
    `Voucher Ref: ${input.id}  |  Period: ${formatPeriodLabel(input.period)}`,
    { label: isPaid ? 'PAID & SETTLED' : input.status.toUpperCase(), paid: isPaid },
  );

  doc.setFillColor(...CARD_BG);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, contentW, 29, 2.2, 2.2, 'FD');
  doc.line(margin + contentW / 2, y + 3, margin + contentW / 2, y + 26);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...COPPER);
  doc.text('AUTHOR', margin + 4.5, y + 6);
  doc.text('BOOK & ROYALTY DETAILS', margin + contentW / 2 + 4.5, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.2);
  doc.setTextColor(...INK);
  doc.text(pdfSafe(input.authorName), margin + 4.5, y + 12.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(...SLATE);
  if (input.authorId) doc.text(pdfSafe(`Author ID: ${input.authorId}`), margin + 4.5, y + 18);
  if (input.authorEmail) doc.text(pdfSafe(`Email: ${input.authorEmail}`), margin + 4.5, y + 23);

  const rx = margin + contentW / 2 + 4.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(...INK);
  doc.text(pdfSafe(input.bookTitle).slice(0, 44), rx, y + 12.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(...SLATE);
  doc.text(pdfSafe(`Plan: ${planName}  |  Royalty Share: ${pct}%`), rx, y + 18);
  doc.text(
    pdfSafe(`Platform: ${CHANNEL_DISPLAY_NAMES[input.channel as Channel] ?? input.channel}`),
    rx,
    y + 23,
  );

  y += 36;

  doc.setFillColor(...NAVY);
  doc.roundedRect(margin, y, contentW, 8.5, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('Format', margin + 4, y + 5.6);
  doc.text('Net Copies Sold', margin + 68, y + 5.6);
  doc.text('Author Rate / Copy', margin + 114, y + 5.6);
  doc.text('Author Royalty', margin + contentW - 4, y + 5.6, { align: 'right' });
  y += 8.5;

  const pbQty = input.paperbackQty ?? 0;
  const ebQty = input.ebookQty ?? 0;
  const hasFormatSplit = input.paperbackQty !== undefined || input.ebookQty !== undefined;

  const lineItems: Array<[string, number, number | null, number]> = hasFormatSplit
    ? [
        ...(pbQty > 0 || ebQty === 0
          ? [
              [
                'Paperback / Print Edition',
                pbQty,
                input.paperbackRate ?? null,
                pbQty * (input.paperbackRate ?? 0),
              ] as [string, number, number | null, number],
            ]
          : []),
        ...(ebQty > 0
          ? [
              [
                'eBook / Digital Edition',
                ebQty,
                input.ebookRate ?? null,
                ebQty * (input.ebookRate ?? 0),
              ] as [string, number, number | null, number],
            ]
          : []),
      ]
    : [['Published Edition', input.units, null, input.amount]];

  lineItems.forEach(([fmtLabel, qty, rate, lineTotal], idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(...CARD_BG);
      doc.rect(margin, y, contentW, 10, 'F');
    }
    doc.setDrawColor(...BORDER);
    doc.line(margin, y + 10, margin + contentW, y + 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.6);
    doc.setTextColor(...INK);
    doc.text(fmtLabel, margin + 4, y + 6.5);
    doc.text(String(qty), margin + 68, y + 6.5);
    doc.text(rate !== null ? inr(rate) : '-', margin + 114, y + 6.5);
    doc.setFont('helvetica', 'bold');
    doc.text(inr(hasFormatSplit ? lineTotal : input.amount), margin + contentW - 4, y + 6.5, {
      align: 'right',
    });
    y += 10;
  });

  doc.setFillColor(...SURFACE_TINT);
  doc.setDrawColor(...BORDER);
  doc.rect(margin, y, contentW, 12, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...NAVY);
  doc.text(`Total Author Royalty (${pct}% Share)`, margin + 4, y + 7.8);
  doc.text(`${input.units} Copies`, margin + 68, y + 7.8);
  doc.setFontSize(11);
  doc.text(inr(input.amount), margin + contentW - 4, y + 8, { align: 'right' });

  y += 19;

  doc.setFillColor(...(isPaid ? SUCCESS_BG : WARN_BG));
  doc.roundedRect(margin, y, contentW, 20, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...(isPaid ? SUCCESS : WARN));
  doc.text(
    isPaid ? 'SETTLEMENT CONFIRMATION' : 'PAYOUT STATUS: PENDING SETTLEMENT',
    margin + 5,
    y + 7.5,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text(
    pdfSafe(
      isPaid
        ? `Paid on: ${input.paymentDate?.slice(0, 10) || 'Recorded'}   |   UTR / Bank Reference: ${input.utrReference || 'Verified Transfer'}`
        : 'This statement is recorded in your royalty ledger and awaits bank payout settlement.',
    ),
    margin + 5,
    y + 14.5,
  );

  drawDigitalDisclaimerFooter(doc, 'voucher');
  const safeId = input.id.replace(/[^0-9A-Za-z_-]/g, '');
  doc.save(`astralink-royalty-voucher-${safeId}.pdf`);
}

export async function downloadPremiumStatementVoucherFromRecord(
  statement: Statement,
  authorName: string,
  bookConfigs?: BookRoyaltyConfigMap,
): Promise<void> {
  const split = deriveStatementFinancialSplit(statement, bookConfigs);
  await downloadPremiumRoyaltyVoucherPdf({
    id: statement.id,
    projectId: statement.projectId,
    authorName,
    authorId: statement.authorId,
    bookTitle: statement.title,
    period: statement.period,
    channel: statement.channel,
    units: statement.units,
    amount: statement.amount,
    status: statement.status,
    paperbackQty: statement.paperbackQty,
    paperbackRate: statement.paperbackRate,
    ebookQty: statement.ebookQty,
    ebookRate: statement.ebookRate,
    plan: statement.plan,
    royaltyRateLabel: `${split.royaltyPct}% Author Royalty`,
    contractualRoyaltyTerms: statement.contractualRoyaltyTerms,
    paymentDate: statement.paymentDate,
    utrReference: statement.utrReference,
    notes: stripGrossPoolFromNotes(statement.notes),
    bookConfigs,
  });
}

export async function downloadPremiumBatchVoucherPdf(batch: SettlementBatch): Promise<void> {
  const logoPng = await loadAstralinkBrandLogoPng();
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const margin = 16;
  const contentW = 210 - margin * 2;

  let y = drawBrandLetterhead(
    doc,
    logoPng,
    'CONSOLIDATED ROYALTY PAYMENT VOUCHER',
    `Batch ID: ${batch.id}  |  Paid Date: ${batch.paymentDate}`,
    { label: 'PAID & SETTLED', paid: true },
  );

  doc.setFillColor(...CARD_BG);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, contentW, 25, 2.2, 2.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...INK);
  doc.text(pdfSafe(`${batch.authorName} (${batch.authorId})`), margin + 5, y + 8.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE);
  doc.text(
    pdfSafe(`UTR Reference: ${batch.utrReference}   |   Payment Date: ${batch.paymentDate}`),
    margin + 5,
    y + 14.8,
  );
  if (batch.bankSummary) {
    doc.text(pdfSafe(`Settled Account: ${batch.bankSummary}`), margin + 5, y + 20.5);
  }

  y += 31;
  doc.setFillColor(...SURFACE_TINT);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, contentW, 14, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text(
    `Consolidated Statements Settled: ${batch.allocations.length}`,
    margin + 5,
    y + 9,
  );
  doc.setFontSize(11.5);
  doc.text(inr(batch.totalAmount), margin + contentW - 5, y + 9.2, { align: 'right' });

  y += 20;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(...SLATE);
  doc.text(
    pdfSafe(`Included Statement IDs: ${batch.allocations.map((a) => a.statementId).join(', ')}`),
    margin,
    y,
    { maxWidth: contentW },
  );

  drawDigitalDisclaimerFooter(doc, 'voucher');
  doc.save(`astralink-batch-royalty-voucher-${batch.id}.pdf`);
}
