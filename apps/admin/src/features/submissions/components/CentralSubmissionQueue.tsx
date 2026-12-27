import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  CheckCheck,
  Inbox,
  Search,
  Sparkles,
} from 'lucide-react';
import { Button, EmptyState, Input, Section, Select, Status } from '../../../design-system';
import type { Author } from '../../authors/crmModel';
import type { ProjectState } from '../../projects/projectModel';
import { TEAM_MEMBERS } from '../syntheticData';
import {
  assignQueueItem,
  deriveCentralSubmissionQueue,
  markNotificationRead,
} from '../submissionsStore';
import type {
  AuthorSubmissionsState,
  QueueCategory,
  QueueItemStatus,
} from '../types';

interface Props {
  authors: Author[];
  projects: ProjectState;
  submissions: AuthorSubmissionsState;
  previewMode?: boolean;
  onSubmissionsChange: (next: AuthorSubmissionsState) => void;
}

const categoryLabels: Record<QueueCategory, string> = {
  new_manuscript: 'New manuscript',
  revised_manuscript: 'Revised manuscript',
  cover_brief: 'Cover design brief',
  cover_references: 'Cover references',
  profile_update: 'Profile update',
  external_link_access: 'Link access',
  pending_author_response: 'Awaiting author',
};

const statusLabels: Record<QueueItemStatus, string> = {
  needs_review: 'Needs review',
  in_review: 'In review',
  awaiting_author: 'Awaiting author',
  access_required: 'Access required',
  completed: 'Completed',
};

const statusTone = (status: QueueItemStatus) =>
  status === 'access_required'
    ? 'danger'
    : status === 'needs_review'
      ? 'warning'
      : status === 'in_review'
        ? 'info'
        : status === 'completed'
          ? 'success'
          : 'neutral';

const PAGE_SIZE = 8;

export default function CentralSubmissionQueue({
  authors,
  projects,
  submissions,
  previewMode = true,
  onSubmissionsChange,
}: Props) {
  const isReadOnly = !previewMode;
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | QueueCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | QueueItemStatus>('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'priority'>('newest');
  const [page, setPage] = useState(1);

  const allItems = useMemo(
    () => deriveCentralSubmissionQueue(submissions, authors, projects),
    [submissions, authors, projects],
  );

  const assignees = useMemo(
    () =>
      Array.from(
        new Set([
          ...TEAM_MEMBERS.editors,
          ...TEAM_MEMBERS.designers,
          ...TEAM_MEMBERS.coordinators,
          ...allItems.map((i) => i.assignee),
        ]),
      ),
    [allItems],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = allItems.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (assigneeFilter !== 'all' && item.assignee !== assigneeFilter) return false;
      if (
        q &&
        ![item.title, item.subtitle, item.authorName, item.projectTitle ?? '', item.assignee]
          .join(' ')
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (sortBy === 'oldest') {
      return [...list].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
    }
    if (sortBy === 'priority') {
      return [...list].sort((a, b) => {
        if (a.priority !== b.priority) return a.priority === 'high' ? -1 : 1;
        return b.submittedAt.localeCompare(a.submittedAt);
      });
    }
    return list;
  }, [allItems, query, categoryFilter, statusFilter, assigneeFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const needsReviewCount = allItems.filter((i) => i.status === 'needs_review').length;
  const linkAccessCount = allItems.filter((i) => i.category === 'external_link_access').length;
  const unreadNotifs = submissions.notifications.filter((n) => !n.read).length;
  const unreadDiscussions = submissions.discussions.filter((d) => d.unreadByAdmin).length;

  return (
    <div className="space-y-5">
      {isReadOnly && (
        <p role="status" className="text-[13px] text-[var(--ds-text-muted)]">
          Preview only — live submission queue requires backend storage sync.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
          <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">Active queue</div>
          <div className="mt-1 text-[24px] font-bold tabular-nums text-[var(--ds-text)]">
            {allItems.length}
          </div>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
          <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">Needs review</div>
          <div className="mt-1 text-[24px] font-bold tabular-nums text-[var(--ds-navy)]">
            {needsReviewCount}
          </div>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
          <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">Link access</div>
          <div className="mt-1 text-[24px] font-bold tabular-nums text-[var(--ds-danger-text)]">
            {linkAccessCount}
          </div>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
          <div className="text-[12px] font-medium text-[var(--ds-text-muted)]">Unread alerts</div>
          <div className="mt-1 text-[24px] font-bold tabular-nums text-[var(--ds-text)]">
            {unreadDiscussions + unreadNotifs}
          </div>
        </div>
      </div>

      <Section
        title="Submission queue"
        icon={<Inbox className="size-4" aria-hidden="true" />}
        action={<span className="text-[12px] tabular-nums text-[var(--ds-text-muted)]">{filtered.length} items</span>}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
            <Input
              aria-label="Search submissions"
              placeholder="Search title, author, project..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              leadingIcon={<Search className="size-3.5" />}
            />
            <Select
              aria-label="Filter by category"
              value={categoryFilter}
              onValueChange={(v) => {
                setCategoryFilter(v as 'all' | QueueCategory);
                setPage(1);
              }}
              options={[
                { value: 'all', label: 'All categories' },
                ...Object.entries(categoryLabels).map(([k, v]) => ({ value: k, label: v })),
              ]}
            />
            <Select
              aria-label="Filter by status"
              value={statusFilter}
              onValueChange={(v) => {
                setStatusFilter(v as 'all' | QueueItemStatus);
                setPage(1);
              }}
              options={[
                { value: 'all', label: 'All statuses' },
                ...Object.entries(statusLabels).map(([k, v]) => ({ value: k, label: v })),
              ]}
            />
            <Select
              aria-label="Filter by assignee"
              value={assigneeFilter}
              onValueChange={(v) => {
                setAssigneeFilter(v);
                setPage(1);
              }}
              options={[
                { value: 'all', label: 'All assignees' },
                ...assignees.map((a) => ({ value: a, label: a })),
              ]}
            />
            <Select
              aria-label="Sort queue"
              value={sortBy}
              onValueChange={(v) => setSortBy(v as 'newest' | 'oldest' | 'priority')}
              options={[
                { value: 'newest', label: 'Newest first' },
                { value: 'oldest', label: 'Oldest first' },
                { value: 'priority', label: 'Priority first' },
              ]}
            />
          </div>

          {pageItems.length === 0 ? (
            <EmptyState
              title="No matching submissions"
              description="Adjust your search or filter criteria."
            />
          ) : (
            <div className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)]">
              {pageItems.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-4"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                      <span className="font-medium text-[var(--ds-text-muted)]">
                        {categoryLabels[item.category]}
                      </span>
                      <Status inline tone={statusTone(item.status)} label={statusLabels[item.status]} />
                      {item.priority === 'high' && <Status inline tone="danger" label="Priority" />}
                    </div>
                    <div className="text-[14px] font-semibold text-[var(--ds-text)]">
                      {item.title}
                    </div>
                    <div className="text-[12px] text-[var(--ds-text-muted)]">
                      {item.subtitle} ·{' '}
                      <a
                        href={`#/authors/${encodeURIComponent(item.authorId)}`}
                        className="font-semibold text-[var(--ds-navy)] hover:underline"
                      >
                        {item.authorName}
                      </a>
                      {item.projectTitle && item.projectId && (
                        <>
                          {' '}·{' '}
                          <a
                            href={`#/projects/${encodeURIComponent(item.projectId)}/overview`}
                            className="font-semibold text-[var(--ds-navy)] hover:underline"
                          >
                            {item.projectTitle}
                          </a>
                        </>
                      )}{' '}
                      · {new Date(item.submittedAt).toLocaleDateString()}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-48">
                      <Select
                        aria-label={`Assign ${item.title}`}
                        disabled={isReadOnly}
                        value={item.assignee}
                        onValueChange={(val) => {
                          if (isReadOnly) return;
                          onSubmissionsChange(assignQueueItem(submissions, item, val));
                        }}
                        options={assignees.map((a) => ({ value: a, label: a }))}
                      />
                    </div>
                    <a
                      href={item.deepLink}
                      className="inline-flex h-9 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] px-3 text-[12px] font-semibold text-[var(--ds-navy)] hover:bg-[var(--ds-surface-hover)] whitespace-nowrap"
                    >
                      Open <ArrowUpRight className="size-3.5" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--ds-text-muted)]">
              <span>
                Page {safePage} of {totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      </Section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Section
          title="Notifications"
          description="Preview only — no external emails or alerts are sent."
          icon={<Bell className="size-4" aria-hidden="true" />}
        >
          {submissions.notifications.length === 0 ? (
            <p className="text-[12px] text-[var(--ds-text-muted)]">No notifications yet.</p>
          ) : (
            <div className="divide-y divide-[var(--ds-border-subtle)]">
              {submissions.notifications.slice(0, 8).map((n) => (
                <div
                  key={n.id}
                  className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0 text-[12px]"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong className="text-[var(--ds-text)]">{n.title}</strong>
                      <span className="text-[var(--ds-text-muted)]">· {n.recipientName}</span>
                    </div>
                    <p className="text-[var(--ds-slate)]">{n.body}</p>
                    <span className="text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                      {new Date(n.at).toLocaleDateString()}
                    </span>
                  </div>
                  {!n.read && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isReadOnly}
                      leadingIcon={<CheckCheck className="size-3.5" />}
                      onClick={() => {
                        if (isReadOnly) return;
                        onSubmissionsChange(markNotificationRead(submissions, n.id));
                      }}
                    >
                      Read
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section
          title="Automation log"
          description="Duplicate tasks are prevented. Manual review is always required for approval."
          icon={<Sparkles className="size-4" aria-hidden="true" />}
        >
          {submissions.automationLogs.length === 0 ? (
            <p className="text-[12px] text-[var(--ds-text-muted)]">No automation events yet.</p>
          ) : (
            <div className="divide-y divide-[var(--ds-border-subtle)]">
              {submissions.automationLogs.slice(0, 8).map((log) => (
                <div key={log.id} className="py-2.5 first:pt-0 last:pb-0 text-[12px] space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <code className="font-mono text-[11px] font-semibold text-[var(--ds-navy)]">
                        {log.eventType}
                      </code>
                      <Status
                        inline
                        tone={
                          log.outcome === 'deduplicated_skipped'
                            ? 'neutral'
                            : log.outcome === 'task_reopened'
                              ? 'warning'
                              : 'success'
                        }
                        label={log.outcome.replaceAll('_', ' ')}
                      />
                    </div>
                    <span className="text-[11px] tabular-nums text-[var(--ds-text-muted)]">
                      {new Date(log.at).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-[var(--ds-slate)]">{log.details}</p>
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}
