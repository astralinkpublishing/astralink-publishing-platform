import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  ArrowLeft,
  Barcode,
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  Download,
  FileCheck2,
  FileSignature,
  FileText,
  FileUp,
  Globe,
  Image,
  Layers,
  LayoutTemplate,
  PackageCheck,
  Palette,
  PenTool,
  ReceiptIndianRupee,
  RefreshCw,
} from 'lucide-react';
import type {
  AgreementPaymentSummary,
  AgreementRequestStatus,
  AgreementReview,
  AgreementReviewSummary,
  PublishingOperationsAdapter,
} from '../../../backend/publishingOperations';
import type { Author } from '../../authors/crmModel';
import type { AgreementState, DemoAgreement } from '../../agreements/agreementModel';
import type { OpsState } from '../../books/distributionModel';
import type { AuthorPortalFinanceRecord } from '../../finance/financeModel';
import type {
  FinanceGstInvoiceRecord,
  FinancePaymentTransaction,
} from '../../finance/financeBillingModel';
import type { PlanGstMode } from '../../plans/planCatalogModel';
import {
  PLATFORM_DEFINITIONS,
  resolveEffectiveIsbnEditions,
  validatePlatformUrl,
} from '../../projects/bookProductionModel';
import type { BookProductionState } from '../../projects/bookProductionModel';
import {
  getPreviewBookProduction,
  subscribePreviewProduction,
} from '../../projects/bookProductionPreviewStore';
import type { Project } from '../../projects/projectModel';
import { ConnectedSubmissionWorkspace } from '../../submissions/components/ConnectedSubmissions';
import AgreementPaymentSummaryPanel from '../../commercial/components/AgreementPaymentSummaryPanel';
import AgreementPdfPreview from '../../agreements/AgreementPdfPreview';
import type { CanonicalAgreementPdfInput } from '../../agreements/agreementPdf';
import { AGREEMENT_PREAMBLE_TEXT, DEFAULT_AGREEMENT_CLAUSES } from '../../agreements/agreementModel';
import AuthorAgreementCard from '../AuthorAgreementCard';
import AuthorBookProductionPanel from '../AuthorBookProductionPanel';
import CanonicalAgreementReview from '../CanonicalAgreementReview';
import PublishingPlansFlow, { type PreviewPlanRequestPayload } from './PublishingPlansFlow';
import PortalBookCover from './PortalBookCover';
import PortalJourneyStrip from './PortalJourneyStrip';
import { Button, Input, Status } from '@/design-system';
import { cn } from '@/lib/utils';

export type TrackerMajorStepId = 'plan' | 'agreement' | 'payment' | 'project';
export type TrackerSubStepStatus = 'done' | 'active' | 'waiting' | 'changes_requested' | 'locked';

export interface JourneySubStepSummary {
  id: string;
  code: string;
  title: string;
  status: TrackerSubStepStatus;
  summary: string;
}

export interface JourneyTrackerSnapshot {
  currentMajorStep: TrackerMajorStepId;
  activeSubStepId: string;
  overallPercent: number;
  statusLabel: string;
  planDone: boolean;
  planLabel: string;
  planPriceLabel: string;
  agreementDone: boolean;
  agreementSubSteps: JourneySubStepSummary[];
  paymentDone: boolean;
  paymentPartial: boolean;
  paymentSummaryLabel: string;
  projectUnlocked: boolean;
  projectDone: boolean;
  projectSubSteps: JourneySubStepSummary[];
  outstandingPaise: number;
  paidPaise: number;
  agreedTotalPaise: number;
}

export interface AuthorBookJourneyTrackerProps {
  /** Null when starting a brand-new book (0-book user or + New Book). */
  project?: Project | null;
  request?: AgreementRequestStatus | null;
  reviewSummary?: AgreementReviewSummary | null;
  activeAgreement?: DemoAgreement | null;
  agreements: AgreementState;
  author: Author;
  ops: OpsState;
  financeRecord?: AuthorPortalFinanceRecord | null;
  connected: boolean;
  isDemoMode: boolean;
  isAdminPreview: boolean;
  publishingApi?: PublishingOperationsAdapter;
  initialPlanId?: string;
  intakeUid?: string;
  atNow: string;
  downloadingId?: string;
  coverUrl?: string | null;
  showBackToBooks?: boolean;
  onBackToBooks?: () => void;
  onRefresh?: () => void;
  onAccountLinked?: () => void;
  onSubmittedRequest?: (result: { id: string; bookTitle: string; planName: string }) => void;
  onSubmitPreviewRequest?: (payload: PreviewPlanRequestPayload) => void;
  onDownloadAgreementPdf?: (agreement: DemoAgreement) => Promise<void>;
  onConfirmAgreement?: (nextAgreements: AgreementState, updated: DemoAgreement) => void;
  onSignAgreement?: (nextAgreements: AgreementState, updated: DemoAgreement) => void;
  onOpenProfile?: () => void;
  onOpenPaymentsAndDocs?: () => void;
  onOpenRoyalties?: () => void;
  razorpayConfigured?: boolean;
  razorpayMode?: 'test' | 'live' | 'unconfigured';
  payingOnline?: boolean;
  planGstMode?: PlanGstMode;
  authorGstInvoices?: readonly FinanceGstInvoiceRecord[];
  authorFinanceTransactions?: readonly FinancePaymentTransaction[];
  packageOverridesPaise?: Record<string, number>;
  onPayPackageDue?: (params: {
    projectId?: string;
    agreementId?: string;
    amountPaise: number;
    packageAgreedPaise?: number;
  }) => Promise<void>;
  onDownloadGstInvoice?: (invoice: FinanceGstInvoiceRecord) => void;
  onProductionLoaded?: (projectId: string, state: BookProductionState) => void;
  onError?: (msg: string) => void;
  onNotice?: (msg: string) => void;
}

const formatPaise = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function formatShortDate(iso?: string | null): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso.slice(0, 10);
  return new Date(ts).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getSubStepIcon(code: string) {
  switch (code) {
    case '2.1':
      return FileText;
    case '2.2':
      return PenTool;
    case '2.3':
      return FileCheck2;
    case '4.1':
      return FileUp;
    case '4.2':
      return Palette;
    case '4.3':
      return LayoutTemplate;
    case '4.4':
      return Image;
    case '4.5':
      return Barcode;
    case '4.6':
      return PackageCheck;
    case '4.7':
      return Globe;
    default:
      return FileText;
  }
}

function MajorIconBadge({
  icon: Icon,
  state,
}: {
  icon: typeof Layers;
  state: 'done' | 'active' | 'upcoming' | 'partial' | 'warning';
}) {
  return (
    <span
      className={cn(
        'grid size-10 shrink-0 place-items-center rounded-xl transition-colors',
        state === 'done'
          ? 'bg-[#ECFDF5] text-[#116344] ring-1 ring-[#BBF7D0]'
          : state === 'warning' || state === 'partial'
            ? 'bg-[#FFF4EC] text-[#AD5528] ring-1 ring-[#F3D0B8]'
            : state === 'active'
              ? 'bg-[#0A2A66] text-white shadow-[0_6px_16px_-6px_rgba(10,42,102,0.55)]'
              : 'bg-[#EEF2F6] text-[#94A3B8]',
      )}
      aria-hidden="true"
    >
      <Icon className="size-[19px]" strokeWidth={1.8} />
    </span>
  );
}

/**
 * Pure state calculator for the 4-stage / 12-milestone vertical Author Book Tracker.
 * Preserves server-verified agreement, payment, and production milestones.
 */
export function computeJourneyTrackerState(input: {
  project?: Project | null;
  request?: AgreementRequestStatus | null;
  reviewSummary?: AgreementReviewSummary | null;
  activeAgreement?: DemoAgreement | null;
  selectedPlan?: { planId: string; planName: string; priceLabel: string } | null;
  initialPlanId?: string;
  paymentSummary?: AgreementPaymentSummary | null;
  financeRecord?: AuthorPortalFinanceRecord | null;
  productionState?: BookProductionState | null;
  ops?: OpsState;
}): JourneyTrackerSnapshot {
  const {
    project,
    request,
    reviewSummary,
    activeAgreement,
    selectedPlan,
    initialPlanId,
    paymentSummary,
    financeRecord,
    productionState,
    ops,
  } = input;

  // STEP 1: Plan Selection
  const planName =
    project?.plan?.name ||
    reviewSummary?.planName ||
    request?.planName ||
    activeAgreement?.snapshot?.plan ||
    selectedPlan?.planName ||
    (initialPlanId
      ? initialPlanId.toLowerCase() === 'sandbox-zero'
        ? 'Testing ₹0'
        : initialPlanId.charAt(0).toUpperCase() + initialPlanId.slice(1)
      : '');
  const planDone = Boolean(
    project || request || reviewSummary || activeAgreement || selectedPlan || initialPlanId,
  );
  const agreedTotalPaise =
    paymentSummary?.agreedTotalPaise ??
    financeRecord?.agreedPaise ??
    request?.agreedAmountPaise ??
    0;
  const planPriceLabel =
    selectedPlan?.priceLabel ||
    (agreedTotalPaise > 0
      ? formatPaise(agreedTotalPaise)
      : request?.isInternalTestRecord || initialPlanId?.toLowerCase() === 'sandbox-zero'
        ? '₹0 Testing'
        : '');

  // STEP 2: Agreement (2.1, 2.2, 2.3)
  const agreementSubmitted = Boolean(project || request || reviewSummary || activeAgreement);
  const agreementExecuted = Boolean(
    project ||
      reviewSummary?.executed === true ||
      request?.status === 'completed' ||
      activeAgreement?.status === 'signed_and_executed',
  );
  const agreementReadyToSign = Boolean(
    !agreementExecuted &&
      (reviewSummary ||
        request?.status === 'ready' ||
        activeAgreement?.status === 'approved_by_admin'),
  );
  const agreementChangesRequested = Boolean(
    !agreementExecuted && request?.status === 'changes_requested',
  );
  const agreementInviteRequired = Boolean(
    !agreementExecuted && request?.status === 'invitation_required',
  );

  const sub21Status: TrackerSubStepStatus =
    agreementExecuted || agreementReadyToSign
      ? 'done'
      : !planDone
        ? 'locked'
        : agreementChangesRequested
          ? 'changes_requested'
          : 'active';

  const sub21Summary =
    agreementExecuted || agreementReadyToSign
      ? 'Details & draft approved'
      : agreementInviteRequired
        ? 'Enter invitation code'
        : agreementChangesRequested
          ? 'Changes requested · Resubmit'
          : agreementSubmitted
            ? 'In Review with Astralink'
            : planDone
              ? 'Enter book details & preview draft'
              : 'Unlocks after plan selection';

  const sub22Status: TrackerSubStepStatus = agreementExecuted
    ? 'done'
    : agreementReadyToSign
      ? 'active'
      : 'locked';

  const sub22Summary = agreementExecuted
    ? 'Signed by both parties'
    : agreementReadyToSign
      ? 'Ready for E-Sign'
      : 'Unlocks after draft review';

  const sub23Status: TrackerSubStepStatus = agreementExecuted ? 'done' : 'locked';
  const sub23Summary = agreementExecuted
    ? 'Signed PDF ready to download'
    : 'Unlocks after signing';

  const agreementSubSteps: JourneySubStepSummary[] = [
    { id: '2.1', code: '2.1', title: 'Book Details & Draft Review', status: sub21Status, summary: sub21Summary },
    { id: '2.2', code: '2.2', title: 'Digital Signature / E-Sign', status: sub22Status, summary: sub22Summary },
    { id: '2.3', code: '2.3', title: 'Signed Copy Access', status: sub23Status, summary: sub23Summary },
  ];

  // STEP 3: Payment & GST Invoice
  const paidPaise =
    paymentSummary?.paidPaise ??
    financeRecord?.receivedPaise ??
    0;
  const outstandingPaise =
    paymentSummary?.outstandingPaise ??
    financeRecord?.outstandingPaise ??
    (agreedTotalPaise > 0 ? Math.max(0, agreedTotalPaise - paidPaise) : 0);

  const isZeroDueTest = Boolean(
    paymentSummary?.paymentMode === 'zero_due_test' ||
      paymentSummary?.isInternalTestRecord ||
      request?.isInternalTestRecord ||
      (project as { isInternalTestRecord?: boolean } | null | undefined)?.isInternalTestRecord,
  );
  const paymentDone = Boolean(
    paymentSummary?.status === 'settled' ||
      (isZeroDueTest && project) ||
      financeRecord?.status === 'paid' ||
      (agreedTotalPaise > 0 && paidPaise >= agreedTotalPaise && outstandingPaise === 0),
  );
  const paymentPartial = Boolean(
    !paymentDone &&
      ((paidPaise > 0 && outstandingPaise > 0) || financeRecord?.status === 'partially_paid'),
  );
  const paymentSummaryLabel = !agreementExecuted
    ? 'Unlocks after Agreement'
    : paymentDone
      ? isZeroDueTest
        ? '₹0 Test settled'
        : 'Paid · GST invoice ready'
      : paymentPartial
        ? `Partially Paid · ${formatPaise(paidPaise)} Paid · ${formatPaise(outstandingPaise)} Due`
        : paymentSummary?.canSettleZeroDueTest
          ? 'Ready for ₹0 test settlement'
          : paymentSummary?.status === 'awaiting_project'
            ? 'Preparing payment schedule'
            : paymentSummary?.status === 'awaiting_schedule'
              ? 'Schedule pending'
              : outstandingPaise > 0
                ? `${formatPaise(outstandingPaise)} due`
                : 'View payment details';

  // STEP 4: Book Project (8 Sub-steps)
  // Unlocks as soon as backend project is active (including after partial payment!)
  const projectUnlocked = Boolean(project);

  const ms = (project?.milestones ?? {}) as Record<string, { state?: string; at?: string } | undefined>;
  const hasManuscriptVersion = Boolean(
    project?.versions?.some((v) => v.kind === 'manuscript') ||
      ms.manuscript_review?.state === 'approved' ||
      ms.manuscript_review?.state === 'in_review',
  );
  const manuscriptApproved =
    ms.manuscript_review?.state === 'approved' ||
    Boolean(project?.finalManuscriptId) ||
    Boolean(project?.publishedDemo);
  const manuscriptChanges = ms.manuscript_review?.state === 'changes_requested';

  const prefs = productionState?.cover.preferences;
  const hasCoverBrief = Boolean(
    prefs?.concept ||
      prefs?.style ||
      prefs?.colors ||
      prefs?.suggestions ||
      prefs?.backCoverBlurb ||
      prefs?.authorBio ||
      (prefs?.referenceImages?.length ?? 0) > 0,
  );
  const hasCoverSamples = Boolean(
    productionState &&
      (['option_1', 'option_2', 'option_3'] as const).some((slot) =>
        Boolean(
          productionState.cover.samples[slot]?.fileId ||
            productionState.cover.samples[slot]?.previewUrl ||
            productionState.cover.samples[slot]?.fileName,
        ),
      ),
  );
  const coverApproved =
    productionState?.cover.approvalStatus === 'approved' ||
    ms.cover_design?.state === 'approved' ||
    Boolean(project?.publishedDemo);
  const coverChanges = productionState?.cover.approvalStatus === 'changes_requested';

  const draftParts = productionState?.draftParts ?? [];
  const allDraftsApproved =
    (draftParts.length > 0 && draftParts.every((p) => p.status === 'approved')) ||
    ms.author_proof?.state === 'approved' ||
    Boolean(project?.publishedDemo);
  const draftAwaiting = draftParts.some((p) => p.status === 'awaiting_approval');
  const draftChanges = draftParts.some((p) => p.status === 'changes_requested');

  const editionRecords = project
    ? resolveEffectiveIsbnEditions(project, productionState?.isbnByEdition ?? {}, false).map(
        (row) => row.record,
      )
    : [];
  const requiredEditions = editionRecords.filter((r) => r.status !== 'not_required');
  const isbnAllDisabled = editionRecords.length > 0 && requiredEditions.length === 0;
  const isbnDone =
    Boolean(project?.publishedDemo) ||
    isbnAllDisabled ||
    (requiredEditions.length > 0 && requiredEditions.every((r) => r.status === 'isbn_received'));
  const isbnApplied = requiredEditions.some((r) => r.status === 'awaiting_allotment');

  const dispatch = productionState?.publishing.authorCopiesDispatch;
  const shipments = project && ops ? ops.shipments.filter((s) => s.projectId === project.id) : [];
  const printStarted = Boolean(
    productionState?.publishing.readyForPrintingAt ||
      productionState?.publishing.printingCompletedAt ||
      dispatch?.status === 'packing' ||
      dispatch?.status === 'dispatched' ||
      dispatch?.status === 'delivered' ||
      shipments.length > 0 ||
      project?.publishedDemo,
  );
  const printDone = Boolean(
    project?.publishedDemo ||
      (productionState?.publishing.printingCompletedAt &&
        (!dispatch || dispatch.count === 0 || dispatch.status === 'delivered' || dispatch.status === 'dispatched')),
  );

  const liveLinks = productionState
    ? PLATFORM_DEFINITIONS.filter((def) => {
        const rec = productionState.publishing.platformLinks[def.key];
        return Boolean(rec?.url && validatePlatformUrl(def.key, rec.url).valid);
      })
    : [];
  const projectDone = Boolean(
    project?.manualPublication === true ||
      project?.publishedDemo ||
      Boolean(project?.publishedAt) ||
      (productionState?.publishing.publishedAt && Number.isFinite(Date.parse(productionState.publishing.publishedAt))) ||
      liveLinks.length > 0,
  );

  const pStatus = (done: boolean, activeCond: boolean, waitingCond = false, changesCond = false): TrackerSubStepStatus => {
    if (!projectUnlocked) return 'locked';
    if (done) return 'done';
    if (changesCond) return 'changes_requested';
    if (activeCond) return 'active';
    if (waitingCond) return 'waiting';
    return 'locked';
  };

  const primaryProof = productionState?.draftParts?.[0];
  const proofApproved =
    primaryProof?.status === 'approved' ||
    allDraftsApproved;
  const proofAwaiting = primaryProof?.status === 'awaiting_approval' || draftAwaiting;
  const proofChanges = primaryProof?.status === 'changes_requested' || draftChanges;

  const includedCopies =
    request?.includedAuthorCopies ??
    activeAgreement?.snapshot?.terms?.authorCopiesIncluded ??
    null;
  const copiesNotApplicable =
    dispatch?.status === 'not_applicable' ||
    (includedCopies === 0 && !dispatch?.count && !dispatch?.trackingId);
  const copiesDispatched =
    copiesNotApplicable ||
    dispatch?.status === 'dispatched' ||
    dispatch?.status === 'delivered' ||
    printDone;
  const copiesReady =
    dispatch?.status === 'prepared' ||
    dispatch?.status === 'ready' ||
    dispatch?.status === 'packing' ||
    (printStarted && !printDone);

  const projectSubSteps: JourneySubStepSummary[] = [
    {
      id: '4.1',
      code: '4.1',
      title: 'Manuscript',
      status: pStatus(hasManuscriptVersion || manuscriptApproved, !hasManuscriptVersion || manuscriptChanges, false, manuscriptChanges),
      summary: manuscriptApproved
        ? 'Manuscript approved'
        : hasManuscriptVersion
          ? 'Submitted'
          : 'Google Drive link, PDF, or Word (Max 20 MB)',
    },
    {
      id: '4.2',
      code: '4.2',
      title: 'Cover Idea',
      status: pStatus(hasCoverBrief || coverApproved, !hasCoverBrief && !coverApproved),
      summary: hasCoverBrief ? 'Cover idea shared' : 'Describe idea or upload reference image',
    },
    {
      id: '4.3',
      code: '4.3',
      title: 'Formatted Proof Approval',
      status: pStatus(proofApproved, proofAwaiting || primaryProof?.workStatus === 'working', !proofAwaiting && !proofApproved, proofChanges),
      summary: proofApproved
        ? 'Approved'
        : proofAwaiting
          ? 'Download & approve proof'
          : proofChanges
            ? 'Corrections sent · Awaiting revised file'
            : primaryProof?.workStatus === 'working'
              ? 'Working · Formatting in progress'
              : 'Awaiting formatted file from admin',
    },
    {
      id: '4.4',
      code: '4.4',
      title: 'Cover Approval',
      status: pStatus(coverApproved, (hasCoverSamples || productionState?.cover.workStatus === 'working') && !coverApproved, !hasCoverSamples && !coverApproved, coverChanges),
      summary: coverApproved
        ? 'Final cover approved'
        : hasCoverSamples
          ? 'Download 3 options & approve 1'
          : productionState?.cover.workStatus === 'working'
            ? 'Working · Cover design in progress'
            : 'Awaiting 3 cover files',
    },
    {
      id: '4.5',
      code: '4.5',
      title: 'ISBN',
      status: pStatus(isbnDone, false, isbnApplied || proofApproved),
      summary: isbnAllDisabled
        ? 'Not Applicable'
        : isbnDone
          ? `Allotted · ${requiredEditions[0]?.isbnNumber || 'Download document'}`
          : isbnApplied
            ? 'Applied'
            : 'Awaiting Apply',
    },
    {
      id: '4.6',
      code: '4.6',
      title: 'Author Copies',
      status: pStatus(copiesDispatched, copiesReady, !copiesReady && !copiesDispatched),
      summary: copiesNotApplicable
        ? 'Not Applicable'
        : dispatch?.trackingId
          ? `Dispatched · Tracking: ${dispatch.trackingId}`
          : copiesDispatched
            ? 'Dispatched'
            : copiesReady
              ? 'Prepared'
              : 'Preparing',
    },
    {
      id: '4.7',
      code: '4.7',
      title: 'Published Links',
      status: pStatus(liveLinks.length > 0 || projectDone, false, copiesDispatched && !projectDone),
      summary:
        liveLinks.length > 0
          ? `Live on ${liveLinks.length} store${liveLinks.length === 1 ? '' : 's'}`
          : projectDone
            ? 'Published'
            : 'Live links appear after release',
    },
  ];

  // Overall progress % across 12 milestones (1 Plan + 3 Agreement + 1 Payment + 7 Project)
  const completedCount =
    (planDone ? 1 : 0) +
    agreementSubSteps.filter((s) => s.status === 'done').length +
    (paymentDone ? 1 : paymentPartial ? 0.5 : 0) +
    projectSubSteps.filter((s) => s.status === 'done').length;
  const totalCount = 1 + 3 + 1 + 7; // 12 milestones
  const overallPercent = projectDone ? 100 : Math.min(99, Math.round((completedCount / totalCount) * 100));

  // Active major step & sub-step
  let currentMajorStep: TrackerMajorStepId = 'plan';
  let activeSubStepId = '1';
  let statusLabel = 'Step 1 · Choose Plan';

  if (!planDone) {
    currentMajorStep = 'plan';
    activeSubStepId = '1';
    statusLabel = 'Step 1 · Choose Plan';
  } else if (!agreementExecuted) {
    currentMajorStep = 'agreement';
    if (agreementReadyToSign) {
      activeSubStepId = '2.2';
      statusLabel = 'Step 2.2 · Ready to E-Sign';
    } else if (agreementInviteRequired) {
      activeSubStepId = '2.1';
      statusLabel = 'Step 2.1 · Invitation Required';
    } else if (agreementChangesRequested) {
      activeSubStepId = '2.1';
      statusLabel = 'Step 2.1 · Changes Requested';
    } else if (agreementSubmitted) {
      activeSubStepId = '2.1';
      statusLabel = 'Step 2.1 · In Review';
    } else {
      activeSubStepId = '2.1';
      statusLabel = 'Step 2.1 · Book Details & Draft';
    }
  } else if (!projectUnlocked) {
    currentMajorStep = 'payment';
    activeSubStepId = '3';
    statusLabel = paymentPartial
      ? 'Step 3 · Partially Paid'
      : paymentSummary?.canSettleZeroDueTest
        ? 'Step 3 · Complete ₹0 Test Settlement'
        : 'Step 3 · Payment & GST';
  } else if (!projectDone) {
    currentMajorStep = 'project';
    const nextAction =
      projectSubSteps.find((s) => s.status === 'changes_requested') ??
      projectSubSteps.find((s) => s.status === 'active') ??
      projectSubSteps.find((s) => s.status === 'waiting') ??
      projectSubSteps.find((s) => s.status !== 'done') ??
      projectSubSteps[projectSubSteps.length - 1];
    activeSubStepId = nextAction.id;
    statusLabel = `Step ${nextAction.code} · ${nextAction.title}`;
  } else {
    currentMajorStep = 'project';
    activeSubStepId = '4.7';
    statusLabel = 'Published · 100% Complete';
  }

  return {
    currentMajorStep,
    activeSubStepId,
    overallPercent,
    statusLabel,
    planDone,
    planLabel: planName,
    planPriceLabel,
    agreementDone: agreementExecuted,
    agreementSubSteps,
    paymentDone,
    paymentPartial,
    paymentSummaryLabel,
    projectUnlocked,
    projectDone,
    projectSubSteps,
    outstandingPaise,
    paidPaise,
    agreedTotalPaise,
  };
}

function SubStepAccordion({
  subStep,
  expanded,
  onToggle,
  children,
}: {
  subStep: JourneySubStepSummary;
  expanded: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  const upcoming = subStep.status === 'locked';
  const isDone = subStep.status === 'done';
  const isWarn = subStep.status === 'changes_requested';
  const isActive = subStep.status === 'active' || subStep.status === 'waiting';
  const SubIcon = getSubStepIcon(subStep.code);

  return (
    <div
      className={cn(
        'overflow-hidden rounded-xl border transition-colors',
        isDone
          ? 'border-[#D9E2EC] bg-white'
          : isActive
            ? 'border-[#0A2A66]/30 bg-white shadow-[0_6px_20px_-14px_rgba(10,42,102,0.28)]'
            : isWarn
              ? 'border-[#F3D0B8] bg-white'
              : 'border-[#E8EDF4] bg-[#F8FAFC]',
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className={cn(
          'flex min-h-[54px] w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A2A66] cursor-pointer',
          upcoming ? 'hover:bg-[#F1F5F9]/80' : 'hover:bg-[#F8FAFC]',
        )}
      >
        <span
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-lg transition-colors',
            isDone
              ? 'bg-[#ECFDF5] text-[#116344] ring-1 ring-[#BBF7D0]'
              : isWarn
                ? 'bg-[#FFF4EC] text-[#AD5528] ring-1 ring-[#F3D0B8]'
                : isActive
                  ? 'bg-[#0A2A66] text-white'
                  : 'bg-[#EEF2F6] text-[#94A3B8]',
          )}
          aria-hidden="true"
        >
          {isDone ? (
            <Check className="size-4" strokeWidth={2.5} />
          ) : (
            <SubIcon className="size-4" strokeWidth={1.85} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span
              className={cn(
                'text-[11.5px] font-semibold tabular-nums',
                upcoming ? 'text-[#94A3B8]' : 'text-[#64748B]',
              )}
            >
              {subStep.code}
            </span>
            <span
              className={cn(
                'text-[14px] font-semibold',
                upcoming ? 'text-[#64748B]' : 'text-[#0F172A]',
              )}
            >
              {subStep.title}
            </span>
          </div>
          <p className={cn('truncate text-[12px]', upcoming ? 'text-[#94A3B8]' : 'text-[#64748B]')}>
            {subStep.summary}
          </p>
        </div>
        <span
          className={cn(
            'hidden shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold sm:inline-flex',
            isDone
              ? 'bg-[#ECFDF5] text-[#116344]'
              : isWarn
                ? 'bg-[#FFF4EC] text-[#AD5528]'
                : subStep.status === 'active'
                  ? 'bg-[#EEF3FB] text-[#0A2A66]'
                  : subStep.status === 'waiting'
                    ? 'bg-[#EEF3FB] text-[#0A2A66]'
                    : 'bg-[#EEF2F6] text-[#64748B]',
          )}
        >
          {isDone ? (
            'Completed'
          ) : isWarn ? (
            'Action needed'
          ) : subStep.status === 'active' ? (
            'In progress'
          ) : subStep.status === 'waiting' ? (
            <>
              <Clock className="size-3" aria-hidden="true" />
              <span>In review</span>
            </>
          ) : (
            'Upcoming'
          )}
        </span>
        <ChevronDown
          className={cn(
            'size-4 shrink-0 transition-transform',
            upcoming ? 'text-[#94A3B8]' : 'text-[#64748B]',
            expanded && 'rotate-180',
          )}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div
          className={cn(
            'border-t px-4 py-4',
            upcoming ? 'border-[#E8EDF4] bg-[#F8FAFC] text-[#64748B]' : 'border-[#EEF2F6] bg-white',
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export default function AuthorBookJourneyTracker({
  project,
  request,
  reviewSummary,
  activeAgreement,
  agreements,
  author,
  ops,
  financeRecord,
  connected,
  isDemoMode,
  isAdminPreview,
  publishingApi,
  initialPlanId,
  intakeUid,
  atNow,
  downloadingId = '',
  coverUrl,
  showBackToBooks = false,
  onBackToBooks,
  onRefresh,
  onAccountLinked,
  onSubmittedRequest,
  onSubmitPreviewRequest,
  onDownloadAgreementPdf,
  onConfirmAgreement,
  onSignAgreement,
  onOpenProfile,
  onOpenPaymentsAndDocs,
  onOpenRoyalties,
  razorpayConfigured = false,
  razorpayMode = 'unconfigured',
  payingOnline = false,
  planGstMode = 'exclusive_18',
  authorGstInvoices = [],
  authorFinanceTransactions = [],
  packageOverridesPaise = {},
  onPayPackageDue,
  onDownloadGstInvoice,
  onProductionLoaded,
  onError,
  onNotice,
}: AuthorBookJourneyTrackerProps) {
  const isConnectedApi = Boolean(connected && publishingApi?.configured);
  const effectiveAgreementId =
    reviewSummary?.agreementId || request?.agreementId || activeAgreement?.id || '';

  const [selectedPlan, setSelectedPlan] = useState<{
    planId: string;
    planName: string;
    priceLabel: string;
  } | null>(null);
  const [activePlanId, setActivePlanId] = useState<string | undefined>(initialPlanId);
  useEffect(() => {
    setActivePlanId(initialPlanId);
  }, [initialPlanId]);
  const [planPickerOpen, setPlanPickerOpen] = useState(true);
  const [paymentSummary, setPaymentSummary] = useState<AgreementPaymentSummary | null>(null);
  const [productionState, setProductionState] = useState<BookProductionState | null>(() =>
    project && isDemoMode ? getPreviewBookProduction(project, ops) : null,
  );
  // Online & linked authors no longer require invitation codes
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [resubmitName, setResubmitName] = useState(request?.authorName ?? author.name ?? '');
  const [resubmitPhone, setResubmitPhone] = useState(
    request?.authorPhone ?? author.whatsappNumber ?? author.mobileNumber ?? '',
  );
  const [resubmitTitle, setResubmitTitle] = useState(request?.bookTitle ?? '');
  const [resubmitNotes, setResubmitNotes] = useState(request?.customRequirements ?? '');
  const [resubmitBusy, setResubmitBusy] = useState(false);
  const [resubmitError, setResubmitError] = useState('');

  const step3Ref = useRef<HTMLElement>(null);
  const [step3PayMode, setStep3PayMode] = useState<'full' | 'partial'>('full');
  const [step3PartialRupees, setStep3PartialRupees] = useState('');
  const [step3PayErr, setStep3PayErr] = useState('');

  useEffect(() => {
    setResubmitName(request?.authorName ?? author.name ?? '');
    setResubmitPhone(request?.authorPhone ?? author.whatsappNumber ?? author.mobileNumber ?? '');
    setResubmitTitle(request?.bookTitle ?? '');
    setResubmitNotes(request?.customRequirements ?? '');
  }, [
    request?.agreementId,
    request?.authorName,
    request?.authorPhone,
    request?.bookTitle,
    request?.customRequirements,
    author.name,
    author.whatsappNumber,
    author.mobileNumber,
  ]);

  // Sync production state for active project
  useEffect(() => {
    if (!project) {
      setProductionState(null);
      return;
    }
    if (!isConnectedApi || !publishingApi) {
      if (!isDemoMode) return;
      const sync = () => {
        const next = getPreviewBookProduction(project, ops);
        setProductionState(next);
        onProductionLoaded?.(project.id, next);
      };
      sync();
      return subscribePreviewProduction(sync);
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
        // Production details stay optional until available
      });
    return () => {
      cancelled = true;
    };
  }, [project, ops, isConnectedApi, isDemoMode, publishingApi, onProductionLoaded]);

  // Fetch canonical payment summary when agreement is executed
  const agreementExecuted = Boolean(
    project ||
      reviewSummary?.executed === true ||
      request?.status === 'completed' ||
      activeAgreement?.status === 'signed_and_executed',
  );
  useEffect(() => {
    if (!isConnectedApi || !publishingApi || !effectiveAgreementId || !agreementExecuted) {
      return;
    }
    let cancelled = false;
    void publishingApi
      .getAgreementPaymentSummary(effectiveAgreementId)
      .then((res) => {
        if (!cancelled) setPaymentSummary(res);
      })
      .catch(() => {
        // Payment summary panel handles its own error state
      });
    return () => {
      cancelled = true;
    };
  }, [isConnectedApi, publishingApi, effectiveAgreementId, agreementExecuted]);

  const snapshot = useMemo(
    () =>
      computeJourneyTrackerState({
        project,
        request,
        reviewSummary,
        activeAgreement,
        selectedPlan,
        initialPlanId: activePlanId,
        paymentSummary,
        financeRecord,
        productionState,
        ops,
      }),
    [
      project,
      request,
      reviewSummary,
      activeAgreement,
      selectedPlan,
      activePlanId,
      paymentSummary,
      financeRecord,
      productionState,
      ops,
    ],
  );

  const [activeMajorTab, setActiveMajorTab] = useState<TrackerMajorStepId>(
    snapshot.currentMajorStep,
  );
  const prevMajorRef = useRef<TrackerMajorStepId>(snapshot.currentMajorStep);
  useEffect(() => {
    if (prevMajorRef.current !== snapshot.currentMajorStep) {
      prevMajorRef.current = snapshot.currentMajorStep;
      setActiveMajorTab(snapshot.currentMajorStep);
    }
  }, [snapshot.currentMajorStep]);

  const [expandedSubs, setExpandedSubs] = useState<Record<string, boolean>>({});
  const isSubOpen = (id: string) =>
    expandedSubs[id] ?? snapshot.activeSubStepId === id;
  const toggleSub = (id: string) =>
    setExpandedSubs((prev) => ({ ...prev, [id]: !isSubOpen(id) }));

  const handleResetPlanChoice = () => {
    setSelectedPlan(null);
    setActivePlanId(undefined);
    setPlanPickerOpen(true);
    setActiveMajorTab('plan');
  };

  const title =
    project?.title || reviewSummary?.bookTitle || request?.bookTitle || activeAgreement?.snapshot?.title || 'New Book';

  const derivedTargetProjectId = useMemo(() => {
    if (project?.id) return project.id;
    if (paymentSummary?.projectId) return paymentSummary.projectId;
    if (request?.projectId) return request.projectId;
    if (effectiveAgreementId) {
      return `PRJ-${effectiveAgreementId.replace(/^(?:REQ|AGR)-/i, '')}`.slice(0, 64);
    }
    return '';
  }, [project?.id, paymentSummary?.projectId, request?.projectId, effectiveAgreementId]);

  const bookInvoices = useMemo(
    () =>
      authorGstInvoices.filter(
        (inv) =>
          (derivedTargetProjectId && inv.projectId === derivedTargetProjectId) ||
          (effectiveAgreementId && inv.agreementId === effectiveAgreementId),
      ),
    [authorGstInvoices, derivedTargetProjectId, effectiveAgreementId],
  );

  const bookTxPaidPaise = useMemo(
    () =>
      authorFinanceTransactions
        .filter(
          (t) =>
            (derivedTargetProjectId && t.projectId === derivedTargetProjectId) ||
            (effectiveAgreementId && t.agreementId === effectiveAgreementId),
        )
        .reduce((sum, t) => sum + t.amountPaise, 0),
    [authorFinanceTransactions, derivedTargetProjectId, effectiveAgreementId],
  );

  const step3GrossTotalPaise = useMemo(() => {
    const override = derivedTargetProjectId ? packageOverridesPaise[derivedTargetProjectId] : undefined;
    if (override && override > 0) return override;
    const netBase = snapshot.agreedTotalPaise;
    if (netBase <= 0) return 0;
    if (planGstMode === 'exclusive_18') {
      return netBase + Math.round(netBase * 0.18);
    }
    return netBase;
  }, [derivedTargetProjectId, packageOverridesPaise, snapshot.agreedTotalPaise, planGstMode]);

  const step3PaidPaise = Math.max(snapshot.paidPaise, bookTxPaidPaise);
  const step3DuePaise = Math.max(0, step3GrossTotalPaise - step3PaidPaise);
  const step3PaidDone =
    snapshot.paymentDone || (step3GrossTotalPaise > 0 && step3DuePaise === 0);
  const step3Partial = !step3PaidDone && step3PaidPaise > 0 && step3DuePaise > 0;

  async function handleStep3PayNow() {
    if (!onPayPackageDue) return;
    setStep3PayErr('');
    const targetPaise =
      step3PayMode === 'full' && step3DuePaise > 0
        ? step3DuePaise
        : Math.round((Number(step3PartialRupees) || 0) * 100);
    if (targetPaise < 100) {
      setStep3PayErr('Enter at least ₹1.');
      return;
    }
    if (step3DuePaise > 0 && targetPaise > step3DuePaise) {
      setStep3PayErr('Amount cannot exceed pending dues.');
      return;
    }
    await onPayPackageDue({
      projectId: project?.id || paymentSummary?.projectId || undefined,
      agreementId: effectiveAgreementId || undefined,
      amountPaise: targetPaise,
      packageAgreedPaise: step3GrossTotalPaise || undefined,
    });
    setStep3PartialRupees('');
  }

  async function handleDownloadSignedPdf() {
    if (pdfBusy) return;
    setPdfBusy(true);
    setPdfError('');
    try {
      if (isConnectedApi && publishingApi && effectiveAgreementId) {
        const rev = reviewSummary?.approvedRevision ?? request?.approvedRevision ?? 1;
        await publishingApi.downloadAgreementPdf(effectiveAgreementId, rev);
      } else if (activeAgreement && onDownloadAgreementPdf) {
        await onDownloadAgreementPdf(activeAgreement);
      } else {
        setPdfError('Signed agreement PDF is not available yet.');
      }
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Unable to download signed PDF.');
    } finally {
      setPdfBusy(false);
    }
  }

  async function handleResubmitReturned(e: FormEvent) {
    e.preventDefault();
    if (!publishingApi || !request || !request.requestRevision || resubmitBusy) return;
    setResubmitBusy(true);
    setResubmitError('');
    try {
      await publishingApi.resubmitReturnedRequest(request.agreementId, {
        expectedRevision: request.requestRevision,
        authorName: resubmitName.trim(),
        authorPhone: resubmitPhone.trim(),
        bookTitle: resubmitTitle.trim(),
        customRequirements: resubmitNotes.trim(),
      });
      onNotice?.('Updated details submitted for review.');
      onRefresh?.();
    } catch (err) {
      setResubmitError(err instanceof Error ? err.message : 'Unable to resubmit request.');
    } finally {
      setResubmitBusy(false);
    }
  }



  const samplePdfInput = useMemo<CanonicalAgreementPdfInput | null>(() => {
    if (!request) return null;
    const clauses = DEFAULT_AGREEMENT_CLAUSES.map((c) =>
      c.heading ? `${c.heading}\n${c.body}` : c.body,
    ).join('\n\n');
    const legalText = [AGREEMENT_PREAMBLE_TEXT, clauses].filter(Boolean).join('\n\n');
    const variations: Array<[string, string]> = [];
    if (request.customRequirements?.trim()) {
      variations.push(['Requested Customizations', request.customRequirements.trim()]);
    }
    return {
      agreementId: request.agreementId,
      revision: request.requestRevision ?? 1,
      bookTitle: request.bookTitle || 'Untitled Book',
      authorName: request.authorName || author.name || 'Author',
      planName: request.planName,
      basePricePaise: request.basePricePaise,
      agreedAmountPaise: request.agreedAmountPaise ?? request.basePricePaise,
      includedAuthorCopies: request.includedAuthorCopies,
      royaltyTerms: request.royaltyTerms,
      publishingTimeline: request.publishingTimeline,
      includedServices: request.includedServices,
      deliverables: request.deliverables,
      customRequirements: request.customRequirements,
      variations,
      legalText,
      executed: false,
    };
  }, [request, author.name]);

  return (
    <div
      className="mx-auto w-full max-w-[920px] space-y-5"
      style={{ fontFamily: '"DM Sans", system-ui, sans-serif' }}
      data-testid="author-book-journey-tracker"
    >
      {/* Header Bar */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showBackToBooks && onBackToBooks ? (
            <button
              type="button"
              onClick={onBackToBooks}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg pr-3 text-[13.5px] font-medium text-[#53647C] transition-colors hover:text-[#0A2A66] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              <span>All Books</span>
            </button>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap items-center gap-2">
            {snapshot.paymentPartial && snapshot.outstandingPaise > 0 && (
              <button
                type="button"
                onClick={() => {
                  setActiveMajorTab('payment');
                  requestAnimationFrame(() =>
                    step3Ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
                  );
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#F3D0B8] bg-[#FFF4EC] px-3 text-[12px] font-semibold text-[#AD5528] tabular-nums hover:bg-[#FCE8D9] cursor-pointer"
              >
                <span>{formatPaise(snapshot.outstandingPaise)} due</span>
                <span aria-hidden="true">·</span>
                <span>Pay Balance</span>
              </button>
            )}
            {onRefresh && isConnectedApi && (
              <Button
                size="sm"
                variant="ghost"
                className="min-h-[38px]"
                leadingIcon={<RefreshCw className="size-3.5" />}
                onClick={onRefresh}
              >
                Refresh
              </Button>
            )}
          </div>
        </div>

        <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-5">
          {project && (
            <PortalBookCover
              title={title}
              authorName={author.penName || author.name}
              coverUrl={coverUrl ?? null}
              size="sm"
              className="!w-[56px] sm:!w-[68px]"
            />
          )}
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="break-words text-[20px] font-semibold leading-tight tracking-[-0.02em] text-[#0F172A] sm:text-[24px]">
                {title}
              </h1>
              {snapshot.planLabel && (
                <span className="rounded-full bg-[#EEF3FB] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#0A2A66]">
                  {snapshot.planLabel}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-[#64748B]">
              <span>{author.penName || author.name}</span>
              <span aria-hidden="true">·</span>
              <span className={snapshot.projectDone ? 'font-semibold text-[#116344]' : 'font-medium text-[#0A2A66]'}>
                {snapshot.statusLabel}
              </span>
            </div>
            <div className="flex items-center gap-3 pt-1">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#EEF2F6]">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-300',
                    snapshot.projectDone ? 'bg-[#116344]' : 'bg-[#0A2A66]',
                  )}
                  style={{ width: `${snapshot.overallPercent}%` }}
                />
              </div>
              <span className="shrink-0 text-[12.5px] font-semibold tabular-nums text-[#0F172A]">
                {snapshot.overallPercent}%
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* HORIZONTAL PARALLEL 4-STEP STRIP */}
      <PortalJourneyStrip
        activeTab={activeMajorTab}
        onSelectTab={setActiveMajorTab}
        steps={[
          {
            id: 'plan',
            number: 1,
            label: 'Plan Selection',
            sublabel: snapshot.planDone
              ? `${snapshot.planLabel}${snapshot.planPriceLabel ? ` · ${snapshot.planPriceLabel}` : ''}`
              : 'Choose plan',
            state: snapshot.planDone ? 'done' : 'active',
          },
          {
            id: 'agreement',
            number: 2,
            label: 'Agreement',
            sublabel: snapshot.agreementDone
              ? 'Signed & Executed'
              : request?.status === 'ready' || Boolean(reviewSummary && !reviewSummary.executed)
                ? 'Ready for E-Sign'
                : 'Review & E-Sign',
            state: snapshot.agreementDone
              ? 'done'
              : request?.status === 'changes_requested'
                ? 'warning'
                : snapshot.planDone
                  ? 'active'
                  : 'upcoming',
          },
          {
            id: 'payment',
            number: 3,
            label: 'Payments & GST Invoice',
            sublabel: step3PaidDone
              ? 'Paid · GST Invoice Ready'
              : step3Partial
                ? `${formatPaise(step3DuePaise)} Pending`
                : !snapshot.agreementDone
                  ? '₹0 Due Before E-Sign'
                  : step3DuePaise > 0
                    ? `${formatPaise(step3DuePaise)} Payable`
                    : snapshot.paymentSummaryLabel,
            state: step3PaidDone
              ? 'done'
              : step3Partial
                ? 'warning'
                : snapshot.agreementDone
                  ? 'active'
                  : 'upcoming',
          },
          {
            id: 'project',
            number: 4,
            label: 'Project',
            sublabel: snapshot.projectDone
              ? 'Published · 100%'
              : snapshot.projectUnlocked
                ? `${snapshot.projectSubSteps.filter((s) => s.status === 'done').length} of 7 Done`
                : 'Production Steps',
            state: snapshot.projectDone
              ? 'done'
              : snapshot.projectUnlocked
                ? 'active'
                : 'upcoming',
          },
        ]}
      />

      {/* ================================================================ */}
      {/* TAB 1 PANEL: PLAN SELECTION                                      */}
      {/* ================================================================ */}
      {activeMajorTab === 'plan' && (
        <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <div className="flex items-center gap-3">
              <MajorIconBadge icon={Layers} state={snapshot.planDone ? 'done' : 'active'} />
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">1. Plan Selection</h2>
                <p className="text-xs text-[#64748B]">
                  {snapshot.planDone
                    ? `${snapshot.planLabel}${snapshot.planPriceLabel ? ` · ${snapshot.planPriceLabel}` : ''}`
                    : 'Choose your publishing package'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {snapshot.planDone && !request && !reviewSummary && !project && (
                <Button size="sm" variant="secondary" onClick={handleResetPlanChoice}>
                  Change Plan
                </Button>
              )}
              {snapshot.planDone && (
                <Button size="sm" variant="primary" onClick={() => setActiveMajorTab('agreement')}>
                  Go to 2. Agreement →
                </Button>
              )}
            </div>
          </div>

          {(!request && !reviewSummary && !project && planPickerOpen) ? (
            <div className="p-4 sm:p-5">
              <PublishingPlansFlow
                embedded
                initialPlanId={selectedPlan?.planId ?? activePlanId}
                intakeUid={intakeUid}
                defaultAuthorName={author.name}
                defaultAuthorPhone={author.whatsappNumber || author.mobileNumber || ''}
                defaultAuthorPenName={author.penName || ''}
                defaultAuthorAddress={author.address || author.location || ''}
                connected={connected}
                publishingApi={publishingApi}
                isAdditionalBook={Boolean(project)}
                onPlanSelected={(plan) => {
                  setSelectedPlan(plan);
                  setActivePlanId(plan.planId);
                  setActiveMajorTab('agreement');
                  setExpandedSubs((prev) => ({ ...prev, '2.1': true }));
                }}
                onChangePlan={handleResetPlanChoice}
                onSubmittedConnected={(res) => {
                  onNotice?.(`${res.planName} agreement submitted for "${res.bookTitle}".`);
                  onSubmittedRequest?.(res);
                }}
                onSubmitPreviewRequest={onSubmitPreviewRequest}
                onCancel={onBackToBooks}
              />
            </div>
          ) : (
            <div className="p-5 space-y-3 text-xs text-[#334155]">
              <dl className="grid grid-cols-2 gap-3 rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] p-4 sm:grid-cols-4">
                <div>
                  <dt className="text-[11px] text-[#64748B]">Selected Plan</dt>
                  <dd className="mt-0.5 text-sm font-bold text-[#0A2A66]">{snapshot.planLabel || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[#64748B]">Contract Fee</dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                    {snapshot.planPriceLabel || (snapshot.agreedTotalPaise ? formatPaise(snapshot.agreedTotalPaise) : '₹0')}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[#64748B]">Author Copies</dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums text-[#0F172A]">
                    {request?.includedAuthorCopies ?? activeAgreement?.snapshot?.terms?.authorCopiesIncluded ?? 0}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[#64748B]">Timeline</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#0F172A]">
                    {request?.publishingTimeline || 'Standard'}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </section>
      )}

      {/* ================================================================ */}
      {/* TAB 2 PANEL: AGREEMENT (2.1, 2.2, 2.3)                           */}
      {/* ================================================================ */}
      {activeMajorTab === 'agreement' && (
        <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <div className="flex items-center gap-3">
              <MajorIconBadge
                icon={FileSignature}
                state={
                  snapshot.agreementDone
                    ? 'done'
                    : !snapshot.planDone
                      ? 'upcoming'
                      : request?.status === 'changes_requested'
                        ? 'warning'
                        : 'active'
                }
              />
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">2. Publishing Agreement</h2>
                <p className="text-xs text-[#64748B]">
                  {snapshot.agreementDone
                    ? 'Signed & executed · Official copy archived'
                    : '₹0 payable before agreement signing'}
                </p>
              </div>
            </div>
            {snapshot.agreementDone && (
              <Button
                size="sm"
                variant="secondary"
                loading={pdfBusy || Boolean(downloadingId && downloadingId === activeAgreement?.id)}
                leadingIcon={<Download className="size-3.5" />}
                onClick={() => void handleDownloadSignedPdf()}
              >
                Download Signed PDF
              </Button>
            )}
          </div>

          <div className="space-y-2.5 bg-[#F8FAFC]/60 p-3.5 sm:p-4">
            {/* 2.1 Book Details & Draft Review */}
            <SubStepAccordion
              subStep={snapshot.agreementSubSteps[0]}
              expanded={isSubOpen('2.1')}
              onToggle={() => toggleSub('2.1')}
            >
              {!request && !reviewSummary && !project && !activeAgreement && snapshot.planDone ? (
                <PublishingPlansFlow
                  embedded
                  initialPlanId={selectedPlan?.planId ?? activePlanId}
                  intakeUid={intakeUid}
                  defaultAuthorName={author.name}
                  defaultAuthorPhone={author.whatsappNumber || author.mobileNumber || ''}
                  defaultAuthorPenName={author.penName || ''}
                  defaultAuthorAddress={author.address || author.location || ''}
                  connected={connected}
                  publishingApi={publishingApi}
                  isAdditionalBook={Boolean(project)}
                  onPlanSelected={(plan) => {
                    setSelectedPlan(plan);
                    setActivePlanId(plan.planId);
                  }}
                  onChangePlan={handleResetPlanChoice}
                  onSubmittedConnected={(res) => {
                    onNotice?.(`${res.planName} agreement submitted for "${res.bookTitle}".`);
                    onSubmittedRequest?.(res);
                  }}
                  onSubmitPreviewRequest={onSubmitPreviewRequest}
                  onCancel={handleResetPlanChoice}
                />
              ) : !request && !reviewSummary && !project && !activeAgreement ? (
                <p className="text-[13px] text-[#64748B]">
                  Select a publishing plan in Step 1 to enter your book details and preview your draft publishing agreement.
                </p>
              ) : request?.returnedNote ? (
                <form onSubmit={handleResubmitReturned} className="space-y-3">
                  <div className="rounded-xl border border-[#F3D0B8] bg-[#FFF4EC] p-3 text-[13px] text-[#7C3A16]">
                    <strong>Admin requested changes:</strong> {request.returnedNote}
                  </div>
                  {resubmitError && <p role="alert" className="text-[13px] text-[#B42318]">{resubmitError}</p>}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Input
                      label="Author name"
                      value={resubmitName}
                      disabled={request.identityLocked || resubmitBusy}
                      onChange={(e) => setResubmitName(e.target.value)}
                      required
                    />
                    <Input
                      label="Phone"
                      value={resubmitPhone}
                      disabled={resubmitBusy}
                      onChange={(e) => setResubmitPhone(e.target.value)}
                    />
                    <Input
                      label="Book title"
                      value={resubmitTitle}
                      disabled={resubmitBusy}
                      onChange={(e) => setResubmitTitle(e.target.value)}
                      required
                      className="sm:col-span-2"
                    />
                  </div>
                  <label className="block space-y-1 text-[13px] font-medium text-[#334155]">
                    Notes / updates for Astralink
                    <textarea
                      rows={3}
                      value={resubmitNotes}
                      disabled={resubmitBusy}
                      onChange={(e) => setResubmitNotes(e.target.value)}
                      className="w-full rounded-lg border border-[#D4DAE3] bg-white px-3 py-2 text-[14px]"
                    />
                  </label>
                  <Button type="submit" variant="primary" size="sm" loading={resubmitBusy}>
                    Resubmit details
                  </Button>
                </form>
              ) : request ? (
                <div className="space-y-3 text-[13.5px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Status
                      tone={
                        snapshot.agreementSubSteps[0].status === 'done'
                          ? 'success'
                          : request.status === 'changes_requested'
                            ? 'warning'
                            : 'info'
                      }
                      label={
                        snapshot.agreementSubSteps[0].status === 'done'
                          ? 'Approved for E-Sign'
                          : request.status === 'received'
                            ? 'Submitted · Awaiting Publisher Sign'
                            : 'In Review'
                      }
                    />
                    {request.updatedAt && (
                      <span className="text-[12px] text-[#64748B]">
                        Updated {formatShortDate(request.updatedAt)}
                      </span>
                    )}
                  </div>
                  <dl className="grid grid-cols-2 gap-3 rounded-xl bg-[#F8FAFC] p-3.5 text-[13px] sm:grid-cols-4">
                    <div>
                      <dt className="text-[11.5px] text-[#64748B]">Plan</dt>
                      <dd className="mt-0.5 font-semibold text-[#0F172A]">{request.planName}</dd>
                    </div>
                    <div>
                      <dt className="text-[11.5px] text-[#64748B]">Contract Fee (Later)</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums text-[#0F172A]">
                        {request.agreedAmountPaise ? formatPaise(request.agreedAmountPaise) : '₹0'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11.5px] text-[#64748B]">Due Today</dt>
                      <dd className="mt-0.5 font-bold tabular-nums text-[#166534]">₹0.00</dd>
                    </div>
                    <div>
                      <dt className="text-[11.5px] text-[#64748B]">Timeline</dt>
                      <dd className="mt-0.5 font-semibold text-[#0F172A]">
                        {request.publishingTimeline || 'Standard'}
                      </dd>
                    </div>
                  </dl>
                  {(request.manuscriptSummary || request.customRequirements) && (
                    <div className="space-y-1 text-[13px] text-[#475569]">
                      {request.manuscriptSummary && <p>{request.manuscriptSummary}</p>}
                      {request.customRequirements && <p>Notes: {request.customRequirements}</p>}
                    </div>
                  )}
                  {samplePdfInput && !snapshot.agreementDone && request.status !== 'ready' && (
                    <AgreementPdfPreview
                      pdfInput={samplePdfInput}
                      title="Draft Publishing Agreement"
                      subtitle={`${request.planName} · ${request.bookTitle}`}
                      statusLabel={request.status === 'changes_requested' ? 'Changes requested' : 'Awaiting Publisher Review'}
                      statusTone="draft"
                      downloadLabel="Download Draft PDF"
                      onDownload={async () => {
                        const { downloadCanonicalAgreementDraftPdf } = await import('../../agreements/agreementPdf');
                        await downloadCanonicalAgreementDraftPdf(samplePdfInput);
                      }}
                    />
                  )}
                </div>
              ) : (
                <p className="text-[13px] text-[#64748B]">
                  Your book details and draft agreement have been verified.
                </p>
              )}
            </SubStepAccordion>

            {/* 2.2 Digital Signature / E-Sign */}
            <SubStepAccordion
              subStep={snapshot.agreementSubSteps[1]}
              expanded={isSubOpen('2.2')}
              onToggle={() => toggleSub('2.2')}
            >
              {isConnectedApi && publishingApi && effectiveAgreementId ? (
                <CanonicalAgreementReview
                  embedded
                  api={publishingApi}
                  initialAgreementId={effectiveAgreementId}
                  onOpenProfile={onOpenProfile}
                  onAccountLinked={() => {
                    onAccountLinked?.();
                    onRefresh?.();
                  }}
                  onExecuted={() => {
                    onRefresh?.();
                  }}
                />
              ) : activeAgreement && project && onConfirmAgreement && onSignAgreement && onDownloadAgreementPdf ? (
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
                  onError={(m) => onError?.(m)}
                  onNotice={(m) => onNotice?.(m)}
                />
              ) : (
                <p className="text-[13px] text-[#64748B]">
                  The publisher-signed Agreement PDF and E-Sign pad unlock here as soon as Astralink reviews and signs your draft.
                </p>
              )}
            </SubStepAccordion>

            {/* 2.3 Signed Copy Access */}
            <SubStepAccordion
              subStep={snapshot.agreementSubSteps[2]}
              expanded={isSubOpen('2.3')}
              onToggle={() => toggleSub('2.3')}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 text-[13.5px]">
                  <div className="flex items-center gap-2 font-semibold text-[#116344]">
                    <FileSignature className="size-4" aria-hidden="true" />
                    <span>Agreement executed &amp; archived</span>
                  </div>
                  <p className="text-[12.5px] text-[#64748B]">
                    Saved permanently in Payments &amp; Documents.
                  </p>
                  {pdfError && <p role="alert" className="text-[12.5px] text-[#B42318]">{pdfError}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    loading={pdfBusy}
                    leadingIcon={<Download className="size-3.5" />}
                    onClick={() => void handleDownloadSignedPdf()}
                  >
                    Download Signed PDF
                  </Button>
                  {onOpenPaymentsAndDocs && (
                    <Button size="sm" variant="secondary" onClick={onOpenPaymentsAndDocs}>
                      Payments &amp; Documents
                    </Button>
                  )}
                </div>
              </div>
            </SubStepAccordion>
          </div>
        </section>
      )}

      {/* ================================================================ */}
      {/* TAB 3 PANEL: PAYMENTS & GST INVOICE (UNIVERSAL TEST/LIVE RZP)    */}
      {/* ================================================================ */}
      {activeMajorTab === 'payment' && (
        <section
          ref={step3Ref}
          className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <div className="flex items-center gap-3">
              <MajorIconBadge
                icon={ReceiptIndianRupee}
                state={
                  step3PaidDone
                    ? 'done'
                    : step3Partial
                      ? 'partial'
                      : snapshot.agreementDone
                        ? 'active'
                        : 'upcoming'
                }
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    3. Payments &amp; GST Invoice
                  </h2>
                  {razorpayMode === 'test' && (
                    <span className="rounded-full border border-[#FDBA74] bg-[#FFF4EC] px-2.5 py-0.5 text-[11px] font-bold text-[#9A3412]">
                      Razorpay Test Mode
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#64748B]">
                  {step3PaidDone
                    ? 'Payment complete · GST Invoice ready'
                    : step3Partial
                      ? `${formatPaise(step3PaidPaise)} Paid · ${formatPaise(step3DuePaise)} Pending`
                      : snapshot.paymentSummaryLabel}
                </p>
              </div>
            </div>
            {step3PaidDone ? (
              <span className="rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-xs font-semibold text-[#166534]">
                Paid
              </span>
            ) : !snapshot.agreementDone ? (
              <span className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-bold text-[#166534]">
                ₹0 Due Right Now
              </span>
            ) : null}
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {!snapshot.agreementDone ? (
              <div className="rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] p-4 text-xs leading-relaxed text-[#166534]">
                <strong>No payment is required right now (₹0 due today).</strong> Complete Step 2 (Agreement &amp; E-Sign) first; payment options and automated 18% GST invoices unlock here immediately after signing.
              </div>
            ) : snapshot.agreedTotalPaise === 0 &&
              (request?.isInternalTestRecord || paymentSummary?.paymentMode === 'zero_due_test') &&
              isConnectedApi &&
              publishingApi &&
              effectiveAgreementId ? (
              <AgreementPaymentSummaryPanel
                key={effectiveAgreementId}
                compact
                load={async () => {
                  const res = await publishingApi.getAgreementPaymentSummary(effectiveAgreementId);
                  setPaymentSummary(res);
                  return res;
                }}
                sandboxApi={publishingApi}
              />
            ) : (
              <>
                {razorpayMode === 'test' && (
                  <div className="rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-2.5 text-xs text-[#9A3412]">
                    <strong>Test Mode Active (All Accounts):</strong> No real money is charged. In the Razorpay popup, choose UPI and enter{' '}
                    <code className="rounded bg-white px-1.5 py-0.5 font-mono font-bold">
                      success@razorpay
                    </code>{' '}
                    (or any Razorpay test card) to test full/partial payment, GST invoice PDF, and instant Step 4 unlock.
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 tabular-nums sm:grid-cols-3">
                  <div className="rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] px-4 py-3">
                    <div className="text-xs font-medium text-[#64748B]">
                      Total Payable {planGstMode === 'non_gst' ? '(No GST)' : '(Incl. 18% GST)'}
                    </div>
                    <div className="mt-1 text-xl font-bold text-[#0F172A]">
                      {formatPaise(step3GrossTotalPaise)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] px-4 py-3">
                    <div className="text-xs font-medium text-[#64748B]">Paid</div>
                    <div className="mt-1 text-xl font-bold text-[#166534]">
                      {formatPaise(step3PaidPaise)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#DCE4EF] bg-[#F8FAFC] px-4 py-3">
                    <div className="text-xs font-medium text-[#64748B]">Pending Dues</div>
                    <div
                      className={cn(
                        'mt-1 text-xl font-bold',
                        step3DuePaise > 0 ? 'text-[#B45309]' : 'text-[#0A2A66]',
                      )}
                    >
                      {formatPaise(step3DuePaise)}
                    </div>
                  </div>
                </div>

                {!isAdminPreview &&
                  step3DuePaise > 0 &&
                  onPayPackageDue &&
                  (!connected || isDemoMode || razorpayConfigured) && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE4EF] bg-[#EEF3FB]/60 p-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex rounded-xl bg-white p-1 ring-1 ring-[#CBD5E1]">
                          <button
                            type="button"
                            onClick={() => setStep3PayMode('full')}
                            className={cn(
                              'rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer',
                              step3PayMode === 'full'
                                ? 'bg-[#0A2A66] text-white'
                                : 'text-[#475569] hover:text-[#0F172A]',
                            )}
                          >
                            Full ({formatPaise(step3DuePaise)})
                          </button>
                          <button
                            type="button"
                            onClick={() => setStep3PayMode('partial')}
                            className={cn(
                              'rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer',
                              step3PayMode === 'partial'
                                ? 'bg-[#0A2A66] text-white'
                                : 'text-[#475569] hover:text-[#0F172A]',
                            )}
                          >
                            Partial
                          </button>
                        </div>

                        {step3PayMode === 'partial' && (
                          <input
                            type="number"
                            min={1}
                            placeholder="₹ Amount"
                            value={step3PartialRupees}
                            onChange={(e) => setStep3PartialRupees(e.target.value)}
                            className="h-9 w-36 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-bold tabular-nums text-[#0F172A]"
                          />
                        )}
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        loading={payingOnline}
                        onClick={() => void handleStep3PayNow()}
                      >
                        {razorpayMode === 'test' ? 'Pay Now (Test Mode)' : 'Pay Now'}
                      </Button>
                    </div>
                  )}

                {connected && !isDemoMode && !razorpayConfigured && step3DuePaise > 0 && (
                  <p className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs text-[#64748B]">
                    Configure <code className="font-mono font-semibold">RAZORPAY_KEY_ID</code> and{' '}
                    <code className="font-mono font-semibold">RAZORPAY_KEY_SECRET</code> on the server to enable online checkout for all accounts.
                  </p>
                )}

                {step3PayErr && (
                  <p role="alert" className="text-xs font-semibold text-[#991B1B]">
                    {step3PayErr}
                  </p>
                )}

                {bookInvoices.length > 0 && (
                  <div className="overflow-hidden rounded-xl border border-[#DCE4EF]">
                    <div className="bg-[#F8FAFC] px-4 py-2.5 text-xs font-semibold text-[#0F172A]">
                      GST Tax Invoices &amp; Payment Receipts ({bookInvoices.length})
                    </div>
                    <ul className="divide-y divide-[#EEF2F6] bg-white text-xs">
                      {bookInvoices.map((inv) => (
                        <li
                          key={inv.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                        >
                          <div>
                            <strong className="font-semibold text-[#0F172A]">
                              {inv.invoiceNumber}
                            </strong>
                            <span className="ml-2 text-[#64748B]">
                              {formatPaise(inv.grandTotalPaise)} · {inv.issuedAt.slice(0, 10)}
                            </span>
                          </div>
                          {onDownloadGstInvoice && !isAdminPreview && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              leadingIcon={<Download className="size-3.5" />}
                              onClick={() => onDownloadGstInvoice(inv)}
                            >
                              Download GST Invoice PDF
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {(step3PaidPaise > 0 || snapshot.projectUnlocked) && (
                  <div className="flex justify-end pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      onClick={() => setActiveMajorTab('project')}
                    >
                      Continue to 4. Project →
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {/* ================================================================ */}
      {/* TAB 4 PANEL: BOOK PROJECT (4.1 – 4.7)                            */}
      {/* ================================================================ */}
      {activeMajorTab === 'project' && (
        <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <div className="flex items-center gap-3">
              <MajorIconBadge
                icon={BookOpen}
                state={
                  snapshot.projectDone
                    ? 'done'
                    : snapshot.projectUnlocked
                      ? 'active'
                      : 'upcoming'
                }
              />
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">4. Book Project</h2>
                <p className="text-xs text-[#64748B]">
                  {snapshot.projectDone
                    ? 'Published & live · 100% Complete'
                    : snapshot.projectUnlocked
                      ? `${snapshot.projectSubSteps.filter((s) => s.status === 'done').length} of 7 steps complete`
                      : 'Activates after agreement & initial payment'}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 bg-[#F8FAFC]/60 p-3.5 sm:p-4">
                {/* 4.1 Manuscript */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[0]}
                  expanded={isSubOpen('4.1')}
                  onToggle={() => toggleSub('4.1')}
                >
                  {project && publishingApi ? (
                    <ConnectedSubmissionWorkspace
                      key={`ms-${project.id}`}
                      api={publishingApi}
                      projectId={project.id}
                      kinds={['manuscript']}
                      author
                      manuscriptApproved={Boolean(
                        project.finalManuscriptId ||
                          project.publishedDemo ||
                          (project.milestones as Record<string, { state?: string }> | undefined)?.manuscript_review?.state === 'approved',
                      )}
                      onReviewed={onRefresh}
                    />
                  ) : (
                    <p className="text-[13px] text-[#64748B]">
                      Upload your DOCX / Word, PDF (up to 20 MB), or Google Drive link once your project is active.
                    </p>
                  )}
                </SubStepAccordion>

                {/* 4.2 Cover Idea */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[1]}
                  expanded={isSubOpen('4.2')}
                  onToggle={() => toggleSub('4.2')}
                >
                  {project ? (
                    <AuthorBookProductionPanel
                      key={`cover-idea-${project.id}`}
                      project={project}
                      ops={ops}
                      connected={connected}
                      isAdminPreview={isAdminPreview}
                      publishingApi={publishingApi}
                      embeddedSingleSection="cover-idea"
                      onChanged={onRefresh}
                    />
                  ) : (
                    <p className="text-[13px] text-[#64748B]">
                      Describe your cover idea in up to 3 fields or upload an idea image.
                    </p>
                  )}
                </SubStepAccordion>

                {/* 4.3 Formatted Proof Approval */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[2]}
                  expanded={isSubOpen('4.3')}
                  onToggle={() => toggleSub('4.3')}
                >
                  {project ? (
                    <AuthorBookProductionPanel
                      key={`proof-${project.id}`}
                      project={project}
                      ops={ops}
                      connected={connected}
                      isAdminPreview={isAdminPreview}
                      publishingApi={publishingApi}
                      embeddedSingleSection="proof-approval"
                      onChanged={onRefresh}
                    />
                  ) : (
                    <p className="text-[13px] text-[#64748B]">
                      Download and approve your formatted manuscript proof here.
                    </p>
                  )}
                </SubStepAccordion>

                {/* 4.4 Cover Approval */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[3]}
                  expanded={isSubOpen('4.4')}
                  onToggle={() => toggleSub('4.4')}
                >
                  {project ? (
                    <AuthorBookProductionPanel
                      key={`cover-approval-${project.id}`}
                      project={project}
                      ops={ops}
                      connected={connected}
                      isAdminPreview={isAdminPreview}
                      publishingApi={publishingApi}
                      embeddedSingleSection="cover-approval"
                      onChanged={onRefresh}
                    />
                  ) : (
                    <p className="text-[13px] text-[#64748B]">
                      Download the 3 cover options and approve 1 final cover.
                    </p>
                  )}
                </SubStepAccordion>

                {/* 4.5 ISBN */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[4]}
                  expanded={isSubOpen('4.5')}
                  onToggle={() => toggleSub('4.5')}
                >
                  {project ? (
                    <AuthorBookProductionPanel
                      key={`isbn-${project.id}`}
                      project={project}
                      ops={ops}
                      connected={connected}
                      isAdminPreview={isAdminPreview}
                      publishingApi={publishingApi}
                      embeddedSingleSection="isbn"
                      onChanged={onRefresh}
                    />
                  ) : (
                    <p className="text-[13px] text-[#64748B]">
                      Track ISBN status and download the allotment document.
                    </p>
                  )}
                </SubStepAccordion>

                {/* 4.6 Author Copies */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[5]}
                  expanded={isSubOpen('4.6')}
                  onToggle={() => toggleSub('4.6')}
                >
                  {project ? (
                    <AuthorBookProductionPanel
                      key={`copies-${project.id}`}
                      project={project}
                      ops={ops}
                      connected={connected}
                      isAdminPreview={isAdminPreview}
                      publishingApi={publishingApi}
                      embeddedSingleSection="author-copies"
                      includedAuthorCopies={
                        request?.includedAuthorCopies ??
                        activeAgreement?.snapshot?.terms?.authorCopiesIncluded ??
                        null
                      }
                      onChanged={onRefresh}
                    />
                  ) : (
                    <p className="text-[13px] text-[#64748B]">
                      Track complimentary author copies and dispatch tracking ID.
                    </p>
                  )}
                </SubStepAccordion>

                {/* 4.7 Published Links */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[6]}
                  expanded={isSubOpen('4.7')}
                  onToggle={() => toggleSub('4.7')}
                >
                  {project ? (
                    <div className="space-y-3">
                      <AuthorBookProductionPanel
                        key={`links-${project.id}`}
                        project={project}
                        ops={ops}
                        connected={connected}
                        isAdminPreview={isAdminPreview}
                        publishingApi={publishingApi}
                        embeddedSingleSection="published-links"
                        onChanged={onRefresh}
                      />
                      {onOpenRoyalties &&
                        (snapshot.projectSubSteps[6]?.status === 'done' ||
                          Boolean(project.publishedAt)) && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE5F2] bg-[#F8FAFC] px-3.5 py-2.5">
                            <span className="text-xs font-medium text-[#334155]">
                              Sales statements and payouts appear in Royalties.
                            </span>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={onOpenRoyalties}
                            >
                              Open Royalties
                            </Button>
                          </div>
                        )}
                    </div>
                  ) : (
                    <p className="text-[13px] text-[#64748B]">
                      Live bookstore links appear here once published.
                    </p>
                  )}
                </SubStepAccordion>
          </div>
        </section>
      )}
    </div>
  );
}
