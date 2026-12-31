import { AstralinkLoader } from './components/common/AstralinkLoader';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { motion, MotionConfig } from 'motion/react';
import {
  ArrowUpRight,
  Phone,
  Mail,
  UserCheck,
  Lock,
} from 'lucide-react';
import { AstralIcon } from './components/icons';
import type { PageId } from './data/publishingData';
import { usePublishingPlans } from './hooks/usePublishingPlans';
import { HomeServices, HomeJourney, HomePublishedBooks, HomePlans, HomeTestimonials, HomeMoneyBackGuarantee } from './components/home/HomeEditorialSections';
import { MoneyBackGuaranteeStamp } from './components/home/MoneyBackGuaranteeStamp';
import { HeroEditorialPortrait } from './components/HeroEditorialPortrait';
import { WritingChallengeHomepageSpotlight } from './components/challenges/WritingChallengesPublicExperience';
import { SiteHeader } from './components/SiteHeader';
import { WhatsAppButton } from './components/WhatsAppButton';
import { SiteFooter } from './components/SiteFooter';
import { MobileBottomNav } from './components/MobileBottomNav';
import { useHeaderScroll, useNavigationLayout } from './hooks/useNavigationLayout';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { useAuth } from './context/AuthContext';
import {
  submitPublicForm,
  generateIdempotentSubmissionId,
} from './services/publicSubmissionService';
import { isMovedPage, movedApps, movedPageUrl, pagePaths as PAGE_PATHS } from './lib/splitNavigation';
import { ACCOUNT_PUBLISHING_PATH, publishingPlanHref, publishingSignInHref } from './lib/unifiedAccountRoutes';

// Resilient lazy loader: retries transient module fetch failures before surfacing an error
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  chunkKey: string
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const storageKey = `astralink_chunk_reload_${chunkKey}`;
    let lastError: unknown;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const mod = await factory();
        try {
          window.sessionStorage.removeItem(storageKey);
        } catch {
          // Ignore storage access restrictions
        }
        return mod;
      } catch (err) {
        lastError = err;
        const message = err instanceof Error ? err.message : String(err);
        const isFetchError =
          message.includes('Failed to fetch dynamically imported module') ||
          message.includes('Importing a module script failed') ||
          message.includes('error loading dynamically imported module') ||
          message.includes('Loading chunk');

        if (!isFetchError) {
          throw err;
        }

        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
        }
      }
    }

    if (typeof window !== 'undefined') {
      let hasReloaded = false;
      try {
        hasReloaded = window.sessionStorage.getItem(storageKey) === '1';
        if (!hasReloaded) {
          window.sessionStorage.setItem(storageKey, '1');
        }
      } catch {
        // Ignore storage restrictions
      }
      if (!hasReloaded) {
        window.location.reload();
        return new Promise<{ default: T }>(() => {});
      }
    }

    throw lastError;
  });
}

// Route-level code splitting so public homepage loads without Admin Workspace or PDF chunks
const loadPlansPage = () => import('./pages/PlansPage').then((m) => ({ default: m.PlansPage }));
const PlansPage = lazyWithRetry(loadPlansPage, 'PlansPage');
const ProcessPage = lazyWithRetry(
  () => import('./pages/ProcessPage').then((m) => ({ default: m.ProcessPage })),
  'ProcessPage'
);
const AboutPage = lazyWithRetry(
  () => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })),
  'AboutPage'
);
const FaqPage = lazyWithRetry(
  () => import('./pages/FaqPage').then((m) => ({ default: m.FaqPage })),
  'FaqPage'
);
const ContactPage = lazyWithRetry(
  () => import('./pages/ContactPage').then((m) => ({ default: m.ContactPage })),
  'ContactPage'
);
const loadPublishWithUsPage = () => import('./pages/PublishWithUsPage').then((m) => ({ default: m.PublishWithUsPage }));
const PublishWithUsPage = lazyWithRetry(loadPublishWithUsPage, 'PublishWithUsPage');
const PrivacyPolicyPage = lazyWithRetry(
  () => import('./pages/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage })),
  'PrivacyPolicyPage'
);
const TermsAndConditionsPage = lazyWithRetry(
  () => import('./pages/TermsAndConditionsPage').then((m) => ({ default: m.TermsAndConditionsPage })),
  'TermsAndConditionsPage'
);
const loadAccountPage = () => import('./pages/AccountPage').then((m) => ({ default: m.AccountPage }));
const AccountPage = lazyWithRetry(loadAccountPage, 'AccountPage');
const OurAuthorsPage = lazyWithRetry(() => import('./pages/OurAuthorsPage').then(m => ({ default: m.OurAuthorsPage })), 'OurAuthorsPage');
const VerifyCertificatePage = lazyWithRetry(
  () => import('./pages/VerifyCertificatePage'),
  'VerifyCertificatePage'
);
const PublicAgreementSigningPage = lazyWithRetry(
  () => import('./pages/PublicAgreementSigningPage'),
  'PublicAgreementSigningPage'
);

function hasDirectAgreementTokenInLocation(): boolean {
  if (typeof window === 'undefined') return false;
  if (
    /\/(?:agreement|agreements|author-agreement|publishing-agreement|sign-agreement)\/[A-Za-z0-9_-]{20,120}/i.test(
      window.location.pathname,
    )
  ) {
    return true;
  }
  if (/(?:agreement|agreements|sign-agreement)\/[A-Za-z0-9_-]{20,120}/i.test(window.location.hash)) {
    return true;
  }
  const qTok = new URLSearchParams(window.location.search).get('token') ?? '';
  return /^[A-Za-z0-9_-]{20,120}$/.test(qTok.trim());
}
const WritingChallengesPublicPage = lazyWithRetry(
  () => import('./components/challenges/WritingChallengesPublicExperience'),
  'WritingChallengesPublicPage'
);
const ConsultationModal = lazyWithRetry(
  () => import('./components/EditorialModals').then((m) => ({ default: m.ConsultationModal })),
  'ConsultationModal'
);
const LegalDocumentModal = lazyWithRetry(
  () => import('./components/EditorialModals').then((m) => ({ default: m.LegalDocumentModal })),
  'LegalDocumentModal'
);
const AuthPage = lazyWithRetry(
  () => import('./components/auth/AuthModal').then((m) => ({ default: m.AuthPage })),
  'AuthPage'
);

const prefetchableRoutes: Partial<Record<PageId, () => Promise<unknown>>> = {
  plans: loadPlansPage,
  publish: loadPublishWithUsPage,
  account: loadAccountPage,
};

function prefetchRoute(page: PageId) {
  const connection = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (connection?.saveData || connection?.effectiveType?.includes('2g')) return;
  const load = prefetchableRoutes[page];
  if (load) void load().catch(() => { /* The route loader handles navigation errors. */ });
}

const RouteLoadingFallback: React.FC<{ variant?: 'admin' | 'public' }> = ({
  variant = 'public',
}) => (
  <div
    className={`min-h-[60vh] flex items-center justify-center ${
      variant === 'admin' ? 'bg-[#F5F6F8] text-[#475569]' : 'bg-[#F7FAFD] text-[#53647C]'
    }`}
  >
    <AstralinkLoader />
  </div>
);

const PAGE_TITLES: Record<PageId, string> = {
  home: 'Astralink Publishing',
  plans: 'Book Publishing Plans & Pricing – Astralink Publishing',
  bookstore: 'Bookstore | Astralink Publishing',
  authors: 'Our Authors | Astralink Publishing',
  process: 'Publishing Process | Astralink Publishing',
  about: 'About Us | Astralink Publishing',
  faq: 'FAQs | Astralink Publishing',
  contact: 'Contact Us | Astralink Publishing',
  publish: 'Publish With Us | Astralink Publishing',
  account: 'Author Dashboard | Astralink Publishing',
  portal: 'Author Royalty Portal | Astralink Publishing',
  admin: 'Mission Control | Astralink Publishing',
  agreement: 'Digital Publishing Agreement | Astralink Publishing',
  privacy: 'Privacy Policy | Astralink Publishing',
  terms: 'Terms & Conditions | Astralink Publishing',
  verify: 'Verify Publication Certificate | Astralink Publishing',
  'writing-challenges': 'Writing Challenges & Anthologies | Astralink Publishing',
};

function matchSlugToPageId(rawSlug: string): PageId | null {
  const slug = rawSlug.replace(/^[/#]+|\/+$/g, '').toLowerCase();
  if (!slug || slug === 'home' || slug === 'index.html') return 'home';
  switch (slug) {
    case 'plans':
    case 'our-plans':
    case 'publishing-plans':
    case 'packages':
      return 'plans';
    case 'bookstore':
    case 'books':
    case 'store':
    case 'catalog':
      return 'bookstore';
    case 'authors':
    case 'our-authors':
    case 'published-authors':
      return 'authors';
    case 'process':
    case 'our-process':
    case 'how-it-works':
    case 'publishing-process':
      return 'process';
    case 'about':
    case 'about-us':
      return 'about';
    case 'faq':
    case 'faqs':
      return 'faq';
    case 'contact':
    case 'contact-us':
      return 'contact';
    case 'publish':
    case 'publish-with-us':
    case 'start-publishing':
      return 'publish';
    case 'account':
    case 'login':
    case 'signin':
    case 'sign-in':
    case 'register':
    case 'signup':
    case 'my-orders':
    case 'orders':
      return 'account';
    case 'portal':
    case 'author-portal':
    case 'royalty-portal':
    case 'author-login':
      return 'portal';
    case 'mission-control':
      return 'admin';
    case 'agreement':
    case 'agreements':
    case 'author-agreement':
    case 'publishing-agreement':
    case 'sign-agreement':
      return 'agreement';
    case 'privacy':
    case 'privacy-policy':
      return 'privacy';
    case 'terms':
    case 'terms-and-conditions':
      return 'terms';
    case 'verify':
    case 'verify-certificate':
    case 'certificate-verification':
      return 'verify';
    case 'writing-challenges':
    case 'writing-challenge':
      return 'writing-challenges';
    default:
      return null;
  }
}

// Only the isolated launcher uses a non-root development base.
function previewRoutePath(path: string): string {
  const base = import.meta.env.MODE === 'browser-test' ? import.meta.env.BASE_URL : '/';
  return base === '/_workspace/app/main/' ? base.slice(0,-1) + path : path;
}

function readChallengeSlugFromLocation(): string {
  if (typeof window === 'undefined') return '';
  const pathMatch = window.location.pathname.match(/\/writing-challenges\/([^/?#]+)/i);
  if (pathMatch?.[1]) {
    try { return decodeURIComponent(pathMatch[1]); } catch { return pathMatch[1]; }
  }
  const hashMatch = window.location.hash.match(/\/writing-challenges\/([^/?#]+)/i);
  if (hashMatch?.[1]) {
    try { return decodeURIComponent(hashMatch[1]); } catch { return hashMatch[1]; }
  }
  return '';
}

function resolvePageFromLocation(): PageId {
  if (typeof window === 'undefined') return 'home';

  const params = new URLSearchParams(window.location.search);
  const queryTarget =
    params.get('page') || params.get('section') || params.get('portal') || params.get('access') || '';
  if (queryTarget) {
    const matchedQuery = matchSlugToPageId(queryTarget);
    if (matchedQuery) return matchedQuery;
  }

  const hashSlug = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  if (hashSlug) {
    const hashSegments = hashSlug.split('/').filter(Boolean);
    if (hashSegments.length >= 2 && matchSlugToPageId(hashSegments[0]) === 'authors') {
      return 'authors';
    }
    if (hashSegments.length >= 2 && matchSlugToPageId(hashSegments[0]) === 'agreement') {
      return 'agreement';
    }
    if (hashSegments.length >= 2 && matchSlugToPageId(hashSegments[0]) === 'verify') {
      return 'verify';
    }
    if (hashSegments.length >= 2 && matchSlugToPageId(hashSegments[0]) === 'writing-challenges') {
      return 'writing-challenges';
    }
    const matchedHash = matchSlugToPageId(hashSlug);
    if (matchedHash) return matchedHash;
  }

  const cleanPath = (import.meta.env.MODE === 'browser-test' && import.meta.env.BASE_URL === '/_workspace/app/main/'
    ? window.location.pathname.replace(/^\/_workspace\/app\/main(?=\/|$)/, '')
    : window.location.pathname).replace(/\/+$/, '');
  const matchedFull = matchSlugToPageId(cleanPath);
  if (matchedFull) return matchedFull;

  const segments = cleanPath.split('/').filter(Boolean);
  if (segments.length > 0) {
    const firstMatched = matchSlugToPageId(segments[0]);
    if (firstMatched === 'agreement') return 'agreement';
    if (firstMatched === 'authors') return 'authors';
    if (firstMatched === 'verify') return 'verify';
    if (firstMatched === 'writing-challenges') return 'writing-challenges';
  }

  const lastSegment = segments.pop() || '';
  const matchedSegment = matchSlugToPageId(lastSegment);
  if (matchedSegment) return matchedSegment;

  return 'home';
}

export default function App() {
  const [currentPage, setCurrentPage] = useState<PageId>(() => resolvePageFromLocation());
  const [challengeSlug, setChallengeSlug] = useState<string>(() => readChallengeSlugFromLocation());
  const [preselectedPlanId, setPreselectedPlanId] = useState<string | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    const plan = new URLSearchParams(window.location.search).get('plan')?.trim();
    return plan || undefined;
  });
  const [preselectedPlanIntent, setPreselectedPlanIntent] = useState<'buy' | 'enquire'>(() => {
    if (typeof window === 'undefined') return 'enquire';
    const mode = new URLSearchParams(window.location.search).get('mode')?.trim().toLowerCase();
    return mode === 'buy' ? 'buy' : 'enquire';
  });

  const [consultationOpen, setConsultationOpen] = useState(false);
  const [consultationPlan, setConsultationPlan] = useState<string | undefined>(undefined);
  const [legalDoc, setLegalDoc] = useState<'terms' | 'privacy' | 'refund' | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const { isScrolled, headerHidden, showWhatsAppFab } = useHeaderScroll(currentPage);
  const [footerVisible, setFooterVisible] = useState(false);
  const { isDesktopNav } = useNavigationLayout();
  const { authReady, authModalOpen, openAuthModal, closeAuthModal, user, userProfile } = useAuth();
  const accountName = user ? (userProfile?.displayName || user.displayName || 'Account').trim().split(/\s+/)[0] || 'Account' : undefined;
  const isSignInPage = currentPage === 'account' && !user;
  const isUnifiedAccount = currentPage === 'account' && Boolean(user);
  const isAuthScreen = isSignInPage || authModalOpen;
  useEffect(() => {
    if (isSignInPage || isUnifiedAccount || authModalOpen) { setFooterVisible(false); return; }
    const footer = document.getElementById('site-footer');
    if (!footer) return;
    const check = () => {
      const rect = footer.getBoundingClientRect();
      setFooterVisible(rect.top < window.innerHeight && rect.bottom > 0);
    };
    check();
    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(entries => setFooterVisible(entries[0]?.isIntersecting ?? false));
      observer.observe(footer);
      return () => observer.disconnect();
    }
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => { window.removeEventListener('scroll', check); window.removeEventListener('resize', check); };
  }, [isSignInPage, isUnifiedAccount, authModalOpen, currentPage]);
  const publishingCatalogue = usePublishingPlans(
    currentPage === 'home' ||
      (currentPage === 'account' && Boolean(user && preselectedPlanIntent === 'buy' && preselectedPlanId)),
  );
  const [homeContactForm, setHomeContactForm] = useState({
    name: '',
    phone: '',
    email: '',
    message: '',
  });
  const [homeContactSubmitting, setHomeContactSubmitting] = useState(false);
  const [homeContactSubmitted, setHomeContactSubmitted] = useState(false);
  const [homeContactRefId, setHomeContactRefId] = useState('');
  const [homeContactError, setHomeContactError] = useState<string | null>(null);

  const pendingHomeInquiryIdRef = useRef<string | null>(null);

  const handleHomeContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (homeContactSubmitting) return;
    setHomeContactError(null);

    const trimmedName = homeContactForm.name.trim();
    const cleanedPhone = homeContactForm.phone.replace(/\D/g, '');
    const trimmedEmail = homeContactForm.email.trim();
    const trimmedMessage = homeContactForm.message.trim();

    if (!trimmedName) {
      setHomeContactError('Please enter your full name.');
      return;
    }
    if (cleanedPhone.length < 10) {
      setHomeContactError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setHomeContactError('Please enter a valid email address.');
      return;
    }
    if (!trimmedMessage) {
      setHomeContactError('Please write your message.');
      return;
    }

    setHomeContactSubmitting(true);
    if (!pendingHomeInquiryIdRef.current) {
      pendingHomeInquiryIdRef.current = generateIdempotentSubmissionId('AST-INQ');
    }
    const inquiryId = pendingHomeInquiryIdRef.current;

    try {
      const firestorePayload = {
        inquiryId,
        type: 'Home Page Quick Contact Form',
        name: trimmedName,
        phone: cleanedPhone,
        email: trimmedEmail,
        message: trimmedMessage,
        status: 'New',
        timestamp: new Date().toISOString(),
      };

      const result = await submitPublicForm({
        submissionId: inquiryId,
        emailSubject: `New Home Page Inquiry (${inquiryId}) - ${trimmedName}`,
        fromName: 'Astralink Home Contact Desk',
        replyTo: trimmedEmail,
        firestorePayload,
        emailPayload: {
          inquiry_id: inquiryId,
          name: trimmedName,
          phone: `+91 ${cleanedPhone}`,
          email: trimmedEmail,
          message: trimmedMessage,
        },
      });

      if (!result.ok) {
        setHomeContactError(
          result.errorMessage ||
            'Unable to send your message right now. Your details are preserved — please retry or reach us on WhatsApp.'
        );
        return;
      }

      pendingHomeInquiryIdRef.current = null;
      setHomeContactRefId(inquiryId);
      setHomeContactSubmitted(true);
    } catch {
      setHomeContactError(
        'Unable to send your message right now. Please try again or reach us on WhatsApp at +91 73750 70711.'
      );
    } finally {
      setHomeContactSubmitting(false);
    }
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    setMobileMenuOpen(false);
    setMoreMenuOpen(false);

    if (typeof document !== 'undefined') {
      document.title = PAGE_TITLES[currentPage] || 'Astralink Publishing';
      const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (canonicalEl && typeof window !== 'undefined') {
        const path = PAGE_PATHS[currentPage] || '/';
        canonicalEl.href = `https://astralink.in${path === '/' ? '/' : path}`;
      }
    }
  }, [currentPage]);

  useEffect(() => {
    if (isDesktopNav) {
      setMobileMenuOpen(false);
    } else {
      setMoreMenuOpen(false);
    }
  }, [isDesktopNav]);

  useEffect(() => {
    const syncRouteFromBrowser = () => {
      if (authModalOpen) closeAuthModal();
      const query = new URLSearchParams(window.location.search);
      setPreselectedPlanId(query.get('plan') ?? undefined);
      setPreselectedPlanIntent(query.get('mode') === 'buy' ? 'buy' : 'enquire');
      setChallengeSlug(readChallengeSlugFromLocation());
      setCurrentPage(resolvePageFromLocation());
    };
    window.addEventListener('popstate', syncRouteFromBrowser);
    window.addEventListener('hashchange', syncRouteFromBrowser);
    return () => {
      window.removeEventListener('popstate', syncRouteFromBrowser);
      window.removeEventListener('hashchange', syncRouteFromBrowser);
    };
  }, [authModalOpen, closeAuthModal]);

  const navigateTo = (page: PageId) => {
    if (authModalOpen) closeAuthModal();
    if (page === 'bookstore') {
      window.location.assign(PAGE_PATHS.authors);
      return;
    }
    if (page === 'admin') {
      const target = movedPageUrl('admin', new URL(window.location.href)) || '/admin/';
      window.location.assign(target);
      return;
    }
    if (page === 'portal') {
      if (user) {
        const target = ACCOUNT_PUBLISHING_PATH;
        window.location.assign(target);
        return;
      }
      if (typeof window !== 'undefined') {
        window.history.pushState({}, '', '/account?next=' + encodeURIComponent(ACCOUNT_PUBLISHING_PATH));
      }
      setCurrentPage('account');
      return;
    }
    if (page !== 'publish') {setPreselectedPlanId(undefined);setPreselectedPlanIntent('enquire');}
    if (page === 'writing-challenges') setChallengeSlug('');
    if (typeof window !== 'undefined') {
      const targetPath = previewRoutePath(PAGE_PATHS[page] || '/');
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    }
    setCurrentPage(page);
  };

  const handleSelectPlanForPublish = (
    planId: string,
    intent: 'buy' | 'enquire' = 'enquire',
    destination: 'account' | 'publish' = 'publish',
  ) => {
    const resolvedIntent: 'buy' | 'enquire' = planId === 'unsure' ? 'enquire' : intent;
    if (resolvedIntent === 'buy' && planId && /^[a-z0-9_-]{1,32}$/i.test(planId) && planId !== 'unsure') {
      const portalTarget = publishingPlanHref(planId.toLowerCase());
      if (typeof window !== 'undefined') {
        window.location.assign(user ? portalTarget : publishingSignInHref(portalTarget, window.location.origin));
        return;
      }
    }
    setPreselectedPlanId(planId);
    setPreselectedPlanIntent(resolvedIntent);
    if (typeof window !== 'undefined') {
      const targetPath = previewRoutePath(PAGE_PATHS[destination]);
      const params = new URLSearchParams();
      if (planId && /^[a-z0-9_-]{1,32}$/i.test(planId)) {
        params.set('plan', planId.toLowerCase());
      }
      params.set('mode', resolvedIntent);
      const nextUrl = `${targetPath}?${params.toString()}`;
      if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
        window.history.pushState({}, '', nextUrl);
      }
    }
    setCurrentPage(destination);
  };

  const openConsultationWithPlan = (planName?: string) => {
    setConsultationPlan(planName);
    setConsultationOpen(true);
  };

  useEffect(() => {
    if (currentPage === 'bookstore') {
      // Retired storefront links open the public author directory without forwarding account parameters.
      window.location.replace(PAGE_PATHS.authors);
      return;
    }
    if (currentPage === 'admin') {
      const target = movedPageUrl('admin', new URL(window.location.href)) || '/admin/';
      window.location.replace(target);
      return;
    }
    if (currentPage === 'portal') {
      if (!authReady) return;
      if (user) {
        const target = ACCOUNT_PUBLISHING_PATH;
        window.location.replace(target);
      } else {
        window.history.replaceState({}, '', '/account?next=' + encodeURIComponent(ACCOUNT_PUBLISHING_PATH));
        setCurrentPage('account');
      }
      return;
    }
    if (currentPage === 'agreement' && hasDirectAgreementTokenInLocation()) {
      return;
    }
    if (!isMovedPage(currentPage)) return;
    const target = movedPageUrl(currentPage, new URL(window.location.href));
    if (target) window.location.replace(target);
  }, [currentPage, authReady, user]);

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`min-h-screen bg-white text-[#0A2A66] flex flex-col selection:bg-[#CE6C2F] selection:text-white ${isDesktopNav || isUnifiedAccount || isAuthScreen ? '' : 'pb-[calc(66px+env(safe-area-inset-bottom))]'}`}
      >
      {!isUnifiedAccount && !isAuthScreen && (
        <SiteHeader
          accountName={accountName}
          currentPage={currentPage}
          isScrolled={isScrolled}
          headerHidden={currentPage !== 'account' && !authModalOpen && headerHidden}
          mobileMenuOpen={mobileMenuOpen}
          isDesktopNav={isDesktopNav}
          moreMenuOpen={moreMenuOpen}
          onSetMoreMenuOpen={setMoreMenuOpen}
          onNavigate={navigateTo}
          onPrefetch={prefetchRoute}
        />
      )}

      {/* PAGE ROUTER CONTENT WITH MOTION PAGE TRANSITIONS */}
      {authModalOpen && (
        <Suspense fallback={<AstralinkLoader variant="full" label="Loading sign-in…" />}>
          <AuthPage />
        </Suspense>
      )}
      <main
        hidden={authModalOpen}
        className={
          authModalOpen
            ? 'hidden'
            : isUnifiedAccount || isSignInPage
              ? 'flex flex-1 flex-col'
              : currentPage === 'account'
                ? 'flex flex-1 flex-col pt-[65px] min-[900px]:pt-[73px]'
                : 'flex-1'
        }
      >
        <div key={currentPage} className={isSignInPage ? 'flex flex-1 flex-col' : undefined}>
            {currentPage !== 'home' && (
              <ErrorBoundary
                key={currentPage}
                sectionName="Page Content"
              >
                <Suspense fallback={<RouteLoadingFallback variant="public" />}>
                  {currentPage === 'plans' && (
                    <PlansPage
                      onSelectPlan={handleSelectPlanForPublish}
                      onNavigate={navigateTo}
                    />
                  )}

                  {currentPage === 'process' && <ProcessPage onNavigate={navigateTo} />}

                  {currentPage === 'about' && <AboutPage onNavigate={navigateTo} />}

                  {currentPage === 'faq' && <FaqPage onNavigate={navigateTo} />}

                  {currentPage === 'contact' && <ContactPage onNavigate={navigateTo} />}

                  {currentPage === 'publish' && (
                    <PublishWithUsPage
                      initialPlanId={preselectedPlanId}
                      initialMode={preselectedPlanIntent}
                      onNavigate={navigateTo}
                    />
                  )}

                  {currentPage === 'account' && (
                    <AccountPage
                      key={user?.uid ?? 'signed-out'}
                      navigate={navigateTo}
                      selectedPlanId={preselectedPlanIntent === 'buy' ? preselectedPlanId : undefined}
                      plans={publishingCatalogue.plans}
                      continuePublishing={planId => handleSelectPlanForPublish(planId, 'buy', 'publish')}
                    />
                  )}
                  {currentPage === 'authors' && <OurAuthorsPage />}

                  {currentPage === 'verify' && <VerifyCertificatePage />}

                  {currentPage === 'writing-challenges' && (
                    <div className="pt-16 sm:pt-20">
                      <WritingChallengesPublicPage
                        slugFromRoute={challengeSlug}
                        signedInUser={user}
                        getBearerToken={user ? () => user.getIdToken() : undefined}
                        onRequireSignIn={(returnUrl) =>
                          openAuthModal({
                            initialMode: 'register',
                            reason: 'Sign in or create your author account to join this writing challenge.',
                            onSuccess: () => {
                              if (typeof window !== 'undefined' && returnUrl) {
                                window.history.replaceState({}, '', returnUrl);
                              }
                            },
                          })
                        }
                      />
                    </div>
                  )}

                  {currentPage === 'agreement' &&
                  (hasDirectAgreementTokenInLocation() ||
                    !(typeof window !== 'undefined' && movedPageUrl('agreement', new URL(window.location.href)))) ? (
                    <PublicAgreementSigningPage />
                  ) : (
                    isMovedPage(currentPage) && (
                      <section className="mx-auto max-w-lg px-6 pb-20 pt-32 text-center">
                        <AstralinkLoader label={'Opening ' + movedApps[currentPage].name + '…'} />
                      </section>
                    )
                  )}

                  {currentPage === 'privacy' && <PrivacyPolicyPage onNavigate={navigateTo} />}

                  {currentPage === 'terms' && <TermsAndConditionsPage onNavigate={navigateTo} />}
                </Suspense>
              </ErrorBoundary>
            )}

            {currentPage === 'home' && (
              <>
                {/* 2. HERO SECTION (SIGNATURE CELESTIAL AURA) */}
                <section aria-labelledby="home-hero-heading" className="relative bg-celestial-aura text-astral-navy pt-24 pb-10 sm:pt-28 sm:pb-12 lg:pt-32 lg:pb-14 overflow-hidden border-b border-astral-ice">
                  <div className="mx-auto max-w-[1200px] px-5 sm:px-8 lg:px-10">
                    <div className="grid items-center gap-7 lg:grid-cols-[1.15fr_1fr] lg:gap-10">
                      <div className="min-w-0 space-y-5">
                        <p className="text-sm font-medium text-astral-copper-hover">INDIA’S NEXT-GEN PUBLISHING PARTNER</p>
                        <h1 id="home-hero-heading" className="font-serif text-[clamp(2.4rem,5.3vw,4rem)] font-semibold leading-[1.12] tracking-[-0.03em]">
                          <span className="block">Ready to hold your book?</span>{' '}
                          <span className="block text-astral-copper-ink">Let’s publish it.</span>
                        </h1>
                        <p className="max-w-[48ch] text-[15px] leading-[1.75] text-astral-slate sm:text-base">Bring your dream of becoming a published author to life with a team that cares about every page. Publish in paperback and eBook, distribute nationwide and globally on leading platforms, and retain 100% author rights and transparent royalties.</p>
                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          <button type="button" onClick={() => navigateTo('publish')} onFocus={() => prefetchRoute('publish')} onPointerEnter={event => { if (event.pointerType === 'mouse') prefetchRoute('publish'); }} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-astral-copper-ink px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-astral-copper-hover motion-reduce:transition-none">
                            Publish your book <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                          </button>
                          <button type="button" onClick={() => navigateTo('plans')} onFocus={() => prefetchRoute('plans')} onPointerEnter={event => { if (event.pointerType === 'mouse') prefetchRoute('plans'); }} className="inline-flex min-h-12 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-astral-navy hover:underline underline-offset-4">Explore plans <ArrowUpRight aria-hidden="true" className="h-4 w-4" /></button>
                        </div>
                        <a href="https://wa.me/917375070711?text=Hello%20Astralink%20Publishing%2C%20I%20would%20like%20a%20free%20WhatsApp%20consultation%20for%20publishing%20my%20book." target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-astral-navy hover:underline underline-offset-4">
                          <AstralIcon name="whatsapp" size={22} /> Talk on WhatsApp
                        </a>
                      </div>
                      <div className="flex min-w-0 items-center justify-center">
                        <HeroEditorialPortrait />
                      </div>
                    </div>
                  </div>
                </section>
                <section aria-label="Publishing commitments" className="border-b border-astral-ice bg-astral-paper">
                  <dl className="mx-auto grid max-w-[1200px] grid-cols-2 gap-x-4 gap-y-5 px-5 py-5 sm:gap-6 sm:px-8 sm:py-6 lg:grid-cols-4 lg:px-10">
                    {([
                      { value: '100%', label: 'Author copyright', icon: 'copyright' },
                      { value: '7–20', label: 'Typical working days, depending on format and approval', icon: 'timeline' },
                      { value: 'Global', label: 'Distribution channels as included in your plan', icon: 'distribution' },
                    ] as const).map(item => (
                      <div key={item.label} className="flex min-w-0 flex-col items-center gap-1 text-center">
                        <dt className="flex items-center justify-center gap-2 font-numeric text-xl font-semibold leading-tight text-astral-navy sm:text-2xl">
                          <AstralIcon name={item.icon} size={28} decorative className="h-6 w-6 sm:h-7 sm:w-7" />
                          {item.value}
                        </dt>
                        <dd className="max-w-[32ch] text-[13px] leading-relaxed text-astral-slate">{item.label}</dd>
                      </div>
                    ))}
                    <div className="flex min-w-0 flex-col items-center gap-1 text-center">
                      <dt className="flex items-center justify-center gap-2 font-numeric text-xl font-semibold leading-tight text-astral-navy sm:text-2xl">
                        <MoneyBackGuaranteeStamp compact className="h-7 w-7 sm:h-8 sm:w-8" />
                        15-Day
                      </dt>
                      <dd className="max-w-[32ch] text-[13px] leading-relaxed text-astral-slate">100% Money-Back Guarantee</dd>
                    </div>
                  </dl>
                </section>

                {/* 3. DISTRIBUTION BAR */}
                <section className="relative overflow-hidden border-b border-astral-ice bg-astral-paper">
                  <div className="relative z-10 max-w-[1200px] mx-auto px-5 sm:px-8 lg:px-10 py-7 flex flex-col items-center justify-center text-center gap-5">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-astral-slate">
                      Available Across Major Bookstores
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-x-8 sm:gap-x-10 gap-y-5">
                      <img
                        src="/assets/aistudio/amazon-png-logo-vector-6695_364e1a8a.png"
                        alt="Amazon.in"
                        className="h-7 sm:h-8 w-auto object-contain mix-blend-multiply opacity-85 hover:opacity-100 transition-opacity"
                      />
                      <span aria-hidden="true" className="hidden sm:block w-px h-5 bg-astral-slate/20" />
                      <img
                        src="/assets/aistudio/flipkart2_d885fc1c.png"
                        alt="Flipkart"
                        className="h-8 sm:h-9 w-auto object-contain mix-blend-multiply opacity-85 hover:opacity-100 transition-opacity"
                      />
                      <span aria-hidden="true" className="hidden sm:block w-px h-5 bg-astral-slate/20" />
                      <img
                        src="/assets/aistudio/kindle_10fd08e1.png"
                        alt="Amazon Kindle Worldwide"
                        className="h-6 sm:h-7 w-auto object-contain mix-blend-multiply opacity-85 hover:opacity-100 transition-opacity"
                      />
                      <span aria-hidden="true" className="hidden sm:block w-px h-5 bg-astral-slate/20" />
                      <img
                        src="/assets/aistudio/google_play_books_4b5d0f08.png"
                        alt="Google Play Books"
                        className="h-9 sm:h-10 w-auto object-contain mix-blend-multiply opacity-85 hover:opacity-100 transition-opacity"
                      />
                    </div>
                  </div>
                </section>

                {/* Active Writing Challenge Spotlight (auto-shown only when showFlyerOnHomepage is enabled) */}
                <WritingChallengeHomepageSpotlight
                  onOpenChallenges={(slug) => {
                    const target = slug
                      ? `/writing-challenges/${encodeURIComponent(slug)}`
                      : '/writing-challenges';
                    if (typeof window !== 'undefined') {
                      window.history.pushState({}, '', previewRoutePath(target));
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                    setChallengeSlug(slug || '');
                    setCurrentPage('writing-challenges');
                  }}
                />

                {/* Editorial services, shared journey and public catalogue */}
                <HomeServices onNavigate={navigateTo} />
                <HomeJourney onNavigate={navigateTo} />
                <HomePublishedBooks onNavigate={navigateTo} />
                <HomePlans catalogue={publishingCatalogue} onNavigate={navigateTo} onSelectPlan={handleSelectPlanForPublish} />
                <HomeMoneyBackGuarantee onNavigate={navigateTo} />
                <HomeTestimonials onNavigate={navigateTo} />

                {/* 6. CONTACT SECTION (WHITE EDITORIAL ENQUIRY) */}
                <section id="contact" aria-labelledby="home-contact-heading" className="bg-astral-paper py-12 sm:py-16 lg:py-20">
                  <div className="mx-auto max-w-[1200px] px-5 sm:px-8 lg:px-10">
                    <div className="mx-auto max-w-[920px] text-center">
                      <h2 id="home-contact-heading" className="font-serif text-[30px] font-semibold leading-tight tracking-[-0.025em] text-astral-navy sm:text-[38px]">Let’s get started.</h2>
                      <p className="mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-astral-slate">Tell us about your manuscript or ask our publishing team a question.</p>
                      <p className="mt-2 text-xs text-astral-slate">Mon–Sat, 10:00 AM – 6:00 PM IST · Jaipur</p>
                    </div>
                    <div className="mx-auto mt-8 max-w-[920px] rounded-2xl border border-astral-ice bg-astral-paper">

                      {/* Form Body */}
                      <div className="p-6 sm:p-8 lg:p-10">
                        {homeContactSubmitted ? (
                          <motion.div
                            initial={{ opacity: 0, scale: 0.96 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="py-6 text-center space-y-3"
                          >
                            <AstralIcon name="confirmed-seal" size={44} className="mx-auto" />
                            <p className="text-xs font-semibold text-astral-copper-ink">
                              Reference ID: {homeContactRefId}
                            </p>
                            <h3 className="font-serif text-2xl font-bold text-astral-navy">
                              Thank you, {homeContactForm.name}
                            </h3>
                            <p className="text-sm text-astral-slate leading-relaxed max-w-md mx-auto">
                              Your message has been received. Our editorial team will reach out on{' '}
                              <span className="font-semibold text-astral-navy">
                                +91 {homeContactForm.phone}
                              </span>{' '}
                              shortly.
                            </p>
                            <div className="pt-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setHomeContactSubmitted(false);
                                  setHomeContactForm({
                                    name: '',
                                    phone: '',
                                    email: '',
                                    message: '',
                                  });
                                }}
                                className="px-5 py-2.5 rounded-lg bg-astral-navy hover:bg-astral-matte-navy text-white text-sm font-semibold transition-colors cursor-pointer"
                              >
                                Send Another Message
                              </button>
                            </div>
                          </motion.div>
                        ) : (
                          <form onSubmit={handleHomeContactSubmit} className="space-y-5">
                            {homeContactError && (
                              <div role="alert" className="p-3 rounded-lg bg-[#FAF4EC] border border-astral-copper/35 text-sm font-medium text-astral-copper-ink">
                                {homeContactError}
                              </div>
                            )}

                            {/* Row 1: 3 Equal Columns on Desktop (Name, Mobile Number, Email) */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-5">
                              {/* 1. Full Name */}
                              <div className="group/field">
                                <label
                                  htmlFor="home-contact-name"
                                  className="block text-xs font-semibold text-astral-navy mb-1.5"
                                >
                                  Full Name <span className="text-astral-copper-ink">*</span>
                                </label>
                                <div className="relative flex items-center rounded-lg border border-astral-field-border bg-astral-mist hover:border-astral-slate focus-within:border-astral-navy focus-within:bg-astral-paper transition-all duration-200">
                                  <span className="pl-3.5 pr-1 text-astral-slate group-focus-within/field:text-astral-navy transition-colors">
                                    <UserCheck className="w-4 h-4" />
                                  </span>
                                  <input
                                    id="home-contact-name"
                                    type="text"
                                    required
                                    value={homeContactForm.name}
                                    onChange={(e) =>
                                      setHomeContactForm({
                                        ...homeContactForm,
                                        name: e.target.value,
                                      })
                                    }
                                    placeholder="Your full name"
                                    className="w-full px-3 py-3 bg-transparent text-sm text-astral-navy placeholder:text-astral-slate focus:outline-none"
                                  />
                                </div>
                              </div>

                              {/* 2. Mobile Number */}
                              <div className="group/field">
                                <label
                                  htmlFor="home-contact-phone"
                                  className="block text-xs font-semibold text-astral-navy mb-1.5"
                                >
                                  Mobile Number <span className="text-astral-copper-ink">*</span>
                                </label>
                                <div className="flex rounded-lg border border-astral-field-border bg-astral-mist hover:border-astral-slate focus-within:border-astral-navy focus-within:bg-astral-paper transition-all duration-200 overflow-hidden">
                                  <span className="px-3.5 py-3 bg-astral-ice/70 border-r border-astral-ice text-xs font-semibold text-astral-navy flex items-center gap-1 select-none">
                                    <Phone className="w-3.5 h-3.5 text-astral-navy" />
                                    +91
                                  </span>
                                  <input
                                    id="home-contact-phone"
                                    type="tel"
                                    required
                                    maxLength={10}
                                    value={homeContactForm.phone}
                                    onChange={(e) =>
                                      setHomeContactForm({
                                        ...homeContactForm,
                                        phone: e.target.value.replace(/\D/g, '').slice(0, 10),
                                      })
                                    }
                                    placeholder="10-digit mobile number"
                                    className="w-full px-3.5 py-3 bg-transparent text-sm text-astral-navy placeholder:text-astral-slate focus:outline-none"
                                  />
                                </div>
                              </div>

                              {/* 3. Email ID */}
                              <div className="group/field">
                                <label
                                  htmlFor="home-contact-email"
                                  className="block text-xs font-semibold text-astral-navy mb-1.5"
                                >
                                  Email Address <span className="text-astral-copper-ink">*</span>
                                </label>
                                <div className="relative flex items-center rounded-lg border border-astral-field-border bg-astral-mist hover:border-astral-slate focus-within:border-astral-navy focus-within:bg-astral-paper transition-all duration-200">
                                  <span className="pl-3.5 pr-1 text-astral-slate group-focus-within/field:text-astral-navy transition-colors">
                                    <Mail className="w-4 h-4" />
                                  </span>
                                  <input
                                    id="home-contact-email"
                                    type="email"
                                    required
                                    value={homeContactForm.email}
                                    onChange={(e) =>
                                      setHomeContactForm({
                                        ...homeContactForm,
                                        email: e.target.value,
                                      })
                                    }
                                    placeholder="you@example.com"
                                    className="w-full px-3 py-3 bg-transparent text-sm text-astral-navy placeholder:text-astral-slate focus:outline-none"
                                  />
                                </div>
                              </div>
                            </div>

                            {/* Row 2: Wide Message Box + Submit Action Column */}
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-end">
                              {/* 4. Message Box (8 Cols) */}
                              <div className="lg:col-span-8 group/field">
                                <label
                                  htmlFor="home-contact-message"
                                  className="block text-xs font-semibold text-astral-navy mb-1.5"
                                >
                                  Your Message <span className="text-astral-copper-ink">*</span>
                                </label>
                                <div className="relative rounded-lg border border-astral-field-border bg-astral-mist hover:border-astral-slate focus-within:border-astral-navy focus-within:bg-astral-paper transition-all duration-200">
                                  <textarea
                                    id="home-contact-message"
                                    rows={2}
                                    required
                                    value={homeContactForm.message}
                                    onChange={(e) =>
                                      setHomeContactForm({
                                        ...homeContactForm,
                                        message: e.target.value,
                                      })
                                    }
                                    placeholder="Tell us about your manuscript, genre, or publishing question..."
                                    className="w-full px-4 py-3 bg-transparent text-sm text-astral-navy placeholder:text-astral-slate focus:outline-none resize-none"
                                  />
                                </div>
                              </div>

                              {/* Submit Button + Privacy Note (4 Cols) */}
                              <div className="lg:col-span-4 flex flex-col gap-2">
                                <motion.button
                                  type="submit"
                                  disabled={homeContactSubmitting}
                                  whileHover={{ scale: 1.02 }}
                                  whileTap={{ scale: 0.98 }}
                                  className="w-full px-6 py-3.5 rounded-lg bg-astral-copper-ink hover:bg-astral-copper-hover text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-60"
                                >
                                  <span>
                                    {homeContactSubmitting ? 'Sending...' : 'Send Message'}
                                  </span>
                                  <ArrowUpRight className="w-4 h-4" />
                                </motion.button>
                                <p className="text-xs text-astral-slate flex items-center justify-center lg:justify-end gap-1.5">
                                  <Lock className="w-3.5 h-3.5 text-astral-slate shrink-0" />
                                  <span>Your manuscript details remain private.</span>
                                </p>
                              </div>
                            </div>
                          </form>
                        )}
                      </div>
                    </div>
                  </div>
                </section>
              </>
            )}
        </div>
      </main>

      {/* 9. EDITORIAL FOOTER (DEEP MATTE NAVY #0D1B33) */}
      {!isUnifiedAccount && !isAuthScreen && <SiteFooter currentPage={currentPage} onNavigate={navigateTo} />}

      {/* 10. SCROLL-ACTIVATED EDITORIAL WHATSAPP BUTTON */}
      <WhatsAppButton visible={!isSignInPage && !isUnifiedAccount && currentPage !== 'publish' && !authModalOpen && showWhatsAppFab && !footerVisible && !mobileMenuOpen && !consultationOpen && !legalDoc} isDesktopNav={isDesktopNav} />

      {/* 11. MOBILE BOTTOM NAVIGATION BAR & SLIDE-UP MENU (HIDDEN IN DESKTOP MODE & AUTHOR STUDIO) */}
      {!isUnifiedAccount && !isAuthScreen && (
        <MobileBottomNav
          signedIn={Boolean(user)}
          currentPage={currentPage}
          isDesktopNav={isDesktopNav}
          menuOpen={mobileMenuOpen}
          onToggleMenu={() => setMobileMenuOpen((prev) => !prev)}
          onCloseMenu={() => setMobileMenuOpen(false)}
          onNavigate={navigateTo}
        />
      )}

      {/* MODALS (loaded on demand so initial public route stays lean) */}
      <Suspense fallback={null}>
        {consultationOpen && (
          <ConsultationModal
            isOpen={consultationOpen}
            initialPlan={consultationPlan}
            onClose={() => setConsultationOpen(false)}
          />
        )}
        {legalDoc && <LegalDocumentModal docType={legalDoc} onClose={() => setLegalDoc(null)} />}
      </Suspense>
    </div>
    </MotionConfig>
  );
}
