import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Hash,
  IndianRupee,
  ListChecks,
  Plus,
  Search,
} from 'lucide-react';
import type { CommercialOperationsAdapter, CommercialPlan } from '../../backend/commercialOperations';
import {SignedAgreementTerms,ConnectedPayments} from '../commercial/components/ConnectedCommercial';
import type { PublishingOperationsAdapter } from '../../backend/publishingOperations';
import type { ExternalToolsConfig } from '../../domain/externalTools';
import { Button, Input, SegmentedProgress, Select } from '../../design-system';
import type { AgreementState } from '../agreements/agreementModel';
import type { Author } from '../authors/crmModel';
import type { OpsState } from '../books/distributionModel';
import type { CommercialState } from '../commercial/types';
import type { RoyaltyState } from '../royalties/royaltyModel';
import type { AuthorSubmissionsState } from '../submissions/types';
import type { SupportState } from '../support/supportModel';
import {
  SIMPLE_BOOK_STEPS,
  computeBookProductionSummary,
  computeProjectHeaderIndicators,
  createDefaultDraftParts,
  createInitialBookCoverState,
  createInitialIsbnRecords,
  createInitialPublishingProgress,
} from './bookProductionModel';
import type {
  BookCoverState,
  BookDraftPart,
  BookProductionNotification,
  BookProductionState,
  EditionIsbnRecord,
  PublishingProgressState,
  SimpleBookStepId,
} from './bookProductionModel';
import {
  getPreviewBookProduction,
  markAllPreviewNotificationsRead,
  markPreviewNotificationRead,
  pushPreviewNotification,
  readPreviewNotifications,
  subscribePreviewProduction,
  updatePreviewCoverState,
  updatePreviewDraftParts,
  updatePreviewIsbnRecords,
  updatePreviewPublishingProgress,
} from './bookProductionPreviewStore';
import {
  AuthorCopiesStageView,
  BookCoverArt,
  BookCoverStageView,
  CoverIdeaStageView,
  FormattedProofStageView,
  IsbnStageView,
  ManuscriptStageView,
  PublishedLinksStageView,
} from './BookStageViews';
import NotificationBell from './NotificationBell';
import { addProject } from './projectModel';
import type { Plan, Project, ProjectState } from './projectModel';

interface Props {
  demo: boolean;
  previewMode?: boolean;
  externalTools?: ExternalToolsConfig;
  publishingApi?: PublishingOperationsAdapter;
  commercialApi?: CommercialOperationsAdapter;
  onOpenRoyalties?: () => void;
  onPersistedProject?: (project: Project) => void;
  state: ProjectState;
  authors: Author[];
  agreements: AgreementState;
  ops: OpsState;
  royalties: RoyaltyState;
  support: SupportState;
  submissions: AuthorSubmissionsState;
  onSubmissionsChange: (nextSubmissions: AuthorSubmissionsState, nextProjects?: ProjectState) => void;
  commercial: CommercialState;
  onCommercialChange: (next: CommercialState) => void;
  onAgreementsChange: (next: AgreementState) => void;
  onChange: (next: ProjectState) => void | Promise<void>;
  selected: string;
  initialTab?: string;
  navigate: (id?: string, tab?: string) => void;
}

const DIRECTORY_FILTERS = new Set(['active', 'needs-attention', 'on-hold', 'completed']);

const FILTER_TITLES: Record<string, string> = {
  active: 'Active books',
  'needs-attention': 'Needs attention',
  'on-hold': 'On hold',
  completed: 'Completed books',
};

export default function ProjectsWorkspace({
  demo,
  publishingApi,
  commercialApi,
  onPersistedProject,
  onOpenRoyalties,
  state,
  authors,
  agreements,
  ops,
  submissions,
  onSubmissionsChange,
  commercial,
  onChange,
  selected,
  initialTab,
  navigate,
}: Props) {
  const [query, setQuery] = useState('');
  const [newAuthorId, setNewAuthorId] = useState(() =>
    selected === 'new' && initialTab && authors.some((a) => a.id === initialTab)
      ? initialTab
      : demo ? authors[0]?.id ?? '' : '',
  );
  const [enterId,setEnterId]=useState(false);
  const useAuthorId=!demo&&(enterId||authors.length===0);
  const [newTitle, setNewTitle] = useState('');
  const [newPlan, setNewPlan] = useState<Plan>('Infinity');
  const [publishedFormat,setPublishedFormat]=useState('new');
  const [bookLanguage,setBookLanguage]=useState('');
  const [newTarget, setNewTarget] = useState('');
  const [creatingBook, setCreatingBook] = useState(false);
  const pendingBook = useRef<{body:string;key:string;busy:boolean} | null>(null);
  const [createError, setCreateError] = useState('');
  const [approvalsDrawerOpen, setApprovalsDrawerOpen] = useState(false);

  // Preview reactivity version counter
  const [previewTick, setPreviewTick] = useState(0);

  // Connected server state per selected project
  const [connectedProductionById, setConnectedProductionById] = useState<
    Record<string, BookProductionState>
  >({});
  const [connectedPlanById, setConnectedPlanById] = useState<
    Record<string, { plan: CommercialPlan | null; loading: boolean; error: boolean }>
  >({});
  const [connectedNotifications, setConnectedNotifications] = useState<BookProductionNotification[]>(
    [],
  );

  const isCreating = selected === 'new';
  const directoryFilter = DIRECTORY_FILTERS.has(selected) ? selected : '';
  const selectedProject =
    !isCreating && !directoryFilter && selected
      ? state.find((p) => p.id === selected) ?? null
      : null;

  useEffect(() => {
    if (!demo) return;
    return subscribePreviewProduction(() => setPreviewTick((t) => t + 1));
  }, [demo]);

  const [productionError, setProductionError] = useState('');
  const [reload, setReload] = useState(0);

  // Load connected book production state & authoritative billing balance for the selected book
  useEffect(() => {
    if (demo || !selectedProject || selectedProject.manualPublication) return;
    let cancelled = false;

    setProductionError('');
    const refreshProduction = () => {
      if (!publishingApi?.configured || document.visibilityState === 'hidden') return;
      void publishingApi.getProduction(selectedProject.id).then((prod) => {
        if (!cancelled) setProductionError('');
        if (!cancelled) setConnectedProductionById((prev) =>
          (prev[selectedProject.id]?.revision ?? 0) > prod.revision ? prev : { ...prev, [selectedProject.id]: prod });
      }).catch(() => { if (!cancelled) setProductionError('Could not refresh this project. Check your connection and retry.'); });
    };
    refreshProduction();
    const refreshTimer = window.setInterval(refreshProduction, 20000);
    window.addEventListener('focus', refreshProduction);

    if (commercialApi?.configured) {
      setConnectedPlanById((prev) => ({
        ...prev,
        [selectedProject.id]: {
          plan: prev[selectedProject.id]?.plan ?? null,
          loading: true,
          error: false,
        },
      }));
      commercialApi
        .plan(selectedProject.id)
        .then((res) => {
          if (!cancelled) {
            setConnectedPlanById((prev) => ({
              ...prev,
              [selectedProject.id]: { plan: res.plan ?? null, loading: false, error: false },
            }));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setConnectedPlanById((prev) => ({
              ...prev,
              [selectedProject.id]: { plan: null, loading: false, error: true },
            }));
          }
        });
    } else {
      setConnectedPlanById((prev) => ({
        ...prev,
        [selectedProject.id]: { plan: null, loading: false, error: true },
      }));
    }

    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
      window.removeEventListener('focus', refreshProduction);
    };
  }, [demo, selectedProject?.id, publishingApi, commercialApi, reload]);

  // Load connected admin notifications
  useEffect(() => {
    if (demo || !publishingApi?.configured) return;
    let cancelled = false;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      void publishingApi.notifications().then((page) => {
        if (!cancelled) setConnectedNotifications(page.items ?? []);
      }).catch(() => undefined);
    };
    refresh();
    const timer = window.setInterval(refresh, 20000);
    window.addEventListener('focus', refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [demo, publishingApi, selectedProject?.id]);

  // Reset approvals popover when switching projects
  useEffect(() => {
    setApprovalsDrawerOpen(false);
  }, [selectedProject?.id]);

  const adminNotifications = useMemo(() => {
    if (!demo) return connectedNotifications;
    void previewTick;
    return readPreviewNotifications('admin');
  }, [demo, connectedNotifications, previewTick]);

  const authorMap = useMemo(() => new Map(authors.map((a) => [a.id, a])), [authors]);

  const getProductionForProject = (project: Project): BookProductionState => {
    if (!demo) {
      return (
        connectedProductionById[project.id] ?? {
          projectId: project.id,
          draftParts: createDefaultDraftParts(project),
          cover: createInitialBookCoverState(project, submissions),
          isbnByEdition: createInitialIsbnRecords(project),
          publishing: createInitialPublishingProgress(project, ops),
          revision: 1,
          updatedAt: project.events.at(-1)?.at ?? project.plan.capturedAt ?? null,
        }
      );
    }
    void previewTick;
    return getPreviewBookProduction(project, ops, submissions);
  };

  const summariesById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeBookProductionSummary>>();
    for (const project of state) {
      const prod = getProductionForProject(project);
      map.set(
        project.id,
        computeBookProductionSummary(
          project,
          agreements,
          ops,
          demo,
          submissions,
          prod.draftParts,
          prod.isbnByEdition,
          prod.cover,
          prod.publishing,
        ),
      );
    }
    return map;
  }, [state, agreements, ops, demo, submissions, connectedProductionById, previewTick]);

  function handleSelectNotification(notification: BookProductionNotification) {
    if (!demo && publishingApi?.configured) {
      publishingApi
        .markNotificationRead(notification.id)
        .then((updated) => {
          setConnectedNotifications((prev) =>
            prev.map((n) => (n.id === updated.id ? updated : n)),
          );
        })
        .catch(() => undefined);
    } else {
      if (demo) markPreviewNotificationRead(notification.id);
    }
    navigate(notification.projectId, notification.targetStage);
  }

  function handleMarkAllNotificationsRead() {
    if (!demo && publishingApi?.configured) {
      const unread = connectedNotifications.filter((n) => !n.read);
      Promise.all(unread.map((n) => publishingApi.markNotificationRead(n.id)))
        .then(() => {
          setConnectedNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
        })
        .catch(() => undefined);
    } else {
      if (demo) markAllPreviewNotificationsRead('admin');
    }
  }

  async function handleCreateBook(e: FormEvent) {
    e.preventDefault();
    setCreateError('');
    if (!demo) {
      if (pendingBook.current?.busy) return;
      if (!publishingApi?.configured || !onPersistedProject) {
        setCreateError('Connect to the publishing service before creating a book.');
        return;
      }
      if (!newAuthorId.trim() || (!useAuthorId&&!authors.some(author => author.id === newAuthorId)) || !newTitle.trim()) {
        setCreateError('Choose an active author and enter the book title.');
        return;
      }
      const input = {authorId:newAuthorId.trim(), title:newTitle.trim(), plan:newPlan,
        target:publishedFormat==='new'?newTarget:'',
        ...(publishedFormat==='new'?{}:{manualPublication:{format:publishedFormat,language:bookLanguage.trim()}})};
      const body = JSON.stringify(input);
      const key = pendingBook.current?.body === body ? pendingBook.current.key : crypto.randomUUID();
      pendingBook.current = {body,key,busy:true};
      setCreatingBook(true);
      try {
        const created = await publishingApi.createProject(input, key);
        onPersistedProject(created);
        setNewTitle('');setBookLanguage('');setNewTarget('');setPublishedFormat('new');
        navigate(created.id, created.manualPublication ? undefined : 'manuscript');
      } catch {
        setCreateError('Could not confirm creation. Check the book list, author activation and your project permissions before retrying.');
      } finally {
        pendingBook.current.busy = false;
        setCreatingBook(false);
      }
      return;
    }
    try {
      const next = addProject(
        state,
        authors,
        {
          authorId: newAuthorId || authors[0]?.id || '',
          title: newTitle,
          plan: newPlan,
          target: newTarget,
        },
        new Date().toISOString(),
      );
      const created = next[next.length - 1];
      await onChange(next);
      setNewTitle('');
      setNewTarget('');
      navigate(created.id, 'manuscript');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create book.');
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Create Book View (#/projects/new)                                        */
  /* ------------------------------------------------------------------------ */
  if (isCreating) {
    return (
      <div className="book-workspace">
        <div className="book-workspace__topbar">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leadingIcon={<ArrowLeft className="size-4" />}
            onClick={() => navigate()}
          >
            Back to Projects
          </Button>
          <NotificationBell
            notifications={adminNotifications}
            onSelect={handleSelectNotification}
            onMarkAllRead={handleMarkAllNotificationsRead}
          />
        </div>

        <header className="book-workspace__header">
          <h1>New book</h1>
          <p className="book-workspace__meta">
            Choose a verified, active author. The book will appear in their private workspace.
            This does not publish a public listing or record a payment.
          </p>
        </header>

        <form onSubmit={handleCreateBook} aria-busy={creatingBook} className="book-create-form">
          <fieldset className="contents" disabled={creatingBook}>
          {useAuthorId ? <Input label="Verified author ID" value={newAuthorId} required maxLength={128}
            placeholder="Enter the ID from the author’s profile" onChange={e=>setNewAuthorId(e.target.value)}/> : <Select
            label="Author"
            value={newAuthorId}
            onValueChange={setNewAuthorId}
            options={authors.map((a) => ({ value: a.id, label: a.name + ' · ' + a.id }))}
          />}
          {!demo&&authors.length>0&&<button type="button" className="text-sm underline text-left" onClick={()=>{setEnterId(!enterId);setNewAuthorId('');}}>
            {enterId?'Choose from the author list':'Find by verified author ID'}
          </button>}
          <Input
            label="Book title"
            required
            maxLength={160}
            placeholder="Enter the book title"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Publishing plan"
              value={newPlan}
              onValueChange={(v) => setNewPlan(v as Plan)}
              options={[
                ...(!demo?[{value:'Orbit',label:'Orbit'},{value:'Galaxy',label:'Galaxy'}]:[]),
                { value: 'Infinity', label: 'Infinity' },
                { value: 'Elite', label: 'Elite' },
              ]}
            />
            {!demo&&<Select label="Book status" value={publishedFormat} onValueChange={setPublishedFormat} options={[
              {value:'new',label:'In production'},
              {value:'paperback',label:'Published · Paperback'},
              {value:'ebook',label:'Published · eBook'},
              {value:'both',label:'Published · Paperback and eBook'},
            ]}/>}
            {publishedFormat!=='new'&&!demo?
              <Input label="Book language" value={bookLanguage} required maxLength={60}
                onChange={event=>setBookLanguage(event.target.value.trimStart())}/>:
            <Input
              label="Expected completion date (optional)"
              type="date"
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
            />}
          </div>

          {!demo&&publishedFormat!=='new'&&<p>Available for manual sales entry in Royalties. Statements stay private until shared.</p>}
          {createError && (
            <p role="alert" className="text-[14px] text-[#B2491F]">
              {createError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button type="submit" variant="primary" disabled={creatingBook || !newAuthorId || !newTitle.trim() || (!demo && !publishingApi?.configured)}>
              {creatingBook ? 'Creating book…' : 'Create book'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => navigate()}>
              Cancel
            </Button>
          </div>
        </fieldset>
        </form>
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Individual Book Production Workspace (#/projects/:id/:stage)             */
  /* ------------------------------------------------------------------------ */
  if (selectedProject?.manualPublication) return <section className="book-workspace space-y-4">
    <Button variant="ghost" onClick={()=>navigate()}>Back to Projects</Button>
    <h1 className="text-2xl font-semibold">{selectedProject.title}</h1>
    <p>{authorMap.get(selectedProject.authorId)?.name ?? selectedProject.authorId} · {selectedProject.plan.name}</p>
    <p>Published · {selectedProject.editions.map(e=>e.format+' ('+e.language+')').join(' · ')}</p>
    {onOpenRoyalties&&<Button onClick={onOpenRoyalties}>Open royalties</Button>}
  </section>;
  if (selectedProject && !demo && (!publishingApi?.configured || !connectedProductionById[selectedProject.id])) {
    const issue = !publishingApi?.configured ? 'Book details are unavailable. Try again later.' : productionError;
    return <section className="book-workspace">
      <Button onClick={() => navigate()}>Back to Projects</Button>
      <p role={issue ? 'alert' : 'status'}>{issue || 'Loading project details…'}</p>
      {issue && publishingApi?.configured && <Button onClick={() => setReload(v => v + 1)}>Retry</Button>}
    </section>;
  }
  if (selectedProject) {
    const author = authorMap.get(selectedProject.authorId);
    const prod = getProductionForProject(selectedProject);
    const summary = computeBookProductionSummary(
      selectedProject,
      agreements,
      ops,
      demo,
      submissions,
      prod.draftParts,
      prod.isbnByEdition,
      prod.cover,
      prod.publishing,
    );

    const balanceState = connectedPlanById[selectedProject.id];
    const indicators = computeProjectHeaderIndicators({
      project: selectedProject,
      summary,
      draftParts: prod.draftParts,
      cover: prod.cover,
      isbnRecords: prod.isbnByEdition,
      connected: !demo,
      connectedPlan: balanceState?.plan ?? null,
      connectedBalanceLoading: balanceState?.loading ?? false,
      connectedBalanceError: balanceState?.error ?? false,
      commercial,
    });

    const stepMap: Record<string, SimpleBookStepId> = {
      manuscript: 'manuscript',
      'cover-idea': 'cover-idea',
      'proof-approval': 'proof-approval',
      draft: 'proof-approval',
      'final-approval': 'proof-approval',
      'cover-approval': 'cover-approval',
      cover: 'cover-approval',
      isbn: 'isbn',
      'author-copies': 'author-copies',
      'published-links': 'published-links',
      publishing: 'published-links',
    };
    const activeSimpleStep: SimpleBookStepId =
      (initialTab && stepMap[initialTab]) ||
      stepMap[summary.currentStage] ||
      'manuscript';
    const activeStage = activeSimpleStep;
    const active = selectedProject.state === 'active' && !selectedProject.publishedDemo;

    const handleStageSelect = (stage: string) => {
      setApprovalsDrawerOpen(false);
      navigate(selectedProject.id, stepMap[stage] ?? stage);
    };

    const handleProductionUpdated = (nextProd: BookProductionState) => {
      setConnectedProductionById((prev) =>
        (prev[selectedProject.id]?.revision ?? 0) > nextProd.revision ? prev : { ...prev, [selectedProject.id]: nextProd });
    };

    const handlePreviewDraftPartsChange = (nextParts: BookDraftPart[]) => {
      updatePreviewDraftParts(selectedProject, ops, submissions, nextParts);
    };
    const handlePreviewCoverChange = (nextCover: BookCoverState) => {
      updatePreviewCoverState(selectedProject, ops, submissions, nextCover);
    };
    const handlePreviewIsbnChange = (nextIsbn: Record<string, EditionIsbnRecord>) => {
      updatePreviewIsbnRecords(selectedProject, ops, submissions, nextIsbn);
    };
    const handlePreviewPublishingChange = (nextPub: PublishingProgressState) => {
      updatePreviewPublishingProgress(selectedProject, ops, submissions, nextPub);
    };

    const metaItems = [
      author?.name ?? selectedProject.authorId,
      summary.expectedCompletion ? `Expected ${summary.expectedCompletion}` : '',
      selectedProject.state === 'on_hold'
        ? 'On hold'
        : selectedProject.publishedDemo
          ? 'Published'
          : '',
      demo ? 'Preview' : '',
    ].filter(Boolean);

    return (
      <div className="book-workspace">
        {!demo && productionError && <p role="alert">{productionError}</p>}
        {/* 1. Back to Projects & In-App Notification Bell */}
        <div className="book-workspace__topbar">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leadingIcon={<ArrowLeft className="size-4" />}
            onClick={() => navigate()}
          >
            Back to Projects
          </Button>
          <NotificationBell
            notifications={adminNotifications}
            onSelect={handleSelectNotification}
            onMarkAllRead={handleMarkAllNotificationsRead}
          />
        </div>

        {/* 2. Book Title & Minimal Meta */}
        <header className="book-workspace__header">
          <h1>{selectedProject.title}</h1>
          <p className="book-workspace__meta">{metaItems.join(' · ')}</p>

          {/* 3. Three Permanent Compact Project Status Indicators */}
          <div className="book-status-strip" aria-label="Book status summary">
            <button
              type="button"
              className="book-status-item"
              data-tone={indicators.isbn.tone}
              title={indicators.isbn.detail}
              onClick={() => handleStageSelect('isbn')}
            >
              <Hash className="size-3.5 shrink-0 opacity-70" aria-hidden="true" />
              <span className="book-status-item__label">ISBN:</span>
              <span className="book-status-item__value">{indicators.isbn.label}</span>
            </button>

            <span className="book-status-sep" aria-hidden="true" />

            <a
              href={indicators.balance.href}
              className="book-status-item"
              data-tone={indicators.balance.tone}
              title={indicators.balance.detail}
            >
              <IndianRupee className="size-3.5 shrink-0 opacity-70" aria-hidden="true" />
              <span className="book-status-item__label">Balance:</span>
              <span className="book-status-item__value tabular-nums">
                {indicators.balance.label}
              </span>
            </a>

            <span className="book-status-sep" aria-hidden="true" />

            <button
              type="button"
              className="book-status-item"
              data-tone={indicators.pendingApprovals.tone}
              aria-expanded={approvalsDrawerOpen}
              onClick={() => setApprovalsDrawerOpen((v) => !v)}
            >
              <ListChecks className="size-3.5 shrink-0 opacity-70" aria-hidden="true" />
              <span className="book-status-item__label">Author approvals:</span>
              <span className="book-status-item__value">{indicators.pendingApprovals.label}</span>
              {indicators.pendingApprovals.items.length > 0 && (
                <ChevronDown
                  className={`size-3.5 shrink-0 transition-transform ${approvalsDrawerOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              )}
            </button>
          </div>

          {approvalsDrawerOpen && (
            <div className="book-approvals-panel" role="region" aria-label="Pending author approvals">
              {indicators.pendingApprovals.items.length === 0 ? (
                <p className="text-[14px] text-[#606B75]">
                  No items are currently waiting on author approval for this book.
                </p>
              ) : (
                <ul className="book-approvals-list">
                  {indicators.pendingApprovals.items.map((item) => (
                    <li key={item.id} className="book-approvals-list__row">
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold text-[#242A30]">
                          {item.label} ·{' '}
                          <span
                            className={
                              item.kind === 'changes_requested'
                                ? 'text-[#B2491F]'
                                : 'text-[#8C521A]'
                            }
                          >
                            {item.statusLabel}
                          </span>
                        </div>
                        <p className="text-[13px] text-[#606B75] truncate">{item.detail}</p>
                      </div>
                      <button
                        type="button"
                        className="text-link text-[14px] shrink-0"
                        onClick={() => handleStageSelect(item.stage)}
                      >
                        Open stage →
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </header>

        {/* 4. Overall progress indicator */}
        <section className="book-workspace__progress" aria-label="Book production progress">
          <SegmentedProgress
            ariaLabel={`${selectedProject.title} progress`}
            completedSummary={`${summary.completedStages} of ${summary.totalStages} stages complete`}
            currentStageLabel={summary.currentStageLabel}
            completionLabel="All production stages complete"
            stages={summary.stageList.map((st) => ({
              id: st.id,
              label: st.label,
              state:
                st.status === 'done'
                  ? 'done'
                  : st.status === 'attention'
                    ? 'attention'
                    : st.status === 'waiting' || st.id === activeStage
                      ? 'current'
                      : 'pending',
            }))}
          />
        </section>

        {/* 5. Seven-step clean linear workflow navigation */}
        <nav className="book-stage-nav" role="tablist" aria-label="Book project workflow">
          {SIMPLE_BOOK_STEPS.map((step) => {
            const isSelected = activeSimpleStep === step.id;
            const stepDone =
              (step.id === 'manuscript' && summary.stages.manuscript.status === 'done') ||
              (step.id === 'cover-idea' &&
                (Boolean(prod.cover.preferences.concept || prod.cover.preferences.colors || prod.cover.preferences.suggestions) ||
                  prod.cover.preferences.referenceImages.length > 0 ||
                  summary.stages.cover.status === 'done')) ||
              (step.id === 'proof-approval' && summary.stages.draft.status === 'done') ||
              (step.id === 'cover-approval' && summary.stages.cover.status === 'done') ||
              (step.id === 'isbn' && summary.stages.isbn.status === 'done') ||
              (step.id === 'author-copies' &&
                ['not_applicable', 'dispatched', 'delivered'].includes(
                  prod.publishing.authorCopiesDispatch?.status ?? '',
                )) ||
              (step.id === 'published-links' && summary.stages.publishing.status === 'done');

            return (
              <button
                key={step.id}
                type="button"
                role="tab"
                id={`book-stage-tab-${step.id}`}
                aria-selected={isSelected}
                aria-controls={`book-stage-panel-${step.id}`}
                className="book-stage-nav__item"
                data-status={stepDone ? 'done' : isSelected ? 'active' : 'upcoming'}
                onClick={() => handleStageSelect(step.id)}
              >
                <span className="book-stage-nav__index" aria-hidden="true">
                  {stepDone ? <Check className="size-3.5" /> : step.order}
                </span>
                <span>{step.label}</span>
              </button>
            );
          })}
        </nav>

        {/* 6. Current stage full-width workspace */}
        <div
          role="tabpanel"
          id={`book-stage-panel-${activeSimpleStep}`}
          aria-labelledby={`book-stage-tab-${activeSimpleStep}`}
          className="book-workspace__stage-panel"
        >
          {activeSimpleStep === 'manuscript' && (
            <ManuscriptStageView
              project={selectedProject}
              author={author}
              projects={state}
              submissions={submissions}
              summary={summary}
              active={active}
              demo={demo}
              publishingApi={publishingApi}
              onUpdateProjects={onChange}
              onUpdateSubmissions={onSubmissionsChange}
              onPersistedProject={onPersistedProject}
            />
          )}

          {activeSimpleStep === 'cover-idea' && (
            <CoverIdeaStageView
              project={selectedProject}
              coverState={prod.cover}
              demo={demo}
              publishingApi={publishingApi}
            />
          )}

          {activeSimpleStep === 'proof-approval' && (
            <FormattedProofStageView
              project={selectedProject}
              draftParts={prod.draftParts}
              onChangeDraftParts={handlePreviewDraftPartsChange}
              onProductionUpdated={handleProductionUpdated}
              onPushNotification={demo ? pushPreviewNotification : undefined}
              active={active}
              demo={demo}
              publishingApi={publishingApi}
            />
          )}

          {activeSimpleStep === 'cover-approval' && (
            <BookCoverStageView
              project={selectedProject}
              author={author}
              coverState={prod.cover}
              onChangeCoverState={handlePreviewCoverChange}
              onProductionUpdated={handleProductionUpdated}
              onPushNotification={demo ? pushPreviewNotification : undefined}
              active={active}
              demo={demo}
              publishingApi={publishingApi}
            />
          )}

          {activeSimpleStep === 'isbn' && (
            <IsbnStageView
              project={selectedProject}
              author={author}
              projects={state}
              isbnRecords={prod.isbnByEdition}
              onChangeIsbnRecords={handlePreviewIsbnChange}
              onProductionUpdated={handleProductionUpdated}
              onPushNotification={demo ? pushPreviewNotification : undefined}
              onUpdateProjects={onChange}
              active={active}
              demo={demo}
              publishingApi={publishingApi}
            />
          )}

          {activeSimpleStep === 'author-copies' && (
            <AuthorCopiesStageView
              project={selectedProject}
              publishingProgress={prod.publishing}
              onChangePublishingProgress={handlePreviewPublishingChange}
              onProductionUpdated={handleProductionUpdated}
              demo={demo}
              publishingApi={publishingApi}
            />
          )}

          {activeSimpleStep === 'published-links' && (
            <PublishedLinksStageView
              project={selectedProject}
              ops={ops}
              summary={summary}
              publishingProgress={prod.publishing}
              onChangePublishingProgress={handlePreviewPublishingChange}
              onProductionUpdated={handleProductionUpdated}
              onPushNotification={demo ? pushPreviewNotification : undefined}
              demo={demo}
              publishingApi={publishingApi}
              onPersistedProject={onPersistedProject}
            />
          )}
        </div>

        {!demo&&commercialApi?.configured&&<details className="rounded-lg border border-[var(--ds-border)] p-4 space-y-3 min-w-0"><summary className="cursor-pointer text-sm font-medium">Agreement &amp; payments</summary><SignedAgreementTerms key={selectedProject.id} api={commercialApi} projectId={selectedProject.id}/><ConnectedPayments key={selectedProject.id+':payments'} api={commercialApi} projectId={selectedProject.id} publishingApi={publishingApi}/></details>}

        {/* 7. One prominent next action */}
        <footer className="book-next-action" aria-label="Next action">
          <div className="min-w-0 space-y-1">
            <span className="book-next-action__eyebrow">Next step</span>
            <h2 className="book-next-action__title">{summary.nextAction.title}</h2>
            <p className="book-next-action__detail">{summary.nextAction.detail}</p>
          </div>
          {(stepMap[summary.nextAction.stage] ?? summary.nextAction.stage) !== activeStage ? (
            <Button
              type="button"
              variant="primary"
              trailingIcon={<ArrowRight className="size-4" />}
              onClick={() => handleStageSelect(summary.nextAction.stage)}
            >
              {summary.nextAction.buttonLabel}
            </Button>
          ) : (
            <span className="text-[14px] font-medium text-[#0A2A66]">You are on this step</span>
          )}
        </footer>
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Projects Directory (#/projects or filtered view)                         */
  /* ------------------------------------------------------------------------ */
  const filteredProjects = state.filter((project) => {
    const summary = summariesById.get(project.id);
    if (directoryFilter === 'active' && (project.state !== 'active' || project.publishedDemo || project.manualPublication)) {
      return false;
    }
    if (directoryFilter === 'on-hold' && project.state !== 'on_hold') {
      return false;
    }
    if (
      directoryFilter === 'completed' &&
      !project.publishedDemo && !project.manualPublication &&
      project.state !== 'archived'
    ) {
      return false;
    }
    if (directoryFilter === 'needs-attention') {
      if (project.state !== 'active' || project.publishedDemo || project.manualPublication) return false;
      if (!summary?.hasAttentionItem) return false;
    }

    const q = query.trim().toLowerCase();
    if (!q) return true;
    const authorName = (authorMap.get(project.authorId)?.name ?? '').toLowerCase();
    return project.title.toLowerCase().includes(q) || authorName.includes(q);
  });

  const directoryHeading = directoryFilter ? FILTER_TITLES[directoryFilter] : 'All books';

  return (
    <div className="book-directory">
      <div className="book-directory__toolbar">
        <div className="book-directory__search">
          <Search className="size-4 text-[#606B75]" aria-hidden="true" />
          <input
            type="search"
            aria-label="Search books by title or author"
            placeholder="Search books by title or author…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <NotificationBell
            notifications={adminNotifications}
            onSelect={handleSelectNotification}
            onMarkAllRead={handleMarkAllNotificationsRead}
          />
          {(demo || (publishingApi?.configured && onPersistedProject)) && (
            <Button
              type="button"
              variant="primary"
              leadingIcon={<Plus className="size-4" />}
              onClick={() => navigate('new')}
            >
              New book
            </Button>
          )}
        </div>
      </div>

      <section aria-label={directoryHeading} className="book-directory__list-wrap">
        <div className="book-directory__count">
          <span>
            {directoryHeading} ({filteredProjects.length})
          </span>
        </div>

        {filteredProjects.length === 0 ? (
          <div className="book-directory__empty">
            <BookOpen className="size-6 text-[#606B75]" aria-hidden="true" />
            <p className="text-[16px] font-medium text-[#242A30]">No books match this view</p>
            <p className="text-[14px] text-[#606B75]">
              {query
                ? 'Try clearing the search text to see all books.'
                : 'Books in production will appear here.'}
            </p>
          </div>
        ) : (
          <ul className="book-directory__list">
            {filteredProjects.map((project) => {
              const author = authorMap.get(project.authorId);
              const summary = summariesById.get(project.id)!;
              const prod = getProductionForProject(project);
              const coverUrl =
                (prod.cover.approvedSlot && prod.cover.samples[prod.cover.approvedSlot]?.previewUrl) ||
                prod.cover.samples.option_1.previewUrl ||
                null;

              return (
                <li key={project.id} className="book-directory__item">
                  <button
                    type="button"
                    className="book-directory__row"
                    onClick={() => navigate(project.id, summary.currentStage)}
                  >
                    <div className="book-directory__book">
                      <BookCoverArt
                        title={project.title}
                        authorName={author?.name ?? ''}
                        imageUrl={coverUrl}
                        size="thumb"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="book-directory__title">{project.title}</div>
                        <div className="book-directory__author">
                          {author?.name ?? project.authorId}
                        </div>
                      </div>
                    </div>

                    <div className="book-directory__stage">
                      <span className="book-directory__col-label">Current stage</span>
                      <span className="book-directory__col-value">{project.manualPublication?'Published':summary.currentStageLabel}</span>
                    </div>

                    {project.manualPublication ? <div className="book-directory__progress">{project.editions.map(e=>e.format).join(' · ')}</div> : <>
                    <div className="book-directory__progress">
                      <span className="book-directory__col-label">Progress</span>
                      <div className="book-directory__progress-inner">
                        <span className="tabular-nums text-[14px] font-medium text-[#242A30]">
                          {summary.completedStages} of {summary.totalStages}
                        </span>
                        <span className="book-directory__mini-meter" aria-hidden="true">
                          {summary.stageList.map((st) => (
                            <span
                              key={st.id}
                              data-state={
                                st.status === 'done'
                                  ? 'done'
                                  : st.status === 'attention' || st.status === 'waiting'
                                    ? 'current'
                                    : 'pending'
                              }
                            />
                          ))}
                        </span>
                      </div>
                    </div>

                    <div className="book-directory__pending">
                      <span className="book-directory__col-label">Pending action</span>
                      <span
                        className={
                          summary.hasAttentionItem
                            ? 'book-directory__col-value text-[#B2491F]'
                            : 'book-directory__col-value'
                        }
                      >
                        {summary.pendingAction}
                      </span>
                    </div>

                    </>}
                    {summary.expectedCompletion && (
                      <div className="book-directory__date">
                        <span className="book-directory__col-label">Expected</span>
                        <span className="book-directory__col-value tabular-nums">
                          {summary.expectedCompletion}
                        </span>
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
