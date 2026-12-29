import { createContext, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Building2, FileText, ImagePlus, Info, RotateCcw, Trash2 } from 'lucide-react';
import { Button, Input } from '../../design-system';
import {
  DEFAULT_AGREEMENT_CLAUSES,
  DEFAULT_AGREEMENT_SETTINGS,
  clausesToAnnexureBText,
  parseAnnexureBTextToClauses,
  resolveMasterAnnexureText,
  updateDefaultPublishingTerms,
  type PublisherAgreementSettings,
} from './agreementModel';
import SignaturePadCanvas from './SignaturePadCanvas';

export const PublisherContext = createContext(DEFAULT_AGREEMENT_SETTINGS);

function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        aria-label="Details"
        onClick={() => setOpen((v) => !v)}
        className="grid size-5 place-items-center rounded-full text-[#475569] transition hover:bg-white/90 hover:text-[#0A2A66]"
      >
        <Info className="size-3.5" />
      </button>
      {open && (
        <span className="absolute left-0 top-7 z-30 w-72 rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs font-normal leading-relaxed text-[#334155] shadow-lg">
          {text}
        </span>
      )}
    </span>
  );
}

function readLogoAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Upload a PNG, JPG, WebP, or SVG logo image.'));
      return;
    }
    if (file.size > 140_000) {
      reject(new Error('Logo image must be under 140 KB.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Unable to read logo image.'));
    reader.readAsDataURL(file);
  });
}

export function AgreementSetupView({
  settings,
  preview = false,
  save,
}: {
  settings: PublisherAgreementSettings;
  preview?: boolean;
  save: (value: PublisherAgreementSettings) => Promise<void> | void;
}) {
  const [draft, setDraft] = useState<PublisherAgreementSettings>(settings);
  const [annexureText, setAnnexureText] = useState(() => resolveMasterAnnexureText(settings));
  const [nextSeq, setNextSeq] = useState(String(settings.nextAuthorSequence ?? 1));
  const [busyCard, setBusyCard] = useState<'' | 'publisher' | 'annexure'>('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  async function handleLogoSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const dataUrl = await readLogoAsDataUrl(file);
      setDraft((prev) => ({ ...prev, publisherLogoDataUrl: dataUrl }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach logo.');
    } finally {
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  }

  async function handleSavePublisher(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!draft.publisherName.trim() || !draft.signatoryName.trim()) {
      setError('Publisher legal name and authorized signatory name are required.');
      return;
    }
    setBusyCard('publisher');
    try {
      const seqNum = Math.max(1, Math.round(Number(nextSeq) || 1));
      const contact =
        [draft.publisherEmail?.trim(), draft.publisherPhone?.trim()].filter(Boolean).join(' · ') ||
        (draft.publisherContact ?? '').trim();
      await save({
        ...settings,
        ...draft,
        publisherName: draft.publisherName.trim(),
        registeredAddress: (draft.registeredAddress ?? '').trim(),
        gstin: (draft.gstin ?? '').trim().toUpperCase(),
        registrationNumber: (draft.registrationNumber ?? '').trim(),
        publisherEmail: (draft.publisherEmail ?? '').trim(),
        publisherPhone: (draft.publisherPhone ?? '').trim(),
        publisherWebsite: (draft.publisherWebsite ?? '').trim(),
        jurisdiction: (draft.jurisdiction ?? '').trim(),
        signatoryName: draft.signatoryName.trim(),
        signatoryDesignation: (draft.signatoryDesignation ?? '').trim(),
        publisherContact: contact,
        nextAuthorSequence: seqNum,
      });
      setNotice('Publisher & signatory settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save publisher details.');
    } finally {
      setBusyCard('');
    }
  }

  async function handleSaveAnnexure(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const cleanText = annexureText.trim();
    if (!cleanText) {
      setError('Paste the Master Annexure text before saving.');
      return;
    }
    setBusyCard('annexure');
    try {
      const parsedClauses = parseAnnexureBTextToClauses(cleanText);
      const updated = updateDefaultPublishingTerms(
        { ...settings, ...draft },
        parsedClauses,
        true,
        new Date().toISOString(),
      );
      await save({
        ...updated,
        annexureRawText: cleanText,
      });
      setNotice(
        preview
          ? 'Master Annexure updated for preview.'
          : `Master Annexure saved (Version ${updated.defaultTermsVersion ?? 1}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save Master Annexure.');
    } finally {
      setBusyCard('');
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-semibold text-[#991B1B]">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-4 py-3 text-xs font-semibold text-[#166534]">
          {notice}
        </div>
      )}

      {/* CARD 1: PUBLISHER DETAILS, LOGO, SIGNATURE & AST-AT-001 SEQUENCE */}
      <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <Building2 className="size-4" />
            </span>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              1. Publisher Details, Branding &amp; Author ID Sequence
            </h2>
            <InfoTip text="Appears on the agreement PDF letterhead, First Party block, and signature block. New authors receive sequential IDs starting from AST-AT-001." />
          </div>
        </div>

        <form onSubmit={(e) => void handleSavePublisher(e)} className="p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-36 items-center justify-center overflow-hidden rounded-lg border border-[#CBD5E1] bg-white px-2">
                {draft.publisherLogoDataUrl ? (
                  <img
                    src={draft.publisherLogoDataUrl}
                    alt="Publisher logo"
                    className="max-h-10 w-auto object-contain"
                  />
                ) : (
                  <span className="text-xs font-semibold text-[#0A2A66]">Default Astralink Logo</span>
                )}
              </div>
              <div className="text-xs text-[#475569]">
                <strong className="block text-[#0F172A]">Publisher Brand Logo</strong>
                <span>PNG / JPG / SVG · Max 140 KB</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                hidden
                onChange={(e) => void handleLogoSelect(e)}
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<ImagePlus className="size-3.5" />}
                onClick={() => logoInputRef.current?.click()}
              >
                {draft.publisherLogoDataUrl ? 'Change Logo' : 'Upload Logo'}
              </Button>
              {draft.publisherLogoDataUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  leadingIcon={<Trash2 className="size-3.5" />}
                  onClick={() => setDraft((prev) => ({ ...prev, publisherLogoDataUrl: '' }))}
                >
                  Use Default
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <Input
              label="Publisher Legal Name"
              required
              maxLength={120}
              value={draft.publisherName ?? ''}
              onChange={(e) => setDraft({ ...draft, publisherName: e.target.value })}
            />
            <Input
              label="Next Author ID Floor (AST-AT-001)"
              type="number"
              min={1}
              max={999999}
              value={nextSeq}
              onChange={(e) => setNextSeq(e.target.value)}
              hint={`Format preview: AST-AT-${String(Math.max(1, Number(nextSeq) || 1)).padStart(3, '0')}`}
            />
            <div className="sm:col-span-2">
              <Input
                label="Registered Office Address"
                maxLength={300}
                value={draft.registeredAddress ?? ''}
                onChange={(e) => setDraft({ ...draft, registeredAddress: e.target.value })}
              />
            </div>
            <Input
              label="GSTIN (Optional)"
              maxLength={20}
              placeholder="08XXXXX0000X1Z5"
              value={draft.gstin ?? ''}
              onChange={(e) => setDraft({ ...draft, gstin: e.target.value.toUpperCase() })}
            />
            <Input
              label="CIN / MSME / Reg. No. (Optional)"
              maxLength={60}
              placeholder="UDYAM-RJ-XX-XXXXXXX"
              value={draft.registrationNumber ?? ''}
              onChange={(e) => setDraft({ ...draft, registrationNumber: e.target.value })}
            />
            <Input
              label="Authorized Signatory Name"
              required
              maxLength={120}
              value={draft.signatoryName ?? ''}
              onChange={(e) => setDraft({ ...draft, signatoryName: e.target.value })}
            />
            <Input
              label="Signatory Designation"
              maxLength={140}
              placeholder="Founder / Authorized Signatory"
              value={draft.signatoryDesignation ?? ''}
              onChange={(e) => setDraft({ ...draft, signatoryDesignation: e.target.value })}
            />
            <Input
              label="Official Email"
              type="email"
              maxLength={120}
              value={draft.publisherEmail ?? ''}
              onChange={(e) => setDraft({ ...draft, publisherEmail: e.target.value })}
            />
            <Input
              label="Official Phone"
              maxLength={40}
              value={draft.publisherPhone ?? ''}
              onChange={(e) => setDraft({ ...draft, publisherPhone: e.target.value })}
            />
            <Input
              label="Website"
              maxLength={120}
              value={draft.publisherWebsite ?? ''}
              onChange={(e) => setDraft({ ...draft, publisherWebsite: e.target.value })}
            />
            <Input
              label="Governing Jurisdiction"
              maxLength={120}
              placeholder="Jaipur, Rajasthan"
              value={draft.jurisdiction ?? ''}
              onChange={(e) => setDraft({ ...draft, jurisdiction: e.target.value })}
            />
          </div>

          <SignaturePadCanvas
            label="Default Publisher Signature / Stamp"
            value={draft.adminSignatureDataUrl}
            onChange={(value) => setDraft({ ...draft, adminSignatureDataUrl: value })}
          />

          <div className="flex justify-end">
            <Button type="submit" variant="primary" loading={busyCard === 'publisher'}>
              Save Publisher Details
            </Button>
          </div>
        </form>
      </section>

      {/* CARD 2: MASTER ANNEXURE (SINGLE-TIME PASTE) */}
      <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <FileText className="size-4" />
            </span>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              2. Master Annexure · Publishing Rights &amp; Terms
            </h2>
            <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-[#0A2A66] ring-1 ring-[#CBD5E1]">
              v{settings.defaultTermsVersion ?? 1}
            </span>
            <InfoTip text="Paste your complete agreement clauses, publishing rights, copyright, and royalty rules here in one single paste. Applied automatically to new agreement PDFs while keeping previously signed agreements unchanged." />
          </div>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            leadingIcon={<RotateCcw className="size-3.5" />}
            onClick={() => setAnnexureText(clausesToAnnexureBText(DEFAULT_AGREEMENT_CLAUSES))}
          >
            Load Default Template
          </Button>
        </div>

        <form onSubmit={(e) => void handleSaveAnnexure(e)} className="p-5 space-y-4">
          <textarea
            aria-label="Master Annexure single-paste text"
            rows={18}
            maxLength={42000}
            value={annexureText}
            onChange={(e) => setAnnexureText(e.target.value)}
            placeholder="Paste all publishing agreement clauses, rights, copyright, and terms here in a single block..."
            className="w-full resize-y rounded-xl border border-[#CBD5E1] bg-[#FAFBFD] p-4 font-serif text-sm leading-relaxed text-[#0F172A] focus:border-[#0A2A66] focus:bg-white focus:outline-none"
          />

          <div className="flex justify-end">
            <Button type="submit" variant="primary" loading={busyCard === 'annexure'}>
              Save Master Annexure
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function AgreementPreferences({
  settings,
  preview,
  save,
}: {
  settings: PublisherAgreementSettings;
  terms?: boolean;
  preview: boolean;
  save: (value: PublisherAgreementSettings) => Promise<void>;
}) {
  return <AgreementSetupView settings={settings} preview={preview} save={save} />;
}
