import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileSignature,
  FolderKanban,
  Headphones,
  LifeBuoy,
  Package,
  Printer,
  Search,
  Truck,
  Users,
} from 'lucide-react';
import { money } from '../../domain/workspace';
import type { ModuleId } from '../../domain/workspace';
import { stages as crmStages } from '../authors/crmModel';
import type { CrmState } from '../authors/crmModel';
import {
  formats as projectFormats,
  pendingProofs,
  projectStatus,
  stages as projectStages,
  taskKinds,
} from '../projects/projectModel';
import type { Project, ProjectState } from '../projects/projectModel';
import {
  agreementStates,
  agreementTemplates,
  rightsLabels,
} from '../agreements/agreementModel';
import type { AgreementState, DemoAgreement } from '../agreements/agreementModel';
import { availableStock, evidence } from '../books/distributionModel';
import type { OpsState } from '../books/distributionModel';
import {
  actionRequired,
  states as supportStates,
} from '../support/supportModel';
import type { SupportState, Ticket } from '../support/supportModel';
import type { AuthorSubmissionsState } from '../submissions/types';
import { COPY_ORDER_STATUS_LABELS } from '../commercial/types';
import type { CommercialState } from '../commercial/types';
import PublishingRequestsPanel from '../commercial/components/PublishingRequestsPanel';
import {
  Button,
  EmptyState,
  Input,
  Section,
  Select,
  Status,
  Table,
} from '@/design-system';
import type { StatusTone, TableColumn } from '@/design-system';

export interface ModuleSubmenuProps {
  route: 'authors' | 'projects' | 'agreements' | 'books' | 'support';
  submenu: string;
  crm: CrmState;
  projects: ProjectState;
  agreements: AgreementState;
  ops: OpsState;
  support: SupportState;
  submissions: AuthorSubmissionsState;
  commercial: CommercialState;
  onCommercialChange: (next: CommercialState) => void;
  previewMode: boolean;
  getBearerToken?: () => Promise<string | null>;
  defaultActor?: string;
  navigate: (id: ModuleId, record?: string, tab?: string) => void;
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function projectTone(p: Project): StatusTone {
  if (p.publishedDemo) return 'success';
  if (p.state === 'on_hold') return 'warning';
  if (p.state === 'archived') return 'neutral';
  if (p.stage === 'revision_required') return 'danger';
  return 'info';
}

function agreementTone(status: DemoAgreement['status']): StatusTone {
  if (status === 'signed_and_executed') return 'success';
  if (status === 'cancelled') return 'neutral';
  if (status === 'approved_by_admin') return 'warning';
  return 'info';
}

function ticketTone(state: Ticket['state']): StatusTone {
  if (state === 'resolved' || state === 'closed') return 'success';
  if (state === 'awaiting_author') return 'warning';
  return 'info';
}

const SAVED_REPLIES = [
  {
    id: 'sr-manuscript',
    title: 'Manuscript received & editorial intake',
    category: 'Editorial',
    body: 'Thank you for sharing your manuscript. Our editorial coordinator has logged the file and will confirm editorial review milestones within 2 business days.',
  },
  {
    id: 'sr-agreement',
    title: 'Agreement link ready for review',
    category: 'Agreements',
    body: 'Your publishing agreement has been prepared with the finalized deliverables and royalty terms. Please review and complete digital execution in your Author Portal.',
  },
  {
    id: 'sr-proof',
    title: 'Cover & interior proof ready for approval',
    category: 'Design',
    body: 'Your latest cover and interior proofs are uploaded in the Author Portal. Please review every page carefully and either approve for print or list revision notes.',
  },
  {
    id: 'sr-royalty',
    title: 'Monthly royalty statement & payout schedule',
    category: 'Royalties',
    body: 'Your monthly net profit royalty statement has been recorded. Verified balances above INR 500 are settled directly to your verified Bank Account or UPI ID.',
  },
  {
    id: 'sr-dispatch',
    title: 'Author copies packed & courier tracking',
    category: 'Dispatch',
    body: 'Your complimentary/ordered author copies have been packed and handed over to our courier partner. Tracking details are now visible in your Author Portal.',
  },
] as const;

const HELP_CENTRE_GUIDES = [
  {
    id: 'hc-1',
    title: 'Manuscript submission & file limits',
    area: 'Submissions',
    summary:
      'Authors can upload DOCX, PDF, or TXT files up to 20 MB directly, or share a validated HTTPS external link (Google Drive, Dropbox, OneDrive). Manual editorial approval is always required.',
    href: '#/dashboard/submissions',
    cta: 'Open Author submissions',
  },
  {
    id: 'hc-2',
    title: 'Agreement-first publishing workflow',
    area: 'Agreements & Commercial',
    summary:
      'Negotiated terms, add-on services, and discounts are locked into an approved Agreement revision before payment activation. Signed contracts are immutable; amendments use an addendum or new revision.',
    href: '#/agreements',
    cta: 'Open Agreements',
  },
  {
    id: 'hc-3',
    title: 'Proof review & pre-print quality control',
    area: 'Production & Books',
    summary:
      'Every print run and publication record requires a selected final manuscript, approved current edition proofs (cover & interior), and reviewed ISBN metadata.',
    href: '#/books/quality-control',
    cta: 'Open Quality control',
  },
  {
    id: 'hc-4',
    title: 'Royalty reconciliation & payouts',
    area: 'Royalties',
    summary:
      'Royalties are tracked in integer paise per channel and edition. Payout approvals verify author bank/UPI details before marking settlements with a unique UTR reference.',
    href: '#/royalties/payouts',
    cta: 'Open Payouts',
  },
] as const;

export default function ModuleSubmenuViews(props: ModuleSubmenuProps) {
  const {
    route,
    submenu,
    crm,
    projects,
    agreements,
    ops,
    support,
    submissions,
    commercial,
    onCommercialChange,
    previewMode,
    getBearerToken,
    defaultActor,
    navigate,
  } = props;

  const [query, setQuery] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [copiedReplyId, setCopiedReplyId] = useState<string | null>(null);

  const authorMap = useMemo(
    () => Object.fromEntries(crm.authors.map((a) => [a.id, a])),
    [crm.authors],
  );
  const projectMap = useMemo(
    () => Object.fromEntries(projects.map((p) => [p.id, p])),
    [projects],
  );

  // =========================================================================
  // AUTHORS SUBMENUS
  // =========================================================================
  if (route === 'authors') {
    if (submenu === 'enquiries') {
      const q = query.trim().toLowerCase();
      const filteredLeads = crm.leads.filter((lead) => {
        if (stageFilter !== 'all' && lead.stage !== stageFilter) return false;
        if (q && !`${lead.name} ${lead.title} ${lead.id}`.toLowerCase().includes(q)) return false;
        return true;
      });

      const columns: TableColumn<(typeof filteredLeads)[number]>[] = [
        {
          key: 'name',
          header: 'Author / Enquiry',
          render: (lead) => (
            <button
              type="button"
              className="record-link"
              onClick={() => navigate('authors', lead.id)}
            >
              {lead.name}
              <small>
                {lead.id} · {lead.title}
              </small>
            </button>
          ),
        },
        {
          key: 'stage',
          header: 'Stage',
          render: (lead) => (
            <Status
              tone={
                lead.stage === 'converted'
                  ? 'success'
                  : lead.stage === 'closed'
                    ? 'neutral'
                    : lead.stage === 'follow_up'
                      ? 'warning'
                      : 'info'
              }
              label={crmStages[lead.stage]}
            />
          ),
        },
        {
          key: 'followUp',
          header: 'Follow-up',
          render: (lead) => (
            <span className="tabular-nums text-[var(--ds-text-muted)]">
              {lead.followUp || 'Unscheduled'}
            </span>
          ),
        },
        {
          key: 'events',
          header: 'Activity',
          align: 'right',
          render: (lead) => (
            <span className="tabular-nums text-[var(--ds-text-muted)]">
              {lead.events.length} log{lead.events.length === 1 ? '' : 's'}
            </span>
          ),
        },
      ];

      return (
        <Section
          title="Author enquiries"
          description="Review enquiries and link them to author profiles."
          action={
            <Button size="sm" variant="primary" onClick={() => navigate('authors')}>
              Open Authors CRM
            </Button>
          }
        >
          <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_220px]">
            <Input
              aria-label="Search enquiries"
              placeholder="Search enquiries by name, title, or ID…"
              leadingIcon={<Search className="size-4" />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Select
              aria-label="Filter enquiries by stage"
              value={stageFilter}
              onValueChange={setStageFilter}
              options={[
                { value: 'all', label: 'All stages' },
                ...Object.entries(crmStages).map(([value, label]) => ({ value, label })),
              ]}
            />
          </div>
          {filteredLeads.length === 0 ? (
            <EmptyState
              icon={<Users className="size-4" />}
              title="No matching enquiries"
              description="New author enquiries and offline leads appear here."
            />
          ) : (
            <Table
              caption="Author enquiries"
              columns={columns}
              rows={filteredLeads}
              rowKey={(l) => l.id}
            />
          )}
        </Section>
      );
    }

    return null;
  }

  // =========================================================================
  // PROJECTS SUBMENUS
  // =========================================================================
  if (route === 'projects') {
    if (submenu === 'active' || submenu === 'on-hold' || submenu === 'completed') {
      const filtered = projects.filter((p) => {
        if (submenu === 'active') return p.state === 'active' && !p.publishedDemo;
        if (submenu === 'on-hold') return p.state === 'on_hold';
        return p.publishedDemo || p.state === 'archived';
      });
      const titles: Record<string, string> = {
        active: 'Active publishing projects',
        'on-hold': 'Projects on hold',
        completed: 'Completed & published projects',
      };

      return (
        <Section
          title={titles[submenu]}
          description="Select any title to open its overview, files, tasks, proofs, and editions."
          action={
            <Button size="sm" variant="primary" onClick={() => navigate('projects', 'new')}>
              New project
            </Button>
          }
        >
          {filtered.length === 0 ? (
            <EmptyState
              icon={<FolderKanban className="size-4" />}
              title={`No ${titles[submenu].toLowerCase()}`}
              description="Projects matching this status appear automatically as titles move through production."
            />
          ) : (
            <Table
              caption={titles[submenu]}
              rows={filtered}
              rowKey={(p) => p.id}
              columns={[
                {
                  key: 'title',
                  header: 'Book title',
                  render: (p) => (
                    <button
                      type="button"
                      className="record-link"
                      onClick={() => navigate('projects', p.id, 'overview')}
                    >
                      {p.title}
                      <small>
                        {p.id} · {authorMap[p.authorId]?.name ?? p.authorId}
                      </small>
                    </button>
                  ),
                },
                {
                  key: 'plan',
                  header: 'Package',
                  render: (p) => <span>{p.plan.name}</span>,
                },
                {
                  key: 'target',
                  header: 'Target release',
                  render: (p) => (
                    <span className="tabular-nums text-[var(--ds-text-muted)]">
                      {p.target || 'Not scheduled'}
                    </span>
                  ),
                },
                {
                  key: 'stage',
                  header: 'Stage',
                  render: (p) => <Status tone={projectTone(p)} label={projectStatus(p)} />,
                },
              ]}
            />
          )}
        </Section>
      );
    }

    if (submenu === 'editorial-queue') {
      const editorialProjects = projects.filter(
        (p) =>
          p.state === 'active' &&
          !p.publishedDemo &&
          (p.stage === 'initiated' ||
            p.stage === 'manuscript_received' ||
            p.stage === 'revision_required' ||
            p.stage === 'editorial_review' ||
            p.tasks.some(
              (t) =>
                t.state !== 'completed' &&
                (t.kind === 'editorial_review' || t.kind === 'editing' || t.kind === 'proofreading'),
            )),
      );

      return (
        <Section
          title="Editorial queue"
          description="Titles in manuscript intake, revision, editing, or proofreading."
        >
          {editorialProjects.length === 0 ? (
            <EmptyState
              icon={<ClipboardCheck className="size-4" />}
              title="Editorial queue is clear"
              description="No active titles are waiting on manuscript review or editing tasks."
            />
          ) : (
            <Table
              caption="Editorial queue"
              rows={editorialProjects}
              rowKey={(p) => p.id}
              columns={[
                {
                  key: 'title',
                  header: 'Title',
                  render: (p) => (
                    <button
                      type="button"
                      className="record-link"
                      onClick={() => navigate('projects', p.id, 'files')}
                    >
                      {p.title}
                      <small>{authorMap[p.authorId]?.name ?? p.authorId}</small>
                    </button>
                  ),
                },
                {
                  key: 'manuscript',
                  header: 'Final manuscript',
                  render: (p) => (
                    <Status
                      tone={p.finalManuscriptId ? 'success' : 'warning'}
                      label={p.finalManuscriptId ? 'Selected' : 'Pending selection'}
                    />
                  ),
                },
                {
                  key: 'tasks',
                  header: 'Open editorial tasks',
                  render: (p) => {
                    const open = p.tasks.filter(
                      (t) =>
                        t.state !== 'completed' &&
                        (t.kind === 'editorial_review' ||
                          t.kind === 'editing' ||
                          t.kind === 'proofreading'),
                    );
                    return (
                      <span className="text-[12px] text-[var(--ds-text-muted)]">
                        {open.length === 0
                          ? 'No open tasks'
                          : open.map((t) => `${taskKinds[t.kind]} (${t.assignee})`).join(', ')}
                      </span>
                    );
                  },
                },
                {
                  key: 'stage',
                  header: 'Stage',
                  render: (p) => <Status tone={projectTone(p)} label={projectStages[p.stage]} />,
                },
              ]}
            />
          )}
        </Section>
      );
    }

    if (submenu === 'design-queue') {
      const designProjects = projects.filter(
        (p) =>
          p.state === 'active' &&
          !p.publishedDemo &&
          (p.stage === 'design_in_progress' ||
            p.stage === 'author_review' ||
            pendingProofs(p).length > 0 ||
            p.tasks.some(
              (t) =>
                t.state !== 'completed' &&
                (t.kind === 'cover_design' ||
                  t.kind === 'interior_layout' ||
                  t.kind === 'ebook_design'),
            )),
      );

      return (
        <Section
          title="Design & proof queue"
          description="Cover briefs, interior typesetting, and proof versions awaiting review."
        >
          {designProjects.length === 0 ? (
            <EmptyState
              icon={<ClipboardCheck className="size-4" />}
              title="Design queue is clear"
              description="No active titles are currently in cover design, typesetting, or proof approval."
            />
          ) : (
            <Table
              caption="Design queue"
              rows={designProjects}
              rowKey={(p) => p.id}
              columns={[
                {
                  key: 'title',
                  header: 'Title',
                  render: (p) => (
                    <button
                      type="button"
                      className="record-link"
                      onClick={() => navigate('projects', p.id, 'proofs')}
                    >
                      {p.title}
                      <small>
                        {p.id} · {authorMap[p.authorId]?.name ?? p.authorId}
                      </small>
                    </button>
                  ),
                },
                {
                  key: 'proofs',
                  header: 'Pending proofs',
                  render: (p) => {
                    const count = pendingProofs(p).length;
                    return (
                      <Status
                        tone={count > 0 ? 'warning' : 'neutral'}
                        label={count > 0 ? `${count} awaiting author` : 'None pending'}
                      />
                    );
                  },
                },
                {
                  key: 'editions',
                  header: 'Editions',
                  render: (p) => (
                    <span className="text-[12px] text-[var(--ds-text-muted)]">
                      {p.editions.length === 0
                        ? 'None configured'
                        : p.editions.map((e) => projectFormats[e.format]).join(', ')}
                    </span>
                  ),
                },
                {
                  key: 'stage',
                  header: 'Stage',
                  render: (p) => <Status tone={projectTone(p)} label={projectStages[p.stage]} />,
                },
              ]}
            />
          )}
        </Section>
      );
    }

    // service-timelines
    const timelineRows = projects
      .filter((p) => !p.publishedDemo && p.state !== 'archived')
      .map((p) => ({
        project: p,
        openTasks: p.tasks.filter((t) => t.state !== 'completed').length,
        pendingProofCount: pendingProofs(p).length,
        nextDue:
          p.tasks
            .filter((t) => t.state !== 'completed' && t.due)
            .map((t) => t.due)
            .sort()[0] || p.target || 'Not scheduled',
      }));

    return (
      <Section
        title="Service timelines"
        description="Deliverable schedule, target release dates, and open task blockers across active titles."
      >
        {timelineRows.length === 0 ? (
          <EmptyState
            icon={<FolderKanban className="size-4" />}
            title="No active service timelines"
            description="Active publishing projects and their scheduled milestones appear here."
          />
        ) : (
          <Table
            caption="Service timelines"
            rows={timelineRows}
            rowKey={(r) => r.project.id}
            columns={[
              {
                key: 'title',
                header: 'Title',
                render: (r) => (
                  <button
                    type="button"
                    className="record-link"
                    onClick={() => navigate('projects', r.project.id, 'tasks')}
                  >
                    {r.project.title}
                    <small>{authorMap[r.project.authorId]?.name ?? r.project.authorId}</small>
                  </button>
                ),
              },
              {
                key: 'nextDue',
                header: 'Next due',
                render: (r) => (
                  <span className="tabular-nums text-[var(--ds-text)]">{r.nextDue}</span>
                ),
              },
              {
                key: 'openTasks',
                header: 'Open tasks',
                align: 'right',
                render: (r) => <span className="tabular-nums">{r.openTasks}</span>,
              },
              {
                key: 'stage',
                header: 'Status',
                render: (r) => (
                  <Status tone={projectTone(r.project)} label={projectStatus(r.project)} />
                ),
              },
            ]}
          />
        )}
      </Section>
    );
  }

  // =========================================================================
  // AGREEMENTS SUBMENUS
  // =========================================================================
  if (route === 'agreements') {
    if (submenu === 'publishing-requests') {
      return (
        <PublishingRequestsPanel
          commercial={commercial}
          onCommercialChange={onCommercialChange}
          previewMode={previewMode}
          getBearerToken={getBearerToken}
          defaultActor={defaultActor}
        />
      );
    }

    if (submenu === 'needs-attention' || submenu === 'executed') {
      const filtered = agreements.filter((a) =>
        submenu === 'executed'
          ? a.status === 'signed_and_executed'
          : a.status !== 'signed_and_executed' && a.status !== 'cancelled',
      );
      const title = submenu === 'executed' ? 'Executed agreements' : 'Agreements needing attention';

      return (
        <Section
          title={title}
          description={
            submenu === 'executed'
              ? 'Permanent records of dual-signed publishing agreements under IT Act Section 10A.'
              : 'Drafts, publisher reviews, and author invitations awaiting completion.'
          }
          action={
            <Button size="sm" variant="secondary" onClick={() => navigate('agreements')}>
              All agreements
            </Button>
          }
        >
          {filtered.length === 0 ? (
            <EmptyState
              icon={<FileSignature className="size-4" />}
              title={`No ${title.toLowerCase()}`}
              description="Open All agreements to draft or review publishing agreements."
            />
          ) : (
            <Table
              caption={title}
              rows={filtered}
              rowKey={(a) => a.id}
              columns={[
                {
                  key: 'title',
                  header: 'Agreement / Book',
                  render: (a) => (
                    <button
                      type="button"
                      className="record-link"
                      onClick={() => navigate('agreements', a.id)}
                    >
                      {a.snapshot.title}
                      <small>
                        {a.id} · {authorMap[a.authorId]?.name ?? a.authorId} · Rev{' '}
                        {a.snapshot.revision}
                      </small>
                    </button>
                  ),
                },
                {
                  key: 'plan',
                  header: 'Plan',
                  render: (a) => <span>{a.snapshot.plan}</span>,
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (a) => (
                    <Status tone={agreementTone(a.status)} label={agreementStates[a.status]} />
                  ),
                },
                {
                  key: 'date',
                  header: submenu === 'executed' ? 'Executed' : 'Captured',
                  render: (a) => (
                    <span className="tabular-nums text-[var(--ds-text-muted)]">
                      {(a.execution?.authorSignedAt || a.snapshot.capturedAt).slice(0, 10)}
                    </span>
                  ),
                },
              ]}
            />
          )}
        </Section>
      );
    }

    if (submenu === 'templates') {
      return (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {agreementTemplates.map((tpl) => (
            <Section
              key={tpl.id}
              title={tpl.name}
              description={tpl.defaultPrice ? `Standard reference · ${tpl.defaultPrice}` : 'Agreement template'}
              action={
                <Button size="sm" variant="secondary" onClick={() => navigate('agreements')}>
                  Use in Agreements
                </Button>
              }
            >
              <div className="space-y-4 text-[13px]">
                <p className="leading-relaxed text-[var(--ds-text-muted)]">{tpl.defaultScope}</p>
                <dl className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] px-4">
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-[var(--ds-text-muted)]">Rights</dt>
                    <dd className="text-right font-medium text-[var(--ds-text)]">
                      {rightsLabels[tpl.terms.rightsType]}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-[var(--ds-text-muted)]">Net Profit Royalty</dt>
                    <dd className="font-medium tabular-nums text-[var(--ds-text)]">
                      {tpl.terms.royaltyPrintPct}% Print · {tpl.terms.royaltyEbookPct}% eBook
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-[var(--ds-text-muted)]">Complimentary copies</dt>
                    <dd className="font-medium tabular-nums text-[var(--ds-text)]">
                      {tpl.terms.authorCopiesIncluded} copies
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-[var(--ds-text-muted)]">Initial term</dt>
                    <dd className="font-medium tabular-nums text-[var(--ds-text)]">
                      {tpl.terms.termYears} years · {tpl.terms.territory}
                    </dd>
                  </div>
                </dl>
                <div>
                  <h4 className="mb-1.5 text-[12px] font-semibold text-[var(--ds-slate)]">
                    Included deliverables ({tpl.terms.deliverables.length})
                  </h4>
                  <ul className="m-0 list-disc space-y-1 pl-5 text-[12px] text-[var(--ds-text-muted)]">
                    {tpl.terms.deliverables.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </Section>
          ))}
        </div>
      );
    }

    // renewals-amendments
    const amendmentItems = commercial.requests.flatMap((req) =>
      req.requestedChanges.map((chg) => ({
        id: `${req.id}:${chg.id}`,
        requestId: req.id,
        title: req.bookTitle,
        author: req.authorName,
        summary: chg.summary,
        status: chg.status,
        at: chg.at,
      })),
    );

    return (
      <div className="flex flex-col gap-6">
        <div className="external-handoff">
          <div>
            <strong>Immutable signed contracts</strong>
            <p>
              Executed agreements are never overwritten. Renew expired invitation links on draft agreements or record an approved addendum / new revision.
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => navigate('agreements')}>
            Open Agreements
          </Button>
        </div>

        <Section
          title="Requested changes & addenda"
          description="Author- and coordinator-requested scope or commercial amendments tracked across publishing requests."
        >
          {amendmentItems.length === 0 ? (
            <EmptyState
              icon={<FileSignature className="size-4" />}
              title="No pending amendments"
              description="Requested plan changes, custom clauses, and addenda appear here."
            />
          ) : (
            <Table
              caption="Agreement amendments"
              rows={amendmentItems}
              rowKey={(i) => i.id}
              columns={[
                {
                  key: 'title',
                  header: 'Title / Request',
                  render: (i) => (
                    <a href="#/agreements" className="record-link block">
                      {i.title}
                      <small>
                        {i.author} · {i.requestId}
                      </small>
                    </a>
                  ),
                },
                {
                  key: 'summary',
                  header: 'Requested change',
                  render: (i) => <span>{i.summary}</span>,
                },
                {
                  key: 'status',
                  header: 'Decision',
                  render: (i) => (
                    <Status
                      tone={
                        i.status === 'accepted'
                          ? 'success'
                          : i.status === 'rejected'
                            ? 'danger'
                            : 'warning'
                      }
                      label={i.status}
                    />
                  ),
                },
              ]}
            />
          )}
        </Section>
      </div>
    );
  }

  // =========================================================================
  // BOOKS SUBMENUS
  // =========================================================================
  if (route === 'books') {
    if (submenu === 'author-copies') {
      return (
        <div className="flex flex-col gap-6">
          <Section
            title="Private author copy pricing"
            description="Strictly isolated per author and edition; never exposed on the public storefront."
          >
            {commercial.copyPricing.length === 0 ? (
              <EmptyState
                icon={<BookOpen className="size-4" />}
                title="No private author copy pricing rules yet"
                description="Open any book record's Author copies tab to configure subsidized author pricing."
              />
            ) : (
              <Table
                caption="Private author copy pricing"
                rows={commercial.copyPricing}
                rowKey={(r) => r.id}
                columns={[
                  {
                    key: 'book',
                    header: 'Book / Edition',
                    render: (r) => (
                      <button
                        type="button"
                        className="record-link"
                        onClick={() => navigate('books', r.bookId, 'copies')}
                      >
                        {projectMap[r.projectId]?.title ?? r.bookId}
                        <small>
                          {authorMap[r.authorId]?.name ?? r.authorId} · {r.format}
                        </small>
                      </button>
                    ),
                  },
                  {
                    key: 'mrp',
                    header: 'Retail MRP',
                    align: 'right',
                    render: (r) => <span className="tabular-nums">{formatInr(r.retailMrpInr)}</span>,
                  },
                  {
                    key: 'authorPrice',
                    header: 'Author unit price',
                    align: 'right',
                    render: (r) => (
                      <strong className="tabular-nums text-[var(--ds-navy)]">
                        {formatInr(r.authorOverridePriceInr ?? r.authorUnitPriceInr)}
                      </strong>
                    ),
                  },
                  {
                    key: 'included',
                    header: 'Complimentary',
                    render: (r) => (
                      <span className="tabular-nums text-[var(--ds-text-muted)]">
                        {r.complimentaryAllocated} / {r.complimentaryIncluded} allocated
                      </span>
                    ),
                  },
                ]}
              />
            )}
          </Section>

          <Section
            title="Author copy orders"
            description="Complimentary and paid author copy orders with fulfillment status."
          >
            {commercial.copyOrders.length === 0 ? (
              <EmptyState
                icon={<Package className="size-4" />}
                title="No author copy orders yet"
                description="Author copy orders placed from Admin or Author Portal appear here."
              />
            ) : (
              <Table
                caption="Author copy orders"
                rows={commercial.copyOrders}
                rowKey={(o) => o.id}
                columns={[
                  {
                    key: 'order',
                    header: 'Order / Book',
                    render: (o) => (
                      <button
                        type="button"
                        className="record-link"
                        onClick={() => navigate('books', o.bookId, 'copies')}
                      >
                        {projectMap[o.projectId]?.title ?? o.bookId}
                        <small>
                          {o.id} · {authorMap[o.authorId]?.name ?? o.authorId}
                        </small>
                      </button>
                    ),
                  },
                  {
                    key: 'qty',
                    header: 'Quantity',
                    align: 'right',
                    render: (o) => (
                      <span className="tabular-nums">
                        {o.totalQuantity} ({o.complimentaryQuantity} comp · {o.paidQuantity} paid)
                      </span>
                    ),
                  },
                  {
                    key: 'total',
                    header: 'Total',
                    align: 'right',
                    render: (o) => (
                      <strong className="tabular-nums">{formatInr(o.finalTotalInr)}</strong>
                    ),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (o) => (
                      <Status
                        tone={o.status === 'delivered' ? 'success' : 'info'}
                        label={COPY_ORDER_STATUS_LABELS[o.status]}
                      />
                    ),
                  },
                ]}
              />
            )}
          </Section>
        </div>
      );
    }

    if (submenu === 'printing' || submenu === 'reprints') {
      const runs =
        submenu === 'reprints'
          ? ops.runs.filter((r) => r.state === 'completed')
          : ops.runs;

      return (
        <Section
          title={submenu === 'reprints' ? 'Completed runs & reprint eligibility' : 'Print runs'}
          description={
            submenu === 'reprints'
              ? 'Check remaining warehouse stock on completed print runs and schedule repeat print batches.'
              : 'Active and completed print batches linked to verified proof evidence.'
          }
          action={
            <Button size="sm" variant="secondary" onClick={() => navigate('books')}>
              All books
            </Button>
          }
        >
          {runs.length === 0 ? (
            <EmptyState
              icon={<Printer className="size-4" />}
              title={submenu === 'reprints' ? 'No completed runs for reprint' : 'No print runs scheduled'}
              description="Open any book record's Printing tab to record a quality-verified print run."
            />
          ) : (
            <Table
              caption="Print runs"
              rows={runs}
              rowKey={(r) => r.id}
              columns={[
                {
                  key: 'run',
                  header: 'Run / Book',
                  render: (r) => {
                    const p = projectMap[r.projectId];
                    return (
                      <button
                        type="button"
                        className="record-link"
                        onClick={() => navigate('books', p?.bookId ?? r.projectId, 'printing')}
                      >
                        {p?.title ?? r.projectId}
                        <small>
                          {r.id} · Edition {r.editionId}
                        </small>
                      </button>
                    );
                  },
                },
                {
                  key: 'qty',
                  header: 'Quantity',
                  align: 'right',
                  render: (r) => <span className="tabular-nums">{r.quantity}</span>,
                },
                {
                  key: 'stock',
                  header: 'Available stock',
                  align: 'right',
                  render: (r) => (
                    <span className="tabular-nums text-[var(--ds-text-muted)]">
                      {availableStock(ops, r)}
                    </span>
                  ),
                },
                {
                  key: 'state',
                  header: 'State',
                  render: (r) => (
                    <Status
                      tone={r.state === 'completed' ? 'success' : 'info'}
                      label={r.state.replace(/_/g, ' ')}
                    />
                  ),
                },
              ]}
            />
          )}
        </Section>
      );
    }

    if (submenu === 'isbn-editions') {
      const editionRows = projects.flatMap((p) =>
        p.editions.map((e) => ({
          id: e.id,
          project: p,
          edition: e,
        })),
      );

      return (
        <Section
          title="ISBN & editions registry"
          description="Format-specific editions across all books and their ISBN verification status."
        >
          {editionRows.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="size-4" />}
              title="No editions configured"
              description="Add paperback, hardcover, or ebook editions inside a project's Editions tab."
            />
          ) : (
            <Table
              caption="ISBN and editions"
              rows={editionRows}
              rowKey={(r) => r.id}
              columns={[
                {
                  key: 'title',
                  header: 'Title / Edition',
                  render: (r) => (
                    <button
                      type="button"
                      className="record-link"
                      onClick={() => navigate('projects', r.project.id, 'editions')}
                    >
                      {r.project.title}
                      <small>
                        {r.edition.id} · {authorMap[r.project.authorId]?.name ?? r.project.authorId}
                      </small>
                    </button>
                  ),
                },
                {
                  key: 'format',
                  header: 'Format / Language',
                  render: (r) => (
                    <span>
                      {projectFormats[r.edition.format]} · {r.edition.language}
                    </span>
                  ),
                },
                {
                  key: 'isbn',
                  header: 'ISBN review',
                  render: (r) => (
                    <Status
                      tone={r.edition.isbnStatus === 'reviewed_demo' ? 'success' : 'warning'}
                      label={
                        r.edition.isbnStatus === 'reviewed_demo'
                          ? 'ISBN reviewed'
                          : 'Not yet recorded'
                      }
                    />
                  ),
                },
              ]}
            />
          )}
        </Section>
      );
    }

    if (submenu === 'quality-control') {
      const qcRows = projects.flatMap((p) =>
        p.editions.map((e) => {
          const ev = evidence(p, e.id);
          return {
            id: `${p.id}:${e.id}`,
            project: p,
            edition: e,
            ready: Boolean(ev),
            evidenceRef: ev,
          };
        }),
      );

      return (
        <Section
          title="Pre-release quality control"
          description="Every edition must pass final manuscript selection, current proof approval, and ISBN verification before printing or release."
        >
          {qcRows.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="size-4" />}
              title="No editions to inspect"
              description="Editions appear here once configured under a publishing project."
            />
          ) : (
            <Table
              caption="Quality control readiness"
              rows={qcRows}
              rowKey={(r) => r.id}
              columns={[
                {
                  key: 'book',
                  header: 'Book / Edition',
                  render: (r) => (
                    <button
                      type="button"
                      className="record-link"
                      onClick={() => navigate('projects', r.project.id, 'proofs')}
                    >
                      {r.project.title}
                      <small>
                        {projectFormats[r.edition.format]} · {r.edition.language} ({r.edition.id})
                      </small>
                    </button>
                  ),
                },
                {
                  key: 'isbn',
                  header: 'ISBN',
                  render: (r) => (
                    <Status
                      tone={r.edition.isbnStatus === 'reviewed_demo' ? 'success' : 'warning'}
                      label={r.edition.isbnStatus === 'reviewed_demo' ? 'Verified' : 'Missing'}
                    />
                  ),
                },
                {
                  key: 'gate',
                  header: 'Release readiness',
                  render: (r) => (
                    <Status
                      tone={r.ready ? 'success' : 'warning'}
                      label={r.ready ? 'Evidence verified' : 'Proof / manuscript pending'}
                    />
                  ),
                },
              ]}
            />
          )}
        </Section>
      );
    }

    if (submenu === 'dispatch') {
      return (
        <Section
          title="Book dispatch & shipments"
          description="Packed, shipped, in-transit, and delivered author copy shipments."
          action={
            <Button size="sm" variant="secondary" onClick={() => navigate('books')}>
              All books
            </Button>
          }
        >
          {ops.shipments.length === 0 ? (
            <EmptyState
              icon={<Truck className="size-4" />}
              title="No shipments recorded"
              description="Pack and dispatch author copies from any book's Dispatch tab."
            />
          ) : (
            <Table
              caption="Book shipments"
              rows={ops.shipments}
              rowKey={(s) => s.id}
              columns={[
                {
                  key: 'ship',
                  header: 'Shipment / Book',
                  render: (s) => {
                    const p = projectMap[s.projectId];
                    return (
                      <button
                        type="button"
                        className="record-link"
                        onClick={() => navigate('books', p?.bookId ?? s.projectId, 'dispatch')}
                      >
                        {p?.title ?? s.projectId}
                        <small>
                          {s.id} · Order {s.orderId}
                        </small>
                      </button>
                    );
                  },
                },
                {
                  key: 'qty',
                  header: 'Copies',
                  align: 'right',
                  render: (s) => <span className="tabular-nums">{s.quantity}</span>,
                },
                {
                  key: 'courier',
                  header: 'Courier / Tracking',
                  render: (s) => (
                    <span className="text-[12px] text-[var(--ds-text-muted)]">
                      {s.courier ? `${s.courier} · ${s.tracking}` : 'Awaiting handover'}
                    </span>
                  ),
                },
                {
                  key: 'state',
                  header: 'State',
                  render: (s) => (
                    <Status
                      tone={s.state === 'delivered' ? 'success' : 'info'}
                      label={s.state.replace(/_/g, ' ')}
                    />
                  ),
                },
              ]}
            />
          )}
        </Section>
      );
    }

    // publication
    return (
      <Section
        title="Publication records"
        description="Format-specific catalogue listings and release status."
        action={
          <Button size="sm" variant="secondary" onClick={() => navigate('books')}>
            All books
          </Button>
        }
      >
        {ops.catalogue.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="size-4" />}
            title="No publication records created yet"
            description="Open any book's Publication tab once proof evidence is verified to prepare a catalogue release."
          />
        ) : (
          <Table
            caption="Publication records"
            rows={ops.catalogue}
            rowKey={(c) => `${c.projectId}:${c.editionId}`}
            columns={[
              {
                key: 'title',
                header: 'Book',
                render: (c) => (
                  <button
                    type="button"
                    className="record-link"
                    onClick={() =>
                      navigate('books', projectMap[c.projectId]?.bookId ?? c.projectId, 'catalogue')
                    }
                  >
                    {c.title}
                    <small>
                      {c.authorName} · {c.format} · {c.language}
                    </small>
                  </button>
                ),
              },
              {
                key: 'state',
                header: 'Release state',
                render: (c) => (
                  <Status
                    tone={
                      c.state === 'published_demo'
                        ? 'success'
                        : c.state === 'withdrawn'
                          ? 'danger'
                          : 'warning'
                    }
                    label={c.state.replace(/_/g, ' ')}
                  />
                ),
              },
              {
                key: 'updated',
                header: 'Updated',
                render: (c) => (
                  <span className="tabular-nums text-[var(--ds-text-muted)]">
                    {c.at.slice(0, 10)}
                  </span>
                ),
              },
            ]}
          />
        )}
      </Section>
    );
  }

  // =========================================================================
  // SUPPORT SUBMENUS
  // =========================================================================
  if (submenu === 'saved-replies') {
    const copyReply = (id: string, text: string) => {
      void navigator.clipboard?.writeText(text).catch(() => undefined);
      setCopiedReplyId(id);
      window.setTimeout(() => setCopiedReplyId((cur) => (cur === id ? null : cur)), 2000);
    };

    return (
      <Section
        title="Saved replies"
        description="Consistent, plain-language publisher responses for common author enquiries."
      >
        <div className="-mx-5 -my-5 divide-y divide-[var(--ds-border-subtle)]">
          {SAVED_REPLIES.map((tpl) => (
            <div
              key={tpl.id}
              className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <strong className="text-[13px] font-semibold text-[var(--ds-text)]">
                    {tpl.title}
                  </strong>
                  <span className="text-[11px] font-medium text-[var(--ds-text-muted)]">
                    · {tpl.category}
                  </span>
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-[var(--ds-text-muted)]">
                  {tpl.body}
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={
                  copiedReplyId === tpl.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />
                }
                onClick={() => copyReply(tpl.id, tpl.body)}
              >
                {copiedReplyId === tpl.id ? 'Copied' : 'Copy text'}
              </Button>
            </div>
          ))}
        </div>
      </Section>
    );
  }

  if (submenu === 'help-centre') {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {HELP_CENTRE_GUIDES.map((guide) => (
          <Section key={guide.id} title={guide.title} description={guide.area}>
            <p className="text-[13px] leading-relaxed text-[var(--ds-text-muted)]">
              {guide.summary}
            </p>
            <div className="mt-4">
              <a
                href={guide.href}
                className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ds-navy)] hover:underline"
              >
                <span>{guide.cta}</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </a>
            </div>
          </Section>
        ))}
      </div>
    );
  }

  // Filtered support inbox queues: awaiting-author, resolved, assigned-to-me, escalations
  const filteredTickets = support.filter((t) => {
    if (submenu === 'awaiting-author') return t.state === 'awaiting_author';
    if (submenu === 'resolved') return t.state === 'resolved' || t.state === 'closed';
    if (submenu === 'escalations') return t.priority === 'high' && actionRequired(t);
    return actionRequired(t);
  });

  const supportTitles: Record<string, string> = {
    'awaiting-author': 'Awaiting author response',
    resolved: 'Resolved support tickets',
    'assigned-to-me': 'Assigned active tickets',
    escalations: 'High-priority escalations',
  };

  return (
    <Section
      title={supportTitles[submenu] ?? 'Support tickets'}
      description="Select any conversation to read messages, add internal notes, or send an author-visible reply."
      action={
        <Button size="sm" variant="secondary" onClick={() => navigate('support')}>
          Open full inbox
        </Button>
      }
    >
      {filteredTickets.length === 0 ? (
        <EmptyState
          icon={submenu === 'escalations' ? <LifeBuoy className="size-4" /> : <Headphones className="size-4" />}
          title={`No ${(supportTitles[submenu] ?? 'tickets').toLowerCase()}`}
          description="Support conversations matching this view appear automatically."
        />
      ) : (
        <Table
          caption={supportTitles[submenu] ?? 'Support tickets'}
          rows={filteredTickets}
          rowKey={(t) => t.id}
          columns={[
            {
              key: 'subject',
              header: 'Conversation',
              render: (t) => (
                <button
                  type="button"
                  className="record-link"
                  onClick={() => navigate('support', t.id)}
                >
                  {t.subject}
                  <small>
                    {t.id} · {authorMap[t.authorId]?.name ?? t.authorId} · {t.category}
                  </small>
                </button>
              ),
            },
            {
              key: 'priority',
              header: 'Priority',
              render: (t) => (
                <Status
                  tone={t.priority === 'high' ? 'danger' : 'neutral'}
                  label={t.priority === 'high' ? 'High' : 'Normal'}
                />
              ),
            },
            {
              key: 'state',
              header: 'Status',
              render: (t) => <Status tone={ticketTone(t.state)} label={supportStates[t.state]} />,
            },
            {
              key: 'updated',
              header: 'Updated',
              render: (t) => (
                <span className="tabular-nums text-[var(--ds-text-muted)]">
                  {t.updatedAt.slice(0, 10)}
                </span>
              ),
            },
          ]}
        />
      )}
    </Section>
  );
}
