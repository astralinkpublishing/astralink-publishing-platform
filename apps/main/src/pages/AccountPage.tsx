import {ExistingRoyalties,useExistingRoyalties} from '../components/account/ExistingRoyalties';
import { AgreementInbox, hostedIntake } from '../components/publish/CanonicalPublishingRequestFlow';
import { agreementInbox, planStartHref, readPublishingPlan } from '../lib/unifiedAccountRoutes';
import { LinkSignIn } from '../components/auth/LinkedSignIn';
import { AstralinkBusyIcon, AstralinkLoader } from '../components/common/AstralinkLoader';
import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookPlus,
  ChevronDown,
  CheckCircle2,
  ChevronRight,
  LogOut,
  Plus,
  Save,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import type { PageId, PublishingPlan } from '../data/publishingData';
import { useAuth } from '../context/AuthContext';
import { AuthorInvitation } from '../components/account/AuthorInvitation';
import { PublishingJourney, accountPublishingApiOrigin, authorWorkspaceUrl } from '../components/account/PublishingJourney';
import { AccountDocumentsLibrary } from '../components/account/AccountDocumentsLibrary';
import { AccountAuthorProfile } from '../components/account/AccountAuthorProfile';
import { type DocumentFilter } from '../features/account/accountDocumentsClient';
import type { CanonicalRequestStatus } from '../features/agreements/canonicalRequestClient';
import { readBookRecordsTarget } from '../lib/bookWorkspaceSections';
import UnifiedAccountSidebar, { type AccountMenuItem, type AccountMenuId } from '../components/account/UnifiedAccountSidebar';
import { Sun, Sunrise, Sunset, Moon } from 'lucide-react';
import { AuthCard } from '../components/auth/AuthModal';
import {
  extractMobileDigitsFromAuthEmail,
  formatDisplayPhone,
  isSyntheticMobileEmail,
  isPublicAuthEmail,
} from '../lib/authIdentifiers';
import { publishingSectionHref, readAccountTab, publishingSignInReturn, type AccountTab } from '../lib/unifiedAccountRoutes';
import { combinedStaging, stagedAgreementsEnabled } from '../features/agreements/stagingConfig';
import {
  fetchMyVerifiedOrders,
  type AccountOrderSummary,
} from '../services/zohoPaymentsClient';

interface AccountPageProps {
  navigate: (page: PageId, hash?: string) => void;
  selectedPlanId?: string;
  plans: PublishingPlan[];
  continuePublishing: (planId: string) => void;
}
const inputClass =
  'min-h-11 w-full rounded-xl border border-[#E2E6EC] bg-white px-3.5 py-2.5 text-base sm:text-sm text-[#1D1D1F] placeholder:text-[#53647C]/65 transition-colors focus:border-[#0A2A66] focus:outline-none focus:ring-2 focus:ring-[#CE6C2F]/35';

const textAction = 'inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-[#0A2A66] transition-colors hover:bg-[#0A2A66]/[0.06] focus-visible:outline-2 focus-visible:outline-[#0A2A66] cursor-pointer';

function resolveLoginIdentity(user: {
  phoneNumber?: string | null;
  email?: string | null;
  emailVerified?: boolean;
  providerData?: Array<{ providerId?: string | null }>;
}): { methodLabel: string; identifier: string; verifiedLabel: string | null } {
  const email = user.email?.trim() || '';
  if (isSyntheticMobileEmail(email)) {
    const digits = extractMobileDigitsFromAuthEmail(email);
    return {
      methodLabel: 'Mobile & password',
      identifier: digits ? formatDisplayPhone(digits) : 'Registered mobile number',
      verifiedLabel: null,
    };
  }
  const providers = (user.providerData ?? []).map(entry => entry.providerId).filter(Boolean);
  if (!email && user.phoneNumber && providers.includes('phone')) return { methodLabel: 'Mobile OTP', identifier: user.phoneNumber, verifiedLabel: 'Verified' };
  if (providers.includes('google.com')) {
    return {
      methodLabel: 'Google',
      identifier: email || 'Google account',
      verifiedLabel: user.emailVerified ? 'Verified' : null,
    };
  }
  if (providers.includes('apple.com')) {
    return {
      methodLabel: 'Apple',
      identifier: email || 'Apple ID',
      verifiedLabel: user.emailVerified ? 'Verified' : null,
    };
  }
  return {
    methodLabel: 'Email & password',
    identifier: email || 'Signed-in account',
    verifiedLabel: user.emailVerified ? 'Verified' : 'Not yet verified',
  };
}

function resolveSafePortalNext(): string | null {
  if (typeof window === 'undefined') return null;
  const safe = publishingSignInReturn(window.location);
  if (safe && hostedIntake) {
    const plan = readPublishingPlan(new URL(safe,window.location.origin).search);
    if (plan) return planStartHref(plan);
  }
  return safe;
}

export function AccountPage(props: AccountPageProps) {
  const { user } = useAuth();
  return <AccountWorkspace key={user?.uid ?? 'signed-out'} {...props} />;
}

function AccountWorkspace({ navigate, selectedPlanId, plans, continuePublishing }: AccountPageProps) {
  const {
    user,
    userProfile,
    authReady,
    signOut,
    updateProfileDetails,
  } = useAuth();

  const legacy=useExistingRoyalties(user,Boolean(authReady&&hostedIntake));
  const formId = useId();
  const [verification, setVerification] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  async function sendVerification() {
    if (!user?.email || user.emailVerified || !isPublicAuthEmail(user.email)) return;
    setVerification('sending');
    try {
      const { sendEmailVerification } = await import('firebase/auth');
      await sendEmailVerification(user);
      setVerification('sent');
    } catch {
      setVerification('failed');
    }
  }
  const [greetingHour, setGreetingHour] = useState(() => new Date().getHours());
  useEffect(() => { const timer = window.setInterval(() => setGreetingHour(new Date().getHours()), 60000); return () => window.clearInterval(timer); }, []);
  const [activeTab, setActiveTab] = useState<AccountTab>(() => readAccountTab(typeof window === 'undefined' ? '' : window.location.search));
  const [recordsTarget,setRecordsTarget] = useState(()=>readBookRecordsTarget(typeof window==='undefined'?'':window.location.search));
  const selectAccountTab = (tab: AccountTab) => {
    setActiveTab(tab);
    window.scrollTo({top:0,behavior:'instant'});
    setRecordsTarget(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('project');
      url.searchParams.delete('recordSection');
      url.searchParams.delete('records');
      if (tab === 'overview') url.searchParams.delete('accountTab');
      else url.searchParams.set('accountTab', tab);
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
  };
  const [documentFilter, setDocumentFilter] = useState<DocumentFilter>(() =>
    typeof window !== 'undefined' && activeTab==='documents' && new URLSearchParams(window.location.search).get('records')==='finance' ? 'payment' : 'all');
  const [documentSearch,setDocumentSearch] = useState('');
  const [executedAgreements, setExecutedAgreements] = useState<CanonicalRequestStatus[]>([]);
  const [agreementReadState, setAgreementReadState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [agreementRetry, setAgreementRetry] = useState(0);
  const profileEdited = useRef(false);
  const [hasPublishing, setHasPublishing] = useState(false);
  const [authorStatus, setAuthorStatus] = useState<{ hasPublishing: boolean; isActivatedAuthor: boolean; setup?: 'personal' | 'bank' }>({
    hasPublishing: false,
    isActivatedAuthor: false,
  });
  const [verifiedOrders, setVerifiedOrders] = useState<AccountOrderSummary[]>([]);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [penName, setPenName] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const allowSandboxOrders = combinedStaging || stagedAgreementsEnabled;
  const portalNextUrl = resolveSafePortalNext();

  // Keep historical publishing payments separate from retail orders.
  useEffect(() => {
    if (!user || !authReady || portalNextUrl) return;
    let current = true;
    user.getIdToken().then(fetchMyVerifiedOrders).then(rows => {
      if (current) setVerifiedOrders(rows.filter(row =>
        row.verified && row.orderType === 'plan' && (allowSandboxOrders || row.env !== 'sandbox')));
    }).catch(() => { if (current) setVerifiedOrders([]); });
    return () => { current = false; };
  }, [user, authReady, portalNextUrl, allowSandboxOrders]);

  useEffect(() => {
    if (!userProfile || profileEdited.current) return;
    setDisplayName(userProfile.displayName || '');
    setEmail(userProfile.email || '');
    setPhone(userProfile.phone || '');
    setWhatsapp(userProfile.whatsapp || '');
    setPenName(userProfile.penName || '');
    setBillingAddress(userProfile.billingAddress || '');
    setGstin(userProfile.gstin || '');
  }, [userProfile]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileNotice(null);
    const cleanedGstin = gstin.trim().toUpperCase();
    if (
      cleanedGstin &&
      !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanedGstin)
    ) {
      setProfileNotice({
        type: 'error',
        text: 'Please enter a valid 15-character GSTIN (e.g. 08ABCDE1234F1Z5) or leave it blank.',
      });
      return;
    }

    setProfileSaving(true);
    try {
      await updateProfileDetails({
        displayName,
        email,
        phone,
        whatsapp,
        penName,
        billingAddress,
        gstin: cleanedGstin,
      });
      profileEdited.current = false;
      setGstin(cleanedGstin);
      setProfileNotice({
        type: 'success',
        text: 'Profile saved.',
      });
    } catch (err) {
      setProfileNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not update your profile right now.',
      });
    } finally {
      setProfileSaving(false);
    }
  };

  const authorPortalHref = authorWorkspaceUrl;

  useEffect(() => {
    if (authReady && portalNextUrl && (user || portalNextUrl.startsWith('/publish?'))) {
      window.location.replace(portalNextUrl);
    }
  }, [authReady, user, portalNextUrl]);

  if (!authReady || (user && portalNextUrl)) {
    return (
      <section className="flex flex-1 items-center justify-center bg-white px-4 py-16">
        <AstralinkLoader variant="full" label={user && portalNextUrl ? 'Opening Author Portal…' : 'Loading account…'} />
      </section>
    );
  }

  if (!user) {
    return (
      <section className="astral-auth-main flex flex-1 items-center justify-center px-4 py-6 sm:px-5 sm:py-10 lg:items-start lg:pt-[clamp(12px,3vh,32px)] lg:pb-8">
        <div className="w-full max-w-[440px] lg:max-w-[860px]">
          <AuthCard embedded reason={portalNextUrl ? 'Sign in to continue to your publishing workspace.' : undefined} />
        </div>
      </section>
    );
  }

  const loginIdentity = resolveLoginIdentity(user);
  const fullName = (userProfile?.displayName || user.displayName || '').trim();
  const firstName = fullName.split(/\s+/)[0] || '';
  const initials = fullName
    ? fullName
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part[0]?.toUpperCase() || '')
        .join('')
    : '';
  const accountItems: AccountMenuItem[] = [
    { id: 'home', href: '/account', onSelect: () => selectAccountTab('overview') },
    { id: 'plans', href: '/plans', onSelect: () => navigate('plans') },
    {
      id: 'agreement',
      href: hostedIntake ? agreementInbox : publishingSectionHref(authorPortalHref, 'agreements'),
      onSelect: hostedIntake ? () => selectAccountTab('agreements') : undefined,
    },
    { id: 'books', href: publishingSectionHref(authorPortalHref, 'projects') },
    { id: 'payments', href: publishingSectionHref(authorPortalHref, 'payments') },
    {
      id: 'royalties',
      href: legacy.rows && !authorStatus.isActivatedAuthor ? '/account' : publishingSectionHref(authorPortalHref, 'royalties'),
      onSelect: legacy.rows && !authorStatus.isActivatedAuthor ? () => selectAccountTab('overview') : undefined,
    },
    { id: 'documents', href: '/account?accountTab=documents', onSelect: () => selectAccountTab('documents') },
    { id: 'profile', href: '/account?accountTab=profile', onSelect: () => selectAccountTab('profile') },
    { id: 'support', href: publishingSectionHref(authorPortalHref, 'support') },
  ];
  const accountActive: AccountMenuId = activeTab === 'agreements' ? 'agreement' : activeTab === 'overview' ? 'home' : activeTab === 'publishing' ? 'books' : activeTab;
  const activeTabTitle: Record<AccountTab, string> = {
    overview: 'Dashboard',
    publishing: 'Publishing Records',
    agreements: 'Agreements',
    documents: 'Documents',
    profile: 'My Profile',
  };
  const GreetingIcon = greetingHour < 5 || greetingHour >= 21 ? Moon : greetingHour < 12 ? Sunrise : greetingHour < 17 ? Sun : Sunset;
  const greeting = greetingHour >= 5 && greetingHour < 12 ? 'Good morning' : greetingHour >= 12 && greetingHour < 17 ? 'Good afternoon' : 'Good evening';
  const todayLabel = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());
  return (
    <section className="ua-shell">
      <div className="ua-layout">
        <UnifiedAccountSidebar
          items={accountItems}
          active={accountActive}
          newBookHref="/plans"
          onNewBook={() => navigate('plans')}
        />
        <div className="ua-main">
          <header className="ua-topbar">
            <div className="ua-topbar-inner">
              <span className="text-[14px] font-semibold tracking-[-0.01em] text-[#0F172A]">
                {activeTabTitle[activeTab]}
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate('plans')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0A2A66] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#14377A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66] cursor-pointer"
                >
                  <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
                  <span>New book</span>
                </button>
                <button
                  type="button"
                  onClick={() => selectAccountTab('profile')}
                  className="flex h-9 items-center gap-2 rounded-full border border-[#E5E9F0] bg-white pl-1 pr-3 text-[13px] font-medium text-[#0F172A] transition-colors hover:border-[#CBD5E1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66] cursor-pointer"
                  aria-label="My Profile"
                >
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#0A2A66] text-[11px] font-semibold text-white">
                    {initials || <UserIcon size={14} />}
                  </span>
                  <span className="max-w-[140px] truncate">{firstName || 'Author account'}</span>
                </button>
              </div>
            </div>
          </header>
          <div className="ua-content">
          <div className="ua-overview">
            {activeTab === 'overview' && (
              <header className="ua-greeting-row">
                <div className="ua-greeting">
                  <span className="ua-greeting-eyebrow">
                    <GreetingIcon size={13} strokeWidth={1.85} aria-hidden="true" />
                    <span>{todayLabel}</span>
                  </span>
                  <h1>{greeting}{firstName ? `, ${firstName}` : ''}</h1>
                </div>
                {hasPublishing && (
                  <button
                    type="button"
                    onClick={() => navigate('plans')}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-white px-4 text-[13px] font-medium text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-[#CBD5E1] hover:bg-[#F8FAFC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66] cursor-pointer"
                  >
                    <Plus size={15} strokeWidth={2} aria-hidden="true" />
                    <span>Publish another book</span>
                  </button>
                )}
              </header>
            )}

        {activeTab==='overview' && legacy.rows && <ExistingRoyalties rows={legacy.rows} onPlans={()=>navigate('plans')} refresh={legacy.refresh}/>}
        {activeTab==='overview' && legacy.failed && <button className={textAction} onClick={legacy.refresh}>Could not check royalty access. Retry</button>}
        <div hidden={(activeTab !== 'overview' && activeTab !== 'publishing') || Boolean(activeTab==='overview' && legacy.rows && !hasPublishing && !authorStatus.isActivatedAuthor && !selectedPlanId)} className="space-y-6">
          <section aria-labelledby="account-publishing-heading" className="space-y-4">
            {activeTab==='publishing'&&(recordsTarget?<a className={textAction} href={publishingSectionHref(authorPortalHref,'projects',recordsTarget.projectId)}>Back to My Books</a>:<button type="button" className={textAction} onClick={()=>selectAccountTab('overview')}>Back to account home</button>)}
            {activeTab === 'overview' && authorStatus.setup && (
              <aside aria-label="Author setup" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E9F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="space-y-0.5">
                  <h3 className="text-[14.5px] font-semibold text-[#0F172A]">Finish your author profile</h3>
                  <p className="text-[13px] text-[#64748B]">{authorStatus.setup === 'personal'
                    ? 'Check your publishing name, contact details and address.'
                    : 'Add your payout details so our team can verify them for royalties.'}</p>
                </div>
                <button type="button" className={textAction} onClick={() => {
                  selectAccountTab('profile');
                  requestAnimationFrame(() => document.getElementById('author-setup')?.focus());
                }}>{authorStatus.setup === 'personal' ? 'Review personal details' : 'Add payout details'} <ChevronRight size={16}/></button>
              </aside>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <h2 id="account-publishing-heading" className="text-[15px] font-semibold tracking-[-0.01em] text-[#0F172A]">
                {activeTab==='publishing' ? 'Publishing records' : authorStatus.isActivatedAuthor ? 'Your books' : hasPublishing ? 'Your publishing requests' : 'Your publishing journey'}
              </h2>
              {activeTab === 'overview' && hasPublishing && (
                <button
                  type="button"
                  onClick={() => selectAccountTab('publishing')}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-[#0A2A66] transition-colors hover:bg-[#0A2A66]/[0.06] focus-visible:outline-2 focus-visible:outline-[#0A2A66] cursor-pointer"
                >
                  <span>Publishing records</span>
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              )}
            </div>
            {!user.emailVerified && user.email && isPublicAuthEmail(user.email) && (
              <aside className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E9F0] bg-white p-4">
                <p role="status" className="text-sm text-[#53647C]">
                  {verification === 'sent' ? 'Open the link in your email, then refresh this page.'
                    : verification === 'failed' ? 'Could not send the verification email. Try again in a moment.'
                    : 'Verify your email to request and review publishing agreements.'}
                </p>
                {verification === 'sent'
                  ? <button type="button" className={textAction} onClick={() => window.location.reload()}>Refresh account</button>
                  : <button type="button" className={textAction} disabled={verification === 'sending'} onClick={sendVerification}>
                      {verification === 'sending' ? 'Sending…' : 'Send verification link'}
                    </button>}
              </aside>
            )}
            <PublishingJourney
              user={user}
              selectedPlanId={selectedPlanId}
              plans={plans}
              orders={verifiedOrders}
              continuePublishing={continuePublishing}
              onActivity={setHasPublishing}
              onAuthorStatus={setAuthorStatus}
              onExecutedAgreements={setExecutedAgreements}
              onAgreementReadState={setAgreementReadState}
              agreementRetry={agreementRetry}
              showDetailedWorkspace={activeTab==='publishing'}
              recordsTarget={activeTab==='publishing'?recordsTarget:null}
            />

            {activeTab === 'overview' && hasPublishing && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-[#CBD5E1] bg-white/80 p-4 transition-colors hover:border-[#0A2A66]/40 hover:bg-white sm:p-5">
                <div className="flex min-w-0 items-center gap-3.5">
                  <span className="grid size-[38px] shrink-0 place-items-center rounded-[11px] bg-[#EEF3FB] text-[#0A2A66]">
                    <BookPlus size={18} strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[#0F172A]">
                      Start your next book
                    </h3>
                    <p className="text-[13px] text-[#64748B]">
                      Choose a publishing plan to begin a new book project.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('plans')}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[#0A2A66] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[#14377A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66] cursor-pointer"
                >
                  <span>Publish another book</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
            )}

            {!hasPublishing && agreementReadState === 'loading' && (
              <p role="status" className="text-sm text-[#53647C]">Checking your publishing requests…</p>
            )}
            {!hasPublishing && agreementReadState === 'unavailable' && (
              <button type="button" className={textAction} onClick={() => setAgreementRetry(n => n + 1)}>Check publishing status again</button>
            )}
            {!hasPublishing && agreementReadState !== 'loading' && (
              <div className="rounded-2xl border border-[#E5E9F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-7">
                <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-[#0F172A]">Find the right plan for your book</h3>
                <p className="mt-2 max-w-xl text-sm leading-6 text-[#53647C]">
                  Compare prices and services. You can request changes to your agreement before signing.
                </p>
                <ol className="my-5 grid gap-4 border-y border-[#E5E9F0] py-5 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    ['Choose a plan', 'Check the full cost and what’s included.'],
                    ['Review your agreement', 'Check the terms and request changes.'],
                    ['Confirm payment', 'Payment follows approval and signing.'],
                    ['Submit your manuscript', 'Upload your file once your book workspace opens.'],
                  ].map(([title, detail], index) => (
                    <li key={title} className="flex gap-3">
                      <span className="text-sm font-semibold tabular-nums text-[#AD5528]" aria-hidden="true">0{index+1}</span>
                      <div><strong className="text-sm text-[#0F172A]">{title}</strong>
                        <p className="mt-1 text-sm leading-5 text-[#64748B]">{detail}</p>
                      </div>
                    </li>
                  ))}
                </ol>
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => navigate('plans')}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A2A66] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#14377A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66] cursor-pointer"
                  >
                    <span>Choose a plan</span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                  {hostedIntake && <button className={textAction} type="button" onClick={()=>selectAccountTab('agreements')}>Preview agreement</button>}
                </div>
              </div>
            )}
            {activeTab === 'overview' && !authorStatus.isActivatedAuthor && accountPublishingApiOrigin && (
              <AuthorInvitation key={user.uid} user={user} origin={accountPublishingApiOrigin}
                onLinked={() => setAgreementRetry(value => value + 1)} />
            )}
          </section>

        </div>
        {activeTab === 'agreements' && <AgreementInbox user={user} />}
        {activeTab === 'documents' && (
          <AccountDocumentsLibrary key={user.uid} user={user} apiOrigin={accountPublishingApiOrigin} portalHref={authorPortalHref}
            search={documentSearch} onSearch={setDocumentSearch} filter={documentFilter} onFilter={setDocumentFilter}
            requests={executedAgreements} agreementState={agreementReadState} onRetryAgreements={()=>setAgreementRetry(value=>value+1)}
            isActivatedAuthor={authorStatus.isActivatedAuthor}
          />
        )}
        {activeTab === 'profile' && (
          <div className="space-y-5">
            {accountPublishingApiOrigin ? (
              <AccountAuthorProfile
                onSaved={() => setAgreementRetry((n) => n + 1)}
                key={user.uid}
                user={user}
                apiOrigin={accountPublishingApiOrigin}
                fallbackHref={publishingSectionHref(authorPortalHref, 'profile')}
              />
            ) : (
              <>
                <div className="px-0.5">
                  <h2 className="text-[24px] font-semibold tracking-tight text-[#0F172A]">My Profile</h2>
                  <p className="mt-0.5 text-sm text-[#53647C]">
                    Manage your contact details, billing and account security.
                  </p>
                </div>

                <div className="flex items-center gap-3 border-b border-[#E2E6EC] pb-5"><span className="grid size-14 shrink-0 place-items-center rounded-full bg-[#E8EDF5] text-xl font-semibold text-[#0A2A66]">{initials||<UserIcon size={24}/>}</span><div className="min-w-0"><p className="break-words text-lg font-semibold text-[#0A2A66]">{displayName||firstName||'My account'}</p><p className="text-xs text-[#53647C]">{authorStatus.isActivatedAuthor?'Author account':'Astralink account'}</p></div></div>
                {profileNotice && (
                  <div
                    role={profileNotice.type === 'error' ? 'alert' : 'status'}
                    className={`rounded-2xl p-4 border flex items-start gap-2.5 text-sm leading-relaxed ${
                      profileNotice.type === 'success'
                        ? 'border-[#166534]/25 bg-[#F0FDF4] text-[#166534]'
                        : 'border-[#B42318]/30 bg-[#FEF3F2] text-[#912018]'
                    }`}
                  >
                    {profileNotice.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <span>{profileNotice.text}</span>
                  </div>
                )}

                <form
                  onSubmit={handleSaveProfile}
                  onChangeCapture={() => { profileEdited.current = true; }}
                  onInvalidCapture={e=>{if(e.target instanceof HTMLElement){const panel=e.target.closest('details');if(panel)panel.open=true;}}}
                  className="space-y-4"
                >
                  <fieldset disabled={profileSaving} className="space-y-5">
                    {/* 1. Personal information */}
                    <details open className="group rounded-xl border border-[#E2E6EC] bg-white p-4 sm:p-5"><summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-[#0A2A66] [&::-webkit-details-marker]:hidden">Personal &amp; account information<ChevronDown size={16} className="group-open:rotate-180" aria-hidden="true"/></summary><div className="space-y-4 pt-3">
                      <div className="grid sm:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor={`${formId}-displayName`}
                            className="block text-xs font-semibold text-[#1D1D1F] mb-1.5"
                          >
                            Full name <span className="text-[#AD5528]" aria-hidden="true">*</span>
                          </label>
                          <input
                            id={`${formId}-displayName`}
                            type="text"
                            required
                            maxLength={120}
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`${formId}-penName`}
                            className="block text-xs font-semibold text-[#1D1D1F] mb-1.5"
                          >
                            Pen name <span className="text-[#53647C] font-normal">(Optional)</span>
                          </label>
                          <input
                            id={`${formId}-penName`}
                            type="text"
                            maxLength={120}
                            value={penName}
                            onChange={(e) => setPenName(e.target.value)}
                            placeholder="Author display name"
                            className={inputClass}
                          />
                        </div>
                      </div>
                    </div></details>

                    {/* 2. Contact details */}
                    <details className="group rounded-xl border border-[#E2E6EC] bg-white p-4 sm:p-5"><summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-[#0A2A66] [&::-webkit-details-marker]:hidden">Contact details<ChevronDown size={16} className="group-open:rotate-180" aria-hidden="true"/></summary><div className="space-y-4 pt-3"><p className="text-xs text-[#53647C]">Used for invoices and updates. These details do not change your sign-in identity.</p>
                      <div className="grid sm:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor={`${formId}-email`}
                            className="block text-xs font-semibold text-[#1D1D1F] mb-1.5"
                          >
                            Contact &amp; invoice email
                          </label>
                          <input
                            id={`${formId}-email`}
                            type="email"
                            maxLength={254}
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@example.com"
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`${formId}-phone`}
                            className="block text-xs font-semibold text-[#1D1D1F] mb-1.5"
                          >
                            Mobile number
                          </label>
                          <input
                            id={`${formId}-phone`}
                            type="tel"
                            maxLength={50}
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="+91 98765 43210"
                            className={inputClass}
                          />
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor={`${formId}-whatsapp`}
                            className="block text-xs font-semibold text-[#1D1D1F] mb-1.5"
                          >
                            WhatsApp number <span className="text-[#53647C] font-normal">(Optional)</span>
                          </label>
                          <input
                            id={`${formId}-whatsapp`}
                            type="tel"
                            maxLength={50}
                            value={whatsapp}
                            onChange={(e) => setWhatsapp(e.target.value)}
                            placeholder="Same as mobile or alternate"
                            className={inputClass}
                          />
                        </div>
                      </div>
                    </div></details>

                    {/* 3. Billing information */}
                    <details className="group rounded-xl border border-[#E2E6EC] bg-white p-4 sm:p-5"><summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-[#0A2A66] [&::-webkit-details-marker]:hidden">Billing &amp; delivery address<ChevronDown size={16} className="group-open:rotate-180" aria-hidden="true"/></summary><div className="space-y-4 pt-3">
                      <div className="max-w-sm">
                        <label
                          htmlFor={`${formId}-gstin`}
                          className="block text-xs font-semibold text-[#1D1D1F] mb-1.5"
                        >
                          GSTIN <span className="text-[#53647C] font-normal">(Optional)</span>
                        </label>
                        <input
                          id={`${formId}-gstin`}
                          type="text"
                          maxLength={15}
                          value={gstin}
                          onChange={(e) => setGstin(e.target.value.toUpperCase())}
                          placeholder="e.g. 08ABCDE1234F1Z5"
                          className={`${inputClass} font-mono uppercase`}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`${formId}-billingAddress`}
                          className="block text-xs font-semibold text-[#1D1D1F] mb-1.5"
                        >
                          Billing address
                        </label>
                        <textarea
                          id={`${formId}-billingAddress`}
                          rows={3}
                          maxLength={400}
                          value={billingAddress}
                          onChange={(e) => setBillingAddress(e.target.value)}
                          placeholder="House/Flat No., Street, City, State, PIN Code"
                          className={inputClass}
                        />
                      </div>
                    </div></details>
                  </fieldset>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      disabled={profileSaving}
                      className="min-h-11 rounded-xl px-6 py-3 bg-[#0A2A66] hover:bg-[#14377A] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66]"
                    >
                      {profileSaving ? (
                        <AstralinkBusyIcon />
                      ) : (
                        <Save className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>{profileSaving ? 'Saving…' : 'Save account details'}</span>
                    </button>
                  </div>
                </form>
              </>
            )}

            {/* 4. Account & security */}
            <section className="rounded-2xl border border-[#E2E6EC] bg-white p-5 sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={17} aria-hidden="true" className="text-[#0A2A66]" />
                    <h3 className="text-[15px] font-semibold text-[#0A2A66]">Account &amp; security</h3>
                  </div>
                  <dl className="space-y-1 text-sm text-[#53647C]">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <dt className="text-xs font-medium text-[#1D1D1F]">Sign-in method:</dt>
                      <dd className="text-xs text-[#53647C]">{loginIdentity.methodLabel}</dd>
                    </div>
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <dt className="text-xs font-medium text-[#1D1D1F]">Login identity:</dt>
                      <dd className="text-xs font-medium text-[#0A2A66] break-all">
                        {loginIdentity.identifier}
                        {loginIdentity.verifiedLabel && (
                          <span
                            className={`ml-2 font-normal ${
                              loginIdentity.verifiedLabel === 'Verified' ? 'text-[#166534]' : 'text-[#9A3412]'
                            }`}
                          >
                            · {loginIdentity.verifiedLabel}
                          </span>
                        )}
                      </dd>
                    </div>
                  </dl>
                  <p className="text-xs text-[#53647C]">
                    Your login identity is separate from the contact details above.
                  </p>
                  <LinkSignIn key={user.uid} user={user} />
                </div>

                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 self-start rounded-xl border border-[#E2E6EC] bg-white px-4 py-2 text-sm font-semibold text-[#0A2A66] transition-colors hover:border-[#0A2A66] hover:bg-[#F8FAFC] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0A2A66]"
                >
                  <LogOut size={16} aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            </section>
          </div>
        )}
          </div>
          </div>
        </div>
      </div>
    </section>
  );
};
