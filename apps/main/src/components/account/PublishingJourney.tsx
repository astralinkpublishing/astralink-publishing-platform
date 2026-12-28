import { publishingToken } from '../../features/account/publishingToken';
import { bookRoyaltySummary } from '../../features/account/accountDocumentsClient';
import { nextInstallment } from '../../lib/nextInstallment';
import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { BookOpen, Check, ChevronDown, CreditCard, FileCheck2, FileText, LayoutDashboard, Package, Wallet } from 'lucide-react';
import {
  ENABLE_PUBLIC_ZERO_TEST_PLAN,
  PUBLIC_ZERO_TEST_PLAN,
  PUBLIC_ZERO_TEST_PLAN_ID,
  type PublishingPlan,
} from '../../data/publishingData';
import { PlanPackageIcon } from '../plans/PlanPackageIcon';
import { AgreementMilestones } from '../publish/AgreementMilestones';
import { ReturnedRequestNoticeAndResubmit } from '../publish/ReturnedRequestResubmitForm';
import { AuthorProjectWorkspace } from './AuthorProjectWorkspace';
import { authorMilestoneProgress } from '../../lib/authorMilestoneProgress';
import { bookRecordsHref, type BookRecordsTarget } from '../../lib/bookWorkspaceSections';
import { authorImage, loadAuthorCatalogue } from '../../lib/authorCatalogue';
import type { PublicCatalogue } from '../../lib/authorCatalogue/publicCatalogueProjection';
import { canonicalRequestTarget } from '../../features/agreements/stagingConfig';
import { loadCanonicalRequestStatuses, requestStatusLabels, type CanonicalRequestStatus } from '../../features/agreements/canonicalRequestClient';
import {
  loadAuthorPortalWorkspace,
  deriveProjectStageSummary,
  settleZeroDueTestAgreement,
  runStagingInvoiceAction,
  type AuthorPortalWorkspaceSnapshot,
  type WorkspaceAgreement,
  type WorkspaceProject,
} from '../../features/account/authorProjectWorkspaceClient';
import { AstralinkBusyIcon } from '../common/AstralinkLoader';
import { loadSafePurchaseDraft } from '../../lib/publishOnboarding';
import { appOrigin } from '../../lib/splitNavigation';
import { resolvePublishingBase, publishingSectionHref } from '../../lib/unifiedAccountRoutes';
import { PUBLISHING_PLAN_GST_RATE } from '../../lib/planCheckout';
import type { AccountOrderSummary } from '../../services/zohoPaymentsClient';
import type { PurchaseIntentRecord } from '../../../server/purchase-intents/types';

function ProgressRing({
  percent,
  size = 52,
  tone = 'navy',
}: {
  percent: number;
  size?: number;
  tone?: 'navy' | 'green';
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const stroke = 3.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);
  const strokeColor = tone === 'green' ? '#15803D' : '#0A2A66';
  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${clamped}% complete`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#E8EDF4"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-[stroke-dashoffset] duration-300"
        />
      </svg>
      <span className="pointer-events-none absolute inset-0 grid place-items-center text-[11px] font-semibold tabular-nums text-[#0F172A]">
        {clamped}%
      </span>
    </div>
  );
}

const steps = [
  { label: 'Plan', Icon: Package }, { label: 'Review', Icon: FileText },
  { label: 'Sign', Icon: FileCheck2 }, { label: 'Pay', Icon: CreditCard },
  { label: 'Portal', Icon: LayoutDashboard },
];
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const normalize = (name: string) => name.trim().toLowerCase();
const actionClass = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-astral-navy px-4 py-2 text-sm font-semibold text-white hover:bg-astral-matte-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-astral-navy';
const publishingTarget = import.meta.env.VITE_PUBLISHING_API_URL;
const apiOrigin = canonicalRequestTarget?.apiUrl ?? appOrigin(
  publishingTarget === 'same-origin' && typeof window !== 'undefined' ? window.location.origin : publishingTarget,
);
export const accountPublishingApiOrigin = apiOrigin;
export const authorWorkspaceUrl = resolvePublishingBase(canonicalRequestTarget?.authorPortalUrl);
const portalUrl = authorWorkspaceUrl;
export const authorAgreementsUrl = publishingSectionHref(portalUrl, 'agreements');

export type AuthorEntitlement = { authorId?: string; agreementIds: string[]; planName?: string };
export type AgreementBalance = {
  razorpayTestBalance?: TestInvoice;
  hostedPayment?: {url?:string; pending:boolean};
  testCheckout?: {revision:string; action:'create'|'refresh'|'activate'|'active'|'review'};
  projectId: string | null;
  status?: string;
  nextDue?: { amountPaise: number; date: string };
  agreedTotalPaise: number;
  paidPaise: number | null;
  outstandingPaise: number | null;
  paymentMode?: string;
  isInternalTestRecord?: boolean;
  canSettleZeroDueTest?: boolean;
};

export interface ProjectJourneyCardEntry {
  key: string;
  heading: string;
  bookTitle: string;
  planName: string;
  plan?: PublishingPlan;
  request: CanonicalRequestStatus | null;
  record: PurchaseIntentRecord | null;
  confirmed?: AccountOrderSummary;
  agreementId?: string;
  balance?: AgreementBalance;
  project: WorkspaceProject | null;
  workspaceAgreement: WorkspaceAgreement | null;
  verifiedExecution: boolean;
  portalForJourney: boolean;
  workspaceActivated: boolean;
  signReady: boolean;
  isSettled: boolean;
  stage: number;
  canResume: boolean;
  cart?: PurchaseIntentRecord['cart'];
  selectedPrice?: number;
  statusText: string;
  isInternalTestRecord?: boolean;
  canSettleZeroDueTest?: boolean;
}

async function loadEntitlement(token: string, signal: AbortSignal): Promise<AuthorEntitlement | null> {
  if (!apiOrigin) return null;
  const response = await fetch(apiOrigin + '/api/v1/author-portal/profile?view=access', {
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
    credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
  });
  if ([401, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Author Portal access could not be confirmed.');
  const { author } = await response.json();
  if (!author || typeof author.id !== 'string' || !author.id) throw new Error('Author profile is unavailable.');
  const ids: unknown[] = Array.isArray(author.executedAgreementIds) ? author.executedAgreementIds : [];
  return {
    authorId: author.id,
    agreementIds: [...ids.slice(0, 100), author.profileUnlockedByAgreementId].filter((id): id is string => typeof id === 'string'),
    planName: typeof author.planName === 'string' ? author.planName : undefined,
  };
}

export function paymentSettled(balance: AgreementBalance | undefined, confirmedOrder: boolean) {
  return balance ? balance.status === 'settled' && balance.outstandingPaise === 0 &&
    balance.paidPaise === balance.agreedTotalPaise : confirmedOrder;
}

export { nextInstallment } from '../../lib/nextInstallment';

type TestInvoice = {status:'issued'|'partially_paid'|'paid';paidPaise:number;outstandingPaise:number;checkoutUrl?:string};

export function testInvoiceForAgreement(value:unknown,total:number):TestInvoice|undefined {
  if (!value || typeof value !== 'object' || !Number.isSafeInteger(total) || total <= 0) return;
  const {status,paidPaise,outstandingPaise,checkoutUrl} = value as TestInvoice;
  if (!Number.isSafeInteger(paidPaise) || !Number.isSafeInteger(outstandingPaise) ||
      paidPaise < 0 || outstandingPaise < 0 || paidPaise + outstandingPaise !== total ||
      status !== (paidPaise === 0 ? 'issued' : outstandingPaise === 0 ? 'paid' : 'partially_paid')) return;
  return {status,paidPaise,outstandingPaise,checkoutUrl:outstandingPaise>0 && typeof checkoutUrl==='string' &&
    /^https:\/\/rzp\.io\/(?:rzp|i)\/[A-Za-z0-9_-]{1,128}$/.test(checkoutUrl) ? checkoutUrl : undefined};
}

async function loadAgreementBalance(token: string, id: string, signal: AbortSignal): Promise<AgreementBalance | null> {
  if (!apiOrigin || !/^[\w-]{1,128}$/.test(id)) return null;
  const response = await fetch(apiOrigin + '/api/v1/publishing-requests/' + encodeURIComponent(id) + '/payment-summary', {
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
    credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
  });
  if (!response.ok) return null;
  const data = await response.json();
  const amount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  if (data?.currency !== 'INR' || data.agreementId !== id || data.paymentMode === 'sandbox' ||
    !amount(data.agreedTotalPaise) || !['awaiting_project', 'awaiting_schedule', 'reconciliation_required', 'settled', 'outstanding'].includes(data.status)) return null;
  const balanced = ['settled', 'outstanding'].includes(data.status) &&
    amount(data.paidPaise) && amount(data.outstandingPaise) && data.paidPaise + data.outstandingPaise === data.agreedTotalPaise;
  return {
    projectId: typeof data.projectId === 'string' && data.projectId ? data.projectId : null,
    status: data.status,
    testCheckout: canonicalRequestTarget && typeof data.agreementRevision === 'string' && /^[a-f0-9]{64}$/.test(data.agreementRevision)
      && ['create','refresh','activate','active','review'].includes(data.razorpayTestAction)
      ? {revision:data.agreementRevision,action:data.razorpayTestAction} : undefined,
    hostedPayment: balanced && data.status==='outstanding' && data.outstandingPaise>0 && !data.isInternalTestRecord &&
      !data.razorpayTestBalance && !data.razorpayTestAction && data.paymentMode!=='zero_due_test' && data.razorpayLink
      ? {pending:data.razorpayLink.awaitingConfirmation===true,
         url:typeof data.razorpayLink.checkoutUrl==='string' && /^https:\/\/rzp\.io\/(?:rzp|i)\/[A-Za-z0-9_-]{1,128}$/.test(data.razorpayLink.checkoutUrl)
           ? data.razorpayLink.checkoutUrl : undefined} : undefined,
    razorpayTestBalance: canonicalRequestTarget ? testInvoiceForAgreement(data.razorpayTestBalance,data.agreedTotalPaise) : undefined,
    nextDue: balanced && data.status === 'outstanding' ? nextInstallment(data.installments,data.outstandingPaise) : undefined,
    agreedTotalPaise: data.agreedTotalPaise,
    paidPaise: balanced ? data.paidPaise : null,
    outstandingPaise: balanced ? data.outstandingPaise : null,
    paymentMode: typeof data.paymentMode === 'string' ? data.paymentMode : undefined,
    isInternalTestRecord: data.isInternalTestRecord === true || data.paymentMode === 'zero_due_test',
    canSettleZeroDueTest: data.canSettleZeroDueTest === true,
  };
}

/**
 * Pure builder producing one independent project card per book/request/project.
 * Preserves all server-verified agreement, payment, and author entitlement gates.
 */
export function buildProjectJourneyCards(input: {
  plans: PublishingPlan[];
  orders: AccountOrderSummary[];
  requests: CanonicalRequestStatus[];
  intent: PurchaseIntentRecord | null;
  selectedPlanId?: string;
  ownedDraftIntentRef?: string;
  entitlement: AuthorEntitlement | null;
  workspace: AuthorPortalWorkspaceSnapshot | null;
  balances: Record<string, AgreementBalance>;
}): ProjectJourneyCardEntry[] {
  const {
    plans,
    orders,
    requests,
    intent,
    selectedPlanId,
    ownedDraftIntentRef,
    entitlement,
    workspace,
    balances,
  } = input;

  const entries: ProjectJourneyCardEntry[] = [];
  const pairedProjectIds = new Set<string>();
  const effectivePlans =
    ENABLE_PUBLIC_ZERO_TEST_PLAN && !plans.some((row) => row.id === PUBLIC_ZERO_TEST_PLAN_ID)
      ? [...plans, PUBLIC_ZERO_TEST_PLAN]
      : plans;
  const selected = effectivePlans.find((plan) => plan.id === selectedPlanId);
  const activeRequests = requests.filter((row) => row.status !== 'closed');

  const matchPlan = (planId?: string, planName?: string) =>
    effectivePlans.find(
      (row) =>
        (planId && row.id === planId) ||
        (planName && normalize(row.name) === normalize(planName)),
    );

  // 1. Independent cards for each non-closed canonical publishing request
  for (const request of activeRequests) {
    const balance = balances[request.agreementId];
    const matchedReqRecord = workspace?.publishingRequests.find((r) => r.id === request.agreementId);
    const matchedAgreement = workspace?.agreements.find(
      (a) =>
        a.id === request.agreementId ||
        (request.progress?.executionRef && a.id === request.progress.executionRef),
    ) ?? null;

    const resolvedProjectId =
      balance?.projectId ??
      matchedReqRecord?.projectId ??
      matchedAgreement?.projectId ??
      null;

    const project = resolvedProjectId
      ? workspace?.projects.find((p) => p.id === resolvedProjectId) ?? null
      : null;

    if (project) pairedProjectIds.add(project.id);

    const confirmed = orders.find(
      (order) =>
        order.verified &&
        order.orderType === 'plan' &&
        order.status === 'paid' &&
        order.env === 'live' &&
        order.agreementId === request.agreementId &&
        request.progress?.executionVerified === true,
    );

    const plan = matchPlan(confirmed?.planId, request.planName || project?.plan?.name);
    const verifiedExecution =
      request.status === 'completed' && request.progress?.executionVerified === true;
    const portalForJourney = Boolean(
      entitlement &&
        verifiedExecution &&
        (entitlement.agreementIds.includes(request.agreementId) ||
          (request.progress?.executionRef &&
            entitlement.agreementIds.includes(request.progress.executionRef))),
    );
    const workspaceActivated = portalForJourney;
    const signReady = request.status === 'ready';
    const isSettled = verifiedExecution && paymentSettled(balance, false);
    const stage = portalForJourney || isSettled ? 4 : verifiedExecution ? 3 : signReady ? 2 : 1;
    const bookTitle = request.bookTitle?.trim() || project?.title?.trim() || request.planName;
    const heading = request.bookTitle?.trim() || project?.title?.trim() || request.planName;
    const statusText =
      request.status === 'completed' && !verifiedExecution
        ? 'Execution verification required'
        : requestStatusLabels[request.status];

    const isInternalTestRecord = Boolean(
      request.isInternalTestRecord ||
        request.planId === 'internal_test_v1' ||
        request.planId === PUBLIC_ZERO_TEST_PLAN_ID ||
        balance?.isInternalTestRecord ||
        project?.isInternalTestRecord,
    );
    const canSettleZeroDueTest = Boolean(
      verifiedExecution &&
        isInternalTestRecord &&
        balance?.canSettleZeroDueTest === true &&
        !portalForJourney,
    );

    entries.push({
      key: `req:${request.agreementId}`,
      heading,
      bookTitle,
      planName: request.planName || plan?.name || project?.plan?.name || '',
      plan,
      request,
      record: null,
      confirmed,
      agreementId: request.agreementId,
      balance,
      project,
      workspaceAgreement: matchedAgreement,
      verifiedExecution,
      portalForJourney,
      workspaceActivated,
      signReady,
      isSettled,
      stage,
      canResume: false,
      statusText,
      isInternalTestRecord,
      canSettleZeroDueTest,
    });
  }

  // 2. Independent cards for authorized workspace projects not already represented by a canonical request
  for (const project of workspace?.projects ?? []) {
    if (pairedProjectIds.has(project.id)) continue;
    const matchedAgreement =
      workspace?.agreements.find((a) => a.projectId === project.id) ?? null;
    const agreementId = matchedAgreement?.id;
    const balance = agreementId ? balances[agreementId] : undefined;
    const plan = matchPlan(undefined, project.plan?.name || entitlement?.planName);
    const confirmed = agreementId
      ? orders.find(
          (order) =>
            order.verified &&
            order.orderType === 'plan' &&
            order.status === 'paid' &&
            order.env === 'live' &&
            order.agreementId === agreementId,
        )
      : undefined;

    const isInternalTestRecord = Boolean(
      project.isInternalTestRecord ||
        project.plan?.planId === 'internal_test_v1' ||
        project.plan?.planId === PUBLIC_ZERO_TEST_PLAN_ID ||
        balance?.isInternalTestRecord,
    );

    entries.push({
      key: `proj:${project.id}`,
      heading: project.title,
      bookTitle: project.title,
      planName: project.plan?.name || plan?.name || entitlement?.planName || 'Publishing Plan',
      plan,
      request: null,
      record: null,
      confirmed,
      agreementId,
      balance,
      project,
      workspaceAgreement: matchedAgreement,
      verifiedExecution: true,
      portalForJourney: true,
      workspaceActivated: true,
      signReady: false,
      isSettled: paymentSettled(balance, Boolean(confirmed)),
      stage: 4,
      canResume: false,
      statusText: 'Author account active',
      isInternalTestRecord,
      canSettleZeroDueTest: false,
    });
  }

  // 3. Pre-activation selected plan or purchase intent (only when not already covered by an active request)
  const selectedAlreadyCovered = Boolean(
    selected && activeRequests.some((row) => normalize(row.planName) === normalize(selected.name)),
  );
  const record =
    !selectedAlreadyCovered && intent && (!selected || intent.planId === selected.id)
      ? intent
      : null;

  if ((selected && !selectedAlreadyCovered) || record) {
    const confirmed = orders.find(
      (order) =>
        order.verified &&
        order.orderType === 'plan' &&
        order.status === 'paid' &&
        order.env === 'live' &&
        (record
          ? order.intentRef === record.intentRef &&
            order.agreementId === record.agreementId &&
            Boolean(record.agreementId) &&
            record.agreementStatus === 'executed' &&
            Boolean(record.agreementVerifiedAt) &&
            !record.revalidationRequired
          : false),
    );
    const plan = selected ?? matchPlan(record?.planId ?? confirmed?.planId, record?.planName);
    const title = record?.planName ?? confirmed?.planName ?? plan?.name ?? '';
    const agreementId = record?.agreementId ?? confirmed?.agreementId;
    const balance = agreementId ? balances[agreementId] : undefined;
    const verifiedExecution = Boolean(
      record?.agreementStatus === 'executed' &&
        record.agreementVerifiedAt &&
        !record.revalidationRequired &&
        (!record.agreementExpiresAt || Date.parse(record.agreementExpiresAt) > Date.now()),
    );
    const portalForJourney = Boolean(
      entitlement && verifiedExecution && agreementId && entitlement.agreementIds.includes(agreementId),
    );
    const signReady = record?.agreementStatus === 'pending_signature';
    const isSettled = verifiedExecution && paymentSettled(balance, Boolean(confirmed));
    const stage = portalForJourney || isSettled ? 4 : verifiedExecution ? 3 : signReady ? 2 : record ? 1 : 0;
    const canResume = Boolean(plan) && (!record || record.intentRef === ownedDraftIntentRef);
    const cart =
      record?.cart.authoritative && !record.cart.taxIsEstimate && record.cart.currencyCode === 'INR'
        ? record.cart
        : undefined;
    const selectedPrice =
      !record && !confirmed && plan?.currencyCode !== 'USD' ? plan?.priceNumeric : undefined;
    const statusText = verifiedExecution
      ? 'Agreement signed'
      : signReady
        ? 'Agreement ready to review'
        : record
          ? 'Publishing request in progress'
          : 'Plan selected';

    if (title) {
      entries.unshift({
        key: record ? `intent:${record.intentRef}` : `plan:${plan?.id ?? title}`,
        heading: title,
        bookTitle: title,
        planName: title,
        plan,
        request: null,
        record,
        confirmed,
        agreementId,
        balance,
        project: null,
        workspaceAgreement: null,
        verifiedExecution,
        portalForJourney,
        workspaceActivated: portalForJourney,
        signReady,
        isSettled,
        stage,
        canResume,
        cart,
        selectedPrice,
        statusText,
      });
    }
  }

  return entries;
}

export function PublishingJourney({ user, selectedPlanId, plans, orders, continuePublishing, onActivity, onAuthorStatus, onExecutedAgreements, onAgreementReadState, agreementRetry = 0, showDetailedWorkspace = true, recordsTarget = null }: {
  user: User;
  selectedPlanId?: string;
  plans: PublishingPlan[];
  orders: AccountOrderSummary[];
  continuePublishing: (planId: string) => void;
  onActivity: (hasActivity: boolean) => void;
  onAuthorStatus?: (status: { hasPublishing: boolean; isActivatedAuthor: boolean; setup?: 'personal' | 'bank' }) => void;
  onExecutedAgreements?: (agreements: CanonicalRequestStatus[]) => void;
  onAgreementReadState?: (state: 'loading' | 'ready' | 'unavailable') => void;
  agreementRetry?: number;
  showDetailedWorkspace?: boolean;
  recordsTarget?: BookRecordsTarget | null;
}) {
  const draft = loadSafePurchaseDraft();
  const ownedDraft = draft?.authorUid === user.uid ? draft : null;
  const draftPlanId = selectedPlanId || (draft && (!draft.authorUid || ownedDraft) ? draft.planId : undefined);
  const [requests, setRequests] = useState<CanonicalRequestStatus[]>([]);
  const [entitlement, setEntitlement] = useState<AuthorEntitlement | null>(null);
  const [workspace, setWorkspace] = useState<AuthorPortalWorkspaceSnapshot | null>(null);
  const [coverCatalogue,setCoverCatalogue]=useState<PublicCatalogue|null>(null);
  const hasLinkedBook=Boolean(workspace?.projects.some(project=>project.bookId));
  useEffect(()=>{if(!hasLinkedBook)return;const controller=new AbortController();void loadAuthorCatalogue(controller.signal,false).then(catalogue=>{if(!controller.signal.aborted)setCoverCatalogue(catalogue);}).catch(()=>{if(!controller.signal.aborted)setCoverCatalogue(null);});return()=>controller.abort();},[hasLinkedBook]);
  const [balances, setBalances] = useState<Record<string, AgreementBalance>>({});
  const [unavailable, setUnavailable] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [settlingTestId, setSettlingTestId] = useState<string | null>(null);
  const [settlementError, setSettlementError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    let lastReadAt: number | undefined;
    const refresh = async () => {
      if (document.visibilityState === 'hidden' || pending ||
        (lastReadAt !== undefined && performance.now() - lastReadAt < 30_000)) return;
      pending = true;
      onAgreementReadState?.('loading');
      try {
        const token = await publishingToken(user);
        const [requestResult, authorResult, workspaceResult] = await Promise.allSettled([
          apiOrigin && token ? loadCanonicalRequestStatuses({ apiUrl: apiOrigin }, token) : null,
          token ? loadEntitlement(token, controller.signal) : null,
          apiOrigin && token ? loadAuthorPortalWorkspace(apiOrigin, token, controller.signal) : null,
        ]);
        if (controller.signal.aborted) return;
        // A failed refresh cannot retain an earlier signed state or payment amount.
        const rows = requestResult.status === 'fulfilled' ? requestResult.value?.requests ?? [] : [];
        setRequests(rows);
        setBalances({});
        onExecutedAgreements?.(rows.filter(row => row.status === 'completed' && row.progress?.executionVerified === true));
        onAgreementReadState?.(requestResult.status === 'rejected' || (user.emailVerified && !apiOrigin) ? 'unavailable' : 'ready');

        // Only the UID-scoped access response grants author navigation. A stale
        // workspace, an order or a signed agreement cannot restore revoked access.
        const access = authorResult.status === 'fulfilled' ? authorResult.value : null;
        const snapshot = workspaceResult.status === 'fulfilled' ? workspaceResult.value : null;
        setEntitlement(access);
        setWorkspace(access && snapshot && snapshot.authorId === access.authorId && (!snapshot.author.id || snapshot.author.id === access.authorId) ? snapshot : null);

        setUnavailable([requestResult, authorResult].some(result => result.status === 'rejected'));

        const signed = rows.filter(row => row.status === 'completed' && row.progress?.executionVerified === true);
        const agreementIdsForBalance = signed.slice(0, 12).map((row) => row.agreementId);
        if (token && agreementIdsForBalance.length > 0) {
          const settledBalances = await Promise.all(
            agreementIdsForBalance.map(async (id) => [
              id,
              await loadAgreementBalance(token, id, controller.signal).catch(() => null),
            ] as const),
          );
          if (!controller.signal.aborted) {
            const nextBalances: Record<string, AgreementBalance> = {};
            for (const [id, bal] of settledBalances) {
              if (bal) nextBalances[id] = bal;
            }
            setBalances(nextBalances);
          }
        }
      } catch {
        if (controller.signal.aborted) return;
        setRequests([]);
        onExecutedAgreements?.([]);
        onAgreementReadState?.('unavailable');
        setEntitlement(null);
        setWorkspace(null);
        setBalances({});
        setUnavailable(true);
      } finally {
        pending = false;
        lastReadAt = performance.now();
      }
    };
    void refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [user, draftPlanId, plans, onExecutedAgreements, onAgreementReadState, agreementRetry, refreshNonce]);

  const handleTestInvoice = async (id:string, checkout:NonNullable<AgreementBalance['testCheckout']>) => {
    if (!canonicalRequestTarget || !apiOrigin || settlingTestId || checkout.action==='review' || checkout.action==='active') return;
    setSettlingTestId(id);
    setSettlementError(null);
    try {
      const result=await runStagingInvoiceAction({apiOrigin,token:await user.getIdToken(),agreementId:id,
        agreementRevision:checkout.revision,action:checkout.action});
      if (result?.state==='active') await user.getIdToken(true);
      setRefreshNonce(n=>n+1);
    } catch (error) {
      setSettlementError(error instanceof Error?error.message:'Refresh your test invoice.');
      setRefreshNonce(n=>n+1);
    } finally {
      setSettlingTestId(null);
    }
  };

  const handleZeroDueTestSettlement = async (agreementId: string) => {
    if (!apiOrigin || settlingTestId) return;
    setSettlingTestId(agreementId);
    setSettlementError(null);
    try {
      const token = await user.getIdToken();
      await settleZeroDueTestAgreement({ apiOrigin, token, agreementId });
      setRefreshNonce((n) => n + 1);
    } catch (err) {
      setSettlementError(
        err instanceof Error ? err.message : 'Unable to complete zero-due test settlement right now.',
      );
    } finally {
      setSettlingTestId(null);
    }
  };

  const cards = useMemo(
    () =>
      buildProjectJourneyCards({
        plans,
        orders,
        requests,
        intent: null,
        selectedPlanId: draftPlanId,
        ownedDraftIntentRef: ownedDraft?.intentRef,
        entitlement,
        workspace,
        balances,
      }),
    [plans, orders, requests, draftPlanId, ownedDraft?.intentRef, entitlement, workspace, balances],
  );

  const portalAction = (
    <a className={actionClass} href={publishingSectionHref(portalUrl, 'projects')}>
      My Books
    </a>
  );
  const hasActivity = Boolean(cards.length > 0 || entitlement);
  const isActivatedAuthor = Boolean(entitlement);
  const completion = workspace?.author.completion;
  const setup = entitlement && workspace?.author.profileUnlocked === true && completion?.unlocked === true
    ? completion.sections?.personal === false ? 'personal' : completion.sections?.bank === false ? 'bank' : undefined
    : undefined;
  useEffect(() => {
    onActivity(hasActivity);
    onAuthorStatus?.({ hasPublishing: hasActivity, isActivatedAuthor, setup });
  }, [hasActivity, isActivatedAuthor, setup, onActivity, onAuthorStatus]);

  const visibleCards = recordsTarget && showDetailedWorkspace ? cards.filter(entry=>entry.workspaceActivated&&entry.project?.id===recordsTarget.projectId) : cards;
  if(recordsTarget&&showDetailedWorkspace&&!visibleCards.length){return <div className="space-y-2 rounded-xl border border-[#E2E6EC] bg-white p-4 text-sm text-[#53647C]"><p role="status">The selected book records are loading or unavailable.</p><a className="font-medium text-[#0A2A66] underline" href="/account?accountTab=publishing">View all publishing records</a></div>;}

  if (entitlement && cards.length === 0) {
    return (
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E5E9F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-6">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-[#AD5528]">Author Portal</p>
          <h3 className="text-[19px] font-semibold tracking-[-0.02em] text-[#0F172A]">
            Your author workspace is active
          </h3>
          {entitlement.planName && (
            <p className="text-sm text-[#64748B]">{entitlement.planName} Plan</p>
          )}
        </div>
        {portalAction}
      </section>
    );
  }

  if (cards.length === 0) {
    return unavailable ? (
      <p role="status" className="rounded-2xl border border-[#E5E9F0] bg-white px-4 py-3 text-sm text-[#53647C]">
        Publishing status is temporarily unavailable.
      </p>
    ) : null;
  }

  const totalProjects = visibleCards.length;
  const activeWorkspaces = visibleCards.filter((c) => c.workspaceActivated).length;
  const inSetupCount = totalProjects - activeWorkspaces;
  const balanceCards = visibleCards.filter(
    (c) => c.balance?.paidPaise != null && c.balance?.outstandingPaise != null,
  );
  const totalAgreedPaise = balanceCards.reduce((sum, c) => sum + (c.balance?.agreedTotalPaise ?? 0), 0);
  const totalPaidPaise = balanceCards.reduce((sum, c) => sum + (c.balance?.paidPaise ?? 0), 0);
  const totalDuePaise = balanceCards.reduce((sum, c) => sum + (c.balance?.outstandingPaise ?? 0), 0);
  const paidRatio =
    totalAgreedPaise > 0
      ? Math.min(100, Math.round((totalPaidPaise / totalAgreedPaise) * 100))
      : balanceCards.length > 0
        ? 100
        : 0;

  let progressSum = 0;
  let totalPendingActions = 0;
  for (const card of visibleCards) {
    if (card.project) {
      totalPendingActions += (workspace?.actionRequired ?? []).filter(
        (a) => a.projectId === card.project!.id,
      ).length;
    }
    const cardProgress = authorMilestoneProgress(
      card.workspaceActivated ? card.project?.milestones : undefined,
    );
    if (card.workspaceActivated && cardProgress.rows.length > 0) {
      progressSum += (cardProgress.completed / cardProgress.rows.length) * 100;
    } else {
      progressSum += Math.min(100, Math.max(0, ((card.stage + 1) / 5) * 100));
    }
  }
  const overallProgressPct = totalProjects > 0 ? Math.round(progressSum / totalProjects) : 0;

  return (
    <div className="space-y-4">
      {visibleCards.length > 0 && !showDetailedWorkspace && (
        <div
          className="mb-2 grid grid-cols-1 gap-3.5 sm:grid-cols-3"
          aria-label="Publishing overview"
        >
          {/* Card 1 — Book Projects */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-medium text-[#64748B]">Book projects</span>
              <span className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-[#EEF3FB] text-[#0A2A66]">
                <BookOpen size={16} strokeWidth={1.75} aria-hidden="true" />
              </span>
            </div>
            <div className="space-y-2.5">
              <div className="text-[28px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[#0F172A]">
                {totalProjects}
              </div>
              <div
                className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-[#EEF1F6]"
                role="img"
                aria-label={`${activeWorkspaces} active, ${inSetupCount} in setup`}
              >
                {activeWorkspaces > 0 && (
                  <span
                    className="h-full rounded-full bg-[#0A2A66]"
                    style={{ width: `${(activeWorkspaces / totalProjects) * 100}%` }}
                  />
                )}
                {inSetupCount > 0 && (
                  <span
                    className="h-full rounded-full bg-[#CE6C2F]"
                    style={{ width: `${(inSetupCount / totalProjects) * 100}%` }}
                  />
                )}
              </div>
              <p className="text-[12px] text-[#64748B] tabular-nums">
                {inSetupCount === 0
                  ? `${activeWorkspaces} active workspace${activeWorkspaces === 1 ? '' : 's'}`
                  : `${activeWorkspaces} active · ${inSetupCount} in setup`}
              </p>
            </div>
          </div>

          {/* Card 2 — Balance Due */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-medium text-[#64748B]">Balance due</span>
              <span
                className={
                  'grid size-[34px] shrink-0 place-items-center rounded-[10px] ' +
                  (totalDuePaise > 0
                    ? 'bg-[#FFF4EC] text-[#AD5528]'
                    : 'bg-[#ECFDF5] text-[#15803D]')
                }
              >
                <Wallet size={16} strokeWidth={1.75} aria-hidden="true" />
              </span>
            </div>
            <div className="space-y-2.5">
              <div
                className={
                  'text-[28px] font-semibold leading-none tracking-[-0.03em] tabular-nums ' +
                  (totalDuePaise > 0 ? 'text-[#AD5528]' : 'text-[#0F172A]')
                }
              >
                {balanceCards.length > 0 ? money.format(totalDuePaise / 100) : '—'}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EEF1F6]">
                {balanceCards.length > 0 && (
                  <span
                    className={
                      'block h-full rounded-full ' +
                      (totalDuePaise === 0 ? 'bg-[#15803D]' : 'bg-[#0A2A66]')
                    }
                    style={{ width: `${paidRatio}%` }}
                  />
                )}
              </div>
              <p className="text-[12px] text-[#64748B] tabular-nums">
                {balanceCards.length === 0
                  ? 'Shown once agreement is signed'
                  : totalDuePaise > 0
                    ? `${money.format(totalPaidPaise / 100)} paid of ${money.format(totalAgreedPaise / 100)}`
                    : totalAgreedPaise === 0
                      ? '₹0 testing plan · settled'
                      : 'All settled'}
              </p>
            </div>
          </div>

          {/* Card 3 — Overall Progress */}
          <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-5">
            <div className="min-w-0 space-y-2">
              <span className="block text-[12.5px] font-medium text-[#64748B]">Overall progress</span>
              <div className="text-[28px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[#0F172A]">
                {overallProgressPct}%
              </div>
              <p className="text-[12px] text-[#64748B]">
                {totalPendingActions > 0
                  ? `${totalPendingActions} action needed`
                  : activeWorkspaces > 0
                    ? 'On track with editorial team'
                    : 'Follow steps below'}
              </p>
            </div>
            <ProgressRing
              percent={overallProgressPct}
              size={54}
              tone={overallProgressPct === 100 ? 'green' : 'navy'}
            />
          </div>
        </div>
      )}

      {visibleCards.map((entry) => {
        const testCheckout = entry.verifiedExecution && entry.request && entry.agreementId === entry.request.agreementId
          ? entry.balance?.testCheckout : undefined;
        const royalty = entry.workspaceActivated && entry.project && workspace && !showDetailedWorkspace
          ? bookRoyaltySummary(workspace.royalties, workspace.authorId, entry.project.id)
          : null;
        const projectActions = entry.project
          ? (workspace?.actionRequired ?? []).filter((a) => a.projectId === entry.project!.id)
          : [];
        const showPlanSubtitle =
          entry.planName && normalize(entry.heading) !== normalize(entry.planName);

        const projectStageLabel = entry.project?.stage
          ? entry.project.stage
              .replace(/[_-]+/g, ' ')
              .replace(/\b\w/g, (char) => char.toUpperCase())
          : null;

        const stageSummary = entry.workspaceActivated ? deriveProjectStageSummary({ project: entry.project, workspaceActions: projectActions, outstandingPaise: entry.balance?.outstandingPaise }) : null;
        const progress = authorMilestoneProgress(entry.workspaceActivated ? entry.project?.milestones : undefined);
        const {rows: milestones, completed} = progress;
        const milestonePct = milestones.length > 0 ? Math.round((completed / milestones.length) * 100) : 0;
        const matchedBook=entry.project?.bookId?coverCatalogue?.books.find(book=>book.id===entry.project?.bookId):undefined;
        const cover=matchedBook?.cover||'';
        const coverSrc=authorImage(cover);

        const hasBalancedAmounts =
          entry.balance?.paidPaise != null && entry.balance.outstandingPaise != null;
        const cardPaidRatio =
          hasBalancedAmounts && entry.balance && entry.balance.agreedTotalPaise > 0
            ? Math.min(100, Math.round(((entry.balance.paidPaise ?? 0) / entry.balance.agreedTotalPaise) * 100))
            : hasBalancedAmounts
              ? 100
              : 0;

        const statusBadge = entry.isInternalTestRecord
          ? { label: '₹0 Test', className: 'bg-[#F1F5F9] text-[#475569]', dot: 'bg-[#64748B]' }
          : projectActions.length > 0 || stageSummary?.actionRequired
            ? { label: 'Action needed', className: 'bg-[#FFF4EC] text-[#AD5528]', dot: 'bg-[#CE6C2F]' }
            : entry.portalForJourney
              ? { label: 'Active', className: 'bg-[#ECFDF5] text-[#15803D]', dot: 'bg-[#15803D]' }
              : entry.signReady
                ? { label: 'Ready to sign', className: 'bg-[#FFF4EC] text-[#AD5528]', dot: 'bg-[#CE6C2F]' }
                : { label: 'In review', className: 'bg-[#EEF3FB] text-[#0A2A66]', dot: 'bg-[#0A2A66]' };

        return (
          <section
            key={entry.key}
            className="rounded-2xl border border-[#E5E9F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-[#CBD5E1] sm:p-6"
            aria-label={cards.length > 1 ? `Publishing status for ${entry.heading}` : 'Publishing status'}
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 flex-1 items-start gap-4">
                {entry.workspaceActivated ? (
                  <span className="ua-book-placeholder relative overflow-hidden" aria-label={coverSrc?undefined:"Book cover not available"}>
                    <BookOpen size={24} strokeWidth={1.5} aria-hidden="true" />
                    {coverSrc && (
                      <img
                        key={coverSrc}
                        src={coverSrc}
                        alt={entry.bookTitle + " cover"}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 h-full w-full bg-white object-contain"
                        onError={e => { e.currentTarget.hidden = true; }}
                      />
                    )}
                  </span>
                ) : (
                  <span className="grid size-12 shrink-0 place-items-center rounded-[14px] border border-[#E5E9F0] bg-[#F8FAFC]">
                    {entry.plan ? (
                      <PlanPackageIcon planId={entry.plan.id} size={30} />
                    ) : (
                      <BookOpen size={20} strokeWidth={1.7} className="text-[#0A2A66]" aria-hidden="true" />
                    )}
                  </span>
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12px] font-medium text-[#64748B]">
                      {entry.portalForJourney ? 'Your book' : 'Publishing request'}
                    </span>
                    <span className={'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ' + statusBadge.className}>
                      <span className={'size-1.5 rounded-full ' + statusBadge.dot} aria-hidden="true" />
                      {statusBadge.label}
                    </span>
                  </div>
                  <h3 className="text-[18px] font-semibold leading-snug tracking-[-0.02em] text-[#0F172A] break-words sm:text-[19px]">
                    {entry.heading}
                  </h3>
                  <p className="text-[13px] text-[#64748B]">
                    {showPlanSubtitle ? `${entry.planName} Plan` : null}
                    {showPlanSubtitle && entry.plan?.comparison.format ? ' · ' : null}
                    {entry.plan?.comparison.format}
                    {projectStageLabel ? `${showPlanSubtitle || entry.plan?.comparison.format ? ' · ' : ''}${projectStageLabel}` : null}
                  </p>
                  {stageSummary?.actionRequired && (
                    <p className="pt-0.5 text-[13px] font-medium text-[#AD5528]">
                      Next step · {stageSummary.nextActionLabel}
                    </p>
                  )}
                </div>
              </div>

              {hasBalancedAmounts && entry.balance ? (
                <div className="w-full shrink-0 space-y-1.5 rounded-xl border border-[#EEF1F6] bg-[#F8FAFC] px-3.5 py-2.5 sm:w-[196px] sm:text-right">
                  <div
                    className={
                      'text-[16px] font-semibold leading-tight tabular-nums ' +
                      ((entry.balance.outstandingPaise ?? 0) > 0 ? 'text-[#AD5528]' : 'text-[#15803D]')
                    }
                  >
                    {(entry.balance.outstandingPaise ?? 0) > 0
                      ? `${money.format((entry.balance.outstandingPaise ?? 0) / 100)} due`
                      : 'Settled'}
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                    <span
                      className={
                        'block h-full rounded-full ' +
                        ((entry.balance.outstandingPaise ?? 0) === 0 ? 'bg-[#15803D]' : 'bg-[#0A2A66]')
                      }
                      style={{ width: `${cardPaidRatio}%` }}
                    />
                  </div>
                  <p className="text-[11.5px] text-[#64748B] tabular-nums">
                    {entry.balance.agreedTotalPaise === 0
                      ? '₹0 Testing Plan'
                      : `Paid ${money.format((entry.balance.paidPaise ?? 0) / 100)} / ${money.format(entry.balance.agreedTotalPaise / 100)}`}
                  </p>
                </div>
              ) : (entry.balance || entry.cart || entry.confirmed || entry.selectedPrice !== undefined) ? (
                <div className="shrink-0 sm:text-right text-[12px] text-[#64748B] tabular-nums">
                  <strong className="block text-[18px] font-semibold tracking-[-0.02em] text-[#0F172A]">
                    {money.format(
                      entry.balance
                        ? entry.balance.agreedTotalPaise / 100
                        : entry.confirmed?.totalAmount ?? entry.cart?.total ?? entry.selectedPrice ?? 0,
                    )}
                  </strong>
                  {entry.balance
                    ? 'Agreed total'
                    : entry.confirmed || entry.cart
                      ? 'Includes GST'
                      : `Plus ${PUBLISHING_PLAN_GST_RATE}% GST`}
                </div>
              ) : null}
            </div>

            {milestones.length > 0 && (
              <div className="mt-4 space-y-2 border-t border-[#F1F5F9] pt-4">
                <div className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="font-medium text-[#475569]">Production progress</span>
                  <span className="font-semibold tabular-nums text-[#0F172A]">
                    {completed} of {milestones.length} · {milestonePct}%
                  </span>
                </div>
                <div className="flex gap-1.5" role="img" aria-label={`${completed} of ${milestones.length} milestones complete`}>
                  {milestones.map(m => (
                    <span
                      key={m.id}
                      title={m.title + ' · ' + m.label}
                      className={'h-1.5 min-w-0 flex-1 rounded-full ' + (m.done ? 'bg-[#0A2A66]' : m.review ? 'bg-[#CE6C2F]' : 'bg-[#E5E9F0]')}
                    />
                  ))}
                </div>
                <details className="text-[13px] text-[#64748B]">
                  <summary className="inline-flex cursor-pointer list-none items-center gap-1 py-1 font-medium text-[#0A2A66] [&::-webkit-details-marker]:hidden">
                    <span>Milestone details</span>
                    <ChevronDown size={14} aria-hidden="true" />
                  </summary>
                  <ol className="mt-1 divide-y divide-[#EEF1F6]">
                    {milestones.map(row => (
                      <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2">
                        <span className="text-[#334155]">{row.title}</span>
                        <span className={row.review ? 'font-semibold text-[#AD5528]' : ''}>{row.label}</span>
                      </li>
                    ))}
                  </ol>
                </details>
              </div>
            )}

            {entry.plan && !entry.workspaceActivated && (
              <details className="my-4 rounded-xl border border-[#EEF1F6] bg-[#F8FAFC] px-4 py-2.5">
                <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between text-[13px] font-medium text-[#0F172A] [&::-webkit-details-marker]:hidden">
                  Plan inclusions <ChevronDown size={15} aria-hidden="true" className="text-[#64748B]" />
                </summary>
                <ul className="mt-2 grid gap-1.5 pb-1 text-[13px] text-[#53647C] sm:grid-cols-2">
                  {entry.plan.features.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
              </details>
            )}

            {!entry.workspaceActivated && (
              <div className="relative my-5">
                <span aria-hidden="true" className="pointer-events-none absolute inset-x-[10%] top-[15px] h-[1.5px] bg-[#E5E9F0]" />
                <ol className="relative grid grid-cols-5 gap-1.5 text-center text-[11.5px] font-medium" aria-label="Publishing progress">
                  {steps.map(({ label, Icon }, index) => (
                    <li
                      key={label}
                      aria-current={index === entry.stage ? 'step' : undefined}
                      className={index === entry.stage ? 'text-[#0A2A66] font-semibold' : index < entry.stage ? 'text-[#15803D]' : 'text-[#64748B]'}
                    >
                      <span
                        className={
                          'mx-auto mb-1.5 grid size-[30px] place-items-center rounded-full border bg-white ' +
                          (index < entry.stage
                            ? 'border-[#15803D]/30 bg-[#ECFDF5] text-[#15803D]'
                            : index === entry.stage
                              ? 'border-[#0A2A66] bg-[#0A2A66] text-white ring-4 ring-[#0A2A66]/12'
                              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]')
                        }
                      >
                        {index < entry.stage ? <Check size={14} strokeWidth={2.2} aria-label="Complete" /> : <Icon size={14} strokeWidth={1.75} aria-hidden="true" />}
                      </span>
                      <span className="block truncate">{index === 4 && entry.isSettled ? 'Activation' : label}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {entry.request && !entry.workspaceActivated && (
              <div className="mb-4">
                <AgreementMilestones progress={entry.request.progress} status={entry.request.status} />
                {entry.request.returnedNote && apiOrigin && (
                  <ReturnedRequestNoticeAndResubmit
                    user={user}
                    target={{ apiUrl: apiOrigin }}
                    request={entry.request}
                    onResubmitted={() => setRefreshNonce((n) => n + 1)}
                  />
                )}
              </div>
            )}

            {royalty && (
              <section aria-label="Published royalty statements" className="mt-4 rounded-xl border border-[#EEF1F6] bg-[#F8FAFC] px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-[13px] font-semibold text-[#0F172A]">Royalties for this book</h4>
                  <a className="inline-flex min-h-9 items-center text-[13px] font-medium text-[#0A2A66] underline underline-offset-4"
                    href={publishingSectionHref(portalUrl, 'royalties')}>All statements</a>
                </div>
                <dl className="mt-1.5 grid grid-cols-1 gap-3 text-[13px] tabular-nums text-[#64748B] sm:grid-cols-3">
                  <div><dt>Copies sold</dt><dd className="font-semibold text-[#0F172A]">{royalty.units.toLocaleString('en-IN')}</dd></div>
                  <div><dt>Paid to you</dt><dd className="font-semibold text-[#0F172A]">{money.format(royalty.paid / 100)}</dd></div>
                  <div><dt>Awaiting payout</dt><dd className="font-semibold text-[#0F172A]">{money.format(royalty.pending / 100)}</dd></div>
                </dl>
              </section>
            )}

            <div className="mt-4 flex flex-col gap-3 border-t border-[#F1F5F9] pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="space-y-1 text-[13px] text-[#64748B]" role="status">
                <p className="font-medium text-[#0F172A]">
                  {entry.portalForJourney
                    ? progress.summary || projectStageLabel || 'Publishing workspace active'
                    : entry.isSettled
                      ? 'Payment confirmed · Account activation pending'
                      : entry.statusText}
                </p>
                {projectActions.length > 0 && (
                  <p className="text-xs font-medium text-[#AD5528]">
                    {projectActions.length === 1
                      ? '1 pending author action requires your review'
                      : `${projectActions.length} pending author actions require your review`}
                  </p>
                )}
                {entry.balance?.status === 'reconciliation_required' ? (
                  <p>We’re checking your payment. Please wait before paying again.</p>
                ) : !hasBalancedAmounts && entry.confirmed ? (
                  <p className="text-xs tabular-nums">{money.format(entry.confirmed.totalAmount)} confirmed</p>
                ) : !hasBalancedAmounts && entry.cart && entry.verifiedExecution ? (
                  <p className="text-xs tabular-nums">{money.format(entry.cart.total)} payable at checkout</p>
                ) : null}
                {entry.verifiedExecution && !unavailable && entry.balance?.hostedPayment && (
                  entry.balance.hostedPayment.pending
                    ? <p role="status">Payment awaiting confirmation. Please do not pay again.</p>
                    : entry.balance.hostedPayment.url && <div className="space-y-2">
                        <a className={actionClass} href={entry.balance.hostedPayment.url} target="_blank" rel="noopener noreferrer">Pay with Razorpay</a>
                        <p className="text-xs">Already paid? Wait for the publishing team to confirm your payment.</p>
                      </div>
                )}
                {entry.verifiedExecution && entry.balance?.razorpayTestBalance && (
                  <div className="space-y-1 rounded-xl border border-[#E5E9F0] bg-[#F8FAFC] p-3 text-xs tabular-nums">
                    <strong>Razorpay test invoice · {entry.balance.razorpayTestBalance.status === 'paid' ? 'Paid' :
                      entry.balance.razorpayTestBalance.status === 'partially_paid' ? 'Partially paid' : 'Issued'}</strong>
                    <p>Simulated payment {money.format(entry.balance.razorpayTestBalance.paidPaise / 100)} · Test balance {money.format(entry.balance.razorpayTestBalance.outstandingPaise / 100)}</p>
                    {testCheckout?.action==='refresh' && entry.balance.razorpayTestBalance.status==='paid' && (
                      <p role="status">Waiting for Razorpay confirmation. Refresh the status in a moment. No further payment is needed.</p>
                    )}
                    <p>Simulated payments do not change your commercial balance.</p>
                    {entry.balance.razorpayTestBalance.checkoutUrl && (
                      <a className={actionClass} href={entry.balance.razorpayTestBalance.checkoutUrl} target="_blank" rel="noopener noreferrer">Open Razorpay test checkout</a>
                    )}
                  </div>
                )}
                {testCheckout && !entry.portalForJourney && (
                  testCheckout.action==='review' ? <p>Invoice creation is pending review. Contact the staging administrator.</p> :
                  testCheckout.action==='active' ? <p>Test workspace activated. Refresh your account to open it.</p> :
                  <button type="button" className={actionClass} disabled={Boolean(settlingTestId)}
                    onClick={()=>void handleTestInvoice(entry.agreementId!,testCheckout)}>
                    {settlingTestId===entry.agreementId ? 'Checking…' : testCheckout.action==='create'
                      ? 'Create Razorpay test invoice' : testCheckout.action==='activate' ? 'Activate test workspace' : 'Refresh test payment'}
                  </button>
                )}
                {entry.balance?.nextDue && <p className="text-xs tabular-nums">
                  Next instalment · {money.format(entry.balance.nextDue.amountPaise / 100)} due {entry.balance.nextDue.date}
                </p>}
                {entry.verifiedExecution &&
                  !entry.balance &&
                  !entry.confirmed &&
                  !entry.portalForJourney && (
                    <p className="text-xs">Payment details become available once agreement and payment terms are confirmed.</p>
                  )}
                {entry.isInternalTestRecord && !testCheckout && (
                  <p className="text-xs text-[#64748B]">
                    {entry.project?.plan?.source === 'razorpay_test' ? 'Razorpay test workspace · excluded from billing' :
                      '₹0 · No payment or GST invoice. Excluded from commercial billing.'}
                  </p>
                )}
                {settlementError && settlingTestId === null && (entry.canSettleZeroDueTest || testCheckout) && (
                  <p role="alert" className="text-xs font-medium text-[#B42318]">
                    {settlementError}
                  </p>
                )}
                {unavailable && <p className="text-xs">Some publishing records could not be refreshed.</p>}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {entry.workspaceActivated && entry.verifiedExecution && entry.agreementId &&
                  entry.balance?.status === 'outstanding' && (entry.balance.outstandingPaise ?? 0) > 0 && !showDetailedWorkspace && (
                  <a className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white px-3.5 text-[13px] font-medium text-[#0A2A66] transition-colors hover:bg-[#F8FAFC]"
                    href={publishingSectionHref(portalUrl, 'payments', undefined, entry.agreementId)}>
                    View payment details
                  </a>
                )}
                {entry.workspaceActivated && entry.project && !showDetailedWorkspace && (
                  <a className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white px-3.5 text-[13px] font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
                    href={bookRecordsHref(entry.project.id, 'files')}>
                    Manuscript
                  </a>
                )}
                {progress.review && entry.project && !showDetailedWorkspace ? (
                  <a className={actionClass} href={bookRecordsHref(entry.project.id,'proofs')}>Review final proof</a>
                ) : entry.portalForJourney ? (
                  <a
                    className={actionClass + ' shrink-0 whitespace-nowrap'}
                    href={
                      entry.project
                        ? publishingSectionHref(portalUrl, 'projects', entry.project.id)
                        : publishingSectionHref(portalUrl, 'projects')
                    }
                  >
                    Open book
                  </a>
                ) : entry.canSettleZeroDueTest && entry.agreementId ? (
                  <button
                    type="button"
                    disabled={settlingTestId === entry.agreementId}
                    onClick={() => void handleZeroDueTestSettlement(entry.agreementId!)}
                    className={actionClass + ' shrink-0 gap-2 whitespace-nowrap disabled:opacity-50'}
                  >
                    {settlingTestId === entry.agreementId ? <AstralinkBusyIcon /> : null}
                    Activate workspace · ₹0
                  </button>
                ) : entry.request ? (
                  <a className={actionClass + ' shrink-0 whitespace-nowrap'} href={publishingSectionHref(portalUrl, entry.verifiedExecution ? 'payments' : 'agreements', undefined, entry.request.agreementId)}>
                    {entry.signReady
                      ? 'Review & sign agreement'
                      : entry.verifiedExecution
                        ? 'View payment details'
                        : 'View agreement request'}
                  </a>
                ) : entry.canResume && !entry.isSettled && entry.plan ? (
                  <button
                    type="button"
                    className={actionClass + ' shrink-0 whitespace-nowrap'}
                    onClick={() => continuePublishing(entry.plan!.id)}
                  >
                    {entry.stage === 0
                      ? 'Request agreement'
                      : entry.stage === 2
                        ? 'Review & sign agreement'
                        : 'Continue publishing request'}
                  </button>
                ) : null}
              </div>
            </div>

            {/* Expandable Unified Author Project Workspace (only after verified execution + authorized entitlement) */}
            {showDetailedWorkspace && entry.workspaceActivated && (
              <AuthorProjectWorkspace
                user={user}
                apiOrigin={apiOrigin}
                portalUrl={portalUrl}
                bookTitle={entry.bookTitle}
                plan={entry.plan}
                planName={entry.planName}
                agreementId={entry.agreementId}
                project={entry.project}
                agreement={entry.workspaceAgreement}
                royalties={workspace?.royalties ?? []}
                workspaceActions={projectActions}
                balance={entry.balance}
                isInternalTestRecord={entry.isInternalTestRecord}
                key={JSON.stringify([user.uid,entry.key,entry.project?.id,entry.agreementId,recordsTarget?.section])}
                defaultExpanded={Boolean(recordsTarget)}
                initialSection={recordsTarget?.section??'progress'}
                onRefreshWorkspace={() => setRefreshNonce((n) => n + 1)}
              />
            )}

            {entitlement && !entry.portalForJourney && <div className="mt-4">{portalAction}</div>}
          </section>
        );
      })}
    </div>
  );
}
