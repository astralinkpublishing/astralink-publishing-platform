import { useEffect, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  Megaphone,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { AdminModuleStrip } from '../../components/AdminModuleHeader';
import type { CertificateMasterSettings } from '../certificates/certificateModel';
import { downloadPublishingCertificatePdf } from '../certificates/certificateRenderer';
import { formatInrPaise } from '../finance/financeModel';
import { downloadFinanceReportFile } from '../finance/financeBillingModel';
import type { PlanGstMode } from '../plans/planCatalogModel';
import {
  buildAnthologyManuscriptCompilation,
  computeChallengeFeeBreakdown,
  slugifyChallenge,
  toCoAuthorCertificateRecord,
} from './challengeModel';
import type {
  ChallengeLanguage,
  ChallengeLifecycleStatus,
  ChallengeParticipantEntry,
  ChallengeSubmissionState,
  WritingChallengeRecord,
} from './challengeModel';
import { Button, Dialog, EmptyState, Input, Select, Status } from '@/design-system';
import type { StatusTone } from '@/design-system';
import { cn } from '@/lib/utils';

export interface ChallengesWorkspaceProps {
  selectedSubTab: string;
  onSelectSubTab: (sub: '' | 'participants') => void;
  challenges: readonly WritingChallengeRecord[];
  entries: readonly ChallengeParticipantEntry[];
  certificateMasterSettings: CertificateMasterSettings;
  onSaveChallenge: (next: WritingChallengeRecord) => Promise<WritingChallengeRecord | void>;
  onAddOfflineEntry: (
    challengeId: string,
    input: {
      authorName: string;
      penName?: string;
      email?: string;
      phone: string;
      state?: string;
      shippingAddress?: string;
      amountPaidPaise: number;
      paymentReference: string;
    },
  ) => Promise<void>;
  onReviewEntry: (
    entryId: string,
    patch: {
      submissionState?: ChallengeSubmissionState;
      editorialNote?: string;
      courierName?: string;
      trackingNumber?: string;
      issueCertificate?: boolean;
    },
  ) => Promise<void>;
  onBulkIssueCertificates: (challengeId: string) => Promise<{ issuedCount: number } | void>;
}

function createBlankChallenge(): WritingChallengeRecord {
  const now = new Date().toISOString();
  return {
    id: `CHL-${Date.now().toString(36).toUpperCase()}`,
    slug: '',
    title: '',
    subtitle: '',
    theme: '',
    genre: 'Poetry & Short Stories',
    language: 'Bilingual',
    status: 'open',
    flyerImageUrl: '',
    showFlyerOnHomepage: false,
    entryFeePaise: 49900,
    gstMode: 'inclusive_18',
    includesPrintCopy: true,
    maxWordCount: 1200,
    submissionDeadline: '2027-03-15',
    expectedPublicationDate: 'April 2027',
    deliverables: [
      'Publication in official ISBN Paperback & eBook Anthology',
      '1 Complimentary Printed Anthology Copy delivered to your address',
      'QR-Verified Co-Author Certificate of Publication',
      'Printed Author Bio alongside your literary work',
    ],
    rulesAndGuidelines:
      'Original unpublished poem or short story within the word limit, accompanied by a short author bio.',
    anthologyIsbn: '',
    liveStoreUrl: '',
    participantsCount: 0,
    approvedCount: 0,
    createdAt: now,
    updatedAt: now,
  };
}

function readFlyerDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Select a JPG, PNG, or WebP flyer image.'));
      return;
    }
    if (file.size > 650_000) {
      reject(new Error('Flyer image must be under 650 KB for fast homepage loading.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Unable to read flyer image.'));
    reader.readAsDataURL(file);
  });
}

function submissionStatusTone(state: ChallengeSubmissionState): StatusTone {
  if (state === 'approved') return 'success';
  if (state === 'submitted') return 'info';
  if (state === 'revision_requested') return 'warning';
  if (state === 'rejected') return 'danger';
  return 'neutral';
}

export default function ChallengesWorkspace({
  selectedSubTab,
  onSelectSubTab,
  challenges,
  entries,
  certificateMasterSettings,
  onSaveChallenge,
  onAddOfflineEntry,
  onReviewEntry,
  onBulkIssueCertificates,
}: ChallengesWorkspaceProps) {
  const activeTab: 'setup' | 'participants' =
    selectedSubTab === 'participants' ? 'participants' : 'setup';

  const [editingId, setEditingId] = useState<string>(() => challenges[0]?.id ?? '__new__');
  const [isNew, setIsNew] = useState(() => challenges.length === 0);
  const [draft, setDraft] = useState<WritingChallengeRecord>(
    () => challenges[0] ?? createBlankChallenge(),
  );
  const [feeRupees, setFeeRupees] = useState(() =>
    String(Math.round((challenges[0]?.entryFeePaise ?? 49900) / 100)),
  );
  const [deliverablesText, setDeliverablesText] = useState(() =>
    (challenges[0]?.deliverables ?? []).join('\n'),
  );
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [activeChallengeFilter, setActiveChallengeFilter] = useState<string>(
    () => challenges[0]?.id ?? 'all',
  );
  const [subFilter, setSubFilter] = useState<'all' | ChallengeSubmissionState>('all');
  const [query, setQuery] = useState('');
  const [expandedEntryId, setExpandedEntryId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, string>>({});
  const [busyEntryId, setBusyEntryId] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

  const [offlineOpen, setOfflineOpen] = useState(false);
  const [offName, setOffName] = useState('');
  const [offPen, setOffPen] = useState('');
  const [offPhone, setOffPhone] = useState('');
  const [offEmail, setOffEmail] = useState('');
  const [offState, setOffState] = useState('Rajasthan');
  const [offAddr, setOffAddr] = useState('');
  const [offRupees, setOffRupees] = useState('499');
  const [offRef, setOffRef] = useState('');
  const [offSaving, setOffSaving] = useState(false);

  function loadIntoEditor(ch: WritingChallengeRecord, creatingNew = false) {
    setIsNew(creatingNew);
    setEditingId(creatingNew ? '__new__' : ch.id);
    setDraft(ch);
    setFeeRupees(String(Math.round((ch.entryFeePaise || 0) / 100)));
    setDeliverablesText((ch.deliverables ?? []).join('\n'));
    setError('');
  }

  useEffect(() => {
    if (!isNew && challenges.length > 0) {
      const hit = challenges.find((c) => c.id === editingId) ?? challenges[0];
      if (hit) loadIntoEditor(hit, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [challenges]);

  const liveFeePaise = Math.max(0, Math.round((Number(feeRupees) || 0) * 100));
  const liveFeeTax = useMemo(
    () => computeChallengeFeeBreakdown(liveFeePaise, draft.gstMode),
    [liveFeePaise, draft.gstMode],
  );

  const kpis = useMemo(() => {
    const openCount = challenges.filter((c) => c.status === 'open').length;
    const homepageFlyer = challenges.find((c) => c.showFlyerOnHomepage && c.status === 'open');
    const approvedTotal = entries.filter((e) => e.submissionState === 'approved').length;
    return {
      openCount,
      homepageTitle: homepageFlyer ? homepageFlyer.title : 'Off',
      totalEntries: entries.length,
      approvedTotal,
    };
  }, [challenges, entries]);

  const selectedChallengeObj = useMemo(
    () =>
      challenges.find((c) => c.id === activeChallengeFilter) ?? challenges[0] ?? null,
    [challenges, activeChallengeFilter],
  );

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((e) => {
        if (activeChallengeFilter !== 'all' && e.challengeId !== activeChallengeFilter) {
          return false;
        }
        if (subFilter !== 'all' && e.submissionState !== subFilter) return false;
        if (!q) return true;
        return `${e.authorName} ${e.penName} ${e.phone} ${e.email} ${e.writeupTitle} ${e.certificateId ?? ''}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.joinedAt.localeCompare(a.joinedAt));
  }, [entries, activeChallengeFilter, subFilter, query]);

  async function handleFlyerFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const dataUrl = await readFlyerDataUrl(file);
      setDraft((p) => ({ ...p, flyerImageUrl: dataUrl }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach flyer image.');
    }
  }

  async function handleSaveChallengeSubmit(e: FormEvent) {
    e.preventDefault();
    if (!draft.title.trim()) {
      setError('Enter the Writing Challenge title.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload: WritingChallengeRecord = {
        ...draft,
        title: draft.title.trim(),
        slug: slugifyChallenge(draft.slug || draft.title),
        subtitle: draft.subtitle.trim(),
        theme: draft.theme.trim() || 'Open Literary Theme',
        entryFeePaise: liveFeePaise,
        deliverables: deliverablesText
          .split('\n')
          .map((d) => d.trim())
          .filter(Boolean),
        updatedAt: new Date().toISOString(),
      };
      const saved = await onSaveChallenge(payload);
      const effective = saved || payload;
      setIsNew(false);
      setEditingId(effective.id);
      setActiveChallengeFilter(effective.id);
      setNotice(
        `Saved "${effective.title}"${effective.showFlyerOnHomepage ? ' · Homepage Flyer is active.' : '.'}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save challenge.');
    } finally {
      setSaving(false);
    }
  }

  function handleExportParticipantsSheet(format: 'excel' | 'csv') {
    const dateTag = new Date().toISOString().slice(0, 10);
    downloadFinanceReportFile({
      filenameBase: `astralink-challenge-participants-${dateTag}`,
      sheetName: 'Challenge Co-Authors',
      format,
      headers: [
        'Entry ID',
        'Challenge',
        'Author Name',
        'Pen Name',
        'Phone',
        'Email',
        'State',
        'Shipping Address',
        'Fee Paid (INR)',
        'Invoice No',
        'Payment Ref',
        'Write-up Title',
        'Word Count',
        'Review Status',
        'Certificate ID',
        'Courier Tracking',
      ],
      rows: filteredEntries.map((e) => [
        e.id,
        e.challengeTitle,
        e.authorName,
        e.penName,
        e.phone,
        e.email,
        e.state,
        e.shippingAddress,
        Number((e.amountPaidPaise / 100).toFixed(2)),
        e.invoiceNumber || '',
        e.paymentReference,
        e.writeupTitle,
        e.wordCount,
        e.submissionState.toUpperCase(),
        e.certificateId || '',
        e.trackingNumber || '',
      ]),
    });
  }

  function handleDownloadCompilationTxt() {
    if (!selectedChallengeObj) return;
    const scopedEntries = entries.filter((e) => e.challengeId === selectedChallengeObj.id);
    const content = buildAnthologyManuscriptCompilation(selectedChallengeObj, scopedEntries);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${selectedChallengeObj.slug || 'anthology'}-compiled-manuscript.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleOfflineParticipantSubmit(e: FormEvent) {
    e.preventDefault();
    const targetChallengeId =
      activeChallengeFilter !== 'all' ? activeChallengeFilter : challenges[0]?.id;
    if (!targetChallengeId || !offName.trim() || !offPhone.trim()) return;
    setOffSaving(true);
    setError('');
    try {
      await onAddOfflineEntry(targetChallengeId, {
        authorName: offName.trim(),
        penName: offPen.trim(),
        email: offEmail.trim(),
        phone: offPhone.trim(),
        state: offState.trim() || 'Rajasthan',
        shippingAddress: offAddr.trim(),
        amountPaidPaise: Math.max(0, Math.round((Number(offRupees) || 0) * 100)),
        paymentReference: offRef.trim() || 'OFFLINE-ENTRY',
      });
      setOfflineOpen(false);
      setOffName('');
      setOffPen('');
      setOffPhone('');
      setOffEmail('');
      setOffAddr('');
      setOffRef('');
      setNotice('Participant registered and invoice recorded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add participant.');
    } finally {
      setOffSaving(false);
    }
  }

  const cardClass =
    'overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]';

  return (
    <div className="space-y-5 pb-8">
      {/* 1. 4-KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#DCE4EF] bg-white px-4 py-4 shadow-xs">
          <div className="text-xs font-medium text-[#64748B]">Open Challenges</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
            {kpis.openCount}
          </div>
        </div>
        <div className="rounded-2xl border border-[#DCE4EF] bg-white px-4 py-4 shadow-xs">
          <div className="text-xs font-medium text-[#64748B]">Homepage Flyer Spotlight</div>
          <div className="mt-1 truncate text-sm font-bold text-[#0A2A66]">
            {kpis.homepageTitle}
          </div>
        </div>
        <div className="rounded-2xl border border-[#DCE4EF] bg-white px-4 py-4 shadow-xs">
          <div className="text-xs font-medium text-[#64748B]">Total Co-Authors Joined</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#0A2A66]">
            {kpis.totalEntries}
          </div>
        </div>
        <div className="rounded-2xl border border-[#DCE4EF] bg-white px-4 py-4 shadow-xs">
          <div className="text-xs font-medium text-[#64748B]">Selected Write-ups</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#166534]">
            {kpis.approvedTotal}
          </div>
        </div>
      </div>

      {/* 2. Uniform 2-Tab Pill Strip */}
      <AdminModuleStrip
        ariaLabel="Writing challenges workspace"
        tabs={[
          {
            id: 'setup',
            label: '1. Challenges & Flyer Setup',
            count: challenges.length,
            active: activeTab === 'setup',
            onSelect: () => onSelectSubTab(''),
          },
          {
            id: 'participants',
            label: '2. Participants & Compilation',
            count: entries.length,
            active: activeTab === 'participants',
            onSelect: () => onSelectSubTab('participants'),
          },
        ]}
        actions={
          activeTab === 'setup' ? (
            <Button
              type="button"
              size="sm"
              variant="primary"
              leadingIcon={<Plus className="size-4" />}
              onClick={() => loadIntoEditor(createBlankChallenge(), true)}
            >
              Create Challenge
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="primary"
              leadingIcon={<Plus className="size-4" />}
              onClick={() => {
                if (selectedChallengeObj) {
                  const tax = computeChallengeFeeBreakdown(
                    selectedChallengeObj.entryFeePaise,
                    selectedChallengeObj.gstMode,
                  );
                  setOffRupees(String(Math.round(tax.payableTotalPaise / 100)));
                }
                setOfflineOpen(true);
              }}
            >
              Add Offline Participant
            </Button>
          )
        }
      />

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-semibold text-[#991B1B]"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="flex items-center gap-1.5 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-4 py-3 text-xs font-semibold text-[#166534]"
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{notice}</span>
        </p>
      )}

      {/* ================================================================= */}
      {/* TAB 1: CHALLENGES & HOMEPAGE FLYER STUDIO                         */}
      {/* ================================================================= */}
      {activeTab === 'setup' && (
        <div className="space-y-5">
          {challenges.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {challenges.map((ch) => {
                const selected = !isNew && editingId === ch.id;
                const fee = computeChallengeFeeBreakdown(ch.entryFeePaise, ch.gstMode);
                const chEntriesCount = entries.filter((e) => e.challengeId === ch.id).length;
                return (
                  <div
                    key={ch.id}
                    className={cn(
                      'flex flex-col justify-between rounded-2xl border bg-white p-4 transition',
                      selected
                        ? 'border-2 border-[#0A2A66] shadow-md'
                        : 'border-[#DCE4EF] hover:border-[#0A2A66]/45',
                    )}
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <Status
                          tone={
                            ch.status === 'open'
                              ? 'success'
                              : ch.status === 'published'
                                ? 'info'
                                : 'neutral'
                          }
                          label={ch.status.replace(/_/g, ' ').toUpperCase()}
                        />
                        {ch.showFlyerOnHomepage && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF4EC] px-2.5 py-0.5 text-[11px] font-bold text-[#CE6C2F]">
                            <Megaphone className="size-3" /> Homepage Flyer
                          </span>
                        )}
                      </div>

                      <h3 className="font-bold text-[#0F172A]">{ch.title}</h3>
                      <p className="text-xs text-[#64748B]">
                        {ch.language} · {ch.genre} · Release: {ch.expectedPublicationDate}
                      </p>

                      <div className="text-sm font-bold text-[#0A2A66] tabular-nums">
                        {ch.entryFeePaise === 0
                          ? 'Free Entry'
                          : `${formatInrPaise(ch.entryFeePaise)} (${fee.priceSuffixLabel})`}
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-[#EEF2F6] pt-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveChallengeFilter(ch.id);
                          onSelectSubTab('participants');
                        }}
                        className="text-xs font-semibold text-[#0A2A66] hover:underline cursor-pointer"
                      >
                        {chEntriesCount} Co-Authors →
                      </button>

                      <Button
                        type="button"
                        size="sm"
                        variant={selected ? 'primary' : 'secondary'}
                        leadingIcon={<Pencil className="size-3.5" />}
                        onClick={() => loadIntoEditor(ch, false)}
                      >
                        {selected ? 'Editing' : 'Edit'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <form
              onSubmit={(e) => void handleSaveChallengeSubmit(e)}
              className={cn(cardClass, 'xl:col-span-7')}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                    <Sparkles className="size-4" />
                  </span>
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    {isNew ? 'Create Multi-Author Writing Challenge' : `Edit · ${draft.title}`}
                  </h2>
                </div>

                <label className="inline-flex items-center gap-2 rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-[#0A2A66] ring-1 ring-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.showFlyerOnHomepage}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, showFlyerOnHomepage: e.target.checked }))
                    }
                    className="size-4 accent-[#0A2A66]"
                  />
                  <span>Show Flyer on Homepage</span>
                </label>
              </div>

              <div className="space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-[#0F172A]">
                      Challenge Flyer / Poster Image
                    </div>
                    <div className="text-[11px] text-[#64748B]">
                      Displayed on Homepage Spotlight &amp; /writing-challenges (separate from Publish Now)
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {draft.flyerImageUrl && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        leadingIcon={<Trash2 className="size-3.5" />}
                        onClick={() => setDraft((p) => ({ ...p, flyerImageUrl: '' }))}
                      >
                        Remove
                      </Button>
                    )}
                    <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-xs font-semibold text-[#0A2A66] hover:bg-[#EEF3FB]">
                      <ImagePlus className="size-3.5" />
                      <span>{draft.flyerImageUrl ? 'Replace Flyer' : 'Upload Flyer'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => void handleFlyerFile(e)}
                      />
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <Input
                    label="Challenge / Anthology Book Title"
                    required
                    placeholder="e.g. Monsoon Verses 2027"
                    value={draft.title}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        title: e.target.value,
                        ...(isNew ? { slug: slugifyChallenge(e.target.value) } : {}),
                      }))
                    }
                  />
                  <Input
                    label="URL Slug"
                    placeholder="monsoon-verses-2027"
                    value={draft.slug}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, slug: slugifyChallenge(e.target.value) }))
                    }
                  />
                </div>

                <Input
                  label="Short Subtitle"
                  placeholder="One-line invitation shown on the challenge banner"
                  value={draft.subtitle}
                  onChange={(e) => setDraft((p) => ({ ...p, subtitle: e.target.value }))}
                />

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-4">
                  <Input
                    label="Theme"
                    placeholder="Open / Nature / Patriotism"
                    value={draft.theme}
                    onChange={(e) => setDraft((p) => ({ ...p, theme: e.target.value }))}
                  />
                  <Input
                    label="Genre"
                    placeholder="Poetry & Stories"
                    value={draft.genre}
                    onChange={(e) => setDraft((p) => ({ ...p, genre: e.target.value }))}
                  />
                  <Select
                    label="Language"
                    value={draft.language}
                    onValueChange={(v) =>
                      setDraft((p) => ({ ...p, language: v as ChallengeLanguage }))
                    }
                    options={[
                      { value: 'Bilingual', label: 'Hindi & English' },
                      { value: 'Hindi', label: 'Hindi Only' },
                      { value: 'English', label: 'English Only' },
                    ]}
                  />
                  <Select
                    label="Status"
                    value={draft.status}
                    onValueChange={(v) =>
                      setDraft((p) => ({ ...p, status: v as ChallengeLifecycleStatus }))
                    }
                    options={[
                      { value: 'draft', label: 'Draft (Hidden)' },
                      { value: 'open', label: 'Open for Entries' },
                      { value: 'review_in_progress', label: 'Editorial Compilation' },
                      { value: 'published', label: 'Book Published' },
                      { value: 'closed', label: 'Closed' },
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3.5 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-3.5 sm:grid-cols-4">
                  <Input
                    label="Entry Fee (₹ · 0 = Free)"
                    type="number"
                    min={0}
                    value={feeRupees}
                    onChange={(e) => setFeeRupees(e.target.value)}
                  />
                  <Select
                    label="GST Mode"
                    value={draft.gstMode}
                    onValueChange={(v) => setDraft((p) => ({ ...p, gstMode: v as PlanGstMode }))}
                    options={[
                      { value: 'inclusive_18', label: 'Incl. 18% GST' },
                      { value: 'exclusive_18', label: '+ 18% GST' },
                      { value: 'non_gst', label: 'Non-GST' },
                    ]}
                  />
                  <Input
                    label="Submission Deadline"
                    type="date"
                    required
                    value={draft.submissionDeadline}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, submissionDeadline: e.target.value }))
                    }
                  />
                  <Input
                    label="Expected Book Release"
                    required
                    placeholder="e.g. March 2027"
                    value={draft.expectedPublicationDate}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, expectedPublicationDate: e.target.value }))
                    }
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
                    <input
                      type="checkbox"
                      checked={draft.includesPrintCopy}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, includesPrintCopy: e.target.checked }))
                      }
                      className="size-4 accent-[#0A2A66]"
                    />
                    <span>Includes Complimentary Printed Book Copy (Collects shipping address)</span>
                  </label>

                  <div className="w-40">
                    <Input
                      label="Max Words"
                      type="number"
                      min={50}
                      value={String(draft.maxWordCount)}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          maxWordCount: Math.max(50, Number(e.target.value) || 1000),
                        }))
                      }
                    />
                  </div>
                </div>

                <label className="block space-y-1.5 text-xs font-semibold text-[#334155]">
                  <span>What Co-Authors Receive — Deliverables (One item per line)</span>
                  <textarea
                    rows={4}
                    value={deliverablesText}
                    onChange={(e) => setDeliverablesText(e.target.value)}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs font-normal leading-relaxed text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5 text-xs font-semibold text-[#334155]">
                  <span>Writing Guidelines</span>
                  <textarea
                    rows={2}
                    value={draft.rulesAndGuidelines}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, rulesAndGuidelines: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs font-normal leading-relaxed text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <Input
                    label="Anthology ISBN (Fill when allotted)"
                    placeholder="978-93-..."
                    value={draft.anthologyIsbn ?? ''}
                    onChange={(e) => setDraft((p) => ({ ...p, anthologyIsbn: e.target.value }))}
                  />
                  <Input
                    label="Published Book Store URL (Fill when live)"
                    placeholder="https://store.sterling.in/..."
                    value={draft.liveStoreUrl ?? ''}
                    onChange={(e) => setDraft((p) => ({ ...p, liveStoreUrl: e.target.value }))}
                  />
                </div>

                <div className="flex justify-end border-t border-[#EEF2F6] pt-3">
                  <Button type="submit" variant="primary" loading={saving}>
                    {isNew ? 'Publish Writing Challenge' : 'Save Challenge Changes'}
                  </Button>
                </div>
              </div>
            </form>

            <div className="xl:col-span-5">
              <section className={cardClass}>
                <div className="flex items-center justify-between border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
                    <Eye className="size-4 text-[#0A2A66]" />
                    <span>Homepage Flyer Spotlight Preview</span>
                  </div>
                  <Status
                    tone={draft.showFlyerOnHomepage ? 'success' : 'neutral'}
                    label={draft.showFlyerOnHomepage ? 'Visible on Home' : 'Page Only'}
                  />
                </div>

                <div className="p-5">
                  <div className="overflow-hidden rounded-2xl border border-[#0A2A66]/20 bg-gradient-to-br from-[#071D49] via-[#0A2A66] to-[#133880] text-white shadow-lg">
                    {draft.flyerImageUrl ? (
                      <img
                        src={draft.flyerImageUrl}
                        alt={draft.title || 'Challenge Flyer'}
                        className="max-h-64 w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-36 flex-col items-center justify-center bg-white/10 px-4 text-center">
                        <Sparkles className="size-6 text-[#FBBF24]" />
                        <span className="mt-1.5 text-xs text-white/80">
                          Upload a Flyer Poster to showcase visual artwork here
                        </span>
                      </div>
                    )}

                    <div className="space-y-3.5 p-5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider">
                        <span className="rounded-full bg-[#CE6C2F] px-2.5 py-0.5 text-white">
                          Writing Challenge
                        </span>
                        <span className="rounded-full bg-white/15 px-2.5 py-0.5">
                          {draft.language}
                        </span>
                      </div>

                      <div>
                        <h3 className="text-lg font-extrabold leading-snug">
                          {draft.title || 'Challenge Title'}
                        </h3>
                        {draft.subtitle && (
                          <p className="mt-1 text-xs text-white/75">{draft.subtitle}</p>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-xl bg-white/10 p-3 text-xs">
                        <div>
                          <div className="text-[10.5px] text-white/65">Last Date to Submit</div>
                          <div className="font-bold">{draft.submissionDeadline || 'TBA'}</div>
                        </div>
                        <div>
                          <div className="text-[10.5px] text-white/65">Expected Book Release</div>
                          <div className="font-bold text-[#FDE68A]">
                            {draft.expectedPublicationDate || 'TBA'}
                          </div>
                        </div>
                      </div>

                      <ul className="space-y-1.5 text-xs text-white/90">
                        {deliverablesText
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean)
                          .slice(0, 4)
                          .map((item) => (
                            <li key={item} className="flex items-start gap-2">
                              <Check className="mt-0.5 size-3.5 shrink-0 text-[#4ADE80]" />
                              <span>{item}</span>
                            </li>
                          ))}
                      </ul>

                      <div className="flex items-center justify-between border-t border-white/15 pt-3">
                        <div>
                          <div className="text-[11px] text-white/70">Participation Fee</div>
                          <div className="text-lg font-extrabold tabular-nums">
                            {liveFeePaise === 0
                              ? 'Free'
                              : formatInrPaise(liveFeeTax.payableTotalPaise)}
                          </div>
                        </div>
                        <span className="rounded-xl bg-white px-4 py-2 text-xs font-extrabold text-[#0A2A66]">
                          Participate →
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: PARTICIPANTS, EDITORIAL REVIEW & COMPILATION               */}
      {/* ================================================================= */}
      {activeTab === 'participants' && (
        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                <Users className="size-4" />
              </span>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Co-Author Submissions &amp; Anthology Compilation
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedChallengeObj && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    leadingIcon={<FileText className="size-3.5" />}
                    onClick={handleDownloadCompilationTxt}
                  >
                    Compile Manuscript (.txt)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={bulkBusy}
                    leadingIcon={<Award className="size-3.5" />}
                    onClick={async () => {
                      setBulkBusy(true);
                      setError('');
                      try {
                        const res = await onBulkIssueCertificates(selectedChallengeObj.id);
                        setNotice(
                          `Issued QR-verified Co-Author Certificates (${res?.issuedCount ?? 'all approved'}).`,
                        );
                      } catch (err) {
                        setError(
                          err instanceof Error ? err.message : 'Unable to bulk-issue certificates.',
                        );
                      } finally {
                        setBulkBusy(false);
                      }
                    }}
                  >
                    Bulk Issue QR Certificates
                  </Button>
                </>
              )}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<FileSpreadsheet className="size-3.5" />}
                onClick={() => handleExportParticipantsSheet('excel')}
              >
                Excel (.xlsx)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<Download className="size-3.5" />}
                onClick={() => handleExportParticipantsSheet('csv')}
              >
                CSV
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3">
            <div className="w-60">
              <Select
                aria-label="Filter by challenge"
                value={activeChallengeFilter}
                onValueChange={setActiveChallengeFilter}
                options={[
                  { value: 'all', label: 'All Challenges' },
                  ...challenges.map((c) => ({ value: c.id, label: c.title })),
                ]}
              />
            </div>

            <div className="min-w-[200px] flex-1">
              <Input
                aria-label="Search co-authors"
                placeholder="Search author, pen name, write-up title, phone…"
                leadingIcon={<Search className="size-3.5" />}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <div className="w-44">
              <Select
                aria-label="Filter submission state"
                value={subFilter}
                onValueChange={(v) => setSubFilter(v as 'all' | ChallengeSubmissionState)}
                options={[
                  { value: 'all', label: 'All States' },
                  { value: 'submitted', label: 'Submitted (Needs Review)' },
                  { value: 'approved', label: 'Approved for Book' },
                  { value: 'revision_requested', label: 'Revision Requested' },
                  { value: 'awaiting_submission', label: 'Awaiting Write-up' },
                ]}
              />
            </div>
          </div>

          {filteredEntries.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={<Users className="size-4" />}
                title="No co-author entries match this view"
              />
            </div>
          ) : (
            <ul className="divide-y divide-[#EEF2F6]">
              {filteredEntries.map((entry) => {
                const expanded = expandedEntryId === entry.id;
                const chObj =
                  challenges.find((c) => c.id === entry.challengeId) ?? selectedChallengeObj;
                const noteVal = noteDrafts[entry.id] ?? entry.editorialNote ?? '';
                const trackVal = trackingDrafts[entry.id] ?? entry.trackingNumber ?? '';

                return (
                  <li key={entry.id} className="px-5 py-4 hover:bg-[#FAFBFD]">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-sm font-bold text-[#0F172A]">
                            {entry.authorName}
                          </strong>
                          {entry.penName && (
                            <span className="text-xs text-[#64748B]">
                              (Pen: {entry.penName})
                            </span>
                          )}
                          <Status
                            tone={submissionStatusTone(entry.submissionState)}
                            label={entry.submissionState.replace(/_/g, ' ').toUpperCase()}
                          />
                          {entry.certificateId && (
                            <span className="rounded-full bg-[#EEF3FB] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#0A2A66]">
                              {entry.certificateId}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#64748B]">
                          <span className="font-medium text-[#334155]">
                            {entry.writeupTitle || 'Write-up not submitted yet'}
                          </span>
                          {entry.wordCount > 0 && <span>· {entry.wordCount} words</span>}
                          <span>
                            · Paid {formatInrPaise(entry.amountPaidPaise)}
                            {entry.invoiceNumber ? ` (${entry.invoiceNumber})` : ''}
                          </span>
                          {entry.phone && <span>· {entry.phone}</span>}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {entry.writeupBody && entry.submissionState !== 'approved' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            loading={busyEntryId === entry.id}
                            onClick={async () => {
                              setBusyEntryId(entry.id);
                              try {
                                await onReviewEntry(entry.id, { submissionState: 'approved' });
                              } finally {
                                setBusyEntryId('');
                              }
                            }}
                          >
                            Approve
                          </Button>
                        )}

                        {entry.certificateId && chObj && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            leadingIcon={<Award className="size-3.5" />}
                            onClick={() => {
                              const certRec = toCoAuthorCertificateRecord({
                                challenge: chObj,
                                entry,
                              });
                              void downloadPublishingCertificatePdf(
                                certRec,
                                certificateMasterSettings,
                              );
                            }}
                          >
                            Certificate PDF
                          </Button>
                        )}

                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          trailingIcon={
                            <ChevronDown
                              className={cn('size-3.5 transition', expanded && 'rotate-180')}
                            />
                          }
                          onClick={() => setExpandedEntryId(expanded ? null : entry.id)}
                        >
                          {expanded ? 'Hide' : 'Read & Manage'}
                        </Button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="mt-4 space-y-3.5 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-4 text-xs">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <span className="font-bold text-[#475569]">Shipping Address: </span>
                            <span className="text-[#0F172A]">
                              {entry.shippingAddress || 'Not required / Not provided'} ({entry.state})
                            </span>
                          </div>
                          <div>
                            <span className="font-bold text-[#475569]">Email &amp; Ref: </span>
                            <span className="text-[#0F172A]">
                              {entry.email || '—'} · {entry.paymentReference}
                            </span>
                          </div>
                        </div>

                        {entry.authorShortBio && (
                          <div className="rounded-lg border border-[#E2E8F0] bg-white p-3">
                            <div className="font-bold text-[#0A2A66]">Printed Author Bio</div>
                            <p className="mt-1 text-[#334155]">{entry.authorShortBio}</p>
                          </div>
                        )}

                        <div className="rounded-lg border border-[#E2E8F0] bg-white p-3.5">
                          <div className="font-bold text-[#0F172A]">
                            {entry.writeupTitle || 'No Write-up Submitted Yet'}
                          </div>
                          <p className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap leading-relaxed text-[#1E293B]">
                            {entry.writeupBody || 'Awaiting participant submission.'}
                          </p>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <Input
                            label="Editorial Note (Shown to Co-Author)"
                            value={noteVal}
                            onChange={(e) =>
                              setNoteDrafts((p) => ({ ...p, [entry.id]: e.target.value }))
                            }
                            placeholder="Optional feedback or revision note"
                          />
                          <Input
                            label="Book Copy Courier Tracking (Optional)"
                            value={trackVal}
                            onChange={(e) =>
                              setTrackingDrafts((p) => ({ ...p, [entry.id]: e.target.value }))
                            }
                            placeholder="e.g. Delhivery AWB 12983712"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={busyEntryId === entry.id}
                            onClick={async () => {
                              setBusyEntryId(entry.id);
                              try {
                                await onReviewEntry(entry.id, {
                                  submissionState: 'revision_requested',
                                  editorialNote: noteVal,
                                  trackingNumber: trackVal,
                                });
                              } finally {
                                setBusyEntryId('');
                              }
                            }}
                          >
                            Request Minor Edit
                          </Button>

                          {!entry.certificateId && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              loading={busyEntryId === entry.id}
                              leadingIcon={<Award className="size-3.5" />}
                              onClick={async () => {
                                setBusyEntryId(entry.id);
                                try {
                                  await onReviewEntry(entry.id, {
                                    submissionState: 'approved',
                                    editorialNote: noteVal,
                                    trackingNumber: trackVal,
                                    issueCertificate: true,
                                  });
                                } finally {
                                  setBusyEntryId('');
                                }
                              }}
                            >
                              Approve &amp; Issue QR Certificate
                            </Button>
                          )}

                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            loading={busyEntryId === entry.id}
                            onClick={async () => {
                              setBusyEntryId(entry.id);
                              try {
                                await onReviewEntry(entry.id, {
                                  editorialNote: noteVal,
                                  trackingNumber: trackVal,
                                });
                                setNotice('Saved participant notes & tracking.');
                              } finally {
                                setBusyEntryId('');
                              }
                            }}
                          >
                            Save Updates
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <Dialog
        open={offlineOpen}
        onOpenChange={setOfflineOpen}
        title="Register Offline Challenge Participant"
        maxWidth="sm"
      >
        <form onSubmit={(e) => void handleOfflineParticipantSubmit(e)} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Author Name"
              required
              value={offName}
              onChange={(e) => setOffName(e.target.value)}
            />
            <Input
              label="Pen Name (Optional)"
              value={offPen}
              onChange={(e) => setOffPen(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Mobile / WhatsApp"
              required
              value={offPhone}
              onChange={(e) => setOffPhone(e.target.value)}
            />
            <Input
              label="Email (For Portal Login)"
              type="email"
              value={offEmail}
              onChange={(e) => setOffEmail(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="State"
              value={offState}
              onChange={(e) => setOffState(e.target.value)}
            />
            <Input
              label="Fee Paid (₹)"
              type="number"
              min={0}
              value={offRupees}
              onChange={(e) => setOffRupees(e.target.value)}
            />
          </div>
          <Input
            label="Shipping Address"
            value={offAddr}
            onChange={(e) => setOffAddr(e.target.value)}
          />
          <Input
            label="UTR / Payment Reference"
            required
            value={offRef}
            onChange={(e) => setOffRef(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOfflineOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={offSaving}>
              Register Participant
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
