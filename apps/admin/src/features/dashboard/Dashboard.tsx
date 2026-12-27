import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  FileSignature,
  FolderKanban,
  Headphones,
  RefreshCw,
  Plus,
  Search,
  Users,
  Wallet,
} from 'lucide-react';
import { money, modules } from '../../domain/workspace';
import type { ModuleId } from '../../domain/workspace';
import { projectRows, projectStatus } from '../projects/projectModel';
import {
  businessDate,
  derivePpmsWorkQueue,
  ppmsSummary,
  priorities,
} from './workQueue';
import type { PpmsSnapshot, PpmsWorkItem, Priority } from './workQueue';
import {
  Button,
  EmptyState,
  Input,
  Progress,
  Section,
  Select,
  Status,
  Table,
} from '@/design-system';
import type { StatusTone, TableColumn } from '@/design-system';
import { cn } from '@/lib/utils';
import TodayOverview from './TodayOverview';
import type { AdminTaskFeeds } from './adminTaskFeeds';

type BucketKey = 'all' | 'attention' | 'today' | 'upcoming' | 'in_progress';

type Props = PpmsSnapshot & {
  navigate: (id: ModuleId, record?: string, tab?: string) => void;
  now: Date;
  view?: 'queue' | 'report';
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  name?: string;
  taskFeeds: AdminTaskFeeds;
};

const BUCKET_META: {
  key: Exclude<BucketKey, 'all'>;
  label: string;
  description: string;
}[] = [
  {
    key: 'attention',
    label: 'Needs attention',
    description: 'Overdue tasks, proof revisions, pending agreements, ISBN checks, blocked dispatch, royalties and support.',
  },
  {
    key: 'today',
    label: 'Due today',
    description: 'Tasks, deadlines and follow-ups scheduled for today.',
  },
  {
    key: 'upcoming',
    label: 'Upcoming',
    description: 'Scheduled within the next 7 days.',
  },
  {
    key: 'in_progress',
    label: 'In progress',
    description: 'Waiting on author signature, proof review, payment confirmation, print runs or delivery.',
  },
];

function itemBucket(item: PpmsWorkItem): Exclude<BucketKey, 'all'> {
  if (item.priority === 'urgent' || item.priority === 'overdue' || item.priority === 'attention') {
    return 'attention';
  }
  if (item.priority === 'today') return 'today';
  if (item.priority === 'upcoming') return 'upcoming';
  return 'in_progress';
}

function priorityStatusTone(priority: Priority): StatusTone {
  if (priority === 'urgent' || priority === 'overdue') return 'danger';
  if (priority === 'today') return 'warning';
  if (priority === 'attention') return 'info';
  return 'neutral';
}

function priorityDisplayLabel(priority: Priority): string {
  if (priority === 'waiting') return 'In progress';
  return priorities[priority];
}

function ModuleIcon({ module }: { module: ModuleId }) {
  switch (module) {
    case 'authors':
      return <Users className="size-4" aria-hidden="true" />;
    case 'agreements':
      return <FileSignature className="size-4" aria-hidden="true" />;
    case 'books':
      return <BookOpen className="size-4" aria-hidden="true" />;
    case 'royalties':
      return <Wallet className="size-4" aria-hidden="true" />;
    case 'support':
      return <Headphones className="size-4" aria-hidden="true" />;
    default:
      return <ClipboardCheck className="size-4" aria-hidden="true" />;
  }
}

export default function Dashboard({
  navigate,
  now,
  view = 'queue',
  loading = false,
  error = '',
  onRetry,
  name = '',
  taskFeeds,
  ...snapshot
}: Props) {
  const [bucket, setBucket] = useState<BucketKey>('all');
  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [query, setQuery] = useState('');

  const queue = useMemo(() => derivePpmsWorkQueue(snapshot, now), [snapshot, now]);
  const summary = useMemo(() => ppmsSummary(snapshot, queue), [snapshot, queue]);
  const projectList = useMemo(
    () => projectRows(snapshot.projects, snapshot.crm.authors),
    [snapshot.projects, snapshot.crm.authors],
  );
  const todayStr = businessDate(now);

  const bucketCounts = useMemo(() => {
    const counts: Record<Exclude<BucketKey, 'all'>, number> = {
      attention: 0,
      today: 0,
      upcoming: 0,
      in_progress: 0,
    };
    for (const item of queue) {
      counts[itemBucket(item)] += 1;
    }
    return counts;
  }, [queue]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return queue.filter((item) => {
      if (bucket !== 'all' && itemBucket(item) !== bucket) return false;
      if (moduleFilter !== 'all' && item.module !== moduleFilter) return false;
      if (q) {
        const hay = `${item.title} ${item.detail} ${item.record} ${item.due ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [queue, bucket, moduleFilter, query]);

  const groupedVisible = useMemo(() => {
    const groups: {
      key: Exclude<BucketKey, 'all'>;
      label: string;
      items: PpmsWorkItem[];
    }[] = [];
    for (const meta of BUCKET_META) {
      if (bucket !== 'all' && bucket !== meta.key) continue;
      const items = filteredItems.filter((item) => itemBucket(item) === meta.key);
      if (items.length > 0) {
        groups.push({ key: meta.key, label: meta.label, items });
      }
    }
    return groups;
  }, [filteredItems, bucket]);

  const moduleOptions = useMemo(
    () => [
      { value: 'all', label: 'All modules' },
      ...modules
        .filter((m) => m.id !== 'dashboard' && m.id !== 'settings')
        .map((m) => ({ value: m.id, label: m.title })),
    ],
    [],
  );

  const stageBreakdown = useMemo(() => {
    const stages = [...new Set(snapshot.projects.map(projectStatus))];
    return stages.map((stage) => ({
      stage,
      count: projectList.filter((p) => p.status === stage).length,
    }));
  }, [snapshot.projects, projectList]);

  const projectColumns: TableColumn<(typeof projectList)[number]>[] = [
    {
      key: 'project',
      header: 'Project',
      render: (p) => (
        <button
          type="button"
          className="record-link"
          onClick={() => navigate('projects', p.id, 'overview')}
        >
          {p.name}
          <small>{p.id}</small>
        </button>
      ),
    },
    {
      key: 'author',
      header: 'Author / Package',
      render: (p) => <span className="text-[var(--ds-slate)]">{p.detail}</span>,
    },
    {
      key: 'stage',
      header: 'Current Stage',
      render: (p) => <Status tone="info" label={p.status} />,
    },
  ];

  // Separate detailed operational report view (#/dashboard/report)
  if (view === 'report') {
    const operationalRows = [
      {
        id: 'active-projects',
        label: 'Active publishing projects',
        value: String(summary.activeProjects),
        route: 'projects' as ModuleId,
      },
      {
        id: 'pending-agreements',
        label: 'Pending agreements',
        value: String(summary.pendingAgreements),
        route: 'agreements' as ModuleId,
      },
      {
        id: 'pending-proofs',
        label: 'Pending proof decisions',
        value: String(summary.pendingApprovals),
        route: 'projects' as ModuleId,
      },
      {
        id: 'open-enquiries',
        label: 'Open author enquiries',
        value: String(summary.openEnquiries),
        route: 'authors' as ModuleId,
      },
      {
        id: 'pending-royalties',
        label: 'Pending royalty statements',
        value: money(summary.pendingRoyalties),
        route: 'royalties' as ModuleId,
      },
      {
        id: 'support-reply',
        label: 'Support threads needing reply',
        value: String(summary.needsReply),
        route: 'support' as ModuleId,
      },
    ];

    return (
      <div className="flex flex-col gap-6">
        <Section
          title="Operational breakdown"
          description={`As of ${todayStr} (IST)`}
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigate('dashboard')}
            >
              Back to Today queue
            </Button>
          }
          loading={loading}
          error={error || undefined}
          onRetry={onRetry}
        >
          <div className="divide-y divide-[var(--ds-border-subtle)] -mx-5 -my-5">
            {operationalRows.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => navigate(row.route)}
                className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors duration-[var(--motion-fast)] hover:bg-[var(--ds-surface-hover)]"
              >
                <span className="text-[13px] font-medium text-[var(--ds-text)]">
                  {row.label}
                </span>
                <span className="inline-flex items-center gap-3 shrink-0">
                  <strong className="text-[14px] font-bold tabular-nums text-[var(--ds-navy)]">
                    {row.value}
                  </strong>
                  <ChevronRight className="size-4 text-[var(--ds-text-muted)]" aria-hidden="true" />
                </span>
              </button>
            ))}
          </div>
        </Section>

        <Section
          title="Publishing pipeline"
          action={
            <Button
              size="sm"
              variant="ghost"
              trailingIcon={<ArrowRight className="size-3.5" />}
              onClick={() => navigate('projects')}
            >
              All projects
            </Button>
          }
          loading={loading}
        >
          {stageBreakdown.length === 0 ? (
            <EmptyState
              icon={<FolderKanban className="size-4" />}
              title="No publishing projects yet"
              description="Create a publishing project to track production stages here."
              action={
                <Button variant="primary" size="sm" onClick={() => navigate('projects', 'new')}>
                  Create project
                </Button>
              }
            />
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {stageBreakdown.map(({ stage, count }) => (
                  <Progress
                    key={stage}
                    label={stage}
                    value={count}
                    max={Math.max(1, projectList.length)}
                    valueLabel={`${count} of ${projectList.length}`}
                    tone="navy"
                  />
                ))}
              </div>
              <Table
                caption="Publishing projects pipeline"
                columns={projectColumns}
                rows={projectList}
                rowKey={(p) => p.id}
                emptyTitle="No projects found"
              />
            </div>
          )}
        </Section>
      </div>
    );
  }

  const hasActiveFilters = bucket !== 'all' || moduleFilter !== 'all' || query.trim() !== '';

  return (
    <div className="flex flex-col gap-6">
      <TodayOverview now={now} name={name} feeds={taskFeeds} />

      {/* Primary Today operational queue */}
      <section
        aria-labelledby="today-queue-heading"
        className="quiet-today-queue"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ds-border-subtle)] px-5 py-4">
          <div className="min-w-0">
            <h2
              id="today-queue-heading"
              className="text-[16px] font-bold tracking-[-0.015em] text-[var(--ds-text)]"
            >
              Daily work queue
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--ds-text-muted)]">
              Prioritized from live agreements, proofs, production tasks, ISBN checks, print runs, dispatch, royalties and support.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" leadingIcon={<Plus className="size-4" />} onClick={() => navigate('projects', 'new')}>
              New project
            </Button>
            <Button size="sm" variant="ghost" trailingIcon={<ArrowRight className="size-3.5" />} onClick={() => navigate('dashboard', 'report')}>
              Detailed report
            </Button>
          </div>
        </div>

        {/* Quiet segmented priority controls + search & module filter */}
        <div className="flex flex-col gap-3 border-b border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)]/65 px-5 py-3.5">
          <div
            role="group"
            aria-label="Filter queue by priority"
            className="flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                { key: 'all', label: 'All', count: queue.length },
                { key: 'attention', label: 'Needs attention', count: bucketCounts.attention },
                { key: 'today', label: 'Due today', count: bucketCounts.today },
                { key: 'upcoming', label: 'Upcoming', count: bucketCounts.upcoming },
                { key: 'in_progress', label: 'In progress', count: bucketCounts.in_progress },
              ] as const
            ).map((opt) => {
              const active = bucket === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setBucket(opt.key)}
                  className={cn(
                    'ds-focusable inline-flex min-h-[34px] items-center gap-1.5 rounded-[var(--radius-control)] border px-3 py-1 text-[12px] font-semibold whitespace-nowrap shrink-0 transition-[background-color,border-color,color] duration-[var(--motion-fast)]',
                    active
                      ? 'border-transparent bg-[var(--ds-sidebar-active)] text-[var(--ds-navy)]'
                      : 'border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-slate)] hover:border-[var(--ds-border-strong)] hover:text-[var(--ds-navy)]',
                  )}
                >
                  <span>{opt.label}</span>
                  <span
                    className={cn(
                      'text-[11px] tabular-nums',
                      active ? 'text-[var(--ds-navy)]' : 'text-[var(--ds-text-muted)]',
                    )}
                  >
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_200px]">
            <Input
              aria-label="Search daily work"
              placeholder="Search by title, author, record ID, or task…"
              leadingIcon={<Search className="size-4" />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Select
              aria-label="Filter work by module"
              value={moduleFilter}
              onValueChange={setModuleFilter}
              options={moduleOptions}
            />
          </div>
        </div>

        {/* Error state */}
        {error && (
          <div
            role="alert"
            className="flex flex-col items-start justify-between gap-3 border-b border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] px-5 py-4 sm:flex-row sm:items-center"
          >
            <div className="flex items-start gap-2.5 text-[13px] text-[var(--ds-danger-text)]">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            {onRetry && (
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<RefreshCw className="size-3.5" />}
                onClick={onRetry}
              >
                Try again
              </Button>
            )}
          </div>
        )}

        {/* Loading skeletons */}
        {loading ? (
          <div
            aria-busy="true"
            aria-label="Loading daily work queue"
            className="divide-y divide-[var(--ds-border-subtle)]"
          >
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="flex items-center gap-3.5 px-5 py-4">
                <div className="ds-skeleton size-9 shrink-0 rounded-[var(--radius-control)]" />
                <div className="flex-1 space-y-2">
                  <div className="ds-skeleton h-3.5 w-2/5" />
                  <div className="ds-skeleton h-3 w-3/5" />
                </div>
                <div className="ds-skeleton h-6 w-24 shrink-0" />
              </div>
            ))}
          </div>
        ) : queue.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<CheckCircle2 className="size-4" />}
              title="All clear for today"
              description="No work is waiting for review."
              action={
                <Button variant="primary" size="sm" onClick={() => navigate('projects')}>
                  Open Projects
                </Button>
              }
              className="border-0 py-8"
            />
          </div>
        ) : groupedVisible.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Search className="size-4" />}
              title="No matching queue items"
              description="Try another search or change the filters."
              action={
                hasActiveFilters ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setBucket('all');
                      setModuleFilter('all');
                      setQuery('');
                    }}
                  >
                    Reset filters
                  </Button>
                ) : undefined
              }
              className="border-0 py-8"
            />
          </div>
        ) : (
          <div className="divide-y divide-[var(--ds-border)]">
            {groupedVisible.map((group) => (
              <div key={group.key}>
                <div className="flex items-center justify-between gap-2 bg-[var(--ds-surface-subtle)]/55 px-5 py-2 text-[11px] font-semibold tracking-[0.02em] text-[var(--ds-text-muted)]">
                  <span>{group.label}</span>
                  <span className="tabular-nums">{group.items.length}</span>
                </div>
                <ul className="m-0 list-none divide-y divide-[var(--ds-border-subtle)] p-0">
                  {group.items.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => navigate(item.module, item.record, item.tab)}
                        className="ds-focusable flex w-full items-center gap-3.5 px-5 py-3.5 text-left transition-colors duration-[var(--motion-fast)] hover:bg-[var(--ds-surface-hover)]"
                      >
                        <span className="quiet-queue-icon inline-flex size-7 shrink-0 items-center justify-center text-[var(--ds-text-muted)]">
                          <ModuleIcon module={item.module} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <strong className="block truncate text-[13px] font-semibold text-[var(--ds-text)]">
                            {item.title}
                          </strong>
                          <small className="mt-0.5 block truncate text-[12px] text-[var(--ds-text-muted)]">
                            {item.detail}
                            {item.due ? ` · Due ${item.due}` : ''}
                          </small>
                        </span>
                        <Status
                          tone={priorityStatusTone(item.priority)}
                          label={priorityDisplayLabel(item.priority)}
                        />
                        <ChevronRight
                          className="size-4 shrink-0 text-[var(--ds-text-muted)]"
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)]/40 px-5 py-3 text-[12px] text-[var(--ds-text-muted)]">
          <span role="status" className="tabular-nums">
            Showing {filteredItems.length} of {queue.length} items · India time ({todayStr})
          </span>
          <span>Updates automatically as underlying records change.</span>
        </div>
      </section>

      {/* Quiet Quick access 4-card grid (matching HTML reference Today view) */}
      <section aria-labelledby="today-quick-access-heading" className="space-y-3">
        <h2
          id="today-quick-access-heading"
          className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--ds-text-muted)]"
        >
          Quick access
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              title: 'Author submissions',
              desc: 'Manuscripts, cover briefs, and profile updates',
              href: '#/dashboard/submissions',
            },
            {
              title: 'Pending dues',
              desc: 'Installments, overdue balances, and follow-ups',
              href: '#/dashboard/receivables',
            },
            {
              title: 'Overdue services',
              desc: 'Past-due deliverables and updated author ETAs',
              href: '#/dashboard/overdue',
            },
            {
              title: 'Publication calendar',
              desc: 'Release targets, deadlines, and payment dates',
              href: '#/dashboard/calendar',
            },
          ].map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="group flex flex-col justify-between gap-2 rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 transition-colors duration-[var(--motion-fast)] hover:border-[var(--ds-border-strong)] hover:bg-[var(--ds-surface-hover)]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-[13px] font-semibold text-[var(--ds-text)] group-hover:text-[var(--ds-navy)]">
                    {item.title}
                  </strong>
                  <ChevronRight
                    className="size-3.5 shrink-0 text-[var(--ds-text-muted)] transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-[var(--ds-text-muted)]">
                  {item.desc}
                </p>
              </div>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
