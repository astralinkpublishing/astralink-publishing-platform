import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Moon,
  Plus,
  Sun,
  Sunrise,
  Sunset,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { AstralIcon } from '@/components/icons';
import { Button } from '@/design-system';
import { cn } from '@/lib/utils';
import { money } from '../../../domain/workspace';
import { formatInrPaise } from '../../finance/financeModel';
import type { AuthorPortalFinanceRecord } from '../../finance/financeModel';
import type {
  AccountEligibilitySnapshot,
  ActivationPrerequisiteStep,
  AdaptiveHomeAction,
  AdaptiveHomeModel,
  AuthorDocumentItem,
  BookDirectoryCard,
  BookWorkspaceSectionId,
  PortalNavId,
} from '../authorAccountModel';
import { getHomeActionIconName } from '../authorAccountModel';
import BookShelfGrid, { type BookShelfItem } from './BookShelfGrid';

export interface PortalDashboardHomeProps {
  greeting: string;
  hour: number;
  eligibility: AccountEligibilitySnapshot;
  homeModel: AdaptiveHomeModel;
  activationSteps: ActivationPrerequisiteStep[];
  directory: BookDirectoryCard[];
  authorFinanceRecords: AuthorPortalFinanceRecord[];
  pendingPaymentsCount: number;
  paidRoyaltyPaise: number;
  pendingRoyaltyPaise: number;
  documentsList: AuthorDocumentItem[];
  onNavigate: (
    nextNav: PortalNavId,
    opts?: { projectId?: string | null; section?: BookWorkspaceSectionId },
  ) => void;
  onOpenBookWorkspace: (projectId: string, section?: BookWorkspaceSectionId) => void;
  onStartNewBook?: () => void;
}

export default function PortalDashboardHome({
  greeting,
  hour,
  eligibility,
  homeModel,
  activationSteps,
  directory,
  authorFinanceRecords,
  pendingPaymentsCount,
  paidRoyaltyPaise,
  pendingRoyaltyPaise,
  documentsList,
  onNavigate,
  onOpenBookWorkspace,
  onStartNewBook,
}: PortalDashboardHomeProps) {
  const GreetingIcon =
    hour < 5 || hour >= 21 ? Moon : hour < 12 ? Sunrise : hour < 17 ? Sun : Sunset;
  const todayLabel = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());

  const totalAgreedPaise = authorFinanceRecords.reduce(
    (sum, record) => sum + Math.max(0, record.agreedPaise ?? 0),
    0,
  );
  const totalPaidPaise = authorFinanceRecords.reduce(
    (sum, record) => sum + Math.max(0, record.receivedPaise ?? 0),
    0,
  );
  const totalOutstandingPaise = authorFinanceRecords.reduce(
    (sum, record) => sum + Math.max(0, record.outstandingPaise),
    0,
  );
  const hasOverdueBalance = authorFinanceRecords.some((record) => record.status === 'overdue');
  const paidRatio =
    totalAgreedPaise > 0
      ? Math.min(100, Math.round((totalPaidPaise / totalAgreedPaise) * 100))
      : authorFinanceRecords.length > 0
        ? 100
        : 0;
  const publishedCount = directory.filter((card) => card.published).length;
  const inProgressCount = directory.length - publishedCount;
  const verifiedRoyaltyTotalPaise = paidRoyaltyPaise + pendingRoyaltyPaise;

  const hasRoyaltyRecords =
    paidRoyaltyPaise !== 0 ||
    pendingRoyaltyPaise !== 0 ||
    documentsList.some((item) => item.kind === 'royalty_statement');

  const triggerAction = (action: AdaptiveHomeAction) => {
    if (action.targetNav === 'books' && action.targetProjectId) {
      onOpenBookWorkspace(action.targetProjectId, action.targetBookSection ?? 'progress');
    } else {
      onNavigate(action.targetNav);
    }
  };

  const handleStartNewBook = () => {
    if (onStartNewBook) onStartNewBook();
    else onNavigate('plans');
  };

  const isQuietDefaultHome =
    homeModel.primaryAction.id === 'default-home' && eligibility.state !== 'registered_user';

  return (
    <div
      className="mx-auto w-full max-w-[980px] space-y-6"
      data-testid="portal-home-view"
    >
      <header className="flex flex-wrap items-end justify-between gap-4 pt-1 pb-1">
        <div className="min-w-0 space-y-1.5">
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#64748B]">
            <GreetingIcon className="size-3.5 text-[#CE6C2F]" strokeWidth={1.85} aria-hidden="true" />
            <span>{todayLabel}</span>
          </span>
          <h1
            data-testid="portal-greeting"
            className="min-w-0 text-[24px] font-semibold leading-[1.15] tracking-[-0.03em] text-[#0F172A] [overflow-wrap:anywhere] sm:text-[30px]"
          >
            {greeting}
          </h1>
        </div>
        {eligibility.state === 'activated_author' && (
          <button
            type="button"
            onClick={handleStartNewBook}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-white px-4 text-[13px] font-medium text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-[#CBD5E1] hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
          >
            <Plus className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
            <span>Publish another book</span>
          </button>
        )}
      </header>

      {/* 2. Next Required Action — Single Prominent Focal Anchor */}
      {isQuietDefaultHome ? (
        <div
          role="status"
          className="inline-flex items-center gap-2 rounded-full border border-[#E5E9F0] bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#475569]"
        >
          <CheckCircle2 className="size-4 text-[#15803D]" aria-hidden="true" />
          <span>No action required right now</span>
        </div>
      ) : (
        <section
          aria-label="Next required action"
          className="relative overflow-hidden rounded-2xl border border-[#DCE5F2] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-5"
        >
          <div
            aria-hidden="true"
            className={cn(
              'absolute inset-x-0 top-0 h-[3px]',
              homeModel.primaryAction.tone === 'warning'
                ? 'bg-[var(--astral-copper)]'
                : 'bg-[var(--astral-navy)]',
            )}
          />
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex min-w-0 items-start gap-4 sm:gap-5">
              <div
                className={cn(
                  'hidden size-12 shrink-0 items-center justify-center rounded-xl sm:flex',
                  homeModel.primaryAction.tone === 'warning'
                    ? 'bg-[var(--astral-champagne-tint)]'
                    : 'bg-[var(--astral-plans-wash)]',
                )}
              >
                <AstralIcon
                  name={getHomeActionIconName(homeModel.primaryAction.kind)}
                  size={28}
                  decorative
                />
              </div>
              <div className="min-w-0 space-y-1.5 [overflow-wrap:anywhere]">
                <div
                  className={cn(
                    'text-[12.5px] font-semibold',
                    homeModel.primaryAction.tone === 'warning'
                      ? 'text-[var(--astral-copper-shadow)]'
                      : 'text-[var(--astral-slate)]',
                  )}
                >
                  Next step
                </div>
                <h2 className="text-[19px] font-semibold tracking-[-0.02em] leading-snug text-[var(--astral-navy)] sm:text-[22px]">
                  {homeModel.primaryAction.title}
                </h2>
                {homeModel.primaryAction.detail && (
                  <p className="max-w-[54ch] text-[14.5px] leading-[1.6] text-[var(--astral-slate)] sm:text-[15px]">
                    {homeModel.primaryAction.detail}
                  </p>
                )}
              </div>
            </div>
            <Button
              variant="primary"
              className="min-h-[48px] w-full shrink-0 rounded-[12px] px-6 text-[14.5px] font-semibold md:w-auto"
              trailingIcon={<ArrowRight className="size-4" />}
              onClick={() => triggerAction(homeModel.primaryAction)}
            >
              {homeModel.primaryAction.ctaLabel}
            </Button>
          </div>
        </section>
      )}

      {/* Publishing Applicant Activation Status (server-derived) */}
      {eligibility.state === 'publishing_applicant' && (
        <section aria-label="Account activation progress" className="space-y-3.5">
          <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--astral-navy)] sm:text-[18px]">
            Author account activation
          </h2>
          <ol className="divide-y divide-[var(--astral-ice)] overflow-hidden rounded-2xl border border-[var(--astral-ice)] bg-white">
            {activationSteps.map((step, idx) => (
              <li
                key={step.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6"
              >
                <div className="flex items-start gap-3.5">
                  <span
                    className={cn(
                      'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums',
                      step.done
                        ? 'bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]'
                        : 'bg-[var(--astral-plans-wash)] text-[var(--astral-slate)]',
                    )}
                  >
                    {step.done ? <Check className="size-3.5" aria-hidden="true" /> : idx + 1}
                  </span>
                  <div>
                    <div className="text-[15px] font-semibold text-[var(--astral-midnight)]">
                      {step.label}
                    </div>
                    <div className="text-[13.5px] text-[var(--astral-slate)]">{step.detail}</div>
                  </div>
                </div>
                <span
                  className={cn(
                    'text-[13px] font-medium',
                    step.done ? 'text-[var(--ds-success-text)]' : 'text-[var(--astral-slate)]',
                  )}
                >
                  {step.done ? 'Completed' : 'Pending'}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* 3. Account Summary — 4-Card Graphical Bento Overview */}
      {eligibility.state === 'activated_author' && (
        <section aria-label="Account summary" className="space-y-3">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {/* Book Projects */}
            <button
              type="button"
              onClick={() => onNavigate('books')}
              className="group flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-[#E5E9F0] bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-[#CBD5E1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] sm:p-5 cursor-pointer"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-[#64748B]">Book projects</span>
                <span className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-[#EEF3FB] text-[#0A2A66]">
                  <BookOpen className="size-4" strokeWidth={1.75} aria-hidden="true" />
                </span>
              </div>
              <div className="space-y-2">
                <div className="text-[26px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[#0F172A]">
                  {directory.length}
                </div>
                <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-[#EEF1F6]">
                  {inProgressCount > 0 && (
                    <span
                      className="h-full rounded-full bg-[#0A2A66]"
                      style={{ width: `${(inProgressCount / Math.max(1, directory.length)) * 100}%` }}
                    />
                  )}
                  {publishedCount > 0 && (
                    <span
                      className="h-full rounded-full bg-[#15803D]"
                      style={{ width: `${(publishedCount / Math.max(1, directory.length)) * 100}%` }}
                    />
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 text-[12px] text-[#64748B] tabular-nums">
                  <span>
                    {publishedCount > 0
                      ? `${publishedCount} published · ${inProgressCount} active`
                      : `${inProgressCount} in production`}
                  </span>
                  <ArrowRight className="size-3.5 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:text-[#0A2A66] group-hover:opacity-100" aria-hidden="true" />
                </div>
              </div>
            </button>

            {/* Balance Due */}
            <button
              type="button"
              onClick={() => onNavigate('payments')}
              className="group flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-[#E5E9F0] bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-[#CBD5E1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] sm:p-5 cursor-pointer"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-[#64748B]">Balance due</span>
                <span
                  className={cn(
                    'grid size-[34px] shrink-0 place-items-center rounded-[10px]',
                    totalOutstandingPaise > 0
                      ? 'bg-[#FFF4EC] text-[#AD5528]'
                      : 'bg-[#ECFDF5] text-[#15803D]',
                  )}
                >
                  <Wallet className="size-4" strokeWidth={1.75} aria-hidden="true" />
                </span>
              </div>
              <div className="space-y-2">
                <div
                  className={cn(
                    'text-[26px] font-semibold leading-none tracking-[-0.03em] tabular-nums',
                    totalOutstandingPaise > 0 && hasOverdueBalance
                      ? 'text-[#AD5528]'
                      : totalOutstandingPaise > 0
                        ? 'text-[#AD5528]'
                        : 'text-[#0F172A]',
                  )}
                >
                  {authorFinanceRecords.length ? formatInrPaise(totalOutstandingPaise) : '—'}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EEF1F6]">
                  {authorFinanceRecords.length > 0 && (
                    <span
                      className={cn(
                        'block h-full rounded-full',
                        totalOutstandingPaise === 0 ? 'bg-[#15803D]' : 'bg-[#0A2A66]',
                      )}
                      style={{ width: `${paidRatio}%` }}
                    />
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 text-[12px] text-[#64748B] tabular-nums">
                  <span>
                    {pendingPaymentsCount > 0
                      ? `${pendingPaymentsCount} schedule${pendingPaymentsCount === 1 ? '' : 's'} pending`
                      : authorFinanceRecords.length > 0
                        ? 'All settled'
                        : 'View schedule'}
                  </span>
                  <ArrowRight className="size-3.5 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:text-[#0A2A66] group-hover:opacity-100" aria-hidden="true" />
                </div>
              </div>
            </button>

            {/* Royalties */}
            <button
              type="button"
              onClick={() => onNavigate('royalties')}
              className="group flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-[#E5E9F0] bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-[#CBD5E1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] sm:p-5 cursor-pointer"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-[#64748B]">Royalties</span>
                <span className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-[#ECFDF5] text-[#15803D]">
                  <TrendingUp className="size-4" strokeWidth={1.75} aria-hidden="true" />
                </span>
              </div>
              <div className="space-y-2">
                <div className="text-[26px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[#0F172A]">
                  {hasRoyaltyRecords ? money(verifiedRoyaltyTotalPaise) : '—'}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EEF1F6]">
                  {hasRoyaltyRecords && verifiedRoyaltyTotalPaise > 0 && (
                    <span
                      className="block h-full rounded-full bg-[#15803D]"
                      style={{
                        width: `${Math.min(100, Math.round((paidRoyaltyPaise / verifiedRoyaltyTotalPaise) * 100))}%`,
                      }}
                    />
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 text-[12px] text-[#64748B] tabular-nums">
                  <span className="truncate">
                    {!hasRoyaltyRecords
                      ? 'No statements yet'
                      : pendingRoyaltyPaise > 0
                        ? `${money(paidRoyaltyPaise)} paid · ${money(pendingRoyaltyPaise)} due`
                        : `${money(paidRoyaltyPaise)} paid`}
                  </span>
                  <ArrowRight className="size-3.5 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:text-[#0A2A66] group-hover:opacity-100" aria-hidden="true" />
                </div>
              </div>
            </button>

            {/* Documents */}
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="group flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-[#E5E9F0] bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-[#CBD5E1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] sm:p-5 cursor-pointer"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-[#64748B]">Documents</span>
                <span className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-[#F1F5F9] text-[#475569]">
                  <FileText className="size-4" strokeWidth={1.75} aria-hidden="true" />
                </span>
              </div>
              <div className="space-y-2">
                <div className="text-[26px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[#0F172A]">
                  {documentsList.length}
                </div>
                <div className="flex items-center justify-between gap-1 text-[12px] text-[#64748B]">
                  <span>
                    {documentsList.length > 0
                      ? 'Agreements, receipts & letters'
                      : 'No records yet'}
                  </span>
                  <ArrowRight className="size-3.5 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:text-[#0A2A66] group-hover:opacity-100" aria-hidden="true" />
                </div>
              </div>
            </button>
          </div>
        </section>
      )}

      {/* 4. My Books — Apple Books–Style Visual Bookshelf */}
      {eligibility.state === 'activated_author' && directory.length > 0 && (
        <section aria-label="Your books" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <h2 className="font-serif text-[20px] font-semibold tracking-[-0.015em] text-[#0A2A66]">
                My Books
              </h2>
              <span className="text-[12.5px] font-medium tabular-nums text-[#64748B]">
                {directory.length} {directory.length === 1 ? 'book' : 'books'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('books')}
              className="inline-flex min-h-9 items-center gap-1 rounded-full px-2.5 text-[13px] font-medium text-[#475569] transition-colors hover:text-[#0A2A66] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
            >
              <span>View all</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </button>
          </div>

          <BookShelfGrid
            ariaLabel="Your books"
            onNewBook={handleStartNewBook}
            items={directory.slice(0, 7).map((card): BookShelfItem => {
              const viewListings = card.published && !card.pendingActionSection && card.liveStoreCount > 0;
              const targetSection = card.pendingActionSection ?? (viewListings ? 'links' : 'progress');
              const finance = authorFinanceRecords.find((r) => r.projectId === card.projectId);
              return {
                id: card.projectId,
                title: card.title,
                authorName: card.authorName,
                planLabel: card.planName ? `${card.planName} Plan` : undefined,
                coverUrl: card.coverUrl,
                stepIndex: card.published ? 3 : 1,
                stepLabels: ['Agreement', 'Production', 'Published'],
                statusLabel: card.published
                  ? 'Published'
                  : card.pendingActionLabel || card.currentStageLabel || 'In production',
                statusTone: card.published
                  ? 'done'
                  : card.pendingActionLabel
                    ? 'action'
                    : 'progress',
                badgeLabel: card.published
                  ? 'Live'
                  : card.pendingActionLabel
                    ? 'Review'
                    : undefined,
                dueLabel:
                  finance && finance.outstandingPaise > 0
                    ? `${formatInrPaise(finance.outstandingPaise)} due`
                    : undefined,
                onOpen: () => onOpenBookWorkspace(card.projectId, targetSection),
              };
            })}
          />
        </section>
      )}

      {/* 5. Upcoming Actions — Clean Interactive Task List */}
      {homeModel.secondaryActions.length > 0 && (
        <section aria-label="Upcoming actions" className="space-y-3.5">
          <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--astral-navy)] sm:text-[18px]">
            Upcoming actions
          </h2>
          <div className="divide-y divide-[var(--astral-ice)]/80 overflow-hidden rounded-2xl border border-[var(--astral-ice)] bg-white shadow-[0_2px_12px_-6px_rgba(10,42,102,0.05)]">
            {homeModel.secondaryActions.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => triggerAction(item)}
                className="group flex min-h-[68px] w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors duration-150 hover:bg-[var(--astral-ice-tint)]/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--astral-navy)] sm:px-6"
              >
                <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--astral-plans-wash)]">
                    <AstralIcon
                      name={getHomeActionIconName(item.kind)}
                      size={22}
                      decorative
                    />
                  </div>
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <div className="text-[14.5px] font-semibold leading-snug text-[var(--astral-midnight)] sm:text-[15px]">
                      {item.title}
                    </div>
                    {item.detail && (
                      <div className="mt-0.5 text-[13px] tabular-nums text-[var(--astral-slate)]">
                        {item.detail}
                      </div>
                    )}
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-[13.5px] font-semibold text-[var(--astral-navy)]">
                  <span className="hidden sm:inline">{item.ctaLabel}</span>
                  <ArrowRight
                    className="size-4 text-[var(--astral-slate)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--astral-navy)]"
                    aria-hidden="true"
                  />
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
