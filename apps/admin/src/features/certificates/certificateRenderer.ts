import { jsPDF } from 'jspdf';
import { encodeQrMatrix } from './qrCodeMatrix';
import { buildPublicVerificationUrl } from './certificateModel';
import type {
  BookCertificateRecord,
  CertificateMasterSettings,
} from './certificateModel';

const A4_WIDTH_PX = 1654;
const A4_HEIGHT_PX = 2339;

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || !src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function resolveBrandLogoImage(
  customDataUrl: string | undefined,
  variant: 'vertical' | 'horizontal',
): Promise<HTMLImageElement | null> {
  if (customDataUrl?.trim()) {
    const customImg = await loadImageElement(customDataUrl.trim());
    if (customImg) return customImg;
  }
  const base =
    typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL
      ? (import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL
      : '/';
  const norm = base.endsWith('/') ? base : `${base}/`;
  const file =
    variant === 'vertical' ? 'astralink-signin-vertical.svg' : 'astralink-horizontal.svg';
  const candidates = Array.from(
    new Set([
      `${norm}brand/${file}`,
      `/brand/${file}`,
      `/admin/brand/${file}`,
      `/author-portal/brand/${file}`,
    ]),
  );
  for (const url of candidates) {
    const img = await loadImageElement(url);
    if (img) return img;
  }
  return null;
}

function wrapCanvasParagraph(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function drawFiligreeDivider(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  halfSpan: number,
  withCrest = false,
): void {
  ctx.save();
  const grad = ctx.createLinearGradient(cx - halfSpan, y, cx + halfSpan, y);
  grad.addColorStop(0, 'rgba(206, 108, 47, 0.08)');
  grad.addColorStop(0.25, '#C88844');
  grad.addColorStop(0.5, '#E3AE6B');
  grad.addColorStop(0.75, '#C88844');
  grad.addColorStop(1, 'rgba(206, 108, 47, 0.08)');

  ctx.strokeStyle = grad;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(cx - halfSpan, y);
  ctx.lineTo(cx - 28, y);
  ctx.moveTo(cx + 28, y);
  ctx.lineTo(cx + halfSpan, y);
  ctx.stroke();

  ctx.fillStyle = '#C9833E';
  ctx.beginPath();
  ctx.moveTo(cx, y - (withCrest ? 14 : 9));
  ctx.lineTo(cx + (withCrest ? 14 : 9), y);
  ctx.lineTo(cx, y + (withCrest ? 14 : 9));
  ctx.lineTo(cx - (withCrest ? 14 : 9), y);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#C9833E';
  ctx.lineWidth = 2;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + dir * 36, y, 7, 0, Math.PI * 2);
    ctx.stroke();
    if (withCrest) {
      ctx.beginPath();
      ctx.moveTo(cx + dir * 48, y);
      ctx.quadraticCurveTo(cx + dir * 72, y - 18, cx + dir * 96, y - 3);
      ctx.quadraticCurveTo(cx + dir * 114, y + 8, cx + dir * 130, y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawCelestialWatermark(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalAlpha = 0.036;
  ctx.strokeStyle = '#0A2A66';
  ctx.fillStyle = '#0A2A66';

  for (const radius of [310, 260, 175]) {
    ctx.lineWidth = radius === 260 ? 3 : 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (let i = 0; i < 12; i += 1) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 6);
    const len = i % 3 === 0 ? 245 : 155;
    const wid = i % 3 === 0 ? 20 : 11;
    ctx.beginPath();
    ctx.moveTo(0, -len);
    ctx.lineTo(wid, 0);
    ctx.lineTo(0, len * 0.25);
    ctx.lineTo(-wid, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawAstralCornerRibbonsAndFrame(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const paperGrad = ctx.createRadialGradient(w / 2, h * 0.45, 120, w / 2, h / 2, h * 0.72);
  paperGrad.addColorStop(0, '#FEFCF8');
  paperGrad.addColorStop(0.68, '#FAF6EE');
  paperGrad.addColorStop(1, '#F2EADF');
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0, 0, w, h);

  const sheen = ctx.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0, 'rgba(255,255,255,0.45)');
  sheen.addColorStop(0.5, 'rgba(232,191,136,0.06)');
  sheen.addColorStop(1, 'rgba(10,42,102,0.04)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  const navyGradTop = ctx.createLinearGradient(0, 0, w, 190);
  navyGradTop.addColorStop(0, '#071E4A');
  navyGradTop.addColorStop(0.5, '#0A2A66');
  navyGradTop.addColorStop(1, '#143B85');

  const goldGrad = ctx.createLinearGradient(0, 0, w, 0);
  goldGrad.addColorStop(0, '#B96B2B');
  goldGrad.addColorStop(0.28, '#E7B97A');
  goldGrad.addColorStop(0.5, '#CE6C2F');
  goldGrad.addColorStop(0.75, '#EAC085');
  goldGrad.addColorStop(1, '#B46427');

  ctx.fillStyle = goldGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, 168);
  ctx.lineTo(w * 0.67, 56);
  ctx.lineTo(w * 0.33, 56);
  ctx.lineTo(0, 168);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = navyGradTop;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, 134);
  ctx.lineTo(w * 0.64, 34);
  ctx.lineTo(w * 0.36, 34);
  ctx.lineTo(0, 134);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = goldGrad;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(w, h);
  ctx.lineTo(w, h - 186);
  ctx.lineTo(w * 0.7, h - 54);
  ctx.lineTo(w * 0.3, h - 54);
  ctx.lineTo(0, h - 186);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = navyGradTop;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(w, h);
  ctx.lineTo(w, h - 144);
  ctx.lineTo(w * 0.67, h - 32);
  ctx.lineTo(w * 0.33, h - 32);
  ctx.lineTo(0, h - 144);
  ctx.closePath();
  ctx.fill();

  const padOuter = 82;
  const padInner = 98;

  ctx.strokeStyle = '#C9833E';
  ctx.lineWidth = 3.5;
  ctx.strokeRect(padOuter, padOuter, w - padOuter * 2, h - padOuter * 2);

  ctx.strokeStyle = 'rgba(10, 42, 102, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(padInner, padInner, w - padInner * 2, h - padInner * 2);

  const corners: Array<[number, number, number, number]> = [
    [padInner, padInner, 1, 1],
    [w - padInner, padInner, -1, 1],
    [padInner, h - padInner, 1, -1],
    [w - padInner, h - padInner, -1, -1],
  ];
  ctx.strokeStyle = '#C9833E';
  ctx.lineWidth = 2.4;
  for (const [cx, cy, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * 42, cy + sy * 10);
    ctx.lineTo(cx + sx * 10, cy + sy * 10);
    ctx.lineTo(cx + sx * 10, cy + sy * 42);
    ctx.stroke();

    ctx.fillStyle = '#0A2A66';
    ctx.beginPath();
    ctx.moveTo(cx + sx * 18, cy + sy * 18 - 6);
    ctx.lineTo(cx + sx * 18 + 6, cy + sy * 18);
    ctx.lineTo(cx + sx * 18, cy + sy * 18 + 6);
    ctx.lineTo(cx + sx * 18 - 6, cy + sy * 18);
    ctx.closePath();
    ctx.fill();
  }
}

function drawEmbossedAstralSeal(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx, cy);

  const teeth = 36;
  ctx.fillStyle = '#D4944E';
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i += 1) {
    const r = i % 2 === 0 ? 78 : 71;
    const angle = (i * Math.PI) / teeth;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#0A2A66';
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#E8BD82';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, 54, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#F7DEC0';
  ctx.textAlign = 'center';
  ctx.font = '700 15px Georgia, "Times New Roman", serif';
  ctx.fillText('ASTRALINK', 0, -8);
  ctx.font = '600 11px "Segoe UI", Arial, sans-serif';
  ctx.fillText('OFFICIAL SEAL', 0, 11);
  ctx.fillStyle = '#CE6C2F';
  ctx.font = '700 14px Georgia, serif';
  ctx.fillText('★', 0, 31);

  ctx.restore();
}

function drawQrBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  boxSize: number,
  url: string,
  certId: string,
): void {
  const matrix = encodeQrMatrix(url);
  const n = matrix.length;
  const quiet = 3;
  const totalModules = n + quiet * 2;
  const cell = boxSize / totalModules;

  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#D5C5AE';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, boxSize, boxSize, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0A2A66';
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (matrix[r][c]) {
        const px = x + (c + quiet) * cell;
        const py = y + (r + quiet) * cell;
        ctx.fillRect(Math.floor(px), Math.floor(py), Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  ctx.fillStyle = '#475569';
  ctx.font = '700 15px "Segoe UI", Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SCAN TO VERIFY', x + boxSize / 2, y + boxSize + 24);

  if (certId.trim()) {
    ctx.fillStyle = '#0A2A66';
    ctx.font = '600 14px "Courier New", monospace';
    ctx.fillText(certId.trim(), x + boxSize / 2, y + boxSize + 44);
  }
  ctx.restore();
}

export async function renderCertificateToCanvas(
  canvas: HTMLCanvasElement,
  record: BookCertificateRecord,
  master: CertificateMasterSettings,
): Promise<void> {
  canvas.width = A4_WIDTH_PX;
  canvas.height = A4_HEIGHT_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = A4_WIDTH_PX;
  const h = A4_HEIGHT_PX;
  const cx = w / 2;

  const [verticalLogo, horizontalLogo, signatureImg] = await Promise.all([
    resolveBrandLogoImage(master.verticalLogoDataUrl, 'vertical'),
    resolveBrandLogoImage(master.horizontalLogoDataUrl, 'horizontal'),
    master.signatureDataUrl?.trim()
      ? loadImageElement(master.signatureDataUrl.trim())
      : Promise.resolve(null),
  ]);

  drawAstralCornerRibbonsAndFrame(ctx, w, h);
  drawCelestialWatermark(ctx, cx, h * 0.48);

  let cursorY = 235;

  if (master.logoPlacement === 'horizontal_top_crest' && horizontalLogo) {
    const maxW = 340;
    const maxH = 92;
    const scale = Math.min(maxW / horizontalLogo.width, maxH / horizontalLogo.height);
    const dw = horizontalLogo.width * scale;
    const dh = horizontalLogo.height * scale;
    ctx.drawImage(horizontalLogo, cx - dw / 2, 165, dw, dh);
    cursorY = 298;
  } else {
    drawFiligreeDivider(ctx, cx, 215, 290, true);
    cursorY = 305;
  }

  const heading = (record.headingOverride ?? master.heading).trim();
  if (heading) {
    ctx.save();
    ctx.fillStyle = '#0A2A66';
    ctx.textAlign = 'center';
    ctx.font = '700 60px Cinzel, "Trajan Pro", "Palatino Linotype", Georgia, serif';
    ctx.fillText(heading.toUpperCase(), cx, cursorY);
    ctx.restore();
    cursorY += 72;
  }

  const conferredPrefix = (record.conferredPrefixOverride ?? master.conferredPrefix).trim();
  if (conferredPrefix) {
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'center';
    ctx.font = '400 31px "Palatino Linotype", Georgia, serif';
    ctx.fillText(conferredPrefix, cx, cursorY);
    cursorY += 105;
  }

  const authorName = record.authorDisplayName.trim();
  if (authorName) {
    ctx.save();
    ctx.fillStyle = '#3B1618';
    ctx.textAlign = 'center';
    let authorFontSize = 94;
    ctx.font = `italic 600 ${authorFontSize}px "Cormorant Garamond", "Playfair Display", "Brush Script MT", Georgia, serif`;
    while (ctx.measureText(authorName).width > w - 340 && authorFontSize > 52) {
      authorFontSize -= 4;
      ctx.font = `italic 600 ${authorFontSize}px "Cormorant Garamond", "Playfair Display", Georgia, serif`;
    }
    ctx.fillText(authorName, cx, cursorY);
    ctx.restore();

    drawFiligreeDivider(ctx, cx, cursorY + 34, 240, false);
    cursorY += 108;
  }

  const workPrefix = (record.workPrefixOverride ?? master.workPrefix).trim();
  if (workPrefix && record.bookDisplayTitle.trim()) {
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'center';
    ctx.font = '400 30px "Palatino Linotype", Georgia, serif';
    ctx.fillText(workPrefix, cx, cursorY);
    cursorY += 76;
  }

  const bookTitle = record.bookDisplayTitle.trim();
  if (bookTitle) {
    ctx.save();
    ctx.fillStyle = '#0A2A66';
    ctx.textAlign = 'center';
    let titleSize = 62;
    ctx.font = `italic 700 ${titleSize}px "Playfair Display", "Cormorant Garamond", Georgia, serif`;
    const titleLines = wrapCanvasParagraph(ctx, bookTitle, w - 320);
    if (titleLines.length > 1) {
      titleSize = 50;
      ctx.font = `italic 700 ${titleSize}px "Playfair Display", "Cormorant Garamond", Georgia, serif`;
    }
    const wrappedTitle = wrapCanvasParagraph(ctx, bookTitle, w - 320).slice(0, 2);
    for (const line of wrappedTitle) {
      ctx.fillText(line, cx, cursorY);
      cursorY += titleSize + 14;
    }
    ctx.restore();
    cursorY += 24;
  }

  const citation = record.citationBody.trim();
  if (citation) {
    ctx.save();
    ctx.fillStyle = '#1E293B';
    ctx.textAlign = 'center';
    ctx.font = 'italic 400 31px "Palatino Linotype", "Book Antiqua", Georgia, serif';
    const lines = wrapCanvasParagraph(ctx, citation, w - 380).slice(0, 5);
    for (const line of lines) {
      ctx.fillText(line, cx, cursorY);
      cursorY += 46;
    }
    ctx.restore();
    cursorY += 28;
  }

  const cleanIsbn = record.isbn.trim();
  if (cleanIsbn) {
    const labelText = `ISBN : ${cleanIsbn}`;
    ctx.font = '700 33px "Palatino Linotype", Georgia, serif';
    const textW = ctx.measureText(labelText).width;
    const plaqueW = Math.max(540, textW + 120);
    const plaqueH = 82;
    const px = cx - plaqueW / 2;
    const py = cursorY;
    const cut = 22;

    const plaqueGrad = ctx.createLinearGradient(px, py, px + plaqueW, py + plaqueH);
    plaqueGrad.addColorStop(0, '#F6E5C8');
    plaqueGrad.addColorStop(0.5, '#E7C48E');
    plaqueGrad.addColorStop(1, '#F4DFBE');

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(px + cut, py);
    ctx.lineTo(px + plaqueW - cut, py);
    ctx.lineTo(px + plaqueW, py + cut);
    ctx.lineTo(px + plaqueW, py + plaqueH - cut);
    ctx.lineTo(px + plaqueW - cut, py + plaqueH);
    ctx.lineTo(px + cut, py + plaqueH);
    ctx.lineTo(px, py + plaqueH - cut);
    ctx.lineTo(px, py + cut);
    ctx.closePath();
    ctx.fillStyle = plaqueGrad;
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#0A2A66';
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    ctx.fillText(labelText, cx, py + 53);
    ctx.restore();

    cursorY += plaqueH + 54;
  } else {
    cursorY += 16;
  }

  const metaPairs: Array<[string, string]> = [
    ['Edition', record.editionLabel.trim()],
    ['Format', record.formatLabel.trim()],
    ['Year of Publication', record.publicationYear.trim()],
  ].filter(([, val]) => Boolean(val)) as Array<[string, string]>;

  if (metaPairs.length > 0) {
    ctx.textAlign = 'center';
    for (const [label, value] of metaPairs) {
      ctx.font = '700 28px Georgia, "Times New Roman", serif';
      const prefix = `${label}: `;
      const wPrefix = ctx.measureText(prefix).width;
      ctx.font = '400 28px Georgia, "Times New Roman", serif';
      const wVal = ctx.measureText(value).width;
      const startX = cx - (wPrefix + wVal) / 2;

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 28px Georgia, "Times New Roman", serif';
      ctx.fillText(prefix, startX, cursorY);
      ctx.font = '400 28px Georgia, "Times New Roman", serif';
      ctx.fillStyle = '#334155';
      ctx.fillText(value, startX + wPrefix, cursorY);
      cursorY += 44;
    }
    drawFiligreeDivider(ctx, cx, cursorY + 12, 240, false);
  }

  const rowTopY = 1650;
  const showQr = record.showQrOverride ?? master.showQrCode;

  if (showQr && master.verificationBaseUrl.trim()) {
    const verifyUrl = buildPublicVerificationUrl(
      master.verificationBaseUrl,
      record.certificateId,
    );
    drawQrBlock(ctx, 185, rowTopY, 210, verifyUrl, record.certificateId);
  }

  if (master.logoPlacement === 'vertical_bottom_center' && verticalLogo) {
    const maxW = 290;
    const maxH = 225;
    const scale = Math.min(maxW / verticalLogo.width, maxH / verticalLogo.height);
    const dw = verticalLogo.width * scale;
    const dh = verticalLogo.height * scale;
    ctx.drawImage(verticalLogo, cx - dw / 2, rowTopY + (220 - dh) / 2, dw, dh);
  } else if (master.logoPlacement === 'horizontal_bottom_center' && horizontalLogo) {
    const maxW = 340;
    const maxH = 120;
    const scale = Math.min(maxW / horizontalLogo.width, maxH / horizontalLogo.height);
    const dw = horizontalLogo.width * scale;
    const dh = horizontalLogo.height * scale;
    ctx.drawImage(horizontalLogo, cx - dw / 2, rowTopY + 55, dw, dh);
  } else if (master.logoPlacement === 'horizontal_top_crest') {
    drawEmbossedAstralSeal(ctx, cx, rowTopY + 112);
  }

  const sigName = master.signatoryName.trim();
  const sigRole = master.signatoryDesignation.trim();
  if (signatureImg || sigName || sigRole) {
    const sigCenterX = w - 325;
    if (signatureImg) {
      const maxW = 280;
      const maxH = 108;
      const scale = Math.min(maxW / signatureImg.width, maxH / signatureImg.height);
      const dw = signatureImg.width * scale;
      const dh = signatureImg.height * scale;
      ctx.drawImage(signatureImg, sigCenterX - dw / 2, rowTopY + 22 + (108 - dh), dw, dh);
    }

    ctx.strokeStyle = '#C9833E';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sigCenterX - 165, rowTopY + 142);
    ctx.lineTo(sigCenterX + 165, rowTopY + 142);
    ctx.stroke();

    ctx.textAlign = 'center';
    if (sigName) {
      ctx.fillStyle = '#B86B28';
      ctx.font = '700 31px Georgia, "Times New Roman", serif';
      ctx.fillText(sigName, sigCenterX, rowTopY + 180);
    }
    if (sigRole) {
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 25px Georgia, "Times New Roman", serif';
      ctx.fillText(sigRole, sigCenterX, rowTopY + 216);
    }
  }

  let footerY = 1978;
  ctx.textAlign = 'center';

  if (master.publisherName.trim()) {
    ctx.fillStyle = '#0A2A66';
    ctx.font = '700 34px Cinzel, Georgia, "Times New Roman", serif';
    ctx.fillText(master.publisherName.trim().toUpperCase(), cx, footerY);
    footerY += 42;
  }

  if (master.publisherTagline.trim()) {
    ctx.fillStyle = '#B86B28';
    ctx.font = '600 25px Georgia, "Times New Roman", serif';
    ctx.fillText(master.publisherTagline.trim(), cx, footerY);
    footerY += 36;
  }

  if (master.publisherAddress.trim()) {
    ctx.fillStyle = '#1E293B';
    ctx.font = '400 21px Georgia, "Times New Roman", serif';
    const addrLines = wrapCanvasParagraph(ctx, master.publisherAddress.trim(), w - 420).slice(0, 2);
    for (const line of addrLines) {
      ctx.fillText(line, cx, footerY);
      footerY += 29;
    }
  }

  if (master.publisherEmail.trim()) {
    ctx.fillStyle = '#1E293B';
    ctx.font = '400 21px Georgia, "Times New Roman", serif';
    ctx.fillText(`Email: ${master.publisherEmail.trim()}`, cx, footerY);
    footerY += 30;
  }

  if (master.publisherWebsite.trim()) {
    ctx.fillStyle = '#B86B28';
    ctx.font = '700 22px Georgia, "Times New Roman", serif';
    ctx.fillText(master.publisherWebsite.trim(), cx, footerY);
  }
}

export async function downloadPublishingCertificatePdf(
  record: BookCertificateRecord,
  master: CertificateMasterSettings,
): Promise<void> {
  if (record.customPdfDataUrl?.startsWith('data:application/pdf')) {
    const link = document.createElement('a');
    link.href = record.customPdfDataUrl;
    link.download =
      record.customPdfFileName || `Astralink-Certificate-${record.certificateId}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return;
  }

  const offscreen = document.createElement('canvas');
  await renderCertificateToCanvas(offscreen, record, master);
  const jpegDataUrl = offscreen.toDataURL('image/jpeg', 0.96);

  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  doc.addImage(jpegDataUrl, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');

  const safeSlug =
    record.bookDisplayTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 36) || record.certificateId;
  doc.save(`Astralink-Publishing-Certificate-${safeSlug}.pdf`);
}
