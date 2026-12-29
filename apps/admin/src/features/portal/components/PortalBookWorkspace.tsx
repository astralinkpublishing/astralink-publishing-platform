import { PublishingTracker } from '../../../../../main/src/components/publish/PublishingTracker';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  Globe,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  CircleDot,
  ExternalLink,
  FileSignature,
  FileText,
  MinusCircle,
} from 'lucide-react';
import { AstralIcon } from '@/components/icons';
import { authorMilestoneProgress } from '../../../../../main/src/lib/authorMilestoneProgress';
import { BOOK_WORKSPACE_SECTIONS, bookRecordsHref } from '../../../../../main/src/lib/bookWorkspaceSections';
import type { PublishingOperationsAdapter } from '../../../backend/publishingOperations';
import type { Author } from '../../authors/crmModel';
import {
  AUTHORITATIVE_PUBLISHING_PLANS,
  authorStartAgreement,
  getAuthoritativePlan,
} from '../../agreements/agreementModel';
import type { AgreementState, DemoAgreement } from '../../agreements/agreementModel';
import type { OpsState } from '../../books/distributionModel';
import { formatRupeesFromPaise, resolveApprovedCover } from '../../books/catalogueModel';
import {
  PLATFORM_DEFINITIONS,
  validatePlatformUrl,
} from '../../projects/bookProductionModel';
import type { BookProductionState } from '../../projects/bookProductionModel';
import {
  getPreviewBookProduction,
  subscribePreviewProduction,
} from '../../projects/bookProductionPreviewStore';
import { AuthorProjectProof, ProjectMilestones } from '../../projects/ConnectedProjectWorkflow';
import type { Project } from '../../projects/projectModel';
import { ConnectedSubmissionWorkspace } from '../../submissions/components/ConnectedSubmissions';
import AuthorAgreementCard from '../AuthorAgreementCard';
import AuthorBookProductionPanel from '../AuthorBookProductionPanel';
import type { AuthorProductionFocus } from '../AuthorBookProductionPanel';
import CanonicalAgreementReview from '../CanonicalAgreementReview';
import type {
  AuthorFriendlyMilestone,
  AuthorProofItem,
  ScopedAuthorPortalData,
} from '../authorPortalModel';
import {
  buildBookSixStageSummary,
  getBookSectionIconName,
} from '../authorAccountModel';
import type {
  BookWorkspaceSectionId,
} from '../authorAccountModel';
import PortalBookCover from './PortalBookCover';
import {
  Button,
  InlineFeedback,
  Section,
  SegmentedProgress,
  Select,
  Status,
} from '@/design-system';
import type { StatusTone } from '@/design-system';
import {
  Disclosure,
  DisclosureContent,
  DisclosureTrigger,
} from '@/components/ui/disclosure';
import { cn } from '@/lib/utils';

const nowIso = () => new Date().toISOString();

function proofStatusTone(state: AuthorProofItem['state']): StatusTone {
  if (state === 'approved_demo') return 'success';
  if (state === 'changes_requested') return 'warning';
  return 'info';
}

function MilestoneRow({ milestone }: { milestone: AuthorFriendlyMilestone }) {
  const [open, setOpen] = useState(
    milestone.status === 'current' || milestone.status === 'blocked',
  );

  const badgeTone: StatusTone =
    milestone.status === 'completed'
      ? 'success'
      : milestone.status === 'blocked'
        ? 'warning'
        : milestone.status === 'current'
          ? 'info'
          : 'neutral';

  const badgeLabel =
    milestone.status === 'completed'
      ? 'Done'
      : milestone.status === 'blocked'
        ? 'Action required'
        : milestone.status === 'current'
          ? 'In progress'
          : milestone.status === 'not_applicable'
            ? 'Not required'
            : 'Upcoming';

  return (
    <Disclosure
      open={open}
      onOpenChange={setOpen}
      className="rounded-[14px] border border-[var(--ds-border)] bg-[var(--ds-surface)]"
    >
      <DisclosureTrigger>
        <button
          type="button"
          className="flex min-h-[54px] w-full items-center justify-between gap-3 rounded-[14px] px-4 py-3 text-left transition-colors hover:bg-[var(--ds-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)]"
        >
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-[var(--ds-text)]">
              {milestone.title}
            </div>
            <div className="mt-0.5 text-[13px] text-[var(--ds-text-muted)]">
              {milestone.requiredCount > 0
                ? `${milestone.completedCount} of ${milestone.requiredCount} steps complete`
                : 'Optional stage'}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            <Status tone={badgeTone} label={badgeLabel} />
            <ChevronDown
              className={cn(
                'size-4 text-[var(--ds-text-muted)] transition-transform duration-[var(--motion-fast)]',
                open && 'rotate-180',
              )}
              aria-hidden="true"
            />
          </div>
        </button>
      </DisclosureTrigger>

      <DisclosureContent>
        <ul className="divide-y divide-[var(--ds-border-subtle)] border-t border-[var(--ds-border-subtle)] px-4 py-1">
          {milestone.steps.map((step) => (
            <li key={step.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="flex min-w-0 items-start gap-2.5">
                {step.status === 'completed' ? (
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-[var(--ds-success-text)]"
                    aria-hidden="true"
                  />
                ) : step.status === 'blocked' ? (
                  <AlertCircle
                    className="mt-0.5 size-4 shrink-0 text-[var(--ds-copper)]"
                    aria-hidden="true"
                  />
                ) : step.status === 'current' ? (
                  <CircleDot
                    className="mt-0.5 size-4 shrink-0 text-[var(--ds-navy)]"
                    aria-hidden="true"
                  />
                ) : step.status === 'not_applicable' ? (
                  <MinusCircle
                    className="mt-0.5 size-4 shrink-0 text-[var(--ds-text-muted)]"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle
                    className="mt-0.5 size-4 shrink-0 text-[var(--ds-border-strong)]"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0">
                  <div
                    className={cn(
                      'text-[14px] font-medium',
                      step.status === 'not_applicable'
                        ? 'text-[var(--ds-text-muted)] line-through'
                        : 'text-[var(--ds-text)]',
                    )}
                  >
                    {step.label}
                  </div>
                  {step.note && (
                    <div className="mt-0.5 text-[13px] text-[var(--ds-text-muted)]">
                      {step.note}
                    </div>
                  )}
                </div>
              </div>
              <span className="shrink-0 text-[12px] font-medium text-[var(--ds-text-muted)]">
                {step.statusLabel}
              </span>
            </li>
          ))}
        </ul>
      </DisclosureContent>
    </Disclosure>
  );
}

export default function PortalBookWorkspace({
  project,
  author,
  agreements,
  activeAgreement,
  ops,
  connected,
  isDemoMode,
  isAdminPreview,
  publishingApi,
  atNow,
  activeSection,
  onSectionChange,
  productionFocus,
  onProductionFocusChange,
  milestones,
  proofs,
  editions,
  files,
  downloadingId,
  onBackToBooks,
  onDashboard,
  onDownloadAgreementPdf,
  onConfirmAgreement,
  onSignAgreement,
  onOpenProfile,
  onOpenSupport,
  onRequestProofDecision,
  onRefresh,
  onProductionLoaded,
  onError,
  onNotice,
}: {
  project: Project;
  author: Author;
  agreements: AgreementState;
  activeAgreement: DemoAgreement | null;
  ops: OpsState;
  connected: boolean;
  isDemoMode: boolean;
  isAdminPreview: boolean;
  publishingApi?: PublishingOperationsAdapter;
  atNow: string;
  activeSection: BookWorkspaceSectionId;
  onSectionChange: (next: BookWorkspaceSectionId) => void;
  productionFocus: AuthorProductionFocus;
  onProductionFocusChange: (focus: AuthorProductionFocus) => void;
  milestones: AuthorFriendlyMilestone[];
  proofs: AuthorProofItem[];
  editions: ScopedAuthorPortalData['activeBookEditions'];
  files: ScopedAuthorPortalData['activeBookFiles'];
  downloadingId: string;
  onBackToBooks: () => void;
  onDashboard?: () => void;
  onDownloadAgreementPdf: (agreement: DemoAgreement) => Promise<void>;
  onConfirmAgreement: (nextAgreements: AgreementState, updated: DemoAgreement) => void;
  onSignAgreement: (nextAgreements: AgreementState, updated: DemoAgreement) => void;
  onOpenProfile?: () => void;
  onOpenSupport: () => void;
  onRequestProofDecision: (
    project: Project,
    proof: AuthorProofItem,
    decision: 'approved_demo' | 'changes_requested',
  ) => void;
  onRefresh?: () => void;
  onProductionLoaded?: (projectId: string, state: BookProductionState) => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}) {
  const isConnectedApi = Boolean(connected && publishingApi?.configured);
  const [loadedProduction, setProductionState] = useState<BookProductionState | null>(() =>
    isDemoMode ? getPreviewBookProduction(project, ops) : null,
  );
  const productionState = loadedProduction?.projectId === project.id ? loadedProduction : null;
  const [coverBlobUrl, setCoverBlobUrl] = useState<string | null>(null);
  const [startPlanId, setStartPlanId] = useState<'Infinity' | 'Elite'>(
    getAuthoritativePlan(project.plan.name).id,
  );

  // Sync production state from server (connected) or preview store (preview)
  useEffect(() => {
    if (!isConnectedApi || !publishingApi) {
      if (!isDemoMode) return;
      const update = () => {
        const next = getPreviewBookProduction(project, ops);
        setProductionState(next);
        onProductionLoaded?.(project.id, next);
      };
      update();
      return subscribePreviewProduction(update);
    }

    let cancelled = false;
    void publishingApi
      .getProduction(project.id)
      .then((res) => {
        if (cancelled || !res) return;
        setProductionState(res);
        onProductionLoaded?.(project.id, res);
      })
      .catch(() => {
        // Keep current state if production endpoint is unavailable
      });
    return () => {
      cancelled = true;
    };
  }, [isConnectedApi, isDemoMode, publishingApi, project, ops, onProductionLoaded]);

  // Resolve real cover blob when connected and an approved cover fileId exists
  useEffect(() => {
    if (!isConnectedApi || !publishingApi || !productionState) {
      setCoverBlobUrl(null);
      return;
    }
    const coverInfo = resolveApprovedCover(project, productionState);
    if (coverInfo.url) {
      setCoverBlobUrl(null);
      return;
    }
    const coverFileId =
      productionState.cover.approvedFileId ??
      (productionState.cover.selectedSlot
        ? productionState.cover.samples[productionState.cover.selectedSlot]?.fileId
        : null);
    if (!coverFileId) {
      setCoverBlobUrl(null);
      return;
    }

    let active = true;
    let createdUrl: string | null = null;
    void publishingApi
      .readApprovedFile(project.id, coverFileId)
      .then((blob) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setCoverBlobUrl(createdUrl);
      })
      .catch(() => {
        if (active) setCoverBlobUrl(null);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [isConnectedApi, publishingApi, project, productionState]);

  const resolvedCover = useMemo(() => {
    const info = resolveApprovedCover(project, productionState);
    return coverBlobUrl || info.url;
  }, [project, productionState, coverBlobUrl]);

  const ownedAgreements = useMemo(
    () => agreements.filter((a) => a.authorId === author.id),
    [agreements, author.id],
  );

  const progress = authorMilestoneProgress(!isDemoMode && Array.isArray(project.milestones) ? project.milestones : undefined);
  const sixStage = useMemo(
    () =>
      buildBookSixStageSummary({
        project,
        agreements: ownedAgreements,
        ops,
        demo: isDemoMode,
        productionState,
      }),
    [project, ownedAgreements, ops, isDemoMode, productionState],
  );

  const livePublicationLinks = useMemo(
    () =>
      PLATFORM_DEFINITIONS.map((def) => {
        const rec = productionState?.publishing.platformLinks[def.key];
        const url = rec?.url?.trim() ?? '';
        const valid = url ? validatePlatformUrl(def.key, url).valid : false;
        return {
          key: def.key,
          label: def.label,
          url: valid ? url : null,
          updatedAt: rec?.updatedAt ?? null,
        };
      }).filter((item) => item.url !== null),
    [productionState?.publishing.platformLinks],
  );

  const pendingProofCount =
    Math.max(proofs.filter((p) => p.canRespond).length, progress.review ? 1 : 0) +
    (productionState?.draftParts.filter((p) => p.status === 'awaiting_approval').length ?? 0) +
    (productionState?.cover.approvalStatus === 'awaiting_selection' ? 1 : 0);

  const sectionTabs: Array<{ id: BookWorkspaceSectionId; label: string; count?: number }> = BOOK_WORKSPACE_SECTIONS.map(section=>({
    id: section.id,
    label: section.label,
    count: section.id==='proofs' ? pendingProofCount || undefined : undefined,
  }));
  const showDetailedRecords = isConnectedApi && !isDemoMode && !isAdminPreview && import.meta.env.BASE_URL==='/author-portal/' && typeof window!=='undefined' && window.location.pathname==='/account/publishing/';

  function handleStageClick(stageId: string) {
    if (stageId === 'manuscript') {
      onSectionChange('files');
      return;
    }
    if (stageId === 'cover') {
      onProductionFocusChange('cover');
      onSectionChange('proofs');
      return;
    }
    if (stageId === 'draft' || stageId === 'final-approval') {
      onProductionFocusChange('draft');
      onSectionChange('proofs');
      return;
    }
    if (stageId === 'isbn') {
      onProductionFocusChange('isbn');
      onSectionChange('proofs');
      return;
    }
    if (stageId === 'publishing') {
      onSectionChange('links');
    }
  }

  return (
    <div className="space-y-6" data-testid="portal-book-workspace">
      {/* Back to My Books */}
      <div className="flex flex-wrap items-center gap-4">
        {onDashboard && <button type="button" className="min-h-11 text-sm font-medium" onClick={onDashboard}>← Back to Dashboard</button>}
        <button
          type="button"
          onClick={onBackToBooks}
          className="inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-medium text-[var(--ds-slate)] transition-colors hover:text-[var(--ds-navy)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)] rounded-[8px] pr-2"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>My Books</span>
        </button>
      </div>

      {/* Compact book identity; no additional dashboard card. */}
      <section className="min-w-0">
        <div className="flex items-center gap-4 sm:gap-5">
          <PortalBookCover
            title={project.title}
            authorName={author.penName || author.name}
            coverUrl={resolvedCover}
            size="sm"
            className="sm:!w-[86px]"
          />

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h1 className="break-words text-[22px] font-semibold tracking-[-0.02em] text-[var(--astral-navy)] sm:text-[26px]">
                  {project.title}
                </h1>
                <p className="text-[14px] text-[var(--astral-slate)]">
                  {author.penName || author.name}{project.plan.name && ' · '+project.plan.name+' Plan'}
                </p>
              </div>
            </div>
            <p className={cn('text-sm font-medium', sixStage.published ? 'text-[var(--ds-success-text)]' : 'text-[var(--ds-copper-shadow)]')}>{sixStage.published ? 'Published' : progress.summary || sixStage.currentStageLabel}</p>
          </div>
        </div>
      </section>
      {activeSection === 'progress' && <PublishingTracker current="project" plan={project.plan.name} published={sixStage.published} detail={sixStage.published ? 'Published' : progress.summary || sixStage.currentStageLabel} />}

      {/* Contextual Section Navigation */}
      <div
        role="tablist"
        aria-label="Book workspace sections"
        className="grid grid-cols-3 gap-1.5 border-b border-[var(--astral-ice)] pb-3 sm:grid-cols-5"
      >
        {sectionTabs.map((tab) => {
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSectionChange(tab.id)}
              className={cn(
                'relative flex min-h-[62px] min-w-0 flex-col items-center justify-center gap-1 rounded-[10px] px-1.5 py-2 text-center text-[12px] font-medium transition-colors duration-[var(--motion-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--astral-navy)]',
                active
                  ? 'bg-[var(--astral-plans-wash)] text-[var(--astral-navy)]'
                  : 'text-[var(--astral-slate)] hover:bg-white hover:text-[var(--astral-navy)]',
              )}
            >
              <span
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center',
                  active ? 'text-[var(--ds-navy)]' : 'text-[var(--ds-slate)]',
                )}
              >
                <AstralIcon name={getBookSectionIconName(tab.id)} size={20} decorative />
              </span>
              <span>{tab.label}</span>
              {tab.count ? (
                <span
                  className={cn(
                    'absolute right-1.5 top-1.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums bg-[var(--astral-copper)] text-white',
                  )}
                >
                  {tab.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {activeSection !== 'progress' && (
        <Button variant="ghost" onClick={() => onSectionChange('progress')}>← Back to progress</Button>
      )}
      {showDetailedRecords && <div className="flex justify-end"><a href={bookRecordsHref(project.id,activeSection)} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-[var(--ds-navy)] hover:underline">Detailed {activeSection==='progress'?'project':activeSection==='agreement'?'agreement and document':activeSection==='links'?'listing':activeSection==='files'?'file':'proof'} records <ExternalLink size={14} aria-hidden="true"/></a></div>}

      {/* SECTION 1: PUBLISHING PROGRESS */}
      {activeSection === 'progress' && (
        <div className="space-y-5" data-testid="book-section-progress">
          {!progress.review && !sixStage.published && (() => {
            const next = progress.rows.find(row => !row.done);
            const stage = next?.id === 'manuscript_review' ? 'manuscript'
              : next?.id === 'cover_design' ? 'cover'
              : next && ['interior_layout', 'author_proof', 'proofreading', 'editing'].includes(next.id) ? 'draft' : null;
            if (stage && next) return <Button variant="secondary" onClick={()=>handleStageClick(stage)}>View {next.title.toLowerCase()} →</Button>;
            if (progress.rows.length || sixStage.stageSummaries.some(item=>item.status==='attention')) return null;
            const active = sixStage.stageSummaries.find(item=>item.status==='active' || item.status==='waiting');
            return active ? <Button variant="secondary" onClick={()=>handleStageClick(active.id)}>{active.status === 'waiting' ? 'View' : 'Continue'} · {active.label} →</Button> : null;
          })()}
          {progress.rows.length ? <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ds-navy)]">Publishing progress</h2>
            <p className="text-sm">{progress.completed} of {progress.rows.length} milestones complete</p>
            {progress.review && <Button variant="primary" onClick={() => handleStageClick('final-approval')}>Review final proof</Button>}
            <ol className="divide-y divide-[var(--astral-ice)]">
              {progress.rows.map(row => <li key={row.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                <span>{row.title}</span><span className={row.review ? 'font-medium text-[var(--ds-copper-shadow)]' : 'text-[var(--astral-slate)]'}>{row.label}</span>
              </li>)}
            </ol>
          </section> : <>
          {sixStage.stageSummaries.some(st => st.status === 'attention') && (() => {
            const next = sixStage.stageSummaries.find(st => st.status === 'attention')!;
            return <section className="rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 space-y-2.5 sm:p-5">
              <h2 className="text-lg font-semibold text-[var(--ds-navy)]">{next.label}: your review is required</h2>
              <p className="text-sm leading-relaxed text-[var(--ds-slate)]">{next.detail}</p>
              <Button variant="primary" className="min-h-[44px] w-full sm:w-auto" onClick={() => handleStageClick(next.id)}>Review {next.id === 'cover' ? 'cover' : next.id === 'manuscript' ? 'manuscript' : 'details'}</Button>
            </section>;
          })()}
          <section className="space-y-4">
            <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--astral-navy)]">
              Publishing progress
            </h2>
            <ol className="divide-y divide-[var(--astral-ice)]">
              {sixStage.stageSummaries.map((st, idx) => {
                const seg = sixStage.stages[idx];
                const label =
                  st.status === 'done'
                    ? 'Completed'
                    : st.status === 'attention'
                      ? 'Action required'
                      : st.status === 'waiting'
                        ? 'Waiting'
                        : st.status === 'active'
                          ? 'In progress'
                          : 'Upcoming';
                return (
                  <li
                    key={st.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span className={cn('grid size-8 shrink-0 place-items-center', st.status === 'done' ? 'text-[var(--ds-success-text)]' : st.status === 'attention' || st.status === 'active' || st.status === 'waiting' ? 'text-[var(--ds-copper)]' : 'text-[var(--ds-border-strong)]')}>
                        {st.status === 'done' ? <CheckCircle2 size={20} aria-hidden="true" /> : st.status === 'attention' || st.status === 'active' || st.status === 'waiting' ? <Clock size={20} aria-hidden="true"/> : <Circle size={20} aria-hidden="true"/>}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[15px] font-semibold text-[var(--astral-midnight)]">
                          {st.id === 'draft' ? 'Interior formatting' : st.id === 'publishing' ? 'Publication' : seg?.label ?? st.label}
                        </div>
                        <div className="text-[13px] text-[var(--astral-slate)]">{label}</div>
                        {(st.status === 'attention' || st.status === 'active' || st.status === 'waiting') && <p className="mt-1 text-xs leading-relaxed text-[var(--ds-slate)]">{st.detail}</p>}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="min-h-[44px]"
                        onClick={() => handleStageClick(st.id)}
                      >
                        View
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>

          </>}
          {!progress.rows.length && ((publishingApi && project.workflowRevision) || milestones.length > 0) && (
            <details className="space-y-3 rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
              <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-[var(--ds-navy)]">Milestone checklist</summary>
              {publishingApi && project.workflowRevision
                ? <ProjectMilestones project={project} />
                : <div className="space-y-2">{milestones.map(milestone => <MilestoneRow key={milestone.id} milestone={milestone} />)}</div>}
            </details>
          )}
        </div>
      )}

      {/* SECTION 2: PROOFS & APPROVALS */}
      {activeSection === 'proofs' && (
        <div className="space-y-5" data-testid="book-section-proofs">
          <h2 className="text-xl font-semibold tracking-tight text-[var(--ds-navy)]">Proofs &amp; approvals</h2>
          <AuthorBookProductionPanel
            key={project.id}
            project={project}
            ops={ops}
            connected={connected}
            isAdminPreview={isAdminPreview}
            publishingApi={publishingApi}
            focusSection={productionFocus}
            includedAuthorCopies={activeAgreement?.snapshot?.terms?.authorCopiesIncluded ?? null}
            onChanged={onRefresh}
          />

          {publishingApi ? (
            <AuthorProjectProof
              key={`legacy-${project.id}`}
              api={publishingApi}
              project={project}
              onChange={onRefresh}
            />
          ) : proofs.length > 0 ? (
            <Section title="Proofs for approval">
              <div className="divide-y divide-[var(--ds-border-subtle)]">
                {proofs.map((proof) => (
                  <div
                    key={proof.versionId}
                    className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-[15px] text-[var(--ds-text)]">
                          {proof.kindLabel}
                        </strong>
                        <Status
                          tone={proofStatusTone(proof.state)}
                          label={proof.humanStateLabel}
                        />
                      </div>
                      <div className="text-[13px] text-[var(--ds-text-muted)]">
                        {proof.fileName} · {proof.editionLabel} · Version {proof.versionNumber}
                      </div>
                    </div>

                    {proof.canRespond && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="primary"
                          className="min-h-[46px]"
                          leadingIcon={<CheckCircle2 className="size-4" />}
                          onClick={() =>
                            onRequestProofDecision(project, proof, 'approved_demo')
                          }
                        >
                          Approve proof
                        </Button>
                        <Button
                          variant="secondary"
                          className="min-h-[46px]"
                          onClick={() =>
                            onRequestProofDecision(project, proof, 'changes_requested')
                          }
                        >
                          Request revisions
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Section>
          ) : null}
        </div>
      )}

      {/* SECTION 3: AGREEMENT */}
      {activeSection === 'agreement' && (
        <div data-testid="book-section-agreement">
          {connected && publishingApi?.configured && !activeAgreement ? (
            <CanonicalAgreementReview api={publishingApi} onOpenProfile={onOpenProfile} />
          ) : activeAgreement ? (
            <AuthorAgreementCard
              key={`${activeAgreement.id}:${activeAgreement.status}:${activeAgreement.snapshot.revision}`}
              project={project}
              agreement={activeAgreement}
              author={author}
              agreements={agreements}
              atNow={atNow}
              downloadingId={downloadingId}
              onDownloadPdf={onDownloadAgreementPdf}
              onConfirmAgreement={onConfirmAgreement}
              onSignAgreement={onSignAgreement}
              onOpenProfile={onOpenProfile}
              onError={onError}
              onNotice={onNotice}
            />
          ) : (
            <section className="rounded-[16px] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 space-y-4 max-w-xl">
              <h2 className="text-[18px] font-semibold text-[var(--ds-text)]">
                Publishing Agreement
              </h2>
              <Select
                label="Publishing plan"
                value={startPlanId}
                onValueChange={(v) => setStartPlanId(v as 'Infinity' | 'Elite')}
                options={AUTHORITATIVE_PUBLISHING_PLANS.map((plan) => ({
                  value: plan.id,
                  label: `${plan.planName} · ${plan.priceLabel} (${plan.includedAuthorCopies} copies)`,
                }))}
              />
              <Button
                variant="primary"
                className="min-h-[46px]"
                leadingIcon={<FileSignature className="size-4" />}
                onClick={() => {
                  onError('');
                  onNotice('');
                  try {
                    const selectedPlan = getAuthoritativePlan(startPlanId || project.plan.name);
                    const result = authorStartAgreement(
                      agreements,
                      project,
                      {
                        planId: selectedPlan.id,
                        authorName: author.name,
                        authorEmail: author.portalEmail,
                        authorPhone: author.whatsappNumber || author.mobileNumber,
                        bookTitle: project.title,
                      },
                      nowIso(),
                    );
                    onConfirmAgreement(result.state, result.agreement);
                    onNotice(`${selectedPlan.planName} agreement is ready for review.`);
                  } catch (err) {
                    onError(
                      err instanceof Error ? err.message : 'Unable to start publishing agreement.',
                    );
                  }
                }}
              >
                Start Publishing Agreement
              </Button>
            </section>
          )}
        </div>
      )}

      {/* SECTION 4: BOOK FILES */}
      {activeSection === 'files' && (
        <div className="space-y-5" data-testid="book-section-files">
          <h2 className="text-xl font-semibold tracking-tight text-[var(--ds-navy)]">Book files</h2>
          {publishingApi ? (
            <ConnectedSubmissionWorkspace
              key={project.id}
              api={publishingApi}
              projectId={project.id}
              kinds={['manuscript', 'profile_update', 'cover_brief', 'author_correction']}
              author
              manuscriptApproved={Boolean(
                project.finalManuscriptId ||
                  project.publishedDemo ||
                  (project.milestones as Record<string, { state?: string }> | undefined)?.manuscript_review?.state === 'approved',
              )}
              onReviewed={onRefresh}
            />
          ) : (
            <section className="rounded-[16px] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[18px] font-semibold text-[var(--ds-text)]">
                  Manuscript submission
                </h2>
                <Status tone="neutral" label="Coordinator upload" />
              </div>
              <p className="text-[15px] leading-[1.6] text-[var(--ds-slate)]">
                Share your manuscript file with your publishing coordinator in Support.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <Button
                  variant="primary"
                  className="min-h-[46px]"
                  onClick={onOpenSupport}
                >
                  Contact coordinator
                </Button>
              </div>
            </section>
          )}

          <section className="rounded-[16px] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 space-y-4">
            <h2 className="text-[18px] font-semibold text-[var(--ds-text)]">
              Formats &amp; ISBN
            </h2>
            {editions.length === 0 ? (
              <p className="text-[15px] text-[var(--ds-text-muted)]">
                Format and ISBN details appear once editions are configured.
              </p>
            ) : (
              <div className="divide-y divide-[var(--ds-border-subtle)]">
                {editions.map((ed, idx) => (
                  <div
                    key={`${ed.formatLabel}-${ed.language}-${idx}`}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 text-[15px]"
                  >
                    <strong className="font-semibold text-[var(--ds-text)]">
                      {ed.formatLabel} · {ed.language}
                    </strong>
                    <Status
                      tone={ed.isbnLabel === 'ISBN verified' ? 'success' : 'neutral'}
                      label={ed.isbnLabel}
                    />
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4 border-t border-[var(--ds-border-subtle)] pt-4 space-y-3">
            <h2 className="text-[18px] font-semibold text-[var(--ds-text)]">
              Book files
            </h2>
            {files.length === 0 ? (
              <p className="text-[15px] text-[var(--ds-text-muted)]">
                Manuscript and production files recorded for this book appear here.
              </p>
            ) : (
              <div className="divide-y divide-[var(--ds-border-subtle)]">
                {files.map((file, idx) => (
                  <div
                    key={`${file.name}-${file.versionNumber}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[15px]">
                        <FileText className="size-4 shrink-0 text-[var(--ds-slate)]" aria-hidden="true" />
                        <strong className="min-w-0 break-words font-semibold text-[var(--ds-text)]">
                          {file.name}
                        </strong>
                      </div>
                      <div className="pl-6 text-[13px] text-[var(--ds-text-muted)]">
                        {file.kindLabel} · Version {file.versionNumber} · {file.recordedDate}
                      </div>
                    </div>
                    {file.isFinalManuscript && <Status tone="success" label="Final manuscript" />}
                  </div>
                ))}
              </div>
            )}
            </div>
          </section>
        </div>
      )}

      {/* SECTION 5: PUBLICATION LINKS */}
      {activeSection === 'links' && (
        <div data-testid="book-section-links">
          <section className="rounded-[16px] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 space-y-4">
            <h2 className="text-[18px] font-semibold text-[var(--ds-text)]">
              Listings
            </h2>
            {livePublicationLinks.length === 0 ? (
              <div className="space-y-2 py-8 text-center"><Globe size={32} className="mx-auto text-[var(--ds-slate)]" aria-hidden="true"/><h3 className="font-semibold text-[var(--ds-navy)]">No store links yet</h3><p className="text-sm text-[var(--ds-text-muted)]">Verified store listings appear here after publication.</p></div>
            ) : (
              <div className="divide-y divide-[var(--ds-border-subtle)]">
                {livePublicationLinks.map((link) => (
                  <div
                    key={link.key}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <div className="text-[15px] font-semibold text-[var(--ds-text)]">
                        {link.label}
                      </div>
                    </div>
                    <a
                      href={link.url!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-4 text-[14px] font-semibold text-[var(--ds-navy)] transition-colors hover:bg-[var(--ds-surface-hover)]"
                    >
                      <span>Open listing</span>
                      <ExternalLink className="size-4" aria-hidden="true" />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
