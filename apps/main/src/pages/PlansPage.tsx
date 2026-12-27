import { AstralinkBusyIcon } from '../components/common/AstralinkLoader';
import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, FlaskConical, RefreshCw } from 'lucide-react';
import {
  ENABLE_PUBLIC_ZERO_TEST_PLAN,
  PUBLIC_ZERO_TEST_PLAN,
  type PageId,
} from '../data/publishingData';
import { useAuth } from '../context/AuthContext';
import { canonicalRequestTarget } from '../features/agreements/stagingConfig';
import {
  loadCanonicalPlans,
  type CanonicalPlan,
} from '../features/agreements/canonicalRequestClient';
import {
  usePublishingPlans,
  resolvePlansCatalogNotice,
  filterPlansBySeries,
} from '../hooks/usePublishingPlans';
import { PlansHero } from '../components/plans/PlansHero';
import { PlanCategoryTabs, PlanSeriesFilter } from '../components/plans/PlanCategoryTabs';
import { PlanSeries } from '../components/plans/PlanSeries';
import { PublishingConfidence } from '../components/plans/PublishingConfidence';
import { PlanComparison } from '../components/plans/PlanComparison';
import { RoyaltyCalculator } from '../components/plans/RoyaltyCalculator';
import { PlansCTA } from '../components/plans/PlansCTA';
import { PlansFAQ } from '../components/plans/PlansFAQ';
import type { PlanSelectionIntent } from '../components/plans/PlanCard';

interface PlansPageProps {
  onSelectPlan: (
    planId: string,
    intent?: PlanSelectionIntent,
    destination?: 'account' | 'publish',
  ) => void;
  onNavigate: (page: PageId) => void;
}

const PLANS_SEO_TITLE = 'Book Publishing Plans & Pricing – Astralink Publishing';
const PLANS_SEO_DESCRIPTION =
  'Explore affordable paperback and eBook publishing plans from Astralink Publishing. Compare pricing, ISBN, cover design, formatting and author royalties.';

export const PlansPage: React.FC<PlansPageProps> = ({ onSelectPlan, onNavigate }) => {
  const { user, authReady } = useAuth();
  const [seriesView, setSeriesView] = useState<PlanSeriesFilter>('print');
  const [internalTestPlan, setInternalTestPlan] = useState<CanonicalPlan | null>(null);
  const { plans, loading, configured, source, syncWarning, fetchError, refresh } =
    usePublishingPlans();

  const infinityPlans = filterPlansBySeries(plans, 'print');
  const elitePlans = filterPlansBySeries(plans, 'ebook');

  useEffect(() => {
    const target = canonicalRequestTarget;
    if (!authReady || !user || !user.emailVerified || !target) {
      setInternalTestPlan(null);
      return;
    }
    let active = true;
    void user
      .getIdToken()
      .then((token) => loadCanonicalPlans(target, token))
      .then((canonicalPlans) => {
        if (!active) return;
        const testPlan = canonicalPlans.find((item) => item.isInternalTestPlan === true) ?? null;
        setInternalTestPlan(testPlan);
      })
      .catch(() => {
        if (active) setInternalTestPlan(null);
      });
    return () => {
      active = false;
    };
  }, [authReady, user]);

  const catalogNotice = resolvePlansCatalogNotice({
    loading,
    configured,
    source,
    syncWarning,
    fetchError,
    planCount: plans.length,
  });

  // Dynamic SEO metadata + Schema.org JSON-LD (BreadcrumbList, Service & Offers)
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const prevTitle = document.title;
    const metaDesc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
    const ogDesc = document.querySelector<HTMLMetaElement>('meta[property="og:description"]');
    const twitterTitle = document.querySelector<HTMLMetaElement>('meta[name="twitter:title"]');
    const twitterDesc = document.querySelector<HTMLMetaElement>(
      'meta[name="twitter:description"]',
    );

    const prevMetaDesc = metaDesc?.content ?? '';
    const prevOgTitle = ogTitle?.content ?? '';
    const prevOgDesc = ogDesc?.content ?? '';
    const prevTwitterTitle = twitterTitle?.content ?? '';
    const prevTwitterDesc = twitterDesc?.content ?? '';

    document.title = PLANS_SEO_TITLE;
    if (metaDesc) metaDesc.content = PLANS_SEO_DESCRIPTION;
    if (ogTitle) ogTitle.content = PLANS_SEO_TITLE;
    if (ogDesc) ogDesc.content = PLANS_SEO_DESCRIPTION;
    if (twitterTitle) twitterTitle.content = PLANS_SEO_TITLE;
    if (twitterDesc) twitterDesc.content = PLANS_SEO_DESCRIPTION;

    const scriptId = 'astralink-plans-jsonld';
    const existingScript = document.getElementById(scriptId);
    if (existingScript) existingScript.remove();

    const jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            {
              '@type': 'ListItem',
              position: 1,
              name: 'Home',
              item: 'https://astralink.in/',
            },
            {
              '@type': 'ListItem',
              position: 2,
              name: 'Our Publishing Plans',
              item: 'https://astralink.in/plans',
            },
          ],
        },
        {
          '@type': 'Service',
          name: 'Book Publishing Plans',
          serviceType: 'Book Publishing Services',
          description: PLANS_SEO_DESCRIPTION,
          url: 'https://astralink.in/plans',
          provider: {
            '@type': 'Organization',
            '@id': 'https://astralink.in/#organization',
            name: 'Astralink Publishing',
            url: 'https://astralink.in/',
          },
          areaServed: {
            '@type': 'Country',
            name: 'India',
          },
          hasOfferCatalog: {
            '@type': 'OfferCatalog',
            name: 'Astralink Publishing Plans',
            itemListElement: plans.map((plan) => ({
              '@type': 'Offer',
              name: `${plan.name} Publishing Plan`,
              description: `${plan.subtitle} — ${plan.bestFor}.`,
              price: String(plan.priceNumeric),
              priceCurrency: plan.currencyCode || 'INR',
              url: 'https://astralink.in/plans',
              availability: 'https://schema.org/InStock',
              itemOffered: {
                '@type': 'Service',
                name: `${plan.name} (${plan.comparison.format})`,
              },
            })),
          },
        },
      ],
    };

    const script = document.createElement('script');
    script.id = scriptId;
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify(jsonLd);
    document.head.appendChild(script);

    return () => {
      document.title = prevTitle;
      if (metaDesc && prevMetaDesc) metaDesc.content = prevMetaDesc;
      if (ogTitle && prevOgTitle) ogTitle.content = prevOgTitle;
      if (ogDesc && prevOgDesc) ogDesc.content = prevOgDesc;
      if (twitterTitle && prevTwitterTitle) twitterTitle.content = prevTwitterTitle;
      if (twitterDesc && prevTwitterDesc) twitterDesc.content = prevTwitterDesc;
      document.getElementById(scriptId)?.remove();
    };
  }, [plans]);

  return (
    <div className="bg-[#F5F8FC] text-[#1D1D1F]">
      {/* Concise Editorial Hero & Quiet Trust Strip */}
      <PlansHero />

      {/* Simple Category Controls + Tool Jump Links */}
      <PlanCategoryTabs
        activeView={seriesView}
        onChangeView={setSeriesView}

      />

      {/* Honest Catalogue State Notice (loading, unavailable, or fallback rates) */}
      {catalogNotice && catalogNotice.tone !== 'info' && (
        <div
          role="status"
          aria-live="polite"
          className="border-b border-[#E2E6EC] bg-white"
        >
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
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
                onClick={() => void refresh()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E6EC] bg-[#F5F6F8] hover:border-[#0A2A66]/35 text-[#0A2A66] font-semibold transition-colors duration-150 cursor-pointer disabled:opacity-60"
              >
                {loading ? <AstralinkBusyIcon /> : <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>Retry</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Minimal ₹0 Live Testing Plan (controlled by ENABLE_PUBLIC_ZERO_TEST_PLAN) */}
      {ENABLE_PUBLIC_ZERO_TEST_PLAN && (
        <section
          id="public-zero-test-plan"
          aria-labelledby="public-zero-test-plan-title"
          className="border-b border-[#E2E6EC] bg-white py-6"
        >
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col gap-4 rounded-2xl border border-[#C7D7F5] bg-[#F7FAFD] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E6C5AE] bg-[#FDF5EF] px-2.5 py-0.5 text-[11px] font-semibold text-[#9A4B1E]">
                    <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                    {PUBLIC_ZERO_TEST_PLAN.badgeText}
                  </span>
                  <h2
                    id="public-zero-test-plan-title"
                    className="font-sans text-lg font-semibold text-[#0A2A66]"
                  >
                    {PUBLIC_ZERO_TEST_PLAN.name}
                  </h2>
                  <span className="text-lg font-bold tabular-nums text-[#0A2A66]">
                    {PUBLIC_ZERO_TEST_PLAN.price}
                  </span>
                </div>
                <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#53647C]">
                  {PUBLIC_ZERO_TEST_PLAN.features.map((item) => (
                    <li key={item} className="inline-flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-[#0A2A66]" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={() => onSelectPlan(PUBLIC_ZERO_TEST_PLAN.id, 'buy', 'publish')}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0A2A66] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#133575] cursor-pointer"
              >
                <span>{PUBLIC_ZERO_TEST_PLAN.ctaLabel}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Plan Series */}
      <div
        key={seriesView}
        className="transition-opacity duration-150 motion-reduce:transition-none"
      >
        {(seriesView === 'all' || seriesView === 'print') && (
          <PlanSeries
            id="infinity-series"
            eyebrow="Infinity Series"
            title="Paperback & eBook Publishing"
            plans={infinityPlans}
            columns={3}
            onSelectPlan={onSelectPlan}
          />
        )}

        {(seriesView === 'all' || seriesView === 'ebook') && (
          <PlanSeries
            id="elite-series"
            eyebrow="Elite Series"
            title="eBook Publishing"
            plans={elitePlans}
            columns={2}
            withTopDivider={seriesView === 'all'}
            onSelectPlan={onSelectPlan}
          />
        )}
      </div>

      {/* Server-authorized ₹0 Internal Test Plan (visible only to allowlisted testers in non-production) */}
      {internalTestPlan && internalTestPlan.planId !== PUBLIC_ZERO_TEST_PLAN.id && (
        <section
          id="internal-test-plan"
          aria-labelledby="internal-test-plan-title"
          className="border-t border-[#E2E6EC] bg-white py-12"
        >
          <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="rounded-2xl border border-[#0A2A66]/20 bg-[#F7FAFD] p-6 sm:p-8 shadow-sm">
              <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-3 max-w-2xl">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#AD5528]">
                    <FlaskConical className="w-4 h-4" aria-hidden="true" />
                    <span>Authorized Non-Production Test Plan · {internalTestPlan.planId}</span>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-3">
                    <h2
                      id="internal-test-plan-title"
                      className="font-serif text-2xl sm:text-3xl font-bold text-[#0A2A66]"
                    >
                      {internalTestPlan.planName}
                    </h2>
                    <span className="text-2xl font-bold tabular-nums text-[#0A2A66]">
                      {new Intl.NumberFormat('en-IN', {
                        style: 'currency',
                        currency: 'INR',
                        maximumFractionDigits: 0,
                      }).format(internalTestPlan.basePricePaise / 100)}
                    </span>
                  </div>
                  <p className="text-sm text-[#53647C] leading-relaxed">
                    Visible only to authorized test accounts in this non-production preview. Runs the complete publishing request, Admin review, publisher &amp; author digital signatures, zero-due test settlement, and Author Project Workspace without Zoho Payments or GST invoicing.
                  </p>
                  {Array.isArray(internalTestPlan.includedServices) &&
                    internalTestPlan.includedServices.length > 0 && (
                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-sm text-[#1D1D1F]">
                        {internalTestPlan.includedServices.slice(0, 6).map((service) => (
                          <li key={service} className="flex items-start gap-2">
                            <Check
                              className="w-4 h-4 mt-0.5 shrink-0 text-[#0A2A66]"
                              aria-hidden="true"
                            />
                            <span>{service}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  <p className="text-xs text-[#53647C]">
                    Includes {internalTestPlan.includedAuthorCopies} complimentary author copies ·{' '}
                    {internalTestPlan.publishingTimeline}
                  </p>
                </div>

                <div className="flex flex-col gap-2.5 lg:min-w-[240px]">
                  <button
                    type="button"
                    onClick={() => onSelectPlan(internalTestPlan.planId, 'buy', 'publish')}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#0A2A66] px-5 py-3 text-sm font-semibold text-white hover:bg-[#133575] transition-colors cursor-pointer"
                  >
                    <span>Start ₹0 Test Journey</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('account')}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[#E2E6EC] bg-white px-4 py-2.5 text-sm font-semibold text-[#0A2A66] hover:bg-[#F5F6F8] transition-colors cursor-pointer"
                  >
                    Open My Account
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Author Guarantees & Clear Pricing Disclosure */}
      <PublishingConfidence />

      {/* Side-by-Side Comparison (Progressive Disclosure) */}
      <PlanComparison plans={plans} onSelectPlan={onSelectPlan} />

      {/* Royalty Calculator (Progressive Breakdown Disclosure) */}
      <RoyaltyCalculator />

      {/* Free Consultation & FAQs */}
      <PlansFAQ onNavigate={onNavigate} />
      <PlansCTA onSelectPlan={onSelectPlan} onNavigate={onNavigate} />
    </div>
  );
};
