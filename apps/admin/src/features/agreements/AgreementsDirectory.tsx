import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Archive, Download, FileSignature, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { AgreementSetupView } from './AgreementPreferences';
import {
  AUTHORITATIVE_PUBLISHING_PLANS,
  DEFAULT_AGREEMENT_SETTINGS,
  addAgreement,
  classifyAgreementFolder,
  currentAgreement,
  getAuthoritativePlan,
} from './agreementModel';
import type {
  AgreementFolder,
  AgreementState,
  DemoAgreement,
  PublisherAgreementSettings,
} from './agreementModel';
import AgreementWorkspace from './AgreementWorkspace';
import type { Author } from '../authors/crmModel';
import type { Project, ProjectState } from '../projects/projectModel';
import type { CommercialState } from '../commercial/types';
import PublishingRequestsPanel from '../commercial/components/PublishingRequestsPanel';
import {
  Button,
  Dialog,
  EmptyState,
  Input,
  Section,
  Select,
  Status,
} from '@/design-system';
import type { StatusTone } from '@/design-system';
import { cn } from '@/lib/utils';

type Props = {
  state: AgreementState;
  projects: ProjectState;
  authors: Author[];
  agreementSettings?: PublisherAgreementSettings;
  onSaveAgreementSettings?: (next: PublisherAgreementSettings) => void | Promise<void>;
  onChange: (next: AgreementState) => void;
  commercial?: CommercialState;
  previewMode?: boolean;
  onCommercialChange?: (next: CommercialState) => void;
  getBearerToken?: () => Promise<string | null>;
  defaultActor?: string;
  selected: string;
  navigate: (id: string) => void;
};

type PrimaryFolder = 'requests' | 'in_progress' | 'completed';

const FOLDER_SLUGS = new Set([
  '',
  'requests',
  'in-progress',
  'completed',
  'setup',
  // Backward-compatible legacy slugs
  'needs-attention',
  'executed',
  'publishing-requests',
  'templates',
  'renewals-amendments',
]);

function resolveFolderFromSlug(slug: string): PrimaryFolder {
  if (slug === 'in-progress' || slug === 'needs-attention' || slug === 'renewals-amendments') {
    return 'in_progress';
  }
  if (slug === 'completed' || slug === 'executed') {
    return 'completed';
  }
  return 'requests';
}

function statusTone(a?: DemoAgreement): StatusTone {
  if (!a) return 'neutral';
  if (a.status === 'signed_and_executed') return 'success';
  if (a.status === 'approved_by_admin') return 'info';
  if (a.status === 'submitted_by_author') return 'warning';
  if (a.status === 'cancelled') return 'danger';
  return 'neutral';
}

function friendlyStatus(a?: DemoAgreement): string {
  if (!a) return 'New request';
  if (a.status === 'signed_and_executed') return 'Executed';
  if (a.status === 'approved_by_admin') return 'Publisher signed · Awaiting author';
  if (a.status === 'submitted_by_author') return 'Awaiting publisher review';
  if (a.status === 'cancelled') return 'Archived';
  return 'Draft';
}

export default function AgreementsDirectory({
  state,
  projects,
  authors,
  agreementSettings = DEFAULT_AGREEMENT_SETTINGS,
  onSaveAgreementSettings,
  onChange,
  commercial,
  previewMode = false,
  onCommercialChange,
  getBearerToken,
  defaultActor,
  selected,
  navigate,
}: Props) {
  const connectedMode = !previewMode && Boolean(commercial && onCommercialChange);

  const [query, setQuery] = useState('');
  const [showArchive, setShowArchive] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createProjectId, setCreateProjectId] = useState('');
  const [createPlanId, setCreatePlanId] = useState<'Infinity' | 'Elite'>('Infinity');
  const [createError, setCreateError] = useState('');
  const [downloadingId, setDownloadingId] = useState('');

  const authorMap = useMemo(
    () => new Map(authors.map((a) => [a.id, a])),
    [authors],
  );
  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const activeFolder: PrimaryFolder = resolveFolderFromSlug(selected);

  type DirectoryRow = {
    key: string;
    targetId: string;
    folder: AgreementFolder;
    bookTitle: string;
    authorName: string;
    planName: string;
    priceLabel: string;
    revisionLabel: string;
    statusLabel: string;
    tone: StatusTone;
    updatedAt: string;
    commentCount: number;
    agreement?: DemoAgreement;
    project?: Project;
  };

  const rows = useMemo<DirectoryRow[]>(() => {
    const result: DirectoryRow[] = [];
    const projectIdsWithCurrent = new Set<string>();

    for (const a of state) {
      const proj = projectMap.get(a.projectId);
      const author = authorMap.get(a.authorId);
      const planSpec = getAuthoritativePlan(a.snapshot.plan);
      const folder = classifyAgreementFolder(a);
      if (a.status !== 'cancelled') {
        projectIdsWithCurrent.add(a.projectId);
      }
      const comments =
        (a.planCustomizationThread?.length ?? 0) + (a.agreementCustomizationThread?.length ?? 0);
      result.push({
        key: a.id,
        targetId: a.id,
        folder,
        bookTitle: a.snapshot.title || proj?.title || a.projectId,
        authorName: author?.name || a.authorDetails?.fullName || a.authorId,
        planName: a.snapshot.plan,
        priceLabel:
          a.planPrice ||
          (typeof a.agreedTotalInr === 'number'
            ? `₹${Math.round(a.agreedTotalInr).toLocaleString('en-IN')}`
            : planSpec.priceLabel),
        revisionLabel: `Rev ${a.snapshot.revision}`,
        statusLabel: friendlyStatus(a),
        tone: statusTone(a),
        updatedAt: a.execution?.authorSignedAt || a.snapshot.capturedAt,
        commentCount: comments,
        agreement: a,
        project: proj,
      });
    }

    // Projects awaiting initial agreement creation belong in Requests
    for (const proj of projects) {
      if (projectIdsWithCurrent.has(proj.id)) continue;
      if (proj.state === 'archived' || proj.publishedDemo) continue;
      const author = authorMap.get(proj.authorId);
      const planSpec = getAuthoritativePlan(proj.plan.name);
      result.push({
        key: `proj-${proj.id}`,
        targetId: proj.id,
        folder: 'requests',
        bookTitle: proj.title,
        authorName: author?.name || proj.authorId,
        planName: planSpec.planName,
        priceLabel: planSpec.priceLabel,
        revisionLabel: 'New',
        statusLabel: 'Awaiting agreement draft',
        tone: 'warning',
        updatedAt: '',
        commentCount: 0,
        project: proj,
      });
    }

    return result.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }, [state, projects, projectMap, authorMap]);

  const counts = useMemo(
    () => ({
      requests: rows.filter((r) => r.folder === 'requests').length,
      in_progress: rows.filter((r) => r.folder === 'in_progress').length,
      completed: rows.filter((r) => r.folder === 'completed').length,
      archived: rows.filter((r) => r.folder === 'archived').length,
    }),
    [rows],
  );

  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      const folderMatch = showArchive
        ? row.folder === 'archived'
        : row.folder === activeFolder;
      if (!folderMatch) return false;
      if (!q) return true;
      return `${row.bookTitle} ${row.authorName} ${row.planName} ${row.key}`
        .toLowerCase()
        .includes(q);
    });
  }, [rows, showArchive, activeFolder, query]);

  const eligibleProjectsForCreate = useMemo(
    () => projects.filter((p) => !currentAgreement(state, p.id) && p.state === 'active'),
    [projects, state],
  );

  // Connected production backend renders ConnectedPublishingRequestsView via PublishingRequestsPanel
  if (connectedMode && commercial && onCommercialChange) {
    return (
      <PublishingRequestsPanel
        folder={selected}
        commercial={commercial}
        onCommercialChange={onCommercialChange}
        agreementSettings={agreementSettings}
        onSaveAgreementSettings={onSaveAgreementSettings}
        previewMode={false}
        getBearerToken={getBearerToken}
        defaultActor={defaultActor}
      />
    );
  }

  if (selected === 'setup' && onSaveAgreementSettings) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DCE4EF] bg-[#F1F5F9] p-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { slug: '', label: '1. Requests' },
              { slug: 'in-progress', label: '2. In Progress' },
              { slug: 'completed', label: '3. Completed' },
            ] as const).map((f) => (
              <button
                key={f.label}
                type="button"
                onClick={() => navigate(f.slug)}
                className="inline-flex min-h-10 items-center rounded-xl px-4 py-2 text-sm font-semibold text-[#334155] hover:bg-white cursor-pointer"
              >
                {f.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#0A2A66] px-4 py-2 text-sm font-semibold text-white shadow-sm"
          >
            <SlidersHorizontal className="size-4" />
            <span>Agreement Setup</span>
          </button>
        </div>
        <AgreementSetupView
          settings={agreementSettings}
          preview={previewMode}
          save={onSaveAgreementSettings}
        />
      </div>
    );
  }

  // Check if a specific agreement or project record is open -> dedicated full-width Agreement Studio
  const isFolderRoute = FOLDER_SLUGS.has(selected);
  const openAgreement = !isFolderRoute
    ? state.find((item) => item.id === selected || item.projectId === selected)
    : undefined;
  const openProject: Project | undefined = !isFolderRoute
    ? (openAgreement ? projectMap.get(openAgreement.projectId) : projectMap.get(selected))
    : undefined;

  if (!isFolderRoute && openProject) {
    const author = authorMap.get(openProject.authorId);
    return (
      <AgreementWorkspace
        key={openAgreement?.id ?? openProject.id}
        project={openProject}
        agreement={openAgreement}
        authorName={author?.name}
        authorEmail={author?.portalEmail}
        authorPhone={author?.whatsappNumber || author?.mobileNumber}
        agreementSettings={agreementSettings}
        onSaveAgreementSettings={onSaveAgreementSettings}
        state={state}
        onChange={onChange}
        onBack={() => navigate('')}
        previewMode={previewMode}
      />
    );
  }

  function handleCreateAgreement(e: FormEvent) {
    e.preventDefault();
    setCreateError('');
    const targetProject = eligibleProjectsForCreate.find((p) => p.id === createProjectId);
    if (!targetProject) {
      setCreateError('Select a book project without an active agreement.');
      return;
    }
    try {
      const plan = getAuthoritativePlan(createPlanId);
      const author = authorMap.get(targetProject.authorId);
      const created = addAgreement(
        state,
        { ...targetProject, plan: { ...targetProject.plan, name: plan.planName } },
        plan.packageConditions,
        new Date().toISOString(),
        {
          terms: {
            templateName: `${plan.planName} Publishing Agreement`,
            royaltyPrintPct: plan.royaltyPrintPct,
            royaltyEbookPct: plan.royaltyEbookPct,
            authorCopiesIncluded: plan.includedAuthorCopies,
            rightsType: 'non_exclusive',
            territory: 'Worldwide (Print & Digital)',
            termYears: 5,
            deliverables: [...plan.deliverables],
            specialClauses:
              'Author retains 100% copyright of the work. Royalty statements are published monthly based on net sales proceeds settled by distribution partners.',
          },
          authorEmail: author?.portalEmail,
          termsSections: agreementSettings.defaultTermsSections.map((c) => ({ ...c })),
          planPrice: plan.priceLabel,
          royaltyRateLabel: `${plan.royaltyPrintPct}% Net Profit`,
          paymentScheduleNote: '50% on agreement execution · 50% prior to final print release',
        },
      );
      const newest = created[created.length - 1];
      const enriched = created.map((item) =>
        item.id === newest.id
          ? {
              ...item,
              agreedTotalInr: plan.basePriceInr,
              includedServices: [...plan.includedServices],
              publishingTimeline: plan.publishingTimeline,
              packageConditions: plan.packageConditions,
              signatureOrder: 'publisher_first' as const,
              defaultTermsVersionApplied: agreementSettings.defaultTermsVersion ?? 1,
              planCustomizationThread: [],
              agreementCustomizationThread: [],
            }
          : item,
      );
      onChange(enriched);
      setCreateOpen(false);
      setCreateProjectId('');
      navigate(newest.id);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create agreement.');
    }
  }

  async function handleQuickPdf(row: DirectoryRow) {
    if (!row.agreement || !row.project) return;
    setDownloadingId(row.agreement.id);
    try {
      const { downloadAgreementPdf } = await import('./agreementPdf');
      await downloadAgreementPdf(row.agreement, row.project, row.authorName, agreementSettings);
    } finally {
      setDownloadingId('');
    }
  }

  const folders: { id: PrimaryFolder; slug: string; label: string; count: number }[] = [
    { id: 'requests', slug: '', label: 'Requests', count: counts.requests },
    { id: 'in_progress', slug: 'in-progress', label: 'In Progress', count: counts.in_progress },
    { id: 'completed', slug: 'completed', label: 'Completed', count: counts.completed },
  ];

  return (
    <div className="space-y-4">
      <Section
        title="Agreements"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {onSaveAgreementSettings && (
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<SlidersHorizontal className="size-4" />}
                onClick={() => navigate('setup')}
              >
                Agreement Setup
              </Button>
            )}
            <Button
              size="sm"
              variant="primary"
              leadingIcon={<Plus className="size-4" />}
              disabled={eligibleProjectsForCreate.length === 0}
              onClick={() => {
                setCreateProjectId(eligibleProjectsForCreate[0]?.id ?? '');
                setCreatePlanId(
                  getAuthoritativePlan(eligibleProjectsForCreate[0]?.plan.name).id,
                );
                setCreateError('');
                setCreateOpen(true);
              }}
            >
              Create Agreement
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {/* THREE INTERNAL FOLDERS + ARCHIVE FILTER */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ds-border-subtle)]">
            <nav aria-label="Agreement folders" className="flex flex-wrap gap-x-6 gap-y-2">
              {folders.map((folder) => {
                const isActive = !showArchive && activeFolder === folder.id;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      setShowArchive(false);
                      navigate(folder.slug);
                    }}
                    className={cn(
                      'inline-flex items-center gap-2 border-b-2 pb-2.5 text-[13px] transition-colors',
                      isActive
                        ? 'border-[var(--ds-navy)] font-semibold text-[var(--ds-text)]'
                        : 'border-transparent text-[var(--ds-text-muted)] hover:text-[var(--ds-text)]',
                    )}
                  >
                    <span>{folder.label}</span>
                    <span className="text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                      {folder.count}
                    </span>
                  </button>
                );
              })}
            </nav>

            <button
              type="button"
              aria-pressed={showArchive}
              onClick={() => setShowArchive((v) => !v)}
              className={cn(
                'mb-2 inline-flex items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 py-1 text-[12px] font-medium transition-colors',
                showArchive
                  ? 'border-[var(--ds-navy)] bg-[var(--ds-navy-soft)] text-[var(--ds-navy)]'
                  : 'border-[var(--ds-border)] text-[var(--ds-text-muted)] hover:bg-[var(--ds-surface-hover)] hover:text-[var(--ds-text)]',
              )}
            >
              <Archive className="size-3.5" aria-hidden="true" />
              <span>Archive</span>
              <span className="tabular-nums">({counts.archived})</span>
            </button>
          </div>

          <Input
            aria-label="Search agreements"
            placeholder="Search by book title, author, or plan…"
            leadingIcon={<Search className="size-4" />}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          {visibleRows.length === 0 ? (
            <EmptyState
              icon={<FileSignature className="size-4" />}
              title={
                showArchive
                  ? 'No archived agreements'
                  : activeFolder === 'requests'
                    ? 'No agreement requests'
                    : activeFolder === 'in_progress'
                      ? 'No agreements in progress'
                      : 'No completed agreements yet'
              }
              description={
                showArchive
                  ? 'Cancelled, rejected, and historical records appear here.'
                  : 'Select a different folder or create a new agreement.'
              }
            />
          ) : (
            <div className="divide-y divide-[var(--ds-border-subtle)]">
              {visibleRows.map((row) => (
                <div
                  key={row.key}
                  className="flex flex-wrap items-center justify-between gap-3 py-3.5 transition-colors hover:bg-[var(--ds-surface-subtle)]/60 -mx-2 px-2 rounded-[var(--radius-control)]"
                >
                  <button
                    type="button"
                    onClick={() => navigate(row.targetId)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-semibold text-[var(--ds-text)]">
                        {row.bookTitle}
                      </span>
                      <Status tone={row.tone} label={row.statusLabel} />
                    </div>
                    <div className="mt-0.5 text-[12px] text-[var(--ds-text-muted)] tabular-nums">
                      {row.authorName} · {row.planName} ({row.priceLabel}) · {row.revisionLabel}
                      {row.commentCount > 0
                        ? ` · ${row.commentCount} comment${row.commentCount === 1 ? '' : 's'}`
                        : ''}
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-2">
                    {row.agreement && row.project && row.agreement.status === 'signed_and_executed' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={downloadingId === row.agreement.id}
                        leadingIcon={<Download className="size-3.5" />}
                        onClick={() => void handleQuickPdf(row)}
                      >
                        PDF
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate(row.targetId)}
                    >
                      Open
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Section>

      {/* CREATE AGREEMENT DIALOG */}
      <Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Create Agreement"
        maxWidth="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!createProjectId}
              onClick={handleCreateAgreement}
            >
              Prepare Agreement
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateAgreement} className="space-y-4">
          {createError && (
            <p role="alert" className="text-[12px] text-[var(--ds-danger-text)]">
              {createError}
            </p>
          )}
          <Select
            label="Book project"
            value={createProjectId}
            onValueChange={(id) => {
              setCreateProjectId(id);
              const proj = eligibleProjectsForCreate.find((p) => p.id === id);
              if (proj) setCreatePlanId(getAuthoritativePlan(proj.plan.name).id);
            }}
            options={eligibleProjectsForCreate.map((p) => {
              const author = authorMap.get(p.authorId);
              return {
                value: p.id,
                label: `${p.title} · ${author?.name ?? p.authorId}`,
              };
            })}
          />
          <Select
            label="Publishing plan"
            value={createPlanId}
            onValueChange={(v) => setCreatePlanId(v as 'Infinity' | 'Elite')}
            options={AUTHORITATIVE_PUBLISHING_PLANS.map((plan) => ({
              value: plan.id,
              label: `${plan.planName} · ${plan.priceLabel} (${plan.includedAuthorCopies} copies)`,
            }))}
          />
        </form>
      </Dialog>
    </div>
  );
}
