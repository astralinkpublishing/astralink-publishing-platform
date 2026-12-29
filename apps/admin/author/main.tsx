import { customerEntry } from '../src/domain/customerEntry';
import { AstralinkLoader } from '../../main/src/components/common/AstralinkLoader';
import { ACCOUNT_PUBLISHING_PATH, readPublishingTab, publishingSignInHref, readPublishingPlan, canonicalMountedAuthorHref } from '../../main/src/lib/unifiedAccountRoutes';
import {CommercialOperationsAdapter} from '../src/backend/commercialOperations';
import {PublishingOperationsAdapter} from '../src/backend/publishingOperations';
import { syntheticPreviewAllowed, isolatedPreview } from '../src/domain/preview';
import { StrictMode, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LogIn, LogOut } from 'lucide-react';
import { sendEmailVerification } from 'firebase/auth';
import { isSyntheticMobileEmail } from '../../main/src/lib/authIdentifiers';
import ErrorBoundary from '../src/firebase/ErrorBoundary';
import { FirebaseProvider, useFirebase } from '../src/firebase/FirebaseProvider';
import {
  authorConfirmAgreementInFirestore,
  authorCreateSupportTicketInFirestore,
  authorReplySupportTicketInFirestore,
  authorSubmitProofDecisionInFirestore,
  loadAuthorPortalWorkspaceByUid,
  updateAuthorProfileViaApi,
} from '../src/firebase/authorPortalStore';
import {
  loadPpmsWorkspaceFromFirestore,
  syncAgreements,
  syncProjects,
  syncSupport,
} from '../src/firebase/workspaceStore';
import { createEmptyOpsState, resolveAppRuntimeMode } from '../src/domain/appMode';
import { SessionTransitionController } from '../src/domain/sessionGuard';
import { applyAuthorPortalProfileUpdate } from '../src/features/authors/authorProfileModel';
import type { AuthorPortalProfilePatch } from '../src/features/authors/authorProfileModel';
import { createDemoCrm } from '../src/features/authors/crmModel';
import type { Author } from '../src/features/authors/crmModel';
import { createDemoProjects } from '../src/features/projects/projectModel';
import type { Project, ProjectState } from '../src/features/projects/projectModel';
import { createStarterDemoAgreements } from '../src/features/agreements/agreementModel';
import type { AgreementState, DemoAgreement } from '../src/features/agreements/agreementModel';
import { createDemoOps } from '../src/features/books/distributionModel';
import type { OpsState } from '../src/features/books/distributionModel';
import { createSyntheticCommercialState } from '../src/features/commercial/syntheticData';
import type { CommercialState } from '../src/features/commercial/types';
import { createDemoRoyalties } from '../src/features/royalties/royaltyModel';
import type { RoyaltyState } from '../src/features/royalties/royaltyModel';
import { createDemoSupport } from '../src/features/support/supportModel';
import type { SupportState, Ticket } from '../src/features/support/supportModel';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/playfair-display';
import { SiteHeader } from '../../main/src/components/SiteHeader';
import { SiteFooter, footerPageHref } from '../../main/src/components/SiteFooter';
import { MobileBottomNav } from '../../main/src/components/MobileBottomNav';
import { useNavigationLayout, useHeaderScroll } from '../../main/src/hooks/useNavigationLayout';
import './portal.css';

const loadAuthorPortal = () => import('../src/features/portal/AuthorPortal');
const AuthorPortal = lazy(loadAuthorPortal);

function AuthorPortalFallback() {
  return (
    <main className="auth-gate">
      <AstralinkLoader label="Loading Author Portal…" />
    </main>
  );
}

function formatErr(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string') return parsed.error;
  } catch {
    // Plain message
  }
  return raw || 'Unable to sync with Firestore.';
}

function StandaloneAuthorPortal() {
  const mounted = import.meta.env.BASE_URL === '/author-portal/';
  const standalone = !mounted && !isolatedPreview;
  const mainEntry = standalone ? customerEntry(import.meta.env.VITE_ASTRALINK_MAIN_ORIGIN, false, location.search) : null;
  useEffect(() => {
    if (mainEntry && new URL(mainEntry).origin !== location.origin) location.replace(mainEntry);
  }, [mainEntry]);
  const initialTab = readPublishingTab(window.location.search);
  const initialPlanId = readPublishingPlan(window.location.search);
  const canonicalEntry = mounted && !isolatedPreview ? canonicalMountedAuthorHref(window.location.pathname, window.location.search, window.location.hash) : null;
  useEffect(() => { if (canonicalEntry) window.location.replace(canonicalEntry); }, [canonicalEntry]);
  const initialProjectId = initialTab === 'projects' ? new URLSearchParams(window.location.search).get('project') ?? undefined : undefined;
  const accountSignInHref = publishingSignInHref(
    window.location.pathname + window.location.search + window.location.hash, window.location.origin,
  );
  const {
    authReady,
    user,
    isAdmin,
    adminChecked,
    authorProfile,
    accountProfile,
    authorChecked,
    refreshIdentity,
    authError,
    demoMode,
    sessionKey,
    signOutUser,
    enterDemoMode,
  } = useFirebase();

  const [verificationNotice,setVerificationNotice]=useState('');
  const [verificationBusy,setVerificationBusy]=useState(false);
  async function verifyEmail(send:boolean) {
    if (!user || verificationBusy) return;
    setVerificationBusy(true); setVerificationNotice('');
    try {
      if (send) { await sendEmailVerification(user); setVerificationNotice('Verification email sent. Open it, then check verification.'); }
      else { await user.reload(); await user.getIdToken(true); if (user.emailVerified) window.location.reload(); else setVerificationNotice('Your email is not yet verified.'); }
    } catch { setVerificationNotice('Unable to verify your email. Please retry.'); }
    finally { setVerificationBusy(false); }
  }
  const [authors, setAuthors] = useState<Author[]>([]);
  const [activeAuthorId, setActiveAuthorId] = useState<string>('');
  const [projects, setProjects] = useState<ProjectState>([]);
  const [agreements, setAgreements] = useState<AgreementState>([]);
  const [ops, setOps] = useState<OpsState>(createEmptyOpsState);
  const [commercial, setCommercial] = useState<CommercialState | undefined>(undefined);
  const [royalties, setRoyalties] = useState<RoyaltyState>(() => ({ statements: [], events: [] }));
  const [support, setSupport] = useState<SupportState>([]);
  const [knownIds, setKnownIds] = useState<Record<string, Set<string>>>({});
  const [loading, setLoading] = useState(false);
  const [syncError, setSyncError] = useState('');

  const isLiveAuthor = Boolean(!standalone && authReady && user && !isAdmin && authorChecked && authorProfile && !demoMode);
  const isLiveAdmin = Boolean(!standalone && authReady && user && adminChecked && isAdmin && !demoMode);
  const needsCentralSignIn=mounted&&!canonicalEntry&&!isolatedPreview&&authReady&&!user&&!demoMode&&!window.location.hash;
  useEffect(()=>{if(needsCentralSignIn)window.location.replace(accountSignInHref);},[needsCentralSignIn,accountSignInHref]);
  const runtimeMode = resolveAppRuntimeMode({
    isConnectedAdmin: isLiveAdmin,
    isConnectedAuthor: isLiveAuthor,
    demoMode,
    isolatedPreview,
    isDevBuild: import.meta.env.DEV,
  });

  const sessionCtrlRef = useRef(new SessionTransitionController());
  const activeUid = user?.uid ?? null;
  const commercialApi = useMemo(()=>new CommercialOperationsAdapter(async()=>user?.getIdToken() ?? null),[user]);
  const publishingApi = useMemo(()=>new PublishingOperationsAdapter(async()=>user?.getIdToken() ?? null),[user]);

  const clearPortalState = useCallback(() => {
    setAuthors([]);
    setActiveAuthorId('');
    setProjects([]);
    setAgreements([]);
    setOps(createEmptyOpsState());
    setRoyalties({ statements: [], events: [] });
    setSupport([]);
    setKnownIds({});
    setSyncError('');
    setLoading(false);
  }, []);

  const loadLive = useCallback(async () => {
    const token = sessionCtrlRef.current.beginRequest();
    setLoading(true);
    setSyncError('');
    try {
      if (isLiveAuthor && authorProfile && user) {
        const snap = await loadAuthorPortalWorkspaceByUid({author:authorProfile,getBearerToken:()=>user.getIdToken()});
        if (!token.isCurrent()) return;
        setAuthors([snap.author]);
        setActiveAuthorId(snap.author.id);
        setProjects(snap.projects);
        setAgreements(snap.agreements);
        setOps(snap.ops);
        setRoyalties(snap.royalties);
        setSupport(snap.support);
      } else if (isLiveAdmin) {
        const snap = await loadPpmsWorkspaceFromFirestore();
        if (!token.isCurrent()) return;
        setAuthors(snap.crm.authors);
        setActiveAuthorId((prev) =>
          snap.crm.authors.some((a) => a.id === prev) ? prev : (snap.crm.authors[0]?.id ?? ''),
        );
        setProjects(snap.projects);
        setAgreements(snap.agreements);
        setOps(snap.ops);
        setRoyalties(snap.royalties);
        setSupport(snap.support);
        setKnownIds(snap.knownIds);
      }
    } catch (err) {
      if (!token.isCurrent()) return;
      setSyncError(formatErr(err));
    } finally {
      if (token.isCurrent()) {
        setLoading(false);
      }
    }
  }, [isLiveAuthor, isLiveAdmin, authorProfile, user]);

  useEffect(() => {
    sessionCtrlRef.current.transition(runtimeMode, activeUid, true);
    if (runtimeMode === 'connected') {
      // Fetch the authenticated workspace UI in parallel with its first data read.
      void loadAuthorPortal().catch(() => { /* Suspense uses the surrounding error boundary. */ });
      clearPortalState();
      void loadLive();
    } else if (runtimeMode === 'preview') {
      const demo = createDemoCrm();
      setAuthors(demo.authors);
      setActiveAuthorId(demo.authors[0]?.id ?? 'DEMO-A01');
      setProjects(createDemoProjects());
      setAgreements(createStarterDemoAgreements());
      setOps(createDemoOps());
      setCommercial(createSyntheticCommercialState());
      setRoyalties(createDemoRoyalties());
      setSupport(createDemoSupport());
      setSyncError('');
    } else {
      clearPortalState();
      setCommercial(undefined);
    }
  }, [runtimeMode, activeUid, sessionKey, clearPortalState, loadLive]);

  if (standalone) {
    return <main className="auth-gate">
      {mainEntry && new URL(mainEntry).origin !== location.origin ? <AstralinkLoader label="Opening My Account…" /> :
        <section className="panel auth-card"><h1>My Account</h1>
          <p>Open My Account on the Astralink website to continue. The account link is unavailable here.</p>
        </section>}
    </main>;
  }
  if (canonicalEntry || needsCentralSignIn || !authReady || (user && (!adminChecked || !authorChecked))) {
    return (
      <main className="auth-gate">
        <AstralinkLoader label="Connecting to your Astralink Author Portal…" />
      </main>
    );
  }

  if (!user && !demoMode) {
    return (
      <main className="auth-gate">
        <section className="panel auth-card">
          <div className="auth-brand">
            <img src={import.meta.env.BASE_URL + 'brand/astralink-horizontal.svg'} alt="Astralink Publishing" />
            <span>Author Portal</span>
          </div>
          <div className="detail-body">
            <h1>{isolatedPreview ? 'Author Portal demo' : 'My Account'}</h1>
            <p className="muted">
              {isolatedPreview
                ? 'Explore your synthetic author account, projects and approvals.'
                : 'Sign in to My Account to continue.'}
            </p>
            {authError && (
              <p className="crm-error" role="alert">
                {authError}
              </p>
            )}
            <div className="agreement-buttons">
              {mounted && (
                <a href={accountSignInHref} className="primary-button">
                  <LogIn size={16} /> Sign in via Astralink Account
                </a>
              )}
              {syntheticPreviewAllowed && (
                <button type="button" className="secondary-button" onClick={enterDemoMode}>
                  Open offline demo preview
                </button>
              )}
            </div>
          </div>
        </section>
      </main>
    );
  }

  if (mounted && initialTab === 'plans' && user && !isAdmin && !demoMode && (!user.email || isSyntheticMobileEmail(user.email) || !user.emailVerified)) {
    const usableEmail = Boolean(user.email && !isSyntheticMobileEmail(user.email));
    return <main className="auth-gate"><section className="panel auth-card"><div className="detail-body">
      <h1>Verify your email</h1><p className="muted">Publishing requests require a verified email address.</p>
      {verificationNotice && <p role="status">{verificationNotice}</p>}
      <div className="agreement-buttons">
        {usableEmail && <><button className="primary-button" disabled={verificationBusy} onClick={() => void verifyEmail(true)}>Send verification email</button><button className="secondary-button" disabled={verificationBusy} onClick={() => void verifyEmail(false)}>Check verification</button></>}
        <button className="secondary-button" onClick={() => void signOutUser()}>Sign out</button><a href="/account" className="secondary-button">My Account</a>
      </div></div></section></main>;
  }
  if (user && !isAdmin && !authorProfile && !demoMode && publishingApi.configured) {
    return (
      <Suspense fallback={<AuthorPortalFallback />}>
        <AuthorPortal
          key={`onboarding:${user.uid}`}
          initialTab={initialTab}
          initialPlanId={initialPlanId}
          intakeUid={user && !isAdmin && !demoMode ? user.uid : undefined}
          initialProjectId={initialProjectId}
          author={accountProfile}
          signedInUser={{
            uid: user.uid,
            displayName: user.displayName,
            email: user.email,
          }}
          hasVerifiedAuthorWorkspace={false}
          projects={[]}
          agreements={[]}
          ops={createEmptyOpsState()}
          royalties={{ statements: [], events: [] }}
          support={[]}
          publishingApi={publishingApi}
          commercialApi={commercialApi}
          connected
          onRefresh={refreshIdentity}
          onSignOut={() => void signOutUser()}
          onConfirmAgreement={() => undefined}
          onSignAgreement={() => undefined}
          onProofDecision={() => undefined}
          onCreateTicket={() => undefined}
          onReplyTicket={() => undefined}
          onUpdateProfile={async (patch) => {
            const fallbackAuthor: Author = {
              id: `USER-${user.uid.slice(0, 8)}`,
              name: user.displayName?.trim() || user.email?.split('@')[0] || 'Astralink Author',
              title: '',
              status: 'Demo author',
              portalEmail: user.email ?? undefined,
            };
            const res = await updateAuthorProfileViaApi(
              patch as Record<string, unknown>,
              () => user.getIdToken(),
              fallbackAuthor,
            );
            return { bankVerificationInvalidated: res.bankVerificationInvalidated };
          }}
        />
      </Suspense>
    );
  }

  if (user && !isAdmin && !authorProfile && !demoMode) {
    return (
      <main className="auth-gate">
        <section className="panel auth-card">
          <div className="auth-brand">
            <img src={import.meta.env.BASE_URL + 'brand/astralink-horizontal.svg'} alt="Astralink Publishing" />
            <span>Author Portal</span>
          </div>
          <div className="detail-body">
            <h1>Publishing access unavailable</h1>
            <p className="muted">Return to My Account to check your invitation or contact support.</p>
            <div className="agreement-buttons">
              <a href="/account" className="primary-button">My Account</a>
              <button type="button" className="secondary-button" onClick={() => void signOutUser()}>
                <LogOut size={15} /> Sign out
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  const currentAuthor = isLiveAuthor
    ? authorProfile
    : (authors.find((author) => author.id === activeAuthorId) ?? authors[0]);

  if (!currentAuthor) {
    return (
      <main className="auth-gate">
        <section className="panel auth-card">
          <div className="detail-body">
            {syncError ? <p role="alert">Unable to load the Author Portal.</p> : isLiveAdmin && !loading ? <p role="status">No author profiles available.</p> : <AstralinkLoader label="Loading Author Portal…" />}
            {(isLiveAdmin || isLiveAuthor) && (
              <button type="button" className="secondary-button" onClick={() => void signOutUser()}>
                Sign out
              </button>
            )}
          </div>
        </section>
      </main>
    );
  }

  const handleConfirmAgreement = async (next: AgreementState, updated: DemoAgreement) => {
    if (user && isLiveAuthor) {
      await authorConfirmAgreementInFirestore(updated, user.uid);
      setAgreements(current => current.map(record => record.id === updated.id ? updated : record));
      return;
    }
    if (user && isLiveAdmin) await syncAgreements(agreements, next, knownIds, user.uid);
    setAgreements(next);
  };

  const handleSignAgreement = async (next: AgreementState, _updated: DemoAgreement) => {
    if (isLiveAuthor || isLiveAdmin) throw new Error('Verified server signing is required.');
    setAgreements(next);
  };

  const handleProofDecision = (next: ProjectState, updated: Project) => {
    const prev = projects;
    setProjects(next);
    if (!user) return;
    if (isLiveAuthor) {
      void authorSubmitProofDecisionInFirestore(updated, user.uid).catch((e) => setSyncError(formatErr(e)));
    } else if (isLiveAdmin) {
      void syncProjects(prev, next, knownIds, user.uid).catch((e) => setSyncError(formatErr(e)));
    }
  };

  const handleCreateTicket = (next: SupportState, created: Ticket) => {
    const prev = support;
    setSupport(next);
    if (!user) return;
    if (isLiveAuthor && user.email) {
      void authorCreateSupportTicketInFirestore(created, user.email, user.uid).catch((e) =>
        setSyncError(formatErr(e)),
      );
    } else if (isLiveAdmin) {
      void syncSupport(prev, next, knownIds, user.uid).catch((e) => setSyncError(formatErr(e)));
    }
  };

  const handleReplyTicket = (next: SupportState, updated: Ticket) => {
    const prev = support;
    setSupport(next);
    if (!user) return;
    if (isLiveAuthor) {
      void authorReplySupportTicketInFirestore(updated, user.uid).catch((e) => setSyncError(formatErr(e)));
    } else if (isLiveAdmin) {
      void syncSupport(prev, next, knownIds, user.uid).catch((e) => setSyncError(formatErr(e)));
    }
  };

  const handleUpdateProfile = async (
    patch: AuthorPortalProfilePatch,
  ): Promise<{ bankVerificationInvalidated: boolean }> => {
    if (isLiveAuthor && user) {
      const res = await updateAuthorProfileViaApi(
        patch as Record<string, unknown>,
        () => user.getIdToken(),
        currentAuthor,
      );
      setAuthors((prev) =>
        prev.some((a) => a.id === res.author.id)
          ? prev.map((a) => (a.id === res.author.id ? res.author : a))
          : [res.author],
      );
      return { bankVerificationInvalidated: res.bankVerificationInvalidated };
    }
    const outcome = applyAuthorPortalProfileUpdate(
      authors,
      agreements,
      currentAuthor.id,
      patch,
      new Date().toISOString(),
    );
    setAuthors(outcome.authors);
    return { bankVerificationInvalidated: outcome.bankVerificationInvalidated };
  };

  return (
    <Suspense fallback={<AuthorPortalFallback />}>
      <AuthorPortal
        key={sessionKey + ':' + currentAuthor.id}
        initialTab={initialTab}
          initialPlanId={initialPlanId}
          intakeUid={user && !isAdmin && !demoMode ? user.uid : undefined}
        initialProjectId={initialProjectId}
        author={currentAuthor}
        hasVerifiedAuthorWorkspace={isLiveAuthor ? true : projects.some((p) => p.authorId === currentAuthor.id)}
        allAuthors={isLiveAdmin || demoMode ? authors : undefined}
        onSwitchAuthor={isLiveAdmin || demoMode ? setActiveAuthorId : undefined}
        projects={projects}
        agreements={agreements}
        ops={ops}
        commercial={commercial}
        onCommercialChange={setCommercial}
        royalties={royalties}
        support={support}
        publishingApi={isLiveAuthor ? publishingApi : undefined}
        commercialApi={isLiveAuthor ? commercialApi : undefined}
        connected={isLiveAuthor || isLiveAdmin}
        isAdminPreview={isLiveAdmin}
        loading={loading}
        syncError={syncError}
        onRefresh={() => void loadLive()}
        onSignOut={() => void signOutUser()}
        onConfirmAgreement={handleConfirmAgreement}
        onSignAgreement={handleSignAgreement}
        onProofDecision={handleProofDecision}
        onCreateTicket={handleCreateTicket}
        onReplyTicket={handleReplyTicket}
        onUpdateProfile={handleUpdateProfile}
      />
    </Suspense>
  );
}

function PublishingSite() {
  const { user, demoMode } = useFirebase();
  const { isDesktopNav } = useNavigationLayout();
  const { isScrolled } = useHeaderScroll('account');
  const [more, setMore] = useState(false);
  const [mobile, setMobile] = useState(false);
  useEffect(() => { setMore(false); setMobile(false); }, [isDesktopNav]);
  const navigate = (page: Parameters<typeof footerPageHref>[0]) => {
    window.location.assign(page === 'portal' ? '/account' : footerPageHref(page));
  };
  if (user || demoMode) {
    return (
      <div className="author-studio-root">
        <StandaloneAuthorPortal />
      </div>
    );
  }
  return <div className={isDesktopNav ? 'author-site' : 'author-site author-site-mobile'}>
    <SiteHeader currentPage="account" accountName={undefined}
      isScrolled={isScrolled} isDesktopNav={isDesktopNav} moreMenuOpen={more}
      mobileMenuOpen={mobile} onSetMoreMenuOpen={setMore} onNavigate={navigate} />
    <StandaloneAuthorPortal />
    <SiteFooter currentPage="account" onNavigate={navigate} />
    <MobileBottomNav currentPage="account" signedIn={false} isDesktopNav={isDesktopNav}
      menuOpen={mobile} onToggleMenu={() => setMobile(value => !value)}
      onCloseMenu={() => setMobile(false)} onNavigate={navigate} />
  </div>;
}

const root = document.getElementById('root');
if (!root) throw Error('Missing portal root');
createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <FirebaseProvider>
        {import.meta.env.BASE_URL === '/author-portal/' && !isolatedPreview
          ? <PublishingSite /> : <StandaloneAuthorPortal />}
      </FirebaseProvider>
    </ErrorBoundary>
  </StrictMode>,
);
