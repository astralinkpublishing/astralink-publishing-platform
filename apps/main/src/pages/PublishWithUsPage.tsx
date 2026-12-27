import React, { useEffect, useState } from 'react';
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

export const PublishWithUsPage: React.FC<PublishWithUsPageProps> = ({
  initialPlanId,
  initialMode = 'enquire',
  onNavigate,
}) => {
  const { user, authReady, openAuthModal } = useAuth();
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
  const [selectedPlanId, setSelectedPlanId] = useState<string>(() =>
    resolveSelectedPlanForMode(
      initialPlanId,
      initialMode === 'buy' && initialPlanId && initialPlanId !== 'unsure' ? 'buy' : 'enquire',
    ),
  );

  useEffect(() => {
    const nextView = resolveInitialView(initialMode, initialPlanId);
    setView(nextView);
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
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        document.getElementById('publish-callback-section')?.scrollIntoView({ behavior: 'smooth' });
      });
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
      <div className="min-h-screen bg-[#FAF9F5] text-[#141824] px-4 pb-20 pt-[88px] sm:px-6 min-[900px]:pt-[104px]">
        <div className="mx-auto max-w-[820px]">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#AD5528]">
                Online Publishing Journey
              </p>
              <h1 className="mt-1 font-serif text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#141824]">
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
                className="min-h-11 font-medium text-[#5B6472] transition-colors hover:text-[#14213D] cursor-pointer"
              >
                Book a callback instead
              </button>
              <a
                className="inline-flex min-h-11 items-center font-semibold text-[#14213D] underline underline-offset-4 hover:text-[#AD5528]"
                href="/plans"
              >
                Change plan
              </a>
            </div>
          </div>

          {plan ? (
            <CanonicalPublishingRequestFlow target={direct} initialPlanId={plan.id} />
          ) : (
            <div className="rounded-2xl border border-[#E4DFD6] bg-white p-8 text-center">
              <p className="text-sm text-[#5B6472]">
                Select a publishing package to start your online request.
              </p>
              <a
                className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-[#14213D] px-5 text-sm font-semibold text-white hover:bg-[#1E3159]"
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
      <div className="min-h-screen bg-[#FAF9F5] text-[#141824] px-4 pb-20 pt-[88px] sm:px-6 min-[900px]:pt-[104px]">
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
    <div className="min-h-screen bg-[#FAF9F5] text-[#141824] px-4 pb-20 pt-[84px] sm:px-6 lg:px-8 min-[900px]:pt-[96px]">
      <div className="mx-auto max-w-[980px]">
        {/* Compact Editorial Header */}
        <header className="max-w-[600px]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#AD5528]">
            Publish with Astralink
          </p>
          <h1 className="mt-1.5 font-serif text-[32px] sm:text-[42px] font-medium leading-[1.1] tracking-[-0.025em] text-[#141824]">
            Let’s bring your book to life.
          </h1>
          <p className="mt-2.5 text-[15px] leading-relaxed text-[#5B6472]">
            100% copyright yours · Zero payment before agreement approval.
          </p>
        </header>

        {/* Section 1: Online Publishing Fast-Track Strip */}
        <section
          aria-label="Online publishing journey"
          className="mt-7 rounded-2xl border border-[#14213D]/15 bg-white p-5 sm:p-6 shadow-[0_14px_40px_-30px_rgba(20,24,36,0.16)]"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#14213D]">
            Online Publishing Journey
          </p>

          {/* Desktop 4-icon horizontal stepper */}
          <ol className="relative mt-5 hidden sm:grid sm:grid-cols-4 gap-3">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-[12.5%] right-[12.5%] top-5 h-px bg-[#E4DFD6]"
            />
            {ONLINE_JOURNEY_STEPS.map(({ step, label, icon: Icon }) => (
              <li key={step} className="relative flex flex-col items-center text-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#DDD8CE] bg-[#FAF9F5] text-[#14213D]">
                  <Icon className="h-[18px] w-[18px]" strokeWidth={1.85} aria-hidden="true" />
                </span>
                <span className="mt-2.5 text-[13px] font-medium text-[#141824]">
                  {step}. {label}
                </span>
              </li>
            ))}
          </ol>

          {/* Mobile compact 2x2 chips */}
          <ol className="mt-3.5 grid grid-cols-2 gap-2.5 sm:hidden">
            {ONLINE_JOURNEY_STEPS.map(({ step, label, icon: Icon }) => (
              <li
                key={step}
                className="flex items-center gap-2 rounded-xl border border-[#EFEAE1] bg-[#FAF9F5] px-3 py-2.5"
              >
                <Icon
                  className="h-4 w-4 shrink-0 text-[#14213D]"
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
                <span className="text-[12.5px] font-medium leading-tight text-[#141824]">
                  {step}. {label}
                </span>
              </li>
            ))}
          </ol>

          <div className="mt-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-[#EFEAE1] pt-5">
            <button
              type="button"
              onClick={handleStartOnlineJourney}
              className="inline-flex min-h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#14213D] hover:bg-[#1E3159] px-6 py-3 text-sm font-semibold text-white transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14213D]"
            >
              <span>Start Publishing Online</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>

            <div className="flex items-center justify-center sm:justify-end gap-1.5 text-sm">
              <span className="text-[#5B6472]">Already started?</span>
              <button
                type="button"
                onClick={handleContinueApplication}
                className="inline-flex min-h-11 items-center gap-1 font-semibold text-[#14213D] transition-colors hover:text-[#AD5528] cursor-pointer"
              >
                <span>Continue</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        {/* Section 2: Direct Open Callback Form + Dedicated WhatsApp Card */}
        <section id="publish-callback-section" className="mt-9" aria-labelledby="need-guidance-heading">
          <h2
            id="need-guidance-heading"
            className="mb-4 text-[12px] font-semibold uppercase tracking-[0.16em] text-[#5B6472]"
          >
            Need guidance first?
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 min-w-0">
              <FreeEnquiryFlow
                embedded
                plans={plans}
                selectedPlanId={selectedPlanId}
                onChangeSelectedPlanId={setSelectedPlanId}
                onSwitchToPurchase={handleSwitchToPurchase}
              />
            </div>

            <aside className="lg:col-span-4 rounded-2xl border border-[#E4DFD6] bg-white p-6 space-y-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#14532D]">
                  Instant Chat
                </p>
                <h2 className="mt-1.5 font-serif text-[22px] font-medium leading-snug text-[#141824]">
                  Prefer WhatsApp?
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#5B6472]">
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

              <div className="space-y-1 border-t border-[#EFEAE1] pt-3.5 text-xs text-[#5B6472]">
                <p className="font-medium text-[#334155]">Mon–Sat · 10 AM – 7 PM IST</p>
                <p className="font-numeric tabular-nums">+91 73750 70711 · Jaipur Editorial Desk</p>
              </div>
            </aside>
          </div>
        </section>

        {/* Section 3: 4 Compact FAQs */}
        <section className="mt-12 border-t border-[#E4DFD6] pt-8" aria-labelledby="publish-faq-heading">
          <h2
            id="publish-faq-heading"
            className="font-serif text-2xl font-medium text-[#141824]"
          >
            Common questions
          </h2>
          <div className="mt-4 divide-y divide-[#E4DFD6] rounded-2xl border border-[#E4DFD6] bg-white overflow-hidden">
            {PUBLISH_FAQS.map((item) => (
              <details key={item.question} className="group">
                <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-3.5 sm:px-6 text-[15px] font-medium text-[#141824] marker:hidden">
                  <span>{item.question}</span>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-[#5B6472] transition-transform duration-150 group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <p className="px-5 pb-4 sm:px-6 text-sm leading-relaxed text-[#5B6472]">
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
