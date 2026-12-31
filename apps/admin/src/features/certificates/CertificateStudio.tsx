import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Download,
  ExternalLink,
  FileUp,
  ImagePlus,
  QrCode,
  RotateCcw,
  Send,
  Settings2,
  Trash2,
} from 'lucide-react';
import SignaturePadCanvas from '../agreements/SignaturePadCanvas';
import type { Author } from '../authors/crmModel';
import type { EditionIsbnRecord } from '../projects/bookProductionModel';
import type { Project } from '../projects/projectModel';
import {
  CERTIFICATE_ENGLISH_PRESETS,
  DEFAULT_CERTIFICATE_MASTER_SETTINGS,
  buildPublicVerificationUrl,
  createInitialBookCertificateDraft,
  hasNonLatinCharacters,
} from './certificateModel';
import type {
  BookCertificateRecord,
  CertificateLogoPlacement,
  CertificateMasterSettings,
} from './certificateModel';
import {
  downloadPublishingCertificatePdf,
  renderCertificateToCanvas,
} from './certificateRenderer';
import { Button, Input, Select, Status } from '@/design-system';
import { cn } from '@/lib/utils';

function readFileAsDataUrl(file: File, maxBytes: number, acceptPrefix: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith(acceptPrefix)) {
      reject(new Error(`Unsupported file format (${file.type || 'unknown'}).`));
      return;
    }
    if (file.size > maxBytes) {
      reject(new Error(`File must be under ${Math.round(maxBytes / 1024)} KB.`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Unable to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function LiveCertificateCanvasPreview({
  record,
  master,
}: {
  record: BookCertificateRecord;
  master: CertificateMasterSettings;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (active && canvasRef.current) {
        void renderCertificateToCanvas(canvasRef.current, record, master);
      }
    }, 60);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [record, master]);

  return (
    <div className="flex flex-col items-center rounded-2xl border border-[#DCE4EF] bg-[#EEF3FB]/65 p-4 sm:p-6">
      <div className="w-full max-w-[520px] overflow-hidden rounded-xl border border-[#CBD5E1] bg-white shadow-[0_18px_38px_-15px_rgba(10,42,102,0.25)]">
        <canvas
          ref={canvasRef}
          aria-label="Live Publishing Certificate Preview"
          className="block h-auto w-full"
        />
      </div>
    </div>
  );
}

export function CertificateMasterEditorFields({
  settings,
  onChangeDraft,
  onSave,
  saving = false,
}: {
  settings: CertificateMasterSettings;
  onChangeDraft: (next: CertificateMasterSettings) => void;
  onSave: (next: CertificateMasterSettings) => Promise<void> | void;
  saving?: boolean;
}) {
  const [drawSignature, setDrawSignature] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function handleImageUpload(
    e: ChangeEvent<HTMLInputElement>,
    field: 'verticalLogoDataUrl' | 'horizontalLogoDataUrl' | 'signatureDataUrl',
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErr('');
    try {
      const dataUrl = await readFileAsDataUrl(file, 260_000, 'image/');
      onChangeDraft({ ...settings, [field]: dataUrl });
    } catch (uploadErr) {
      setErr(uploadErr instanceof Error ? uploadErr.message : 'Unable to attach image.');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await onSave(settings);
      setMsg('Certificate master setup saved. Future certificates load these details automatically.');
    } catch (saveErr) {
      setErr(saveErr instanceof Error ? saveErr.message : 'Unable to save certificate setup.');
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      {err && (
        <p role="alert" className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-semibold text-[#991B1B]">
          {err}
        </p>
      )}
      {msg && (
        <p role="status" className="rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-semibold text-[#166534]">
          {msg}
        </p>
      )}

      {/* 1. Dual Logo Setup (Vertical & Horizontal) */}
      <div className="space-y-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5">
        <div className="text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
          1. Brand Logos (Vertical &amp; Horizontal)
        </div>

        <Select
          label="Active Logo Style on Certificate"
          value={settings.logoPlacement}
          onValueChange={(v) =>
            onChangeDraft({ ...settings, logoPlacement: v as CertificateLogoPlacement })
          }
          options={[
            {
              value: 'vertical_bottom_center',
              label: 'Vertical Emblem — Bottom Center (Recommended)',
            },
            {
              value: 'horizontal_top_crest',
              label: 'Horizontal Logo — Top Crest + Official Gold Seal Below',
            },
            {
              value: 'horizontal_bottom_center',
              label: 'Horizontal Logo — Bottom Center',
            },
            { value: 'none', label: 'No Logo (Leave Blank)' },
          ]}
        />

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-2.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#334155]">
              <span>Vertical Logo</span>
              {settings.verticalLogoDataUrl && (
                <button
                  type="button"
                  onClick={() => onChangeDraft({ ...settings, verticalLogoDataUrl: '' })}
                  className="text-[#991B1B] hover:underline cursor-pointer"
                >
                  Reset default
                </button>
              )}
            </div>
            <label className="inline-flex min-h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0A2A66] hover:bg-[#EEF3FB]">
              <ImagePlus className="size-3.5" />
              <span>{settings.verticalLogoDataUrl ? 'Replace Vertical' : 'Upload Vertical'}</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => void handleImageUpload(e, 'verticalLogoDataUrl')}
              />
            </label>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] bg-white p-2.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#334155]">
              <span>Horizontal Logo</span>
              {settings.horizontalLogoDataUrl && (
                <button
                  type="button"
                  onClick={() => onChangeDraft({ ...settings, horizontalLogoDataUrl: '' })}
                  className="text-[#991B1B] hover:underline cursor-pointer"
                >
                  Reset default
                </button>
              )}
            </div>
            <label className="inline-flex min-h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0A2A66] hover:bg-[#EEF3FB]">
              <ImagePlus className="size-3.5" />
              <span>
                {settings.horizontalLogoDataUrl ? 'Replace Horizontal' : 'Upload Horizontal'}
              </span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => void handleImageUpload(e, 'horizontalLogoDataUrl')}
              />
            </label>
          </div>
        </div>
      </div>

      {/* 2. QR Code & Signatory Setup */}
      <div className="space-y-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5">
        <div className="text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
          2. QR Verification &amp; Signatory Setup
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
          <input
            type="checkbox"
            checked={settings.showQrCode}
            onChange={(e) => onChangeDraft({ ...settings, showQrCode: e.target.checked })}
            className="size-4 accent-[#0A2A66]"
          />
          <QrCode className="size-3.5 text-[#0A2A66]" />
          <span>Print Public Verification QR Code on Certificates</span>
        </label>

        {settings.showQrCode && (
          <Input
            label="Public Verification Base URL"
            value={settings.verificationBaseUrl}
            onChange={(e) =>
              onChangeDraft({ ...settings, verificationBaseUrl: e.target.value })
            }
            placeholder="https://astralink.in/verify"
          />
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Input
            label="Signatory Name (Leave blank to hide)"
            value={settings.signatoryName}
            onChange={(e) => onChangeDraft({ ...settings, signatoryName: e.target.value })}
            placeholder="Mayank Kumar Sharma"
          />
          <Input
            label="Designation (Leave blank to hide)"
            value={settings.signatoryDesignation}
            onChange={(e) =>
              onChangeDraft({ ...settings, signatoryDesignation: e.target.value })
            }
            placeholder="Editor-in-Chief"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0A2A66] hover:bg-[#EEF3FB]">
            <ImagePlus className="size-3.5" />
            <span>Upload Signature PNG</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => void handleImageUpload(e, 'signatureDataUrl')}
            />
          </label>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setDrawSignature((v) => !v)}
          >
            {drawSignature ? 'Hide Signature Pad' : 'Draw Signature'}
          </Button>
          {settings.signatureDataUrl && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              leadingIcon={<Trash2 className="size-3.5" />}
              onClick={() => onChangeDraft({ ...settings, signatureDataUrl: '' })}
            >
              Clear Signature
            </Button>
          )}
        </div>

        {drawSignature && (
          <SignaturePadCanvas
            label="Draw Authorized Signature"
            value={settings.signatureDataUrl ?? ''}
            onChange={(dataUrl) => onChangeDraft({ ...settings, signatureDataUrl: dataUrl })}
          />
        )}
      </div>

      {/* 3. Master English Wording & Presets */}
      <div className="space-y-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
            3. Default English Wording
          </span>
          <div className="flex flex-wrap gap-1">
            {CERTIFICATE_ENGLISH_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  onChangeDraft({
                    ...settings,
                    heading: preset.heading,
                    conferredPrefix: preset.conferredPrefix,
                    workPrefix: preset.workPrefix,
                    defaultCitationBody: preset.citationBody,
                  })
                }
                className="rounded-lg border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] font-semibold text-[#334155] hover:border-[#0A2A66] hover:text-[#0A2A66] cursor-pointer"
              >
                {preset.label.split(' (')[0]}
              </button>
            ))}
          </div>
        </div>

        <Input
          label="Certificate Main Title"
          value={settings.heading}
          onChange={(e) => onChangeDraft({ ...settings, heading: e.target.value })}
        />
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Input
            label="Author Intro Line"
            value={settings.conferredPrefix}
            onChange={(e) => onChangeDraft({ ...settings, conferredPrefix: e.target.value })}
          />
          <Input
            label="Book Title Intro Line"
            value={settings.workPrefix}
            onChange={(e) => onChangeDraft({ ...settings, workPrefix: e.target.value })}
          />
        </div>
        <label className="block space-y-1 text-xs font-semibold text-[#334155]">
          <span>Default English Citation Text (Clear to omit)</span>
          <textarea
            rows={3}
            value={settings.defaultCitationBody}
            onChange={(e) =>
              onChangeDraft({ ...settings, defaultCitationBody: e.target.value })
            }
            className="w-full rounded-xl border border-[#CBD5E1] bg-white p-2.5 text-xs font-normal leading-relaxed text-[#0F172A]"
          />
        </label>
      </div>

      {/* 4. Publisher Footer Imprint Details */}
      <div className="space-y-2.5 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5">
        <div className="text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
          4. Publisher Footer Details (Leave any field blank to hide)
        </div>
        <Input
          label="Publisher Name"
          value={settings.publisherName}
          onChange={(e) => onChangeDraft({ ...settings, publisherName: e.target.value })}
        />
        <Input
          label="Tagline"
          value={settings.publisherTagline}
          onChange={(e) => onChangeDraft({ ...settings, publisherTagline: e.target.value })}
        />
        <Input
          label="Address"
          value={settings.publisherAddress}
          onChange={(e) => onChangeDraft({ ...settings, publisherAddress: e.target.value })}
        />
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Input
            label="Email"
            value={settings.publisherEmail}
            onChange={(e) => onChangeDraft({ ...settings, publisherEmail: e.target.value })}
          />
          <Input
            label="Website"
            value={settings.publisherWebsite}
            onChange={(e) => onChangeDraft({ ...settings, publisherWebsite: e.target.value })}
          />
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          leadingIcon={<RotateCcw className="size-3.5" />}
          onClick={() => onChangeDraft(DEFAULT_CERTIFICATE_MASTER_SETTINGS)}
        >
          Reset Defaults
        </Button>
        <Button type="submit" size="sm" variant="primary" loading={saving}>
          Save Master Certificate Setup
        </Button>
      </div>
    </form>
  );
}

export function CertificateMasterSetupView({
  settings,
  onSave,
  saving = false,
}: {
  settings: CertificateMasterSettings;
  onSave: (next: CertificateMasterSettings) => Promise<void> | void;
  saving?: boolean;
}) {
  const [draft, setDraft] = useState<CertificateMasterSettings>(settings);
  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const sampleRecord: BookCertificateRecord = {
    certificateId: 'AST-CERT-2026-0001',
    projectId: 'SAMPLE',
    authorId: 'AST-AT-001',
    status: 'issued',
    authorDisplayName: 'Chaina Kumar',
    bookDisplayTitle: 'Bhavnar Jolchobi',
    isbn: '978-93-7759-010-9',
    editionLabel: 'First Edition',
    formatLabel: 'Paperback',
    publicationYear: '2026',
    citationBody: draft.defaultCitationBody,
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
            <Award className="size-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Publishing Certificate Master Setup
            </h2>
            <p className="text-xs text-[#64748B]">
              Independent from Agreements. Saved once and pre-filled across all book certificates.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 p-5 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <LiveCertificateCanvasPreview record={sampleRecord} master={draft} />
        </div>
        <div className="xl:col-span-5">
          <CertificateMasterEditorFields
            settings={draft}
            onChangeDraft={setDraft}
            onSave={onSave}
            saving={saving}
          />
        </div>
      </div>
    </section>
  );
}

export function BookCertificateStudioPanel({
  project,
  author,
  isbnRecords,
  masterSettings,
  existingRecord,
  onSaveMasterSettings,
  onSaveBookCertificate,
}: {
  project: Project;
  author?: Author | null;
  isbnRecords?: Record<string, EditionIsbnRecord>;
  masterSettings: CertificateMasterSettings;
  existingRecord?: BookCertificateRecord | null;
  onSaveMasterSettings: (next: CertificateMasterSettings) => Promise<void> | void;
  onSaveBookCertificate: (next: BookCertificateRecord) => Promise<BookCertificateRecord | void>;
}) {
  const [sideTab, setSideTab] = useState<'book' | 'master'>('book');
  const [masterDraft, setMasterDraft] = useState<CertificateMasterSettings>(masterSettings);
  const [record, setRecord] = useState<BookCertificateRecord>(() =>
    createInitialBookCertificateDraft({
      project,
      author,
      isbnRecords,
      master: masterSettings,
      existing: existingRecord,
    }),
  );
  const [busy, setBusy] = useState<'' | 'draft' | 'issue' | 'pdf' | 'master'>('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setMasterDraft(masterSettings);
  }, [masterSettings]);

  useEffect(() => {
    if (existingRecord) {
      setRecord(existingRecord);
    }
  }, [existingRecord]);

  const nonEnglishWarning =
    hasNonLatinCharacters(record.authorDisplayName) ||
    hasNonLatinCharacters(record.bookDisplayTitle);

  const verifyUrl = buildPublicVerificationUrl(
    masterDraft.verificationBaseUrl,
    record.certificateId,
  );

  async function persistCertificate(nextStatus: 'draft' | 'issued' | 'revoked') {
    setError('');
    setNotice('');
    if (!record.authorDisplayName.trim() || !record.bookDisplayTitle.trim()) {
      setError('Enter the Author Name and Book Title in English before saving.');
      return;
    }
    setBusy(nextStatus === 'issued' ? 'issue' : 'draft');
    try {
      const payload: BookCertificateRecord = {
        ...record,
        status: nextStatus,
        issuedAt:
          nextStatus === 'issued'
            ? record.issuedAt || new Date().toISOString()
            : record.issuedAt,
        updatedAt: new Date().toISOString(),
      };
      const saved = await onSaveBookCertificate(payload);
      if (saved) setRecord(saved);
      else setRecord(payload);
      setNotice(
        nextStatus === 'issued'
          ? `Certificate ${payload.certificateId} issued to Author Portal & QR verification activated.`
          : nextStatus === 'revoked'
            ? 'Certificate unpublished from Author Portal.'
            : 'Certificate draft saved.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save certificate.');
    } finally {
      setBusy('');
    }
  }

  async function handleDownloadPdf() {
    setBusy('pdf');
    setError('');
    try {
      await downloadPublishingCertificatePdf(record, masterDraft);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate certificate PDF.');
    } finally {
      setBusy('');
    }
  }

  async function handleCustomPdfUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const dataUrl = await readFileAsDataUrl(file, 1_500_000, 'application/pdf');
      setRecord((prev) => ({
        ...prev,
        customPdfDataUrl: dataUrl,
        customPdfFileName: file.name,
      }));
      setNotice(`Attached custom PDF "${file.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach custom PDF.');
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
            <Award className="size-4" />
          </span>
          <h3 className="text-sm font-semibold text-[#0F172A]">
            Publishing Certificate Studio (English)
          </h3>
          <Status
            tone={
              record.status === 'issued'
                ? 'success'
                : record.status === 'revoked'
                  ? 'danger'
                  : 'neutral'
            }
            label={
              record.status === 'issued'
                ? `Issued · ${record.certificateId}`
                : record.status === 'revoked'
                  ? 'Revoked'
                  : 'Draft'
            }
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {record.status === 'issued' && (
            <a
              href={verifyUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0A2A66] hover:bg-[#F8FAFC]"
            >
              <span>Public Verify Page</span>
              <ExternalLink className="size-3.5" />
            </a>
          )}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            loading={busy === 'pdf'}
            leadingIcon={<Download className="size-3.5" />}
            onClick={() => void handleDownloadPdf()}
          >
            Download PDF
          </Button>
          <Button
            type="button"
            size="sm"
            variant="primary"
            loading={busy === 'issue'}
            leadingIcon={<Send className="size-3.5" />}
            onClick={() => void persistCertificate('issued')}
          >
            {record.status === 'issued' ? 'Update Issued Certificate' : 'Issue to Author Portal'}
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mx-5 mt-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-semibold text-[#991B1B]">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mx-5 mt-4 flex items-center gap-1.5 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-4 py-2.5 text-xs font-semibold text-[#166534]">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{notice}</span>
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 p-5 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <LiveCertificateCanvasPreview record={record} master={masterDraft} />
        </div>

        <div className="xl:col-span-5 space-y-4">
          <div className="flex gap-1 rounded-xl border border-[#DCE4EF] bg-[#F1F5F9] p-1">
            <button
              type="button"
              onClick={() => setSideTab('book')}
              className={cn(
                'min-h-9 flex-1 rounded-lg text-xs font-semibold transition cursor-pointer',
                sideTab === 'book'
                  ? 'bg-[#0A2A66] text-white shadow-xs'
                  : 'text-[#475569] hover:bg-white',
              )}
            >
              Book Certificate Details
            </button>
            <button
              type="button"
              onClick={() => setSideTab('master')}
              className={cn(
                'inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition cursor-pointer',
                sideTab === 'master'
                  ? 'bg-[#0A2A66] text-white shadow-xs'
                  : 'text-[#475569] hover:bg-white',
              )}
            >
              <Settings2 className="size-3.5" />
              <span>Master Logos, QR &amp; Sign</span>
            </button>
          </div>

          {sideTab === 'book' ? (
            <div className="space-y-3.5">
              {nonEnglishWarning && (
                <div className="flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <span>
                    Certificates are issued in English. Transliterate non-English characters into Roman English below for clean typography.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="Author Name (English)"
                  value={record.authorDisplayName}
                  onChange={(e) =>
                    setRecord((prev) => ({ ...prev, authorDisplayName: e.target.value }))
                  }
                />
                <Input
                  label="Certificate ID"
                  value={record.certificateId}
                  onChange={(e) =>
                    setRecord((prev) => ({
                      ...prev,
                      certificateId: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''),
                    }))
                  }
                />
              </div>

              <Input
                label="Book Title (English)"
                value={record.bookDisplayTitle}
                onChange={(e) =>
                  setRecord((prev) => ({ ...prev, bookDisplayTitle: e.target.value }))
                }
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input
                  label="ISBN (Blank to hide)"
                  placeholder="978-93-..."
                  value={record.isbn}
                  onChange={(e) => setRecord((prev) => ({ ...prev, isbn: e.target.value }))}
                />
                <Input
                  label="Edition (Blank to hide)"
                  placeholder="First Edition"
                  value={record.editionLabel}
                  onChange={(e) =>
                    setRecord((prev) => ({ ...prev, editionLabel: e.target.value }))
                  }
                />
                <Input
                  label="Year (Blank to hide)"
                  placeholder="2026"
                  value={record.publicationYear}
                  onChange={(e) =>
                    setRecord((prev) => ({ ...prev, publicationYear: e.target.value }))
                  }
                />
              </div>

              <Input
                label="Format (Leave blank to hide)"
                placeholder="Paperback / Paperback & eBook"
                value={record.formatLabel}
                onChange={(e) =>
                  setRecord((prev) => ({ ...prev, formatLabel: e.target.value }))
                }
              />

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-[#334155]">
                    English Citation Wording (Blank to hide)
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {CERTIFICATE_ENGLISH_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setRecord((prev) => ({
                            ...prev,
                            headingOverride: p.heading,
                            conferredPrefixOverride: p.conferredPrefix,
                            workPrefixOverride: p.workPrefix,
                            citationBody: p.citationBody,
                          }))
                        }
                        className="rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-semibold text-[#334155] hover:border-[#0A2A66] hover:text-[#0A2A66] cursor-pointer"
                      >
                        {p.label.split(' (')[0]}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={4}
                  value={record.citationBody}
                  onChange={(e) =>
                    setRecord((prev) => ({ ...prev, citationBody: e.target.value }))
                  }
                  className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs leading-relaxed text-[#0F172A]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3">
                <div className="text-xs text-[#475569]">
                  {record.customPdfFileName ? (
                    <span>
                      Custom PDF attached: <strong className="text-[#0F172A]">{record.customPdfFileName}</strong>
                    </span>
                  ) : (
                    <span>Optional: Upload custom pre-designed PDF override</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {record.customPdfDataUrl && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setRecord((prev) => ({
                          ...prev,
                          customPdfDataUrl: undefined,
                          customPdfFileName: undefined,
                        }))
                      }
                    >
                      Remove
                    </Button>
                  )}
                  <label className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#0A2A66] hover:bg-[#EEF3FB]">
                    <FileUp className="size-3.5" />
                    <span>Upload PDF</span>
                    <input
                      type="file"
                      accept="application/pdf"
                      className="sr-only"
                      onChange={(e) => void handleCustomPdfUpload(e)}
                    />
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF2F6] pt-3">
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={busy === 'draft'}
                    onClick={() => void persistCertificate('draft')}
                  >
                    Save Draft
                  </Button>
                  {record.status === 'issued' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => void persistCertificate('revoked')}
                    >
                      Unpublish
                    </Button>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  loading={busy === 'issue'}
                  leadingIcon={<Send className="size-3.5" />}
                  onClick={() => void persistCertificate('issued')}
                >
                  {record.status === 'issued' ? 'Save & Update' : 'Issue Certificate'}
                </Button>
              </div>
            </div>
          ) : (
            <CertificateMasterEditorFields
              settings={masterDraft}
              onChangeDraft={setMasterDraft}
              saving={busy === 'master'}
              onSave={async (next) => {
                setBusy('master');
                try {
                  await onSaveMasterSettings(next);
                } finally {
                  setBusy('');
                }
              }}
            />
          )}
        </div>
      </div>
    </section>
  );
}
