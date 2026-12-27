import { authorMilestoneProgress } from '../../../../main/src/lib/authorMilestoneProgress.ts';
import type { Author } from '../authors/crmModel.ts';
import type { AuthorProfileCompletionSummary } from '../authors/authorProfileModel.ts';
import {
  currentAgreement,
  invitationActive,
  invitationDaysRemaining,
} from '../agreements/agreementModel.ts';
import type { AgreementState, DemoAgreement } from '../agreements/agreementModel.ts';
import type { OpsState } from '../books/distributionModel.ts';
import { resolveApprovedCover } from '../books/catalogueModel.ts';
import type { AuthorPortalFinanceRecord } from '../finance/financeModel.ts';
import {
  BOOK_STAGES,
  PLATFORM_DEFINITIONS,
  computeBookProductionSummary,
  ensureEditionIsbnRecord,
  validatePlatformUrl,
} from '../projects/bookProductionModel.ts';
import type { BookProductionState, BookStageSummary } from '../projects/bookProductionModel.ts';
import { currentProofs } from '../projects/projectModel.ts';
import type { Project } from '../projects/projectModel.ts';
import type {
  AgreementRequestStatus,
  AgreementReviewSummary,
} from '../../backend/publishingOperations.ts';
import type { SegmentedProgressStage } from '../../design-system/Progress.tsx';
import type { AstralIconName } from '../../components/icons/AstralIcon.tsx';
import {
  DEFAULT_SHELL_PREF,
  parseAndMigrateShellPref,
} from '../../app/shellNavigation.ts';
import type { ShellPref } from '../../app/shellNavigation.ts';
import type { AuthorEarningsRow, ScopedAuthorPortalData } from './authorPortalModel.ts';


export type BookDirectoryCategory = 'all' | 'attention' | 'in_progress' | 'published';

/* -------------------------------------------------------------------------- */
/* Phase 02 — Personalized Greeting, Main-30 Icon Maps & Portal Sidebar Pref  */
/* -------------------------------------------------------------------------- */

export const PORTAL_SHELL_PREF_KEY = 'astralink.portal.shell.v1';

export function readPortalShellPref(storage?: Pick<Storage, 'getItem'> | null): ShellPref {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return { ...DEFAULT_SHELL_PREF };
  try {
    return parseAndMigrateShellPref(store.getItem(PORTAL_SHELL_PREF_KEY));
  } catch {
    return { ...DEFAULT_SHELL_PREF };
  }
}

export function writePortalShellPref(
  pref: ShellPref,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return;
  try {
    store.setItem(PORTAL_SHELL_PREF_KEY, JSON.stringify(pref));
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

const HONORIFIC_PREFIX = /^(dr|mr|mrs|ms|prof|shri|smt)\.?\s+/i;

/**
 * Returns a simple local-time greeting using the authenticated author's first name.
 * Examples: "Good morning, Mayank", "Good afternoon, Mayank", "Good evening, Mayank".
 */
export function getTimeBasedGreeting(authorName: string, now: Date = new Date()): string {
  const hour = now.getHours();
  const salutation =
    hour >= 5 && hour < 12
      ? 'Good morning'
      : hour >= 12 && hour < 17
        ? 'Good afternoon'
        : 'Good evening';
  const cleaned = authorName.trim().replace(HONORIFIC_PREFIX, '').trim();
  const firstName = cleaned.split(/\s+/)[0] ?? '';
  if (!firstName || /^account$/i.test(firstName)) {
    return salutation;
  }
  return `${salutation}, ${firstName}`;
}

export function getPortalNavIconName(navId: PortalNavId): AstralIconName {
  switch (navId) {
    case 'home':
      return 'home';
    case 'books':
      return 'publish-book';
    case 'payments':
      return 'transparent-pricing';
    case 'royalties':
      return 'royalty-tracking';
    case 'documents':
      return 'copyright';
    case 'support':
      return 'author-support';
    case 'plans':
      return 'plan-finder';
    case 'agreement':
      return 'editorial-desk';
    case 'profile':
      return 'authors';
  }
}

export function getProductionStageIconName(
  stageId: BookStageSummary['id'],
): AstralIconName {
  switch (stageId) {
    case 'manuscript':
      return 'editorial-desk';
    case 'cover':
      return 'cover-design';
    case 'draft':
      return 'interior-typesetting';
    case 'isbn':
      return 'isbn-barcode';
    case 'final-approval':
      return 'proof-approval';
    case 'publishing':
      return 'distribution';
  }
}

export function getBookSectionIconName(
  sectionId: BookWorkspaceSectionId,
): AstralIconName {
  switch (sectionId) {
    case 'progress':
      return 'timeline';
    case 'proofs':
      return 'proof-approval';
    case 'agreement':
      return 'editorial-desk';
    case 'files':
      return 'paperback-ebook';
    case 'links':
      return 'distribution';
  }
}

export function filterBooksByCategory(
  directory: readonly BookDirectoryCard[],
  category: BookDirectoryCategory,
): BookDirectoryCard[] {
  if (category === 'attention') return directory.filter(card => card.pendingCount > 0);
  if (category === 'in_progress') {
    return directory.filter((card) => !card.published);
  }
  if (category === 'published') {
    return directory.filter((card) => card.published);
  }
  return [...directory];
}

/* -------------------------------------------------------------------------- */
/* Phase 01 — Navigation & Eligibility Model                                  */
/* -------------------------------------------------------------------------- */

export type AuthorAccountState =
  | 'registered_user'
  | 'publishing_applicant'
  | 'activated_author';

export type PortalNavId =
  | 'home'
  | 'plans'
  | 'agreement'
  | 'books'
  | 'payments'
  | 'royalties'
  | 'documents'
  | 'support'
  | 'profile';

export type BookWorkspaceSectionId =
  | 'progress'
  | 'proofs'
  | 'agreement'
  | 'files'
  | 'links';

export interface PortalNavDescriptor {
  id: PortalNavId;
  label: string;
  mobileLabel: string;
  badge?: number;
}

export interface AccountEligibilityInput {
  /** True only when backend /api/v1/author-portal/profile returned an activated author record, or in verified preview. */
  hasVerifiedAuthorWorkspace: boolean;
  /** Connected mode flag — prevents preview heuristics from granting activation in live sessions. */
  connected: boolean;
  /** Author-owned production projects (already filtered to this author). */
  books: readonly Project[];
  /** Author-owned agreements (already filtered to this author). */
  agreements: readonly DemoAgreement[];
  /** Connected agreement requests (/api/v1/my-agreement-requests) for unlinked / applicant users. */
  connectedRequests?: readonly AgreementRequestStatus[];
  /** Connected agreement reviews (/api/v1/agreement-reviews) for unlinked / applicant users. */
  connectedReviews?: readonly AgreementReviewSummary[];
  /** Finance records (preview or synced) used to check qualifying payment when evaluating preview activation. */
  financeRecords?: readonly AuthorPortalFinanceRecord[];
}

export interface AccountEligibilitySnapshot {
  state: AuthorAccountState;
  hasExecutedAgreement: boolean;
  hasActiveAgreementRequest: boolean;
  hasQualifyingPayment: boolean;
  canAccessPayments: boolean;
  canAccessDocuments: boolean;
  canAccessAuthorProfileFields: boolean;
  canStartAdditionalBook: boolean;
}

/**
 * Resolves the customer's verified account state strictly from authoritative persisted records.
 * - Never trusts frontend-only activation flags.
 * - Preserves full portal access for existing activated authors purchasing another publishing package.
 */
export function resolveAuthorAccountEligibility(
  input: AccountEligibilityInput,
): AccountEligibilitySnapshot {
  const connectedRequests = input.connectedRequests ?? [];
  const connectedReviews = input.connectedReviews ?? [];
  const financeRecords = input.financeRecords ?? [];

  const hasExecutedAgreement =
    input.agreements.some((a) => a.status === 'signed_and_executed') ||
    connectedReviews.some((r) => r.executed === true) ||
    connectedRequests.some((r) => r.status === 'completed');

  const hasActiveAgreementRequest =
    input.agreements.length > 0 ||
    connectedReviews.length > 0 ||
    connectedRequests.some((r) => r.status !== 'closed');

  const hasQualifyingPayment = financeRecords.some(
    (fin) => fin.receivedPaise > 0 || fin.status === 'paid' || fin.status === 'partially_paid',
  );

  // Connected mode: server-confirmed author profile (/api/v1/author-portal/profile) is the sole gate
  // for the activated_author state.
  if (input.connected) {
    if (input.hasVerifiedAuthorWorkspace) {
      return {
        state: 'activated_author',
        hasExecutedAgreement: hasExecutedAgreement || input.books.length > 0,
        hasActiveAgreementRequest: hasActiveAgreementRequest || input.books.length > 0,
        hasQualifyingPayment: hasQualifyingPayment || input.books.length > 0,
        canAccessPayments: true,
        canAccessDocuments: true,
        canAccessAuthorProfileFields: true,
        canStartAdditionalBook: true,
      };
    }

    if (hasActiveAgreementRequest) {
      return {
        state: 'publishing_applicant',
        hasExecutedAgreement,
        hasActiveAgreementRequest: true,
        hasQualifyingPayment,
        canAccessPayments: hasExecutedAgreement,
        canAccessDocuments: hasExecutedAgreement,
        canAccessAuthorProfileFields: hasExecutedAgreement,
        canStartAdditionalBook: false,
      };
    }

    return {
      state: 'registered_user',
      hasExecutedAgreement: false,
      hasActiveAgreementRequest: false,
      hasQualifyingPayment: false,
      canAccessPayments: false,
      canAccessDocuments: false,
      canAccessAuthorProfileFields: false,
      canStartAdditionalBook: false,
    };
  }

  // Preview / synthetic mode: derived strictly from actual preview records (no bypass flags).
  const isActivatedInPreview =
    input.books.length > 0 && (input.hasVerifiedAuthorWorkspace || hasExecutedAgreement || hasQualifyingPayment);

  if (isActivatedInPreview) {
    return {
      state: 'activated_author',
      hasExecutedAgreement: hasExecutedAgreement || input.books.some((b) => b.publishedDemo),
      hasActiveAgreementRequest: true,
      hasQualifyingPayment: hasQualifyingPayment || input.books.some((b) => b.publishedDemo),
      canAccessPayments: true,
      canAccessDocuments: true,
      canAccessAuthorProfileFields: hasExecutedAgreement || input.books.length > 0,
      canStartAdditionalBook: true,
    };
  }

  if (hasActiveAgreementRequest) {
    return {
      state: 'publishing_applicant',
      hasExecutedAgreement,
      hasActiveAgreementRequest: true,
      hasQualifyingPayment,
      canAccessPayments: hasExecutedAgreement,
      canAccessDocuments: hasExecutedAgreement,
      canAccessAuthorProfileFields: hasExecutedAgreement,
      canStartAdditionalBook: false,
    };
  }

  return {
    state: 'registered_user',
    hasExecutedAgreement: false,
    hasActiveAgreementRequest: false,
    hasQualifyingPayment: false,
    canAccessPayments: false,
    canAccessDocuments: false,
    canAccessAuthorProfileFields: false,
    canStartAdditionalBook: false,
  };
}

export interface NavBadgeCounts {
  pendingBookActions?: number;
  pendingPayments?: number;
  openSupport?: number;
  profilePending?: number;
  pendingAgreement?: number;
}

/**
 * Returns desktop horizontal navigation items strictly filtered by verified account eligibility.
 * - Activated Author: Home, My Books, Payments, Royalties, My Documents, Support (My Profile stays in header).
 * - Publishing Applicant: Home, Agreement, [Payments, My Documents if executed], Support.
 * - Registered User: Home, Publishing Plans, Support.
 */
export function getEligibleDesktopNav(
  eligibility: AccountEligibilitySnapshot,
  badges: NavBadgeCounts = {},
): PortalNavDescriptor[] {
  if (eligibility.state === 'activated_author') {
    return [
      { id: 'home', label: 'Home', mobileLabel: 'Home' },
      {
        id: 'books',
        label: 'My Books',
        mobileLabel: 'Books',
        badge: badges.pendingBookActions || undefined,
      },
      {
        id: 'payments',
        label: 'Payments',
        mobileLabel: 'Payments',
        badge: badges.pendingPayments || undefined,
      },
      { id: 'royalties', label: 'Royalties', mobileLabel: 'Royalties' },
      { id: 'documents', label: 'My Documents', mobileLabel: 'Documents' },
      {
        id: 'support',
        label: 'Support',
        mobileLabel: 'Support',
        badge: badges.openSupport || undefined,
      },
    ];
  }

  if (eligibility.state === 'publishing_applicant') {
    const items: PortalNavDescriptor[] = [
      { id: 'home', label: 'Home', mobileLabel: 'Home' },
      {
        id: 'agreement',
        label: 'Agreement',
        mobileLabel: 'Agreement',
        badge: badges.pendingAgreement || undefined,
      },
    ];
    if (eligibility.canAccessPayments) {
      items.push({
        id: 'payments',
        label: 'Payments',
        mobileLabel: 'Payments',
        badge: badges.pendingPayments || undefined,
      });
    }
    if (eligibility.canAccessDocuments) {
      items.push({ id: 'documents', label: 'My Documents', mobileLabel: 'Documents' });
    }
    items.push({
      id: 'support',
      label: 'Support',
      mobileLabel: 'Support',
      badge: badges.openSupport || undefined,
    });
    return items;
  }

  // Registered User
  return [
    { id: 'home', label: 'Home', mobileLabel: 'Home' },
    { id: 'plans', label: 'Publishing Plans', mobileLabel: 'Plans' },
    {
      id: 'support',
      label: 'Support',
      mobileLabel: 'Support',
      badge: badges.openSupport || undefined,
    },
  ];
}

/**
 * Returns mobile bottom navigation items (<= 5 slots).
 * - Activated Author: Home, Books, Payments, Royalties, Profile (Documents & Support accessible via header + Profile).
 * - Publishing Applicant: Home, Agreement, [Payments if executed], Support, Profile.
 * - Registered User: Home, Plans, Support, Profile.
 */
export function getEligibleMobileNav(
  eligibility: AccountEligibilitySnapshot,
  badges: NavBadgeCounts = {},
): PortalNavDescriptor[] {
  if (eligibility.state === 'activated_author') {
    return [
      { id: 'home', label: 'Home', mobileLabel: 'Home' },
      {
        id: 'books',
        label: 'My Books',
        mobileLabel: 'Books',
        badge: badges.pendingBookActions || undefined,
      },
      {
        id: 'payments',
        label: 'Payments',
        mobileLabel: 'Payments',
        badge: badges.pendingPayments || undefined,
      },
      { id: 'royalties', label: 'Royalties', mobileLabel: 'Royalties' },
      {
        id: 'profile',
        label: 'My Profile',
        mobileLabel: 'Profile',
        badge: badges.profilePending || undefined,
      },
    ];
  }

  if (eligibility.state === 'publishing_applicant') {
    const items: PortalNavDescriptor[] = [
      { id: 'home', label: 'Home', mobileLabel: 'Home' },
      {
        id: 'agreement',
        label: 'Agreement',
        mobileLabel: 'Agreement',
        badge: badges.pendingAgreement || undefined,
      },
    ];
    if (eligibility.canAccessPayments) {
      items.push({
        id: 'payments',
        label: 'Payments',
        mobileLabel: 'Payments',
        badge: badges.pendingPayments || undefined,
      });
    }
    items.push({
      id: 'support',
      label: 'Support',
      mobileLabel: 'Support',
      badge: badges.openSupport || undefined,
    });
    items.push({
      id: 'profile',
      label: 'My Profile',
      mobileLabel: 'Profile',
      badge: badges.profilePending || undefined,
    });
    return items.slice(0, 5);
  }

  return [
    { id: 'home', label: 'Home', mobileLabel: 'Home' },
    { id: 'plans', label: 'Publishing Plans', mobileLabel: 'Plans' },
    {
      id: 'support',
      label: 'Support',
      mobileLabel: 'Support',
      badge: badges.openSupport || undefined,
    },
    { id: 'profile', label: 'My Profile', mobileLabel: 'Profile' },
  ];
}

export function isNavAllowed(
  navId: PortalNavId,
  eligibility: AccountEligibilitySnapshot,
): boolean {
  if (navId === 'home' || navId === 'support' || navId === 'profile') return true;
  if (eligibility.state === 'activated_author') {
    return (
      navId === 'books' ||
      navId === 'payments' ||
      navId === 'royalties' ||
      navId === 'documents' ||
      navId === 'plans' ||
      navId === 'agreement'
    );
  }
  if (eligibility.state === 'publishing_applicant') {
    if (navId === 'agreement' || navId === 'plans') return true;
    if (navId === 'payments') return eligibility.canAccessPayments;
    if (navId === 'documents') return eligibility.canAccessDocuments;
    return false;
  }
  return navId === 'plans';
}

/* -------------------------------------------------------------------------- */
/* Phase 02 — Six-Stage Production & My Books Directory                       */
/* -------------------------------------------------------------------------- */

export const SIX_PRODUCTION_STAGE_LABELS = [
  'Manuscript',
  'Cover Design',
  'Draft',
  'ISBN',
  'Final Approval',
  'Publishing',
] as const;

export interface BookDirectoryCard {
  projectId: string;
  title: string;
  authorName: string;
  planName: string;
  coverUrl: string | null;
  coverFileName: string | null;
  stages: SegmentedProgressStage[];
  stageSummaries: BookStageSummary[];
  completedStages: number;
  totalStages: number;
  progressPercent: number;
  currentStageLabel: string;
  statusTone: 'success' | 'info' | 'warning' | 'neutral';
  statusLabel: string;
  pendingActionLabel: string | null;
  pendingActionCta?: string;
  pendingActionSection: BookWorkspaceSectionId | null;
  pendingCount: number;
  published: boolean;
  liveStoreCount: number;
  agreementStatus: DemoAgreement['status'] | null;
}

function mapStageToSegmentState(stage: BookStageSummary): SegmentedProgressStage['state'] {
  if (stage.status === 'done') return 'done';
  if (stage.status === 'attention') return 'attention';
  if (stage.status === 'active' || stage.status === 'waiting') return 'current';
  return 'pending';
}

const AUTHOR_STAGE_DISPLAY_NAMES: Record<BookStageSummary['id'], string> = {
  manuscript: 'Manuscript',
  cover: 'Cover Design',
  draft: 'Draft',
  isbn: 'ISBN',
  'final-approval': 'Final Approval',
  publishing: 'Publishing',
};

export function buildBookSixStageSummary(input: {
  project: Project;
  agreements: AgreementState;
  ops: OpsState;
  demo: boolean;
  productionState?: BookProductionState | null;
}): {
  stages: SegmentedProgressStage[];
  stageSummaries: BookStageSummary[];
  completedStages: number;
  progressPercent: number;
  currentStageLabel: string;
  published: boolean;
  liveStoreCount: number;
} {
  const prod = input.productionState ?? undefined;
  const summary = computeBookProductionSummary(
    input.project,
    input.agreements,
    input.ops,
    input.demo,
    undefined,
    prod?.draftParts,
    prod?.isbnByEdition,
    prod?.cover,
    prod?.publishing,
  );

  const orderedSummaries: BookStageSummary[] = BOOK_STAGES.map((def) => summary.stages[def.id]);

  const stages: SegmentedProgressStage[] = orderedSummaries.map((st) => ({
    id: st.id,
    label: AUTHOR_STAGE_DISPLAY_NAMES[st.id],
    state: mapStageToSegmentState(st),
  }));

  const completedStages = stages.filter((s) => s.state === 'done').length;
  const progressPercent = Math.round((completedStages / 6) * 100);
  const currentStage =
    orderedSummaries.find((s) => s.status === 'attention') ??
    orderedSummaries.find((s) => s.status === 'waiting' || s.status === 'active') ??
    orderedSummaries.find((s) => s.status !== 'done') ??
    orderedSummaries[orderedSummaries.length - 1];

  const liveStoreCount = prod
    ? PLATFORM_DEFINITIONS.filter((def) => {
        const rec = prod.publishing.platformLinks[def.key];
        return Boolean(rec?.url && validatePlatformUrl(def.key, rec.url).valid);
      }).length
    : 0;

  const published = input.project.manualPublication===true ||
    (input.demo && (Boolean(input.project.publishedDemo) || orderedSummaries.every((s) => s.status === 'done'))) ||
    Boolean(prod?.publishing.publishedAt && Number.isFinite(Date.parse(prod.publishing.publishedAt))) ||
    liveStoreCount > 0;

  return {
    stages,
    stageSummaries: orderedSummaries,
    completedStages,
    progressPercent,
    currentStageLabel: published
      ? 'Published'
      : AUTHOR_STAGE_DISPLAY_NAMES[currentStage.id],
    published,
    liveStoreCount,
  };
}

export function buildAuthorBookDirectory(input: {
  author: Author;
  books: readonly Project[];
  agreements: AgreementState;
  ops: OpsState;
  demo: boolean;
  atNow: string;
  productionByProjectId?: Record<string, BookProductionState | undefined>;
}): BookDirectoryCard[] {
  const ownedAgreements = input.agreements.filter((a) => a.authorId === input.author.id);

  return input.books.map((project) => {
    const prod = input.productionByProjectId?.[project.id] ?? null;
    const agreement = currentAgreement(ownedAgreements, project.id);
    const six = buildBookSixStageSummary({
      project,
      agreements: ownedAgreements,
      ops: input.ops,
      demo: input.demo,
      productionState: prod,
    });
    const cover = resolveApprovedCover(project, prod);

    const progress = authorMilestoneProgress(!input.demo && Array.isArray(project.milestones) ? project.milestones : undefined);
    const pendingProofItems = currentProofs(project).filter(
      (pr) => pr.state === 'pending' && project.state === 'active' && !project.publishedDemo,
    );
    const awaitingDraftParts =
      prod?.draftParts.filter((part) => part.status === 'awaiting_approval') ?? [];
    const coverWaiting =
      prod?.cover.approvalStatus === 'awaiting_selection' ||
      prod?.cover.approvalStatus === 'concept_selected';

    const agreementNeedsReview = Boolean(
      agreement &&
        invitationActive(agreement, input.atNow) &&
        agreement.status === 'draft_link_created',
    );
    const agreementNeedsSignature = Boolean(
      agreement &&
        invitationActive(agreement, input.atNow) &&
        agreement.status === 'approved_by_admin',
    );

    const pendingCount =
      (agreementNeedsReview || agreementNeedsSignature ? 1 : 0) +
      Math.max(pendingProofItems.length, progress.review ? 1 : 0) +
      awaitingDraftParts.length +
      (coverWaiting ? 1 : 0);

    let pendingActionLabel: string | null = null;
    let pendingActionSection: BookWorkspaceSectionId | null = null;

    if (agreementNeedsSignature) {
      pendingActionLabel = 'Signature required';
      pendingActionSection = 'agreement';
    } else if (agreementNeedsReview) {
      pendingActionLabel = 'Agreement review pending';
      pendingActionSection = 'agreement';
    } else if (awaitingDraftParts.length > 0) {
      pendingActionLabel = `${awaitingDraftParts.length} draft part${awaitingDraftParts.length === 1 ? '' : 's'} to review`;
      pendingActionSection = 'proofs';
    } else if (coverWaiting) {
      pendingActionLabel = 'Cover approval pending';
      pendingActionSection = 'proofs';
    } else if (progress.review || pendingProofItems.length > 0) {
      pendingActionLabel = 'Proof approval pending';
      pendingActionSection = 'proofs';
    }

    const currentStageLabel = progress.summary || six.currentStageLabel;
    const statusTone: BookDirectoryCard['statusTone'] = six.published
      ? 'success'
      : pendingActionLabel
        ? 'warning'
        : six.completedStages > 0
          ? 'info'
          : 'neutral';

    const statusLabel = six.published
      ? 'Published'
      : pendingActionLabel
        ? 'Action required'
        : currentStageLabel;

    return {
      projectId: project.id,
      title: project.title,
      authorName: input.author.penName || input.author.name,
      planName: project.plan?.name ?? '',
      coverUrl: cover.url,
      coverFileName: cover.fileName,
      stages: progress.rows.length ? progress.rows.map(row => ({
        id:row.id, label:row.title, state:row.done ? 'done' : row.review ? 'attention' : 'pending',
      })) : six.stages,
      stageSummaries: six.stageSummaries,
      completedStages: progress.rows.length ? progress.completed : six.completedStages,
      totalStages: project.manualPublication ? 0 : progress.rows.length || 6,
      progressPercent: progress.rows.length ? Math.round(100 * progress.completed / progress.rows.length) : six.progressPercent,
      currentStageLabel,
      statusTone,
      statusLabel,
      pendingActionLabel,
      pendingActionCta: pendingActionSection === 'agreement' ? 'Review agreement'
        : pendingActionSection !== 'proofs' ? undefined
        : awaitingDraftParts.length ? 'Review draft' : coverWaiting ? 'Review cover' : 'Review proof',
      pendingActionSection,
      pendingCount,
      published: six.published,
      liveStoreCount: six.liveStoreCount,
      agreementStatus: agreement?.status ?? null,
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Phase 02 — Adaptive Home Priority Queue                                    */
/* -------------------------------------------------------------------------- */

export type AdaptiveHomeActionKind =
  | 'select_plan'
  | 'agreement_review'
  | 'agreement_sign'
  | 'payment_pending'
  | 'manuscript_upload'
  | 'proof_approval'
  | 'profile_incomplete'
  | 'book_production'
  | 'royalties_available'
  | 'published_book';

export function getHomeActionIconName(kind: AdaptiveHomeActionKind): AstralIconName {
  switch (kind) {
    case 'select_plan':
      return 'plan-finder';
    case 'agreement_review':
    case 'agreement_sign':
      return 'editorial-desk';
    case 'payment_pending':
      return 'transparent-pricing';
    case 'manuscript_upload':
      return 'paperback-ebook';
    case 'proof_approval':
      return 'proof-approval';
    case 'profile_incomplete':
      return 'authors';
    case 'book_production':
      return 'timeline';
    case 'royalties_available':
      return 'royalty-tracking';
    case 'published_book':
      return 'distribution';
  }
}

export interface AdaptiveHomeAction {
  id: string;
  kind: AdaptiveHomeActionKind;
  priority: number;
  title: string;
  detail: string;
  ctaLabel: string;
  targetNav: PortalNavId;
  targetProjectId?: string;
  targetBookSection?: BookWorkspaceSectionId;
  tone: 'warning' | 'info' | 'success' | 'neutral';
}

export interface AdaptiveHomeModel {
  primaryAction: AdaptiveHomeAction;
  secondaryActions: AdaptiveHomeAction[];
}

export function deriveAdaptiveHomeModel(input: {
  eligibility: AccountEligibilitySnapshot;
  scoped: ScopedAuthorPortalData;
  directory: readonly BookDirectoryCard[];
  profileCompletion: AuthorProfileCompletionSummary;
  financeRecords: readonly AuthorPortalFinanceRecord[];
  connectedRequests?: readonly AgreementRequestStatus[];
  connectedReviews?: readonly AgreementReviewSummary[];
  atNow: string;
}): AdaptiveHomeModel {
  const actions: AdaptiveHomeAction[] = [];
  const connectedRequests = input.connectedRequests ?? [];
  const connectedReviews = input.connectedReviews ?? [];

  // 1. Registered User — select publishing plan
  if (input.eligibility.state === 'registered_user') {
    actions.push({
      id: 'select-plan',
      kind: 'select_plan',
      priority: 10,
      title: 'Select a publishing plan',
      detail: 'Choose a publishing plan to prepare your agreement.',
      ctaLabel: 'View publishing plans',
      targetNav: 'plans',
      tone: 'info',
    });
  }

  // 2. Agreement awaiting author signature (highest operational priority)
  const signableAgreementEntry = input.scoped.allAuthorAgreements.find(
    ({ agreement }) =>
      invitationActive(agreement, input.atNow) && agreement.status === 'approved_by_admin',
  );
  if (signableAgreementEntry) {
    const days = invitationDaysRemaining(signableAgreementEntry.agreement, input.atNow);
    actions.push({
      id: `sign-${signableAgreementEntry.agreement.id}`,
      kind: 'agreement_sign',
      priority: 15,
      title: `Sign agreement for ${signableAgreementEntry.project.title}`,
      detail: `Publisher signed · ${days} day${days === 1 ? '' : 's'} left in signing window.`,
      ctaLabel: 'Review & sign',
      targetNav: input.eligibility.state === 'activated_author' ? 'books' : 'agreement',
      targetProjectId: signableAgreementEntry.project.id,
      targetBookSection: 'agreement',
      tone: 'warning',
    });
  } else if (connectedReviews.some((r) => !r.executed)) {
    const nextReview = connectedReviews.find((r) => !r.executed)!;
    actions.push({
      id: `conn-review-${nextReview.agreementId}`,
      kind: 'agreement_sign',
      priority: 15,
      title: `Review agreement for ${nextReview.bookTitle}`,
      detail: `${nextReview.planName} · Revision ${nextReview.approvedRevision}`,
      ctaLabel: 'Open agreement',
      targetNav: input.eligibility.state === 'activated_author' ? 'books' : 'agreement',
      targetBookSection: 'agreement',
      tone: 'warning',
    });
  }

  // 3. Agreement awaiting author review / submission
  const draftAgreementEntry = input.scoped.allAuthorAgreements.find(
    ({ agreement }) =>
      invitationActive(agreement, input.atNow) && agreement.status === 'draft_link_created',
  );
  if (draftAgreementEntry) {
    actions.push({
      id: `review-${draftAgreementEntry.agreement.id}`,
      kind: 'agreement_review',
      priority: 20,
      title: `Review agreement for ${draftAgreementEntry.project.title}`,
      detail: `${draftAgreementEntry.agreement.snapshot.plan} plan · Submit for publisher review.`,
      ctaLabel: 'Open agreement',
      targetNav: input.eligibility.state === 'activated_author' ? 'books' : 'agreement',
      targetProjectId: draftAgreementEntry.project.id,
      targetBookSection: 'agreement',
      tone: 'warning',
    });
  } else if (
    input.eligibility.state === 'publishing_applicant' &&
    connectedRequests.some((r) => r.status === 'invitation_required')
  ) {
    const inv = connectedRequests.find((r) => r.status === 'invitation_required')!;
    actions.push({
      id: `invite-${inv.agreementId}`,
      kind: 'agreement_review',
      priority: 20,
      title: `Link agreement for ${inv.bookTitle}`,
      detail: 'Accept the invitation sent to your email to access your agreement.',
      ctaLabel: 'Accept invitation',
      targetNav: 'agreement',
      tone: 'warning',
    });
  } else if (
    input.eligibility.state === 'publishing_applicant' &&
    connectedRequests.some((r) => r.status !== 'completed' && r.status !== 'closed')
  ) {
    const pendingReq = connectedRequests.find((r) => r.status !== 'completed' && r.status !== 'closed')!;
    actions.push({
      id: `req-${pendingReq.agreementId}`,
      kind: 'agreement_review',
      priority: 30,
      title: `${pendingReq.bookTitle} · ${pendingReq.planName}`,
      detail: 'Agreement is under publisher review.',
      ctaLabel: 'View status',
      targetNav: 'agreement',
      tone: 'info',
    });
  }

  // 4. Pending publishing payment (only when agreement executed / balance > 0)
  const overdueOrPendingFinance = input.financeRecords.find(
    (fin) => fin.outstandingPaise > 0,
  );
  if (overdueOrPendingFinance && input.eligibility.canAccessPayments) {
    actions.push({
      id: `pay-${overdueOrPendingFinance.projectId}`,
      kind: 'payment_pending',
      priority: overdueOrPendingFinance.status === 'overdue' ? 22 : 28,
      title:
        overdueOrPendingFinance.status === 'overdue'
          ? `Overdue balance for ${overdueOrPendingFinance.bookTitle}`
          : `Payment pending for ${overdueOrPendingFinance.bookTitle}`,
      detail: `₹${(overdueOrPendingFinance.outstandingPaise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })} outstanding`,
      ctaLabel: 'View payments',
      targetNav: 'payments',
      tone: 'warning',
    });
  }

  // 5a. Manuscript upload pending (book in Manuscript stage with no completed manuscript stage yet)
  const bookNeedingManuscript = input.directory.find(
    (card) =>
      !card.published &&
      card.agreementStatus === 'signed_and_executed' &&
      card.stageSummaries[0]?.id === 'manuscript' &&
      card.stageSummaries[0]?.status !== 'done',
  );
  if (bookNeedingManuscript && input.eligibility.state === 'activated_author') {
    actions.push({
      id: `manuscript-${bookNeedingManuscript.projectId}`,
      kind: 'manuscript_upload',
      priority: 24,
      title: `Upload manuscript for ${bookNeedingManuscript.title}`,
      detail: 'Stage 1 · Manuscript submission required to begin production.',
      ctaLabel: 'Upload manuscript',
      targetNav: 'books',
      targetProjectId: bookNeedingManuscript.projectId,
      targetBookSection: 'files',
      tone: 'warning',
    });
  }

  // 5b. Pending proof / draft / cover / final approval
  const bookNeedingProof = input.directory.find(
    (card) => card.pendingActionSection === 'proofs' && card.pendingActionLabel,
  );
  if (bookNeedingProof && input.eligibility.state === 'activated_author') {
    actions.push({
      id: `proof-${bookNeedingProof.projectId}`,
      kind: 'proof_approval',
      priority: 25,
      title: `${bookNeedingProof.title}: ${bookNeedingProof.pendingActionLabel}`,
      detail: `Stage: ${bookNeedingProof.currentStageLabel}`,
      ctaLabel: bookNeedingProof.pendingActionCta ?? 'Review proof',
      targetNav: 'books',
      targetProjectId: bookNeedingProof.projectId,
      targetBookSection: 'proofs',
      tone: 'warning',
    });
  }

  // 6. Incomplete author profile (only after agreement execution unlocks it)
  if (
    input.eligibility.canAccessAuthorProfileFields &&
    input.profileCompletion.unlocked &&
    input.profileCompletion.status !== 'complete'
  ) {
    actions.push({
      id: 'profile-incomplete',
      kind: 'profile_incomplete',
      priority: 35,
      title: `Complete your author profile (${input.profileCompletion.completedCount}/${input.profileCompletion.totalSections})`,
      detail: `Missing: ${input.profileCompletion.missingItems.join(', ')}`,
      ctaLabel: 'Complete profile',
      targetNav: 'profile',
      tone: 'warning',
    });
  }

  // 7. Active book production
  const inProductionBook = input.directory.find((card) => !card.published);
  if (inProductionBook && input.eligibility.state === 'activated_author') {
    actions.push({
      id: `prod-${inProductionBook.projectId}`,
      kind: 'book_production',
      priority: 45,
      title: `${inProductionBook.title} · ${inProductionBook.currentStageLabel}`,
      detail: `${inProductionBook.completedStages} of 6 stages complete`,
      ctaLabel: 'Open book',
      targetNav: 'books',
      targetProjectId: inProductionBook.projectId,
      targetBookSection: 'progress',
      tone: 'info',
    });
  }

  // 9. Available royalties
  if (
    input.eligibility.state === 'activated_author' &&
    input.scoped.earnings.allStatements.length > 0
  ) {
    const pendingInr = (input.scoped.earnings.pendingTotal / 100).toLocaleString('en-IN', {
      maximumFractionDigits: 2,
    });
    const paidInr = (input.scoped.earnings.paidTotal / 100).toLocaleString('en-IN', {
      maximumFractionDigits: 2,
    });
    actions.push({
      id: 'royalties-summary',
      kind: 'royalties_available',
      priority: input.scoped.earnings.pendingTotal > 0 ? 52 : 65,
      title:
        input.scoped.earnings.pendingTotal > 0
          ? 'Royalty statement available'
          : 'Royalty statements',
      detail: `₹${paidInr} paid · ₹${pendingInr} pending`,
      ctaLabel: 'View royalties',
      targetNav: 'royalties',
      tone: 'success',
    });
  }

  // 10. Published book
  const publishedBook = input.directory.find((card) => card.published);
  if (publishedBook && input.eligibility.state === 'activated_author') {
    actions.push({
      id: `pub-${publishedBook.projectId}`,
      kind: 'published_book',
      priority: 60,
      title: `${publishedBook.title} is published`,
      detail:
        publishedBook.liveStoreCount > 0
          ? `${publishedBook.liveStoreCount} live store link${publishedBook.liveStoreCount === 1 ? '' : 's'}`
          : 'View publication details and links',
      ctaLabel: 'View book',
      targetNav: 'books',
      targetProjectId: publishedBook.projectId,
      targetBookSection: 'links',
      tone: 'success',
    });
  }

  actions.sort((a, b) => a.priority - b.priority);

  const fallback: AdaptiveHomeAction = {
    id: 'default-home',
    kind: input.eligibility.state === 'registered_user' ? 'select_plan' : 'book_production',
    priority: 99,
    title:
      input.eligibility.state === 'registered_user'
        ? 'Select a publishing plan'
        : 'No action required',
    detail:
      input.eligibility.state === 'registered_user'
        ? 'Choose a publishing plan to begin your agreement.'
        : '',
    ctaLabel:
      input.eligibility.state === 'registered_user' ? 'Publishing plans' : 'Contact support',
    targetNav: input.eligibility.state === 'registered_user' ? 'plans' : 'support',
    tone: 'neutral',
  };

  const primaryAction = actions.find(action => action.priority < 45) ?? fallback;
  const secondaryActions = actions.filter(action =>
    action.id !== primaryAction.id && action.kind !== 'book_production',
  ).slice(0, 4);
  return { primaryAction, secondaryActions };
}

/* -------------------------------------------------------------------------- */
/* Phase 02 & 03 — Authorized Documents Library                               */
/* -------------------------------------------------------------------------- */

export type AuthorDocumentKind = 'agreement' | 'isbn_letter' | 'receipt' | 'royalty_statement';

export interface AuthorDocumentItem {
  id: string;
  kind: AuthorDocumentKind;
  title: string;
  subtitle: string;
  date: string;
  statusLabel: string;
  statusTone: 'success' | 'info' | 'warning' | 'neutral';
  agreement?: DemoAgreement;
  connectedAgreementId?: string;
  connectedAgreementRevision?: number;
  projectId?: string;
  fileId?: string | null;
  previewUrl?: string | null;
  fileName?: string;
  royaltyStatement?: AuthorEarningsRow;
}

export function buildAuthorDocumentsList(input: {
  author: Author;
  books: readonly Project[];
  agreements: readonly DemoAgreement[];
  connectedReviews?: readonly AgreementReviewSummary[];
  productionByProjectId?: Record<string, BookProductionState | undefined>;
  financeRecords: readonly AuthorPortalFinanceRecord[];
  royaltyStatements: readonly AuthorEarningsRow[];
}): AuthorDocumentItem[] {
  const docs: AuthorDocumentItem[] = [];
  const ownedBookIds = new Set(input.books.map((b) => b.id));
  const ownedAgreements = input.agreements.filter((a) => a.authorId === input.author.id);

  // 1. Executed local/Firestore agreements
  for (const ag of ownedAgreements) {
    if (ag.status !== 'signed_and_executed') continue;
    docs.push({
      id: `ag:${ag.id}`,
      kind: 'agreement',
      title: `${ag.snapshot.title} — Publishing Agreement`,
      subtitle: `${ag.snapshot.plan} plan · Revision ${ag.snapshot.revision}${ag.execution?.verificationCode ? ` · ${ag.execution.verificationCode}` : ''}`,
      date:
        ag.execution?.authorSignedAt?.slice(0, 10) ??
        ag.snapshot.capturedAt?.slice(0, 10) ??
        ag.invitation?.issuedAt?.slice(0, 10) ??
        '',
      statusLabel: 'Signed',
      statusTone: 'success',
      agreement: ag,
      projectId: ownedBookIds.has(ag.projectId) ? ag.projectId : undefined,
    });
  }

  // 2. Connected executed agreements (/api/v1/agreement-reviews)
  for (const rev of input.connectedReviews ?? []) {
    if (!rev.executed) continue;
    if (docs.some((d) => d.id === `ag:${rev.agreementId}`)) continue;
    docs.push({
      id: `conn-ag:${rev.agreementId}`,
      kind: 'agreement',
      title: `${rev.bookTitle} — Executed Agreement`,
      subtitle: `${rev.planName} · Revision ${rev.approvedRevision}`,
      date: '',
      statusLabel: 'Executed',
      statusTone: 'success',
      connectedAgreementId: rev.agreementId,
      connectedAgreementRevision: rev.approvedRevision,
    });
  }

  // 3. Official ISBN allotment letters (only when received and file exists)
  for (const book of input.books) {
    const prod = input.productionByProjectId?.[book.id];
    if (!prod) continue;
    for (const edition of book.editions) {
      const rec = ensureEditionIsbnRecord(prod.isbnByEdition, edition, book.publishedDemo);
      if (
        rec.status === 'isbn_received' &&
        (rec.allotmentFileId || rec.allotmentPreviewUrl || rec.allotmentFileName)
      ) {
        docs.push({
          id: `isbn:${book.id}:${edition.id}`,
          kind: 'isbn_letter',
          title: `${book.title} — ISBN Allotment Letter`,
          subtitle: `${edition.format} · ${edition.language}${rec.isbnNumber ? ` · ISBN ${rec.isbnNumber}` : ''}`,
          date: rec.allotmentUploadedAt?.slice(0, 10) ?? '',
          statusLabel: 'ISBN received',
          statusTone: 'success',
          projectId: book.id,
          fileId: rec.allotmentFileId,
          previewUrl: rec.allotmentPreviewUrl,
          fileName: rec.allotmentFileName || 'ISBN-Allotment-Letter.pdf',
        });
      }
    }
  }

  // 4. Payment acknowledgments & invoice references
  for (const fin of input.financeRecords) {
    for (const inv of fin.invoiceReferences) {
      docs.push({
        id: `inv:${fin.projectId}:${inv}`,
        kind: 'receipt',
        title: `${fin.bookTitle} — Invoice Reference`,
        subtitle: inv,
        date: '',
        statusLabel: fin.status === 'paid' ? 'Paid' : 'Issued',
        statusTone: fin.status === 'paid' ? 'success' : 'info',
        projectId: fin.projectId,
      });
    }
    for (const rcpt of fin.receiptNumbers) {
      docs.push({
        id: `rcpt:${fin.projectId}:${rcpt}`,
        kind: 'receipt',
        title: `${fin.bookTitle} — Payment Acknowledgment`,
        subtitle: rcpt,
        date: '',
        statusLabel: 'Recorded',
        statusTone: 'info',
        projectId: fin.projectId,
      });
    }
  }

  // 5. Published royalty statements
  for (const st of input.royaltyStatements) {
    docs.push({
      id: `roy:${st.id}`,
      kind: 'royalty_statement',
      title: `${st.bookTitle} — Royalty Statement (${st.period})`,
      subtitle: `${st.channel} · ${st.units} copies · ₹${(st.amount / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
      date: st.publishedAt?.slice(0,10) ?? st.paymentDate ?? st.period,
      statusLabel: st.status,
      statusTone: st.status === 'Paid' ? 'success' : 'info',
      projectId: st.projectId,
      royaltyStatement: st,
    });
  }

  return docs;
}

/* -------------------------------------------------------------------------- */
/* Phase 03 — Activation Prerequisite Summary                                 */
/* -------------------------------------------------------------------------- */

export interface ActivationPrerequisiteStep {
  id: 'agreement' | 'payment' | 'activation';
  label: string;
  done: boolean;
  detail: string;
}

export function evaluateActivationPrerequisites(
  eligibility: AccountEligibilitySnapshot,
): ActivationPrerequisiteStep[] {
  return [
    {
      id: 'agreement',
      label: 'Publishing agreement executed',
      done: eligibility.hasExecutedAgreement,
      detail: eligibility.hasExecutedAgreement
        ? 'Signed by both parties'
        : 'Pending review and dual signature',
    },
    {
      id: 'payment',
      label: 'Qualifying payment confirmed',
      done: eligibility.hasQualifyingPayment,
      detail: eligibility.hasQualifyingPayment
        ? 'Payment confirmed per signed terms'
        : 'Follows signed payment or installment terms',
    },
    {
      id: 'activation',
      label: 'Author workspace activated',
      done: eligibility.state === 'activated_author',
      detail:
        eligibility.state === 'activated_author'
          ? 'Full Author Portal unlocked'
          : 'Unlocks automatically after server verification',
    },
  ];
}
