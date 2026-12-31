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
  Sparkles,
} from 'lucide-react';
import type { CommercialOperationsAdapter, CommercialPlan } from '../../backend/commercialOperations';
import type { PublishingOperationsAdapter } from '../../backend/publishingOperations';
import type { ExternalToolsConfig } from '../../domain/externalTools';
import { AdminModuleStrip } from '../../components/AdminModuleHeader';
import { Button, Input, SegmentedProgress, Select } from '../../design-system';
import type { AgreementState } from '../agreements/agreementModel';
import type { Author } from '../authors/crmModel';
import type { OpsState } from '../books/distributionModel';
import type { CommercialState } from '../commercial/types';
import type { RoyaltyState } from '../royalties/royaltyModel';
import type { AuthorSubmissionsState } from '../submissions/types';
import type { SupportState } from '../support/supportModel';
import {
  ADMIN_BOOK_SECTIONS,
  computeBookProductionSummary,
  computeProjectHeaderIndicators,
  createDefaultDraftParts,
  createInitialBookCoverState,
  createInitialIsbnRecords,
  createInitialPublishingProgress,
} from './bookProductionModel';
import type {
  AdminBookSectionId,
  BookCoverState,
  BookDraftPart,
  BookProductionNotification,
  BookProductionState,
  EditionIsbnRecord,
  PublishingProgressState,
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
  IsbnStageView,
  ManuscriptStageView,
  PublishedLinksStageView,
} from './BookStageViews';
import {
  BookCertificateStudioPanel,
  ProjectDesignStudioView,
} from '../certificates/CertificateStudio';
import {
  DEFAULT_CERTIFICATE_MASTER_SETTINGS,
  readPreviewBookCertificates,
  readPreviewCertificateMasterSettings,
  writePreviewBookCertificate,
  writePreviewCertificateMasterSettings,
} from '../certificates/certificateModel';
import type {
  BookCertificateRecord,
  CertificateMasterSettings,
} from '../certificates/certificateModel';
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
  certificateMasterSettings?: CertificateMasterSettings;
  bookCertificates?: Record<string, BookCertificateRecord>;
  onSaveCertificateMasterSettings?: (next: CertificateMasterSettings) => Promise<void> | void;
  onSaveBookCertificate?: (next: BookCertificateRecord) => Promise<BookCertificateRecord | void>;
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
  certificateMasterSettings,
  bookCertificates,
  onSaveCertificateMasterSettings,
  onSaveBookCertificate,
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

  const [localCertMaster, setLocalCertMaster] = useState<CertificateMasterSettings>(() =>
    readPreviewCertificateMasterSettings(),
  );
  const [localBookCerts, setLocalBookCerts] = useState<Record<string, BookCertificateRecord>>(() =>
    readPreviewBookCertificates(),
  );

  const effectiveCertMaster =
    certificateMasterSettings ?? localCertMaster ?? DEFAULT_CERTIFICATE_MASTER_SETTINGS;
  const effectiveBookCerts = bookCertificates ?? localBookCerts;

  const handleSaveCertMaster = async (next: CertificateMasterSettings) => {
    if (onSaveCertificateMasterSettings) {
      await onSaveCertificateMasterSettings(next);
      return;
    }
    if (!demo && publishingApi?.configured) {
      const res = await publishingApi.saveCertificateMasterSettings(next);
      setLocalCertMaster(res.settings);
      return;
    }
    setLocalCertMaster(next);
    writePreviewCertificateMasterSettings(next);
  };

  const handleSaveCertForBook = async (
    next: BookCertificateRecord,
  ): Promise<BookCertificateRecord | void> => {
    if (onSaveBookCertificate) {
      return onSaveBookCertificate(next);
    }
    if (!demo && publishingApi?.configured) {
      const res = await publishingApi.saveStaffBookCertificate(next.projectId, next);
      setLocalBookCerts((prev) => ({ ...prev, [next.projectId]: res.certificate }));
      return res.certificate;
    }
    setLocalBookCerts((prev) => ({ ...prev, [next.projectId]: next }));
    writePreviewBookCertificate(next);
    return next;
  };

  const isCreating = selected === 'new';
  const isStudioOpen = selected === 'studio' || selected === 'certificate-setup';
  const directoryFilter = DIRECTORY_FILTERS.has(selected) ? selected : '';
  const selectedProject =
    !isCreating && !isStudioOpen && !directoryFilter && selected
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

  const [canonicalAuthors, setCanonicalAuthors] = useState<
    Array<{ id: string; name: string; penName?: string; email?: string }>
  >([]);

  useEffect(() => {
    if (demo || !publishingApi?.configured) return;
    let alive = true;
    void publishingApi
      .listCanonicalAuthorsLookup()
      .then((items) => {
        if (alive && Array.isArray(items)) setCanonicalAuthors(items);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [demo, publishingApi]);

  useEffect(() => {
    const targetAuthorId = selectedProject?.authorId;
    if (
      demo ||
      !targetAuthorId ||
      !publishingApi?.configured ||
      authors.some((a) => a.id === targetAuthorId && a.name?.trim()) ||
      canonicalAuthors.some((a) => a.id === targetAuthorId && a.name?.trim())
    ) {
      return;
    }
    let alive = true;
    void publishingApi
      .getCanonicalAuthorLookup(targetAuthorId)
      .then((found) => {
        if (!alive || !found) return;
        setCanonicalAuthors((prev) =>
          prev.some((x) => x.id === found.id) ? prev : [...prev, found],
        );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [demo, selectedProject?.authorId, publishingApi, authors, canonicalAuthors]);

  const authorMap = useMemo(() => {
    const map = new Map<string, Author>();
    for (const ag of agreements) {
      const agFullName = ag.authorDetails?.fullName?.trim();
      if (ag.authorId && agFullName && !map.has(ag.authorId)) {
        map.set(ag.authorId, {
          id: ag.authorId,
          name: agFullName,
          penName: ag.authorDetails?.penName,
          portalEmail: ag.authorEmail,
          title: ag.snapshot?.title || '',
          status: 'Demo author',
        });
      }
    }
    for (const ca of canonicalAuthors) {
      if (!ca.id || !ca.name) continue;
      const existing = map.get(ca.id);
      map.set(ca.id, {
        ...(existing ?? { id: ca.id, title: '', status: 'Demo author' as const }),
        id: ca.id,
        name: ca.name,
        penName: ca.penName || existing?.penName,
        portalEmail: ca.email || existing?.portalEmail,
      });
    }
    for (const a of authors) {
      const existing = map.get(a.id);
      map.set(a.id, {
        ...existing,
        ...a,
        name: a.name?.trim() || existing?.name || a.id,
        penName: a.penName?.trim() || existing?.penName,
      });
    }
    return map;
  }, [authors, canonicalAuthors, agreements]);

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
  if (selectedProject?.manualPublication) {
    const manualAuthor = authorMap.get(selectedProject.authorId) ?? null;
    return (
      <section className="book-workspace space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={<ArrowLeft className="size-4" />}
            onClick={() => navigate()}
          >
            Back to Projects
          </Button>
          {onOpenRoyalties && (
            <Button variant="secondary" size="sm" onClick={onOpenRoyalties}>
              Open Royalties
            </Button>
          )}
        </div>
        <div>
          <h1 className="text-2xl font-semibold text-[#0F172A]">{selectedProject.title}</h1>
          <p className="text-sm text-[#64748B]">
            {manualAuthor?.name ?? selectedProject.authorId} · {selectedProject.plan.name} ·{' '}
            {selectedProject.editions.map((e) => `${e.format} (${e.language})`).join(' · ')}
          </p>
        </div>
        <BookCertificateStudioPanel
          key={selectedProject.id}
          project={selectedProject}
          author={manualAuthor}
          fallbackAuthorName={manualAuthor?.penName || manualAuthor?.name}
          masterSettings={effectiveCertMaster}
          existingRecord={effectiveBookCerts[selectedProject.id] ?? null}
          onSaveMasterSettings={handleSaveCertMaster}
          onSaveBookCertificate={handleSaveCertForBook}
        />
      </section>
    );
  }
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

    const stepMap: Record<string, AdminBookSectionId> = {
      manuscript: 'manuscript',
      'proof-approval': 'manuscript',
      draft: 'manuscript',
      'final-approval': 'manuscript',
      cover: 'cover',
      'cover-idea': 'cover',
      'cover-approval': 'cover',
      isbn: 'isbn',
      'author-copies': 'author-copies',
      'published-links': 'published-links',
      publishing: 'published-links',
      certificate: 'certificate',
    };
    const activeSection: AdminBookSectionId =
      (initialTab && stepMap[initialTab]) ||
      stepMap[summary.currentStage] ||
      'manuscript';
    const activeStage = activeSection;
    const currentIdx = ADMIN_BOOK_SECTIONS.findIndex((s) => s.id === activeSection);
    const prevSection = currentIdx > 0 ? ADMIN_BOOK_SECTIONS[currentIdx - 1] : null;
    const nextSection =
      currentIdx >= 0 && currentIdx < ADMIN_BOOK_SECTIONS.length - 1
        ? ADMIN_BOOK_SECTIONS[currentIdx + 1]
        : null;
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

        {/* 5. Five consolidated filled-pill sections */}
        <nav
          role="tablist"
          aria-label="Book project sections"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#DCE4EF] bg-[#F1F5F9] p-1.5"
        >
          {ADMIN_BOOK_SECTIONS.map((sec) => {
            const isSelected = activeSection === sec.id;
            const stepDone =
              (sec.id === 'manuscript' &&
                summary.stages.manuscript.status === 'done' &&
                summary.stages.draft.status === 'done') ||
              (sec.id === 'cover' && summary.stages.cover.status === 'done') ||
              (sec.id === 'isbn' && summary.stages.isbn.status === 'done') ||
              (sec.id === 'author-copies' &&
                ['not_applicable', 'dispatched', 'delivered'].includes(
                  prod.publishing.authorCopiesDispatch?.status ?? '',
                )) ||
              (sec.id === 'published-links' && summary.stages.publishing.status === 'done') ||
              (sec.id === 'certificate' &&
                effectiveBookCerts[selectedProject.id]?.status === 'issued');

            return (
              <button
                key={sec.id}
                type="button"
                role="tab"
                id={`book-stage-tab-${sec.id}`}
                aria-selected={isSelected}
                aria-controls={`book-stage-panel-${sec.id}`}
                onClick={() => handleStageSelect(sec.id)}
                className={`inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition cursor-pointer ${
                  isSelected
                    ? 'bg-[#0A2A66] text-white shadow-sm'
                    : stepDone
                      ? 'bg-[#ECFDF5] text-[#166534] hover:bg-[#DCFCE7]'
                      : 'text-[#334155] hover:bg-white'
                }`}
              >
                <span
                  className={`grid size-5 place-items-center rounded-full text-xs font-bold ${
                    isSelected
                      ? 'bg-white/20 text-white'
                      : stepDone
                        ? 'bg-[#166534] text-white'
                        : 'bg-[#E2E8F0] text-[#475569]'
                  }`}
                >
                  {stepDone ? <Check className="size-3" /> : sec.order}
                </span>
                <span className="whitespace-nowrap">{sec.label}</span>
              </button>
            );
          })}
        </nav>

        {/* 6. Active section workspace */}
        <div
          role="tabpanel"
          id={`book-stage-panel-${activeSection}`}
          aria-labelledby={`book-stage-tab-${activeSection}`}
          className="book-workspace__stage-panel"
        >
          {activeSection === 'manuscript' && (
            <ManuscriptStageView
              project={selectedProject}
              author={author}
              projects={state}
              submissions={submissions}
              summary={summary}
              draftParts={prod.draftParts}
              onChangeDraftParts={handlePreviewDraftPartsChange}
              onProductionUpdated={handleProductionUpdated}
              onPushNotification={demo ? pushPreviewNotification : undefined}
              active={active}
              demo={demo}
              publishingApi={publishingApi}
              onUpdateProjects={onChange}
              onUpdateSubmissions={onSubmissionsChange}
              onPersistedProject={onPersistedProject}
            />
          )}

          {activeSection === 'cover' && (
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

          {activeSection === 'isbn' && (
            <IsbnStageView
              project={selectedProject}
              author={author}
              projects={state}
              isbnRecords={prod.isbnByEdition}
              onChangeIsbnRecords={handlePreviewIsbnChange}
              onProductionUpdated={handleProductionUpdated}
              onPushNotification={demo ? pushPreviewNotification : undefined}
              onUpdateProjects={onChange}
              onPersistedProject={onPersistedProject}
              active={active}
              demo={demo}
              publishingApi={publishingApi}
            />
          )}

          {activeSection === 'author-copies' && (
            <AuthorCopiesStageView
              project={selectedProject}
              publishingProgress={prod.publishing}
              onChangePublishingProgress={handlePreviewPublishingChange}
              onProductionUpdated={handleProductionUpdated}
              demo={demo}
              publishingApi={publishingApi}
            />
          )}

          {activeSection === 'published-links' && (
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

          {activeSection === 'certificate' && (
            <BookCertificateStudioPanel
              key={selectedProject.id}
              project={selectedProject}
              author={author}
              fallbackAuthorName={author?.penName || author?.name}
              isbnRecords={prod.isbnByEdition}
              masterSettings={effectiveCertMaster}
              existingRecord={effectiveBookCerts[selectedProject.id] ?? null}
              onSaveMasterSettings={handleSaveCertMaster}
              onSaveBookCertificate={handleSaveCertForBook}
            />
          )}
        </div>

        {/* 7. Clean Previous / Next navigation bar (no 404 details or informational text blocks) */}
        <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-4">
          {prevSection ? (
            <Button
              type="button"
              variant="secondary"
              leadingIcon={<ArrowLeft className="size-4" />}
              onClick={() => handleStageSelect(prevSection.id)}
            >
              Previous: {prevSection.label}
            </Button>
          ) : (
            <span />
          )}

          {nextSection && (
            <Button
              type="button"
              variant="primary"
              trailingIcon={<ArrowRight className="size-4" />}
              onClick={() => handleStageSelect(nextSection.id)}
            >
              Next: {nextSection.label}
            </Button>
          )}
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Projects Directory (#/projects or filtered view)                         */
  /* ------------------------------------------------------------------------ */
  const matchesProjectTab = (project: Project, tabKey: string) => {
    const summary = summariesById.get(project.id);
    if (
      tabKey === 'active' &&
      (project.state !== 'active' || project.publishedDemo || project.manualPublication)
    ) {
      return false;
    }
    if (tabKey === 'on-hold' && project.state !== 'on_hold') return false;
    if (
      tabKey === 'completed' &&
      !project.publishedDemo &&
      !project.manualPublication &&
      project.state !== 'archived'
    ) {
      return false;
    }
    if (tabKey === 'needs-attention') {
      if (project.state !== 'active' || project.publishedDemo || project.manualPublication) {
        return false;
      }
      if (!summary?.hasAttentionItem) return false;
    }
    return true;
  };

  const tabCounts = {
    all: state.length,
    active: state.filter((p) => matchesProjectTab(p, 'active')).length,
    attention: state.filter((p) => matchesProjectTab(p, 'needs-attention')).length,
    hold: state.filter((p) => matchesProjectTab(p, 'on-hold')).length,
    completed: state.filter((p) => matchesProjectTab(p, 'completed')).length,
  };

  const filteredProjects = state.filter((project) => {
    if (directoryFilter && !matchesProjectTab(project, directoryFilter)) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const authorName = (authorMap.get(project.authorId)?.name ?? '').toLowerCase();
    return (
      project.title.toLowerCase().includes(q) ||
      authorName.includes(q) ||
      project.id.toLowerCase().includes(q)
    );
  });

  const directoryHeading = directoryFilter ? FILTER_TITLES[directoryFilter] : 'All Books';

  return (
    <div className="space-y-4">
      <AdminModuleStrip
        ariaLabel="Book project filters"
        tabs={[
          {
            id: 'all',
            label: 'All Books',
            count: tabCounts.all,
            active: !directoryFilter && !isStudioOpen,
            onSelect: () => navigate(''),
          },
          {
            id: 'active',
            label: 'Active',
            count: tabCounts.active,
            active: directoryFilter === 'active',
            onSelect: () => navigate('active'),
          },
          {
            id: 'needs-attention',
            label: 'Needs Attention',
            count: tabCounts.attention,
            active: directoryFilter === 'needs-attention',
            onSelect: () => navigate('needs-attention'),
          },
          {
            id: 'on-hold',
            label: 'On Hold',
            count: tabCounts.hold,
            active: directoryFilter === 'on-hold',
            onSelect: () => navigate('on-hold'),
          },
          {
            id: 'completed',
            label: 'Completed',
            count: tabCounts.completed,
            active: directoryFilter === 'completed',
            onSelect: () => navigate('completed'),
          },
        ]}
        actions={
          <>
            <button
              type="button"
              aria-label="Studio"
              title="Studio — Certificates & Design Templates"
              onClick={() => navigate(isStudioOpen ? '' : 'studio')}
              className={`grid size-10 place-items-center rounded-xl transition cursor-pointer ${
                isStudioOpen
                  ? 'bg-[#0A2A66] text-white shadow-xs'
                  : 'border border-[#CBD5E1] bg-white text-[#0A2A66] hover:bg-[#EEF3FB]'
              }`}
            >
              <Sparkles className="size-4" />
            </button>
            <NotificationBell
              notifications={adminNotifications}
              onSelect={handleSelectNotification}
              onMarkAllRead={handleMarkAllNotificationsRead}
            />
            {(demo || (publishingApi?.configured && onPersistedProject)) && (
              <Button
                type="button"
                size="sm"
                variant="primary"
                leadingIcon={<Plus className="size-4" />}
                onClick={() => navigate('new')}
              >
                New book
              </Button>
            )}
          </>
        }
      />

      {isStudioOpen ? (
        <ProjectDesignStudioView
          certificateSettings={effectiveCertMaster}
          onSaveCertificateSettings={handleSaveCertMaster}
          onBackToProjects={() => navigate('')}
        />
      ) : (
      <section
        aria-label={directoryHeading}
        className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <BookOpen className="size-4" />
            </span>
            <h2 className="text-sm font-semibold text-[#0F172A]">{directoryHeading}</h2>
            <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0A2A66] ring-1 ring-[#CBD5E1]">
              {filteredProjects.length}
            </span>
          </div>
        </div>

        <div className="border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3.5">
          <Input
            type="search"
            aria-label="Search books by title or author"
            placeholder="Search books by title, author, or project ID…"
            leadingIcon={<Search className="size-3.5" />}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {filteredProjects.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <BookOpen className="mx-auto size-6 text-[#64748B]" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#0F172A]">No books match this view</p>
            <p className="text-xs text-[#64748B]">
              {query
                ? 'Clear the search box to see all books in this queue.'
                : 'Books in production appear here automatically.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#EEF2F6]">
            {filteredProjects.map((project) => {
              const author = authorMap.get(project.authorId);
              const summary = summariesById.get(project.id)!;
              const prod = getProductionForProject(project);
              const coverUrl =
                (prod.cover.approvedSlot && prod.cover.samples[prod.cover.approvedSlot]?.previewUrl) ||
                prod.cover.samples.option_1.previewUrl ||
                null;

              return (
                <li key={project.id}>
                  <button
                    type="button"
                    onClick={() => navigate(project.id, summary.currentStage)}
                    className="grid w-full grid-cols-1 items-center gap-4 px-5 py-4 text-left transition hover:bg-[#F8FAFC] cursor-pointer md:grid-cols-[minmax(220px,1.5fr)_minmax(130px,0.8fr)_minmax(140px,0.8fr)_minmax(160px,1fr)_auto]"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <BookCoverArt
                        title={project.title}
                        authorName={author?.name ?? ''}
                        imageUrl={coverUrl}
                        size="thumb"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="truncate text-sm font-bold text-[#0F172A]">
                          {project.title}
                        </div>
                        <div className="truncate text-xs text-[#64748B]">
                          {author?.name ?? project.authorId} ·{' '}
                          <span className="font-mono">{project.id}</span>
                        </div>
                      </div>
                    </div>

                    <div>
                      <span className="block text-[11px] font-medium text-[#64748B]">
                        Current stage
                      </span>
                      <span className="text-xs font-semibold text-[#0F172A]">
                        {project.manualPublication ? 'Published' : summary.currentStageLabel}
                      </span>
                    </div>

                    {project.manualPublication ? (
                      <div className="text-xs font-medium capitalize text-[#475569] md:col-span-2">
                        {project.editions.map((e) => e.format).join(' · ')}
                      </div>
                    ) : (
                      <>
                        <div>
                          <span className="block text-[11px] font-medium text-[#64748B]">
                            Progress
                          </span>
                          <div className="mt-0.5 flex items-center gap-2">
                            <span className="text-xs font-semibold tabular-nums text-[#0F172A]">
                              {summary.completedStages} / {summary.totalStages}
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

                        <div>
                          <span className="block text-[11px] font-medium text-[#64748B]">
                            Pending action
                          </span>
                          <span
                            className={
                              summary.hasAttentionItem
                                ? 'text-xs font-semibold text-[#B45309]'
                                : 'text-xs font-medium text-[#334155]'
                            }
                          >
                            {summary.pendingAction}
                          </span>
                        </div>
                      </>
                    )}

                    <div className="flex items-center justify-end gap-2">
                      {summary.expectedCompletion && (
                        <span className="text-xs tabular-nums text-[#64748B]">
                          {summary.expectedCompletion}
                        </span>
                      )}
                      <span className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0A2A66]">
                        Open
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}
    </div>
  );
}
