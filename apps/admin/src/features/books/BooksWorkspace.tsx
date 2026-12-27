import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AgreementState } from '../agreements/agreementModel';
import type { AuthorRef, ProjectState } from '../projects/projectModel';
import { getPreviewBookProduction } from '../projects/bookProductionPreviewStore';
import type { BookProductionState } from '../projects/bookProductionModel';
import type { ExternalToolsConfig } from '../../domain/externalTools';
import type { CommercialState } from '../commercial/types';
import type { CommercialOperationsAdapter } from '../../backend/commercialOperations';
import type { OpsState } from './distributionModel';
import {
  archiveBookListing,
  deriveCatalogueBooks,
  prepareListingDraft,
  publishListingDraftToOps,
  readCatalogueExtensionState,
  createEmptyCatalogueExtensionState,
  restoreArchivedListing,
  saveCatalogueExtensionState,
  saveListingDraftChanges,
} from './catalogueModel';
import type {
  BookListingDraft,
  BooksCatalogueExtensionState,
  CatalogueBookRecord,
  CatalogueStage,
  EditionListingDraft,
} from './catalogueModel';
import { BookCatalogueDirectory } from './BookCatalogueDirectory';
import { BookProfileWorkspace } from './BookProfileWorkspace';
import { BookListingEditor } from './BookListingEditor';
import { BookInventoryWorkspace } from './BookInventoryWorkspace';
import { BookStorefrontWorkspace } from './BookStorefrontWorkspace';
import { Button, EmptyState, InlineFeedback } from '../../design-system';

export interface BooksWorkspaceProps {
  state: OpsState;
  projects: ProjectState;
  authors: AuthorRef[];
  agreements?: AgreementState;
  commercial: CommercialState;
  externalTools: ExternalToolsConfig;
  previewMode?: boolean;
  publishingApi?: import('../../backend/publishingOperations').PublishingOperationsAdapter;
  commercialApi?: CommercialOperationsAdapter;
  getBearerToken?: () => Promise<string | null>;
  defaultActor?: string;
  onCommercialChange?: (next: CommercialState) => void;
  onChange: (next: OpsState) => void | Promise<void>;
  selected: string;
  initialTab?: string;
  navigate: (bookId?: string, tab?: string) => void;
  onOpenProject?: (projectId: string) => void;
}

const CATALOGUE_API_BASE_URL =
  (import.meta.env.VITE_CATALOGUE_API_URL as string | undefined)?.trim() ?? '';

export default function BooksWorkspace({
  state,
  projects,
  authors,
  agreements = [],
  externalTools,
  previewMode = true,
  publishingApi,
  getBearerToken,
  defaultActor = 'Coordinator',
  onChange,
  selected,
  initialTab = '',
  navigate,
  onOpenProject,
}: BooksWorkspaceProps) {
  const [ext, setExt] = useState<BooksCatalogueExtensionState>(()=>previewMode?readCatalogueExtensionState():createEmptyCatalogueExtensionState());
  const [catalogueTab, setCatalogueTab] = useState<CatalogueStage>('ready_to_list');
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger' | 'info'; message: string } | null>(
    null,
  );

  const updateExt = useCallback((next: BooksCatalogueExtensionState) => {
    setExt(next);
    if(previewMode)saveCatalogueExtensionState(next);
  }, [previewMode]);

  // Automatically read production completion states from Projects without manual Books registration
  const productionByProject = useMemo(() => {
    const map: Record<string, BookProductionState | null> = {};
    for (const p of projects) {
      map[p.id] = previewMode ? getPreviewBookProduction(p, state) : null;
    }
    return map;
  }, [projects, state, previewMode]);

  const catalogueBooks = useMemo(
    () =>
      deriveCatalogueBooks({
        projects,
        authors,
        ops: state,
        agreements,
        ext,
        productionByProject,
      }),
    [projects, authors, state, agreements, ext, productionByProject],
  );

  // Pick a sensible initial tab when current tab has 0 books and another tab has books (only on initial mount)
  useEffect(() => {
    if (catalogueBooks.length === 0) return;
    const hasCurrent = catalogueBooks.some((b) => b.stage === catalogueTab);
    if (!hasCurrent) {
      const firstPopulated = (
        ['ready_to_list', 'new_listings', 'live', 'archived'] as CatalogueStage[]
      ).find((stage) => catalogueBooks.some((b) => b.stage === stage));
      if (firstPopulated) setCatalogueTab(firstPopulated);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogueBooks.length]);

  const normalizedSection = useMemo(() => {
    if (
      selected === 'inventory' ||
      selected === 'printing' ||
      selected === 'reprints' ||
      selected === 'quality-control'
    ) {
      return 'inventory' as const;
    }
    if (selected === 'storefront') {
      return 'storefront' as const;
    }
    if (
      !selected ||
      selected === 'catalogue' ||
      selected === 'publication' ||
      selected === 'isbn-editions'
    ) {
      return 'catalogue' as const;
    }
    return 'book_record' as const;
  }, [selected]);

  const activeBook = useMemo(() => {
    if (normalizedSection !== 'book_record') return null;
    return (
      catalogueBooks.find((b) => b.bookId === selected || b.projectId === selected) ?? null
    );
  }, [normalizedSection, catalogueBooks, selected]);

  const handlePrepareListing = useCallback(
    (book: CatalogueBookRecord) => {
      setNotice(null);
      const { ext: nextExt } = prepareListingDraft(ext, book, new Date().toISOString());
      updateExt(nextExt);
      setCatalogueTab('new_listings');
      navigate(book.bookId, 'edit');
    },
    [ext, updateExt, navigate],
  );

  const handleEditListing = useCallback(
    (book: CatalogueBookRecord) => {
      setNotice(null);
      const { ext: nextExt } = prepareListingDraft(ext, book, new Date().toISOString());
      updateExt(nextExt);
      navigate(book.bookId, 'edit');
    },
    [ext, updateExt, navigate],
  );

  const [loaded, setLoaded] = useState('');
  const [draftError, setDraftError] = useState('');
  const [retry, setRetry] = useState(0);
  const draftSession = useRef({id:'', revision:0, tail:Promise.resolve()});
  const projectId = activeBook?.projectId;
  const authorId = activeBook?.authorId;
  useEffect(() => {
    setLoaded('');
    setDraftError('');
    if (previewMode || !projectId || !authorId || !publishingApi) return;
    let current = true;
    const session = {id:projectId, revision:0, tail:Promise.resolve()};
    draftSession.current = session;
    publishingApi.listingDraft(authorId,projectId).then(({draft,revision})=>{
      if (!current) return;
      if (!Number.isInteger(revision) || (draft && draft.projectId!==projectId)) throw Error('Invalid draft response.');
      session.revision = revision;
      if (draft) setExt(old=>({...old,drafts:{...old.drafts,[draft.bookId]:draft}}));
      setLoaded(projectId);
    }).catch(()=>{if (current) setDraftError('Unable to load the saved listing. Retry before editing.');});
    return ()=>{current=false; session.id='';};
  }, [previewMode,projectId,authorId,publishingApi,retry]);

  const handleAutosaveDraft = useCallback(async (draft: BookListingDraft) => {
    if (previewMode) {
      setExt(old=>{
        const next = saveListingDraftChanges(old,draft,new Date().toISOString());
        saveCatalogueExtensionState(next);
        return next;
      });
      return;
    }
    const session = draftSession.current;
    if (!publishingApi || !authorId || session.id!==draft.projectId) throw Error('Reload the listing before saving.');
    const write = session.tail.then(async ()=>{
      if (!session.id) throw Error('Listing changed.');
      const result = await publishingApi.listingDraft(authorId,draft.projectId,{revision:session.revision,draft});
      if (result.revision!==session.revision+1 || result.draft?.bookId!==draft.bookId) throw Error('Draft save was not confirmed.');
      session.revision=result.revision;
      if (session.id) setExt(old=>({...old,drafts:{...old.drafts,[draft.bookId]:result.draft!}}));
    });
    session.tail=write.catch(()=>{});
    return write;
  },[previewMode,publishingApi,authorId]);

  const handlePublishDraft = useCallback(
    async (book: CatalogueBookRecord, draft: BookListingDraft) => {
      setNotice(null);
      const project = projects.find((p) => p.id === book.projectId);
      const author = authors.find((a) => a.id === book.authorId);
      if (!project || !author) {
        throw new Error('Linked project or author record could not be found.');
      }
      const { ops: nextOps, ext: nextExt } = publishListingDraftToOps({
        ops: state,
        ext,
        project,
        author,
        book,
        draft,
        at: new Date().toISOString(),
      });
      if (!previewMode) {
        if (!nextOps.catalogue.some(c=>c.projectId===project.id && c.state==='published_demo'))
          throw Error('Select at least one edition to list.');
        await handleAutosaveDraft(draft);
      }
      await onChange(nextOps);
      updateExt(nextExt);
      setCatalogueTab('live');
      setNotice({ tone: 'success', message: `${book.title} is now live in Catalogue.` });
      navigate(book.bookId);
    },
    [projects, authors, state, ext, onChange, updateExt, navigate, previewMode, handleAutosaveDraft],
  );

  const handlePublishFromDirectory = useCallback(
    async (book: CatalogueBookRecord) => {
      const { ext: nextExt, draft } = prepareListingDraft(ext, book, new Date().toISOString());
      updateExt(nextExt);
      try {
        if (!previewMode) {
          setNotice({
            tone: 'info',
            message:
              'Review the saved listing in the editor before publishing.',
          });
          navigate(book.bookId, 'edit');
          return;
        }
        await handlePublishDraft(book, draft);
      } catch (err) {
        setNotice({
          tone: 'danger',
          message: err instanceof Error ? err.message : 'Complete required listing fields before publishing.',
        });
        navigate(book.bookId, 'edit');
      }
    },
    [ext, updateExt, previewMode, handlePublishDraft, navigate],
  );

  const handleSaveProfileEditionsAndChannels = useCallback(
    (
      book: CatalogueBookRecord,
      patch: {
        editions: Record<string, EditionListingDraft>;
        channels: BookListingDraft['channels'];
        storefrontVisible: boolean;
      },
    ) => {
      const { draft } = prepareListingDraft(ext, book, new Date().toISOString());
      const nextDraft: BookListingDraft = {
        ...draft,
        editions: patch.editions,
        channels: patch.channels,
        storefrontVisible: patch.storefrontVisible,
        publishedLive: book.stage === 'live' ? true : draft.publishedLive,
      };
      return handleAutosaveDraft(nextDraft);
    },
    [ext, handleAutosaveDraft],
  );

  const handleArchiveBook = useCallback(
    async (book: CatalogueBookRecord, reason: string) => {
      const project = projects.find((p) => p.id === book.projectId);
      if (!project) return;
      const { ops: nextOps, ext: nextExt } = archiveBookListing({
        ops: state,
        ext,
        project,
        book,
        reason,
        at: new Date().toISOString(),
      });
      if (!previewMode && !nextOps.catalogue.some(c=>c.projectId===project.id))
        throw Error('Only saved catalogue entries can be archived.');
      await onChange(nextOps);
      updateExt(nextExt);
      setCatalogueTab('archived');
      setNotice({ tone: 'info', message: `${book.title} moved to Archived.` });
      navigate('');
    },
    [projects, state, ext, onChange, updateExt, navigate, previewMode],
  );

  const handleRestoreBook = useCallback(
    async (book: CatalogueBookRecord) => {
      const project = projects.find((p) => p.id === book.projectId);
      if (!project) return;
      const { ops: nextOps, ext: nextExt } = restoreArchivedListing({
        ops: state,
        ext,
        project,
        book,
        at: new Date().toISOString(),
      });
      try {
        if (!previewMode && !nextOps.catalogue.some(c=>c.projectId===project.id && c.state==='draft'))
          throw Error('No archived catalogue entry is available to restore.');
        await onChange(nextOps);
      }
      catch (error) {
        setNotice({tone:'danger',message:error instanceof Error ? error.message : 'Restore failed.'});
        return;
      }
      updateExt(nextExt);
      setCatalogueTab('new_listings');
      setNotice({ tone: 'success', message: `${book.title} restored to New Listings.` });
    },
    [projects, state, ext, onChange, updateExt, previewMode],
  );

  // 1. Inventory submenu
  if (normalizedSection === 'inventory') {
    return (
      <BookInventoryWorkspace
        projects={projects}
        authors={authors}
        ops={state}
        ext={previewMode?ext:createEmptyCatalogueExtensionState()}
        previewMode={previewMode}
        defaultActor={defaultActor}
        onOpsChange={onChange}
        onExtChange={updateExt}
        onOpenBook={(bookId) => navigate(bookId)}
      />
    );
  }

  // 2. Storefront submenu
  if (normalizedSection === 'storefront') {
    return (
      <BookStorefrontWorkspace
        books={catalogueBooks}
        ext={ext}
        externalTools={externalTools}
        previewMode={previewMode}
        catalogueApiBaseUrl={CATALOGUE_API_BASE_URL}
        getBearerToken={getBearerToken}
        onExtChange={updateExt}
        onOpenBook={(bookId) => navigate(bookId)}
      />
    );
  }

  // 3. Dedicated full-width Book Workspace or Listing Editor (directory hidden)
  if (normalizedSection === 'book_record') {
    if (!activeBook) {
      return (
        <EmptyState
          title="Book record unavailable"
          description="Only projects with completed production or existing catalogue records appear in Books."
        />
      );
    }

    if (!previewMode && loaded!==activeBook.projectId) {
      return <section>
        <Button onClick={()=>navigate('')}>Back to Books</Button>
        <p role={draftError?'alert':'status'}>{draftError || 'Loading saved listing…'}</p>
        {draftError && <Button onClick={()=>setRetry(value=>value+1)}>Retry</Button>}
      </section>;
    }
    if (initialTab === 'edit') {
      const existingDraft =
        ext.drafts[activeBook.bookId] ??
        prepareListingDraft(ext, activeBook, new Date().toISOString()).draft;

      return (
        <BookListingEditor
          book={activeBook}
          initialDraft={existingDraft}
          previewMode={previewMode}
          catalogueApiConfigured={Boolean(CATALOGUE_API_BASE_URL)}
          onBack={() => navigate('')}
          onAutosaveDraft={handleAutosaveDraft}
          onPublish={(draft) => handlePublishDraft(activeBook, draft)}
        />
      );
    }

    return (
      <div className="space-y-4">
        {notice && <InlineFeedback tone={notice.tone} message={notice.message} />}
        <BookProfileWorkspace
          book={activeBook}
          onBack={() => navigate('')}
          onEditListing={() => handleEditListing(activeBook)}
          onOpenProject={(projectId) => {
            if (onOpenProject) onOpenProject(projectId);
            else location.hash = `/projects/${encodeURIComponent(projectId)}/overview`;
          }}
          onSaveEditionsAndChannels={(patch) =>
            handleSaveProfileEditionsAndChannels(activeBook, patch)
          }
          onArchive={(reason) => handleArchiveBook(activeBook, reason)}
          onRestore={() => handleRestoreBook(activeBook)}
        />
      </div>
    );
  }

  // 4. Default Catalogue directory with 4 internal underline tabs
  return (
    <div className="space-y-4">
      {notice && <InlineFeedback tone={notice.tone} message={notice.message} />}
      <BookCatalogueDirectory
        books={catalogueBooks}
        activeTab={catalogueTab}
        onTabChange={setCatalogueTab}
        onSelectBook={(bookId) => navigate(bookId)}
        onPrepareListing={handlePrepareListing}
        onEditListing={handleEditListing}
        onPreviewListing={(book) => navigate(book.bookId, 'edit')}
        onPublishListing={handlePublishFromDirectory}
        onRestoreListing={handleRestoreBook}
      />
    </div>
  );
}
