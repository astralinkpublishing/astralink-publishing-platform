import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Search,
} from 'lucide-react';
import type { ModuleId } from '../../domain/workspace';
import { stages as crmStages } from '../authors/crmModel';
import type { CrmState } from '../authors/crmModel';
import { taskKinds, taskStates } from '../projects/projectModel';
import type { ProjectState, TaskState } from '../projects/projectModel';
import type { CommercialState } from '../commercial/types';
import { businessDate } from './workQueue';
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

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function taskTone(state: TaskState, overdue: boolean): StatusTone {
  if (state === 'completed') return 'success';
  if (overdue) return 'danger';
  if (state === 'in_progress') return 'info';
  return 'warning';
}

interface FlatTaskRow {
  id: string;
  projectId: string;
  projectTitle: string;
  authorName: string;
  kindLabel: string;
  assignee: string;
  due: string;
  state: TaskState;
  overdue: boolean;
}

export function TodayTasksView({
  scope,
  projects,
  crm,
  now,
  userEmail,
  navigate,
}: {
  scope: 'my' | 'team';
  projects: ProjectState;
  crm: CrmState;
  now: Date;
  userEmail?: string | null;
  navigate: (id: ModuleId, record?: string, tab?: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<string>('open');
  const todayStr = businessDate(now);

  const authorMap = useMemo(
    () => Object.fromEntries(crm.authors.map((a) => [a.id, a.name])),
    [crm.authors],
  );

  const allTasks = useMemo<FlatTaskRow[]>(() => {
    const rows: FlatTaskRow[] = [];
    for (const p of projects) {
      if (p.state === 'archived') continue;
      for (const t of p.tasks) {
        const overdue = Boolean(t.due && t.due < todayStr && t.state !== 'completed');
        rows.push({
          id: `${p.id}:${t.id}`,
          projectId: p.id,
          projectTitle: p.title,
          authorName: authorMap[p.authorId] ?? p.authorId,
          kindLabel: taskKinds[t.kind] ?? t.kind,
          assignee: t.assignee || 'Unassigned',
          due: t.due,
          state: t.state,
          overdue,
        });
      }
    }
    return rows.sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      if (a.due && b.due) return a.due.localeCompare(b.due);
      if (a.due) return -1;
      if (b.due) return 1;
      return a.projectTitle.localeCompare(b.projectTitle);
    });
  }, [projects, authorMap, todayStr]);

  const scopedTasks = useMemo(() => {
    if (scope === 'team') return allTasks;
    const identity = (userEmail ?? '').split('@')[0]?.toLowerCase() ?? '';
    if (!identity) return allTasks;
    const direct = allTasks.filter((t) => t.assignee.toLowerCase().includes(identity));
    return direct.length > 0 ? direct : allTasks;
  }, [allTasks, scope, userEmail]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scopedTasks.filter((row) => {
      if (stateFilter === 'open' && row.state === 'completed') return false;
      if (stateFilter !== 'all' && stateFilter !== 'open' && row.state !== stateFilter) return false;
      if (q) {
        const hay = `${row.projectTitle} ${row.authorName} ${row.kindLabel} ${row.assignee} ${row.projectId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedTasks, query, stateFilter]);

  const openCount = scopedTasks.filter((t) => t.state !== 'completed').length;
  const overdueCount = scopedTasks.filter((t) => t.overdue).length;
  const completedCount = scopedTasks.filter((t) => t.state === 'completed').length;

  const columns: TableColumn<FlatTaskRow>[] = [
    {
      key: 'task',
      header: 'Task',
      render: (row) => (
        <button
          type="button"
          className="record-link"
          onClick={() => navigate('projects', row.projectId, 'tasks')}
        >
          {row.kindLabel}
          <small>
            {row.projectTitle} · {row.authorName}
          </small>
        </button>
      ),
    },
    {
      key: 'assignee',
      header: 'Assignee',
      render: (row) => <span className="text-[var(--ds-text)]">{row.assignee}</span>,
    },
    {
      key: 'due',
      header: 'Due date',
      render: (row) => (
        <span className="tabular-nums text-[var(--ds-text-muted)]">{row.due || 'Not set'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <Status
          tone={taskTone(row.state, row.overdue)}
          label={row.overdue ? 'Overdue' : taskStates[row.state]}
        />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-label={scope === 'my' ? 'My tasks summary' : 'Team tasks summary'}
        className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)]"
      >
        <div className="grid grid-cols-1 divide-y divide-[var(--ds-border-subtle)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="flex flex-col gap-1 px-5 py-4">
            <span className="text-[12px] font-medium text-[var(--ds-text-muted)]">Open tasks</span>
            <strong className="text-[24px] font-bold tracking-[-0.03em] tabular-nums text-[var(--ds-text)]">
              {openCount}
            </strong>
          </div>
          <div className="flex flex-col gap-1 px-5 py-4">
            <span className="text-[12px] font-medium text-[var(--ds-text-muted)]">Overdue</span>
            <strong className="text-[24px] font-bold tracking-[-0.03em] tabular-nums text-[var(--ds-danger-text)]">
              {overdueCount}
            </strong>
          </div>
          <div className="flex flex-col gap-1 px-5 py-4">
            <span className="text-[12px] font-medium text-[var(--ds-text-muted)]">Completed</span>
            <strong className="text-[24px] font-bold tracking-[-0.03em] tabular-nums text-[var(--ds-text)]">
              {completedCount}
            </strong>
          </div>
        </div>
      </section>

      <Section
        title={scope === 'my' ? 'My editorial & production tasks' : 'Team production tasks'}
        description={
          scope === 'my'
            ? 'Active tasks across your assigned publishing projects.'
            : 'All editorial, design, and layout tasks across active projects.'
        }
        action={
          <Button size="sm" variant="secondary" onClick={() => navigate('projects')}>
            Open Projects
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_180px]">
            <Input
              aria-label="Search tasks"
              placeholder="Filter by task, title, author, or assignee…"
              leadingIcon={<Search className="size-4" />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Select
              aria-label="Filter tasks by status"
              value={stateFilter}
              onValueChange={setStateFilter}
              options={[
                { value: 'open', label: 'Open tasks' },
                { value: 'all', label: 'All statuses' },
                { value: 'pending', label: 'Pending' },
                { value: 'in_progress', label: 'In progress' },
                { value: 'completed', label: 'Completed' },
              ]}
            />
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="size-4" />}
              title="No matching production tasks"
              description="Assign tasks inside any active publishing project to track them here."
              action={
                <Button size="sm" variant="primary" onClick={() => navigate('projects')}>
                  Go to Projects
                </Button>
              }
            />
          ) : (
            <Table
              caption="Production tasks"
              columns={columns}
              rows={filtered}
              rowKey={(r) => r.id}
            />
          )}
        </div>
      </Section>
    </div>
  );
}

interface OverdueItem {
  id: string;
  category: 'Production task' | 'Receivable installment' | 'Lead follow-up';
  title: string;
  detail: string;
  owner: string;
  dueDate: string;
  href: string;
}

export function OverdueServicesView({
  projects,
  crm,
  commercial,
  now,
}: {
  projects: ProjectState;
  crm: CrmState;
  commercial: CommercialState;
  now: Date;
}) {
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const todayStr = businessDate(now);

  const authorMap = useMemo(
    () => Object.fromEntries(crm.authors.map((a) => [a.id, a.name])),
    [crm.authors],
  );
  const projectMap = useMemo(
    () => Object.fromEntries(projects.map((p) => [p.id, p.title])),
    [projects],
  );

  const items = useMemo<OverdueItem[]>(() => {
    const list: OverdueItem[] = [];

    for (const p of projects) {
      if (p.state === 'archived') continue;
      for (const t of p.tasks) {
        if (t.state !== 'completed' && t.due && t.due < todayStr) {
          list.push({
            id: `task:${p.id}:${t.id}`,
            category: 'Production task',
            title: `${taskKinds[t.kind] ?? t.kind} · ${p.title}`,
            detail: authorMap[p.authorId] ?? p.authorId,
            owner: t.assignee || 'Unassigned',
            dueDate: t.due,
            href: `#/projects/${encodeURIComponent(p.id)}/tasks`,
          });
        }
      }
    }

    for (const plan of commercial.paymentPlans) {
      for (const inst of plan.installments) {
        const balance = Math.max(0, inst.amountInr - inst.paidInr);
        if (balance > 0 && (inst.status === 'overdue' || (inst.dueDate && inst.dueDate < todayStr))) {
          list.push({
            id: `inst:${plan.id}:${inst.id}`,
            category: 'Receivable installment',
            title: `${inst.label} · ${projectMap[plan.projectId] ?? plan.projectId}`,
            detail: `${authorMap[plan.authorId] ?? plan.authorId} · Balance ${formatInr(balance)}`,
            owner: plan.coordinator,
            dueDate: inst.dueDate || 'Past due',
            href: `#/projects/${encodeURIComponent(plan.projectId)}/payment`,
          });
        }
      }
    }

    for (const lead of crm.leads) {
      if (lead.stage !== 'converted' && lead.stage !== 'closed' && lead.followUp && lead.followUp < todayStr) {
        list.push({
          id: `lead:${lead.id}`,
          category: 'Lead follow-up',
          title: `${lead.name} · ${lead.title || 'Publishing enquiry'}`,
          detail: crmStages[lead.stage] ?? lead.stage,
          owner: 'Author CRM',
          dueDate: lead.followUp,
          href: '#/authors',
        });
      }
    }

    return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [projects, crm.leads, commercial.paymentPlans, authorMap, projectMap, todayStr]);

  const filtered = useMemo(
    () =>
      categoryFilter === 'all' ? items : items.filter((item) => item.category === categoryFilter),
    [items, categoryFilter],
  );

  const columns: TableColumn<OverdueItem>[] = [
    {
      key: 'item',
      header: 'Service / Deliverable',
      render: (row) => (
        <a href={row.href} className="record-link block">
          {row.title}
          <small>{row.detail}</small>
        </a>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => (
        <Status
          tone={row.category === 'Receivable installment' ? 'warning' : 'danger'}
          label={row.category}
        />
      ),
    },
    {
      key: 'owner',
      header: 'Owner',
      render: (row) => <span className="text-[var(--ds-text)]">{row.owner}</span>,
    },
    {
      key: 'due',
      header: 'Due date',
      render: (row) => (
        <span className="tabular-nums font-medium text-[var(--ds-danger-text)]">{row.dueDate}</span>
      ),
    },
  ];

  return (
    <Section
      title="Overdue services & follow-ups"
      description={`Items past due before ${todayStr} (IST) across production tasks, installments, and CRM follow-ups.`}
      action={
        <Select
          aria-label="Filter overdue category"
          value={categoryFilter}
          onValueChange={setCategoryFilter}
          options={[
            { value: 'all', label: `All overdue (${items.length})` },
            { value: 'Production task', label: 'Production tasks' },
            { value: 'Receivable installment', label: 'Receivable installments' },
            { value: 'Lead follow-up', label: 'Lead follow-ups' },
          ]}
        />
      }
    >
      {filtered.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="size-4" />}
          title="No overdue services"
          description="All tracked production tasks, installment schedules, and lead follow-ups are up to date."
        />
      ) : (
        <Table
          caption="Overdue services"
          columns={columns}
          rows={filtered}
          rowKey={(r) => r.id}
        />
      )}
    </Section>
  );
}

interface CalendarEvent {
  id: string;
  date: string;
  label: string;
  kind: 'publication' | 'task' | 'payment';
  href: string;
}

export function PublicationCalendarView({
  projects,
  commercial,
  now,
}: {
  projects: ProjectState;
  commercial: CommercialState;
  now: Date;
}) {
  const [monthCursor, setMonthCursor] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const todayStr = businessDate(now);

  const events = useMemo<CalendarEvent[]>(() => {
    const list: CalendarEvent[] = [];
    const projectMap = Object.fromEntries(projects.map((p) => [p.id, p.title]));

    for (const p of projects) {
      if (p.target) {
        list.push({
          id: `pub:${p.id}`,
          date: p.target,
          label: `Release · ${p.title}`,
          kind: 'publication',
          href: `#/projects/${encodeURIComponent(p.id)}/overview`,
        });
      }
      for (const t of p.tasks) {
        if (t.due && t.state !== 'completed') {
          list.push({
            id: `task:${p.id}:${t.id}`,
            date: t.due,
            label: `${taskKinds[t.kind] ?? t.kind} · ${p.title}`,
            kind: 'task',
            href: `#/projects/${encodeURIComponent(p.id)}/tasks`,
          });
        }
      }
    }

    for (const plan of commercial.paymentPlans) {
      for (const inst of plan.installments) {
        if (inst.dueDate && inst.status !== 'paid') {
          list.push({
            id: `pay:${plan.id}:${inst.id}`,
            date: inst.dueDate,
            label: `Due · ${projectMap[plan.projectId] ?? plan.projectId}`,
            kind: 'payment',
            href: `#/projects/${encodeURIComponent(plan.projectId)}/payment`,
          });
        }
      }
    }

    return list;
  }, [projects, commercial.paymentPlans]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of events) {
      const bucket = map.get(ev.date) ?? [];
      bucket.push(ev);
      map.set(ev.date, bucket);
    }
    return map;
  }, [events]);

  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const monthLabel = monthCursor.toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  const firstDayOffset = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((firstDayOffset + daysInMonth) / 7) * 7;

  const cells = Array.from({ length: totalCells }, (_, idx) => {
    const dayNum = idx - firstDayOffset + 1;
    if (dayNum < 1 || dayNum > daysInMonth) return null;
    const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    return {
      dayNum,
      iso,
      isToday: iso === todayStr,
      items: eventsByDate.get(iso) ?? [],
    };
  });

  const upcomingThisMonth = events
    .filter((ev) => ev.date.startsWith(`${year}-${String(month + 1).padStart(2, '0')}`))
    .sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="flex flex-col gap-6">
      <Section
        title={monthLabel}
        description="Target publication releases, open production task deadlines, and upcoming payment milestones."
        action={
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              aria-label="Previous month"
              onClick={() => setMonthCursor(new Date(year, month - 1, 1))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setMonthCursor(new Date(now.getFullYear(), now.getMonth(), 1))}
            >
              Today
            </Button>
            <Button
              size="sm"
              variant="secondary"
              aria-label="Next month"
              onClick={() => setMonthCursor(new Date(year, month + 1, 1))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        }
      >
        <div className="overflow-x-auto">
          <div className="min-w-[640px] overflow-hidden rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
            <div className="grid grid-cols-7 border-b border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] text-center text-[11px] font-semibold text-[var(--ds-text-muted)]">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="px-2 py-2">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 divide-x divide-y divide-[var(--ds-border-subtle)] bg-[var(--ds-surface)]">
              {cells.map((cell, idx) =>
                cell ? (
                  <div
                    key={cell.iso}
                    className={
                      'min-h-[96px] p-2 ' +
                      (cell.isToday ? 'bg-[var(--ds-navy-tint)]/35' : 'bg-[var(--ds-surface)]')
                    }
                  >
                    <div className="mb-1.5 flex items-center justify-between">
                      <span
                        className={
                          'inline-flex size-6 items-center justify-center rounded-full text-[12px] tabular-nums ' +
                          (cell.isToday
                            ? 'bg-[var(--ds-navy)] font-semibold text-white'
                            : 'font-medium text-[var(--ds-text-muted)]')
                        }
                      >
                        {cell.dayNum}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {cell.items.slice(0, 3).map((ev) => (
                        <a
                          key={ev.id}
                          href={ev.href}
                          title={ev.label}
                          className={
                            'block truncate rounded-[5px] px-1.5 py-0.5 text-[11px] font-medium transition-colors ' +
                            (ev.kind === 'publication'
                              ? 'bg-[var(--ds-navy-tint)] text-[var(--ds-navy)] hover:bg-[var(--ds-navy)] hover:text-white'
                              : ev.kind === 'payment'
                                ? 'bg-[var(--ds-copper-tint)] text-[var(--ds-copper-shadow)] hover:opacity-85'
                                : 'bg-[var(--ds-surface-subtle)] text-[var(--ds-text)] hover:bg-[var(--ds-surface-hover)]')
                          }
                        >
                          {ev.label}
                        </a>
                      ))}
                      {cell.items.length > 3 && (
                        <span className="block px-1 text-[10px] text-[var(--ds-text-muted)]">
                          +{cell.items.length - 3} more
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div key={`blank-${idx}`} className="min-h-[96px] bg-[var(--ds-canvas)]/60" />
                ),
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4 text-[12px] text-[var(--ds-text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <CalendarIcon className="size-3.5 text-[var(--ds-navy)]" /> Target publication
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ClipboardList className="size-3.5 text-[var(--ds-slate)]" /> Task due date
          </span>
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="size-3.5 text-[var(--ds-copper)]" /> Installment due
          </span>
          <span className="ml-auto tabular-nums">
            {upcomingThisMonth.length} scheduled item{upcomingThisMonth.length === 1 ? '' : 's'} in {monthLabel}
          </span>
        </div>
      </Section>
    </div>
  );
}
