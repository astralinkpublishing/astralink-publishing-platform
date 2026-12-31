import { jsPDF } from 'jspdf';
import { encodeQrMatrix } from './qrCodeMatrix';
import {
  buildPublicVerificationUrl,
  clampCertificateScale,
  getCertificateFontSuite,
  isLandscapeCertificateTemplate,
} from './certificateModel';
import type {
  BookCertificateRecord,
  CertificateMasterSettings,
  CertificateTemplateId,
} from './certificateModel';

const PORTRAIT_W = 1654;
const PORTRAIT_H = 2339;
const LANDSCAPE_W = 2339;
const LANDSCAPE_H = 1654;

const CERTIFICATE_GOOGLE_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Alex+Brush&family=Cinzel+Decorative:wght@700&family=Cinzel:wght@600;700;800&family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500;1,600;1,700&family=EB+Garamond:ital,wght@0,400;0,600;0,700;1,400;1,600&family=Great+Vibes&family=Libre+Baskerville:ital,wght@0,400;0,700;1,400&family=Playfair+Display:ital,wght@0,600;0,700;1,600;1,700&display=swap';

let fontLoadPromise: Promise<void> | null = null;

export function ensureCertificateWebFontsLoaded(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve();
  }
  if (fontLoadPromise) return fontLoadPromise;

  fontLoadPromise = (async () => {
    try {
      const existing = document.getElementById('astralink-certificate-fonts');
      if (!existing) {
        const link = document.createElement('link');
        link.id = 'astralink-certificate-fonts';
        link.rel = 'stylesheet';
        link.href = CERTIFICATE_GOOGLE_FONTS_HREF;
        document.head.appendChild(link);
      }
      if (document.fonts?.load) {
        const specs = [
          '700 48px "Cinzel Decorative"',
          '700 48px Cinzel',
          '400 72px "Great Vibes"',
          '400 72px "Alex Brush"',
          'italic 700 64px "Cormorant Garamond"',
          '600 36px "EB Garamond"',
          '400 28px "Libre Baskerville"',
          'italic 700 48px "Playfair Display"',
        ];
        await Promise.race([
          Promise.allSettled(specs.map((s) => document.fonts.load(s))),
          new Promise((r) => window.setTimeout(r, 1100)),
        ]);
      }
    } catch {
      // Fallback to serif stacks cleanly when offline
    }
  })();

  return fontLoadPromise;
}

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
      `/assets/identity/${file}`,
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
  accent = '#C8863D',
  withScrolls = false,
): void {
  ctx.save();
  const grad = ctx.createLinearGradient(cx - halfSpan, y, cx + halfSpan, y);
  grad.addColorStop(0, 'rgba(200, 134, 61, 0.05)');
  grad.addColorStop(0.25, accent);
  grad.addColorStop(0.5, '#E9BF7E');
  grad.addColorStop(0.75, accent);
  grad.addColorStop(1, 'rgba(200, 134, 61, 0.05)');

  ctx.strokeStyle = grad;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(cx - halfSpan, y);
  ctx.lineTo(cx - 26, y);
  ctx.moveTo(cx + 26, y);
  ctx.lineTo(cx + halfSpan, y);
  ctx.stroke();

  const d = withScrolls ? 13 : 9;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(cx, y - d);
  ctx.lineTo(cx + d, y);
  ctx.lineTo(cx, y + d);
  ctx.lineTo(cx - d, y);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.9;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + dir * 34, y, 5.5, 0, Math.PI * 2);
    ctx.stroke();
    if (withScrolls) {
      ctx.beginPath();
      ctx.moveTo(cx + dir * 45, y);
      ctx.quadraticCurveTo(cx + dir * 70, y - 16, cx + dir * 96, y - 2);
      ctx.quadraticCurveTo(cx + dir * 114, y + 8, cx + dir * 132, y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawCornerRosette(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  strokeColor: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 8; i += 1) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    ctx.beginPath();
    ctx.ellipse(radius * 0.42, 0, radius * 0.42, radius * 0.16, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = strokeColor;
  ctx.beginPath();
  ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCelestialWatermark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale = 1,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.globalAlpha = 0.042;
  ctx.strokeStyle = '#0A2A66';
  ctx.fillStyle = '#0A2A66';

  for (const radius of [340, 290, 240, 155]) {
    ctx.lineWidth = radius === 290 ? 3.2 : 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 16; i += 1) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 8);
    const len = i % 4 === 0 ? 280 : i % 2 === 0 ? 210 : 140;
    const wid = i % 4 === 0 ? 22 : 10;
    ctx.beginPath();
    ctx.moveTo(0, -len);
    ctx.lineTo(wid, 0);
    ctx.lineTo(0, len * 0.22);
    ctx.lineTo(-wid, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawEmbossedSeal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius = 78,
  coreColor = '#0A2A66',
): void {
  ctx.save();
  ctx.translate(cx, cy);

  ctx.fillStyle = coreColor;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(dir * 16, radius * 0.65);
    ctx.lineTo(dir * 46, radius * 1.34);
    ctx.lineTo(dir * 26, radius * 1.24);
    ctx.lineTo(dir * 10, radius * 1.42);
    ctx.lineTo(dir * 2, radius * 0.75);
    ctx.closePath();
    ctx.fill();
  }

  const teeth = 40;
  const foilGrad = ctx.createLinearGradient(-radius, -radius, radius, radius);
  foilGrad.addColorStop(0, '#BA762E');
  foilGrad.addColorStop(0.35, '#F3CF92');
  foilGrad.addColorStop(0.65, '#C9853B');
  foilGrad.addColorStop(1, '#E9BE7A');
  ctx.fillStyle = foilGrad;

  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i += 1) {
    const r = i % 2 === 0 ? radius : radius * 0.91;
    const angle = (i * Math.PI) / teeth;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = coreColor;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.78, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#F0CB8E';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.68, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#FAE3BE';
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.round(radius * 0.19)}px Cinzel, Georgia, serif`;
  ctx.fillText('ASTRALINK', 0, -radius * 0.09);
  ctx.font = `600 ${Math.round(radius * 0.135)}px Cinzel, Georgia, serif`;
  ctx.fillText('OFFICIAL SEAL', 0, radius * 0.14);
  ctx.fillStyle = '#E6A65D';
  ctx.font = `700 ${Math.round(radius * 0.2)}px Georgia, serif`;
  ctx.fillText('★ ★ ★', 0, radius * 0.39);
  ctx.restore();
}

function drawQrBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  boxSize: number,
  url: string,
  certId: string,
  darkBackdrop = false,
): void {
  const matrix = encodeQrMatrix(url);
  const n = matrix.length;
  const quiet = 3;
  const totalModules = n + quiet * 2;
  const cell = boxSize / totalModules;

  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = darkBackdrop ? '#E5BA78' : '#C98943';
  ctx.lineWidth = 2.4;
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

  ctx.fillStyle = darkBackdrop ? '#F8E3C0' : '#334155';
  ctx.font = '700 14px Cinzel, Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('SCAN TO VERIFY', x + boxSize / 2, y + boxSize + 23);

  if (certId.trim()) {
    ctx.fillStyle = darkBackdrop ? '#FFFFFF' : '#0A2A66';
    ctx.font = '700 13.5px "Courier New", monospace';
    ctx.fillText(certId.trim(), x + boxSize / 2, y + boxSize + 42);
  }
  ctx.restore();
}

function drawTemplateFrame(
  ctx: CanvasRenderingContext2D,
  templateId: CertificateTemplateId,
  w: number,
  h: number,
): {
  stageLeft: number;
  stageRight: number;
  stageTop: number;
  stageBottom: number;
  accentPrimary: string;
  nameInk: string;
} {
  if (templateId === 'vertical_university_convocation') {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#FCF8EE');
    bg.addColorStop(0.5, '#F8F1E1');
    bg.addColorStop(1, '#F2E7D1');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#4A121B';
    ctx.lineWidth = 6;
    ctx.strokeRect(66, 66, w - 132, h - 132);
    ctx.strokeStyle = '#C4843C';
    ctx.lineWidth = 2.6;
    ctx.strokeRect(82, 82, w - 164, h - 164);
    ctx.strokeStyle = '#0A2A66';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(96, 96, w - 192, h - 192);

    ctx.fillStyle = '#C4843C';
    for (let bx = 130; bx <= w - 130; bx += 22) {
      ctx.beginPath();
      ctx.arc(bx, 74, 2.2, 0, Math.PI * 2);
      ctx.arc(bx, h - 74, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    drawCornerRosette(ctx, 118, 118, 28, '#4A121B');
    drawCornerRosette(ctx, w - 118, 118, 28, '#4A121B');
    drawCornerRosette(ctx, 118, h - 118, 28, '#4A121B');
    drawCornerRosette(ctx, w - 118, h - 118, 28, '#4A121B');
    drawCelestialWatermark(ctx, w / 2, h * 0.46, 1.05);

    return {
      stageLeft: 155,
      stageRight: w - 155,
      stageTop: 150,
      stageBottom: h - 150,
      accentPrimary: '#4A121B',
      nameInk: '#4A121B',
    };
  }

  if (templateId === 'vertical_heritage_laureate') {
    ctx.fillStyle = '#071D49';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#D9A45B';
    ctx.lineWidth = 2.4;
    ctx.strokeRect(36, 36, w - 72, h - 72);

    const pad = 74;
    const vellum = ctx.createRadialGradient(w / 2, h * 0.45, 100, w / 2, h / 2, h * 0.65);
    vellum.addColorStop(0, '#FFFDF9');
    vellum.addColorStop(1, '#F5EFE2');
    ctx.fillStyle = vellum;
    ctx.fillRect(pad, pad, w - pad * 2, h - pad * 2);

    const inPad = 104;
    ctx.strokeStyle = '#C6853B';
    ctx.lineWidth = 3;
    ctx.strokeRect(inPad, inPad, w - inPad * 2, h - inPad * 2);
    ctx.strokeStyle = 'rgba(10,42,102,0.35)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(inPad + 12, inPad + 12, w - (inPad + 12) * 2, h - (inPad + 12) * 2);

    drawCornerRosette(ctx, inPad + 34, inPad + 34, 24, '#C6853B');
    drawCornerRosette(ctx, w - inPad - 34, inPad + 34, 24, '#C6853B');
    drawCornerRosette(ctx, inPad + 34, h - inPad - 34, 24, '#C6853B');
    drawCornerRosette(ctx, w - inPad - 34, h - inPad - 34, 24, '#C6853B');
    drawCelestialWatermark(ctx, w / 2, h * 0.47, 1.0);

    return {
      stageLeft: 165,
      stageRight: w - 165,
      stageTop: 156,
      stageBottom: h - 156,
      accentPrimary: '#0A2A66',
      nameInk: '#0A2A66',
    };
  }

  if (templateId === 'horizontal_imperial_diploma') {
    const bg = ctx.createRadialGradient(w / 2, h / 2, 120, w / 2, h / 2, w * 0.65);
    bg.addColorStop(0, '#FFFDF8');
    bg.addColorStop(0.7, '#F9F3E6');
    bg.addColorStop(1, '#EFE4CE');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#071E4A';
    ctx.fillRect(0, 0, w, 34);
    ctx.fillRect(0, h - 34, w, 34);
    ctx.fillStyle = '#CE8A3E';
    ctx.fillRect(0, 34, w, 7);
    ctx.fillRect(0, h - 41, w, 7);

    ctx.strokeStyle = '#0A2A66';
    ctx.lineWidth = 4.5;
    ctx.strokeRect(64, 68, w - 128, h - 136);
    ctx.strokeStyle = '#C8853B';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(80, 84, w - 160, h - 168);

    drawCornerRosette(ctx, 114, 118, 28, '#C8853B');
    drawCornerRosette(ctx, w - 114, 118, 28, '#C8853B');
    drawCornerRosette(ctx, 114, h - 118, 28, '#C8853B');
    drawCornerRosette(ctx, w - 114, h - 118, 28, '#C8853B');
    drawCelestialWatermark(ctx, w / 2, h * 0.46, 0.92);

    return {
      stageLeft: 160,
      stageRight: w - 160,
      stageTop: 120,
      stageBottom: h - 118,
      accentPrimary: '#0A2A66',
      nameInk: '#3F1419',
    };
  }

  if (templateId === 'horizontal_presidential_guild') {
    const spineW = 570;
    const cream = ctx.createLinearGradient(spineW, 0, w, h);
    cream.addColorStop(0, '#FFFDF9');
    cream.addColorStop(1, '#F5EDE0');
    ctx.fillStyle = cream;
    ctx.fillRect(0, 0, w, h);

    const navy = ctx.createLinearGradient(0, 0, spineW, h);
    navy.addColorStop(0, '#06183D');
    navy.addColorStop(0.55, '#0A2A66');
    navy.addColorStop(1, '#103783');
    ctx.fillStyle = navy;
    ctx.fillRect(0, 0, spineW, h);

    ctx.fillStyle = '#D99B4E';
    ctx.fillRect(spineW - 12, 0, 6, h);
    ctx.fillStyle = '#F5D59B';
    ctx.fillRect(spineW - 4, 0, 4, h);

    ctx.strokeStyle = '#C8853B';
    ctx.lineWidth = 2.8;
    ctx.strokeRect(spineW + 46, 52, w - spineW - 98, h - 104);
    ctx.strokeStyle = 'rgba(10,42,102,0.28)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(spineW + 58, 64, w - spineW - 122, h - 128);

    drawCornerRosette(ctx, spineW + 86, 92, 22, '#C8853B');
    drawCornerRosette(ctx, w - 80, 92, 22, '#C8853B');
    drawCornerRosette(ctx, spineW + 86, h - 92, 22, '#C8853B');
    drawCornerRosette(ctx, w - 80, h - 92, 22, '#C8853B');
    drawCelestialWatermark(ctx, spineW + (w - spineW) / 2, h * 0.46, 0.88);

    return {
      stageLeft: spineW + 100,
      stageRight: w - 100,
      stageTop: 104,
      stageBottom: h - 100,
      accentPrimary: '#0A2A66',
      nameInk: '#0A2A66',
    };
  }

  const paperGrad = ctx.createRadialGradient(w / 2, h * 0.45, 120, w / 2, h / 2, h * 0.72);
  paperGrad.addColorStop(0, '#FEFCF8');
  paperGrad.addColorStop(0.68, '#FAF5EB');
  paperGrad.addColorStop(1, '#F0E6D6');
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0, 0, w, h);

  const navyGrad = ctx.createLinearGradient(0, 0, w, 190);
  navyGrad.addColorStop(0, '#071E4A');
  navyGrad.addColorStop(0.5, '#0A2A66');
  navyGrad.addColorStop(1, '#143B85');

  const goldGrad = ctx.createLinearGradient(0, 0, w, 0);
  goldGrad.addColorStop(0, '#B96B2B');
  goldGrad.addColorStop(0.3, '#E8BC7D');
  goldGrad.addColorStop(0.5, '#CE6C2F');
  goldGrad.addColorStop(0.75, '#EBC287');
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

  ctx.fillStyle = navyGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, 132);
  ctx.lineTo(w * 0.64, 34);
  ctx.lineTo(w * 0.36, 34);
  ctx.lineTo(0, 132);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = goldGrad;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(w, h);
  ctx.lineTo(w, h - 184);
  ctx.lineTo(w * 0.7, h - 54);
  ctx.lineTo(w * 0.3, h - 54);
  ctx.lineTo(0, h - 184);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = navyGrad;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(w, h);
  ctx.lineTo(w, h - 142);
  ctx.lineTo(w * 0.67, h - 32);
  ctx.lineTo(w * 0.33, h - 32);
  ctx.lineTo(0, h - 142);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#C9833E';
  ctx.lineWidth = 3.6;
  ctx.strokeRect(82, 82, w - 164, h - 164);
  ctx.strokeStyle = 'rgba(10, 42, 102, 0.38)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(98, 98, w - 196, h - 196);

  drawCornerRosette(ctx, 126, 126, 24, '#C9833E');
  drawCornerRosette(ctx, w - 126, 126, 24, '#C9833E');
  drawCornerRosette(ctx, 126, h - 126, 24, '#C9833E');
  drawCornerRosette(ctx, w - 126, h - 126, 24, '#C9833E');
  drawCelestialWatermark(ctx, w / 2, h * 0.47, 1.05);

  return {
    stageLeft: 160,
    stageRight: w - 160,
    stageTop: 155,
    stageBottom: h - 165,
    accentPrimary: '#0A2A66',
    nameInk: '#3B1618',
  };
}

function drawSignatoryBlock(
  ctx: CanvasRenderingContext2D,
  sigCenterX: number,
  topY: number,
  signatureImg: HTMLImageElement | null,
  master: CertificateMasterSettings,
  bodyFamily: string,
): void {
  const sigName = master.signatoryName.trim();
  const sigRole = master.signatoryDesignation.trim();
  if (!signatureImg && !sigName && !sigRole) return;

  if (signatureImg) {
    const sc = Math.min(270 / signatureImg.width, 104 / signatureImg.height);
    const dw = signatureImg.width * sc;
    const dh = signatureImg.height * sc;
    ctx.drawImage(signatureImg, sigCenterX - dw / 2, topY + (106 - dh), dw, dh);
  }

  ctx.strokeStyle = '#C9833E';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(sigCenterX - 165, topY + 122);
  ctx.lineTo(sigCenterX + 165, topY + 122);
  ctx.stroke();

  ctx.textAlign = 'center';
  if (sigName) {
    ctx.fillStyle = '#9A4E1C';
    ctx.font = `700 30px ${bodyFamily}`;
    ctx.fillText(sigName, sigCenterX, topY + 160);
  }
  if (sigRole) {
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 23px ${bodyFamily}`;
    ctx.fillText(sigRole, sigCenterX, topY + 194);
  }
}

export async function renderCertificateToCanvas(
  canvas: HTMLCanvasElement,
  record: BookCertificateRecord,
  master: CertificateMasterSettings,
): Promise<void> {
  await ensureCertificateWebFontsLoaded();

  const templateId: CertificateTemplateId =
    record.templateIdOverride ?? master.templateId ?? 'vertical_sovereign_charter';
  const isLandscape = isLandscapeCertificateTemplate(templateId);
  const w = isLandscape ? LANDSCAPE_W : PORTRAIT_W;
  const h = isLandscape ? LANDSCAPE_H : PORTRAIT_H;

  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const fontSuite = getCertificateFontSuite(
    record.fontSuiteIdOverride ?? master.fontSuiteId,
  );
  const hScale =
    clampCertificateScale(record.headingScaleOverride ?? master.headingScalePct, 100) / 100;
  const nameScale =
    clampCertificateScale(
      record.authorNameScaleOverride ?? master.authorNameScalePct,
      108,
    ) / 100;
  const titleScale =
    clampCertificateScale(
      record.bookTitleScaleOverride ?? master.bookTitleScalePct,
      104,
    ) / 100;
  const bodyScale =
    clampCertificateScale(record.bodyScaleOverride ?? master.bodyScalePct, 102) / 100;

  const densityMult =
    master.contentDensity === 'compact'
      ? 0.84
      : master.contentDensity === 'grand'
        ? 1.16
        : 1.0;

  const [verticalLogo, horizontalLogo, signatureImg] = await Promise.all([
    resolveBrandLogoImage(master.verticalLogoDataUrl, 'vertical'),
    resolveBrandLogoImage(master.horizontalLogoDataUrl, 'horizontal'),
    master.signatureDataUrl?.trim()
      ? loadImageElement(master.signatureDataUrl.trim())
      : Promise.resolve(null),
  ]);

  const stage = drawTemplateFrame(ctx, templateId, w, h);
  const cx = (stage.stageLeft + stage.stageRight) / 2;
  const stageW = stage.stageRight - stage.stageLeft;
  const showQr = record.showQrOverride ?? master.showQrCode;
  const verifyUrl = buildPublicVerificationUrl(
    master.verificationBaseUrl,
    record.certificateId,
  );

  if (templateId === 'horizontal_presidential_guild') {
    const spineCx = 278;
    if (verticalLogo && master.logoPlacement !== 'none') {
      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#E5BA78';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(spineCx - 145, 108, 290, 220, 18);
      ctx.fill();
      ctx.stroke();
      const sc = Math.min(240 / verticalLogo.width, 185 / verticalLogo.height);
      const dw = verticalLogo.width * sc;
      const dh = verticalLogo.height * sc;
      ctx.drawImage(verticalLogo, spineCx - dw / 2, 108 + (220 - dh) / 2, dw, dh);
      ctx.restore();
    }
    drawEmbossedSeal(ctx, spineCx, h * 0.49, 96, '#4A121B');
    if (showQr) {
      drawQrBlock(ctx, spineCx - 105, h - 385, 210, verifyUrl, record.certificateId, true);
    }
  }

  let bodyZoneTop = stage.stageTop + (isLandscape ? 20 : 35);
  if (templateId !== 'horizontal_presidential_guild') {
    const showTopHoriz =
      master.logoPlacement === 'horizontal_top_crest' ||
      templateId === 'vertical_heritage_laureate';
    if (showTopHoriz && horizontalLogo && master.logoPlacement !== 'none') {
      const maxW = isLandscape ? 360 : 380;
      const maxH = isLandscape ? 88 : 104;
      const sc = Math.min(maxW / horizontalLogo.width, maxH / horizontalLogo.height);
      const dw = horizontalLogo.width * sc;
      const dh = horizontalLogo.height * sc;
      ctx.drawImage(horizontalLogo, cx - dw / 2, bodyZoneTop, dw, dh);
      bodyZoneTop += dh + (isLandscape ? 26 : 38);
    } else {
      drawFiligreeDivider(
        ctx,
        cx,
        bodyZoneTop + 18,
        Math.min(340, stageW * 0.36),
        '#C8863D',
        true,
      );
      bodyZoneTop += isLandscape ? 48 : 66;
    }
  } else {
    drawFiligreeDivider(ctx, cx, bodyZoneTop + 16, 280, '#C8863D', true);
    bodyZoneTop += 52;
  }

  const footerReserve = isLandscape
    ? templateId === 'horizontal_presidential_guild'
      ? 250
      : 335
    : 590;
  const bodyZoneBottom = stage.stageBottom - footerReserve;

  const heading = (record.headingOverride ?? master.heading).trim();
  const conferredPrefix = (record.conferredPrefixOverride ?? master.conferredPrefix).trim();
  const authorName = record.authorDisplayName.trim();
  const workPrefix = (record.workPrefixOverride ?? master.workPrefix).trim();
  const bookTitle = record.bookDisplayTitle.trim();
  const citation = record.citationBody.trim();
  const cleanIsbn = record.isbn.trim();
  const metaItems = [
    record.editionLabel.trim() ? `Edition: ${record.editionLabel.trim()}` : '',
    record.formatLabel.trim() ? `Format: ${record.formatLabel.trim()}` : '',
    record.publicationYear.trim() ? `Published: ${record.publicationYear.trim()}` : '',
  ].filter(Boolean);

  const baseHeadingPx = Math.round((isLandscape ? 54 : 62) * hScale);
  const baseIntroPx = Math.round((isLandscape ? 29 : 33) * bodyScale);
  const baseNamePx = Math.round((isLandscape ? 104 : 114) * nameScale);
  const baseTitlePx = Math.round((isLandscape ? 54 : 64) * titleScale);
  const baseCitationPx = Math.round((isLandscape ? 28 : 33) * bodyScale);

  ctx.font = `italic 700 ${baseTitlePx}px ${fontSuite.titleFamily}`;
  const titleLines = bookTitle
    ? wrapCanvasParagraph(ctx, bookTitle, stageW - 80).slice(0, 2)
    : [];

  ctx.font = `italic 400 ${baseCitationPx}px ${fontSuite.bodyFamily}`;
  const citationLines = citation
    ? wrapCanvasParagraph(ctx, citation, stageW - (isLandscape ? 140 : 100)).slice(
        0,
        isLandscape ? 3 : 5,
      )
    : [];

  interface DrawStep {
    height: number;
    draw: (topY: number) => void;
  }
  const steps: DrawStep[] = [];

  if (heading) {
    steps.push({
      height: baseHeadingPx + 14,
      draw: (topY) => {
        ctx.save();
        ctx.fillStyle = stage.accentPrimary;
        ctx.textAlign = 'center';
        let sz = baseHeadingPx;
        ctx.font = `700 ${sz}px ${fontSuite.headingFamily}`;
        while (ctx.measureText(heading.toUpperCase()).width > stageW - 40 && sz > 32) {
          sz -= 2;
          ctx.font = `700 ${sz}px ${fontSuite.headingFamily}`;
        }
        ctx.fillText(heading.toUpperCase(), cx, topY + sz * 0.85);
        ctx.restore();
      },
    });
  }

  if (conferredPrefix) {
    steps.push({
      height: baseIntroPx + 10,
      draw: (topY) => {
        ctx.fillStyle = '#334155';
        ctx.textAlign = 'center';
        ctx.font = `italic 400 ${baseIntroPx}px ${fontSuite.bodyFamily}`;
        ctx.fillText(conferredPrefix, cx, topY + baseIntroPx * 0.85);
      },
    });
  }

  if (authorName) {
    const nameBlockH = baseNamePx + 42;
    steps.push({
      height: nameBlockH,
      draw: (topY) => {
        ctx.save();
        ctx.fillStyle = stage.nameInk;
        ctx.textAlign = 'center';
        const stylePrefix = `${fontSuite.authorItalic ? 'italic ' : ''}${fontSuite.authorWeight}`;
        let sz = baseNamePx;
        ctx.font = `${stylePrefix} ${sz}px ${fontSuite.authorFamily}`;
        while (ctx.measureText(authorName).width > stageW - 70 && sz > 48) {
          sz -= 4;
          ctx.font = `${stylePrefix} ${sz}px ${fontSuite.authorFamily}`;
        }
        ctx.fillText(authorName, cx, topY + sz * 0.82);
        ctx.restore();
        drawFiligreeDivider(
          ctx,
          cx,
          topY + baseNamePx + 22,
          Math.min(310, stageW * 0.32),
          '#C8863D',
          false,
        );
      },
    });
  }

  if (workPrefix && bookTitle) {
    steps.push({
      height: baseIntroPx + 8,
      draw: (topY) => {
        ctx.fillStyle = '#334155';
        ctx.textAlign = 'center';
        ctx.font = `400 ${baseIntroPx}px ${fontSuite.bodyFamily}`;
        ctx.fillText(workPrefix, cx, topY + baseIntroPx * 0.85);
      },
    });
  }

  if (titleLines.length > 0) {
    const lineH = Math.round(baseTitlePx * 1.18);
    steps.push({
      height: titleLines.length * lineH,
      draw: (topY) => {
        ctx.save();
        ctx.fillStyle = '#0A2A66';
        ctx.textAlign = 'center';
        const sz = titleLines.length > 1 ? Math.round(baseTitlePx * 0.88) : baseTitlePx;
        ctx.font = `italic 700 ${sz}px ${fontSuite.titleFamily}`;
        titleLines.forEach((ln, idx) => {
          const openQ = idx === 0 ? '“' : '';
          const closeQ = idx === titleLines.length - 1 ? '”' : '';
          ctx.fillText(`${openQ}${ln}${closeQ}`, cx, topY + sz * 0.86 + idx * lineH);
        });
        ctx.restore();
      },
    });
  }

  if (citationLines.length > 0) {
    const cLineH = Math.round(baseCitationPx * 1.42);
    steps.push({
      height: citationLines.length * cLineH,
      draw: (topY) => {
        ctx.save();
        ctx.fillStyle = '#1E293B';
        ctx.textAlign = 'center';
        ctx.font = `italic 400 ${baseCitationPx}px ${fontSuite.bodyFamily}`;
        citationLines.forEach((ln, idx) => {
          ctx.fillText(ln, cx, topY + baseCitationPx * 0.88 + idx * cLineH);
        });
        ctx.restore();
      },
    });
  }

  if (cleanIsbn) {
    const plaqueH = isLandscape ? 68 : 78;
    steps.push({
      height: plaqueH,
      draw: (topY) => {
        const labelText = `ISBN : ${cleanIsbn}`;
        ctx.save();
        ctx.font = `700 ${isLandscape ? 29 : 33}px Cinzel, ${fontSuite.bodyFamily}`;
        const tw = ctx.measureText(labelText).width;
        const pw = Math.max(isLandscape ? 480 : 540, tw + 110);
        const px = cx - pw / 2;
        const cut = 18;
        const grad = ctx.createLinearGradient(px, topY, px + pw, topY + plaqueH);
        grad.addColorStop(0, '#F7E7CA');
        grad.addColorStop(0.5, '#E7C38A');
        grad.addColorStop(1, '#F5E1BF');

        ctx.beginPath();
        ctx.moveTo(px + cut, topY);
        ctx.lineTo(px + pw - cut, topY);
        ctx.lineTo(px + pw, topY + cut);
        ctx.lineTo(px + pw, topY + plaqueH - cut);
        ctx.lineTo(px + pw - cut, topY + plaqueH);
        ctx.lineTo(px + cut, topY + plaqueH);
        ctx.lineTo(px, topY + plaqueH - cut);
        ctx.lineTo(px, topY + cut);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.lineWidth = 2.8;
        ctx.strokeStyle = stage.accentPrimary;
        ctx.stroke();

        ctx.fillStyle = '#0F172A';
        ctx.textAlign = 'center';
        ctx.fillText(labelText, cx, topY + plaqueH * 0.65);
        ctx.restore();
      },
    });
  }

  if (metaItems.length > 0) {
    const metaFontPx = Math.round((isLandscape ? 25 : 28) * bodyScale);
    steps.push({
      height: metaFontPx + 20,
      draw: (topY) => {
        ctx.save();
        ctx.fillStyle = '#1E293B';
        ctx.textAlign = 'center';
        ctx.font = `600 ${metaFontPx}px ${fontSuite.bodyFamily}`;
        ctx.fillText(metaItems.join('    ·    '), cx, topY + metaFontPx * 0.85);
        ctx.restore();
      },
    });
  }

  const totalContentH = steps.reduce((sum, s) => sum + s.height, 0);
  const availableH = Math.max(totalContentH + 40, bodyZoneBottom - bodyZoneTop);
  const spareH = Math.max(20, availableH - totalContentH);
  const rawGap = steps.length > 1 ? (spareH / (steps.length + 1)) * densityMult : 24;
  const gap = Math.min(isLandscape ? 42 : 68, Math.max(isLandscape ? 14 : 22, rawGap));
  const usedSpan = totalContentH + gap * Math.max(0, steps.length - 1);
  let cursorY = bodyZoneTop + Math.max(0, (availableH - usedSpan) / 2);

  for (const step of steps) {
    step.draw(cursorY);
    cursorY += step.height + gap;
  }

  if (templateId === 'horizontal_presidential_guild') {
    const footTop = h - 295;
    ctx.save();
    ctx.textAlign = 'left';
    const impX = stage.stageLeft + 24;
    let iy = footTop + 48;
    if (master.publisherName.trim()) {
      ctx.fillStyle = '#0A2A66';
      ctx.font = `700 28px ${fontSuite.headingFamily}`;
      ctx.fillText(master.publisherName.trim().toUpperCase(), impX, iy);
      iy += 34;
    }
    if (master.publisherTagline.trim()) {
      ctx.fillStyle = '#B86B28';
      ctx.font = `600 21px ${fontSuite.bodyFamily}`;
      ctx.fillText(master.publisherTagline.trim(), impX, iy);
      iy += 28;
    }
    if (master.publisherAddress.trim()) {
      ctx.fillStyle = '#334155';
      ctx.font = `400 18px ${fontSuite.bodyFamily}`;
      const aLines = wrapCanvasParagraph(ctx, master.publisherAddress.trim(), 740).slice(0, 2);
      for (const ln of aLines) {
        ctx.fillText(ln, impX, iy);
        iy += 24;
      }
    }
    const contactLine = [master.publisherEmail.trim(), master.publisherWebsite.trim()]
      .filter(Boolean)
      .join('  ·  ');
    if (contactLine) {
      ctx.fillStyle = '#0A2A66';
      ctx.font = `600 19px ${fontSuite.bodyFamily}`;
      ctx.fillText(contactLine, impX, iy + 4);
    }
    ctx.restore();

    const sigCx = stage.stageRight - 220;
    drawSignatoryBlock(ctx, sigCx, footTop + 14, signatureImg, master, fontSuite.bodyFamily);
    return;
  }

  if (isLandscape) {
    const bandY = h - 385;
    if (showQr) {
      drawQrBlock(ctx, stage.stageLeft + 30, bandY, 184, verifyUrl, record.certificateId);
    }

    if (master.logoPlacement === 'vertical_bottom_center' && verticalLogo) {
      const sc = Math.min(240 / verticalLogo.width, 160 / verticalLogo.height);
      const dw = verticalLogo.width * sc;
      const dh = verticalLogo.height * sc;
      ctx.drawImage(verticalLogo, cx - dw / 2, bandY - 6, dw, dh);
    } else {
      drawEmbossedSeal(ctx, cx, bandY + 76, 74, stage.accentPrimary);
    }

    drawSignatoryBlock(
      ctx,
      stage.stageRight - 215,
      bandY + 8,
      signatureImg,
      master,
      fontSuite.bodyFamily,
    );

    let fy = h - 156;
    ctx.textAlign = 'center';
    if (master.publisherName.trim()) {
      ctx.fillStyle = '#0A2A66';
      ctx.font = `700 26px ${fontSuite.headingFamily}`;
      ctx.fillText(master.publisherName.trim().toUpperCase(), cx, fy);
      fy += 30;
    }
    const subImprint = [master.publisherTagline.trim(), master.publisherWebsite.trim()]
      .filter(Boolean)
      .join('  ·  ');
    if (subImprint) {
      ctx.fillStyle = '#8C521A';
      ctx.font = `600 20px ${fontSuite.bodyFamily}`;
      ctx.fillText(subImprint, cx, fy);
    }
    return;
  }

  const rowTopY = h - 680;
  if (showQr) {
    drawQrBlock(ctx, stage.stageLeft + 24, rowTopY, 206, verifyUrl, record.certificateId);
  }

  if (
    master.logoPlacement === 'vertical_bottom_center' &&
    verticalLogo &&
    templateId !== 'vertical_heritage_laureate'
  ) {
    const sc = Math.min(285 / verticalLogo.width, 220 / verticalLogo.height);
    const dw = verticalLogo.width * sc;
    const dh = verticalLogo.height * sc;
    ctx.drawImage(verticalLogo, cx - dw / 2, rowTopY + (215 - dh) / 2, dw, dh);
  } else if (master.logoPlacement === 'horizontal_bottom_center' && horizontalLogo) {
    const sc = Math.min(330 / horizontalLogo.width, 116 / horizontalLogo.height);
    const dw = horizontalLogo.width * sc;
    const dh = horizontalLogo.height * sc;
    ctx.drawImage(horizontalLogo, cx - dw / 2, rowTopY + 52, dw, dh);
  } else if (master.logoPlacement !== 'none') {
    drawEmbossedSeal(ctx, cx, rowTopY + 104, 82, stage.accentPrimary);
  }

  drawSignatoryBlock(
    ctx,
    stage.stageRight - 185,
    rowTopY + 14,
    signatureImg,
    master,
    fontSuite.bodyFamily,
  );

  let footerY = h - 365;
  ctx.textAlign = 'center';
  if (master.publisherName.trim()) {
    ctx.fillStyle = stage.accentPrimary;
    ctx.font = `700 33px ${fontSuite.headingFamily}`;
    ctx.fillText(master.publisherName.trim().toUpperCase(), cx, footerY);
    footerY += 40;
  }
  if (master.publisherTagline.trim()) {
    ctx.fillStyle = '#B86B28';
    ctx.font = `600 24px ${fontSuite.bodyFamily}`;
    ctx.fillText(master.publisherTagline.trim(), cx, footerY);
    footerY += 34;
  }
  if (master.publisherAddress.trim()) {
    ctx.fillStyle = '#1E293B';
    ctx.font = `400 21px ${fontSuite.bodyFamily}`;
    const addrLines = wrapCanvasParagraph(ctx, master.publisherAddress.trim(), stageW - 80).slice(
      0,
      2,
    );
    for (const line of addrLines) {
      ctx.fillText(line, cx, footerY);
      footerY += 28;
    }
  }
  const contactFooter = [
    master.publisherEmail.trim() ? `Email: ${master.publisherEmail.trim()}` : '',
    master.publisherWebsite.trim(),
  ]
    .filter(Boolean)
    .join('   ·   ');
  if (contactFooter) {
    ctx.fillStyle = '#8C521A';
    ctx.font = `700 21px ${fontSuite.bodyFamily}`;
    ctx.fillText(contactFooter, cx, footerY + 4);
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

  const templateId: CertificateTemplateId =
    record.templateIdOverride ?? master.templateId ?? 'vertical_sovereign_charter';
  const landscape = isLandscapeCertificateTemplate(templateId);

  const offscreen = document.createElement('canvas');
  await renderCertificateToCanvas(offscreen, record, master);
  const jpegDataUrl = offscreen.toDataURL('image/jpeg', 0.96);

  const doc = new jsPDF({
    unit: 'mm',
    format: 'a4',
    orientation: landscape ? 'landscape' : 'portrait',
  });
  doc.addImage(
    jpegDataUrl,
    'JPEG',
    0,
    0,
    landscape ? 297 : 210,
    landscape ? 210 : 297,
    undefined,
    'FAST',
  );

  const safeSlug =
    record.bookDisplayTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 36) || record.certificateId;
  doc.save(`Astralink-Publishing-Certificate-${safeSlug}.pdf`);
}
