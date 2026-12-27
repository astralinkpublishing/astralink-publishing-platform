import { ArrowRight, Check, CheckCircle2, Clock } from 'lucide-react';
import { AstralIcon } from '@/components/icons';
import { Button, SegmentedProgress } from '@/design-system';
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
import PortalBookCover from './PortalBookCover';

type TimeOfDay = 'morning' | 'afternoon' | 'evening';

function resolveTimeOfDay(hour: number): TimeOfDay {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  return 'evening';
}

function GreetingTimeEmblem({ period }: { period: TimeOfDay }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className="size-8 shrink-0 sm:size-10"
      aria-hidden="true"
      focusable="false"
    >
      {period === 'morning' ? (
        <>
          <circle cx="24" cy="29" r="10.5" fill="#E99E65" opacity="0.22" />
          <path d="M13 30a11 11 0 0 1 22 0Z" fill="#CE6C2F" />
          <path d="M16 30a8 8 0 0 1 16 0Z" fill="#E99E65" />
          {[-60, -30, 0, 30, 60].map((angle) => (
            <path
              key={angle}
              d="M24 10.5v4.2"
              transform={`rotate(${angle} 24 30)`}
              stroke="#CE6C2F"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
          ))}
          <path
            d="M7 33.5h34"
            stroke="#0A2A66"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M14 38.5h20"
            stroke="#53647C"
            strokeWidth="1.8"
            strokeLinecap="round"
            opacity="0.7"
          />
        </>
      ) : period === 'afternoon' ? (
        <>
          <circle cx="24" cy="24" r="14" fill="#E99E65" opacity="0.18" />
          <circle cx="24" cy="24" r="9.5" fill="#CE6C2F" />
          <circle cx="24" cy="24" r="6" fill="#E99E65" />
          {Array.from({ length: 8 }, (_, idx) => (
            <path
              key={idx}
              d="M24 6.5v4"
              transform={`rotate(${idx * 45} 24 24)`}
              stroke="#0A2A66"
              strokeWidth="2"
              strokeLinecap="round"
            />
          ))}
        </>
      ) : (
        <>
          <circle cx="23" cy="25" r="15" fill="#0A2A66" opacity="0.08" />
          <path
            d="M27.5 8.5a15.5 15.5 0 1 0 12.2 25.1A14.2 14.2 0 0 1 27.5 8.5Z"
            fill="#0A2A66"
          />
          <path
            d="m36.5 9.5 1.3 3.7 3.7 1.3-3.7 1.3-1.3 3.7-1.3-3.7-3.7-1.3 3.7-1.3Z"
            fill="#CE6C2F"
          />
          <circle cx="39.5" cy="22.5" r="1.6" fill="#E99E65" />
        </>
      )}
    </svg>
  );
}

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
}: PortalDashboardHomeProps) {
  const period = resolveTimeOfDay(hour);

  const totalOutstandingPaise = authorFinanceRecords.reduce(
    (sum, record) => sum + Math.max(0, record.outstandingPaise),
    0,
  );
  const hasOverdueBalance = authorFinanceRecords.some((record) => record.status === 'overdue');
  const verifiedRoyaltyTotalPaise = paidRoyaltyPaise + pendingRoyaltyPaise;

  const hasRoyaltyRecords = paidRoyaltyPaise !== 0 || pendingRoyaltyPaise !== 0 ||
    documentsList.some(item => item.kind === 'royalty_statement');

  const triggerAction = (action: AdaptiveHomeAction) => {
    if (action.targetNav === 'books' && action.targetProjectId) {
      onOpenBookWorkspace(action.targetProjectId, action.targetBookSection ?? 'progress');
    } else {
      onNavigate(action.targetNav);
    }
  };

  const isQuietDefaultHome =
    homeModel.primaryAction.id === 'default-home' && eligibility.state !== 'registered_user';

  return (
    <div
      className="mx-auto w-full max-w-[1000px] space-y-6 sm:space-y-8"
      data-testid="portal-home-view"
    >
      <header className="pt-1">
        <h1
          data-testid="portal-greeting"
          className="flex items-center gap-3 text-[22px] font-semibold tracking-[-0.025em] leading-[1.2] text-[var(--astral-navy)] md:text-[28px]"
        >
          <GreetingTimeEmblem period={period} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{greeting}</span>
        </h1>
      </header>

      {/* 2. Next Required Action — Single Prominent Focal Anchor */}
      {isQuietDefaultHome ? (
        <div
          role="status"
          className="flex items-center gap-2 text-[14px] text-[var(--astral-slate)]"
        >
          <CheckCircle2 className="size-4 text-[var(--ds-success-text)]" aria-hidden="true" />
          <span>No action required right now</span>
        </div>
      ) : (
        <section
          aria-label="Next required action"
          className="relative overflow-hidden rounded-2xl border border-[#CFDDF0] bg-white p-4 sm:p-6"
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

      {/* 3. My Books — Book-Centric Presentation */}
      {eligibility.state === 'activated_author' && directory.length > 0 && (
        <section aria-label="Your books" className="space-y-4">
          <div className="flex items-baseline justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--astral-navy)] sm:text-[20px]">
                My Books
              </h2>
              <span className="text-[13px] font-medium tabular-nums text-[var(--astral-slate)]">
                {directory.length} {directory.length === 1 ? 'book' : 'books'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('books')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-2 text-[14px] font-medium text-[var(--astral-navy)] transition-colors hover:text-[var(--astral-copper-shadow)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--astral-navy)]"
            >
              <span>View all</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div
            className={cn(
              'grid grid-cols-1 gap-5 sm:gap-6',
              directory.length > 1 && 'lg:grid-cols-2',
            )}
          >
            {directory.slice(0, 4).map((card) => {
              const viewListings = card.published && !card.pendingActionSection && card.liveStoreCount > 0;
              const targetSection = card.pendingActionSection ?? (viewListings ? 'links' : 'progress');
              return (
                <article
                  key={card.projectId}
                  className="group flex flex-col justify-between rounded-2xl border border-[var(--astral-ice)] bg-white p-5 shadow-[0_4px_18px_-12px_rgba(10,42,102,0.08)] transition-[transform,border-color,box-shadow] duration-200 ease-[var(--ease-standard)] hover:-translate-y-0.5 hover:border-[#C5D6EC] hover:shadow-[0_14px_30px_-16px_rgba(10,42,102,0.14)] sm:p-6"
                >
                  <div className="space-y-4">
                    {/* Book Cover + Identity */}
                    <div className="flex items-start gap-4 sm:gap-5">
                      <button
                        type="button"
                        onClick={() => onOpenBookWorkspace(card.projectId, targetSection)}
                        aria-label={`Open ${card.title}`}
                        className="shrink-0 rounded-[12px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--astral-navy)] focus-visible:ring-offset-2"
                      >
                        <PortalBookCover
                          title={card.title}
                          authorName={card.authorName}
                          coverUrl={card.coverUrl}
                          size="md"
                          className="transition-transform duration-200 ease-[var(--ease-standard)] group-hover:scale-[1.02]"
                        />
                      </button>

                      <div className="min-w-0 flex-1 space-y-2 pt-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] font-medium text-[var(--astral-slate)]">
                          {card.planName && <><span>{card.planName} Plan</span><span aria-hidden="true">·</span></>}
                          <span
                            className={cn(
                              card.published
                                ? 'text-[var(--ds-success-text)]'
                                : 'text-[var(--astral-navy)]',
                            )}
                          >
                            {card.published ? 'Published' : card.currentStageLabel}
                          </span>
                        </div>

                        <h3 className="text-[19px] font-semibold tracking-[-0.02em] leading-snug text-[var(--astral-navy)] sm:text-[20px]">
                          <button
                            type="button"
                            onClick={() => onOpenBookWorkspace(card.projectId, targetSection)}
                            className="max-w-full text-left [overflow-wrap:anywhere] transition-colors hover:text-[var(--astral-copper-shadow)] focus-visible:outline-none focus-visible:underline"
                          >
                            {card.title}
                          </button>
                        </h3>

                        {card.pendingActionLabel ? (
                          <div className="inline-flex items-center gap-1.5 pt-0.5 text-[13px] font-semibold text-[var(--astral-copper-shadow)]">
                            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                            <span>{card.pendingActionLabel}</span>
                          </div>
                        ) : card.published ? (
                          <p className="text-[13px] text-[var(--astral-slate)]">
                            {card.liveStoreCount > 0
                              ? `${card.liveStoreCount} live store link${card.liveStoreCount === 1 ? '' : 's'}`
                              : 'Publication complete'}
                          </p>
                        ) : (
                          <p className="text-[13px] text-[var(--astral-slate)]">
                            In production with editorial team
                          </p>
                        )}
                      </div>
                    </div>

                    {card.totalStages > 0 && (
                      <div className="border-t border-[var(--astral-ice)]/75 pt-4">
                        <SegmentedProgress
                          stages={card.stages}
                          ariaLabel={`${card.title} publishing progress`}
                          currentStageLabel={card.currentStageLabel}
                          completionLabel="Published"
                          showCheckmarks={false}
                        />
                      </div>
                    )}
                  </div>

                  {/* Restrained Footer Action */}
                  <div className="mt-3 flex items-center justify-end">
                    <Button
                      variant={card.pendingActionLabel ? 'secondary' : 'ghost'}
                      size="sm"
                      className={cn(
                        'min-h-[44px] rounded-[10px] px-4 text-[13.5px]',
                        !card.pendingActionLabel && 'text-[var(--astral-navy)]',
                      )}
                      trailingIcon={<ArrowRight className="size-3.5" />}
                      onClick={() => onOpenBookWorkspace(card.projectId, targetSection)}
                    >
                      {card.pendingActionCta ?? (viewListings ? 'View listings' : card.totalStages ? 'View progress' : 'Open book')}
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Account Summary — Compact, Visually Balanced 3-Column Strip */}
      {eligibility.state === 'activated_author' && (
        <section aria-label="Account summary" className="space-y-3.5">
          <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--astral-navy)] sm:text-[18px]">
            Account summary
          </h2>
          <div className="grid grid-cols-1 divide-y divide-[var(--astral-ice)] overflow-hidden rounded-2xl border border-[var(--astral-ice)] bg-white shadow-[0_2px_12px_-6px_rgba(10,42,102,0.06)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <button
              type="button"
              onClick={() => onNavigate('payments')}
              className="group flex min-w-0 flex-col justify-between gap-3 [overflow-wrap:anywhere] px-5 py-5 text-left transition-colors duration-150 hover:bg-[var(--astral-ice-tint)]/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--astral-navy)] sm:px-6"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-[var(--astral-slate)]">
                  Outstanding payments
                </span>
                <AstralIcon name="transparent-pricing" size={22} decorative />
              </div>
              <div>
                <div
                  className={cn(
                    'text-[22px] font-semibold tracking-[-0.02em] tabular-nums sm:text-[24px]',
                    totalOutstandingPaise > 0 && hasOverdueBalance
                      ? 'text-[var(--astral-copper-shadow)]'
                      : 'text-[var(--astral-navy)]',
                  )}
                >
                  {authorFinanceRecords.length ? formatInrPaise(totalOutstandingPaise) : '—'}
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[12.5px] tabular-nums text-[var(--astral-slate)]">
                  <span>
                    {pendingPaymentsCount > 0
                      ? `${pendingPaymentsCount} schedule${pendingPaymentsCount === 1 ? '' : 's'} pending`
                      : authorFinanceRecords.length > 0
                        ? 'All settled'
                        : 'View schedule'}
                  </span>
                  <ArrowRight
                    className="size-3.5 text-[var(--astral-slate)] opacity-60 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--astral-navy)] group-hover:opacity-100"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('royalties')}
              className="group flex min-w-0 flex-col justify-between gap-3 [overflow-wrap:anywhere] px-5 py-5 text-left transition-colors duration-150 hover:bg-[var(--astral-ice-tint)]/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--astral-navy)] sm:px-6"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-[var(--astral-slate)]">
                  Verified royalty earnings
                </span>
                <AstralIcon name="royalty-tracking" size={22} decorative />
              </div>
              <div>
                <div className="text-[22px] font-semibold tracking-[-0.02em] tabular-nums text-[var(--astral-navy)] sm:text-[24px]">
                  {hasRoyaltyRecords ? money(verifiedRoyaltyTotalPaise) : '—'}
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[12.5px] tabular-nums text-[var(--astral-slate)]">
                  <span>
                    {!hasRoyaltyRecords ? 'No statements yet' : pendingRoyaltyPaise > 0
                      ? `${money(paidRoyaltyPaise)} paid · ${money(pendingRoyaltyPaise)} pending`
                      : `${money(paidRoyaltyPaise)} paid`}
                  </span>
                  <ArrowRight
                    className="size-3.5 text-[var(--astral-slate)] opacity-60 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--astral-navy)] group-hover:opacity-100"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="group flex min-w-0 flex-col justify-between gap-3 [overflow-wrap:anywhere] px-5 py-5 text-left transition-colors duration-150 hover:bg-[var(--astral-ice-tint)]/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--astral-navy)] sm:px-6"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-[var(--astral-slate)]">
                  Available documents
                </span>
                <AstralIcon name="copyright" size={22} decorative />
              </div>
              <div>
                <div className="text-[22px] font-semibold tracking-[-0.02em] tabular-nums text-[var(--astral-navy)] sm:text-[24px]">
                  {documentsList.length}
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[12.5px] text-[var(--astral-slate)]">
                  <span>
                    {documentsList.length === 1
                      ? 'Agreement or record ready'
                      : documentsList.length > 1
                        ? 'Agreements & records ready'
                        : 'No records yet'}
                  </span>
                  <ArrowRight
                    className="size-3.5 text-[var(--astral-slate)] opacity-60 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--astral-navy)] group-hover:opacity-100"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </button>
          </div>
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
