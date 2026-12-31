import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsPDF } from 'jspdf';
import { BackendHttpError } from '../foundation/auth.mjs';
import {
  commercialSchedule,
  electronicAcceptanceText,
  SIGNATURE_HEIGHT,
  SIGNATURE_WIDTH,
  validatePdfBytes,
  validateSignatureAppearance,
} from './electronic-acceptance.mjs';

const NAVY = [10, 42, 102]; // #0A2A66
const COPPER = [206, 108, 47]; // #CE6C2F
const INK = [28, 36, 52];
const MUTED = [85, 98, 119];
const RULE = [219, 224, 232];
const TINT = [248, 250, 252];
const SUCCESS = [15, 110, 68];
const SUCCESS_BG = [236, 249, 242];
const DRAFT_BG = [253, 244, 236];
const SIGNED_BG = [238, 243, 251];

function resolveFontFile(filename, explicitPath, label) {
  const candidates = explicitPath
    ? [explicitPath]
    : [
        fileURLToPath(new URL(`./fonts/${filename}`, import.meta.url)),
        fileURLToPath(new URL(`../admin/server/publishing-requests/fonts/${filename}`, import.meta.url)),
        resolve(process.cwd(), `apps/admin/server/publishing-requests/fonts/${filename}`),
        resolve(process.cwd(), `server/publishing-requests/fonts/${filename}`),
      ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() && existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`${label} Unicode font file (${filename}) could not be found.`);
}

/**
 * Pure-JS TrueType cmap parser (formats 4 and 12) — zero fc-query subprocess needed.
 * Returns sorted-friendly array of [startCodePoint, endCodePoint] inclusive ranges.
 */
function parseTtfCodepointRanges(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 64) {
    throw new Error('Invalid TrueType font buffer.');
  }
  const numTables = bytes.readUInt16BE(4);
  let cmapOffset = -1;
  let cmapLength = 0;
  for (let i = 0; i < numTables; i += 1) {
    const rec = 12 + i * 16;
    if (rec + 16 > bytes.length) break;
    const tag = bytes.toString('ascii', rec, rec + 4);
    if (tag === 'cmap') {
      cmapOffset = bytes.readUInt32BE(rec + 8);
      cmapLength = bytes.readUInt32BE(rec + 12);
      break;
    }
  }
  if (cmapOffset < 0 || cmapOffset + 4 > bytes.length) {
    throw new Error('TrueType font is missing a cmap table.');
  }
  const cmapEnd = Math.min(bytes.length, cmapOffset + (cmapLength || bytes.length - cmapOffset));
  const numSubtables = bytes.readUInt16BE(cmapOffset + 2);
  const ranges = [];

  for (let i = 0; i < numSubtables; i += 1) {
    const entry = cmapOffset + 4 + i * 8;
    if (entry + 8 > cmapEnd) break;
    const platformId = bytes.readUInt16BE(entry);
    const encodingId = bytes.readUInt16BE(entry + 2);
    const subOffset = cmapOffset + bytes.readUInt32BE(entry + 4);
    if (subOffset + 2 > cmapEnd) continue;
    // Prefer Unicode platform (0) or Windows Unicode (3,1 / 3,10)
    if (platformId !== 0 && !(platformId === 3 && (encodingId === 1 || encodingId === 10))) {
      continue;
    }
    const format = bytes.readUInt16BE(subOffset);
    if (format === 4 && subOffset + 14 <= cmapEnd) {
      const segCount = bytes.readUInt16BE(subOffset + 6) / 2;
      const endCodesStart = subOffset + 14;
      const startCodesStart = endCodesStart + segCount * 2 + 2;
      const idDeltaStart = startCodesStart + segCount * 2;
      const idRangeOffsetStart = idDeltaStart + segCount * 2;
      if (idRangeOffsetStart + segCount * 2 > cmapEnd) continue;
      for (let s = 0; s < segCount; s += 1) {
        const end = bytes.readUInt16BE(endCodesStart + s * 2);
        const start = bytes.readUInt16BE(startCodesStart + s * 2);
        const delta = bytes.readInt16BE(idDeltaStart + s * 2);
        const rangeOff = bytes.readUInt16BE(idRangeOffsetStart + s * 2);
        if (start === 0xffff && end === 0xffff) continue;
        if (rangeOff === 0) {
          // Verify at least one mapped glyph is non-zero or add whole segment
          if (start <= end) ranges.push([start, end]);
        } else {
          // Scan explicit glyph index entries inside range to avoid false positives
          let runStart = -1;
          for (let cp = start; cp <= end; cp += 1) {
            const addr = idRangeOffsetStart + s * 2 + rangeOff + (cp - start) * 2;
            const rawGlyph = addr + 2 <= cmapEnd ? bytes.readUInt16BE(addr) : 0;
            const glyph = rawGlyph === 0 ? 0 : (rawGlyph + delta) & 0xffff;
            if (glyph !== 0 && runStart < 0) runStart = cp;
            if (glyph === 0 && runStart >= 0) {
              ranges.push([runStart, cp - 1]);
              runStart = -1;
            }
          }
          if (runStart >= 0) ranges.push([runStart, end]);
        }
      }
    } else if (format === 12 && subOffset + 16 <= cmapEnd) {
      const numGroups = bytes.readUInt32BE(subOffset + 12);
      for (let g = 0; g < numGroups; g += 1) {
        const grp = subOffset + 16 + g * 12;
        if (grp + 12 > cmapEnd) break;
        const start = bytes.readUInt32BE(grp);
        const end = bytes.readUInt32BE(grp + 4);
        const startGlyph = bytes.readUInt32BE(grp + 8);
        if (start <= end && (startGlyph > 0 || end > start)) {
          ranges.push([start, end]);
        }
      }
    }
  }
  if (!ranges.length) {
    throw new Error('No Unicode cmap ranges found in font.');
  }
  return ranges;
}

function parseLeadingHeaderMetadata(legalText) {
  const meta = {
    publisherName: '',
    registeredAddress: '',
    gstin: '',
    email: '',
    phone: '',
    website: '',
    contact: '',
    jurisdiction: '',
  };
  const keyMap = {
    Publisher: 'publisherName',
    'Registered address': 'registeredAddress',
    GSTIN: 'gstin',
    Email: 'email',
    Phone: 'phone',
    Website: 'website',
    Contact: 'contact',
    Jurisdiction: 'jurisdiction',
  };
  const lines = String(legalText ?? '').replace(/\r\n?/g, '\n').split('\n');
  let consumed = 0;
  let foundAny = false;
  while (consumed < lines.length) {
    const raw = lines[consumed].trim();
    if (!raw) {
      if (foundAny) {
        consumed += 1;
        continue;
      }
      break;
    }
    const m = raw.match(/^(Publisher|Registered address|GSTIN|Email|Phone|Website|Contact|Jurisdiction):\s*(.+)$/);
    if (!m) break;
    meta[keyMap[m[1]]] = m[2].trim();
    foundAny = true;
    consumed += 1;
  }
  return { meta, bodyText: (foundAny ? lines.slice(consumed) : lines).join('\n').trim() };
}

function formatDateTime(iso) {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return String(iso);
  return new Date(t).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }) + ' IST';
}

function drawMonoSignatureAppearance(doc, appearance, x, y, maxW, maxH) {
  const validated = validateSignatureAppearance(appearance);
  if (!validated) return false;
  if (validated.sha256 !== appearance.sha256) {
    throw new BackendHttpError(409, 'SIGNATURE_APPEARANCE_TAMPERED', 'Signature appearance integrity check failed.');
  }
  const bytes = Buffer.from(validated.data, 'base64');
  const stride = SIGNATURE_WIDTH / 8;
  const scale = Math.min(maxW / SIGNATURE_WIDTH, maxH / SIGNATURE_HEIGHT);
  const drawW = SIGNATURE_WIDTH * scale;
  const drawH = SIGNATURE_HEIGHT * scale;
  const ox = x + (maxW - drawW) / 2;
  const oy = y + (maxH - drawH) / 2;
  doc.setFillColor(...NAVY);
  for (let row = 0; row < SIGNATURE_HEIGHT; row += 1) {
    let runStart = -1;
    for (let col = 0; col <= SIGNATURE_WIDTH; col += 1) {
      const ink = col < SIGNATURE_WIDTH && Boolean(bytes[row * stride + (col >> 3)] & (0x80 >> (col & 7)));
      if (ink && runStart < 0) runStart = col;
      if (!ink && runStart >= 0) {
        doc.rect(
          ox + runStart * scale,
          oy + row * scale,
          (col - runStart) * scale,
          scale * 1.05,
          'F',
        );
        runStart = -1;
      }
    }
  }
  return true;
}

/**
 * Pure-Node Unicode agreement PDF renderer using jsPDF + bundled FreeSans TTF fonts.
 * Supports Latin, INR ₹ (U+20B9), Devanagari (Hindi/Marathi), and fails closed for unsupported glyphs.
 * Requires zero Chromium / Playwright / fc-query runtime dependencies.
 */
export function createNodeUnicodeAgreementPdfRenderer({ regularFontPath, boldFontPath } = {}) {
  const regPath = resolveFontFile('FreeSans.ttf', regularFontPath, 'Regular');
  const bldPath = resolveFontFile('FreeSansBold.ttf', boldFontPath, 'Bold');
  const regularBytes = readFileSync(regPath);
  const boldBytes = readFileSync(bldPath);
  const regularRanges = parseTtfCodepointRanges(regularBytes);
  const boldRanges = parseTtfCodepointRanges(boldBytes);
  const regularBase64 = regularBytes.toString('base64');
  const boldBase64 = boldBytes.toString('base64');

  const isCovered = (ranges, cp) => ranges.some(([start, end]) => cp >= start && cp <= end);

  return async function renderNodeUnicodeAgreementPdf(input) {
    const fullText = electronicAcceptanceText(input);
    for (const ch of fullText) {
      const cp = ch.codePointAt(0);
      if (cp === 9 || cp === 10 || cp === 13 || cp === 0x200c || cp === 0x200d) continue;
      if (!isCovered(regularRanges, cp) && !isCovered(boldRanges, cp)) {
        throw new BackendHttpError(
          409,
          'PDF_SCRIPT_UNSUPPORTED',
          'Approved fonts do not cover every character in this agreement. No PDF was archived.',
        );
      }
    }

    const { payload, authorSignature, publisherSignature, executionRef } = input;
    const isExecuted = Boolean(authorSignature && publisherSignature);
    const statusLabel = isExecuted
      ? 'FULLY EXECUTED AGREEMENT'
      : publisherSignature
        ? 'PUBLISHER SIGNED · AWAITING AUTHOR'
        : 'DRAFT — FOR REVIEW ONLY';
    const statusBg = isExecuted ? SUCCESS_BG : publisherSignature ? SIGNED_BG : DRAFT_BG;
    const statusFg = isExecuted ? SUCCESS : publisherSignature ? NAVY : COPPER;

    const { rows, changes } = commercialSchedule(payload);
    const plan = payload.selectedPlanSnapshot ?? {};
    const negotiated = payload.negotiatedTerms ?? payload.agreementTerms ?? {};
    const services = Array.isArray(plan.includedServices) ? plan.includedServices.filter(Boolean) : [];
    const deliverables =
      Array.isArray(negotiated.customizedDeliverables) && negotiated.customizedDeliverables.length
        ? negotiated.customizedDeliverables.filter(Boolean)
        : Array.isArray(plan.deliverables)
          ? plan.deliverables.filter(Boolean)
          : [];
    const compactRows = rows.filter(([k]) => k !== 'Included services' && k !== 'Deliverables');

    const legal = payload.legalDocument?.text ?? '';
    const { meta, bodyText } = parseLeadingHeaderMetadata(legal);
    const publisherName = meta.publisherName || 'Astralink Publishing';
    const contactLine = [meta.email, meta.phone, meta.website].filter(Boolean).join(' · ') || meta.contact;

    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    doc.addFileToVFS('FreeSans.ttf', regularBase64);
    doc.addFont('FreeSans.ttf', 'FreeSans', 'normal');
    doc.addFileToVFS('FreeSansBold.ttf', boldBase64);
    doc.addFont('FreeSansBold.ttf', 'FreeSans', 'bold');

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 16;
    const contentWidth = pageWidth - margin * 2;
    const bottomSafeY = pageHeight - 20;

    const drawWatermark = () => {
      if (isExecuted) return;
      doc.saveGraphicsState();
      doc.setFont('FreeSans', 'bold');
      doc.setFontSize(publisherSignature ? 28 : 48);
      doc.setTextColor(242, 236, 232);
      doc.text(publisherSignature ? 'AWAITING AUTHOR' : 'DRAFT', pageWidth / 2, pageHeight / 2 + 12, {
        align: 'center',
        angle: 35,
      });
      doc.restoreGraphicsState();
    };

    const drawHeader = (isFirstPage) => {
      // Top Navy + Copper bar
      doc.setFillColor(...NAVY);
      doc.rect(0, 0, pageWidth, 2.2, 'F');
      doc.setFillColor(...COPPER);
      doc.rect(0, 2.2, pageWidth, 0.8, 'F');

      // Wordmark
      doc.setFont('FreeSans', 'bold');
      doc.setFontSize(isFirstPage ? 15 : 10);
      doc.setTextColor(...NAVY);
      doc.text(publisherName.toUpperCase(), margin, isFirstPage ? 14 : 11);

      // Status pill on top right
      doc.setFont('FreeSans', 'bold');
      doc.setFontSize(6.6);
      const pillW = Math.min(72, doc.getTextWidth(statusLabel) + 7);
      const pillX = pageWidth - margin - pillW;
      const pillY = isFirstPage ? 9.5 : 7;
      doc.setFillColor(...statusBg);
      doc.setDrawColor(...statusFg);
      doc.setLineWidth(0.25);
      doc.roundedRect(pillX, pillY, pillW, 5.5, 1.2, 1.2, 'FD');
      doc.setTextColor(...statusFg);
      doc.text(statusLabel, pillX + pillW / 2, pillY + 3.8, { align: 'center' });

      if (!isFirstPage) {
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.25);
        doc.line(margin, 15, pageWidth - margin, 15);
        return 21;
      }

      let hy = 18.5;
      doc.setFont('FreeSans', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      const subParts = [meta.registeredAddress, meta.gstin ? `GSTIN: ${meta.gstin}` : '', contactLine].filter(Boolean);
      if (subParts.length) {
        const subLines = doc.splitTextToSize(subParts.join('  ·  '), contentWidth);
        doc.text(subLines, margin, hy);
        hy += subLines.length * 3.8;
      }

      hy += 1.5;
      doc.setDrawColor(...RULE);
      doc.setLineWidth(0.3);
      doc.line(margin, hy, pageWidth - margin, hy);
      hy += 6;

      doc.setFont('FreeSans', 'bold');
      doc.setFontSize(15);
      doc.setTextColor(...NAVY);
      doc.text('BOOK PUBLISHING AGREEMENT', margin, hy);
      hy += 4.6;

      doc.setFont('FreeSans', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      const refLine = `Ref: ${executionRef}  ·  Revision ${payload.approvedRevision}${meta.jurisdiction ? `  ·  Jurisdiction: ${meta.jurisdiction}` : ''}`;
      doc.text(refLine, margin, hy);
      hy += 6;
      return hy;
    };

    let y = drawHeader(true);
    drawWatermark();

    const ensureSpace = (neededMm) => {
      if (y + neededMm <= bottomSafeY) return;
      doc.addPage();
      y = drawHeader(false);
      drawWatermark();
    };

    const sectionHeading = (title) => {
      ensureSpace(14);
      y += 2;
      doc.setFillColor(...COPPER);
      doc.rect(margin, y - 3.3, 1.3, 3.9, 'F');
      doc.setFont('FreeSans', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...NAVY);
      doc.text(title, margin + 3.2, y);
      y += 1.8;
      doc.setDrawColor(...RULE);
      doc.setLineWidth(0.25);
      doc.line(margin, y, pageWidth - margin, y);
      y += 5;
    };

    // Parties card
    ensureSpace(22);
    const halfW = (contentWidth - 4) / 2;
    doc.setFillColor(...TINT);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, y, halfW, 18, 1.2, 1.2, 'FD');
    doc.roundedRect(margin + halfW + 4, y, halfW, 18, 1.2, 1.2, 'FD');

    doc.setFont('FreeSans', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...COPPER);
    doc.text('PUBLISHER', margin + 3, y + 4.5);
    doc.text('AUTHOR', margin + halfW + 7, y + 4.5);

    doc.setFont('FreeSans', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...INK);
    doc.text(doc.splitTextToSize(publisherName, halfW - 6).slice(0, 1), margin + 3, y + 9.2);
    doc.text(doc.splitTextToSize(String(payload.authorName || 'Author'), halfW - 6).slice(0, 1), margin + halfW + 7, y + 9.2);

    doc.setFont('FreeSans', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...MUTED);
    const pubSub = [meta.registeredAddress || meta.jurisdiction, contactLine].filter(Boolean).join(' · ');
    if (pubSub) doc.text(doc.splitTextToSize(pubSub, halfW - 6).slice(0, 2), margin + 3, y + 13);
    const authorSub = [payload.authorEmail, payload.penName ? `Pen name: ${payload.penName}` : ''].filter(Boolean).join(' · ');
    if (authorSub) doc.text(doc.splitTextToSize(authorSub, halfW - 6).slice(0, 2), margin + halfW + 7, y + 13);
    y += 23;

    // Section 1
    sectionHeading('1. Book Details & Selected Publishing Plan');
    const colLabelW = 48;
    const colValW = contentWidth - colLabelW - 4;
    for (const [idx, [label, value]] of compactRows.entries()) {
      const valLines = doc.splitTextToSize(String(value ?? ''), colValW);
      const rowH = Math.max(6.2, valLines.length * 4 + 2.4);
      ensureSpace(rowH + 1);
      if (idx % 2 === 0) {
        doc.setFillColor(...TINT);
        doc.rect(margin, y - 3.4, contentWidth, rowH, 'F');
      }
      doc.setFont('FreeSans', 'bold');
      doc.setFontSize(8.4);
      doc.setTextColor(...MUTED);
      doc.text(String(label), margin + 2, y + 0.3);
      doc.setFont('FreeSans', 'normal');
      doc.setTextColor(...INK);
      doc.text(valLines, margin + colLabelW, y + 0.3);
      y += rowH;
    }
    y += 2.5;

    const renderBulletList = (heading, items) => {
      if (!items.length) return;
      ensureSpace(10);
      doc.setFont('FreeSans', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(...NAVY);
      doc.text(heading, margin, y);
      y += 4.4;
      doc.setFont('FreeSans', 'normal');
      doc.setFontSize(8.4);
      doc.setTextColor(...INK);
      for (const item of items) {
        const lines = doc.splitTextToSize(`•  ${String(item)}`, contentWidth - 4);
        ensureSpace(lines.length * 4 + 1);
        doc.text(lines, margin + 2, y);
        y += lines.length * 4 + 0.6;
      }
      y += 2;
    };

    renderBulletList('Included Services', services);
    renderBulletList('Deliverables', deliverables);

    // Section 2
    sectionHeading('2. Publishing Rights & Standard Terms');
    const legalLines = (bodyText || 'Standard publishing terms.')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of legalLines) {
      if (/^(?:Annexure B\b|2\.\s*(?:Annexure|Publishing Rights))/i.test(line)) continue;
      const isHeading = /^\d{1,2}\.\s/.test(line) && line.length <= 160;
      doc.setFont('FreeSans', isHeading ? 'bold' : 'normal');
      doc.setFontSize(isHeading ? 8.9 : 8.3);
      doc.setTextColor(...(isHeading ? NAVY : INK));
      const wrapped = doc.splitTextToSize(line, contentWidth);
      ensureSpace(wrapped.length * 4.1 + (isHeading ? 4 : 1.5));
      if (isHeading) y += 1.5;
      doc.text(wrapped, margin, y);
      y += wrapped.length * 4.1 + (isHeading ? 0.8 : 1.6);
    }

    // Section 3 (only when promotional discount or agreed variations exist)
    if (changes.length > 0) {
      sectionHeading('3. Promotional Discount & Agreed Variations');
      for (const [idx, [label, value]] of changes.entries()) {
        const valLines = doc.splitTextToSize(String(value ?? ''), colValW);
        const rowH = Math.max(6.2, valLines.length * 4 + 2.4);
        ensureSpace(rowH + 1);
        if (idx % 2 === 0) {
          doc.setFillColor(...TINT);
          doc.rect(margin, y - 3.4, contentWidth, rowH, 'F');
        }
        doc.setFont('FreeSans', 'bold');
        doc.setFontSize(8.4);
        doc.setTextColor(...MUTED);
        doc.text(String(label), margin + 2, y + 0.3);
        doc.setFont('FreeSans', 'normal');
        doc.setTextColor(...INK);
        doc.text(valLines, margin + colLabelW, y + 0.3);
        y += rowH;
      }
      y += 2;
    }

    // Execution & Electronic Acceptance Signature Cards
    sectionHeading(`${changes.length > 0 ? '4' : '3'}. Execution & Electronic Acceptance`);
    const boxW = (contentWidth - 6) / 2;
    const boxH = 38;
    ensureSpace(boxH + 22);

    const drawSigCard = (xPos, title, sig) => {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...RULE);
      doc.setLineWidth(0.3);
      doc.roundedRect(xPos, y, boxW, boxH, 1.2, 1.2, 'FD');

      doc.setFont('FreeSans', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...NAVY);
      doc.text(title.toUpperCase(), xPos + 4, y + 5.5);

      if (sig) {
        const drewVisual = sig.appearance
          ? drawMonoSignatureAppearance(doc, sig.appearance, xPos + 4, y + 7.5, boxW - 8, 12.5)
          : false;
        if (!drewVisual) {
          doc.setFont('FreeSans', 'bold');
          doc.setFontSize(12);
          doc.setTextColor(...NAVY);
          doc.text(doc.splitTextToSize(String(sig.typedName || ''), boxW - 8).slice(0, 1), xPos + 4, y + 16.5);
        }
        doc.setDrawColor(...RULE);
        doc.line(xPos + 4, y + 21.5, xPos + boxW - 4, y + 21.5);
        doc.setFont('FreeSans', 'bold');
        doc.setFontSize(8.6);
        doc.setTextColor(...INK);
        doc.text(doc.splitTextToSize(String(sig.typedName || ''), boxW - 8).slice(0, 1), xPos + 4, y + 26.2);
        doc.setFont('FreeSans', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...MUTED);
        if (sig.verifiedEmail) {
          doc.text(doc.splitTextToSize(String(sig.verifiedEmail), boxW - 8).slice(0, 1), xPos + 4, y + 30.5);
        }
        if (sig.signedAt) {
          doc.text(`Signed: ${formatDateTime(sig.signedAt)}`, xPos + 4, y + 34.5);
        }
      } else {
        doc.setFont('FreeSans', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(...MUTED);
        doc.text(isExecuted ? 'Signature not recorded' : 'Pending electronic signature', xPos + 4, y + 21);
      }
    };

    drawSigCard(margin, `For ${publisherName} (Publisher)`, publisherSignature);
    drawSigCard(margin + boxW + 6, 'For the Author', authorSignature);
    y += boxH + 5;

    // Attestation box
    const attText = [
      publisherSignature?.consentText ? `Publisher: ${publisherSignature.consentText}` : '',
      authorSignature?.consentText ? `Author: ${authorSignature.consentText}` : '',
      'Authenticated first-party electronic acceptance under Section 10A of the Information Technology Act, 2000 (India). Not a certified digital signature or Aadhaar eSign.',
    ]
      .filter(Boolean)
      .join(' ');
    const attLines = doc.splitTextToSize(attText, contentWidth - 8);
    const attH = attLines.length * 3.6 + 6;
    ensureSpace(attH + 2);
    doc.setFillColor(...TINT);
    doc.setDrawColor(...RULE);
    doc.roundedRect(margin, y, contentWidth, attH, 1, 1, 'FD');
    doc.setFont('FreeSans', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...MUTED);
    doc.text(attLines, margin + 4, y + 4.8);

    // Running footer on every page
    const totalPages = doc.getNumberOfPages();
    const footerTag = isExecuted ? 'EXECUTED' : 'DRAFT';
    for (let p = 1; p <= totalPages; p += 1) {
      doc.setPage(p);
      doc.setDrawColor(...RULE);
      doc.setLineWidth(0.25);
      doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14);
      doc.setFont('FreeSans', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(...MUTED);
      doc.text(
        `Confidential · ${publisherName} · ${executionRef} · ${footerTag}`,
        margin,
        pageHeight - 9.5,
      );
      doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 9.5, {
        align: 'right',
      });
    }

    const bytes = Buffer.from(doc.output('arraybuffer'));
    return validatePdfBytes(bytes);
  };
}
