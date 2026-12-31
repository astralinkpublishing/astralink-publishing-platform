import {AgreementPreferences,PublisherContext} from '../features/agreements/AgreementPreferences';
import {PromoCodes} from '../features/promotions/PromoCodes';
import { AdminWrites } from '../domain/adminWrites';
import { customerEntry, mountedStaffGate } from '../domain/customerEntry';
import { AstralinkLoader } from '../../../main/src/components/common/AstralinkLoader';
import {CommercialOperationsAdapter} from '../backend/commercialOperations';
import { useAdminTaskFeeds } from '../features/dashboard/adminTaskFeeds';
import {PublishingOperationsAdapter} from '../backend/publishingOperations';
import {
  designSystemGalleryEnabled,
  isolatedPreview,
  liveLink,
} from '../domain/preview';
import {
  canAccessSyntheticBookstore,
  createEmptyCommercialState,
  createEmptyCrmState,
  createEmptyOpsState,
  createEmptySubmissionsState,
  resolveAppRuntimeMode,
  resolveBookstorePublishingProjects,
  resolveBookstoreWorkspaceAvailability,
} from '../domain/appMode';
import { SessionTransitionController } from '../domain/sessionGuard';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AdminModuleHeader, AdminModuleStrip } from '../components/AdminModuleHeader';
import {
  Button as DsButton,
  Input as DsInput,
  Section as DsSection,
  Status as DsStatus,
} from '../design-system';
import {
  CalendarCheck2,
  Database,
  ExternalLink,
  FileSignature,
  FolderKanban,
  Headphones,
  Inbox,
  IndianRupee,
  LogIn,
  LogOut,
  Palette,
  RefreshCw,
  Settings as SettingsIcon,
  ShieldCheck,
  Sliders,
  Sparkles,
  Store,
  Tag,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import AdminShell from './AdminShell';
import type { WorkspaceSearchItem } from './AdminShell';
import { AuthGateFrame, StaffSignInGate, UnlinkedAccountGate } from './AuthGate';
import { readExternalTools, safeHttpsUrl, saveExternalTools } from '../domain/externalTools';
import type { ExternalToolsConfig } from '../domain/externalTools';
import { modules, parseRoute } from '../domain/workspace';
import type { ModuleId } from '../domain/workspace';
import Dashboard from '../features/dashboard/Dashboard';
import TodayOverview from '../features/dashboard/TodayOverview';
import { createDemoCrm } from '../features/authors/crmModel';
import type { Author, CrmState } from '../features/authors/crmModel';
import {
  activateAuthorProfileFromAgreement,
  applyAuthorPortalProfileUpdate,
} from '../features/authors/authorProfileModel';
import type { AuthorPortalProfilePatch } from '../features/authors/authorProfileModel';
import { InternalTestPlanSettingsSection } from '../features/agreements/InternalTestPlanSettingsSection';
import {
  markPreviewNotificationRead,
  pushPreviewNotification,
  readPreviewNotifications,
} from '../features/projects/bookProductionPreviewStore';
import { createDemoProjects } from '../features/projects/projectModel';
import type { Project, ProjectState } from '../features/projects/projectModel';
import {
  DEFAULT_AGREEMENT_SETTINGS,
  createStarterDemoAgreements,
} from '../features/agreements/agreementModel';
import type {
  AgreementState,
  DemoAgreement,
  PublisherAgreementSettings,
} from '../features/agreements/agreementModel';
import { createDemoOps } from '../features/books/distributionModel';
import type { OpsState } from '../features/books/distributionModel';
import {
  createDemoRoyalties,
  syncRegisteredBooksInState,
} from '../features/royalties/royaltyModel';
import { royaltyWrite, applyLedgerPatch } from '../features/royalties/royaltyWrite';
import type { RoyaltyState } from '../features/royalties/royaltyModel';
import { createDemoSupport } from '../features/support/supportModel';
import type { SupportState, Ticket } from '../features/support/supportModel';
import type { PortalTab } from '../features/portal/AuthorPortal';
import { BOOTSTRAPPED_ADMIN_EMAIL, FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../firebase/firebase';
import { useFirebase } from '../firebase/FirebaseProvider';
import {
  loadPpmsWorkspaceFromFirestore,
  propagateAuthorPortalEmail,
  syncAgreements,
  syncAgreementSettings,
  syncCrm,
  syncOps,
  syncProjects,
  syncSupport,
} from '../firebase/workspaceStore';
import {
  authorConfirmAgreementInFirestore,
  authorCreateSupportTicketInFirestore,
  authorExecuteAgreementInFirestore,
  authorReplySupportTicketInFirestore,
  authorSubmitProofDecisionInFirestore,
  loadAuthorPortalWorkspaceByUid,
  updateAuthorProfileViaApi,
} from '../firebase/authorPortalStore';

import { isBookstoreHash } from '../features/bookstore/bookstoreStore';
import { createSyntheticSubmissionsState } from '../features/submissions/syntheticData';
import type { AuthorSubmissionsState } from '../features/submissions/types';
import SubmissionPolicySection from '../features/submissions/components/SubmissionPolicySection';
import { createSyntheticCommercialState } from '../features/commercial/syntheticData';
import type { CommercialState } from '../features/commercial/types';

const PublishingOperations = lazy(() => import('../features/dashboard/PublishingOperations'));
const ConnectedCommercialDashboard = lazy(() =>
  import('../features/commercial/components/ConnectedCommercial').then((module) => ({
    default: module.ConnectedCommercialDashboard,
  })),
);
const AuthorsWorkspace = lazy(() => import('../features/authors/AuthorsWorkspace'));
const ProjectsWorkspace = lazy(() => import('../features/projects/ProjectsWorkspace'));
const AgreementsDirectory = lazy(() => import('../features/agreements/AgreementsDirectory'));
const PublishingPlanCatalogue = lazy(() => import('../features/agreements/PublishingPlanCatalogue'));
const RoyaltiesWorkspace = lazy(() => import('../features/royalties/RoyaltiesWorkspace'));
const SupportWorkspace = lazy(() => import('../features/support/SupportWorkspace'));
const AuthorPortal = lazy(() => import('../features/portal/AuthorPortal'));
const DesignSystemGallery = lazy(() => import('../features/design-system/DesignSystemGallery'));
const BookstoreWorkspaceApp = lazy(() => import('../features/bookstore/BookstoreWorkspaceApp'));
const CentralSubmissionQueue = lazy(
  () => import('../features/submissions/components/CentralSubmissionQueue'),
);
const ReceivablesPanel = lazy(
  () => import('../features/commercial/components/ReceivablesPanel'),
);
const FinanceWorkspace = lazy(() => import('../features/finance/FinanceWorkspace'));
const FinanceHubWorkspace = lazy(
  () => import('../features/finance/FinanceHubWorkspace'),
);
import {
  createLocalFinanceTransactionAndInvoice,
  readPreviewFinanceLedger,
  writePreviewFinanceLedger,
} from '../features/finance/financeBillingModel';
import type {
  FinanceGstInvoiceRecord,
  FinanceInvoiceSettings,
  FinanceLedgerPayload,
  PaymentChannelMethod,
} from '../features/finance/financeBillingModel';
const CertificateMasterSetupLazy = lazy(() =>
  import('../features/certificates/CertificateStudio').then((m) => ({
    default: m.CertificateMasterSetupView,
  })),
);
const PlansAndOffersWorkspace = lazy(
  () => import('../features/plans/PlansAndOffersWorkspace'),
);
const EnquiriesWorkspace = lazy(
  () => import('../features/enquiries/EnquiriesWorkspace'),
);
const ChallengesWorkspace = lazy(
  () => import('../features/challenges/ChallengesWorkspace'),
);
import {
  readPreviewChallengeEntries,
  readPreviewChallenges,
  writePreviewChallengeEntries,
  writePreviewChallenges,
} from '../features/challenges/challengeModel';
import type {
  ChallengeParticipantEntry,
  ChallengeSubmissionState,
  WritingChallengeRecord,
} from '../features/challenges/challengeModel';
import {
  readPreviewEnquiries,
  readPreviewPlanCatalog,
  writePreviewEnquiries,
  writePreviewPlanCatalog,
} from '../features/plans/planCatalogModel';
import type {
  EnquiryStatus,
  PlanCatalogConfig,
  WebsiteEnquiryRecord,
} from '../features/plans/planCatalogModel';
import {
  DEFAULT_CERTIFICATE_MASTER_SETTINGS,
  readPreviewBookCertificates,
  readPreviewCertificateMasterSettings,
  writePreviewBookCertificate,
  writePreviewCertificateMasterSettings,
} from '../features/certificates/certificateModel';
import type {
  BookCertificateRecord,
  CertificateMasterSettings,
} from '../features/certificates/certificateModel';
import {
  readPreviewBookRoyaltyConfigs,
  writePreviewBookRoyaltyConfigs,
} from '../features/royalties/royaltySplitAndExport';
import type {
  BookRoyaltyConfig,
  BookRoyaltyConfigMap,
} from '../features/royalties/royaltySplitAndExport';
const ModuleSubmenuViews = lazy(() => import('../features/workspace/ModuleSubmenuViews'));
import {
  buildFinanceRecordHash,
  ensureFinancialObligationForExecutedAgreement,
  parseFinanceHash,
} from '../features/finance/financeModel';
import {
  OverdueServicesView,
  PublicationCalendarView,
  TodayTasksView,
} from '../features/dashboard/TodaySubViews';
import { findSubmenu, isNonEmptySubmenuSlug } from './navigationCatalog';

function WorkspaceLoadingFallback({ label }: { label: string }) {
  return (
    <div
      className="space-y-4 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-6"
    >
      <AstralinkLoader label={label} />
      
    </div>
  );
}

function isPortalHash(hash: string) {
  return hash.replace(/^#\/?/, '').split('/')[0] === 'portal';
}
function isDesignSystemHash(hash: string) {
  return designSystemGalleryEnabled && hash.replace(/^#\/?/, '').split('/')[0] === 'design-system';
}
function readPart(index: number) {
  try {
    return decodeURIComponent(location.hash.split('/')[index] ?? '');
  } catch {
    return '';
  }
}
function navigate(id: ModuleId, record = '', tab = '') {
  location.hash =
    '/' + id + (record ? '/' + encodeURIComponent(record) + (tab ? '/' + encodeURIComponent(tab) : '') : '');
}
function openPortalHash(authorId = '', tab = '') {
  location.hash =
    '/portal' +
    (authorId ? '/' + encodeURIComponent(authorId) + (tab ? '/' + encodeURIComponent(tab) : '') : '');
}

type AppearanceTheme = 'classic' | 'website';
type MotionPreference = 'enhanced' | 'reduced';
const appearanceKey = 'astralink.admin.appearance.v1';
function readAppearance(): { theme: AppearanceTheme; motion: MotionPreference } {
  try {
    const value = JSON.parse(localStorage.getItem(appearanceKey) ?? '{}');
    return {
      theme: value?.theme === 'website' ? 'website' : 'classic',
      motion: value?.motion === 'reduced' ? 'reduced' : 'enhanced',
    };
  } catch {
    return { theme: 'classic', motion: 'enhanced' };
  }
}

function formatSyncError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string') return parsed.error;
  } catch {
    // Plain error message
  }
  return raw || 'Could not refresh records.';
}

function SettingsView({
  activeTab,
  theme,
  motion,
  onTheme,
  onMotion,
  externalTools,
  onExternalToolsChange,
  connected,
  userEmail,
  getBearerToken,
  loadingData,
  onRefresh,
  onSignIn,
  onSignOut,
}: {
  activeTab: string;
  theme: AppearanceTheme;
  motion: MotionPreference;
  onTheme: (theme: AppearanceTheme) => void;
  onMotion: (motion: MotionPreference) => void;
  externalTools: ExternalToolsConfig;
  onExternalToolsChange: (next: ExternalToolsConfig) => void;
  connected: boolean;
  userEmail: string;
  getBearerToken?: () => Promise<string | null>;
  loadingData: boolean;
  onRefresh: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}) {
  const [storeUrl, setStoreUrl] = useState(externalTools.storefrontUrl);
  const [sterlingLabel, setSterlingLabel] = useState(externalTools.sterlingStoreLabel || 'Sterling Store');
  const [sterlingUrl, setSterlingUrl] = useState(externalTools.sterlingStoreUrl ?? 'https://store.sterling.in');
  const [toolsMsg, setToolsMsg] = useState('');
  const [toolsErr, setToolsErr] = useState('');

  function saveTools(e: FormEvent) {
    e.preventDefault();
    setToolsMsg('');
    setToolsErr('');
    const s = storeUrl.trim() ? safeHttpsUrl(storeUrl) : '';
    const st = sterlingUrl.trim() ? safeHttpsUrl(sterlingUrl) : '';
    if ((storeUrl.trim() && !s) || (sterlingUrl.trim() && !st)) {
      setToolsErr('Enter valid HTTPS addresses without a username or password.');
      return;
    }
    onExternalToolsChange({
      ...externalTools,
      storefrontUrl: s,
      sterlingStoreUrl: st,
      sterlingStoreLabel: sterlingLabel.trim() || 'Sterling Store',
    });
    setToolsMsg('Connected app links saved on this device.');
  }

  const showIntegrations = activeTab === 'integrations';
  const showPolicy = activeTab === 'submission-policy';
  const showAppearance = activeTab === 'appearance';
  const showAccess = activeTab === 'access-firebase';

  return (
    <div className="space-y-5">
      {activeTab === 'publishing-configuration' && (
        <InternalTestPlanSettingsSection
          getBearerToken={getBearerToken}
          currentUserEmail={userEmail}
          connected={connected}
        />
      )}

      {activeTab === 'publishing-configuration' && (
        <Suspense fallback={<WorkspaceLoadingFallback label="Loading publishing plans…" />}>
          <PublishingPlanCatalogue />
        </Suspense>
      )}

      {activeTab === 'publishing-configuration' && (
        <DsSection
          title="Publishing rules"
          icon={<Sliders size={18} />}
        >
          <dl className="divide-y divide-[var(--ds-border-subtle)] text-[13px]">
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Publishing plans</dt>
              <dd className="text-[var(--ds-text)]">Existing agreement catalogue (server-verified snapshots)</dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Agreement-first rule</dt>
              <dd className="text-[var(--ds-text)]">
                Both parties must sign the approved agreement before payment.
              </dd>
            </div>
          </dl>
        </DsSection>
      )}

      {activeTab === 'team-permissions' && (
        <DsSection
          title="Team & permissions"
          icon={<Users size={18} />}
        >
          <dl className="divide-y divide-[var(--ds-border-subtle)] text-[13px]">
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Bootstrapped administrator</dt>
              <dd className="text-[var(--ds-text)]">{BOOTSTRAPPED_ADMIN_EMAIL}</dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Staff administration</dt>
              <dd className="text-[var(--ds-text)]">
                Only approved staff can sign in to Admin.
              </dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Author access</dt>
              <dd className="text-[var(--ds-text)]">
                Authors must verify their account or accept their invitation.
              </dd>
            </div>
          </dl>
        </DsSection>
      )}

      {activeTab === 'automation' && (
        <DsSection
          title="Automation & reminders"
          icon={<Zap size={18} />}
        >
          <dl className="divide-y divide-[var(--ds-border-subtle)] text-[13px]">
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Receivable reminders</dt>
              <dd className="text-[var(--ds-text)]">
                Review reminders in Finance → Receivables. Messages are not sent automatically.
              </dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Session inactivity lock</dt>
              <dd className="text-[var(--ds-text)]">15 minutes automatic admin lock</dd>
            </div>
          </dl>
        </DsSection>
      )}

      {activeTab === 'security-audit' && (
        <DsSection
          title="Security & activity"
          icon={<ShieldCheck size={18} />}
        >
          <dl className="divide-y divide-[var(--ds-border-subtle)] text-[13px]">
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Client credentials</dt>
              <dd className="text-[var(--ds-text)]">
                Payment and store credentials are not stored in browser state.
              </dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[220px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Audit trail</dt>
              <dd className="text-[var(--ds-text)]">
                Changes to requests, agreements and linked accounts are recorded.
              </dd>
            </div>
          </dl>
        </DsSection>
      )}

      {showIntegrations && (
      <DsSection
        id="external-tools-heading"
        title="Website link"
        icon={<Store size={20} />}
      >
        <div className="space-y-5">
          <form className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={saveTools}>
            <DsInput
              label="Website address (HTTPS)"
              type="url"
              value={storeUrl}
              onChange={(e) => setStoreUrl(e.target.value)}
              placeholder="https://astralink.in"
            />
            <DsInput
              label="Connected Store Name"
              value={sterlingLabel}
              onChange={(e) => setSterlingLabel(e.target.value)}
              placeholder="Sterling Store"
            />
            <DsInput
              label="Connected Store URL (HTTPS)"
              type="url"
              value={sterlingUrl}
              onChange={(e) => setSterlingUrl(e.target.value)}
              placeholder="https://store.sterling.in"
            />
            {toolsErr && (
              <p
                className="sm:col-span-2 text-[12px] font-medium text-[var(--ds-danger-text)]"
                role="alert"
              >
                {toolsErr}
              </p>
            )}
            {toolsMsg && (
              <div className="sm:col-span-2" role="status">
                <DsStatus tone="success" label={toolsMsg} inline />
              </div>
            )}
            <div className="sm:col-span-2 flex flex-wrap items-center gap-2.5 pt-1">
              <DsButton type="submit" variant="primary">
                Save link
              </DsButton>
              {externalTools.storefrontUrl && (
                <a
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3.5 py-2 text-[13px] font-semibold text-[var(--ds-text)] hover:bg-[var(--ds-surface-hover)] whitespace-nowrap"
                  href={liveLink(externalTools.storefrontUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={14} /> Open website
                </a>
              )}
            </div>
          </form>
        </div>
      </DsSection>
      )}

      {showPolicy && <SubmissionPolicySection />}

      {showAppearance && (
      <DsSection
        id="appearance-heading"
        title="Appearance"
        
        icon={<Palette size={20} />}
      >
        <div className="space-y-5">
          <fieldset className="space-y-2.5 border-0 p-0">
            <legend className="text-[12px] font-semibold text-[var(--ds-slate)]">
              Colour theme
            </legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(
                [
                  {
                    id: 'classic' as const,
                    title: 'Classic Admin',
                    desc: 'Clean neutral canvas with Astralink navy and copper accents',
                    swatches: ['#F5F6F8', '#FFFFFF', '#0A2A66', '#CE6C2F'],
                  },
                  {
                    id: 'website' as const,
                    title: 'Astralink Website',
                    desc: 'Official navy, copper, and warm celestial surfaces',
                    swatches: ['#0A2A66', '#133575', '#CE6C2F', '#E99E65'],
                  },
                ] as const
              ).map((opt) => (
                <label
                  key={opt.id}
                  className={
                    'flex cursor-pointer flex-col gap-2 rounded-[var(--radius-control-lg)] border p-4 transition-colors ' +
                    (theme === opt.id
                      ? 'border-[var(--ds-navy)] bg-[var(--ds-navy-tint)]/55'
                      : 'border-[var(--ds-border)] bg-[var(--ds-surface)] hover:bg-[var(--ds-surface-hover)]')
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="appearance-theme"
                        className="size-4 accent-[var(--ds-navy)]"
                        checked={theme === opt.id}
                        onChange={() => onTheme(opt.id)}
                      />
                      <strong className="text-[13px] text-[var(--ds-text)]">{opt.title}</strong>
                    </div>
                    <div className="flex items-center gap-1" aria-hidden="true">
                      {opt.swatches.map((hex) => (
                        <span
                          key={hex}
                          className="inline-block size-3.5 rounded-full border border-black/10"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                  <div aria-hidden="true" className="flex h-24 overflow-hidden rounded-md border border-black/10" style={{background:opt.swatches[0]}}>
                    <div className="w-1/4 space-y-2 p-2" style={{background:opt.swatches[1]}}>
                      {[1,2,3].map(n=><div key={n} className="h-1 rounded" style={{background:n===1?opt.swatches[3]:'#9daabb66'}}/>)}
                    </div>
                    <div className="flex-1 p-3"><div className="mb-2 h-1.5 w-1/3 rounded" style={{background:opt.swatches[2]}}/>
                      <div className="space-y-2 rounded bg-white p-2">{[70,90,55].map(w=><div key={w} className="h-1 rounded bg-slate-200" style={{width:w+'%'}}/>)}</div>
                    </div>
                  </div>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2 border-0 p-0">
            <legend className="text-[12px] font-semibold text-[var(--ds-slate)]">
              Motion &amp; interaction
            </legend>
            <div className="flex flex-wrap gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-[var(--ds-text)]">
                <input
                  type="radio"
                  name="appearance-motion"
                  className="size-4 accent-[var(--ds-navy)]"
                  checked={motion === 'enhanced'}
                  onChange={() => onMotion('enhanced')}
                />
                <span>Enhanced motion (150–240ms)</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[13px] text-[var(--ds-text)]">
                <input
                  type="radio"
                  name="appearance-motion"
                  className="size-4 accent-[var(--ds-navy)]"
                  checked={motion === 'reduced'}
                  onChange={() => onMotion('reduced')}
                />
                <span>Reduced motion</span>
              </label>
            </div>
            <p className="text-[12px] text-[var(--ds-text-muted)]">
              System reduced-motion preferences are always respected.
            </p>
          </fieldset>
        </div>
      </DsSection>
      )}

      {showAccess && (
      <DsSection
        title="Account & connection"
        icon={<Database size={20} />}
        action={
          <DsStatus
            tone={connected ? 'success' : 'warning'}
            label={connected ? 'Connected' : 'Offline preview'}
          />
        }
      >
        <div className="space-y-4">
          <dl className="divide-y divide-[var(--ds-border-subtle)] text-[13px]">
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[200px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Data source</dt>
              <dd className="text-[var(--ds-text)]">
                {connected ? 'Live records' : 'Preview · Changes are not saved'}
              </dd>
            </div>
          </dl>
          <details>
            <summary className="cursor-pointer text-sm">Technical details</summary>
            <dl>
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[200px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Firebase project ID</dt>
              <dd>
                <code className="font-mono text-[12px] text-[var(--ds-text)]">
                  {FIREBASE_PROJECT_ID}
                </code>
              </dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[200px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Firestore database ID</dt>
              <dd>
                <code className="font-mono text-[12px] text-[var(--ds-text)]">
                  {FIRESTORE_DATABASE_ID}
                </code>
              </dd>
            </div>
            </dl>
          </details>
          <dl className="divide-y divide-[var(--ds-border-subtle)] text-[13px]">
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[200px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Authentication</dt>
              <dd className="text-[var(--ds-text)]">
                {connected ? `Signed in as ${userEmail}` : 'Not signed in'}
              </dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[200px_1fr]">
              <dt className="font-medium text-[var(--ds-text-muted)]">Access control</dt>
              <dd className="text-[var(--ds-text)]">
                Staff access depends on role. Authors can view only their own records.
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {connected ? (
              <>
                <DsButton
                  variant="primary"
                  loading={loadingData}
                  leadingIcon={<RefreshCw size={15} />}
                  onClick={onRefresh}
                >
                  {loadingData ? 'Refreshing…' : 'Refresh records'}
                </DsButton>
                <DsButton
                  variant="secondary"
                  leadingIcon={<LogOut size={15} />}
                  onClick={onSignOut}
                >
                  Sign out
                </DsButton>
              </>
            ) : (
              !isolatedPreview && (
                <DsButton
                  variant="primary"
                  leadingIcon={<LogIn size={15} />}
                  onClick={onSignIn}
                >
                  Sign in with Google
                </DsButton>
              )
            )}
          </div>
        </div>
      </DsSection>
      )}

      {designSystemGalleryEnabled && showAccess && (
        <DsSection
          title="Phase 01 Design System Gallery (Preview only)"
          description="Inspect shared CSS tokens and interactive primitives using synthetic data. Automatically excluded from production builds."
          action={
            <DsButton
              variant="secondary"
              size="sm"
              onClick={() => {
                location.hash = '/design-system';
              }}
            >
              Open Component Gallery
            </DsButton>
          }
        >
          <p className="text-[12px] text-[var(--ds-text-muted)]">
            Direct preview route: <code>#/design-system</code> · Protected by environment guard.
          </p>
        </DsSection>
      )}
    </div>
  );
}

export default function App() {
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
    sessionExpiredNotice,
    signingIn,
    demoMode,
    sessionKey,
    signInWithGoogle,
    signInWithEmailPassword,
    sendStaffPasswordReset,
    requestStaffEmailOtp,
    verifyStaffEmailOtp,
    signInWithMobilePassword,
    requestMobileSmsOtp,
    verifyMobileSmsOtp,
    signOutUser,
    enterDemoMode,
  } = useFirebase();

  const [appearance, setAppearance] = useState(readAppearance);
  const [externalTools, setExternalTools] = useState<ExternalToolsConfig>(readExternalTools);
  useEffect(() => {
    try {
      localStorage.setItem(appearanceKey, JSON.stringify(appearance));
    } catch {
      // Session-only preference fallback
    }
  }, [appearance]);
  useEffect(() => {
    saveExternalTools(externalTools);
  }, [externalTools]);

  const [portalMode, setPortalMode] = useState(() => isPortalHash(location.hash));
  const [bookstoreMode, setBookstoreMode] = useState(() => isBookstoreHash(location.hash));
  const [rawHash, setRawHash] = useState(() => location.hash);
  const [financeRoute, setFinanceRoute] = useState(() => parseFinanceHash(location.hash));
  const [galleryMode, setGalleryMode] = useState(() => isDesignSystemHash(location.hash));
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  const [selected, setSelected] = useState(() => readPart(2));
  const [selectedTab, setSelectedTab] = useState(() => readPart(3));
  useEffect(() => {
    if (route === 'books') {
      location.hash = '/projects';
    }
  }, [route]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const [crm, setCrm] = useState<CrmState>(createEmptyCrmState);
  const [projects, setProjects] = useState<ProjectState>([]);
  const [agreements, setAgreements] = useState<AgreementState>([]);
  const [agreementSettings, setAgreementSettings] = useState<PublisherAgreementSettings>(
    DEFAULT_AGREEMENT_SETTINGS,
  );
  const [ops, setOps] = useState<OpsState>(createEmptyOpsState);
  const [royalties, setRoyalties] = useState<RoyaltyState>(() => ({ statements: [], events: [] }));
  const [royaltyBookConfigs, setRoyaltyBookConfigs] = useState<BookRoyaltyConfigMap>(() =>
    readPreviewBookRoyaltyConfigs(),
  );
  const [certMasterSettings, setCertMasterSettings] = useState<CertificateMasterSettings>(() =>
    readPreviewCertificateMasterSettings(),
  );
  const [bookCertificates, setBookCertificates] = useState<Record<string, BookCertificateRecord>>(
    () => readPreviewBookCertificates(),
  );
  const [planCatalogConfig, setPlanCatalogConfig] = useState<PlanCatalogConfig>(() =>
    readPreviewPlanCatalog(),
  );
  const [websiteEnquiries, setWebsiteEnquiries] = useState<WebsiteEnquiryRecord[]>(() =>
    readPreviewEnquiries(),
  );
  const [financeLedger, setFinanceLedger] = useState<FinanceLedgerPayload>(() =>
    readPreviewFinanceLedger(),
  );
  const [writingChallenges, setWritingChallenges] = useState<WritingChallengeRecord[]>(() =>
    readPreviewChallenges(),
  );
  const [challengeEntries, setChallengeEntries] = useState<ChallengeParticipantEntry[]>(() =>
    readPreviewChallengeEntries(),
  );
  const [support, setSupport] = useState<SupportState>([]);
  const [submissions, setSubmissions] = useState<AuthorSubmissionsState>(
    createEmptySubmissionsState,
  );
  const [commercial, setCommercial] = useState<CommercialState>(
    createEmptyCommercialState,
  );

  const knownIdsRef = useRef<Record<string, Set<string>>>({});
  const sessionCtrlRef = useRef(new SessionTransitionController());
  const workspaceReadRef = useRef({sequence:0,running:false,writeEpoch:0,pendingWrites:0,writes:new AdminWrites()});
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [saving, setSaving] = useState(false);
  const [writeError, setWriteError] = useState('');
  useEffect(() => {
    if (!saving && !writeError) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saving, writeError]);
  const [syncError, setSyncError] = useState('');

  const isConnectedAdmin = Boolean(authReady && user && adminChecked && isAdmin && !demoMode);
  const staffGate = mountedStaffGate(location.pathname, {
    signedIn: Boolean(user), isAdmin, preview: isolatedPreview || demoMode,
  });
  const customerRoute = !isolatedPreview && !demoMode && !isAdmin &&
    (Boolean(user) || portalMode);
  const accountTarget = customerEntry(import.meta.env.VITE_ASTRALINK_MAIN_ORIGIN,
    location.pathname === '/admin' || location.pathname.startsWith('/admin/'));
  useEffect(() => {
    if (authReady && (!user || adminChecked) && customerRoute && !staffGate && accountTarget) {
      location.replace(accountTarget);
    }
  }, [authReady, user, adminChecked, customerRoute, staffGate, accountTarget]);
  const isConnectedAuthor = Boolean(!customerRoute &&
    authReady && user && !isAdmin && authorChecked && authorProfile && !demoMode,
  );
  const runtimeMode = resolveAppRuntimeMode({
    isConnectedAdmin,
    isConnectedAuthor,
    demoMode,
    isolatedPreview,
    isDevBuild: import.meta.env.DEV,
  });
  const isPreviewMode = runtimeMode === 'preview';

  const authorEmailMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const a of crm.authors) {
      if (a.portalEmail) map[a.id] = a.portalEmail;
    }
    return map;
  }, [crm.authors]);

  const projectAuthorEmailMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of projects) {
      const email = authorEmailMap[p.authorId] ?? p.authorEmail;
      if (email) map[p.id] = email;
    }
    return map;
  }, [projects, authorEmailMap]);

  const publishingApi = useMemo(()=>new PublishingOperationsAdapter(async()=>user?.getIdToken() ?? null),[user]);
  const commercialApi = useMemo(()=>new CommercialOperationsAdapter(async()=>user?.getIdToken() ?? null),[user]);
  const adminTaskToken=useCallback(async()=>user?.getIdToken() ?? null,[user]);
  const taskSnapshot=useMemo(()=>({demo:isPreviewMode,crm,projects,agreements,ops,royalties,support}),[isPreviewMode,crm,projects,agreements,ops,royalties,support]);
  const adminTaskFeeds=useAdminTaskFeeds({snapshot:taskSnapshot,now,enabled:isConnectedAdmin||isPreviewMode,connected:isConnectedAdmin,loading:loadingWorkspace,error:syncError,sessionKey,routeKey:location.hash,commercial,commercialApi,publishingApi,getBearerToken:adminTaskToken});

  const openCommercialProject=(id:string,tab:string)=>{
    if (tab==='payment') location.hash = buildFinanceRecordHash(id).replace(/^#/, '');
    else navigate('projects',id,'payment');
  };
  const activeUid = user?.uid ?? null;

  const clearWorkspaceState = useCallback(() => {
    knownIdsRef.current = {};
    workspaceReadRef.current = {sequence:0,running:false,writeEpoch:0,pendingWrites:0,writes:new AdminWrites()};
    setCrm(createEmptyCrmState());
    setProjects([]);
    setAgreements([]);
    setAgreementSettings(DEFAULT_AGREEMENT_SETTINGS);
    setOps(createEmptyOpsState());
    setRoyalties({ statements: [], events: [] });
    setSupport([]);
    setSubmissions(createEmptySubmissionsState());
    setCommercial(createEmptyCommercialState());
    setSyncError('');
    setLoadingWorkspace(false);
  }, []);

  const refreshWorkspace = useCallback(async (silent = false) => {
    const token = sessionCtrlRef.current.beginRequest();
    const guard=workspaceReadRef.current;
    if (guard.running || guard.pendingWrites > 0 || (silent && guard.writes.failed)) return;
    guard.running=true;
    const sequence=++guard.sequence, epoch=guard.writeEpoch;
    const current=()=>token.isCurrent()&&workspaceReadRef.current===guard&&guard.sequence===sequence&&guard.writeEpoch===epoch&&guard.pendingWrites===0;
    if (!silent) setLoadingWorkspace(true);
    if (!silent) setSyncError('');
    try {
      if (isConnectedAdmin) {
        const snap = await loadPpmsWorkspaceFromFirestore();
        if (!current()) return;
        guard.writes = new AdminWrites();
        setWriteError('');
        knownIdsRef.current = snap.knownIds;
        setCrm(snap.crm);
        setProjects(snap.projects);
        setAgreements(snap.agreements);
        setAgreementSettings(snap.agreementSettings);
        setOps(snap.ops);
        setRoyalties(snap.royalties);
        setSupport(snap.support);
      } else if (isConnectedAuthor && authorProfile && user?.email) {
        const snap = await loadAuthorPortalWorkspaceByUid({
          author: authorProfile,
          getBearerToken: async () => (user ? user.getIdToken() : null),
        });
        if (!current()) return;
        setCrm({ leads: [], authors: [snap.author] });
        setProjects(snap.projects);
        setAgreements(snap.agreements);
        setOps(snap.ops);
        setRoyalties(snap.royalties);
        setSupport(snap.support);
      }
      if (current()) setSyncError('');
    } catch (err) {
      if (!current()) return;
      setSyncError(formatSyncError(err));
    } finally {
      guard.running=false;
      if (token.isCurrent() && workspaceReadRef.current===guard && !silent) setLoadingWorkspace(false);
    }
  }, [isConnectedAdmin, isConnectedAuthor, authorProfile, user]);

  useEffect(() => {
    setSaving(false);
    setWriteError('');
    // Advance session generation immediately on every mode, UID, or auth-session transition
    sessionCtrlRef.current.transition(runtimeMode, activeUid, true);

    if (runtimeMode === 'connected') {
      // Clear any previous user or preview state before loading live Firestore data
      clearWorkspaceState();
      void refreshWorkspace();
    } else if (runtimeMode === 'preview') {
      knownIdsRef.current = {};
      setCrm(createDemoCrm());
      setProjects(createDemoProjects());
      setAgreements(createStarterDemoAgreements());
      setAgreementSettings(DEFAULT_AGREEMENT_SETTINGS);
      setOps(createDemoOps());
      setRoyalties(createDemoRoyalties());
      setSupport(createDemoSupport());
      setSubmissions(createSyntheticSubmissionsState());
      setCommercial(createSyntheticCommercialState());
      setSyncError('');
    } else {
      clearWorkspaceState();
    }
  }, [runtimeMode, activeUid, sessionKey, clearWorkspaceState, refreshWorkspace]);

  // Refresh only the authorized existing workspace; never open broad Firestore listeners for authors.
  useEffect(()=>{
    if (!isConnectedAdmin && !isConnectedAuthor) return;
    const refreshVisible=()=>{
      if(document.visibilityState==='visible')void refreshWorkspace(true);
    };
    const timer=window.setInterval(refreshVisible,isConnectedAdmin?120000:60000);
    window.addEventListener('focus',refreshVisible);
    document.addEventListener('visibilitychange',refreshVisible);
    return ()=>{
      window.clearInterval(timer);
      window.removeEventListener('focus',refreshVisible);
      document.removeEventListener('visibilitychange',refreshVisible);
    };
  },[isConnectedAdmin,isConnectedAuthor,refreshWorkspace,sessionKey]);

  const handleSubmissionsChange = useCallback(
    (next: AuthorSubmissionsState) => {
      if (!isPreviewMode) return;
      setSubmissions(next);
    },
    [isPreviewMode],
  );

  const handleCommercialChange = useCallback(
    (next: CommercialState) => {
      if (!isPreviewMode) return;
      setCommercial(next);
    },
    [isPreviewMode],
  );

  const saveAdmin = useCallback(
    async (task: (uid: string) => Promise<void>) => {
      if (isPreviewMode) return;
      if (!isConnectedAdmin || !user) throw new Error('Sign in as an administrator to save.');
      const token = sessionCtrlRef.current.beginRequest();
      const guard = workspaceReadRef.current;
      const current = () => token.isCurrent() && workspaceReadRef.current === guard;
      guard.writeEpoch++;
      guard.pendingWrites++;
      setSaving(true);
      try {
        await guard.writes.enqueue(current, () => task(user.uid));
      } catch (error) {
        const message = formatSyncError(error);
        if (current()) setWriteError(previous => previous || message);
        throw new Error(message);
      } finally {
        guard.pendingWrites--;
        if (current() && guard.pendingWrites === 0) setSaving(false);
      }
    },
    [isConnectedAdmin, isPreviewMode, user],
  );

  // Existing optimistic editors use the shared pending/error banner.
  const runSync = useCallback((task: (uid: string) => Promise<void>) => {
    void saveAdmin(task).catch(() => {});
  }, [saveAdmin]);

  const handleCrmChange = async (next: CrmState) => {
    if (next === crm) return;
    if (!isPreviewMode) await saveAdmin((uid) => syncCrm(crm, next, knownIdsRef.current, uid));
    setCrm(next);
  };
  const handleBindAuthorPortalEmail = (authorId: string, email: string) => {
    if (!isConnectedAdmin || !user) return;
    return saveAdmin((uid) =>
      propagateAuthorPortalEmail(
        authorId,
        email,
        { projects, agreements, ops, royalties, support },
        knownIdsRef.current,
        uid,
      ),
    );
  };
  const syncLiveBooksToRoyalties = (nextProjects: ProjectState, nextOps: OpsState) => {
    const synced = syncRegisteredBooksInState(
      royalties,
      nextProjects,
      crm.authors,
      agreements,
      nextOps,
    );
    // Registered books are derived from projects and catalogue entries, not ledger writes.
    if (synced !== royalties) setRoyalties(synced);
  };
  const handleProjectsChange = async (next: ProjectState) => {
    if (!isPreviewMode) await saveAdmin(uid => syncProjects(projects, next, knownIdsRef.current, uid, authorEmailMap));
    setProjects(next);
    syncLiveBooksToRoyalties(next, ops);
  };
  const syncExecutedAgreementsToAuthors = useCallback(
    (prevAgreements: AgreementState, nextAgreements: AgreementState) => {
      const prevStatusById = new Map(prevAgreements.map((a) => [a.id, a.status]));
      const newlyExecuted = nextAgreements.filter(
        (ag) =>
          ag.status === 'signed_and_executed' && prevStatusById.get(ag.id) !== 'signed_and_executed',
      );
      if (newlyExecuted.length === 0) return;

      const atIso = new Date().toISOString();
      let workingAuthors = crm.authors;
      let changed = false;

      for (const ag of newlyExecuted) {
        const outcome = activateAuthorProfileFromAgreement(workingAuthors, ag, atIso);
        if (outcome.author) {
          workingAuthors = outcome.authors;
          changed = true;
          if (outcome.needsProfileCompletion) {
            pushPreviewNotification({
              dedupeKey: `profile_incomplete:${ag.authorId}`,
              eventType: 'profile_completion_unlocked',
              recipientRole: 'author',
              projectId: ag.projectId,
              authorId: ag.authorId,
              bookTitle: ag.snapshot.title,
              targetStage: 'profile',
              title: 'Complete your author profile',
              message:
                'Your publishing agreement is executed. Open My Profile to complete your personal, bank, biography, and photograph details.',
            });
          }
        }
      }

      if (changed) {
        const prevCrm = crm;
        const nextCrm: CrmState = { ...crm, authors: workingAuthors };
        setCrm(nextCrm);
        runSync((uid) => syncCrm(prevCrm, nextCrm, knownIdsRef.current, uid));
      }

      // Idempotently reflect executed agreement readiness & register financial obligation in preview state
      if (isPreviewMode) {
        const todayIso = atIso.slice(0, 10);
        setCommercial((prevCommercial) => {
          let workingCommercial = prevCommercial;
          let commercialChanged = false;

          const nextRequests = workingCommercial.requests.map((req) => {
            const matched = newlyExecuted.find((ag) => ag.projectId === req.projectId);
            if (!matched || req.agreementExecuted) return req;
            commercialChanged = true;
            return {
              ...req,
              stage: 'signed' as const,
              agreementExecuted: true,
              agreementExecutedAt: matched.execution?.authorSignedAt || atIso,
              paymentReady: true,
              updatedAt: atIso,
            };
          });
          if (commercialChanged) {
            workingCommercial = { ...workingCommercial, requests: nextRequests };
          }

          for (const ag of newlyExecuted) {
            const withObligation = ensureFinancialObligationForExecutedAgreement(
              workingCommercial,
              ag,
              atIso,
              todayIso,
            );
            if (withObligation !== workingCommercial) {
              workingCommercial = withObligation;
              commercialChanged = true;
            }
          }

          return commercialChanged ? workingCommercial : prevCommercial;
        });
      }
    },
    [crm, isPreviewMode, runSync],
  );

  const handleAgreementsChange = (next: AgreementState) => {
    const prev = agreements;
    setAgreements(next);
    runSync((uid) => syncAgreements(prev, next, knownIdsRef.current, uid, authorEmailMap));
    syncExecutedAgreementsToAuthors(prev, next);
  };
  const handleSaveAgreementSettings = async (next: PublisherAgreementSettings) => {
    await saveAdmin((uid) => syncAgreementSettings(next, knownIdsRef.current, uid, agreementSettings));
    setAgreementSettings(next);
  };
  const handleOpsChange = async (next: OpsState) => {
    if (!isPreviewMode) await saveAdmin(uid => syncOps(ops, next, knownIdsRef.current, uid, projectAuthorEmailMap));
    setOps(next);
    syncLiveBooksToRoyalties(projects, next);
  };
  const handleRoyaltiesChange = async (next: RoyaltyState) => {
    if (isPreviewMode) { setRoyalties(next); return; }
    if (import.meta.env.DEV && import.meta.env.MODE !== 'ppms-emulator' &&
        import.meta.env.VITE_DEV_PREVIEW_PUBLISHING_API === 'true') {
      throw new Error('Hosted ledger writes are unavailable with temporary development storage.');
    }
    const {authorId, body} = royaltyWrite(royalties,next);
    let saved: Awaited<ReturnType<typeof publishingApi.saveRoyalty>> | undefined;
    await saveAdmin(async () => { saved = await publishingApi.saveRoyalty(authorId,body); });
    const patch = saved;
    if (!patch) throw Error('Missing royalty confirmation.');
    setRoyalties(current => applyLedgerPatch(current,patch));
  };
  useEffect(() => {
    if (!isConnectedAdmin || !publishingApi.configured) {
      if (isPreviewMode) setRoyaltyBookConfigs(readPreviewBookRoyaltyConfigs());
      return;
    }
    let alive = true;
    void publishingApi
      .listAdminRoyaltyBookConfigs()
      .then((res) => {
        if (alive && Array.isArray(res?.items)) {
          const nextMap: BookRoyaltyConfigMap = {};
          for (const item of res.items) {
            if (item?.projectId) nextMap[item.projectId] = item;
          }
          setRoyaltyBookConfigs(nextMap);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [isConnectedAdmin, isPreviewMode, publishingApi, sessionKey]);

  useEffect(() => {
    if (!isConnectedAdmin || !publishingApi.configured) {
      if (isPreviewMode) {
        setCertMasterSettings(readPreviewCertificateMasterSettings());
        setBookCertificates(readPreviewBookCertificates());
      }
      return;
    }
    let alive = true;
    void Promise.all([
      publishingApi.getCertificateMasterSettings().catch(() => ({ settings: null })),
      publishingApi.listStaffBookCertificates().catch(() => ({ items: [] })),
    ]).then(([masterRes, certsRes]) => {
      if (!alive) return;
      if (masterRes?.settings) {
        setCertMasterSettings({ ...DEFAULT_CERTIFICATE_MASTER_SETTINGS, ...masterRes.settings });
      }
      if (Array.isArray(certsRes?.items)) {
        const map: Record<string, BookCertificateRecord> = {};
        for (const item of certsRes.items) {
          if (item?.projectId) map[item.projectId] = item;
        }
        setBookCertificates(map);
      }
    });
    return () => {
      alive = false;
    };
  }, [isConnectedAdmin, isPreviewMode, publishingApi, sessionKey]);

  const handleSaveCertificateMasterSettings = async (next: CertificateMasterSettings) => {
    if (isPreviewMode) {
      setCertMasterSettings(next);
      writePreviewCertificateMasterSettings(next);
      return;
    }
    const saved = await publishingApi.saveCertificateMasterSettings(next);
    setCertMasterSettings({ ...DEFAULT_CERTIFICATE_MASTER_SETTINGS, ...saved.settings });
  };

  useEffect(() => {
    if (!isConnectedAdmin || !publishingApi.configured) {
      if (isPreviewMode) {
        setPlanCatalogConfig(readPreviewPlanCatalog());
        setWebsiteEnquiries(readPreviewEnquiries());
      }
      return;
    }
    let alive = true;
    void Promise.all([
      publishingApi.getStaffPlanCatalog().catch(() => null),
      publishingApi.listStaffEnquiries().catch(() => ({ items: [] })),
    ]).then(([catRes, enqRes]) => {
      if (!alive) return;
      if (catRes && Array.isArray(catRes.plans) && catRes.plans.length > 0) {
        setPlanCatalogConfig(catRes);
      }
      if (Array.isArray(enqRes?.items)) {
        setWebsiteEnquiries(enqRes.items);
      }
    });
    return () => {
      alive = false;
    };
  }, [isConnectedAdmin, isPreviewMode, publishingApi, sessionKey]);

  useEffect(() => {
    if (!isConnectedAdmin || !publishingApi.configured) {
      if (isPreviewMode) {
        setFinanceLedger(readPreviewFinanceLedger());
      }
      return;
    }
    let alive = true;
    void publishingApi
      .getStaffFinanceLedger()
      .then((res) => {
        if (alive && res) setFinanceLedger(res);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [isConnectedAdmin, isPreviewMode, publishingApi, sessionKey]);

  const handleSaveFinanceInvoiceSettings = async (next: FinanceInvoiceSettings) => {
    if (isPreviewMode) {
      setFinanceLedger((prev) => {
        const updated = { ...prev, settings: next };
        writePreviewFinanceLedger(updated);
        return updated;
      });
      return;
    }
    const res = await publishingApi.saveStaffFinanceInvoiceSettings(next);
    setFinanceLedger((prev) => ({ ...prev, settings: res.settings }));
  };

  const handleRecordFinanceOfflinePayment = async (input: {
    projectId: string;
    amountPaise: number;
    packageAgreedPaise?: number;
    method: PaymentChannelMethod;
    referenceId: string;
    paidAt: string;
    buyerGstin?: string;
    notes?: string;
  }): Promise<FinanceGstInvoiceRecord | void> => {
    if (isPreviewMode) {
      const proj = projects.find((p) => p.id === input.projectId);
      if (!proj) throw new Error('Book project not found.');
      const author = crm.authors.find((a) => a.id === proj.authorId) ?? null;
      const planCfg = planCatalogConfig.plans.find(
        (p) =>
          p.planName.toLowerCase() === String(proj.plan?.name || '').toLowerCase() ||
          p.planId.toLowerCase() === String(proj.plan?.name || '').toLowerCase(),
      );
      const outcome = createLocalFinanceTransactionAndInvoice({
        ledger: financeLedger,
        project: proj,
        author,
        gstMode: planCfg?.gstMode ?? financeLedger.settings.defaultGstMode,
        amountPaise: input.amountPaise,
        packageAgreedPaise: input.packageAgreedPaise,
        method: input.method,
        referenceId: input.referenceId,
        paidAt: input.paidAt,
        buyerGstin: input.buyerGstin,
        notes: input.notes,
        recordedBy: user?.email || 'Admin',
      });
      setFinanceLedger(outcome.nextLedger);
      writePreviewFinanceLedger(outcome.nextLedger);
      return outcome.invoice;
    }

    const saved = await publishingApi.recordStaffOfflinePayment(input);
    setFinanceLedger((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        nextSequence: (prev.settings.nextSequence || 1) + 1,
      },
      packageOverridesPaise: {
        ...prev.packageOverridesPaise,
        [input.projectId]: saved.invoice.packageAgreedPaise,
      },
      transactions: [saved.transaction, ...prev.transactions],
      invoices: [saved.invoice, ...prev.invoices],
    }));
    return saved.invoice;
  };

  const handleAddMiscOtherIncome = async (input: {
    title: string;
    category: string;
    amountPaise: number;
    receivedDate: string;
    reference?: string;
  }) => {
    if (isPreviewMode) {
      const entry = {
        id: `INC-${Date.now().toString(36).toUpperCase()}`,
        ...input,
      };
      setFinanceLedger((prev) => {
        const updated = { ...prev, miscOtherIncome: [entry, ...prev.miscOtherIncome] };
        writePreviewFinanceLedger(updated);
        return updated;
      });
      return;
    }
    const res = await publishingApi.addStaffMiscOtherIncome(input);
    setFinanceLedger((prev) => ({
      ...prev,
      miscOtherIncome: [res.entry, ...prev.miscOtherIncome],
    }));
  };

  useEffect(() => {
    if (!isConnectedAdmin || !publishingApi.configured) {
      if (isPreviewMode) {
        setWritingChallenges(readPreviewChallenges());
        setChallengeEntries(readPreviewChallengeEntries());
      }
      return;
    }
    let alive = true;
    void publishingApi
      .listStaffChallenges()
      .then((res) => {
        if (!alive || !res) return;
        if (Array.isArray(res.challenges)) setWritingChallenges(res.challenges);
        if (Array.isArray(res.entries)) setChallengeEntries(res.entries);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [isConnectedAdmin, isPreviewMode, publishingApi, sessionKey]);

  const handleSaveWritingChallenge = async (
    next: WritingChallengeRecord,
  ): Promise<WritingChallengeRecord | void> => {
    if (isPreviewMode) {
      setWritingChallenges((prev) => {
        const exists = prev.some((c) => c.id === next.id);
        const updated = exists
          ? prev.map((c) => (c.id === next.id ? next : c))
          : [next, ...prev];
        writePreviewChallenges(updated);
        return updated;
      });
      return next;
    }
    const res = await publishingApi.saveStaffChallenge(next);
    setWritingChallenges((prev) => {
      const exists = prev.some((c) => c.id === res.challenge.id);
      return exists
        ? prev.map((c) => (c.id === res.challenge.id ? res.challenge : c))
        : [res.challenge, ...prev];
    });
    return res.challenge;
  };

  const handleAddChallengeOfflineEntry = async (
    challengeId: string,
    input: {
      authorName: string;
      penName?: string;
      email?: string;
      phone: string;
      state?: string;
      shippingAddress?: string;
      amountPaidPaise: number;
      paymentReference: string;
    },
  ) => {
    if (isPreviewMode) {
      const ch = writingChallenges.find((c) => c.id === challengeId);
      const nowAt = new Date().toISOString();
      const newEntry: ChallengeParticipantEntry = {
        id: `CHE-${Date.now().toString(36).toUpperCase()}`,
        challengeId,
        challengeSlug: ch?.slug || challengeId,
        challengeTitle: ch?.title || 'Writing Challenge',
        authorName: input.authorName,
        penName: input.penName || '',
        email: input.email || '',
        phone: input.phone,
        state: input.state || 'Rajasthan',
        shippingAddress: input.shippingAddress || '',
        paymentStatus: input.amountPaidPaise > 0 ? 'paid' : 'free',
        amountPaidPaise: input.amountPaidPaise,
        paymentMethod: 'offline_upi',
        paymentReference: input.paymentReference,
        writeupTitle: '',
        writeupBody: '',
        authorShortBio: '',
        wordCount: 0,
        submissionState: 'awaiting_submission',
        expectedPublicationDate: ch?.expectedPublicationDate,
        joinedAt: nowAt,
        updatedAt: nowAt,
      };
      setChallengeEntries((prev) => {
        const updated = [newEntry, ...prev];
        writePreviewChallengeEntries(updated);
        return updated;
      });
      return;
    }
    const res = await publishingApi.addStaffChallengeOfflineEntry(challengeId, input);
    setChallengeEntries((prev) => [res.entry, ...prev]);
  };

  const handleReviewChallengeEntry = async (
    entryId: string,
    patch: {
      submissionState?: ChallengeSubmissionState;
      editorialNote?: string;
      courierName?: string;
      trackingNumber?: string;
      issueCertificate?: boolean;
    },
  ) => {
    if (isPreviewMode) {
      const year = new Date().getFullYear();
      setChallengeEntries((prev) => {
        const updated = prev.map((e) => {
          if (e.id !== entryId) return e;
          const certId =
            patch.issueCertificate && !e.certificateId
              ? `AST-CHCERT-${year}-${e.id.slice(-5).toUpperCase()}`
              : e.certificateId;
          return {
            ...e,
            ...(patch.submissionState ? { submissionState: patch.submissionState } : {}),
            ...(patch.editorialNote !== undefined ? { editorialNote: patch.editorialNote } : {}),
            ...(patch.courierName !== undefined ? { courierName: patch.courierName } : {}),
            ...(patch.trackingNumber !== undefined ? { trackingNumber: patch.trackingNumber } : {}),
            ...(certId
              ? {
                  certificateId: certId,
                  certificateIssuedAt: e.certificateIssuedAt || new Date().toISOString(),
                }
              : {}),
            updatedAt: new Date().toISOString(),
          };
        });
        writePreviewChallengeEntries(updated);
        return updated;
      });
      return;
    }
    const res = await publishingApi.reviewStaffChallengeEntry(entryId, patch);
    setChallengeEntries((prev) => prev.map((e) => (e.id === entryId ? res.entry : e)));
  };

  const handleBulkIssueChallengeCertificates = async (
    challengeId: string,
  ): Promise<{ issuedCount: number } | void> => {
    if (isPreviewMode) {
      const year = new Date().getFullYear();
      let issuedCount = 0;
      setChallengeEntries((prev) => {
        const updated = prev.map((e) => {
          if (
            e.challengeId !== challengeId ||
            e.submissionState !== 'approved' ||
            e.certificateId
          ) {
            return e;
          }
          issuedCount += 1;
          return {
            ...e,
            certificateId: `AST-CHCERT-${year}-${e.id.slice(-5).toUpperCase()}`,
            certificateIssuedAt: new Date().toISOString(),
          };
        });
        writePreviewChallengeEntries(updated);
        return updated;
      });
      return { issuedCount };
    }
    const res = await publishingApi.bulkIssueStaffChallengeCertificates(challengeId);
    const refreshed = await publishingApi.listStaffChallenges();
    if (Array.isArray(refreshed?.entries)) setChallengeEntries(refreshed.entries);
    return res;
  };

  const handleSavePlanCatalog = async (next: PlanCatalogConfig) => {
    if (isPreviewMode) {
      setPlanCatalogConfig(next);
      writePreviewPlanCatalog(next);
      return;
    }
    const saved = await publishingApi.saveStaffPlanCatalog(next);
    setPlanCatalogConfig(saved);
  };

  const handleUpdateWebsiteEnquiry = async (
    enquiryId: string,
    patch: { status?: EnquiryStatus; staffNotes?: string },
  ) => {
    if (isPreviewMode) {
      setWebsiteEnquiries((prev) => {
        const next = prev.map((e) =>
          e.id === enquiryId
            ? {
                ...e,
                ...(patch.status ? { status: patch.status } : {}),
                ...(patch.staffNotes !== undefined ? { staffNotes: patch.staffNotes } : {}),
                updatedAt: new Date().toISOString(),
              }
            : e,
        );
        writePreviewEnquiries(next);
        return next;
      });
      return;
    }
    const res = await publishingApi.updateStaffEnquiry(enquiryId, patch);
    setWebsiteEnquiries((prev) =>
      prev.map((e) => (e.id === enquiryId ? res.enquiry : e)),
    );
  };

  const handleSaveBookCertificate = async (
    next: BookCertificateRecord,
  ): Promise<BookCertificateRecord> => {
    if (isPreviewMode) {
      setBookCertificates((prev) => ({ ...prev, [next.projectId]: next }));
      writePreviewBookCertificate(next);
      return next;
    }
    const saved = await publishingApi.saveStaffBookCertificate(next.projectId, next);
    setBookCertificates((prev) => ({ ...prev, [next.projectId]: saved.certificate }));
    return saved.certificate;
  };

  const handleSaveBookRoyaltyConfig = async (cfg: BookRoyaltyConfig) => {
    if (isPreviewMode) {
      setRoyaltyBookConfigs((prev) => {
        const next = { ...prev, [cfg.projectId]: cfg };
        writePreviewBookRoyaltyConfigs(next);
        return next;
      });
      return;
    }
    const saved = await publishingApi.saveAdminRoyaltyBookConfig(cfg.projectId, cfg);
    setRoyaltyBookConfigs((prev) => ({
      ...prev,
      [cfg.projectId]: saved?.config ?? cfg,
    }));
  };

  const handleSupportChange = async (next: SupportState) => {
    if (!isPreviewMode) {
      await saveAdmin((uid) => syncSupport(support, next, knownIdsRef.current, uid, authorEmailMap));
    }
    setSupport(next);
  };

  useEffect(() => {
    const onHash = () => {
      setPortalMode(isPortalHash(location.hash));
      setBookstoreMode(isBookstoreHash(location.hash));
      setRawHash(location.hash);
      setFinanceRoute(parseFinanceHash(location.hash));
      setGalleryMode(isDesignSystemHash(location.hash));
      setRoute(parseRoute(location.hash));
      setSelected(readPart(2));
      setSelectedTab(readPart(3));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Redirect consolidated legacy commercial links (#/commercial/requests, quotations, additional-services) to Agreements
  useEffect(() => {
    if (financeRoute.redirectToAgreements) {
      location.hash = '/agreements';
    }
  }, [financeRoute.redirectToAgreements]);

  const searchItems = useMemo<WorkspaceSearchItem[]>(() => {
    const items: WorkspaceSearchItem[] = [
      {
        id: 'sub:finance:other-income',
        label: 'Finance — Other Income & Royalty Share',
        context: 'Astralink publisher share from book royalties & ancillary revenue',
        href: '#/finance/other-income',
        group: 'Subviews',
      },
      {
        id: 'sub:plans:promo-codes',
        label: 'Plans & Offers — Promo Codes',
        context: 'Discount coupons for Website & Author Portal',
        href: '#/plans/promo-codes',
        group: 'Subviews',
      },
      {
        id: 'sub:enquiries:inbox',
        label: 'Enquiries — Website Consultations & Contact Forms',
        context: 'First-party form inbox with instant email routing',
        href: '#/enquiries',
        group: 'Subviews',
      },
      {
        id: 'sub:challenges:participants',
        label: 'Challenges — Co-Author Submissions & Compilation',
        context: 'Multi-author writing challenges, homepage flyer, and bulk QR certificates',
        href: '#/challenges/participants',
        group: 'Subviews',
      },
    ];
    for (const a of crm.authors) {
      items.push({
        id: `author:${a.id}`,
        label: a.name,
        context: `Author · ${a.id}${a.title ? ` · ${a.title}` : ''}`,
        href: `#/authors/${encodeURIComponent(a.id)}`,
        group: 'Records',
      });
    }
    for (const p of projects) {
      items.push({
        id: `project:${p.id}`,
        label: p.title,
        context: `Project · ${p.id} · ${p.plan.name}`,
        href: `#/projects/${encodeURIComponent(p.id)}/overview`,
        group: 'Records',
      });
    }
    for (const ag of agreements) {
      items.push({
        id: `agreement:${ag.id}`,
        label: `${ag.snapshot.title} (${ag.id})`,
        context: `Agreement · ${ag.status.replace(/_/g, ' ')}`,
        href: `#/agreements/${encodeURIComponent(ag.id)}`,
        group: 'Records',
      });
    }
    for (const plan of commercial.paymentPlans) {
      const authorName =
        crm.authors.find((a) => a.id === plan.authorId)?.name ?? plan.authorId;
      const bookTitle =
        projects.find((p) => p.id === plan.projectId)?.title ?? plan.projectId;
      items.push({
        id: `finance:${plan.projectId}`,
        label: `${authorName} — ${bookTitle}`,
        context: `Finance · ${plan.projectId}`,
        href: buildFinanceRecordHash(plan.projectId),
        group: 'Records',
      });
    }
    for (const req of commercial.requests) {
      items.push({
        id: `request:${req.id}`,
        label: req.bookTitle,
        context: `Publishing request · ${req.authorName} · ${req.id}`,
        href: '#/agreements',
        group: 'Records',
      });
    }
    for (const t of support) {
      items.push({
        id: `support:${t.id}`,
        label: t.subject,
        context: `Support · ${t.id} · ${t.state.replace(/_/g, ' ')}`,
        href: `#/support/${encodeURIComponent(t.id)}`,
        group: 'Records',
      });
    }
    return items;
  }, [crm.authors, projects, agreements, commercial.paymentPlans, commercial.requests, support]);

  const unreadEnquiriesCount = useMemo(
    () => websiteEnquiries.filter((e) => e.status === 'new').length,
    [websiteEnquiries],
  );

  if (galleryMode && designSystemGalleryEnabled) {
    return (
      <Suspense
        fallback={
          <main className="auth-gate">
            <section className="panel auth-card">
              <div className="detail-body">
                <AstralinkLoader label="Loading gallery…" />
              </div>
            </section>
          </main>
        }
      >
        <DesignSystemGallery onBack={() => navigate('dashboard')} />
      </Suspense>
    );
  }

  if (!authReady || (user && (!adminChecked || !authorChecked))) {
    return (
      <main className="auth-gate" data-theme={appearance.theme}><AstralinkLoader label="Connecting…" /></main>
    );
  }

  if (customerRoute && !staffGate) {
    return <main className="auth-gate" data-theme={appearance.theme}>
      {accountTarget ? <AstralinkLoader label="Opening My Account…" /> :
        <section className="panel auth-card">
          <h1>My Account</h1>
          <p>Open My Account on the Astralink website to manage your books.</p>
          {user && <button type="button" className="secondary-button" onClick={() => void signOutUser()}>Sign out</button>}
        </section>}
    </main>;
  }

  if (staffGate || (!user && !demoMode)) {
    return (
      <StaffSignInGate
        switchAccount={staffGate === 'switch'}
        theme={appearance.theme}
        motion={appearance.motion}
        signingIn={signingIn}
        errorMessage={sessionExpiredNotice || authError || undefined}
        onSignInWithGoogle={() => void signInWithGoogle()}
        onSignInWithEmailPassword={signInWithEmailPassword}
        onSendPasswordReset={sendStaffPasswordReset}
        onRequestEmailOtp={requestStaffEmailOtp}
        onVerifyEmailOtp={verifyStaffEmailOtp}
        onSignInWithMobilePassword={signInWithMobilePassword}
        onRequestMobileOtp={requestMobileSmsOtp}
        onVerifyMobileOtp={verifyMobileSmsOtp}
        onEnterAdminPreview={() => {
          enterDemoMode();
          if (portalMode || bookstoreMode || !location.hash) navigate('dashboard');
        }}
        onEnterAuthorPreview={() => {
          enterDemoMode();
          openPortalHash('DEMO-A01');
        }}
        onEnterBookstorePreview={() => {
          enterDemoMode();
          location.hash = '/bookstore/overview';
        }}
      />
    );
  }

  // Signed-in non-admin user who is NOT linked to an activated author workspace yet
  if (user && !isAdmin && !authorProfile && !demoMode) {
    if (publishingApi.configured) {
      return (
        <Suspense
          fallback={
            <main className="auth-gate" data-theme={appearance.theme}><AstralinkLoader label="Loading account…" /></main>
          }
        >
          <AuthorPortal
            key={`onboarding:${user.uid}`}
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
                accountProfile ?? fallbackAuthor,
              );
              return { bankVerificationInvalidated: res.bankVerificationInvalidated };
            }}
          />
        </Suspense>
      );
    }
    return (
      <UnlinkedAccountGate
        theme={appearance.theme}
        motion={appearance.motion}
        email={user.email}
        bootstrappedAdminEmail={BOOTSTRAPPED_ADMIN_EMAIL}
        authError={authError || undefined}
        onSwitchAccount={() => void signInWithGoogle()}
        onSignOut={() => void signOutUser()}
      />
    );
  }

  // The customer-facing portal must never fall back to synthetic author identities.
  // Internal read-only Admin previews remain separate from this authenticated workspace.
  // The isolated localhost fixture build is retained only for automated UI regression tests.
  const localAuthorFixture = isolatedPreview && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) && demoMode && portalMode;
  if (portalMode && !isConnectedAuthor && !localAuthorFixture) {
    return (
      <AuthGateFrame theme={appearance.theme} motion={appearance.motion} kicker="Astralink Publishing"
        title="Author Portal" subtitle="Sign in with your author account to view your publishing records.">
        <button type="button" className="secondary-button" onClick={() => navigate('dashboard')}>Return to account</button>
      </AuthGateFrame>
    );
  }
  if (isConnectedAuthor || localAuthorFixture) {
    const portalAuthor = isConnectedAuthor
      ? crm.authors.find((a) => a.id === authorProfile!.id) ?? authorProfile!
      : crm.authors.find((a) => a.id === selected) ?? crm.authors[0] ?? null;

    if (!portalAuthor) return <main className="auth-gate" data-theme={appearance.theme}><AstralinkLoader label="Loading publishing records…" /></main>;
    const validPortalTabs: PortalTab[] = [
      'overview',
      'agreements',
      'projects',
      'challenges',
      'payments',
      'royalties',
      'documents',
      'plans',
      'support',
      'profile',
    ];
    const initialPortalTab: PortalTab = validPortalTabs.includes(selectedTab as PortalTab)
      ? (selectedTab as PortalTab)
      : 'overview';

    const runAuthorWrite=async <T,>(operation:()=>Promise<T>):Promise<T>=>{
      const guard=workspaceReadRef.current;
      const token=sessionCtrlRef.current.beginRequest();
      guard.writeEpoch++;
      guard.pendingWrites++;
      try{
        const result=await operation();
        if(!token.isCurrent()||workspaceReadRef.current!==guard)throw new Error('Account session changed. Sign in again.');
        return result;
      } finally {
        guard.pendingWrites=Math.max(0,guard.pendingWrites-1);
      }
    };

    const portalConfirmAgreement = (next: AgreementState, updated: DemoAgreement) => {
      if (isConnectedAuthor && user) {
        setAgreements(next);
        setSyncError('');
        void runAuthorWrite(()=>authorConfirmAgreementInFirestore(updated, user.uid)).catch((e) =>
          setSyncError(formatSyncError(e)),
        );
      } else {
        handleAgreementsChange(next);
      }
    };

    const portalSignAgreement = (next: AgreementState, updated: DemoAgreement) => {
      const prevAgreements = agreements;
      if (isConnectedAuthor && user) {
        setAgreements(next);
        setSyncError('');
        void runAuthorWrite(()=>authorExecuteAgreementInFirestore(updated, user.uid))
          .then(() => {
            syncExecutedAgreementsToAuthors(prevAgreements, next);
          })
          .catch((e) => setSyncError(formatSyncError(e)));
      } else {
        handleAgreementsChange(next);
      }
    };

    const portalUpdateProfile = async (
      patch: AuthorPortalProfilePatch,
    ): Promise<{ bankVerificationInvalidated: boolean }> => {
      const atIso = new Date().toISOString();
      if (isConnectedAuthor && user) {
        const res = await runAuthorWrite(()=>updateAuthorProfileViaApi(
          patch as Record<string, unknown>,
          () => user.getIdToken(),
          portalAuthor,
        ));
        setCrm((prev) => ({
          ...prev,
          authors: prev.authors.some((a) => a.id === res.author.id)
            ? prev.authors.map((a) => (a.id === res.author.id ? res.author : a))
            : [res.author],
        }));
        return { bankVerificationInvalidated: res.bankVerificationInvalidated };
      }

      const outcome = applyAuthorPortalProfileUpdate(
        crm.authors,
        agreements,
        portalAuthor.id,
        patch,
        atIso,
      );
      await handleCrmChange({ ...crm, authors: outcome.authors });

      if (outcome.completion.status === 'complete') {
        const reminders = readPreviewNotifications('author', portalAuthor.id).filter(
          (n) => n.targetStage === 'profile' && !n.read,
        );
        for (const item of reminders) {
          markPreviewNotificationRead(item.id);
        }
      }

      return { bankVerificationInvalidated: outcome.bankVerificationInvalidated };
    };

    const portalProofDecision = (next: ProjectState, updated: Project) => {
      if (isConnectedAuthor && user) {
        setProjects(next);
        setSyncError('');
        void runAuthorWrite(()=>authorSubmitProofDecisionInFirestore(updated, user.uid)).catch((e) =>
          setSyncError(formatSyncError(e)),
        );
      } else {
        void handleProjectsChange(next).catch(() => {});
      }
    };

    const portalCreateTicket = (next: SupportState, created: Ticket) => {
      if (isConnectedAuthor && user && user.email) {
        setSupport(next);
        setSyncError('');
        void runAuthorWrite(()=>authorCreateSupportTicketInFirestore(created, user.email!, user.uid)).catch((e) =>
          setSyncError(formatSyncError(e)),
        );
      } else {
        void handleSupportChange(next).catch(() => {});
      }
    };

    const portalReplyTicket = (next: SupportState, updated: Ticket) => {
      if (isConnectedAuthor && user) {
        setSupport(next);
        setSyncError('');
        void runAuthorWrite(()=>authorReplySupportTicketInFirestore(updated, user.uid)).catch((e) =>
          setSyncError(formatSyncError(e)),
        );
      } else {
        void handleSupportChange(next).catch(() => {});
      }
    };

    return (
      <Suspense
        fallback={
          <main className="auth-gate" data-theme={appearance.theme}>
            <AstralinkLoader label="Loading Author Portal…" />
          </main>
        }
      >
        <AuthorPortal
          key={sessionKey + ':' + portalAuthor.id + ':' + initialPortalTab}
          author={portalAuthor}
          hasVerifiedAuthorWorkspace={
            isConnectedAuthor ? true : projects.some((p) => p.authorId === portalAuthor.id)
          }
          allAuthors={!isConnectedAuthor ? crm.authors : undefined}
          onSwitchAuthor={!isConnectedAuthor ? (id) => openPortalHash(id) : undefined}
          projects={projects}
          agreements={agreements}
          ops={ops}
          commercial={commercial}
          onCommercialChange={handleCommercialChange}
          royalties={royalties}
          support={support}
          publishingApi={isConnectedAuthor ? publishingApi : undefined}
          commercialApi={isConnectedAuthor ? commercialApi : undefined}
          connected={isConnectedAuthor || isConnectedAdmin}
          isAdminPreview={!isConnectedAuthor}
          loading={loadingWorkspace}
          syncError={syncError}
          initialTab={initialPortalTab}
          onRefresh={() => void refreshWorkspace()}
          onExitToAdmin={!isConnectedAuthor ? () => navigate('dashboard') : undefined}
          onSignOut={isConnectedAuthor ? () => void signOutUser() : undefined}
          onConfirmAgreement={portalConfirmAgreement}
          onSignAgreement={portalSignAgreement}
          onProofDecision={portalProofDecision}
          onCreateTicket={portalCreateTicket}
          onReplyTicket={portalReplyTicket}
          onUpdateProfile={portalUpdateProfile}
        />
      </Suspense>
    );
  }

  // Independent Bookstore Management Workspace (M04) — strictly isolated to authorized preview mode
  if (bookstoreMode) {
    if (!canAccessSyntheticBookstore(runtimeMode)) {
      const availability = resolveBookstoreWorkspaceAvailability(runtimeMode);
      return (
        <AuthGateFrame
          theme={appearance.theme}
          motion={appearance.motion}
          kicker="Bookstore"
          title={availability.title}
          subtitle={availability.message}
          ariaLabel="Bookstore workspace unavailable"
        >
          <div className="flex justify-center" role="status">
            <button
              type="button"
              className="inline-flex min-h-[46px] w-full items-center justify-center rounded-[14px] bg-[#0A2A66] px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#173D78]"
              onClick={() => navigate('dashboard')}
            >
              Return to Publishing
            </button>
          </div>
        </AuthGateFrame>
      );
    }

    const publishingProjectSummaries = resolveBookstorePublishingProjects(
      runtimeMode,
      projects.map((p) => ({
        id: p.id,
        title: p.title,
        authorName: crm.authors.find((a) => a.id === p.authorId)?.name ?? p.authorId,
        stage: p.stage,
      })),
    );
    return (
      <Suspense
        fallback={
          <main className="auth-gate" data-theme={appearance.theme}>
            <AstralinkLoader />
          </main>
        }
      >
        <BookstoreWorkspaceApp
          key={sessionKey}
          runtimeMode={runtimeMode}
          appearanceTheme={appearance.theme}
          appearanceMotion={appearance.motion}
          publishingProjects={publishingProjectSummaries}
          getBearerToken={user ? () => user.getIdToken() : undefined}
          onExitToPublishing={() => navigate('dashboard')}
          onOpenAuthorPortal={() => openPortalHash('DEMO-A01')}
        />
      </Suspense>
    );
  }

  const isPlansMode = /^#\/?plans(?:\/|$)/i.test(rawHash);
  const isEnquiriesMode = /^#\/?enquiries(?:\/|$)/i.test(rawHash);
  const isChallengesMode = /^#\/?challenges(?:\/|$)/i.test(rawHash);
  const isFinanceOtherIncome = /^#\/?(?:finance|commercial)\/(?:royalty-income|other-income)(?:\/|$)/i.test(
    rawHash,
  );
  const isFinanceMode = financeRoute.isFinance || isFinanceOtherIncome;
  const activeFinanceHubTab: 'receivables' | 'transactions' | 'invoices' | 'other-income' =
    isFinanceOtherIncome
      ? 'other-income'
      : financeRoute.tab === 'transactions'
        ? 'transactions'
        : financeRoute.tab === 'invoices'
          ? 'invoices'
          : 'receivables';
  const effectiveRoute = financeRoute.redirectToAgreements ? 'agreements' : route;
  const meta = modules.find((m) => m.id === effectiveRoute)!;
  const dashboardView:
    | 'queue'
    | 'my-tasks'
    | 'team-tasks'
    | 'submissions'
    | 'receivables'
    | 'overdue'
    | 'calendar'
    | 'report' =
    effectiveRoute === 'dashboard' && selected === 'report'
      ? 'report'
      : effectiveRoute === 'dashboard' && selected === 'submissions'
        ? 'submissions'
        : effectiveRoute === 'dashboard' && selected === 'receivables'
          ? 'receivables'
          : effectiveRoute === 'dashboard' && selected === 'my-tasks'
            ? 'my-tasks'
            : effectiveRoute === 'dashboard' && selected === 'team-tasks'
              ? 'team-tasks'
              : effectiveRoute === 'dashboard' && selected === 'overdue'
                ? 'overdue'
                : effectiveRoute === 'dashboard' && selected === 'calendar'
                  ? 'calendar'
                  : 'queue';

  const activeNonEmptySubmenu =
    !isFinanceMode && isNonEmptySubmenuSlug(effectiveRoute, selected)
      ? findSubmenu(effectiveRoute, selected)
      : null;

  const moduleHeaderMeta =
    effectiveRoute === 'authors'
      ? {
          title: 'Authors',
          subtitle: 'Author profiles, bank verification, portal access, and incoming requests.',
          icon: <Users size={20} />,
        }
      : effectiveRoute === 'agreements'
        ? {
            title: 'Agreements',
            subtitle: 'Publishing requests, live PDF customization, and executed contracts.',
            icon: <FileSignature size={20} />,
          }
        : effectiveRoute === 'projects'
          ? {
              title: 'Projects',
              subtitle: 'Track each book from manuscript and cover approval to ISBN and release.',
              icon: <FolderKanban size={20} />,
            }
          : effectiveRoute === 'royalties'
            ? {
                title: 'Royalties',
                subtitle: 'Monthly sales statements, author vouchers, and verified UTR payouts.',
                icon: <Wallet size={20} />,
              }
            : effectiveRoute === 'support'
              ? {
                  title: 'Support',
                  subtitle: 'Live Author Portal conversations and internal staff notes.',
                  icon: <Headphones size={20} />,
                }
              : effectiveRoute === 'settings'
                ? {
                    title: 'Settings',
                    subtitle: 'Workspace preferences, connected apps, agreement defaults, and security.',
                    icon: <SettingsIcon size={20} />,
                  }
                : null;

  const pageTitle = isFinanceMode
    ? 'Finance'
    : effectiveRoute === 'dashboard'
      ? dashboardView === 'report'
        ? 'Detailed report'
        : dashboardView === 'submissions'
          ? 'Author submissions'
          : dashboardView === 'receivables'
            ? 'Pending dues'
            : dashboardView === 'my-tasks'
              ? 'My tasks'
              : dashboardView === 'team-tasks'
                ? 'Team tasks'
                : dashboardView === 'overdue'
                  ? 'Overdue services'
                  : dashboardView === 'calendar'
                    ? 'Publication calendar'
                    : 'Today'
      : meta.title;

  const isSingleRecordOpen =
    (effectiveRoute === 'projects' &&
      Boolean(selected) &&
      !['active', 'needs-attention', 'on-hold', 'completed', 'certificate-setup', 'studio'].includes(
        selected,
      )) ||
    (effectiveRoute === 'authors' &&
      Boolean(selected) &&
      !['enquiries', 'requests', 'onboarding', 'profile-requests', 'account-access', 'communication'].includes(
        selected,
      )) ||
    (effectiveRoute === 'agreements' &&
      Boolean(selected) &&
      ![
        'requests',
        'in-progress',
        'completed',
        'setup',
        'publishing-plans',
        'needs-attention',
        'executed',
        'publishing-requests',
        'templates',
        'renewals-amendments',
      ].includes(selected)) ||
    (effectiveRoute === 'support' &&
      Boolean(selected) &&
      ![
        'inbox',
        'needs-reply',
        'awaiting-author',
        'resolved',
        'assigned-to-me',
        'escalations',
        'saved-replies',
        'help-centre',
      ].includes(selected));

  return (
    <AdminShell
      key={sessionKey}
      route={
        isPlansMode
          ? 'plans'
          : isEnquiriesMode
            ? 'enquiries'
            : isChallengesMode
              ? 'challenges'
              : isFinanceMode
              ? 'finance'
              : effectiveRoute
      }
      selected={
        isPlansMode || isChallengesMode
          ? selected
          : isEnquiriesMode
            ? ''
            : isFinanceOtherIncome
              ? 'other-income'
              : isFinanceMode
            ? financeRoute.recordProjectId
              ? 'record'
              : financeRoute.tab === 'receivables'
                ? ''
                : financeRoute.tab
            : selected
      }
      selectedTab={
        isFinanceOtherIncome
          ? ''
          : isFinanceMode
            ? financeRoute.recordProjectId
            : selectedTab
      }
      appearanceTheme={appearance.theme}
      appearanceMotion={appearance.motion}
      externalTools={externalTools}
      isConnectedAdmin={isConnectedAdmin}
      userEmail={user?.email}
      loadingWorkspace={loadingWorkspace}
      signingIn={signingIn}
      firebaseProjectId={FIREBASE_PROJECT_ID}
      searchItems={searchItems}
      taskFeeds={adminTaskFeeds}
      unreadEnquiriesCount={unreadEnquiriesCount}
      onRefresh={() => {
        if(effectiveRoute==='agreements')window.dispatchEvent(new Event('agreements:refresh'));
        void refreshWorkspace();
      }}
      onSignIn={() => void signInWithGoogle()}
      onSignOut={() => void signOutUser()}
      onNavigate={navigate}
      pageHeading={
        isPlansMode ? (
          <AdminModuleHeader
            key="plans"
            title="Plans & Offers"
            subtitle="Website publishing packages, GST pricing modes, and live promo codes."
            icon={<Tag size={20} />}
          />
        ) : isEnquiriesMode ? (
          <AdminModuleHeader
            key="enquiries"
            title="Enquiries"
            subtitle="Website consultations, contact messages, and instant email notifications."
            icon={<Inbox size={20} />}
          />
        ) : isChallengesMode ? (
          <AdminModuleHeader
            key="challenges"
            title="Writing Challenges"
            subtitle="Multi-author anthologies, homepage flyer spotlight, write-up compilation, and co-author QR certificates."
            icon={<Sparkles size={20} />}
          />
        ) : isFinanceMode && !financeRoute.recordProjectId ? (
          <AdminModuleHeader
            key="finance"
            title="Finance"
            subtitle="Published books output, Razorpay & offline receivables, 18% GST invoices, and other income."
            icon={<IndianRupee size={20} />}
          />
        ) : (effectiveRoute === 'dashboard' && dashboardView === 'queue' && !isFinanceMode) ||
          (isFinanceMode && Boolean(financeRoute.recordProjectId)) ||
          isSingleRecordOpen
          ? undefined
          : moduleHeaderMeta
            ? (
                <AdminModuleHeader
                  key={effectiveRoute}
                  title={moduleHeaderMeta.title}
                  subtitle={moduleHeaderMeta.subtitle}
                  icon={moduleHeaderMeta.icon}
                />
              )
            : (
                <AdminModuleHeader
                  key={effectiveRoute + ':' + dashboardView}
                  title={pageTitle}
                  subtitle="Operational queue and publishing schedule."
                  icon={<CalendarCheck2 size={20} />}
                />
              )
      }
    >
      {isPreviewMode && (
        <p className="notice" role="status">
          <strong>Demo Mode</strong> · No server saves. Changes may reset on reload.
        </p>
      )}
      {isConnectedAdmin && !publishingApi.configured && (
        <p className="sync-banner sync-banner-error" role="alert">
          Publishing records are unavailable. Contact the administrator.
        </p>
      )}
      {isConnectedAdmin && import.meta.env.DEV && import.meta.env.MODE !== 'ppms-emulator' &&
        import.meta.env.VITE_DEV_PREVIEW_PUBLISHING_API === 'true' && (
        <p className="notice" role="status">Preview only. Records are temporary.</p>
      )}
      {saving && <p className="notice" role="status">Saving changes… Keep this page open.</p>}
      {(writeError || syncError) && (
        <div className="sync-banner sync-banner-error" role="alert">
          <span>
            {writeError && <strong>Changes not saved. Copy your edits before reloading. {writeError} </strong>}
            {syncError && <>Could not refresh records. {syncError}</>}
          </span>
          <DsButton disabled={saving || loadingWorkspace} size="sm" variant="secondary" onClick={() => void refreshWorkspace()}>
            Reload
          </DsButton>
        </div>
      )}
      {isPlansMode ? (
        <Suspense fallback={<WorkspaceLoadingFallback label="Loading Plans & Offers…" />}>
          <PlansAndOffersWorkspace
            selectedSubTab={selected}
            onSelectSubTab={(sub) => {
              location.hash = sub ? `/plans/${sub}` : '/plans';
            }}
            catalog={planCatalogConfig}
            onSaveCatalog={handleSavePlanCatalog}
            isConnectedAdmin={isConnectedAdmin}
            previewMode={isPreviewMode}
            publishingApi={isConnectedAdmin ? publishingApi : undefined}
          />
        </Suspense>
      ) : isEnquiriesMode ? (
        <Suspense fallback={<WorkspaceLoadingFallback label="Loading Enquiries…" />}>
          <EnquiriesWorkspace
            enquiries={websiteEnquiries}
            catalog={planCatalogConfig}
            onSaveCatalogSettings={handleSavePlanCatalog}
            onUpdateEnquiry={handleUpdateWebsiteEnquiry}
          />
        </Suspense>
      ) : isChallengesMode ? (
        <Suspense fallback={<WorkspaceLoadingFallback label="Loading Writing Challenges…" />}>
          <ChallengesWorkspace
            selectedSubTab={selected}
            onSelectSubTab={(sub) => {
              location.hash = sub ? `/challenges/${sub}` : '/challenges';
            }}
            challenges={writingChallenges}
            entries={challengeEntries}
            certificateMasterSettings={certMasterSettings}
            onSaveChallenge={handleSaveWritingChallenge}
            onAddOfflineEntry={handleAddChallengeOfflineEntry}
            onReviewEntry={handleReviewChallengeEntry}
            onBulkIssueCertificates={handleBulkIssueChallengeCertificates}
          />
        </Suspense>
      ) : isFinanceMode ? (
        <Suspense fallback={<WorkspaceLoadingFallback label="Loading Finance…" />}>
          {financeRoute.recordProjectId ? (
            <FinanceWorkspace
              tab={financeRoute.tab}
              recordProjectId={financeRoute.recordProjectId}
              commercial={commercial}
              onCommercialChange={handleCommercialChange}
              projects={projects}
              crm={crm}
              agreements={agreements}
              externalTools={externalTools}
              isConnectedAdmin={isConnectedAdmin}
              previewMode={isPreviewMode}
              commercialApi={isConnectedAdmin ? commercialApi : undefined}
              publishingApi={isConnectedAdmin ? publishingApi : undefined}
              defaultActor={user?.displayName || user?.email || 'Coordinator'}
            />
          ) : (
            <FinanceHubWorkspace
              activeTab={activeFinanceHubTab}
              onSelectTab={(nextTab) => {
                location.hash =
                  nextTab === 'receivables'
                    ? '/finance'
                    : nextTab === 'other-income'
                      ? '/finance/other-income'
                      : `/finance/${nextTab}`;
              }}
              projects={projects}
              authors={crm.authors}
              agreements={agreements}
              royalties={royalties}
              royaltyBookConfigs={royaltyBookConfigs}
              planCatalog={planCatalogConfig}
              ledger={financeLedger}
              onSaveInvoiceSettings={handleSaveFinanceInvoiceSettings}
              onRecordOfflinePayment={handleRecordFinanceOfflinePayment}
              onAddMiscOtherIncome={handleAddMiscOtherIncome}
              onOpenProjectFinanceRecord={(projectId) => {
                location.hash = buildFinanceRecordHash(projectId).replace(/^#/, '');
              }}
            />
          )}
        </Suspense>
      ) : route === 'dashboard' ? (
        dashboardView === 'queue' ? (
          <TodayOverview now={now} name={user?.displayName ?? ''} feeds={adminTaskFeeds}/>
        ) : dashboardView === 'submissions' ? (
          isConnectedAdmin ? (
            <Suspense fallback={<WorkspaceLoadingFallback label="Loading submissions…" />}>
              <PublishingOperations api={publishingApi} submissionsOnly
                openProject={(id,tab)=>navigate('projects',id,tab)}/>
            </Suspense>
          ) : <Suspense fallback={<WorkspaceLoadingFallback label="Loading…" />}>
            <CentralSubmissionQueue
              authors={crm.authors}
              projects={projects}
              submissions={submissions}
              previewMode={isPreviewMode}
              onSubmissionsChange={handleSubmissionsChange}
            />
          </Suspense>
        ) : dashboardView === 'receivables' ? (
          isConnectedAdmin ? (
            <Suspense fallback={<WorkspaceLoadingFallback label="Loading receivables…" />}>
              <ConnectedCommercialDashboard api={commercialApi} openProject={openCommercialProject}/>
            </Suspense>
          ) : <Suspense fallback={<WorkspaceLoadingFallback label="Loading…" />}>
            <ReceivablesPanel
              commercial={commercial}
              previewMode={isPreviewMode}
              onCommercialChange={handleCommercialChange}
              authorNameMap={Object.fromEntries(crm.authors.map((a) => [a.id, a.name]))}
              projectTitleMap={Object.fromEntries(projects.map((p) => [p.id, p.title]))}
              onOpenProjectPayment={(projectId) => navigate('projects', projectId, 'payment')}
            />
          </Suspense>
        ) : dashboardView === 'my-tasks' || dashboardView === 'team-tasks' ? (
          <TodayTasksView
            scope={dashboardView === 'my-tasks' ? 'my' : 'team'}
            projects={projects}
            crm={crm}
            now={now}
            userEmail={user?.email}
            navigate={navigate}
          />
        ) : dashboardView === 'overdue' ? (
          <OverdueServicesView
            projects={projects}
            crm={crm}
            commercial={commercial}
            now={now}
          />
        ) : dashboardView === 'calendar' ? (
          <PublicationCalendarView
            projects={projects}
            commercial={commercial}
            now={now}
          />
        ) : (
          <div className="space-y-4">
          <Dashboard
            demo={isPreviewMode}
            name={user?.displayName ?? ''}
            taskFeeds={adminTaskFeeds}
            crm={crm}
            projects={projects}
            agreements={agreements}
            ops={ops}
            royalties={royalties}
            support={support}
            navigate={navigate}
            now={now}
            view={dashboardView}
            loading={loadingWorkspace}
            error={syncError}
            onRetry={() => void refreshWorkspace()}
          />
          {isConnectedAdmin && (
            <>
              <Suspense fallback={<WorkspaceLoadingFallback label="Loading publishing operations…" />}>
                <PublishingOperations api={publishingApi} openProject={(id,tab)=>navigate('projects',id,tab)}/>
              </Suspense>
              <Suspense fallback={<WorkspaceLoadingFallback label="Loading receivables…" />}>
                <ConnectedCommercialDashboard api={commercialApi} openProject={openCommercialProject}/>
              </Suspense>
            </>
          )}
          </div>
        )
      ) : route === 'settings' ? (
        <div className="space-y-5">
          <AdminModuleStrip
            ariaLabel="Settings sections"
            tabs={[
              { id: 'general', label: 'General', active: !selected, onSelect: () => navigate('settings') },
              {
                id: 'appearance',
                label: 'Appearance',
                active: selected === 'appearance',
                onSelect: () => navigate('settings', 'appearance'),
              },
              {
                id: 'integrations',
                label: 'Connected Apps',
                active: selected === 'integrations',
                onSelect: () => navigate('settings', 'integrations'),
              },
              {
                id: 'agreements',
                label: 'Agreement Defaults',
                active: selected === 'agreements',
                onSelect: () => navigate('settings', 'agreements'),
              },
              {
                id: 'certificates',
                label: 'Certificate Setup',
                active: selected === 'certificates',
                onSelect: () => navigate('settings', 'certificates'),
              },
              {
                id: 'publishing-configuration',
                label: 'Publishing & Plans',
                active: selected === 'publishing-configuration',
                onSelect: () => navigate('settings', 'publishing-configuration'),
              },
              {
                id: 'access-firebase',
                label: 'Access & Firebase',
                active: selected === 'access-firebase',
                onSelect: () => navigate('settings', 'access-firebase'),
              },
            ]}
          />
          {selected === 'agreements' && !loadingWorkspace && (isConnectedAdmin || isPreviewMode) && (
            <AgreementPreferences
              key={selected + sessionKey}
              terms
              settings={agreementSettings}
              preview={isPreviewMode}
              save={handleSaveAgreementSettings}
            />
          )}
          {selected === 'certificates' && !loadingWorkspace && (isConnectedAdmin || isPreviewMode) && (
            <Suspense fallback={<WorkspaceLoadingFallback label="Loading Certificate Setup…" />}>
              <CertificateMasterSetupLazy
                settings={certMasterSettings}
                onSave={handleSaveCertificateMasterSettings}
              />
            </Suspense>
          )}
          {!selected && (
            <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
              <div className="flex items-center gap-2.5 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
                <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                  <SettingsIcon className="size-4" />
                </span>
                <h2 className="text-sm font-semibold text-[#0F172A]">Workspace Controls</h2>
              </div>
              <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  { label: 'Appearance & Theme', desc: 'Colour theme and motion preferences', slug: 'appearance' },
                  { label: 'Certificate Setup', desc: 'Publishing certificate logos, QR & English wording', slug: 'certificates' },
                  { label: 'Connected Apps', desc: 'Website and Sterling Store links', slug: 'integrations' },
                  { label: 'Publishing & Promo Codes', desc: 'Plans, test mode, and promo codes', slug: 'publishing-configuration' },
                  { label: 'Team & Permissions', desc: 'Approved administrator roles', slug: 'team-permissions' },
                  { label: 'Submission Policy', desc: 'Allowed manuscript formats and limits', slug: 'submission-policy' },
                  { label: 'Security & Activity', desc: 'Session lock and audit controls', slug: 'security-audit' },
                ].map((card) => (
                  <button
                    key={card.slug}
                    type="button"
                    onClick={() => navigate('settings', card.slug)}
                    className="rounded-xl border border-[#DCE4EF] bg-[#FAFBFD] p-4 text-left transition hover:border-[#0A2A66] hover:bg-white cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-[#0F172A]">{card.label}</div>
                    <div className="mt-1 text-xs text-[#64748B]">{card.desc}</div>
                  </button>
                ))}
              </div>
            </section>
          )}
          {selected === 'publishing-configuration' && isConnectedAdmin && publishingApi.configured && (
            <PromoCodes key={sessionKey} api={publishingApi} />
          )}
          <SettingsView
            activeTab={selected}
            theme={appearance.theme}
            motion={appearance.motion}
            onTheme={(theme) => setAppearance((old) => ({ ...old, theme }))}
            onMotion={(motion) => setAppearance((old) => ({ ...old, motion }))}
            externalTools={externalTools}
            onExternalToolsChange={setExternalTools}
            connected={isConnectedAdmin}
            userEmail={user?.email ?? ''}
            getBearerToken={user ? () => user.getIdToken() : undefined}
            loadingData={loadingWorkspace}
            onRefresh={() => void refreshWorkspace()}
            onSignIn={() => void signInWithGoogle()}
            onSignOut={() => void signOutUser()}
          />
        </div>
      ) : (
        <Suspense fallback={<WorkspaceLoadingFallback label="Loading…" />}>
          {activeNonEmptySubmenu &&
          !(route === 'authors' && (selected === 'enquiries' || selected === 'requests')) &&
          !(route === 'projects' && ['active','needs-attention','on-hold','completed','certificate-setup','studio'].includes(selected)) &&
          (route === 'authors' || route === 'projects') ? (
            <ModuleSubmenuViews
              route={route}
              submenu={selected}
              crm={crm}
              projects={projects}
              agreements={agreements}
              ops={ops}
              support={support}
              submissions={submissions}
              commercial={commercial}
              onCommercialChange={handleCommercialChange}
              previewMode={isPreviewMode}
              getBearerToken={user ? () => user.getIdToken() : undefined}
              defaultActor={user?.displayName || user?.email || 'Coordinator'}
              navigate={navigate}
            />
          ) : route === 'authors' ? (
            <AuthorsWorkspace
              key={sessionKey}
              ops={ops}
              demo={isPreviewMode}
              previewMode={isPreviewMode}
              state={crm}
              projects={projects}
              agreements={agreements}
              royalties={royalties}
              support={support}
              submissions={submissions}
              onSubmissionsChange={handleSubmissionsChange}
              commercial={commercial}
              onCommercialChange={handleCommercialChange}
              onChange={handleCrmChange}
              onPersistedAuthor={(author) => {
                setCrm((old) => {
                  const exists = old.authors.some((a) => a.id === author.id);
                  return {
                    ...old,
                    authors: exists
                      ? old.authors.map((a) => (a.id === author.id ? author : a))
                      : [...old.authors, author],
                  };
                });
              }}
              onBindAuthorPortalEmail={handleBindAuthorPortalEmail}
              onOpenRoyalties={(authorId) => navigate('royalties', 'payouts', authorId)}
              getBearerToken={adminTaskToken}
              defaultActor={user?.displayName || user?.email || 'Coordinator'}
              selected={selected}
              initialTab={selectedTab}
              navigate={(id, tab) => navigate('authors', id, tab)}
            />
          ) : route === 'projects' ? (
            <ProjectsWorkspace
              key={sessionKey + (selected === 'new' ? 'new:' + selectedTab : 'projects')}
              certificateMasterSettings={certMasterSettings}
              bookCertificates={bookCertificates}
              onSaveCertificateMasterSettings={handleSaveCertificateMasterSettings}
              onSaveBookCertificate={handleSaveBookCertificate}
              demo={isPreviewMode}
              previewMode={isPreviewMode}
              externalTools={externalTools}
              publishingApi={isConnectedAdmin ? publishingApi : undefined}
              commercialApi={isConnectedAdmin ? commercialApi : undefined}
              onOpenRoyalties={()=>navigate('royalties')}
              onPersistedProject={project=>{
                setProjects(old=>{
                  const next=[...old.filter(item=>item.id!==project.id),project];
                  syncLiveBooksToRoyalties(next,ops);
                  return next;
                });
              }}
              initialTab={selectedTab}
              state={projects}
              authors={crm.authors}
              agreements={agreements}
              ops={ops}
              royalties={royalties}
              support={support}
              submissions={submissions}
              onSubmissionsChange={handleSubmissionsChange}
              commercial={commercial}
              onCommercialChange={handleCommercialChange}
              onAgreementsChange={handleAgreementsChange}
              onChange={handleProjectsChange}
              selected={selected}
              navigate={(id, tab) => navigate('projects', id, tab)}
            />
          ) : route === 'agreements' && selected === 'publishing-plans' ? (
            <PublishingPlanCatalogue />
          ) : route === 'agreements' ? (
            <PublisherContext.Provider value={agreementSettings}>
            <AgreementsDirectory
              state={agreements}
              projects={projects}
              authors={crm.authors}
              agreementSettings={agreementSettings}
              onSaveAgreementSettings={handleSaveAgreementSettings}
              onChange={handleAgreementsChange}
              commercial={commercial}
              previewMode={isPreviewMode}
              onCommercialChange={handleCommercialChange}
              getBearerToken={user ? () => user.getIdToken() : undefined}
              defaultActor={user?.displayName || user?.email || 'Coordinator'}
              selected={selected}
              navigate={(id) => navigate('agreements', id)}
            />
            </PublisherContext.Provider>

          ) : route === 'royalties' ? (
            <RoyaltiesWorkspace
              key={sessionKey}
              state={royalties}
              projects={projects}
              authors={crm.authors}
              agreements={agreements}
              ops={ops}
              previewMode={isPreviewMode}
              getBearerToken={user ? () => user.getIdToken() : undefined}
              defaultActor={user?.displayName || user?.email || 'Coordinator'}
              bookConfigs={royaltyBookConfigs}
              onSaveBookConfig={handleSaveBookRoyaltyConfig}
              onChange={handleRoyaltiesChange}
              selected={selected}
              focusedAuthorId={selectedTab || undefined}
              onOpenAuthor={(authorId) => navigate('authors', authorId)}
              navigate={(id) => navigate('royalties', id)}
            />
          ) : route === 'support' ? (
            <SupportWorkspace
              key={sessionKey}
              preview={isPreviewMode}
              publishingApi={isConnectedAdmin ? publishingApi : undefined}
              state={support}
              projects={projects}
              authors={crm.authors}
              onChange={handleSupportChange}
              onSyncTickets={setSupport}
              selected={selected}
              navigate={(id) => navigate('support', id)}
            />
          ) : null}
        </Suspense>
      )}
    </AdminShell>
  );
}
