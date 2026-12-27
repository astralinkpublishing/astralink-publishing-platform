import {createContext, useState} from 'react';
import {RotateCcw} from 'lucide-react';
import {Button, Input, Section} from '../../design-system';
import {
  DEFAULT_AGREEMENT_CLAUSES,
  DEFAULT_AGREEMENT_SETTINGS,
  clausesToAnnexureBText,
  parseAnnexureBTextToClauses,
  updateDefaultPublishingTerms,
  type PublisherAgreementSettings,
} from './agreementModel';
import SignaturePadCanvas from './SignaturePadCanvas';

export const PublisherContext = createContext(DEFAULT_AGREEMENT_SETTINGS);

type PublisherFieldKey =
  | 'publisherName'
  | 'registeredAddress'
  | 'gstin'
  | 'publisherEmail'
  | 'publisherPhone'
  | 'publisherWebsite'
  | 'jurisdiction'
  | 'signatoryName'
  | 'signatoryDesignation';

const publisherFields: readonly {
  key: PublisherFieldKey;
  label: string;
  maxLength: number;
  placeholder: string;
  multiline?: boolean;
  fullWidth?: boolean;
}[] = [
  {key: 'publisherName', label: 'Publisher legal name', maxLength: 120, placeholder: 'Astralink Publishing', fullWidth: true},
  {key: 'registeredAddress', label: 'Registered address', maxLength: 300, placeholder: 'Full office address, City, State, PIN', multiline: true, fullWidth: true},
  {key: 'gstin', label: 'GSTIN (optional)', maxLength: 20, placeholder: '08XXXXX0000X1Z5'},
  {key: 'jurisdiction', label: 'Governing jurisdiction', maxLength: 120, placeholder: 'Jaipur, Rajasthan'},
  {key: 'publisherEmail', label: 'Official email', maxLength: 120, placeholder: 'publishing@astralink.in'},
  {key: 'publisherPhone', label: 'Official phone', maxLength: 40, placeholder: '+91 98XXXXXXXX'},
  {key: 'publisherWebsite', label: 'Website', maxLength: 120, placeholder: 'astralink.in'},
  {key: 'signatoryName', label: 'Authorised signatory', maxLength: 120, placeholder: 'Full name of authorised signatory'},
  {key: 'signatoryDesignation', label: 'Signatory designation', maxLength: 140, placeholder: 'Founder / Authorised Signatory', fullWidth: true},
];

export function AgreementPreferences({settings, terms, save, preview}: {
  settings: PublisherAgreementSettings;
  terms: boolean;
  preview: boolean;
  save: (value: PublisherAgreementSettings) => Promise<void>;
}) {
  const [draft, setDraft] = useState(settings);
  const [annexureBText, setAnnexureBText] = useState(() =>
    clausesToAnnexureBText(settings.defaultTermsSections),
  );
  const [editing, edit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  function begin() {
    setDraft(settings);
    setAnnexureBText(clausesToAnnexureBText(settings.defaultTermsSections));
    edit(true);
    setSaved(false);
    setError('');
  }

  async function submit() {
    setBusy(true);
    setError('');
    try {
      if (terms) {
        if (settings.defaultTermsVersion !== draft.defaultTermsVersion) {
          throw Error('The terms have changed. Reopen the editor.');
        }
        const parsedClauses = parseAnnexureBTextToClauses(annexureBText);
        await save(
          updateDefaultPublishingTerms(settings, parsedClauses, true, new Date().toISOString()),
        );
      } else {
        if (!draft.publisherName.trim() || !draft.signatoryName.trim()) {
          throw Error('Enter a publisher legal name and authorised signatory.');
        }
        const cleaned = Object.fromEntries(
          publisherFields.map(({key}) => [key, (draft[key] ?? '').trim()]),
        ) as Record<PublisherFieldKey, string>;
        const combinedContact =
          [cleaned.publisherEmail, cleaned.publisherPhone].filter(Boolean).join(' · ') ||
          (draft.publisherContact ?? '').trim();
        await save({
          ...settings,
          ...cleaned,
          publisherContact: combinedContact,
          adminSignatureDataUrl: draft.adminSignatureDataUrl,
        });
      }
      edit(false);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save changes.');
    } finally {
      setBusy(false);
    }
  }

  const currentAnnexurePreview = clausesToAnnexureBText(settings.defaultTermsSections);

  return (
    <Section
      title={terms ? 'Annexure B · Standard terms' : 'Publisher details'}
      description={
        terms
          ? `Version ${settings.defaultTermsVersion ?? 1} · Applied to new agreement drafts and PDFs`
          : 'Used on agreement letterheads, parties block, and PDFs'
      }
      action={
        !editing ? (
          <Button size="sm" variant="secondary" onClick={begin}>
            {terms ? 'Edit Annexure B' : 'Edit details'}
          </Button>
        ) : undefined
      }
    >
      {!editing ? (
        <div className="space-y-3">
          {terms ? (
            <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] p-4">
              <div className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words font-serif text-[13.5px] leading-relaxed text-[var(--ds-text)]">
                {currentAnnexurePreview || 'No standard terms configured yet.'}
              </div>
            </div>
          ) : (
            <dl className="divide-y divide-[var(--ds-border-subtle)] text-sm">
              {publisherFields.map(({key, label}) => {
                const value =
                  key === 'publisherEmail' && !settings.publisherEmail && settings.publisherContact
                    ? settings.publisherContact
                    : settings[key];
                return (
                  <div key={key} className="grid gap-1 py-2.5 sm:grid-cols-[13rem_1fr]">
                    <dt className="text-[var(--ds-text-muted)]">{label}</dt>
                    <dd className="whitespace-pre-wrap break-words text-[var(--ds-text)]">
                      {value || '—'}
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
          {saved && (
            <p role="status" className="text-xs font-medium text-[var(--ds-success-text)]">
              {preview
                ? 'Applied for this preview session'
                : terms
                  ? 'Published as new Annexure B version for future agreements'
                  : 'Publisher details saved'}
            </p>
          )}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <fieldset disabled={busy} className="space-y-4">
            {terms ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ds-text-muted)]">
                  <span>Write or paste all standard publishing conditions in one box. Separate points with a blank line.</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    leadingIcon={<RotateCcw className="size-3.5" />}
                    onClick={() => setAnnexureBText(clausesToAnnexureBText(DEFAULT_AGREEMENT_CLAUSES))}
                  >
                    Reset standard template
                  </Button>
                </div>
                <label className="block space-y-1.5 text-sm font-medium text-[var(--ds-text)]">
                  <span>Annexure B conditions</span>
                  <textarea
                    aria-label="Annexure B standard terms"
                    rows={18}
                    className="w-full resize-y rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3.5 font-serif text-[14px] leading-relaxed text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
                    maxLength={42000}
                    value={annexureBText}
                    onChange={(e) => setAnnexureBText(e.target.value)}
                    placeholder={'1. Grant of Publishing Rights\nEnter the condition text...\n\n2. Royalty & Payouts\nEnter the condition text...'}
                  />
                </label>
                <label className="flex items-start gap-2.5 text-sm text-[var(--ds-text)]">
                  <input type="checkbox" required className="mt-0.5 size-4 accent-[var(--ds-navy)]" />
                  <span>Approve for future agreements (existing signed agreements stay unchanged)</span>
                </label>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  {publisherFields.map(({key, label, maxLength, placeholder, multiline, fullWidth}) => (
                    <div key={key} className={fullWidth ? 'sm:col-span-2' : undefined}>
                      {multiline ? (
                        <label className="block space-y-1 text-[12px] font-medium text-[var(--ds-slate)]">
                          <span>{label}</span>
                          <textarea
                            aria-label={label}
                            rows={2}
                            maxLength={maxLength}
                            placeholder={placeholder}
                            className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
                            value={draft[key] ?? ''}
                            onChange={(e) => setDraft({...draft, [key]: e.target.value})}
                          />
                        </label>
                      ) : (
                        <Input
                          label={label}
                          placeholder={placeholder}
                          value={draft[key] ?? ''}
                          maxLength={maxLength}
                          onChange={(e) => setDraft({...draft, [key]: e.target.value})}
                        />
                      )}
                    </div>
                  ))}
                </div>
                <SignaturePadCanvas
                  label="Publisher signature"
                  value={draft.adminSignatureDataUrl}
                  onChange={(value) => setDraft({...draft, adminSignatureDataUrl: value})}
                />
              </div>
            )}

            {error && (
              <p role="alert" className="text-sm text-[var(--ds-danger-text)]">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" variant="primary" loading={busy}>
                {preview ? 'Apply preview' : terms ? 'Publish version' : 'Save details'}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => edit(false)}>
                Cancel
              </Button>
            </div>
          </fieldset>
        </form>
      )}
    </Section>
  );
}
