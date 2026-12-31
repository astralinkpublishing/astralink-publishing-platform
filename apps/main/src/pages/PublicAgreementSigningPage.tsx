import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eraser,
  FileSignature,
  PenTool,
  ShieldAlert,
} from 'lucide-react';

interface PublicAgreementView {
  agreementId: string;
  bookTitle: string;
  authorName: string;
  planName: string;
  agreedTotalPaise: number;
  approvedRevision: number;
  executed: boolean;
  executedAt?: string | null;
  executedAgreementRef?: string | null;
  pdfBase64: string | null;
}

export function readDirectSigningTokenFromLocation(): string {
  if (typeof window === 'undefined') return '';
  const pathMatch = window.location.pathname.match(
    /\/(?:agreement|agreements|author-agreement|publishing-agreement|sign-agreement)\/([A-Za-z0-9_-]{20,120})/i,
  );
  if (pathMatch?.[1]) return pathMatch[1];
  const hashMatch = window.location.hash.match(
    /(?:agreement|agreements|sign-agreement)\/([A-Za-z0-9_-]{20,120})/i,
  );
  if (hashMatch?.[1]) return hashMatch[1];
  const q = new URLSearchParams(window.location.search);
  const qToken = (q.get('token') || '').trim();
  return /^[A-Za-z0-9_-]{20,120}$/.test(qToken) ? qToken : '';
}

function base64ToPdfUrl(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
}

function exportCanvasToMonoBitmapV1(sourceCanvas: HTMLCanvasElement) {
  const width = 240;
  const height = 72;
  const off = document.createElement('canvas');
  off.width = width;
  off.height = height;
  const ctx = off.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(sourceCanvas, 0, 0, width, height);
  const img = ctx.getImageData(0, 0, width, height).data;
  const rowBytes = Math.ceil(width / 8);
  const packed = new Uint8Array(rowBytes * height);
  let inkPixels = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const alpha = img[i + 3];
      const lum = 0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2];
      if (alpha > 40 && lum < 200) {
        packed[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
        inkPixels++;
      }
    }
  }
  if (inkPixels < 12) return null;
  let binary = '';
  for (let i = 0; i < packed.length; i++) binary += String.fromCharCode(packed[i]);
  return { format: 'mono_bitmap_v1' as const, width, height, data: btoa(binary) };
}

function formatInr(paise: number): string {
  return `₹${((paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export default function PublicAgreementSigningPage() {
  const [token] = useState(readDirectSigningTokenFromLocation);
  const [loading, setLoading] = useState(Boolean(token));
  const [record, setRecord] = useState<PublicAgreementView | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [error, setError] = useState('');

  const [typedName, setTypedName] = useState('');
  const [consent, setConsent] = useState(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [signError, setSignError] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      setError('Open the direct agreement signing link shared by Astralink Publishing.');
      return;
    }
    let alive = true;
    setLoading(true);
    fetch(`/api/v1/public/agreement-signing/${encodeURIComponent(token)}`, {
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body?.error || 'Unable to load agreement.');
        return body as PublicAgreementView;
      })
      .then((data) => {
        if (!alive) return;
        setRecord(data);
        setTypedName(data.authorName || '');
        if (data.pdfBase64) {
          setPdfUrl(base64ToPdfUrl(data.pdfBase64));
        }
        setLoading(false);
      })
      .catch((err) => {
        if (alive) {
          setError(err instanceof Error ? err.message : 'Unable to load agreement.');
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [token]);

  useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPoint(e);
    ctx.strokeStyle = '#0A2A66';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    if (!hasStroke) setHasStroke(true);
  }

  function handlePointerUp() {
    drawingRef.current = false;
  }

  function clearCanvas() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  }

  async function handleSubmitSignature(e: React.FormEvent) {
    e.preventDefault();
    if (!record || !canvasRef.current || submitting) return;
    setSignError('');
    const bitmap = exportCanvasToMonoBitmapV1(canvasRef.current);
    if (!bitmap) {
      setSignError('Please draw your signature inside the signature box.');
      return;
    }
    if (!consent) {
      setSignError('Please confirm the agreement acceptance checkbox.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/v1/public/agreement-signing/${encodeURIComponent(token)}/sign`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            typedName: typedName.trim() || record.authorName,
            consent: true,
            appearance: bitmap,
          }),
        },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Unable to submit signature.');
      const updated = body as PublicAgreementView;
      setRecord(updated);
      if (updated.pdfBase64) {
        if (pdfUrl) URL.revokeObjectURL(pdfUrl);
        setPdfUrl(base64ToPdfUrl(updated.pdfBase64));
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSignError(err instanceof Error ? err.message : 'Unable to submit signature.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F5F8FC] px-4 pb-16 pt-24 text-[#0F172A] sm:px-6">
      <div className="mx-auto max-w-4xl space-y-5">
        {loading ? (
          <div className="rounded-2xl border border-[#DCE4EF] bg-white p-10 text-center text-sm font-medium text-[#53647C]">
            Loading your publishing agreement…
          </div>
        ) : error || !record ? (
          <div className="rounded-2xl border border-[#FECACA] bg-white p-8 text-center space-y-2">
            <ShieldAlert className="mx-auto size-8 text-[#DC2626]" />
            <h1 className="text-lg font-bold text-[#0F172A]">Agreement Link Unavailable</h1>
            <p className="text-xs text-[#64748B]">{error}</p>
          </div>
        ) : (
          <>
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#DCE4EF] bg-white p-5 shadow-xs">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                    <FileSignature className="size-4" />
                  </span>
                  <h1 className="font-serif text-xl font-semibold text-[#0A2A66]">
                    {record.bookTitle}
                  </h1>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      record.executed
                        ? 'bg-[#DCFCE7] text-[#166534]'
                        : 'bg-[#EEF3FB] text-[#0A2A66]'
                    }`}
                  >
                    {record.executed
                      ? 'Completed · Signed'
                      : 'Publisher Signed · Ready for Your Signature'}
                  </span>
                </div>
                <p className="text-xs text-[#53647C]">
                  Author: <strong>{record.authorName}</strong> · Plan:{' '}
                  <strong>{record.planName}</strong> · Contract Fee:{' '}
                  <strong>{formatInr(record.agreedTotalPaise)}</strong>
                </p>
              </div>

              {pdfUrl && (
                <a
                  href={pdfUrl}
                  download={`Astralink-Agreement-${record.agreementId}.pdf`}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#0A2A66] hover:bg-[#EEF3FB]"
                >
                  <Download className="size-4" />
                  <span>{record.executed ? 'Download Signed PDF' : 'Download PDF'}</span>
                </a>
              )}
            </section>

            {record.executed && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#BBF7D0] bg-[#ECFDF5] px-5 py-4 text-xs text-[#166534]">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="size-5 shrink-0" />
                  <span>
                    Agreement signed and completed
                    {record.executedAgreementRef ? ` (Ref: ${record.executedAgreementRef})` : ''}.
                  </span>
                </div>
              </div>
            )}

            {pdfUrl && (
              <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-xs">
                <div className="border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-2.5 text-xs font-semibold text-[#53647C]">
                  Publishing Agreement PDF Preview (Revision {record.approvedRevision})
                </div>
                <iframe
                  title="Publishing Agreement PDF"
                  src={pdfUrl}
                  className="h-[620px] w-full bg-[#F8FAFC]"
                />
              </section>
            )}

            {!record.executed && (
              <form
                onSubmit={(e) => void handleSubmitSignature(e)}
                className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-sm"
              >
                <div className="flex items-center gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
                  <PenTool className="size-4 text-[#0A2A66]" />
                  <h2 className="text-sm font-bold text-[#0F172A]">
                    Sign Agreement (No Sign-In Required)
                  </h2>
                </div>

                <div className="space-y-4 p-5 sm:p-6">
                  {signError && (
                    <p
                      role="alert"
                      className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-semibold text-[#991B1B]"
                    >
                      {signError}
                    </p>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#334155]">
                        Draw Your Signature Below *
                      </span>
                      <button
                        type="button"
                        onClick={clearCanvas}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                      >
                        <Eraser className="size-3.5" />
                        <span>Clear</span>
                      </button>
                    </div>

                    <div className="overflow-hidden rounded-xl border-2 border-dashed border-[#CBD5E1] bg-[#FAFBFD]">
                      <canvas
                        ref={canvasRef}
                        width={600}
                        height={180}
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={handlePointerUp}
                        className="h-[150px] w-full touch-none cursor-crosshair"
                      />
                    </div>
                  </div>

                  <label className="block space-y-1 text-xs font-semibold text-[#334155]">
                    <span>Author Full Name</span>
                    <input
                      type="text"
                      required
                      value={typedName}
                      onChange={(e) => setTypedName(e.target.value)}
                      className="h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-sm font-medium text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                    />
                  </label>

                  <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[#334155] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                      className="mt-0.5 size-4 accent-[#0A2A66]"
                    />
                    <span>
                      I have read the publishing agreement PDF above and confirm my electronic
                      signature and acceptance of its terms.
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={submitting || !hasStroke || !consent}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0A2A66] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#14377A] disabled:opacity-50 cursor-pointer"
                  >
                    <FileSignature className="size-4" />
                    <span>{submitting ? 'Signing & Archiving PDF…' : 'Sign & Complete Agreement'}</span>
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
