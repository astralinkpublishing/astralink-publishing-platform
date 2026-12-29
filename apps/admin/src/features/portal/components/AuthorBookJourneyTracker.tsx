import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  FileSignature,
  Globe,
  LockKeyhole,
  Package,
  RefreshCw,
  Truck,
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
import { formatInrPaise } from '../../finance/financeModel';
import {
  COVER_SLOT_LABELS,
  PLATFORM_DEFINITIONS,
  ensureEditionIsbnRecord,
  validatePlatformUrl,
} from '../../projects/bookProductionModel';
import type { BookProductionState } from '../../projects/bookProductionModel';
import {
  getPreviewBookProduction,
  subscribePreviewProduction,
} from '../../projects/bookProductionPreviewStore';
import { AuthorProjectProof } from '../../projects/ConnectedProjectWorkflow';
import type { Project } from '../../projects/projectModel';
import { ConnectedSubmissionWorkspace } from '../../submissions/components/ConnectedSubmissions';
import AgreementPaymentSummaryPanel from '../../commercial/components/AgreementPaymentSummaryPanel';
import AuthorPaymentBalance from '../../commercial/components/AuthorPaymentBalance';
import AgreementPdfPreview from '../../agreements/AgreementPdfPreview';
import type { CanonicalAgreementPdfInput } from '../../agreements/agreementPdf';
import { AGREEMENT_PREAMBLE_TEXT, DEFAULT_AGREEMENT_CLAUSES } from '../../agreements/agreementModel';
import AuthorAgreementCard from '../AuthorAgreementCard';
import AuthorBookProductionPanel from '../AuthorBookProductionPanel';
import CanonicalAgreementReview from '../CanonicalAgreementReview';
import PublishingPlansFlow, { type PreviewPlanRequestPayload } from './PublishingPlansFlow';
import PortalBookCover from './PortalBookCover';
import { Button, Dialog, Input, Status } from '@/design-system';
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

function StepNode({
  state,
  number,
  small = false,
}: {
  state: 'done' | 'active' | 'locked' | 'partial' | 'warning';
  number: string | number;
  small?: boolean;
}) {
  const sizeClass = small ? 'size-6 text-[11px]' : 'size-8 text-[12px]';
  if (state === 'done') {
    return (
      <span
        className={cn(
          'relative z-10 grid shrink-0 place-items-center rounded-full bg-[#DCF7EB] font-semibold text-[#116344] ring-4 ring-white',
          sizeClass,
        )}
        aria-label="Completed"
      >
        <Check className={small ? 'size-3.5' : 'size-4'} strokeWidth={2.5} aria-hidden="true" />
      </span>
    );
  }
  if (state === 'warning' || state === 'partial') {
    return (
      <span
        className={cn(
          'relative z-10 grid shrink-0 place-items-center rounded-full bg-[#FFF4EC] font-semibold text-[#AD5528] ring-4 ring-white',
          sizeClass,
        )}
      >
        {state === 'warning' ? (
          <AlertCircle className={small ? 'size-3.5' : 'size-4'} aria-hidden="true" />
        ) : (
          number
        )}
      </span>
    );
  }
  if (state === 'active') {
    return (
      <span
        className={cn(
          'relative z-10 grid shrink-0 place-items-center rounded-full bg-[#0A2A66] font-semibold text-white ring-4 ring-[#EEF3FB]',
          sizeClass,
        )}
      >
        {number}
      </span>
    );
  }
  return (
    <span
      className={cn(
        'relative z-10 grid shrink-0 place-items-center rounded-full bg-[#EFF2F7] font-semibold text-[#657187] ring-4 ring-white',
        sizeClass,
      )}
      aria-label="Locked"
    >
      <LockKeyhole className={small ? 'size-3' : 'size-3.5'} aria-hidden="true" />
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
    ? project.editions.map((ed) =>
        ensureEditionIsbnRecord(productionState?.isbnByEdition ?? {}, ed, project.publishedDemo),
      )
    : [];
  const requiredEditions = editionRecords.filter((r) => r.status !== 'not_required');
  const isbnDone =
    Boolean(project?.publishedDemo) ||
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

  const projectSubSteps: JourneySubStepSummary[] = [
    {
      id: '4.1',
      code: '4.1',
      title: 'Manuscript Upload',
      status: pStatus(hasManuscriptVersion || manuscriptApproved, !hasManuscriptVersion || manuscriptChanges, false, manuscriptChanges),
      summary: manuscriptApproved
        ? 'Manuscript uploaded'
        : hasManuscriptVersion
          ? 'Uploaded · Sent for review'
          : 'Upload DOCX or PDF',
    },
    {
      id: '4.2',
      code: '4.2',
      title: 'Editorial Verification',
      status: pStatus(manuscriptApproved, manuscriptChanges, hasManuscriptVersion && !manuscriptApproved, manuscriptChanges),
      summary: manuscriptApproved
        ? 'Editorial approved'
        : manuscriptChanges
          ? 'Changes requested'
          : hasManuscriptVersion
            ? 'In Review'
            : 'Pending upload',
    },
    {
      id: '4.3',
      code: '4.3',
      title: 'Cover Brief & Concept',
      status: pStatus(hasCoverBrief || coverApproved, hasManuscriptVersion || !coverApproved, false, false),
      summary: coverApproved
        ? 'Brief completed'
        : hasCoverBrief
          ? 'Shared with designer'
          : 'Theme, colours, blurb & bio',
    },
    {
      id: '4.4',
      code: '4.4',
      title: 'Cover Design & Approval',
      status: pStatus(coverApproved, hasCoverSamples, hasCoverBrief && !hasCoverSamples, coverChanges),
      summary: coverApproved
        ? 'Cover approved'
        : coverChanges
          ? 'Changes requested'
          : hasCoverSamples
            ? 'Review options & approve'
            : 'Awaiting design options',
    },
    {
      id: '4.5',
      code: '4.5',
      title: 'Interior Formatting & Proof',
      status: pStatus(allDraftsApproved, draftAwaiting, coverApproved && !draftAwaiting, draftChanges),
      summary: allDraftsApproved
        ? 'Interior approved'
        : draftChanges
          ? 'Changes requested'
          : draftAwaiting
            ? 'Proof ready to approve'
            : 'Formatting in progress',
    },
    {
      id: '4.6',
      code: '4.6',
      title: 'ISBN & Barcode Allotment',
      status: pStatus(isbnDone, false, isbnApplied || allDraftsApproved),
      summary: isbnDone
        ? `${requiredEditions[0]?.isbnNumber || 'Allotted'}`
        : isbnApplied
          ? 'Applied · Awaiting allotment'
          : 'Pending formatting',
    },
    {
      id: '4.7',
      code: '4.7',
      title: 'Print Setup & Author Copies',
      status: pStatus(printDone, printStarted && !printDone, isbnDone && !printStarted),
      summary:
        dispatch?.trackingId
          ? `${dispatch.courier || 'Dispatched'} · ${dispatch.trackingId}`
          : printDone
            ? 'Print completed'
            : printStarted
              ? 'Printing / packing'
              : 'Pending ISBN',
    },
    {
      id: '4.8',
      code: '4.8',
      title: 'Published & Live Links',
      status: pStatus(projectDone, false, printDone && !projectDone),
      summary: projectDone
        ? liveLinks.length > 0
          ? `Live on ${liveLinks.length} store${liveLinks.length === 1 ? '' : 's'}`
          : 'Published'
        : 'Store listings pending',
    },
  ];

  // Overall progress % across 12 milestones (1 Plan + 3 Agreement + 1 Payment + 7->8 Project = 13 total weights)
  const completedCount =
    (planDone ? 1 : 0) +
    agreementSubSteps.filter((s) => s.status === 'done').length +
    (paymentDone ? 1 : paymentPartial ? 0.5 : 0) +
    projectSubSteps.filter((s) => s.status === 'done').length;
  const totalCount = 1 + 3 + 1 + 8; // 13 milestones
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
    activeSubStepId = '4.8';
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
  const locked = subStep.status === 'locked';
  const nodeState =
    subStep.status === 'done'
      ? 'done'
      : subStep.status === 'changes_requested'
        ? 'warning'
        : subStep.status === 'active' || subStep.status === 'waiting'
          ? 'active'
          : 'locked';

  return (
    <div className="rounded-xl border border-[#E5E9F0] bg-white">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex min-h-[50px] w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
      >
        <StepNode state={nodeState} number={subStep.code} small />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[11.5px] font-semibold tabular-nums text-[#64748B]">
              {subStep.code}
            </span>
            <span className={cn('text-[14px] font-semibold', locked ? 'text-[#64748B]' : 'text-[#0F172A]')}>
              {subStep.title}
            </span>
          </div>
          <p className="truncate text-[12px] text-[#64748B]">{subStep.summary}</p>
        </div>
        <span
          className={cn(
            'hidden shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold sm:inline-flex',
            subStep.status === 'done'
              ? 'bg-[#DCF7EB] text-[#116344]'
              : subStep.status === 'changes_requested'
                ? 'bg-[#FFF4EC] text-[#AD5528]'
                : subStep.status === 'active'
                  ? 'bg-[#EEF3FB] text-[#0A2A66]'
                  : 'bg-[#F1F5F9] text-[#64748B]',
          )}
        >
          {subStep.status === 'done'
            ? 'Done'
            : subStep.status === 'changes_requested'
              ? 'Changes requested'
              : subStep.status === 'active'
                ? 'Action'
                : subStep.status === 'waiting'
                  ? 'In progress'
                  : 'Locked'}
        </span>
        <ChevronDown
          className={cn('size-4 shrink-0 text-[#64748B] transition-transform', expanded && 'rotate-180')}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <div
          className={cn(
            'border-t border-[#EEF2F6] px-4 py-4',
            locked && 'pointer-events-none select-none opacity-55 blur-[1.5px]',
          )}
          aria-hidden={locked || undefined}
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
  const [planPickerOpen, setPlanPickerOpen] = useState(Boolean(initialPlanId));
  const [paymentSummary, setPaymentSummary] = useState<AgreementPaymentSummary | null>(null);
  const [productionState, setProductionState] = useState<BookProductionState | null>(() =>
    project && isDemoMode ? getPreviewBookProduction(project, ops) : null,
  );
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteId, setInviteId] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState('');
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

  const step3Ref = useRef<HTMLLIElement>(null);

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
        initialPlanId,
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
      initialPlanId,
      paymentSummary,
      financeRecord,
      productionState,
      ops,
    ],
  );

  // Track which major & sub-steps are manually expanded; default strictly to the active step.
  const [expandedMajors, setExpandedMajors] = useState<Partial<Record<TrackerMajorStepId, boolean>>>({});
  const [expandedSubs, setExpandedSubs] = useState<Record<string, boolean>>({});

  const isMajorOpen = (id: TrackerMajorStepId) =>
    expandedMajors[id] ?? snapshot.currentMajorStep === id;
  const toggleMajor = (id: TrackerMajorStepId) =>
    setExpandedMajors((prev) => ({ ...prev, [id]: !isMajorOpen(id) }));

  const isSubOpen = (id: string) =>
    expandedSubs[id] ?? snapshot.activeSubStepId === id;
  const toggleSub = (id: string) =>
    setExpandedSubs((prev) => ({ ...prev, [id]: !isSubOpen(id) }));

  const title =
    project?.title || reviewSummary?.bookTitle || request?.bookTitle || activeAgreement?.snapshot?.title || 'New Book';

  async function handleAcceptInvitation(e: FormEvent) {
    e.preventDefault();
    if (!publishingApi || inviteBusy) return;
    setInviteBusy(true);
    setInviteError('');
    try {
      await publishingApi.acceptAgreementInvitation(
        inviteId.trim(),
        inviteCode.trim(),
        crypto.randomUUID(),
      );
      setInviteOpen(false);
      setInviteId('');
      setInviteCode('');
      onNotice?.('Invitation accepted. Loading your agreement and book workspace.');
      onAccountLinked?.();
      onRefresh?.();
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Unable to accept invitation.');
    } finally {
      setInviteBusy(false);
    }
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

  const dispatch = productionState?.publishing.authorCopiesDispatch;
  const shipments = project ? ops.shipments.filter((s) => s.projectId === project.id) : [];
  const liveLinks = useMemo(
    () =>
      PLATFORM_DEFINITIONS.map((def) => {
        const rec = productionState?.publishing.platformLinks[def.key];
        const url = rec?.url?.trim() ?? '';
        const valid = url ? validatePlatformUrl(def.key, url).valid : false;
        return { key: def.key, label: def.label, url: valid ? url : null };
      }).filter((item) => item.url !== null),
    [productionState?.publishing.platformLinks],
  );

  const editionIsbns = useMemo(
    () =>
      project
        ? project.editions.map((edition) => ({
            edition,
            record: ensureEditionIsbnRecord(productionState?.isbnByEdition ?? {}, edition, project.publishedDemo),
          }))
        : [],
    [project, productionState?.isbnByEdition],
  );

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
                  setExpandedMajors((prev) => ({ ...prev, payment: true }));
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

      {/* VERTICAL FLIPKART-STYLE TRACKER */}
      <ol className="relative space-y-4" aria-label="Book publishing tracker">
        {/* Continuous vertical connector rail */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-10 left-[15px] top-8 w-[2px] bg-[#E2E8F0] sm:left-[19px]"
        />

        {/* ================================================================ */}
        {/* STEP 1: PLAN SELECTION                                           */}
        {/* ================================================================ */}
        <li className="relative flex items-start gap-3 sm:gap-4" data-testid="tracker-step-plan">
          <div className="pt-3 pl-0 sm:pl-1">
            <StepNode state={snapshot.planDone ? 'done' : 'active'} number={1} />
          </div>
          <section className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-[#E5E9F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-5">
              <button
                type="button"
                onClick={() => {
                  if (!snapshot.planDone) {
                    setPlanPickerOpen(true);
                  } else {
                    toggleMajor('plan');
                  }
                }}
                aria-expanded={isMajorOpen('plan')}
                className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none cursor-pointer"
              >
                <div className="min-w-0">
                  <h2 className="text-[15.5px] font-semibold text-[#0F172A]">
                    1. Plan Selected
                  </h2>
                  <p className="truncate text-[12.5px] text-[#64748B]">
                    {snapshot.planDone
                      ? `${snapshot.planLabel}${snapshot.planPriceLabel ? ` · ${snapshot.planPriceLabel}` : ''}`
                      : 'Orbit, Galaxy, Infinity, or Testing ₹0'}
                  </p>
                </div>
                {snapshot.planDone && (
                  <span className="ml-auto hidden rounded-full bg-[#DCF7EB] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#116344] sm:inline-flex">
                    {snapshot.planLabel}{snapshot.planPriceLabel ? ` · ${snapshot.planPriceLabel}` : ''}
                  </span>
                )}
              </button>
              {snapshot.planDone && !request && !reviewSummary && !project && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="min-h-[36px]"
                  onClick={() => {
                    setSelectedPlan(null);
                    setPlanPickerOpen(true);
                    setExpandedMajors((prev) => ({ ...prev, plan: true }));
                  }}
                >
                  Change
                </Button>
              )}
              {snapshot.planDone && (
                <button
                  type="button"
                  aria-label="Toggle plan details"
                  onClick={() => toggleMajor('plan')}
                  className="grid size-8 place-items-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] cursor-pointer"
                >
                  <ChevronDown className={cn('size-4 transition-transform', isMajorOpen('plan') && 'rotate-180')} />
                </button>
              )}
            </div>

            {!snapshot.planDone && !planPickerOpen && (
              <div className="relative border-t border-[#EEF2F6] p-4 sm:p-5">
                <div
                  aria-hidden="true"
                  className="grid grid-cols-2 gap-3 opacity-55 blur-[2px] select-none pointer-events-none sm:grid-cols-4"
                >
                  {['Orbit', 'Galaxy', 'Infinity', 'Testing ₹0'].map((name) => (
                    <div key={name} className="rounded-xl border border-[#DCE5F2] bg-[#F8FAFC] p-3 text-center">
                      <div className="text-[13px] font-semibold text-[#0A2A66]">{name}</div>
                      <div className="mt-1 h-2.5 w-12 mx-auto rounded bg-[#CBD5E1]" />
                    </div>
                  ))}
                </div>
                <div className="absolute inset-0 flex items-center justify-center">
                  <Button
                    variant="primary"
                    className="min-h-[46px] px-6 shadow-md"
                    onClick={() => {
                      setPlanPickerOpen(true);
                      setExpandedMajors((prev) => ({ ...prev, plan: true }));
                    }}
                  >
                    Choose Plan
                  </Button>
                </div>
              </div>
            )}

            {((!snapshot.planDone && planPickerOpen) || (isMajorOpen('plan') && !request && !reviewSummary && !project)) && (
              <div className="border-t border-[#EEF2F6] p-4 sm:p-5">
                <PublishingPlansFlow
                  embedded
                  initialPlanId={selectedPlan?.planId ?? initialPlanId}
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
                    setExpandedMajors((prev) => ({ ...prev, plan: false, agreement: true }));
                  }}
                  onSubmittedConnected={(res) => {
                    onNotice?.(`${res.planName} agreement submitted for "${res.bookTitle}".`);
                    onSubmittedRequest?.(res);
                  }}
                  onSubmitPreviewRequest={onSubmitPreviewRequest}
                  onCancel={() => {
                    setPlanPickerOpen(false);
                    setExpandedMajors((prev) => ({ ...prev, plan: false }));
                  }}
                />
              </div>
            )}
          </section>
        </li>

        {/* ================================================================ */}
        {/* STEP 2: AGREEMENT (2.1, 2.2, 2.3)                                */}
        {/* ================================================================ */}
        <li className="relative flex items-start gap-3 sm:gap-4" data-testid="tracker-step-agreement">
          <div className="pt-3 pl-0 sm:pl-1">
            <StepNode
              state={
                snapshot.agreementDone
                  ? 'done'
                  : !snapshot.planDone
                    ? 'locked'
                    : request?.status === 'changes_requested'
                      ? 'warning'
                      : 'active'
              }
              number={2}
            />
          </div>
          <section className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-[#E5E9F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <button
              type="button"
              onClick={() => toggleMajor('agreement')}
              aria-expanded={isMajorOpen('agreement')}
              className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#F8FAFC] cursor-pointer sm:px-5"
            >
              <div className="min-w-0">
                <h2 className="text-[15.5px] font-semibold text-[#0F172A]">
                  2. Agreement
                </h2>
                <p className="truncate text-[12.5px] text-[#64748B]">
                  {snapshot.agreementDone
                    ? 'Signed & executed · Download PDF'
                    : !snapshot.planDone
                      ? 'Draft review, E-Sign & signed copy'
                      : `${snapshot.agreementSubSteps.filter((s) => s.status === 'done').length} of 3 sub-steps complete`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {snapshot.agreementDone && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="min-h-[36px]"
                    loading={pdfBusy || Boolean(downloadingId && downloadingId === activeAgreement?.id)}
                    leadingIcon={<Download className="size-3.5" />}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDownloadSignedPdf();
                    }}
                  >
                    Download PDF
                  </Button>
                )}
                <ChevronDown
                  className={cn('size-4 text-[#64748B] transition-transform', isMajorOpen('agreement') && 'rotate-180')}
                />
              </div>
            </button>

            {/* Collapsed soft-blur preview when Step 1 is not done yet */}
            {!snapshot.planDone && !isMajorOpen('agreement') && (
              <div
                aria-hidden="true"
                className="space-y-1.5 border-t border-[#EEF2F6] px-4 py-3 opacity-50 blur-[2px] select-none pointer-events-none sm:px-5"
              >
                {snapshot.agreementSubSteps.map((sub) => (
                  <div key={sub.id} className="text-[12.5px] text-[#64748B]">
                    {sub.code} · {sub.title}
                  </div>
                ))}
              </div>
            )}

            {isMajorOpen('agreement') && (
              <div
                className={cn(
                  'space-y-2.5 border-t border-[#EEF2F6] bg-[#F8FAFC]/60 p-3.5 sm:p-4',
                  !snapshot.planDone && 'pointer-events-none select-none opacity-55 blur-[2px]',
                )}
              >
                {/* 2.1 Book Details & Draft Review */}
                <SubStepAccordion
                  subStep={snapshot.agreementSubSteps[0]}
                  expanded={isSubOpen('2.1')}
                  onToggle={() => toggleSub('2.1')}
                >
                  {!request && !reviewSummary && !project && !activeAgreement && snapshot.planDone ? (
                    <PublishingPlansFlow
                      embedded
                      initialPlanId={selectedPlan?.planId ?? initialPlanId}
                      intakeUid={intakeUid}
                      defaultAuthorName={author.name}
                      defaultAuthorPhone={author.whatsappNumber || author.mobileNumber || ''}
                      defaultAuthorPenName={author.penName || ''}
                      defaultAuthorAddress={author.address || author.location || ''}
                      connected={connected}
                      publishingApi={publishingApi}
                      isAdditionalBook={Boolean(project)}
                      onPlanSelected={(plan) => setSelectedPlan(plan)}
                      onSubmittedConnected={(res) => {
                        onNotice?.(`${res.planName} agreement submitted for "${res.bookTitle}".`);
                        onSubmittedRequest?.(res);
                      }}
                      onSubmitPreviewRequest={onSubmitPreviewRequest}
                      onCancel={() => {
                        setSelectedPlan(null);
                        setPlanPickerOpen(true);
                        setExpandedMajors({ plan: true, agreement: false });
                      }}
                    />
                  ) : request?.status === 'invitation_required' ? (
                    <div className="space-y-3">
                      <p className="text-[13.5px] text-[#334155]">
                        Your agreement for <strong>{request.bookTitle}</strong> is approved. Enter the invitation ID and code sent to your email to unlock E-Sign.
                      </p>
                      <Button variant="primary" size="sm" onClick={() => setInviteOpen(true)}>
                        Enter invitation code
                      </Button>
                    </div>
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
                                ? 'Request received'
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
                          <dt className="text-[11.5px] text-[#64748B]">Agreed fee</dt>
                          <dd className="mt-0.5 font-semibold tabular-nums text-[#0F172A]">
                            {request.agreedAmountPaise ? formatPaise(request.agreedAmountPaise) : '₹0'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11.5px] text-[#64748B]">Author copies</dt>
                          <dd className="mt-0.5 font-semibold tabular-nums text-[#0F172A]">
                            {request.includedAuthorCopies ?? 0}
                          </dd>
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
                      {samplePdfInput && (
                        <details className="rounded-xl border border-[#DCE5F2] bg-white">
                          <summary className="flex min-h-[44px] cursor-pointer items-center justify-between px-3.5 text-[13px] font-semibold text-[#0A2A66]">
                            <span>View Sample Agreement PDF</span>
                            <ChevronDown className="size-4 text-[#64748B]" aria-hidden="true" />
                          </summary>
                          <div className="border-t border-[#EEF2F6] p-3">
                            <AgreementPdfPreview
                              pdfInput={samplePdfInput}
                              title="Sample Publishing Agreement"
                              subtitle={`${request.planName} · ${request.bookTitle}`}
                              statusLabel={request.status === 'changes_requested' ? 'Changes requested' : 'Sample draft'}
                              statusTone="draft"
                              downloadLabel="Download Sample PDF"
                              onDownload={async () => {
                                const { downloadCanonicalAgreementDraftPdf } = await import('../../agreements/agreementPdf');
                                await downloadCanonicalAgreementDraftPdf(samplePdfInput);
                              }}
                            />
                          </div>
                        </details>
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
                      The final Unicode Agreement PDF and E-Sign pad unlock here once Astralink approves your draft.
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
            )}
          </section>
        </li>

        {/* ================================================================ */}
        {/* STEP 3: PAYMENT & GST INVOICE                                    */}
        {/* ================================================================ */}
        <li ref={step3Ref} className="relative flex items-start gap-3 sm:gap-4" data-testid="tracker-step-payment">
          <div className="pt-3 pl-0 sm:pl-1">
            <StepNode
              state={
                snapshot.paymentDone
                  ? 'done'
                  : snapshot.paymentPartial
                    ? 'partial'
                    : snapshot.agreementDone
                      ? 'active'
                      : 'locked'
              }
              number={3}
            />
          </div>
          <section className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-[#E5E9F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <button
              type="button"
              onClick={() => toggleMajor('payment')}
              aria-expanded={isMajorOpen('payment')}
              className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#F8FAFC] cursor-pointer sm:px-5"
            >
              <div className="min-w-0">
                <h2 className="text-[15.5px] font-semibold text-[#0F172A]">
                  3. Payment &amp; GST Invoice
                </h2>
                <p className="truncate text-[12.5px] text-[#64748B]">
                  {snapshot.paymentSummaryLabel}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {snapshot.paymentDone ? (
                  <span className="rounded-full bg-[#DCF7EB] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#116344]">
                    Paid
                  </span>
                ) : snapshot.paymentPartial ? (
                  <span className="rounded-full bg-[#FFF4EC] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#AD5528] tabular-nums">
                    Partially Paid
                  </span>
                ) : null}
                <ChevronDown
                  className={cn('size-4 text-[#64748B] transition-transform', isMajorOpen('payment') && 'rotate-180')}
                />
              </div>
            </button>

            {!snapshot.agreementDone && !isMajorOpen('payment') && (
              <div
                aria-hidden="true"
                className="border-t border-[#EEF2F6] px-4 py-3 text-[12.5px] text-[#64748B] opacity-50 blur-[2px] select-none pointer-events-none sm:px-5"
              >
                Full / Partial installment · Razorpay · ₹0 Testing Settlement · GST Invoice PDF
              </div>
            )}

            {isMajorOpen('payment') && (
              <div
                className={cn(
                  'border-t border-[#EEF2F6] p-4 sm:p-5',
                  !snapshot.agreementDone && 'pointer-events-none select-none opacity-55 blur-[2px]',
                )}
              >
                {isConnectedApi && publishingApi && effectiveAgreementId ? (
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
                ) : financeRecord ? (
                  <div className="space-y-4">
                    <AuthorPaymentBalance
                      agreed={financeRecord.agreedPaise}
                      received={financeRecord.receivedPaise}
                      outstanding={financeRecord.outstandingPaise}
                    />
                    {financeRecord.installments.length > 0 && (
                      <ul className="divide-y divide-[#EEF2F6] text-[13.5px]">
                        {financeRecord.installments.map((inst) => (
                          <li key={inst.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                            <span>
                              <strong>{inst.label}</strong>
                              <span className="ml-2 text-[12.5px] text-[#64748B]">Due {inst.dueDate}</span>
                            </span>
                            <span className="font-semibold tabular-nums">
                              {formatInrPaise(inst.amountPaise)} · {inst.status}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {onOpenPaymentsAndDocs && (
                      <Button size="sm" variant="secondary" onClick={onOpenPaymentsAndDocs}>
                        View GST Invoices &amp; Receipts
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="text-[13px] text-[#64748B]">
                    Payment installments, Razorpay checkout, and GST invoices appear here once your agreement is executed.
                  </p>
                )}
              </div>
            )}
          </section>
        </li>

        {/* ================================================================ */}
        {/* STEP 4: BOOK PROJECT (4.1 – 4.8)                                 */}
        {/* ================================================================ */}
        <li className="relative flex items-start gap-3 sm:gap-4" data-testid="tracker-step-project">
          <div className="pt-3 pl-0 sm:pl-1">
            <StepNode
              state={
                snapshot.projectDone
                  ? 'done'
                  : snapshot.projectUnlocked
                    ? 'active'
                    : 'locked'
              }
              number={4}
            />
          </div>
          <section className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-[#E5E9F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <button
              type="button"
              onClick={() => toggleMajor('project')}
              aria-expanded={isMajorOpen('project')}
              className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#F8FAFC] cursor-pointer sm:px-5"
            >
              <div className="min-w-0">
                <h2 className="text-[15.5px] font-semibold text-[#0F172A]">
                  4. Book Project
                </h2>
                <p className="truncate text-[12.5px] text-[#64748B]">
                  {snapshot.projectDone
                    ? 'Published & live · 100% Complete'
                    : snapshot.projectUnlocked
                      ? `${snapshot.projectSubSteps.filter((s) => s.status === 'done').length} of 8 milestones complete`
                      : 'Unlocks after payment (partial or full)'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {snapshot.projectDone && (
                  <span className="rounded-full bg-[#DCF7EB] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#116344]">
                    100% Complete
                  </span>
                )}
                <ChevronDown
                  className={cn('size-4 text-[#64748B] transition-transform', isMajorOpen('project') && 'rotate-180')}
                />
              </div>
            </button>

            {!snapshot.projectUnlocked && !isMajorOpen('project') && (
              <div
                aria-hidden="true"
                className="grid grid-cols-1 gap-1.5 border-t border-[#EEF2F6] px-4 py-3 opacity-50 blur-[2px] select-none pointer-events-none sm:grid-cols-2 sm:px-5"
              >
                {snapshot.projectSubSteps.map((sub) => (
                  <div key={sub.id} className="text-[12.5px] text-[#64748B]">
                    {sub.code} · {sub.title}
                  </div>
                ))}
              </div>
            )}

            {isMajorOpen('project') && (
              <div
                className={cn(
                  'space-y-2.5 border-t border-[#EEF2F6] bg-[#F8FAFC]/60 p-3.5 sm:p-4',
                  !snapshot.projectUnlocked && 'pointer-events-none select-none opacity-55 blur-[2px]',
                )}
              >
                {/* 4.1 Manuscript Upload */}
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
                      kinds={['manuscript', 'author_correction']}
                      author
                      onReviewed={onRefresh}
                    />
                  ) : (
                    <p className="text-[13px] text-[#64748B]">
                      Upload your DOCX or PDF manuscript once your book project is activated.
                    </p>
                  )}
                </SubStepAccordion>

                {/* 4.2 Editorial Verification */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[1]}
                  expanded={isSubOpen('4.2')}
                  onToggle={() => toggleSub('4.2')}
                >
                  <div className="space-y-3 text-[13.5px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Status
                        tone={
                          snapshot.projectSubSteps[1].status === 'done'
                            ? 'success'
                            : snapshot.projectSubSteps[1].status === 'changes_requested'
                              ? 'warning'
                              : 'info'
                        }
                        label={snapshot.projectSubSteps[1].summary}
                      />
                      {snapshot.projectSubSteps[1].status === 'changes_requested' && (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => setExpandedSubs((prev) => ({ ...prev, '4.1': true }))}
                        >
                          Re-upload manuscript
                        </Button>
                      )}
                    </div>
                    {project && (
                      <dl className="grid grid-cols-1 gap-2 rounded-xl bg-[#F8FAFC] p-3 text-[13px] sm:grid-cols-3">
                        <div>
                          <dt className="text-[11.5px] text-[#64748B]">Manuscript review</dt>
                          <dd className="mt-0.5 font-medium capitalize text-[#0F172A]">
                            {String((project.milestones as Record<string, { state?: string }> | undefined)?.manuscript_review?.state ?? 'pending').replace(/_/g, ' ')}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11.5px] text-[#64748B]">Editing</dt>
                          <dd className="mt-0.5 font-medium capitalize text-[#0F172A]">
                            {String((project.milestones as Record<string, { state?: string }> | undefined)?.editing?.state ?? 'pending').replace(/_/g, ' ')}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11.5px] text-[#64748B]">Proofreading</dt>
                          <dd className="mt-0.5 font-medium capitalize text-[#0F172A]">
                            {String((project.milestones as Record<string, { state?: string }> | undefined)?.proofreading?.state ?? 'pending').replace(/_/g, ' ')}
                          </dd>
                        </div>
                      </dl>
                    )}
                  </div>
                </SubStepAccordion>

                {/* 4.3 Cover Brief & Concept */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[2]}
                  expanded={isSubOpen('4.3')}
                  onToggle={() => toggleSub('4.3')}
                >
                  {project ? (
                    <AuthorBookProductionPanel
                      key={`cover-brief-${project.id}`}
                      project={project}
                      ops={ops}
                      connected={connected}
                      isAdminPreview={isAdminPreview}
                      publishingApi={publishingApi}
                      embeddedSingleSection="cover"
                      coverMode="brief"
                      onChanged={onRefresh}
                    />
                  ) : (
                    <p className="text-[13px] text-[#64748B]">
                      Share your cover theme, colours, reference images, back-cover blurb, and author bio here.
                    </p>
                  )}
                </SubStepAccordion>

                {/* 4.4 Cover Design & Approval */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[3]}
                  expanded={isSubOpen('4.4')}
                  onToggle={() => toggleSub('4.4')}
                >
                  {project ? (
                    <AuthorBookProductionPanel
                      key={`cover-design-${project.id}`}
                      project={project}
                      ops={ops}
                      connected={connected}
                      isAdminPreview={isAdminPreview}
                      publishingApi={publishingApi}
                      embeddedSingleSection="cover"
                      coverMode="design"
                      onChanged={onRefresh}
                    />
                  ) : (
                    <p className="text-[13px] text-[#64748B]">
                      Cover design previews appear here for approval once prepared by our designers.
                    </p>
                  )}
                  {productionState?.cover.approvedSlot && (
                    <p className="mt-2 text-[12.5px] font-medium text-[#116344]">
                      Approved: {COVER_SLOT_LABELS[productionState.cover.approvedSlot]}
                    </p>
                  )}
                </SubStepAccordion>

                {/* 4.5 Interior Formatting & Proof Approval */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[4]}
                  expanded={isSubOpen('4.5')}
                  onToggle={() => toggleSub('4.5')}
                >
                  {project ? (
                    <div className="space-y-4">
                      <AuthorBookProductionPanel
                        key={`draft-${project.id}`}
                        project={project}
                        ops={ops}
                        connected={connected}
                        isAdminPreview={isAdminPreview}
                        publishingApi={publishingApi}
                        embeddedSingleSection="draft"
                        onChanged={onRefresh}
                      />
                      {publishingApi && (
                        <AuthorProjectProof
                          key={`proof-${project.id}`}
                          api={publishingApi}
                          project={project}
                          onChange={onRefresh}
                        />
                      )}
                    </div>
                  ) : (
                    <p className="text-[13px] text-[#64748B]">
                      Formatted interior PDF proofs appear here for your approval.
                    </p>
                  )}
                </SubStepAccordion>

                {/* 4.6 ISBN & Barcode Allotment */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[5]}
                  expanded={isSubOpen('4.6')}
                  onToggle={() => toggleSub('4.6')}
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
                      Paperback and eBook ISBN numbers and allotment letters appear here.
                    </p>
                  )}
                  {editionIsbns.length > 0 && !project && (
                    <p className="text-[12px] text-[#64748B]">{editionIsbns.length} editions</p>
                  )}
                </SubStepAccordion>

                {/* 4.7 Print Setup & Author Copies */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[6]}
                  expanded={isSubOpen('4.7')}
                  onToggle={() => toggleSub('4.7')}
                >
                  <div className="space-y-3 text-[13.5px]">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-[#E5E9F0] bg-[#F8FAFC] p-3.5">
                        <div className="flex items-center gap-2 text-[12px] font-semibold text-[#64748B]">
                          <Package className="size-4" aria-hidden="true" />
                          <span>Print Setup</span>
                        </div>
                        <p className="mt-1 font-semibold text-[#0F172A]">
                          {productionState?.publishing.printingCompletedAt
                            ? `Printing completed · ${formatShortDate(productionState.publishing.printingCompletedAt)}`
                            : productionState?.publishing.readyForPrintingAt
                              ? `Ready for printing · ${formatShortDate(productionState.publishing.readyForPrintingAt)}`
                              : 'Pending final approval & ISBN'}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#E5E9F0] bg-[#F8FAFC] p-3.5">
                        <div className="flex items-center gap-2 text-[12px] font-semibold text-[#64748B]">
                          <Truck className="size-4" aria-hidden="true" />
                          <span>Author Copies Dispatch</span>
                        </div>
                        <p className="mt-1 font-semibold text-[#0F172A]">
                          {dispatch && (dispatch.count > 0 || dispatch.trackingId || dispatch.status !== 'pending')
                            ? `${dispatch.count ? `${dispatch.count} copies · ` : ''}${dispatch.status.charAt(0).toUpperCase() + dispatch.status.slice(1)}`
                            : shipments.length > 0
                              ? `${shipments[0].quantity} copies · ${shipments[0].state}`
                              : 'Pending dispatch'}
                        </p>
                        {(dispatch?.courier || dispatch?.trackingId) && (
                          <p className="mt-1 text-[12.5px] text-[#475569]">
                            {dispatch.courier ? `${dispatch.courier}` : ''}
                            {dispatch.courier && dispatch.trackingId ? ' · ' : ''}
                            {dispatch.trackingId ? (
                              <span className="font-mono font-semibold text-[#0A2A66]">
                                Tracking: {dispatch.trackingId}
                              </span>
                            ) : null}
                          </p>
                        )}
                        {!dispatch?.trackingId && shipments[0]?.tracking && (
                          <p className="mt-1 text-[12.5px] text-[#475569]">
                            {shipments[0].courier} · <span className="font-mono font-semibold">{shipments[0].tracking}</span>
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </SubStepAccordion>

                {/* 4.8 Published & Live Links */}
                <SubStepAccordion
                  subStep={snapshot.projectSubSteps[7]}
                  expanded={isSubOpen('4.8')}
                  onToggle={() => toggleSub('4.8')}
                >
                  {liveLinks.length === 0 ? (
                    <div className="space-y-1.5 py-4 text-center">
                      <Globe className="mx-auto size-7 text-[#94A3B8]" aria-hidden="true" />
                      <p className="text-[13.5px] font-semibold text-[#0F172A]">
                        {snapshot.projectDone ? 'Book published' : 'No live store links yet'}
                      </p>
                      <p className="text-[12.5px] text-[#64748B]">
                        Amazon, Flipkart, Google Play Books, Kindle &amp; Astralink Store links appear here once live.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {liveLinks.map((link) => (
                        <a
                          key={link.key}
                          href={link.url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex min-h-[48px] items-center justify-between gap-3 rounded-xl border border-[#DCE5F2] bg-white px-4 py-2.5 text-[13.5px] font-semibold text-[#0A2A66] transition-colors hover:bg-[#F5F8FC]"
                        >
                          <span>{link.label}</span>
                          <span className="inline-flex items-center gap-1 text-[12px]">
                            Open
                            <ExternalLink className="size-3.5" aria-hidden="true" />
                          </span>
                        </a>
                      ))}
                    </div>
                  )}
                </SubStepAccordion>
              </div>
            )}
          </section>
        </li>
      </ol>

      {/* Invitation Acceptance Modal */}
      <Dialog
        open={inviteOpen}
        onOpenChange={(open) => {
          if (!inviteBusy) setInviteOpen(open);
        }}
        title="Accept invitation"
        maxWidth="sm"
      >
        <form className="space-y-3" onSubmit={handleAcceptInvitation}>
          {inviteError && <p role="alert" className="text-[13px] text-[#B42318]">{inviteError}</p>}
          <p className="text-[13px] text-[#64748B]">
            Enter the invitation ID and private code sent to your email address.
          </p>
          <Input
            label="Invitation ID"
            value={inviteId}
            onChange={(e) => setInviteId(e.target.value)}
            maxLength={64}
            disabled={inviteBusy}
            required
          />
          <Input
            label="Invitation code"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            maxLength={128}
            disabled={inviteBusy}
            required
          />
          <Button
            type="submit"
            variant="primary"
            className="min-h-[44px] w-full"
            loading={inviteBusy}
            disabled={!inviteId.trim() || !inviteCode.trim()}
          >
            Accept invitation
          </Button>
        </form>
      </Dialog>
    </div>
  );
}
