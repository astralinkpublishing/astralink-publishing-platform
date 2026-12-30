import RoyaltyAccess from './RoyaltyAccess';
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { AdminModuleStrip } from '../../components/AdminModuleHeader';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Globe,
  Inbox,
  Info,
  Plus,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import type { OpsState } from '../books/distributionModel';
import {
  convertLead,
  isOpen,
  needsFollowUp,
  sortAuthorsByDisplayOrder,
  stages,
  todayLocal,
  updateLead,
} from './crmModel';
import type { Author, BankVerificationStatus, CrmState, Lead, Stage } from './crmModel';
import type { ProjectState } from '../projects/projectModel';
import type { AgreementState } from '../agreements/agreementModel';
import type { RoyaltyState } from '../royalties/royaltyModel';
import type { SupportState } from '../support/supportModel';
import {
  bankVerificationLabel,
  toSafeAuthorDirectoryRecord,
} from './authorProfileModel';
import type {
  AuthorProfileCompletionStatus,
  SafeAuthorDirectoryRecord,
} from './authorProfileModel';
import { AuthorProfileDialog, NewEnquiryDialog } from './AuthorDialogs';
import AuthorAccessSearch from './AuthorAccessSearch';
import AuthorSingleProfile from './AuthorSingleProfile';
import {
  Button,
  EmptyState,
  Input,
  Section,
  Select,
  Status,
} from '@/design-system';
import type { StatusTone } from '@/design-system';
import { cn } from '@/lib/utils';
import { createGuardedWorkspaceAdapter } from '../../domain/appMode';
import type { AuthorSubmissionsState } from '../submissions/types';
import type { CommercialState } from '../commercial/types';
import OfflineAuthorRegistrationDialog from '../commercial/components/OfflineAuthorRegistrationDialog';
import ConnectedLeadDetailPane from './ConnectedLeadDetailPane';
import { useCrmBackend } from './useCrmBackend';
import { ConnectedAuthorIdentityAdapter } from '../../backend/repositories';
import { publishingApiUrl } from '../../backend/publishingOperations';
import { hydrateCanonicalAuthor } from '../../firebase/authorPortalStore';

type DirectoryFilter =
  | 'all'
  | 'complete'
  | 'incomplete'
  | 'bank_pending'
  | 'our_authors_live';

type Props = {
  support: SupportState;
  ops: OpsState;
  demo: boolean;
  previewMode?: boolean;
  royalties: RoyaltyState;
  agreements: AgreementState;
  state: CrmState;
  projects: ProjectState;
  submissions?: AuthorSubmissionsState;
  onSubmissionsChange?: (next: AuthorSubmissionsState) => void;
  commercial?: CommercialState;
  onCommercialChange?: (next: CommercialState) => void;
  onChange: (state: CrmState) => void | Promise<void>;
  onPersistedAuthor?: (author: Author) => void;
  onBindAuthorPortalEmail?: (authorId: string, email: string) => void | Promise<void>;
  onOpenRoyalties?: (authorId: string) => void;
  getBearerToken?: () => Promise<string | null>;
  defaultActor?: string;
  selected: string;
  initialTab?: string;
  navigate: (id: string, tab?: string) => void;
};

const LEGACY_AUTHOR_SUBMENU_SLUGS = new Set([
  'onboarding',
  'profile-requests',
  'account-access',
  'communication',
]);

function completionStatusTone(status: AuthorProfileCompletionStatus): StatusTone {
  if (status === 'complete') return 'success';
  if (status === 'incomplete') return 'warning';
  return 'neutral';
}

function bankStatusTone(status: BankVerificationStatus): StatusTone {
  if (status === 'verified') return 'success';
  if (status === 'reverification_required') return 'danger';
  if (status === 'pending_verification') return 'warning';
  return 'neutral';
}

function LeadDetailPane({
  lead,
  state,
  onChange,
  navigate,
  onBack,
}: {
  lead: Lead;
  state: CrmState;
  onChange: Props['onChange'];
  navigate: Props['navigate'];
  onBack: () => void;
}) {
  const [stage, setStage] = useState<Stage>(lead.stage);
  const [followUp, setFollowUp] = useState(lead.followUp);
  const [note, setNote] = useState('');
  const [existing, setExisting] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function save(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      await onChange(updateLead(state, lead.id, { stage, followUp, note }, new Date().toISOString()));
      setNote('');
      setMessage('Enquiry updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update.');
    }
  }

  async function convert() {
    setError('');
    setMessage('');
    try {
      const next = convertLead(state, lead.id, existing || null, new Date().toISOString());
      await onChange(next);
      const authorId = next.leads.find((l) => l.id === lead.id)?.authorId;
      if (authorId) navigate(authorId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to convert.');
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <Button
              size="sm"
              variant="ghost"
              leadingIcon={<ArrowLeft className="size-3.5" />}
              onClick={onBack}
              className="-ml-2 mb-1"
            >
              All Requests
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-medium text-[var(--ds-text-muted)]">
                {lead.id} · Enquiry
              </span>
              <Status tone={isOpen(lead) ? 'info' : 'neutral'} label={stages[lead.stage]} />
            </div>
            <h2 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--ds-text)]">
              {lead.name}
            </h2>
            <p className="text-[13px] text-[var(--ds-slate)]">{lead.title}</p>
          </div>
        </div>
      </div>

      {isOpen(lead) ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <Section title="Update enquiry">
            <form onSubmit={save} className="space-y-3.5">
              <Select
                label="Stage"
                value={stage}
                onValueChange={(v) => setStage(v as Stage)}
                options={Object.entries(stages)
                  .filter(([id]) => id !== 'converted')
                  .map(([id, label]) => ({ value: id, label }))}
              />
              <Input
                label="Follow-up date"
                type="date"
                value={followUp}
                onChange={(e) => setFollowUp(e.target.value)}
              />
              <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[var(--ds-slate)]">
                Internal note
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 py-2 text-[13px] font-normal text-[var(--ds-text)] focus-visible:border-[var(--ds-navy)] focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
                />
              </label>
              <Button variant="primary" type="submit">
                Save changes
              </Button>
            </form>
          </Section>

          <Section
            title="Convert enquiry"
            description="Link this enquiry to an existing author or create a profile."
          >
            <div className="space-y-4">
              <Select
                label="Author profile"
                value={existing || '__new__'}
                onValueChange={(v) => setExisting(v === '__new__' ? '' : v)}
                options={[
                  { value: '__new__', label: 'Create new author profile' },
                  ...state.authors.map((a) => ({
                    value: a.id,
                    label: `${a.name} · ${a.id}`,
                  })),
                ]}
              />
              <Button
                variant="primary"
                trailingIcon={<ArrowRight className="size-4" />}
                onClick={convert}
              >
                Convert to author
              </Button>
            </div>
          </Section>
        </div>
      ) : (
        <Section title="Enquiry outcome">
          {lead.authorId ? (
            <Button
              variant="secondary"
              trailingIcon={<ArrowRight className="size-4" />}
              onClick={() => navigate(lead.authorId!)}
            >
              Open linked author profile
            </Button>
          ) : (
            <p className="text-[13px] text-[var(--ds-slate)]">
              Closed enquiry; full activity history is retained below.
            </p>
          )}
        </Section>
      )}

      {error && (
        <p className="text-[12px] font-medium text-[var(--ds-danger-text)]" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="text-[12px] font-medium text-[var(--ds-success-text)]" role="status">
          {message}
        </p>
      )}

      <Section title="Activity history">
        <ol className="m-0 list-none divide-y divide-[var(--ds-border-subtle)] p-0">
          {[...lead.events].reverse().map((event, i) => (
            <li key={`${event.at}-${i}`} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong className="text-[13px] text-[var(--ds-text)]">{event.action}</strong>
                <span className="text-[11px] text-[var(--ds-text-muted)]">
                  {new Date(event.at).toLocaleString()}
                </span>
              </div>
              {event.note && (
                <p className="mt-1 text-[12px] text-[var(--ds-slate)]">{event.note}</p>
              )}
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}

export default function AuthorsWorkspace({
  state,
  projects,
  royalties,
  agreements,
  demo,
  previewMode,
  commercial,
  onCommercialChange,
  onChange,
  onPersistedAuthor,
  onBindAuthorPortalEmail,
  onOpenRoyalties,
  getBearerToken,
  defaultActor = 'Coordinator',
  selected,
  navigate,
}: Props) {
  const isPreview = previewMode ?? demo;
  const guardedCrmChange = createGuardedWorkspaceAdapter(
    isPreview ? 'preview' : 'connected',
    onChange,
  );
  const crmBackend = useCrmBackend({
    enabled: !isPreview,
    getBearerToken,
  });

  const [query, setQuery] = useState('');
  const [completionFilter, setCompletionFilter] = useState<DirectoryFilter>('all');
  const [leadFilter, setLeadFilter] = useState('all');
  const [serverDirectory, setServerDirectory] = useState<Array<Record<string, unknown>>>([]);

  const handlePersistedAuthor = (
    updatedAuthor: Author,
    rawServerRecord?: Record<string, unknown>,
  ) => {
    if (rawServerRecord && typeof rawServerRecord.id === 'string') {
      setServerDirectory((prev) => {
        const exists = prev.some((item) => item.id === rawServerRecord.id);
        return exists
          ? prev.map((item) =>
              item.id === rawServerRecord.id ? { ...item, ...rawServerRecord } : item,
            )
          : [...prev, rawServerRecord];
      });
    }
    onPersistedAuthor?.(updatedAuthor);
  };

  const [profileDialogOpen, setProfileDialogOpen] = useState(false);
  const [offlineRegOpen, setOfflineRegOpen] = useState(false);
  const [newEnquiryOpen, setNewEnquiryOpen] = useState(false);

  const today = todayLocal();

  // Gracefully redirect any removed legacy author submenu slugs to All Authors
  useEffect(() => {
    if (selected && LEGACY_AUTHOR_SUBMENU_SLUGS.has(selected)) {
      navigate('');
    }
  }, [selected, navigate]);

  // Live sync canonical authors from server so partial Author Portal profiles appear immediately in Admin
  useEffect(() => {
    if (isPreview || !getBearerToken) return;
    const apiBaseUrl = publishingApiUrl();
    if (!apiBaseUrl) return;
    let active = true;
    const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });
    void adapter
      .listAuthorDirectory()
      .then((res) => {
        if (active && Array.isArray(res.items)) {
          setServerDirectory(res.items);
        }
      })
      .catch(() => {
        // Keep workspace authors visible if live directory refresh fails
      });
    return () => {
      active = false;
    };
  }, [isPreview, getBearerToken, selected, state.authors.length]);

  const publishedCountByAuthor = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of projects) {
      if (p.publishedDemo === true) {
        map.set(p.authorId, (map.get(p.authorId) ?? 0) + 1);
      }
    }
    return map;
  }, [projects]);

  const mergedAuthors = useMemo(() => {
    const byId = new Map<string, Author>();
    for (const a of state.authors) {
      byId.set(a.id, a);
    }
    for (const item of serverDirectory) {
      const id = typeof item.id === 'string' ? item.id : '';
      if (!id) continue;
      const existing = byId.get(id);
      byId.set(id, hydrateCanonicalAuthor(item, existing));
    }
    return sortAuthorsByDisplayOrder(Array.from(byId.values()));
  }, [state.authors, serverDirectory]);

  const sortedAuthors = mergedAuthors;

  const explicitAuthor = mergedAuthors.find((a) => a.id === selected) ?? null;
  const explicitLead = state.leads.find((l) => l.id === selected) ?? null;
  const explicitBackendLead = crmBackend.isConnected
    ? crmBackend.leads.find((l) => l.id === selected) ?? null
    : null;

  const isLegacySlug = Boolean(selected && LEGACY_AUTHOR_SUBMENU_SLUGS.has(selected));
  const isRequestsSlug = selected === 'enquiries' || selected === 'requests';
  const notFound = Boolean(
    selected &&
      !isRequestsSlug &&
      !isLegacySlug &&
      !explicitAuthor &&
      !explicitLead &&
      !explicitBackendLead,
  );

  const activeSection: 'authors' | 'enquiries' =
    explicitLead || explicitBackendLead || isRequestsSlug ? 'enquiries' : 'authors';

  const requestsCount = crmBackend.isConnected
    ? crmBackend.leads.length
    : state.leads.filter(isOpen).length;

  const q = query.trim().toLowerCase();

  // Strictly sanitized directory items (ZERO bank account numbers, PAN, or street address)
  const directoryRecords = useMemo<SafeAuthorDirectoryRecord[]>(() => {
    const serverById = new Map<string, Record<string, unknown>>();
    for (const item of serverDirectory) {
      if (typeof item.id === 'string') serverById.set(item.id, item);
    }
    return sortedAuthors
      .map((raw) => {
        const srv = serverById.get(raw.id);
        const pubCount =
          typeof srv?.publishedBooksCount === 'number'
            ? srv.publishedBooksCount
            : (publishedCountByAuthor.get(raw.id) ?? raw.publishedBooksCount ?? 0);
        const base = toSafeAuthorDirectoryRecord(raw, agreements, pubCount);
        if (srv && typeof srv.progressPercent === 'number') {
          base.progressPercent = srv.progressPercent;
        }
        if (srv && typeof srv.bankVerificationStatus === 'string') {
          base.bankVerificationStatus = srv.bankVerificationStatus as BankVerificationStatus;
        }
        if (srv && typeof srv.showOnOurAuthors === 'boolean') {
          base.showOnOurAuthors = srv.showOnOurAuthors;
        }
        return base;
      })
      .filter((record) => {
        if (completionFilter === 'complete' && record.completion.status !== 'complete') {
          return false;
        }
        if (completionFilter === 'incomplete' && record.completion.status !== 'incomplete') {
          return false;
        }
        if (
          completionFilter === 'bank_pending' &&
          record.bankVerificationStatus !== 'pending_verification' &&
          record.bankVerificationStatus !== 'reverification_required'
        ) {
          return false;
        }
        if (completionFilter === 'our_authors_live' && !record.showOnOurAuthors) {
          return false;
        }
        if (!q) return true;
        return [
          record.id,
          record.name,
          record.penName ?? '',
          record.portalEmail ?? '',
          record.mobileNumber ?? '',
          record.whatsappNumber ?? '',
          record.location ?? '',
        ].some((field) => field.toLowerCase().includes(q));
      });
  }, [sortedAuthors, serverDirectory, publishedCountByAuthor, agreements, completionFilter, q]);

  const visibleLeads = useMemo(() => {
    return state.leads.filter((l) => {
      const matchesFilter =
        leadFilter === 'all' ||
        (leadFilter === 'due' ? needsFollowUp(l, today) : leadFilter === l.stage);
      if (!matchesFilter) return false;
      if (!q) return true;
      return [l.id, l.name, l.title, stages[l.stage]].some((f) => f.toLowerCase().includes(q));
    });
  }, [state.leads, leadFilter, today, q]);

  async function handleSaveNewAuthor(nextState: CrmState, savedAuthor: Author) {
    await onChange(nextState);
    const apiBaseUrl = !isPreview ? publishingApiUrl() : null;
    if (apiBaseUrl && getBearerToken) {
      try {
        const adapter = new ConnectedAuthorIdentityAdapter({ apiBaseUrl, getBearerToken });
        await adapter.updateAdminAuthorProfile(savedAuthor.id, {
          name: savedAuthor.name,
          title: savedAuthor.title,
          penName: savedAuthor.penName,
          portalEmail: savedAuthor.portalEmail,
          mobileNumber: savedAuthor.mobileNumber,
          whatsappNumber: savedAuthor.whatsappNumber,
          addressLine: savedAuthor.addressLine,
          city: savedAuthor.city,
          district: savedAuthor.district,
          state: savedAuthor.state,
          pinCode: savedAuthor.pinCode,
          address: savedAuthor.address,
          location: savedAuthor.location,
          panNumber: savedAuthor.panNumber,
          socialLinks: savedAuthor.socialLinks,
          photo: savedAuthor.photo ?? null,
          bio: savedAuthor.bio,
          category: savedAuthor.category,
          role: savedAuthor.role,
          displayOrder: savedAuthor.displayOrder,
          showOnOurAuthors: savedAuthor.showOnOurAuthors,
          bankDetails: savedAuthor.bankDetails,
        });
      } catch {
        // Local workspace write succeeded; AuthorSingleProfile still allows manual retry/sync
      }
    }
    if (savedAuthor.portalEmail && onBindAuthorPortalEmail) {
      await onBindAuthorPortalEmail(savedAuthor.id, savedAuthor.portalEmail);
    }
    navigate(savedAuthor.id);
  }

  async function handleLeadCreated(nextState: CrmState, leadId: string) {
    await onChange(nextState);
    navigate(leadId);
  }

  // Dedicated full-width detail views — NEVER show the directory alongside a selected record
  if (explicitAuthor) {
    const authorPublishedCount =
      publishedCountByAuthor.get(explicitAuthor.id) ?? explicitAuthor.publishedBooksCount ?? 0;
    return (
      <AuthorSingleProfile
        key={explicitAuthor.id}
        author={explicitAuthor}
        allAuthors={sortedAuthors}
        state={state}
        agreements={agreements}
        royalties={royalties}
        publishedBooksCount={authorPublishedCount}
        previewMode={isPreview}
        commercial={commercial}
        onCommercialChange={onCommercialChange}
        onChange={onChange}
        onPersistedAuthor={handlePersistedAuthor}
        onBindAuthorPortalEmail={onBindAuthorPortalEmail}
        onOpenRoyalties={onOpenRoyalties}
        getBearerToken={getBearerToken}
        defaultActor={defaultActor}
        onBack={() => navigate('')}
        onSwitchAuthor={(id) => navigate(id)}
      />
    );
  }

  if (explicitBackendLead) {
    return (
      <div className="mx-auto max-w-4xl">
        <ConnectedLeadDetailPane
          key={explicitBackendLead.id}
          lead={explicitBackendLead}
          authors={state.authors}
          defaultActor={defaultActor}
          saving={crmBackend.saving}
          onBack={() => navigate('enquiries')}
          onUpdateLead={crmBackend.updateLead}
          onAddConsultation={crmBackend.addConsultation}
          onLinkPublishingRequest={crmBackend.linkPublishingRequest}
          onConvertLead={crmBackend.convertLead}
          getBearerToken={getBearerToken}
          onOpenAuthor={(authorId) => navigate(authorId)}
        />
      </div>
    );
  }

  if (explicitLead) {
    return (
      <LeadDetailPane
        key={explicitLead.id}
        lead={explicitLead}
        state={state}
        onChange={onChange}
        navigate={navigate}
        onBack={() => navigate('enquiries')}
      />
    );
  }

  // A newly registered or online-only author may exist in crm_authors before the legacy workspace
  // snapshot refreshes. Open the full AuthorSingleProfile so it hydrates live from /api/v1/authors/:id/profile.
  if (notFound && selected && crmBackend.isConnected) {
    const stubAuthor: Author = {
      id: selected,
      name: selected,
      title: '',
      status: 'Demo author',
    };
    return (
      <AuthorSingleProfile
        key={selected}
        author={stubAuthor}
        allAuthors={sortedAuthors}
        state={state}
        agreements={agreements}
        royalties={royalties}
        publishedBooksCount={publishedCountByAuthor.get(selected) ?? 0}
        previewMode={false}
        commercial={commercial}
        onCommercialChange={onCommercialChange}
        onChange={onChange}
        onPersistedAuthor={handlePersistedAuthor}
        onBindAuthorPortalEmail={onBindAuthorPortalEmail}
        onOpenRoyalties={onOpenRoyalties}
        getBearerToken={getBearerToken}
        defaultActor={defaultActor}
        onBack={() => navigate('')}
        onSwitchAuthor={(id) => navigate(id)}
      />
    );
  }

  if (notFound) {
    return (
      <EmptyState
        title="Record not found"
        description={`No author or enquiry matched "${selected}".`}
        action={
          <Button variant="secondary" onClick={() => navigate('')}>
            Return to All Authors
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <AdminModuleStrip
        ariaLabel="Authors views"
        tabs={[
          {
            id: 'authors',
            label: '1. All Authors',
            count: sortedAuthors.length,
            active: activeSection === 'authors',
            onSelect: () => navigate(''),
          },
          {
            id: 'requests',
            label: '2. Requests',
            count: requestsCount,
            active: activeSection === 'enquiries',
            onSelect: () => navigate('enquiries'),
          },
        ]}
        actions={
          activeSection === 'authors' ? (
            <>
              {commercial && onCommercialChange && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setOfflineRegOpen(true)}
                >
                  Offline registration
                </Button>
              )}
              <Button
                size="sm"
                variant="primary"
                leadingIcon={<UserPlus className="size-3.5" />}
                onClick={() => setProfileDialogOpen(true)}
              >
                Add author
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="primary"
              leadingIcon={<Plus className="size-3.5" />}
              onClick={() => setNewEnquiryOpen(true)}
            >
              New request
            </Button>
          )
        }
      />

      {activeSection === 'authors' ? (
        <section
          aria-label="All Authors directory"
          className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]"
        >
          {/* Filled Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                <Users className="size-4" />
              </span>
              <h2 className="text-sm font-semibold text-[#0F172A]">All Authors</h2>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0A2A66] ring-1 ring-[#CBD5E1]">
                {directoryRecords.length} / {sortedAuthors.length}
              </span>
              <span
                title="Click any author to verify bank details, grant Royalty Dashboard access, or publish live on the Main Website."
                className="inline-flex size-5 items-center justify-center rounded-full text-[#475569] hover:bg-white/80 hover:text-[#0A2A66]"
              >
                <Info className="size-3.5" />
              </span>
            </div>
          </div>

          {/* Directory Toolbar */}
          <div className="border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3.5 space-y-3">

            {crmBackend.isConnected && getBearerToken && (
              <><RoyaltyAccess authors={sortedAuthors} getBearerToken={getBearerToken} />
              <AuthorAccessSearch getBearerToken={getBearerToken} onOpen={navigate} /></>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_240px]">
              <Input
                aria-label="Search authors"
                placeholder="Search by name, Author ID, email, phone, or location…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                leadingIcon={<Search className="size-3.5" />}
              />
              <Select
                aria-label="Filter authors"
                value={completionFilter}
                onValueChange={(v) => setCompletionFilter(v as DirectoryFilter)}
                options={[
                  { value: 'all', label: 'All authors' },
                  { value: 'complete', label: 'Complete profiles' },
                  { value: 'incomplete', label: 'Incomplete / Partial' },
                  { value: 'bank_pending', label: 'Bank pending verification' },
                  { value: 'our_authors_live', label: 'Live on Our Authors' },
                ]}
              />
            </div>
          </div>

          {/* Full-width Directory Table */}
          {directoryRecords.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={<Users className="size-4" />}
                title="No matching authors"
                description="Try adjusting your search or filter, or add a new author."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <caption className="sr-only">All Authors directory</caption>
                <thead>
                  <tr className="border-b border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ds-text-muted)]">
                    <th scope="col" className="py-2.5 pl-5 pr-3">
                      Author
                    </th>
                    <th scope="col" className="hidden px-3 py-2.5 md:table-cell">
                      Contact
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      Profile completion
                    </th>
                    <th scope="col" className="hidden px-3 py-2.5 lg:table-cell">
                      Bank &amp; Website
                    </th>
                    <th scope="col" className="py-2.5 pl-2 pr-5 text-right">
                      <span className="sr-only">Open profile</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ds-border-subtle)]">
                  {directoryRecords.map((record) => {
                    const initials = (record.name || record.id)
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase() ?? '')
                      .join('');
                    return (
                      <tr
                        key={record.id}
                        className="group transition-colors hover:bg-[var(--ds-surface-hover)]"
                      >
                        <td className="py-3 pl-5 pr-3">
                          <button
                            type="button"
                            onClick={() => navigate(record.id)}
                            className="flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)] rounded-[var(--radius-control)]"
                          >
                            <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--ds-border)] bg-[var(--ds-navy-tint)] text-[12px] font-bold text-[var(--ds-navy)]">
                              {record.photo ? (
                                <img
                                  src={record.photo}
                                  alt=""
                                  className="size-full object-cover"
                                />
                              ) : (
                                initials || 'A'
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-baseline gap-2">
                                <span className="font-semibold text-[var(--ds-text)] group-hover:text-[var(--ds-navy)]">
                                  {record.name}
                                </span>
                                <span className="font-mono text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                                  {record.id}
                                </span>
                              </div>
                              {record.penName && (
                                <div className="text-[12px] text-[var(--ds-text-muted)]">
                                  Pen name: {record.penName}
                                </div>
                              )}
                              <div className="text-[12px] text-[var(--ds-text-muted)] md:hidden">
                                {record.portalEmail || record.mobileNumber || 'No contact added'}
                              </div>
                            </div>
                          </button>
                        </td>

                        <td className="hidden px-3 py-3 md:table-cell">
                          <div className="text-[13px] text-[var(--ds-text)]">
                            {record.portalEmail || (
                              <span className="text-[var(--ds-text-muted)]">No email</span>
                            )}
                          </div>
                          {record.mobileNumber && (
                            <div className="text-[12px] tabular-nums text-[var(--ds-text-muted)]">
                              {record.mobileNumber}
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="w-36 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <Status
                                tone={completionStatusTone(record.completion.status)}
                                label={
                                  record.completion.status === 'complete'
                                    ? 'Complete'
                                    : 'Incomplete'
                                }
                              />
                              <span className="text-[11px] font-semibold tabular-nums text-[var(--ds-slate)]">
                                {record.progressPercent}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ds-neutral-bg)]">
                              <div
                                style={{ width: `${record.progressPercent}%` }}
                                className={cn(
                                  'h-full rounded-full',
                                  record.progressPercent >= 100
                                    ? 'bg-[var(--ds-success-text)]'
                                    : 'bg-[var(--ds-navy)]',
                                )}
                              />
                            </div>
                          </div>
                        </td>

                        <td className="hidden px-3 py-3 lg:table-cell whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Status
                              tone={bankStatusTone(record.bankVerificationStatus)}
                              label={bankVerificationLabel(record.bankVerificationStatus)}
                            />
                            {record.showOnOurAuthors && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#C7D7F5] bg-[var(--ds-navy-tint)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ds-navy)]">
                                <Globe className="size-3" aria-hidden="true" />
                                Our Authors
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3 pl-2 pr-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => navigate(record.id)}
                            aria-label={`Open profile for ${record.name}`}
                            className="inline-flex items-center gap-1 rounded-[var(--radius-control)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--ds-navy)] transition-colors hover:bg-[var(--ds-navy-tint)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-navy)]"
                          >
                            <span>View</span>
                            <ChevronRight className="size-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        /* Requests Tab — Uniform #EEF3FB Filled-Header Card */
        <section
          aria-label="Author requests directory"
          className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
                <Inbox className="size-4" />
              </span>
              <h2 className="text-sm font-semibold text-[#0F172A]">Author Requests</h2>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#0A2A66] ring-1 ring-[#CBD5E1]">
                {requestsCount}
              </span>
            </div>
          </div>

          <div className="border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3.5 space-y-3">
            {crmBackend.isConnected && getBearerToken && (
              <AuthorAccessSearch getBearerToken={getBearerToken} onOpen={navigate} />
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_220px]">
              <Input
                aria-label="Search requests"
                placeholder="Search requests by author name, book title, or ID…"
                value={query}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setQuery(nextVal);
                  if (crmBackend.isConnected) {
                    crmBackend.setSearchQuery(nextVal);
                  }
                }}
                leadingIcon={<Search className="size-3.5" />}
              />
              <Select
                aria-label="Filter enquiries"
                value={leadFilter}
                onValueChange={(val) => {
                  setLeadFilter(val);
                  if (crmBackend.isConnected) {
                    crmBackend.setStageFilter(val);
                  }
                }}
                options={[
                  { value: 'all', label: 'All stages' },
                  { value: 'due', label: 'Follow-up due' },
                  ...Object.entries(stages).map(([id, label]) => ({ value: id, label })),
                ]}
              />
            </div>
          </div>

          <div className="divide-y divide-[var(--ds-border-subtle)]">
            {crmBackend.isConnected ? (
              crmBackend.leads.length > 0 ? (
                <>
                  {crmBackend.leads.map((l) => {
                    const due =
                      l.stage !== 'converted' &&
                      l.stage !== 'closed' &&
                      Boolean(l.followUpDate && l.followUpDate <= today);
                    return (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => navigate(l.id)}
                        className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors hover:bg-[var(--ds-surface-hover)]"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="font-semibold text-[14px] text-[var(--ds-text)]">
                              {l.name}
                            </span>
                            <span className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                              {l.id}
                            </span>
                          </div>
                          <div className="truncate text-[12px] text-[var(--ds-slate)]">
                            {l.bookTitle}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2.5">
                          <Status tone={due ? 'warning' : 'neutral'} label={stages[l.stage]} />
                          {due && (
                            <span className="text-[11px] font-semibold text-[var(--ds-warning-text)]">
                              Follow-up due
                            </span>
                          )}
                          <ChevronRight className="size-4 text-[var(--ds-text-muted)]" />
                        </div>
                      </button>
                    );
                  })}
                  {crmBackend.nextCursor && (
                    <div className="p-3 text-center">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={crmBackend.loading}
                        onClick={() =>
                          void crmBackend.loadLeads({
                            cursor: crmBackend.nextCursor,
                            append: true,
                          })
                        }
                      >
                        {crmBackend.loading ? 'Loading…' : 'Load more'}
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-8 text-center text-[13px] text-[var(--ds-text-muted)]">
                  {crmBackend.loading
                    ? 'Loading enquiries…'
                    : crmBackend.error || 'No matching enquiries.'}
                </div>
              )
            ) : visibleLeads.length > 0 ? (
              visibleLeads.map((l) => {
                const due = needsFollowUp(l, today);
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => navigate(l.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors hover:bg-[var(--ds-surface-hover)]',
                    )}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="font-semibold text-[14px] text-[var(--ds-text)]">
                          {l.name}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                          {l.id}
                        </span>
                      </div>
                      <div className="truncate text-[12px] text-[var(--ds-slate)]">{l.title}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <Status tone={due ? 'warning' : 'neutral'} label={stages[l.stage]} />
                      {due && (
                        <span className="text-[11px] font-semibold text-[var(--ds-warning-text)]">
                          Follow-up due
                        </span>
                      )}
                      <ChevronRight className="size-4 text-[var(--ds-text-muted)]" />
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="p-8">
                <EmptyState
                  icon={<Users className="size-4" />}
                  title="No matching enquiries"
                  description="New author enquiries and offline leads appear here."
                />
              </div>
            )}
          </div>
        </section>
      )}

      {/* Dialogs for offline author registration and new enquiry */}
      <AuthorProfileDialog
        key={`new-author-${profileDialogOpen ? 'open' : 'closed'}`}
        open={profileDialogOpen}
        onOpenChange={setProfileDialogOpen}
        editingAuthor={null}
        state={state}
        onSave={handleSaveNewAuthor}
      />

      <NewEnquiryDialog
        open={newEnquiryOpen}
        onOpenChange={setNewEnquiryOpen}
        state={state}
        onCreated={handleLeadCreated}
        defaultCoordinator={defaultActor}
        onCreateBackendLead={
          crmBackend.isConnected
            ? async (input) => {
                const created = await crmBackend.createLead(input);
                return created.id;
              }
            : undefined
        }
      />

      {commercial && onCommercialChange && (
        <OfflineAuthorRegistrationDialog
          open={offlineRegOpen}
          onOpenChange={setOfflineRegOpen}
          crmState={state}
          commercial={commercial}
          previewMode={isPreview}
          backendConnected={crmBackend.isConnected}
          defaultCoordinator={defaultActor}
          onSubmitConnectedRegistration={
            crmBackend.isConnected ? crmBackend.registerOfflineAuthor : undefined
          }
          onConnectedRegistrationSuccess={(result) => {
            navigate(result.author.id);
          }}
          onCommitAtomicRegistration={({ nextCrm, nextCommercial, authorId }) => {
            if (!isPreview) return;
            guardedCrmChange(nextCrm);
            onCommercialChange(nextCommercial);
            navigate(authorId);
          }}
        />
      )}
    </div>
  );
}
