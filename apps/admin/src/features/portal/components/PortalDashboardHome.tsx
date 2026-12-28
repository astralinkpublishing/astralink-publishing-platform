import {
  ArrowRight,
  BookOpen,
  Check,
  FileText,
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
  eligibility,
  homeModel,
  activationSteps,
  directory,
  authorFinanceRecords,
  paidRoyaltyPaise,
  pendingRoyaltyPaise,
  documentsList,
  onNavigate,
  onOpenBookWorkspace,
  onStartNewBook,
}: PortalDashboardHomeProps) {
  const totalOutstandingPaise = authorFinanceRecords.reduce(
    (sum, record) => sum + Math.max(0, record.outstandingPaise),
    0,
  );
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
      className="mx-auto w-full max-w-[980px] space-y-5"
      data-testid="portal-home-view"
    >
      <header className="pt-1 pb-1">
        <h1
          data-testid="portal-greeting"
          className="min-w-0 text-[22px] font-semibold leading-[1.2] tracking-[-0.02em] text-[#111827] [overflow-wrap:anywhere]"
        >
          {greeting}
        </h1>
      </header>

      {/* Next Required Action */}
      {!isQuietDefaultHome && (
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

      {/* Account Summary — Compact Hostinger KPI Strip */}
      {eligibility.state === 'activated_author' && (
        <section aria-label="Account summary">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => onNavigate('books')}
              className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3.5 text-left transition-colors hover:border-[#0A2A66]/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
            >
              <div className="min-w-0">
                <span className="block text-[12px] font-medium text-[#6B7280]">Books</span>
                <span className="mt-0.5 block text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-[#111827]">
                  {directory.length}
                </span>
              </div>
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#EEF2FF] text-[#0A2A66]">
                <BookOpen className="size-4" strokeWidth={1.8} aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('payments')}
              className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3.5 text-left transition-colors hover:border-[#0A2A66]/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
            >
              <div className="min-w-0">
                <span className="block text-[12px] font-medium text-[#6B7280]">Balance due</span>
                <span
                  className={cn(
                    'mt-0.5 block truncate text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums',
                    totalOutstandingPaise > 0 ? 'text-[#AD5528]' : 'text-[#111827]',
                  )}
                >
                  {authorFinanceRecords.length ? formatInrPaise(totalOutstandingPaise) : '—'}
                </span>
              </div>
              <span
                className={cn(
                  'grid size-9 shrink-0 place-items-center rounded-lg',
                  totalOutstandingPaise > 0
                    ? 'bg-[#FFF4EC] text-[#AD5528]'
                    : 'bg-[#ECFDF5] text-[#15803D]',
                )}
              >
                <Wallet className="size-4" strokeWidth={1.8} aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('royalties')}
              className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3.5 text-left transition-colors hover:border-[#0A2A66]/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
            >
              <div className="min-w-0">
                <span className="block text-[12px] font-medium text-[#6B7280]">Royalties</span>
                <span className="mt-0.5 block truncate text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-[#111827]">
                  {hasRoyaltyRecords ? money(verifiedRoyaltyTotalPaise) : '—'}
                </span>
              </div>
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#ECFDF5] text-[#15803D]">
                <TrendingUp className="size-4" strokeWidth={1.8} aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3.5 text-left transition-colors hover:border-[#0A2A66]/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
            >
              <div className="min-w-0">
                <span className="block text-[12px] font-medium text-[#6B7280]">Documents</span>
                <span className="mt-0.5 block text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-[#111827]">
                  {documentsList.length}
                </span>
              </div>
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#F3F4F6] text-[#4B5563]">
                <FileText className="size-4" strokeWidth={1.8} aria-hidden="true" />
              </span>
            </button>
          </div>
        </section>
      )}

      {/* My Books — Hostinger Framed Book Card Grid */}
      {eligibility.state === 'activated_author' && directory.length > 0 && (
        <section aria-label="Your books" className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-[#111827]">
                My Books
              </h2>
              <span className="text-[12.5px] font-medium tabular-nums text-[#6B7280]">
                {directory.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('books')}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-[#0A2A66] transition-colors hover:bg-[#EEF2FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] cursor-pointer"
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
                actionLabel: card.pendingActionLabel ? 'Review' : 'Open book',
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
