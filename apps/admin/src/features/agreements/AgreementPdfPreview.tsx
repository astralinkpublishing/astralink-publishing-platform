import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Download, ExternalLink, FileText, Loader2 } from 'lucide-react';
import { Button } from '@/design-system';
import { cn } from '@/lib/utils';
import type { CanonicalAgreementPdfInput } from './agreementPdf';

export type AgreementPdfStatusTone = 'draft' | 'signed' | 'executed';

export interface AgreementPdfPreviewProps {
  /** Client-rendered draft/sample/publisher-signed PDF input (debounced ~250ms). */
  pdfInput?: CanonicalAgreementPdfInput | null;
  /** Pre-fetched, SHA-256-verified executed PDF blob from the server. */
  verifiedBlob?: Blob | null;
  /** Show loading indicator while the parent fetches a verified server PDF. */
  loadingExternal?: boolean;
  /** Optional error message when loading an external PDF failed. */
  externalError?: string;
  title: string;
  subtitle?: string;
  statusLabel?: string;
  statusTone?: AgreementPdfStatusTone;
  onDownload: () => void;
  downloading?: boolean;
  downloadLabel?: string;
  headerActions?: ReactNode;
  heightClassName?: string;
  className?: string;
}

const STATUS_STYLES: Record<AgreementPdfStatusTone, string> = {
  draft: 'border-[#E6C5AE] bg-[#FDF5EF] text-[#9A4B1A]',
  signed: 'border-[#C8D8F0] bg-[#EEF3FB] text-[#0A2A66]',
  executed: 'border-[#B7DFC7] bg-[#ECF8F1] text-[#145B3A]',
};

export default function AgreementPdfPreview({
  pdfInput,
  verifiedBlob,
  loadingExternal = false,
  externalError = '',
  title,
  subtitle,
  statusLabel,
  statusTone = 'draft',
  onDownload,
  downloading = false,
  downloadLabel = 'Download PDF',
  headerActions,
  heightClassName = 'h-[560px] lg:h-[640px]',
  className,
}: AgreementPdfPreviewProps) {
  const [blobUrl, setBlobUrl] = useState<string>('');
  const [generating, setGenerating] = useState(false);
  const [renderError, setRenderError] = useState('');
  const activeUrlRef = useRef<string>('');

  const inputSignature = pdfInput ? JSON.stringify(pdfInput) : '';

  const replaceUrl = (nextUrl: string) => {
    if (activeUrlRef.current && activeUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(activeUrlRef.current);
    }
    activeUrlRef.current = nextUrl;
    setBlobUrl(nextUrl);
  };

  useEffect(() => {
    return () => {
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
        activeUrlRef.current = '';
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (verifiedBlob) {
      setRenderError('');
      setGenerating(false);
      replaceUrl(URL.createObjectURL(verifiedBlob));
      return;
    }
    if (!pdfInput || !inputSignature) {
      if (!loadingExternal) {
        replaceUrl('');
        setGenerating(false);
      }
      return;
    }
    setGenerating(true);
    setRenderError('');
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const { buildCanonicalAgreementPdfBlob } = await import('./agreementPdf');
          const blob = await buildCanonicalAgreementPdfBlob(pdfInput);
          if (cancelled) return;
          replaceUrl(URL.createObjectURL(blob));
        } catch (err) {
          if (cancelled) return;
          setRenderError(
            err instanceof Error ? err.message : 'Unable to render agreement PDF preview.',
          );
        } finally {
          if (!cancelled) setGenerating(false);
        }
      })();
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verifiedBlob, inputSignature, loadingExternal]);

  const isBusy = loadingExternal || generating;
  const displayError = externalError || renderError;

  const handleOpenFullScreen = () => {
    if (!blobUrl) return;
    window.open(blobUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <section
      aria-label={title}
      className={cn(
        'overflow-hidden rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-surface)] min-w-0 shadow-[0_1px_2px_rgba(10,42,102,0.04)]',
        className,
      )}
    >
      {/* Toolbar header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FB] text-[#0A2A66]">
            <FileText className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-[14px] font-semibold text-[var(--ds-text)]">
                {title}
              </h3>
              {statusLabel && (
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                    STATUS_STYLES[statusTone],
                  )}
                >
                  {statusLabel}
                </span>
              )}
            </div>
            {subtitle && (
              <p className="truncate text-[12px] text-[var(--ds-text-muted)]">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {headerActions}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!blobUrl || isBusy}
            leadingIcon={<ExternalLink className="size-3.5" />}
            onClick={handleOpenFullScreen}
            className="min-h-9"
          >
            Full screen
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            loading={downloading}
            disabled={downloading}
            leadingIcon={<Download className="size-3.5" />}
            onClick={onDownload}
            className="min-h-9"
          >
            {downloadLabel}
          </Button>
        </div>
      </div>

      {/* Desktop embedded framed A4 PDF preview */}
      <div className="hidden bg-[#EEF2F7] p-3 sm:block sm:p-4">
        {displayError ? (
          <div
            role="alert"
            className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-lg border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] p-6 text-center text-sm text-[var(--ds-danger-text)]"
          >
            <p className="max-w-md">{displayError}</p>
            <Button type="button" size="sm" variant="secondary" onClick={onDownload}>
              {downloadLabel}
            </Button>
          </div>
        ) : blobUrl ? (
          <div className="relative">
            {isBusy && (
              <div className="pointer-events-none absolute right-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-[var(--ds-border)] bg-white/95 px-2.5 py-1 text-[11px] font-medium text-[#0A2A66] shadow-sm">
                <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                Updating preview…
              </div>
            )}
            <iframe
              title={title}
              src={`${blobUrl}#toolbar=0&navpanes=0&view=FitH`}
              className={cn(
                'block w-full rounded-lg border border-[var(--ds-border)] bg-white shadow-sm',
                heightClassName,
              )}
            />
          </div>
        ) : (
          <div className="flex min-h-[340px] flex-col items-center justify-center gap-2 rounded-lg border border-[var(--ds-border)] bg-white text-sm text-[var(--ds-text-muted)]">
            <Loader2 className="size-5 animate-spin text-[#0A2A66]" aria-hidden="true" />
            <span>Preparing formatted agreement PDF…</span>
          </div>
        )}
      </div>

      {/* Mobile clean document preview card (avoids blank mobile iframes) */}
      <div className="space-y-4 bg-[#F5F8FC] p-4 sm:hidden">
        {displayError ? (
          <p
            role="alert"
            className="rounded-lg border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] p-3 text-xs text-[var(--ds-danger-text)]"
          >
            {displayError}
          </p>
        ) : (
          <div className="rounded-xl border border-[var(--ds-border)] bg-white p-4 shadow-sm space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#CE6C2F]">
                  Astralink Publishing · A4 PDF
                </div>
                <div className="font-serif text-[16px] font-semibold text-[#0A2A66] break-words">
                  {title}
                </div>
                {subtitle && (
                  <p className="text-[12px] text-[var(--ds-text-muted)] break-words">
                    {subtitle}
                  </p>
                )}
              </div>
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FB] text-[#0A2A66]">
                <FileText className="size-5" aria-hidden="true" />
              </span>
            </div>

            <p className="text-[12px] leading-relaxed text-[var(--ds-slate)]">
              {isBusy
                ? 'Preparing your formatted PDF preview…'
                : 'Your formatted publishing agreement PDF is ready to preview or download.'}
            </p>

            <div className="grid grid-cols-1 gap-2 pt-1">
              <Button
                type="button"
                variant="primary"
                className="min-h-11 w-full"
                disabled={!blobUrl || isBusy}
                loading={isBusy}
                leadingIcon={<ExternalLink className="size-4" />}
                onClick={handleOpenFullScreen}
              >
                Open Full PDF Preview
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="min-h-11 w-full"
                loading={downloading}
                disabled={downloading}
                leadingIcon={<Download className="size-4" />}
                onClick={onDownload}
              >
                {downloadLabel}
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
