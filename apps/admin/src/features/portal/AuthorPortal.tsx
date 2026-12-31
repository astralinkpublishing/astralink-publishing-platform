import { PublishingTracker } from '../../../../main/src/components/publish/PublishingTracker';
import { AstralinkLoader } from '../../../../main/src/components/common/AstralinkLoader';
import AuthorPaymentBalance from '../commercial/components/AuthorPaymentBalance';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { CommercialOperationsAdapter } from '../../backend/commercialOperations';
import { ConnectedPayments } from '../commercial/components/ConnectedCommercial';
import AgreementPaymentSummaryPanel from '../commercial/components/AgreementPaymentSummaryPanel';
import AgreementFinancialRecords from '../commercial/components/AgreementFinancialRecords';
import type {
  AgreementRequestStatus,
  AgreementReviewSummary,
  PublishingOperationsAdapter,
} from '../../backend/publishingOperations';
import AuthorProfilePage from './AuthorProfilePage';
import AuthorMyRoyaltiesView from '../royalties/AuthorMyRoyaltiesView';
import { readPreviewBookRoyaltyConfigs } from '../royalties/royaltySplitAndExport';
import type { BookRoyaltyConfigMap } from '../royalties/royaltySplitAndExport';
import {
  DEFAULT_CERTIFICATE_MASTER_SETTINGS,
  buildPublicVerificationUrl,
  readPreviewBookCertificates,
  readPreviewCertificateMasterSettings,
} from '../certificates/certificateModel';
import type {
  BookCertificateRecord,
  CertificateMasterSettings,
} from '../certificates/certificateModel';
import { downloadPublishingCertificatePdf } from '../certificates/certificateRenderer';
import { evaluateAuthorProfileCompletion } from '../authors/authorProfileModel';
import type { AuthorPortalProfilePatch } from '../authors/authorProfileModel';
import NotificationBell from '../projects/NotificationBell';
import type {
  BookProductionNotification,
  BookProductionState,
} from '../projects/bookProductionModel';
import {
  getPreviewBookProduction,
  markAllPreviewNotificationsRead,
  markPreviewNotificationRead,
  readPreviewNotifications,
  subscribePreviewProduction,
} from '../projects/bookProductionPreviewStore';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  ChevronDown,
  Download,
  ExternalLink,
  FolderOpen,
  Headphones,
  LogOut,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Send,
  User,
} from 'lucide-react';
import { AstralIcon } from '@/components/icons';
import {
  SIDEBAR_MODE_OPTIONS,
  toggleFocusModePref,
  transitionSidebarMode,
} from '@/app/shellNavigation';
import type { ShellPref } from '@/app/shellNavigation';
import { isolatedPreview } from '../../domain/preview';
import type { Author } from '../authors/crmModel';
import {
  authorStartAgreement,
  getAuthoritativePlan,
} from '../agreements/agreementModel';
import type { AgreementState, DemoAgreement } from '../agreements/agreementModel';
import { simulateProofDecision } from '../projects/projectModel';
import type { Project, ProjectState } from '../projects/projectModel';
import type { OpsState } from '../books/distributionModel';
import type { RoyaltyState } from '../royalties/royaltyModel';
import {
  categories as supportCategories,
  createTicket,
  simulateAuthorReply,
  states as supportStates,
} from '../support/supportModel';
import type {
  Category as SupportCategory,
  Priority as SupportPriority,
  SupportState,
  Ticket,
} from '../support/supportModel';
import AuthorAgreementCard, { PublishingTeamContactCard } from './AuthorAgreementCard';
import CanonicalAgreementReview from './CanonicalAgreementReview';
import type { AuthorProductionFocus } from './AuthorBookProductionPanel';
import { scopeAuthorPortalData } from './authorPortalModel';
import type { AuthorEarningsRow, AuthorProofItem } from './authorPortalModel';
import {
  buildAuthorBookDirectory,
  buildAuthorDocumentsList,
  deriveAdaptiveHomeModel,
  evaluateActivationPrerequisites,
  filterBooksByCategory,
  getEligibleDesktopNav,
  getEligibleMobileNav,
  getPortalNavIconName,
  getTimeBasedGreeting,
  isNavAllowed,
  readPortalShellPref,
  resolveAuthorAccountEligibility,
  writePortalShellPref,
} from './authorAccountModel';
import type {
  AuthorDocumentItem,
  BookDirectoryCategory,
  BookWorkspaceSectionId,
  PortalNavId,
} from './authorAccountModel';
import PortalAdaptiveSidebar from './components/PortalAdaptiveSidebar';
import UnifiedAccountSidebar, { type AccountMenuItem } from '../../../../main/src/components/account/UnifiedAccountSidebar';
import { ACCOUNT_PUBLISHING_PATH, publishingPlanHref, publishingSectionHref, readPublishingAgreement } from '../../../../main/src/lib/unifiedAccountRoutes';
import AuthorBookJourneyTracker, {
  computeJourneyTrackerState,
} from './components/AuthorBookJourneyTracker';
import PortalBookCover from './components/PortalBookCover';
import PortalBookWorkspace from './components/PortalBookWorkspace';
import PortalDashboardHome from './components/PortalDashboardHome';
import PortalDocumentsView from './components/PortalDocumentsView';
import PublishingPlansFlow from './components/PublishingPlansFlow';
import type { PreviewPlanRequestPayload } from './components/PublishingPlansFlow';
import {
  Button,
  Dialog,
  EmptyState,
  Input,
  Section,
  Select,
  Status,
  Textarea,
} from '@/design-system';
import type { CommercialState } from '../commercial/types';
import {
  RECEIVABLE_STATUS_LABELS,
  deriveAuthorPortalFinance,
  formatInrPaise,
} from '../finance/financeModel';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

export type PortalTab =
  | 'overview'
  | 'agreements'
  | 'projects'
  | 'royalties'
  | 'payments'
  | 'documents'
  | 'plans'
  | 'support'
  | 'profile';

export type SignedInPortalIdentity = {
  uid: string;
  displayName?: string | null;
  email?: string | null;
};

type Props = {
  /** Verified Author profile when activated or in preview; may be null for Registered Users / Publishing Applicants. */
  author?: Author | null;
  /** Firebase identity used when author is not yet linked to an activated workspace. */
  signedInUser?: SignedInPortalIdentity | null;
  /** True only when backend /api/v1/author-portal/profile confirmed an active workspace (or preview author). */
  hasVerifiedAuthorWorkspace?: boolean;
  allAuthors?: Author[];
  onSwitchAuthor?: (authorId: string) => void;
  projects: ProjectState;
  agreements: AgreementState;
  ops: OpsState;
  commercial?: CommercialState;
  onCommercialChange?: (next: CommercialState) => void;
  royalties: RoyaltyState;
  support: SupportState;
  connected: boolean;
  publishingApi?: PublishingOperationsAdapter;
  commercialApi?: CommercialOperationsAdapter;
  isAdminPreview?: boolean;
  loading?: boolean;
  syncError?: string;
  initialTab?: PortalTab;
  initialProjectId?: string;
  initialPlanId?: string;
  intakeUid?: string;
  onRefresh?: () => void;
  onExitToAdmin?: () => void;
  onSignOut?: () => void;
  onConfirmAgreement: (nextAgreements: AgreementState, updated: DemoAgreement) => void;
  onSignAgreement: (nextAgreements: AgreementState, updated: DemoAgreement) => void;
  onProofDecision: (nextProjects: ProjectState, updated: Project) => void;
  onCreateTicket: (nextSupport: SupportState, created: Ticket) => void;
  onReplyTicket: (nextSupport: SupportState, updated: Ticket) => void;
  onUpdateProfile?: (
    patch: AuthorPortalProfilePatch,
  ) => Promise<{ bankVerificationInvalidated: boolean }>;
};

const now = () => new Date().toISOString();

function mapInitialPortalTab(initialTab: PortalTab): {
  nav: PortalNavId;
  bookSection: BookWorkspaceSectionId;
} {
  if (initialTab === 'agreements') return { nav: 'books', bookSection: 'agreement' };
  if (initialTab === 'projects') return { nav: 'books', bookSection: 'progress' };
  if (initialTab === 'payments') return { nav: 'payments', bookSection: 'progress' };
  if (initialTab === 'royalties') return { nav: 'royalties', bookSection: 'progress' };
  if (initialTab === 'documents') return { nav: 'documents', bookSection: 'progress' };
  if (initialTab === 'plans') return { nav: 'plans', bookSection: 'progress' };
  if (initialTab === 'support') return { nav: 'support', bookSection: 'progress' };
  if (initialTab === 'profile') return { nav: 'profile', bookSection: 'progress' };
  return { nav: 'home', bookSection: 'progress' };
}


export default function AuthorPortal({
  author,
  signedInUser,
  hasVerifiedAuthorWorkspace,
  allAuthors,
  onSwitchAuthor,
  projects,
  agreements,
  ops,
  commercial,
  royalties,
  support,
  connected,
  publishingApi,
  commercialApi,
  isAdminPreview = false,
  loading = false,
  syncError = '',
  initialTab = 'overview',
  initialProjectId,
  initialPlanId,
  intakeUid,
  onRefresh,
  onExitToAdmin,
  onSignOut,
  onConfirmAgreement,
  onSignAgreement,
  onProofDecision,
  onCreateTicket,
  onReplyTicket,
  onUpdateProfile,
}: Props) {
  const effectiveAuthor: Author = useMemo(() => {
    if (author) return author;
    const displayName =
      signedInUser?.displayName?.trim() ||
      signedInUser?.email?.split('@')[0] ||
      'Astralink Account';
    return {
      id: signedInUser?.uid ? `USER-${signedInUser.uid.slice(0, 8)}` : 'ACCOUNT',
      name: displayName,
      title: '',
      status: 'Demo author' as const,
      portalEmail: signedInUser?.email ?? undefined,
    };
  }, [author, signedInUser]);

  const [requestedAgreement, setRequestedAgreement] = useState(() =>
    typeof window === 'undefined' || isAdminPreview ? undefined : readPublishingAgreement(window.location.search));
  const initialMapping = mapInitialPortalTab(initialTab);
  const pendingInitialLink = useRef(initialTab === 'overview' && !initialProjectId ? null : { tab: initialTab, projectId: initialProjectId });
  const [nav, setNav] = useState<PortalNavId>(initialMapping.nav);
  const [incomingPlanId,setIncomingPlanId]=useState(initialTab==='plans'?initialPlanId:undefined);
  const [profileOpened, setProfileOpened] = useState(initialMapping.nav === 'profile');
  useEffect(() => { if (nav === 'profile') setProfileOpened(true); }, [nav]);
  const [openBookId, setOpenBookId] = useState<string | null>(null);
  const [openRequestId, setOpenRequestId] = useState<string | null>(() =>
    initialTab === 'agreements' && requestedAgreement ? requestedAgreement : null,
  );
  const [trackerNewBook, setTrackerNewBook] = useState<boolean>(() => initialTab === 'plans');
  const [bookSection, setBookSection] = useState<BookWorkspaceSectionId>(
    initialMapping.bookSection,
  );
  const [bookSearch, setBookSearch] = useState('');
  const [bookCategory, setBookCategory] = useState<BookDirectoryCategory>('all');
  const [portalShellPref, setPortalShellPref] = useState<ShellPref>(() => readPortalShellPref());
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);

  useEffect(() => {
    writePortalShellPref(portalShellPref);
  }, [portalShellPref]);

  // Connected Phase 03 state (persisted backend agreement requests & reviews)
  const [connectedRequests, setConnectedRequests] = useState<AgreementRequestStatus[]>([]);
  const [connectedReviews, setConnectedReviews] = useState<AgreementReviewSummary[]>([]);
  const [connectedAgreementsLoaded, setConnectedAgreementsLoaded] = useState(
    !(connected && publishingApi?.configured),
  );

  // Per-book production cache (preview store + connected fetches)
  const [productionByProjectId, setProductionByProjectId] = useState<
    Record<string, BookProductionState | undefined>
  >({});

  const [downloadingId, setDownloadingId] = useState('');
  const [pendingProofConfirm, setPendingProofConfirm] = useState<{
    project: Project;
    proof: AuthorProofItem;
    decision: 'approved_demo' | 'changes_requested';
  } | null>(null);

  const [ticketProjectId, setTicketProjectId] = useState('');
  const [supportCompose, setSupportCompose] = useState(false);
  const [supportConversationId, setSupportConversationId] = useState<string | null>(null);
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketCategory, setTicketCategory] = useState<SupportCategory>('Publishing progress');
  const [ticketPriority, setTicketPriority] = useState<SupportPriority>('normal');
  const [ticketMessage, setTicketMessage] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [liveSupportTickets, setLiveSupportTickets] = useState<Ticket[] | null>(null);
  const [supportSubmitting, setSupportSubmitting] = useState(false);
  const [extraRoyaltyRows, setExtraRoyaltyRows] = useState<AuthorEarningsRow[]>([]);
  const [authorBookConfigs, setAuthorBookConfigs] = useState<BookRoyaltyConfigMap>(() =>
    readPreviewBookRoyaltyConfigs(),
  );
  const [authorCertificates, setAuthorCertificates] = useState<BookCertificateRecord[]>(() =>
    Object.values(readPreviewBookCertificates()).filter((c) => c.status === 'issued'),
  );
  const [authorCertMaster, setAuthorCertMaster] = useState<CertificateMasterSettings>(() =>
    readPreviewCertificateMasterSettings(),
  );

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [productionFocus, setProductionFocus] = useState<AuthorProductionFocus>(null);
  const [notifications, setNotifications] = useState<BookProductionNotification[]>([]);

  // Scroll restoration map across views & book directory <-> book workspace
  const scrollPositionsRef = useRef<Record<string, number>>({});
  const viewKey = openBookId ? `book:${openBookId}` : `nav:${nav}`;

  const restoreScrollFor = useCallback((targetKey: string, fallbackTop = 0) => {
    const targetY = scrollPositionsRef.current[targetKey] ?? fallbackTop;
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: targetY, behavior: 'auto' });
    });
  }, []);

  // Reuse the minute clock. A new timestamp on every render invalidates the
  // scoped book list when a production response updates component state.
  const [greetingTime, setGreetingTime] = useState(() => new Date());
  const atNow = greetingTime.toISOString();
  const isDemoMode = !connected || isolatedPreview;

  // Refresh canonical agreement records without treating a failed read as an empty account.
  const agreementReadSequence = useRef(0);
  const agreementPending = useRef<number | null>(null);
  const lastAgreementRead = useRef<number | undefined>(undefined);
  const [agreementSyncError,setAgreementSyncError]=useState('');
  const refreshConnectedAgreements = useCallback(async () => {
    if (agreementPending.current !== null) return;
    const sequence = ++agreementReadSequence.current;
    if (!connected || !publishingApi?.configured) {
      setConnectedAgreementsLoaded(true);
      return;
    }
    agreementPending.current = sequence;
    try {
      const [reqRes, revRes] = await Promise.all([
        publishingApi.listMyAgreementRequests(),
        publishingApi.listAgreementReviews().catch((err) => {
          if (err && typeof err === 'object' && 'status' in err && err.status === 403) {
            return { agreements: [], truncated: false };
          }
          throw err;
        }),
      ]);
      if(sequence!==agreementReadSequence.current)return;
      setConnectedRequests(reqRes.requests ?? []);
      setConnectedReviews(revRes.agreements ?? []);
      setAgreementSyncError('');
    } catch {
      if(sequence===agreementReadSequence.current)setAgreementSyncError('Agreement updates are temporarily unavailable. Refresh to retry.');
    } finally {
      if (sequence === agreementReadSequence.current) {
        agreementPending.current = null;
        lastAgreementRead.current = performance.now();
        setConnectedAgreementsLoaded(true);
      }
    }
  }, [connected, publishingApi]);

  useEffect(() => {
    void refreshConnectedAgreements();
    if(!connected||!publishingApi?.configured)return;
    const refreshVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (lastAgreementRead.current !== undefined && performance.now() - lastAgreementRead.current < 30_000) return;
      void refreshConnectedAgreements();
    };
    const timer=window.setInterval(refreshVisible,60000);
    window.addEventListener('focus',refreshVisible);
    return ()=>{
      agreementReadSequence.current++;
      agreementPending.current = null;
      lastAgreementRead.current = undefined;
      window.clearInterval(timer);
      window.removeEventListener('focus',refreshVisible);
    };
  }, [refreshConnectedAgreements,connected,publishingApi]);

  useEffect(() => {
    if (!connected || isAdminPreview || !publishingApi?.configured) {
      setLiveSupportTickets(null);
      return;
    }
    let alive = true;
    void publishingApi
      .listMySupportTickets()
      .then((res) => {
        if (alive) {
          setLiveSupportTickets(
            (res.items as unknown as Ticket[]).map((t) => ({ ...t, authorId: effectiveAuthor.id })),
          );
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [connected, isAdminPreview, publishingApi, nav, effectiveAuthor.id]);

  const effectiveSupport = liveSupportTickets ?? support;

  useEffect(() => {
    if (!connected || isAdminPreview || !publishingApi?.configured) {
      setAuthorCertificates(
        Object.values(readPreviewBookCertificates()).filter(
          (c) => c.status === 'issued' && c.authorId === effectiveAuthor.id,
        ),
      );
      setAuthorCertMaster(readPreviewCertificateMasterSettings());
      return;
    }
    let alive = true;
    void publishingApi
      .listMyAuthorCertificates()
      .then((res) => {
        if (!alive) return;
        if (Array.isArray(res?.items)) {
          setAuthorCertificates(res.items.filter((c) => c.status === 'issued'));
        }
        if (res?.masterSettings) {
          setAuthorCertMaster({
            ...DEFAULT_CERTIFICATE_MASTER_SETTINGS,
            ...res.masterSettings,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [connected, isAdminPreview, publishingApi, nav, effectiveAuthor.id]);

  useEffect(() => {
    if (!connected || isAdminPreview || !publishingApi?.configured) {
      setAuthorBookConfigs(readPreviewBookRoyaltyConfigs());
      return;
    }
    let alive = true;
    void publishingApi
      .listMyRoyaltyBookConfigs()
      .then((res) => {
        if (alive && Array.isArray(res?.items)) {
          const nextMap: BookRoyaltyConfigMap = {};
          for (const item of res.items) {
            if (item?.projectId) nextMap[item.projectId] = item;
          }
          setAuthorBookConfigs(nextMap);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [connected, isAdminPreview, publishingApi, nav, effectiveAuthor.id]);

  useEffect(() => {
    if (!connected || isAdminPreview || !publishingApi?.configured) {
      setExtraRoyaltyRows([]);
      return;
    }
    let alive = true;
    void publishingApi
      .readExistingRoyalties()
      .then((res) => {
        if (alive && res?.active && Array.isArray(res.statements)) {
          setExtraRoyaltyRows(
            res.statements.map((r) => ({
              ...r,
              bookTitle:
                r.bookTitle || (r as unknown as { title?: string }).title || 'Published Title',
            })),
          );
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [connected, isAdminPreview, publishingApi, nav, effectiveAuthor.id]);

  const scoped = useMemo(
    () =>
      scopeAuthorPortalData({
        author: effectiveAuthor,
        projects,
        agreements,
        ops,
        royalties,
        support: effectiveSupport,
        selectedProjectId: openBookId ?? undefined,
        demo: isDemoMode,
        atNow,
      }),
    [effectiveAuthor, projects, agreements, ops, royalties, effectiveSupport, openBookId, isDemoMode, atNow],
  );

  const mergedPortalRoyaltyStatements = useMemo(() => {
    const byId = new Map<string, AuthorEarningsRow>();
    for (const row of scoped.earnings.allStatements) byId.set(row.id, row);
    for (const row of extraRoyaltyRows) {
      if (!byId.has(row.id)) byId.set(row.id, row);
    }
    return Array.from(byId.values());
  }, [scoped.earnings.allStatements, extraRoyaltyRows]);

  // Sync preview book production states for all owned books so My Books shows accurate 6-stage progress & covers
  useEffect(() => {
    if (!isDemoMode) return;
    const syncPreviewProd = () => {
      const next: Record<string, BookProductionState> = {};
      for (const b of scoped.books) {
        next[b.id] = getPreviewBookProduction(b, ops);
      }
      setProductionByProjectId(next);
    };
    syncPreviewProd();
    return subscribePreviewProduction(syncPreviewProd);
  }, [isDemoMode, scoped.books, ops]);

  // Refresh the shelf only when the signed-in scope or its project IDs change.
  // Opening a book still fetches its latest details in the journey tracker.
  const productionIds = JSON.stringify(
    [...new Set(scoped.books.filter(book => !book.manualPublication).map(book => book.id))].sort(),
  );
  useEffect(() => {
    if (!connected || !publishingApi?.configured || productionIds === '[]') return;
    const ids: string[] = JSON.parse(productionIds);
    let cancelled = false;
    void Promise.all(
      ids.map(id =>
        publishingApi
          .getProduction(id)
          .then((res) => [id, res] as const)
          .catch(() => [id, undefined] as const),
      ),
    ).then((entries) => {
      if (cancelled) return;
      setProductionByProjectId((prev) => {
        const next = { ...prev };
        for (const [id, state] of entries) {
          if (state) next[id] = state;
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [connected, publishingApi, effectiveAuthor.id, productionIds]);

  const handleProductionLoaded = useCallback((projectId: string, state: BookProductionState) => {
    setProductionByProjectId((prev) =>
      prev[projectId] === state ? prev : { ...prev, [projectId]: state },
    );
  }, []);

  const authorFinanceRecords = useMemo(
    () =>
      commercial
        ? deriveAuthorPortalFinance({
            authorId: effectiveAuthor.id,
            commercial,
            projects: scoped.books,
            agreements: agreements.filter((a) => a.authorId === effectiveAuthor.id),
            todayIso: atNow.slice(0, 10),
          })
        : [],
    [effectiveAuthor.id, commercial, scoped.books, agreements, atNow],
  );

  const verifiedWorkspace = hasVerifiedAuthorWorkspace ?? Boolean(author);

  const eligibility = useMemo(
    () =>
      resolveAuthorAccountEligibility({
        hasVerifiedAuthorWorkspace: verifiedWorkspace,
        connected,
        books: scoped.books,
        agreements: agreements.filter((a) => a.authorId === effectiveAuthor.id),
        connectedRequests,
        connectedReviews,
        financeRecords: authorFinanceRecords,
      }),
    [
      verifiedWorkspace,
      connected,
      scoped.books,
      agreements,
      effectiveAuthor.id,
      connectedRequests,
      connectedReviews,
      authorFinanceRecords,
    ],
  );

  // Enforce menu eligibility — never allow navigating to ineligible views
  useEffect(() => {
    if (!isNavAllowed(nav, eligibility)) {
      if (nav === 'books' && eligibility.state === 'publishing_applicant') {
        setNav('agreement');
      } else {
        setNav('home');
      }
      setOpenBookId(null);
    }
  }, [nav, eligibility]);

  // Deep links never grant eligibility. Wait for the authoritative account state and
  // author-scoped project list, then honor the destination once.
  useEffect(() => {
    const requested = pendingInitialLink.current;
    if (!requested) return;
    const mapping = mapInitialPortalTab(requested.tab);
    const target = requested.tab === 'agreements' && (requestedAgreement || eligibility.state === 'publishing_applicant')
      ? 'agreement' : mapping.nav;
    if (!isNavAllowed(target, eligibility)) return;
    if (requested.projectId && target === 'books') {
      if (!scoped.books.some(book => book.id === requested.projectId)) return;
      setOpenBookId(requested.projectId);
    }
    pendingInitialLink.current = null;
    setNav(target);
    setBookSection(mapping.bookSection);
    if (import.meta.env.BASE_URL === '/author-portal/' && connected && !isAdminPreview && !isDemoMode && window.location.pathname === ACCOUNT_PUBLISHING_PATH && requested.tab !== 'plans') {
      window.history.replaceState(window.history.state, '', publishingSectionHref(ACCOUNT_PUBLISHING_PATH, requested.tab, requested.projectId, requestedAgreement));
      setIncomingPlanId(undefined);
    }
  }, [eligibility, scoped.books, connected, isAdminPreview, isDemoMode, requestedAgreement]);

  const profileCompletion = useMemo(
    () => evaluateAuthorProfileCompletion(effectiveAuthor, agreements),
    [effectiveAuthor, agreements],
  );

  const directory = useMemo(
    () =>
      buildAuthorBookDirectory({
        author: effectiveAuthor,
        books: scoped.books,
        agreements,
        ops,
        demo: isDemoMode,
        atNow,
        productionByProjectId,
      }),
    [effectiveAuthor, scoped.books, agreements, ops, isDemoMode, atNow, productionByProjectId],
  );

  const homeModel = useMemo(
    () =>
      deriveAdaptiveHomeModel({
        eligibility,
        scoped,
        directory,
        profileCompletion,
        financeRecords: authorFinanceRecords,
        connectedRequests,
        connectedReviews,
        atNow,
      }),
    [
      eligibility,
      scoped,
      directory,
      profileCompletion,
      authorFinanceRecords,
      connectedRequests,
      connectedReviews,
      atNow,
    ],
  );

  const documentsList = useMemo(
    () =>
      buildAuthorDocumentsList({
        author: effectiveAuthor,
        books: scoped.books,
        agreements,
        connectedReviews,
        productionByProjectId,
        financeRecords: authorFinanceRecords,
        royaltyStatements: mergedPortalRoyaltyStatements,
      }),
    [
      effectiveAuthor,
      scoped.books,
      agreements,
      connectedReviews,
      productionByProjectId,
      authorFinanceRecords,
      mergedPortalRoyaltyStatements,
    ],
  );

  const activationSteps = useMemo(
    () => evaluateActivationPrerequisites(eligibility),
    [eligibility],
  );

  // Notifications
  const notificationSequence = useRef(0);
  const activeNotifications = notifications.filter(item => item.authorId===effectiveAuthor.id &&
    item.recipientRole==='author' && (item.targetStage==='profile' || scoped.books.some(book=>book.id===item.projectId)));
  const latestPeriod = scoped.earnings.allStatements.reduce((period,row)=>row.period>period?row.period:period,'');
  const latestRows = scoped.earnings.allStatements.filter(row=>row.period===latestPeriod);
  const refreshNotifications = useCallback(() => {
    const sequence = ++notificationSequence.current;
    if (eligibility.state !== 'activated_author') {
      setNotifications([]);
      return;
    }
    if (connected && !publishingApi?.configured) {
      setNotifications([]);
      return;
    }
    if (connected && publishingApi?.configured) {
      publishingApi
        .notifications()
        .then((res) => {if(sequence===notificationSequence.current)setNotifications(res.items ?? []);})
        .catch(() => undefined);
      return;
    }
    setNotifications(readPreviewNotifications('author', effectiveAuthor.id));
  }, [eligibility.state, connected, publishingApi, effectiveAuthor.id]);

  useEffect(() => {
    refreshNotifications();
    if (connected && !publishingApi?.configured) return;
    if (!connected) {
      return subscribePreviewProduction(refreshNotifications);
    }
    const refreshVisible = () => {
      if (document.visibilityState !== 'hidden') refreshNotifications();
    };
    const timer = window.setInterval(refreshVisible, 20000);
    window.addEventListener('focus', refreshVisible);
    return () => {
      notificationSequence.current++;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshVisible);
    };
  }, [refreshNotifications, connected, publishingApi]);

  const navigatePortal = useCallback(
    (nextNav: PortalNavId, opts?: { projectId?: string | null; section?: BookWorkspaceSectionId }) => {
      if (!isNavAllowed(nextNav, eligibility)) return;
      if(nextNav==='home'&&import.meta.env.BASE_URL==='/author-portal/'&&connected===true&&!isAdminPreview&&!isDemoMode&&window.location.pathname===ACCOUNT_PUBLISHING_PATH){window.location.assign('/account');return;}
      pendingInitialLink.current = null;
      if (nextNav !== 'plans') {
        setIncomingPlanId(undefined);
        setTrackerNewBook(false);
      }
      if (import.meta.env.BASE_URL === '/author-portal/' && connected && !isAdminPreview && !isDemoMode && window.location.pathname === ACCOUNT_PUBLISHING_PATH) {
        const section = nextNav === 'books' ? 'projects' : nextNav === 'agreement' ? 'agreements' : nextNav === 'home' ? 'overview' : nextNav;
        window.history.replaceState(window.history.state, '', publishingSectionHref(ACCOUNT_PUBLISHING_PATH, section, opts?.projectId ?? undefined));
      }
      scrollPositionsRef.current[viewKey] = window.scrollY;
      setRequestedAgreement(undefined);
      setNav(nextNav);
      if (nextNav === 'books' && opts?.projectId) {
        setOpenBookId(opts.projectId);
        setOpenRequestId(null);
        if (opts.section) setBookSection(opts.section);
        restoreScrollFor(`book:${opts.projectId}`, 0);
      } else {
        setOpenBookId(null);
        setOpenRequestId(null);
        if (opts?.section) setBookSection(opts.section);
        restoreScrollFor(`nav:${nextNav}`, 0);
      }
      setError('');
      setNotice('');
    },
    [eligibility, viewKey, restoreScrollFor, connected, isAdminPreview, isDemoMode],
  );

  const handleOpenBookWorkspace = useCallback(
    (projectId: string, section: BookWorkspaceSectionId = 'progress') => {
      pendingInitialLink.current = null;
      scrollPositionsRef.current[viewKey] = window.scrollY;
      setNav('books');
      setTrackerNewBook(false);
      setIncomingPlanId(undefined);
      setRequestedAgreement(undefined);
      setOpenRequestId(null);
      setOpenBookId(projectId);
      setBookSection(section);
      setProductionFocus(null);
      setError('');
      setNotice('');
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: 0, behavior: 'auto' });
      });
    },
    [viewKey],
  );

  const handleBackToBooks = useCallback(() => {
    scrollPositionsRef.current[viewKey] = window.scrollY;
    setOpenBookId(null);
    setOpenRequestId(null);
    setTrackerNewBook(false);
    setIncomingPlanId(undefined);
    setRequestedAgreement(undefined);
    setNav('books');
    setProductionFocus(null);
    if (import.meta.env.BASE_URL === '/author-portal/' && connected && !isAdminPreview && !isDemoMode && window.location.pathname === ACCOUNT_PUBLISHING_PATH) {
      window.history.replaceState(window.history.state, '', publishingSectionHref(ACCOUNT_PUBLISHING_PATH, 'projects'));
    }
    restoreScrollFor('nav:books', 0);
  }, [viewKey, restoreScrollFor, connected, isAdminPreview, isDemoMode]);

  function handleSelectNotification(item: BookProductionNotification) {
    if (connected && publishingApi?.configured) {
      publishingApi.markNotificationRead(item.id).then(refreshNotifications).catch(() => undefined);
    } else {
      markPreviewNotificationRead(item.id);
      refreshNotifications();
    }
    if (item.targetStage === 'payments') {
      setPaymentSelection(commercialApi?.configured ? 'project:'+item.projectId : '');
      navigatePortal('payments');
      return;
    }
    if (item.targetStage === 'profile') {
      navigatePortal('profile');
      return;
    }
    const targetId = scoped.books.find(book=>book.id===item.projectId)?.id;
    if (targetId) {
      const stageFocus: AuthorProductionFocus =
        item.targetStage === 'isbn'
          ? 'isbn'
          : item.targetStage === 'cover'
            ? 'cover'
            : item.targetStage === 'publishing'
              ? 'publishing'
              : 'draft';
      setProductionFocus(stageFocus);
      handleOpenBookWorkspace(
        targetId,
        item.targetStage === 'publishing' ? 'links' : 'proofs',
      );
    }
  }

  function handleMarkAllNotificationsRead() {
    if (connected && publishingApi?.configured) {
      Promise.all(
        activeNotifications.filter((n) => !n.read).map((n) => publishingApi.markNotificationRead(n.id)),
      )
        .then(refreshNotifications)
        .catch(() => undefined);
    } else {
      markAllPreviewNotificationsRead('author', effectiveAuthor.id);
      refreshNotifications();
    }
  }

  function confirmProofDecision() {
    if (!pendingProofConfirm) return;
    const { project, proof, decision } = pendingProofConfirm;
    setError('');
    setNotice('');
    try {
      const next = simulateProofDecision(projects, project.id, proof.versionId, decision, now());
      const updated = next.find((p) => p.id === project.id);
      if (!updated) throw new Error('Proof update failed.');
      onProofDecision(next, updated);
      setPendingProofConfirm(null);
      setNotice(
        decision === 'approved_demo'
          ? `"${proof.fileName}" approved.`
          : `Revision request recorded for "${proof.fileName}".`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record your proof response.');
      setPendingProofConfirm(null);
    }
  }

  async function handleNewTicket(e: FormEvent) {
    e.preventDefault();
    if (supportSubmitting) return;
    setError('');
    setNotice('');
    const targetProjectId = ticketProjectId || null;

    if (connected && !isAdminPreview && publishingApi?.configured) {
      setSupportSubmitting(true);
      try {
        const res = await publishingApi.createMySupportTicket({
          projectId: targetProjectId,
          subject: ticketSubject.trim(),
          category: ticketCategory,
          priority: ticketPriority,
          message: ticketMessage.trim(),
        });
        const createdTicket: Ticket = {
          ...(res.ticket as unknown as Ticket),
          authorId: effectiveAuthor.id,
        };
        setLiveSupportTickets((prev) => [createdTicket, ...(prev ?? support)]);
        setTicketSubject('');
        setTicketMessage('');
        setSupportCompose(false);
        setSupportConversationId(createdTicket.id);
        setNotice('Message sent to Astralink Support.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send your message.');
      } finally {
        setSupportSubmitting(false);
      }
      return;
    }

    try {
      const fallbackProjectId = ticketProjectId || openBookId || scoped.books[0]?.id || null;
      const next = createTicket(
        effectiveSupport,
        [effectiveAuthor],
        scoped.books,
        {
          authorId: effectiveAuthor.id,
          projectId: fallbackProjectId,
          subject: ticketSubject,
          category: ticketCategory,
          priority: ticketPriority,
          message: ticketMessage,
          source: 'portal_demo',
        },
        now(),
      );
      const created = next[next.length - 1];
      onCreateTicket(next, created);
      setTicketSubject('');
      setTicketMessage('');
      setSupportCompose(false);
      setSupportConversationId(created.id);
      setNotice('Message sent to Astralink Publishing.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send your message.');
    }
  }

  async function handleReplySubmit(e: FormEvent, ticketId: string) {
    e.preventDefault();
    if (supportSubmitting) return;
    setError('');
    setNotice('');
    const text = (replyDrafts[ticketId] ?? '').trim();
    if (!text) return;

    if (connected && !isAdminPreview && publishingApi?.configured) {
      setSupportSubmitting(true);
      try {
        const res = await publishingApi.replyMySupportTicket(ticketId, { message: text });
        const updatedTicket: Ticket = {
          ...(res.ticket as unknown as Ticket),
          authorId: effectiveAuthor.id,
        };
        setLiveSupportTickets((prev) =>
          (prev ?? support).map((t) => (t.id === ticketId ? updatedTicket : t)),
        );
        setReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
        setNotice('Reply sent.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send your reply.');
      } finally {
        setSupportSubmitting(false);
      }
      return;
    }

    const full = effectiveSupport.find((t) => t.id === ticketId && t.authorId === effectiveAuthor.id);
    if (!full) return;
    try {
      const next = simulateAuthorReply(
        effectiveSupport,
        ticketId,
        effectiveAuthor.id,
        full.revision,
        text,
        now(),
      );
      const updated = next.find((t) => t.id === ticketId);
      if (!updated) throw new Error('Reply update failed.');
      onReplyTicket(next, updated);
      setReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
      setNotice('Reply sent.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send your reply.');
    }
  }

  async function handlePdfDownload(agreement: DemoAgreement) {
    setDownloadingId(agreement.id);
    setError('');
    try {
      const { downloadAgreementPdf } = await import('../agreements/agreementPdf');
      const matchedProject: Project =
        projects.find((p) => p.id === agreement.projectId) ??
        ({
          id: agreement.projectId,
          authorId: agreement.authorId,
          title: agreement.snapshot.title,
          plan: { name: agreement.snapshot.plan, tier: agreement.snapshot.plan },
          stage: 'Agreement & Kickoff',
          target: '',
          proofs: [],
        } as unknown as Project);
      await downloadAgreementPdf(agreement, matchedProject, effectiveAuthor.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to prepare PDF download.');
    } finally {
      setDownloadingId('');
    }
  }

  async function handleConnectedAgreementPdf(agreementId: string, revision: number) {
    if (!publishingApi?.configured) return;
    setDownloadingId(`conn-ag:${agreementId}`);
    setError('');
    try {
      await publishingApi.downloadAgreementPdf(agreementId, revision);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download agreement PDF.');
    } finally {
      setDownloadingId('');
    }
  }

  async function handleIsbnLetterDownload(item: AuthorDocumentItem) {
    setDownloadingId(item.id);
    setError('');
    try {
      if (item.fileId && item.projectId && publishingApi?.configured) {
        await publishingApi.download(
          item.projectId,
          item.fileId,
          item.fileName || 'ISBN-Allotment-Letter.pdf',
        );
        return;
      }
      if (item.previewUrl) {
        const link = document.createElement('a');
        link.href = item.previewUrl;
        link.download = item.fileName || 'ISBN-Allotment-Letter.pdf';
        document.body.appendChild(link);
        link.click();
        link.remove();
        return;
      }
      setError('ISBN allotment letter file is not available for download.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download ISBN letter.');
    } finally {
      setDownloadingId('');
    }
  }

  // Preview-mode submission for new book package (works for both Registered Users and Existing Authors)
  function handlePreviewPlanSubmit(payload: PreviewPlanRequestPayload) {
    setError('');
    setNotice('');
    try {
      const selectedPlan = getAuthoritativePlan(payload.planId);
      const syntheticProjectId = `NEW-BOOK-${Date.now().toString(36).toUpperCase()}`;
      const syntheticProject: Project = {
        id: syntheticProjectId,
        authorId: effectiveAuthor.id,
        title: payload.bookTitle,
        plan: { name: selectedPlan.id, tier: selectedPlan.id },
        stage: 'Agreement & Kickoff',
        target: '',
        state: 'active',
        editions: [],
        proofs: [],
      } as unknown as Project;
      const result = authorStartAgreement(
        agreements,
        syntheticProject,
        {
          planId: selectedPlan.id,
          authorName: payload.authorName,
          authorEmail: effectiveAuthor.portalEmail,
          authorPhone:
            payload.authorPhone || effectiveAuthor.whatsappNumber || effectiveAuthor.mobileNumber,
          bookTitle: payload.bookTitle,
        },
        now(),
      );
      const submittedAt = now();
      const enrichedAgreement: DemoAgreement = {
        ...result.agreement,
        ...(payload.planCustomizationComment
          ? {
              planCustomizationThread: [
                ...(result.agreement.planCustomizationThread ?? []),
                {
                  id: `plan-note-${Date.now()}`,
                  authorRole: 'author' as const,
                  authorName: payload.authorName,
                  body: payload.planCustomizationComment,
                  at: submittedAt,
                  revision: result.agreement.snapshot.revision,
                  kind: 'comment' as const,
                },
              ],
            }
          : {}),
        ...(payload.agreementCustomizationComment
          ? {
              agreementCustomizationThread: [
                ...(result.agreement.agreementCustomizationThread ?? []),
                {
                  id: `agreement-note-${Date.now()}`,
                  authorRole: 'author' as const,
                  authorName: payload.authorName,
                  body: payload.agreementCustomizationComment,
                  at: submittedAt,
                  revision: result.agreement.snapshot.revision,
                  kind: 'comment' as const,
                },
              ],
            }
          : {}),
      };
      const enrichedState = result.state.map((ag) =>
        ag.id === enrichedAgreement.id ? enrichedAgreement : ag,
      );
      onConfirmAgreement(enrichedState, enrichedAgreement);
      setNotice(`${selectedPlan.planName} agreement submitted for "${payload.bookTitle}".`);
      if (eligibility.state === 'activated_author') {
        navigatePortal('books');
      } else {
        navigatePortal('agreement');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit agreement.');
    }
  }

  // Navigation items filtered strictly by verified eligibility
  const pendingBookActions = directory.reduce((sum, b) => sum + b.pendingCount, 0);
  const pendingPaymentsCount = authorFinanceRecords.filter((f) => f.outstandingPaise > 0).length;
  const profilePendingCount =
    eligibility.canAccessAuthorProfileFields &&
    profileCompletion.unlocked &&
    profileCompletion.status !== 'complete'
      ? 1
      : 0;
  const pendingAgreementCount =
    connectedReviews.filter((r) => !r.executed).length +
    connectedRequests.filter((r) => r.status !== 'completed' && r.status !== 'closed').length;

  const navBadges = {
    pendingBookActions: pendingBookActions || undefined,
    pendingPayments: pendingPaymentsCount || undefined,
    openSupport: scoped.supportConversations.filter(thread => thread.state === 'awaiting_author').length || undefined,
    profilePending: profilePendingCount || undefined,
    pendingAgreement: pendingAgreementCount || undefined,
  };

  const desktopNav = useMemo(
    () => getEligibleDesktopNav(eligibility, navBadges),
    [
      eligibility,
      pendingBookActions,
      pendingPaymentsCount,
      scoped.openSupportCount,
      profilePendingCount,
      pendingAgreementCount,
    ],
  );

  const mobileNav = useMemo(
    () => getEligibleMobileNav(eligibility, navBadges),
    [
      eligibility,
      pendingBookActions,
      pendingPaymentsCount,
      scoped.openSupportCount,
      profilePendingCount,
      pendingAgreementCount,
    ],
  );

  const openBookProject = useMemo(
    () => (openBookId ? scoped.books.find((b) => b.id === openBookId) ?? null : null),
    [openBookId, scoped.books],
  );

  // Additional-book agreements that belong to this author without an existing production project yet
  const ownedBookIds = useMemo(() => new Set(scoped.books.map((b) => b.id)), [scoped.books]);
  const standaloneNewBookAgreements = useMemo(
    () =>
      agreements.filter(
        (a) => a.authorId === effectiveAuthor.id && !ownedBookIds.has(a.projectId),
      ),
    [agreements, effectiveAuthor.id, ownedBookIds],
  );

  const executedConnectedReviews = useMemo(
    () => connectedReviews.filter((r) => r.executed),
    [connectedReviews],
  );

  const canUsePortalSupportTickets =
    eligibility.state === 'activated_author' || Boolean(publishingApi?.configured) || !connected;

  const initials = (effectiveAuthor.name || 'A')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  useEffect(() => {
    const timer = window.setInterval(() => setGreetingTime(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const hour = greetingTime.getHours();
  const greeting = getTimeBasedGreeting(effectiveAuthor.name, greetingTime);
  const [paymentSelection, setPaymentSelection] = useState('');
  const paymentBooks = scoped.books;
  const connectedPaymentOptions = [
    ...(publishingApi?.configured ? executedConnectedReviews.map(r=>({value:'agreement:'+r.agreementId,label:r.bookTitle+' · Signed agreement'})) : []),
    ...(commercialApi?.configured ? paymentBooks.map(b=>({value:'project:'+b.id,label:b.title+' · Book payments'})) : []),
  ];
  const paymentTarget = paymentSelection || (requestedAgreement && initialTab === 'payments' ? 'agreement:'+requestedAgreement : '');
  const connectedPaymentSelection = paymentTarget
    ? connectedPaymentOptions.find(o=>o.value===paymentTarget)?.value
    : connectedPaymentOptions[0]?.value;
  const selectedPaymentReview = executedConnectedReviews.find(r => 'agreement:'+r.agreementId === connectedPaymentSelection);
  const selectedConnectedPaymentBook = paymentBooks.find(b => 'project:'+b.id === connectedPaymentSelection);
  const selectedFinance = authorFinanceRecords.find(f => f.projectId === paymentSelection) ?? authorFinanceRecords[0];
  const inProgressBooksCount = useMemo(
    () => directory.filter((card) => !card.published).length,
    [directory],
  );
  const publishedBooksCount = useMemo(
    () => directory.filter((card) => card.published).length,
    [directory],
  );
  const filteredDirectory = useMemo(
    () => filterBooksByCategory(directory, bookCategory).filter(card =>
      card.title.toLowerCase().includes(bookSearch.trim().toLowerCase())),
    [directory, bookCategory, bookSearch],
  );

  const unifiedBooks = useMemo(() => {
    type UnifiedEntry = {
      key: string;
      kind: 'project' | 'request';
      projectId?: string;
      agreementId?: string;
      title: string;
      planName: string;
      coverUrl: string | null;
      statusLabel: string;
      progressPercent: number;
      isDone: boolean;
      outstandingPaise: number;
      paymentPartial: boolean;
      paymentDone: boolean;
    };
    const entries: UnifiedEntry[] = [];
    const pairedAgreementIds = new Set<string>();
    const pairedProjectIds = new Set<string>();
    const reqById = new Map(connectedRequests.map((r) => [r.agreementId, r]));
    const revById = new Map(connectedReviews.map((r) => [r.agreementId, r]));

    for (const card of directory) {
      const proj = scoped.books.find((b) => b.id === card.projectId) ?? null;
      const fin = authorFinanceRecords.find((f) => f.projectId === card.projectId) ?? null;
      const matchedReq =
        connectedRequests.find((r) => r.projectId === card.projectId) ??
        null;
      const matchedRev = matchedReq ? revById.get(matchedReq.agreementId) ?? null : null;
      if (matchedReq) pairedAgreementIds.add(matchedReq.agreementId);
      pairedProjectIds.add(card.projectId);
      const snap = computeJourneyTrackerState({
        project: proj,
        request: matchedReq,
        reviewSummary: matchedRev,
        activeAgreement: agreements.find((a) => a.projectId === card.projectId) ?? null,
        financeRecord: fin,
        productionState: productionByProjectId[card.projectId] ?? null,
        ops,
      });
      entries.push({
        key: `proj:${card.projectId}`,
        kind: 'project',
        projectId: card.projectId,
        agreementId: matchedReq?.agreementId,
        title: card.title,
        planName: snap.planLabel || card.planName,
        coverUrl: card.coverUrl,
        statusLabel: snap.statusLabel,
        progressPercent: snap.overallPercent,
        isDone: snap.projectDone,
        outstandingPaise: snap.outstandingPaise,
        paymentPartial: snap.paymentPartial,
        paymentDone: snap.paymentDone,
      });
    }

    const requestIds = new Set<string>([
      ...connectedRequests.map((r) => r.agreementId),
      ...connectedReviews.map((r) => r.agreementId),
    ]);
    for (const agId of requestIds) {
      if (pairedAgreementIds.has(agId)) continue;
      const req = reqById.get(agId) ?? null;
      const rev = revById.get(agId) ?? null;
      if (req?.projectId && pairedProjectIds.has(req.projectId)) continue;
      if (req?.status === 'closed') continue;
      const snap = computeJourneyTrackerState({
        project: null,
        request: req,
        reviewSummary: rev,
        ops,
      });
      entries.push({
        key: `req:${agId}`,
        kind: 'request',
        agreementId: agId,
        title: rev?.bookTitle || req?.bookTitle || 'Publishing Request',
        planName: snap.planLabel || rev?.planName || req?.planName || 'Publishing Plan',
        coverUrl: null,
        statusLabel: snap.statusLabel,
        progressPercent: snap.overallPercent,
        isDone: false,
        outstandingPaise: snap.outstandingPaise,
        paymentPartial: snap.paymentPartial,
        paymentDone: snap.paymentDone,
      });
    }

    if (!connected) {
      for (const ag of standaloneNewBookAgreements) {
        const snap = computeJourneyTrackerState({
          project: null,
          activeAgreement: ag,
          ops,
        });
        entries.push({
          key: `ag:${ag.id}`,
          kind: 'request',
          agreementId: ag.id,
          title: ag.snapshot.title,
          planName: ag.snapshot.plan,
          coverUrl: null,
          statusLabel: snap.statusLabel,
          progressPercent: snap.overallPercent,
          isDone: false,
          outstandingPaise: 0,
          paymentPartial: false,
          paymentDone: false,
        });
      }
    }

    return entries;
  }, [
    directory,
    scoped.books,
    connectedRequests,
    connectedReviews,
    agreements,
    authorFinanceRecords,
    productionByProjectId,
    ops,
    connected,
    standaloneNewBookAgreements,
  ]);

  const unifiedShell = import.meta.env.BASE_URL === '/author-portal/' && !isAdminPreview && connected === true && !isDemoMode && typeof window !== 'undefined' && window.location.pathname === ACCOUNT_PUBLISHING_PATH;
  const accountItems: AccountMenuItem[] = [
    {
      id: 'books',
      href: publishingSectionHref(ACCOUNT_PUBLISHING_PATH, 'projects'),
      badge: (pendingBookActions + pendingAgreementCount) || undefined,
      onSelect: () => {
        setOpenBookId(null);
        setOpenRequestId(null);
        setTrackerNewBook(false);
        navigatePortal('books');
      },
    },
    {
      id: 'payments',
      href: publishingSectionHref(ACCOUNT_PUBLISHING_PATH, 'payments'),
      badge: pendingPaymentsCount || undefined,
      onSelect: () => navigatePortal('payments'),
    },
    {
      id: 'royalties',
      href: publishingSectionHref(ACCOUNT_PUBLISHING_PATH, 'royalties'),
      onSelect: () => navigatePortal('royalties'),
    },
    {
      id: 'profile',
      href: '/account?accountTab=profile',
      badge: profilePendingCount || undefined,
    },
    {
      id: 'support',
      href: publishingSectionHref(ACCOUNT_PUBLISHING_PATH, 'support'),
      badge: navBadges.openSupport,
      onSelect: () => navigatePortal('support'),
    },
  ];
  const sidebarModeClass =
    portalShellPref.mode === 'pinned'
      ? 'portal-sidebar-pinned'
      : portalShellPref.mode === 'focus'
        ? 'portal-sidebar-focus'
        : 'portal-sidebar-auto';

  const localAuthorFixture = isolatedPreview && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (isDemoMode && !localAuthorFixture) {
    return <main className="min-h-screen bg-[var(--astral-ice-tint)] flex items-center justify-center p-6 text-[var(--astral-navy)]">
      <div className="max-w-md space-y-4 text-center">
        <img src={import.meta.env.BASE_URL + 'brand/astralink-horizontal.svg'} alt="Astralink Publishing" className="mx-auto h-10 w-auto"/>
        <h1 className="text-xl font-semibold">Author Portal</h1>
        <p className="text-sm text-[var(--astral-slate)]">Sign in with your author account to view your publishing records.</p>
        {onExitToAdmin&&<Button variant="secondary" onClick={onExitToAdmin}>Return to Admin</Button>}
        {onSignOut&&<Button variant="secondary" onClick={onSignOut}>Sign out</Button>}
      </div>
    </main>;
  }

  const PORTAL_SECTION_TITLES: Record<PortalNavId, string> = {
    home: 'My Books',
    books: 'My Books',
    agreement: 'My Books',
    plans: 'New Book',
    payments: 'Payments & Documents',
    royalties: 'Royalties',
    documents: 'Payments & Documents',
    profile: 'My Profile',
    support: 'Support',
  };
  const handleStartNewBook = () => {
    setIncomingPlanId(undefined);
    setRequestedAgreement(undefined);
    setOpenBookId(null);
    setOpenRequestId(null);
    setTrackerNewBook(true);
    setNav('plans');
    if (import.meta.env.BASE_URL === '/author-portal/' && connected && !isAdminPreview && !isDemoMode && window.location.pathname === ACCOUNT_PUBLISHING_PATH) {
      window.history.replaceState(window.history.state, '', publishingSectionHref(ACCOUNT_PUBLISHING_PATH, 'plans'));
    }
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: 'auto' });
    });
  };

  const mobileAccountTrigger = (
    <button
      type="button"
      aria-label="Account menu"
      onClick={() => setAccountSheetOpen(true)}
      className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-[#E5E9F0] bg-white text-[11px] font-semibold text-[#0A2A66] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66]"
    >
      {effectiveAuthor.photo ? (
        <img
          src={effectiveAuthor.photo}
          alt={effectiveAuthor.name}
          className="size-full rounded-full object-cover"
        />
      ) : (
        <span>{initials}</span>
      )}
      {profilePendingCount > 0 && (
        <span
          aria-label="Profile incomplete"
          className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-[var(--astral-copper)] ring-2 ring-white"
        />
      )}
    </button>
  );

  return (
    <div
      className="portal-shell min-h-screen overflow-x-clip bg-[#F6F7FB] font-['DM_Sans','Noto_Sans_Devanagari',-apple-system,BlinkMacSystemFont,'Segoe_UI',sans-serif] text-[14px] leading-[1.43] text-[#1D1E20]"
      data-portal-account-state={eligibility.state}
    >
      <a
        href="#portal-main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('portal-main-content')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-[10px] focus:bg-[var(--astral-navy)] focus:px-4 focus:py-2.5 focus:text-[14px] focus:font-semibold focus:text-white focus:shadow-[var(--shadow-panel)]"
      >
        Skip to content
      </a>

      <div className={cn('portal-shell-frame', unifiedShell ? 'ua-portal-frame' : sidebarModeClass)}>
        {/* Structural dock spacer preserves zero layout shift when Auto Rail expands */}
        {!unifiedShell && <div className="portal-sidebar-dock-spacer" aria-hidden="true" />}

        {/* Desktop Adaptive Sidebar (Admin-30 interaction system, >= 768px) */}
        {unifiedShell ? (
          <UnifiedAccountSidebar
            items={accountItems}
            active={nav === 'plans' ? 'home' : nav}
            logoSrc={import.meta.env.BASE_URL + 'brand/astralink-horizontal.svg'}
            newBookHref={publishingPlanHref()}
            onNewBook={handleStartNewBook}
            mobileTrailing={mobileAccountTrigger}
          />
        ) : (
          <PortalAdaptiveSidebar
            items={desktopNav}
            activeNav={nav}
            shellPref={portalShellPref}
            profilePendingCount={profilePendingCount}
            accountShoppingLinks={import.meta.env.BASE_URL === '/author-portal/' && !isAdminPreview && connected === true && !isDemoMode}
            onChangePref={setPortalShellPref}
            onNavigate={(nextId) => navigatePortal(nextId)}
          />
        )}

        <div className="portal-shell-main">
          {/* Sticky Frosted-Glass Studio Header (hidden on mobile when unifiedShell renders single glass bar) */}
          <header
            className={cn(
              'sticky top-0 z-30 border-b border-[#E5E9F0]/85 bg-[#F8F9FB]/86 backdrop-blur-md',
              unifiedShell && 'hidden md:block',
            )}
          >
            <div
              className={cn(
                'mx-auto flex h-14 items-center justify-between gap-3 px-4 sm:px-8',
                nav === 'home' ? 'max-w-[1044px]' : 'max-w-[1200px]',
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                {/* Focus mode restore trigger on desktop */}
                {!unifiedShell && portalShellPref.mode === 'focus' && (
                  <button
                    type="button"
                    aria-label="Show sidebar"
                    title="Show sidebar"
                    onClick={() => setPortalShellPref((prev) => toggleFocusModePref(prev))}
                    className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E5E9F0] bg-white text-[#0A2A66] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-[#CBD5E1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] md:inline-flex"
                  >
                    <PanelLeftOpen size={16} aria-hidden="true" />
                  </button>
                )}

                {/* Mobile Brand Mark (< 768px) */}
                {!unifiedShell && (
                  <a
                    href="#/portal"
                    onClick={(e) => {
                      e.preventDefault();
                      navigatePortal('home');
                    }}
                    className="flex min-h-[44px] shrink-0 items-center rounded-[8px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--astral-navy)] md:hidden"
                  >
                    <img
                      src={import.meta.env.BASE_URL + 'brand/astralink-horizontal.svg'}
                      alt="Astralink Publishing"
                      className="h-[24px] w-auto"
                    />
                  </a>
                )}

                {/* Desktop Section Title */}
                <span className="hidden truncate text-[14px] font-semibold tracking-[-0.01em] text-[#0F172A] md:inline">
                  {openBookProject ? openBookProject.title : PORTAL_SECTION_TITLES[nav]}
                </span>
              </div>

              {/* Header Right Controls — New Book, Notifications & Profile Trigger */}
              <div className="portal-header-actions flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleStartNewBook}
                  className="hidden h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#0A2A66] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#14377A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] focus-visible:ring-offset-2 sm:inline-flex cursor-pointer"
                >
                  <Plus className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
                  <span>New book</span>
                </button>

                {eligibility.state === 'activated_author' && (
                  <NotificationBell
                    notifications={activeNotifications}
                    earningsUpdate={latestPeriod ? {
                      label:'Royalties · '+latestPeriod+' · '+(latestRows.every(row=>row.status==='Paid')?'Paid':'Awaiting payout'),
                      open:()=>navigatePortal('royalties'),
                    } : undefined}
                    onSelect={handleSelectNotification}
                    onMarkAllRead={handleMarkAllNotificationsRead}
                  />
                )}

                {/* Profile Avatar / Account Sheet Trigger */}
                <button
                  type="button"
                  aria-label="Account menu"
                  onClick={() => setAccountSheetOpen(true)}
                  className="relative inline-flex h-9 min-w-[36px] items-center justify-center gap-2 rounded-full border border-[#E5E9F0] bg-white p-1 text-[13px] font-medium text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-[#CBD5E1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] sm:pr-3 sm:pl-1 cursor-pointer"
                >
                  {effectiveAuthor.photo ? (
                    <img
                      src={effectiveAuthor.photo}
                      alt={effectiveAuthor.name}
                      className="size-7 rounded-full object-cover ring-1 ring-[#E5E9F0]"
                    />
                  ) : (
                    <span className="flex size-7 items-center justify-center rounded-full bg-[#0A2A66] text-[11px] font-semibold tracking-tight text-white">
                      {initials}
                    </span>
                  )}
                  <span className="hidden max-w-[120px] truncate text-[13px] font-medium text-[#0F172A] sm:inline">
                    {effectiveAuthor.name.split(/\s+/)[0]}
                  </span>
                  {profilePendingCount > 0 && (
                    <span
                      aria-label="Profile incomplete"
                      className="absolute top-0.5 right-0.5 size-2 rounded-full bg-[var(--astral-copper)] ring-2 ring-white"
                    />
                  )}
                </button>
              </div>
            </div>
          </header>

          {/* Main Content Container (native scrolling) */}
          <main
            id="portal-main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-[1200px] space-y-6 px-4 pt-3 pb-28 outline-none sm:px-6 sm:pt-4 md:pb-16"
          >


        {localAuthorFixture && isDemoMode && <p className="notice" role="status"><strong>Test fixture</strong> · Synthetic records</p>}
        {/* Admin Preview Author Switcher */}
        {localAuthorFixture && isAdminPreview && allAuthors && allAuthors.length > 0 && onSwitchAuthor && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-4 py-3 text-[13px]">
            <span className="font-medium text-[var(--ds-slate)]">
              <strong className="text-[var(--ds-text)]">Admin preview</strong> ·{' '}
              {effectiveAuthor.name}
            </span>
            <div className="flex items-center gap-2">
              <Select
                aria-label="Switch previewed author"
                value={effectiveAuthor.id}
                onValueChange={(nextId) => {
                  onSwitchAuthor(nextId);
                  setOpenBookId(null);
                  setError('');
                  setNotice('');
                }}
                options={allAuthors.map((a) => ({ value: a.id, label: a.name }))}
                wrapperClassName="w-52"
              />
              {onRefresh && connected && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-[44px]"
                  loading={loading}
                  leadingIcon={<RefreshCw className="size-3.5" />}
                  onClick={onRefresh}
                >
                  Sync
                </Button>
              )}
            </div>
          </div>
        )}

        {syncError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-4 py-3 text-[14px] text-[var(--ds-danger-text)]"
          >
            <span>{syncError}</span>
            {onRefresh && (
              <Button size="sm" variant="secondary" className="min-h-[44px]" onClick={onRefresh}>
                Retry
              </Button>
            )}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-[14px] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-4 py-3 text-[14px] font-medium text-[var(--ds-danger-text)]"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-[14px] border border-[var(--ds-success-border)] bg-[var(--ds-success-bg)] px-4 py-3 text-[14px] font-medium text-[var(--ds-success-text)]"
          >
            {notice}
          </div>
        )}

        {agreementSyncError&&<div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ds-border)] p-3 text-sm"><span>{agreementSyncError}</span><button type="button" className="secondary-button" onClick={()=>void refreshConnectedAgreements()}>Retry</button></div>}
         {(loading && scoped.books.length === 0) || !connectedAgreementsLoaded ? (
          <AstralinkLoader label="Loading account…" />
        ) : (
          <>
            {/* ============================================================== */}
            {/* MY BOOKS — Unified Book Cards Shelf & 4-Stage Vertical Tracker */}
            {/* ============================================================== */}
            {(nav === 'home' || nav === 'books' || nav === 'plans' || nav === 'agreement') && (() => {
              const activeRequestObj = openRequestId
                ? connectedRequests.find((r) => r.agreementId === openRequestId) ?? null
                : requestedAgreement
                  ? connectedRequests.find((r) => r.agreementId === requestedAgreement) ?? null
                  : null;
              const activeReviewObj = openRequestId
                ? connectedReviews.find((r) => r.agreementId === openRequestId) ?? null
                : requestedAgreement
                  ? connectedReviews.find((r) => r.agreementId === requestedAgreement) ?? null
                  : null;
              const activeLocalAg = !openBookProject && openRequestId
                ? agreements.find((a) => a.id === openRequestId) ?? null
                : scoped.activeAgreement;
              const projectRequest = openBookProject
                ? connectedRequests.find((r) => r.projectId === openBookProject.id) ?? null
                : activeRequestObj;
              const projectReview = projectRequest
                ? connectedReviews.find((r) => r.agreementId === projectRequest.agreementId) ?? null
                : activeReviewObj;
              const showTracker =
                nav === 'plans' ||
                trackerNewBook ||
                Boolean(openBookProject) ||
                Boolean(openRequestId) ||
                Boolean(requestedAgreement && nav === 'agreement');

              if (openBookProject?.manualPublication) {
                const manualBookCert =
                  authorCertificates.find((c) => c.projectId === openBookProject.id) ?? null;
                return (
                  <section className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Button variant="ghost" onClick={handleBackToBooks}>← All Books</Button>
                      {manualBookCert && !isAdminPreview && (
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={downloadingId === manualBookCert.certificateId}
                          leadingIcon={<Award className="size-4" />}
                          onClick={async () => {
                            setDownloadingId(manualBookCert.certificateId);
                            try {
                              await downloadPublishingCertificatePdf(
                                manualBookCert,
                                authorCertMaster,
                              );
                            } finally {
                              setDownloadingId('');
                            }
                          }}
                        >
                          Download Publishing Certificate
                        </Button>
                      )}
                    </div>
                    <h1 className="text-2xl font-semibold">{openBookProject.title}</h1>
                    <p>Published · {openBookProject.editions.map((e) => e.format + ' (' + e.language + ')').join(' · ')}</p>
                    <AuthorMyRoyaltiesView
                      key={openBookProject.id}
                      authorName={effectiveAuthor.name}
                      authorId={effectiveAuthor.id}
                      authorEmail={effectiveAuthor.portalEmail}
                      authorPhone={effectiveAuthor.mobileNumber || effectiveAuthor.whatsappNumber}
                      authorLocation={
                        [effectiveAuthor.city, effectiveAuthor.state].filter(Boolean).join(', ') ||
                        effectiveAuthor.location
                      }
                      readOnlyPreview={isAdminPreview}
                      statements={mergedPortalRoyaltyStatements.filter((row) => row.projectId === openBookProject.id)}
                      books={[
                        {
                          id: openBookProject.id,
                          title: openBookProject.title,
                          planName: openBookProject.plan?.name,
                        },
                      ]}
                      bookConfigs={authorBookConfigs}
                    />
                  </section>
                );
              }

              if (showTracker) {
                const isStartingNew = trackerNewBook || nav === 'plans' || (!openBookProject && !projectRequest && !projectReview && !activeLocalAg);
                const trackerProject = isStartingNew ? null : openBookProject;
                const trackerRequest = isStartingNew ? null : projectRequest;
                const trackerReview = isStartingNew ? null : projectReview;
                const trackerLocalAg = isStartingNew ? null : activeLocalAg;
                const trackerFin = trackerProject
                  ? authorFinanceRecords.find((f) => f.projectId === trackerProject.id) ?? null
                  : null;
                const trackerCover = trackerProject
                  ? directory.find((d) => d.projectId === trackerProject.id)?.coverUrl ?? null
                  : null;

                return (
                  <AuthorBookJourneyTracker
                    key={
                      trackerProject
                        ? `tracker-proj-${trackerProject.id}`
                        : trackerRequest
                          ? `tracker-req-${trackerRequest.agreementId}`
                          : trackerReview
                            ? `tracker-rev-${trackerReview.agreementId}`
                            : `tracker-new-${incomingPlanId ?? 'choose'}`
                    }
                    project={trackerProject}
                    request={trackerRequest}
                    reviewSummary={trackerReview}
                    activeAgreement={trackerLocalAg}
                    agreements={agreements}
                    author={effectiveAuthor}
                    ops={ops}
                    financeRecord={trackerFin}
                    connected={connected}
                    isDemoMode={isDemoMode}
                    isAdminPreview={isAdminPreview}
                    publishingApi={publishingApi}
                    initialPlanId={isStartingNew ? incomingPlanId : undefined}
                    intakeUid={intakeUid}
                    atNow={atNow}
                    downloadingId={downloadingId}
                    coverUrl={trackerCover}
                    showBackToBooks
                    onBackToBooks={handleBackToBooks}
                    onRefresh={() => {
                      refreshNotifications();
                      void refreshConnectedAgreements();
                      onRefresh?.();
                    }}
                    onAccountLinked={() => {
                      void refreshConnectedAgreements();
                      onRefresh?.();
                    }}
                    onSubmittedRequest={(res) => {
                      setTrackerNewBook(false);
                      setIncomingPlanId(undefined);
                      setOpenRequestId(res.id);
                      setNav('books');
                      agreementReadSequence.current++;
                      agreementPending.current = null;
                      void refreshConnectedAgreements();
                    }}
                    onSubmitPreviewRequest={handlePreviewPlanSubmit}
                    onDownloadAgreementPdf={handlePdfDownload}
                    onConfirmAgreement={onConfirmAgreement}
                    onSignAgreement={onSignAgreement}
                    onOpenProfile={profilePendingCount > 0 ? () => navigatePortal('profile') : undefined}
                    onOpenPaymentsAndDocs={() => navigatePortal('payments')}
                    onOpenRoyalties={() => navigatePortal('royalties')}
                    onProductionLoaded={handleProductionLoaded}
                    onError={setError}
                    onNotice={setNotice}
                  />
                );
              }

              const filteredUnified = unifiedBooks.filter((entry) =>
                entry.title.toLowerCase().includes(bookSearch.trim().toLowerCase()),
              );

              return (
                <div className="mx-auto w-full max-w-[960px] space-y-6" data-testid="portal-books-directory">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-baseline gap-2.5">
                      <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-[#0F172A] sm:text-[28px]">
                        My Books
                      </h1>
                      <span className="text-[13px] font-medium tabular-nums text-[#64748B]">
                        {unifiedBooks.length} {unifiedBooks.length === 1 ? 'book' : 'books'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleStartNewBook}
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[#0A2A66] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[#14377A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] focus-visible:ring-offset-2 cursor-pointer"
                    >
                      <Plus className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
                      <span>New Book</span>
                    </button>
                  </div>

                  {unifiedBooks.length > 2 && (
                    <input
                      type="search"
                      aria-label="Search my books"
                      placeholder="Search by title"
                      className="min-h-11 w-full max-w-md rounded-xl border border-[#E5E9F0] bg-white px-4 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0A2A66] focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/15"
                      value={bookSearch}
                      onChange={(event) => setBookSearch(event.target.value)}
                    />
                  )}

                  {unifiedBooks.length === 0 ? (
                    <section className="flex flex-col items-center justify-center rounded-2xl border border-[#E5E9F0] bg-white px-6 py-12 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                      <span className="mb-4 grid size-12 place-items-center rounded-2xl bg-[#EEF3FB] text-[#0A2A66]">
                        <BookOpen className="size-6" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                      <h2 className="text-[19px] font-semibold tracking-[-0.015em] text-[#0F172A]">
                        Start your first book
                      </h2>
                      <p className="mt-1.5 max-w-md text-[14px] text-[#64748B]">
                        Choose a publishing plan to begin your agreement, payment, and production journey in one place.
                      </p>
                      <button
                        type="button"
                        onClick={handleStartNewBook}
                        className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-[#0A2A66] px-6 text-[14px] font-medium text-white transition-colors hover:bg-[#14377A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] focus-visible:ring-offset-2 cursor-pointer"
                      >
                        <Plus className="size-4" strokeWidth={2.2} aria-hidden="true" />
                        <span>New Book</span>
                      </button>
                    </section>
                  ) : (
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    {filteredUnified.map((entry) => (
                      <article
                        key={entry.key}
                        className="relative flex min-w-0 items-center gap-3.5 rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-[#0A2A66]/40 focus-within:ring-2 focus-within:ring-[#0A2A66]"
                      >
                        <PortalBookCover
                          title={entry.title}
                          authorName={effectiveAuthor.penName || effectiveAuthor.name}
                          coverUrl={entry.coverUrl}
                          size="sm"
                          className="!w-[62px] shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-medium">
                            {entry.planName && <span className="text-[#64748B]">{entry.planName}</span>}
                            {entry.paymentPartial && entry.outstandingPaise > 0 && (
                              <span className="rounded-full bg-[#FFF4EC] px-2 py-0.5 font-semibold text-[#AD5528] tabular-nums">
                                {formatInrPaise(entry.outstandingPaise)} due
                              </span>
                            )}
                            {entry.isDone && (
                              <span className="rounded-full bg-[#DCF7EB] px-2 py-0.5 font-semibold text-[#116344]">
                                100% Complete
                              </span>
                            )}
                          </div>
                          <h2 className="break-words text-[16.5px] font-semibold leading-snug tracking-[-0.015em] text-[#0F172A]">
                            <button
                              type="button"
                              onClick={() => {
                                if (entry.kind === 'project' && entry.projectId) {
                                  handleOpenBookWorkspace(entry.projectId, 'progress');
                                } else if (entry.agreementId) {
                                  setOpenBookId(null);
                                  setTrackerNewBook(false);
                                  setOpenRequestId(entry.agreementId);
                                  setNav('books');
                                  window.requestAnimationFrame(() =>
                                    window.scrollTo({ top: 0, behavior: 'auto' }),
                                  );
                                }
                              }}
                              className="text-left focus-visible:outline-none after:absolute after:inset-0 after:rounded-2xl after:content-[''] cursor-pointer"
                            >
                              {entry.title}
                            </button>
                          </h2>
                          <p className="truncate text-[12.5px] font-medium text-[#0A2A66]">
                            {entry.statusLabel}
                          </p>
                          <div className="flex items-center gap-2 pt-0.5">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EEF2F6]">
                              <div
                                className={cn(
                                  'h-full rounded-full transition-all',
                                  entry.isDone ? 'bg-[#116344]' : 'bg-[#0A2A66]',
                                )}
                                style={{ width: `${entry.progressPercent}%` }}
                              />
                            </div>
                            <span className="shrink-0 text-[11.5px] font-semibold tabular-nums text-[#0F172A]">
                              {entry.progressPercent}%
                            </span>
                          </div>
                        </div>
                        <ArrowRight size={17} className="shrink-0 text-[#94A3B8]" aria-hidden="true" />
                      </article>
                    ))}

                    <button
                      type="button"
                      onClick={handleStartNewBook}
                      className="flex min-h-[120px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#CBD5E1] bg-white/70 p-5 text-[#0A2A66] transition-colors hover:border-[#0A2A66] hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
                    >
                      <span className="grid size-10 place-items-center rounded-full bg-[#EEF3FB]">
                        <Plus className="size-5" aria-hidden="true" />
                      </span>
                      <span className="text-[14.5px] font-semibold">New Book</span>
                    </button>
                  </div>
                  )}
                </div>
              );
            })()}


            {/* ============================================================== */}
            {/* PAYMENTS & DOCUMENTS — Balances, GST Invoices & Signed Files   */}
            {/* ============================================================== */}
            {(nav === 'payments' || nav === 'documents') && (
              <div className="mx-auto w-full max-w-[960px] space-y-6" data-testid="portal-payments-view">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[var(--ds-text)] lg:text-[28px]">
                    Payments &amp; Documents
                  </h1>
                  <button
                    type="button"
                    className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-[#0A2A66] hover:underline cursor-pointer"
                    onClick={() => navigatePortal('books')}
                  >
                    <ArrowLeft size={15} aria-hidden="true" />
                    My Books
                  </button>
                </div>

                {connected ? (
                  <div className="space-y-5">
                    {!!connectedPaymentOptions.length&&!connectedPaymentSelection&&<p role="status">This payment record is unavailable. Choose a record below.</p>}
                    {(connectedPaymentOptions.length>1 || (connectedPaymentOptions.length===1&&!connectedPaymentSelection))&&<Select aria-label="Choose a book or agreement" value={connectedPaymentSelection??''} onValueChange={value=>{
                      setPaymentSelection(value);
                      if (window.location.pathname === ACCOUNT_PUBLISHING_PATH && !isAdminPreview && !isDemoMode) {
                        setRequestedAgreement(undefined);
                        window.history.replaceState(window.history.state,'',publishingSectionHref(window.location.pathname,'payments',undefined,value.startsWith('agreement:')?value.slice(10):undefined));
                      }
                    }} options={connectedPaymentOptions}/>}
                    {selectedPaymentReview&&publishingApi?.configured&&<section key={selectedPaymentReview.agreementId} className="rounded-[16px] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 space-y-4">
                      <h2 className="text-[18px] font-semibold">{selectedPaymentReview.bookTitle}</h2>
                      <AgreementPaymentSummaryPanel
                        load={()=>publishingApi.getAgreementPaymentSummary(selectedPaymentReview.agreementId)}
                        sandboxApi={publishingApi} compact
                        renderProgress={summary => {
                          if (summary.agreementId !== selectedPaymentReview.agreementId) return null;
                          const book = scoped.books.find(item => item.id === summary.projectId && !item.manualPublication);
                          const settled = summary.status === 'settled' && summary.outstandingPaise === 0;
                          const partial = summary.status === 'outstanding' && (summary.paidPaise ?? 0) > 0;
                          return <>
                            <PublishingTracker current="payment" plan={selectedPaymentReview.planName}
                              signed={selectedPaymentReview.executed}
                              settled={settled}
                              detail={partial ? 'Partially paid' : settled && summary.paymentMode === 'zero_due_test' ? 'Test settled' : undefined}
                              download={unifiedShell && <a className="min-h-11 inline-flex items-center text-xs font-semibold underline"
                                href={publishingSectionHref(ACCOUNT_PUBLISHING_PATH,'agreements',undefined,summary.agreementId)}>View agreement</a>} />
                            {book && isNavAllowed('books', eligibility) &&
                              <Button variant="secondary" onClick={()=>handleOpenBookWorkspace(book.id)}>Open book project →</Button>}
                          </>;
                        }}
                      />
                    </section>}
                    {selectedConnectedPaymentBook&&commercialApi?.configured&&<section key={selectedConnectedPaymentBook.id} className="rounded-[16px] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5 space-y-4">
                      <h2 className="text-[18px] font-semibold">{selectedConnectedPaymentBook.title}</h2>
                      <PublishingTracker current="payment" />
                      <ConnectedPayments key={selectedConnectedPaymentBook.id} api={commercialApi} projectId={selectedConnectedPaymentBook.id} publishingApi={publishingApi} author/>
                      {isNavAllowed('books', eligibility) && <button type="button" className="min-h-11 text-sm font-semibold" onClick={()=>handleOpenBookWorkspace(selectedConnectedPaymentBook.id)}>Open book project →</button>}
                    </section>}
                    {!connectedPaymentOptions.length&&<p role="status" className="text-sm text-[var(--ds-text-muted)]">{publishingApi?.configured||commercialApi?.configured?'No eligible signed agreement or project payment record is available.':'Payment service unavailable.'}</p>}
                  </div>
                ) : authorFinanceRecords.length > 0 ? (
                  <div className="space-y-5" data-testid="author-portal-finance">
                    {authorFinanceRecords.length > 1 && <Select aria-label="Choose a book" value={selectedFinance?.projectId ?? ''} onValueChange={setPaymentSelection} options={authorFinanceRecords.map(f=>({value:f.projectId,label:f.bookTitle}))}/>}
                    {authorFinanceRecords.filter(fin => fin.projectId === selectedFinance?.projectId).map((fin) => (
                      <section
                        key={fin.projectId}
                        className="space-y-4 rounded-[16px] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h2 className="text-[18px] font-semibold text-[var(--ds-text)]">
                              {fin.bookTitle}
                            </h2>
                            <div className="text-[13px] text-[var(--ds-text-muted)]">
                              {fin.agreementRef}
                            </div>
                          </div>
                          <Status
                            tone={
                              fin.status === 'paid'
                                ? 'success'
                                : fin.status === 'overdue'
                                  ? 'danger'
                                  : fin.status === 'partially_paid'
                                    ? 'warning'
                                    : 'neutral'
                            }
                            label={RECEIVABLE_STATUS_LABELS[fin.status]}
                          />
                        </div>

                        <AuthorPaymentBalance agreed={fin.agreedPaise} received={fin.receivedPaise} outstanding={fin.outstandingPaise}/>

                        {fin.installments.length > 0 && (
                          <ul className="divide-y divide-[var(--ds-border-subtle)] text-[14px]">
                            {fin.installments.map((inst) => (
                              <li
                                key={inst.id}
                                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                              >
                                <div>
                                  <span className="font-medium text-[var(--ds-text)]">
                                    {inst.label}
                                  </span>
                                  <span className="ml-2 text-[13px] text-[var(--ds-text-muted)]">
                                    Due {inst.dueDate}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2.5 tabular-nums">
                                  <Status
                                    tone={
                                      inst.status === 'paid'
                                        ? 'success'
                                        : inst.status === 'overdue'
                                          ? 'danger'
                                          : inst.status === 'partial'
                                            ? 'warning'
                                            : 'neutral'
                                    }
                                    label={
                                      inst.status === 'paid'
                                        ? 'Paid'
                                        : inst.status === 'overdue'
                                          ? 'Overdue'
                                          : inst.status === 'partial'
                                            ? 'Partially paid'
                                            : 'Pending'
                                    }
                                    inline
                                  />
                                  <span className="font-semibold text-[var(--ds-text)]">
                                    {formatInrPaise(inst.amountPaise)}
                                  </span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}

                        {(fin.invoiceReferences.length > 0 || fin.receiptNumbers.length > 0) && (
                          <div className="space-y-1 border-t border-[var(--ds-border-subtle)] pt-3 text-[13px] text-[var(--ds-text-muted)]">
                            {fin.invoiceReferences.length > 0 && (
                              <div>Invoice ref: {fin.invoiceReferences.join(', ')}</div>
                            )}
                            {fin.receiptNumbers.length > 0 && (
                              <div>Receipts: {fin.receiptNumbers.join(', ')}</div>
                            )}
                          </div>
                        )}
                      </section>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    title="No payment schedules yet"
                    description="Payment schedules and verified receipts appear here after agreement execution."
                  />
                )}
                <section aria-label="Signed agreements and documents" className="space-y-4 border-t border-[#E5E9F0] pt-6">
                  {unifiedShell && (
                    <a
                      href="/account?accountTab=documents"
                      className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-[var(--ds-navy)] hover:underline"
                    >
                      All account documents &amp; GST invoices →
                    </a>
                  )}
                  {(authorCertificates.length > 0 ||
                    documentsList.some((d) =>
                      String((d as { category?: string }).category ?? d.id)
                        .toLowerCase()
                        .includes('isbn'),
                    )) && (
                    <section
                      aria-label="Official Publishing and ISBN Certificates"
                      className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                            <Award className="size-4" />
                          </span>
                          <h2 className="text-sm font-semibold text-[#0F172A]">
                            Official Certificates (Publishing &amp; ISBN)
                          </h2>
                        </div>
                      </div>
                      <ul className="divide-y divide-[#EEF2F6]">
                        {authorCertificates.map((cert) => {
                          const verifyHref = buildPublicVerificationUrl(
                            authorCertMaster.verificationBaseUrl,
                            cert.certificateId,
                          );
                          return (
                            <li
                              key={cert.certificateId}
                              className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <strong className="text-sm font-semibold text-[#0F172A]">
                                    Publishing Certificate — {cert.bookDisplayTitle}
                                  </strong>
                                  <span className="rounded-full bg-[#EEF3FB] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#0A2A66]">
                                    {cert.certificateId}
                                  </span>
                                </div>
                                <p className="text-xs text-[#64748B]">
                                  {[
                                    cert.authorDisplayName,
                                    cert.isbn ? `ISBN ${cert.isbn}` : '',
                                    cert.formatLabel,
                                    cert.publicationYear,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                {authorCertMaster.showQrCode && (
                                  <a
                                    href={verifyHref}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0A2A66] hover:bg-[#F8FAFC]"
                                  >
                                    <span>Verify</span>
                                    <ExternalLink className="size-3.5" />
                                  </a>
                                )}
                                {!isAdminPreview && (
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    loading={downloadingId === cert.certificateId}
                                    leadingIcon={<Download className="size-3.5" />}
                                    onClick={async () => {
                                      setDownloadingId(cert.certificateId);
                                      setError('');
                                      try {
                                        await downloadPublishingCertificatePdf(
                                          cert,
                                          authorCertMaster,
                                        );
                                      } catch {
                                        setError('Unable to download publishing certificate PDF.');
                                      } finally {
                                        setDownloadingId('');
                                      }
                                    }}
                                  >
                                    Download PDF
                                  </Button>
                                )}
                              </div>
                            </li>
                          );
                        })}

                        {documentsList
                          .filter((d) =>
                            String((d as { category?: string }).category ?? d.id)
                              .toLowerCase()
                              .includes('isbn'),
                          )
                          .map((isbnDoc) => (
                            <li
                              key={`cert-isbn-${isbnDoc.id}`}
                              className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <strong className="text-sm font-semibold text-[#0F172A]">
                                  ISBN Certificate — {isbnDoc.title}
                                </strong>
                                <p className="text-xs text-[#64748B]">
                                  {isbnDoc.subtitle || 'Official ISBN Allotment Certificate'}
                                </p>
                              </div>
                              {!isAdminPreview && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  loading={downloadingId === isbnDoc.id}
                                  leadingIcon={<Download className="size-3.5" />}
                                  onClick={() => void handleIsbnLetterDownload(isbnDoc)}
                                >
                                  Download PDF
                                </Button>
                              )}
                            </li>
                          ))}
                      </ul>
                    </section>
                  )}
                  <PortalDocumentsView
                    documents={documentsList}
                    busyId={downloadingId}
                    onDownloadLocalAgreement={(item) => {
                      if (item.agreement) void handlePdfDownload(item.agreement);
                    }}
                    onDownloadConnectedAgreement={(id, rev) =>
                      void handleConnectedAgreementPdf(id, rev)
                    }
                    onDownloadIsbnLetter={(item) => void handleIsbnLetterDownload(item)}
                    onOpenRoyalties={() => navigatePortal('royalties')}
                    onOpenPayments={() => navigatePortal('payments')}
                  />
                  {connected && publishingApi?.configured && executedConnectedReviews.length > 0 && (
                    <section aria-label="Recorded payment documents" className="space-y-3">
                      <h2 className="text-[18px] font-semibold">Payment acknowledgments</h2>
                      {executedConnectedReviews.map((rev) => (
                        <div key={rev.agreementId} className="rounded-[16px] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 space-y-2">
                          <h3 className="text-sm font-medium">{rev.bookTitle}</h3>
                          <AgreementFinancialRecords api={publishingApi} agreementId={rev.agreementId} />
                        </div>
                      ))}
                    </section>
                  )}
                </section>
              </div>
            )}

            {/* ============================================================== */}
            {/* ROYALTIES                                                      */}
            {/* ============================================================== */}
            {nav === 'royalties' && (
              <div className="space-y-6" data-testid="portal-royalties-view">
                <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[var(--ds-text)] lg:text-[28px]">
                  Royalties
                </h1>

                <AuthorMyRoyaltiesView
                  authorName={effectiveAuthor.name}
                  authorId={effectiveAuthor.id}
                  authorEmail={effectiveAuthor.portalEmail}
                  authorPhone={effectiveAuthor.mobileNumber || effectiveAuthor.whatsappNumber}
                  authorLocation={
                    [effectiveAuthor.city, effectiveAuthor.state].filter(Boolean).join(', ') ||
                    effectiveAuthor.location
                  }
                  readOnlyPreview={isAdminPreview}
                  statements={mergedPortalRoyaltyStatements}
                  books={scoped.books.map((b) => ({
                    id: b.id,
                    title: b.title,
                    planName: b.plan?.name,
                  }))}
                  bookConfigs={authorBookConfigs}
                />
              </div>
            )}

            {/* ============================================================== */}
            {/* SUPPORT                                                        */}
            {/* ============================================================== */}
            {nav === 'support' && (
              <div className="space-y-6" data-testid="portal-support-view">
                <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[var(--ds-text)] lg:text-[28px]">
                  Support
                </h1>

                {canUsePortalSupportTickets ? (
                  <div className="space-y-4">
                    {supportCompose ? <section className="rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 space-y-4 sm:p-5">
                      <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft size={16}/>} onClick={()=>setSupportCompose(false)}>Your conversations</Button>
                      <h2 className="text-lg font-semibold text-[var(--ds-navy)]">New conversation</h2>
                      <form onSubmit={handleNewTicket} className="space-y-4">
                        <Input
                          label="Subject"
                          required
                          maxLength={180}
                          value={ticketSubject}
                          onChange={(e) => setTicketSubject(e.target.value)}
                          placeholder="Cover proof, ISBN, or delivery inquiry"
                        />
                        <Select
                          label="Book"
                          value={ticketProjectId || '__general__'}
                          onValueChange={(v) => setTicketProjectId(v === '__general__' ? '' : v)}
                          options={[
                            { value: '__general__', label: 'General inquiry' },
                            ...scoped.books.map((b) => ({ value: b.id, label: b.title })),
                          ]}
                        />
                        <details className="space-y-3 rounded-lg border border-[var(--ds-border-subtle)] p-3">
                          <summary className="cursor-pointer text-sm font-medium text-[var(--ds-slate)]">Topic and priority</summary>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <Select label="Topic" value={ticketCategory} onValueChange={(v) => setTicketCategory(v as SupportCategory)}
                              options={supportCategories.filter(c => c !== 'Billing and payment').map(c => ({ value: c, label: c }))} />
                            <Select label="Priority" value={ticketPriority} onValueChange={(v) => setTicketPriority(v as SupportPriority)}
                              options={[{ value: 'normal', label: 'Normal' }, { value: 'high', label: 'Urgent' }]} />
                          </div>
                        </details>
                        <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[var(--ds-slate)]">
                          Message
                          <textarea
                            required
                            rows={4}
                            maxLength={4000}
                            value={ticketMessage}
                            onChange={(e) => setTicketMessage(e.target.value)}
                            placeholder="Write your message"
                            className="w-full rounded-[10px] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3.5 py-2.5 text-[15px] font-normal leading-[1.6] text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
                          />
                        </label>
                        <Button
                          type="submit"
                          variant="primary"
                          className="min-h-[46px] w-full sm:w-auto"
                          leadingIcon={<Send className="size-4" />}
                        >
                          Send message
                        </Button>
                      </form>
                    </section> : supportConversationId ? <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft size={16}/>} onClick={()=>setSupportConversationId(null)}>Your conversations</Button> : <section className="space-y-2 border-b border-[var(--ds-border-subtle)] pb-5">
                      <h2 className="text-xl font-semibold text-[var(--ds-navy)]">How can we help?</h2>
                      <p className="text-sm text-[var(--ds-slate)]">Talk to your publishing team.</p>
                      <Button variant="primary" className="min-h-11 w-full sm:w-auto" leadingIcon={<Plus size={16}/>} onClick={()=>setSupportCompose(true)}>New conversation</Button>
                    </section>}

                    {!supportCompose && <div className="space-y-4">
                      <section className="space-y-3" aria-label="Your conversations">
                        {!supportConversationId && <h2 className="text-lg font-semibold text-[var(--ds-navy)]">Your conversations</h2>}
                        {scoped.supportConversations.length === 0 ? (
                          <EmptyState
                            title="No conversations yet"
                            description="Messages sent to the publishing desk appear here."
                          />
                        ) : (
                          <div className="space-y-4">
                            {scoped.supportConversations.filter(t=>!supportConversationId||t.id===supportConversationId).map((t) => (
                              <article key={t.id} className={supportConversationId?'space-y-3':'rounded-xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4'}>
                                <button type="button" aria-expanded={supportConversationId===t.id} onClick={()=>setSupportConversationId(supportConversationId===t.id?null:t.id)} className="flex w-full min-h-12 items-center justify-between gap-2 py-2 text-left focus-visible:outline-2">
                                  <div>
                                    <strong className="text-[15px] text-[var(--ds-text)]">
                                      {t.subject}
                                    </strong>
                                    <div className="text-[13px] text-[var(--ds-text-muted)]">
                                      {t.category}
                                    </div>
                                  </div>
                                  <Status
                                    tone={
                                      t.state === 'resolved' || t.state === 'closed'
                                        ? 'success'
                                        : t.state === 'awaiting_author'
                                          ? 'warning'
                                          : 'info'
                                    }
                                    label={
                                      supportStates[t.state as keyof typeof supportStates] ??
                                      t.state
                                    }
                                  />
                                  <ChevronDown className={cn("size-4 shrink-0 text-[var(--ds-slate)]",supportConversationId===t.id&&"rotate-180")} aria-hidden="true" />
                                </button>
                                {supportConversationId===t.id&&<><div className="space-y-2 py-2">
                                  <ol className="space-y-2">
                                  {t.messages.map((m) => (
                                    <li
                                      key={m.id}
                                      className={cn(
                                        'rounded-xl px-3.5 py-3 text-[14px] leading-relaxed',
                                        m.from === 'You'
                                          ? 'ml-auto max-w-[90%] bg-[var(--ds-navy-tint)] text-[var(--ds-text)]'
                                          : 'mr-auto max-w-[90%] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-text)]',
                                      )}
                                    >
                                      <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">
                                        {m.from} · {new Date(m.at).toLocaleString('en-IN')}
                                      </div>
                                      <p className="mt-1 whitespace-pre-wrap break-words">{m.text}</p>
                                    </li>
                                  ))}
                                  </ol>
                                </div>

                                {t.canReply && (
                                  <form
                                    onSubmit={(e) => handleReplySubmit(e, t.id)}
                                    className="flex gap-2"
                                  >
                                    <input
                                      aria-label={`Reply to ${t.subject}`}
                                      maxLength={4000}
                                      value={replyDrafts[t.id] ?? ''}
                                      onChange={(e) =>
                                        setReplyDrafts((prev) => ({
                                          ...prev,
                                          [t.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Write a reply"
                                      className="min-h-[44px] min-w-0 flex-1 rounded-[10px] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 text-[14px] text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
                                    />
                                    <Button
                                      type="submit"
                                      size="sm"
                                      variant="secondary"
                                      className="min-h-[44px]"
                                      leadingIcon={<Send className="size-3.5" />}
                                    >
                                      Reply
                                    </Button>
                                  </form>
                                )}
                                </>}
                              </article>
                            ))}
                          </div>
                        )}
                        {supportConversationId&&!scoped.supportConversations.some(t=>t.id===supportConversationId)&&<p className="text-sm text-[var(--ds-text-muted)]">Conversation not available. Return to your conversations.</p>}
                      </section>

                      <PublishingTeamContactCard
                        bookTitle={scoped.books[0]?.title ?? effectiveAuthor.title ?? 'my book'}
                      />
                    </div>}
                  </div>
                ) : (
                  <div className="max-w-xl space-y-4">
                    <PublishingTeamContactCard
                      bookTitle={
                        connectedRequests[0]?.bookTitle ||
                        connectedReviews[0]?.bookTitle ||
                        'my publishing request'
                      }
                    />
                  </div>
                )}
              </div>
            )}

            {/* ============================================================== */}
            {/* MY PROFILE                                                     */}
            {/* ============================================================== */}
            {(nav === 'profile' || profileOpened) && isNavAllowed('profile', eligibility) &&
              <div hidden={nav !== 'profile'}>
                <div className="space-y-6">
                  {unifiedShell && <a href="/account?accountTab=profile" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-[var(--ds-navy)]"><ArrowLeft size={16} aria-hidden="true"/> Account details &amp; security</a>}
                  <AuthorProfilePage
                    author={effectiveAuthor}
                    agreements={agreements}
                    publishedBooksCount={publishedBooksCount}
                    onSaveProfile={async (patch) => {
                      if (!onUpdateProfile) {
                        throw new Error(
                          'Sign in to save your profile changes.',
                        );
                      }
                      return onUpdateProfile(patch);
                    }}
                    onOpenAgreements={() =>
                      navigatePortal(
                        eligibility.state === 'activated_author' ? 'books' : 'agreement',
                        { section: 'agreement' },
                      )
                    }
                  />
                </div>
              </div>}
          </>
        )}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Navigation (< 768px, 11-12px labels, 44px+ targets, Main-30 AstralIcons) */}
      {!unifiedShell && <nav
        aria-label="Mobile Author Portal navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--astral-ice)] bg-white/95 shadow-[0_-6px_20px_-12px_rgba(10,42,102,0.12)] backdrop-blur-md md:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div
          className="mx-auto grid max-w-lg"
          style={{ gridTemplateColumns: `repeat(${mobileNav.length}, minmax(0, 1fr))` }}
        >
          {mobileNav.map((item) => {
            const isActive = nav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => navigatePortal(item.id)}
                className={cn(
                  'relative flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--astral-navy)] sm:text-[12px]',
                  isActive
                    ? 'font-semibold text-[var(--astral-navy)]'
                    : 'text-[var(--astral-slate)] hover:text-[var(--astral-navy)]',
                )}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 h-[2.5px] w-7 -translate-x-1/2 rounded-b-full bg-[var(--astral-copper)]"
                  />
                )}
                <span className="relative">
                  <AstralIcon name={getPortalNavIconName(item.id)} size={20} decorative />
                  {item.badge ? (
                    <span className="absolute -top-1.5 -right-2.5 rounded-full bg-[var(--astral-copper)] px-1 text-[10px] font-bold leading-4 text-white tabular-nums">
                      {item.badge}
                    </span>
                  ) : null}
                </span>
                <span className="truncate">{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>}

      {/* Proof Approval / Revision Confirmation Dialog */}
      <Dialog
        open={Boolean(pendingProofConfirm)}
        onOpenChange={(open) => {
          if (!open) setPendingProofConfirm(null);
        }}
        maxWidth="sm"
        title={
          pendingProofConfirm?.decision === 'approved_demo'
            ? 'Confirm proof approval'
            : 'Request proof revisions'
        }
        description={
          pendingProofConfirm
            ? `${pendingProofConfirm.proof.kindLabel} · ${pendingProofConfirm.proof.fileName} (${pendingProofConfirm.proof.editionLabel})`
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              className="min-h-[44px]"
              onClick={() => setPendingProofConfirm(null)}
            >
              Cancel
            </Button>
            <Button variant="primary" className="min-h-[44px]" onClick={confirmProofDecision}>
              {pendingProofConfirm?.decision === 'approved_demo'
                ? 'Approve proof'
                : 'Submit revision request'}
            </Button>
          </>
        }
      >
        {pendingProofConfirm && (
          <div className="space-y-3 text-[14px] leading-[1.6] text-[var(--ds-slate)]">
            {pendingProofConfirm.decision === 'approved_demo' ? (
              <p>
                Confirm approval for{' '}
                <strong className="text-[var(--ds-text)]">
                  {pendingProofConfirm.proof.fileName}
                </strong>
                .
              </p>
            ) : (
              <p>
                Request revisions for{' '}
                <strong className="text-[var(--ds-text)]">
                  {pendingProofConfirm.proof.fileName}
                </strong>
                .
              </p>
            )}
            {isDemoMode && (
              <p className="rounded-[10px] border border-[var(--ds-warning-border)] bg-[var(--ds-warning-bg)] px-3 py-2 text-[13px] text-[var(--ds-warning-text)]">
                Preview mode: changes remain in this preview session.
              </p>
            )}
          </div>
        )}
      </Dialog>

      {/* Account Sheet */}
      <Sheet open={accountSheetOpen} onOpenChange={setAccountSheetOpen}>
        <SheetContent
          side="right"
          className="w-full max-w-[380px] border-l border-[var(--ds-border)] bg-[var(--ds-surface)] p-0 sm:max-w-[380px]"
        >
          <SheetHeader className="border-b border-[var(--ds-border-subtle)] px-5 py-4">
            <SheetTitle className="text-[16px] font-bold text-[var(--ds-text)]">
              {effectiveAuthor.name}
            </SheetTitle>
            <SheetDescription className="text-[13px] text-[var(--ds-text-muted)]">
              {effectiveAuthor.portalEmail || 'Astralink Account'}
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 space-y-5 px-5 py-4 text-[14px]">
            <div className="space-y-2">
              <a href={import.meta.env.BASE_URL === '/author-portal/' ? '/account' : 'https://astralink.in/account'}
                className="ds-focusable flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium text-[var(--ds-navy)] hover:bg-[var(--ds-surface-hover)]">
                <User className="size-4" aria-hidden="true" /> My Account
              </a>
              <div className="space-y-1 md:hidden">
                {eligibility.canAccessDocuments && <Button variant="ghost" className="w-full justify-start" leadingIcon={<FolderOpen className="size-4" />}
                  onClick={() => { setAccountSheetOpen(false); navigatePortal('documents'); }}>Documents</Button>}
                {!mobileNav.some(item => item.id === 'support') && <Button variant="ghost" className="w-full justify-start" leadingIcon={<Headphones className="size-4" />}
                  onClick={() => { setAccountSheetOpen(false); navigatePortal('support'); }}>Support</Button>}
              </div>
            </div>

            {/* Desktop Sidebar Layout Preference */}
            <div className={cn("hidden space-y-2 border-t border-[var(--astral-ice)] pt-4", !unifiedShell && "md:block")}>
              <div className="text-[12px] font-semibold text-[var(--astral-slate)]">
                Sidebar layout
              </div>
              <div className="grid grid-cols-3 gap-1.5 rounded-[10px] bg-[var(--astral-ice-tint)] p-1">
                {SIDEBAR_MODE_OPTIONS.map((opt) => {
                  const selected = portalShellPref.mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setPortalShellPref((prev) => transitionSidebarMode(prev, opt.id))
                      }
                      className={cn(
                        'min-h-[36px] rounded-[8px] px-2 text-[12px] font-medium transition-colors',
                        selected
                          ? 'bg-[var(--astral-navy)] font-semibold text-white'
                          : 'text-[var(--astral-slate)] hover:bg-white hover:text-[var(--astral-navy)]',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 border-t border-[var(--ds-border-subtle)] pt-4">
              {onRefresh && connected && (
                <Button
                  variant="secondary"
                  className="min-h-[44px] w-full"
                  loading={loading}
                  leadingIcon={<RefreshCw className="size-4" />}
                  onClick={() => {
                    onRefresh();
                    void refreshConnectedAgreements();
                    setAccountSheetOpen(false);
                  }}
                >
                  Refresh account
                </Button>
              )}
              {isAdminPreview && onExitToAdmin && (
                <Button
                  variant="secondary"
                  className="min-h-[44px] w-full"
                  leadingIcon={<ArrowLeft className="size-4" />}
                  onClick={() => {
                    setAccountSheetOpen(false);
                    onExitToAdmin();
                  }}
                >
                  Return to Admin
                </Button>
              )}
              {onSignOut && (
                <Button
                  variant="ghost"
                  className="min-h-[44px] w-full text-[var(--ds-danger-text)]"
                  leadingIcon={<LogOut className="size-4" />}
                  onClick={() => {
                    setAccountSheetOpen(false);
                    onSignOut();
                  }}
                >
                  Sign out
                </Button>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
