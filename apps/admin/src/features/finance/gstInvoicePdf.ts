import { jsPDF } from 'jspdf';
import type {
  FinanceGstInvoiceRecord,
  FinanceInvoiceSettings,
} from './financeBillingModel';

const NAVY: [number, number, number] = [10, 42, 102];
const COPPER: [number, number, number] = [206, 108, 47];
const INK: [number, number, number] = [15, 23, 42];
const SLATE: [number, number, number] = [71, 85, 105];
const MUTED: [number, number, number] = [100, 116, 139];
const BORDER: [number, number, number] = [220, 228, 239];
const TINT: [number, number, number] = [238, 243, 251];

function cleanPdfText(raw?: string | number | null): string {
  return String(raw ?? '')
    .replace(/₹/g, 'INR ')
    .replace(/[•·]/g, ' - ')
    .replace(/[—–]/g, '-');
}

function inrText(paise: number): string {
  return `INR ${(Math.round(paise || 0) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

async function loadHorizontalLogoPng(): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const base =
    typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL
      ? (import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL
      : '/';
  const norm = base.endsWith('/') ? base : `${base}/`;
  const urls = [
    `${norm}brand/astralink-horizontal.svg`,
    '/brand/astralink-horizontal.svg',
    '/admin/brand/astralink-horizontal.svg',
    '/author-portal/brand/astralink-horizontal.svg',
  ];

  for (const src of urls) {
    const png = await new Promise<string | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 520;
          canvas.height = 140;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(null);
          const scale = Math.min(512 / img.width, 132 / img.height);
          const dw = img.width * scale;
          const dh = img.height * scale;
          ctx.drawImage(img, 0, (140 - dh) / 2, dw, dh);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
    if (png) return png;
  }
  return null;
}

export async function downloadGstInvoicePdf(
  invoice: FinanceGstInvoiceRecord,
  settings: FinanceInvoiceSettings,
): Promise<void> {
  const logoPng = await loadHorizontalLogoPng();
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const margin = 16;
  const contentW = 210 - margin * 2;
  const isGstDoc = invoice.documentKind === 'tax_invoice';

  doc.setFillColor(...NAVY);
  doc.rect(0, 0, 210, 3.2, 'F');
  doc.setFillColor(...COPPER);
  doc.rect(0, 3.2, 64, 1.1, 'F');

  if (logoPng) {
    doc.addImage(logoPng, 'PNG', margin, 10, 56, 15);
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(...NAVY);
    doc.text(cleanPdfText(settings.legalBusinessName || 'Astralink Publishing'), margin, 18);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...NAVY);
  doc.text(isGstDoc ? 'TAX INVOICE' : 'PAYMENT RECEIPT', 210 - margin, 15, {
    align: 'right',
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...COPPER);
  doc.text(cleanPdfText(invoice.invoiceNumber), 210 - margin, 20.8, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(...SLATE);
  doc.text(
    `Issued: ${cleanPdfText(invoice.issuedAt.slice(0, 10))}`,
    210 - margin,
    25.8,
    { align: 'right' },
  );

  doc.setDrawColor(...BORDER);
  doc.line(margin, 31, 210 - margin, 31);

  let y = 36;
  const cardH = 38;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, contentW, cardH, 2, 2, 'FD');
  doc.line(margin + contentW / 2, y + 3, margin + contentW / 2, y + cardH - 3);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...COPPER);
  doc.text('ISSUED BY (PUBLISHER)', margin + 4.5, y + 6);
  doc.text('BILLED TO (AUTHOR)', margin + contentW / 2 + 4.5, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(...INK);
  doc.text(cleanPdfText(settings.legalBusinessName), margin + 4.5, y + 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...SLATE);
  const pubAddrLines = doc.splitTextToSize(
    cleanPdfText(settings.registeredAddress),
    contentW / 2 - 9,
  );
  pubAddrLines.slice(0, 2).forEach((ln: string, idx: number) => {
    doc.text(ln, margin + 4.5, y + 17 + idx * 4.2);
  });
  doc.text(`State: ${cleanPdfText(settings.homeState)}`, margin + 4.5, y + 27);
  if (isGstDoc && settings.gstin.trim()) {
    doc.setFont('helvetica', 'bold');
    doc.text(`GSTIN: ${cleanPdfText(settings.gstin.trim())}`, margin + 4.5, y + 32.2);
  }

  const rx = margin + contentW / 2 + 4.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(...INK);
  doc.text(cleanPdfText(invoice.authorName), rx, y + 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...SLATE);
  const buyerAddrLines = doc.splitTextToSize(
    cleanPdfText(invoice.buyerAddress || 'India'),
    contentW / 2 - 9,
  );
  buyerAddrLines.slice(0, 2).forEach((ln: string, idx: number) => {
    doc.text(ln, rx, y + 17 + idx * 4.2);
  });
  doc.text(
    `Place of Supply: ${cleanPdfText(invoice.buyerState || settings.homeState)}`,
    rx,
    y + 27,
  );
  if (invoice.buyerGstin?.trim()) {
    doc.setFont('helvetica', 'bold');
    doc.text(`Buyer GSTIN: ${cleanPdfText(invoice.buyerGstin.trim())}`, rx, y + 32.2);
  } else if (invoice.authorEmail) {
    doc.text(cleanPdfText(invoice.authorEmail), rx, y + 32.2);
  }

  y += cardH + 7;

  doc.setFillColor(...NAVY);
  doc.roundedRect(margin, y, contentW, 9, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('Description of Publishing Service', margin + 4, y + 5.9);
  doc.text('SAC', margin + 104, y + 5.9);
  doc.text(isGstDoc ? 'Taxable Value' : 'Amount', margin + contentW - 4, y + 5.9, {
    align: 'right',
  });
  y += 9;

  doc.setDrawColor(...BORDER);
  doc.rect(margin, y, contentW, 17);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...INK);
  doc.text(
    cleanPdfText(`Book Publishing Package — ${invoice.bookTitle}`).slice(0, 56),
    margin + 4,
    y + 6.8,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(
    cleanPdfText(
      `Plan: ${invoice.planName}  |  Payment Mode: ${invoice.paymentMethodLabel} (${invoice.paymentReference})`,
    ).slice(0, 74),
    margin + 4,
    y + 12.4,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text(cleanPdfText(invoice.sacCode || settings.sacCode || '998912'), margin + 104, y + 9.2);
  doc.setFont('helvetica', 'bold');
  doc.text(inrText(invoice.taxablePaise), margin + contentW - 4, y + 9.2, {
    align: 'right',
  });
  y += 17;

  const summaryRows: Array<[string, string]> = [];
  if (isGstDoc) {
    if (invoice.supplyType === 'intra_state') {
      summaryRows.push(['CGST @ 9%', inrText(invoice.cgstPaise)]);
      summaryRows.push(['SGST @ 9%', inrText(invoice.sgstPaise)]);
    } else {
      summaryRows.push(['IGST @ 18%', inrText(invoice.igstPaise)]);
    }
  }

  for (const [label, amt] of summaryRows) {
    doc.rect(margin, y, contentW, 8.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.4);
    doc.setTextColor(...SLATE);
    doc.text(label, margin + 104, y + 5.7);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...INK);
    doc.text(amt, margin + contentW - 4, y + 5.7, { align: 'right' });
    y += 8.5;
  }

  doc.setFillColor(...TINT);
  doc.rect(margin, y, contentW, 12, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text(
    isGstDoc ? 'Total Invoice Amount Paid (Incl. GST)' : 'Total Receipt Amount Paid',
    margin + 4,
    y + 7.8,
  );
  doc.setFontSize(11);
  doc.text(inrText(invoice.grandTotalPaise), margin + contentW - 4, y + 8, {
    align: 'right',
  });
  y += 19;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, contentW, 20, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...COPPER);
  doc.text('PACKAGE ACCOUNT SUMMARY', margin + 4.5, y + 6.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text(
    cleanPdfText(
      `Total Package Agreed: ${inrText(invoice.packageAgreedPaise)}   |   Paid to Date: ${inrText(
        invoice.cumulativePaidPaise,
      )}   |   Remaining Due: ${inrText(invoice.remainingDuePaise)}`,
    ),
    margin + 4.5,
    y + 13.8,
  );

  y += 30;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text(`For ${cleanPdfText(settings.legalBusinessName)}`, 210 - margin, y, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(cleanPdfText(settings.signatoryName || 'Authorized Signatory'), 210 - margin, y + 9, {
    align: 'right',
  });

  doc.setDrawColor(...BORDER);
  doc.line(margin, 276, 210 - margin, 276);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...MUTED);
  doc.text(
    cleanPdfText(
      settings.footerNote ||
        'Computer-generated document downloaded digitally; does not require a physical signature.',
    ),
    margin,
    281.5,
  );

  const safeInv = invoice.invoiceNumber.replace(/[^A-Za-z0-9_-]/g, '');
  doc.save(`${safeInv}.pdf`);
}
