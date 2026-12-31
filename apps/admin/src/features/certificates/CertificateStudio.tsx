import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileUp,
  ImagePlus,
  QrCode,
  RotateCcw,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  Type,
} from 'lucide-react';
import { AdminModuleStrip } from '../../components/AdminModuleHeader';
import SignaturePadCanvas from '../agreements/SignaturePadCanvas';
import type { Author } from '../authors/crmModel';
import type { EditionIsbnRecord } from '../projects/bookProductionModel';
import type { Project } from '../projects/projectModel';
import {
  CERTIFICATE_ENGLISH_PRESETS,
  CERTIFICATE_FONT_SUITES,
  CERTIFICATE_TEMPLATES,
  DEFAULT_CERTIFICATE_MASTER_SETTINGS,
  buildPublicVerificationUrl,
  clampCertificateScale,
  createInitialBookCertificateDraft,
  extractPrimaryProjectIsbn,
  hasNonLatinCharacters,
  isLandscapeCertificateTemplate,
  resolveBestAuthorNameForCertificate,
} from './certificateModel';
import type {
  BookCertificateRecord,
  CertificateContentDensity,
  CertificateFontSuiteId,
  CertificateLogoPlacement,
  CertificateMasterSettings,
  CertificateTemplateId,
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
  const activeTemplate =
    record.templateIdOverride ?? master.templateId ?? 'vertical_sovereign_charter';
  const landscape = isLandscapeCertificateTemplate(activeTemplate);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (active && canvasRef.current) {
        void renderCertificateToCanvas(canvasRef.current, record, master);
      }
    }, 50);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [record, master]);

  return (
    <div className="flex flex-col items-center rounded-2xl border border-[#DCE4EF] bg-[#EEF3FB]/65 p-4 sm:p-6">
      <div
        className={cn(
          'w-full overflow-hidden rounded-xl border border-[#CBD5E1] bg-white shadow-[0_18px_38px_-15px_rgba(10,42,102,0.28)] transition-all',
          landscape ? 'max-w-[760px]' : 'max-w-[500px]',
        )}
      >
        <canvas
          ref={canvasRef}
          aria-label="Live Publishing Certificate Preview"
          className="block h-auto w-full"
        />
      </div>
    </div>
  );
}

function TemplatePickerGrid({
  selected,
  onSelect,
}: {
  selected: CertificateTemplateId;
  onSelect: (id: CertificateTemplateId) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {CERTIFICATE_TEMPLATES.map((tpl) => {
        const active = selected === tpl.id;
        return (
          <button
            key={tpl.id}
            type="button"
            onClick={() => onSelect(tpl.id)}
            className={cn(
              'flex flex-col items-start rounded-xl border p-2.5 text-left transition cursor-pointer',
              active
                ? 'border-2 border-[#0A2A66] bg-[#EEF3FB]/80 shadow-xs'
                : 'border-[#DCE4EF] bg-white hover:border-[#0A2A66]/45',
            )}
          >
            <div className="flex w-full items-center justify-between gap-1.5">
              <span className="text-xs font-bold text-[#0F172A]">{tpl.shortLabel}</span>
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-bold uppercase',
                  tpl.orientation === 'landscape'
                    ? 'bg-[#FFF4EC] text-[#B45309]'
                    : 'bg-[#EEF3FB] text-[#0A2A66]',
                )}
              >
                {tpl.orientation === 'landscape' ? 'Horizontal' : 'Vertical'}
              </span>
            </div>
            <span className="mt-1 text-[11px] leading-snug text-[#64748B]">{tpl.subtitle}</span>
          </button>
        );
      })}
    </div>
  );
}

function FontScaleControls({
  headingPct,
  authorPct,
  titlePct,
  bodyPct,
  onChange,
}: {
  headingPct: number;
  authorPct: number;
  titlePct: number;
  bodyPct: number;
  onChange: (patch: {
    headingPct?: number;
    authorPct?: number;
    titlePct?: number;
    bodyPct?: number;
  }) => void;
}) {
  const sliders = [
    { label: 'Heading Size', val: headingPct, key: 'headingPct' as const },
    { label: 'Author Name Size', val: authorPct, key: 'authorPct' as const },
    { label: 'Book Title Size', val: titlePct, key: 'titlePct' as const },
    { label: 'Citation & Meta Size', val: bodyPct, key: 'bodyPct' as const },
  ];
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      {sliders.map((s) => (
        <label
          key={s.key}
          className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-[11.5px]"
        >
          <div className="flex items-center justify-between font-semibold text-[#334155]">
            <span>{s.label}</span>
            <span className="font-mono text-[#0A2A66]">{s.val}%</span>
          </div>
          <input
            type="range"
            min={80}
            max={135}
            step={2}
            value={s.val}
            onChange={(e) => onChange({ [s.key]: Number(e.target.value) })}
            className="mt-1 w-full accent-[#0A2A66]"
          />
        </label>
      ))}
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
      const dataUrl = await readFileAsDataUrl(file, 320_000, 'image/');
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
      setMsg('Master certificate design saved. All new certificates use this template & font suite.');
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

      {/* 1. 5 Designs (3 Vertical + 2 Horizontal) & University Font Suites */}
      <div className="space-y-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
          <Type className="size-3.5" />
          <span>1. Certificate Design (5 Templates) &amp; University Fonts</span>
        </div>

        <TemplatePickerGrid
          selected={settings.templateId ?? 'vertical_sovereign_charter'}
          onSelect={(id) => onChangeDraft({ ...settings, templateId: id })}
        />

        <Select
          label="University-Degree Font Suite"
          value={settings.fontSuiteId ?? 'oxford_diploma'}
          onValueChange={(v) =>
            onChangeDraft({ ...settings, fontSuiteId: v as CertificateFontSuiteId })
          }
          options={CERTIFICATE_FONT_SUITES.map((s) => ({ value: s.id, label: s.label }))}
        />

        <FontScaleControls
          headingPct={clampCertificateScale(settings.headingScalePct, 100)}
          authorPct={clampCertificateScale(settings.authorNameScalePct, 108)}
          titlePct={clampCertificateScale(settings.bookTitleScalePct, 104)}
          bodyPct={clampCertificateScale(settings.bodyScalePct, 102)}
          onChange={(patch) =>
            onChangeDraft({
              ...settings,
              ...(patch.headingPct !== undefined ? { headingScalePct: patch.headingPct } : {}),
              ...(patch.authorPct !== undefined ? { authorNameScalePct: patch.authorPct } : {}),
              ...(patch.titlePct !== undefined ? { bookTitleScalePct: patch.titlePct } : {}),
              ...(patch.bodyPct !== undefined ? { bodyScalePct: patch.bodyPct } : {}),
            })
          }
        />

        <Select
          label="Vertical Page Fill & Spacing"
          value={settings.contentDensity ?? 'balanced'}
          onValueChange={(v) =>
            onChangeDraft({ ...settings, contentDensity: v as CertificateContentDensity })
          }
          options={[
            { value: 'balanced', label: 'Auto-Balanced Full Page (Recommended)' },
            { value: 'grand', label: 'Grand Spacious Convocation' },
            { value: 'compact', label: 'Compact Charter' },
          ]}
        />
      </div>

      {/* 2. Brand Logos */}
      <div className="space-y-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5">
        <div className="text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
          2. Brand Logos (Vertical &amp; Horizontal)
        </div>

        <Select
          label="Active Logo & Gold Seal Placement"
          value={settings.logoPlacement}
          onValueChange={(v) =>
            onChangeDraft({ ...settings, logoPlacement: v as CertificateLogoPlacement })
          }
          options={[
            {
              value: 'vertical_bottom_center',
              label: 'Vertical Emblem — Bottom Center',
            },
            {
              value: 'horizontal_top_crest',
              label: 'Horizontal Logo — Top Crest + Embossed Gold Seal Below',
            },
            {
              value: 'horizontal_bottom_center',
              label: 'Horizontal Logo — Bottom Center',
            },
            { value: 'none', label: 'No Logo (Clean Seal / Blank)' },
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
                  Reset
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
                  Reset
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

      {/* 3. QR Verification & Signatory */}
      <div className="space-y-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5">
        <div className="text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
          3. QR Verification &amp; Signatory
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
            label="Public Verification Base URL (Auto-generates /verify/CERT-ID)"
            value={settings.verificationBaseUrl}
            onChange={(e) =>
              onChangeDraft({ ...settings, verificationBaseUrl: e.target.value })
            }
            placeholder="https://astralink.in/verify"
          />
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Input
            label="Signatory Name"
            value={settings.signatoryName}
            onChange={(e) => onChangeDraft({ ...settings, signatoryName: e.target.value })}
          />
          <Input
            label="Designation"
            value={settings.signatoryDesignation}
            onChange={(e) =>
              onChangeDraft({ ...settings, signatoryDesignation: e.target.value })
            }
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
              Clear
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

      {/* 4. Default English Wording & Footer */}
      <div className="space-y-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
            4. Default Wording &amp; Imprint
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
          <span>Default Citation Body</span>
          <textarea
            rows={3}
            value={settings.defaultCitationBody}
            onChange={(e) =>
              onChangeDraft({ ...settings, defaultCitationBody: e.target.value })
            }
            className="w-full rounded-xl border border-[#CBD5E1] bg-white p-2.5 text-xs font-normal leading-relaxed text-[#0F172A]"
          />
        </label>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
        </div>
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
          Save Master Design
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
    authorDisplayName: 'Aarav Vardhan Sharma',
    bookDisplayTitle: 'Echoes Beyond the Aravalli Horizon',
    isbn: '978-93-7759-010-9',
    editionLabel: 'First Edition',
    formatLabel: 'Paperback & Hardcover',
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
              Certificate Design Studio · 5 Templates &amp; University Fonts
            </h2>
            <p className="text-xs text-[#64748B]">
              Choose from 3 Vertical &amp; 2 Horizontal designs, convocation typography, and auto-balanced sizing.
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

export function ProjectDesignStudioView({
  certificateSettings,
  onSaveCertificateSettings,
  onBackToProjects,
}: {
  certificateSettings: CertificateMasterSettings;
  onSaveCertificateSettings: (next: CertificateMasterSettings) => Promise<void> | void;
  onBackToProjects: () => void;
}) {
  const [studioTab, setStudioTab] = useState<'certificates'>('certificates');

  return (
    <div className="space-y-4">
      <AdminModuleStrip
        ariaLabel="Project Studio tools"
        tabs={[
          {
            id: 'certificates',
            label: '1. Certificates',
            count: 5,
            active: studioTab === 'certificates',
            onSelect: () => setStudioTab('certificates'),
          },
        ]}
        actions={
          <Button type="button" size="sm" variant="secondary" onClick={onBackToProjects}>
            Back to Books
          </Button>
        }
      />

      {studioTab === 'certificates' && (
        <CertificateMasterSetupView
          settings={certificateSettings}
          onSave={onSaveCertificateSettings}
        />
      )}
    </div>
  );
}

export function BookCertificateStudioPanel({
  project,
  author,
  fallbackAuthorName,
  isbnRecords,
  masterSettings,
  existingRecord,
  onSaveMasterSettings,
  onSaveBookCertificate,
}: {
  project: Project;
  author?: Author | null;
  fallbackAuthorName?: string;
  isbnRecords?: Record<string, EditionIsbnRecord>;
  masterSettings: CertificateMasterSettings;
  existingRecord?: BookCertificateRecord | null;
  onSaveMasterSettings: (next: CertificateMasterSettings) => Promise<void> | void;
  onSaveBookCertificate: (next: BookCertificateRecord) => Promise<BookCertificateRecord | void>;
}) {
  const [sideTab, setSideTab] = useState<'book' | 'design' | 'master'>('book');
  const [masterDraft, setMasterDraft] = useState<CertificateMasterSettings>(masterSettings);
  const [record, setRecord] = useState<BookCertificateRecord>(() =>
    createInitialBookCertificateDraft({
      project,
      author,
      fallbackAuthorName,
      isbnRecords,
      master: masterSettings,
      existing: existingRecord,
    }),
  );
  const [busy, setBusy] = useState<'' | 'draft' | 'issue' | 'pdf' | 'master'>('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setMasterDraft(masterSettings);
  }, [masterSettings]);

  const resolvedAuthorName = resolveBestAuthorNameForCertificate({
    author,
    fallbackAuthorName,
  });
  const resolvedIsbn = extractPrimaryProjectIsbn(project, isbnRecords);

  useEffect(() => {
    if (existingRecord) {
      setRecord((prev) => ({
        ...existingRecord,
        authorDisplayName:
          existingRecord.authorDisplayName?.trim() ||
          prev.authorDisplayName?.trim() ||
          resolvedAuthorName,
        isbn: existingRecord.isbn?.trim() || prev.isbn?.trim() || resolvedIsbn,
      }));
      return;
    }
    setRecord((prev) => {
      const nextAuthor = prev.authorDisplayName.trim() || resolvedAuthorName;
      const nextIsbn = prev.isbn.trim() || resolvedIsbn;
      if (nextAuthor === prev.authorDisplayName && nextIsbn === prev.isbn) return prev;
      return {
        ...prev,
        authorDisplayName: nextAuthor,
        isbn: nextIsbn,
      };
    });
  }, [existingRecord, resolvedAuthorName, resolvedIsbn]);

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
      setError('Enter the Author Name and Book Title in English before issuing.');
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
          ? `Certificate ${payload.certificateId} issued — Public QR Verification URL is now LIVE.`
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
      const dataUrl = await readFileAsDataUrl(file, 1_800_000, 'application/pdf');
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

  const effectiveTemplate =
    record.templateIdOverride ?? masterDraft.templateId ?? 'vertical_sovereign_charter';
  const effectiveFontSuite =
    record.fontSuiteIdOverride ?? masterDraft.fontSuiteId ?? 'oxford_diploma';

  return (
    <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
            <Award className="size-4" />
          </span>
          <h3 className="text-sm font-semibold text-[#0F172A]">
            Book Certificate &amp; QR Verification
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
            {record.status === 'issued' ? 'Update Issued Certificate' : 'Issue & Activate QR URL'}
          </Button>
        </div>
      </div>

      {/* Auto-Generated Verification URL Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-2.5 text-xs">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <QrCode className="size-4 shrink-0 text-[#0A2A66]" />
          <span className="font-semibold text-[#334155]">Auto Verification URL:</span>
          <code className="truncate rounded-md bg-white px-2 py-1 font-mono text-[11.5px] font-semibold text-[#0A2A66] ring-1 ring-[#DCE4EF]">
            {verifyUrl}
          </code>
          <Status
            tone={record.status === 'issued' ? 'success' : 'warning'}
            label={record.status === 'issued' ? 'Live ✓' : 'Activates on Issue'}
          />
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(verifyUrl);
              setCopiedUrl(true);
              window.setTimeout(() => setCopiedUrl(false), 1800);
            }}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
          >
            {copiedUrl ? <Check className="size-3.5 text-[#166534]" /> : <Copy className="size-3.5" />}
            <span>{copiedUrl ? 'Copied' : 'Copy URL'}</span>
          </button>
          <a
            href={verifyUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#0A2A66] hover:bg-[#EEF3FB]"
          >
            <span>Open Verify Page</span>
            <ExternalLink className="size-3" />
          </a>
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
            {(
              [
                { id: 'book', label: '1. Book Details' },
                { id: 'design', label: '2. Template & Fonts', icon: Sparkles },
                { id: 'master', label: '3. Logos & Sign', icon: Settings2 },
              ] as const
            ).map((tab) => {
              const active = sideTab === tab.id;
              const Icon = 'icon' in tab ? tab.icon : null;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSideTab(tab.id)}
                  className={cn(
                    'inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold transition cursor-pointer',
                    active
                      ? 'bg-[#0A2A66] text-white shadow-xs'
                      : 'text-[#475569] hover:bg-white',
                  )}
                >
                  {Icon && <Icon className="size-3.5" />}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {sideTab === 'book' ? (
            <div className="space-y-3.5">
              {nonEnglishWarning && (
                <div className="flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <span>
                    Certificates render in English typography. Transliterate non-Latin text into Roman English below.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="Author Name (Auto-filled)"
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
                  label="Edition"
                  placeholder="First Edition"
                  value={record.editionLabel}
                  onChange={(e) =>
                    setRecord((prev) => ({ ...prev, editionLabel: e.target.value }))
                  }
                />
                <Input
                  label="Year"
                  placeholder="2026"
                  value={record.publicationYear}
                  onChange={(e) =>
                    setRecord((prev) => ({ ...prev, publicationYear: e.target.value }))
                  }
                />
              </div>

              <Input
                label="Format"
                placeholder="Paperback / Paperback & eBook"
                value={record.formatLabel}
                onChange={(e) =>
                  setRecord((prev) => ({ ...prev, formatLabel: e.target.value }))
                }
              />

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-[#334155]">
                    English Citation Wording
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
                      Custom PDF: <strong className="text-[#0F172A]">{record.customPdfFileName}</strong>
                    </span>
                  ) : (
                    <span>Optional: Upload pre-designed PDF override</span>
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
          ) : sideTab === 'design' ? (
            <div className="space-y-4 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
                Choose Design &amp; Font Size for This Book
              </div>

              <TemplatePickerGrid
                selected={effectiveTemplate}
                onSelect={(id) => setRecord((prev) => ({ ...prev, templateIdOverride: id }))}
              />

              <Select
                label="University-Degree Font Suite"
                value={effectiveFontSuite}
                onValueChange={(v) =>
                  setRecord((prev) => ({
                    ...prev,
                    fontSuiteIdOverride: v as CertificateFontSuiteId,
                  }))
                }
                options={CERTIFICATE_FONT_SUITES.map((s) => ({ value: s.id, label: s.label }))}
              />

              <FontScaleControls
                headingPct={clampCertificateScale(
                  record.headingScaleOverride ?? masterDraft.headingScalePct,
                  100,
                )}
                authorPct={clampCertificateScale(
                  record.authorNameScaleOverride ?? masterDraft.authorNameScalePct,
                  108,
                )}
                titlePct={clampCertificateScale(
                  record.bookTitleScaleOverride ?? masterDraft.bookTitleScalePct,
                  104,
                )}
                bodyPct={clampCertificateScale(
                  record.bodyScaleOverride ?? masterDraft.bodyScalePct,
                  102,
                )}
                onChange={(patch) =>
                  setRecord((prev) => ({
                    ...prev,
                    ...(patch.headingPct !== undefined
                      ? { headingScaleOverride: patch.headingPct }
                      : {}),
                    ...(patch.authorPct !== undefined
                      ? { authorNameScaleOverride: patch.authorPct }
                      : {}),
                    ...(patch.titlePct !== undefined
                      ? { bookTitleScaleOverride: patch.titlePct }
                      : {}),
                    ...(patch.bodyPct !== undefined
                      ? { bodyScaleOverride: patch.bodyPct }
                      : {}),
                  }))
                }
              />

              <div className="flex justify-between pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setRecord((prev) => ({
                      ...prev,
                      templateIdOverride: undefined,
                      fontSuiteIdOverride: undefined,
                      headingScaleOverride: undefined,
                      authorNameScaleOverride: undefined,
                      bookTitleScaleOverride: undefined,
                      bodyScaleOverride: undefined,
                    }))
                  }
                >
                  Use Master Defaults
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  loading={busy === 'issue'}
                  onClick={() => void persistCertificate('issued')}
                >
                  Save &amp; Issue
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
