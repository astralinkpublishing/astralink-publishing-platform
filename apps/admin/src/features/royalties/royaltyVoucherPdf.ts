// Print-friendly, downloadable A4 PDF Royalty Voucher generator using Astralink brand identity.
// Explicitly distinguishes unpaid royalty statements from completed payment vouchers
// and clarifies that a royalty voucher is NOT a GST invoice.
import { jsPDF } from 'jspdf';
import {
  CHANNEL_DISPLAY_NAMES,
  formatPeriodLabel,
} from './royaltyModel.ts';
import type { Channel, SettlementBatch, Statement } from './royaltyModel.ts';

function sanitizePdfText(raw: string): string {
  return String(raw ?? '')
    .replace(/[–—]/g, '-')
    .replace(/·/g, ' | ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/₹/g, 'INR ')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7e\r\n\t]/g, '');
}

function formatInr(paise: number): string {
  const value = (paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `INR ${value}`;
}

function loadLogoPng(
  src: string,
  targetWidth = 540,
): Promise<{ dataUrl: string; ratio: number } | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = Math.min(targetWidth, Math.max(120, img.naturalWidth || targetWidth));
        const h = Math.max(
          1,
          Math.round((w * (img.naturalHeight || 110)) / Math.max(1, img.naturalWidth || 380)),
        );
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve({ dataUrl: canvas.toDataURL('image/png'), ratio: h / w });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export interface VoucherStatementInput {
  id: string;
  authorName: string;
  authorId?: string;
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
  editionLabel?: string;
  isbn?: string;
  reportRef?: string;
  paymentDate?: string;
  utrReference?: string;
  notes?: string;
}

export function buildVoucherDocumentModel(input: VoucherStatementInput) {
  const isPaid = input.status === 'Paid';
  const voucherRef = isPaid ? `VCH-${input.id}` : `STMT-${input.id}`;
  const documentTitle = isPaid
    ? 'ROYALTY PAYMENT VOUCHER'
    : 'ROYALTY STATEMENT (UNPAID)';
  const subtitle = isPaid
    ? 'Author Royalty Settlement Confirmation'
    : 'Reviewed Author Royalty Statement — Pending Settlement';

  const pbQty =
    input.paperbackQty !== undefined
      ? input.paperbackQty
      : input.ebookQty === undefined
        ? input.units
        : 0;
  const ebQty = input.ebookQty ?? 0;
  const pbRate =
    input.paperbackRate !== undefined
      ? input.paperbackRate
      : pbQty > 0 && ebQty === 0
        ? Math.round(input.amount / pbQty)
        : 0;
  const ebRate =
    input.ebookRate !== undefined
      ? input.ebookRate
      : ebQty > 0 && pbQty === 0
        ? Math.round(input.amount / ebQty)
        : 0;

  const pbAmount = pbQty * pbRate;
  const ebAmount = ebQty * ebRate;
  const channelName =
    CHANNEL_DISPLAY_NAMES[input.channel as Channel] ?? input.channel;

  return {
    isPaid,
    voucherRef,
    documentTitle,
    subtitle,
    periodLabel: formatPeriodLabel(input.period),
    channelName,
    pbQty,
    pbRate,
    pbAmount,
    ebQty,
    ebRate,
    ebAmount,
    totalUnits: input.units,
    totalAmount: input.amount,
    disclaimer:
      'Non-Tax Document: This royalty voucher / statement is issued by Astralink Publishing strictly for author royalty transparency and payout records. It is NOT a GST tax invoice.',
  };
}

export async function downloadRoyaltyVoucherPdf(input: VoucherStatementInput): Promise<void> {
  const model = buildVoucherDocumentModel(input);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  const logo = await loadLogoPng('/brand/astralink-horizontal.svg', 540);

  const navy = '#0A2A66';
  const copper = '#CE6C2F';
  const ink = '#101828';
  const slate = '#475467';
  const muted = '#667085';
  const line = '#D0D5DD';
  const subtleBg = '#F8FAFC';

  const left = 18;
  const right = 192;
  const width = right - left;

  // Outer clean executive border
  pdf.setDrawColor(navy);
  pdf.setLineWidth(0.5);
  pdf.rect(10, 10, 190, 277);
  pdf.setDrawColor(copper);
  pdf.setLineWidth(0.25);
  pdf.rect(12, 12, 186, 273);

  // Header brand + document badge
  let y = 24;
  if (logo) {
    const logoW = 54;
    const logoH = Math.min(16, logoW * logo.ratio);
    pdf.addImage(logo.dataUrl, 'PNG', left, y - 5, logoW, logoH);
  } else {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(15);
    pdf.setTextColor(navy);
    pdf.text('ASTRALINK PUBLISHING', left, y + 3);
  }

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(model.isPaid ? navy : copper);
  pdf.text(sanitizePdfText(model.documentTitle), right, y, { align: 'right' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(slate);
  pdf.text(sanitizePdfText(model.subtitle), right, y + 5, { align: 'right' });
  pdf.text(`Reference: ${sanitizePdfText(model.voucherRef)}`, right, y + 10, { align: 'right' });

  y += 18;
  pdf.setDrawColor(copper);
  pdf.setLineWidth(0.6);
  pdf.line(left, y, right, y);
  y += 9;

  // Author & Book Metadata Panel
  pdf.setFillColor(subtleBg);
  pdf.setDrawColor(line);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(left, y, width, 42, 2, 2, 'FD');

  const col1 = left + 5;
  const col2 = left + width / 2 + 4;
  const metaRow = (label: string, value: string, x: number, yy: number) => {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(muted);
    pdf.text(sanitizePdfText(label), x, yy);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(ink);
    pdf.text(sanitizePdfText(value || '-').slice(0, 44), x, yy + 4.8);
  };

  metaRow('AUTHOR NAME', input.authorName, col1, y + 7);
  metaRow('REPORTING PERIOD', model.periodLabel, col2, y + 7);
  metaRow('BOOK TITLE', input.bookTitle, col1, y + 20);
  metaRow('SALES CHANNEL', model.channelName, col2, y + 20);
  metaRow(
    'EDITION / ISBN',
    [input.editionLabel, input.isbn].filter(Boolean).join(' | ') || 'Standard Edition',
    col1,
    y + 33,
  );
  metaRow(
    'PLAN & ROYALTY TERMS',
    [input.plan, input.contractualRoyaltyTerms || input.royaltyRateLabel]
      .filter(Boolean)
      .join(' | ') || 'Net Profit Royalty',
    col2,
    y + 33,
  );

  y += 52;

  // Royalty Breakdown Table
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(navy);
  pdf.text('ROYALTY CALCULATION BREAKDOWN', left, y);
  y += 5;

  // Table header
  pdf.setFillColor(navy);
  pdf.rect(left, y, width, 9, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor('#FFFFFF');
  pdf.text('Format', left + 4, y + 6);
  pdf.text('Copies Sold', left + 76, y + 6, { align: 'right' });
  pdf.text('Net Royalty / Copy', left + 126, y + 6, { align: 'right' });
  pdf.text('Royalty Amount', right - 4, y + 6, { align: 'right' });
  y += 9;

  const drawRow = (label: string, qty: number, rate: number, amount: number, shaded: boolean) => {
    if (shaded) {
      pdf.setFillColor(subtleBg);
      pdf.rect(left, y, width, 10, 'F');
    }
    pdf.setDrawColor(line);
    pdf.setLineWidth(0.2);
    pdf.line(left, y + 10, right, y + 10);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9.5);
    pdf.setTextColor(ink);
    pdf.text(sanitizePdfText(label), left + 4, y + 6.5);
    pdf.text(String(qty), left + 76, y + 6.5, { align: 'right' });
    pdf.text(formatInr(rate), left + 126, y + 6.5, { align: 'right' });
    pdf.setFont('helvetica', 'bold');
    pdf.text(formatInr(amount), right - 4, y + 6.5, { align: 'right' });
    y += 10;
  };

  drawRow('Paperback / Print', model.pbQty, model.pbRate, model.pbAmount, false);
  drawRow('eBook / Digital', model.ebQty, model.ebRate, model.ebAmount, true);

  // Total Row
  pdf.setFillColor('#EEF2F8');
  pdf.rect(left, y, width, 12, 'F');
  pdf.setDrawColor(navy);
  pdf.setLineWidth(0.4);
  pdf.line(left, y, right, y);
  pdf.line(left, y + 12, right, y + 12);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(navy);
  pdf.text('TOTAL ROYALTY', left + 4, y + 7.5);
  pdf.text(`${model.totalUnits} copies`, left + 76, y + 7.5, { align: 'right' });
  pdf.setFontSize(11.5);
  pdf.text(formatInr(model.totalAmount), right - 4, y + 7.8, { align: 'right' });
  y += 22;

  // Payment Status & UTR Box
  pdf.setDrawColor(model.isPaid ? '#16A34A' : copper);
  pdf.setFillColor(model.isPaid ? '#F0FDF4' : '#FFF7ED');
  pdf.setLineWidth(0.35);
  pdf.roundedRect(left, y, width, 34, 2, 2, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(model.isPaid ? '#15803D' : '#9A3412');
  pdf.text(
    model.isPaid
      ? 'PAYMENT STATUS: PAID (SETTLED)'
      : `PAYMENT STATUS: ${input.status.toUpperCase()} (UNPAID STATEMENT)`,
    left + 5,
    y + 8,
  );

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(ink);
  if (model.isPaid) {
    pdf.text(
      `Payment Date: ${sanitizePdfText(input.paymentDate || 'Recorded')}`,
      left + 5,
      y + 16,
    );
    pdf.text(
      `UTR / Bank Transfer Reference: ${sanitizePdfText(input.utrReference || 'Verified Settlement')}`,
      left + 5,
      y + 23,
    );
    pdf.setTextColor(slate);
    pdf.setFontSize(8);
    pdf.text(
      'Disbursed to the author’s verified payout account on file with Astralink Publishing.',
      left + 5,
      y + 30,
    );
  } else {
    pdf.text(
      'This statement reflects reviewed net royalty earnings not yet settled.',
      left + 5,
      y + 16,
    );
    pdf.text(
      'Once payment is completed by Astralink Publishing, a paid payment voucher with UTR reference will be available.',
      left + 5,
      y + 23,
    );
  }
  y += 44;

  // Reference & Notes
  if (input.reportRef || input.notes) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(slate);
    if (input.reportRef) {
      pdf.text(`Sales Report Reference: ${sanitizePdfText(input.reportRef)}`, left, y);
      y += 5;
    }
    if (input.notes) {
      const wrapped = pdf.splitTextToSize(`Notes: ${sanitizePdfText(input.notes)}`, width);
      pdf.text(wrapped.slice(0, 3), left, y);
      y += wrapped.slice(0, 3).length * 4.5 + 3;
    }
  }

  // Disclaimer & Footer
  const footerY = 256;
  pdf.setDrawColor(line);
  pdf.setLineWidth(0.25);
  pdf.line(left, footerY, right, footerY);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(muted);
  const disclaimerLines = pdf.splitTextToSize(sanitizePdfText(model.disclaimer), width);
  pdf.text(disclaimerLines, left, footerY + 5);

  pdf.setFontSize(7.5);
  pdf.text(
    `Generated on ${new Date().toISOString().slice(0, 10)} | Astralink Publishing Royalty Ledger`,
    left,
    277,
  );
  pdf.text(sanitizePdfText(model.voucherRef), right, 277, { align: 'right' });

  const safeSlug = input.bookTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36);
  const fileName = `astralink-royalty-${model.isPaid ? 'voucher' : 'statement'}-${safeSlug || input.id}-${input.period}.pdf`;
  pdf.save(fileName);
}

export async function downloadStatementVoucherFromRecord(
  statement: Statement,
  authorName: string,
): Promise<void> {
  return downloadRoyaltyVoucherPdf({
    id: statement.id,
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
    royaltyRateLabel: statement.royaltyRateLabel,
    contractualRoyaltyTerms: statement.contractualRoyaltyTerms,
    editionLabel: statement.editionLabel,
    isbn: statement.isbn,
    reportRef: statement.reportRef,
    paymentDate: statement.paymentDate,
    utrReference: statement.status === 'Paid' ? statement.utrReference : undefined,
    notes: statement.notes,
  });
}

export async function downloadBatchSettlementVoucherPdf(batch: SettlementBatch): Promise<void> {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  const logo = await loadLogoPng('/brand/astralink-horizontal.svg', 540);

  const navy = '#0A2A66';
  const copper = '#CE6C2F';
  const ink = '#101828';
  const slate = '#475467';
  const muted = '#667085';
  const line = '#D0D5DD';
  const subtleBg = '#F8FAFC';

  const left = 18;
  const right = 192;
  const width = right - left;

  pdf.setDrawColor(navy);
  pdf.setLineWidth(0.5);
  pdf.rect(10, 10, 190, 277);
  pdf.setDrawColor(copper);
  pdf.setLineWidth(0.25);
  pdf.rect(12, 12, 186, 273);

  let y = 24;
  if (logo) {
    const logoW = 54;
    const logoH = Math.min(16, logoW * logo.ratio);
    pdf.addImage(logo.dataUrl, 'PNG', left, y - 5, logoW, logoH);
  } else {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(15);
    pdf.setTextColor(navy);
    pdf.text('ASTRALINK PUBLISHING', left, y + 3);
  }

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(navy);
  pdf.text('CONSOLIDATED ROYALTY PAYMENT VOUCHER', right, y, { align: 'right' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(slate);
  pdf.text(`Voucher Reference: ${sanitizePdfText(batch.id)}`, right, y + 6, { align: 'right' });
  pdf.text(`UTR Reference: ${sanitizePdfText(batch.utrReference)}`, right, y + 11, { align: 'right' });

  y += 19;
  pdf.setDrawColor(copper);
  pdf.setLineWidth(0.6);
  pdf.line(left, y, right, y);
  y += 8;

  pdf.setFillColor(subtleBg);
  pdf.setDrawColor(line);
  pdf.roundedRect(left, y, width, 28, 2, 2, 'FD');

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(muted);
  pdf.text('AUTHOR', left + 5, y + 7);
  pdf.text('PAYMENT DATE', left + 96, y + 7);
  pdf.text('BANK / PAYOUT ACCOUNT', left + 5, y + 19);
  pdf.text('TOTAL SETTLED', left + 96, y + 19);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(ink);
  pdf.text(sanitizePdfText(batch.authorName), left + 5, y + 12);
  pdf.text(sanitizePdfText(batch.paymentDate), left + 96, y + 12);
  pdf.setFontSize(9);
  pdf.text(sanitizePdfText(batch.bankSummary || 'Verified canonical author account'), left + 5, y + 24);
  pdf.setFontSize(11);
  pdf.setTextColor(navy);
  pdf.text(formatInr(batch.totalAmount), left + 96, y + 24);

  y += 38;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(navy);
  pdf.text('SETTLED STATEMENT ALLOCATIONS', left, y);
  y += 5;

  pdf.setFillColor(navy);
  pdf.rect(left, y, width, 9, 'F');
  pdf.setFontSize(8.5);
  pdf.setTextColor('#FFFFFF');
  pdf.text('Statement ID', left + 4, y + 6);
  pdf.text('Book Title', left + 36, y + 6);
  pdf.text('Period & Channel', left + 105, y + 6);
  pdf.text('Amount', right - 4, y + 6, { align: 'right' });
  y += 9;

  for (let i = 0; i < batch.allocations.length && y < 238; i += 1) {
    const alloc = batch.allocations[i];
    if (i % 2 === 1) {
      pdf.setFillColor(subtleBg);
      pdf.rect(left, y, width, 9, 'F');
    }
    pdf.setDrawColor(line);
    pdf.setLineWidth(0.2);
    pdf.line(left, y + 9, right, y + 9);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(ink);
    pdf.text(sanitizePdfText(alloc.statementId), left + 4, y + 6);
    pdf.text(sanitizePdfText(alloc.title).slice(0, 34), left + 36, y + 6);
    pdf.text(
      sanitizePdfText(
        `${formatPeriodLabel(alloc.period)} | ${CHANNEL_DISPLAY_NAMES[alloc.channel] ?? alloc.channel}`,
      ).slice(0, 32),
      left + 105,
      y + 6,
    );
    pdf.setFont('helvetica', 'bold');
    pdf.text(formatInr(alloc.amount), right - 4, y + 6, { align: 'right' });
    y += 9;
  }

  pdf.setFillColor('#EEF2F8');
  pdf.rect(left, y, width, 11, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(navy);
  pdf.text(`TOTAL PAID (${batch.allocations.length} statements)`, left + 4, y + 7);
  pdf.text(formatInr(batch.totalAmount), right - 4, y + 7, { align: 'right' });

  const footerY = 256;
  pdf.setDrawColor(line);
  pdf.setLineWidth(0.25);
  pdf.line(left, footerY, right, footerY);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(muted);
  pdf.text(
    pdf.splitTextToSize(
      'Non-Tax Document: This consolidated royalty payment voucher confirms verified manual settlement by Astralink Publishing. It is NOT a GST invoice.',
      width,
    ),
    left,
    footerY + 5,
  );
  pdf.text(`Recorded by ${sanitizePdfText(batch.recordedBy)} | ${batch.paymentDate}`, left, 277);
  pdf.text(sanitizePdfText(batch.id), right, 277, { align: 'right' });

  pdf.save(`astralink-royalty-settlement-${batch.id}-${batch.paymentDate}.pdf`);
}
