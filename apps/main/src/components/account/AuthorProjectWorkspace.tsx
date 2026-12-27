import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  FolderOpen,
  Globe,
  FileSignature,
  LayoutDashboard,
  Lock,
  Palette,
  RefreshCw,
} from 'lucide-react';
import type { PublishingPlan } from '../../data/publishingData';
import { AstralinkBusyIcon, AstralinkLoader } from '../common/AstralinkLoader';
import {
  TAB_REQUIRED_DETAIL_GROUPS,
  createEmptyProjectDetails,
  deriveProjectStageSummary,
  downloadProjectApprovedFile,
  downloadSignedAgreementPdf,
  evaluateProjectModules,
  isEbookOnlyPlan,
  loadWorkspaceDetailGroups,
  planIncludesIsbn,
  type ProjectWorkspaceDetails,
  type WorkspaceAgreement,
  type WorkspaceDetailGroup,
  type WorkspaceModuleAccess,
  type WorkspacePendingAction,
  type WorkspaceProject,
  type WorkspaceRoyaltyStatement,
  type WorkspaceTabId,
} from '../../features/account/authorProjectWorkspaceClient';
import { BOOK_WORKSPACE_SECTIONS, sectionForModule, sectionModules, chooseSectionModule, defaultModuleForSection, type BookSectionId } from '../../lib/bookWorkspaceSections';
import {
  CoverDesignPanel,
  EditingFormattingPanel,
  ManuscriptPanel,
} from './AuthorWorkspaceEditorialModules';
import {
  BookProductionPanel,
  DistributionPanel,
  DocumentsPanel,
  RoyaltiesPanel,
} from './AuthorWorkspaceProductionModules';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

function formatInrFromPaise(paise: number): string {
  return inrFormatter.format(paise / 100);
}

const SECTION_ICONS: Record<BookSectionId, typeof LayoutDashboard> = {
  progress: LayoutDashboard,
  proofs: Palette,
  agreement: FileSignature,
  files: FolderOpen,
  links: Globe,
};

export interface AuthorProjectWorkspaceProps {
  user: User;
  apiOrigin: string | null;
  portalUrl: string;
  bookTitle: string;
  plan?: PublishingPlan;
  planName: string;
  agreementId?: string;
  project: WorkspaceProject | null;
  agreement?: WorkspaceAgreement | null;
  royalties: WorkspaceRoyaltyStatement[];
  workspaceActions: WorkspacePendingAction[];
  balance?: {
    projectId: string | null;
    agreedTotalPaise: number;
    paidPaise: number | null;
    outstandingPaise: number | null;
    paymentMode?: string;
    isInternalTestRecord?: boolean;
  };
  isInternalTestRecord?: boolean;
  defaultExpanded?: boolean;
  initialSection?: BookSectionId;
  onRefreshWorkspace?: () => void;
}

export function AuthorProjectWorkspace({
  user,
  apiOrigin,
  bookTitle,
  plan,
  planName,
  agreementId,
  project,
  agreement = null,
  royalties,
  workspaceActions,
  balance,
  isInternalTestRecord: propIsTest = false,
  defaultExpanded = false,
  initialSection = 'progress',
  onRefreshWorkspace,
}: AuthorProjectWorkspaceProps) {
  const idPrefix = useId();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [activeTab, setActiveTab] = useState<WorkspaceTabId>(()=>defaultModuleForSection(initialSection));
  const [details, setDetails] = useState<ProjectWorkspaceDetails>(() => createEmptyProjectDetails());
  const [loadedGroups, setLoadedGroups] = useState<Record<WorkspaceDetailGroup, boolean>>({
    production: false,
    submissions: false,
    files: false,
    commercial: false,
    documents: false,
  });
  const [loadingGroups, setLoadingGroups] = useState<Record<WorkspaceDetailGroup, boolean>>({
    production: false,
    submissions: false,
    files: false,
    commercial: false,
    documents: false,
  });
  const [busyDownloadId, setBusyDownloadId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const tabRefs = useRef<Partial<Record<BookSectionId, HTMLButtonElement | null>>>({});

  const isInternalTestRecord = Boolean(
    propIsTest ||
      project?.isInternalTestRecord ||
      balance?.isInternalTestRecord ||
      balance?.paymentMode === 'zero_due_test',
  );

  const lastRead = useRef<Partial<Record<WorkspaceDetailGroup, number>>>({});
  const scope = useRef<AbortController | null>(null);
  // Reset detail caches if project or agreement identity changes
  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    lastRead.current = {};
    setLoadingGroups({production:false,submissions:false,files:false,commercial:false,documents:false});
    setDetails(createEmptyProjectDetails());
    setLoadedGroups({
      production: false,
      submissions: false,
      files: false,
      commercial: false,
      documents: false,
    });
    setNotice(null);
    return () => controller.abort();
  }, [project?.id, agreementId, user.uid, apiOrigin]);

  const fetchGroups = useCallback(
    async (groups: readonly WorkspaceDetailGroup[]) => {
      if (!apiOrigin || (!project?.id && !agreementId) || groups.length === 0) return;
      const toFetch = [...groups];
      if (toFetch.length === 0) return;

      const signal = scope.current?.signal;
      for (const group of toFetch) lastRead.current[group] = performance.now();
      setLoadingGroups((prev) => {
        const next = { ...prev };
        for (const g of toFetch) next[g] = true;
        return next;
      });
      try {
        const token = await user.getIdToken();
        if (signal?.aborted) return;
        const patch = await loadWorkspaceDetailGroups({
          signal,
          apiOrigin,
          token,
          projectId: project?.id ?? null,
          agreementId: agreementId ?? null,
          groups: toFetch,
          includeGstInvoices: !isInternalTestRecord,
        });
        if (signal?.aborted) return;
        setDetails((prev) => ({ ...prev, ...patch }));
        setLoadedGroups((prev) => {
          const next = { ...prev };
          for (const g of toFetch) next[g] = true;
          return next;
        });
      } catch {
        if (signal?.aborted) return;
        setNotice({tone:'error',message:'Unable to load this book. Refresh to retry.'});
        setLoadedGroups(prev => ({...prev,...Object.fromEntries(toFetch.map(group=>[group,true]))}));
        setDetails(prev => ({...prev,
          ...(toFetch.includes('submissions') ? {submissionsError:true} : {}),
          ...(toFetch.includes('production') ? {productionError:true,production:null} : {}),
        }));
      } finally {
        if (!signal?.aborted) {
          for (const group of toFetch) lastRead.current[group] = performance.now();
        }
        if (!signal?.aborted) setLoadingGroups((prev) => {
          const next = { ...prev };
          for (const g of toFetch) next[g] = false;
          return next;
        });
      }
    },
    [apiOrigin, project?.id, agreementId, user, isInternalTestRecord],
  );

  // Revalidate only the open section on return. No timer or background polling.
  useEffect(() => {
    if (!expanded || !apiOrigin) return;
    const refreshVisible = () => {
      if (document.visibilityState === 'hidden') return;
      const now = performance.now();
      const stale = TAB_REQUIRED_DETAIL_GROUPS[activeTab].filter(group => {
        const previous = lastRead.current[group];
        return !loadingGroups[group] && (previous === undefined || now - previous >= 30_000);
      });
      if (stale.length) void fetchGroups(stale);
    };
    refreshVisible();
    window.addEventListener('focus', refreshVisible);
    window.addEventListener('online', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.removeEventListener('focus', refreshVisible);
      window.removeEventListener('online', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [expanded, activeTab, apiOrigin, fetchGroups, loadingGroups]);

  const projectRoyalties = useMemo(() => {
    if (!project) return [];
    return royalties.filter((r) => r.projectId === project.id && r.publishedToAuthor === true &&
      (!r.authorId || r.authorId === project.authorId));
  }, [royalties, project]);

  const modules = useMemo<WorkspaceModuleAccess[]>(
    () =>
      evaluateProjectModules({
        activated: true,
        hasConnectedProject: Boolean(project),
        plan,
        planName,
        project,
        details,
        workspaceActions,
      }),
    [project, plan, planName, details, workspaceActions],
  );

  const stageSummary = useMemo(
    () =>
      deriveProjectStageSummary({
        project,
        details,
        workspaceActions,
        outstandingPaise: balance?.outstandingPaise,
      }),
    [project, details, workspaceActions, balance?.outstandingPaise],
  );

  const ebookOnly = useMemo(
    () => isEbookOnlyPlan(plan, planName, project, details.signedTerms),
    [plan, planName, project, details.signedTerms],
  );

  const includesIsbn = useMemo(
    () => planIncludesIsbn(plan, planName) || isInternalTestRecord,
    [plan, planName, isInternalTestRecord],
  );

  const activeSection = sectionForModule(activeTab);
  const currentSectionModules = sectionModules(activeSection, modules);
  const currentModule = modules.find((m) => m.id === activeTab) ?? modules[0];
  const activeTabLoading = TAB_REQUIRED_DETAIL_GROUPS[activeTab].some(
    (group) => loadingGroups[group] && !loadedGroups[group],
  );
  const anyGroupRefreshing = Object.values(loadingGroups).some(Boolean);

  const notify = useCallback((tone: 'success' | 'error', message: string) => {
    setNotice({ tone, message });
  }, []);

  const handleRefreshGroups = useCallback(
    async (groups: readonly WorkspaceDetailGroup[]) => {
      await fetchGroups(groups);
      if (groups.includes('submissions') || groups.includes('production')) onRefreshWorkspace?.();
    },
    [fetchGroups, onRefreshWorkspace],
  );

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') {
      return;
    }
    event.preventDefault();
    const total = BOOK_WORKSPACE_SECTIONS.length;
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? total - 1
          : event.key === 'ArrowRight'
            ? (currentIndex + 1) % total
            : (currentIndex - 1 + total) % total;
    const nextSection = BOOK_WORKSPACE_SECTIONS[nextIndex];
    if (nextSection) {
      setActiveTab(chooseSectionModule(nextSection.id, modules));
      tabRefs.current[nextSection.id]?.focus();
    }
  };

  const handleDownloadFile = async (fileId: string, fallbackName: string) => {
    if (!apiOrigin || !project) return;
    setBusyDownloadId(fileId);
    setNotice(null);
    try {
      const token = await user.getIdToken();
      await downloadProjectApprovedFile(apiOrigin, token, project.id, fileId, fallbackName);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to download file right now.');
    } finally {
      setBusyDownloadId(null);
    }
  };

  const handleDownloadAgreementPdf = async () => {
    if (!apiOrigin || !agreementId || !details.agreementPdfRevision) return;
    const key = `agreement:${agreementId}`;
    setBusyDownloadId(key);
    setNotice(null);
    try {
      const token = await user.getIdToken();
      await downloadSignedAgreementPdf(apiOrigin, token, agreementId, details.agreementPdfRevision);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to download agreement PDF.');
    } finally {
      setBusyDownloadId(null);
    }
  };

  const openModule = (tab: WorkspaceTabId) => {
    setExpanded(true);
    setActiveTab(tab);
  };

  return (
    <div
      className="mt-4 border-t border-astral-ice pt-4"
      aria-label={`Author workspace for ${bookTitle}`}
    >
      {/* Compact Workspace Summary Bar + Expand/Collapse Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold uppercase tracking-[0.14em] text-astral-slate">
              Publishing records
            </span>
            <span className="text-astral-ice" aria-hidden="true">·</span>
            <span className="font-semibold text-astral-navy">{stageSummary.currentStageLabel}</span>
            {stageSummary.pendingTaskCount > 0 && (
              <>
                <span className="text-astral-ice" aria-hidden="true">·</span>
                <span className="font-semibold text-astral-copper-ink tabular-nums">
                  {stageSummary.pendingTaskCount}{' '}
                  {stageSummary.pendingTaskCount === 1 ? 'action needed' : 'actions needed'}
                </span>
              </>
            )}
            {isInternalTestRecord && (
              <>
                <span className="text-astral-ice" aria-hidden="true">·</span>
                <span className="font-medium text-astral-slate">{project?.plan?.source === 'razorpay_test' ? 'Razorpay test workspace' : 'Internal Test Plan (₹0)'}</span>
              </>
            )}
          </div>
          <p className="text-sm text-astral-slate">{stageSummary.nextActionLabel}</p>
        </div>

        <div className="flex items-center gap-2">
          {stageSummary.actionRequired && !expanded && (
            <button
              type="button"
              onClick={() => openModule(stageSummary.nextActionTab)}
              className="inline-flex min-h-9 items-center rounded-lg bg-astral-navy px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-astral-matte-navy"
            >
              Review now
            </button>
          )}
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={`${idPrefix}-panel`}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-astral-ice bg-white px-3 py-1.5 text-xs font-semibold text-astral-navy transition hover:bg-astral-mist focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-astral-navy"
          >
            <span>{expanded ? 'Collapse workspace' : 'Open project workspace'}</span>
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={`transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>

      {/* Expanded Compact Landscape Workspace */}
      {expanded && (
        <div id={`${idPrefix}-panel`} className="mt-4 space-y-4">
          {/* Shared book navigation. Existing modules are available within their section. */}
          <div className="flex items-start gap-2 border-b border-astral-ice pb-3">
            <div role="tablist" aria-label={`Book sections for ${bookTitle}`} className="grid min-w-0 flex-1 grid-cols-3 gap-1 sm:grid-cols-5">
              {BOOK_WORKSPACE_SECTIONS.map((section, idx) => {
                const Icon = SECTION_ICONS[section.id];
                const isSelected = activeSection === section.id;
                const items = sectionModules(section.id, modules);
                const isLocked = items.every(mod => mod.availability !== 'enabled');
                const pendingCount = items.reduce((sum,mod)=>sum+(mod.availability==='enabled'?mod.pendingCount:0),0);
                return (
                  <button key={section.id} ref={el=>{tabRefs.current[section.id]=el;}} role="tab" type="button"
                    id={`${idPrefix}-tab-${section.id}`} aria-selected={isSelected} aria-controls={`${idPrefix}-tabpanel-${section.id}`}
                    tabIndex={isSelected?0:-1} onClick={()=>{if(!isSelected)setActiveTab(chooseSectionModule(section.id,modules));}}
                    onKeyDown={event=>handleTabKeyDown(event,idx)}
                    className={`relative flex min-h-[62px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-center text-xs font-medium focus-visible:outline-2 focus-visible:outline-astral-navy ${isSelected?'bg-astral-mist text-astral-navy':'text-astral-slate hover:bg-astral-mist'}`}>
                    {isLocked?<Lock size={18} aria-hidden="true"/>:<Icon size={20} aria-hidden="true"/>}
                    <span>{section.label}</span>
                    {pendingCount>0&&<span className="absolute right-1 top-1 rounded-full bg-[#CE6C2F] px-1.5 text-[10px] font-semibold text-white" aria-label={`${pendingCount} pending`}>{pendingCount}</span>}
                  </button>
                );
              })}
            </div>
            {apiOrigin && (
              <button
                type="button"
                disabled={anyGroupRefreshing}
                onClick={() => {
                  const groups = TAB_REQUIRED_DETAIL_GROUPS[activeTab];
                  if (groups.length > 0) void fetchGroups(groups);
                  onRefreshWorkspace?.();
                }}
                aria-label="Refresh module records"
                title="Refresh module records"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-astral-ice text-astral-slate transition hover:bg-astral-mist hover:text-astral-navy disabled:opacity-50"
              >
                {anyGroupRefreshing ? (
                  <AstralinkBusyIcon />
                ) : (
                  <RefreshCw size={13} aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          {/* Inline Notification Banner */}
          {notice && (
            <div
              role={notice.tone === 'error' ? 'alert' : 'status'}
              className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                notice.tone === 'error'
                  ? 'border-[#F5C2C7] bg-[#FDF2F2] text-[#B42318]'
                  : 'border-[#BBF7D0] bg-[#F2FBF5] text-[#166534]'
              }`}
            >
              <span className="flex items-center gap-1.5">
                {notice.tone === 'error' ? (
                  <AlertCircle size={14} aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={14} aria-hidden="true" />
                )}
                {notice.message}
              </span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-[11px] font-semibold underline-offset-2 hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Active Tab Panel */}
          <div
            role="tabpanel"
            id={`${idPrefix}-tabpanel-${activeSection}`}
            aria-labelledby={`${idPrefix}-tab-${activeSection}`}
            className="min-h-[120px] space-y-4 rounded-xl border border-astral-ice/90 bg-astral-paper/40 p-3 sm:p-4"
          >
            {currentSectionModules.length>1&&<div role="group" aria-label="Section records" className="flex flex-wrap gap-1 border-b border-astral-ice pb-3">{currentSectionModules.map(mod=><button type="button" key={mod.id} aria-pressed={activeTab===mod.id} onClick={()=>setActiveTab(mod.id)} className={'min-h-11 rounded-lg px-3 text-xs font-medium '+(activeTab===mod.id?'bg-astral-navy text-white':'text-astral-slate hover:bg-astral-mist')}>{mod.id==='overview'?'Overview':mod.label}{mod.availability!=='enabled'&&<Lock size={12} className="ml-1 inline" aria-hidden="true"/>}{mod.pendingCount>0&&mod.availability==='enabled'&&<span className="ml-1">({mod.pendingCount})</span>}</button>)}</div>}
            {activeTabLoading ? (
              <div className="flex min-h-[110px] items-center justify-center">
                <AstralinkLoader label={`Loading ${currentModule.label}`} variant="compact" />
              </div>
            ) : currentModule.availability !== 'enabled' ? (
              <div className="flex items-start gap-3 py-2 text-sm text-astral-slate">
                <Lock size={16} className="mt-0.5 shrink-0 text-astral-slate/80" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold text-astral-navy">{currentModule.label}</p>
                  <p className="text-xs leading-relaxed">
                    {currentModule.reason || 'This module is currently unavailable for this project.'}
                  </p>
                </div>
              </div>
            ) : activeTab === 'overview' ? (
              <OverviewPanel
                bookTitle={bookTitle}
                planName={planName}
                project={project}
                agreement={agreement}
                stageSummary={stageSummary}
                modules={modules}
                balance={balance}
                isInternalTestRecord={isInternalTestRecord}
                onSelectTab={setActiveTab}
              />
            ) : activeTab === 'manuscript' ? (
              <ManuscriptPanel
                user={user}
                apiOrigin={apiOrigin}
                project={project}
                manuscripts={details.manuscripts}
                files={details.files}
                submissionsError={details.submissionsError}
                busyDownloadId={busyDownloadId}
                onDownloadFile={handleDownloadFile}
                onRefreshGroups={handleRefreshGroups}
                onNotify={notify}
              />
            ) : activeTab === 'cover' ? (
              <CoverDesignPanel
                user={user}
                apiOrigin={apiOrigin}
                project={project}
                production={details.production}
                coverBriefs={details.coverBriefs}
                files={details.files}
                productionError={details.productionError}
                busyDownloadId={busyDownloadId}
                onDownloadFile={handleDownloadFile}
                onRefreshGroups={handleRefreshGroups}
                onNotify={notify}
              />
            ) : activeTab === 'editing' ? (
              <EditingFormattingPanel
                user={user}
                apiOrigin={apiOrigin}
                project={project}
                production={details.production}
                corrections={details.corrections}
                submissionsError={details.submissionsError}
                productionError={details.productionError}
                busyDownloadId={busyDownloadId}
                onDownloadFile={handleDownloadFile}
                onRefreshGroups={handleRefreshGroups}
                onNotify={notify}
              />
            ) : activeTab === 'production' ? (
              <BookProductionPanel
                user={user}
                apiOrigin={apiOrigin}
                project={project}
                production={details.production}
                files={details.files}
                includesIsbn={includesIsbn}
                productionError={details.productionError}
                busyDownloadId={busyDownloadId}
                onDownloadFile={handleDownloadFile}
                onRefreshGroups={handleRefreshGroups}
                onNotify={notify}
              />
            ) : activeTab === 'distribution' ? (
              <DistributionPanel
                project={project}
                production={details.production}
                ebookOnly={ebookOnly}
                productionError={details.productionError}
              />
            ) : activeTab === 'royalties' ? (
              <RoyaltiesPanel
                royalties={projectRoyalties}
                royaltyTerms={agreement?.royaltyRateLabel || details.signedTerms?.royaltyTerms}
                isInternalTestRecord={isInternalTestRecord}
              />
            ) : (
              <DocumentsPanel
                agreementId={agreementId}
                agreement={agreement}
                agreementPdfRevision={details.agreementPdfRevision}
                invoices={details.gstInvoices ?? []}
                invoiceError={details.invoiceError}
                onRetryInvoices={() => void fetchGroups(['documents'])}
                paymentAcknowledgments={details.paymentAcknowledgments}
                production={details.production}
                files={details.files}
                isInternalTestRecord={isInternalTestRecord}
                busyDownloadId={busyDownloadId}
                onDownloadAgreementPdf={() => void handleDownloadAgreementPdf()}
                onDownloadFile={handleDownloadFile}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Overview Tab (Calm Stage Summary, Quick Action & Scope Snapshot)           */
/* -------------------------------------------------------------------------- */

function OverviewPanel({
  bookTitle,
  planName,
  project,
  agreement,
  stageSummary,
  modules,
  balance,
  isInternalTestRecord,
  onSelectTab,
}: {
  bookTitle: string;
  planName: string;
  project: WorkspaceProject | null;
  agreement: WorkspaceAgreement | null;
  stageSummary: ReturnType<typeof deriveProjectStageSummary>;
  modules: WorkspaceModuleAccess[];
  balance?: AuthorProjectWorkspaceProps['balance'];
  isInternalTestRecord: boolean;
  onSelectTab: (tab: WorkspaceTabId) => void;
}) {
  const pendingModules = modules.filter((m) => m.availability === 'enabled' && m.pendingCount > 0);
  const completedMilestones =
    project?.milestones.filter((m) => ['approved', 'done', 'completed'].includes(m.state || m.status || '')).length ?? 0;
  const totalMilestones = project?.milestones.length ?? 0;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-astral-ice bg-white p-3.5">
          <p className="text-xs font-medium text-astral-slate">Current stage</p>
          <p className="mt-1 text-sm font-semibold text-astral-navy">{stageSummary.currentStageLabel}</p>
          {totalMilestones > 0 && (
            <p className="mt-0.5 text-xs text-astral-slate tabular-nums">
              {completedMilestones} of {totalMilestones} milestones approved
            </p>
          )}
        </div>

        <div className="rounded-lg border border-astral-ice bg-white p-3.5">
          <p className="text-xs font-medium text-astral-slate">Publishing scope</p>
          <p className="mt-1 text-sm font-semibold text-astral-navy">{planName || 'Publishing Plan'}</p>
          <p className="mt-0.5 text-xs text-astral-slate capitalize">
            {project && project.editions.length > 0
              ? project.editions.map((e) => e.format).join(' + ')
              : agreement?.royaltyRateLabel || 'Signed agreement active'}
          </p>
        </div>

        <div className="rounded-lg border border-astral-ice bg-white p-3.5 tabular-nums">
          <p className="text-xs font-medium text-astral-slate">Settlement</p>
          <p className="mt-1 text-sm font-semibold text-astral-navy">
            {isInternalTestRecord
              ? (project?.plan?.source === 'razorpay_test' ? 'Test payment verified' : '₹0 · Zero-due test')
              : balance?.outstandingPaise === 0
                ? 'Settled'
                : balance?.outstandingPaise != null
                  ? `${formatInrFromPaise(balance.outstandingPaise)} due`
                  : 'Verified'}
          </p>
          <p className="mt-0.5 text-xs text-astral-slate">
            {isInternalTestRecord
              ? 'Excluded from commercial billing'
              : balance
                ? `Agreed total ${formatInrFromPaise(balance.agreedTotalPaise)}`
                : `Project ${project?.id ?? bookTitle}`}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-astral-ice bg-white p-3.5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-astral-navy">Next step</p>
          <p className="text-xs text-astral-slate">{stageSummary.nextActionLabel}</p>
        </div>
        {stageSummary.nextActionTab !== 'overview' && (
          <button
            type="button"
            onClick={() => onSelectTab(stageSummary.nextActionTab)}
            className="inline-flex min-h-9 items-center rounded-lg bg-astral-navy px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-astral-matte-navy"
          >
            Go to {modules.find((m) => m.id === stageSummary.nextActionTab)?.shortLabel ?? 'module'}
          </button>
        )}
      </div>

      {pendingModules.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-astral-slate">Needs attention:</span>
          {pendingModules.map((mod) => (
            <button
              key={mod.id}
              type="button"
              onClick={() => onSelectTab(mod.id)}
              className="inline-flex items-center gap-1 rounded-md border border-[#CE6C2F]/40 bg-[#FFF8F2] px-2.5 py-1 font-semibold text-astral-copper-ink transition hover:bg-[#FFEDD5]"
            >
              {mod.shortLabel} ({mod.pendingCount})
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
