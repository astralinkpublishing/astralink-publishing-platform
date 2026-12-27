import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Eraser, PenTool, Upload, CheckCircle2 } from 'lucide-react';

export const MAX_SIGNATURE_UPLOAD_BYTES = 50 * 1024; // Strict 50 KB limit

type SignaturePadCanvasProps = {
  value?: string;
  onChange: (dataUrl: string) => void;
  label?: string;
  disabled?: boolean;
};

export default function SignaturePadCanvas({
  value = '',
  onChange,
  label = 'Digital Signature',
  disabled = false,
}: SignaturePadCanvasProps) {
  const [mode, setMode] = useState<'draw' | 'upload'>('draw');
  const [inkColor, setInkColor] = useState<'#14213D' | '#0F172A'>('#14213D');
  const [uploadError, setUploadError] = useState('');
  const [hasStroke, setHasStroke] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = 560;
    const height = 170;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = inkColor;

    if (value && mode === 'draw' && !hasStroke) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, width, height);
        const scale = Math.min((width - 24) / img.width, (height - 24) / img.height, 1);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        ctx.drawImage(img, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
      };
      img.src = value;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      ctx.strokeStyle = inkColor;
    }
  }, [inkColor]);

  function getPoint(clientX: number, clientY: number) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * 560,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * 170,
    };
  }

  function startDraw(x: number, y: number) {
    if (disabled) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    drawingRef.current = true;
    lastPointRef.current = { x, y };
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    setHasStroke(true);
  }

  function moveDraw(x: number, y: number) {
    if (!drawingRef.current || disabled) return;
    const ctx = canvasRef.current?.getContext('2d');
    const prev = lastPointRef.current;
    if (!ctx || !prev) return;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(x, y);
    ctx.stroke();
    lastPointRef.current = { x, y };
  }

  function endDraw() {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length <= 118000) {
      onChange(dataUrl);
    } else {
      // Fallback to compact JPEG on white background if extraordinarily dense strokes
      const compact = document.createElement('canvas');
      compact.width = 480;
      compact.height = 146;
      const cctx = compact.getContext('2d');
      if (cctx) {
        cctx.fillStyle = '#FFFFFF';
        cctx.fillRect(0, 0, compact.width, compact.height);
        cctx.drawImage(canvas, 0, 0, compact.width, compact.height);
        onChange(compact.toDataURL('image/jpeg', 0.85));
      }
    }
  }

  function onPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getPoint(e.clientX, e.clientY);
    startDraw(pt.x, pt.y);
  }
  function onPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const pt = getPoint(e.clientX, e.clientY);
    moveDraw(pt.x, pt.y);
  }
  function onPointerUp(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    endDraw();
  }

  function clearSignature() {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasStroke(false);
    setUploadError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    onChange('');
  }

  function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    setUploadError('');
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg'];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      setUploadError('Only PNG, JPG, or JPEG signature images are accepted.');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_SIGNATURE_UPLOAD_BYTES) {
      const kb = (file.size / 1024).toFixed(1);
      setUploadError(`File is ${kb} KB. Maximum allowed signature image size is 50 KB.`);
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => setUploadError('Unable to read the selected signature file.');
    reader.onload = () => {
      const result = String(reader.result || '');
      if (result.length > 118000) {
        setUploadError('Encoded signature image exceeds storage limit. Please upload a smaller file.');
        return;
      }
      setHasStroke(true);
      onChange(result);
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="sig-pad-shell">
      <div className="sig-pad-header">
        <span className="sig-pad-label">{label}</span>
        <div className="sig-pad-tabs" role="tablist" aria-label="Signature input mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'draw'}
            className={'sig-tab' + (mode === 'draw' ? ' is-active' : '')}
            disabled={disabled}
            onClick={() => {
              setMode('draw');
              setUploadError('');
            }}
          >
            <PenTool size={13} /> Sign on Canvas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'upload'}
            className={'sig-tab' + (mode === 'upload' ? ' is-active' : '')}
            disabled={disabled}
            onClick={() => {
              setMode('upload');
              setUploadError('');
            }}
          >
            <Upload size={13} /> Upload Sign (≤ 50 KB)
          </button>
        </div>
      </div>

      {mode === 'draw' ? (
        <div className="sig-canvas-wrap">
          <div className="sig-ink-toolbar">
            <div className="sig-ink-colors">
              <button
                type="button"
                className={'sig-ink-btn' + (inkColor === '#14213D' ? ' is-active' : '')}
                disabled={disabled}
                onClick={() => setInkColor('#14213D')}
              >
                <span className="sig-dot sig-dot-navy" /> Royal Blue
              </button>
              <button
                type="button"
                className={'sig-ink-btn' + (inkColor === '#0F172A' ? ' is-active' : '')}
                disabled={disabled}
                onClick={() => setInkColor('#0F172A')}
              >
                <span className="sig-dot sig-dot-black" /> Black Ink
              </button>
            </div>
            <button
              type="button"
              className="secondary-button sig-clear-btn"
              disabled={disabled}
              onClick={clearSignature}
            >
              <Eraser size={13} /> Clear
            </button>
          </div>
          <canvas
            ref={canvasRef}
            className="sig-canvas"
            aria-label={label}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="sig-hint">Draw your signature inside the box above using mouse, stylus, or finger.</p>
            {value && (
              <span className="verified-tag">
                <CheckCircle2 size={13} /> Signature ready
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="sig-upload-wrap">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            disabled={disabled}
            onChange={handleFileUpload}
            className="sig-file-input"
          />
          <small className="sig-hint">
            Accepted formats: PNG, JPG, JPEG · Strict maximum size: <strong>50 KB</strong> (transparent or white background recommended).
          </small>
          {uploadError && (
            <p className="crm-error" role="alert">
              {uploadError}
            </p>
          )}
          {value && (
            <div className="sig-preview-box">
              <img src={value} alt="Uploaded digital signature preview" />
              <div className="sig-preview-footer">
                <span className="verified-tag">
                  <CheckCircle2 size={13} /> Signature ready
                </span>
                <button type="button" className="secondary-button" disabled={disabled} onClick={clearSignature}>
                  <Eraser size={13} /> Clear
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
