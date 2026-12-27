import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  FileSignature,
  Rocket,
  UserCheck,
} from 'lucide-react';
import { AstralIcon } from '../components/icons';
import { AstralinkLoader } from '../components/common/AstralinkLoader';
import { FreeEnquiryFlow } from '../components/publish/FreeEnquiryFlow';
import {
  CanonicalPublishingRequestFlow,
  hostedIntake,
} from '../components/publish/CanonicalPublishingRequestFlow';
import { canonicalRequestTarget } from '../features/agreements/stagingConfig';
import {
  ENABLE_PUBLIC_ZERO_TEST_PLAN,
  PUBLIC_ZERO_TEST_PLAN,
  PUBLIC_ZERO_TEST_PLAN_ID,
  type PageId,
} from '../data/publishingData';
import { usePublishingPlans } from '../hooks/usePublishingPlans';
import { useAuth } from '../context/AuthContext';
import {
  agreementInbox,
  mountedPublishingStart,
  publishingPlanHref,
} from '../lib/unifiedAccountRoutes';
import {
  buildSafePublishSearchParams,
  normalizeSafePlanId,
  resolvePurchasePlanId,
  type PublishJourneyMode,
} from '../lib/publishOnboarding';

const WHATSAPP_URL = 'https://wa.me/917375070711';

interface PublishWithUsPageProps {
  initialPlanId?: string;
  initialMode?: PublishJourneyMode;
  onNavigate: (page: PageId) => void;
}

type PublishView = 'landing' | 'buy';
type LandingTab = 'online' | 'consult';

const LANDING_TABS: readonly { id: LandingTab; label: string }[] = [
  { id: 'online', label: 'Start Online' },
  { id: 'consult', label: 'Free Consultation' },
];

const ONLINE_JOURNEY_STEPS = [
  { step: '1', label: 'Author Account', icon: UserCheck },
  { step: '2', label: 'Choose Plan', icon: BookOpen },
  { step: '3', label: 'Sign Agreement', icon: FileSignature },
  { step: '4', label: 'Publish & Track', icon: Rocket },
] as const;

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
  const { user, authReady, openAuthModal } = useAuth();
  const { plans } = usePublishingPlans();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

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

  const handleOpenCallback = () => {
    setView('landing');
    setLandingTab('consult');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSwitchToPurchase = (planId?: string) => {
    const candidate = (planId || '').trim().toLowerCase();
    if (!candidate || candidate === 'unsure') {
      onNavigate('plans');
      return;
    }
    setSelectedPlanId(resolveSelectedPlanForMode(candidate, 'buy'));
    setView('buy');
  };

  const handleStartOnlineJourney = () => {
    if (user) {
      onNavigate('plans');
      return;
    }
    openAuthModal({
      initialMode: 'register',
      reason: 'Create your author account or sign in to choose your publishing plan.',
      onSuccess: () => onNavigate('plans'),
    });
  };

  const handleContinueApplication = () => {
    if (user) {
      if (typeof window !== 'undefined') {
        window.history.pushState({}, '', agreementInbox);
      }
      onNavigate('account');
      return;
    }
    openAuthModal({
      initialMode: 'login',
      reason: 'Sign in to continue your publishing request and view your agreement.',
    });
  };

  const requestedPlan = (
    initialMode === 'buy' && initialPlanId && initialPlanId !== 'unsure'
      ? initialPlanId
      : selectedPlanId
  )
    .trim()
    .toLowerCase();
  const direct = hostedIntake && !canonicalRequestTarget && view === 'buy' ? hostedIntake : null;
  const mountedStart =
    direct || view !== 'buy' || typeof window === 'undefined'
      ? null
      : canonicalRequestTarget
        ? mountedPublishingStart(canonicalRequestTarget, window.location.origin, requestedPlan)
        : publishingPlanHref(requestedPlan);

  useEffect(() => {
    if (authReady && mountedStart) window.location.replace(mountedStart);
  }, [authReady, mountedStart]);

  if (direct) {
    const plan =
      ENABLE_PUBLIC_ZERO_TEST_PLAN && requestedPlan === PUBLIC_ZERO_TEST_PLAN_ID
        ? PUBLIC_ZERO_TEST_PLAN
        : plans.find((row) => row.id === requestedPlan);

    return (
      <div className="min-h-screen bg-[#F5F8FC] text-[#0A2A66] px-4 pb-20 pt-[88px] sm:px-6 min-[900px]:pt-[104px]">
        <div className="mx-auto max-w-[820px]">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-[#53647C]">
                Online Publishing Journey
              </p>
              <h1 className="mt-1 font-serif text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#0A2A66]">
                {plan
                  ? plan.priceNumeric === 0
                    ? `${plan.name} · ${plan.price}`
                    : `${plan.name} · ${plan.price} + GST`
                  : 'Choose a publishing plan'}
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <button
                type="button"
                onClick={handleOpenCallback}
                className="min-h-11 font-medium text-[#53647C] transition-colors hover:text-[#0A2A66] cursor-pointer"
              >
                Book a callback instead
              </button>
              <a
                className="inline-flex min-h-11 items-center font-semibold text-[#0A2A66] underline underline-offset-4 hover:text-[#AD5528]"
                href="/plans"
              >
                Change plan
              </a>
            </div>
          </div>

          {plan ? (
            <CanonicalPublishingRequestFlow target={direct} initialPlanId={plan.id} />
          ) : (
            <div className="rounded-2xl border border-[#E2E6EC] bg-white p-8 text-center">
              <p className="text-sm text-[#53647C]">
                Select a publishing package to start your online request.
              </p>
              <a
                className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-[#0A2A66] px-5 text-sm font-semibold text-white hover:bg-[#1B2D4A]"
                href="/plans"
              >
                Compare plans
              </a>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (view === 'buy') {
    return (
      <div className="min-h-screen bg-[#F5F8FC] text-[#0A2A66] px-4 pb-20 pt-[88px] sm:px-6 min-[900px]:pt-[104px]">
        <div className="mx-auto max-w-[820px]">
          {!authReady || mountedStart ? (
            <AstralinkLoader label="Checking your account" />
          ) : canonicalRequestTarget ? (
            <CanonicalPublishingRequestFlow
              target={canonicalRequestTarget}
              initialPlanId={
                initialPlanId && initialPlanId !== 'unsure' ? initialPlanId : selectedPlanId
              }
            />
          ) : (
            <AstralinkLoader label="Opening your author workspace" />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#0A2A66]">
      {/* Hero & Pill Toggle aligned with Our Plans */}
      <section className="bg-[#F5F8FC] pt-28 pb-7 sm:pt-32 sm:pb-8 text-center">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
          <h1 className="font-serif text-[36px] sm:text-[48px] lg:text-[52px] font-semibold text-[#0A2A66] tracking-[-0.025em] leading-[1.12]">
            Let’s bring your book to life.
          </h1>
          <p className="mt-3 mx-auto max-w-xl text-[15px] sm:text-base leading-relaxed text-[#53647C]">
            100% copyright yours · Zero payment before agreement approval.
          </p>
        </div>
      </section>

      <div className="bg-[#F5F8FC] px-4 pb-8 flex justify-center">
        <div
          role="group"
          aria-label="Publishing path"
          className="inline-flex items-center rounded-full bg-[#E2EAF5] p-1 gap-1"
        >
          {LANDING_TABS.map((tab, index) => (
            <button
              key={tab.id}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              type="button"
              aria-pressed={landingTab === tab.id}
              onClick={() => setLandingTab(tab.id)}
              onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - index;
                setLandingTab(LANDING_TABS[next].id);
                tabRefs.current[next]?.focus();
              }}
              className={`min-h-11 min-w-[144px] px-5 sm:px-7 rounded-full text-sm transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A2A66] focus-visible:ring-offset-2 cursor-pointer ${
                landingTab === tab.id
                  ? 'bg-white text-[#0A2A66] font-semibold shadow-sm'
                  : 'text-[#53647C] hover:text-[#0A2A66] font-medium'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Focused Active Process */}
      <div className="mx-auto max-w-[980px] px-4 sm:px-6 lg:px-8 pt-8 pb-20">
        {landingTab === 'online' ? (
          <div>
            <section
              aria-labelledby="online-journey-heading"
              className="mx-auto max-w-[820px] rounded-2xl border border-[#E2E6EC] bg-white p-6 sm:p-8 shadow-sm"
            >
              <header className="text-center">
                <p className="text-xs font-medium text-[#53647C]">
                  Online Publishing Journey
                </p>
                <h2
                  id="online-journey-heading"
                  className="mt-1 font-serif text-xl sm:text-2xl font-semibold text-[#0A2A66] tracking-[-0.015em] leading-[1.18]"
                >
                  Four clear steps from account to launch
                </h2>
              </header>

              {/* Desktop 4-icon horizontal stepper */}
              <ol className="relative mt-7 hidden sm:grid sm:grid-cols-4 gap-3">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-[12.5%] right-[12.5%] top-5 h-px bg-[#E2EAF5]"
                />
                {ONLINE_JOURNEY_STEPS.map(({ step, label, icon: Icon }) => (
                  <li key={step} className="relative flex flex-col items-center text-center">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E2EAF5] bg-[#F5F8FC] text-[#0A2A66]">
                      <Icon className="h-[18px] w-[18px]" strokeWidth={1.85} aria-hidden="true" />
                    </span>
                    <span className="mt-2.5 text-[13px] font-semibold text-[#0A2A66]">
                      {step}. {label}
                    </span>
                  </li>
                ))}
              </ol>

              {/* Mobile compact 2x2 chips */}
              <ol className="mt-5 grid grid-cols-2 gap-2.5 sm:hidden">
                {ONLINE_JOURNEY_STEPS.map(({ step, label, icon: Icon }) => (
                  <li
                    key={step}
                    className="flex items-center gap-2 rounded-xl border border-[#E2EAF5] bg-[#F5F8FC] px-3 py-2.5"
                  >
                    <Icon
                      className="h-4 w-4 shrink-0 text-[#0A2A66]"
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                    <span className="text-[12.5px] font-semibold leading-tight text-[#0A2A66]">
                      {step}. {label}
                    </span>
                  </li>
                ))}
              </ol>

              <div className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-[#E2E6EC] pt-5">
                <button
                  type="button"
                  onClick={handleStartOnlineJourney}
                  className="inline-flex min-h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-6 py-3 text-sm font-semibold text-white transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66]"
                >
                  <span>Start Publishing Online</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>

                <div className="flex items-center justify-center sm:justify-end gap-1.5 text-sm">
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
              </div>
            </section>

            <p className="mt-5 text-center text-sm text-[#53647C]">
              Have questions first?{' '}
              <button
                type="button"
                onClick={() => setLandingTab('consult')}
                className="min-h-11 font-semibold text-[#0A2A66] underline underline-offset-4 transition-colors hover:text-[#AD5528] cursor-pointer"
              >
                Book a free callback
              </button>{' '}
              or{' '}
              <a
                href={`${WHATSAPP_URL}?text=${encodeURIComponent(
                  'Hello Astralink Publishing! I would like to ask about publishing my book.',
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#0A2A66] underline underline-offset-4 transition-colors hover:text-[#14532D]"
              >
                Chat on WhatsApp
              </a>
              .
            </p>
          </div>
        ) : (
          <section
            id="publish-callback-section"
            aria-label="Free consultation and WhatsApp"
            className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
          >
            <div className="lg:col-span-8 min-w-0">
              <FreeEnquiryFlow
                embedded
                plans={plans}
                selectedPlanId={selectedPlanId}
                onChangeSelectedPlanId={setSelectedPlanId}
                onSwitchToPurchase={handleSwitchToPurchase}
              />
            </div>

            <aside className="lg:col-span-4 rounded-2xl border border-[#E2E6EC] bg-white p-6 space-y-4">
              <div>
                <p className="text-xs font-medium text-[#14532D]">
                  Instant Chat
                </p>
                <h2 className="mt-1 font-serif text-xl font-semibold leading-snug text-[#0A2A66]">
                  Prefer WhatsApp?
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#53647C]">
                  Message our Jaipur publishing desk directly for quick answers on plans, formats,
                  or timelines.
                </p>
              </div>

              <a
                href={`${WHATSAPP_URL}?text=${encodeURIComponent(
                  'Hello Astralink Publishing! I would like to ask about publishing my book.',
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#14532D] hover:bg-[#166534] px-5 py-3 text-sm font-semibold text-white transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14532D]"
              >
                <AstralIcon name="whatsapp" size={18} />
                <span>Chat on WhatsApp</span>
              </a>

              <div className="space-y-1 border-t border-[#E2E6EC] pt-3.5 text-xs text-[#53647C]">
                <p className="font-medium text-[#0A2A66]">Mon–Sat · 10 AM – 7 PM IST</p>
                <p className="font-numeric tabular-nums">+91 73750 70711 · Jaipur Editorial Desk</p>
              </div>
            </aside>
          </section>
        )}

        {/* 4 Compact FAQs aligned with Our Plans */}
        <section
          className="mx-auto mt-14 max-w-[820px] border-t border-[#E2E6EC] pt-10"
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
