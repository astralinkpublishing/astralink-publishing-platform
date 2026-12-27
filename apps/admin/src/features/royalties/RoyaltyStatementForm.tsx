import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, Info, X } from 'lucide-react';
import { money } from '../../domain/workspace';
import { parseRupees } from '../billing/ledgerModel';
import {
  CHANNEL_DISPLAY_NAMES,
  MONTH_OPTIONS,
  ROYALTY_RATE_PRESETS,
  calculateCombinedRoyalty,
  channels,
  createDetailedRoyaltyStatement,
  editRoyaltyStatement,
  getAllowedChannelsForBook,
  getBookFormatCapabilities,
} from './royaltyModel';
import type {
  Channel,
  RegisteredRoyaltyBook,
  RoyaltyState,
  Statement,
} from './royaltyModel';
import type { ProjectState } from '../projects/projectModel';
import { ChannelBrandMark } from './ChannelBrandMark';
import { Button, Input, Select } from '@/design-system';

export interface RoyaltyStatementFormProps {
  state: RoyaltyState;
  projects: ProjectState;
  registeredBooks: RegisteredRoyaltyBook[];
  initialProjectId?: string;
  editingStatement?: Statement | null;
  defaultActor?: string;
  onSave: (next: RoyaltyState, savedStatementId: string) => void | Promise<void>;
  onCancel: () => void;
}

function parseRatePaise(raw: string): number {
  const t = raw.trim();
  if (!t || /^0+(\.0{1,2})?$/.test(t)) return 0;
  return parseRupees(t);
}

function paiseToRupeeInput(paise?: number): string {
  if (!paise) return '0';
  return (paise / 100).toFixed(2).replace(/\.00$/, '');
}

const currentYear = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 8 }, (_, idx) => String(currentYear + 1 - idx));

export default function RoyaltyStatementForm({
  state,
  projects,
  registeredBooks,
  initialProjectId,
  editingStatement = null,
  defaultActor = 'Admin',
  onSave,
  onCancel,
}: RoyaltyStatementFormProps) {
  const isEditing = Boolean(editingStatement);
  const initialBookId =
    editingStatement?.projectId ??
    initialProjectId ??
    registeredBooks[0]?.projectId ??
    '';

  const [projectId, setProjectId] = useState(initialBookId);
  const selectedBook = useMemo(
    () => registeredBooks.find((b) => b.projectId === projectId) ?? registeredBooks[0] ?? null,
    [registeredBooks, projectId],
  );

  const [editionId, setEditionId] = useState(
    editingStatement?.editionId ?? selectedBook?.editions[0]?.editionId ?? '',
  );
  const [month, setMonth] = useState(
    editingStatement?.period.slice(5, 7) ?? new Date().toISOString().slice(5, 7),
  );
  const [year, setYear] = useState(
    editingStatement?.period.slice(0, 4) ?? String(currentYear),
  );

  const allowedChannels = useMemo(
    () => (selectedBook ? getAllowedChannelsForBook(selectedBook) : [...channels]),
    [selectedBook],
  );

  const [channel, setChannel] = useState<Channel>(
    editingStatement?.channel ?? allowedChannels[0] ?? 'Amazon India',
  );
  const [reportRef, setReportRef] = useState(editingStatement?.reportRef ?? '');
  const [pbQty, setPbQty] = useState(
    String(
      editingStatement?.paperbackQty ??
        (editingStatement && editingStatement.format !== 'ebook' ? editingStatement.units : 0),
    ),
  );
  const [pbRate, setPbRate] = useState(
    paiseToRupeeInput(
      editingStatement?.paperbackRate ??
        (editingStatement && editingStatement.format !== 'ebook' ? editingStatement.netRate : 0),
    ),
  );
  const [ebQty, setEbQty] = useState(
    String(
      editingStatement?.ebookQty ??
        (editingStatement && editingStatement.format === 'ebook' ? editingStatement.units : 0),
    ),
  );
  const [ebRate, setEbRate] = useState(
    paiseToRupeeInput(
      editingStatement?.ebookRate ??
        (editingStatement && editingStatement.format === 'ebook' ? editingStatement.netRate : 0),
    ),
  );
  const [royaltyRateLabel, setRoyaltyRateLabel] = useState<string>(
    editingStatement?.royaltyRateLabel ?? ROYALTY_RATE_PRESETS[0],
  );
  const [notes, setNotes] = useState(editingStatement?.notes ?? '');
  const [editReason, setEditReason] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [publishToAuthor, setPublishToAuthor] = useState(
    editingStatement ? editingStatement.publishedToAuthor === true : false,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Keep edition & allowed channel synchronized when book changes
  useEffect(() => {
    if (!selectedBook || isEditing) return;
    if (!selectedBook.editions.some((e) => e.editionId === editionId)) {
      setEditionId(selectedBook.editions[0]?.editionId ?? '');
    }
    const validChannels = getAllowedChannelsForBook(selectedBook);
    if (!validChannels.includes(channel) && validChannels[0]) {
      setChannel(validChannels[0]);
    }
  }, [selectedBook, isEditing, editionId, channel]);

  const formatCaps = useMemo(() => {
    if (!selectedBook) return { allowPaperback: true, allowEbook: true };
    return getBookFormatCapabilities(selectedBook, channel);
  }, [selectedBook, channel]);

  // Zero out disabled format quantities automatically so math stays exact
  useEffect(() => {
    if (!formatCaps.allowPaperback) {
      setPbQty('0');
      setPbRate('0');
    }
    if (!formatCaps.allowEbook) {
      setEbQty('0');
      setEbRate('0');
    }
  }, [formatCaps.allowPaperback, formatCaps.allowEbook]);

  const effectivePbQty = formatCaps.allowPaperback ? Number(pbQty || 0) : 0;
  const effectiveEbQty = formatCaps.allowEbook ? Number(ebQty || 0) : 0;

  const calcPreview = useMemo(() => {
    try {
      return calculateCombinedRoyalty(
        effectivePbQty,
        formatCaps.allowPaperback ? parseRatePaise(pbRate) : 0,
        effectiveEbQty,
        formatCaps.allowEbook ? parseRatePaise(ebRate) : 0,
      );
    } catch {
      return null;
    }
  }, [effectivePbQty, pbRate, effectiveEbQty, ebRate, formatCaps.allowPaperback, formatCaps.allowEbook]);

  const selectedEdition =
    selectedBook?.editions.find((e) => e.editionId === editionId) ?? selectedBook?.editions[0];
  const period = `${year}-${month}`;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const cleanPbRate = formatCaps.allowPaperback ? parseRatePaise(pbRate) : 0;
      const cleanEbRate = formatCaps.allowEbook ? parseRatePaise(ebRate) : 0;

      if (isEditing && editingStatement) {
        const next = editRoyaltyStatement(
          state,
          editingStatement.id,
          {
            period,
            channel,
            reportRef,
            paperbackQty: effectivePbQty,
            paperbackRate: cleanPbRate,
            ebookQty: effectiveEbQty,
            ebookRate: cleanEbRate,
            royaltyRateLabel,
            notes,
            publishToAuthor,
            editReason,
            actor: defaultActor,
          },
          new Date().toISOString(),
        );
        await onSave(next, editingStatement.id);
        return;
      }

      if (!selectedBook) {
        throw Error('Select a registered live book first.');
      }
      const project = projects.find((p) => p.id === selectedBook.projectId);
      if (!project) {
        throw Error('Underlying published project record not found.');
      }

      const next = createDetailedRoyaltyStatement(
        state,
        project,
        {
          editionId: selectedEdition?.editionId,
          period,
          channel,
          reportRef: reportRef.trim() || `${CHANNEL_DISPLAY_NAMES[channel].toUpperCase()}-${period}`,
          paperbackQty: effectivePbQty,
          paperbackRate: cleanPbRate,
          ebookQty: effectiveEbQty,
          ebookRate: cleanEbRate,
          plan: selectedBook.planName,
          royaltyRateLabel,
          contractualRoyaltyTerms: selectedBook.contractualRoyaltyTerms,
          isbn: selectedEdition?.isbn,
          editionLabel: selectedEdition
            ? `${selectedEdition.format} · ${selectedEdition.language}`
            : undefined,
          status: 'Pending',
          notes,
          reviewed,
          publishToAuthor,
          actor: defaultActor,
        },
        new Date().toISOString(),
      );
      const created = next.statements.at(-1);
      await onSave(next, created?.id ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save royalty statement.');
    } finally {
      setSaving(false);
    }
  };

  if (registeredBooks.length === 0 && !isEditing) {
    return (
      <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-[var(--ds-text)]">
              No live books available yet
            </h3>
            <p className="mt-1 text-[13px] text-[var(--ds-text-muted)]">
              Books appear here automatically as soon as their publishing project is completed and marked Live.
            </p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} aria-label="Close">
            <X className="size-4" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-5 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--ds-border-subtle)] pb-4">
        <div>
          <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-[var(--ds-text)]">
            {isEditing ? `Edit Statement · ${editingStatement?.id}` : 'New Manual Royalty Statement'}
          </h3>
          <p className="mt-0.5 text-[12.5px] text-[var(--ds-text-muted)]">
            Enter verified monthly net sales manually. Royalty totals calculate automatically in exact paise.
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} aria-label="Close form">
          <X className="size-4" />
        </Button>
      </div>

      {/* Book & Edition Selection + Auto-Populated Metadata */}
      <div className="space-y-3">
        {!isEditing && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Registered live book"
              required
              value={projectId}
              onValueChange={(v) => {
                setProjectId(v);
                setReviewed(false);
                setError('');
              }}
              options={registeredBooks.map((b) => ({
                value: b.projectId,
                label: `${b.title} — ${b.authorName}`,
              }))}
            />
            <Select
              label="Edition"
              value={editionId}
              onValueChange={(v) => {
                setEditionId(v);
                setReviewed(false);
              }}
              options={
                selectedBook?.editions.map((ed) => ({
                  value: ed.editionId,
                  label: `${ed.format.charAt(0).toUpperCase() + ed.format.slice(1)} · ${ed.language}${ed.isbn !== 'Pending ISBN' ? ` · ISBN ${ed.isbn}` : ''}`,
                })) ?? []
              }
            />
          </div>
        )}

        {selectedBook && (
          <div className="grid grid-cols-2 gap-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-4 py-3 text-[12.5px] sm:grid-cols-4">
            <div>
              <span className="block text-[11px] text-[var(--ds-text-muted)]">Author</span>
              <strong className="font-semibold text-[var(--ds-text)]">
                {selectedBook.authorName}
              </strong>
              <span className="ml-1.5 text-[11px] text-[var(--ds-text-muted)]">
                {selectedBook.authorId}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[var(--ds-text-muted)]">ISBN &amp; Edition</span>
              <strong className="font-semibold tabular-nums text-[var(--ds-text)]">
                {selectedEdition?.isbn || 'Pending ISBN'}
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-[var(--ds-text-muted)]">Publishing Plan</span>
              <strong className="font-semibold text-[var(--ds-text)]">
                {selectedBook.planName}
              </strong>
            </div>
            <div>
              <span className="block text-[11px] text-[var(--ds-text-muted)]">
                Contractual Terms (Reference)
              </span>
              <strong className="font-semibold text-[#0A2A66]">
                {selectedBook.contractualRoyaltyTerms}
              </strong>
            </div>
          </div>
        )}
      </div>

      {/* Period & Compact Channel Picker */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Select
            label="Statement month"
            required
            value={month}
            onValueChange={(v) => {
              setMonth(v);
              setReviewed(false);
            }}
            options={MONTH_OPTIONS.map((m) => ({ value: m.value, label: m.label }))}
          />
          <Select
            label="Statement year"
            required
            value={year}
            onValueChange={(v) => {
              setYear(v);
              setReviewed(false);
            }}
            options={YEAR_OPTIONS.map((y) => ({ value: y, label: y }))}
          />
          <Select
            label="Royalty tier label"
            value={royaltyRateLabel}
            onValueChange={setRoyaltyRateLabel}
            options={ROYALTY_RATE_PRESETS.map((tier) => ({ value: tier, label: tier }))}
          />
        </div>

        <div>
          <span className="mb-2 block text-[12px] font-semibold text-[var(--ds-slate)]">
            Sales channel <span className="text-[#CE6C2F]">*</span>
          </span>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {channels.map((ch) => {
              const allowed = allowedChannels.includes(ch);
              const active = channel === ch;
              return (
                <button
                  key={ch}
                  type="button"
                  disabled={!allowed}
                  onClick={() => {
                    setChannel(ch);
                    setReviewed(false);
                    setError('');
                  }}
                  className={`flex min-h-[42px] items-center gap-2 rounded-[var(--radius-control)] border px-2.5 py-2 text-left text-[12px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] ${
                    active
                      ? 'border-[#0A2A66] bg-[#0A2A66]/6 text-[#0A2A66]'
                      : allowed
                        ? 'border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-text)] hover:bg-[var(--ds-surface-hover)]'
                        : 'cursor-not-allowed border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] text-[var(--ds-text-muted)] opacity-50'
                  }`}
                >
                  <ChannelBrandMark channel={ch} compact />
                  <span className="truncate">{CHANNEL_DISPLAY_NAMES[ch]}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Manual Sales Figures (Paperback & eBook) */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-1.5 text-[12px] text-[var(--ds-text-muted)]">
          <Info className="size-3.5 shrink-0 text-[#0A2A66]" aria-hidden="true" />
          <span>
            Enter the already-calculated net royalty per copy in ₹. Contractual percentage is shown for reference and is not applied a second time.
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            label="Paperback copies sold"
            type="number"
            min={0}
            max={1000000}
            step={1}
            disabled={!formatCaps.allowPaperback}
            value={pbQty}
            onChange={(e) => {
              setPbQty(e.target.value);
              setReviewed(false);
            }}
          />
          <Input
            label="Paperback net royalty / copy (₹)"
            inputMode="decimal"
            disabled={!formatCaps.allowPaperback}
            value={pbRate}
            onChange={(e) => {
              setPbRate(e.target.value);
              setReviewed(false);
            }}
            placeholder="0.00"
          />
          <Input
            label="eBook copies sold"
            type="number"
            min={0}
            max={1000000}
            step={1}
            disabled={!formatCaps.allowEbook}
            value={ebQty}
            onChange={(e) => {
              setEbQty(e.target.value);
              setReviewed(false);
            }}
          />
          <Input
            label="eBook net royalty / copy (₹)"
            inputMode="decimal"
            disabled={!formatCaps.allowEbook}
            value={ebRate}
            onChange={(e) => {
              setEbRate(e.target.value);
              setReviewed(false);
            }}
            placeholder="0.00"
          />
        </div>
      </div>

      {/* Live Automatic Calculation Readout */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-control-lg)] border border-[#0A2A66]/20 bg-[#0A2A66]/[0.03] px-4 py-3.5">
        <div>
          <div className="text-[11.5px] font-medium text-[var(--ds-text-muted)]">
            Calculated Total Royalty
          </div>
          <div className="mt-0.5 text-[22px] font-bold tabular-nums text-[#0A2A66]">
            {calcPreview === null ? '—' : money(calcPreview.totalAmount)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px] tabular-nums text-[var(--ds-slate)]">
          <span>
            Paperback:{' '}
            <strong className="text-[var(--ds-text)]">
              {calcPreview ? money(calcPreview.paperbackAmount) : '—'}
            </strong>
          </span>
          <span>
            eBook:{' '}
            <strong className="text-[var(--ds-text)]">
              {calcPreview ? money(calcPreview.ebookAmount) : '—'}
            </strong>
          </span>
          <span>
            Total copies:{' '}
            <strong className="text-[var(--ds-text)]">
              {calcPreview ? calcPreview.totalUnits : '—'}
            </strong>
          </span>
        </div>
      </div>

      {/* Report Reference, Notes & Correction Reason */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label="Report reference"
          required
          maxLength={120}
          value={reportRef}
          onChange={(e) => {
            setReportRef(e.target.value);
            setReviewed(false);
          }}
          placeholder={`e.g. ${CHANNEL_DISPLAY_NAMES[channel].toUpperCase().replace(/\s+/g, '-')}-${period}`}
        />
        <Input
          label="Notes (optional)"
          maxLength={500}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional statement note or channel report remark"
        />
      </div>

      {isEditing && (
        <Input
          label="Correction / audit reason"
          required
          maxLength={300}
          value={editReason}
          onChange={(e) => setEditReason(e.target.value)}
          placeholder="Explain what was updated (logged in statement audit history)"
        />
      )}

      {/* Explicit Review & Author Portal Publish Confirmation */}
      <div className="space-y-2.5 border-t border-[var(--ds-border-subtle)] pt-4">
        {!isEditing && (
          <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-[var(--ds-text)]">
            <input
              type="checkbox"
              className="size-4 accent-[#0A2A66]"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            <span>
              I have reviewed the manual sales quantities, net royalty rates, and reporting period.
            </span>
          </label>
        )}

        <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-[var(--ds-text)]">
          <input
            type="checkbox"
            className="size-4 accent-[#0A2A66]"
            checked={publishToAuthor}
            onChange={(e) => setPublishToAuthor(e.target.checked)}
          />
          <span>
            Share with the author now. Leave unchecked to save a private draft.
          </span>
        </label>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--ds-danger-text)]"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          type="submit"
          disabled={saving}
          variant="primary"
          leadingIcon={<Check className="size-4" />}
        >
          {isEditing
            ? 'Save statement correction'
            : publishToAuthor
              ? 'Save & publish statement'
              : 'Save internal draft'}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
