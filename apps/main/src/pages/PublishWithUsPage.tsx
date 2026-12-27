import React, { useEffect, useState } from 'react';
import { PublishingJourneyLayout } from '../components/publish/PublishingJourneyLayout';
import { AstralinkLoader } from '../components/common/AstralinkLoader';
import { FreeEnquiryFlow } from '../components/publish/FreeEnquiryFlow';
import { CanonicalPublishingRequestFlow, hostedIntake } from '../components/publish/CanonicalPublishingRequestFlow';
import { canonicalRequestTarget } from '../features/agreements/stagingConfig';
import {
  ENABLE_PUBLIC_ZERO_TEST_PLAN,
  PUBLIC_ZERO_TEST_PLAN,
  PUBLIC_ZERO_TEST_PLAN_ID,
  type PageId,
} from '../data/publishingData';
import { usePublishingPlans } from '../hooks/usePublishingPlans';
import { useAuth } from '../context/AuthContext';
import { mountedPublishingStart, publishingPlanHref } from '../lib/unifiedAccountRoutes';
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

export const PublishWithUsPage: React.FC<PublishWithUsPageProps> = ({
  initialPlanId,
  initialMode = 'enquire',
  onNavigate,
}) => {
  const { authReady } = useAuth();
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

  const [mode, setMode] = useState<PublishJourneyMode>(() =>
    initialMode === 'buy' && initialPlanId !== 'unsure' ? 'buy' : 'enquire',
  );
  const [selectedPlanId, setSelectedPlanId] = useState<string>(() =>
    resolveSelectedPlanForMode(
      initialPlanId,
      initialMode === 'buy' && initialPlanId !== 'unsure' ? 'buy' : 'enquire',
    ),
  );

  // Sync incoming navigation props when user clicks a different plan or CTA
  useEffect(() => {
    const nextMode: PublishJourneyMode =
      initialMode === 'buy' && initialPlanId !== 'unsure' ? 'buy' : 'enquire';
    setMode(nextMode);
    if (initialPlanId) {
      setSelectedPlanId(resolveSelectedPlanForMode(initialPlanId, nextMode));
    }
  }, [initialPlanId, initialMode]);

  useEffect(() => {
    if (!plans.length) return;
    if (mode === 'enquire') setSelectedPlanId(prev => normalizeSafePlanId(prev, plans, true));
    // Purchase plan changes require explicit selection; never substitute a missing package.
  }, [plans, mode]);

  // Keep only safe non-sensitive plan & mode query parameters in the browser URL
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const query = buildSafePublishSearchParams(selectedPlanId, mode);
    const nextUrl = `${window.location.pathname}?${query}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  }, [selectedPlanId, mode]);

  const handleModeChange = (nextMode: PublishJourneyMode) => {
    setMode(nextMode);
    if (nextMode === 'buy') {
      setSelectedPlanId((prev) => resolveSelectedPlanForMode(prev, 'buy'));
    }
  };

  const handleSwitchToPurchase = (planId?: string) => {
    const resolved = resolveSelectedPlanForMode(planId || selectedPlanId, 'buy');
    setSelectedPlanId(resolved);
    setMode('buy');
  };

  const requestedPlan = (
    initialMode === 'buy' && initialPlanId && initialPlanId !== 'unsure'
      ? initialPlanId
      : selectedPlanId
  ).trim().toLowerCase();
  const direct = hostedIntake && !canonicalRequestTarget && mode === 'buy' ? hostedIntake : null;
  const mountedStart = direct || mode !== 'buy' || typeof window === 'undefined' ? null
    : canonicalRequestTarget ? mountedPublishingStart(canonicalRequestTarget, window.location.origin, requestedPlan)
    : publishingPlanHref(requestedPlan);
  useEffect(() => { if (authReady && mountedStart) window.location.replace(mountedStart); }, [authReady, mountedStart]);

  if(direct){
    const plan =
      ENABLE_PUBLIC_ZERO_TEST_PLAN && requestedPlan === PUBLIC_ZERO_TEST_PLAN_ID
        ? PUBLIC_ZERO_TEST_PLAN
        : plans.find(row=>row.id===requestedPlan);
    return <div className="min-h-screen bg-[#F6F8FB] px-4 pb-16 pt-[88px] sm:px-6 min-[900px]:pt-[104px]">
      <div className="mx-auto max-w-[860px]">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-[#0A2A66]">
            {plan
              ? plan.priceNumeric === 0
                ? `${plan.name} · ${plan.price}`
                : `${plan.name} · ${plan.price} + GST`
              : 'Choose a publishing plan'}
          </h1>
          <a className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4" href="/plans">Change plan</a>
        </div>
        {plan ? <CanonicalPublishingRequestFlow target={direct} initialPlanId={plan.id}/> :
          <a className="inline-flex min-h-11 items-center rounded-xl bg-[#0A2A66] px-5 text-white" href="/plans">Compare plans</a>}
      </div>
    </div>;
  }

  return (
    <PublishingJourneyLayout title="Publish your book" onBack={() => onNavigate('plans')} maxWidthClass="max-w-[1280px]"
      headerRight={mode === 'enquire' && <div role="group" aria-label="Publishing path" className="inline-flex flex-wrap rounded-lg border border-[#E2E6EC] bg-white p-1 text-sm">{(['buy','enquire'] as const).map(item => <button key={item} type="button" aria-pressed={mode===item} onClick={()=>handleModeChange(item)} className={'min-h-11 rounded-md px-3 font-medium '+(mode===item?'bg-[#0A2A66] text-white':'text-[#53647C]')}>{item==='buy'?'Get started':'Free enquiry'}</button>)}</div>}
    >
          {mode === 'enquire' ? (
            <FreeEnquiryFlow
              plans={plans}
              selectedPlanId={selectedPlanId}
              onChangeSelectedPlanId={setSelectedPlanId}
              onSwitchToPurchase={handleSwitchToPurchase}
            />
          ) : !authReady || mountedStart ? (
            <AstralinkLoader label="Checking your account" />
          ) : canonicalRequestTarget ? (
            <CanonicalPublishingRequestFlow target={canonicalRequestTarget} initialPlanId={initialPlanId && initialPlanId !== 'unsure' ? initialPlanId : selectedPlanId}/>
          ) : (
            <AstralinkLoader label="Opening your author workspace" />
          )}
    </PublishingJourneyLayout>
  );
};
