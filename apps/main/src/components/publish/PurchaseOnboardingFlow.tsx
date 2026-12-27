import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  LogIn,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import type { PageId, PublishingPlan } from '../../data/publishingData';

const AgreementAndCartStep = lazy(() =>
  import('./AgreementAndCartStep').then((m) => ({ default: m.AgreementAndCartStep })),
);
import { useAuth } from '../../context/AuthContext';
import { calculatePlanBreakdownForPrice, formatInrAmount } from '../../lib/planCheckout';
import {
  BOOK_GENRES,
  MANUSCRIPT_STAGES,
  PUBLISH_TIMELINES,
  PURCHASE_STEPS,
  applyConsentedProfilePrefill,
  clearSafePurchaseDraft,
  canResumePurchaseDraft,
  createInitialSafeDraft,
  loadSafePurchaseDraft,
  resolvePurchasePlanId,
  saveSafePurchaseDraft,
  validatePurchaseStep,
  type EphemeralBillingDetails,
  type PurchaseStepId,
  type SafePurchaseDraft,
} from '../../lib/publishOnboarding';
import { resolvePlansCatalogNotice } from '../../hooks/usePublishingPlans';
import { PlanPackageIcon } from '../plans/PlanPackageIcon';
import { AstralinkLoader } from '../common/AstralinkLoader';

const inputClass =
  'min-h-11 w-full rounded-xl border border-[#E2E6EC] bg-white px-3.5 py-2.5 text-base sm:text-sm text-[#1D1D1F] transition-colors placeholder:text-[#53647C]/65 focus:border-[#0A2A66] focus:outline-none focus:ring-2 focus:ring-[#CE6C2F]/35';
const inputErrorClass =
  'min-h-11 w-full rounded-xl border border-[#B42318] bg-white px-3.5 py-2.5 text-base sm:text-sm text-[#1D1D1F] transition-colors placeholder:text-[#53647C]/65 focus:border-[#B42318] focus:outline-none focus:ring-2 focus:ring-[#B42318]/25';

const COMMON_BOOK_LANGUAGES = [
  'English',
  'Hindi',
  'Marathi',
  'Bengali',
  'Tamil',
  'Telugu',
  'Gujarati',
  'Kannada',
  'Malayalam',
  'Punjabi',
  'Urdu',
  'Odia',
  'Assamese',
  'Sanskrit',
  'Bilingual',
] as const;

export interface PurchaseOnboardingFlowProps {
  plans: PublishingPlan[];
  plansLoading: boolean;
  plansConfigured: boolean;
  plansSource: 'medusa' | 'fallback';
  plansSyncWarning?: string;
  plansFetchError?: string;
  onRetryPlans: () => Promise<void>;
  initialPlanId?: string;
  hasExplicitPlan?: boolean;
  onPlanChanged: (planId: string) => void;
  onNavigate?: (page: PageId) => void;
}

export const PurchaseOnboardingFlow: React.FC<PurchaseOnboardingFlowProps> = ({
  plans,
  plansLoading,
  plansConfigured,
  plansSource,
  plansSyncWarning,
  plansFetchError,
  onRetryPlans,
  initialPlanId,
  hasExplicitPlan = false,
  onPlanChanged,
  onNavigate,
}) => {
  const { user, userProfile, authReady, openAuthModal } = useAuth();

  const [resumedNotice, setResumedNotice] = useState(false);
  const [showAllPlans, setShowAllPlans] = useState(!hasExplicitPlan);
  const [planFormat, setPlanFormat] = useState<'all' | 'paperback' | 'ebook'>('all');
  const [draft, setDraft] = useState<SafePurchaseDraft>(() => {
    const resolvedInitialPlan = hasExplicitPlan && !initialPlanId ? '' : resolvePurchasePlanId(initialPlanId, plans);
    const saved = loadSafePurchaseDraft();
    if (canResumePurchaseDraft(saved, user?.uid ?? null, hasExplicitPlan ? resolvedInitialPlan : undefined)) {
      setResumedNotice(true);
      return {
        ...saved,
        step: plans.some(plan => plan.id === saved.planId) ? (saved.step === 'review' ? 'brief' : saved.step) : 'plan',
        planId: saved.planId,
      };
    }
    return createInitialSafeDraft(resolvedInitialPlan, null);
  });

  // Optional billing details live strictly in memory (NEVER saved to localStorage or URL)
  const [ephemeralBilling, setEphemeralBilling] = useState<EphemeralBillingDetails>({
    billingAddress: '',
    gstin: '',
  });
  const [usesPenName, setUsesPenName] = useState(false);
  const [showOptionalBilling, setShowOptionalBilling] = useState(false);
  const [stepErrors, setStepErrors] = useState<Record<string, string>>({});


  // Keep planId synchronized when deep-link prop changes explicitly
  useEffect(() => {
    if (!hasExplicitPlan || initialPlanId === 'unsure') return;
    const normalized = initialPlanId ? resolvePurchasePlanId(initialPlanId, plans) : '';
    setDraft((prev) => (prev.planId === normalized ? prev : { ...prev, planId: normalized, step: 'plan' }));
  }, [initialPlanId, plans, hasExplicitPlan]);

  // Bind authenticated Firebase UID consistently and reset consent if account switches
  useEffect(() => {
    if (!authReady) return;
    const nextUid = user?.uid ?? null;
    setDraft((prev) => {
      if (prev.authorUid === nextUid) return prev;
      if (prev.authorUid && prev.authorUid !== nextUid) return createInitialSafeDraft(prev.planId, nextUid);
      // A guest draft may be attached only after authentication.
      return {
        ...prev,
        authorUid: nextUid,
        profilePrefillConsented: false,
      };
    });
  }, [authReady, user?.uid]);

  // Persist ONLY sanitized non-sensitive safe draft state
  useEffect(() => {
    saveSafePurchaseDraft(draft);
  }, [draft]);

  const activePlan = useMemo(
    () => plans.find((plan) => plan.id === draft.planId),
    [plans, draft.planId],
  );

  useEffect(() => {
    if (!plansLoading && !activePlan && draft.step !== 'plan') {
      setDraft(prev => ({...prev, step: 'plan'}));
      setShowAllPlans(true);
    }
  }, [plansLoading, activePlan, draft.step]);

  const displayedPlans = plans.filter(plan => planFormat === 'all' || (planFormat === 'paperback' ? /paperback/i.test(plan.comparison.format) : /ebook/i.test(plan.comparison.format) && !/paperback/i.test(plan.comparison.format)));
  const activeBreakdown = useMemo(() => {
    if (!activePlan) return null;
    return calculatePlanBreakdownForPrice({
      id: activePlan.id,
      series: activePlan.series,
      name: activePlan.name,
      subtitle: activePlan.subtitle,
      priceNumeric: activePlan.priceNumeric,
      royalty: activePlan.royalty,
      formatLabel: activePlan.comparison.format,
    });
  }, [activePlan]);

  const catalogNotice = resolvePlansCatalogNotice({
    loading: plansLoading,
    configured: plansConfigured,
    source: plansSource,
    syncWarning: plansSyncWarning,
    fetchError: plansFetchError,
    planCount: plans.length,
  });

  const visibleSteps = PURCHASE_STEPS.filter(s => s.id !== 'review' && !(user && draft.step !== 'signin' && s.id === 'signin'));
  const currentStepIndex = visibleSteps.findIndex((s) => s.id === draft.step);

  const updateDraft = (patch: Partial<SafePurchaseDraft>) => {
    setDraft((prev) => ({
      ...prev,
      ...patch,
      updatedAt: new Date().toISOString(),
    }));
  };

  const clearError = (key: string) => {
    setStepErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const goToStep = (target: PurchaseStepId) => {
    setStepErrors({});
    updateDraft({ step: target });
  };

  const handleNextFromStep = (current: PurchaseStepId, next: PurchaseStepId) => {
    const check = validatePurchaseStep(next === 'agreement' ? 'review' : current, draft, plans, ephemeralBilling);
    if (next === 'agreement' && usesPenName && !draft.penName.trim()) {
      setStepErrors({...check.errors, penName: 'Enter your pen name.'});
      return;
    }
    if (!check.valid) {
      setStepErrors(check.errors);
      return;
    }
    setStepErrors({});
    updateDraft({ step: next });
  };

  const handleSelectPlan = (planId: string) => {
    updateDraft({ planId });
    onPlanChanged(planId);
    clearError('planId');
  };

  const handleToggleProfilePrefillConsent = (checked: boolean) => {
    if (checked && userProfile) {
      setDraft((prev) => applyConsentedProfilePrefill(prev, userProfile, true));
    } else {
      updateDraft({ profilePrefillConsented: false });
    }
  };

  const handlePrefillBillingFromProfile = () => {
    if (!userProfile) return;
    setEphemeralBilling({
      billingAddress: userProfile.billingAddress || '',
      gstin: '',
    });
    setShowOptionalBilling(true);
  };

  const handleResetDraft = () => {
    clearSafePurchaseDraft();
    const freshPlan = hasExplicitPlan && !initialPlanId ? '' : resolvePurchasePlanId(initialPlanId, plans);
    setDraft(createInitialSafeDraft(freshPlan, user?.uid ?? null));
    setEphemeralBilling({ billingAddress: '', gstin: '' });
    setUsesPenName(false);
    setStepErrors({});
    setResumedNotice(false);
    setPlanFormat('all');
    setShowAllPlans(true);
    onPlanChanged(freshPlan);
  };

  const hasSavedProfileFields = Boolean(
    userProfile &&
      (userProfile.displayName || userProfile.email || userProfile.phone || userProfile.penName),
  );

  const canJumpToStep = (targetIdx: number): boolean => {
    if (targetIdx < currentStepIndex) return true;
    return false;
  };

  return (
    <div className="space-y-6">
      {/* Accessible Step Indicator */}
      <nav
        aria-label="Publishing onboarding progress"
        className="border-b border-[#E2E6EC] pb-3"
      >
        <ol className="flex items-start justify-between gap-1 sm:gap-4">
          {visibleSteps.map((step, idx) => {
            const isCurrent = step.id === draft.step;
            const isCompleted = idx < currentStepIndex;
            const clickable = canJumpToStep(idx);

            return (
              <li key={step.id} className="min-w-0">
                <button
                  type="button"
                  disabled={!clickable}
                  aria-current={isCurrent ? 'step' : undefined}
                  onClick={() => clickable && goToStep(step.id)}
                  className={`w-full text-left flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5 rounded-lg p-1.5 transition-colors duration-150 ${
                    clickable ? 'cursor-pointer hover:bg-[#F5F6F8]' : 'cursor-default'
                  }`}
                >
                  <span
                    className={`size-6 shrink-0 rounded-lg inline-flex items-center justify-center text-xs font-semibold tabular-nums ${
                      isCurrent
                        ? 'bg-[#0A2A66] text-white'
                        : isCompleted
                          ? 'bg-[#CE6C2F] text-white'
                          : 'bg-[#F5F6F8] text-[#53647C] border border-[#E2E6EC]'
                    }`}
                  >
                    {isCompleted ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : idx + 1}
                  </span>
                  <span
                    className={`text-[11px] sm:text-xs truncate ${
                      isCurrent
                        ? 'font-semibold text-[#0A2A66]'
                        : isCompleted
                          ? 'font-medium text-[#1D1D1F]'
                          : 'text-[#53647C]'
                    }`}
                  >
                    <span className="hidden lg:inline">{step.label}</span>
                    <span className="lg:hidden">{step.shortLabel}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Resumed Safe Draft Notice */}
      {resumedNotice && (
        <div
          role="status"
          className="rounded-xl bg-white border border-[#E2E6EC] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <p className="text-[#53647C]">Draft restored.</p>
          <button
            type="button"
            onClick={handleResetDraft}
            className="font-semibold text-[#AD5528] hover:text-[#0A2A66] cursor-pointer"
          >
            Start fresh
          </button>
        </div>
      )}

      {/* Honest Catalogue State Notice */}
      {catalogNotice && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl bg-white border border-[#E2E6EC] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <p
            className={
              catalogNotice.tone === 'warning'
                ? 'text-[#AD5528] font-medium'
                : 'text-[#53647C]'
            }
          >
            {catalogNotice.message}
          </p>
          {catalogNotice.canRetry && (
            <button
              type="button"
              onClick={() => void onRetryPlans()}
              disabled={plansLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E6EC] bg-[#F5F6F8] text-[#0A2A66] font-semibold cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${plansLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start">
        {/* Main Active Step Card */}
        <div className={`${draft.step === 'agreement' ? 'lg:col-span-12 lg:mx-auto lg:w-full lg:max-w-[820px]' : 'lg:col-span-8'} min-w-0 rounded-xl bg-white border border-[#E2E6EC] p-4 sm:p-6`}>
          {Object.keys(stepErrors).length > 0 && (
            <div
              role="alert"
              className="mb-6 rounded-xl border border-[#B42318]/30 bg-[#FEF3F2] p-4 flex items-start gap-3 text-sm text-[#912018]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">Please fix the following before continuing:</p>
                <ul className="list-disc pl-4 text-xs space-y-0.5">
                  {Object.values(stepErrors).map((err) => (
                    <li key={err}>{err}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* STEP 1: SELECTED PLAN */}
          {draft.step === 'plan' && (
            <div>
              <header className="pb-6 border-b border-[#E2E6EC]">
                
                <h2 className="font-sans text-2xl sm:text-[28px] font-semibold text-[#0A2A66] leading-snug">
                  Choose your plan
                </h2>
                
              </header>

              {activePlan && activePlan.id === draft.planId && hasExplicitPlan && !showAllPlans && (
                <div className="mt-5 flex items-center gap-3 rounded-xl border border-[#E2E6EC] p-4">
                  <PlanPackageIcon planId={activePlan.id} size={36} />
                  <div className="min-w-0 flex-1"><p className="font-semibold">{activePlan.name}</p><p className="text-sm text-[#53647C]">{activePlan.comparison.format} · {activePlan.price}</p></div>
                  <button type="button" className="min-h-11 text-sm font-semibold text-[#0A2A66] underline underline-offset-4" onClick={() => setShowAllPlans(true)}>Change</button>
                </div>
              )}
              {plans.length === 0 ? (
                <div className="mt-6 rounded-xl bg-[#F5F6F8] border border-[#E2E6EC] p-6 text-sm text-[#53647C]">
                  <p>Publishing plans are temporarily unavailable.</p>
                  <button
                    type="button"
                    onClick={() => void onRetryPlans()}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#0A2A66] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Retry catalogue</span>
                  </button>
                </div>
              ) : (!hasExplicitPlan || showAllPlans || !activePlan || activePlan.id !== draft.planId) ? (
                <div className="mt-5 space-y-3">
                <div role="group" aria-label="Filter by book format" className="flex flex-wrap gap-1 rounded-xl bg-[#F5F6F8] p-1">{([{id:"all",label:"All"},{id:"paperback",label:"Paperback"},{id:"ebook",label:"eBook"}] as const).map(option=><button type="button" key={option.id} aria-pressed={planFormat===option.id} onClick={()=>setPlanFormat(option.id)} className={"min-h-11 flex-1 rounded-lg px-2 text-sm font-medium "+(planFormat===option.id?"bg-white text-[#0A2A66]":"text-[#53647C]")}>{option.label}</button>)}</div>
                <div role="radiogroup" aria-label="Choose publishing plan" className="space-y-2">
                  {displayedPlans.length===0 && <p className="py-3 text-sm text-[#53647C]">No plans available for this format.</p>}
                  {displayedPlans.map((plan) => {
                    const isSelected = plan.id === draft.planId;
                    return (
                      <label
                        key={plan.id}
                        className={`block rounded-xl border p-4 cursor-pointer transition-colors duration-150 ${
                          isSelected
                            ? 'border-[#0A2A66] bg-[#F5F6F8]'
                            : 'border-[#E2E6EC] bg-white hover:border-[#53647C]/45'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex items-start gap-3">
                            <input
                              type="radio"
                              name="onboardingPlan"
                              value={plan.id}
                              checked={isSelected}
                              onChange={() => handleSelectPlan(plan.id)}
                              className="mt-1 size-4 accent-[#0A2A66]"
                            />
                            <PlanPackageIcon planId={plan.id} size={32} className="shrink-0" />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-baseline gap-2">
                                <span className="font-serif text-lg font-bold text-[#0A2A66]">
                                  {plan.name}
                                </span>
                                <span className="text-xs text-[#53647C]">
                                  · {plan.comparison.format}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="text-right font-numeric tabular-nums shrink-0">
                            <div className="font-serif text-lg font-bold text-[#0A2A66]">
                              {plan.price}
                            </div>
                            <div className="text-[11px] text-[#53647C]">+ 18% GST</div>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
                </div>
              ) : null}

              <div className="mt-8 pt-6 border-t border-[#E2E6EC] flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => handleNextFromStep('plan', user && draft.authorUid === user.uid ? 'brief' : 'signin')}
                  disabled={plansLoading || !displayedPlans.some(plan => plan.id === draft.planId)}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-6 py-3 text-sm font-semibold text-white transition-colors duration-150 cursor-pointer disabled:opacity-50"
                >
                  <span>Continue with {activePlan?.name || 'Plan'}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: SIGN IN (Existing Firebase Auth + Consented Profile Prefill) */}
          {draft.step === 'signin' && (
            <div>
              <header className="pb-6 border-b border-[#E2E6EC]">
                
                <h2 className="font-sans text-2xl sm:text-[28px] font-semibold text-[#0A2A66] leading-snug">
                  Sign in
                </h2>
                
              </header>

              {!authReady ? (
                <div className="mt-6 rounded-xl bg-[#F5F6F8] border border-[#E2E6EC] p-6">
                  <AstralinkLoader label="Checking your sign-in session" />
                </div>
              ) : !user ? (
                <div className="mt-6 rounded-xl bg-[#F5F6F8] border border-[#E2E6EC] p-6 space-y-4">
                  <div className="flex items-start gap-3">
                    <LogIn className="w-5 h-5 text-[#0A2A66] shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <h3 className="text-sm font-semibold text-[#0A2A66]">
                        Continue with your author account
                      </h3>
                      
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openAuthModal({
                        initialMode: 'login',
                        reason: `Sign in to continue with your ${activePlan?.name || 'selected'} plan.`,
                      })
                    }
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-6 py-3 text-sm font-semibold text-white transition-colors duration-150 cursor-pointer"
                  >
                    <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Sign in</span>
                  </button>
                  <button
                    type="button"
                    className="ml-2 min-h-11 rounded-xl px-4 text-sm font-semibold text-[#0A2A66] hover:bg-white"
                    onClick={() => openAuthModal({ initialMode: 'register' })}
                  >
                    Create author account
                  </button>
                </div>
              ) : (
                <div className="mt-6 space-y-5">
                  <div className="rounded-xl bg-[#F5F6F8] border border-[#E2E6EC] p-5 flex items-start gap-3.5">
                    <UserCheck
                      className="w-5 h-5 text-[#0A2A66] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#53647C]">
                        Signed in
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-[#1D1D1F]">
                        {userProfile?.displayName || user.displayName || 'Astralink Member'}
                      </p>
                      <p className="text-xs text-[#53647C] break-all">
                        {userProfile?.email || user.email || userProfile?.phone || 'Verified account'}
                      </p>
                    </div>
                  </div>

                  {/* Explicit Consent Before Prefilling Saved Profile Fields */}
                  {hasSavedProfileFields && (
                    <div className="rounded-xl border border-[#E2E6EC] bg-white p-5">
                      <label className="flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.profilePrefillConsented}
                          onChange={(e) => handleToggleProfilePrefillConsent(e.target.checked)}
                          className="mt-0.5 size-4 rounded border-[#E2E6EC] accent-[#0A2A66]"
                        />
                        <div className="text-sm">
                          <span className="font-semibold text-[#1D1D1F]">
                            Prefill my contact details from saved profile
                          </span>
                          <p className="mt-1 text-xs text-[#53647C] leading-relaxed">
                            With your consent, empty contact fields (name, email, phone, pen name)
                            will be filled from your Astralink profile. Anything you have already
                            typed will not be overwritten.
                          </p>
                        </div>
                      </label>
                    </div>
                  )}
                </div>
              )}

              <div className="mt-8 pt-6 border-t border-[#E2E6EC] flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => goToStep('plan')}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#E2E6EC] bg-white hover:border-[#0A2A66]/35 px-4 py-2.5 text-sm font-semibold text-[#1D1D1F] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  <span>Back to plan</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleNextFromStep('signin', 'brief')}
                  disabled={!user}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-6 py-3 text-sm font-semibold text-white transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span>Continue</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: AUTHOR & BOOK BRIEF (Required first, optional revealed progressively) */}
          {draft.step === 'brief' && (
            <div>
              <header className="pb-6 border-b border-[#E2E6EC]">
                
                <h2 className="font-sans text-2xl sm:text-[28px] font-semibold text-[#0A2A66] leading-snug">
                  Book details
                </h2>
                
              </header>

              <div className="mt-6 space-y-5">
                {user && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E6EC] pb-4"><div className="min-w-0"><p className="text-sm font-semibold">Your account</p><p className="text-xs break-all text-[#53647C]">{userProfile?.email || user.email || userProfile?.phone || 'Signed in'}</p></div>{hasSavedProfileFields && <label className="inline-flex items-center gap-2 text-sm text-[#53647C]"><input type="checkbox" checked={draft.profilePrefillConsented} onChange={e=>handleToggleProfilePrefillConsent(e.target.checked)} className="size-4 accent-[#0A2A66]" /> Use saved contact details</label>}</div>}
                <h3 className="text-base font-semibold text-[#0A2A66]">Author details</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="onboard-full-name"
                      className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                    >
                      Author full name <span className="text-[#AD5528]">*</span>
                    </label>
                    <input
                      id="onboard-full-name"
                      type="text"
                      autoComplete="name"
                      value={draft.fullName}
                      onChange={(e) => {
                        updateDraft({ fullName: e.target.value });
                        clearError('fullName');
                      }}
                      aria-invalid={Boolean(stepErrors.fullName)}
                      aria-describedby={stepErrors.fullName ? 'onboard-full-name-error' : undefined}
                      placeholder="Full legal name for publishing record"
                      className={stepErrors.fullName ? inputErrorClass : inputClass}
                    />
                    {stepErrors.fullName && (
                      <p id="onboard-full-name-error" className="mt-1 text-xs text-[#B42318]">
                        {stepErrors.fullName}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="onboard-email"
                      className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                    >
                      Email address <span className="text-[#AD5528]">*</span>
                    </label>
                    <input
                      id="onboard-email"
                      type="email"
                      autoComplete="email"
                      value={draft.email}
                      onChange={(e) => {
                        updateDraft({ email: e.target.value });
                        clearError('email');
                      }}
                      aria-invalid={Boolean(stepErrors.email)}
                      aria-describedby={stepErrors.email ? 'onboard-email-error' : undefined}
                      placeholder="you@example.com"
                      className={stepErrors.email ? inputErrorClass : inputClass}
                    />
                    {stepErrors.email && (
                      <p id="onboard-email-error" className="mt-1 text-xs text-[#B42318]">
                        {stepErrors.email}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="onboard-phone"
                      className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                    >
                      Mobile number <span className="text-[#AD5528]">*</span>
                    </label>
                    <input
                      id="onboard-phone"
                      type="tel"
                      autoComplete="tel"
                      value={draft.phone}
                      onChange={(e) => {
                        updateDraft({ phone: e.target.value });
                        clearError('phone');
                      }}
                      aria-invalid={Boolean(stepErrors.phone)}
                      aria-describedby={stepErrors.phone ? 'onboard-phone-error' : undefined}
                      placeholder="+91 98765 43210"
                      className={stepErrors.phone ? inputErrorClass : inputClass}
                    />
                    {stepErrors.phone && (
                      <p id="onboard-phone-error" className="mt-1 text-xs text-[#B42318]">
                        {stepErrors.phone}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col justify-end">
                    <label className="inline-flex items-center gap-2.5 min-h-11 text-sm text-[#1D1D1F] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={draft.useMobileForWhatsApp}
                        onChange={(e) => {
                          updateDraft({ useMobileForWhatsApp: e.target.checked });
                          clearError('whatsapp');
                        }}
                        className="size-4 rounded border-[#E2E6EC] accent-[#0A2A66]"
                      />
                      <span>Same number on WhatsApp</span>
                    </label>
                  </div>
                </div>

                {!draft.useMobileForWhatsApp && (
                  <div>
                    <label
                      htmlFor="onboard-whatsapp"
                      className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                    >
                      WhatsApp number <span className="text-[#AD5528]">*</span>
                    </label>
                    <input
                      id="onboard-whatsapp"
                      type="tel"
                      value={draft.whatsapp}
                      onChange={(e) => {
                        updateDraft({ whatsapp: e.target.value });
                        clearError('whatsapp');
                      }}
                      aria-invalid={Boolean(stepErrors.whatsapp)}
                      aria-describedby={stepErrors.whatsapp ? 'onboard-whatsapp-error' : undefined}
                      placeholder="+91 98765 43210"
                      className={stepErrors.whatsapp ? inputErrorClass : inputClass}
                    />
                    {stepErrors.whatsapp && (
                      <p id="onboard-whatsapp-error" className="mt-1 text-xs text-[#B42318]">
                        {stepErrors.whatsapp}
                      </p>
                    )}
                  </div>
                )}

                <h3 className="border-t border-[#E2E6EC] pt-5 text-base font-semibold text-[#0A2A66]">Book information</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="onboard-book-title"
                      className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                    >
                      Working book title <span className="text-[#AD5528]">*</span>
                    </label>
                    <input
                      id="onboard-book-title"
                      type="text"
                      value={draft.bookTitle}
                      onChange={(e) => {
                        updateDraft({ bookTitle: e.target.value });
                        clearError('bookTitle');
                      }}
                      aria-invalid={Boolean(stepErrors.bookTitle)}
                      aria-describedby={
                        stepErrors.bookTitle
                          ? 'onboard-book-title-error onboard-book-title-hint'
                          : 'onboard-book-title-hint'
                      }
                      placeholder="e.g. Echoes of Dawn"
                      className={stepErrors.bookTitle ? inputErrorClass : inputClass}
                    />
                    <p id="onboard-book-title-hint" className="mt-1 text-xs text-[#53647C]">
                      A working title is fine — you can finalize it later with our editorial team.
                    </p>
                    {stepErrors.bookTitle && (
                      <p id="onboard-book-title-error" className="mt-1 text-xs text-[#B42318]">
                        {stepErrors.bookTitle}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="onboard-stage"
                      className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                    >
                      Manuscript stage <span className="text-[#AD5528]">*</span>
                    </label>
                    <select
                      id="onboard-stage"
                      value={draft.manuscriptStatus}
                      onChange={(e) => {
                        updateDraft({ manuscriptStatus: e.target.value });
                        clearError('manuscriptStatus');
                      }}
                      aria-invalid={Boolean(stepErrors.manuscriptStatus)}
                      aria-describedby={
                        stepErrors.manuscriptStatus ? 'onboard-stage-error' : undefined
                      }
                      className={stepErrors.manuscriptStatus ? inputErrorClass : inputClass}
                    >
                      <option value="">Select current stage</option>
                      {MANUSCRIPT_STAGES.map((stage) => (
                        <option key={stage.value} value={stage.value}>
                          {stage.label}
                        </option>
                      ))}
                    </select>
                    {stepErrors.manuscriptStatus && (
                      <p id="onboard-stage-error" className="mt-1 text-xs text-[#B42318]">
                        {stepErrors.manuscriptStatus}
                      </p>
                    )}
                  </div>
                </div>

                {/* Progressive Disclosure 1: Optional Manuscript Details */}
                <div className="pt-4 border-t border-[#E2E6EC]">
                  <h3 className="text-sm font-semibold">Additional book details</h3>
                    <div id="onboard-optional-manuscript" className="mt-4 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor="onboard-pen-name"
                            className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                          >
                            Pen name
                          </label>
                          <label className="flex items-center gap-2 text-sm mb-2"><input type="checkbox" checked={usesPenName || Boolean(draft.penName)} onChange={e=>{setUsesPenName(e.target.checked);if(!e.target.checked){updateDraft({penName:''});clearError('penName');}}}/>I publish under a pen name</label>
                          <input
                            id="onboard-pen-name"
                            type="text"
                            value={draft.penName}
                            onChange={(e) => {updateDraft({ penName: e.target.value });clearError('penName');}}
                            aria-required={usesPenName || Boolean(draft.penName)}
                            aria-invalid={Boolean(stepErrors.penName)}
                            placeholder="If applicable"
                            className={inputClass}
                          />
                          {stepErrors.penName&&<p role="alert" className="text-xs text-[#B42318]">{stepErrors.penName}</p>}
                        </div>
                        <div>
                          <label
                            htmlFor="onboard-language"
                            className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                          >
                            Book language
                          </label>
                          <input
                            id="onboard-language"
                            list="onboard-book-languages"
                            type="text"
                            value={draft.language}
                            onChange={(e) => updateDraft({ language: e.target.value })}
                            placeholder="Search or enter language (e.g. English, Hindi)"
                            className={inputClass}
                          />
                          <datalist id="onboard-book-languages">
                            {COMMON_BOOK_LANGUAGES.map((lang) => (
                              <option key={lang} value={lang} />
                            ))}
                          </datalist>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label
                            htmlFor="onboard-genre"
                            className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                          >
                            Genre
                          </label>
                          <select
                            id="onboard-genre"
                            value={draft.genre}
                            onChange={(e) => updateDraft({ genre: e.target.value })}
                            className={inputClass}
                          >
                            <option value="">Select genre</option>
                            {BOOK_GENRES.map((g) => (
                              <option key={g} value={g}>
                                {g}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor="onboard-words"
                            className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                          >
                            Approx. word count
                          </label>
                          <input
                            id="onboard-words"
                            type="text"
                            value={draft.wordCount}
                            onChange={(e) => updateDraft({ wordCount: e.target.value })}
                            placeholder="e.g. 20,000 words"
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="onboard-timeline"
                            className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                          >
                            Target timeline
                          </label>
                          <select
                            id="onboard-timeline"
                            value={draft.publishTimeline}
                            onChange={(e) => updateDraft({ publishTimeline: e.target.value })}
                            className={inputClass}
                          >
                            <option value="">Select timeline</option>
                            {PUBLISH_TIMELINES.map((item) => (
                              <option key={item} value={item}>
                                {item}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="onboard-note"
                          className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                        >
                          Brief notes for your coordinator
                        </label>
                        <textarea
                          id="onboard-note"
                          rows={3}
                          value={draft.manuscriptNote}
                          onChange={(e) => updateDraft({ manuscriptNote: e.target.value })}
                          placeholder="Optional production or cover preferences"
                          className={inputClass}
                        />
                      </div>
                    </div>
                </div>

                {/* Progressive Disclosure 2: Optional Billing Details (Memory Only) */}
                <div className="pt-4 border-t border-[#E2E6EC]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-expanded={showOptionalBilling}
                      aria-controls="onboard-optional-billing"
                      onClick={() => setShowOptionalBilling((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0A2A66] hover:text-[#AD5528] cursor-pointer"
                    >
                      <span>
                        {showOptionalBilling
                          ? 'Hide billing details'
                          : 'Billing details (optional)'}
                      </span>
                      {showOptionalBilling ? (
                        <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>

                    {userProfile?.billingAddress && (
                      <button
                        type="button"
                        onClick={handlePrefillBillingFromProfile}
                        className="text-xs font-medium text-[#AD5528] hover:underline cursor-pointer"
                      >
                        Load saved billing address
                      </button>
                    )}
                  </div>

                  {showOptionalBilling && (
                    <div
                      id="onboard-optional-billing"
                      className="mt-4 rounded-xl bg-[#F5F6F8] border border-[#E2E6EC] p-4 space-y-4"
                    >
                      <p className="text-xs text-[#53647C]">
                        For your privacy, billing addresses are kept in active memory only
                        and are never written to browser storage or URLs.
                      </p>
                      <div>
                        <label
                          htmlFor="onboard-billing-address"
                          className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                        >
                          Billing address
                        </label>
                        <textarea
                          id="onboard-billing-address"
                          rows={2}
                          value={ephemeralBilling.billingAddress}
                          onChange={(e) =>
                            setEphemeralBilling((prev) => ({
                              ...prev,
                              billingAddress: e.target.value,
                            }))
                          }
                          placeholder="Street, City, State, PIN"
                          className={inputClass}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-8 pt-6 border-t border-[#E2E6EC] flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => goToStep(user ? 'plan' : 'signin')}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#E2E6EC] bg-white hover:border-[#0A2A66]/35 px-4 py-2.5 text-sm font-semibold text-[#1D1D1F] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  <span>Back</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleNextFromStep('brief', 'agreement')}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-6 py-3 text-sm font-semibold text-white transition-colors duration-150 cursor-pointer"
                >
                  <span>Continue to agreement</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 5: AGREEMENT-FIRST WORKFLOW & PUBLISHING CART (Phase 03 + Phase 04 Checkout Entry) */}
          {draft.step === 'agreement' && (
            <Suspense
              fallback={
                <AstralinkLoader label="Loading agreement" />
              }
            >
              <AgreementAndCartStep
                draft={draft}
                activePlan={activePlan}
                onBackToReview={() => goToStep('brief')}
                onEditPlan={() => goToStep('plan')}
                
                onOpenCheckout={onNavigate ? () => onNavigate('account') : undefined}
              />
            </Suspense>
          )}
        </div>

        {/* Calm Indicative Order Summary Sidebar */}
        {draft.step !== 'agreement' && <aside className="lg:col-span-4 min-w-0 lg:sticky lg:top-6 space-y-4">
          {activePlan && activeBreakdown && (
            <div className="rounded-2xl bg-white border border-[#E2E6EC] p-6">
              <p className="text-xs font-medium text-[#53647C]">
                Selected plan
              </p>
              <div className="flex items-center gap-3"><PlanPackageIcon planId={activePlan.id} size={36}/><h3 className="mt-1 font-serif text-xl font-bold text-[#0A2A66]">{activePlan.name} Plan</h3></div>
              <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium">What's included (+)</summary><ul className="mt-2 list-disc pl-5 space-y-1">{activePlan.features.map((feature,index)=><li key={index}>{feature}</li>)}</ul></details>
              <p className="text-xs text-[#53647C] mt-0.5">
                {activePlan.comparison.format} · {activePlan.royalty}
              </p>

              <dl className="mt-5 pt-4 border-t border-[#E2E6EC] space-y-2 text-sm font-numeric tabular-nums">
                <div className="flex justify-between text-[#53647C]">
                  <span>Plan price</span>
                  <span className="font-semibold text-[#1D1D1F]">
                    {formatInrAmount(activeBreakdown.baseAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-[#53647C]">
                  <span>Estimated GST (18%)</span>
                  <span className="font-medium text-[#1D1D1F]">
                    {formatInrAmount(activeBreakdown.gstAmount)}
                  </span>
                </div>
                <div className="pt-2.5 border-t border-[#E2E6EC] flex justify-between font-bold">
                  <span className="text-[#0A2A66]">Estimated total</span>
                  <span className="text-[#0A2A66]">
                    {formatInrAmount(activeBreakdown.totalAmount)}
                  </span>
                </div>
              </dl>

              <p className="mt-3 text-[11.5px] text-[#53647C] leading-relaxed">
                Final amount is confirmed in your agreement before payment.
              </p>
            </div>
          )}

          </aside>}
      </div>
    </div>
  );
};
