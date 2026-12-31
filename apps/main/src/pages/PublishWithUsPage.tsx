import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
} from 'lucide-react';
import { AstralinkLoader } from '../components/common/AstralinkLoader';
import PublishWithUsTrustExperience from '../components/publish/PublishWithUsTrustExperience';
import { CanonicalPublishingRequestFlow } from '../components/publish/CanonicalPublishingRequestFlow';
import { canonicalRequestTarget } from '../features/agreements/stagingConfig';
import {
  ENABLE_PUBLIC_ZERO_TEST_PLAN,
  PUBLIC_ZERO_TEST_PLAN_ID,
  type PageId,
} from '../data/publishingData';
import { usePublishingPlans } from '../hooks/usePublishingPlans';
import { useAuth } from '../context/AuthContext';
import {
  ACCOUNT_PUBLISHING_PATH,
  mountedPublishingStart,
  publishingPlanHref,
  publishingSectionHref,
  publishingSignInHref,
} from '../lib/unifiedAccountRoutes';
import {
  buildSafePublishSearchParams,
  normalizeSafePlanId,
  resolvePurchasePlanId,
  type PublishJourneyMode,
} from '../lib/publishOnboarding';

interface PublishWithUsPageProps {
  initialPlanId?: string;
  initialMode?: PublishJourneyMode;
  onNavigate: (page: PageId) => void;
}

type PublishView = 'landing' | 'buy';
type LandingTab = 'online' | 'consult';

const PUBLISH_FAQS = [
  {
    question: 'How much does publishing cost?',
    answer:
      'Packages have transparent pricing on our Publishing Plans page, with GST and inclusions clearly listed. You review the exact amount in your agreement before paying.',
  },
  {
    question: 'Can I publish if my manuscript is incomplete?',
    answer:
      'Yes. A working title or early draft is enough to book a callback or start planning. We only need your final manuscript when production begins.',
  },
  {
    question: 'When do I need to pay?',
    answer:
      'No payment is needed to enquire or submit your request. Payment is requested only after you review and electronically sign your publishing agreement.',
  },
  {
    question: 'Will I retain my copyright?',
    answer:
      'Yes. You retain 100% copyright ownership of your book and receive transparent royalty reporting inside your Author Portal.',
  },
] as const;

function resolveInitialView(
  initialMode: PublishJourneyMode | undefined,
  initialPlanId: string | undefined,
): PublishView {
  if (initialMode === 'buy' && initialPlanId && initialPlanId !== 'unsure') {
    return 'buy';
  }
  return 'landing';
}

function resolveInitialLandingTab(
  initialMode: PublishJourneyMode | undefined,
  initialPlanId: string | undefined,
): LandingTab {
  if (typeof window !== 'undefined') {
    const query = new URLSearchParams(window.location.search);
    if (query.get('mode') === 'enquire') return 'consult';
    if (query.get('plan') && query.get('plan') !== 'unsure' && query.get('mode') !== 'buy') {
      return 'consult';
    }
  }
  if (initialMode !== 'buy' && initialPlanId && initialPlanId !== 'unsure') {
    return 'consult';
  }
  return 'online';
}

export const PublishWithUsPage: React.FC<PublishWithUsPageProps> = ({
  initialPlanId,
  initialMode = 'enquire',
  onNavigate,
}) => {
  const { user, authReady } = useAuth();
  const { plans } = usePublishingPlans();

  const resolveSelectedPlanForMode = (
    rawPlanId: string | undefined,
    targetMode: PublishJourneyMode,
  ): string => {
    const normalizedRaw = rawPlanId?.trim().toLowerCase();
    if (
      ENABLE_PUBLIC_ZERO_TEST_PLAN &&
      targetMode === 'buy' &&
      normalizedRaw === PUBLIC_ZERO_TEST_PLAN_ID
    ) {
      return PUBLIC_ZERO_TEST_PLAN_ID;
    }
    if (
      canonicalRequestTarget &&
      targetMode === 'buy' &&
      normalizedRaw === 'internal_test_v1'
    ) {
      return 'internal_test_v1';
    }
    return targetMode === 'buy'
      ? resolvePurchasePlanId(rawPlanId, plans)
      : normalizeSafePlanId(rawPlanId, plans, true);
  };

  const [view, setView] = useState<PublishView>(() =>
    resolveInitialView(initialMode, initialPlanId),
  );
  const [landingTab, setLandingTab] = useState<LandingTab>(() =>
    resolveInitialLandingTab(initialMode, initialPlanId),
  );
  const [selectedPlanId, setSelectedPlanId] = useState<string>(() =>
    resolveSelectedPlanForMode(
      initialPlanId,
      initialMode === 'buy' && initialPlanId && initialPlanId !== 'unsure' ? 'buy' : 'enquire',
    ),
  );

  useEffect(() => {
    const nextView = resolveInitialView(initialMode, initialPlanId);
    setView(nextView);
    if (nextView === 'landing') {
      setLandingTab(resolveInitialLandingTab(initialMode, initialPlanId));
    }
    if (initialPlanId) {
      setSelectedPlanId(
        resolveSelectedPlanForMode(initialPlanId, nextView === 'buy' ? 'buy' : 'enquire'),
      );
    }
  }, [initialPlanId, initialMode]);

  useEffect(() => {
    if (!plans.length) return;
    if (view === 'landing') {
      setSelectedPlanId((prev) => normalizeSafePlanId(prev, plans, true));
    }
  }, [plans, view]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (view === 'landing') {
      const current = new URLSearchParams(window.location.search);
      if (current.get('mode') === 'enquire' && current.get('plan')) {
        return;
      }
      const cleanUrl = `${window.location.pathname}${window.location.hash}`;
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (cleanUrl !== currentUrl) {
        window.history.replaceState(window.history.state, '', cleanUrl);
      }
      return;
    }
    const query = buildSafePublishSearchParams(selectedPlanId, 'buy');
    const nextUrl = `${window.location.pathname}?${query}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  }, [selectedPlanId, view]);

  const handleContinueApplication = () => {
    const target = publishingSectionHref(ACCOUNT_PUBLISHING_PATH, 'projects');
    if (typeof window !== 'undefined') {
      window.location.assign(
        user ? target : publishingSignInHref(target, window.location.origin),
      );
    }
  };

  const requestedPlan = (
    initialMode === 'buy' && initialPlanId && initialPlanId !== 'unsure'
      ? initialPlanId
      : selectedPlanId
  )
    .trim()
    .toLowerCase();
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const externalStaging = Boolean(
    canonicalRequestTarget && !mountedPublishingStart(canonicalRequestTarget, origin, requestedPlan),
  );
  const portalBuyTarget =
    view === 'buy' && !externalStaging
      ? publishingPlanHref(requestedPlan && requestedPlan !== 'unsure' ? requestedPlan : undefined)
      : null;

  useEffect(() => {
    if (authReady && portalBuyTarget && typeof window !== 'undefined') {
      window.location.replace(
        user ? portalBuyTarget : publishingSignInHref(portalBuyTarget, window.location.origin),
      );
    }
  }, [authReady, portalBuyTarget, user]);

  if (view === 'buy') {
    return (
      <div className="min-h-screen bg-[#F5F8FC] text-[#0A2A66] px-4 pb-20 pt-[88px] sm:px-6 min-[900px]:pt-[104px]">
        <div className="mx-auto max-w-[820px]">
          {externalStaging && canonicalRequestTarget ? (
            <CanonicalPublishingRequestFlow
              target={canonicalRequestTarget}
              initialPlanId={
                initialPlanId && initialPlanId !== 'unsure' ? initialPlanId : selectedPlanId
              }
            />
          ) : (
            <AstralinkLoader label="Opening Author Portal…" />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F9FC] text-[#0A2A66] pt-16 sm:pt-20">
      <PublishWithUsTrustExperience
        initialMode={landingTab === 'consult' ? 'consultation' : 'online'}
        initialSelectedPlanId={selectedPlanId !== 'unsure' ? selectedPlanId : undefined}
        onComparePlans={() => {
          onNavigate('plans');
          if (typeof window !== 'undefined') {
            window.setTimeout(() => {
              document.getElementById('compare-plans')?.scrollIntoView({ behavior: 'smooth' });
            }, 80);
          }
        }}
        onProceedToOnlineAgreement={({ planId, promoCode }) => {
          const href = publishingPlanHref(planId, promoCode);
          if (typeof window !== 'undefined') {
            window.location.assign(
              user ? href : publishingSignInHref(href, window.location.origin),
            );
          }
        }}
      />

      <div className="mx-auto max-w-[980px] px-4 sm:px-6 lg:px-8 pb-20">
        <div className="flex items-center justify-center gap-1.5 text-sm">
          <span className="text-[#53647C]">Already started?</span>
          <button
            type="button"
            onClick={handleContinueApplication}
            className="inline-flex min-h-11 items-center gap-1 font-semibold text-[#0A2A66] transition-colors hover:text-[#AD5528] cursor-pointer"
          >
            <span>Continue</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* 4 Compact FAQs aligned with Our Plans */}
        <section
          className="mx-auto mt-10 max-w-[820px] border-t border-[#E2E6EC] pt-10"
          aria-labelledby="publish-faq-heading"
        >
          <h2
            id="publish-faq-heading"
            className="text-center font-serif text-xl sm:text-2xl font-semibold tracking-[-0.015em] text-[#0A2A66]"
          >
            Common questions
          </h2>
          <div className="mt-5 divide-y divide-[#E2E6EC] rounded-2xl border border-[#E2E6EC] bg-white overflow-hidden">
            {PUBLISH_FAQS.map((item) => (
              <details key={item.question} className="group">
                <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-3.5 sm:px-6 text-[15px] font-medium text-[#0A2A66] marker:hidden">
                  <span>{item.question}</span>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-[#53647C] transition-transform duration-150 group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <p className="px-5 pb-4 sm:px-6 text-sm leading-relaxed text-[#53647C]">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
